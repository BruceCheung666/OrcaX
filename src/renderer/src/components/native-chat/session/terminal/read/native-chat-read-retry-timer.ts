import { errorMessage } from '#shared/errors/error-message'
import type { NativeChatReadSessionResult } from '../../../../../../../preload/api/native-chat/native-chat-api'
// New transcripts may take minutes to flush (#8401); explicit host-pending frames override this guessed retry window.
export const NOTFOUND_RETRY_WINDOW_MS = 60_000

const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000]
const FIXED_RETRY_DELAY_MS = 10_000

function retryDelayMs(attempt: number): number {
  return RETRY_DELAYS_MS[attempt] ?? FIXED_RETRY_DELAY_MS
}

export type NativeChatReadRetryTimer = {
  schedule: (attempt: number, retry: () => void) => void
  cancel: () => void
}

export function createNativeChatReadRetryTimer(): NativeChatReadRetryTimer {
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }
  return {
    schedule(attempt, retry): void {
      cancel()
      timer = setTimeout(() => {
        timer = null
        retry()
      }, retryDelayMs(attempt))
    },
    cancel
  }
}

/** A live frame supersedes the seed. Only older hosts need bounded missing-file retries. */
export function startNativeChatRead({
  read,
  active,
  pending,
  onReady,
  onError
}: {
  read: () => Promise<NativeChatReadSessionResult>
  active: () => boolean
  pending: () => boolean
  onReady: (result: Exclude<NativeChatReadSessionResult, { error: string }>) => void
  onError: (error: string) => void
}): NativeChatReadRetryTimer {
  const timer = createNativeChatReadRetryTimer()
  const startedAt = Date.now()
  const load = async (attempt: number) => {
    if (!active() || pending()) {
      return
    }
    try {
      const result = await read()
      if (!active()) {
        return
      }
      if (result && 'error' in result) {
        if (result.notFound && pending()) {
          return
        }
        if (result.notFound && Date.now() - startedAt < NOTFOUND_RETRY_WINDOW_MS) {
          timer.schedule(attempt, () => void load(attempt + 1))
          return
        }
        onError(result.error)
        return
      }
      onReady(result)
    } catch (error) {
      if (active()) {
        onError(errorMessage(error))
      }
    }
  }
  void load(0)
  return timer
}
