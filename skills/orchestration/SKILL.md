---
name: orchestration
description: >-
  Run work in separate OrcaX worker agents and get their results back. Use when
  the user invokes /orchestration, asks for OrcaX workers or supervision
  (monitor, task DAGs, ask/reply, decision gates), or asks to split,
  parallelize or fan out code changes across agents, worktrees or branches;
  use OrcaX workers for those. Also use when the work needs a different agent
  (such as Codex from Claude) or its own OrcaX workspace: "Have Codex (or
  Claude) review this and report back" means an OrcaX worker of that agent.
  Also use when you are a dispatched worker (a prompt with Task and Dispatch
  IDs: ask, worker_done). Unless the user asks for OrcaX workers or a named
  agent, searches, reads and research in your workspace stay with your own
  subagents, even in parallel. Use `orcax-cli` to hand work off
  with nothing expected back ("hand off", "handover", "give this to another
  agent", "another worktree"), and for terminal control, shell commands,
  worktree management, and reading or waiting on terminals.
---

# OrcaX Orchestration

This discovery stub loads the version-matched guide from the OrcaX executable used for this session.

Never substitute a non-OrcaX subagent tool when the user asked for OrcaX orchestration.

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
ORCAX skills get orchestration
```

That prints the compact, version-matched guide for the exact binary that will handle your
next commands. It covers the normal local coordinator loop and dispatched-worker
obligations. For a conditional action gate such as remote placement, uncertain release
recovery, or expanded DAG work, load only the reference that gate names with
`ORCAX skills get orchestration --reference references/<file>.md`
(`--references` lists the names). If that binary rejects `--reference`, run
`ORCAX skills get orchestration --full` and read the named bundled reference before acting.

Use the selected executable's `--help` for commands or flags the guide does not cover. A
`runtime_unavailable` error is usually transient while OrcaX is busy or restarting: wait a few
seconds and retry the command. Before retrying a command that changes something, check whether
it already took effect, and reuse any request ID the error names. `ORCAX open` can bring OrcaX's
window to the front over the user's work, so never run it to retry a failed command. Run it only
when the user asks, or when OrcaX is really not running: `ORCAX status --json` reports
`result.app.running: false` and no `result.app.restarting`, or every command, `ORCAX status` included, still cannot connect
after about 30 seconds of retries. If a command fails with `runtime_access_denied`, your
sandbox blocked the connection: re-run it with escalated permissions, and do not run
`ORCAX open` or restart OrcaX. If `skills get` is unknown,
explain that updating OrcaX restores the guide; use `--help` for read-only discovery and do not
guess unsupported commands.
