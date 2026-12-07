import {
  formatFiles,
  runTasksInSerial,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import * as path from 'path';
import { hasApiClient, readManifest } from '../../utils/manifest-file';
import {
  addProjectDependencies,
  addRootScripts,
  ensureScriptRunner,
  addTargets,
  API_ROOT,
  assertSelected,
  createPlatformLibrary,
  createServerApp,
  ignoreInGit,
  linkServerProjects,
  logScaffoldCommand,
  platformLibRoot,
  renderServerFiles,
} from '../../utils/server-project';
import type { ApiGeneratorSchema } from './schema';

/** Sentry setup, event scrubbing and logging: the same in the API and the worker. */
export const SHARED_APP_FILES = path.join(__dirname, 'files/shared');

function deleteWhen(tree: Tree, condition: boolean, ...files: string[]): void {
  if (!condition) return;
  for (const file of files) tree.delete(file);
}

/**
 * `apps/api` and `libs/platform/config`. AppModule and the env schema are
 * rendered from the manifest with the selected platform libraries already
 * wired in; the library generators only create the libraries.
 */
export async function apiGenerator(
  tree: Tree,
  options: ApiGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  assertSelected(manifest.apps.api, 'api', 'an API');
  const hasDatabase = manifest.database !== 'none';
  const hasJobs = manifest.jobs !== 'none';
  const exportOpenApi = hasApiClient(manifest);
  const tasks: GeneratorCallback[] = [];
  tasks.push(ensureScriptRunner(tree));

  // libs/platform/config
  const configRoot = platformLibRoot('config');
  tasks.push(await createPlatformLibrary(tree, manifest, 'config'));
  renderServerFiles(
    tree,
    manifest,
    path.join(__dirname, 'files/config'),
    configRoot,
  );
  tasks.push(
    addProjectDependencies(tree, configRoot, {
      dependencies: ['@nestjs/common', '@nestjs/config', 'zod', 'tslib'],
    }),
  );

  // apps/api
  tasks.push(await createServerApp(tree, manifest, 'api'));
  renderServerFiles(tree, manifest, SHARED_APP_FILES, API_ROOT);
  renderServerFiles(
    tree,
    manifest,
    path.join(__dirname, 'files/api'),
    API_ROOT,
  );
  deleteWhen(tree, !hasDatabase, `${API_ROOT}/src/items/items.repository.ts`);
  deleteWhen(
    tree,
    !manifest.redis,
    `${API_ROOT}/src/common/redis-throttler.storage.ts`,
    `${API_ROOT}/src/common/redis-throttler.storage.spec.ts`,
  );

  tasks.push(
    addProjectDependencies(tree, API_ROOT, {
      dependencies: [
        '@nestjs/common',
        '@nestjs/config',
        '@nestjs/core',
        '@nestjs/platform-express',
        '@nestjs/swagger',
        '@nestjs/terminus',
        '@nestjs/throttler',
        '@sentry/nestjs',
        'class-transformer',
        'class-validator',
        'helmet',
        'nestjs-pino',
        'pino',
        'pino-http',
        'reflect-metadata',
        'rxjs',
        'tslib',
        ...(hasDatabase ? ['@nestjs/typeorm', 'typeorm'] : []),
        ...(hasJobs ? ['@nestjs/bullmq', 'bullmq'] : []),
      ],
      devDependencies: ['@nestjs/testing', 'pino-pretty'],
    }),
  );

  if (exportOpenApi) {
    renderServerFiles(
      tree,
      manifest,
      path.join(__dirname, 'files/openapi'),
      '.',
    );
    addTargets(tree, API_ROOT, {
      'openapi-export': {
        executor: 'nx:run-commands',
        cache: false,
        // The script loads workspace libraries through their package exports, so they must be built.
        dependsOn: ['^build'],
        options: {
          cwd: '{workspaceRoot}',
          command: 'node -r @swc-node/register tools/scripts/export-openapi.ts',
          env: { SWC_NODE_PROJECT: `${API_ROOT}/tsconfig.app.json` },
        },
      },
    });
    addRootScripts(tree, { 'openapi:export': 'nx run api:openapi-export' });
  }

  ignoreInGit(tree, '.env');
  linkServerProjects(tree, manifest);
  logScaffoldCommand(tree, 'api');
  if (!options.skipFormat) await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

export default apiGenerator;
