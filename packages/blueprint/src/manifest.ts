export type MobileTarget = false | 'android' | 'android+ios';
export type Database = 'postgres' | 'sqlite' | 'none';
export type Jobs = 'none' | 'in-process' | 'worker';

export interface ManifestInput {
  name: string;
  api?: boolean;
  platform?: boolean;
  admin?: boolean;
  marketing?: boolean;
  mobile?: MobileTarget | 'none';
  database?: Database;
  jobs?: Jobs;
  redis?: boolean;
  storage?: boolean;
}

export interface Manifest {
  name: string;
  scope: string;
  apps: {
    api: boolean;
    platform: boolean;
    admin: boolean;
    marketing: boolean;
    mobile: MobileTarget;
  };
  database: Database;
  jobs: Jobs;
  redis: boolean;
  storage: boolean;
}

const NAME_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/**
 * Applies the derivation rules from docs/architecture/blueprint-spec.md
 * section 2 and rejects combinations the blueprint does not support.
 */
export function resolveManifest(input: ManifestInput): Manifest {
  if (!NAME_PATTERN.test(input.name)) {
    throw new Error(
      `Project name "${input.name}" must be lowercase kebab-case, for example "travel-service".`,
    );
  }

  const platform = input.platform ?? false;
  const admin = input.admin ?? false;
  const marketing = input.marketing ?? false;
  const mobile: MobileTarget =
    input.mobile === undefined || input.mobile === 'none'
      ? false
      : input.mobile;
  const jobs = input.jobs ?? 'none';
  const storage = input.storage ?? false;

  const needsApi = platform || admin || mobile !== false || jobs !== 'none';
  if (input.api === false && needsApi) {
    throw new Error(
      'A platform app, admin panel, mobile app or background jobs require the API; remove them or enable the API.',
    );
  }
  const api = input.api ?? needsApi;

  const database = input.database ?? (api ? 'postgres' : 'none');
  if (database !== 'none' && !api) {
    throw new Error('A database requires the API.');
  }
  if (storage && !api) {
    throw new Error('File storage requires the API.');
  }
  if (database === 'sqlite' && jobs === 'worker') {
    throw new Error(
      'SQLite allows a single writer process, so it cannot be combined with a separate worker app. Use PostgreSQL, or run jobs in-process.',
    );
  }

  if (input.redis === false && jobs !== 'none') {
    throw new Error('Background jobs run on BullMQ, which requires Redis.');
  }
  const redis = input.redis ?? jobs !== 'none';
  if (redis && !api) {
    throw new Error('Redis requires the API.');
  }

  if (!api && !marketing) {
    throw new Error('Select at least one app.');
  }

  return {
    name: input.name,
    scope: `@${input.name}`,
    apps: { api, platform, admin, marketing, mobile },
    database,
    jobs,
    redis,
    storage,
  };
}

/** Nx scope tags a workspace with this manifest can contain. */
export function scopesFor(manifest: Manifest): string[] {
  const scopes = ['shared'];
  const { apps } = manifest;
  if (apps.api) scopes.push('server');
  if (apps.platform || apps.admin || apps.marketing) scopes.push('web');
  if (apps.mobile !== false) scopes.push('mobile');
  return scopes;
}
