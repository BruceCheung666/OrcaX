import { THIRD_PARTY_CODEX } from '../agent-launch/catalog/agent-destination'
import type { AvatarImageAgent, AvatarImageAgentStatus } from './avatar-generation-contract'

/** The agent Generate opens on: this session's pick or the remembered one while ready, else first ready, else null. */
export function pickAvatarAgent(
  agents: readonly AvatarImageAgentStatus[],
  chosen: AvatarImageAgent | null | undefined,
  remembered?: AvatarImageAgent | null | undefined
): AvatarImageAgent | null {
  const ready = (target: AvatarImageAgent | null | undefined): AvatarImageAgent | undefined =>
    target
      ? agents.find((entry) => entry.agent === target && entry.status !== 'signed-out')?.agent
      : undefined
  if ((chosen ?? remembered) === THIRD_PARTY_CODEX) {
    return ready(THIRD_PARTY_CODEX) ?? null
  }
  return (
    ready(chosen) ??
    (remembered === THIRD_PARTY_CODEX ? undefined : ready(remembered)) ??
    agents.find((entry) => entry.agent !== THIRD_PARTY_CODEX && entry.status === 'ready')?.agent ??
    null
  )
}
