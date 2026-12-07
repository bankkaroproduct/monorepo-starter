import { formatFiles, generateFiles, writeJson, type Tree } from '@nx/devkit';
import * as path from 'path';
import { resolveManifest, scopesFor, type Manifest } from '../../manifest';
import { MANIFEST_FILE } from '../../utils/manifest-file';
import type { PresetGeneratorSchema } from './schema';

export { MANIFEST_FILE };

export async function presetGenerator(
  tree: Tree,
  options: PresetGeneratorSchema,
): Promise<Manifest> {
  const manifest = resolveManifest(options);
  const { apps } = manifest;

  writeJson(tree, MANIFEST_FILE, manifest);

  generateFiles(tree, path.join(__dirname, 'files'), '.', {
    ...manifest,
    scopes: scopesFor(manifest),
    hasWeb: apps.platform || apps.admin || apps.marketing,
    hasMobile: apps.mobile !== false,
    postgres: manifest.database === 'postgres',
    sqlite: manifest.database === 'sqlite',
    localStores: manifest.database === 'postgres' || manifest.redis,
    tmpl: '',
  });

  if (manifest.database !== 'postgres' && !manifest.redis) {
    tree.delete('docker-compose.yml');
  }
  if (!apps.api) {
    tree.delete('.env.example');
  }

  await formatFiles(tree);
  return manifest;
}

export default presetGenerator;
