import { createServerTestTree, readFile } from '../../utils/server-testing';
import { deployGenerator } from './generator';

describe('deploy generator', () => {
  it('deploys the API and the worker with migrations before the restart', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      jobs: 'worker',
    });
    await deployGenerator(tree, { skipFormat: true });

    const appspec = readFile(tree, 'appspec.yml');
    expect(appspec).toContain('destination: /srv/demo');
    expect(appspec).toContain('location: deploy/install.sh');
    expect(appspec).toContain('location: deploy/start.sh');
    expect(appspec).toContain('runas: ubuntu');

    const install = readFile(tree, 'deploy/install.sh');
    expect(install).toContain('pnpm install --frozen-lockfile');
    expect(install).toContain('pnpm nx run-many -t build -p api worker');
    expect(install).toContain('pnpm nx run platform-database:migration:run');

    const start = readFile(tree, 'deploy/start.sh');
    expect(start).toContain('apps/api/dist/main.js');
    expect(start).toContain('apps/worker/dist/main.js');
    expect(start).toContain('/health/live');
    expect(start).toContain('env_port WORKER_PORT 3001');

    const config = readFile(tree, 'deploy/config.sh');
    expect(config).toContain('APP_DIR="${APP_DIR:-/srv/demo}"');
    expect(config).toContain('ENV_FILE="${ENV_FILE:-/etc/demo/env}"');
    expect(tree.exists('Dockerfile')).toBe(false);
  });

  it('leaves the worker and migrations out when they were not selected', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      database: 'none',
    });
    await deployGenerator(tree, { skipFormat: true });

    const install = readFile(tree, 'deploy/install.sh');
    expect(install).toContain('pnpm nx run-many -t build -p api\n');
    expect(install).not.toContain('migration:run');
    expect(readFile(tree, 'deploy/start.sh')).not.toContain('worker');
  });

  it('takes the install path, env file and user as options', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true });
    await deployGenerator(tree, {
      skipFormat: true,
      appDir: '/opt/apps/demo',
      envFile: '/opt/secrets/demo.env',
      user: 'deploy',
    });

    expect(readFile(tree, 'appspec.yml')).toContain(
      'destination: /opt/apps/demo',
    );
    expect(readFile(tree, 'appspec.yml')).toContain('owner: deploy');
    expect(readFile(tree, 'deploy/config.sh')).toContain(
      '/opt/secrets/demo.env',
    );
  });

  it('rejects a relative install path', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true });
    await expect(
      deployGenerator(tree, { skipFormat: true, appDir: 'relative/path' }),
    ).rejects.toThrow(/absolute path/);
  });
});
