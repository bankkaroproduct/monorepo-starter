import { readJson } from '@nx/devkit';
import { createServerTestTree, readFile } from '../../utils/server-testing';
import { databaseGenerator } from '../database/generator';
import { schemasGenerator } from '../schemas/generator';
import { instrumentationGenerator } from './generator';

describe('instrumentation generator', { timeout: 120_000 }, () => {
  it('creates the tracker package, the table, its entity and the writer role for PostgreSQL', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      platform: true,
      database: 'postgres',
    });
    await schemasGenerator(tree, { skipFormat: true });
    await databaseGenerator(tree, { skipFormat: true });
    await instrumentationGenerator(tree, { skipFormat: true });

    const pkg = readJson(tree, 'packages/analytics/package.json');
    expect(pkg.name).toBe('@demo/analytics');
    expect(pkg.nx.tags).toEqual(['scope:shared', 'type:lib']);
    expect(pkg.exports['.']['@demo/source']).toBe('./src/index.ts');
    // No runtime dependency of its own: it only runs where the apps' own runtime does.
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(['tslib']);

    const tracker = readFile(tree, 'packages/analytics/src/index.ts');
    for (const expected of [
      'export function createTracker',
      'EVENT_NAME_PATTERN',
      'export function flushOnPageHide',
      "const KEY_ANONYMOUS = 'analytics.anonymous_id'",
    ]) {
      expect(tracker).toContain(expected);
    }
    expect(tree.exists('packages/analytics/src/index.spec.ts')).toBe(true);
    expect(
      readJson(tree, 'packages/analytics/tsconfig.lib.json').compilerOptions
        .lib,
    ).toEqual(['es2022', 'dom']);

    const migration = readFile(
      tree,
      'libs/platform/database/src/migrations/1796601660000-CreateUserEvents.ts',
    );
    for (const column of [
      '"event_id" uuid NOT NULL',
      '"session_id"',
      '"anonymous_id"',
      '"user_id"',
      '"utm_source"',
      '"utm_medium"',
      '"utm_campaign"',
      '"is_new_user"',
      '"properties" jsonb',
      'UNIQUE ("event_id")',
    ]) {
      expect(migration).toContain(column);
    }
    expect(migration).toContain('class CreateUserEvents1796601660000');

    const entities = readFile(
      tree,
      'libs/platform/database/src/lib/entities/index.ts',
    );
    expect(entities).toContain('[ItemEntity, UserEventEntity]');
    expect(entities).toContain("export * from './user-event.entity';");

    const sql = readFile(tree, 'libs/platform/database/sql/journey-writer.sql');
    expect(sql).toContain(
      'GRANT INSERT ON TABLE user_events TO journey_writer',
    );
    expect(sql).not.toMatch(/GRANT (ALL|SELECT|UPDATE|DELETE)/);

    expect(readFile(tree, 'docs/development/scaffold-commands.md')).toContain(
      'blueprint:instrumentation',
    );
  });

  it('creates only the tracker when there is no PostgreSQL database', async () => {
    const tree = createServerTestTree({ name: 'site', marketing: true });
    await instrumentationGenerator(tree, { skipFormat: true });
    expect(tree.exists('packages/analytics/src/index.ts')).toBe(true);
    expect(tree.exists('libs/platform/database')).toBe(false);
  });

  it('asks for the database library first when the project has PostgreSQL', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      platform: true,
      database: 'postgres',
    });
    await expect(
      instrumentationGenerator(tree, { skipFormat: true }),
    ).rejects.toThrow(/database generator/);
  });

  it('refuses to run without a client app', async () => {
    const tree = createServerTestTree({ name: 'api-only', api: true });
    await expect(
      instrumentationGenerator(tree, { skipFormat: true }),
    ).rejects.toThrow(/a web or mobile app/);
  });
});
