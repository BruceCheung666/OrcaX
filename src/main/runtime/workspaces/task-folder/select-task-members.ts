import type { ProjectMember } from '../../../../shared/project/project-types'
import { memberWorktreePath } from '../../../../shared/workspace/member-worktree-path'
import type { WorkspaceResourceChoice } from '../../../../shared/workspace/workspace'
import { normalizeSparsePresetDirectories } from '../../../ipc/repos/sparse-preset-validation'

export function memberWorktreeFiles(member: ProjectMember, choice?: WorkspaceResourceChoice) {
  const { sparsePresetId, mode } = choice ?? {}
  if (member.kind !== 'git' || mode === 'existing' || mode === 'shared') {
    if (sparsePresetId !== undefined) {
      throw new Error('Sparse checkout requires a new Git worktree.')
    }
    return {}
  }
  const paths = member.worktreeSharedPaths?.length
    ? { worktreeSharedPaths: member.worktreeSharedPaths }
    : {}
  if (sparsePresetId === undefined) {
    return paths
  }
  const preset = member.sparsePresets?.find((entry) => entry.id === sparsePresetId)
  if (!preset || preset.directories.some((dir) => memberWorktreePath(dir) !== dir)) {
    throw new Error(`Choose an available sparse checkout preset for ${member.displayName}.`)
  }
  return {
    ...paths,
    sparsePresetId,
    sparseDirectories: normalizeSparsePresetDirectories(preset.directories)
  }
}

export function selectTaskMembers(
  members: readonly ProjectMember[],
  selectedIds?: readonly string[]
): readonly ProjectMember[] {
  if (selectedIds === undefined) {
    return members
  }
  if (!Array.isArray(selectedIds) || selectedIds.length === 0) {
    throw new Error('Select at least one repository for this workspace.')
  }
  const selected = new Set(selectedIds)
  const known = members.filter((member) => member.kind === 'git' && selected.has(member.id))
  if (known.length !== selected.size || selected.size !== selectedIds.length) {
    throw new Error(
      'The repository selection changed. Reopen the workspace dialog and choose repositories again.'
    )
  }
  return members.filter((member) => member.kind !== 'git' || selected.has(member.id))
}
