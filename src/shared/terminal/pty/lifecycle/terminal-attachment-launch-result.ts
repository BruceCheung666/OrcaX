import { isCodexProviderId } from '../../../agent-accounts/codex/codex-providers'
import { z } from 'zod'
import { lazyZodSchema } from '../../../schema/lazy-zod-schema'
import type {
  SleepingAgentLaunchConfig,
  TerminalLaunchResult
} from '../../../agent-session/lifecycle/agent-session-resume'
import { isTuiAgent } from '../../../agent-launch/catalog/tui-agent-config'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'
import { ResumeProviderSessionParam } from '../../../rpc-contract/terminal/terminal-unary-params'
import { sleepingAgentLaunchConfigBaseSchema } from '../../../workspace-session/workspace-session-sleeping-agents'

/** A launch recipe for a pane the window was not shown; the reveal otherwise carries it. */
export type PaneLaunchRecipe = Pick<
  TerminalLaunchResult,
  'launchToken' | 'launchAgent' | 'codexProviderId'
> & {
  tabId: string
  leafId: string
  launchConfig: SleepingAgentLaunchConfig
}

export type TerminalAttachmentLaunchResult = TerminalLaunchResult & {
  ptyId: string
  incarnationId: string
}

const launchResultSchema = lazyZodSchema(() =>
  z.object({
    ptyId: z.string().min(1),
    incarnationId: z.string().min(1),
    savedResumeDecision: z
      .object({
        agent: z.string().min(1),
        codexProviderId: z.string().refine(isCodexProviderId).optional(),
        providerSession: ResumeProviderSessionParam,
        verdict: z.enum(['admitted', 'chat-home', 'chat-writing', 'unverifiable'])
      })
      .optional(),
    agentResumeUnavailable: z.literal(true).optional(),
    agentResumeRefused: z.enum(['chat-home', 'chat-writing', 'unverifiable']).optional(),
    refusedResume: z
      .object({
        agent: z.string().min(1),
        codexProviderId: z.string().refine(isCodexProviderId).optional(),
        providerSession: ResumeProviderSessionParam,
        expectedStatus: z
          .object({
            paneKey: z.string().min(1),
            receivedAt: z.number().finite(),
            stateStartedAt: z.number().finite()
          })
          .optional(),
        expectedSavedRecord: z
          .object({
            paneKey: z.string().min(1),
            capturedAt: z.number().finite(),
            updatedAt: z.number().finite()
          })
          .optional()
      })
      .optional(),
    launchConfig: sleepingAgentLaunchConfigBaseSchema.optional(),
    launchAgent: z.custom<TuiAgent>(isTuiAgent).optional(),
    codexProviderId: z.string().refine(isCodexProviderId).optional(),
    launchToken: z.string().min(1).optional(),
    resumeProviderSession: ResumeProviderSessionParam.optional()
  })
)

export function parseTerminalAttachmentLaunchResult(
  value: unknown
): TerminalAttachmentLaunchResult | undefined {
  const result = launchResultSchema.safeParse(value)
  return result.success ? result.data : undefined
}
