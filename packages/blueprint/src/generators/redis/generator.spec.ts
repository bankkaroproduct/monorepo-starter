import { readJson } from '@nx/devkit';
import { createServerTestTree, readFile } from '../../utils/server-testing';
import { redisGenerator } from './generator';

const ROOT = 'libs/platform/redis';

describe('redis generator', { timeout: 120_000 }, () => {
  it('creates the ioredis module with its token and health indicator', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true, redis: true });
    await redisGenerator(tree, { skipFormat: true });

    const pkg = readJson(tree, `${ROOT}/package.json`);
    expect(pkg.name).toBe('@demo/platform-redis');
    expect(pkg.nx.tags).toEqual(['scope:server', 'type:lib']);
    expect(pkg.dependencies.ioredis).toBeDefined();

    expect(readFile(tree, `${ROOT}/src/lib/redis.constants.ts`)).toContain(
      "export const REDIS = Symbol('REDIS')",
    );
    const module = readFile(tree, `${ROOT}/src/lib/redis.module.ts`);
    expect(module).toContain('export class RedisModule');
    expect(module).toContain("getOrThrow<string>('REDIS_URL')");
    expect(module).toContain('onModuleDestroy');
    expect(tree.exists(`${ROOT}/src/lib/redis-health.indicator.ts`)).toBe(true);
    // The Nx placeholder module is replaced, not kept beside ours.
    expect(tree.exists(`${ROOT}/src/lib/platform-redis.module.ts`)).toBe(false);

    const spec = readJson(tree, `${ROOT}/tsconfig.spec.json`);
    expect(spec.compilerOptions.emitDecoratorMetadata).toBe(true);
    expect(spec.references).toContainEqual({ path: './tsconfig.lib.json' });
  });

  it('refuses to run when Redis was not selected', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true });
    await expect(redisGenerator(tree, { skipFormat: true })).rejects.toThrow(
      /needs Redis/,
    );
  });
});
