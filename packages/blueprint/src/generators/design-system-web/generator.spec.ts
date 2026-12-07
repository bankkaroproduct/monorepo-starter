import { readJson, type Tree } from '@nx/devkit';

import { createWebWorkspaceTree } from '../../utils/web-testing';
import { webVersions } from '../../versions/web';
import { designSystemWebGenerator } from './generator';

const ROOT = 'packages/design-system/web';

// The Nx generators these build on take several seconds each.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

describe('design-system-web generator', () => {
  let tree: Tree;

  beforeAll(async () => {
    tree = createWebWorkspaceTree({ name: 'example', marketing: true });
    await designSystemWebGenerator(tree);
  });

  it('creates the package with the source condition, style exports and tags', () => {
    const pkg = readJson(tree, `${ROOT}/package.json`);
    expect(pkg.name).toBe('@example/design-system');
    expect(pkg.exports['.']['@example/source']).toBe('./src/index.ts');
    expect(pkg.exports['./styles.css']).toBe('./src/styles/styles.css');
    expect(pkg.exports['./theme.css']).toBe('./src/styles/theme.css');
    expect(pkg.nx.tags).toEqual(['scope:web', 'type:ui']);
    expect(pkg.dependencies).toEqual({
      clsx: webVersions.clsx,
      'tailwind-merge': webVersions['tailwind-merge'],
    });
  });

  it('writes CSS-first Tailwind tokens and no tailwind.config', () => {
    const theme = tree.read(`${ROOT}/src/styles/theme.css`, 'utf-8');
    expect(theme).toContain('@theme static {');
    expect(theme).toContain('--color-primary:');
    expect(theme).toContain('--radius-md:');
    expect(theme).toContain('--font-sans:');

    const styles = tree.read(`${ROOT}/src/styles/styles.css`, 'utf-8');
    expect(styles).toContain("@import 'tailwindcss' source(none);");
    expect(styles).toContain("@import './theme.css';");
    expect(styles).toContain("@source '../';");

    const configs = tree
      .children(ROOT)
      .filter((file) => file.startsWith('tailwind.config'));
    expect(configs).toEqual([]);
  });

  it('ships cn() and no components', () => {
    expect(tree.read(`${ROOT}/src/index.ts`, 'utf-8')).toContain(
      "export { cn } from './lib/cn';",
    );
    expect(tree.exists(`${ROOT}/src/lib/cn.spec.ts`)).toBe(true);
    expect(tree.exists(`${ROOT}/src/components`)).toBe(false);

    const root = readJson(tree, 'package.json');
    const all = { ...root.dependencies, ...root.devDependencies };
    expect(Object.keys(all).filter((n) => /radix|shadcn/.test(n))).toEqual([]);
  });

  it('sets up Storybook with one Foundations story', () => {
    const main = tree.read(`${ROOT}/.storybook/main.ts`, 'utf-8');
    expect(main).toContain('@storybook/react-vite');
    expect(main).toContain('../src/**/*.@(mdx|stories.@(js|jsx|ts|tsx))');
    expect(tree.read(`${ROOT}/.storybook/preview.ts`, 'utf-8')).toContain(
      "import './storybook.css';",
    );
    expect(
      tree.read(`${ROOT}/src/foundations/foundations.stories.tsx`, 'utf-8'),
    ).toContain("title: 'Foundations/Tokens'");

    const root = readJson(tree, 'package.json');
    expect(root.devDependencies.storybook).toBe(webVersions.storybook);
    expect(root.devDependencies['@storybook/react-vite']).toBe(
      webVersions['@storybook/react-vite'],
    );
  });

  it('runs Tailwind in the Vite config and keeps bare imports external', () => {
    const vite = tree.read(`${ROOT}/vite.config.mts`, 'utf-8');
    expect(vite).toContain("import tailwindcss from '@tailwindcss/vite';");
    expect(vite).toContain('tailwindcss(),');
    expect(vite).toContain("!id.startsWith('.') && !path.isAbsolute(id)");

    const root = readJson(tree, 'package.json');
    expect(root.dependencies.tailwindcss).toBe(webVersions.tailwindcss);
    expect(root.devDependencies['@tailwindcss/vite']).toBe(
      webVersions['@tailwindcss/vite'],
    );
  });

  it('explains in the README that all UI is built here', () => {
    expect(tree.read(`${ROOT}/README.md`, 'utf-8')).toContain(
      'Every component and every icon the web apps render is built in this package',
    );
  });
});
