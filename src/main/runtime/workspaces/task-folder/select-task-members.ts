import type { ProjectMember } from '../../../../shared/project/project-types'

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
