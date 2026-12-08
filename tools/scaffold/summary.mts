import type { Manifest } from './blueprint.mts';

export interface SummaryItem {
  /** What is created. */
  what: string;
  /** Why it is there, in plain English. */
  why: string;
}

function list(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** What a manifest selects and why, for the confirmation step. */
export function describeManifest(manifest: Manifest): SummaryItem[] {
  const { apps } = manifest;
  const items: SummaryItem[] = [];
  const web = [
    apps.marketing && 'public website',
    apps.platform && 'logged-in product',
    apps.admin && 'admin panel',
  ].filter((x): x is string => Boolean(x));
  const hasWeb = web.length > 0;
  const hasMobile = apps.mobile !== false;
  const clients = [...web, ...(hasMobile ? ['phone app'] : [])];

  items.push({
    what: 'Project workspace',
    why: `One repository called "${manifest.name}" holding everything below, with the standard setup for code checks, formatting, tests and automated checks on every change.`,
  });

  if (apps.marketing) {
    items.push({
      what: 'Public website (apps/marketing)',
      why: 'You said people need to find it through search engines, so it is built with Next.js, which search engines read well.',
    });
  }
  if (apps.platform) {
    items.push({
      what: 'Logged-in web product (apps/platform)',
      why: 'The part customers or partners use in a browser after signing in. Built with React.',
    });
  }
  if (apps.admin) {
    items.push({
      what: 'Admin panel (apps/admin)',
      why: 'A separate back-office app for your own team, kept apart from what customers see. Built with React.',
    });
  }
  if (hasMobile) {
    items.push({
      what:
        apps.mobile === 'android'
          ? 'Phone app for Android (apps/mobile)'
          : 'Phone app for Android and iPhone (apps/mobile)',
      why: 'One React Native codebase for the phone app.',
    });
  }

  if (apps.api) {
    const forcedBy = [
      apps.platform && 'logged-in product',
      apps.admin && 'admin panel',
      hasMobile && 'phone app',
      manifest.jobs !== 'none' && 'background jobs',
    ].filter((x): x is string => Boolean(x));
    items.push({
      what: 'Backend server (apps/api)',
      why:
        forcedBy.length > 0
          ? `Holds the business rules and data. Included because the ${list(forcedBy)} cannot work without one.`
          : 'Holds the business rules and data.',
    });
  }

  if (manifest.database === 'postgres') {
    items.push({
      what: 'PostgreSQL database',
      why: 'The standard choice for real product data. It runs on your machine in Docker during development.',
    });
  } else if (manifest.database === 'sqlite') {
    items.push({
      what: 'SQLite database',
      why: 'A single data file with no database server to run, suited to a small tool. The backend can only run as one copy, and a separate worker app cannot be added while it is used.',
    });
  }

  if (manifest.jobs === 'in-process') {
    items.push({
      what: 'Background jobs inside the backend',
      why: 'For the few slow or scheduled tasks you described, without a second app to deploy.',
    });
  } else if (manifest.jobs === 'worker') {
    items.push({
      what: 'Separate worker app (apps/worker)',
      why: 'Runs heavy, long or scheduled work on its own so the backend stays fast. It is deployed alongside the backend.',
    });
  }

  if (manifest.redis) {
    items.push({
      what: 'Redis',
      why:
        manifest.jobs !== 'none'
          ? 'The job queue needs it. It runs on your machine in Docker during development.'
          : 'Lets several copies of the backend share their cache and request limits. It runs on your machine in Docker during development.',
    });
  }

  if (manifest.storage) {
    items.push({
      what: 'File storage',
      why: 'Keeps uploaded files in S3 storage.',
    });
  }

  if (apps.api && clients.length > 0) {
    items.push({
      what: 'API client package (packages/api-client)',
      why: `Generated code the ${list(clients)} ${clients.length === 1 ? 'uses' : 'use'} to talk to the backend, so the two sides cannot drift apart.`,
    });
  }
  if (clients.length > 0) {
    items.push({
      what: 'User-event tracking (packages/analytics)',
      why: `Lets the ${list(clients)} record what people do, for funnels and campaign reports. ${manifest.database === 'postgres' ? 'Adds the table those events are stored in, and the SQL for the restricted database user the company journey service writes them with.' : 'Nothing is recorded until the product team lists the events.'}`,
    });
  }
  if (hasWeb) {
    items.push({
      what: 'Web design system (packages/design-system/web)',
      why: 'An empty starting point for this project’s own colours, spacing and components.',
    });
  }
  if (hasMobile) {
    items.push({
      what: 'Phone design system (packages/design-system/tokens and native)',
      why: 'An empty starting point for the phone app’s own look and components.',
    });
  }

  return items;
}

/** The selection as one line of options that reproduces it exactly. */
export function canonicalFlags(manifest: Manifest): string[] {
  const { apps } = manifest;
  const flags: string[] = [];
  if (apps.marketing) flags.push('--marketing');
  if (apps.platform) flags.push('--platform');
  if (apps.admin) flags.push('--admin');
  if (apps.mobile !== false) flags.push(`--mobile=${apps.mobile}`);
  flags.push(apps.api ? '--api' : '--no-api');
  if (apps.api) {
    flags.push(`--database=${manifest.database}`);
    flags.push(`--jobs=${manifest.jobs}`);
    flags.push(manifest.redis ? '--redis' : '--no-redis');
    flags.push(manifest.storage ? '--storage' : '--no-storage');
  }
  return flags;
}

export function renderSummary(manifest: Manifest, targetDir: string): string {
  const lines = [`This will create "${manifest.name}" in ${targetDir}`, ''];
  for (const item of describeManifest(manifest)) {
    lines.push(`  - ${item.what}`);
    lines.push(`      ${item.why}`);
  }
  lines.push('');
  lines.push(
    '  Not part of the scaffold: sign-in and web hosting are left for the project team to add.',
  );
  return lines.join('\n');
}
