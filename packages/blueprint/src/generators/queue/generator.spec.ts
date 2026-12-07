import { readJson } from '@nx/devkit';
import { createServerTestTree, readFile } from '../../utils/server-testing';
import { apiGenerator } from '../api/generator';
import { redisGenerator } from '../redis/generator';
import { schemasGenerator } from '../schemas/generator';
import { queueGenerator } from './generator';

const ROOT = 'libs/platform/queue';

describe('queue generator', { timeout: 120_000 }, () => {
  it('creates the BullMQ library and links it to Redis', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      jobs: 'worker',
    });
    await redisGenerator(tree, { skipFormat: true });
    await queueGenerator(tree, { skipFormat: true });

    const pkg = readJson(tree, `${ROOT}/package.json`);
    expect(pkg.name).toBe('@demo/platform-queue');
    expect(pkg.dependencies['@nestjs/bullmq']).toBeDefined();
    expect(pkg.dependencies['@demo/platform-redis']).toBe('workspace:*');
    expect(readJson(tree, `${ROOT}/tsconfig.lib.json`).references).toEqual([
      { path: '../redis/tsconfig.lib.json' },
    ]);

    expect(readFile(tree, `${ROOT}/src/lib/queue.constants.ts`)).toContain(
      'export const QUEUE_NAMES',
    );
    expect(readFile(tree, `${ROOT}/src/lib/jobs/example.jobs.ts`)).toContain(
      'z.object(',
    );
    const dashboard = readFile(
      tree,
      `${ROOT}/src/lib/queue-dashboard.module.ts`,
    );
    expect(dashboard).toContain("route: '/queues'");

    // With a separate worker app, nothing is written into the API.
    expect(tree.exists('apps/api/src/jobs')).toBe(false);
  });

  it('puts the processor and scheduler inside the API for in-process jobs', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      jobs: 'in-process',
    });
    await schemasGenerator(tree, { skipFormat: true });
    await apiGenerator(tree, { skipFormat: true });
    await redisGenerator(tree, { skipFormat: true });
    await queueGenerator(tree, { skipFormat: true });

    expect(readFile(tree, 'apps/api/src/jobs/example.processor.ts')).toContain(
      'extends WorkerHost',
    );
    expect(readFile(tree, 'apps/api/src/jobs/example.scheduler.ts')).toContain(
      'this.queue.upsertJobScheduler(',
    );
    expect(readFile(tree, 'apps/api/src/jobs/jobs.module.ts')).toContain(
      'ExampleScheduler',
    );
    // Linked whatever order the generators ran in.
    const api = readJson(tree, 'apps/api/package.json');
    expect(api.dependencies['@demo/platform-queue']).toBe('workspace:*');
    expect(api.dependencies['@demo/platform-redis']).toBe('workspace:*');
  });

  it('refuses to run when no jobs were selected', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true });
    await expect(queueGenerator(tree, { skipFormat: true })).rejects.toThrow(
      /background jobs/,
    );
  });
});
