import { describe, expect, it } from 'vitest';
import { UsageError } from './args.mts';
import { parseGenerateArgs } from './generate.mts';

describe('parseGenerateArgs', () => {
  it('reads the generator, the project directory and pass-through options', () => {
    expect(
      parseGenerateArgs([
        'web-app',
        '--dir',
        '../shop',
        '--name=admin',
        '--strict',
        '--no-tests',
        '--port=4300',
        '--flag=false',
      ]),
    ).toEqual({
      generator: 'web-app',
      dir: '../shop',
      options: {
        name: 'admin',
        strict: true,
        tests: false,
        port: '4300',
        flag: false,
      },
    });
    expect(parseGenerateArgs(['storage', '--dir=/tmp/shop']).dir).toBe(
      '/tmp/shop',
    );
  });

  it('requires a generator and a directory', () => {
    expect(() => parseGenerateArgs(['storage'])).toThrow(UsageError);
    expect(() => parseGenerateArgs(['--dir', '/tmp/shop'])).toThrow(/Usage/);
    expect(() => parseGenerateArgs(['a', 'b', '--dir', 'x'])).toThrow(
      /Unexpected argument "b"/,
    );
  });
});
