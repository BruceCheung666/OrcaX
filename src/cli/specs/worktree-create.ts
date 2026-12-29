import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const WORKTREE_CREATE_COMMAND_SPEC: CommandSpec = {
  path: ['worktree', 'create'],
  repeatableFlags: ['reference', 'member', 'member-base', 'existing-member', 'checkout-member'],
  summary: 'Create a new Orca-managed worktree',
  rootHelp: { section: 'Worktrees' },
  usage:
    'orcax worktree create --name <name> [--repo <selector>|--project <id-or-name> [--host <host>]|--project-host-setup <id>] [--agent <id>] [--codex-provider <id-or-name>] [--prompt <text>] [--model <id>] [--effort <level>] [--surface chat|terminal] [--setup run|skip|inherit] [--existing-member <id>...] [--checkout-member <id>=<branch>...] [--member <id-or-name>[=<branch>]... [--member-base <id>=<ref>...] | --empty] [--base-branch <ref>] [--branch <name>] [--reference <url-or-jira-key>...] [--reference-site <id>] [--issue <number>] [--pr <number>] [--linear-issue <identifier-or-url>] [--gitlab-issue <number-or-url>] [--gitlab-mr <number-or-url>] [--comment <text>] [--parent-worktree <selector> [--parent-environment <environment>]] [--no-parent] [--run-hooks] [--activate] [--retry-launch <operationId>] [--retry-request <id>] [--json]',
  allowedFlags: [
    ...GLOBAL_FLAGS,
    'repo',
    'project',
    'host',
    'project-host-setup',
    'member',
    'name',
    'agent',
    'codex-provider',
    'prompt',
    'model',
    'effort',
    'surface',
    'retry-launch',
    'retry-request',
    'existing-member',
    'checkout-member',
    'member-base',
    'empty',
    'base-branch',
    'branch',
    'reference',
    'reference-site',
    'issue',
    'pr',
    'linear-issue',
    'gitlab-issue',
    'gitlab-mr',
    'comment',
    'setup',
    'parent-worktree',
    'parent-environment',
    'no-parent',
    'run-hooks',
    'activate'
  ],
  booleanFlags: ['no-parent', 'empty'],
  notes: [
    'Repeat --reference to attach full issue or review URLs, or Jira issue keys, before setup or agent startup. Use --reference-site to choose the Jira site for keys. Other providers require full URLs. Cannot combine with legacy link flags.',
    'Select project resources with --member <id>[=<branch>] and optionally --member-base <id>=<ref>. Find member IDs in orca project list --json. Use --empty for a workspace without checkouts.',
    'This creates a new checkout. For a fresh agent in an existing worktree, use `orca agent launch` instead.',
    'By default, Orca records the new worktree as a child of the caller context when it can infer one from the Orca terminal or current directory.',
    'If --repo is omitted, Orca infers the repo from the current Orca-managed worktree.',
    'Use --project to create on a ready project host setup without spelling the backing repo id. --project takes the project id or the display name from `orca project list`.',
    '--host is only needed when the project is set up on more than one host; with a single setup Orca uses it. When it is ambiguous the error names every host the project is set up on.',
    '--host takes local, ssh:<target-id>, runtime:<environment-id>, or the bare host name `orca host list` prints for any of them.',
    'Repeat --member with --project or --project-host-setup to include only specific Git repositories of a local Multi-Repo Project in the new workspace without changing project defaults. Git-rooted projects require their root repository; omit --member to include all repositories.',
    'For related work, use the inferred parent or pass --parent-worktree active, folder:<id>, or worktree:<worktreeId> to make the relationship explicit. Worktree ids are the full <repo-id>::<path> values returned by `orca worktree list --json`.',
    "--parent-worktree is looked up in the new worktree's environment. For a parent in another environment, add --parent-environment with local or a saved environment id or name, such as a row's address.environment from `orca worktree ps --json`. No other environment is searched.",
    'A parent may belong to another project, but a worktree parent and its child in the same environment must be on the same execution host.',
    'Use --no-parent when the new worktree should be independent of the current context.',
    'Pass --branch to name the Git branch without the configured prefix (a taken name gets a numeric suffix); --base-branch selects the starting ref instead.',
    '--no-parent only affects Orca lineage; omit --base-branch to use the repo default base, or pass the default base ref explicitly for independent top-level work.',
    'By default this creates the worktree and its first terminal without switching the active Orca view.',
    'Pass --agent to start an agent with the worktree, as a chat or a terminal per your Chat | CLI choice for that agent, exactly as a new agent tab does; --prompt sends initial work to it. --model and --effort pick its model and reasoning effort, and --surface chat|terminal picks chat or terminal for this launch instead of your setting.',
    'After a lost agent launch reply, re-issue the same command from the same directory on the same host with --retry-launch <operationId> from the error. Never retry as a fresh launch; older hosts require inspecting the workspace first.',
    'After a runtime_timeout or dropped reply without --agent, check `orca worktree ps --json` or re-issue the same command with --retry-request <id> from the error; --retry-request only joins an in-flight create or replays a recent result and refuses with retry_not_replayable if the entry is gone instead of creating a duplicate.',
    'With --agent --json, result.launch says what started: launch.outcome.kind (structured chat or terminal), launch.outcome.handle, and launch.receipt.detail for why. An Orca host older than this returns the terminal agent handle in result.agentTerminalHandle instead.',
    'Repo-defined setup hooks follow the repository setup policy; pass --setup run to force them.',
    'Pass --activate when the CLI caller intentionally wants to reveal the new worktree in the app.',
    'Passing --run-hooks is kept as a legacy alias for --setup run and reveals the worktree; agents should pass --setup run instead unless the user asked to switch to it.',
    'Use --pr for GitHub pull requests; --gitlab-issue and --gitlab-mr write separate GitLab links. GitLab URLs must match the stored source project or remote; they cannot select a foreign project.'
  ],
  examples: [
    'orca worktree create --name agent-task --agent codex --prompt "hi" --json',
    'orca worktree create --name design --no-parent --agent codex --model gpt-6-astra --effort high --prompt "Write the design doc" --json',
    'orca worktree create --repo id:<repoId> --name related-task --json',
    'orca worktree create --project github:example/project --host runtime:03ef704c-b180-4b10-998d-e28fbd5de9a3 --name benchmark --json',
    'orca worktree create --project example-app --name add-pagination --member api --member web --json',
    'orca worktree create --repo id:<repoId> --name linear-task --linear-issue https://linear.app/stably/issue/STA-335/test-issue --json',
    'orca worktree create --repo id:<repoId> --name agent-task --agent codex --prompt "hi" --json',
    'orca worktree create --repo id:<repoId> --name folder-child --parent-worktree folder:<folderId> --json',
    'orca worktree create --repo id:<repoId> --name related-task --parent-worktree active --json',
    'orca worktree create --environment <environment-id> --repo id:<repoId> --name child --parent-environment local --parent-worktree folder:<folderId> --json',
    'orca worktree create --repo id:<repoId> --name independent-task --no-parent --json'
  ]
}

