import {
  formatFiles,
  generateFiles,
  installPackagesTask,
  joinPathFragments,
  logger,
  names,
  readJson,
  readNxJson,
  updateJson,
  updateNxJson,
  writeJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { reactNativeApplicationGenerator } from '@nx/react-native';
import * as path from 'path';
import { hasMobile, readManifest } from '../../utils/manifest-file';
import { mobileVersions } from '../../versions/mobile';
import { NATIVE_ROOT, pickVersions } from '../design-system-native/generator';
import {
  addTsReferences,
  appendLines,
  ensurePublicHoistPattern,
  ensureSourceCondition,
} from '../design-system-native/lib/workspace';
import type { MobileGeneratorSchema } from './schema';

export const MOBILE_ROOT = 'apps/mobile';
const API_CLIENT_ROOT = 'packages/api-client';
const ANALYTICS_ROOT = 'packages/analytics';

/** Stands in for the EAS project id until `eas init` has been run. */
export const EAS_PROJECT_ID_PLACEHOLDER =
  '00000000-0000-0000-0000-000000000000';
export const EAS_OWNER_PLACEHOLDER = 'your-expo-account';

const BUNDLE_ID_PATTERN = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/;
const HOOK_PATTERN = /^use[A-Z][A-Za-z0-9]*$/;

/**
 * `@nx/react-native:application` also sets the app up for the web (Vite,
 * React Native Web, SVG transforms) and for React Native's own Babel preset.
 * This app is native-only and built by Expo's toolchain, so whatever that
 * generator newly added from this list is taken out again. Anything that was
 * already in the workspace (for example Vite, from a web app) is left alone.
 */
const NOT_USED_BY_MOBILE = [
  '@babel/preset-react',
  '@nx/vite',
  '@nx/web',
  '@react-native-community/cli',
  '@react-native-community/cli-platform-android',
  '@react-native-community/cli-platform-ios',
  '@react-native/babel-preset',
  '@react-native/metro-config',
  '@testing-library/react-native',
  '@types/react-dom',
  '@vitejs/plugin-react',
  'jest-environment-jsdom',
  'react-dom',
  'react-native-svg',
  'react-native-svg-transformer',
  'react-native-svg-web',
  'react-native-web',
  'react-test-renderer',
  'ts-jest',
  'vite',
];
const NX_PLUGINS_NOT_USED_BY_MOBILE = [
  // Skips any project that depends on `expo`, so it would infer nothing here.
  '@nx/react-native/plugin',
  '@nx/vite/plugin',
];

/**
 * Root dependencies. `@nx/react-native` (kept for `withNxMetro`) peers on
 * react-native and Metro; without these at the root, pnpm would auto-install
 * an older react-native to satisfy that peer and hoist it beside the app's.
 */
const ROOT_DEPENDENCIES = ['react', 'react-native'];
const ROOT_DEV_DEPENDENCIES = [
  '@types/react',
  'metro-config',
  'metro-resolver',
];

const APP_DEPENDENCIES = [
  '@react-navigation/bottom-tabs',
  '@react-navigation/native',
  '@react-navigation/native-stack',
  '@tanstack/react-query',
  'expo',
  'expo-updates',
  'nativewind',
  'react',
  'react-native',
  'react-native-gesture-handler',
  'react-native-keychain',
  'react-native-mmkv',
  'react-native-nitro-modules',
  'react-native-reanimated',
  'react-native-safe-area-context',
  'react-native-screens',
  'react-native-worklets',
];
const APP_DEV_DEPENDENCIES = [
  '@babel/plugin-transform-react-jsx',
  '@react-native/jest-preset',
  '@testing-library/react-native',
  '@types/react',
  'babel-preset-expo',
  'tailwindcss',
  'test-renderer',
];

interface NormalizedOptions {
  scope: string;
  name: string;
  ios: boolean;
  className: string;
  displayName: string;
  xmlDisplayName: string;
  bundleId: string;
  packagePath: string;
  apiExampleHook: string;
  easProjectId: string;
  /** packages/analytics exists (the instrumentation generator ran first), so the app wires its tracker. */
  hasAnalytics: boolean;
}

function normalizeOptions(
  tree: Tree,
  options: MobileGeneratorSchema,
): NormalizedOptions {
  const manifest = readManifest(tree);
  if (!hasMobile(manifest)) {
    throw new Error(
      'blueprint.json has apps.mobile set to false, so there is no mobile app to generate.',
    );
  }
  if (!tree.exists(joinPathFragments(NATIVE_ROOT, 'package.json'))) {
    throw new Error(
      `${NATIVE_ROOT} does not exist. Run the design-system-native generator first; the app takes its theme and UI from it.`,
    );
  }

  const displayName =
    options.displayName ??
    manifest.name
      .split('-')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  const bundleId =
    options.bundleId ?? `com.example.${manifest.name.replace(/-/g, '')}`;
  if (!BUNDLE_ID_PATTERN.test(bundleId)) {
    throw new Error(
      `bundleId "${bundleId}" must be lowercase reverse-DNS with letters and digits only, for example "com.acme.orders". It is used as both the Android application id and the iOS bundle identifier.`,
    );
  }
  const apiExampleHook = options.apiExampleHook ?? 'useLive';
  if (!HOOK_PATTERN.test(apiExampleHook)) {
    throw new Error(
      `apiExampleHook "${apiExampleHook}" must be the name of a generated React Query hook, for example "useLive".`,
    );
  }

  return {
    scope: manifest.scope,
    name: manifest.name,
    ios: manifest.apps.mobile === 'android+ios',
    className: names(manifest.name).className,
    displayName,
    xmlDisplayName: displayName,
    bundleId,
    packagePath: bundleId.split('.').join('/'),
    apiExampleHook,
    easProjectId: EAS_PROJECT_ID_PLACEHOLDER,
    hasAnalytics: tree.exists(
      joinPathFragments(ANALYTICS_ROOT, 'package.json'),
    ),
  };
}

function writeAppPackageJson(tree: Tree, options: NormalizedOptions): void {
  const { scope, ios } = options;
  const cwd = '{projectRoot}';
  const platforms = ios
    ? '--platform android --platform ios'
    : '--platform android';

  const targets: Record<string, unknown> = {
    start: {
      command: 'expo start --dev-client',
      continuous: true,
      options: { cwd },
    },
    'run-android': {
      command: 'expo run:android',
      continuous: true,
      options: { cwd },
    },
    // The JavaScript bundle and assets for each platform, exactly as
    // `eas update` publishes them. It does not compile native code, so it is
    // safe for `nx run-many -t build` and for CI.
    build: {
      command: `expo export ${platforms} --output-dir dist`,
      options: { cwd },
      cache: true,
      dependsOn: ['^build'],
      // The bundle inlines these, so a different value is a different build.
      inputs: [
        'production',
        '^production',
        { env: 'EXPO_PUBLIC_API_URL' },
        { env: 'EXPO_PUBLIC_ANALYTICS_ENDPOINT' },
        { env: 'EXPO_PUBLIC_OPENOBSERVE_SITE' },
        { env: 'EXPO_PUBLIC_OPENOBSERVE_ORG' },
        { env: 'EXPO_PUBLIC_OPENOBSERVE_CLIENT_TOKEN' },
      ],
      outputs: ['{projectRoot}/dist'],
    },
    'build-android': {
      command: './gradlew assembleRelease',
      options: { cwd: '{projectRoot}/android' },
    },
  };
  if (ios) {
    targets['run-ios'] = {
      command: 'expo run:ios',
      continuous: true,
      options: { cwd },
    };
    targets['pod-install'] = {
      command: 'pod install',
      options: { cwd: '{projectRoot}/ios' },
    };
  }

  const dependencies: Record<string, string> = {
    ...pickVersions(APP_DEPENDENCIES),
    [`${scope}/api-client`]: 'workspace:*',
    [`${scope}/design-system-native`]: 'workspace:*',
    ...(options.hasAnalytics ? { [`${scope}/analytics`]: 'workspace:*' } : {}),
  };

  writeJson(tree, joinPathFragments(MOBILE_ROOT, 'package.json'), {
    name: `${scope}/mobile`,
    version: '0.0.1',
    private: true,
    main: 'src/main.tsx',
    nx: {
      name: 'mobile',
      tags: ['scope:mobile', 'type:app'],
      targets,
    },
    dependencies: sortKeys(dependencies),
    devDependencies: sortKeys(pickVersions(APP_DEV_DEPENDENCIES)),
  });
}

function sortKeys(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record).sort(([a], [b]) => a.localeCompare(b)),
  );
}

