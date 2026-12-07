/**
 * Dependency versions written into generated projects by the mobile generators.
 * Latest stable at the time of the last catalog update; see docs/architecture/generator-contracts.md.
 *
 * Last checked with `npm view <pkg> version` on 2026-12-07.
 *
 * The native stack is one mutually compatible set, taken from Expo's own
 * compatibility data for the SDK below (`expo/bundledNativeModules.json` and
 * `expo-template-bare-minimum`). Where that data names a version, it wins over
 * npm `latest`; each such deviation is marked "Expo SDK 58 pins" below. Bump
 * the whole block together when moving to a new Expo SDK.
 */
export const mobileVersions: Record<string, string> = {
  // --- Expo SDK 58 / React Native 0.88 (latest stable of both) -------------
  expo: '~58.1.1',
  'expo-updates': '~58.0.23',
  'react-native': '0.88.1',
  // Expo SDK 58 pins 19.3.0 (npm latest: 19.3.1). React Native's renderer is
  // built against one exact React version, so this must not float.
  react: '19.3.0',
  // Expo SDK 58 pins 4.7.1 (npm latest: 4.8.1).
  'react-native-reanimated': '4.7.1',
  // Expo SDK 58 pins 0.13.0 (npm latest: 0.14.1); Reanimated 4.7 requires 0.13.x.
  'react-native-worklets': '0.13.0',
  // Expo SDK 58 pins ~3.3.0 (npm latest: 3.5.1).
  'react-native-gesture-handler': '~3.3.0',
  // Expo SDK 58 pins ~4.30.1 (npm latest: 4.31.0).
  'react-native-screens': '~4.30.1',
  'react-native-safe-area-context': '~5.11.1',
  // Expo SDK 58 pins ~8.28.1 (npm latest: 8.38.0).
  '@sentry/react-native': '~8.28.1',

  // --- Libraries outside Expo's compatibility data: npm latest -------------
  '@react-navigation/native': '7.5.3',
  '@react-navigation/native-stack': '7.21.2',
  '@react-navigation/bottom-tabs': '7.22.1',
  '@tanstack/react-query': '5.108.6',
  'react-native-mmkv': '4.3.2',
  // Peer of react-native-mmkv 4.
  'react-native-nitro-modules': '0.37.2',
  'react-native-keychain': '11.0.0',

  // --- Styling --------------------------------------------------------------
  // Latest STABLE NativeWind (dist-tag `latest`). 5.x is still `rc`.
  nativewind: '4.2.7',

  // --- Build and test tooling ----------------------------------------------
  '@react-native/jest-preset': '0.88.1',
  // Must equal the Metro that Expo SDK 58 runs (`@expo/metro` pins 0.88.1);
  // a second Metro copy breaks `withNxMetro`.
  'metro-config': '0.88.1',
  'metro-resolver': '0.88.1',
  'babel-preset-expo': '~58.0.28',
  // `nativewind/babel` names this plugin without depending on it in a way pnpm
  // exposes to the app, so the app declares it. Without it the bundle step
  // inside Gradle and Xcode fails, while `pnpm exec` and `nx` happen to pass.
  // The 7.x line (dist-tag `latest-7`): Expo SDK 58 runs Babel 7; npm latest
  // is 8.1.5 for Babel 8.
  '@babel/plugin-transform-react-jsx': '7.29.17',
  '@testing-library/react-native': '14.1.1',
  // Peer of @testing-library/react-native 14 (replaces react-test-renderer).
  'test-renderer': '1.3.2',
  '@types/react': '19.3.3',
  // Not installed: used through `pnpm dlx`, and as the minimum in eas.json.
  'eas-cli': '28.2.0',
};

/**
 * Tailwind for the mobile packages. Kept out of `mobileVersions` on purpose:
 * the catalog allows one version per package, and this one legitimately
 * differs from the web group's. NativeWind 4 requires Tailwind 3
 * (`react-native-css-interop` peers on `tailwindcss ~3`), so this is the
 * `v3-lts` dist-tag while web uses `latest` (4.x). It is declared only in
 * `apps/mobile` and `packages/design-system/native`, never at the root.
 * Fold it back into the catalog when NativeWind 5 (Tailwind 4) is stable.
 */
export const mobileTailwindVersion = '3.4.19';
