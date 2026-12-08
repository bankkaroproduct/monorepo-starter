import {
  formatFiles,
  generateFiles,
  installPackagesTask,
  runTasksInSerial,
  updateJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { applicationGenerator } from '@nx/react';
import * as path from 'path';
import { hasApiClient, readManifest } from '../../utils/manifest-file';
import {
  ANALYTICS_ROOT,
  API_CLIENT_ROOT,
  DESIGN_SYSTEM_ROOT,
  addProjectReferences,
  addWorkspaceDependencies,
  ensureSourceCondition,
  patchFile,
  pinDeclaredDependencies,
  requireProject,
  setDependencies,
  sourceCondition,
} from '../../utils/web-workspace';
import type { WebAppGeneratorSchema } from './schema';

/** Dev and preview ports. Each app has its own so they can run side by side with the API (3000). */
export const WEB_APP_PORTS = {
  platform: { dev: 4200, preview: 4300 },
  admin: { dev: 4201, preview: 4301 },
} as const;

const TITLES = { platform: 'Platform', admin: 'Admin' } as const;

export async function webAppGenerator(
  tree: Tree,
  options: WebAppGeneratorSchema,
): Promise<GeneratorCallback> {
  const { name } = options;
  if (name !== 'platform' && name !== 'admin') {
    throw new Error(`name must be "platform" or "admin", got "${name}".`);
  }
  const manifest = readManifest(tree);
  if (!manifest.apps[name]) {
    throw new Error(
      `blueprint.json does not select the ${name} app. Change the manifest through the preset generator first.`,
    );
  }

  const appRoot = `apps/${name}`;
  const hasApi = hasApiClient(manifest);
  const condition = sourceCondition(manifest);
  const designSystem = `${manifest.scope}/design-system`;
  const apiClient = `${manifest.scope}/api-client`;
  // Present when the instrumentation generator ran first (the preset does); the app then wires its tracker.
  const hasAnalytics = tree.exists(`${ANALYTICS_ROOT}/package.json`);
  const analytics = `${manifest.scope}/analytics`;
  const ports = WEB_APP_PORTS[name];
  const tasks: GeneratorCallback[] = [];

  requireProject(tree, DESIGN_SYSTEM_ROOT, 'design-system-web');
  if (hasApi) requireProject(tree, API_CLIENT_ROOT, 'api-client');

  ensureSourceCondition(tree, manifest);

  tasks.push(
    await applicationGenerator(tree, {
      directory: appRoot,
      name,
      bundler: 'vite',
      compiler: 'swc',
      linter: 'eslint',
      unitTestRunner: 'vitest',
      e2eTestRunner: 'none',
      style: 'css',
      routing: false,
      port: ports.dev,
      tags: 'scope:web,type:app',
      useProjectJson: false,
      skipFormat: true,
    }),
  );

  // Nx writes some files unformatted; format them so the edits below find their anchors.
  await formatFiles(tree);

  // The Nx welcome screen is replaced by the router, layout and pages from the templates.
  for (const file of [
    'src/app/app.tsx',
    'src/app/app.spec.tsx',
    'src/app/app.module.css',
    'src/app/nx-welcome.tsx',
    'src/assets/.gitkeep',
  ]) {
    if (tree.exists(`${appRoot}/${file}`)) tree.delete(`${appRoot}/${file}`);
  }
  generateFiles(tree, path.join(__dirname, 'files'), appRoot, {
    ...manifest,
    appName: name,
    title: TITLES[name],
    hasApi,
    designSystem,
    apiClient,
    hasAnalytics,
    analytics,
    ports,
    tmpl: '',
  });
  if (!hasAnalytics) tree.delete(`${appRoot}/src/analytics.ts`);
  updateJson(tree, `${appRoot}/tsconfig.app.json`, (json) => {
    json.compilerOptions.lib = ['es2022', 'dom', 'dom.iterable'];
    return json;
  });

  patchFile(tree, `${appRoot}/vite.config.mts`, [
    [
      "import { defineConfig } from 'vite';",
      "import { defaultClientConditions, defineConfig } from 'vite';",
    ],
    [
      "import react from '@vitejs/plugin-react-swc';",
      "import react from '@vitejs/plugin-react-swc';\nimport tailwindcss from '@tailwindcss/vite';",
    ],
    [
      '  server: {',
      `  resolve: {\n    // Workspace packages resolve to their TypeScript source (the same condition\n    // tsconfig.base.json uses), so no package has to be built before this app runs.\n    conditions: ['${condition}', ...defaultClientConditions],\n  },\n  server: {`,
    ],
    [
      /server: \{\s*port: \d+,/,
      `server: {\n    port: ${ports.dev},\n    strictPort: true,`,
    ],
    [/preview: \{\s*port: \d+,/, `preview: {\n    port: ${ports.preview},`],
    ['plugins: [react(),', 'plugins: [react(), tailwindcss(),'],
  ]);

  const workspacePackages = hasApi ? [designSystem, apiClient] : [designSystem];
  if (hasAnalytics) workspacePackages.push(analytics);
  addWorkspaceDependencies(tree, `${appRoot}/package.json`, workspacePackages);
  const references = [`../../${DESIGN_SYSTEM_ROOT}/tsconfig.lib.json`];
  if (hasApi) references.push(`../../${API_CLIENT_ROOT}/tsconfig.lib.json`);
  if (hasAnalytics)
    references.push(`../../${ANALYTICS_ROOT}/tsconfig.lib.json`);
  addProjectReferences(tree, `${appRoot}/tsconfig.app.json`, references);

  pinDeclaredDependencies(tree, 'package.json');
  setDependencies(
    tree,
    'package.json',
    [
      'react',
      'react-dom',
      'react-router',
      '@openobserve/browser-logs',
      'tailwindcss',
      '@tanstack/react-query',
    ],
    ['@tailwindcss/vite'],
  );

  if (!options.skipFormat) {
    await formatFiles(tree);
  }
  // Workspace packages are linked by the install, even when the root package.json did not change.
  tasks.push(() => installPackagesTask(tree, true));
  return runTasksInSerial(...tasks);
}

export default webAppGenerator;
