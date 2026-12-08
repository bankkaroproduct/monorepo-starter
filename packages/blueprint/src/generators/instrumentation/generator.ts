import {
  formatFiles,
  generateFiles,
  joinPathFragments,
  runTasksInSerial,
  updateJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { libraryGenerator } from '@nx/js';
import * as path from 'path';
import { hasMobile, hasWeb, readManifest } from '../../utils/manifest-file';
import {
  assertSelected,
  finishServerProject,
  logScaffoldCommand,
  platformLibRoot,
  renderServerFiles,
} from '../../utils/server-project';
import { ANALYTICS_ROOT, patchFile } from '../../utils/web-workspace';
import { INITIAL_MIGRATION_TIMESTAMP } from '../database/generator';
import type { InstrumentationGeneratorSchema } from './schema';

/** Timestamp of the `user_events` migration: after the initial one, and fixed so two scaffolds are identical. */
export const USER_EVENTS_MIGRATION_TIMESTAMP =
  INITIAL_MIGRATION_TIMESTAMP + 60_000;

/**
 * `packages/analytics`: the user-event tracker the client apps share. With PostgreSQL it also adds the `user_events`
 * table to `libs/platform/database` and the SQL that creates the INSERT-only database user for the journey-track
 * service. The events themselves come from the product team's catalog (docs/instrumentation.md); nothing is fired
 * until an app calls `track`.
 */
export async function instrumentationGenerator(
  tree: Tree,
  options: InstrumentationGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  assertSelected(
    hasWeb(manifest) || hasMobile(manifest),
    'instrumentation',
    'a web or mobile app',
  );
  const packageName = `${manifest.scope}/analytics`;
  const tasks: GeneratorCallback[] = [];

  tasks.push(
    await libraryGenerator(tree, {
      directory: ANALYTICS_ROOT,
      name: 'analytics',
      importPath: packageName,
      bundler: 'tsc',
      linter: 'eslint',
      unitTestRunner: 'vitest',
      testEnvironment: 'node',
      tags: 'scope:shared,type:lib',
      minimal: true,
      skipFormat: true,
      useProjectJson: false,
    }),
  );
  tree.delete(joinPathFragments(ANALYTICS_ROOT, 'src/lib'));
  finishServerProject(tree, manifest, ANALYTICS_ROOT, packageName, false);
  // The tracker reads localStorage, location and the user agent, which Node's types do not describe.
  for (const tsconfig of ['tsconfig.lib.json', 'tsconfig.spec.json']) {
    const file = joinPathFragments(ANALYTICS_ROOT, tsconfig);
    if (!tree.exists(file)) continue;
    updateJson(tree, file, (json) => {
      json.compilerOptions = {
        ...json.compilerOptions,
        lib: ['es2022', 'dom'],
      };
      return json;
    });
  }
  generateFiles(tree, path.join(__dirname, 'files/package'), ANALYTICS_ROOT, {
    ...manifest,
    tmpl: '',
  });

  if (manifest.database === 'postgres') addUserEventsTable(tree, manifest);

  logScaffoldCommand(tree, 'instrumentation');
  if (!options.skipFormat) await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

/** The table, its entity (so `migration:generate` never drops it) and the writer role. Needs the database library. */
function addUserEventsTable(
  tree: Tree,
  manifest: ReturnType<typeof readManifest>,
): void {
  const root = platformLibRoot('database');
  if (!tree.exists(joinPathFragments(root, 'package.json'))) {
    throw new Error(
      `${root} does not exist. Run the database generator before the instrumentation generator.`,
    );
  }
  renderServerFiles(
    tree,
    manifest,
    path.join(__dirname, 'files/database'),
    root,
    { timestamp: USER_EVENTS_MIGRATION_TIMESTAMP },
  );
  const entities = joinPathFragments(root, 'src/lib/entities/index.ts');
  patchFile(tree, entities, [
    [
      "import { ItemEntity } from './item.entity';",
      "import { ItemEntity } from './item.entity';\nimport { UserEventEntity } from './user-event.entity';",
    ],
    [
      "export * from './item.entity';",
      "export * from './item.entity';\nexport * from './user-event.entity';",
    ],
    ['[ItemEntity]', '[ItemEntity, UserEventEntity]'],
  ]);
}

export default instrumentationGenerator;
