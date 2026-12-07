import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import * as path from 'node:path';
import {
  nxVersion,
  PLUGIN_NAME,
  pluginRoot,
  repoRoot,
  type Manifest,
  type ManifestInput,
} from './blueprint.mts';
import type { GeneratorCall, RunnerPayload } from './run-generator.mts';
import { canonicalFlags } from './summary.mts';

export interface ScaffoldOptions {
  /** Validated answers; passed to the preset generator unchanged. */
  input: ManifestInput;
  /** The manifest `resolveManifest` produced for `input`. */
  manifest: Manifest;
  /** Absolute path of the directory to create. */
  targetDir: string;
  /**
   * Generators to run. Defaults to the preset alone, which is responsible for
   * calling every other generator.
   */
  generators?: GeneratorCall[];
  log?: (line: string) => void;
}

export interface ScaffoldResult {
  targetDir: string;
  /** Nx projects that exist in the new workspace. */
  projects: string[];
  /** False when git had no author identity configured; the files are staged. */
  committed: boolean;
}

/** The flags from docs/development/scaffold-commands.md, for a new project. */
export function createWorkspaceArgs(name: string, version: string): string[] {
  return [
    'dlx',
    `create-nx-workspace@${version}`,
    name,
    '--preset=ts',
    '--pm=pnpm',
    '--formatter=prettier',
    '--linter=eslint',
    '--nxCloud=skip',
    '--analytics=false',
    '--aiAgents=none',
    '--skipGit',
    '--skipGitHubPush',
    '--interactive=false',
  ];
}

/** Why `targetDir` cannot be used, or `undefined` when it can. */
export function targetProblem(
  targetDir: string,
  cloneRoot: string = repoRoot,
): string | undefined {
  const relative = path.relative(cloneRoot, targetDir);
  if (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  ) {
    return `${targetDir} is inside this repository. A new project must live in its own directory outside it, for example ../${path.basename(targetDir)}.`;
  }
  if (existsSync(targetDir) && readdirSync(targetDir).length > 0) {
    return `${targetDir} already exists and is not empty. Choose another directory with --dir, or remove it first.`;
  }
  return undefined;
}

/** Names that must never appear in a generated project's dependency files. */
export function findLeaks(
  targetDir: string,
  cloneRoot: string = repoRoot,
): string[] {
  const leaks: string[] = [];
  for (const file of ['package.json', 'pnpm-lock.yaml']) {
    const full = path.join(targetDir, file);
    if (!existsSync(full)) continue;
    const content = readFileSync(full, 'utf8');
    for (const needle of [cloneRoot, realpathSync(cloneRoot), PLUGIN_NAME]) {
      if (content.includes(needle)) leaks.push(`${file} mentions ${needle}`);
    }
  }
  return [...new Set(leaks)];
}

function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // An agent session switches create-nx-workspace and Nx to machine output.
  delete env.CLAUDECODE;
  delete env.OPENCODE;
  // pnpm exports settings that the npm used by create-nx-workspace warns about.
  delete env.npm_config_npm_globalconfig;
  delete env.npm_config_verify_deps_before_run;
  delete env.npm_config__jsr_registry;
  for (const key of Object.keys(env)) {
    // Nx variables describe the workspace the caller runs in, not the new one.
    if (key.startsWith('NX_')) delete env[key];
  }
  return { ...env, NX_DAEMON: 'false', NX_TUI: 'false', ...extra };
}

function run(
  command: string,
  args: string[],
  options: SpawnSyncOptions,
  what: string,
): void {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) {
    throw new Error(`Could not ${what}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `Could not ${what} ("${command} ${args.join(' ')}" exited with code ${result.status}).`,
    );
  }
}

export function capture(
  command: string,
  args: string[],
  cwd: string,
): string | null {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: childEnv(),
  });
  return result.status === 0 ? result.stdout : null;
}

/** Adds the commands that produced the workspace to its scaffold log. */
function recordCommands(targetDir: string, manifest: Manifest): void {
  const file = path.join(targetDir, 'docs/development/scaffold-commands.md');
  if (!existsSync(file)) return;
  const content = readFileSync(file, 'utf8');
  const emptyBlock = /```sh\n\s*```/;
  if (!emptyBlock.test(content)) return;
  const commands = [
    `pnpm ${createWorkspaceArgs(manifest.name, nxVersion()).join(' ')}`,
    '# from a clone of monorepo-starter:',
    `pnpm scaffold ${manifest.name} ${canonicalFlags(manifest).join(' ')}`,
  ];
  writeFileSync(
    file,
    content.replace(emptyBlock, `\`\`\`sh\n${commands.join('\n')}\n\`\`\``),
  );
}

/**
 * Runs generators from this clone's plugin against the workspace at
 * `targetDir` in a child process. See run-generator.mts for how.
 */
export function runGenerators(
  targetDir: string,
  generators: GeneratorCall[],
): void {
  const payload: RunnerPayload = {
    pluginRoot,
    nxVersion: nxVersion(),
    generators,
  };
  run(
    process.execPath,
    [
      path.join(import.meta.dirname, 'run-generator.mts'),
      JSON.stringify(payload),
    ],
    { cwd: targetDir, env: childEnv({ NX_WORKSPACE_ROOT_PATH: targetDir }) },
    'run the blueprint generators',
  );
}

