import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadBlueprint, repoRoot } from './blueprint.mts';
import { alignNxVersions, applySchemaDefaults } from './run-generator.mts';
import { createWorkspaceArgs, findLeaks, targetProblem } from './scaffold.mts';
import { canonicalFlags, describeManifest, renderSummary } from './summary.mts';
import { parseArgs } from './args.mts';

const { resolveManifest } = loadBlueprint();
const scratch = mkdtempSync(path.join(tmpdir(), 'scaffold-spec-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('targetProblem', () => {
  it('rejects a directory inside this repository', () => {
    expect(targetProblem(path.join(repoRoot, 'my-project'))).toMatch(
      /inside this repository/,
    );
    expect(targetProblem(repoRoot)).toMatch(/inside this repository/);
  });

  it('rejects a directory that already has files', () => {
    const dir = path.join(scratch, 'taken');
    mkdirSync(dir);
    writeFileSync(path.join(dir, 'file.txt'), 'x');
    expect(targetProblem(dir)).toMatch(/already exists and is not empty/);
  });

  it('accepts a missing or empty directory outside the repository', () => {
    const empty = path.join(scratch, 'empty');
    mkdirSync(empty);
    expect(targetProblem(empty)).toBeUndefined();
    expect(targetProblem(path.join(scratch, 'missing'))).toBeUndefined();
    expect(
      targetProblem(path.resolve(repoRoot, '..', 'sibling-project-x')),
    ).toBeUndefined();
  });
});

describe('findLeaks', () => {
  it('flags the plugin name and the clone path in dependency files', () => {
    const dir = path.join(scratch, 'leaky');
    mkdirSync(dir);
    writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        devDependencies: {
          '@monorepo-starter/blueprint': `file:${repoRoot}/packages/blueprint`,
        },
      }),
    );
    expect(findLeaks(dir).length).toBeGreaterThanOrEqual(2);

    const clean = path.join(scratch, 'clean');
    mkdirSync(clean);
    writeFileSync(path.join(clean, 'package.json'), '{"name":"@clean/source"}');
    expect(findLeaks(clean)).toEqual([]);
  });
});

describe('createWorkspaceArgs', () => {
  it('uses the documented create-nx-workspace flags at the given Nx version', () => {
    const args = createWorkspaceArgs('shop', '1.2.3');
    expect(args.slice(0, 3)).toEqual([
      'dlx',
      'create-nx-workspace@1.2.3',
      'shop',
    ]);
    for (const flag of [
      '--preset=ts',
      '--pm=pnpm',
      '--formatter=prettier',
      '--linter=eslint',
      '--nxCloud=skip',
      '--analytics=false',
      '--skipGitHubPush',
      '--interactive=false',
    ]) {
      expect(args).toContain(flag);
    }
  });
});

describe('runner helpers', () => {
  it('applies schema defaults without overriding given options', () => {
    const schema = {
      properties: {
        name: {},
        mobile: { default: 'none' },
        storage: { default: false },
      },
      required: ['name'],
    };
    expect(applySchemaDefaults(schema, { name: 'a', storage: true })).toEqual({
      name: 'a',
      mobile: 'none',
      storage: true,
    });
    expect(() => applySchemaDefaults(schema, {})).toThrow(
      'Missing required option "name".',
    );
  });

  it('pins nx and @nx/* packages to one version and reports what changed', () => {
    const pkg = {
      dependencies: { react: '^19.0.0' },
      devDependencies: { nx: '2.0.0', '@nx/js': '2.0.1', '@nx/react': '2.0.0' },
    };
    expect(alignNxVersions(pkg, '2.0.0')).toEqual(['@nx/js']);
    expect(pkg.devDependencies['@nx/js']).toBe('2.0.0');
    expect(pkg.dependencies.react).toBe('^19.0.0');
  });
});

describe('summary', () => {
  it('explains what is created and why, including derived parts', () => {
    const manifest = resolveManifest({
      name: 'shop',
      platform: true,
      mobile: 'android+ios',
      jobs: 'worker',
    });
    const whats = describeManifest(manifest).map((item) => item.what);
    expect(whats).toEqual([
      'Project workspace',
      'Logged-in web product (apps/platform)',
      'Phone app for Android and iPhone (apps/mobile)',
      'Backend server (apps/api)',
      'PostgreSQL database',
      'Separate worker app (apps/worker)',
      'Redis',
      'API client package (packages/api-client)',
      'User-event tracking (packages/analytics)',
      'Web design system (packages/design-system/web)',
      'Phone design system (packages/design-system/tokens and native)',
    ]);
    const text = renderSummary(manifest, '/tmp/shop');
    expect(text).toContain(
      'Included because the logged-in product, phone app and background jobs cannot work without one.',
    );
    expect(text).toContain('The job queue needs it.');
  });

  it('lists only the website for a marketing-only project', () => {
    const manifest = resolveManifest({ name: 'site', marketing: true });
    expect(describeManifest(manifest).map((item) => item.what)).toEqual([
      'Project workspace',
      'Public website (apps/marketing)',
      'User-event tracking (packages/analytics)',
      'Web design system (packages/design-system/web)',
    ]);
  });

  it('round-trips a manifest through its canonical flags', () => {
    const inputs = [
      { name: 'a', marketing: true },
      { name: 'a', platform: true, admin: true, jobs: 'worker' as const },
      {
        name: 'a',
        api: true,
        database: 'sqlite' as const,
        jobs: 'in-process' as const,
        marketing: true,
      },
      { name: 'a', mobile: 'android' as const, redis: true, storage: true },
      { name: 'a', api: true, database: 'none' as const },
    ];
    for (const input of inputs) {
      const manifest = resolveManifest(input);
      const reparsed = parseArgs(['a', ...canonicalFlags(manifest)]).input;
      expect(resolveManifest({ ...reparsed, name: 'a' })).toEqual(manifest);
    }
  });
});
