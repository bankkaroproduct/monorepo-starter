import {
  formatFiles,
  runTasksInSerial,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import * as path from 'path';
import { readManifest } from '../../utils/manifest-file';
import {
  addProjectDependencies,
  assertSelected,
  createServerApp,
  linkServerProjects,
  logScaffoldCommand,
  renderServerFiles,
  WORKER_ROOT,
} from '../../utils/server-project';
import { SHARED_APP_FILES } from '../api/generator';
import { generateJobProcessors } from '../queue/generator';
import type { WorkerGeneratorSchema } from './schema';

/**
 * `apps/worker`: a second NestJS app with its own port and health endpoints
 * that runs the queue processors. The API only adds jobs.
 */
export async function workerGenerator(
  tree: Tree,
  options: WorkerGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  assertSelected(manifest.jobs === 'worker', 'worker', 'jobs: "worker"');
  const hasDatabase = manifest.database !== 'none';
  const tasks: GeneratorCallback[] = [];

  tasks.push(await createServerApp(tree, manifest, 'worker'));
  renderServerFiles(tree, manifest, SHARED_APP_FILES, WORKER_ROOT, {
    service: 'worker',
  });
  renderServerFiles(tree, manifest, path.join(__dirname, 'files'), WORKER_ROOT);
  generateJobProcessors(tree, manifest, WORKER_ROOT);

  tasks.push(
    addProjectDependencies(tree, WORKER_ROOT, {
      dependencies: [
        '@nestjs/bullmq',
        '@nestjs/common',
        '@nestjs/config',
        '@nestjs/core',
        '@nestjs/platform-express',
        '@nestjs/terminus',
        'bullmq',
        'helmet',
        'nestjs-pino',
        'pino',
        'pino-http',
        'reflect-metadata',
        'rxjs',
        'tslib',
        ...(hasDatabase ? ['@nestjs/typeorm', 'typeorm'] : []),
      ],
      devDependencies: ['@nestjs/testing', 'pino-pretty'],
    }),
  );

  linkServerProjects(tree, manifest);
  logScaffoldCommand(tree, 'worker');
  if (!options.skipFormat) await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

export default workerGenerator;
