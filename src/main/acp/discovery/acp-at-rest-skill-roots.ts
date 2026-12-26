import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import type { NativeChatSkillRoot } from '../../native-chat/native-chat-skill-roots'
import { resolveNativeChatVisualsSkillLocation } from '../../native-chat/conversation-files/native-chat-visuals-skill-location'
export type AtRestSkillDeps = {
  resolveLibrarySkill?: (record: AgentSessionRecord) => Promise<NativeChatSkillRoot | null>
  resolveVisualsSkill?: typeof resolveNativeChatVisualsSkillLocation
}
export async function restingSkillRoots(
  deps: AtRestSkillDeps,
  record: AgentSessionRecord
): Promise<NativeChatSkillRoot[]> {
  const [visuals, library] = await Promise.all([
    (deps.resolveVisualsSkill ?? resolveNativeChatVisualsSkillLocation)(),
    deps.resolveLibrarySkill?.(record)
  ])
  return [...(visuals ? [visuals] : []), ...(library ? [library] : [])]
}
