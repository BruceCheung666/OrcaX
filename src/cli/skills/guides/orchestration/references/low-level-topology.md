# Low-level topology

```text
ORCAX terminal create --worktree active --title <task_name> --command "<agent_command>" --json
ORCAX terminal wait --terminal <handle> --for tui-idle --timeout-ms 60000 --json
ORCAX orchestration dispatch --task <task_id> --to <handle> --inject
```

To give a Task to a terminal or chat OrcaX did not start:

```text
ORCAX orchestration worker-start --task <task_id> --terminal <handle> --json
```
