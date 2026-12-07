import { describe, expect, it } from 'vitest';
import { parseArgs, UsageError } from './args.mts';
import { loadBlueprint } from './blueprint.mts';

const { resolveManifest } = loadBlueprint();

describe('parseArgs', () => {
  it('parses the documented non-interactive example', () => {
    const parsed = parseArgs([
      'my-project',
      '--platform',
      '--admin',
      '--jobs=worker',
      '--dir',
      '../my-project',
    ]);
    expect(parsed.input).toEqual({
      name: 'my-project',
      platform: true,
      admin: true,
      jobs: 'worker',
    });
    expect(parsed.dir).toBe('../my-project');
    expect(parsed.hasSelection).toBe(true);
    expect(parsed.yes).toBe(false);
  });

  it('leaves unspecified answers out so the manifest rules can derive them', () => {
    const { input } = parseArgs(['shop', '--platform', '--jobs=worker']);
    expect(input).not.toHaveProperty('api');
    expect(input).not.toHaveProperty('redis');
    expect(input).not.toHaveProperty('database');
    expect(resolveManifest({ ...input, name: 'shop' })).toMatchObject({
      apps: { api: true, platform: true },
      database: 'postgres',
      redis: true,
    });
  });

  it('accepts enum values after = or as the next argument, and the --db alias', () => {
    expect(parseArgs(['a', '--mobile=android+ios']).input.mobile).toBe(
      'android+ios',
    );
    expect(parseArgs(['a', '--mobile', 'android']).input.mobile).toBe(
      'android',
    );
    expect(parseArgs(['a', '--db=sqlite']).input.database).toBe('sqlite');
  });

  it('supports negation and explicit boolean values', () => {
    const { input } = parseArgs([
      'a',
      '--no-api',
      '--storage=false',
      '--redis=true',
      '--no-jobs',
      '--no-mobile',
    ]);
    expect(input).toEqual({
      name: 'a',
      api: false,
      storage: false,
      redis: true,
      jobs: 'none',
      mobile: 'none',
    });
  });

  it('takes the name from --name or the positional', () => {
    expect(parseArgs(['--name', 'a', '--marketing']).input.name).toBe('a');
    expect(parseArgs(['--name=a']).input.name).toBe('a');
    expect(parseArgs(['--marketing']).input.name).toBeUndefined();
  });

  it('reports a name with no selection as having no selection', () => {
    const parsed = parseArgs(['shop', '--dir', '/tmp/x']);
    expect(parsed.hasSelection).toBe(false);
  });

  it('parses the control flags', () => {
    const parsed = parseArgs(['a', '-y', '--dry-run', '--no-interactive']);
    expect(parsed).toMatchObject({
      yes: true,
      dryRun: true,
      noInteractive: true,
    });
    expect(parseArgs(['--interactive=false']).noInteractive).toBe(true);
    expect(parseArgs(['-h']).help).toBe(true);
  });

  it.each([
    [
      ['a', '--mobile=ios'],
      /--mobile must be one of: none, android, android\+ios/,
    ],
    [
      ['a', '--jobs'],
      /--jobs needs a value \(one of: none, in-process, worker\)/,
    ],
    [['a', '--database', '--platform'], /--database needs a value/],
    [['a', '--platform=maybe'], /--platform takes true or false/],
    [['a', 'b'], /Expected one project name but got 2/],
    [['a', '--frobnicate'], /Unknown option "--frobnicate"/],
    [['a', '--dir'], /--dir needs a value/],
  ])('rejects %j', (argv, message) => {
    expect(() => parseArgs(argv)).toThrow(UsageError);
    expect(() => parseArgs(argv)).toThrow(message);
  });

  it.each(['--auth', '--deploy=ec2', '--hosting', '--observability'])(
    'has no option for the out-of-scope topic %s',
    (flag) => {
      expect(() => parseArgs(['a', flag])).toThrow(/There is no --/);
    },
  );

  it('passes invalid combinations through for resolveManifest to reject', () => {
    const { input } = parseArgs(['a', '--database=sqlite', '--jobs=worker']);
    expect(() => resolveManifest({ ...input, name: 'a' })).toThrow(
      /SQLite allows a single writer process/,
    );
  });
});
