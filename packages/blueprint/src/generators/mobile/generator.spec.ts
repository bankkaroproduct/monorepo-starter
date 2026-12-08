import { readJson, readNxJson, writeJson, type Tree } from '@nx/devkit';
import type { MobileTarget } from '../../manifest';
import { mobileTailwindVersion, mobileVersions } from '../../versions/mobile';
import { designSystemNativeGenerator } from '../design-system-native/generator';
import { createBlueprintWorkspace } from '../design-system-native/lib/testing';
import {
  EAS_OWNER_PLACEHOLDER,
  EAS_PROJECT_ID_PLACEHOLDER,
  mobileGenerator,
} from './generator';

const APP = 'apps/mobile';
const TIMEOUT = 180_000;

async function scaffold(mobile: MobileTarget): Promise<Tree> {
  const tree = createBlueprintWorkspace({ name: 'demo-app', mobile });
  // Stands in for the api-client generator, which runs before this one.
  writeJson(tree, 'packages/api-client/package.json', {
    name: '@demo-app/api-client',
  });
  await designSystemNativeGenerator(tree);
  await mobileGenerator(tree);
  return tree;
}

function listFiles(tree: Tree, dir: string): string[] {
  return tree.children(dir).flatMap((child) => {
    const path = `${dir}/${child}`;
    return tree.isFile(path) ? [path] : listFiles(tree, path);
  });
}

