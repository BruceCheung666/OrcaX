import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { WorktreeSet } from '../workspaces/worktree-params'
import { WorktreeSelector } from './git-core-params'

// Member paths are only matched against the host's own Task Folder metadata, never run as given.
export const GitTaskFolderMember = lazyZodSchema(() =>
  WorktreeSelector.extend({
    expectedStatus: z.string().optional(),
    memberRootPath: z.string().min(1, 'Missing member repository path')
  })
)

export const GitTaskFolderCommitMember = lazyZodSchema(() =>
  GitTaskFolderMember.extend({
    message: z.string().min(1, 'Missing commit message'),
    selectedPaths: z.array(z.string().min(1)).optional(),
    stageAllIfIndexEmpty: z.boolean().optional()
  })
)

export const GitTaskFolderMemberDiff = lazyZodSchema(() =>
  GitTaskFolderMember.extend({
    filePath: z.string().min(1, 'Missing file path'),
    oldPath: z.string().min(1).optional(),
    untracked: z.boolean().optional()
  })
)

export const GitSetMemberReview = lazyZodSchema(() => {
  const fields = WorktreeSet.shape
  return WorktreeSelector.extend({
    expectedBranch: z.string(),
    updates: z.object({
      baseRef: z.string().trim().min(1).nullable().optional(),
      diffComments: fields.diffComments,
      diffCommentsBase: fields.diffCommentsBase,
      deliveredDiffCommentSnapshots: fields.deliveredDiffCommentSnapshots,
      linkedPR: fields.linkedPR,
      linkedGitLabMR: fields.linkedGitLabMR,
      linkedBitbucketPR: fields.linkedBitbucketPR,
      linkedAzureDevOpsPR: fields.linkedAzureDevOpsPR,
      linkedGiteaPR: fields.linkedGiteaPR,
      linkedCodeCommitPR: fields.linkedCodeCommitPR,
      suppressedGitHubPR: fields.suppressedGitHubPR,
      pushTarget: fields.pushTarget
    })
  })
})

export type GitSetMemberReviewRequest = z.infer<typeof GitSetMemberReview>
