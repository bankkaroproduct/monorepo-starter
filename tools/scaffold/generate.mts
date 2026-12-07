/**
 * Runs one blueprint generator against a project that already exists, for
 * adding a capability after the first scaffold.
 *
 *   pnpm blueprint:generate <generator> --dir <project> [--option=value ...]
 *
 * The changes are left uncommitted in the project so they can be reviewed.
 */
import { existsSync, realpathSync } from 'node:fs';
import * as path from 'node:path';
import { UsageError } from './args.mts';
import { buildBlueprint } from './blueprint.mts';
import {
  capture,
  installDependencies,
  runGenerators,
  tidy,
} from './scaffold.mts';

export interface GenerateArgs {
  generator: string;
  dir: string;
  options: Record<string, string | boolean>;
}

const USAGE =
  'Usage: pnpm blueprint:generate <generator> --dir <project> [--option=value ...]';

/** Generator options are passed through as given: `--a=b`, `--flag`, `--no-flag`. */
export function parseGenerateArgs(argv: readonly string[]): GenerateArgs {
  let generator: string | undefined;
  let dir: string | undefined;
  const options: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (!arg.startsWith('--')) {
      if (generator) throw new UsageError(`Unexpected argument "${arg}".`);
      generator = arg;
      continue;
    }
    const body = arg.slice(2);
    const eq = body.indexOf('=');
    const key = eq === -1 ? body : body.slice(0, eq);
    const value = eq === -1 ? undefined : body.slice(eq + 1);
    if (key === 'dir') {
      dir = value ?? argv[++i];
    } else if (value === undefined) {
      if (key.startsWith('no-')) options[key.slice(3)] = false;
      else options[key] = true;
    } else {
      options[key] =
        value === 'true' ? true : value === 'false' ? false : value;
    }
  }

  if (!generator || !dir) throw new UsageError(USAGE);
  return { generator, dir, options };
}

function main(): number {
  const args = parseGenerateArgs(process.argv.slice(2));
  const dir = path.resolve(process.env.INIT_CWD ?? process.cwd(), args.dir);
  if (!existsSync(path.join(dir, 'blueprint.json'))) {
    throw new UsageError(
      `${dir} is not a project created from the blueprint (no blueprint.json found).`,
    );
  }
  const targetDir = realpathSync(dir);
  const status = capture('git', ['status', '--porcelain'], targetDir);
  if (status === null || status.trim() !== '') {
    throw new UsageError(
      `${targetDir} has uncommitted changes (or is not a git repository). Commit or discard them first so the generator's changes can be reviewed on their own.`,
    );
  }

  buildBlueprint();
  console.log(`Running "${args.generator}" in ${targetDir}`);
  runGenerators(targetDir, [{ name: args.generator, options: args.options }]);
  installDependencies(targetDir);
  tidy(targetDir, false);

  const changed = capture('git', ['status', '--short'], targetDir) ?? '';
  console.log(
    changed.trim() === ''
      ? '\nThe generator made no changes.'
      : `\nChanged files (not committed; review them, then commit):\n${changed}`,
  );
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  try {
    process.exit(main());
  } catch (error) {
    console.error(`\n${(error as Error).message}`);
    process.exit(1);
  }
}
