import {
  addDependenciesToPackageJson,
  generateFiles,
  joinPathFragments,
  updateJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { applicationGenerator, libraryGenerator } from '@nx/nest';
import { posix } from 'node:path';
import type { Manifest } from '../manifest';
import { serverVersions } from '../versions/server';

/** Tags every server project carries (blueprint-spec.md section 3). */
const SERVER_LIB_TAGS = 'scope:server,type:lib';
const SERVER_APP_TAGS = 'scope:server,type:app';

export type PlatformLib = 'config' | 'database' | 'redis' | 'queue' | 'storage';

export const SCHEMAS_ROOT = 'packages/schemas';
export const API_ROOT = 'apps/api';
export const WORKER_ROOT = 'apps/worker';

export function platformLibRoot(lib: PlatformLib): string {
  return `libs/platform/${lib}`;
}

export function platformLibPackage(
  manifest: Manifest,
  lib: PlatformLib,
): string {
  return `${manifest.scope}/platform-${lib}`;
}

/** The platform libraries the manifest selects, in the order an app module imports them. */
export function selectedPlatformLibs(manifest: Manifest): PlatformLib[] {
  const libs: PlatformLib[] = ['config'];
  if (manifest.database !== 'none') libs.push('database');
  if (manifest.redis) libs.push('redis');
  if (manifest.jobs !== 'none') libs.push('queue');
  if (manifest.storage) libs.push('storage');
  return libs;
}

/** The export condition that resolves a workspace package to its TypeScript source. */
export function sourceCondition(manifest: Manifest): string {
  return `${manifest.scope}/source`;
}

/** Template variables every server generator renders with. */
export function serverTemplateVars(manifest: Manifest) {
  return {
    ...manifest,
    postgres: manifest.database === 'postgres',
    sqlite: manifest.database === 'sqlite',
    hasDatabase: manifest.database !== 'none',
    hasJobs: manifest.jobs !== 'none',
    inProcessJobs: manifest.jobs === 'in-process',
    workerJobs: manifest.jobs === 'worker',
    sourceCondition: sourceCondition(manifest),
    tmpl: '',
  };
}

/** Renders a generator's template folder with the manifest. */
export function renderServerFiles(
  tree: Tree,
  manifest: Manifest,
  templateDir: string,
  target: string,
  extra: Record<string, unknown> = {},
): void {
  generateFiles(tree, templateDir, target, {
    ...serverTemplateVars(manifest),
    ...extra,
  });
}

/**
 * The OpenAPI export and the TypeORM CLI run TypeScript directly through
 * `node -r @swc-node/register`, so the workspace must have it installed.
 */
export function ensureScriptRunner(tree: Tree): GeneratorCallback {
  return addDependenciesToPackageJson(
    tree,
    {},
    { '@swc-node/register': version('@swc-node/register') },
  );
}

function version(name: string): string {
  const pinned = serverVersions[name];
  if (!pinned) {
    throw new Error(
      `${name} has no version in src/versions/server.ts. Add it (npm view ${name} version) before using it in a generator.`,
    );
  }
  return `^${pinned}`;
}

function sortKeys(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).sort(([a], [b]) => a.localeCompare(b)),
  );
}

export interface ProjectDependencies {
  /** npm packages, by name. Versions come from the server catalog. */
  dependencies?: string[];
  devDependencies?: string[];
}

/**
 * Declares the npm packages a project imports: in its own package.json (so
 * `@nx/dependency-checks` passes) and in the root package.json (so root
 * scripts and the TypeORM CLI resolve the same version). Safe to run twice.
 */
export function addProjectDependencies(
  tree: Tree,
  projectRoot: string,
  deps: ProjectDependencies,
): GeneratorCallback {
  const dependencies = Object.fromEntries(
    (deps.dependencies ?? []).map((name) => [name, version(name)]),
  );
  const devDependencies = Object.fromEntries(
    (deps.devDependencies ?? []).map((name) => [name, version(name)]),
  );

  updateJson(tree, joinPathFragments(projectRoot, 'package.json'), (json) => {
    json.dependencies = sortKeys({ ...json.dependencies, ...dependencies });
    if (Object.keys(devDependencies).length > 0) {
      json.devDependencies = sortKeys({
        ...json.devDependencies,
        ...devDependencies,
      });
    }
    return json;
  });

  return addDependenciesToPackageJson(tree, dependencies, devDependencies);
}

