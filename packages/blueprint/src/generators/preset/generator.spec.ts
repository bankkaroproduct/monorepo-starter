import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { readJson, type Tree } from '@nx/devkit';

import { presetGenerator } from './generator';

describe('preset generator', () => {
  let tree: Tree;

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
  });

  it('writes the manifest and baseline files for a full-stack project', async () => {
    await presetGenerator(tree, {
      skipProjects: true,
      name: 'example',
      platform: true,
      admin: true,
      mobile: 'android',
      jobs: 'worker',
    });

    expect(readJson(tree, 'blueprint.json')).toMatchObject({
      scope: '@example',
      database: 'postgres',
      jobs: 'worker',
      redis: true,
    });
    expect(tree.read('CLAUDE.md', 'utf-8')).toBe('@AGENTS.md\n');
    expect(tree.exists('.github/workflows/ci.yml')).toBe(true);

    const compose = tree.read('docker-compose.yml', 'utf-8');
    expect(compose).toContain('postgres:');
    expect(compose).toContain('redis:');

    const boundaries = tree.read('eslint.boundaries.mjs', 'utf-8');
    expect(boundaries).toContain('scope:mobile');
    expect(boundaries).toContain('scope:server');

    const agents = tree.read('AGENTS.md', 'utf-8');
    expect(agents).toContain('apps/worker');
    expect(agents).toContain('Bare React Native');
    expect(tree.read('pnpm-workspace.yaml', 'utf-8')).toContain('react-native');

    const env = tree.read('.env.example', 'utf-8');
    expect(env).toContain('OPENOBSERVE_URL=');
    expect(env).toContain('OPENOBSERVE_ORG=example');
    expect(env).not.toContain('SENTRY');

    const observability = tree.read('docs/observability.md', 'utf-8') ?? '';
    for (const expected of [
      '| `apps/api` | `server` | `api` |',
      '| `apps/worker` | `server` | `worker` |',
      '| `apps/mobile` | `_rumlog` | `mobile` |',
      '`example – production alerts`',
      '`server crashed`',
      '`client errors`',
      'CloudWatch and Zabbix',
    ]) {
      expect(observability).toContain(expected);
    }
    expect(observability).not.toContain('apps/marketing');

    const instrumentation = tree.read('docs/instrumentation.md', 'utf-8') ?? '';
    for (const expected of [
      '`apps/platform`, `apps/admin`',
      '`apps/mobile`',
      '@example/analytics',
      'CreateUserEvents',
      'journey-writer.sql',
    ]) {
      expect(instrumentation).toContain(expected);
    }
    expect(instrumentation).not.toContain('apps/marketing');
    expect(tree.read('AGENTS.md', 'utf-8')).toContain(
      'docs/instrumentation.md',
    );
  });

  it('says the table is not generated for a SQLite project, and drops the page when no app tracks events', async () => {
    await presetGenerator(tree, {
      skipProjects: true,
      name: 'tool',
      platform: true,
      database: 'sqlite',
    });
    expect(tree.read('docs/instrumentation.md', 'utf-8')).toContain(
      'the table is not generated',
    );

    const apiOnly = createTreeWithEmptyWorkspace();
    await presetGenerator(apiOnly, {
      skipProjects: true,
      name: 'svc',
      api: true,
      database: 'none',
    });
    expect(apiOnly.exists('docs/instrumentation.md')).toBe(false);
    expect(apiOnly.read('AGENTS.md', 'utf-8')).not.toContain(
      'docs/instrumentation.md',
    );
  });

  it('documents client error reporting only for a marketing-only project', async () => {
    await presetGenerator(tree, {
      skipProjects: true,
      name: 'site',
      marketing: true,
    });

    const observability = tree.read('docs/observability.md', 'utf-8') ?? '';
    expect(observability).toContain(
      '| `apps/marketing` | `_rumlog` | `marketing` |',
    );
    expect(observability).not.toContain('OPENOBSERVE_URL');
    expect(observability).not.toContain('Logging conventions (server)');
    expect(observability).not.toContain('`server errors`');
  });

  it('omits backend files for a marketing-only project', async () => {
    await presetGenerator(tree, {
      skipProjects: true,
      name: 'site',
      marketing: true,
    });

    expect(tree.exists('docker-compose.yml')).toBe(false);
    expect(tree.exists('.env.example')).toBe(false);
    const agents = tree.read('AGENTS.md', 'utf-8');
    expect(agents).not.toContain('## API');
    expect(agents).not.toContain('## Mobile');
    expect(tree.read('eslint.boundaries.mjs', 'utf-8')).not.toContain(
      'scope:server',
    );
  });

  it('keeps the scaffold log and ignores env files when run again', async () => {
    await presetGenerator(tree, {
      skipProjects: true,
      name: 'site',
      marketing: true,
    });
    tree.write('docs/development/scaffold-commands.md', 'kept\n');
    await presetGenerator(tree, {
      skipProjects: true,
      name: 'site',
      marketing: true,
    });

    expect(tree.read('docs/development/scaffold-commands.md', 'utf-8')).toBe(
      'kept\n',
    );
    const ignore = tree.read('.gitignore', 'utf-8') ?? '';
    expect(ignore.match(/^\.env$/gm)).toHaveLength(1);
    expect(ignore).toContain('!.env.example');
  });

  it('uses a file path instead of a container for SQLite', async () => {
    await presetGenerator(tree, {
      skipProjects: true,
      name: 'light',
      marketing: true,
      api: true,
      database: 'sqlite',
    });

    expect(tree.exists('docker-compose.yml')).toBe(false);
    expect(tree.read('.env.example', 'utf-8')).toContain('SQLITE_PATH');
  });
});
