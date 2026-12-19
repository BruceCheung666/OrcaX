import type { AgentPickerEntry } from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import { agentPickerModels } from '../../../../../shared/agent-launch/picker/agent-launch-picker-catalog'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { codexProfileModels } from '../../../../../shared/agent-accounts/codex/codex-profiles'
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { listAgentMenuRows } from '../../../../../shared/agent-launch/picker/agent-launch-picker-listing'
import type { NewTabAgentMenuRow } from '../../../../../shared/agent-launch/picker/agent-launch-picker-rows'
import { otherSurfaceRow, rowId, rowLabel, rowTitle } from './agent-menu-row-presentation'
import { terminalPendingReason, type NewTabAgentMenuModel } from './new-tab-agent-menu-model'
import { TabAgentSurfaceChoiceRow } from './TabAgentSurfaceChoiceRow'

type ProfileRow = NewTabAgentMenuRow & {
  codexProfile: NonNullable<NewTabAgentMenuRow['codexProfile']>
}

export function codexProfileMenuRows(model?: NewTabAgentMenuModel, query = ''): ProfileRow[] {
  if (model?.state !== 'settled' || !model.codexProfiles?.length) {
    return []
  }
  const codex = listAgentMenuRows(model.rows).find(
    (row) =>
      row.agent === 'codex' &&
      row.kind !== 'chat-unavailable' &&
      !(row.kind === 'chat' && row.setup)
  )
  if (!codex) {
    return []
  }
  const tokens = query.trim().toLowerCase().split(/\s+/)
  return model.codexProfiles.flatMap((profile) => {
    const { id, name } = profile
    const models = codexProfileModels(profile)
    const match = models.find((entry) => {
      const label = ['codex', name, entry].join(' ').toLowerCase()
      return tokens.every((token) => label.includes(token))
    })
    return match ? [{ ...codex, codexProfile: { id, name, model: match, models } }] : []
  })
}

export function CodexProfileMenuRows({
  model,
  rows,
  disabled = false,
  runLaunch
}: {
  model: NewTabAgentMenuModel
  rows: NewTabAgentMenuRow[]
  disabled?: boolean
  runLaunch: (row: NewTabAgentMenuRow) => boolean | void | Promise<boolean>
}): React.JSX.Element | null {
  const t = useTranslate()
  if (model.state !== 'settled' || !rows.length) {
    return null
  }
  function launchRow(row: NewTabAgentMenuRow, label: string, content: React.ReactNode) {
    if (model.state !== 'settled') {
      return null
    }
    const other = otherSurfaceRow(row, model.detection.detectedIds)
    return other ? (
      <TabAgentSurfaceChoiceRow
        row={row}
        other={other}
        label={label}
        disabled={disabled}
        terminalPending={model.terminalPending}
        runLaunch={runLaunch}
      >
        {content}
      </TabAgentSurfaceChoiceRow>
    ) : (
      <DropdownMenuItem
        variant="launch"
        title={rowTitle(row, label, t)}
        disabled={disabled || !!terminalPendingReason(model.terminalPending, row)}
        onSelect={(event) => {
          if (runLaunch(row) === false) {
            event.preventDefault()
          }
        }}
      >
        {content}
      </DropdownMenuItem>
    )
  }
  return (
    <>
      {rows.map((row) => {
        const profile = row.codexProfile
        if (!profile) {
          return null
        }
        const label = rowLabel(row, t)
        const models = profile.models ?? []
        const choose = t('settings.agents.codexProfiles.choose', 'Choose a model for {{name}}', {
          name: profile.name
        })
        return (
          <div
            key={rowId(row)}
            className="flex items-stretch [&>[role=menuitem]:first-child]:min-w-0 [&>[role=menuitem]:first-child]:flex-1"
          >
            {launchRow(
              row,
              label,
              <>
                <AgentIcon agent="codex" size={14} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{label}</span>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {profile.model}
                  </span>
                </span>
              </>
            )}
            {models.length > 1 ? (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger
                  variant="icon-row"
                  aria-label={choose}
                  title={choose}
                  disabled={disabled}
                />
                <DropdownMenuSubContent variant="picker" scrollable className="max-w-xs">
                  <DropdownMenuLabel>
                    <span className="block truncate">{label}</span>
                  </DropdownMenuLabel>
                  {models.map((modelId) => (
                    <div key={modelId}>
                      {launchRow(
                        { ...row, codexProfile: { ...profile, model: modelId } },
                        [label, modelId].join(' · '),
                        <span className="min-w-0 flex-1 truncate">{modelId}</span>
                      )}
                    </div>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : null}
          </div>
        )
      })}
    </>
  )
}

export function codexProfileEntry(entry: AgentPickerEntry, row: ProfileRow): AgentPickerEntry {
  const profile = row.codexProfile
  const known = new Map(agentPickerModels(entry, 'chat').map((model) => [model.id, model]))
  return {
    ...entry,
    label: rowLabel(row),
    rows: entry.rows.map((item) => ({ ...item, codexProfile: profile })),
    terminal: { model: profile.model },
    structured: { model: profile.model },
    arguments: null,
    defaultsPending: false,
    structuredDefaultsPending: false,
    structuredDefaultsUnread: false,
    catalogRead: 'settled',
    coherentCatalog: true,
    catalog: {
      origin: 'probe',
      fetchedAt: entry.catalog.origin === 'unknown' ? 0 : entry.catalog.fetchedAt,
      listingNamesConfiguredModel: true,
      models: codexProfileModels(profile).map((id) => ({
        ...(known.get(id) ?? { id, label: id, efforts: [] }),
        isDefault: id === profile.model
      }))
    }
  }
}