function runtimeTsconfigPath(tree: Tree, projectRoot: string): string {
  const app = joinPathFragments(projectRoot, 'tsconfig.app.json');
  return tree.exists(app)
    ? app
    : joinPathFragments(projectRoot, 'tsconfig.lib.json');
}

/** Adds `depRoot/tsconfig.lib.json` to the references of a tsconfig, once. */
function addProjectReference(
  tree: Tree,
  tsconfigPath: string,
  depRoot: string,
): void {
  const fromDir = tsconfigPath.slice(0, tsconfigPath.lastIndexOf('/'));
  // The shortest relative path, which is the form `nx sync` writes.
  const relativePath = posix.relative(
    fromDir,
    joinPathFragments(depRoot, 'tsconfig.lib.json'),
  );
  const path = relativePath.startsWith('.')
    ? relativePath
    : `./${relativePath}`;
  updateJson(tree, tsconfigPath, (json) => {
    const references: { path: string }[] = json.references ?? [];
    if (!references.some((reference) => reference.path === path)) {
      references.push({ path });
    }
    json.references = references;
    return json;
  });
}

/**
 * `tsconfig.base.json` must list the project's source condition, or TypeScript
 * resolves workspace packages to their (possibly missing) `dist` output.
 */
function ensureSourceCondition(tree: Tree, manifest: Manifest): void {
  const condition = sourceCondition(manifest);
  updateJson(tree, 'tsconfig.base.json', (json) => {
    const conditions: string[] = json.compilerOptions?.customConditions ?? [];
    if (!conditions.includes(condition)) {
      json.compilerOptions = {
        ...json.compilerOptions,
        customConditions: [...conditions, condition],
      };
    }
    return json;
  });
}

function projectExists(tree: Tree, root: string): boolean {
  return tree.exists(joinPathFragments(root, 'package.json'));
}

/**
 * Links the server projects to each other as the manifest says they depend on
 * one another: `workspace:*` in package.json and a TypeScript project
 * reference. Only projects that already exist are linked, so every server
 * generator calls this and the result is the same whatever order they run in.
 * It touches dependency lists only, never source files.
 */
export function linkServerProjects(tree: Tree, manifest: Manifest): void {
  const libs = selectedPlatformLibs(manifest).map((lib) => ({
    name: platformLibPackage(manifest, lib),
    root: platformLibRoot(lib),
  }));
  const schemas = { name: `${manifest.scope}/schemas`, root: SCHEMAS_ROOT };
  const redis = libs.filter((lib) => lib.root === platformLibRoot('redis'));
  const edges = [
    { consumer: API_ROOT, needs: [schemas, ...libs] },
    { consumer: WORKER_ROOT, needs: libs },
    { consumer: platformLibRoot('queue'), needs: redis },
  ];

  for (const { consumer, needs } of edges) {
    if (!projectExists(tree, consumer)) continue;
    const present = needs.filter((dep) => projectExists(tree, dep.root));
    if (present.length === 0) continue;
    updateJson(tree, joinPathFragments(consumer, 'package.json'), (json) => {
      json.dependencies = sortKeys({
        ...json.dependencies,
        ...Object.fromEntries(present.map((dep) => [dep.name, 'workspace:*'])),
      });
      return json;
    });
    const tsconfig = runtimeTsconfigPath(tree, consumer);
    for (const dep of present) addProjectReference(tree, tsconfig, dep.root);
  }
}

/** Pins every dependency an Nx generator declared to the catalog version. */
function pinToCatalog(record: Record<string, string> | undefined): void {
  if (!record) return;
  for (const name of Object.keys(record)) {
    if (serverVersions[name]) record[name] = `^${serverVersions[name]}`;
  }
}

/**
 * What the Nx generators leave to finish in a server project: the package name
 * and source condition under the project's scope, catalog versions, decorator
 * metadata in specs, and the source condition in Vitest so tests resolve
 * workspace packages without building them.
 */
