# OrcaX Orchestration

This discovery stub loads the version-matched guide from the OrcaX executable used for this session.

Never substitute a non-OrcaX subagent tool when the user asked for OrcaX orchestration.

<!-- shared: resolver -->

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

<!-- shared-omit: no-guessing -->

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
