import * as z from 'zod'
import { defineHostQuery } from '../../query/host-query'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

const memberStatus = z.object({
  rootPath: z.string(),
  displayName: z.string(),
  branch: z.string().nullable(),
  statusToken: z.string().optional(),
  error: z.string().optional(),
  changes: z.array(
    z.object({
      path: z.string(),
      untracked: z.boolean(),
      staged: z.boolean(),
      unstaged: z.boolean()
    })
  )
})

const readMembers = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'git.workspace-repositories',
    method: 'git.taskFolderStatus',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('member-status', z.object({ repositories: z.array(memberStatus) }))
  })
)

const readDiff = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'git.workspace-file-diff',
    method: 'git.taskFolderMemberDiff',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('member-diff', z.object({ diff: z.string() }))
  })
)

export const memberStatusQuery = defineHostQuery({
  family: 'git.taskFolderStatus',
  staleTime: 3_000,
  refetchOnWindowFocus: true,
  // A change can be signalled under any member's source repo or under the workspace host.
  signal: { events: ['gitStatusChanged', 'worktreesChanged'], floorMs: 3_000 },
  fetch: async (client, _target, { workspaceId }: { workspaceId: string }) =>
    readMembers.interpret(
      await readMembers.request(client, { worktree: `workspace:${workspaceId}` })
    ).repositories
})

export type DiffTarget = {
  memberRootPath: string
  filePath: string
  untracked: boolean
  statusToken: string
}
export const memberDiffQuery = defineHostQuery({
  family: 'git.taskFolderMemberDiff',
  staleTime: 0,
  gcTime: 0,
  fetch: async (
    client,
    _target,
    { workspaceId, memberRootPath, filePath, untracked }: DiffTarget & { workspaceId: string }
  ) =>
    readDiff.interpret(
      await readDiff.request(client, {
        worktree: `workspace:${workspaceId}`,
        memberRootPath,
        filePath,
        untracked
      })
    ).diff
})