function writeExpoConfig(tree: Tree, options: NormalizedOptions): void {
  const { displayName, name, bundleId, ios, easProjectId } = options;
  writeJson(tree, joinPathFragments(MOBILE_ROOT, 'app.json'), {
    expo: {
      name: displayName,
      slug: name,
      owner: EAS_OWNER_PLACEHOLDER,
      version: '1.0.0',
      platforms: ios ? ['android', 'ios'] : ['android'],
      userInterfaceStyle: 'automatic',
      // A native change produces a new fingerprint, and an update published
      // for the old one is not installed on the new binary.
      runtimeVersion: { policy: 'fingerprint' },
      updates: { url: `https://u.expo.dev/${easProjectId}` },
      android: { package: bundleId },
      ...(ios ? { ios: { bundleIdentifier: bundleId } } : {}),
      extra: { eas: { projectId: easProjectId } },
    },
  });
}

function writeEasConfig(tree: Tree, options: NormalizedOptions): void {
  const base: Record<string, unknown> = {};
  const nodeVersion = tree.exists('.nvmrc')
    ? (tree.read('.nvmrc', 'utf-8') ?? '').trim().replace(/^v/, '')
    : '';
  // EAS needs a full version; `.nvmrc` may hold only a major.
  if (/^\d+\.\d+\.\d+$/.test(nodeVersion)) base['node'] = nodeVersion;
  const packageManager: string =
    readJson(tree, 'package.json').packageManager ?? '';
  const pnpmVersion = /^pnpm@(\d+\.\d+\.\d+)/.exec(packageManager)?.[1];
  if (pnpmVersion) base['pnpm'] = pnpmVersion;

  const profile = (
    channel: string,
    apiUrl: string,
    extra: Record<string, unknown>,
  ) => ({
    extends: 'base',
    channel,
    env: { EXPO_PUBLIC_API_URL: apiUrl },
    ...extra,
  });

  writeJson(tree, joinPathFragments(MOBILE_ROOT, 'eas.json'), {
    cli: {
      version: `>= ${mobileVersions['eas-cli']}`,
      appVersionSource: 'remote',
    },
    build: {
      base,
      // A debug build for developers: it loads JavaScript from Metro.
      development: profile('development', 'http://localhost:3000', {
        distribution: 'internal',
        android: { buildType: 'apk', gradleCommand: ':app:assembleDebug' },
        ...(options.ios
          ? { ios: { buildConfiguration: 'Debug', simulator: true } }
          : {}),
      }),
      // A release build for testers, installed directly rather than from a store.
      preview: profile('preview', 'https://api.preview.example.com', {
        distribution: 'internal',
        android: { buildType: 'apk' },
      }),
      production: profile('production', 'https://api.example.com', {
        autoIncrement: true,
        android: { buildType: 'app-bundle' },
      }),
    },
    submit: { production: {} },
  });
}

