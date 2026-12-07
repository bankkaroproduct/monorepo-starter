import type { ManifestInput } from '../../manifest';

export interface PresetGeneratorSchema extends ManifestInput {
  /** Write the manifest and baseline files only; used by tests. */
  skipProjects?: boolean;
}
