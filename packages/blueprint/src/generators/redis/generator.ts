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
  createPlatformLibrary,
  linkServerProjects,
  logScaffoldCommand,
  platformLibRoot,
  renderServerFiles,
} from '../../utils/server-project';
import type { RedisGeneratorSchema } from './schema';

/** `libs/platform/redis`: one shared ioredis client, its health indicator and its shutdown. */
export async function redisGenerator(
  tree: Tree,
  options: RedisGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  assertSelected(manifest.redis, 'redis', 'Redis');
  const root = platformLibRoot('redis');
  const tasks: GeneratorCallback[] = [];

  tasks.push(await createPlatformLibrary(tree, manifest, 'redis'));
  renderServerFiles(tree, manifest, path.join(__dirname, 'files'), root);
  tasks.push(
    addProjectDependencies(tree, root, {
      dependencies: [
        '@nestjs/common',
        '@nestjs/config',
        '@nestjs/terminus',
        'ioredis',
        'tslib',
      ],
    }),
  );

  linkServerProjects(tree, manifest);
  logScaffoldCommand(tree, 'redis');
  if (!options.skipFormat) await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

export default redisGenerator;
