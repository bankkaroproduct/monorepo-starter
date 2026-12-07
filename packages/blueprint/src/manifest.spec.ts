import { resolveManifest, scopesFor } from './manifest';

describe('resolveManifest', () => {
  it('scaffolds a marketing-only project with no backend', () => {
    const manifest = resolveManifest({ name: 'site', marketing: true });
    expect(manifest.apps.api).toBe(false);
    expect(manifest.database).toBe('none');
    expect(manifest.redis).toBe(false);
    expect(scopesFor(manifest)).toEqual(['shared', 'web']);
  });

  it('forces the API and defaults to postgres when a platform app is selected', () => {
    const manifest = resolveManifest({ name: 'portal', platform: true });
    expect(manifest.apps.api).toBe(true);
    expect(manifest.database).toBe('postgres');
  });

  it('forces Redis when jobs are selected', () => {
    const manifest = resolveManifest({ name: 'portal', jobs: 'in-process' });
    expect(manifest.redis).toBe(true);
    expect(manifest.apps.api).toBe(true);
  });

  it('allows SQLite with in-process jobs', () => {
    const manifest = resolveManifest({
      name: 'travel-service',
      marketing: true,
      api: true,
      database: 'sqlite',
      jobs: 'in-process',
    });
    expect(manifest.database).toBe('sqlite');
  });

  it('rejects SQLite with a separate worker', () => {
    expect(() =>
      resolveManifest({ name: 'x', database: 'sqlite', jobs: 'worker' }),
    ).toThrow(/single writer/);
  });

  it('rejects jobs without Redis', () => {
    expect(() =>
      resolveManifest({ name: 'x', jobs: 'worker', redis: false }),
    ).toThrow(/Redis/);
  });

  it('rejects a mobile app without the API', () => {
    expect(() =>
      resolveManifest({ name: 'x', mobile: 'android', api: false }),
    ).toThrow(/require the API/);
  });

  it('rejects an empty selection and bad names', () => {
    expect(() => resolveManifest({ name: 'x' })).toThrow(/at least one app/);
    expect(() => resolveManifest({ name: 'My App', api: true })).toThrow(
      /kebab-case/,
    );
  });

  it('includes the mobile scope when a mobile app is selected', () => {
    const manifest = resolveManifest({ name: 'app', mobile: 'android+ios' });
    expect(scopesFor(manifest)).toEqual(['shared', 'server', 'mobile']);
  });
});
