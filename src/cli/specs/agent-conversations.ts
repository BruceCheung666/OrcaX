import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const AGENT_CONVERSATION_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['agent', 'list'],
    summary: 'List agents, chats and terminals, with their OrcaX session IDs',
    rootHelp: {
      section: 'Agents',
      summary: 'List open agents, chats and terminals, with their OrcaX session IDs'
    },
    usage: 'orca agent list [--worktree <selector>] [--state <state>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'worktree', 'state'],
    notes: [
      "Lists agents in this OrcaX host's workspaces: chats and terminal agents alike, each with its session ID. A terminal agent shows no ID until it first reports to OrcaX.",
      'A chat keeps its ID across /clear; a terminal agent gets a new one when /clear starts a new conversation.',
      '--state keeps agents in one state: working, blocked, waiting or done. blocked and waiting both mean the agent needs a person; which one appears depends on the agent, so check both.',
      'To see which agent CLIs are installed and can be launched, use `orca agent installed`.',
      'Agents on other hosts are not listed here; the output names those hosts and the `--environment` that lists them.',
      'A finished terminal agent stays listed as done while asleep, even after OrcaX restarts, unless it was reopened and slept again before doing anything new. An agent put to sleep mid-turn is not listed. After reopening, a terminal agent reappears only once it reports to OrcaX (for Codex, on its next turn). `orca agent read <id>` still reads it, except a sleeping WSL agent on Windows.'
    ],
    examples: ['orca agent list --json', 'orca agent list --worktree active --state working']
  },
  {
    path: ['agent', 'show'],
    summary: 'Show where an agent is, by its OrcaX session ID',
    rootHelp: {
      section: 'Agents',
      summary: 'Show where an agent is open, by its OrcaX session ID'
    },
    usage: 'orca agent show <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id'],
    positionalArgs: ['id'],
    notes: [
      '<id> is the session ID from `orca agent list` or Copy OrcaX Session ID.',
      'An agent resumed in two panes shows both; one that is closed shows none. A listed sleeping terminal agent shows its last state and where it wakes when its workspace is reopened.'
    ],
    examples: ['orca agent show <session-id> --json']
  },
  {
    path: ['agent', 'read'],
    summary: 'Read what an agent said, by its OrcaX session ID',
    rootHelp: { section: 'Agents' },
    usage: 'orca agent read <id> [--limit <n>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'limit'],
    positionalArgs: ['id'],
    notes: [
      "Reads the conversation, not a terminal screen: a chat's history, or a terminal agent's own transcript. The agent need not be running, and reading never starts it.",
      '--limit is the number of newest entries (default 20, at most 100).',
      'In --json, copy an assistant reply’s itemId into `orca agent fork <id> --through <item-id>` to include that turn.',
      'The output can start with a state for the latest turn this history records: `working` means it shows an unfinished turn, so its reply may not be there yet. A terminal agent that exited mid-turn may keep reading `working`; check `orca agent show`. No state means unknown, never done. `orca agent list` and `show` report the last state known to OrcaX, which may differ.',
      'A terminal agent can be read while OrcaX knows where its transcript is: while it is open, or asleep in a workspace. On Windows, a sleeping agent that ran in WSL can be read once its tab is reopened.'
    ],
    examples: ['orca agent read <session-id> --limit 10', 'orca agent read <session-id> --json']
  },
  {
    path: ['agent', 'fork'],
    rootHelp: { section: 'Agents' },
    summary: 'Copy an agent conversation into a new background chat or terminal',
    usage:
      'orca agent fork <orca-session-id> [--through <item-id>] [--prompt <text>] [--surface chat|terminal] [--retry-launch <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'through', 'prompt', 'surface', 'retry-launch'],
    positionalArgs: ['id'],
    notes: [
      'Use the bare ID or orca_session_id:<id> from `orca agent list`. Add --environment <host> for a paired host. The copy opens in the source workspace and leaves the original unchanged.',
      'Defaults to the latest finished reply. For an earlier chat turn, pass its assistant itemId from `orca agent read <id> --json`. Wait for the source to finish first.',
      'Use --surface terminal for a native CLI fork at the latest reply. Terminal sources need one open, idle Claude or Codex pane with a verified transcript. Terminal forks and terminal sources do not accept --through.',
      'Only the new agent receives --prompt. If the reply is lost, repeat the exact command with --retry-launch <operationId> on the same host to avoid starting or prompting a second copy.'
    ],
    examples: [
      'orca agent fork orca_session_id:<id> --json',
      'orca agent fork <id> --through <item-id> --prompt "Explore a different approach"',
      'orca agent fork <id> --surface terminal'
    ]
  },
  {
    path: ['agent', 'send'],
    summary: 'Send a message to a chat agent, by its OrcaX session ID',
    rootHelp: { section: 'Agents' },
    usage: 'orca agent send <id> <text> [--now] [--retry-request <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'text', 'now', 'retry-request'],
    booleanFlags: ['now'],
    positionalArgs: ['id', 'text'],
    notes: [
      'Sends <text> to the chat <id> names, on the host it runs on; add `--environment <host>` for a chat on a paired host. Terminal agents are refused; message one with `orca orchestration send` to its terminal handle, which `orca agent show` lists.',
      "A busy chat queues the message behind its current turn, as a person's message would; --now steers the running turn instead.",
      '"Accepted" means the chat took the message, not that the agent read or answered it. Follow it with `orca agent wait <request-id>`.',
      'If the reply is lost, rerun the exact command with `--retry-request <request-id>`: it only replays the earlier send, never sends twice, and refuses when the host no longer has its receipt. Replay is available while the host still retains the receipt (normally up to about 30 days), only on the same host and from the same caller.'
    ],
    examples: ['orca agent send <session-id> "Run the tests again" --json']
  },
  {
    path: ['agent', 'wait'],
    summary: 'Wait for the turn that took an `agent send` message to end',
    rootHelp: { section: 'Agents', summary: 'Wait for the turn that took an agent send to end' },
    usage: 'orca agent wait <request-id> [--timeout <seconds>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'request-id', 'timeout'],
    positionalArgs: ['request-id'],
    notes: [
      '<request-id> is the one `orca agent send` printed. Run it against the same host as the send (the same `--environment`).',
      "done: the turn that took the message ended, with its outcome; only success means it answered. shared: the message joined a turn another message opened. timed_out: still queued or running when --timeout ran out (default 60, at most 600). unproven: OrcaX can't tell which turn handled it, or the host no longer keeps the send's receipt. fenced: the chat's conversation was replaced. refused: the agent refused it before any turn.",
      'Exits 0 only for done; 2 for timed_out; 1 otherwise. Read the reply with `orca agent read <id>`.'
    ],
    examples: ['orca agent wait 0d6f3f0e-6b0d-4b8e-9d4c-3f2a1b0c9d8e --timeout 300 --json']
  }
]
