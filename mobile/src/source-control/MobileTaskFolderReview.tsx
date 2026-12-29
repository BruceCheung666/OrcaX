import { PickerModal } from '../components/sheets/PickerModal'
import {
  composeWorktreeId,
  getRepoIdFromWorktreeId,
  worktreeIdsEqual
} from '../../../src/shared/worktree/id'
import { defineHostQuery, useHostQuery } from '../query/host-query'
import { noteUserOpen, takeUserOpen, useUserOpenRead, userOpenKey } from '../query/user-open-intent'
import { normalizeRuntimePathForComparison } from '../../../src/shared/file-access/cross-platform-path'
import { useState } from 'react'
import { ActivityIndicator, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { GitBranch, FileText } from 'lucide-react-native'
import * as z from 'zod'
import { ListGroup, ListRow } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useWorkspaceRouteHandoff } from '../navigation/workspace-route-handoff'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import { useWorkspaceClient } from '../worktree/execution-hosts/use-workspace-client'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { spacing, type, typography } from '../theme/mobile-theme'
import {
  MobileSourceControlPanel,
  type MobileSourceControlPanelProps
} from './MobileSourceControlPanel'
import { MobileSourceControlHeader } from './panel/MobileSourceControlHeader'

const snapshot = z.object({
  repositories: z.array(
    z.object({
      rootPath: z.string(),
      displayName: z.string(),
      relativePath: z.string(),
      statusToken: z.string().optional(),
      branch: z.string().nullable(),
      error: z.string().optional(),
      changes: z.array(
        z.object({
          path: z.string(),
          oldPath: z.string().optional(),
          staged: z.boolean(),
          unstaged: z.boolean(),
          untracked: z.boolean(),
          unmerged: z.boolean().optional()
        })
      )
    })
  )
})
type Repo = z.infer<typeof snapshot>['repositories'][number]
type Change = Repo['changes'][number]

type Choice = { value: string; label: string; subtitle: string }
type TaskStatus = {
  repositories: Repo[]
  anchor: string | undefined
  choices: Choice[]
  root?: string
} | null
type Member = { kind: string; repoId?: string; checkoutPath: string }

// The cache entry's key is shared by the fetch and event router, even across observers.
const reviewMembers = new WeakMap<QueryKey, Member[]>()

const taskStatusRefreshKey = (worktreeId: string) => userOpenKey('task-folder-status', worktreeId)
// Per opened file: a tap that joins that file's in-flight read leaves no open behind for a later one.
const taskDiffOpenKey = (worktreeId: string, root = '', path = '') =>
  userOpenKey('task-folder-diff', worktreeId, JSON.stringify([root, path]))

const taskStatus = defineHostQuery<{ picked: string | null }, TaskStatus>({
  family: 'git.taskFolderStatus',
  staleTime: 3000,
  refetchOnWindowFocus: true,
  signal: {
    events: ['gitStatusChanged'],
    floorMs: 1000,
    matches: (event, target, key) => {
      const members = key && reviewMembers.get(key)
      if (event.type !== 'gitStatusChanged' || target.exec !== 'local' || !members) {
        return false
      }
      const names = (id: string) =>
        event.repoId === getRepoIdFromWorktreeId(id) &&
        (event.worktreeIds?.some((changed) => worktreeIdsEqual(changed, id)) ?? true)
      if (target.worktree && names(target.worktree)) {
        return true
      }
      return members.some(
        (member) =>
          member.kind === 'git' &&
          (member.repoId ? member.repoId === event.repoId : !!event.worktreeIds) &&
          names(composeWorktreeId(event.repoId, member.checkoutPath))
      )
    }
  },
  retry: false,
  gcTime: 0,
  fetch: async (client, target, { picked }, _previous, { queryKey }) => {
    const worktree = `id:${target.worktree}`
    // Only the user's Refresh or Retry may start a member's stopped WSL distro.
    const wake = takeUserOpen(taskStatusRefreshKey(target.worktree ?? ''))
    const info = await client.sendRequest('worktree.show', { worktree })
    if (!info.ok) {
      throw new Error(info.error.message)
    }
    const { worktree: row } = z
      .object({
        worktree: z.looseObject({
          taskFolderRoot: z.string().nullish(),
          workspaceId: z.string().nullish(),
          path: z.string(),
          taskFolderMembers: z
            .array(
              z.object({
                kind: z.string(),
                mode: z.string().optional(),
                displayName: z.string().optional(),
                relativePath: z.string().optional(),
                repoId: z.string().optional(),
                checkoutPath: z.string()
              })
            )
            .nullish()
        })
      })
      .parse(info.result)
    if (!row.taskFolderRoot && !row.workspaceId) {
      if (queryKey) {
        reviewMembers.delete(queryKey)
      }
      return null
    }
    const members =
      row.taskFolderMembers?.filter((entry) => entry.kind === 'git' && entry.mode !== 'shared') ??
      []
    const choices = members.map((member) => ({
      value: member.checkoutPath,
      label: member.displayName ?? member.relativePath ?? member.checkoutPath,
      subtitle: member.relativePath ?? member.checkoutPath
    }))
    const anchorMember = row.workspaceId
      ? undefined
      : members.find(
          (member) =>
            normalizeRuntimePathForComparison(member.checkoutPath) ===
            normalizeRuntimePathForComparison(row.path)
        )
    const member =
      members.find((entry) => entry.checkoutPath === picked) ?? anchorMember ?? members[0]
    if (queryKey) {
      reviewMembers.set(queryKey, member ? [member] : [])
    }
    if (!member) {
      return { repositories: [], anchor: undefined, choices }
    }
    const root = member.checkoutPath
    const reply = await client.sendRequest('git.taskFolderStatus', {
      worktree,
      memberRootPath: root,
      ...(wake ? { wakeWslDistro: true } : {})
    })
    if (!reply.ok) {
      throw new Error(reply.error.message)
    }
    // Older hosts can still return every checkout.
    const repositories = snapshot
      .parse(reply.result)
      .repositories.filter((repo) => repo.rootPath === root)
    const anchor = member === anchorMember ? root : undefined
    if (anchor && members.length === 1 && repositories.length === 1) {
      if (queryKey) {
        reviewMembers.delete(queryKey)
      }
      return null
    }
    return { repositories, anchor, choices, root }
  }
})