export function finishServerProject(
  tree: Tree,
  manifest: Manifest,
  projectRoot: string,
  packageName: string,
  decorators = true,
): void {
  const condition = sourceCondition(manifest);
  ensureSourceCondition(tree, manifest);

  updateJson(tree, joinPathFragments(projectRoot, 'package.json'), (json) => {
    json.name = packageName;
    const entry = json.exports?.['.'];
    if (entry && typeof entry === 'object') {
      const rest = Object.fromEntries(
        Object.entries(entry).filter(([key]) => !key.endsWith('/source')),
      );
      json.exports['.'] = { [condition]: './src/index.ts', ...rest };
    }
    pinToCatalog(json.dependencies);
    pinToCatalog(json.devDependencies);
    return json;
  });
  updateJson(tree, 'package.json', (json) => {
    pinToCatalog(json.dependencies);
    pinToCatalog(json.devDependencies);
    return json;
  });

  const runtimeTsconfig = runtimeTsconfigPath(tree, projectRoot);
  const specTsconfig = joinPathFragments(projectRoot, 'tsconfig.spec.json');
  if (tree.exists(specTsconfig)) {
    updateJson(tree, specTsconfig, (json) => {
      if (decorators) {
        json.compilerOptions = {
          ...json.compilerOptions,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
        };
      }
      const reference = `./${runtimeTsconfig.slice(runtimeTsconfig.lastIndexOf('/') + 1)}`;
      const references: { path: string }[] = json.references ?? [];
      if (!references.some((item) => item.path === reference)) {
        references.push({ path: reference });
      }
      json.references = references;
      return json;
    });
  }

  const vitestConfig = joinPathFragments(projectRoot, 'vitest.config.mts');
  if (tree.exists(vitestConfig)) {
    const source = tree.read(vitestConfig, 'utf-8') ?? '';
    if (!source.includes('conditions:')) {
      const anchor = 'root: import.meta.dirname,';
      if (!source.includes(anchor)) {
        throw new Error(
          `${vitestConfig} is not in the shape @nx/vitest generates; cannot add the source condition.`,
        );
      }
      tree.write(
        vitestConfig,
        source.replace(
          anchor,
          `${anchor}
  // Workspace packages resolve to their TypeScript source, as in tsconfig.base.json.
  resolve: { conditions: ['${condition}'] },
  ssr: { resolve: { conditions: ['${condition}'] } },`,
        ),
      );
    }
  }
}

/**
 * Creates `libs/platform/<lib>` with `@nx/nest:library` (buildable, ESLint,
 * Vitest) and removes the placeholder module so templates supply the source.
 */
export async function createPlatformLibrary(
  tree: Tree,
  manifest: Manifest,
  lib: PlatformLib,
): Promise<GeneratorCallback> {
  const root = platformLibRoot(lib);
  const task = await libraryGenerator(tree, {
    directory: root,
    name: `platform-${lib}`,
    importPath: platformLibPackage(manifest, lib),
    buildable: true,
    linter: 'eslint',
    unitTestRunner: 'vitest',
    tags: SERVER_LIB_TAGS,
    strict: true,
    skipFormat: true,
    useProjectJson: false,
  });
  tree.delete(joinPathFragments(root, 'src/lib'));
  finishServerProject(tree, manifest, root, platformLibPackage(manifest, lib));
  return task;
}

/**
 * Creates `apps/<name>` with `@nx/nest:application` (webpack, ESLint, Vitest)
 * and removes the sample controller and service.
 */
export async function createServerApp(
  tree: Tree,
  manifest: Manifest,
  name: 'api' | 'worker',
): Promise<GeneratorCallback> {
  const root = `apps/${name}`;
  const task = await applicationGenerator(tree, {
    directory: root,
    name,
    linter: 'eslint',
    unitTestRunner: 'vitest',
    e2eTestRunner: 'none',
    tags: SERVER_APP_TAGS,
    strict: true,
    skipFormat: true,
    useProjectJson: false,
  });
  tree.delete(joinPathFragments(root, 'src/app'));
  finishServerProject(tree, manifest, root, `${manifest.scope}/${name}`);

  // tsc's declaration output must not share a folder with the webpack bundle,
  // which cleans that folder on every build.
  updateJson(tree, joinPathFragments(root, 'tsconfig.app.json'), (json) => {
    json.compilerOptions = {
      ...json.compilerOptions,
      outDir: 'out-tsc/app',
      tsBuildInfoFile: 'out-tsc/app/tsconfig.app.tsbuildinfo',
    };
    return json;
  });
  return task;
}

