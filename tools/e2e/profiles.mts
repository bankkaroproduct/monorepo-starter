export interface Profile {
  /** Short id; also the project name, so it must be kebab-case. */
  id: string;
  description: string;
  /** Flags passed to `pnpm scaffold`, exactly as a user would type them. */
  flags: string[];
}

/** Every combination the blueprint promises to keep working. */
export const PROFILES: Profile[] = [
  {
    id: 'marketing-only',
    description: 'Public website and nothing else',
    flags: ['--marketing'],
  },
  {
    id: 'platform-api',
    description: 'Logged-in product, API and PostgreSQL',
    flags: ['--platform', '--database=postgres'],
  },
  {
    id: 'full-web-worker',
    description:
      'Logged-in product, admin panel, API, PostgreSQL and a worker app',
    flags: ['--platform', '--admin', '--database=postgres', '--jobs=worker'],
  },
  {
    id: 'sqlite-inprocess-marketing',
    description: 'API on SQLite with in-process jobs, plus a public website',
    flags: ['--api', '--database=sqlite', '--jobs=in-process', '--marketing'],
  },
  {
    id: 'mobile-android-api',
    description: 'Android app and API',
    flags: ['--mobile=android'],
  },
];
