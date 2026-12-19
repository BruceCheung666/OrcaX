import type { BranchPrefixSettings } from '../../../../shared/git/branches/branch-prefix'
import type { ManagedWorkspacePlan } from './workspace-plan'
import { linkNestedCompanion } from './link-nested-companion'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  TaskFolderMemberCheckout,
  TaskFolderRecord
} from '../../../../shared/project/task-folder/task-folder-types'
import type { WorkspaceFailure } from '../../../../shared/workspace/workspace'
import { provisionWorkspaceMember } from './workspace-member'
import { rollbackTaskFolderItems, type TaskFolderRollbackItem } from './task-folder-git'
import type {
  ProjectMultiMemberWorktreePlan,
  ResolvedWorktreeMember
} from './project-worktree-companion-members'
import { linkLooseFiles } from './link-loose-files'
import { assertRealTaskFolderRoot } from './task-folder-symlink'

function pathsOverlap(left: string, right: string): boolean {
  const a = left.toLowerCase()
  const b = right.toLowerCase()
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

export function resolvePlainFolderMemberRelativePath(
  anchorPath: string | undefined,
  member: ResolvedWorktreeMember,
  usedPaths: Set<string>
): string {
  const rel = anchorPath
    ? path.relative(path.resolve(anchorPath), path.resolve(member.sourcePath))
    : ''
  const isNestedInsideAnchor = Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel)
  let preferred = isNestedInsideAnchor
    ? rel.split(path.sep).filter(Boolean).join('/')
    : member.segment
  if (member.relativePath) {
    preferred = member.relativePath.replaceAll('\\', '/')
  }
  const overlapsAny = (candidate: string): boolean =>
    [...usedPaths].some((existing) => pathsOverlap(existing, candidate))
  // If a nested path overlaps an ancestor/descendant already claimed, fall back to a flat sibling segment.
  const base = overlapsAny(preferred) ? member.segment : preferred
  let candidate = base
  let suffix = 2
  while (overlapsAny(candidate) && suffix < 10_000) {
    candidate = `${base}-${suffix}`
    suffix += 1
  }
  if (overlapsAny(candidate)) {
    candidate = `member-${usedPaths.size + 1}-${crypto.randomUUID().slice(0, 8)}`
  }
  usedPaths.add(candidate)
  return candidate
}

/** Materialize the selected resources as peers. Only folder projects inherit loose files. */
export async function materializePlainFolderTaskFolder(args: {
  plan: ProjectMultiMemberWorktreePlan | ManagedWorkspacePlan
  workspaceId?: string
  prefixSettings?: BranchPrefixSettings
  taskRootPath: string
  branchName: string
  baseBranch?: string
  memberBaseBranches?: Record<string, string>
  refreshRemoteBase?: boolean
}): Promise<{
  taskFolderId: string
  staleBaseWarning?: string
  taskFolderRoot: string
  members: TaskFolderMemberCheckout[]
  workspaceBranch: string
  workspaceBranchPrefix?: BranchPrefixSettings
  failures?: WorkspaceFailure[]
  linkedRootEntries: string[]
}> {
  const { plan, taskRootPath, branchName, baseBranch, memberBaseBranches } = args
  const warnings: string[] = []
  const taskFolderId = args.workspaceId ?? crypto.randomUUID()
  const resources = 'resources' in plan ? plan.resources : plan.companions
  const folderRoot = 'resources' in plan ? plan.folderRoot : plan.anchor.sourcePath
  const members: TaskFolderMemberCheckout[] = []
  const extraRoots: string[] = []
  const rollbacks: TaskFolderRollbackItem[] = []
  const failures: WorkspaceFailure[] = []
  const usedRelativePaths = new Set<string>()
  await fs.mkdir(taskRootPath, { recursive: true })

  const root = await assertRealTaskFolderRoot(taskRootPath)
  if (!root) {
    throw new Error('Workspace directory is missing')
  }
  try {
    for (const companion of resources) {
      const relativePath = resolvePlainFolderMemberRelativePath(
        folderRoot,
        companion,
        usedRelativePaths
      )
      const baseRef = companion.baseRef ?? memberBaseBranches?.[companion.memberId]
      try {
        const { member, rollback } = await provisionWorkspaceMember({
          root,
          prefixSettings: args.prefixSettings,
          resource: { ...companion, baseRef },
          relativePath,
          branchName,
          baseBranch,
          refreshRemoteBase: args.refreshRemoteBase,
          onWarning: (warning) => warnings.push(warning)
        })
        rollbacks.push(rollback)
        members.push(member)
        if (member.kind === 'folder' || member.mode === 'existing') {
          extraRoots.push(member.sourcePath)
        }
      } catch (error) {
        if (!('allowPartial' in plan && plan.allowPartial)) {
          throw error
        }
        const message = error instanceof Error ? error.message : String(error)
        failures.push({
          resourceId: companion.memberId,
          mode: companion.mode,
          ...(companion.sparsePresetId ? { sparsePresetId: companion.sparsePresetId } : {}),
          message,
          ...(companion.kind === 'git' && companion.mode !== 'existing'
            ? {
                branch: companion.branch,
                baseRef: companion.mode === 'existing-branch' ? undefined : (baseRef ?? baseBranch)
              }
            : {})
        })
        warnings.push(`${companion.displayName}: ${message}`)
      }
    }
    if (failures.length && !members.length) {
      throw new Error(warnings.join(' '))
    }

    if (!folderRoot) {
      for (const parent of members) {
        if (parent.kind !== 'git' || parent.mode === 'existing') {
          continue
        }
        for (const child of members) {
          if (child !== parent && child.kind === 'git' && child.mode !== 'existing') {
            await linkNestedCompanion(
              parent.sourcePath,
              parent.checkoutPath,
              child.sourcePath,
              child.checkoutPath
            )
          }
        }
      }
    }
    const linkedRootEntries =
      folderRoot && (!('resources' in plan) || plan.inheritLooseFiles)
        ? await linkLooseFiles(folderRoot, taskRootPath, usedRelativePaths)
        : []

    const now = Date.now()
    const record: TaskFolderRecord = {
      id: taskFolderId,
      projectId: plan.projectId,
      taskRootPath,
      branchName,
      members,
      extraRoots,
      ...(linkedRootEntries.length > 0 ? { linkedRootEntries } : {}),
      createdAt: now,
      updatedAt: now
    }
    await fs.writeFile(
      path.join(taskRootPath, '.orca-task-folder.json'),
      `${JSON.stringify(record, null, 2)}\n`,
      { encoding: 'utf8', flag: 'wx' }
    )

    return {
      ...(warnings.length ? { staleBaseWarning: warnings.join(' ') } : {}),
      ...(failures.length ? { failures } : {}),
      taskFolderId,
      workspaceBranch: branchName,
      ...(args.prefixSettings ? { workspaceBranchPrefix: args.prefixSettings } : {}),
      taskFolderRoot: taskRootPath,
      members,
      linkedRootEntries
    }
  } catch (error) {
    await rollbackTaskFolderItems(rollbacks, taskRootPath)
    await fs.rmdir(taskRootPath).catch(() => undefined)
    throw error
  }
}
