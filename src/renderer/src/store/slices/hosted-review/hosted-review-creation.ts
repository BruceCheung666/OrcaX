import type { AppState } from '../../types'
import type { HostedReviewSlice } from './hosted-review'
import type {
  CreateHostedReviewInput,
  CreateHostedReviewResult
} from '../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentCapabilityProof } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hostedReviewBaseNeedsExactRefSupport } from '../../../../../shared/source-control/hosted-review/hosted-review-refs'
import { hostedReviewCreateReplyBudget } from '../../../../../shared/source-control/hosted-review/hosted-review-create-timeout'
import {
  HOSTED_REVIEW_EXACT_BASE_RUNTIME_CAPABILITY,
  HOSTED_REVIEW_EXACT_BASE_UPDATE_REQUIRED_MESSAGE
} from '../../../../../shared/source-control/runtime/source-control-runtime-capabilities'
import { resolveHostedReviewRoute } from './hosted-review-cache-state'

async function callHostedReviewCreation<
  Method extends 'hostedReview.create' | 'hostedReview.createStacked'
>(
  target: RuntimeClientTarget,
  method: Method,
  params: CreateHostedReviewInput & { repo: string; worktree?: string },
  timeoutMs: number
): Promise<RpcResultByMethod[Method] | Extract<CreateHostedReviewResult, { ok: false }>> {
  const proof =
    target.kind === 'environment' && hostedReviewBaseNeedsExactRefSupport(params.base)
      ? await runtimeEnvironmentCapabilityProof(
          target.environmentId,
          HOSTED_REVIEW_EXACT_BASE_RUNTIME_CAPABILITY
        )
      : undefined
  if (proof && !proof.supported) {
    return {
      ok: false,
      code: 'validation',
      error: HOSTED_REVIEW_EXACT_BASE_UPDATE_REQUIRED_MESSAGE
    }
  }
  return callRuntimeRpc<RpcResultByMethod[Method]>(target, method, params, {
    timeoutMs,
    ...hostedReviewCreateReplyBudget(params.provider),
    expectedEnvironmentPairingRevision: proof?.pairingRevision,
    expectedEnvironmentRuntimeId: proof?.runtimeId
  })
}

function unknownReviewOwner(): Extract<CreateHostedReviewResult, { ok: false }> {
  return {
    ok: false,
    code: 'validation',
    error: translate(
      'auto.hooks.useGlobalFileDrop.ownerChanged',
      "Couldn't verify which host owns this workspace. Try again after it reconnects."
    )
  }
}

export function createHostedReviewCreation(
  get: () => AppState
): Pick<HostedReviewSlice, 'createHostedReview' | 'createStackedHostedReview'> {
  return {
    createHostedReview: async (repoPath, input) => {
      const route = resolveHostedReviewRoute(get().repos, repoPath, input)
      if (!route) {
        return unknownReviewOwner()
      }
      const { repo, target, rpc } = route
      const {
        repoId: inputRepoId,
        repoOwnerExecutionHostId: _ownerHostId,
        ...hostedReviewInput
      } = input
      if (rpc) {
        const { worktreePath: _worktreePath, ...runtimeInput } = hostedReviewInput
        return callHostedReviewCreation(
          target,
          'hostedReview.create',
          { ...runtimeInput, ...rpc },
          60_000
        )
      }
      return window.api.hostedReview.create({
        ...(input.repoOwnerExecutionHostId && {
          repoOwnerExecutionHostId: input.repoOwnerExecutionHostId
        }),
        repoPath,
        repoId: repo?.id ?? inputRepoId ?? undefined,
        connectionId: repo?.connectionId ?? null,
        ...hostedReviewInput
      })
    },

    createStackedHostedReview: async (repoPath, input) => {
      const route = resolveHostedReviewRoute(get().repos, repoPath, input)
      if (!route) {
        return unknownReviewOwner()
      }
      const { repo, target, rpc } = route
      const {
        repoId: inputRepoId,
        repoOwnerExecutionHostId: _ownerHostId,
        ...hostedReviewInput
      } = input
      if (rpc) {
        const { worktreePath: _worktreePath, ...runtimeInput } = hostedReviewInput
        return callHostedReviewCreation(
          target,
          'hostedReview.createStacked',
          { ...runtimeInput, ...rpc },
          90_000
        )
      }
      return window.api.hostedReview.createStacked({
        repoPath,
        repoId: repo?.id ?? inputRepoId ?? undefined,
        connectionId: repo?.connectionId ?? null,
        ...hostedReviewInput
      })
    }
  }
}
