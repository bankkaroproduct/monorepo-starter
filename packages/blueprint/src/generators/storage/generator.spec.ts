import { readJson } from '@nx/devkit';
import { createServerTestTree, readFile } from '../../utils/server-testing';
import { storageGenerator } from './generator';

const ROOT = 'libs/platform/storage';

describe('storage generator', { timeout: 120_000 }, () => {
  it('creates the S3 module and service', async () => {
    const tree = createServerTestTree({
      name: 'demo',
      api: true,
      storage: true,
    });
    await storageGenerator(tree, { skipFormat: true });

    const pkg = readJson(tree, `${ROOT}/package.json`);
    expect(pkg.name).toBe('@demo/platform-storage');
    expect(pkg.dependencies['@aws-sdk/client-s3']).toBeDefined();

    const index = readFile(tree, `${ROOT}/src/index.ts`);
    expect(index).toContain('storage.module');
    expect(index).toContain('storage.service');
    expect(readFile(tree, `${ROOT}/src/lib/storage.module.ts`)).toContain(
      'export class StorageModule',
    );
    expect(readFile(tree, `${ROOT}/src/lib/storage.service.ts`)).toContain(
      'export class StorageService',
    );
  });

  it('refuses to run when storage was not selected', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true });
    await expect(storageGenerator(tree, { skipFormat: true })).rejects.toThrow(
      /file storage/,
    );
  });
});
