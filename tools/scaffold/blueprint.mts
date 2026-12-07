import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type * as Blueprint from '@monorepo-starter/blueprint';

export type {
  Manifest,
  ManifestInput,
  Database,
  Jobs,
} from '@monorepo-starter/blueprint';

const require = createRequire(import.meta.url);

/** Root of this clone of the starter repo. */
export const repoRoot = path.resolve(import.meta.dirname, '../..');

/** Directory of the plugin package inside this clone. */
export const pluginRoot = path.join(repoRoot, 'packages/blueprint');

export const PLUGIN_NAME = '@monorepo-starter/blueprint';

/** Version of Nx this clone is pinned to; new workspaces get the same one. */
export function nxVersion(): string {
  const pkg = JSON.parse(
    readFileSync(path.join(repoRoot, 'node_modules/nx/package.json'), 'utf8'),
  ) as { version: string };
  return pkg.version;
}

export function dependenciesInstalled(): boolean {
  return existsSync(path.join(repoRoot, 'node_modules/nx/package.json'));
}

/**
 * Compiles the plugin so the generators that run are the ones in this checkout.
 * Nx caches the build, so this is quick when nothing changed.
 */
export function buildBlueprint(): void {
  if (!dependenciesInstalled()) {
    throw new Error(
      'Dependencies are not installed in this clone. Run "pnpm install" here first.',
    );
  }
  const result = spawnSync('pnpm', ['nx', 'build', 'blueprint'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, NX_TUI: 'false' },
  });
  if (result.status !== 0) {
    throw new Error(
      `Could not build the blueprint plugin:\n${result.stdout ?? ''}${result.stderr ?? ''}`,
    );
  }
}

/** The built plugin: manifest rules, helpers and the version catalog. */
export function loadBlueprint(): typeof Blueprint {
  return require(PLUGIN_NAME) as typeof Blueprint;
}
