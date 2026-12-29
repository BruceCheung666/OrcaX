import { THIRD_PARTY_CODEX } from '../agent-launch/catalog/agent-destination'
import type { AvatarImageAgent, AvatarImageAgentStatus } from './avatar-generation-contract'

/** The agent Generate opens on: this session's pick or the remembered one unless signed out, else the
 *  first ready, else one still checking, else null. */
export function pickAvatarAgent(
  agents: readonly AvatarImageAgentStatus[],
  chosen: AvatarImageAgent | null | undefined,
  remembered?: AvatarImageAgent | null | undefined
): AvatarImageAgent | null {
  const usable = (target: AvatarImageAgent | null | undefined): AvatarImageAgent | undefined =>
    target
      ? agents.find((entry) => entry.agent === target && entry.status !== 'signed-out')?.agent
      : undefined
  if ((chosen ?? remembered) === THIRD_PARTY_CODEX) {
    return usable(THIRD_PARTY_CODEX) ?? null
  }
  return (
    usable(chosen) ??
    (remembered === THIRD_PARTY_CODEX ? undefined : usable(remembered)) ??
    agents.find((entry) => entry.agent !== THIRD_PARTY_CODEX && entry.status === 'ready')?.agent ??
    agents.find((entry) => entry.agent !== THIRD_PARTY_CODEX && entry.status !== 'signed-out')
      ?.agent ??
    null
  )
}
