/**
 * Runs generators from this clone's plugin against another workspace.
 *
 * Started as a child process by `scaffold.mts` with:
 *   - cwd                    = the target workspace
 *   - NX_WORKSPACE_ROOT_PATH = the target workspace
 *   - NX_DAEMON              = false
 *
 * Nx and the plugin are loaded from THIS clone's node_modules (module
 * resolution follows this file's location, not the cwd), while every file
 * read and write goes through an Nx `FsTree` rooted at the target. This is the
 * same sequence `nx generate` performs (build tree, run generator, flush
 * changes, run the returned callback), so the target never has to install, or
 * know about, the plugin.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';

export interface GeneratorCall {
  /** Generator name as listed in the plugin's generators.json. */
  name: string;
  options: Record<string, unknown>;
}

export interface RunnerPayload {
  /** Absolute path of the plugin package (the directory holding generators.json). */
  pluginRoot: string;
  /** Generators to run, in order, against one shared tree. */
  generators: GeneratorCall[];
  /** `nx` and every `@nx/*` package in the target is pinned to this version. */
  nxVersion: string;
}

interface TreeLike {
  exists(file: string): boolean;
  read(file: string, encoding: 'utf-8'): string | null;
  write(file: string, content: string): void;
  lock(): void;
  listChanges(): { path: string; type: string }[];
}

type GeneratorFn = (
  tree: TreeLike,
  options: Record<string, unknown>,
) => unknown | Promise<unknown>;

interface SchemaLike {
  properties?: Record<string, { default?: unknown }>;
  required?: string[];
}

const require = createRequire(import.meta.url);

/** Fills in top-level schema defaults, as `nx generate` does before calling a generator. */
export function applySchemaDefaults(
  schema: SchemaLike,
  options: Record<string, unknown>,
): Record<string, unknown> {
  const result = { ...options };
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (result[key] === undefined && prop.default !== undefined) {
      result[key] = prop.default;
    }
  }
  for (const key of schema.required ?? []) {
    if (result[key] === undefined) {
      throw new Error(`Missing required option "${key}".`);
    }
  }
  return result;
}

/**
 * Pins `nx` and `@nx/*` to one version. Returns the packages that had to be
 * changed (normally none: the workspace is created with the same Nx version
 * the generators come from).
 */
export function alignNxVersions(
  pkg: Record<string, unknown>,
  version: string,
): string[] {
  const changed: string[] = [];
  for (const field of ['dependencies', 'devDependencies']) {
    const deps = pkg[field] as Record<string, string> | undefined;
    if (!deps) continue;
    for (const name of Object.keys(deps)) {
      if (
        (name === 'nx' || name.startsWith('@nx/')) &&
        deps[name] !== version
      ) {
        deps[name] = version;
        changed.push(name);
      }
    }
  }
  return changed;
}

function loadGenerator(
  pluginRoot: string,
  name: string,
): { fn: GeneratorFn; schema: SchemaLike } {
  const collection = JSON.parse(
    readFileSync(path.join(pluginRoot, 'generators.json'), 'utf8'),
  ) as {
    generators: Record<string, { factory: string; schema: string }>;
  };
  const entry = collection.generators[name];
  if (!entry) {
    throw new Error(
      `The blueprint plugin has no generator called "${name}". Available: ${Object.keys(collection.generators).join(', ')}.`,
    );
  }
  const [factoryPath, exportName] = entry.factory.split('#');
  const mod = require(path.resolve(pluginRoot, factoryPath)) as Record<
    string,
    unknown
  >;
  const fn = (mod[exportName ?? 'default'] ?? mod) as GeneratorFn;
  const schema = JSON.parse(
    readFileSync(path.resolve(pluginRoot, entry.schema), 'utf8'),
  ) as SchemaLike;
  return { fn, schema };
}

async function main(): Promise<void> {
  const payload = JSON.parse(process.argv[2]) as RunnerPayload;
  const target = realpathSync(process.cwd());

  const { workspaceRoot } = require('nx/src/utils/workspace-root') as {
    workspaceRoot: string;
  };
  if (realpathSync(workspaceRoot) !== target) {
    throw new Error(
      `Nx resolved the workspace root to ${workspaceRoot}, expected ${target}. Refusing to write.`,
    );
  }
  const { FsTree, flushChanges } = require('nx/src/generators/tree') as {
    FsTree: new (root: string, verbose: boolean, log?: string) => TreeLike;
    flushChanges: (root: string, changes: unknown[]) => void;
  };

  const tree = new FsTree(workspaceRoot, false, 'scaffold');
  const callbacks: (() => unknown)[] = [];
  for (const call of payload.generators) {
    const { fn, schema } = loadGenerator(payload.pluginRoot, call.name);
    console.log(`Running the "${call.name}" generator`);
    const result = await fn(tree, applySchemaDefaults(schema, call.options));
    if (typeof result === 'function') {
      callbacks.push(result as () => unknown);
    }
  }

  const pkg = JSON.parse(tree.read('package.json', 'utf-8') ?? '{}') as Record<
    string,
    unknown
  >;
  const realigned = alignNxVersions(pkg, payload.nxVersion);
  if (realigned.length > 0) {
    tree.write('package.json', `${JSON.stringify(pkg, null, 2)}\n`);
    console.log(`Pinned to Nx ${payload.nxVersion}: ${realigned.join(', ')}`);
  }

  tree.lock();
  const changes = tree.listChanges();
  flushChanges(workspaceRoot, changes);
  console.log(`Wrote ${changes.length} files`);

  // Callbacks are what generators return for work that needs the files on
  // disk, typically installing the packages they added.
  for (const callback of callbacks) {
    await callback();
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof Error ? (error.stack ?? error.message) : error,
    );
    process.exit(1);
  });
}
