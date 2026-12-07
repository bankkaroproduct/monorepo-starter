import type { GeneratorCallback, Tree } from '@nx/devkit';
import type { Manifest } from '../../manifest';
import { hasApiClient, hasWeb } from '../../utils/manifest-file';
import { apiClientGenerator } from '../api-client/generator';
import { designSystemWebGenerator } from '../design-system-web/generator';
import { marketingGenerator } from '../marketing/generator';
import { webAppGenerator } from '../web-app/generator';

/**
 * Runs every generator the manifest selects, in dependency order, on one tree.
 * The order is fixed in docs/architecture/generator-contracts.md.
 */
export async function generateProjects(
  tree: Tree,
  manifest: Manifest,
): Promise<GeneratorCallback[]> {
  const { apps } = manifest;
  const tasks: GeneratorCallback[] = [];
  const skipFormat = { skipFormat: true };

  if (hasApiClient(manifest)) {
    tasks.push(await apiClientGenerator(tree, skipFormat));
  }
  if (hasWeb(manifest)) {
    tasks.push(await designSystemWebGenerator(tree, skipFormat));
  }
  if (apps.platform) {
    tasks.push(
      await webAppGenerator(tree, { name: 'platform', ...skipFormat }),
    );
  }
  if (apps.admin) {
    tasks.push(await webAppGenerator(tree, { name: 'admin', ...skipFormat }));
  }
  if (apps.marketing) {
    tasks.push(await marketingGenerator(tree, skipFormat));
  }

  return tasks;
}

const BOUNDARIES_IMPORT =
  "import { depConstraints } from './eslint.boundaries.mjs';";

/**
 * Points the root ESLint config at eslint.boundaries.mjs, replacing the
 * allow-everything rule Nx writes by default. Safe to run more than once.
 */
export function wireModuleBoundaries(tree: Tree): void {
  const file = 'eslint.config.mjs';
  if (!tree.exists(file)) {
    return;
  }
  const current = tree.read(file, 'utf-8') ?? '';
  if (current.includes(BOUNDARIES_IMPORT)) {
    return;
  }
  const constraints = /depConstraints:\s*\[[\s\S]*?\n\s*\],\n/;
  if (!constraints.test(current)) {
    return;
  }
  tree.write(
    file,
    `${BOUNDARIES_IMPORT}\n${current.replace(constraints, 'depConstraints,\n')}`,
  );
}
