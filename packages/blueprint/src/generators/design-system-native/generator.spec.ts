import { readJson, type Tree } from '@nx/devkit';
import { mobileVersions } from '../../versions/mobile';
import { designSystemNativeGenerator } from './generator';
import { createBlueprintWorkspace } from './lib/testing';

const TOKENS = 'packages/design-system/tokens';
const NATIVE = 'packages/design-system/native';

describe('design-system-native generator', () => {
  let tree: Tree;

  beforeAll(async () => {
    tree = createBlueprintWorkspace({ name: 'demo-app', mobile: 'android' });
    await designSystemNativeGenerator(tree);
  }, 120_000);

  it('creates the tokens package as plain TypeScript, linked from source', () => {
    const pkg = readJson(tree, `${TOKENS}/package.json`);
    expect(pkg.name).toBe('@demo-app/design-system-tokens');
    expect(pkg.nx.tags).toEqual(['scope:shared', 'type:lib']);
    expect(pkg.exports['.']['@demo-app/source']).toBe('./src/index.ts');
    expect(pkg.dependencies ?? {}).toEqual({});

    for (const file of ['colors', 'spacing', 'radius', 'typography']) {
      expect(tree.exists(`${TOKENS}/src/lib/${file}.ts`)).toBe(true);
    }
    expect(tree.exists(`${TOKENS}/vitest.config.mts`)).toBe(true);
  });

  it('creates the native package with a preset that imports the tokens', () => {
    const pkg = readJson(tree, `${NATIVE}/package.json`);
    expect(pkg.name).toBe('@demo-app/design-system-native');
    expect(pkg.nx.tags).toEqual(['scope:mobile', 'type:ui']);
    expect(pkg.exports['./tailwind-preset']['@demo-app/source']).toBe(
      './src/tailwind-preset.ts',
    );
    expect(pkg.dependencies).toEqual({
      '@demo-app/design-system-tokens': 'workspace:*',
    });
    expect(pkg.devDependencies.nativewind).toBe(mobileVersions['nativewind']);
    expect(pkg.devDependencies['react-native']).toBe(
      mobileVersions['react-native'],
    );

    const preset = tree.read(`${NATIVE}/src/tailwind-preset.ts`, 'utf-8');
    expect(preset).toContain("from '@demo-app/design-system-tokens'");
    // Derived, not copied: no colour literal may appear in the preset.
    expect(preset).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it('ships one example component and nothing else', () => {
    const components = tree
      .children(`${NATIVE}/src/lib`)
      .filter((file) => file.endsWith('.tsx'));
    expect(components).toEqual(['Surface.tsx']);
    expect(tree.read(`${NATIVE}/src/index.ts`, 'utf-8')).toContain('Surface');
  });

  it('references the tokens project and compiles JSX', () => {
    const tsconfig = readJson(tree, `${NATIVE}/tsconfig.lib.json`);
    expect(tsconfig.compilerOptions.jsx).toBe('react-jsx');
    expect(tsconfig.compilerOptions.moduleResolution).toBe('bundler');
    expect(tsconfig.references).toContainEqual({
      path: '../tokens/tsconfig.lib.json',
    });
  });

  it('leaves no unrendered template syntax behind', () => {
    for (const root of [TOKENS, NATIVE]) {
      for (const file of listFiles(tree, root)) {
        expect(file).not.toContain('__tmpl__');
        expect(tree.read(file, 'utf-8')).not.toContain('<%');
      }
    }
  });

  it('refuses to run for a project without a mobile app', async () => {
    const webOnly = createBlueprintWorkspace({ name: 'site', marketing: true });
    await expect(designSystemNativeGenerator(webOnly)).rejects.toThrow(
      /mobile/,
    );
  });
});

function listFiles(tree: Tree, dir: string): string[] {
  return tree.children(dir).flatMap((child) => {
    const path = `${dir}/${child}`;
    return tree.isFile(path) ? [path] : listFiles(tree, path);
  });
}
