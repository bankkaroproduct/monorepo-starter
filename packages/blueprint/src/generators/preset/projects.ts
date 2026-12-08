import { execSync } from 'node:child_process';
import type { GeneratorCallback, Tree } from '@nx/devkit';
import type { Manifest } from '../../manifest';
import { hasApiClient, hasMobile, hasWeb } from '../../utils/manifest-file';
import { apiGenerator } from '../api/generator';
import { apiClientGenerator } from '../api-client/generator';
import { databaseGenerator } from '../database/generator';
import { deployGenerator } from '../deploy/generator';
import { designSystemNativeGenerator } from '../design-system-native/generator';
import { designSystemWebGenerator } from '../design-system-web/generator';
import { instrumentationGenerator } from '../instrumentation/generator';
import { marketingGenerator } from '../marketing/generator';
import { mobileGenerator } from '../mobile/generator';
import { queueGenerator } from '../queue/generator';
import { redisGenerator } from '../redis/generator';
import { schemasGenerator } from '../schemas/generator';
import { storageGenerator } from '../storage/generator';
import { webAppGenerator } from '../web-app/generator';
import { workerGenerator } from '../worker/generator';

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

  const add = (task: GeneratorCallback | void): void => {
    if (task) tasks.push(task);
  };

  if (apps.api) {
    add(await schemasGenerator(tree, skipFormat));
    add(await apiGenerator(tree, skipFormat));
    if (manifest.database !== 'none') {
      add(await databaseGenerator(tree, skipFormat));
    }
    if (manifest.redis) {
      add(await redisGenerator(tree, skipFormat));
    }
    if (manifest.jobs !== 'none') {
      add(await queueGenerator(tree, skipFormat));
    }
    if (manifest.jobs === 'worker') {
      add(await workerGenerator(tree, skipFormat));
    }
    if (manifest.storage) {
      add(await storageGenerator(tree, skipFormat));
    }
    add(await deployGenerator(tree, skipFormat));
  }

  if (hasWeb(manifest) || hasMobile(manifest)) {
    // Before the apps: each one that finds packages/analytics wires its tracker.
    add(await instrumentationGenerator(tree, skipFormat));
  }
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

  if (hasMobile(manifest)) {
    add(await designSystemNativeGenerator(tree));
    add(await mobileGenerator(tree, {}));
  }

  if (hasApiClient(manifest)) {
    // The client was first generated from a placeholder. Now that the API is
    // installed, export its real description and regenerate from that.
    const root = tree.root;
    tasks.push(() => {
      for (const script of ['openapi:export', 'api-client:generate']) {
        execSync(`pnpm ${script}`, { cwd: root, stdio: 'inherit' });
      }
    });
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
