import { CodexProviderTerminalError } from './codex-provider-terminal-errors'
import { isCodexProviderModel } from '../../agent-accounts/codex/codex-providers'
import { startupProgramTokenIndex } from './powershell-call-operator'
import { tokenizeStartupCommand, type AgentStartupShell } from './tui-agent-startup-shell'

const SWITCHES = new Set([
  '--dangerously-bypass-approvals-and-sandbox',
  '--approve-for-me',
  '--full-auto',
  '--yolo',
  '--not-so-yolo',
  '--search',
  '--no-alt-screen',
  '--no-daemon'
])
const VALUES = new Set([
  '-a',
  '--ask-for-approval',
  '-s',
  '--sandbox',
  '-i',
  '--image',
  '--add-dir',
  '-C',
  '--cd',
  '--reasoning-effort',
  '-m',
  '--model',
  '-c',
  '--config'
])

// Generic -c overrides can change the provider, key destination, hooks or child environment.
const SAFE_CONFIG =
  /^(?:disable_paste_burst|check_for_update_on_startup|model_reasoning_effort|service_tier|sandbox_mode|approval_policy|approvals_reviewer|tui\.resume_cwd)=(?:[a-z_-]+|"[a-z_-]+"|'[a-z_-]+')$/

function refuse(): never {
  throw new CodexProviderTerminalError('unsafeCommand')
}

/** Parse a planned launch into literal argv. No shell, profile, wrapper or arbitrary subcommand may receive the provider environment. */
export function parseCodexProviderCommand(
  command: string,
  shell: AgentStartupShell,
  expectedSessionId?: string
): { program: string; args: string[]; model?: string; workspace?: string } {
  const parsed = tokenizeStartupCommand(command, shell)
  if (!parsed.ok || command.includes('\0')) {
    return refuse()
  }
  const { tokens } = parsed
  const head = startupProgramTokenIndex(tokens, shell)
  const program = tokens[head]
  if (!program || !/(?:^|[/\\])codex(?:\.(?:cmd|exe|bat))?$/i.test(program)) {
    return refuse()
  }
  const args: string[] = []
  let model: string | undefined
  let resumed: string | undefined
  let workspace: string | undefined
  for (let i = head + 1; i < tokens.length; i++) {
    const token = tokens[i]
    if (token === '--' && i === tokens.length - 2) {
      args.push('--', tokens[i + 1])
      break
    }
    if (token === 'resume' || token === 'fork') {
      const id = tokens[++i]
      if (!id || resumed || !/^[a-z0-9][a-z0-9_.:-]{0,255}$/i.test(id)) {
        return refuse()
      }
      resumed = id
      args.push(token, id)
      continue
    }
    if (resumed) {
      return refuse()
    }
    if (SWITCHES.has(token)) {
      args.push(token)
      continue
    }
    const equals = token.indexOf('=')
    const flag = equals === -1 ? token : token.slice(0, equals)
    if (!VALUES.has(flag)) {
      return refuse()
    }
    const value = equals === -1 ? tokens[++i] : token.slice(equals + 1)
    if (!value || value.startsWith('-')) {
      return refuse()
    }
    if (flag === '-m' || flag === '--model') {
      if (model || !isCodexProviderModel(value)) {
        return refuse()
      }
      model = value
    } else {
      if ((flag === '-c' || flag === '--config') && !SAFE_CONFIG.test(value)) {
        return refuse()
      }
      if (flag === '-C' || flag === '--cd') {
        if (workspace !== undefined) {
          return refuse()
        }
        workspace = value
      }
      args.push(flag, value)
    }
  }
  if (expectedSessionId !== undefined && resumed !== expectedSessionId) {
    throw new CodexProviderTerminalError('sessionMismatch')
  }
  return { program, args, ...(model ? { model } : {}), ...(workspace ? { workspace } : {}) }
}
