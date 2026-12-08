# Golden Path — Blueprint Generator Spec

Status: draft 1, 2026-12-07. Supersedes `golden-path-engineering-monorepo-architecture.md` as the source of truth for scaffolding.

Derived from an audit of four existing monorepos (Atelier, Savvr, Travel Service, Perks) plus the decisions recorded in section 12. Where the repos disagreed, the choice made here is stated with its reason.

---

## 1. What the blueprint is

A single repo containing:

1. **An Nx plugin** with one generator per capability. Generators are the only thing that writes project code.
2. **A manifest** (`blueprint.json`) that records what a project selected. It is the contract between the interview and the generators.
3. **A Claude Code skill** (`/scaffold`) that interviews a PM or developer in plain English, or accepts direct technical selections, and writes the manifest.
4. **A CLI prompt** that asks the same questions as multiple choice, for use without Claude.
5. **A CI matrix** that generates every supported profile and runs lint, typecheck, test and build on it.

Rule: the interview decides _what_ to scaffold; generators decide _how_. Two projects with the same manifest get identical output.

## 2. Interview and manifest

### Questions

| #   | Question (plain English)                                                           | Manifest field   | Values                                          |
| --- | ---------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------- |
| 1   | What is the project called?                                                        | `name`, `scope`  | string; npm scope `@<name>`                     |
| 2   | Does it need a public, search-indexed website?                                     | `apps.marketing` | boolean                                         |
| 3   | Does it need a logged-in web product for customers or partners?                    | `apps.platform`  | boolean                                         |
| 4   | Does it need an internal admin panel?                                              | `apps.admin`     | boolean                                         |
| 5   | Does it need a mobile app? Which platforms?                                        | `apps.mobile`    | `false` \| `android` \| `android+ios`           |
| 6   | Does it need its own backend API?                                                  | `apps.api`       | boolean (forced `true` if 3, 4 or 5 is yes)     |
| 7   | How much data, and how many writers?                                               | `database`       | `postgres` \| `sqlite` \| `none`                |
| 8   | Any slow, scheduled or retryable work (emails, imports, reports, sync)? How heavy? | `jobs`           | `none` \| `in-process` \| `worker`              |
| 9   | Does it need caching, rate limiting or shared state across instances?              | `redis`          | boolean (forced `true` if `jobs` is not `none`) |
| 10  | Does it store uploaded files?                                                      | `storage`        | boolean (S3)                                    |

### Derivation rules

- SEO required → `apps.marketing` (Next.js). Everything else on the web is a React SPA.
- `database: sqlite` is offered only when there is one API instance and no worker app. Otherwise `postgres`.
- `jobs: in-process` → queue and processors live in the API (one or two light jobs). `jobs: worker` → separate `apps/worker`. Both require Redis.
- Any web or mobile app plus an API → `packages/api-client` is generated.
- Any web app → an empty `packages/design-system/web` package is generated. Mobile → empty `packages/design-system/{tokens,native}` packages are generated. There is no shared company design system; each project builds its own.

### Manifest example

```json
{
  "name": "example",
  "scope": "@example",
  "apps": {
    "api": true,
    "platform": true,
    "admin": true,
    "marketing": false,
    "mobile": "android"
  },
  "database": "postgres",
  "jobs": "worker",
  "redis": true,
  "storage": false
}
```

## 3. Workspace baseline (always generated)

| Item            | Standard                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package manager | pnpm, pinned via `packageManager`                                                                                                                  |
| Node            | Current LTS, pinned in `.nvmrc` and `engines`                                                                                                      |
| Orchestration   | Nx, no Nx Cloud, `analytics: false`                                                                                                                |
| Layout          | `apps/` deployables · `libs/platform/*` server-only infrastructure · `packages/*` portable code · `tools/scripts` · `docs/{decisions,development}` |
| Package linking | `workspace:*` plus a custom export condition `@<scope>/source` pointing at `src/index.ts`; TypeScript project references; no `tsconfig` `paths`    |
| TypeScript      | `strict`, `module` and `moduleResolution` `nodenext`                                                                                               |
| Lint            | ESLint flat config with `@nx/enforce-module-boundaries`                                                                                            |
| Format          | Prettier, `singleQuote`, `prettier-plugin-tailwindcss`                                                                                             |
| Tests           | Vitest everywhere; Jest only inside the React Native app                                                                                           |
| Dependencies    | Single-version policy via a pnpm catalog; `npm view` check before adding any dependency                                                            |
| CI              | One GitHub Actions workflow: install → `nx-set-shas` → `format:check` → `nx affected -t lint typecheck test build` → contract freshness check      |
| Agent rules     | One `AGENTS.md`; `CLAUDE.md` contains only `@AGENTS.md` so the two cannot drift                                                                    |
| Scaffold log    | `docs/development/scaffold-commands.md` records every generator command run                                                                        |

