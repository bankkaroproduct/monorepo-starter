import { readJson, type Tree } from '@nx/devkit';
import type { Manifest } from '../manifest';

export const MANIFEST_FILE = 'blueprint.json';

/** Reads the manifest the preset generator wrote. Every other generator starts here. */
export function readManifest(tree: Tree): Manifest {
  if (!tree.exists(MANIFEST_FILE)) {
    throw new Error(
      `${MANIFEST_FILE} not found. Run the preset generator first; it records what this project selected.`,
    );
  }
  return readJson<Manifest>(tree, MANIFEST_FILE);
}

export function hasWeb(manifest: Manifest): boolean {
  const { apps } = manifest;
  return apps.platform || apps.admin || apps.marketing;
}

export function hasMobile(manifest: Manifest): boolean {
  return manifest.apps.mobile !== false;
}

/** True when something consumes the API over HTTP, so a generated client is needed. */
export function hasApiClient(manifest: Manifest): boolean {
  return manifest.apps.api && (hasWeb(manifest) || hasMobile(manifest));
}