function cleanRootPackageJson(
  tree: Tree,
  before: { dependencies?: object; devDependencies?: object },
): void {
  const wasThere = (name: string) =>
    name in (before.dependencies ?? {}) ||
    name in (before.devDependencies ?? {});

  updateJson(tree, 'package.json', (json) => {
    json.dependencies ??= {};
    json.devDependencies ??= {};
    for (const name of NOT_USED_BY_MOBILE) {
      if (wasThere(name)) continue;
      delete json.dependencies[name];
      delete json.devDependencies[name];
    }
    for (const [name, version] of Object.entries(
      pickVersions(ROOT_DEPENDENCIES),
    )) {
      delete json.devDependencies[name];
      json.dependencies[name] = version;
    }
    for (const [name, version] of Object.entries(
      pickVersions(ROOT_DEV_DEPENDENCIES),
    )) {
      if (name in json.dependencies) json.dependencies[name] = version;
      else json.devDependencies[name] = version;
    }
    json.dependencies = sortKeys(json.dependencies);
    json.devDependencies = sortKeys(json.devDependencies);
    return json;
  });
}

function cleanNxJson(tree: Tree, pluginsBefore: Set<string>): void {
  const nxJson = readNxJson(tree);
  if (!nxJson?.plugins) return;
  nxJson.plugins = nxJson.plugins.filter((plugin) => {
    const name = typeof plugin === 'string' ? plugin : plugin.plugin;
    return (
      pluginsBefore.has(name) || !NX_PLUGINS_NOT_USED_BY_MOBILE.includes(name)
    );
  });
  updateNxJson(tree, nxJson);
}