export const WORKSPACE_SPECS: CommandSpec[] = [
  {
    path: ['project', 'create'],
    summary: 'Create a standalone project from zero or more registered resources',
    usage: 'orcax project create --name <name> [--directory <folder>] [--repo <id>...] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'name', 'directory', 'repo'],
    repeatableFlags: ['repo'],
    examples: ['orcax project create --name Store --directory mall --repo api --repo web']
  },
  {
    path: ['project', 'resources'],
    summary: 'List project resource IDs and saved workspace templates',
    usage: 'orcax project resources --project <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'project'],
    examples: ['orcax project resources --project <id>']
  },
  {
    path: ['project', 'member'],
    summary: 'Change project resources for future workspaces',
    usage:
      'orcax project member --project <id> (--action add --repo <id> | --action remove --member <id>) [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'project', 'action', 'repo', 'member'],
    examples: [
      'orcax project member --project <id> --action add --repo api',
      'orcax project member --project <id> --action remove --member api'
    ]
  },
  {
    path: ['workspace', 'create'],
    summary: 'Create a managed workspace in a project',
    usage:
      'orcax workspace create --project <id> --name <name> [--directory <folder>] [--branch <name>] [--template <name>] [--member <id>[=<branch>]...] [--member-base <id>=<ref>...] [--existing-member <id>...] [--checkout-member <id>=<branch>...] [--empty] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'name',
      'project',
      'directory',
      'branch',
      'template',
      'member',
      'member-base',
      'existing-member',
      'checkout-member',
      'empty'
    ],
    repeatableFlags: ['member', 'member-base', 'existing-member', 'checkout-member'],
    booleanFlags: ['empty'],
    examples: [
      'orcax workspace create --project <id> --name Billing --directory billing-v2 --branch feature/billing --member web --member api=billing-server'
    ],
    notes: [
      'Use --directory for an exact folder name inside the project. --branch sets the default new branch. A branch on --member takes precedence.',
      'Defaults to all project resources. Use --template to reuse a saved selection or --empty to start with none. An existing checkout shares writes with the original directory. This command creates the workspace without running setup scripts.'
    ]
  },
  {
    path: ['workspace', 'list'],
    summary: 'List workspaces with their resources on this host',
    usage: 'orcax workspace list [--project <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'project'],
    examples: ['orcax workspace list --json']
  },
  {
    path: ['workspace', 'show'],
    summary: 'Show a workspace and its members by workspace ID',
    usage: 'orcax workspace show --workspace-id <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'workspace-id'],
    examples: ['orcax workspace show --workspace-id <id>']
  },
  {
    path: ['workspace', 'archive'],
    summary: 'Mark a managed workspace archived and keep all checkouts and files',
    usage: 'orcax workspace archive --workspace-id <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'workspace-id'],
    examples: ['orcax workspace archive --workspace-id <id>']
  },
  {
    path: ['workspace', 'restore'],
    summary: 'Restore an archived managed workspace',
    usage: 'orcax workspace restore --workspace-id <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'workspace-id'],
    examples: ['orcax workspace restore --workspace-id <id>']
  },
  {
    path: ['workspace', 'member'],
    summary: 'Attach, retry or detach a resource in an existing managed workspace',
    usage:
      'orcax workspace member --workspace-id <id> --action attach|retry|detach --member <id> [--mode worktree|existing-branch|existing|shared] [--branch <name>] [--base-branch <ref>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'workspace-id',
      'action',
      'member',
      'mode',
      'branch',
      'base-branch'
    ],
    notes: [
      'Use the workspaceId from worktree show --json. Detaching removes a clean managed checkout and preserves its branch. Shared sources stay on disk.'
    ],
    examples: [
      'orcax workspace member --workspace-id <id> --action attach --member <id> --branch feature/api'
    ]
  }
]
