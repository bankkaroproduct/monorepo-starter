import {
  joinPathFragments,
  readJson,
  updateJson,
  writeJson,
  type Tree,
} from '@nx/devkit';

/**
 * Root-file edits shared by the mobile generators. Every function here is
 * additive and safe to run twice.
 */

/** `tsconfig.base.json` resolves workspace packages to source through this condition. */
export function ensureSourceCondition(tree: Tree, scope: string): void {
  if (!tree.exists('tsconfig.base.json')) return;
  const condition = `${scope}/source`;
  updateJson(tree, 'tsconfig.base.json', (json) => {
    json.compilerOptions ??= {};
    const conditions: string[] = json.compilerOptions.customConditions ?? [];
    if (!conditions.includes(condition)) {
      json.compilerOptions.customConditions = [...conditions, condition];
    }
    return json;
  });
}

/** `exports` entry for a package consumed from source: no build step between packages. */
export function sourceExport(scope: string, file = './src/index.ts') {
  return {
    [`${scope}/source`]: file,
    types: file,
    import: file,
    default: file,
  };
}

/** Adds TypeScript project references, skipping ones already present. */
export function addTsReferences(
  tree: Tree,
  tsconfigPath: string,
  paths: string[],
): void {
  if (!tree.exists(tsconfigPath)) return;
  updateJson(tree, tsconfigPath, (json) => {
    const references: { path: string }[] = json.references ?? [];
    for (const path of paths) {
      if (!references.some((reference) => reference.path === path)) {
        references.push({ path });
      }
    }
    json.references = references;
    return json;
  });
}

/** Merges compiler options into a project tsconfig. */
export function setCompilerOptions(
  tree: Tree,
  tsconfigPath: string,
  options: Record<string, unknown>,
): void {
  updateJson(tree, tsconfigPath, (json) => {
    json.compilerOptions = { ...json.compilerOptions, ...options };
    return json;
  });
}

/** Appends lines to a text file (created when missing), skipping lines already present. */
export function appendLines(
  tree: Tree,
  path: string,
  heading: string,
  lines: string[],
): void {
  const current = tree.exists(path) ? (tree.read(path, 'utf-8') ?? '') : '';
  const existing = new Set(current.split('\n').map((line) => line.trim()));
  const missing = lines.filter((line) => !existing.has(line));
  if (missing.length === 0) return;
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  const block = existing.has(heading) ? missing : ['', heading, ...missing];
  tree.write(path, `${current}${separator}${block.join('\n')}\n`);
}

/**
 * Adds a pattern to `publicHoistPattern` in `pnpm-workspace.yaml`.
 * A line edit, so the rest of the file (comments, catalog, ordering) is left alone.
 */
export function ensurePublicHoistPattern(tree: Tree, pattern: string): void {
  const path = 'pnpm-workspace.yaml';
  if (!tree.exists(path)) return;
  const content = tree.read(path, 'utf-8') ?? '';
  const lines = content.split('\n');
  const keyIndex = lines.findIndex((line) =>
    /^publicHoistPattern:\s*$/.test(line),
  );
  const entry = `  - '${pattern}'`;

  if (keyIndex === -1) {
    const separator = content.endsWith('\n') ? '' : '\n';
    tree.write(path, `${content}${separator}\npublicHoistPattern:\n${entry}\n`);
    return;
  }

  let end = keyIndex + 1;
  while (end < lines.length && /^\s+-\s/.test(lines[end])) {
    const value = lines[end]
      .replace(/^\s+-\s*/, '')
      .replace(/^['"]|['"]$/g, '');
    if (value === pattern) return;
    end++;
  }
  lines.splice(end, 0, entry);
  tree.write(path, lines.join('\n'));
}

/** Sets dependency versions in a project's package.json, keeping what is already there. */
export function setPackageDependencies(
  tree: Tree,
  projectRoot: string,
  dependencies: Record<string, string>,
  devDependencies: Record<string, string> = {},
  peerDependencies: Record<string, string> = {},
): void {
  const path = joinPathFragments(projectRoot, 'package.json');
  const json = readJson(tree, path);
  const merge = (
    current: Record<string, string> | undefined,
    added: Record<string, string>,
  ) => {
    const merged = { ...current, ...added };
    return Object.fromEntries(
      Object.entries(merged).sort(([a], [b]) => a.localeCompare(b)),
    );
  };
  if (Object.keys(dependencies).length > 0) {
    json.dependencies = merge(json.dependencies, dependencies);
  }
  if (Object.keys(devDependencies).length > 0) {
    json.devDependencies = merge(json.devDependencies, devDependencies);
  }
  if (Object.keys(peerDependencies).length > 0) {
    json.peerDependencies = merge(json.peerDependencies, peerDependencies);
  }
  writeJson(tree, path, json);
}
