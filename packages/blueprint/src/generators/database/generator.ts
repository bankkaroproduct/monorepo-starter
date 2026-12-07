import {
  formatFiles,
  runTasksInSerial,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import * as path from 'path';
import { readManifest } from '../../utils/manifest-file';
import {
  addProjectDependencies,
  addTargets,
  allowBuildScript,
  assertSelected,
  createPlatformLibrary,
  ignoreInGit,
  ignoreUnimportedDependencies,
  linkServerProjects,
  logScaffoldCommand,
  platformLibRoot,
  renderServerFiles,
} from '../../utils/server-project';
import type { DatabaseGeneratorSchema } from './schema';

/** Timestamp of the initial migration. Fixed, so two scaffolds of one manifest are identical. */
export const INITIAL_MIGRATION_TIMESTAMP = 1796601600000;

/**
 * The migration targets run from the workspace root, so a relative
 * SQLITE_PATH means the same file to the CLI as to the API. `.env` is loaded
 * when present; variables already in the environment win.
 */
function migrationTargets(root: string, sqlite: boolean) {
  const typeorm = 'node -r @swc-node/register node_modules/typeorm/cli.js';
  const withEnv = (command: string) => `dotenv -e .env -- ${command}`;
  const dataSource = `-d ${root}/src/data-source.ts`;
  const migrations = `${root}/src/migrations`;
  const target = (...commands: string[]) => ({
    executor: 'nx:run-commands',
    cache: false,
    options: {
      cwd: '{workspaceRoot}',
      ...(commands.length === 1
        ? { command: commands[0] }
        : { commands, parallel: false }),
      env: { SWC_NODE_PROJECT: `${root}/tsconfig.lib.json` },
    },
  });
  const run = withEnv(`${typeorm} migration:run ${dataSource}`);
  return {
    'migration:create': target(
      `${typeorm} migration:create ${migrations}/{args.name}`,
    ),
    'migration:generate': target(
      withEnv(
        `${typeorm} migration:generate ${migrations}/{args.name} ${dataSource} -p`,
      ),
    ),
    // SQLite has no managed snapshots: the file is copied before every run.
    'migration:run': sqlite
      ? target(withEnv(`node ${root}/scripts/backup-sqlite.mjs`), run)
      : target(run),
    'migration:revert': target(
      withEnv(`${typeorm} migration:revert ${dataSource}`),
    ),
    'migration:show': target(
      withEnv(`${typeorm} migration:show ${dataSource}`),
    ),
  };
}

/** `libs/platform/database`: TypeORM, migrations only, never synchronised. */
export async function databaseGenerator(
  tree: Tree,
  options: DatabaseGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  assertSelected(
    manifest.database !== 'none',
    'database',
    'a database (postgres or sqlite)',
  );
  const sqlite = manifest.database === 'sqlite';
  const driver = sqlite ? 'better-sqlite3' : 'pg';
  const root = platformLibRoot('database');
  const tasks: GeneratorCallback[] = [];

  tasks.push(await createPlatformLibrary(tree, manifest, 'database'));
  renderServerFiles(tree, manifest, path.join(__dirname, 'files/common'), root);
  renderServerFiles(
    tree,
    manifest,
    path.join(__dirname, sqlite ? 'files/sqlite' : 'files/postgres'),
    root,
    { timestamp: INITIAL_MIGRATION_TIMESTAMP },
  );

  tasks.push(
    addProjectDependencies(tree, root, {
      dependencies: [
        '@nestjs/common',
        '@nestjs/config',
        '@nestjs/typeorm',
        'typeorm',
        'tslib',
        driver,
      ],
      // The migration targets load .env with dotenv-cli.
      devDependencies: ['dotenv-cli'],
    }),
  );
  // TypeORM loads the driver by name; nothing imports it.
  ignoreUnimportedDependencies(tree, root, [driver, 'dotenv-cli']);
  addTargets(tree, root, migrationTargets(root, sqlite));

  if (sqlite) {
    // better-sqlite3 compiles or downloads its native binding on install.
    allowBuildScript(tree, 'better-sqlite3');
    ignoreInGit(tree, '/data');
  }

  linkServerProjects(tree, manifest);
  logScaffoldCommand(tree, 'database');
  if (!options.skipFormat) await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

export default databaseGenerator;
