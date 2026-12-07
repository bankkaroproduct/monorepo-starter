# Scaffold commands

Every generator command run against this repo, in order.

```sh
pnpm dlx create-nx-workspace@24.1.1 monorepo-starter --preset=ts --pm=pnpm --formatter=prettier --linter=eslint --nxCloud=skip --analytics=false --aiAgents=claude --skipGitHubPush --interactive=false
pnpm add -Dw @nx/plugin@24.1.0 @nx/eslint@24.1.0 @nx/vitest@24.1.0
pnpm nx g @nx/plugin:plugin packages/blueprint --name=blueprint --linter=eslint --unitTestRunner=vitest --e2eTestRunner=none --tags=scope:tooling,type:plugin
```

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

```sh
pnpm nx g @monorepo-starter/blueprint:preset full --platform --jobs=worker --storage    # PostgreSQL, worker, Redis, S3
pnpm nx g @monorepo-starter/blueprint:preset light --api --database=sqlite --jobs=in-process
pnpm nx g @monorepo-starter/blueprint:preset lite --api --database=none
```
