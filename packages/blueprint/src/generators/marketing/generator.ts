import {
  formatFiles,
  generateFiles,
  installPackagesTask,
  runTasksInSerial,
  updateJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { applicationGenerator } from '@nx/next';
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
import type { MarketingGeneratorSchema } from './schema';

export const MARKETING_ROOT = 'apps/marketing';
/** Next to the SPA ports (4200 platform, 4201 admin) and clear of the API (3000). */
export const MARKETING_PORT = 4202;

function titleCase(name: string): string {
  return name
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export async function marketingGenerator(
  tree: Tree,
  options: MarketingGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  if (!manifest.apps.marketing) {
    throw new Error(
      'blueprint.json does not select the marketing site. Change the manifest through the preset generator first.',
    );
  }

  const hasApi = hasApiClient(manifest);
  const condition = sourceCondition(manifest);
  const designSystem = `${manifest.scope}/design-system`;
  const apiClient = `${manifest.scope}/api-client`;
  const hasAnalytics = tree.exists(`${ANALYTICS_ROOT}/package.json`);
  const analytics = `${manifest.scope}/analytics`;
  const tasks: GeneratorCallback[] = [];

  requireProject(tree, DESIGN_SYSTEM_ROOT, 'design-system-web');
  if (hasApi) requireProject(tree, API_CLIENT_ROOT, 'api-client');

  ensureSourceCondition(tree, manifest);

  tasks.push(
    await applicationGenerator(tree, {
      directory: MARKETING_ROOT,
      name: 'marketing',
      appDir: true,
      src: true,
      linter: 'eslint',
      unitTestRunner: 'vitest',
      e2eTestRunner: 'none',
      style: 'css',
      tags: 'scope:web,type:app',
      useProjectJson: false,
      skipFormat: true,
    }),
  );

  // Nx writes some files unformatted; format them so the edits below find their anchors.
  await formatFiles(tree);

  // The Nx starter page, its CSS and the example API route are replaced by the templates.
  for (const file of [
    'src/app/global.css',
    'src/app/page.module.css',
    'src/app/api/hello/route.ts',
    'public/.gitkeep',
  ]) {
    if (tree.exists(`${MARKETING_ROOT}/${file}`)) {
      tree.delete(`${MARKETING_ROOT}/${file}`);
    }
  }
  generateFiles(tree, path.join(__dirname, 'files'), MARKETING_ROOT, {
    ...manifest,
    siteName: titleCase(manifest.name),
    hasApi,
    designSystem,
    apiClient,
    hasAnalytics,
    analytics,
    analyticsRoot: ANALYTICS_ROOT,
    condition,
    port: MARKETING_PORT,
    designSystemRoot: DESIGN_SYSTEM_ROOT,
    tmpl: '',
  });
  if (!hasAnalytics) tree.delete(`${MARKETING_ROOT}/src/lib/analytics.ts`);
  if (!hasApi) {
    tree.delete(`${MARKETING_ROOT}/src/app/providers.tsx`);
    tree.delete(`${MARKETING_ROOT}/src/app/api-status.tsx`);
  }

  // Tests resolve workspace packages to their TypeScript source, like the app does.
  patchFile(tree, `${MARKETING_ROOT}/vitest.config.mts`, [
    [
      '  resolve: {\n',
      `  resolve: {\n    conditions: ['${condition}', 'module', 'browser', 'development|production'],\n`,
    ],
  ]);

  const workspacePackages = hasApi ? [designSystem, apiClient] : [designSystem];
  if (hasAnalytics) workspacePackages.push(analytics);
  updateJson(tree, `${MARKETING_ROOT}/package.json`, (json) => {
    // The inferred `next dev` / `next start` targets, on this app's own port.
    json.nx.targets = {
      ...json.nx.targets,
      dev: {
        options: { args: ['--port', String(MARKETING_PORT)] },
        // The API client is read from its built output (see next.config.js).
        ...(hasApi ? { dependsOn: ['^build'] } : {}),
      },
      start: { options: { args: ['--port', String(MARKETING_PORT)] } },
    };
    return json;
  });
  addWorkspaceDependencies(
    tree,
    `${MARKETING_ROOT}/package.json`,
    workspacePackages,
  );
  setDependencies(tree, `${MARKETING_ROOT}/package.json`, [
    'next',
    'react',
    'react-dom',
    '@openobserve/browser-logs',
    ...(hasApi ? ['@tanstack/react-query'] : []),
  ]);
  // A project with a single tsconfig.json references the other project's directory
  // (that is what `nx sync` writes for it).
  const references = [`../../${DESIGN_SYSTEM_ROOT}`];
  if (hasApi) references.push(`../../${API_CLIENT_ROOT}`);
  if (hasAnalytics) references.push(`../../${ANALYTICS_ROOT}`);
  addProjectReferences(tree, `${MARKETING_ROOT}/tsconfig.json`, references);

  pinDeclaredDependencies(tree, 'package.json');
  setDependencies(
    tree,
    'package.json',
    ['react', 'react-dom', 'tailwindcss'],
    ['@tailwindcss/postcss'],
  );

  // Next.js rewrites this file on every build, so it is not tracked or formatted.
  tree.delete(`${MARKETING_ROOT}/next-env.d.ts`);
  for (const ignoreFile of ['.gitignore', '.prettierignore']) {
    const current = tree.exists(ignoreFile)
      ? (tree.read(ignoreFile, 'utf-8') ?? '')
      : '';
    if (!current.includes('next-env.d.ts')) {
      tree.write(ignoreFile, `${current.replace(/\n*$/, '\n')}next-env.d.ts\n`);
    }
  }

  if (!options.skipFormat) {
    await formatFiles(tree);
  }
  // Workspace packages are linked by the install, even when the root package.json did not change.
  tasks.push(() => installPackagesTask(tree, true));
  return runTasksInSerial(...tasks);
}

export default marketingGenerator;
