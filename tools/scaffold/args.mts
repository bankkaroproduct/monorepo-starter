import type { ManifestInput } from './blueprint.mts';

/** A problem with what the user typed; shown without a stack trace. */
export class UsageError extends Error {}

export interface ParsedArgs {
  /** Selections given as flags. Only keys the user actually passed are present. */
  input: Partial<ManifestInput>;
  /** Target directory as typed (not yet resolved). */
  dir?: string;
  /** Skip the confirmation prompt. */
  yes: boolean;
  /** Never ask questions, even in a terminal. */
  noInteractive: boolean;
  /** Validate and print the summary, then stop without writing anything. */
  dryRun: boolean;
  help: boolean;
  /** True when at least one selection flag (other than the name) was passed. */
  hasSelection: boolean;
}

const BOOLEAN_FLAGS = [
  'marketing',
  'platform',
  'admin',
  'api',
  'redis',
  'storage',
] as const;
type BooleanFlag = (typeof BOOLEAN_FLAGS)[number];

const ENUM_FLAGS = {
  mobile: ['none', 'android', 'android+ios'],
  database: ['postgres', 'sqlite', 'none'],
  jobs: ['none', 'in-process', 'worker'],
} as const;
type EnumFlag = keyof typeof ENUM_FLAGS;

const ALIASES: Record<string, string> = {
  db: 'database',
  y: 'yes',
  h: 'help',
  'dry-run': 'dryRun',
  'no-interactive': 'noInteractive',
  directory: 'dir',
};

/** Topics the blueprint fixes or leaves to each project; there is no flag for them. */
const OUT_OF_SCOPE = new Set([
  'auth',
  'authentication',
  'login',
  'deploy',
  'deployment',
  'host',
  'hosting',
  'observability',
  'monitoring',
  'tracing',
]);

function isBooleanFlag(name: string): name is BooleanFlag {
  return (BOOLEAN_FLAGS as readonly string[]).includes(name);
}

function isEnumFlag(name: string): name is EnumFlag {
  return name in ENUM_FLAGS;
}

function parseBoolean(flag: string, value: string): boolean {
  if (value === 'true' || value === 'yes') return true;
  if (value === 'false' || value === 'no') return false;
  throw new UsageError(
    `--${flag} takes true or false, not "${value}". Use --${flag} or --no-${flag}.`,
  );
}

function setEnum(
  input: Partial<ManifestInput>,
  flag: EnumFlag,
  value: string,
): void {
  const allowed = ENUM_FLAGS[flag] as readonly string[];
  if (!allowed.includes(value)) {
    throw new UsageError(
      `--${flag} must be one of: ${allowed.join(', ')}. Got "${value}".`,
    );
  }
  (input as Record<string, unknown>)[flag] = value;
}

/**
 * Turns command-line arguments into manifest answers. Does not apply the
 * blueprint's rules; `resolveManifest` does that afterwards.
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    input: {},
    yes: false,
    noInteractive: false,
    dryRun: false,
    help: false,
    hasSelection: false,
  };
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (!arg.startsWith('-') || arg === '-') {
      positionals.push(arg);
      continue;
    }

    const body = arg.replace(/^--?/, '');
    const eq = body.indexOf('=');
    let name = eq === -1 ? body : body.slice(0, eq);
    const value: string | undefined =
      eq === -1 ? undefined : body.slice(eq + 1);
    let negated = false;
    if (
      name.startsWith('no-') &&
      name !== 'no-interactive' &&
      value === undefined
    ) {
      negated = true;
      name = name.slice(3);
    }
    name = ALIASES[name] ?? name;

    const takeValue = (): string => {
      if (value !== undefined) return value;
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) {
        const hint = isEnumFlag(name)
          ? ` (one of: ${ENUM_FLAGS[name].join(', ')})`
          : '';
        throw new UsageError(`--${name} needs a value${hint}.`);
      }
      i++;
      return next;
    };

    if (isBooleanFlag(name)) {
      parsed.input[name] = negated
        ? false
        : value === undefined
          ? true
          : parseBoolean(name, value);
      parsed.hasSelection = true;
    } else if (isEnumFlag(name)) {
      setEnum(parsed.input, name, negated ? 'none' : takeValue());
      parsed.hasSelection = true;
    } else if (name === 'name' && !negated) {
      positionals.unshift(takeValue());
    } else if (name === 'dir' && !negated) {
      parsed.dir = takeValue();
    } else if (name === 'yes' && !negated) {
      parsed.yes = true;
    } else if (name === 'help' && !negated) {
      parsed.help = true;
    } else if (name === 'dryRun' && !negated) {
      parsed.dryRun = true;
    } else if (name === 'noInteractive') {
      parsed.noInteractive = true;
    } else if (name === 'interactive') {
      parsed.noInteractive = negated || value === 'false';
    } else if (OUT_OF_SCOPE.has(name)) {
      throw new UsageError(
        `There is no --${name} option. Sign-in, hosting and monitoring are not choices in the blueprint: they are either fixed by the standard or left to each project.`,
      );
    } else {
      throw new UsageError(
        `Unknown option "${arg}". Run "pnpm scaffold --help" to see the options.`,
      );
    }
  }

  if (positionals.length > 1) {
    throw new UsageError(
      `Expected one project name but got ${positionals.length}: ${positionals.join(', ')}.`,
    );
  }
  if (positionals.length === 1) {
    parsed.input.name = positionals[0];
  }
  return parsed;
}

export const HELP_TEXT = `Create a new project from the blueprint.

Usage
  pnpm scaffold                          answer questions in the terminal
  pnpm scaffold <name> [options]         no questions; use the options given

What to build
  --marketing                 public website that search engines can find (Next.js)
  --platform                  logged-in web product for customers or partners (React)
  --admin                     separate internal admin panel for your own team (React)
  --mobile=<target>           phone app: android | android+ios | none
  --api                       backend server; added automatically when a platform app,
                              admin panel, phone app or background jobs are selected
  --database=<kind>           postgres (default with a backend) | sqlite | none
  --jobs=<mode>               slow or scheduled work: none | in-process | worker
                              (worker adds a separate worker app; both modes need Redis,
                              which is added for you)
  --redis                     shared cache and rate limiting across several server copies
  --storage                   keep uploaded files (S3)

Where and how
  --dir <path>                where to create the project (default: ../<name>, next to this repo)
  --yes, -y                   do not ask for confirmation
  --dry-run                   check the selection and show the summary; create nothing
  --no-interactive            never ask questions
  --help, -h                  show this help

Any yes/no option can be turned off with --no-<option>.

Examples
  pnpm scaffold my-site --marketing
  pnpm scaffold my-project --platform --admin --jobs=worker --dir ../my-project
  pnpm scaffold field-app --mobile=android --database=sqlite --yes
`;
