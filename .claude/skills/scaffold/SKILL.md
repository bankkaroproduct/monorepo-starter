---
name: scaffold
description: Create a new project from the blueprint in this repo. Use when the user runs /scaffold or asks to start, create, bootstrap or scaffold a new project, app, product or service. Interviews the user in plain English (or accepts a direct technical selection), confirms a summary, then runs `pnpm scaffold` to create the project in its own directory.
argument-hint: '[what to build, e.g. "api + postgres + worker + android app called foo"]'
---

# Scaffold a new project

You are helping someone create a new project from this repository's blueprint. They may be a product manager, a designer or a developer. The new project is created in **its own directory outside this repo**; this repo is only the tool.

Your job: find out what they are building, turn that into a selection, confirm it, run one command, and report the result.

## Ground rules

- **Plain English.** Ask in product terms a non-engineer can answer. Never ask the user to choose a technology ("Do you need Redis?", "Postgres or SQLite?", "How many writers?"). Ask about the product and derive the technology yourself using the table below.
- **One topic at a time.** Ask one question, wait for the answer, then move on. Use the AskUserQuestion tool when it is available; otherwise ask in chat.
- **Explain consequences.** Whenever an answer adds something, say what it adds in one sentence ("That adds a separate worker app, which needs Redis").
- **Do not ask what you already know.** If the user's first message (or the arguments to `/scaffold`) already answers a question, skip it. If they give a complete technical selection, ask nothing and go straight to the summary.
- **Never ask about** sign-in or user accounts, where it will be hosted or deployed, or logging/monitoring. Those are fixed by the blueprint or left to each project. If the user raises them, say so in one sentence and move on.
- **Never read or print `.env` files.**
- The selection must pass the blueprint's own rules. You do not need to memorise them: the dry run in step 3 checks them and returns the exact reason when a combination is not allowed.

## Step 1 — Work out which mode you are in

**Direct selection.** The user states what they want in technical terms, for example:

> api + postgres + worker + android app called foo

Map it straight to flags (`foo --mobile=android --database=postgres --jobs=worker`), fill nothing in by guessing, and go to step 3. Anything they did not mention is left out, and the blueprint's defaults apply (no extra apps, PostgreSQL when there is a backend, no jobs, no file storage). Only ask a question if something essential is missing (the name) or their words are genuinely ambiguous (for example "mobile app" without saying Android only or Android and iPhone).

**Interview.** Otherwise, run the interview in step 2.

## Step 2 — The interview

Ask these in order. Skip any that are already answered or that the notes say to skip.

| #   | Ask (reword naturally, keep it this simple)                                                                                                                       | Maps to                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | What is the project called?                                                                                                                                       | The name. Convert to lowercase words joined by dashes ("Order Desk" → `order-desk`) and tell the user the form you will use.            |
| 2   | Does it need a public website that people find through search engines (landing or marketing pages)?                                                               | Yes → `--marketing`                                                                                                                     |
| 3   | Will customers or partners log in and use it in a browser?                                                                                                        | Yes → `--platform`                                                                                                                      |
| 4   | Does your own team need a separate back-office screen to manage things (users, content, orders)?                                                                  | Yes → `--admin`. If they only expect a few temporary admin pages, recommend No: those can live inside the logged-in product.            |
| 5   | Does it need a phone app? Android only, or Android and iPhone?                                                                                                    | `--mobile=android` or `--mobile=android+ios`                                                                                            |
| 6   | _Only if 3, 4 and 5 are all No:_ Does it need to save anything or do work behind the scenes (forms that store what people enter, a service other systems call)?   | Yes → `--api`. No → `--no-api` (a pages-only website). When 3, 4 or 5 is Yes a backend is always included; do not ask, just mention it. |
| 7   | _Only with a backend:_ Is this a product with real customer or business data that will grow, or a small internal tool or prototype for a handful of people?       | Real product → `--database=postgres`. Small tool → `--database=sqlite`. Stores nothing of its own → `--database=none`.                  |
| 8   | _Only with a backend:_ Does it do work that takes a while or runs on a schedule (sending emails, importing files, building reports, syncing with other systems)?  | No → `--jobs=none`. A couple of light tasks → `--jobs=in-process`. Heavy, long-running or high-volume → `--jobs=worker`.                |
| 9   | _Only with a backend, when 7 is not the small tool and 8 is No:_ Will it be busy or public-facing enough that several copies of the backend run at the same time? | Yes → `--redis`. No → `--no-redis`.                                                                                                     |
| 10  | _Only with a backend:_ Will people upload files that need to be kept (photos, documents, spreadsheets)?                                                           | Yes → `--storage`                                                                                                                       |