export async function mobileGenerator(
  tree: Tree,
  schema: MobileGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const options = normalizeOptions(tree, schema);
  const { scope, ios } = options;

  const rootPackageBefore = readJson(tree, 'package.json');
  const pluginsBefore = new Set(
    (readNxJson(tree)?.plugins ?? []).map((plugin) =>
      typeof plugin === 'string' ? plugin : plugin.plugin,
    ),
  );

  // The Nx project skeleton: tsconfig files, ESLint and Jest wiring, project
  // registration. Its callback (package install, `sync-deps`, which writes `*`
  // ranges into the app's package.json) is deliberately not run.
  await reactNativeApplicationGenerator(tree, {
    directory: MOBILE_ROOT,
    name: 'mobile',
    displayName: options.displayName,
    tags: 'scope:mobile,type:app',
    unitTestRunner: 'jest',
    e2eTestRunner: 'none',
    linter: 'eslint',
    bundler: 'vite',
    install: false,
    useProjectJson: false,
    skipFormat: true,
  });

  // Its native projects target the React Native version Nx ships templates
  // for, and its sources are web-capable samples. Replace both.
  for (const stale of [
    'android',
    'ios',
    'src',
    'public',
    'Gemfile',
    'index.html',
    'vite.config.mts',
    '.babelrc.js',
    'metro.config.js',
    'jest.config.cts',
    'jest.config.ts',
    'app.json',
  ]) {
    tree.delete(joinPathFragments(MOBILE_ROOT, stale));
  }

  const templateOptions = { ...options, tmpl: '' };
  const files = (folder: string) => path.join(__dirname, 'files', folder);
  generateFiles(tree, files('app'), MOBILE_ROOT, templateOptions);
  if (!options.hasAnalytics) {
    tree.delete(joinPathFragments(MOBILE_ROOT, 'src/lib/analytics.ts'));
  }
  generateFiles(
    tree,
    files('android'),
    joinPathFragments(MOBILE_ROOT, 'android'),
    templateOptions,
  );
  tree.changePermissions(
    joinPathFragments(MOBILE_ROOT, 'android/gradlew'),
    '755',
  );
  if (ios) {
    generateFiles(
      tree,
      files('ios'),
      joinPathFragments(MOBILE_ROOT, 'ios'),
      templateOptions,
    );
    generateFiles(tree, files('gemfile'), MOBILE_ROOT, templateOptions);
  }

  writeAppPackageJson(tree, options);
  writeExpoConfig(tree, options);
  writeEasConfig(tree, options);

  // TypeScript: no SVG typings (no SVG transformer), NativeWind's `className`.
  updateJson(
    tree,
    joinPathFragments(MOBILE_ROOT, 'tsconfig.app.json'),
    (json) => {
      delete json.files;
      return json;
    },
  );
  const referenced = [NATIVE_ROOT];
  if (tree.exists(joinPathFragments(API_CLIENT_ROOT, 'package.json'))) {
    referenced.push(API_CLIENT_ROOT);
  } else {
    logger.warn(
      `${API_CLIENT_ROOT} is not in the workspace yet. apps/mobile imports ${scope}/api-client, so run the api-client generator before installing.`,
    );
  }
  if (options.hasAnalytics) referenced.push(ANALYTICS_ROOT);
  addTsReferences(
    tree,
    joinPathFragments(MOBILE_ROOT, 'tsconfig.app.json'),
    referenced.map((root) => `../../${root}/tsconfig.lib.json`),
  );

  // ESLint must not walk the native projects or build output.
  const eslintConfig = joinPathFragments(MOBILE_ROOT, 'eslint.config.mjs');
  if (tree.exists(eslintConfig)) {
    const content = tree.read(eslintConfig, 'utf-8') ?? '';
    tree.write(
      eslintConfig,
      content.replace(
        "ignores: ['public', '.cache', 'node_modules', '**/out-tsc']",
        "ignores: ['android', 'ios', 'dist', '.expo', 'node_modules', '**/out-tsc']",
      ),
    );
  }

  cleanRootPackageJson(tree, rootPackageBefore);
  cleanNxJson(tree, pluginsBefore);
  ensureSourceCondition(tree, scope);
  // Gradle and CocoaPods find React Native packages from the workspace root.
  ensurePublicHoistPattern(tree, '*react-native*');
  appendLines(
    tree,
    '.gitignore',
    '# Mobile: never commit Firebase config, signing keys or provisioning profiles',
    [
      'google-services.json',
      'GoogleService-Info.plist',
      '*.keystore',
      '*.jks',
      '*.p8',
      '*.p12',
      '*.mobileprovision',
      '*.provisionprofile',
      '.expo/',
    ],
  );

  await formatFiles(tree);
  return () => installPackagesTask(tree);
}

export default mobileGenerator;