### Versions

Every dependency resolves to the latest stable release. To keep "latest" from producing a broken scaffold, the blueprint holds a version catalog that a scheduled CI job bumps to latest stable and then proves against the profile matrix (section 1, item 5). Scaffolds use the catalog. A bump that fails the matrix is held and reported rather than shipped.

### Module boundaries

```text
scope:server → server, shared
scope:web    → web, shared
scope:mobile → mobile, shared
scope:shared → shared

type:app → lib, ui
type:ui  → ui, lib
type:lib → lib
```

## 4. API (`apps/api`)

| Concern            | Standard                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| Framework          | NestJS on the Express adapter, bundled with webpack (`NxAppWebpackPlugin`)                          |
| Structure          | One module per feature: controller → service → repository. Thin controllers                         |
| Prefix             | `/v1` global prefix; health routes excluded                                                         |
| Request validation | class-validator DTOs, global `ValidationPipe` with `whitelist`, `forbidNonWhitelisted`, `transform` |
| Other validation   | Zod for env, queue payloads, external responses and shared schemas (`packages/schemas`)             |
| Env                | Zod schema in `libs/platform/config`; production refuses dev secrets and mock modes                 |
| Errors             | Global exception filter returning `{ error: { code, message } }`                                    |
| Security           | helmet, explicit CORS origins, `@nestjs/throttler` (Redis storage when Redis is selected)           |
| Health             | `@nestjs/terminus`: `/health/live`, `/health/ready` (database and Redis when present)               |
| Shutdown           | `enableShutdownHooks()`; close database, Redis and queues on `SIGTERM`                              |
| Logging            | See section 10                                                                                      |
| Authentication     | Not templated (section 12). No guard, session or token code is generated                            |

## 5. API contract

```text
NestJS DTOs + decorators → Swagger → openapi.json (committed) → Orval → packages/api-client
```

- Swagger serves `/docs` and `/docs-json` outside production, or when `SWAGGER_ENABLED` is set.
- `operationIdFactory` returns the method name.
- Export is offline: a script boots Nest with `preview: true`, so no database or Redis is needed.
- Orval: `mode: tags-split`, `client: react-query`, `httpClient: fetch`, custom mutator (`customFetch`) for base URL, credentials or token, and 401 handling.
- Generated code is committed and never edited by hand.
- CI regenerates and fails if the committed client is stale.
- Web and mobile both consume the generated hooks; no hand-written query wrappers or query keys.

## 6. Data

### Database (`libs/platform/database`)

| Concern           | Standard                                                                               |
| ----------------- | -------------------------------------------------------------------------------------- |
| ORM               | TypeORM, `synchronize: false` always                                                   |
| Schema changes    | TypeORM migrations only. No raw SQL migration runner, no schema sync                   |
| Migration targets | `migration:create`, `generate`, `run`, `revert`, `show` as Nx targets                  |
| Execution         | Run once in the deploy step before the app starts; never from each instance at startup |
| Change pattern    | Expand → backfill → contract; a shipped migration is never edited                      |
| Naming            | `SnakeNamingStrategy`; UUID primary keys via a `BaseEntity`; `timestamptz` for times   |

### PostgreSQL vs SQLite

|               | PostgreSQL                              | SQLite                                                      |
| ------------- | --------------------------------------- | ----------------------------------------------------------- |
| Use when      | Default for any product data            | Lightweight service, one API instance, low write volume     |
| Driver        | `pg`                                    | `better-sqlite3`                                            |
| Local setup   | Docker Compose service with healthcheck | File path from env (`SQLITE_PATH`); no container            |
| Concurrency   | Many writers, many instances            | Single writer; one API process per file                     |
| Worker app    | Supported                               | Not supported (second process cannot share the file safely) |
| Vector search | pgvector extension when required        | Not available                                               |
| Backups       | Managed database snapshots              | File copy before each migration run                         |
| Migrations    | TypeORM                                 | TypeORM (same targets)                                      |

