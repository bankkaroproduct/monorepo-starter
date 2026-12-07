import {
  formatFiles,
  joinPathFragments,
  runTasksInSerial,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { libraryGenerator } from '@nx/js';
import * as path from 'path';
import { readManifest } from '../../utils/manifest-file';
import {
  addProjectDependencies,
  assertSelected,
  finishServerProject,
  linkServerProjects,
  logScaffoldCommand,
  renderServerFiles,
  SCHEMAS_ROOT,
} from '../../utils/server-project';
import type { SchemasGeneratorSchema } from './schema';

/** `packages/schemas`: Zod schemas shared by the API and its clients. */
export async function schemasGenerator(
  tree: Tree,
  options: SchemasGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  assertSelected(manifest.apps.api, 'schemas', 'an API');
  const packageName = `${manifest.scope}/schemas`;

  const tasks: GeneratorCallback[] = [];
  tasks.push(
    await libraryGenerator(tree, {
      directory: SCHEMAS_ROOT,
      name: 'schemas',
      importPath: packageName,
      bundler: 'tsc',
      linter: 'eslint',
      unitTestRunner: 'vitest',
      tags: 'scope:shared,type:lib',
      minimal: true,
      skipFormat: true,
      useProjectJson: false,
    }),
  );
  tree.delete(joinPathFragments(SCHEMAS_ROOT, 'src/lib'));
  finishServerProject(tree, manifest, SCHEMAS_ROOT, packageName, false);

  renderServerFiles(
    tree,
    manifest,
    path.join(__dirname, 'files'),
    SCHEMAS_ROOT,
  );
  tasks.push(
    addProjectDependencies(tree, SCHEMAS_ROOT, { dependencies: ['zod'] }),
  );

  linkServerProjects(tree, manifest);
  logScaffoldCommand(tree, 'schemas');
  if (!options.skipFormat) await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

export default schemasGenerator;
