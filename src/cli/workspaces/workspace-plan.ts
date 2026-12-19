import {
  WORKSPACE_MEMBER_EXISTING_BRANCH_RUNTIME_CAPABILITY,
  WORKSPACE_RESOURCES_RUNTIME_CAPABILITY
} from '../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import type { WorkspacePlan, WorkspaceResourceChoice } from '../../shared/workspace/workspace'
import { getPresentNonBlankRepeatedStringFlag } from '../arguments/flags'
import { RuntimeClientError } from '../runtime/connection/types'

export function readWorkspacePlan(flags: Map<string, string | boolean>): WorkspacePlan | undefined {
  const members = getPresentNonBlankRepeatedStringFlag(flags, 'member')
  const bases = getPresentNonBlankRepeatedStringFlag(flags, 'member-base')
  const existing = getPresentNonBlankRepeatedStringFlag(flags, 'existing-member')
  const checkouts = getPresentNonBlankRepeatedStringFlag(flags, 'checkout-member')
  const empty = flags.get('empty') === true
  if (!existing.length && !members.length && !bases.length && !checkouts.length) {
    return empty ? { resources: [] } : undefined
  }
  if (empty) {
    throw new RuntimeClientError('invalid_argument', 'Use --empty without resource options.')
  }
  const resources = new Map<string, WorkspaceResourceChoice>()
  for (const raw of existing) {
    const resourceId = raw.trim()
    if (resources.has(resourceId)) {
      throw new RuntimeClientError('invalid_argument', 'Specify each member once.')
    }
    resources.set(resourceId, { resourceId, mode: 'existing' })
  }
  for (const raw of checkouts) {
    const [id, ...parts] = raw.split('=')
    const resourceId = id.trim()
    const branch = parts.join('=').trim()
    if (!resourceId || !branch || resources.has(resourceId)) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Specify each --checkout-member <id>=<branch> once.'
      )
    }
    resources.set(resourceId, { resourceId, mode: 'existing-branch', branch })
  }
  for (const raw of members) {
    const [id, ...parts] = raw.split('=')
    const resourceId = id.trim()
    const branch = parts.join('=').trim()
    if (!resourceId || (parts.length && !branch) || resources.has(resourceId)) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Specify each --member <id>[=<branch>] once.'
      )
    }
    resources.set(resourceId, { resourceId, ...(branch ? { branch } : {}) })
  }
  for (const raw of bases) {
    const [id, ...parts] = raw.split('=')
    const resource = resources.get(id.trim())
    const baseRef = parts.join('=').trim()
    if (!resource || resource.mode || resource.baseRef || !baseRef) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Specify --member-base <id>=<ref> once per --member that creates a new branch.'
      )
    }
    resource.baseRef = baseRef
  }
  return { resources: [...resources.values()] }
}

export function requireWorkspaceResources(
  capabilities: readonly string[] | null | undefined,
  flags: ReadonlyMap<string, string | boolean>
): void {
  if (
    !capabilities?.includes(WORKSPACE_RESOURCES_RUNTIME_CAPABILITY) ||
    (flags.has('checkout-member') &&
      !capabilities.includes(WORKSPACE_MEMBER_EXISTING_BRANCH_RUNTIME_CAPABILITY))
  ) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'Update OrcaX on the workspace host to select project resources.',
      { effectsApplied: false, requestSent: false }
    )
  }
}