### Redis (`libs/platform/redis`)

ioredis client as a Nest module. Used for caching, rate limiting, short-lived locks and BullMQ. Never the source of truth for business state. When Redis is not selected, caching is an in-process TTL cache.

## 7. Background jobs

| Option       | Generated                                                      | Use when                                                      |
| ------------ | -------------------------------------------------------------- | ------------------------------------------------------------- |
| `none`       | Nothing                                                        | No slow or scheduled work                                     |
| `in-process` | `libs/platform/queue`; processors registered inside `apps/api` | One or two light jobs that do not justify a second deployable |
| `worker`     | `libs/platform/queue`; separate `apps/worker` NestJS app       | Heavy, long or independently scaled work                      |

Common rules:

- BullMQ on Redis via `@nestjs/bullmq`. Queue names and default options live in `libs/platform/queue`.
- Scheduled work uses `queue.upsertJobScheduler`. No `@nestjs/schedule`, no `setInterval` timers.
- Job payloads are validated with Zod.
- Jobs are idempotent and retry-safe; exactly-once is never assumed.
- Bull Board at `/queues` outside production.
- On `SIGTERM` the processor stops taking jobs and waits for active ones.
- Moving from `in-process` to `worker` is a generator (`promote-worker`), not a rewrite.

## 8. Web

| App              | Stack                        | When                              |
| ---------------- | ---------------------------- | --------------------------------- |
| `apps/admin`     | React SPA, Vite              | Internal admin panel              |
| `apps/platform`  | React SPA, Vite              | Logged-in B2B or customer product |
| `apps/marketing` | Next.js (latest, App Router) | Anything that needs SEO           |

Admin and platform are separate apps. A project that needs only a few temporary admin screens selects `platform` alone and adds routes there.

| Concern      | SPA (admin, platform)                                                                                                                                                  | Next.js (marketing)                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Routing      | `react-router` data router, lazy route chunks                                                                                                                          | App Router                                |
| Server state | TanStack Query through Orval hooks                                                                                                                                     | Same, plus server components where useful |
| Client state | React state and context; no global store by default                                                                                                                    | Same                                      |
| Styling      | Tailwind, latest, CSS-first (`@theme`, `@source`); no `tailwind.config` file                                                                                           | Same                                      |
| UI           | The project's own `packages/design-system/web`: a Tailwind `theme.css` with starter tokens and Storybook, no components. Apps take UI and icons only from this package | Same                                      |
| SEO          | Not applicable                                                                                                                                                         | Metadata API, sitemap, robots             |
| Tests        | Vitest, jsdom, Testing Library                                                                                                                                         | Same                                      |

## 9. Mobile (`apps/mobile`)

Bare React Native with selected Expo libraries. Not Expo-managed.

| Concern                | Standard                                                                                                                                                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project type           | `ios/` and `android/` committed; no `expo prebuild`; no Expo Router                                                                                                                                                                                                                |
| Expo packages          | `expo` and `expo-updates` only, plus what they pull in. Any further `expo-*` package is an explicit addition                                                                                                                                                                       |
| Runtime                | New Architecture on, Hermes on                                                                                                                                                                                                                                                     |
| Navigation             | React Navigation (native stack, bottom tabs)                                                                                                                                                                                                                                       |
| Server state           | TanStack Query through Orval hooks                                                                                                                                                                                                                                                 |
| Client state           | React context and reducers                                                                                                                                                                                                                                                         |
| Storage                | MMKV for general data; Keychain/Keystore for credentials                                                                                                                                                                                                                           |
| Styling                | NativeWind, stable release only. As of 2026-12-07 that is NativeWind 4 on Tailwind 3 (`tailwind.config.js` with `nativewind/preset`); NativeWind 5 on Tailwind 4 is a release candidate. The version catalog moves mobile to NativeWind 5 and CSS-first Tailwind once it is stable |
| Design system          | No generic native design system exists. The generator creates empty `packages/design-system/{tokens,native}` packages: token files, the NativeWind preset wired to them, and Storybook. Components are built per project                                                           |
| Animation and gestures | Reanimated, Gesture Handler                                                                                                                                                                                                                                                        |
| Updates                | EAS Update; `runtimeVersion` policy `fingerprint`                                                                                                                                                                                                                                  |
| Builds                 | EAS Build                                                                                                                                                                                                                                                                          |
| Metro                  | `expo/metro-config` + `withNxMetro` + `withNativeWind`; symlinks on; single hoisted `react-native`                                                                                                                                                                                 |
| pnpm                   | `publicHoistPattern` for `*react-native*` (required by Gradle)                                                                                                                                                                                                                     |
| Tests                  | Jest with the React Native preset, Testing Library                                                                                                                                                                                                                                 |

