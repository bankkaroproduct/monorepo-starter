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
import type { StorageGeneratorSchema } from './schema';

/** `libs/platform/storage`: an S3 client and a small StorageService. */
export async function storageGenerator(
  tree: Tree,
  options: StorageGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  assertSelected(manifest.storage, 'storage', 'file storage');
  const root = platformLibRoot('storage');
  const tasks: GeneratorCallback[] = [];

  tasks.push(await createPlatformLibrary(tree, manifest, 'storage'));
  renderServerFiles(tree, manifest, path.join(__dirname, 'files'), root);
  tasks.push(
    addProjectDependencies(tree, root, {
      dependencies: [
        '@aws-sdk/client-s3',
        '@nestjs/common',
        '@nestjs/config',
        'tslib',
      ],
    }),
  );

  linkServerProjects(tree, manifest);
  logScaffoldCommand(tree, 'storage');
  if (!options.skipFormat) await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

export default storageGenerator;
