/** Pure helpers for reading and rewriting the version catalog files. */

export interface CatalogEntry {
  name: string;
  /** Version as written, including any range prefix such as `^` or `~`. */
  spec: string;
}

// One `'package-name': 'version',` property per line, as Prettier formats them.
const ENTRY =
  /^(\s*)(['"]?)(@?[\w.-]+(?:\/[\w.-]+)?)\2(\s*:\s*)(['"])([^'"]+)\5/;

/** The entries of a `src/versions/<group>.ts` file. */
export function parseCatalog(source: string): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  let inside = false;
  for (const line of source.split('\n')) {
    if (!inside) {
      if (/export const \w+Versions\b.*=\s*\{\s*$/.test(line)) inside = true;
      continue;
    }
    if (/^\s*\}/.test(line)) break;
    const match = ENTRY.exec(line);
    if (match) entries.push({ name: match[3], spec: match[6] });
  }
  return entries;
}

/** Returns `source` with each listed package set to its new spec; nothing else changes. */
export function rewriteCatalog(
  source: string,
  updates: ReadonlyMap<string, string>,
): string {
  let inside = false;
  return source
    .split('\n')
    .map((line) => {
      if (!inside) {
        if (/export const \w+Versions\b.*=\s*\{\s*$/.test(line)) inside = true;
        return line;
      }
      if (/^\s*\}/.test(line)) {
        inside = false;
        return line;
      }
      const match = ENTRY.exec(line);
      const next = match && updates.get(match[3]);
      if (!match || !next) return line;
      const head = `${match[1]}${match[2]}${match[3]}${match[2]}${match[4]}${match[5]}`;
      return `${head}${next}${match[5]}${line.slice(match[0].length)}`;
    })
    .join('\n');
}

const STABLE = /^\d+\.\d+\.\d+$/;

export function isStable(version: string): boolean {
  return STABLE.test(version);
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * The version to pin: the `latest` dist-tag when it is a stable release,
 * otherwise the highest stable version published. `undefined` when the
 * package has no stable release at all.
 */
export function latestStable(
  latestTag: string | undefined,
  allVersions: readonly string[],
): string | undefined {
  if (latestTag && isStable(latestTag)) return latestTag;
  return allVersions.filter(isStable).sort(compareVersions).pop();
}

/** Keeps the range prefix (`^`, `~`, or none) of the old spec on the new version. */
export function withPrefix(oldSpec: string, version: string): string {
  const prefix = /^[\^~]/.exec(oldSpec)?.[0] ?? '';
  return `${prefix}${version}`;
}