Platform wiring: when `android+ios` is selected, the generator wires Expo modules on both platforms (Android `expo-autolinking-settings`; iOS `use_expo_modules!` and the Expo app delegate). Savvr wires Android only, so over-the-air updates do not work on its iOS build; the blueprint does not repeat that.

Never committed: `google-services.json`, signing keystores, provisioning profiles.

## 10. Observability

Application logs and code errors go to OpenObserve, which is self-hosted and owned by the product team. Infrastructure is monitored with CloudWatch and Zabbix, which the infrastructure team sets up when it takes a deployment; nothing for either is generated.

| Concern       | Standard                                                                                                                                                                                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logging       | `nestjs-pino`: one JSON object per line with `_timestamp` (RFC 3339), `level` as a word, `msg`, `service` (`api` or `worker`), `env`, `host`, `context`, `reqId` from `x-request-id`; auth and cookie headers and common secret fields redacted; pretty output in development                                 |
| Conventions   | `new Logger(Class.name)`; a fixed lowercase message with values as fields; errors under `err`, logged once where handled; levels chosen by who must act (`error` alerts, `warn` does not); no secrets or personal data. Written into each project as `docs/observability.md`                                  |
| Server errors | The exception filter logs unexpected errors at `error` with `err`; 5xx request logs are `error`, 4xx `warn`; a job's last failed attempt is `error`, earlier ones `warn`; an uncaught exception or unhandled rejection is logged `fatal` before the process exits                                             |
| Shipping      | The server apps post their lines to OpenObserve's `_multi` endpoint (stream `server`) in batches from the app's own thread, and still write them to stdout. Off until `OPENOBSERVE_URL` is set; required in production. Authenticated with an ingestion token                                                 |
| Client errors | Web apps and the marketing site: `@openobserve/browser-logs` (uncaught errors, rejections, failed requests, `console.error`). Mobile: a small reporter that posts uncaught JavaScript errors to the same RUM logs intake. All land in `_rumlog` with their own `service`; off until a RUM client token is set |
| Organization  | One OpenObserve organization per project and environment (`<name>`, `<name>-staging`), so one place holds every app of a repo and staging never triggers production alerts                                                                                                                                    |
| Alerts        | Scheduled SQL alerts in OpenObserve: server crashed (`fatal`), server errors, server error spike, client errors. All post to one Microsoft Teams channel per project, through a Teams Workflows webhook and an Adaptive Card template                                                                         |
| Monitoring    | CloudWatch and Zabbix for infrastructure, owned by the infrastructure team                                                                                                                                                                                                                                    |

Not generated: Sentry, OpenTelemetry, metrics, tracing, RUM sessions and replay, dashboards, feature flags. Native mobile crashes are not reported until a mature OpenObserve React Native SDK is adopted (`@openobserve/mobile-react-native` is 0.1.x).

### Product instrumentation (user events)

Separate from the errors and logs above: what people do in the client apps, for funnels. Generated with any web or mobile app.

