import type { WorkspaceNaming, WorkspaceNamePreview, WorkspacePlan } from '../workspace'
import { isBranchNameValid } from '../../git/branch-switch-target'
import { escapeWindowsDeviceName } from '../../browser/downloads/browser-download-filename'
import { isUtf8ByteLengthWithinLimit } from '../../text/utf8-byte-limits'

export function isWorkspaceDirectoryName(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.trim() === value &&
    !value.endsWith('.') &&
    !/[\\/:*?"<>|\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value) &&
    !/^(?:\.git|\.orca-task-folder\.json|~)$/i.test(value) &&
    escapeWindowsDeviceName(value, 'win32') === value &&
    isUtf8ByteLengthWithinLimit(value, 255)
  )
}

export function isProjectDirectoryInput(value: string): boolean {
  if (isWorkspaceDirectoryName(value)) {
    return true
  }
  if (!/^(?:~\/|\/|[a-z]:[\\/]|\\\\)/i.test(value)) {
    return false
  }
  const parts = value.split(/[\\/]/)
  return (
    !parts.some((part) => part === '..' || part === '.' || /^\.git[ .]*$/i.test(part)) &&
    isWorkspaceDirectoryName(parts.at(-1) ?? '')
  )
}

export function editWorkspacePlan(
  current: WorkspacePlan | undefined,
  projectId: string,
  resources: WorkspacePlan['resources'],
  naming?: WorkspaceNaming
): WorkspacePlan | undefined {
  const next = { ...current, projectId, resources, ...naming }
  return next.resources || next.directory || next.branch ? next : undefined
}

export function validWorkspaceBranch(branch: string): boolean {
  return branch !== 'HEAD' && branch.length <= 256 && isBranchNameValid(branch)
}

export function workspaceNamingIssue(
  naming: WorkspacePlan | undefined,
  preview?: WorkspaceNamePreview
) {
  if (naming?.directory && !isWorkspaceDirectoryName(naming.directory)) {
    return 'directory'
  }
  if (preview?.taken) {
    return 'taken'
  }
  if (naming?.branch && !validWorkspaceBranch(naming.branch)) {
    return 'branch'
  }
  if (
    naming?.resources?.some(({ mode, branch }) =>
      branch ? !validWorkspaceBranch(branch) : mode === 'existing-branch'
    )
  ) {
    return 'member'
  }
  return null
}
