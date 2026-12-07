import { readJson } from '@nx/devkit';
import { createServerTestTree, readFile } from '../../utils/server-testing';
import { databaseGenerator, INITIAL_MIGRATION_TIMESTAMP } from './generator';

const ROOT = 'libs/platform/database';
const MIGRATION = `${ROOT}/src/migrations/${INITIAL_MIGRATION_TIMESTAMP}-CreateItem.ts`;

describe('database generator', { timeout: 120_000 }, () => {
  it('creates a PostgreSQL library with migration targets', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true });
    await databaseGenerator(tree, { skipFormat: true });

    const pkg = readJson(tree, `${ROOT}/package.json`);
    expect(pkg.name).toBe('@demo/platform-database');
    expect(pkg.dependencies.pg).toBeDefined();
    expect(pkg.dependencies['better-sqlite3']).toBeUndefined();
    expect(Object.keys(pkg.nx.targets).sort()).toEqual([
      'migration:create',
      'migration:generate',
      'migration:revert',
      'migration:run',
      'migration:show',
    ]);
    expect(pkg.nx.targets['migration:run'].options.command).toContain(
      `migration:run -d ${ROOT}/src/data-source.ts`,
    );

    const options = readFile(tree, `${ROOT}/src/lib/data-source-options.ts`);
    expect(options).toContain("type: 'postgres'");
    expect(options).toContain('synchronize: false');
    expect(options).toContain('migrationsRun: false');
    expect(options).toContain('new SnakeNamingStrategy()');

    const base = readFile(tree, `${ROOT}/src/lib/entities/base.entity.ts`);
    expect(base).toContain("@PrimaryGeneratedColumn('uuid')");
    expect(base).toContain("type: 'timestamptz'");

    expect(readFile(tree, MIGRATION)).toContain('TIMESTAMP WITH TIME ZONE');
    expect(readFile(tree, `${ROOT}/src/data-source.ts`)).toContain(
      "process.env['DATABASE_URL']",
    );
    const index = readFile(tree, `${ROOT}/src/index.ts`);
    for (const file of ['database.module', 'entities', 'data-source-options']) {
      expect(index).toContain(file);
    }
    expect(readFile(tree, `${ROOT}/eslint.config.mjs`)).toContain(
      "ignoredDependencies: ['pg', 'dotenv-cli']",
    );
    expect(tree.exists(`${ROOT}/scripts/backup-sqlite.mjs`)).toBe(false);
  });

  it('creates a SQLite library that backs the file up before migrating', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      database: 'sqlite',
    });
    await databaseGenerator(tree, { skipFormat: true });

    const pkg = readJson(tree, `${ROOT}/package.json`);
    expect(pkg.dependencies['better-sqlite3']).toBeDefined();
    expect(pkg.dependencies.pg).toBeUndefined();
    const run = pkg.nx.targets['migration:run'].options;
    expect(run.parallel).toBe(false);
    expect(run.commands[0]).toContain('scripts/backup-sqlite.mjs');
    expect(run.commands[1]).toContain('migration:run');

    const options = readFile(tree, `${ROOT}/src/lib/data-source-options.ts`);
    expect(options).toContain("type: 'better-sqlite3'");
    expect(options).toContain('synchronize: false');
    expect(readFile(tree, `${ROOT}/src/data-source.ts`)).toContain(
      "process.env['SQLITE_PATH']",
    );
    expect(readFile(tree, MIGRATION)).toContain('CREATE TABLE "item"');
    expect(readFile(tree, 'pnpm-workspace.yaml')).toContain(
      "onlyBuiltDependencies:\n  - 'better-sqlite3'",
    );
    expect(readFile(tree, '.gitignore')).toContain('/data');
  });

  it('never runs migrations from the app', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true });
    await databaseGenerator(tree, { skipFormat: true });

    const module = readFile(tree, `${ROOT}/src/lib/database.module.ts`);
    expect(module).not.toMatch(
      /runMigrations|migrationsRun: true|synchronize: true/,
    );
    expect(tree.children(`${ROOT}/src/migrations`)).toHaveLength(1);
  });

  it('refuses to run when no database was selected', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      database: 'none',
    });
    await expect(databaseGenerator(tree, { skipFormat: true })).rejects.toThrow(
      /needs a database/,
    );
  });
});
