import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import * as path from 'node:path';
import { findLeaks } from '../scaffold/scaffold.mts';

export interface Check {
  name: string;
  ok: boolean;
  detail?: string;
}

function env(): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = { ...process.env };
  delete result.CLAUDECODE;
  delete result.OPENCODE;
  for (const key of Object.keys(result)) {
    if (key.startsWith('NX_')) delete result[key];
  }
  return { ...result, NX_DAEMON: 'false', NX_TUI: 'false', CI: 'true' };
}

function exec(
  cwd: string,
  command: string,
  args: string[],
): { ok: boolean; output: string } {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: env(),
  });
  return {
    ok: result.status === 0,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim(),
  };
}

const tail = (text: string, lines = 40): string =>
  text.split('\n').slice(-lines).join('\n');

/**
 * Checks that a scaffolded workspace is self-contained and healthy: it
 * installs from its own lockfile, is fully committed, does not refer back to
 * the starter repo, and passes its own lint, typecheck, test and build.
 */
export function verifyWorkspace(
  dir: string,
  log: (line: string) => void = console.log,
): Check[] {
  const checks: Check[] = [];
  const record = (name: string, ok: boolean, detail?: string): boolean => {
    checks.push({ name, ok, detail: ok ? undefined : detail });
    log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`);
    if (!ok && detail) log(detail.replace(/^/gm, '       '));
    return ok;
  };
  const step = (name: string, command: string, args: string[]): boolean => {
    const result = exec(dir, command, args);
    return record(name, result.ok, tail(result.output));
  };

  if (
    !record(
      'blueprint.json exists',
      existsSync(path.join(dir, 'blueprint.json')),
    )
  ) {
    return checks;
  }

  step('pnpm install --frozen-lockfile', 'pnpm', [
    'install',
    '--frozen-lockfile',
  ]);

  const top = exec(dir, 'git', ['rev-parse', '--show-toplevel']);
  record(
    'has its own git repository',
    top.ok && realpathSync(top.output) === realpathSync(dir),
    top.output,
  );
  const commits = exec(dir, 'git', ['rev-list', '--count', 'HEAD']);
  record(
    'has exactly one commit',
    commits.ok && commits.output === '1',
    commits.output,
  );
  const status = exec(dir, 'git', ['status', '--porcelain']);
  record(
    'git status is clean',
    status.ok && status.output === '',
    status.output,
  );

  const leaks = findLeaks(dir);
  record(
    'no reference to the starter repo',
    leaks.length === 0,
    leaks.join('\n'),
  );

  const projects = exec(dir, 'pnpm', ['nx', 'show', 'projects']);
  record('nx show projects', projects.ok, tail(projects.output));
  if (projects.ok) {
    const names = projects.output.split('\n').filter(Boolean);
    log(
      `       projects: ${names.length > 0 ? names.join(', ') : '(none: baseline only)'}`,
    );
  }

  step('nx format:check --all', 'pnpm', ['nx', 'format:check', '--all']);
  step('nx run-many -t lint typecheck test build', 'pnpm', [
    'nx',
    'run-many',
    '-t',
    'lint',
    'typecheck',
    'test',
    'build',
  ]);

  const after = exec(dir, 'git', ['status', '--porcelain']);
  record(
    'git status is still clean after the checks',
    after.ok && after.output === '',
    after.output,
  );
  return checks;
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: node tools/e2e/verify.mts <workspace directory>');
    process.exit(1);
  }
  console.log(`Verifying ${dir}`);
  const failed = verifyWorkspace(path.resolve(dir)).filter((c) => !c.ok);
  process.exit(failed.length === 0 ? 0 : 1);
}
