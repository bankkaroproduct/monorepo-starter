# Generator contracts

How the generators in `packages/blueprint` fit together. The product standard is in `blueprint-spec.md`; this file is the engineering agreement between generators.

## Flow

1. A new workspace is created with `create-nx-workspace --preset=ts --pm=pnpm` (see `docs/development/scaffold-commands.md` for the exact flags).
2. `preset` resolves the answers into `blueprint.json` and writes the baseline files.
3. `preset` then calls the other generators, in the order below, for whatever the manifest selected.

Every generator other than `preset` starts with `readManifest(tree)` from `src/utils/manifest-file.ts` and renders conditionally from the manifest. It must not ask questions the manifest already answers.

## Generators and what they own

| Generator              | Creates                                                                                                                                                                        | Runs when                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `preset`               | `blueprint.json`, baseline files (including `docs/observability.md`), then orchestrates                                                                                        | always                               |
| `schemas`              | `packages/schemas` → `@<scope>/schemas`                                                                                                                                        | API selected                         |
| `api`                  | `apps/api`, `libs/platform/config` → `@<scope>/platform-config`, `tools/scripts/export-openapi.ts`                                                                             | API selected                         |
| `database`             | `libs/platform/database` → `@<scope>/platform-database`                                                                                                                        | `database` is `postgres` or `sqlite` |
| `redis`                | `libs/platform/redis` → `@<scope>/platform-redis`                                                                                                                              | `redis` is true                      |
| `queue`                | `libs/platform/queue` → `@<scope>/platform-queue`; processors in `apps/api` when `jobs` is `in-process`                                                                        | `jobs` is not `none`                 |
| `worker`               | `apps/worker`                                                                                                                                                                  | `jobs` is `worker`                   |
| `storage`              | `libs/platform/storage` → `@<scope>/platform-storage`                                                                                                                          | `storage` is true                    |
| `deploy`               | `appspec.yml`, `deploy/` scripts (CodeDeploy + pm2)                                                                                                                            | API selected                         |
| `instrumentation`      | `packages/analytics` → `@<scope>/analytics`; with PostgreSQL also the `CreateUserEvents` migration, `UserEventEntity` and `sql/journey-writer.sql` in `libs/platform/database` | any web or mobile app (before them)  |
| `api-client`           | `packages/api-client` → `@<scope>/api-client`, root `orval.config.ts`, committed `openapi.json`                                                                                | API plus any web or mobile app       |
| `design-system-web`    | `packages/design-system/web` → `@<scope>/design-system`                                                                                                                        | any web app                          |
| `web-app`              | `apps/platform` or `apps/admin` (option `name`)                                                                                                                                | `platform` / `admin`                 |
| `marketing`            | `apps/marketing` (Next.js)                                                                                                                                                     | `marketing`                          |
| `design-system-native` | `packages/design-system/tokens` → `@<scope>/design-system-tokens`, `packages/design-system/native` → `@<scope>/design-system-native`                                           | mobile selected                      |
| `mobile`               | `apps/mobile`                                                                                                                                                                  | mobile selected                      |

`apps/api` wires the platform libraries itself, from the manifest: `app.module.ts` and the env schema in `platform-config` are rendered with the database, Redis, queue and storage parts already included or left out. The library generators create the libraries; they do not edit the API.

## Library entry points

| Package                      | Must export                                                   |
| ---------------------------- | ------------------------------------------------------------- |
| `@<scope>/platform-config`   | `ConfigModule` (global), `envSchema`, type `Env`, `loadEnv()` |
| `@<scope>/platform-database` | `DatabaseModule`, `BaseEntity`, `dataSourceOptions`           |
| `@<scope>/platform-redis`    | `RedisModule`, injection token `REDIS`                        |
| `@<scope>/platform-queue`    | `QueueModule`, `QUEUE_NAMES`                                  |
| `@<scope>/platform-storage`  | `StorageModule`, `StorageService`                             |
| `@<scope>/api-client`        | generated React Query hooks, `configureApiClient()`           |
| `@<scope>/schemas`           | Zod schemas shared by server and clients                      |

## Conventions every generator follows

- **Build on official Nx generators** (`@nx/nest`, `@nx/react`, `@nx/next`, `@nx/react-native`, `@nx/js`) for project skeletons and configuration, then replace or add source files from templates. Do not hand-write tsconfig, bundler or lint configuration an Nx generator already produces correctly.
- **Tags:** `scope:server|web|mobile|shared` and `type:app|lib|ui`, as in `blueprint-spec.md` section 3.
- **Package linking:** `workspace:*`, with an `exports` condition named `@<scope>/source` pointing at `./src/index.ts`. `tsconfig.base.json` gets `customConditions: ["@<scope>/source"]`. No `paths`.
- **Versions:** dependency versions come from `src/versions/<group>.ts` (`server`, `web`, `mobile`, `tooling`). Each is the latest stable release, checked with `npm view <pkg> version` when added. A package that appears in two groups must have the same version in both; `versions.spec.ts` enforces this.
- **Templates:** live under the generator's `files/` directory with the `__tmpl__` suffix and are rendered with `generateFiles(..., { tmpl: '' })`.
- **Root files:** change `nx.json`, root `package.json`, `tsconfig.base.json` and `pnpm-workspace.yaml` only through `updateJson` or equivalent additive edits that are safe to run twice.
- **Tests:** generated projects use Vitest. Jest is allowed only in `apps/mobile`.
- **No authentication code**, no Dockerfiles for applications, no OpenTelemetry, no feature flags.
- **Observability:** errors are reported to OpenObserve, never Sentry. Server code logs through the Nest `Logger` following `docs/observability.md` of the generated project (fixed message, values as fields, errors under `err`). A client app reports to `_rumlog` with its own `service` and stays silent until its OpenObserve variables are set.
- **Nothing project-specific:** no company, partner or product names in templates.

## Verification

Each generator has a `generator.spec.ts` that runs it against `createTreeWithEmptyWorkspace()` and asserts on the files that matter.

A generator is only done when a real workspace scaffolded with it passes `lint`, `typecheck`, `test` and `build`. Suggested recipe:

```sh
# in this repo
pnpm nx build blueprint

# in a scratch directory
pnpm dlx create-nx-workspace@24.1.1 demo --preset=ts --pm=pnpm --formatter=prettier --linter=eslint --nxCloud=skip --analytics=false --skipGitHubPush --interactive=false
cd demo
pnpm add -Dw <path-to-this-repo>/packages/blueprint
pnpm nx g @monorepo-starter/blueprint:preset demo --platform --jobs=worker
pnpm nx g @monorepo-starter/blueprint:<generator>
pnpm install && pnpm nx run-many -t lint typecheck test build
```
