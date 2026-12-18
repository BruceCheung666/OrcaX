import { describe, expect, it } from 'vitest'
import {
  ConnectorDelivery,
  ConnectorItemAskSyncRequest,
  ConnectorItemAskSyncResponse
} from '../../shared/connectors/connector-cloud-contract'
import { ConnectorLinksResponseSchema } from '../../shared/connectors/connector-links-contract'

describe('connector codecs', () => {
  it('skips unknown future link sources on older desktops', () => {
    const parsed = ConnectorLinksResponseSchema.parse({
      links: [
        {
          source: 'github',
          workspaceId: 'github.com',
          workspaceName: '',
          userId: '10001',
          name: 'example',
          linkedAt: 1_800_000_000_000
        },
        {
          source: 'future_chat',
          workspaceId: 'future.example',
          workspaceName: '',
          userId: '200000000000000002',
          name: 'Example User',
          linkedAt: 1_800_000_000_000
        }
      ]
    })
    expect(parsed.links).toEqual([
      {
        source: 'github',
        workspaceId: 'github.com',
        workspaceName: '',
        userId: '10001',
        name: 'example',
        linkedAt: 1_800_000_000_000
      }
    ])
  })

  it('preserves the item ask and receipt and rejects an ask predating its cycle', () => {
    const openSync = {
      v: 1,
      state: 'open',
      botId: 'bot-1',
      itemUid: 'item-1',
      cycle: 5,
      askEventId: 6,
      revision: 2,
      conversation: { source: 'slack', externalId: 'T1:C1:1800000000.000100:U0BOT' },
      itemNumber: 42,
      title: 'Deploy approval',
      content: {
        mode: 'structured',
        questions: [{ prompt: 'Ship now?', options: [{ label: 'Yes' }, { label: 'Wait' }] }]
      }
    }
    expect(ConnectorItemAskSyncRequest.parse(openSync)).toEqual(openSync)
    expect(ConnectorItemAskSyncRequest.safeParse({ ...openSync, askEventId: 4 }).success).toBe(
      false
    )

    const response = { status: 'queued', cycle: 5, revision: 2, receiptId: 'post-1' }
    expect(ConnectorItemAskSyncResponse.parse(response)).toEqual(response)
  })

  it('preserves the answer actor and rejects an unknown role', () => {
    const delivery = {
      deliveryId: 'del-item-1',
      expiresAt: 1_900_000_000_000,
      conversation: { source: 'slack', externalId: 'item-ask:item-1:5' },
      kind: 'item_answer',
      botId: 'bot-1',
      itemUid: 'item-1',
      cycle: 5,
      askEventId: 6,
      revision: 2,
      interactionId: 'view-1',
      originConversation: { source: 'slack', externalId: 'T1:C1:1800000000.000100:U0BOT' },
      actor: { userId: 'U123', role: 'owner' },
      answer: { mode: 'prose', text: 'Ship it' }
    }
    expect(ConnectorDelivery.parse(delivery)).toMatchObject(delivery)
    const unknownRole = { ...delivery, actor: { ...delivery.actor, role: 'admin' } }
    expect(ConnectorDelivery.safeParse(unknownRole).success).toBe(false)
  })
})