/** Fails early, with the fix, when a generator is run for something the manifest did not select. */
export function assertSelected(
  condition: boolean,
  generator: string,
  requirement: string,
): void {
  if (!condition) {
    throw new Error(
      `The ${generator} generator needs ${requirement} in blueprint.json. Re-run the preset with that selection instead of running this generator by hand.`,
    );
  }
}

/** Adds Nx targets to a project's package.json `nx.targets`. */
export function addTargets(
  tree: Tree,
  projectRoot: string,
  targets: Record<string, unknown>,
): void {
  updateJson(tree, joinPathFragments(projectRoot, 'package.json'), (json) => {
    json.nx = {
      ...json.nx,
      targets: { ...json.nx?.targets, ...targets },
    };
    return json;
  });
}

/** Adds root package.json scripts, keeping any a project already changed. */
export function addRootScripts(
  tree: Tree,
  scripts: Record<string, string>,
): void {
  updateJson(tree, 'package.json', (json) => {
    json.scripts = { ...scripts, ...json.scripts };
    return json;
  });
}

/**
 * Lets pnpm run the install script of a native dependency
 * (`onlyBuiltDependencies` in pnpm-workspace.yaml). Additive and safe to run twice.
 */
export function allowBuildScript(tree: Tree, packageName: string): void {
  const file = 'pnpm-workspace.yaml';
  const current = tree.exists(file) ? (tree.read(file, 'utf-8') ?? '') : '';
  const lines = current.split('\n');
  const keyIndex = lines.findIndex((line) =>
    /^onlyBuiltDependencies:\s*$/.test(line),
  );
  const entry = `  - '${packageName}'`;
  if (keyIndex === -1) {
    const body = current.trimEnd();
    tree.write(
      file,
      `${body}${body ? '\n\n' : ''}onlyBuiltDependencies:\n${entry}\n`,
    );
    return;
  }
  let end = keyIndex + 1;
  while (end < lines.length && /^\s+-\s/.test(lines[end])) end += 1;
  const listed = lines
    .slice(keyIndex + 1, end)
    .some(
      (line) => line.replace(/['"\s]/g, '').replace(/^-/, '') === packageName,
    );
  if (listed) return;
  lines.splice(end, 0, entry);
  tree.write(file, lines.join('\n'));
}

/** Adds a pattern to the root .gitignore, once. */
export function ignoreInGit(tree: Tree, pattern: string): void {
  const file = '.gitignore';
  const current = tree.exists(file) ? (tree.read(file, 'utf-8') ?? '') : '';
  if (current.split('\n').some((line) => line.trim() === pattern)) return;
  const body = current.trimEnd();
  tree.write(file, `${body}${body ? '\n' : ''}${pattern}\n`);
}

/**
 * Tells `@nx/dependency-checks` about packages a library needs at runtime but
 * never imports (a database driver TypeORM loads by name, for example).
 */
export function ignoreUnimportedDependencies(
  tree: Tree,
  projectRoot: string,
  names: string[],
): void {
  const file = joinPathFragments(projectRoot, 'eslint.config.mjs');
  const source = tree.read(file, 'utf-8') ?? '';
  if (source.includes('ignoredDependencies')) return;
  const anchor = /["']?ignoredFiles["']?\s*:\s*\[/;
  if (!anchor.test(source)) {
    throw new Error(
      `${file} is not in the shape @nx/eslint generates; cannot list ${names.join(', ')} as runtime-only dependencies.`,
    );
  }
  const list = names.map((name) => `'${name}'`).join(', ');
  tree.write(
    file,
    source.replace(
      anchor,
      (match) => `// Needed at runtime but never imported by name.
          ignoredDependencies: [${list}],
          ${match}`,
    ),
  );
}

/** Appends the generator command to the project's scaffold log, once. */
export function logScaffoldCommand(tree: Tree, generator: string): void {
  const file = 'docs/development/scaffold-commands.md';
  if (!tree.exists(file)) return;
  const command = `pnpm nx g @monorepo-starter/blueprint:${generator}`;
  const current = tree.read(file, 'utf-8') ?? '';
  if (current.includes(command)) return;
  const fence = current.lastIndexOf('```');
  if (fence === -1) {
    tree.write(file, `${current.trimEnd()}\n\n\`\`\`sh\n${command}\n\`\`\`\n`);
    return;
  }
  tree.write(
    file,
    `${current.slice(0, fence)}${command}\n${current.slice(fence)}`,
  );
}