export function MobileTaskFolderReview(props: MobileSourceControlPanelProps) {
  const { hostId, worktreeId, embedded = false } = props
  const { client, state } = useWorkspaceClient(hostId)
  const exec = useWorkspaceExecutionHost()
  const router = useWorkspaceRouteHandoff()
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const [open, setOpen] = useState<{ root: string; path: string } | null>(null)
  const [anchorOpen, setAnchorOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const worktree = `id:${worktreeId}`
  const key = ['task-review', hostId, exec, worktreeId]
  const query = useHostQuery(
    taskStatus,
    { hostId, client: state === 'connected' ? client : null },
    { exec: exec ?? 'local', worktree: worktreeId },
    { picked }
  )
  const selected = query.data?.repositories.find((r) => r.rootPath === open?.root)
  const change = selected?.changes.find((c) => c.path === open?.path)
  const queryClient = useQueryClient()
  const diffKey = [...key, 'diff', open, selected?.statusToken ?? query.dataUpdatedAt]
  const diffOpenKey = taskDiffOpenKey(worktreeId, open?.root, open?.path)
  const diffEnabled = !!client && state === 'connected' && !!change
  const diff = useQuery({
    queryKey: diffKey,
    enabled: diffEnabled,
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      // Only the tap that opened the diff, or Refresh/Retry, may start a stopped WSL distro.
      const wake = takeUserOpen(diffOpenKey)
      if (!client || !selected || !change) {
        return ''
      }
      const reply = await client.sendRequest('git.taskFolderMemberDiff', {
        worktree,
        memberRootPath: selected.rootPath,
        filePath: change.path,
        ...(change.oldPath ? { oldPath: change.oldPath } : {}),
        untracked: change.untracked,
        ...(wake ? { wakeWslDistro: true } : {})
      })
      if (!reply.ok) {
        throw new Error(reply.error.message)
      }
      return z.object({ diff: z.string() }).parse(reply.result).diff
    }
  })
  useUserOpenRead(diffOpenKey, diffEnabled)
  if (
    query.data === null ||
    (query.data?.anchor &&
      (query.data.choices.length === 1 || (props.initialTab && props.initialTab !== 'changes')))
  ) {
    return <MobileSourceControlPanel {...props} />
  }
  const back = () => router.back()
  const reposLabel = t('taskReview.repos', 'Repos')
  if (anchorOpen && query.data?.anchor) {
    return (
      <MobileSourceControlPanel
        {...props}
        backInPlace={{
          label: reposLabel,
          onPress: () => {
            setAnchorOpen(false)
            void query.refetch()
          }
        }}
      />
    )
  }
  const rows = query.isError ? undefined : query.data?.repositories
  const refresh = () => {
    noteUserOpen(taskStatusRefreshKey(worktreeId))
    void query.refetch().then(({ data }) => {
      if (
        diff.isError &&
        selected?.statusToken &&
        data?.repositories.some(
          (repo) => repo.rootPath === selected.rootPath && repo.statusToken === selected.statusToken
        )
      ) {
        noteUserOpen(diffOpenKey)
        void queryClient.refetchQueries({ queryKey: diffKey, exact: true, type: 'active' })
        // A refetch that joined a read already out never ran the queryFn; end the open so a later read stays passive.
        takeUserOpen(diffOpenKey)
      }
    })
  }
  const choice = query.data?.choices.find((item) => item.value === query.data?.root)
  const label = (c: Change) =>
    c.unmerged
      ? t('taskReview.conflict', 'Conflict')
      : c.untracked
        ? t('taskReview.new', 'Untracked')
        : c.staged
          ? c.unstaged
            ? t('taskReview.both', 'Staged + unstaged')
            : t('taskReview.staged', 'Staged')
          : t('taskReview.modified', 'Unstaged')
  const renderChange = (r: Repo, c: Change) => {
    const active = r === selected && c === change
    return (
      <View key={c.path}>
        <ListRow
          title={c.path}
          subtitle={c.oldPath}
          leading={<FileText color={colors.textSecondary} size={18} />}
          value={label(c)}
          valueColor={
            c.unmerged ? colors.statusRed : c.staged ? colors.statusGreen : colors.statusAmberText
          }
          onPress={() => {
            if (!active) {
              noteUserOpen(taskDiffOpenKey(worktreeId, r.rootPath, c.path))
            }
            setOpen(active ? null : { root: r.rootPath, path: c.path })
          }}
          expanded={active}
        />
        {active && (
          <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
            {diff.isPending ? (
              <ActivityIndicator />
            ) : diff.error ? (
              <Text style={{ color: colors.statusRed }}>{diff.error.message}</Text>
            ) : diff.data ? (
              <Patch text={diff.data} />
            ) : (
              <Text style={{ color: colors.textSecondary }}>
                {t('taskReview.noDiff', 'No text preview available')}
              </Text>
            )}
          </View>
        )}
      </View>
    )
  }
  return (
    <SafeAreaView
      edges={embedded ? [] : ['top', 'bottom']}
      style={{ flex: 1, backgroundColor: colors.groupedPage }}
    >
      <MobileSourceControlHeader
        embedded={embedded}
        grouped
        worktreeLabel={props.name || reposLabel}
        ioBusy={false}
        refreshing={query.isFetching}
        onRefresh={refresh}
        onClose={props.onRequestClose ?? back}
        onBack={back}
        backInPlace={props.backInPlace}
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }}>
        {state !== 'connected' ? (
          <Text style={{ color: colors.textSecondary }}>
            {t('common.waitingForHost', 'Waiting for host…')}
          </Text>
        ) : query.error ? (
          <ListRow
            title={query.error.message}
            wrapTitle
            value={t('taskReview.retry', 'Retry')}
            onPress={refresh}
          />
        ) : query.isPending ? (
          <ActivityIndicator />
        ) : null}
        {choice && query.data && query.data.choices.length > 1 && (
          <ListGroup>
            <ListRow
              title={reposLabel}
              value={choice.label}
              navigates
              onPress={() => setChoosing(true)}
            />
            <PickerModal
              visible={choosing}
              title={reposLabel}
              selected={choice.value}
              options={query.data.choices}
              onClose={() => setChoosing(false)}
              onSelect={(value) => {
                setOpen(null)
                setPicked(value)
                setChoosing(false)
              }}
            />
          </ListGroup>
        )}
        {rows && !rows.length && (
          <Text style={{ ...type.sectionHeader, color: colors.textSecondary }}>
            {t('taskReview.unavailable', 'No checkouts available')}
          </Text>
        )}
        {rows?.map((r) => (
          <ListGroup key={r.rootPath}>
            <ListRow
              title={r.displayName}
              subtitle={r.branch ?? r.relativePath}
              leading={<GitBranch size={20} color={colors.textSecondary} />}
              value={
                r.error
                  ? undefined
                  : r.changes.length
                    ? String(r.changes.length)
                    : t('taskReview.clean', 'Clean')
              }
              navigates={r.rootPath === query.data?.anchor}
              onPress={r.rootPath === query.data?.anchor ? () => setAnchorOpen(true) : undefined}
            />
            {r.error ? <ListRow title={r.error} wrapTitle /> : null}
            {r.changes.map((c) => renderChange(r, c))}
          </ListGroup>
        ))}
      </ScrollView>
    </SafeAreaView>
  )
}

function Patch({ text }: { text: string }) {
  const colors = useMobileColors()
  return (
    <ScrollView horizontal>
      <Text
        selectable
        style={{
          color: colors.textPrimary,
          fontFamily: typography.monoFamily,
          fontSize: typography.metaSize
        }}
      >
        {Array.from(text.trimEnd().matchAll(/^.*$/gm), (match) => {
          const line = match[0]
          const color =
            line.startsWith('+++ ') ||
            line.startsWith('--- ') ||
            line.startsWith('diff ') ||
            line.startsWith('index ') ||
            line.startsWith('@@')
              ? colors.textSecondary
              : line.startsWith('+')
                ? colors.statusGreen
                : line.startsWith('-')
                  ? colors.statusRed
                  : colors.textPrimary
          return (
            <Text key={match.index} style={{ color }}>
              {line}
              {'\n'}
            </Text>
          )
        })}
      </Text>
    </ScrollView>
  )
}
