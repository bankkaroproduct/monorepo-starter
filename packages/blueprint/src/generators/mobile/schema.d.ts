/** Only what blueprint.json does not already answer. */
export interface MobileGeneratorSchema {
  /** Name shown under the app icon. Defaults to the project name in title case. */
  displayName?: string;
  /** Android application id and iOS bundle identifier. Defaults to a `com.example.*` placeholder. */
  bundleId?: string;
  /** Generated React Query hook the example screen calls. */
  apiExampleHook?: string;
}
