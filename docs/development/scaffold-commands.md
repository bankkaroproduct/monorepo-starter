# Scaffold commands

Every generator command run against this repo, in order.

```sh
pnpm dlx create-nx-workspace@24.1.1 monorepo-starter --preset=ts --pm=pnpm --formatter=prettier --linter=eslint --nxCloud=skip --analytics=false --aiAgents=claude --skipGitHubPush --interactive=false
pnpm add -Dw @nx/plugin@24.1.0 @nx/eslint@24.1.0 @nx/vitest@24.1.0
pnpm nx g @nx/plugin:plugin packages/blueprint --name=blueprint --linter=eslint --unitTestRunner=vitest --e2eTestRunner=none --tags=scope:tooling,type:plugin
```

## Web generators

The `api-client`, `design-system-web`, `web-app` and `marketing` generators call these Nx generators (through their programmatic API, with the same options as the commands below) and then replace or add source files from their templates.

```sh
# api-client
pnpm nx g @nx/js:library packages/api-client --name=api-client --importPath=@<scope>/api-client --bundler=tsc --linter=eslint --unitTestRunner=vitest --testEnvironment=node --tags=scope:shared,type:lib --minimal
# design-system-web
pnpm nx g @nx/react:library packages/design-system/web --name=design-system --importPath=@<scope>/design-system --bundler=vite --compiler=swc --linter=eslint --unitTestRunner=vitest --style=css --component=false --tags=scope:web,type:ui
pnpm nx g @nx/storybook:configuration design-system --uiFramework=@storybook/react-vite --interactionTests=false
# web-app (name is platform or admin; port 4200 or 4201)
pnpm nx g @nx/react:application apps/<name> --name=<name> --bundler=vite --compiler=swc --linter=eslint --unitTestRunner=vitest --e2eTestRunner=none --style=css --routing=false --port=<port> --tags=scope:web,type:app
# marketing
pnpm nx g @nx/next:application apps/marketing --name=marketing --appDir --src --linter=eslint --unitTestRunner=vitest --e2eTestRunner=none --style=css --tags=scope:web,type:app
```

Manual fixes the generators apply on top, and why:

- The `ts` preset template names the root package `@org/source`. Each web generator renames it and the `customConditions` entry in `tsconfig.base.json` to `@<scope>/source` before calling Nx, because Nx derives the export condition of new packages from the root package name.
- Nx writes some files unformatted (the ESLint configs are built from an AST), so each generator formats once before applying its exact-string edits. An edit whose anchor is missing throws; that is how a change in an Nx template is noticed.
- Nx only installs when the root `package.json` changed. The generators always install, because `workspace:*` dependencies added to an app are linked by the install.
- Versions Nx writes are replaced with the ones in `src/versions/web.ts`.
- `apps/<name>/tsconfig.app.json` and `apps/marketing/tsconfig.json` get the project references `nx sync` would write (a `tsconfig.lib.json` path for the former, the project directory for the latter).
- Next.js (Turbopack) has no setting for custom export conditions. The marketing app aliases the design system to its source in `next.config.js`. It reads the API client from its built output, because Turbopack does not map the `.js` import specifiers in that package's source back to `.ts` files; the `dev` target therefore depends on `^build`.
- Storybook 11 is outside the peer range of `@nx/storybook` 24.1 (`<11`). The inferred `storybook` and `build-storybook` targets work; pnpm prints a peer warning.

## Server generators

`schemas`, `api`, `database`, `redis`, `queue`, `worker`, `storage` and `deploy` were written by hand in `packages/blueprint/src/generators` (no generator was used to create them). What they run inside a generated project:

| Generator                                               | Nx generator it builds on                                                                                      |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `schemas`                                               | `@nx/js:library` (`--bundler=tsc --unitTestRunner=vitest --minimal`, tags `scope:shared,type:lib`)             |
| `api`, `worker`                                         | `@nx/nest:application` (`--unitTestRunner=vitest --e2eTestRunner=none --strict`, tags `scope:server,type:app`) |
| `api` (config), `database`, `redis`, `queue`, `storage` | `@nx/nest:library` (`--buildable --unitTestRunner=vitest --strict`, tags `scope:server,type:lib`)              |
| `deploy`                                                | none (templates only)                                                                                          |

Fixes applied on top of the Nx output, in `src/utils/server-project.ts`:

- Called from code, the Nx generators default to `project.json`; `useProjectJson: false` keeps the project configuration in `package.json`, as the CLI does.
- The package name and the source export condition are rewritten to the project's scope (`@<scope>/source`); Nx derives both from the root package name, which `create-nx-workspace` leaves as `@org/source`.
- `tsconfig.spec.json` gets `experimentalDecorators` and `emitDecoratorMetadata` (the library generator omits them) and a reference to the runtime tsconfig.
- `vitest.config.mts` gets `resolve.conditions`, so tests resolve workspace packages to their source.
- An app's `tsconfig.app.json` emits to `out-tsc/app`: `dist` is cleaned by webpack on every build.
- Workspace dependencies (`workspace:*` plus a TypeScript project reference) are written for the projects that exist when a generator runs, so the generators can run in any order and `nx sync:check` stays clean.

Proof workspaces (2026-12-07), each created with the first command above for a scratch name, then `preset` and the server generators, then `pnpm nx run-many -t lint typecheck test build`:

````sh
pnpm nx g @monorepo-starter/blueprint:preset full --platform --jobs=worker --storage    # PostgreSQL, worker, Redis, S3
pnpm nx g @monorepo-starter/blueprint:preset light --api --database=sqlite --jobs=in-process
pnpm nx g @monorepo-starter/blueprint:preset lite --api --database=none
## Mobile generators

`design-system-native` and `mobile` were written by hand under `packages/blueprint/src/generators/`; no Nx generator created them. What they are built from:

- **Project skeletons** come from `@nx/js:library` (the two design-system packages) and `@nx/react-native:application` (the app), called from the generators.
- **Native projects** (`mobile/files/android`, `mobile/files/ios`) are `expo-template-bare-minimum@58.0.37`, which is the React Native 0.88.1 template with Expo modules already wired on both platforms. `@nx/react-native` 24.1.0 ships native templates for React Native 0.84, so its `android/` and `ios/` output is replaced. Changes made to the Expo template: names and ids templated; splash-screen theme, images and optional permissions removed; `LaunchScreen.storyboard` and `Gemfile` taken from `@react-native-community/template@0.88.1`; `debug.keystore` removed; `expo-updates` settings added to `AndroidManifest.xml`, `strings.xml` and `Expo.plist`.

To move to a new Expo SDK: update the block in `src/versions/mobile.ts` from that SDK's `bundledNativeModules.json`, then re-derive the native templates from the matching `expo-template-bare-minimum` and re-apply the changes above.

```sh
npm pack expo-template-bare-minimum@sdk-58
npm pack @react-native-community/template@0.88
````
