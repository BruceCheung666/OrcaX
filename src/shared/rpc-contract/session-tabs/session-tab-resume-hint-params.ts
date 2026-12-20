import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { normalizeAgentProviderSession } from '../../agent-session/lifecycle/agent-session-resume'
import {
  isHintResumableAgent,
  validPaneProvider,
  isHintSessionId,
  type PaneResumeHint
} from '../../agent-session/lifecycle/resume/pane-resume-hint'

// A client's saved conversation for the pane, which the host resumes only when it holds none.
// Only conversation identity crosses. The host starts it in the pane’s own cwd.
export const SessionTabResumeHint = lazyZodSchema(() =>
  z
    .object({
      agent: z.custom<PaneResumeHint['agent']>(isHintResumableAgent, {
        message: 'Unknown agent preset'
      }),
      codexProviderId: z.string().optional(),
      providerSession: z.object({
        key: z.enum(['session_id', 'conversation_id']),
        id: z
          .string()
          .min(1)
          .max(512)
          .refine(
            (id) =>
              isHintSessionId(id) &&
              normalizeAgentProviderSession({ key: 'session_id', id })?.id === id,
            'invalid session id'
          )
      })
    })
    .refine(
      (value) => validPaneProvider(value.agent, value.codexProviderId),
      'Mismatched Codex provider'
    )
)
