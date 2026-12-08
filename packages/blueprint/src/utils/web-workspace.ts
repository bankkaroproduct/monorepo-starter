import { readJson, updateJson, type Tree } from '@nx/devkit';
import type { Manifest } from '../manifest';
import { webVersions } from '../versions/web';

/** Helpers shared by the web generators (api-client, design-system-web, web-app, marketing). */

export const API_CLIENT_ROOT = 'packages/api-client';
export const ANALYTICS_ROOT = 'packages/analytics';
export const DESIGN_SYSTEM_ROOT = 'packages/design-system/web';

/**
 * The ignore entry Nx writes into a library's eslint.config.mjs. Nx builds that file
 * from an AST, so its whitespace is not fixed until the file is formatted.
 */
export const OUT_TSC_IGNORE = /ignores:\s*\[\s*['"]\*\*\/out-tsc['"]\s*,?\s*\]/;

/** The export condition workspace packages use to expose their TypeScript source. */
export function sourceCondition(manifest: Manifest): string {
  return `${manifest.scope}/source`;
}

/**
 * Makes `@<scope>/source` the workspace's custom condition before an Nx generator runs.
 * Nx derives the condition it writes into new packages from the root package name, which
 * the `ts` preset template leaves as `@org/source`. Safe to run more than once.
 */
export function ensureSourceCondition(tree: Tree, manifest: Manifest): void {
  const condition = sourceCondition(manifest);
  updateJson(tree, 'package.json', (json) => {
    if (!json.name || json.name === '@org/source') {
      json.name = condition;
    }
    return json;
  });
  if (tree.exists('tsconfig.base.json')) {
    updateJson(tree, 'tsconfig.base.json', (json) => {
      json.compilerOptions ??= {};
      const existing: string[] = json.compilerOptions.customConditions ?? [];
      const kept = existing.filter(
        (name) => name !== '@org/source' && name !== condition,
      );
      json.compilerOptions.customConditions = [condition, ...kept];
      return json;
    });
  }
}

function version(name: string): string {
  const pinned = webVersions[name];
  if (!pinned) {
    throw new Error(
      `${name} has no entry in src/versions/web.ts. Add it (npm view ${name} version) before using it in a generator.`,
    );
  }
  return pinned;
}

function sortKeys(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).sort(([a], [b]) => a.localeCompare(b)),
  );
}

/**
 * Declares dependencies in a package.json at the catalog version, replacing whatever
 * range an Nx generator wrote for the same package. A package listed here is moved to
 * the requested section so it is never declared twice.
 */
export function setDependencies(
  tree: Tree,
  packageJsonPath: string,
  dependencies: string[],
  devDependencies: string[] = [],
): void {
  updateJson(tree, packageJsonPath, (json) => {
    const deps: Record<string, string> = json.dependencies ?? {};
    const devDeps: Record<string, string> = json.devDependencies ?? {};
    for (const name of dependencies) {
      delete devDeps[name];
      deps[name] = version(name);
    }
    for (const name of devDependencies) {
      delete deps[name];
      devDeps[name] = version(name);
    }
    if (Object.keys(deps).length > 0) json.dependencies = sortKeys(deps);
    if (Object.keys(devDeps).length > 0) {
      json.devDependencies = sortKeys(devDeps);
    }
    return json;
  });
}

/**
 * Moves every package an Nx generator already declared in this package.json to the
 * catalog version, without adding anything.
 */
export function pinDeclaredDependencies(
  tree: Tree,
  packageJsonPath: string,
): void {
  updateJson(tree, packageJsonPath, (json) => {
    for (const section of ['dependencies', 'devDependencies'] as const) {
      const declared: Record<string, string> | undefined = json[section];
      if (!declared) continue;
      for (const name of Object.keys(declared)) {
        if (webVersions[name]) declared[name] = webVersions[name];
      }
    }
    return json;
  });
}

/** Adds `workspace:*` dependencies on other packages of this workspace. */
export function addWorkspaceDependencies(
  tree: Tree,
  packageJsonPath: string,
  packageNames: string[],
): void {
  updateJson(tree, packageJsonPath, (json) => {
    const deps: Record<string, string> = json.dependencies ?? {};
    for (const name of packageNames) deps[name] = 'workspace:*';
    json.dependencies = sortKeys(deps);
    return json;
  });
}

/**
 * Adds TypeScript project references (what `nx sync` would write), so a freshly
 * generated workspace is already in sync.
 */
export function addProjectReferences(
  tree: Tree,
  tsconfigPath: string,
  referencePaths: string[],
): void {
  updateJson(tree, tsconfigPath, (json) => {
    const references: { path: string }[] = json.references ?? [];
    for (const path of referencePaths) {
      if (!references.some((reference) => reference.path === path)) {
        references.push({ path });
      }
    }
    json.references = references;
    return json;
  });
}

/** Adds root package.json scripts without overwriting ones that already exist. */
export function addRootScripts(
  tree: Tree,
  scripts: Record<string, string>,
): void {
  updateJson(tree, 'package.json', (json) => {
    json.scripts ??= {};
    for (const [name, command] of Object.entries(scripts)) {
      json.scripts[name] ??= command;
    }
    return json;
  });
}

/**
 * Applies exact-string edits to a file an Nx generator wrote. Throws when an anchor is
 * missing, so a change in the Nx template is noticed instead of silently skipped.
 */
export function patchFile(
  tree: Tree,
  filePath: string,
  edits: [search: string | RegExp, replacement: string][],
): void {
  let content = tree.read(filePath, 'utf-8');
  if (content === null) {
    throw new Error(`${filePath} was expected from the Nx generator.`);
  }
  for (const [search, replacement] of edits) {
    const found =
      typeof search === 'string'
        ? content.includes(search)
        : search.test(content);
    if (!found) {
      throw new Error(
        `Could not find ${String(search)} in ${filePath}; the Nx template this generator builds on has changed.`,
      );
    }
    content = content.replace(search, () => replacement);
  }
  tree.write(filePath, content);
}

export function requireProject(
  tree: Tree,
  root: string,
  generator: string,
): void {
  if (!tree.exists(`${root}/package.json`)) {
    throw new Error(
      `${root} does not exist. Run the ${generator} generator first.`,
    );
  }
}

export function packageName(tree: Tree, root: string): string {
  return readJson<{ name: string }>(tree, `${root}/package.json`).name;
}
