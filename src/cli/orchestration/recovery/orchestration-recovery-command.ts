import { APP_CLI_NAME } from '#shared/app-lifecycle/identity/app-identity'
import { isCodexProviderId } from '#shared/agent-accounts/codex/codex-providers'

export function resolveOrchestrationCliExecutable(
  env: NodeJS.ProcessEnv = process.env,
  _platform: NodeJS.Platform = process.platform
): string {
  const configured = env.ORCAX_CLI_COMMAND?.trim() || env.ORCA_CLI_COMMAND?.trim()
  if (configured && !/(?:^|[\\/])orca(?:-ide|-dev)?(?:\.exe|\.cmd)?$/i.test(configured)) {
    return configured
  }
  if (env.ORCA_DEV_REPO_ROOT) {
    return `${APP_CLI_NAME}-dev`
  }
  return APP_CLI_NAME
}

export function buildOrchestrationRecoveryCommand(
  method: string,
  params: unknown,
  executable?: string,
  originalArgs?: readonly string[]
): string[] | undefined
export function buildOrchestrationRecoveryCommand(
  executable: string,
  method: string,
  params: unknown,
  originalArgs?: readonly string[]
): string[] | undefined
export function buildOrchestrationRecoveryCommand(
  methodOrExecutable: string,
  paramsOrMethod: unknown,
  executableOrParams?: unknown,
  originalArgs?: readonly string[]
): string[] | undefined {
  const legacyOrder = typeof paramsOrMethod === 'string' && executableOrParams !== undefined
  const method = (legacyOrder ? paramsOrMethod : methodOrExecutable) as string
  const params = legacyOrder ? executableOrParams : paramsOrMethod
  const executable = legacyOrder
    ? methodOrExecutable
    : typeof executableOrParams === 'string'
      ? executableOrParams
      : resolveOrchestrationCliExecutable()
  const providerId =
    method === 'orchestration.workerStart' &&
    params &&
    typeof params === 'object' &&
    'codexProviderId' in params
      ? params.codexProviderId
      : undefined
  if (providerId !== undefined && !isCodexProviderId(providerId)) {
    return undefined
  }
  if (originalArgs && originalArgs.length > 0) {
    const recoverableArgs = recoverableOrchestrationArgs(originalArgs)
    if (recoverableArgs && providerId) {
      // Replay the ID that was sent even if the host default or the provider name changed.
      const index = recoverableArgs.findIndex(
        (arg) => arg === '--codex-provider' || arg.startsWith('--codex-provider=')
      )
      if (index === -1) {
        recoverableArgs.push('--codex-provider', providerId)
      } else if (recoverableArgs[index] === '--codex-provider') {
        recoverableArgs[index + 1] = providerId
      } else {
        recoverableArgs[index] = `--codex-provider=${providerId}`
      }
    }
    return recoverableArgs ? [executable, ...recoverableArgs] : undefined
  }
  const command =
    method === 'orchestration.workerStart'
      ? 'worker-start'
      : method === 'orchestration.workerStop'
        ? 'worker-stop'
        : method === 'orchestration.workerAbandon'
          ? 'worker-abandon'
          : method === 'orchestration.workerRelease'
            ? 'worker-release'
            : method === 'orchestration.workerRetain'
              ? 'worker-keep-open'
              : undefined
  if (!command || params === null || typeof params !== 'object') {
    return undefined
  }
  const record = params as Record<string, unknown>
  const requiredKey = command === 'worker-start' ? 'task' : 'dispatch'
  if (typeof record[requiredKey] !== 'string' || record[requiredKey].length === 0) {
    return undefined
  }
  const args = [executable, 'orchestration', command]
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined || value === null || value === false) {
      continue
    }
    const flag =
      key === 'codexProviderId'
        ? '--codex-provider'
        : `--${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`
    if (value === true) {
      args.push(flag)
    } else if (typeof value === 'string' || typeof value === 'number') {
      args.push(flag, String(value))
    }
  }
  return args
}

export function recoverableOrchestrationArgs(args: readonly string[]): string[] | undefined {
  const containsCredential = args.some((arg) =>
    ['--pairing-code', '--dispatch-capability'].some(
      (flag) => arg === flag || arg.startsWith(`${flag}=`)
    )
  )
  if (containsCredential) {
    return undefined
  }
  const result: string[] = []
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--retry-request') {
      index += 1
      continue
    }
    if (arg.startsWith('--retry-request=')) {
      continue
    }
    result.push(arg)
  }
  return result
}

/** The server that keeps a `worker-start --on` receipt; --item and --terminal starts are refused here, unsent. */
export function forwardedWorkerStartServer(
  flags?: ReadonlyMap<string, string | boolean>
): string | undefined {
  const on = flags?.get('on')
  return typeof on === 'string' && on && !flags?.has('item') && !flags?.has('terminal')
    ? on
    : undefined
}
