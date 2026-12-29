# Never steal focus

- Run tests and agent-launched apps with `ORCA_BACKGROUND_LAUNCH=1`. Never show, focus or activate windows on the user's desktop; use CDP screenshots of hidden renderers.

# Checks

CI runs everything on every push, and this machine is shared with other agents. Local checks only catch what you'd be embarrassed to push.

- **Your own scripts count too.** Fuzzers, simulators, benchmarks and before/after comparisons use at most 2 workers and the smallest sample that answers the question. Never one worker per core.
- `/tmp` is RAM on many Linux machines. Put checkouts, builds, installs and captures in `~/.cache/<task>`, and delete them when you finish.
- Run them under `timeout`, not detached (`nohup`, `setsid`), and stop every app, emulator, container and server you started before you finish.

- Run `pnpm check:changed` once, right before pushing. Never `--no-verify`. It queues behind other agents' runs, so give it time and don't wrap it in your own lock.
- While iterating, run only what you touched: `pnpm test <file> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `oxlint --threads=2`/`oxfmt --threads=2` on your files. Never run the full suite or tests for code you didn't change. That's CI's job ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- If a check fails, fix the cause before re-running. If it fails twice, stop and report.
- **Never run raw `tsc`** (`tsc`, `npx tsc`, `node_modules/.bin/tsc`, `pnpm exec tsc`). Use `pnpm tc:node|tc:web|tc:cli` (or `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=...` when avoiding `pnpm`), which runs incremental `bun check`.
- **Never run raw `vitest`** (`npx vitest`, `node_modules/.bin/vitest`, `node node_modules/vitest/vitest.mjs`, `pnpm exec vitest`): it skips the shared transform cache and costs twice the CPU, so the config refuses it. Use `pnpm test <file>` (or `node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts <file>` when avoiding `pnpm`), which uses the pinned Bun and the transform cache.

# Architecture

[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) maps the processes, what each owns, and where new code goes.

# OrcaX branches and upstream sync

- `origin` is `BruceCheung666/OrcaX`. Keep `main` linear. Start `feat/*` and `fix/*` there and land only the extension commits. Keep follow-up fixes with their feature when rebuilding the stack. Preserve `OrcaX-Source` provenance and the [rebuild record](.github/ORCA_REBUILD_1.4.326.md).
- `upstream` is read-only `stablyai/orca`. Refresh `upstream/main` without tags. For an Orca contribution, branch from fresh `upstream/main` on `upstream/fix-<slug>`. Check `git diff upstream/main...HEAD` for OrcaX changes. With approval, push to your fork and target `stablyai/orca:main`. Let the normal upstream sync bring the fix back.
- From clean OrcaX `main` use `pnpm sync:orca main` to rebase the extensions onto upstream main. For a release run `pnpm sync:orca 1.4.327` with the desired stable version. This first rebases `main`, then replays **only** its OrcaX commits with `cherry-pick -x` onto the official tag's peeled commit. Each `release/orca-vX.Y.Z` has its own ancestry and maintenance history. Keep official tags under `refs/upstream/orca/`. Preserve `vendor/orca` as read-only history. Never merge branches across baselines, import snapshots or force-update a release.
- Keep syncs local. Rewriting published `main` requires explicit approval, a reviewed lease and a single `pnpm check:changed` immediately before pushing. The [sync and release guide](.github/FORK_RELEASE.md) covers first adoption, conflict recovery, review and publication.

## Review the upstream change first

- Read the upstream diff and reason for each overlap, including clean merges. Preserve upstream additions, deletions, replacements, migrations and safeguards on each baseline. When upstream removes a workflow, remove dependent OrcaX entry points. When it replaces an API or UI, extend its replacement. Do not restore whole old files, use blanket side selection, skip conflicting commits silently or transfer unreleased main code to a release.
- If a product decision is unclear, stop that part and ask the user with the two behaviors, consequences and a recommendation. Record the decision before proceeding. Check the staged diff, both final diffs and `git range-diff`. A clean replay does not establish behavioral compatibility.
- Source Control and Checks share a single selected repository. No all-repository view or cross-repository commit, push, sync or PR creation. Ordinary projects protect their primary and last members. Standalone and already managed projects can become empty.
- Preserve OrcaX identity, update target, direct connections, self-hosted push and local diagnostics. Gate unused hosted services at their boundaries and retain upstream implementations. Preserve the OrcaX package version. Change `ORCA_PLUGIN_COMPATIBILITY_VERSION` only after verifying the supported API.

# Repo Rules

## Commit Messages

- Use Chinese first and English second in commit subjects, with spaces around the slash. Follow `<type>(<scope>): 中文 / English` where applicable.

- **Do not add tests by default, including for bug fixes.** Prove the change by running it (app via CDP screenshot, CLI, script).
  - Write one only if you can name the data loss, security hole, race, wire/parser break or cross-platform path bug it catches. Can't name it? Don't write it.
  - Add a case to the existing test that owns the behavior before creating a file. Call real code with minimal mocks, hardcode expectations, and make sure it fails if the fix is reverted.
  - Never create a `.test.tsx`. Never test UI, wiring/IPC glue, mock calls, copy, constants or timing. Critical user flows go in `tests/e2e/golden-journeys`.
  - Delete low-value tests you touch instead of updating them. Read the [checklist](./docs/agents-md-refs/test-antipatterns.md) before adding any test; [perf contracts](./docs/agents-md-refs/test-antipatterns.md#perf-contracts) go only in `*.performance.test.*`.

# React update loops

- Keep render pure, including memo factories. Derive values directly, update state in the owning event, and use `CollapsePresence` from `@/components/ui/collapse` to retain content while closing. A fresh object can defeat a conditional setter on every retry (#89180).
- Measure an independent container or hidden sizing row. If a layout choice affects its own inputs, bound the number of synchronous retries. Preserve snapshot identity for unchanged store data.
- `pnpm check:render-write-ratchet` rejects `if (value !== last) setLast(value)` in render when `value` is a new object each time. Compare an id or revision instead; don't move the loop into an effect.

# Renderer store

Use `useAppStoreKey`, `useAppStoreEntry` or `useAppStoreFields` from `@/store/use-app-store-keys` for reactive reads and `appStoreActions` for commands. See [store guidance](src/renderer/src/store/AGENTS.md) when editing a store reader or writer, including in components.

# Design System

All UI work — layout, color, typography, spacing, component selection, UX behavior — must follow [`docs/STYLEGUIDE.md`](./docs/STYLEGUIDE.md). Use the tokens defined in `src/renderer/src/assets/main.css` (the canonical source) and the shadcn primitives in `src/renderer/src/components/ui/`. Don't invent new color values, font sizes, or shadow tiers when a documented one already covers the role.

# Electron UI Validation

- Always run tests and agent-launched apps in the background with `ORCA_BACKGROUND_LAUNCH=1`.
- Never steal monitor focus or reveal test windows: no `show()`, `showInactive()`, `bringToFront()`, `app.focus()`, or OS activation. Use CDP screenshots of hidden renderers.
- Keep native-focus and visible-window tests paused on the user's desktop; run them on an isolated display or CI.
- Rebuild modified launch-policy code before running an app (stale build wrappers are not safe).
- Use the `$electron` skill and Playwright CDP for rendered Orca UI checks. Do not use computer-use for Orca UI validation.
- Rendered UI E2E checks need an explicit, reproducible viewport and state.
- Screenshot presentational components without Electron: `pnpm fixtures:shot <id>` ([fixtures](docs/agents-md-refs/component-fixtures.md)).
- Screenshots/GIFs: dev build with seeded data, fixtures or mockups only; never real data.

# Code Style

## Avoid Comments

- Only use when code does not describe
- BE CONCISE. 1 LINE if possible (why not how)

# First Class Citizens

Every change must consider these areas:

1. Cross-Platform Support (mac/linux/windows)
   - Guard platform-specific behavior at runtime; use platform-aware shortcuts, paths, and existing process wrappers. Before changing platform-specific code, processes, shells, shortcuts, paths, or native modules, read [`docs/agents-md-refs/cross-platform-support.md`](./docs/agents-md-refs/cross-platform-support.md).
2. Remote hosts
   - Features should work locally and on remote hosts
3. Mobile
4. Folder Workspaces
   - Don't assume every workspace is a git worktree.

# Footguns

## Git / GitHub

If changing code around `git`, `gh`, source-control, or review behavior read [`docs/agents-md-refs/git-workflow.md`](./docs/agents-md-refs/git-workflow.md).
