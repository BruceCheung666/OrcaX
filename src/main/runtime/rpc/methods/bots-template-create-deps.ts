import { botsRootFolder, localBotHomeFilesystem } from '../../../bots/bot-home'
import type { BotTemplateCreateDeps } from '../../../bots/bot-template-create'
import type { OrcaRuntimeService } from '../../orca-runtime'

export function botTemplateCreateDeps(
  runtime: OrcaRuntimeService,
  remoteOffer = false
): BotTemplateCreateDeps {
  return {
    bots: runtime.bots,
    filesystem: localBotHomeFilesystem,
    botsRoot: () => botsRootFolder(),
    createPausedSchedule: async (bot, schedule) => {
      await runtime.createAutomation(
        {
          name: schedule.name,
          prompt: schedule.prompt,
          agentId: bot.agent,
          ...(bot.codexProviderId ? { codexProviderId: bot.codexProviderId } : {}),
          bot: { botId: bot.id, runsIn: 'new', resultsTo: 'chat' },
          rrule: schedule.rrule,
          dtstart: Date.now(),
          ...(schedule.timezone ? { timezone: schedule.timezone, timezoneExplicit: true } : {}),
          enabled: false
        },
        undefined,
        undefined,
        remoteOffer ? bot.id : undefined
      )
    }
  }
}
