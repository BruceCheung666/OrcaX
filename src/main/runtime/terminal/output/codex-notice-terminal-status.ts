import { isCodexAgent } from '../../../../shared/agent-launch/catalog/agent-destination'
import {
  CODEX_CAPACITY_MESSAGE,
  createCodexCapacityNoticeTracker,
  createCodexReconnectFailedNoticeTracker,
  type CodexNoticeTracker
} from '../../../../shared/agent-status/output/codex-native-notice'
import type { AgentStatusIpcPayload } from '../../../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { ParsedAgentStatusPayload } from '../../../../shared/agent-status/contracts/agent-status-types'
import { failedMainAgentStatus } from '../../../../shared/agent-status/lifecycle/main-agent-status'
import { recognizeAgentProcessFromCommandLine } from '../../../../shared/agent-status/process/agent-process-recognition'
import type { HeadlessEmulator } from '../../../daemon/emulation/headless-emulator'

const capacityTrackers = new WeakMap<HeadlessEmulator, CodexNoticeTracker>()
const reconnectFailedTrackers = new WeakMap<HeadlessEmulator, CodexNoticeTracker>()
const launchIdentities = new WeakMap<HeadlessEmulator, { command?: string; codex: boolean }>()
type CodexCapacityStatus = Pick<
  AgentStatusIpcPayload,
  'agentType' | 'codexProviderId' | 'prompt' | 'model' | 'subagents' | 'mainAgent' | 'turnStartedAt'
>

/** A pane earns a tracker once it is known to run Codex; other agents never scan for its notices. */
function codexNoticeTracker(
  trackers: WeakMap<HeadlessEmulator, CodexNoticeTracker>,
  create: () => CodexNoticeTracker,
  emulator: HeadlessEmulator,
  data: string,
  startupCommand: string | undefined,
  launchAgent: string | null | undefined,
  readStatus: () => Pick<AgentStatusIpcPayload, 'agentType'> | undefined
): CodexNoticeTracker | null {
  let tracker = trackers.get(emulator)
  if (!tracker && !isCodexAgent(launchAgent)) {
    let identity = launchIdentities.get(emulator)
    if (!identity || identity.command !== startupCommand) {
      identity = {
        command: startupCommand,
        codex: recognizeAgentProcessFromCommandLine(startupCommand)?.agent === 'codex'
      }
      launchIdentities.set(emulator, identity)
    }
    // A Codex started from an existing shell is identified by its host-owned hook row.
    if (
      !identity.codex &&
      ((!data.includes('■') && !data.includes('⚠')) || !isCodexAgent(readStatus()?.agentType))
    ) {
      return null
    }
  }
  if (!tracker) {
    tracker = create()
    trackers.set(emulator, tracker)
  }
  return tracker
}

/** True once Codex paints that reconnect gave up; its TUI keeps running with no app-server behind it. */
export function observeCodexReconnectFailure(
  emulator: HeadlessEmulator,
  data: string,
  startupCommand: string | undefined,
  launchAgent: string | null | undefined,
  readStatus: () => Pick<AgentStatusIpcPayload, 'agentType'> | undefined
): boolean {
  const tracker = codexNoticeTracker(
    reconnectFailedTrackers,
    createCodexReconnectFailedNoticeTracker,
    emulator,
    data,
    startupCommand,
    launchAgent,
    readStatus
  )
  return (
    tracker?.observe(
      data,
      () => emulator.getVisibleLines(),
      () => emulator.isSynchronizedOutput
    ) === true
  )
}

export function observeCodexCapacityTerminalStatus(
  emulator: HeadlessEmulator,
  data: string,
  startupCommand: string | undefined,
  launchAgent: string | null | undefined,
  readStatus: () => CodexCapacityStatus | undefined,
  outputObservedAt = Date.now(),
  codexProviderId?: string
): ParsedAgentStatusPayload | null {
  const tracker = codexNoticeTracker(
    capacityTrackers,
    createCodexCapacityNoticeTracker,
    emulator,
    data,
    startupCommand,
    launchAgent,
    readStatus
  )
  if (!tracker) {
    return null
  }
  if (
    !tracker.observe(
      data,
      () => emulator.getVisibleLines(),
      () => emulator.isSynchronizedOutput
    )
  ) {
    return null
  }
  const previous = readStatus()
  if (
    previous &&
    (!isCodexAgent(previous.agentType) ||
      (isCodexAgent(launchAgent) && previous.agentType !== launchAgent) ||
      (codexProviderId && previous.codexProviderId && previous.codexProviderId !== codexProviderId))
  ) {
    return null
  }
  // Same-tick ordering is ambiguous; queued output must yield to a newer hook turn.
  if (previous?.turnStartedAt !== undefined && previous.turnStartedAt >= outputObservedAt) {
    return null
  }
  if (previous?.mainAgent?.outcome === 'failure') {
    return null
  }
  const provider = codexProviderId ?? previous?.codexProviderId
  if (
    !provider &&
    (launchAgent === 'codex-third-party' || previous?.agentType === 'codex-third-party')
  ) {
    return null
  }
  return {
    state: 'done',
    agentType: provider ? 'codex-third-party' : 'codex',
    ...(provider ? { codexProviderId: provider } : {}),
    prompt: previous?.prompt ?? '',
    model: previous?.model,
    subagents: previous?.subagents,
    lastAssistantMessage: CODEX_CAPACITY_MESSAGE,
    lastAssistantMessageIsToolOutput: true,
    mainAgent: failedMainAgentStatus()
  }
}
