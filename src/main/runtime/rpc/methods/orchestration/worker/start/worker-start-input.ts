import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import type { z } from 'zod'
import type { WorkerStartParams } from '../../../../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'

export type WorkerStartInput = z.infer<typeof WorkerStartParams> & {
  /** Set internally when `model`/`effort` were defaulted from `--retry-of` or a follow-up, never supplied by callers. */
  inheritedLaunchPreferences?: boolean
  /** Set internally when `worktree` was defaulted from `--retry-of`, never supplied by callers. */
  inheritedWorktree?: boolean
  /** A retry or a follow-up stays bound even after the profile is renamed. */
  inheritedCodexProfileId?: string
  /** A paired server holds the ID. Never reroute its retry through a legacy start. */
  requiresRemoteCodexProfile?: true
}

export function legacyWorkerParams(params: WorkerStartInput): WorkerStartInput {
  if (params.codexProfile || params.inheritedCodexProfileId || params.requiresRemoteCodexProfile) {
    throw new OrchestrationError(
      'capability_unsupported',
      'This server cannot select Codex profiles.',
      { effectsApplied: false }
    )
  }
  return params
}
