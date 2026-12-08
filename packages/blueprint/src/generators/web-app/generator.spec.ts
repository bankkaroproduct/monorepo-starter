import { readJson, updateJson, type Tree } from '@nx/devkit';

import { createWebWorkspaceTree } from '../../utils/web-testing';
import { webVersions } from '../../versions/web';
import { apiClientGenerator } from '../api-client/generator';
import { designSystemWebGenerator } from '../design-system-web/generator';
import { webAppGenerator } from './generator';

// The Nx generators these build on take several seconds each.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

describe('web-app generator', () => {
  describe('platform and admin with an API', () => {
    let tree: Tree;

    beforeAll(async () => {
      tree = createWebWorkspaceTree({
        name: 'example',
        platform: true,
        admin: true,
      });
      await apiClientGenerator(tree);
      await designSystemWebGenerator(tree);
      await webAppGenerator(tree, { name: 'platform' });
      await webAppGenerator(tree, { name: 'admin' });
    });

    it('creates both apps with web tags and workspace dependencies', () => {
      for (const name of ['platform', 'admin']) {
        const pkg = readJson(tree, `apps/${name}/package.json`);
        expect(pkg.name).toBe(`@example/${name}`);
        expect(pkg.nx.tags).toEqual(['scope:web', 'type:app']);
        expect(pkg.dependencies).toEqual({
          '@example/api-client': 'workspace:*',
          '@example/design-system': 'workspace:*',
        });
      }
    });

    it('gives each app its own dev and preview port', () => {
      const platform = tree.read('apps/platform/vite.config.mts', 'utf-8');
      const admin = tree.read('apps/admin/vite.config.mts', 'utf-8');
      expect(platform).toContain('port: 4200,');
      expect(platform).toContain('port: 4300,');
      expect(admin).toContain('port: 4201,');
      expect(admin).toContain('port: 4301,');
    });

    it('resolves workspace packages through the source condition and runs Tailwind', () => {
      const vite = tree.read('apps/platform/vite.config.mts', 'utf-8');
      expect(vite).toContain(
        "conditions: ['@example/source', ...defaultClientConditions],",
      );
      expect(vite).toContain(
        'plugins: [react(), tailwindcss(), nxReadySignal()]',
      );

      const styles = tree.read('apps/platform/src/styles.css', 'utf-8');
      expect(styles).toContain("@import '@example/design-system/styles.css';");
      expect(styles).toContain("@source './';");
      expect(tree.children('apps/platform')).not.toContain(
        'tailwind.config.js',
      );
    });

    it('uses a data router with lazy routes, a layout and two pages', () => {
      const router = tree.read('apps/platform/src/app/router.tsx', 'utf-8');
      expect(router).toContain('element: <AppLayout />');
      expect(router?.match(/lazy: async \(\) =>/g)).toHaveLength(2);
      expect(router).toContain("await import('../pages/home')");
      expect(router).toContain("await import('../pages/status')");

      const main = tree.read('apps/platform/src/main.tsx', 'utf-8');
      expect(main).toContain('createBrowserRouter(routes)');
      expect(main).toContain('<QueryClientProvider client={queryClient}>');
      expect(tree.exists('apps/platform/src/app/router.spec.tsx')).toBe(true);
      expect(tree.exists('apps/platform/src/app/nx-welcome.tsx')).toBe(false);
    });

    it('configures the API client from VITE_API_URL and calls a generated hook', () => {
      const main = tree.read('apps/platform/src/main.tsx', 'utf-8');
      expect(main).toContain(
        "import { configureApiClient } from '@example/api-client';",
      );
      expect(main).toContain('import.meta.env.VITE_API_URL');
      expect(
        tree.read('apps/platform/src/pages/status.tsx', 'utf-8'),
      ).toContain("import { useLive } from '@example/api-client';");
      expect(tree.read('apps/platform/.env.example', 'utf-8')).toContain(
        'VITE_API_URL=http://localhost:3000',
      );
    });

    it('initialises OpenObserve only when a client token is set, before anything else', () => {
      const instrument = tree.read('apps/platform/src/instrument.ts', 'utf-8');
      expect(instrument).toContain(
        'import.meta.env.VITE_OPENOBSERVE_CLIENT_TOKEN',
      );
      expect(instrument).toContain('if (clientToken && site) {');
      expect(instrument).toContain("service: 'platform'");
      const main = tree.read('apps/platform/src/main.tsx', 'utf-8') ?? '';
      expect(main.indexOf("import './instrument';")).toBeLessThan(
        main.indexOf("from 'react'"),
      );
    });

    it('generates no authentication code', () => {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const child of tree.children(dir)) {
          const full = `${dir}/${child}`;
          if (tree.isFile(full)) files.push(full);
          else walk(full);
        }
      };
      walk('apps/platform/src');
      expect(files.filter((f) => /auth|login|session/i.test(f))).toEqual([]);
      expect(tree.read('apps/platform/src/main.tsx', 'utf-8')).not.toMatch(
        /^\s*getToken/m,
      );
    });

    it('adds project references and pinned root dependencies', () => {
      const tsconfig = readJson(tree, 'apps/platform/tsconfig.app.json');
      expect(tsconfig.references).toEqual([
        { path: '../../packages/design-system/web/tsconfig.lib.json' },
        { path: '../../packages/api-client/tsconfig.lib.json' },
      ]);
      expect(tsconfig.compilerOptions.lib).toEqual([
        'es2022',
        'dom',
        'dom.iterable',
      ]);

      const root = readJson(tree, 'package.json');
      for (const name of [
        'react',
        'react-dom',
        'react-router',
        '@tanstack/react-query',
        '@openobserve/browser-logs',
        'tailwindcss',
      ]) {
        expect(root.dependencies[name]).toBe(webVersions[name]);
      }
      for (const name of [
        'vite',
        'vitest',
        'jsdom',
        '@testing-library/react',
      ]) {
        expect(root.devDependencies[name]).toBe(webVersions[name]);
      }
    });
  });

  it('renders without the API client when the manifest has no API client', async () => {
    const tree = createWebWorkspaceTree({ name: 'example', platform: true });
    // Not a combination the preset produces; the template still has to hold.
    updateJson(tree, 'blueprint.json', (manifest) => {
      manifest.apps.api = false;
      return manifest;
    });
    await designSystemWebGenerator(tree);
    await webAppGenerator(tree, { name: 'platform' });

    expect(tree.read('apps/platform/src/main.tsx', 'utf-8')).not.toContain(
      'api-client',
    );
    expect(
      tree.read('apps/platform/src/pages/status.tsx', 'utf-8'),
    ).not.toContain('useLive');
    expect(readJson(tree, 'apps/platform/package.json').dependencies).toEqual({
      '@example/design-system': 'workspace:*',
    });
  });

  it('refuses an app the manifest did not select', async () => {
    const tree = createWebWorkspaceTree({ name: 'example', platform: true });

    await expect(webAppGenerator(tree, { name: 'admin' })).rejects.toThrow(
      'does not select the admin app',
    );
  });

  it('asks for the design system first', async () => {
    const tree = createWebWorkspaceTree({ name: 'example', platform: true });

    await expect(webAppGenerator(tree, { name: 'platform' })).rejects.toThrow(
      'Run the design-system-web generator first',
    );
  });
});
