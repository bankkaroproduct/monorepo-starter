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
