# Scaffold commands

Every generator command run against this repo, in order.

```sh
pnpm dlx create-nx-workspace@24.1.1 monorepo-starter --preset=ts --pm=pnpm --formatter=prettier --linter=eslint --nxCloud=skip --analytics=false --aiAgents=claude --skipGitHubPush --interactive=false
pnpm add -Dw @nx/plugin@24.1.0 @nx/eslint@24.1.0 @nx/vitest@24.1.0
pnpm nx g @nx/plugin:plugin packages/blueprint --name=blueprint --linter=eslint --unitTestRunner=vitest --e2eTestRunner=none --tags=scope:tooling,type:plugin
```

## Mobile generators

`design-system-native` and `mobile` were written by hand under `packages/blueprint/src/generators/`; no Nx generator created them. What they are built from:

- **Project skeletons** come from `@nx/js:library` (the two design-system packages) and `@nx/react-native:application` (the app), called from the generators.
- **Native projects** (`mobile/files/android`, `mobile/files/ios`) are `expo-template-bare-minimum@58.0.37`, which is the React Native 0.88.1 template with Expo modules already wired on both platforms. `@nx/react-native` 24.1.0 ships native templates for React Native 0.84, so its `android/` and `ios/` output is replaced. Changes made to the Expo template: names and ids templated; splash-screen theme, images and optional permissions removed; `LaunchScreen.storyboard` and `Gemfile` taken from `@react-native-community/template@0.88.1`; `debug.keystore` removed; `expo-updates` settings added to `AndroidManifest.xml`, `strings.xml` and `Expo.plist`.

To move to a new Expo SDK: update the block in `src/versions/mobile.ts` from that SDK's `bundledNativeModules.json`, then re-derive the native templates from the matching `expo-template-bare-minimum` and re-apply the changes above.

```sh
npm pack expo-template-bare-minimum@sdk-58
npm pack @react-native-community/template@0.88
```
