import { openSessionSearchDatabase } from '../storage/session-search-schema'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { scanAiVaultSessions } from '../../ai-vault/session-scanner'
import { resetTranscriptConsumersForTests } from '../../ai-vault/transcripts/session-transcript-consumers'
import { SessionSearchDirectoryListings } from '../discovery/session-search-directory-listings'
import { SessionSearchEngine } from '../query/session-search-engine'
import { SessionSearchStore } from '../storage/session-search-store'
import { registerSessionSearchIndexConsumer } from './session-search-index-consumer'
import { openSessionSearchIndexerHarness } from './session-search-indexer-test-fixture'
import { runSessionSearchPass } from './session-search-pass'
const CODEX_SESSION_ID = '019f0000-1111-7222-8333-444444444444'
const CODEX_ROLLOUT_FILE = `rollout-2026-05-01T10-00-00-${CODEX_SESSION_ID}.jsonl`

it('keeps byte-identical threads independently searchable and nameable across provider homes', async () => {
  const harness = await openSessionSearchIndexerHarness('ss-codex-providers')
  const store = new SessionSearchStore(harness.databasePath)
  try {
    const home = join(harness.root, 'official')
    const roots = {
      ...harness.roots,
      claudeProfileProjectsDirs: [],
      additionalCodexSessionsDirs: [join(harness.root, 'codex-providers', 'alpha', 'sessions')],
      defaultCodexHomeDir: home,
      codexSessionsDir: join(home, 'sessions'),
      codexProviderSessionsDirs: ['alpha', 'beta'].map((id) =>
        join(harness.root, 'codex-providers', id, 'sessions')
      )
    }
    const body = [
      {
        timestamp: '2026-05-01T10:00:00Z',
        type: 'session_meta',
        payload: { id: CODEX_SESSION_ID, cwd: '/repo/app' }
      },
      {
        timestamp: '2026-05-01T10:01:00Z',
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: 'coriander' }
      }
    ]
      .map((row) => `${JSON.stringify(row)}\n`)
      .join('')
    for (const dir of [roots.codexSessionsDir, ...roots.codexProviderSessionsDirs]) {
      const path = join(dir, '2026', '05', '01', CODEX_ROLLOUT_FILE)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, body)
    }
    const identities = (
      rows: readonly { agent: string; sessionId: string; codexProviderId?: string }[]
    ) => rows.map((row) => [row.agent, row.codexProviderId ?? null, row.sessionId]).sort()
    const expected = [
      ['codex', null, CODEX_SESSION_ID],
      ['codex-third-party', 'alpha', CODEX_SESSION_ID],
      ['codex-third-party', 'beta', CODEX_SESSION_ID]
    ]
    expect(identities((await scanAiVaultSessions(roots)).sessions)).toEqual(expected)
    registerSessionSearchIndexConsumer(store)
    for (const full of [true, false]) {
      await runSessionSearchPass({
        store,
        roots,
        full,
        recentPerAgent: 1,
        listings: new SessionSearchDirectoryListings()
      })
      harness.write((db) => {
        const engine = new SessionSearchEngine(db)
        expect(identities(engine.search({ query: 'coriander' }).hits)).toEqual(expected)
        expect(
          identities(
            engine.search({
              query: 'basil',
              namedSessions: [
                { agent: 'codex-third-party', codexProviderId: 'beta', sessionId: CODEX_SESSION_ID }
              ]
            }).hits
          )
        ).toEqual([['codex-third-party', 'beta', CODEX_SESSION_ID]])
      })
    }
  } finally {
    resetTranscriptConsumersForTests()
    store.close()
    await harness.cleanup()
  }
})

it('adds provider identity in place to existing indexes without reassigning official histories', async () => {
  const harness = await openSessionSearchIndexerHarness('ss-codex-existing')
  try {
    const path = join(harness.root, 'legacy.sqlite')
    const legacy = openSessionSearchDatabase(path)
    try {
      legacy.exec(`ALTER TABLE sessions DROP COLUMN codex_provider_id;
        INSERT INTO sessions(agent, session_id, file_path, title, resume_command)
        VALUES ('codex', 'thread', 'original.jsonl', 'Original', 'codex resume thread')`)
    } finally {
      legacy.close()
    }
    const upgraded = openSessionSearchDatabase(path)
    try {
      expect(
        upgraded.prepare('SELECT agent, session_id, codex_provider_id FROM sessions').all()
      ).toEqual([{ agent: 'codex', session_id: 'thread', codex_provider_id: null }])
    } finally {
      upgraded.close()
    }
  } finally {
    await harness.cleanup()
  }
})
