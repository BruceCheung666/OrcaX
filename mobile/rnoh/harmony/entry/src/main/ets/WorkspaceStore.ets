import { common } from '@kit.AbilityKit'
import { relationalStore as rdb } from '@kit.ArkData'

interface WriteOp {
  key: string
  value: string | null
}

const draftLimit = 16 * 1024 * 1024
const cacheLimit = 128 * 1024 * 1024
const retention = 30 * 24 * 60 * 60 * 1000

async function openDatabase(context: common.UIAbilityContext): Promise<rdb.RdbStore> {
  const db = await rdb.getRdbStore(context, {
    name: 'orca-workspaces.db', securityLevel: rdb.SecurityLevel.S3, encrypt: true
  })
  await db.executeSql('CREATE TABLE IF NOT EXISTS entries (host TEXT, bucket TEXT, id TEXT, value TEXT, ' +
    'bytes INTEGER, touched INTEGER, PRIMARY KEY(host, bucket, id))')
  await db.executeSql('DELETE FROM entries WHERE touched < ?', [Date.now() - retention])
  return db
}

async function total(tx: rdb.Transaction, bucket: string): Promise<number> {
  const result = await tx.querySql('SELECT COALESCE(SUM(bytes), 0) FROM entries WHERE bucket = ?', [bucket])
  try {
    if (!result.goToFirstRow()) throw new Error('Missing storage usage')
    return result.getLong(0)
  } finally {
    result.close()
  }
}

// Cache rows may be evicted. Refuse the entire draft batch instead of losing unsent work.
async function trim(tx: rdb.Transaction, bucket: string): Promise<boolean> {
  const bytes = await total(tx, bucket)
  if (bucket === 'draft') return bytes <= draftLimit
  if (bytes > cacheLimit) {
    await tx.execute('DELETE FROM entries WHERE rowid IN (SELECT rowid FROM ' +
      '(SELECT rowid, SUM(bytes) OVER (ORDER BY touched DESC, rowid DESC) AS running ' +
      'FROM entries WHERE bucket = ?) WHERE running > ?)', [bucket, Math.floor(cacheLimit * 0.9)])
  }
  return true
}

export class WorkspaceStore {
  private db?: Promise<rdb.RdbStore>

  private open(context: common.UIAbilityContext): Promise<rdb.RdbStore> {
    if (!this.db) {
      this.db = openDatabase(context).catch((error: Error) => {
        this.db = undefined
        throw error
      })
    }
    return this.db
  }

  async run(context: common.UIAbilityContext, host: string, bucket: string, action: string,
    json: string): Promise<string> {
    if (!/^[0-9a-f]{64}$/.test(host)) throw new Error('Invalid storage scope')
    const db = await this.open(context)
    if (action === 'remove') {
      if (bucket === 'cache') {
        await db.executeSql("DELETE FROM entries WHERE host = ? AND bucket = 'cache'", [host])
      } else if (bucket === '') {
        await db.executeSql('DELETE FROM entries WHERE host = ?', [host])
      } else {
        throw new Error('Invalid removal')
      }
      return ''
    }
    if (bucket !== 'cache' && bucket !== 'draft') throw new Error('Unknown table')
    const tx = await db.createTransaction()
    try {
      const now = Date.now()
      if (action === 'read') {
        const keys = JSON.parse(json) as string[]
        const values: (string | null)[] = []
        for (const key of keys) {
          const args: rdb.ValueType[] = [host, bucket, key]
          const rows = await tx.querySql('SELECT value FROM entries WHERE host = ? AND bucket = ? AND id = ?', args)
          try {
            values.push(rows.goToFirstRow() ? rows.getString(0) : null)
          } finally {
            rows.close()
          }
          if (values[values.length - 1] !== null) {
            await tx.execute('UPDATE entries SET touched = ? WHERE host = ? AND bucket = ? AND id = ?',
              [now, host, bucket, key])
          }
        }
        await tx.commit()
        return JSON.stringify(values)
      }
      if (action !== 'write') throw new Error('Unknown operation')
      const ops = JSON.parse(json) as WriteOp[]
      for (const op of ops) {
        if (op.value === null) {
          await tx.execute('DELETE FROM entries WHERE host = ? AND bucket = ? AND id = ?', [host, bucket, op.key])
        } else {
          if (!/^[A-Za-z0-9+/]*={0,2}$/.test(op.value)) throw new Error('Invalid workspace value')
          await tx.execute('INSERT OR REPLACE INTO entries(host, bucket, id, value, bytes, touched) VALUES(?,?,?,?,?,?)',
            [host, bucket, op.key, op.value, Math.max(4096, op.value.length), now])
        }
      }
      if (!await trim(tx, bucket)) {
        await tx.rollback()
        return 'over-cap'
      }
      await tx.commit()
      return 'written'
    } catch (error) {
      await tx.rollback().catch(() => {})
      throw error as Error
    }
  }
}
