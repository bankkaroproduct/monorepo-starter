import { readJson } from '@nx/devkit';
import { createServerTestTree, readFile } from '../../utils/server-testing';
import { workerGenerator } from './generator';

describe('worker generator', { timeout: 120_000 }, () => {
  it('creates a separate NestJS app that runs the processors', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      jobs: 'worker',
    });
    await workerGenerator(tree, { skipFormat: true });

    const pkg = readJson(tree, 'apps/worker/package.json');
    expect(pkg.name).toBe('@demo/worker');
    expect(pkg.nx.tags).toEqual(['scope:server', 'type:app']);
    expect(pkg.dependencies['@nestjs/bullmq']).toBeDefined();

    const main = readFile(tree, 'apps/worker/src/main.ts');
    expect(main).toContain('logProcessErrors(app)');
    expect(main).toContain("config.get('WORKER_PORT'");
    expect(main).toContain('app.enableShutdownHooks()');

    const appModule = readFile(tree, 'apps/worker/src/app/app.module.ts');
    for (const expected of [
      'RedisModule',
      'QueueModule',
      'DatabaseModule',
      'JobsModule',
      "process.env['NODE_ENV'] === 'production' ? [] : [QueueDashboardModule]",
    ]) {
      expect(appModule).toContain(expected);
    }
    expect(appModule).not.toContain('StorageModule');
    expect(appModule).not.toContain('Sentry');
    expect(readFile(tree, 'apps/worker/src/app/logging.ts')).toContain(
      "export const SERVICE = 'worker'",
    );

    const health = readFile(
      tree,
      'apps/worker/src/health/health.controller.ts',
    );
    expect(health).toContain("@Get('live')");
    expect(health).toContain("@Get('ready')");

    expect(
      readFile(tree, 'apps/worker/src/jobs/example.processor.ts'),
    ).toContain('extends WorkerHost');
    expect(
      readFile(tree, 'apps/worker/src/jobs/example.scheduler.ts'),
    ).toContain('upsertJobScheduler');
    expect(tree.exists('apps/worker/src/app/app.controller.ts')).toBe(false);
  });

  it('refuses to run unless jobs run in a worker', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      jobs: 'in-process',
    });
    await expect(workerGenerator(tree, { skipFormat: true })).rejects.toThrow(
      /jobs: "worker"/,
    );
  });
});