| Concern       | Standard                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Path          | Client app → the company's journey-track service → the `user_events` table. This project's API is not in the path                                                                                                                                                                                                                                                                                                                                      |
| Client        | `packages/analytics` (`<scope>/analytics`): `createTracker`, `track`, `identify`. No dependencies; the same code in Vite, Next.js and React Native. Sessions of 30 minutes of inactivity, anonymous id per device, UTM of the visit's first link kept on every event of the session, batching with retries, no-op until the endpoint is set                                                                                                            |
| Table         | `user_events` in PostgreSQL (migration and entity in `libs/platform/database`): `event_id` (unique), `event_name`, `flow_id`, `occurred_at`, `created_at`, `session_id`, `anonymous_id`, `user_id`, `source`, `platform`, `device_type`, `app_version`, `page`, `referrer`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `is_new_user`, `properties` (jsonb). Product-specific fields go in `properties`, not in new columns |
| Access        | The journey service writes with an INSERT-only database user (`libs/platform/database/sql/journey-writer.sql`): no SELECT on the table, no access to any other table                                                                                                                                                                                                                                                                                   |
| Naming        | `<flow>_<object>_<action>`, lowercase, enforced by one pattern in the tracker. The product team's catalog and convention (in `docs/instrumentation.md`) decide what is tracked; nothing is fired by default                                                                                                                                                                                                                                            |
| Privacy       | No personal data or credentials in properties; the tracker refuses keys and values that look like them                                                                                                                                                                                                                                                                                                                                                 |
| Not generated | SQLite or no database: the table (a separate writer needs a network database); the event catalog; retention                                                                                                                                                                                                                                                                                                                                            |

## 11. Local development and deployment

### Local

- `docker-compose.yml` runs data stores only: PostgreSQL and Redis, each with a healthcheck and only when selected.
- Scripts: `infra:up`, `infra:down`, `dev`, `openapi:export`, `api-client:generate`, `seed`.
- `.env.example` lists every variable in the Zod env schema.

### Deployed

Docker is not used for deployed environments. No application Dockerfiles are generated.

The existing repos deploy with AWS CodeDeploy to EC2: `appspec.yml`, an install script (pnpm install, `nx build`, `migration:run`) and pm2 for process management with a `/health` poll. The blueprint generates this as the default API and worker deployment.

Frontend hosting is not generated. The options are the same server, AWS Amplify or Vercel, and the choice is open (open item 1).

## 12. Decisions on record

| Topic           | Decision                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Versions        | Latest stable of everything at scaffold time                                                                                                               |
| Orval           | React Query hooks everywhere; Savvr and Travel move to them as well                                                                                        |
| Tailwind        | Latest version, CSS-first                                                                                                                                  |
| Migrations      | TypeORM only                                                                                                                                               |
| Worker          | Three options: none, in-process, separate app                                                                                                              |
| Admin           | Separate app; the Perks single-app arrangement is not a pattern                                                                                            |
| Authentication  | Not templated; differs per project                                                                                                                         |
| Docker          | Local data stores only                                                                                                                                     |
| Product events  | Tracker in `packages/analytics` → journey-track service → `user_events` (PostgreSQL), INSERT-only writer role; events and names come from the product team |
| Observability   | Pino → OpenObserve for logs and errors, one Teams channel per project for alerts; CloudWatch and Zabbix run by the infrastructure team                     |
| Package linking | Source export condition (blueprint call: three of four repos use it, and it needs no build step between packages)                                          |
| Tests           | Vitest; Jest only for React Native (blueprint call: Jest failed under ESM NestJS in Atelier and Perks)                                                     |

## 13. Not carried over from the existing repos

- Raw SQL migration runners and migrations at startup (Travel).
- Orval `client: fetch` with hand-written query wrappers (Savvr, Travel).
- Tailwind v3-style JS config loaded from v4 CSS (Travel).
- Parallel `AGENTS.md` and `CLAUDE.md` copies that drift (Atelier, Perks).
- Unused dependencies left from generators (Jest in Vitest repos, `react-hook-form`, `framer-motion`).
- Docs that describe a deployment the repo does not use (Savvr: ECS in docs, EC2 in practice).
- Dev fallback secrets written in source, and flags that allow mocks in production (Perks).
- Product-specific code: partner integrations, assistants, tenant seeds, SMS pipeline.

## 14. Open items

1. **Frontend hosting.** Same server, AWS Amplify or Vercel; undecided. Nothing is generated until it is.
2. **API and worker deployment.** CodeDeploy + pm2 on EC2 is assumed from what Savvr and Perks do; not yet explicitly confirmed.
3. **Commit hooks.** No repo uses husky, lint-staged or commitlint, so none are generated.
4. **End-to-end and API mocking.** No repo has Playwright or MSW wired, so neither is generated.

Settled since draft 1: there is no shared or published design system, and both the web and native design-system packages start empty in each project (Atelier's design system stays inside Atelier); mobile styling is NativeWind; the job mode (`none`, `in-process`, `worker`) is chosen per project in the interview, with SQLite limited to `none` or `in-process`.
