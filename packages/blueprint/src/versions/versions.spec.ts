import { allVersions } from './index';

describe('version catalog', () => {
  it('pins each package to a single version across all generators', () => {
    expect(() => allVersions()).not.toThrow();
  });
});
