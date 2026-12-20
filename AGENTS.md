# Never steal focus

- Run tests and agent-launched apps with `ORCA_BACKGROUND_LAUNCH=1`. Never show, focus or activate windows on the user's desktop; use CDP screenshots of hidden renderers.

# Checks

CI runs everything on every push, and this machine is shared with other agents. Local checks only catch what you'd be embarrassed to push.

- Run `pnpm check:changed` once, right before pushing. Never `--no-verify`.
- While iterating, run only what you touched: `pnpm test <file> --maxWorkers=2`, `pnpm tc:node|tc:web|tc:cli`, `oxlint`/`oxfmt` on your files. Never run the full suite or tests for code you didn't change. That's CI's job ([details](.github/CONTRIBUTING.md#targeting-local-tests)).
- If a check fails, fix the cause before re-running. If it fails twice, stop and report.
- **Never run raw `tsc`** (`tsc`, `npx tsc`, `node_modules/.bin/tsc`, `pnpm exec tsc`). Use `pnpm tc:node|tc:web|tc:cli` (or `node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=...` when avoiding `pnpm`), which runs `tsrs` locally and falls back to `bun`.

# OrcaX branches and upstream sync

- `origin` is `BruceCheung666/OrcaX`. Start `feat/*` and `fix/*` from `main` and merge them back there. Reserve `release/*` for maintaining older OrcaX releases.
- `upstream` is the read-only source for Orca. If missing, run `git remote add --no-tags -t main upstream https://github.com/stablyai/orca.git`. Refresh `upstream/main` with `git fetch upstream`. Keep upstream tags out of `refs/tags/*` and never push them to `origin`.
- `vendor/orca` tracks `origin/vendor/orca`. Its tree must match the last adopted Orca release exactly. On a fresh clone, create it with `git branch --track vendor/orca origin/vendor/orca`. Keep all OrcaX changes on product branches.

## Fixes for Orca

- **Contribute upstream** from a fresh `upstream/main`. Create a descriptive `upstream/fix-<slug>` branch, for example `git switch --no-track -c upstream/fix-terminal-focus upstream/main`, or use a separate worktree. Check `git diff upstream/main...HEAD` for unrelated OrcaX changes. Push the branch to `origin` and target `stablyai/orca:main` in the PR.
- Keep upstream contributions separate from OrcaX. Wait for a stable Orca release containing the fix. Do not cherry-pick individual upstream commits into OrcaX or merge contribution branches into product branches.

## Adopting an Orca release

Adopt only official stable Orca tags. They can come from separate release branches. Import each selected tag's exact tree with the previous `vendor/orca` snapshot as its sole parent, even when skipping versions. Git then merges the net changes between releases, including deletions. Never merge `upstream/main` or a raw upstream tag directly into OrcaX.

Start on a clean `main` and run `pnpm sync:orca 1.4.315` with the desired stable version. The optional leading `v` is accepted. Use `npm run sync:orca -- 1.4.315` if the pnpm launcher is unavailable.

The [sync script](config/scripts/release/fork/sync-orca.mjs) verifies the previous snapshot against its official tag and checks that `main` and `vendor/orca` agree on the latest adopted snapshot before fast-forwarding from `origin`. Both branches must match their remote tips to start a new upgrade. Resolve any local-only or divergent commits first. The script merges on `sync/orca-<tag>`, preserves the OrcaX package version and advances both local branches together.

- On conflict, resolve and stage only the affected paths, then repeat the command on the same sync branch. To cancel a pending merge, use `git merge --abort` and return to `main`.
- Review `git diff origin/main main` and `git diff vendor/orca main`. Verify affected migrations, plugins, remote hosts and mobile clients. Update plugin compatibility only after verifying support.
- Keep the result local by default. Only when explicitly asked to push, run `pnpm sync:orca 1.4.315 --push` with the same version. It reuses the merge, runs `pnpm check:changed` and pushes both branches atomically. Do not run the check separately or push upstream tags. See the [release guide](.github/FORK_RELEASE.md) for recovery.

### Manual sync and baseline reconciliation

Start with a clean worktree and verify the branch pair on `origin` and locally before importing a new release.

