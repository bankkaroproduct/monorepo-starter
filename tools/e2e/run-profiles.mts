/**
 * Profile matrix: scaffolds each supported profile through the real
 * `pnpm scaffold` command into a temporary directory and checks the result.
 *
 *   pnpm e2e:profiles                     every profile
 *   pnpm e2e:profiles --profile <id>      one profile (repeatable)
 *   pnpm e2e:profiles --list              profile ids as JSON (used by CI)
 *   pnpm e2e:profiles --keep              leave the generated projects on disk
 *   pnpm e2e:profiles --out <dir>         generate under <dir> instead of the temp dir
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { repoRoot } from '../scaffold/blueprint.mts';
import { PROFILES, type Profile } from './profiles.mts';
import { verifyWorkspace } from './verify.mts';

interface Options {
  profiles: Profile[];
  list: boolean;
  keep: boolean;
  out?: string;
}

function parse(argv: string[]): Options {
  const options: Options = { profiles: [], list: false, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--list') options.list = true;
    else if (arg === '--keep') options.keep = true;
    else if (arg === '--out') options.out = argv[++i];
    else if (arg === '--profile') {
      const id = argv[++i];
      const profile = PROFILES.find((p) => p.id === id);
      if (!profile) {
        throw new Error(
          `Unknown profile "${id}". Known: ${PROFILES.map((p) => p.id).join(', ')}.`,
        );
      }
      options.profiles.push(profile);
    } else if (arg !== '--') {
      throw new Error(`Unknown option "${arg}".`);
    }
  }
  if (options.profiles.length === 0) options.profiles = PROFILES;
  return options;
}

function runProfile(profile: Profile, root: string): string[] {
  const dir = path.join(root, profile.id);
  console.log(`\n=== ${profile.id}: ${profile.description}`);
  console.log(`    pnpm scaffold ${profile.id} ${profile.flags.join(' ')}`);

  const scaffolded = spawnSync(
    'pnpm',
    ['scaffold', profile.id, ...profile.flags, '--dir', dir, '--yes'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  if (scaffolded.status !== 0) {
    console.log(
      `  FAIL pnpm scaffold\n${scaffolded.stdout}${scaffolded.stderr}`,
    );
    return ['pnpm scaffold'];
  }
  console.log('  ok   pnpm scaffold');
  return verifyWorkspace(dir)
    .filter((check) => !check.ok)
    .map((check) => check.name);
}

function main(): number {
  const options = parse(process.argv.slice(2));
  if (options.list) {
    console.log(JSON.stringify(PROFILES.map((p) => p.id)));
    return 0;
  }

  const root = options.out
    ? path.resolve(process.env.INIT_CWD ?? process.cwd(), options.out)
    : mkdtempSync(path.join(tmpdir(), 'blueprint-profiles-'));
  mkdirSync(root, { recursive: true });
  console.log(`Generating into ${root}`);

  const failures = new Map<string, string[]>();
  for (const profile of options.profiles) {
    const failed = runProfile(profile, root);
    if (failed.length > 0) failures.set(profile.id, failed);
  }

  console.log('\n=== Summary');
  for (const profile of options.profiles) {
    const failed = failures.get(profile.id);
    console.log(
      `  ${failed ? 'FAIL' : 'ok  '} ${profile.id}${failed ? `: ${failed.join('; ')}` : ''}`,
    );
  }

  if (!options.keep && !options.out && failures.size === 0) {
    rmSync(root, { recursive: true, force: true });
  } else {
    console.log(`\nGenerated projects kept in ${root}`);
  }
  return failures.size === 0 ? 0 : 1;
}

try {
  process.exit(main());
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
