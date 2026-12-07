import { formatFiles, type Tree } from '@nx/devkit';
import * as path from 'path';
import { readManifest } from '../../utils/manifest-file';
import {
  assertSelected,
  logScaffoldCommand,
  renderServerFiles,
} from '../../utils/server-project';
import type { DeployGeneratorSchema } from './schema';

const SCRIPTS = ['deploy/install.sh', 'deploy/start.sh'];

function assertAbsolute(option: string, value: string): void {
  if (!/^\/[\w./-]+$/.test(value) || value.includes('..')) {
    throw new Error(
      `--${option} must be an absolute path without spaces, for example /srv/app. Got "${value}".`,
    );
  }
}

/**
 * `appspec.yml` and `deploy/`: AWS CodeDeploy to EC2 with pm2. The revision is
 * built on the server; migrations run once, before the new version starts.
 */
export async function deployGenerator(
  tree: Tree,
  options: DeployGeneratorSchema = {},
): Promise<void> {
  const manifest = readManifest(tree);
  assertSelected(manifest.apps.api, 'deploy', 'an API');

  const appDir = options.appDir ?? `/srv/${manifest.name}`;
  const envFile = options.envFile ?? `/etc/${manifest.name}/env`;
  const user = options.user ?? 'ubuntu';
  assertAbsolute('appDir', appDir);
  assertAbsolute('envFile', envFile);
  if (!/^[a-z_][a-z0-9_-]*$/.test(user)) {
    throw new Error(`--user must be a Unix user name. Got "${user}".`);
  }

  renderServerFiles(tree, manifest, path.join(__dirname, 'files'), '.', {
    appDir,
    envFile,
    user,
  });
  for (const script of SCRIPTS) {
    tree.write(script, tree.read(script) ?? '', { mode: '755' });
  }

  logScaffoldCommand(tree, 'deploy');
  if (!options.skipFormat) await formatFiles(tree);
}

export default deployGenerator;
