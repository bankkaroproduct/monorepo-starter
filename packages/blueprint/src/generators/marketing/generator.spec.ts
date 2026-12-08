import { readJson, type Tree } from '@nx/devkit';

import { createWebWorkspaceTree } from '../../utils/web-testing';
import { webVersions } from '../../versions/web';
import { apiClientGenerator } from '../api-client/generator';
import { designSystemWebGenerator } from '../design-system-web/generator';
import { marketingGenerator } from './generator';

const ROOT = 'apps/marketing';

// The Nx generators these build on take several seconds each.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

describe('marketing generator', () => {
  describe('without an API', () => {
    let tree: Tree;

    beforeAll(async () => {
      tree = createWebWorkspaceTree({ name: 'example-site', marketing: true });
      await designSystemWebGenerator(tree);
      await marketingGenerator(tree);
    });

    it('creates a Next.js App Router app with web tags and its own port', () => {
      const pkg = readJson(tree, `${ROOT}/package.json`);
      expect(pkg.name).toBe('@example-site/marketing');
      expect(pkg.nx.tags).toEqual(['scope:web', 'type:app']);
      expect(pkg.nx.targets.dev.options.args).toEqual(['--port', '4202']);
      expect(pkg.dependencies).toEqual({
        '@example-site/design-system': 'workspace:*',
        '@openobserve/browser-logs': webVersions['@openobserve/browser-logs'],
        next: webVersions.next,
        react: webVersions.react,
        'react-dom': webVersions['react-dom'],
      });
      expect(tree.exists(`${ROOT}/src/app/layout.tsx`)).toBe(true);
      expect(tree.exists(`${ROOT}/src/app/api/hello/route.ts`)).toBe(false);
    });

    it('uses CSS-first Tailwind through PostCSS and the design system', () => {
      expect(tree.read(`${ROOT}/postcss.config.mjs`, 'utf-8')).toContain(
        "'@tailwindcss/postcss': {}",
      );
      const css = tree.read(`${ROOT}/src/app/globals.css`, 'utf-8');
      expect(css).toContain(
        "@import '@example-site/design-system/styles.css';",
      );
      expect(css).toContain("@source '../';");
      expect(tree.exists(`${ROOT}/src/app/global.css`)).toBe(false);
      expect(tree.children(ROOT)).not.toContain('tailwind.config.js');
      expect(
        readJson(tree, 'package.json').devDependencies['@tailwindcss/postcss'],
      ).toBe(webVersions['@tailwindcss/postcss']);

      const pkg = readJson(tree, `${ROOT}/package.json`);
      const config = tree.read(`${ROOT}/next.config.js`, 'utf-8');
      expect(config).toContain(
        "'@example-site/design-system': '../../packages/design-system/web/src/index.ts'",
      );
      expect(config).not.toContain('api-client');
      expect(pkg.nx.targets.dev.dependsOn).toBeUndefined();
    });

    it('sets metadata on the root layout and writes sitemap and robots', () => {
      const layout = tree.read(`${ROOT}/src/app/layout.tsx`, 'utf-8');
      expect(layout).toContain('export const metadata: Metadata = {');
      expect(layout).toContain('metadataBase: new URL(siteUrl)');
      expect(layout).not.toContain('Providers');
      expect(tree.read(`${ROOT}/src/app/sitemap.ts`, 'utf-8')).toContain(
        'MetadataRoute.Sitemap',
      );
      expect(tree.read(`${ROOT}/src/app/robots.ts`, 'utf-8')).toContain(
        'MetadataRoute.Robots',
      );
      expect(tree.read(`${ROOT}/src/lib/site.ts`, 'utf-8')).toContain(
        "siteName = 'Example Site'",
      );
    });

    it('has no API client code', () => {
      expect(tree.exists(`${ROOT}/src/app/providers.tsx`)).toBe(false);
      expect(tree.exists(`${ROOT}/src/app/api-status.tsx`)).toBe(false);
      expect(tree.read(`${ROOT}/src/app/page.tsx`, 'utf-8')).not.toContain(
        'ApiStatus',
      );
      expect(tree.read(`${ROOT}/.env.example`, 'utf-8')).not.toContain(
        'API_URL',
      );
      expect(readJson(tree, `${ROOT}/tsconfig.json`).references).toEqual([
        { path: '../../packages/design-system/web' },
      ]);
    });

    it('initialises OpenObserve in the browser only when a client token is set', () => {
      const client = tree.read(
        `${ROOT}/src/instrumentation-client.ts`,
        'utf-8',
      );
      expect(client).toContain(
        'process.env.NEXT_PUBLIC_OPENOBSERVE_CLIENT_TOKEN',
      );
      expect(client).toContain('if (clientToken && site) {');
      expect(client).toContain("service: 'marketing'");
    });
  });

  describe('with an API', () => {
    let tree: Tree;

    beforeAll(async () => {
      tree = createWebWorkspaceTree({
        name: 'example',
        marketing: true,
        api: true,
      });
      await apiClientGenerator(tree);
      await designSystemWebGenerator(tree);
      await marketingGenerator(tree);
    });

    it('wires the API client and React Query', () => {
      const pkg = readJson(tree, `${ROOT}/package.json`);
      expect(pkg.dependencies['@example/api-client']).toBe('workspace:*');
      expect(pkg.dependencies['@tanstack/react-query']).toBe(
        webVersions['@tanstack/react-query'],
      );
      expect(tree.read(`${ROOT}/src/app/providers.tsx`, 'utf-8')).toContain(
        'process.env.NEXT_PUBLIC_API_URL',
      );
      expect(tree.read(`${ROOT}/src/app/api-status.tsx`, 'utf-8')).toContain(
        "import { useLive } from '@example/api-client';",
      );
      expect(tree.read(`${ROOT}/src/app/layout.tsx`, 'utf-8')).toContain(
        '<Providers>{children}</Providers>',
      );
      // Read from its built output, so the dev server builds it first.
      expect(pkg.nx.targets.dev.dependsOn).toEqual(['^build']);
      expect(readJson(tree, `${ROOT}/tsconfig.json`).references).toEqual([
        { path: '../../packages/design-system/web' },
        { path: '../../packages/api-client' },
      ]);
    });
  });

  it('refuses when the manifest has no marketing site', async () => {
    const tree = createWebWorkspaceTree({ name: 'example', platform: true });

    await expect(marketingGenerator(tree)).rejects.toThrow(
      'does not select the marketing site',
    );
  });
});
