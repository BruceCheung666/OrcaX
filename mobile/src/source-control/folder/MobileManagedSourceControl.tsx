import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ListGroup, ListRow, SectionHeader } from '../../components/list/ListGroup'
import { MobileLoadErrorState, MobileStateView } from '../../components/feedback/MobileStateView'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useWorkspaceExecutionHost } from '../../navigation/workspace-execution-host'
import { useHostQuery } from '../../query/host-query'
import { spacing } from '../../theme/mobile-theme'
import { useThemedStyles } from '../../theme/themed-styles'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { MobileSourceControlHeader } from '../panel/MobileSourceControlHeader'
import { stylesSheet } from '../mobile-source-control-styles'
import { memberStatusQuery, memberDiffQuery, type DiffTarget } from './managed-workspace-queries'

type Scope = { hostId: string; client: RpcClient | null; workspaceId: string; worktreeId: string }

function MemberDiff({ scope, file }: { scope: Scope; file: DiffTarget }) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const exec = useWorkspaceExecutionHost() ?? 'local'
  const diff = useHostQuery(
    memberDiffQuery,
    scope,
    { exec, worktree: scope.worktreeId },
    { workspaceId: scope.workspaceId, ...file }
  )
  if (diff.error) {
    return <Text style={styles.feedbackError}>{diff.error.message}</Text>
  }
  if (diff.data === undefined) {
    return (
      <Text style={styles.feedbackText}>
        {t('sourceControl.panel.loading', 'Loading changes…')}
      </Text>
    )
  }
  return (
    <ScrollView horizontal>
      <Text selectable style={styles.diffLineText}>
        {diff.data || t('sourceControl.content.noChanges', 'No changes')}
      </Text>
    </ScrollView>
  )
}

export function MobileManagedSourceControl(
  props: Scope & {
    name: string
    embedded: boolean
    onClose: () => void
    onBack: () => void
    bottomInset: number
  }
) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const exec = useWorkspaceExecutionHost() ?? 'local'
  const [open, setOpen] = useState<DiffTarget | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const status = useHostQuery(
    memberStatusQuery,
    props,
    { exec, worktree: props.worktreeId },
    { workspaceId: props.workspaceId }
  )
  function refresh() {
    setOpen(null)
    void status.refetch()
  }
  const header = (
    <MobileSourceControlHeader
      embedded={props.embedded}
      worktreeLabel={props.name}
      ioBusy={false}
      refreshing={status.isRefetching}
      onBack={props.onBack}
      onClose={props.onClose}
      onRefresh={refresh}
    />
  )
  const noChanges = t('sourceControl.content.noChanges', 'No changes')
  return (
    <View style={styles.container}>
      {props.embedded ? header : <SafeAreaView edges={['top']}>{header}</SafeAreaView>}
      {status.error ? (
        <MobileLoadErrorState error={status.error.message} onRetry={refresh} />
      ) : !status.data ? (
        <MobileStateView loading title={t('sourceControl.panel.loading', 'Loading changes…')} />
      ) : !status.data.length ? (
        <MobileStateView title={noChanges} />
      ) : (
        <ScrollView
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: props.bottomInset + spacing.lg
          }}
        >
          {status.data.map((repo) => {
            const expanded = !collapsed.has(repo.rootPath)
            return (
              <View key={repo.rootPath}>
                <SectionHeader
                  title={repo.displayName}
                  count={repo.changes.length}
                  expanded={expanded}
                  onToggle={() => {
                    const next = new Set(collapsed)
                    if (!next.delete(repo.rootPath)) {
                      next.add(repo.rootPath)
                    }
                    setCollapsed(next)
                  }}
                />
                {expanded && (
                  <ListGroup>
                    <ListRow
                      title={repo.branch || t('sourceControl.screenState.noBranch', 'No branch')}
                      subtitle={repo.error ?? (!repo.changes.length ? noChanges : undefined)}
                    />
                    {repo.changes.map((file) => {
                      const shown =
                        open?.memberRootPath === repo.rootPath &&
                        open.filePath === file.path &&
                        open.statusToken === repo.statusToken
                      const labels = [
                        file.staged && t('sourceControl.gitStatus.staged', 'Staged'),
                        (file.unstaged || file.untracked) &&
                          t('sourceControl.gitStatus.uncommitted', 'Uncommitted')
                      ]
                      return (
                        <ListRow
                          key={file.path}
                          title={file.path}
                          titleEllipsis="middle"
                          subtitle={labels.filter(Boolean).join(' · ')}
                          expanded={shown}
                          disabled={!repo.statusToken}
                          onPress={() =>
                            setOpen(
                              shown
                                ? null
                                : {
                                    memberRootPath: repo.rootPath,
                                    filePath: file.path,
                                    statusToken: repo.statusToken ?? '',
                                    untracked: file.untracked
                                  }
                            )
                          }
                          detail={shown && open ? <MemberDiff scope={props} file={open} /> : null}
                        />
                      )
                    })}
                  </ListGroup>
                )}
              </View>
            )
          })}
        </ScrollView>
      )}
    </View>
  )
}
