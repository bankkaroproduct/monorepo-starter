import * as path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { HELP_TEXT, parseArgs, UsageError, type ParsedArgs } from './args.mts';
import {
  buildBlueprint,
  loadBlueprint,
  repoRoot,
  type Manifest,
  type ManifestInput,
} from './blueprint.mts';
import { confirm, interview, type Io } from './prompt.mts';
import { toManifestInput } from './questions.mts';
import { renderReport, scaffold, targetProblem } from './scaffold.mts';
import { renderSummary } from './summary.mts';

function terminalIo(): Io & { close(): void } {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let closed = false;
  rl.on('close', () => {
    closed = true;
  });
  return {
    async ask(text) {
      if (closed) throw new UsageError('Input ended before the questions did.');
      return rl.question(text);
    },
    print: (text) => console.log(text),
    close: () => rl.close(),
  };
}

/** Where the user ran the command from; pnpm changes the cwd to the repo root. */
function invocationDir(): string {
  return process.env.INIT_CWD ?? process.cwd();
}

function resolveTarget(args: ParsedArgs, name: string): string {
  return args.dir
    ? path.resolve(invocationDir(), args.dir)
    : path.resolve(repoRoot, '..', name);
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP_TEXT);
    return 0;
  }

  buildBlueprint();
  const { resolveManifest } = loadBlueprint();

  const isTerminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const canAsk = isTerminal && !args.noInteractive;
  const askQuestions = canAsk && !args.hasSelection;
  const io = canAsk ? terminalIo() : undefined;

  try {
    let input: ManifestInput;
    let manifest: Manifest;

    if (askQuestions && io) {
      console.log(
        'A few questions about what you are building. Each answer shows what it adds.',
      );
      let known = { name: args.input.name };
      for (;;) {
        const answers = await interview(io, known);
        input = toManifestInput(answers);
        try {
          manifest = resolveManifest(input);
          break;
        } catch (error) {
          console.log(
            `\n${(error as Error).message} Let's go through it again.`,
          );
          known = { name: answers.name };
          if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(answers.name ?? '')) {
            known = { name: undefined };
          }
        }
      }
    } else {
      if (!args.input.name) {
        throw new UsageError(
          'Give the project a name, for example: pnpm scaffold my-project --platform\nRun "pnpm scaffold --help" for all options.',
        );
      }
      input = { ...args.input, name: args.input.name };
      try {
        manifest = resolveManifest(input);
      } catch (error) {
        throw new UsageError((error as Error).message);
      }
    }

    const targetDir = resolveTarget(args, manifest.name);
    const problem = targetProblem(targetDir);
    if (problem) throw new UsageError(problem);

    console.log(`\n${renderSummary(manifest, targetDir)}\n`);
    if (args.dryRun) {
      console.log('Dry run: nothing was created.');
      return 0;
    }
    if (io && !args.yes) {
      if (!(await confirm(io, 'Create it?'))) {
        console.log('Nothing was created.');
        return 0;
      }
    }
    io?.close();

    const result = scaffold({ input, manifest, targetDir });
    console.log(renderReport(result, manifest));
    return 0;
  } finally {
    io?.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    if (error instanceof UsageError) {
      console.error(`\n${error.message}`);
    } else {
      console.error(error instanceof Error ? `\n${error.message}` : error);
    }
    process.exit(1);
  },
);
