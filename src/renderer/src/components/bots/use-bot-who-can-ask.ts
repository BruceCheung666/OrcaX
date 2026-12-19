import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { updateBot } from '@/lib/bot-catalog'
import {
  BOT_MAX_MEMBERS,
  botMemberSource,
  type Bot,
  type BotMember
} from '../../../../shared/bot-types'
import type { BotUpdateParams } from '../../../../shared/rpc-contract/bots-params'
import { readBotMembersFull } from '../../../../shared/bots/bot-member-capacity'
import { newBotMembers } from '../../../../shared/bots/bot-access-request'
import { useConfirmBotAccess } from './bot-access-confirm'
import { botErrorMessage } from './bot-presentation'
import type { BotWhoCanAskService } from './BotWhoCanAskList'
import { useBotHostLabel } from './use-bot-host-label'

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'failed'; message: string; retry: () => void }

export function useBotWhoCanAsk(bot: Bot, service: BotWhoCanAskService) {
  const t = useTranslate()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })
  const listed = service.listed(bot.members)
  const hostName = useBotHostLabel(bot.hostId)
  const onOwnAccount = bot.hostId === LOCAL_EXECUTION_HOST_ID
  const owner = onOwnAccount
    ? t('bots.whoCanAsk.you', 'You')
    : (service.ownerName ??
      t('bots.whoCanAsk.hostAccount', '{{host}}’s account', { host: hostName ?? '' }))

  const confirmAccess = useConfirmBotAccess()

  // An add past a limit saves nobody; say who and which limit.
  const fullMessage = (error: unknown): string | null => {
    const full = readBotMembersFull(error)
    if (!full) {
      return null
    }
    const values = { names: full.names.join(', '), count: full.limit }
    return full.scope === 'bot'
      ? t(
          'bots.whoCanAsk.fullBot',
          'Nobody was added: {{names}} would go past the {{count}} people a bot can have.',
          values
        )
      : t(
          'bots.whoCanAsk.fullWorkspace',
          'Nobody was added: {{names}} would go past the {{count}} people this workspace can have.',
          values
        )
  }

  // Who Keep only me took off, so Undo can ask to give them access again.
  const [keptOnlyMe, setKeptOnlyMe] = useState<BotMember[] | null>(null)

  // Only this list's change goes to the host, which applies it to the people it has now, so an edit
  // made elsewhere meanwhile is kept. A failed save offers Try again, without asking again.
  // Settles with whether the first attempt saved.
  const saveMembers = (
    updates: Pick<BotUpdateParams['updates'], 'addMembers' | 'removeMembers'>,
    failed: string,
    saved?: () => void
  ): Promise<boolean> => {
    const attempt = (): Promise<boolean> => {
      setSave({ kind: 'saving' })
      return updateBot(bot, updates).then(
        () => {
          setSave({ kind: 'idle' })
          saved?.()
          return true
        },
        (error: unknown) => {
          setSave({
            kind: 'failed',
            message: fullMessage(error) ?? failed,
            retry: () => void attempt()
          })
          return false
        }
      )
    }
    return attempt()
  }

  // The picker closes first, so the confirmation is the only thing on screen.
  /** Whether they were added: false when the confirmation is declined or the save fails. */
  const add = async (picked: BotMember[]): Promise<boolean> => {
    setPickerOpen(false)
    const confirmed = await confirmAccess({
      botName: bot.name,
      details: { bot, connector: service.kind, workspaceId: service.stamp.workspaceId },
      people: picked.map((member) => ({
        id: member.id,
        name: member.name || member.id,
        ...(member.kind === 'role' ? { role: true as const } : {}),
        ...(member.kind === 'group' ? { group: true as const } : {})
      })),
      connector: service.connector,
      workspace: service.workspace
    })
    if (!confirmed) {
      return false
    }
    return saveMembers(
      { addMembers: newBotMembers(bot.members, picked, service) },
      t('bots.whoCanAsk.addFailed', 'Couldn’t add {{names}}.', {
        names: picked.map((member) => member.name || member.id).join(', ')
      }),
      () => setKeptOnlyMe(null)
    )
  }

  // On the host, as a phone's Remove is, so a concurrent edit is kept.
  const remove = (gone: BotMember): void => {
    void updateBot(bot, {
      removeMember: {
        id: gone.id,
        source: botMemberSource(gone),
        ...(gone.workspaceId ? { workspaceId: gone.workspaceId } : {})
      }
    }).catch((error: unknown) => toast.error(botErrorMessage(error)))
  }
  // Keep only me: everyone this list shows, and nobody another connector lets ask.
  const keepOnlyMe = (): void => {
    const gone = listed
    void saveMembers(
      {
        removeMembers: gone.map((member) => ({
          id: member.id,
          source: botMemberSource(member),
          ...(member.workspaceId ? { workspaceId: member.workspaceId } : {})
        }))
      },
      t('bots.whoCanAsk.removeFailed', 'Couldn’t remove the people you added.'),
      () => setKeptOnlyMe(gone)
    )
  }

  const liveRoleNames = listed
    .filter((member) => member.kind === 'role' && service.roleMeta?.(member.id)?.deleted !== true)
    .map((member) => member.name || member.id)
  const groupNames = listed
    .filter((member) => member.kind === 'group')
    .map((member) => member.name || member.id)
  const scopeNote =
    liveRoleNames.length > 0
      ? t(
          'bots.discord.whoCanAsk.roleNote',
          'Anyone with {{roles}} in {{server}} can ask {{name}} and use its tools. Approvals still need {{owner}}.',
          {
            roles: liveRoleNames.join(', '),
            server: service.workspace || service.connector,
            name: bot.name,
            owner: onOwnAccount ? t('bots.discord.whoCanAsk.you', 'you') : owner
          }
        )
      : groupNames.length === 1
        ? t(
            'bots.lark.whoCanAsk.groupNoteOne',
            'Everyone in {{groups}} can ask by @mentioning {{name}} in that group. They can’t message it directly or approve actions.',
            { groups: groupNames[0], name: bot.name }
          )
        : groupNames.length > 1
          ? t(
              'bots.lark.whoCanAsk.groupNoteMany',
              'Everyone in {{groups}} can ask by @mentioning {{name}} in those groups. They can’t message it directly or approve actions.',
              { groups: groupNames.join(', '), name: bot.name }
            )
          : null

  const cap = Math.min(service.max, BOT_MAX_MEMBERS - bot.members.length + listed.length)
  return {
    owner,
    onOwnAccount,
    listed,
    scopeNote,
    pickerOpen,
    setPickerOpen,
    save,
    saving: save.kind === 'saving',
    cap,
    capped: listed.length >= cap,
    keptOnlyMe,
    add,
    remove,
    keepOnlyMe
  }
}
