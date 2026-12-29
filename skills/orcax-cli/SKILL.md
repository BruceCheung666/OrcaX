---
name: orcax-cli
description: >-
  Operate OrcaX-managed worktrees, folder contexts, terminals, repos, automations, worktree
  comments, and OrcaX's embedded browser through the `orcax` CLI. Use when the user says
  "$orcax-cli", "fork an agent session", "branch from an earlier reply", "OrcaX worktree",
  "child worktree", "spawn codex/claude in a worktree",
  "read/wait/send OrcaX terminal", "handoff" / "handover" / "give this to another agent",
  "ask/tell/message another agent" (including an agent on a paired OrcaX server), or
  "OrcaX browser". Also use for opening, testing, screenshotting, or checking how a local or
  external web page renders while working in OrcaX, unless the user or project names another
  browser tool; plain HTTP or API calls (curl, fetch) do not need it. Prefer it over raw git
  worktree, ad hoc PTYs, or Computer Use when OrcaX state is involved. Use Computer Use only
  when a visible window needs GUI control that a CLI, filesystem, or API cannot do.
---

# OrcaX CLI

This discovery stub loads the version-matched guide from the OrcaX executable used for this session.

## Resolve the CLI for this session

Choose the executable once and reuse it for every later command:

- When the session provides `ORCAX_CLI_COMMAND`, use its value. This selects the
  running build, including development builds and WSL sessions.
- Otherwise use `orcax`. For a standalone development checkout, use `orcax-dev`.

Below, `ORCAX` is a placeholder for the executable you resolved. Substitute it before
running anything; do not create a shell variable or run `ORCAX` literally. This works the
same way in POSIX shells, PowerShell, and cmd.exe.

If the selected executable cannot run, report its exact error and stop. Do not fall through
to another executable, which could silently target a different OrcaX build. Exception: when
`ORCAX_CLI_COMMAND` or `ORCA_TERMINAL_HANDLE` is set (OrcaX supplied the executable), a
sandboxed shell that reports it as not found (`No such file or directory`, exit 127), not
recognized or access denied before OrcaX itself runs cannot read OrcaX's install. Re-run that
command, and later OrcaX commands, with escalated permissions before giving up.

## Load the version-matched guide before running OrcaX commands

```text
ORCAX skills get orcax-cli
```

Run `skills get` as shown, without `--json`: `--json` packs the guide into one escaped line.
If your tool cuts the middle out of the guide, read only the missing line range rather than
loading the whole guide again. Prefer `--json` for other commands. Use the selected
executable's `--help` for commands or flags the guide does not cover. A
`runtime_unavailable` error is usually transient while OrcaX is busy or restarting: wait a
few seconds and retry the command. Before retrying a command that changes something, check
whether it already took effect, and reuse any request ID the error names. `ORCAX open` can
bring OrcaX's window to the front over the user's work, so never run it to retry a failed
command. Run it only when the user asks, or when OrcaX is really not running:
`ORCAX status --json` reports `result.app.running: false` and no `result.app.restarting`, or every command, `ORCAX status`
included, still cannot connect after about 30 seconds of retries. If a command fails with
`runtime_access_denied`, your sandbox blocked the connection: re-run it with escalated
permissions, and do not run `ORCAX open` or restart OrcaX. If `skills get` is unknown, explain
that updating OrcaX restores the guide; use `--help` for read-only discovery and do not guess
unsupported commands.
