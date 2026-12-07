import {
  formatFiles,
  runTasksInSerial,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import * as path from 'path';
import type { Manifest } from '../../manifest';
import { readManifest } from '../../utils/manifest-file';
import {
  addProjectDependencies,
  API_ROOT,
  assertSelected,
  createPlatformLibrary,
  logScaffoldCommand,
  linkServerProjects,
  platformLibRoot,
  renderServerFiles,
} from '../../utils/server-project';
import type { QueueGeneratorSchema } from './schema';

/**
 * Writes the example processor, its scheduler and their module into
 * `<appRoot>/src/jobs`. The same files serve both job modes: inside the API
 * (`in-process`) or inside the worker app (`worker`).
 */
export function generateJobProcessors(
  tree: Tree,
  manifest: Manifest,
  appRoot: string,
): void {
  renderServerFiles(
    tree,
    manifest,
    path.join(__dirname, 'files/processors'),
    appRoot,
  );
}

/** `libs/platform/queue`: BullMQ connection, queue names, job contracts, Bull Board. */
export async function queueGenerator(
  tree: Tree,
  options: QueueGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  assertSelected(manifest.jobs !== 'none', 'queue', 'background jobs');
  const root = platformLibRoot('queue');
  const tasks: GeneratorCallback[] = [];

  tasks.push(await createPlatformLibrary(tree, manifest, 'queue'));
  renderServerFiles(tree, manifest, path.join(__dirname, 'files/lib'), root);
  tasks.push(
    addProjectDependencies(tree, root, {
      dependencies: [
        '@bull-board/api',
        '@bull-board/express',
        '@bull-board/nestjs',
        '@nestjs/bullmq',
        '@nestjs/common',
        '@nestjs/config',
        'bullmq',
        'tslib',
        'zod',
      ],
    }),
  );

  if (manifest.jobs === 'in-process') {
    // New files only: AppModule already imports ../jobs/jobs.module.
    generateJobProcessors(tree, manifest, API_ROOT);
  }

  linkServerProjects(tree, manifest);
  logScaffoldCommand(tree, 'queue');
  if (!options.skipFormat) await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

export default queueGenerator;
