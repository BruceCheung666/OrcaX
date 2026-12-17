export const APP_DISPLAY_NAME = 'OrcaX'
export const APP_CLI_NAME = 'orcax'
export const APP_BUNDLE_ID = 'pub.cld.orcax'

export type AppIdentity = {
  name: string
  isDev: boolean
  devLabel: string | null
  devBranch: string | null
  devWorktreeName: string | null
  devRepoRoot: string | null
  dockBadgeLabel: string | null
}
