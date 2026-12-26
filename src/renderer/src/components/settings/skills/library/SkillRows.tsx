import { useState } from 'react'
import { BookOpen, ChevronDown, Loader2, LockKeyhole, RefreshCw } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { cn } from '@/lib/class-names'
import { SettingsGroup, SettingsGroupScrollRows } from '../../section-layout/SettingsGroup'
import { sourceKindLabel } from '@/components/skills/presentation/skill-display-labels'
import { THIRD_PARTY_CODEX } from '../../../../../../shared/agent-launch/catalog/agent-destination'
import { NATIVE_CHAT_AGENTS } from '../../../../../../shared/agent-launch/permissions/agent-chat-permission-support'
import { isNativeChatSkillForAgent } from '../../../../../../shared/native-chat/input/commands/native-chat-skill-visibility'
import type {
  LibraryEntry,
  LibraryView
} from '../../../../../../shared/skills/library/skill-library'
import type { DiscoveredSkill } from '../../../../../../shared/skills/discovery/skills'
import { changeSkill } from './use-skill-library'
import { NoSkillMatches, skillNameMatcher } from './SkillSearch'

export function LibraryStatus({ error, onRetry }: { error?: string; onRetry: () => void }) {
  const t = useTranslate()
  return (
    <div
      data-settings-row=""
      className="flex items-center gap-2 py-3 text-xs text-muted-foreground"
    >
      {error ? (
        <>
          <p role="alert" className="min-w-0 flex-1 text-destructive wrap-anywhere">
            {error}
          </p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw />
            {t('skillLibrary.retry', 'Retry')}
          </Button>
        </>
      ) : (
        <>
          <Loader2 className="size-3.5 animate-spin" />
          {t('skillLibrary.loading', 'Loading skills…')}
        </>
      )}
    </div>
  )
}

function SkillRow({
  name,
  line,
  description,
  path,
  children,
  actions,
  automatic = false
}: {
  name: string
  line: string
  description: string | null
  path: string
  children?: React.ReactNode
  actions?: React.ReactNode
  automatic?: boolean
}) {
  const [open, setOpen] = useState(false)
  const Icon = automatic ? LockKeyhole : BookOpen
  return (
    <div data-settings-row="">
      <div className="flex min-h-[42px] items-center gap-3 py-1.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm leading-5 font-medium" title={name}>
              {name}
            </span>
            <span className="block truncate text-xs leading-4 text-muted-foreground" title={line}>
              {line}
            </span>
          </span>
          <ChevronDown
            className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-180')}
          />
        </button>
        {actions}
      </div>
      {open && (
        <div className="space-y-1.5 pb-3 pl-7 text-xs text-muted-foreground wrap-anywhere">
          {description && <p className="whitespace-pre-wrap text-foreground">{description}</p>}
          <p className="select-text font-mono">{path}</p>
          {children}
        </div>
      )}
    </div>
  )
}

function AutomaticRow({
  view,
  skill,
  providerLabel,
  workspace
}: {
  view: LibraryView
  skill: DiscoveredSkill
  providerLabel?: string
  workspace: boolean
}) {
  const t = useTranslate()
  const agents = providerLabel
    ? []
    : NATIVE_CHAT_AGENTS.filter((agent) =>
        isNativeChatSkillForAgent(agent, skill, view.automatic)
      ).map(getAgentLabel)
  const owner =
    skill.sourceKind === 'repo'
      ? !workspace || view.projectRoots.includes(skill.rootPath)
        ? t('skillLibrary.project', 'Project')
        : t('skillLibrary.workspace', 'Workspace')
      : skill.sourceKind === 'home'
        ? t('skillLibrary.global', 'Global')
        : sourceKindLabel(skill.sourceKind, t)
  const line = [owner, skill.pluginName, providerLabel || agents.join(', ') || skill.sourceLabel]
    .filter(Boolean)
    .join(' · ')
  return (
    <SkillRow
      automatic
      name={skill.name}
      description={skill.description}
      line={line}
      path={skill.skillFilePath}
      actions={
        <span className="shrink-0 text-xs text-muted-foreground">
          {t('skillLibrary.readOnly', 'Read-only')}
        </span>
      }
    >
      {providerLabel ? (
        <p>{t('skillLibrary.providerHelp', 'Only available when using this Codex provider.')}</p>
      ) : (
        agents.length > 0 && <p>{agents.join(', ')}</p>
      )}
    </SkillRow>
  )
}

type LibraryRowsProps = {
  view: LibraryView
  selected?: string[]
  onSelection?: (ids: string[]) => void
  busy: boolean
  actions?: (entry: LibraryEntry) => React.ReactNode
}

