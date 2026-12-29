import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import { fetchSub2ApiUsage } from '../../rate-limits/providers/sub2api/sub2api-fetcher'
import {
  publicSub2ApiAccounts,
  resolveSub2ApiDraft,
  sub2ApiResult,
  sub2ApiStore
} from '../../sub2api/sub2api-account-store'

// Credentials are desktop-local. Paired hosts can only read the published usage.
export function registerSub2ApiAccounts(
  rateLimits: RateLimitService,
  ipc: IpcHandleRegistrar
): void {
  ipc.handle('sub2apiAccounts:list', () =>
    sub2ApiResult(async () => publicSub2ApiAccounts(await sub2ApiStore.read()))
  )
  ipc.handle('sub2apiAccounts:test', async (_event, input: unknown) => {
    const result = await sub2ApiResult(async () =>
      fetchSub2ApiUsage(resolveSub2ApiDraft(input, await sub2ApiStore.read()))
    )
    if (!result.ok) {
      return result
    }
    return 'failure' in result.value
      ? { ok: false, error: result.value.failure }
      : { ok: true, value: result.value.usage }
  })
  ipc.handle('sub2apiAccounts:save', (_event, input: unknown) =>
    sub2ApiResult(async () => {
      const { id, accounts } = await sub2ApiStore.save(input)
      rateLimits.sub2ApiAccountChanged(id, false)
      return accounts
    })
  )
  ipc.handle('sub2apiAccounts:remove', (_event, rawId: unknown) =>
    sub2ApiResult(async () => {
      const { id, accounts } = await sub2ApiStore.remove(rawId)
      rateLimits.sub2ApiAccountChanged(id, true)
      return accounts
    })
  )
}
