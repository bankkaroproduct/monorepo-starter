import {
  formatFiles,
  generateFiles,
  installPackagesTask,
  runTasksInSerial,
  updateJson,
  writeJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { libraryGenerator } from '@nx/js';
import { execSync } from 'node:child_process';
import * as path from 'path';
import { readManifest } from '../../utils/manifest-file';
import {
  API_CLIENT_ROOT,
  OUT_TSC_IGNORE,
  addRootScripts,
  ensureSourceCondition,
  patchFile,
  pinDeclaredDependencies,
  setDependencies,
  sourceCondition,
} from '../../utils/web-workspace';
import { webVersions } from '../../versions/web';
import type { ApiClientGeneratorSchema } from './schema';

export const OPENAPI_FILE = `${API_CLIENT_ROOT}/openapi.json`;
const CI_WORKFLOW = '.github/workflows/ci.yml';
const CHECK_STEP = '      - run: pnpm api-client:check';

/**
 * The document Orval reads until the API's `openapi:export` script writes the real one.
 * It describes the one route every generated API has, so the client compiles on its own.
 */
function placeholderOpenApi(projectName: string) {
  return {
    openapi: '3.0.0',
    info: { title: `${projectName} API`, version: '0.0.0' },
    tags: [{ name: 'health' }],
    paths: {
      '/health/live': {
        get: {
          operationId: 'live',
          tags: ['health'],
          summary: 'Liveness probe',
          responses: {
            '200': {
              description: 'The API process is running.',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { status: { type: 'string' } },
                    required: ['status'],
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}

/** Adds the contract freshness step to the CI workflow the preset wrote, once. */
function addCheckToCi(tree: Tree): void {
  const workflow = tree.read(CI_WORKFLOW, 'utf-8');
  if (!workflow || workflow.includes('api-client:check')) return;
  tree.write(CI_WORKFLOW, `${workflow.trimEnd()}\n${CHECK_STEP}\n`);
}

export async function apiClientGenerator(
  tree: Tree,
  options: ApiClientGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  const condition = sourceCondition(manifest);
  const importPath = `${manifest.scope}/api-client`;
  const tasks: GeneratorCallback[] = [];

  ensureSourceCondition(tree, manifest);

  tasks.push(
    await libraryGenerator(tree, {
      directory: API_CLIENT_ROOT,
      name: 'api-client',
      importPath,
      bundler: 'tsc',
      linter: 'eslint',
      unitTestRunner: 'vitest',
      testEnvironment: 'node',
      tags: 'scope:shared,type:lib',
      minimal: true,
      useProjectJson: false,
      skipFormat: true,
    }),
  );

  // Nx writes some files unformatted; format them so the edits below find their anchors.
  await formatFiles(tree);

  tree.delete(`${API_CLIENT_ROOT}/src/lib`);
  generateFiles(tree, path.join(__dirname, 'files', 'root'), '.', {
    ...manifest,
    tmpl: '',
  });
  generateFiles(
    tree,
    path.join(__dirname, 'files', 'project'),
    API_CLIENT_ROOT,
    {
      ...manifest,
      importPath,
      tmpl: '',
    },
  );

  if (!tree.exists(OPENAPI_FILE)) {
    writeJson(tree, OPENAPI_FILE, placeholderOpenApi(manifest.name));
  }

  updateJson(tree, `${API_CLIENT_ROOT}/package.json`, (json) => {
    json.exports = {
      './package.json': './package.json',
      '.': {
        [condition]: './src/index.ts',
        types: './dist/index.d.ts',
        import: './dist/index.js',
        default: './dist/index.js',
      },
    };
    // The generated hooks import React Query; the app that renders them provides it.
    const major = webVersions['@tanstack/react-query'].split('.')[0];
    json.peerDependencies = {
      ...json.peerDependencies,
      '@tanstack/react-query': `^${major}.0.0`,
    };
    return json;
  });

  // Generated code is never edited by hand, so it is not linted either.
  patchFile(tree, `${API_CLIENT_ROOT}/eslint.config.mjs`, [
    [OUT_TSC_IGNORE, "ignores: ['**/out-tsc', 'src/generated/**']"],
  ]);

  pinDeclaredDependencies(tree, 'package.json');
  setDependencies(tree, 'package.json', ['@tanstack/react-query'], ['orval']);
  addRootScripts(tree, {
    'api-client:generate': `node ${API_CLIENT_ROOT}/scripts/generate.mjs`,
    'api-client:check': `node ${API_CLIENT_ROOT}/scripts/generate.mjs --check`,
  });
  addCheckToCi(tree);

  if (!options.skipFormat) {
    await formatFiles(tree);
  }
  // Workspace packages are linked by the install, even when the root package.json did not change.
  tasks.push(() => installPackagesTask(tree, true));

  if (!options.skipGenerate) {
    // Runs after the install: writes src/generated from the committed openapi.json.
    // Orval only; exporting the document from the API is the `api-client:generate` script.
    tasks.push(() => {
      execSync('pnpm exec orval --config orval.config.ts', {
        cwd: tree.root,
        stdio: 'inherit',
      });
    });
  }

  return runTasksInSerial(...tasks);
}

export default apiClientGenerator;