- Fetch the current baseline's official tag into `refs/upstream/orca/<tag>` using the fetch command below. Check that `vendor/orca^{tree}` matches the tag's tree and that the snapshot's `Upstream-Commit` matches the tag's peeled commit. The initial baseline may point directly to the official commit.
- Run `git merge-base --is-ancestor vendor/orca main`. If it fails, reconcile the release already integrated into `main` separately. If the exact release is unclear or the tree or source differs, stop and report the mismatch.
- Check `git log --no-merges --basic-regexp --all-match --grep='^vendor(orca): v' --grep='^Upstream-Commit: ' --oneline vendor/orca..main`. Any result means the branches disagree. If only `main` advanced, verify the existing snapshot's source, tree and parent chain, then fast-forward `vendor/orca` to that snapshot before upgrading. Do not recreate an already merged snapshot.

Set `tag` to the selected official stable tag including the leading `v`. Use the separate namespace below to avoid collisions with OrcaX tags. Verify the source SHA and review the changes. Stop on any failed step.

```sh
git fetch --no-tags upstream "refs/tags/${tag}:refs/upstream/orca/${tag}"
sha=$(git rev-parse --verify "refs/upstream/orca/${tag}^{commit}")
git diff --stat vendor/orca "$sha"
snapshot=$(git commit-tree "${sha}^{tree}" -p vendor/orca -m "vendor(orca): $tag" -m "Upstream-Commit: $sha")
git branch "import/orca-$tag" "$snapshot"
git diff --exit-code "$sha" "import/orca-$tag"
git switch -c "sync/orca-$tag" main
```

Choose one merge on the temporary `sync/orca-$tag` branch.

- **For a new release**, run `git merge --no-ff --no-commit "import/orca-$tag"`. Resolve conflicts and commit. Preserve OrcaX identity, service choices, update channels and `package.json.version`. Change `ORCA_PLUGIN_COMPATIBILITY_VERSION` only for verified plugin support ([release guide](.github/FORK_RELEASE.md)).
- **For baseline reconciliation only**, confirm the exact release is already integrated. Record its snapshot as a parent with `git merge-base --is-ancestor "$sha" main && git merge --no-ff -s ours "import/orca-$tag"`. Require `git diff --exit-code main HEAD` to show no changes. Never use this strategy to adopt new code.

Review `git diff --stat main HEAD` for upgrade changes and `git diff --stat "import/orca-$tag" HEAD` for remaining customizations. Verify affected migrations, plugins, remote hosts and mobile clients. If abandoning the upgrade, leave both long-lived branches unchanged.

Fast-forward `main` to the validated `sync/*` branch, preserving the merge commit. Never squash or rebase an upgrade. Once `git merge-base --is-ancestor "import/orca-$tag" main` succeeds, switch to `vendor/orca`, run `git merge --ff-only "import/orca-$tag"` and return to `main`.

Keep manual upgrades local by default. When explicitly asked to publish an upgrade, push `main` and `vendor/orca` together with the script's `--push` option. For manual baseline repairs that the script cannot publish, run `pnpm check:changed` once immediately before `git push --atomic --no-follow-tags origin refs/heads/main:refs/heads/main refs/heads/vendor/orca:refs/heads/vendor/orca`. Never push just one side of an upgrade.

# Repo Rules

## Commit Messages

- Commit subjects must be bilingual, with Chinese first and English second, separated by a slash with a space on each side, following `<type>(<scope>): 中文 / English` when applicable. / 提交标题必须先中文后英文，并以两侧各有一个空格的斜杠分隔；适用时遵循 `<type>(<scope>): 中文 / English` 格式。

- **Tests are the exception.** Prove a change by running it (app via CDP screenshot, CLI, script), not by committing a test. Commit one only for logic where a silent regression is costly: parsers/codecs/round-trips, security boundaries (escaping, path traversal, auth, crypto), persistence/migrations/data loss, concurrency or state-machine invariants, cross-platform paths. It must call real code with minimal mocks, hardcode its expectations, and fail if the fix is reverted; prefer one invariant over many examples. Never test UI behavior ("button does X"), wiring/IPC glue, mock calls, copy, constants, or timing. Critical user flows belong in the golden E2E journeys (`tests/e2e/golden-journeys`), not unit tests. Delete low-value tests you touch instead of updating them. Perf contracts: `*.performance.test.*` only ([rules](./docs/agents-md-refs/test-antipatterns.md#perf-contracts)); more in [anti-patterns](./docs/agents-md-refs/test-antipatterns.md).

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
