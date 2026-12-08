# monorepo-starter

A project scaffolder. You clone this repo, answer a few questions about what you are building, and it creates a **new project in its own directory**, set up to the standard described in [`docs/architecture/blueprint-spec.md`](docs/architecture/blueprint-spec.md).

Nothing here is published to npm, and the project you create does not depend on this repo afterwards.

## What you need

- Node 24 (see `.nvmrc`), pnpm 10, git
- Docker, only if your project uses PostgreSQL or Redis (to run them on your machine)

```sh
git clone <this repo> monorepo-starter
cd monorepo-starter
pnpm install
```

## Create a project

There are two ways. Both ask the same things and run the same command underneath.

### With Claude Code

Open this folder in Claude Code and run:

```text
/scaffold
```

It asks about your product in plain English, one topic at a time, shows a summary of what it will create and why, and creates it once you say yes. You do not need to know the technology names.

If you already know what you want, say it directly and it will skip the questions:

```text
/scaffold api + postgres + worker + android app called foo
```

### In the terminal

```sh
pnpm scaffold
```

This asks multiple-choice questions, shows the summary and asks for confirmation.

To skip the questions, give the answers as options:

```sh
pnpm scaffold my-project --platform --admin --jobs=worker --dir ../my-project
```

| Option                                      | Meaning                                                                          |
| ------------------------------------------- | -------------------------------------------------------------------------------- |
| `<name>`                                    | Project name: lowercase words joined by dashes                                   |
| `--marketing`                               | Public website that search engines can read                                      |
| `--platform`                                | Logged-in web product for customers or partners                                  |
| `--admin`                                   | Separate internal admin panel                                                    |
| `--mobile=android` \| `android+ios`         | Phone app                                                                        |
| `--api` / `--no-api`                        | Backend server; added automatically when anything above except the website is on |
| `--database=postgres` \| `sqlite` \| `none` | Database; PostgreSQL by default when there is a backend                          |
| `--jobs=none` \| `in-process` \| `worker`   | Slow or scheduled work                                                           |
| `--redis` / `--no-redis`                    | Shared cache across several backend copies; added automatically with jobs        |
| `--storage`                                 | Storage for uploaded files                                                       |
| `--dir <path>`                              | Where to create it. Default: `../<name>`, next to this repo                      |
| `--dry-run`                                 | Check the selection and print the summary; create nothing                        |
| `--yes`                                     | Do not ask for confirmation                                                      |

The target directory must be outside this repo and must be empty or not exist yet.

Selections that cannot work are refused before anything is created, with the reason. For example SQLite cannot be combined with a separate worker app, because SQLite allows only one process to write.

### What the command does

1. Checks the selection against the blueprint's rules.
2. Creates an empty Nx workspace in the target directory.
3. Runs this repo's generators against it. They are run from this clone; the new project never installs anything from here.
4. Installs dependencies, formats the files and makes the first git commit.
5. Prints what was created and the next steps.

## What each answer creates

| You say                                       | You get                                                                                                                                                                                                  |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Always                                        | A pnpm + Nx workspace with TypeScript, ESLint, Prettier, a CI workflow, `AGENTS.md`, `docs/observability.md` and `blueprint.json` recording your choices                                                 |
| A public website people find through search   | `apps/marketing`, a Next.js site                                                                                                                                                                         |
| Customers or partners log in                  | `apps/platform`, a React app                                                                                                                                                                             |
| Your team needs a back office                 | `apps/admin`, a separate React app                                                                                                                                                                       |
| A phone app                                   | `apps/mobile`, a React Native app for Android, or Android and iPhone                                                                                                                                     |
| Any of the three above, or background work    | `apps/api`, a NestJS backend. It is required, so it is added for you                                                                                                                                     |
| A product with real, growing data             | PostgreSQL, run locally through `docker-compose.yml`                                                                                                                                                     |
| A small internal tool or prototype            | SQLite: one data file, no database server. The backend can run as one copy only, and a separate worker is not available                                                                                  |
| A couple of light slow or scheduled tasks     | Jobs that run inside the backend. This needs Redis, which is added and runs locally in Docker                                                                                                            |
| Heavy, long or high-volume background work    | `apps/worker`, a separate worker app, which is a second thing to deploy. This needs Redis, which is added and runs locally in Docker                                                                     |
| Several copies of the backend running at once | Redis, so the copies share their cache and request limits                                                                                                                                                |
| People upload files                           | File storage (S3)                                                                                                                                                                                        |
| Any web or phone app                          | `packages/analytics`: a user-event tracker wired into each app, and with PostgreSQL the `user_events` table plus the SQL for the journey service's INSERT-only database user (`docs/instrumentation.md`) |
| A backend plus any web or phone app           | `packages/api-client`: generated code the apps use to call the backend                                                                                                                                   |
| Any web app                                   | `packages/design-system/web`: an empty design system for the project to fill                                                                                                                             |
| A phone app                                   | `packages/design-system/tokens` and `native`: an empty design system for the app                                                                                                                         |

