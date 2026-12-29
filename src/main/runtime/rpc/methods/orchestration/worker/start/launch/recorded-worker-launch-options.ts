import {
  parseRecordedWorkerLaunchOptions,
  type RecordedWorkerLaunchOptions
} from '../../../../../../orchestration/workers/launch/recorded-worker-launch'

export { parseRecordedWorkerLaunchOptions, type RecordedWorkerLaunchOptions }

/** A follow-up keeps its chat's options without requesting them; a first Dispatch's are only defaults. */
export function parseRetriedWorkerLaunchOptions(
  raw: string,
  dispatch: { follow_up_of_dispatch_id: string | null }
): RecordedWorkerLaunchOptions {
  const prior = parseRecordedWorkerLaunchOptions(raw)
  const requestedNothing = !prior.model && !prior.effort
  // A launch refuses an effort without its model.
  return dispatch.follow_up_of_dispatch_id && requestedNothing && prior.effective?.model
    ? { ...prior, ...prior.effective }
    : prior
}
