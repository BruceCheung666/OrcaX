import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { AGENT_STATUS_STATES } from '../agent-status/contracts/agent-status-types'
import {
  AGENT_READ_MAX_LIMIT,
  AGENT_WAIT_MAX_MS
} from '../agent-conversations/agent-conversation-contracts'
import { isOrchestrationRetryRequestId } from '../orchestration/orchestration-retry-request-id'
import { AGENT_LAUNCH_SURFACES } from '../agent-launch/contracts/agent-launch-surface'
import { parseAgentSessionOperationTimestamp } from '../agent-session/lifecycle/operations/agent-session-host-authority'
import { requiredString } from './rpc-param-primitives'

// Not strict: a newer CLI's filters must not break an older host's list.
export const AgentListParams = lazyZodSchema(() =>
  z.object({
    worktreeId: z.string().min(1).optional(),
    state: z.enum(AGENT_STATUS_STATES).optional()
  })
)

export const AgentShowParams = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing agent ID')
  })
)

export const AgentReadParams = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing agent ID'),
    limit: z.number().int().positive().max(AGENT_READ_MAX_LIMIT).optional()
  })
)

export const AgentForkParams = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().trim().min(1),
    operationId: z.string().refine((id) => parseAgentSessionOperationTimestamp(id) !== null),
    throughItemId: z.string().trim().min(1).optional(),
    prompt: z
      .string()
      .refine((text) => text.trim().length > 0)
      .optional(),
    surface: z.enum(AGENT_LAUNCH_SURFACES).optional()
  })
)

export type AgentForkRequest = z.infer<typeof AgentForkParams>

export const AgentSendParams = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing agent ID'),
    text: requiredString('Missing message text'),
    /** Steer the running turn instead of queueing behind it. */
    now: z.boolean().optional()
  })
)

export const AgentWaitParams = lazyZodSchema(() =>
  z.object({
    requestId: z
      .string()
      .refine(
        isOrchestrationRetryRequestId,
        'The receipt is the request ID `orcax agent send` printed'
      ),
    timeoutMs: z.number().int().positive().max(AGENT_WAIT_MAX_MS).optional()
  })
)