describe('mobile generator', () => {
  describe('android+ios', () => {
    let tree: Tree;
    beforeAll(async () => {
      tree = await scaffold('android+ios');
    }, TIMEOUT);

    it('registers the app with its tags and explicit targets', () => {
      const pkg = readJson(tree, `${APP}/package.json`);
      expect(pkg.name).toBe('@demo-app/mobile');
      expect(pkg.main).toBe('src/main.tsx');
      expect(pkg.nx.tags).toEqual(['scope:mobile', 'type:app']);
      expect(Object.keys(pkg.nx.targets).sort()).toEqual([
        'build',
        'build-android',
        'pod-install',
        'run-android',
        'run-ios',
        'start',
      ]);
      expect(pkg.nx.targets.build.command).toBe(
        'expo export --platform android --platform ios --output-dir dist',
      );
    });

    it('installs only expo and expo-updates from Expo, at catalog versions', () => {
      const pkg = readJson(tree, `${APP}/package.json`);
      const expoPackages = Object.keys(pkg.dependencies).filter(
        (name) => name === 'expo' || name.startsWith('expo-'),
      );
      expect(expoPackages).toEqual(['expo', 'expo-updates']);
      expect(pkg.dependencies['expo-router']).toBeUndefined();

      const all = { ...pkg.dependencies, ...pkg.devDependencies };
      for (const [name, version] of Object.entries(all)) {
        expect(version, name).not.toBe('*');
        if (!name.startsWith('@demo-app/')) {
          expect(version, name).toBe(
            name === 'tailwindcss'
              ? mobileTailwindVersion
              : mobileVersions[name],
          );
        }
      }
      expect(pkg.dependencies['@demo-app/api-client']).toBe('workspace:*');
      expect(pkg.dependencies['@demo-app/design-system-native']).toBe(
        'workspace:*',
      );
    });

    it('wires Expo modules into the Android project', () => {
      const settings = tree.read(`${APP}/android/settings.gradle`, 'utf-8');
      expect(settings).toContain('id("expo-autolinking-settings")');
      expect(settings).toContain('expoAutolinking.useExpoModules()');
      expect(settings).toContain("rootProject.name = 'DemoApp'");

      const application = tree.read(
        `${APP}/android/app/src/main/java/com/example/demoapp/MainApplication.kt`,
        'utf-8',
      );
      expect(application).toContain('package com.example.demoapp');
      expect(application).toContain('ExpoReactHostFactory.getDefaultReactHost');

      const properties = tree.read(`${APP}/android/gradle.properties`, 'utf-8');
      expect(properties).toContain('newArchEnabled=true');
      expect(properties).toContain('hermesEnabled=true');
    });

    it('wires Expo modules into the iOS project', () => {
      const podfile = tree.read(`${APP}/ios/Podfile`, 'utf-8');
      expect(podfile).toContain('use_expo_modules!');
      expect(podfile).toContain("target 'DemoApp' do");

      const delegate = tree.read(
        `${APP}/ios/DemoApp/AppDelegate.swift`,
        'utf-8',
      );
      expect(delegate).toContain('class AppDelegate: ExpoAppDelegate');
      expect(delegate).toContain('ExpoReactNativeFactory');

      const project = tree.read(
        `${APP}/ios/DemoApp.xcodeproj/project.pbxproj`,
        'utf-8',
      );
      expect(project).toContain(
        'PRODUCT_BUNDLE_IDENTIFIER = com.example.demoapp;',
      );
      expect(tree.exists(`${APP}/Gemfile`)).toBe(true);
    });

    it('configures EAS Update with the fingerprint policy on both platforms', () => {
      const { expo } = readJson(tree, `${APP}/app.json`);
      expect(expo.runtimeVersion).toEqual({ policy: 'fingerprint' });
      expect(expo.owner).toBe(EAS_OWNER_PLACEHOLDER);
      expect(expo.extra.eas.projectId).toBe(EAS_PROJECT_ID_PLACEHOLDER);
      expect(expo.ios.bundleIdentifier).toBe('com.example.demoapp');

      const manifest = tree.read(
        `${APP}/android/app/src/main/AndroidManifest.xml`,
        'utf-8',
      );
      expect(manifest).toContain(
        `https://u.expo.dev/${EAS_PROJECT_ID_PLACEHOLDER}`,
      );
      expect(
        tree.read(
          `${APP}/android/app/src/main/res/values/strings.xml`,
          'utf-8',
        ),
      ).toContain('file:fingerprint');

      const plist = tree.read(
        `${APP}/ios/DemoApp/Supporting/Expo.plist`,
        'utf-8',
      );
      expect(plist).toContain('EXUpdatesRuntimeVersion');
      expect(plist).toContain('file:fingerprint');

      const eas = readJson(tree, `${APP}/eas.json`);
      expect(Object.keys(eas.build)).toEqual([
        'base',
        'development',
        'preview',
        'production',
      ]);
      expect(eas.build.base).toEqual({ node: '24.3.0', pnpm: '10.28.1' });
    });

    it('commits no signing material and ignores it', () => {
      const files = listFiles(tree, APP);
      expect(
        files.filter((file) =>
          /(\.keystore|\.jks|google-services\.json|\.mobileprovision)$/.test(
            file,
          ),
        ),
      ).toEqual([]);
      for (const ignoreFile of [`${APP}/.gitignore`, '.gitignore']) {
        const ignore = tree.read(ignoreFile, 'utf-8');
        expect(ignore).toContain('google-services.json');
        expect(ignore).toContain('*.keystore');
        expect(ignore).toContain('*.mobileprovision');
      }
    });

    it('enters through registerRootComponent and the generated API client', () => {
      const main = tree.read(`${APP}/src/main.tsx`, 'utf-8');
      expect(main).toContain('registerRootComponent(');
      expect(tree.read(`${APP}/src/lib/api.ts`, 'utf-8')).toContain(
        "import { configureApiClient } from '@demo-app/api-client'",
      );
      expect(tree.read(`${APP}/src/screens/HomeScreen.tsx`, 'utf-8')).toContain(
        "import { useLive } from '@demo-app/api-client'",
      );
      expect(readJson(tree, `${APP}/tsconfig.app.json`).references).toEqual([
        { path: '../../packages/design-system/native/tsconfig.lib.json' },
        { path: '../../packages/api-client/tsconfig.lib.json' },
      ]);
    });

    it('reports JavaScript errors to OpenObserve, not Sentry', () => {
      const main = tree.read(`${APP}/src/main.tsx`, 'utf-8');
      expect(main).toContain('initErrorReporting();');
      expect(tree.read(`${APP}/src/lib/error-reporting.ts`, 'utf-8')).toContain(
        '/rum/v1/',
      );
      expect(tree.read(`${APP}/src/config/env.ts`, 'utf-8')).toContain(
        "process.env.EXPO_PUBLIC_OPENOBSERVE_ORG || 'demo-app'",
      );
      expect(
        readJson(tree, `${APP}/package.json`).dependencies,
      ).not.toHaveProperty('@sentry/react-native');
    });

    it('uses Metro and Babel as the spec lays out', () => {
      const metro = tree.read(`${APP}/metro.config.js`, 'utf-8');
      expect(metro).toContain("require('expo/metro-config')");
      expect(metro).toContain('withNxMetro');
      expect(metro).toContain('withNativeWind');

      const babel = tree.read(`${APP}/.babelrc.js`, 'utf-8');
      expect(babel).toContain('babel-preset-expo');
      expect(babel).toContain('nativewind/babel');

      const jest = tree.read(`${APP}/jest.config.cts`, 'utf-8');
      expect(jest).toContain("preset: '@react-native/jest-preset'");
    });

    it('removes the web setup the Nx generator adds and aligns root versions', () => {
      const root = readJson(tree, 'package.json');
      const all = { ...root.dependencies, ...root.devDependencies };
      for (const name of ['react-native-web', 'react-dom', 'ts-jest']) {
        expect(all[name], name).toBeUndefined();
      }
      expect(root.dependencies['react-native']).toBe(
        mobileVersions['react-native'],
      );
      expect(root.dependencies.react).toBe(mobileVersions['react']);
      expect(tree.exists(`${APP}/vite.config.mts`)).toBe(false);
      expect(tree.exists(`${APP}/index.html`)).toBe(false);

      const plugins = (readNxJson(tree)?.plugins ?? []).map((plugin) =>
        typeof plugin === 'string' ? plugin : plugin.plugin,
      );
      expect(plugins).not.toContain('@nx/react-native/plugin');
      expect(plugins).not.toContain('@nx/vite/plugin');
      expect(plugins).toContain('@nx/jest/plugin');
    });

    it('adds the hoist pattern Gradle needs exactly once', async () => {
      const workspace = tree.read('pnpm-workspace.yaml', 'utf-8') ?? '';
      expect(workspace.match(/\*react-native\*/g)).toHaveLength(1);
    });

    it('leaves no unrendered template syntax behind', () => {
      for (const file of listFiles(tree, APP)) {
        expect(file).not.toContain('__tmpl__');
        expect(file).not.toContain('__className__');
        if (/\.(png|webp|jar)$/.test(file)) continue;
        expect(tree.read(file, 'utf-8'), file).not.toContain('<%');
      }
    });
  });

  describe('android', () => {
    let tree: Tree;
    beforeAll(async () => {
      tree = await scaffold('android');
    }, TIMEOUT);

    it('generates no iOS project and no iOS targets', () => {
      expect(tree.exists(`${APP}/ios`)).toBe(false);
      expect(tree.exists(`${APP}/Gemfile`)).toBe(false);
      expect(tree.exists(`${APP}/android/settings.gradle`)).toBe(true);

      const pkg = readJson(tree, `${APP}/package.json`);
      expect(pkg.nx.targets['run-ios']).toBeUndefined();
      expect(pkg.nx.targets['pod-install']).toBeUndefined();
      expect(pkg.nx.targets.build.command).toBe(
        'expo export --platform android --output-dir dist',
      );

      const { expo } = readJson(tree, `${APP}/app.json`);
      expect(expo.platforms).toEqual(['android']);
      expect(expo.ios).toBeUndefined();
      expect(readJson(tree, `${APP}/eas.json`).build.development.ios).toBe(
        undefined,
      );
    });
  });

  describe('options and guards', () => {
    it(
      'applies displayName and bundleId',
      async () => {
        const tree = createBlueprintWorkspace({
          name: 'demo-app',
          mobile: 'android',
        });
        await designSystemNativeGenerator(tree);
        await mobileGenerator(tree, {
          displayName: 'Orders & Returns',
          bundleId: 'com.acme.orders',
          apiExampleHook: 'useListOrders',
        });

        expect(
          tree.exists(
            `${APP}/android/app/src/main/java/com/acme/orders/MainActivity.kt`,
          ),
        ).toBe(true);
        expect(tree.read(`${APP}/android/app/build.gradle`, 'utf-8')).toContain(
          'applicationId "com.acme.orders"',
        );
        expect(
          tree.read(
            `${APP}/android/app/src/main/res/values/strings.xml`,
            'utf-8',
          ),
        ).toContain('Orders &amp; Returns');
        expect(
          tree.read(`${APP}/src/screens/HomeScreen.tsx`, 'utf-8'),
        ).toContain("'Orders & Returns'");
        expect(tree.read(`${APP}/src/App.spec.tsx`, 'utf-8')).toContain(
          'useListOrders',
        );
      },
      TIMEOUT,
    );

    it(
      'rejects an invalid bundle id',
      async () => {
        const tree = createBlueprintWorkspace({
          name: 'demo-app',
          mobile: 'android',
        });
        await designSystemNativeGenerator(tree);
        await expect(
          mobileGenerator(tree, { bundleId: 'Not A Bundle' }),
        ).rejects.toThrow(/bundleId/);
      },
      TIMEOUT,
    );

    it('requires the native design system', async () => {
      const tree = createBlueprintWorkspace({
        name: 'demo-app',
        mobile: 'android',
      });
      await expect(mobileGenerator(tree)).rejects.toThrow(
        /design-system-native/,
      );
    });

    it('refuses to run for a project without a mobile app', async () => {
      const tree = createBlueprintWorkspace({ name: 'site', marketing: true });
      await expect(mobileGenerator(tree)).rejects.toThrow(/mobile/);
    });
  });
});
