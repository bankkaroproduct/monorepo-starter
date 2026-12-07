# monorepo-starter

This repo is a project scaffolder, not a product. It creates new projects in their own directories; see `README.md`.

## Blueprint

- `docs/architecture/blueprint-spec.md` is the product standard. `docs/architecture/generator-contracts.md` says which generator owns which files and the conventions all of them follow. Read both before changing a generator.
- `packages/blueprint` is the Nx plugin. `src/manifest.ts` holds the answer model and its rules (`resolveManifest`); every entry point validates through it and nothing else decides what is a valid selection.
- `tools/scaffold` is the `pnpm scaffold` command. `.claude/skills/scaffold` is the `/scaffold` skill; it only gathers answers and calls `pnpm scaffold`.
- When the user asks to create or start a new project, use the `scaffold` skill. Do not create the project by hand or run generators one by one.

### Rules

- The interview decides what to scaffold; generators decide how. Two projects with the same `blueprint.json` must come out identical.
- The questions in `tools/scaffold/questions.mts`, the skill, and the preset generator's options must stay in step. Change them together.
- User-facing text (prompts, summaries, the skill, the README) is plain English for a non-engineer and states the consequence of each choice. It never asks about sign-in, hosting or monitoring.
- A generated project must not depend on this repo: no file paths into a clone and no `@monorepo-starter/*` package. `pnpm e2e:profiles` checks this.
- No company, partner or product names in templates, generated output or docs.
- Dependency versions for generated projects come from `packages/blueprint/src/versions/` and are changed with `pnpm update-versions`, not by hand.
- Never read or print the contents of `.env` files.

### Checks

- `pnpm nx format:check --all` and `pnpm nx run-many -t lint typecheck test build` for this repo.
- `pnpm e2e:profiles` after any change to a generator or to `tools/scaffold`: it scaffolds every supported profile through the real command and runs lint, typecheck, test and build in each. It takes several minutes and needs network access.

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->
