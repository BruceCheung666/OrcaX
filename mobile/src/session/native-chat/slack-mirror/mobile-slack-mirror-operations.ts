// Past Slack delivery marks come from the bot home, even without Slack management RPCs.
import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import { salvagingArray } from '../../../../../src/shared/validation/zod-salvage'
import { SLACK_MIRROR_POST_STATES } from '../../../../../src/shared/connectors/external-conversation-link'
import { SLACK_ID, SLACK_TS } from '../../../../../src/shared/connectors/slack-mirror-state'

const mirrorLinkSchema = z.looseObject({
  source: z.literal('slack'),
  externalId: z.string(),
  slackPlace: z
    .object({
      teamId: z.string().regex(SLACK_ID),
      channelId: z.string().regex(SLACK_ID),
      threadTs: z.string().regex(SLACK_TS).nullable()
    })
    .refine((place) => place.channelId.startsWith('D') || place.threadTs !== null)
    .optional()
    .catch(undefined),
  sessionId: z.string(),
  bot: z.object({ botId: z.string(), kind: z.enum(['bot', 'bot-chat']) }),
  opener: z
    .object({
      role: z.enum(['owner', 'member']),
      name: z.string().optional(),
      dm: z.literal(true).optional()
    })
    .optional()
    .catch(undefined),
  mirrorPosts: z
    .record(
      z.string(),
      z.object({
        state: z.enum(SLACK_MIRROR_POST_STATES),
        at: z.number(),
        error: z.string().optional()
      })
    )
    .optional()
    .catch(undefined)
})
export type MobileSlackMirrorLink = z.infer<typeof mirrorLinkSchema>

/** Every bot home's Slack thread links, by folder id; a link this build can't read is dropped. */
export const slackMirrorLinksRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'folderWorkspace.slack-mirror-links-or-skip',
    method: 'folderWorkspace.list',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'slack-mirror-links',
      z
        .looseObject({
          folderWorkspaces: salvagingArray(
            z.looseObject({
              id: z.string(),
              externalConversations: salvagingArray(mirrorLinkSchema).optional()
            })
          )
        })
        .transform(({ folderWorkspaces }) =>
          Object.fromEntries(
            folderWorkspaces.map((folder) => [folder.id, folder.externalConversations ?? []])
          )
        )
    )
  })
)