/** Installs with the project's own package manager settings and checks nothing points back here. */
export function installDependencies(targetDir: string): void {
  run(
    'pnpm',
    ['install', '--no-frozen-lockfile'],
    { cwd: targetDir, env: childEnv() },
    'install dependencies',
  );
  const leaks = findLeaks(targetDir);
  if (leaks.length > 0) {
    throw new Error(
      `The project refers to the starter repo, which it must not: ${leaks.join('; ')}.`,
    );
  }
}

/** Brings TypeScript project references up to date and formats with the project's own Prettier. */
export function tidy(targetDir: string, allFiles: boolean): void {
  run(
    'pnpm',
    ['nx', 'sync'],
    { cwd: targetDir, env: childEnv() },
    'sync the workspace',
  );
  run(
    'pnpm',
    ['nx', 'format:write', ...(allFiles ? ['--all'] : [])],
    { cwd: targetDir, env: childEnv() },
    'format the files',
  );
}

/**
 * Creates the project. The caller has already validated the answers; nothing
 * is written before this function is called.
 */
export function scaffold(options: ScaffoldOptions): ScaffoldResult {
  const { input, manifest } = options;
  const log = options.log ?? ((line: string) => console.log(line));
  const problem = targetProblem(options.targetDir);
  if (problem) throw new Error(problem);

  const version = nxVersion();
  const parent = path.dirname(options.targetDir);
  mkdirSync(parent, { recursive: true });

  // create-nx-workspace always creates <cwd>/<name>. Create it in a staging
  // directory beside the target, then move it to the path that was asked for.
  log(`\n[1/5] Creating an empty Nx ${version} workspace`);
  const staging = mkdtempSync(path.join(parent, '.scaffold-'));
  try {
    run(
      'pnpm',
      createWorkspaceArgs(manifest.name, version),
      { cwd: staging, env: childEnv() },
      'create the workspace',
    );
    if (existsSync(options.targetDir))
      rmSync(options.targetDir, { recursive: true });
    renameSync(path.join(staging, manifest.name), options.targetDir);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  const targetDir = realpathSync(options.targetDir);
  // Nx caches absolute paths here; they point at the staging directory.
  rmSync(path.join(targetDir, '.nx'), { recursive: true, force: true });

  log('\n[2/5] Generating the project from the blueprint');
  runGenerators(
    targetDir,
    options.generators ?? [{ name: 'preset', options: { ...input } }],
  );
  recordCommands(targetDir, manifest);

  log('\n[3/5] Installing dependencies');
  installDependencies(targetDir);

  log('\n[4/5] Tidying up');
  tidy(targetDir, true);
  const projects = JSON.parse(
    capture('pnpm', ['nx', 'show', 'projects', '--json'], targetDir) ?? '[]',
  ) as string[];

  log('\n[5/5] Saving the first version in git');
  const git = { cwd: targetDir, env: childEnv() };
  run(
    'git',
    ['init', '--quiet', '--initial-branch=main'],
    git,
    'start a git repository',
  );
  run('git', ['add', '--all'], git, 'stage the files');
  const commit = spawnSync(
    'git',
    ['commit', '--quiet', '--message', 'Initial scaffold'],
    { ...git, encoding: 'utf8' },
  );
  const committed = commit.status === 0;
  if (!committed) {
    log(
      `git could not save the first version:\n${commit.stderr.trim()}\nThe files are staged; run "git commit" in the project once that is fixed.`,
    );
  }

  return { targetDir, projects, committed };
}

/** What happened and what to do next, in plain English. */
export function renderReport(
  result: ScaffoldResult,
  manifest: Manifest,
): string {
  const { targetDir, projects } = result;
  const has = (file: string): boolean => existsSync(path.join(targetDir, file));
  const lines = ['', `Created "${manifest.name}" in ${targetDir}`, ''];

  if (projects.length > 0) {
    lines.push(`Projects in it: ${[...projects].sort().join(', ')}`);
  } else {
    lines.push(
      'It contains the workspace baseline only (settings, checks, agent rules and the record of your choices in blueprint.json).',
      'No app code was generated: the generators for the parts you selected are not in this version of the starter repo yet.',
    );
  }

  const steps: string[] = [`cd ${targetDir}`];
  if (!result.committed) {
    steps.push('git commit -m "Initial scaffold"   (save the first version)');
  }
  if (has('.env.example')) {
    steps.push(
      'cp .env.example .env   (local settings; fill in any blank values)',
    );
  }
  if (has('docker-compose.yml')) {
    const stores = [
      manifest.database === 'postgres' && 'PostgreSQL',
      manifest.redis && 'Redis',
    ].filter(Boolean);
    steps.push(
      `docker compose up -d   (starts ${stores.join(' and ')} on your machine; needs Docker running)`,
    );
  }
  steps.push(
    'pnpm nx run-many -t lint typecheck test build   (checks that everything is healthy)',
    'Read AGENTS.md for the rules of the project, then create a repository for it and push.',
  );

  lines.push('', 'Next steps:');
  steps.forEach((step, index) => lines.push(`  ${index + 1}. ${step}`));
  return lines.join('\n');
}
