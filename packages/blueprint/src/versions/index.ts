import { mobileVersions } from './mobile';
import { serverVersions } from './server';
import { toolingVersions } from './tooling';
import { webVersions } from './web';

const groups = { serverVersions, webVersions, mobileVersions, toolingVersions };

/** One version per package across every generator (single-version policy). */
export function allVersions(): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [group, versions] of Object.entries(groups)) {
    for (const [name, version] of Object.entries(versions)) {
      if (merged[name] !== undefined && merged[name] !== version) {
        throw new Error(
          `${name} is pinned to both ${merged[name]} and ${version} (${group}). Use one version.`,
        );
      }
      merged[name] = version;
    }
  }
  return merged;
}

export { mobileVersions, serverVersions, toolingVersions, webVersions };