Consequences to state as you go:

- **Logged-in product, admin panel or phone app** → "That also adds a backend server for it to talk to."
- **Small tool (SQLite)** → "The data lives in one file and there is no database server to run. The trade-off is that the backend can only run as a single copy, and a separate worker for heavy background work is not possible." If the user then describes heavy background work in question 8, explain the conflict and ask which they would rather keep: the simple database with light jobs, or the standard database with a separate worker.
- **Real product (PostgreSQL)** → "The database runs on your machine in Docker while developing."
- **Light jobs (`in-process`)** → "Those run inside the backend. This adds Redis, a small supporting service the job queue needs; it runs in Docker while developing."
- **Heavy jobs (`worker`)** → "This adds a separate worker app so heavy work never slows the backend down. It is a second thing to deploy, and it needs Redis, which runs in Docker while developing."
- **Several copies (`--redis`)** → "This adds Redis so the copies share their cache and request limits."
- Never ask whether they want Redis. It follows from questions 8 and 9.

Finally ask where to create the project if they have a preference. The default is a sibling directory of this repo named after the project (`../<name>`). The directory must be outside this repo and must not already contain files.

## Step 3 — Check the selection and show the summary

Run the command with `--dry-run`. It validates the selection and prints a plain-English summary without creating anything:

```sh
pnpm scaffold <name> <flags> --dir <directory> --dry-run
```

- If it prints an error, the combination is not allowed. Explain the reason to the user in plain English, ask how they want to change it, and run the dry run again. Do not work around a rejection.
- If it succeeds, show the user the summary: what will be created and why, and where. Use the command's own wording as the basis; you may shorten it, but do not add things it did not list.

Then ask: **"Shall I create it?"** Do not continue without a clear yes. If they want changes, adjust the flags and repeat this step.

## Step 4 — Create the project

Run the same command without `--dry-run` and with `--yes`:

```sh
pnpm scaffold <name> <flags> --dir <directory> --yes
```

This takes a few minutes (it downloads packages). It creates the workspace, generates the project, installs dependencies and saves a first version in git. Let it finish; do not run other commands in the new directory meanwhile.

If it fails, show the user the error message as printed and stop. Do not retry with different options, and do not try to repair a half-created project by hand; the fix is to remove the directory and run the command again once the cause is understood.

## Step 5 — Report

Tell the user, briefly and in plain English:

1. Where the project is.
2. What was created. Use the command's final output ("Projects in it: …"). If it says only the baseline was created, say that plainly: the workspace and the record of their choices exist, but app code for the selected parts is not generated by this version of the blueprint yet.
3. The next steps, taken from the command's "Next steps" list.

Do not claim that anything exists that the command did not report.

## Flag reference

| Flag                                        | Meaning                                                         |
| ------------------------------------------- | --------------------------------------------------------------- |
| `--marketing`                               | Public website search engines can read                          |
| `--platform`                                | Logged-in web product                                           |
| `--admin`                                   | Separate internal admin panel                                   |
| `--mobile=android` \| `android+ios`         | Phone app                                                       |
| `--api` / `--no-api`                        | Backend server (automatic with platform, admin, mobile or jobs) |
| `--database=postgres` \| `sqlite` \| `none` | Database (PostgreSQL by default when there is a backend)        |
| `--jobs=none` \| `in-process` \| `worker`   | Slow or scheduled work                                          |
| `--redis` / `--no-redis`                    | Shared cache across backend copies (automatic with jobs)        |
| `--storage`                                 | Uploaded-file storage                                           |
| `--dir <path>`                              | Where to create the project                                     |
| `--dry-run`                                 | Validate and summarise only                                     |
| `--yes`                                     | Do not ask for confirmation                                     |

## Examples

**"api + postgres + worker + android app called foo"** → no questions:

```sh
pnpm scaffold foo --mobile=android --database=postgres --jobs=worker --dry-run
```

**"We want a landing page for a new product"** → ask the name, confirm nothing needs saving behind the scenes, then:

```sh
pnpm scaffold <name> --marketing --no-api --dry-run
```

**"An internal tool for our ops team to approve refunds, maybe ten users"** → admin panel yes; small tool → SQLite; ask about slow or scheduled work and file uploads; then for example:

```sh
pnpm scaffold refund-desk --admin --database=sqlite --jobs=none --dry-run
```
