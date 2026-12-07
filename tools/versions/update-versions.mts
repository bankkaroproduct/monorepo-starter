/**
 * Moves the version catalog to the latest stable release of every package.
 *
 *   pnpm update-versions            rewrite packages/blueprint/src/versions/*.ts
 *   pnpm update-versions --check    report what would change; write nothing
 *
 * "Latest stable" is the npm `latest` dist-tag, unless that tag points at a
 * prerelease, in which case the highest non-prerelease version is used.
 * The profile matrix (pnpm e2e:profiles) decides whether a bump is safe.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { pluginRoot } from '../scaffold/blueprint.mts';
import {
  latestStable,
  parseCatalog,
  rewriteCatalog,
  withPrefix,
} from './catalog.mts';

const VERSIONS_DIR = path.join(pluginRoot, 'src/versions');
const REGISTRY = (
  process.env.npm_config_registry ?? 'https://registry.npmjs.org'
).replace(/\/$/, '');

interface Change {
  group: string;
  name: string;
  from: string;
  to: string;
}

async function lookUp(name: string): Promise<string | undefined> {
  const response = await fetch(`${REGISTRY}/${name.replace('/', '%2F')}`, {
    headers: { accept: 'application/vnd.npm.install-v1+json' },
  });
  if (!response.ok) {
    throw new Error(`registry answered ${response.status}`);
  }
  const body = (await response.json()) as {
    'dist-tags'?: { latest?: string };
    versions?: Record<string, unknown>;
  };
  return latestStable(
    body['dist-tags']?.latest,
    Object.keys(body.versions ?? {}),
  );
}

async function main(): Promise<number> {
  const check = process.argv.includes('--check');
  const files = readdirSync(VERSIONS_DIR)
    .filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.spec.ts') && f !== 'index.ts',
    )
    .sort();

  const sources = new Map<string, string>();
  const names = new Set<string>();
  for (const file of files) {
    const source = readFileSync(path.join(VERSIONS_DIR, file), 'utf8');
    sources.set(file, source);
    for (const entry of parseCatalog(source)) names.add(entry.name);
  }

  const latest = new Map<string, string>();
  const errors: string[] = [];
  await Promise.all(
    [...names].map(async (name) => {
      try {
        const version = await lookUp(name);
        if (version) latest.set(name, version);
        else errors.push(`${name}: no stable release found`);
      } catch (error) {
        errors.push(`${name}: ${(error as Error).message}`);
      }
    }),
  );

  const changes: Change[] = [];
  let unchanged = 0;
  for (const [file, source] of sources) {
    const updates = new Map<string, string>();
    for (const entry of parseCatalog(source)) {
      const version = latest.get(entry.name);
      if (!version) continue;
      const spec = withPrefix(entry.spec, version);
      if (spec === entry.spec) {
        unchanged++;
        continue;
      }
      updates.set(entry.name, spec);
      changes.push({
        group: path.basename(file, '.ts'),
        name: entry.name,
        from: entry.spec,
        to: spec,
      });
    }
    if (updates.size > 0 && !check) {
      writeFileSync(
        path.join(VERSIONS_DIR, file),
        rewriteCatalog(source, updates),
      );
    }
  }

  console.log(
    `Version catalog: ${names.size} packages in ${files.length} files (${files.join(', ')})`,
  );
  if (changes.length === 0) {
    console.log('Everything is already at the latest stable release.');
  } else {
    console.log(check ? 'Would update:' : 'Updated:');
    const width = Math.max(...changes.map((c) => c.name.length));
    for (const c of changes.sort((a, b) => a.name.localeCompare(b.name))) {
      console.log(
        `  ${c.name.padEnd(width)}  ${c.from} -> ${c.to}  (${c.group})`,
      );
    }
  }
  console.log(`Unchanged: ${unchanged}`);
  if (errors.length > 0) {
    console.log('Could not check:');
    for (const error of errors.sort()) console.log(`  ${error}`);
    return 1;
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
