import { useSourceControlHostPreferences } from '@/lib/source-control/ai/source-control-host-preferences'
import {
  getRepoExecutionHostId,
  toRuntimeExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { getRuntimeGitRepoDiscoveryHostKey } from '@/runtime/source-control/git/runtime-git-client-context'

import { useMemo } from 'react'
import type { UseCreatePullRequestDialogFieldsOptions } from './create-pull-request-dialog-field-model'
import { resolveSourceControlAiForOperation } from '../../../../../../shared/source-control/ai/source-control-ai-operation-resolution'
import { THIRD_PARTY_CODEX } from '../../../../../../shared/agent-launch/catalog/agent-destination'
import type { ResolveSourceControlAiResult } from '../../../../../../shared/source-control/ai/source-control-ai-operation-resolution'

export function usePullRequestAiSettings({
  open,
  target,
  repo,
  settings
}: Pick<UseCreatePullRequestDialogFieldsOptions, 'open' | 'target' | 'repo' | 'settings'>) {
  const targetEnvironmentId = target?.kind === 'environment' ? target.environmentId : null
  const hostPreferences = useSourceControlHostPreferences(
    targetEnvironmentId
      ? toRuntimeExecutionHostId(targetEnvironmentId)
      : getRepoExecutionHostId(repo ?? {}),
    open
  )
  return useMemo(
    () =>
      settings
        ? resolveSourceControlAiForOperation({
            settings: { ...settings, ...hostPreferences },
            repo,
            discoveryHostKey: getRuntimeGitRepoDiscoveryHostKey(
              target ?? { kind: 'local' },
              repo,
              repo?.connectionId ?? null
            ),
            operation: 'pullRequest'
          })
        : null,
    [settings, repo, target, hostPreferences]
  )
}

export function pinnedPullRequestProvider(
  resolvedPullRequestAi: ResolveSourceControlAiResult | null
) {
  return resolvedPullRequestAi?.ok &&
    resolvedPullRequestAi.value.params.agentId === THIRD_PARTY_CODEX
    ? resolvedPullRequestAi.value.params
    : undefined
}
