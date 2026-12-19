import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  closeTestStores,
  createStore,
  readPersistedState,
  testState,
  writeDataFile
} from './persistence-test-harness'
import { makeTestBot } from '../../shared/bots/bot.test-fixture'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: { isEncryptionAvailable: () => false }
}))

const ACCOUNT_SHARE = {
  kind: 'account',
  shareId: 'share-1',
  accountId: 'acct-1',
  email: 'ada@example.com',
  addedAt: 1,
  acceptedAt: 2,
  futureShareField: 'kept'
}
const INVITE = { kind: 'invite', shareId: 'share-2', email: 'bo@example.com', addedAt: 3 }
describe('retiring hosted bot grants', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-bot-shares-'))
  })

  afterEach(async () => {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('drops both share formats and hosted links while preserving the local bot and Google access', async () => {
    writeDataFile({
      schemaVersion: 1,
      repos: [],
      worktreeMeta: {},
      settings: {},
      ui: {},
      githubCache: { pr: {}, issue: {} },
      workspaceSession: {},
      botsPermissionDefaultMigrated: true,
      botShares: { 'bot-1': { shares: [ACCOUNT_SHARE] } },
      bots: [
        {
          ...makeTestBot(),
          slack: { appId: 'app-1', teamId: 'team-1' },
          google: true,
          googleAccounts: ['local@example.com'],
          shares: [INVITE],
          sharePeopleOrder: ['acct-1']
        },
        makeTestBot({ id: 'bot-2', name: 'Unshared', folder: 'unshared' })
      ]
    })
    const store = createStore()
    expect(store.getBots().map((bot) => bot.shares)).toEqual([undefined, undefined])
    await store.flushAsync()
    await closeTestStores()

    const saved = readPersistedState()
    expect(
      saved.bots?.map((bot) => Object.keys(bot).filter((key) => key.startsWith('share')))
    ).toEqual([[], []])
    expect(saved.botShares).toBeUndefined()
    const reopened = createStore()
    const [bot] = reopened.getBots()
    expect(bot).toMatchObject({
      id: 'bot-1',
      slack: null,
      google: true,
      googleAccounts: ['local@example.com']
    })
    reopened.saveBot({ ...bot!, name: 'Renamed', shares: [{ ...INVITE, kind: 'invite' }] })
    await reopened.flushAsync()
    await closeTestStores()
    expect(readPersistedState().bots?.[0]).not.toHaveProperty('shares')
    expect(readPersistedState().botShares).toBeUndefined()
  })
})
