import { AsyncLocalStorage } from 'node:async_hooks'

type Cleanup = () => Promise<void>
const pending = new AsyncLocalStorage<{ actions?: Map<string, Cleanup> }>()

// Refused settings changes must not withdraw shared files or revoke running sessions.
export async function withCodexProviderSettingsCommit<T>(commit: () => Promise<T>): Promise<T> {
  if (pending.getStore()?.actions) {
    return commit()
  }
  const actions = new Map<string, Cleanup>()
  const scope: { actions?: Map<string, Cleanup> } = { actions }
  let result: T
  try {
    result = await pending.run(scope, commit)
  } finally {
    // A settings listener can start asynchronous work that outlives the commit.
    delete scope.actions
  }
  await Promise.all([...actions.values()].map((run) => run()))
  return result
}

export async function afterProviderCommit(key: string, run: Cleanup): Promise<void> {
  const actions = pending.getStore()?.actions
  if (actions) {
    actions.set(key, run)
    return
  }
  await run()
}
