import {
  formatFiles,
  generateFiles,
  runTasksInSerial,
  writeJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import * as path from 'path';
import {
  resolveManifest,
  scopesFor,
  type Manifest,
  type ManifestInput,
} from '../../manifest';
import { MANIFEST_FILE } from '../../utils/manifest-file';
import { generateProjects, wireModuleBoundaries } from './projects';
import type { PresetGeneratorSchema } from './schema';

export { MANIFEST_FILE };

export async function presetGenerator(
  tree: Tree,
  options: PresetGeneratorSchema,
): Promise<GeneratorCallback> {
  const { skipProjects, ...answers } = options;
  const manifest = writeBaseline(tree, answers);

  const tasks = skipProjects ? [] : await generateProjects(tree, manifest);
  wireModuleBoundaries(tree);

  await formatFiles(tree);
  return runTasksInSerial(...tasks);
}

/** Resolves the answers and writes the files every project gets. */
export function writeBaseline(tree: Tree, options: ManifestInput): Manifest {
  const manifest = resolveManifest(options);
  const { apps } = manifest;

  writeJson(tree, MANIFEST_FILE, manifest);

  // Keep the log of commands already run when the preset is run again.
  const scaffoldLog = 'docs/development/scaffold-commands.md';
  const existingLog = tree.exists(scaffoldLog)
    ? tree.read(scaffoldLog, 'utf-8')
    : null;

  generateFiles(tree, path.join(__dirname, 'files'), '.', {
    ...manifest,
    scopes: scopesFor(manifest),
    hasWeb: apps.platform || apps.admin || apps.marketing,
    hasMobile: apps.mobile !== false,
    postgres: manifest.database === 'postgres',
    sqlite: manifest.database === 'sqlite',
    localStores: manifest.database === 'postgres' || manifest.redis,
    corsOrigins: devOrigins(manifest).join(','),
    tmpl: '',
  });

  if (existingLog !== null) {
    tree.write(scaffoldLog, existingLog);
  }
  ignoreEnvFiles(tree);

  if (manifest.database !== 'postgres' && !manifest.redis) {
    tree.delete('docker-compose.yml');
  }
  if (!apps.api) {
    tree.delete('.env.example');
  }
  if (!(apps.platform || apps.admin || apps.marketing || apps.mobile)) {
    tree.delete('docs/instrumentation.md');
  }

  return manifest;
}

/** Local dev-server origins of the selected web apps, for the API's CORS allow-list. */
function devOrigins(manifest: Manifest): string[] {
  const { apps } = manifest;
  const origins: string[] = [];
  if (apps.platform) origins.push('http://localhost:4200');
  if (apps.admin) origins.push('http://localhost:4201');
  if (apps.marketing) origins.push('http://localhost:4202');
  return origins;
}

function ignoreEnvFiles(tree: Tree): void {
  const current = tree.exists('.gitignore')
    ? (tree.read('.gitignore', 'utf-8') ?? '')
    : '';
  if (/^\.env$/m.test(current)) {
    return;
  }
  const block =
    '# Environment files hold secrets\n.env\n.env.*\n!.env.example\n';
  tree.write(
    '.gitignore',
    current === '' ? block : `${current.replace(/\n*$/, '\n\n')}${block}`,
  );
}

export default presetGenerator;