export function SkillLists({
  query,
  workspace = false,
  libraryTitle,
  libraryDescription,
  libraryAction,
  ...library
}: LibraryRowsProps & {
  query: string
  workspace?: boolean
  libraryTitle: string
  libraryDescription?: string
  libraryAction?: React.ReactNode
}) {
  const t = useTranslate()
  const { view } = library
  const matches = skillNameMatcher(query)
  const filtering = !!query.trim()
  const entries = view.entries.filter((entry) => matches(entry.name))
  const title = t('skillLibrary.automatic', 'Automatically available')
  const providers = new Map(
    view.automatic.sources
      .filter((source) => source.owner === THIRD_PARTY_CODEX)
      .map((source) => [source.path, source.label])
  )
  const rows = view.automatic.skills
    .filter((skill) => skill.installed)
    .flatMap((skill) => {
      const names = (skill.rootPaths ?? [skill.rootPath])
        .map((path) => providers.get(path))
        .filter((name) => name !== undefined)
      if (!matches(skill.name) && !names.some(matches)) {
        return []
      }
      const providerLabel = names.length
        ? t('skillLibrary.codexProvider', 'Codex provider · {{name}}', { name: names.join(', ') })
        : undefined
      return [{ skill, providerLabel }]
    })
    .sort(
      (a, b) => Number(a.skill.sourceKind === 'bundled') - Number(b.skill.sourceKind === 'bundled')
    )
  if (filtering && !entries.length && !rows.length) {
    return <NoSkillMatches />
  }
  return (
    <>
      {(!filtering || entries.length > 0) && (
        <SettingsGroup
          wrapAction
          title={libraryTitle}
          description={libraryDescription}
          action={libraryAction}
        >
          <LibraryRows {...library} entries={entries} />
        </SettingsGroup>
      )}
      {(!filtering || rows.length > 0) && (
        <SettingsGroup
          title={title}
          description={t(
            'skillLibrary.autoHelp',
            'Managed by the original source. Each agent reads its own skill folders.'
          )}
        >
          <SettingsGroupScrollRows rowCount={rows.length} label={title}>
            {rows.map(({ skill, providerLabel }) => (
              <AutomaticRow
                key={skill.skillFilePath}
                view={view}
                skill={skill}
                providerLabel={providerLabel}
                workspace={workspace}
              />
            ))}
            {!rows.length && (
              <p data-settings-row="" className="py-3 text-xs text-muted-foreground">
                {t('skillLibrary.noAuto', 'No automatic skills found.')}
              </p>
            )}
          </SettingsGroupScrollRows>
        </SettingsGroup>
      )}
    </>
  )
}

function LibraryRows({
  view,
  entries,
  selected,
  onSelection,
  busy,
  actions
}: LibraryRowsProps & { entries: LibraryEntry[] }) {
  const t = useTranslate()
  const nativeNames = new Set(
    view.automatic.skills
      .filter((skill) => skill.installed)
      .map((skill) => skill.name.toLowerCase())
  )
  return (
    <SettingsGroupScrollRows
      rowCount={entries.length}
      label={t('skillLibrary.title', 'OrcaX skill library')}
    >
      {entries.map((entry) => {
        const conflict = nativeNames.has(entry.name)
        const line = conflict
          ? t('skillLibrary.conflict', 'Agents with a skill of this name keep their own version.')
          : entry.description
        return (
          <SkillRow
            key={entry.id}
            name={entry.name}
            description={entry.description}
            line={line}
            path={[entry.source.location, entry.relativePath].filter(Boolean).join('/')}
            actions={
              onSelection && selected ? (
                <Switch
                  aria-label={entry.name}
                  checked={selected.includes(entry.id)}
                  disabled={busy}
                  onCheckedChange={(checked) =>
                    onSelection(changeSkill(selected, entry.id, checked))
                  }
                />
              ) : (
                actions?.(entry)
              )
            }
          >
            {entry.commit && <p className="select-text font-mono">{entry.commit}</p>}
            <p>
              {t(
                'skillLibrary.agents',
                'For compatible versions of Codex, Claude Code, Pi, OpenCode, Grok, OMP, Copilot and Auggie in native chat.'
              )}
            </p>
            {conflict && <p>{line}</p>}
          </SkillRow>
        )
      })}
      {!entries.length && (
        <p data-settings-row="" className="py-3 text-xs text-muted-foreground">
          {onSelection
            ? t('skillLibrary.empty', 'Import skills in Settings → Skills & MCP on this host.')
            : t(
                'skillLibrary.emptyGlobal',
                'Import a folder containing SKILL.md or a Git repository to get started.'
              )}
        </p>
      )}
    </SettingsGroupScrollRows>
  )
}
