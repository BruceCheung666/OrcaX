export const GIT_INDEX_HUNKS_CAPABILITY = 'git.index-hunks.v1' as const

export type GitIndexHunkFile = {
  filePath: string
  area: 'staged' | 'unstaged'
}

export type GitIndexHunkReview = {
  fingerprint: string
  hunks: string[]
}

export type GitIndexHunkSelection = GitIndexHunkFile & {
  fingerprint: string
  index: number
}
