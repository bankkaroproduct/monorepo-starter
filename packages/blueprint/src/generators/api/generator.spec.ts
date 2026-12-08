import { readJson, type Tree } from '@nx/devkit';
import type { ManifestInput } from '../../manifest';
import { createServerTestTree, readFile } from '../../utils/server-testing';
import { schemasGenerator } from '../schemas/generator';
import { apiGenerator } from './generator';

async function generate(input: ManifestInput): Promise<Tree> {
  const tree = createServerTestTree(input);
  await schemasGenerator(tree, { skipFormat: true });
  await apiGenerator(tree, { skipFormat: true });
  return tree;
}

describe('api generator', { timeout: 120_000 }, () => {
  it('wires every selected platform library into the API', async () => {
    const tree = await generate({
      name: 'demo',
      platform: true,
      jobs: 'worker',
      storage: true,
    });

    const appModule = readFile(tree, 'apps/api/src/app/app.module.ts');
    for (const expected of [
      'DatabaseModule',
      'RedisModule',
      'QueueModule',
      'StorageModule',
      'RedisThrottlerStorage',
      'ApiExceptionFilter',
      'ThrottlerGuard',
    ]) {
      expect(appModule).toContain(expected);
    }
    // The worker app runs the processors; the API only adds jobs.
    expect(appModule).not.toContain('JobsModule');
    expect(appModule).not.toContain('QueueDashboardModule');

    const env = readFile(tree, 'libs/platform/config/src/lib/env.ts');
    for (const variable of [
      'DATABASE_URL',
      'REDIS_URL',
      'WORKER_PORT',
      'STORAGE_BUCKET',
      'OPENOBSERVE_URL',
      'OPENOBSERVE_TOKEN',
      'CORS_ORIGINS',
    ]) {
      expect(env).toContain(variable);
    }
    expect(env).not.toContain('SQLITE_PATH');

    const health = readFile(tree, 'apps/api/src/health/health.controller.ts');
    expect(health).toContain("@Get('live')");
    expect(health).toContain("@Get('ready')");
    expect(health).toContain("this.database.pingCheck('database'");
    expect(health).toContain("this.redis.pingCheck('redis')");

    expect(tree.exists('apps/api/src/items/items.repository.ts')).toBe(true);
    expect(readFile(tree, 'apps/api/src/items/items.service.ts')).toContain(
      'itemCreatedJobSchema.parse',
    );

    const pkg = readJson(tree, 'apps/api/package.json');
    expect(pkg.name).toBe('@demo/api');
    expect(pkg.nx.tags).toEqual(['scope:server', 'type:app']);
    expect(pkg.dependencies['@demo/platform-config']).toBe('workspace:*');
    expect(pkg.dependencies['@demo/schemas']).toBe('workspace:*');
    // Libraries that do not exist yet are linked by their own generators.
    expect(pkg.dependencies['@demo/platform-database']).toBeUndefined();
    expect(pkg.dependencies['typeorm']).toBeDefined();
    expect(pkg.dependencies['bullmq']).toBeDefined();
  });

  it('applies the HTTP standard in main.ts and bootstrap.ts', async () => {
    const tree = await generate({ name: 'demo', api: true, database: 'none' });

    const main = readFile(tree, 'apps/api/src/main.ts');
    expect(main).toContain('logProcessErrors(app)');
    expect(main).toContain('helmet(');
    expect(main).toContain('app.enableCors(');
    expect(main).toContain('app.enableShutdownHooks()');
    expect(main).toContain("'SWAGGER_ENABLED'");

    const bootstrap = readFile(tree, 'apps/api/src/bootstrap.ts');
    expect(bootstrap).toContain("GLOBAL_PREFIX = 'v1'");
    expect(bootstrap).toContain("'health/live'");
    expect(bootstrap).toContain("'health/ready'");
    expect(bootstrap).not.toContain('queues');
    for (const option of ['whitelist', 'forbidNonWhitelisted', 'transform']) {
      expect(bootstrap).toContain(`${option}: true`);
    }

    const openapi = readFile(tree, 'apps/api/src/openapi.ts');
    expect(openapi).toContain('operationIdFactory');
    expect(openapi).toContain("jsonDocumentUrl: 'docs-json'");

    const logging = readFile(tree, 'apps/api/src/app/logging.ts');
    expect(logging).toContain("'x-request-id'");
    expect(logging).toContain('req.headers.authorization');
    expect(logging).toContain('pino-pretty');
    expect(logging).toContain("export const SERVICE = 'api'");
    expect(logging).toContain('_timestamp');
    expect(readFile(tree, 'apps/api/src/app/openobserve-stream.ts')).toContain(
      '/_multi',
    );
    expect(tree.exists('apps/api/src/instrument.ts')).toBe(false);
    expect(
      readJson(tree, 'apps/api/package.json').dependencies,
    ).not.toHaveProperty('@sentry/nestjs');
    expect(
      readFile(tree, 'apps/api/src/common/api-exception.filter.ts'),
    ).toContain('{ error: { code: error.code, message: error.message } }');
  });

  it('leaves out everything an API-only project did not select', async () => {
    const tree = await generate({ name: 'demo', api: true, database: 'none' });

    const appModule = readFile(tree, 'apps/api/src/app/app.module.ts');
    for (const absent of [
      'DatabaseModule',
      'RedisModule',
      'QueueModule',
      'StorageModule',
      'JobsModule',
    ]) {
      expect(appModule).not.toContain(absent);
    }
    expect(appModule).toContain('ThrottlerModule.forRoot(THROTTLERS)');

    const env = readFile(tree, 'libs/platform/config/src/lib/env.ts');
    for (const variable of ['DATABASE_URL', 'SQLITE_PATH', 'REDIS_URL']) {
      expect(env).not.toContain(variable);
    }

    const health = readFile(tree, 'apps/api/src/health/health.controller.ts');
    expect(health).not.toContain('pingCheck');
    expect(tree.exists('apps/api/src/items/items.repository.ts')).toBe(false);
    expect(tree.exists('apps/api/src/common/redis-throttler.storage.ts')).toBe(
      false,
    );

    // Nothing consumes the API over HTTP, so no client contract is exported.
    expect(tree.exists('tools/scripts/export-openapi.ts')).toBe(false);
    expect(readJson(tree, 'package.json').scripts?.['openapi:export']).toBe(
      undefined,
    );
    const pkg = readJson(tree, 'apps/api/package.json');
    expect(pkg.dependencies['typeorm']).toBeUndefined();
    expect(pkg.dependencies['bullmq']).toBeUndefined();
  });

  it('registers processors inside the API for in-process jobs on SQLite', async () => {
    const tree = await generate({
      name: 'demo',
      api: true,
      database: 'sqlite',
      jobs: 'in-process',
    });

    const appModule = readFile(tree, 'apps/api/src/app/app.module.ts');
    expect(appModule).toContain(
      "import { JobsModule } from '../jobs/jobs.module'",
    );
    expect(appModule).toContain('QueueDashboardModule');
    // Bull Board is mounted at /queues, outside the /v1 prefix.
    expect(readFile(tree, 'apps/api/src/bootstrap.ts')).toContain(
      "'queues/{*path}'",
    );

    const env = readFile(tree, 'libs/platform/config/src/lib/env.ts');
    expect(env).toContain('SQLITE_PATH');
    expect(env).toContain('REDIS_URL');
    expect(env).not.toContain('DATABASE_URL');
    expect(env).not.toContain('WORKER_PORT');
  });

  it('exports the OpenAPI document offline when a client consumes the API', async () => {
    const tree = await generate({ name: 'demo', platform: true });

    const script = readFile(tree, 'tools/scripts/export-openapi.ts');
    expect(script).toContain('preview: true');
    expect(script).toContain('packages/api-client/openapi.json');
    expect(readJson(tree, 'package.json').scripts['openapi:export']).toBe(
      'nx run api:openapi-export',
    );
    expect(
      readJson(tree, 'apps/api/package.json').nx.targets['openapi-export']
        .options.command,
    ).toContain('tools/scripts/export-openapi.ts');
  });

  it('generates no authentication code', async () => {
    const tree = await generate({ name: 'demo', platform: true });
    const sources = tree
      .children('apps/api/src')
      .flatMap((entry) =>
        tree.isFile(`apps/api/src/${entry}`)
          ? [`apps/api/src/${entry}`]
          : tree
              .children(`apps/api/src/${entry}`)
              .map((file) => `apps/api/src/${entry}/${file}`),
      )
      .filter((file) => tree.isFile(file));
    for (const file of sources) {
      expect(readFile(tree, file)).not.toMatch(
        /@UseGuards|AuthGuard|passport|jsonwebtoken|addBearerAuth|express-session/i,
      );
    }
  });
});