Not part of any scaffold: sign-in and user accounts, and hosting for web apps. Each project adds its own.

The scaffold only ever contains what the generators in this repo produce. When a generator for a selected part does not exist yet, the command says so in its final output and creates the workspace baseline with your choices recorded in `blueprint.json`.

## Add a capability to an existing project

Each capability is a generator in `packages/blueprint`. To add one to a project that was scaffolded earlier, run that generator against the project from a clone of this repo:

```sh
pnpm blueprint:generate <generator> --dir ../my-project [--option=value ...]
```

The project must have no uncommitted changes. The command runs the generator, installs any new dependencies and formats the changed files, then lists what changed. Nothing is committed: review the changes in the project and commit them there.

Generators read `blueprint.json` in the project to decide what to render, so update the relevant field there first (for example `"storage": true`) and commit it. The list of generators and what each one owns is in [`docs/architecture/generator-contracts.md`](docs/architecture/generator-contracts.md).

## Repository layout

| Path                      | What it is                                                                 |
| ------------------------- | -------------------------------------------------------------------------- |
| `packages/blueprint`      | The Nx plugin: manifest rules, generators, version catalog                 |
| `tools/scaffold`          | The `pnpm scaffold` and `pnpm blueprint:generate` commands                 |
| `tools/e2e`               | The profile matrix: scaffolds each supported profile and checks the result |
| `tools/versions`          | `pnpm update-versions`: moves the version catalog to latest stable         |
| `.claude/skills/scaffold` | The `/scaffold` skill                                                      |
| `docs/architecture`       | The product standard and the contracts between generators                  |

## Contribute a generator

1. Read [`docs/architecture/blueprint-spec.md`](docs/architecture/blueprint-spec.md) for the standard and [`docs/architecture/generator-contracts.md`](docs/architecture/generator-contracts.md) for what each generator owns and the conventions it follows.
2. Create it with `pnpm nx g @nx/plugin:generator packages/blueprint/src/generators/<name>` and record the command in `docs/development/scaffold-commands.md`.
3. Start from `readManifest(tree)` and render from the manifest. Build on the official Nx generators for project skeletons, and take dependency versions from `packages/blueprint/src/versions/`.
4. Add a `generator.spec.ts`, and have `preset` call the generator when the manifest selects it.
5. Prove it on real projects:

   ```sh
   pnpm e2e:profiles                          # every supported profile
   pnpm e2e:profiles --profile platform-api   # one profile
   pnpm e2e:profiles --keep                   # keep the generated projects to inspect
   ```

   Each profile is scaffolded through `pnpm scaffold` into a temporary directory, then checked: it installs from its own lockfile, is fully committed, does not refer back to this repo, and passes `pnpm nx run-many -t lint typecheck test build`. Add a profile in `tools/e2e/profiles.mts` when a generator introduces a new combination.

6. Before opening a pull request:

   ```sh
   pnpm nx format:check --all
   pnpm nx run-many -t lint typecheck test build
   ```

The same matrix runs in CI on pull requests that touch `packages/blueprint` or `tools`, and every night.

## Versions

Generated projects take their dependency versions from the catalog in `packages/blueprint/src/versions/`. `pnpm update-versions` looks up the latest stable release of every package in it on the npm registry and rewrites the files (`--check` only reports). A weekly workflow runs it, runs the profile matrix against the result, and opens a pull request only if every profile passes.
