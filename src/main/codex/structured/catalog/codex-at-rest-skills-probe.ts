import { delayUnlessAborted } from '../../../../shared/concurrency/abort-aware-delay'
import { waitForPromiseWithSignal } from '../../../../shared/concurrency/abort-signal-reason'
import * as Pools from './codex-at-rest-skills-probe-pools'
import {
  isLegacyAgentSessionAccountHome,
  accountCodexProviderId
} from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import {
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../../../shared/agent-accounts/codex/codex-providers'
import { structuredCodexHome } from '../launch/codex-structured-launch-account'
import { thirdPartyCodexProcess } from '../launch/codex-third-party-process'
import { codexStructuredLaunchArgs } from '../launch/codex-structured-launch-args'
import {
  LEGACY_NATIVE_CHAT_VISUALS_DIR_ENV,
  NATIVE_CHAT_SCRATCH_DIR_ENV
} from '../../../native-chat/conversation-files/native-chat-visuals-delivery'
import {
  AtRestCommandCatalog,
  type AtRestCommandScan
} from '../../../native-chat/agent-session-wire/options/at-rest-command-catalog'
import { runCodexAppServerSession } from '../../app-server/codex-app-server-session'
import { createCodexSkillSourcesStamp } from './codex-skill-sources-stamp'
import { isNativeLocalLocation as supportsCodexStructuredLocation } from '../../../../shared/execution-host/execution-host'
import { resolveHiddenProbeCwdAsync } from '../../../lib/hidden-probe-cwd'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import {
  resolveCodexStructuredInvocation,
  type CodexStructuredInvocationDeps
} from '../launch/codex-structured-launch-resolution'

/** Startup grace for plugin sync; longer sync can still be interrupted and retain staging. */
export const CODEX_SKILLS_PROBE_SETTLE_MS = 70_000
const MAX_FOLDERS_PER_REQUEST = 8

export type CodexAtRestSkillsDeps = CodexStructuredInvocationDeps & {
  codexProviderSettings?: () => CodexProvidersSettings
  resolveLaunchArgs: () => Promise<string[]> | string[]
  resolveWorkspacePath: (workspaceId: string) => Promise<string>
  /** Apply launch-time home sync so the probe sees the same configuration. */
  prepareHome?: (home: string) => void | Promise<void>
  /** The skill roots a chat's launch would give Codex (`codexSkillRoots`); none for most chats. */
  skillRoots?: (record: AgentSessionRecord) => Promise<string[]>
  now?: () => number
  runSession?: typeof runCodexAppServerSession
  sleep?: (ms: number) => Promise<void>
}

function definedEnv(env: NodeJS.ProcessEnv | undefined): Record<string, string> {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(env ?? {})) {
    if (value !== undefined) {
      next[key] = value
    }
  }
  return next
}

/** Reports launch-folder skills during the plugin startup grace; folders rescan when sync reports skills/changed. */
export function createCodexAtRestSkillCatalog(deps: CodexAtRestSkillsDeps): AtRestCommandCatalog {
  const now = deps.now ?? Date.now
  const { pools, start, expire, dispose } = Pools.createCodexSkillsProbePools(deps, probe)
  const stampSources = createCodexSkillSourcesStamp(deps.now ? { now: deps.now } : {})

  return new AtRestCommandCatalog({
    label: deps.codexProviderSettings ? THIRD_PARTY_CODEX : 'codex',
    accepts: (record) =>
      supportsCodexStructuredLocation(record.location) &&
      (deps.codexProviderSettings
        ? record.provider === THIRD_PARTY_CODEX &&
          !!record.codexProviderId &&
          record.codexProviderId === accountCodexProviderId(record.accountHome) &&
          resolveCodexProvider(deps.codexProviderSettings(), record.codexProviderId) !== null
        : record.provider === 'codex' && isLegacyAgentSessionAccountHome(record.accountHome)),
    resolveWorkspacePath: deps.resolveWorkspacePath,
    dispose,
    stamp: (record, cwd, signal) =>
      stampSources(structuredCodexHome(record.accountHome), cwd, signal),
    scan: async (record, cwd, isCurrent, generation, signal, admitted, demand, stale) => {
      const accountHomePath = structuredCodexHome(record.accountHome)
      // Codex takes skill roots per process, so each root list gets its own probe process.
      const roots = deps.skillRoots
        ? await waitForPromiseWithSignal(deps.skillRoots(record), signal)
        : []
      const { command, prefixArgs, environment } = await resolveCodexStructuredInvocation({
        ...deps,
        signal,
        resolveWorkingDirectory: () => cwd
      })
      const args = [
        ...prefixArgs,
        ...codexStructuredLaunchArgs(
          await waitForPromiseWithSignal(Promise.resolve(deps.resolveLaunchArgs()), signal)
        )
      ]
      if (!isCurrent()) {
        return Pools.NO_SCAN
      }
      const env = definedEnv(environment)
      // Not the env itself: the shell capture refreshes every 10 s with volatile values (prompt
      // session keys), which would start a second probe. Settings and account env changes retire
      // the generation; a running probe keeps the env it started with for its ~70 s life.
      const workspace = record.codexProviderId ? cwd : undefined
      const key = JSON.stringify([accountHomePath, command, args, generation, roots, workspace])
      const pool = pools.get(key) ?? { failedStarts: 0, retryAt: 0, lastDemandAt: now() }
      pools.set(key, pool)
      pool.lastDemandAt = now()
      if (!pool.owner && now() < pool.retryAt) {
        expire(key, pool)
        throw new Error('codex app-server could not start recently; waiting before trying again')
      }
      const owner = pool.owner ?? {
        accountHomePath,
        codexProviderId: record.codexProviderId,
        workspace,
        command,
        args,
        environment: env,
        roots,
        demanded: false,
        pending: new Set<Pools.FolderRequest>(),
        active: new Set<Pools.FolderRequest>(),
        controller: new AbortController(),
        started: false
      }
      const stopPromoting = Pools.promoteOnDemand(demand, () => pool.owner ?? owner)
      const request: Pools.FolderRequest = {
        cwd,
        isCurrent,
        admitted,
        answer: Promise.withResolvers<AtRestCommandScan>(),
        stale,
        cancel: () => {
          signal.removeEventListener('abort', onAbort)
          stopPromoting()
        },
        done: false
      }
      const onAbort = (): void => {
        owner.pending.delete(request)
        owner.active.delete(request)
        Pools.settle(
          request,
          signal.reason instanceof Error ? signal.reason : new Error('Command discovery stopped')
        )
        const current = pool.owner
        if (
          current &&
          !current.started &&
          current.pending.size === 0 &&
          current.active.size === 0
        ) {
          current.controller.abort()
        }
        current?.wake?.()
      }
      signal.addEventListener('abort', onAbort, { once: true })
      owner.pending.add(request)
      if (!pool.owner) {
        start(key, pool, owner)
      } else {
        owner.wake?.()
      }
      return request.answer.promise
    },
    ...(deps.now ? { now: deps.now } : {})
  })
}
export async function probe(
  deps: CodexAtRestSkillsDeps,
  pool: Pools.ProbeOwner,
  spawnedAt: number,
  onStarted: () => void
): Promise<void> {
  const now = deps.now ?? Date.now
  const skillsChanged = Pools.rescanOnSkillsChanged()
  const cwd = await resolveHiddenProbeCwdAsync()
  const prepared = pool.codexProviderId
    ? await thirdPartyCodexProcess(
        deps.codexProviderSettings,
        pool.codexProviderId,
        pool.environment,
        pool.workspace ?? cwd
      )
    : undefined
  await (deps.runSession ?? runCodexAppServerSession)(
    {
      onNotification: skillsChanged.onNotification,
      command: pool.command,
      args: [...pool.args, ...(prepared?.args ?? []), 'app-server'],
      // skills/list takes the folder per request; a settling probe in it blocks Windows worktree removal (#33174).
      cwd,
      cliPath: pool.command,
      env: prepared?.env ?? { ...pool.environment, CODEX_HOME: pool.accountHomePath },
      envToDelete: [
        ...(prepared?.envToDelete ?? []),
        NATIVE_CHAT_SCRATCH_DIR_ENV,
        LEGACY_NATIVE_CHAT_VISUALS_DIR_ENV
      ],
      // The last request can start just before the grace ends.
      timeoutMs: CODEX_SKILLS_PROBE_SETTLE_MS + 2 * Pools.ANSWER_TIMEOUT_MS,
      treeKillOnFinish: true,
      signal: pool.controller.signal
    },
    async (rpc) => {
      const signal = rpc.signal
        ? AbortSignal.any([rpc.signal, pool.controller.signal])
        : pool.controller.signal
      signal.throwIfAborted()
      const sleep = deps.sleep ?? ((ms: number) => delayUnlessAborted(Math.max(0, ms), signal))
      onStarted()
      // Set once, before any list: every request waits for it, and a failed set lists nothing.
      const rootsFailure = await Pools.setProbeRoots(rpc, pool.roots)
      signal.throwIfAborted()
      const graceEnded = sleep(spawnedAt + CODEX_SKILLS_PROBE_SETTLE_MS - now()).then(() => false)
      let answered = false
      for (;;) {
        const remaining = spawnedAt + CODEX_SKILLS_PROBE_SETTLE_MS - now()
        signal.throwIfAborted()
        if (remaining <= 0 && answered) {
          return
        }
        const batch: Pools.FolderRequest[] = []
        pool.cursor ??= pool.pending.values()
        while (batch.length < MAX_FOLDERS_PER_REQUEST) {
          const request = pool.cursor.next().value
          if (!request) {
            break
          }
          pool.pending.delete(request)
          if (request.isCurrent()) {
            pool.active.add(request)
            batch.push(request)
          } else {
            Pools.settle(request, Pools.NO_SCAN)
          }
        }
        if (pool.pending.size === 0) {
          pool.cursor = undefined
        }
        if (batch.length > 0 && rootsFailure) {
          batch.forEach((request) => pool.active.delete(request))
          batch.forEach((request) => Pools.settle(request, rootsFailure))
          answered = true
          continue
        }
        if (batch.length > 0) {
          try {
            await deps.prepareHome?.(pool.accountHomePath)
            // A request cancelled while the home was prepared left the active set.
            const live = batch.filter((request) => pool.active.has(request))
            live.forEach((request) => request.admitted())
            if (live.length > 0) {
              live.forEach((request) => skillsChanged.listed.add(request))
              await Pools.answer(rpc, live, signal)
            }
          } catch (error) {
            batch.forEach((request) =>
              Pools.settle(request, error instanceof Error ? error : new Error(String(error)))
            )
          } finally {
            batch.forEach((request) => pool.active.delete(request))
          }
          signal.throwIfAborted()
          answered = true
          continue
        }
        if (remaining <= 0) {
          return
        }
        const woken = await Promise.race([
          graceEnded,
          new Promise<boolean>((resolve) => {
            pool.wake = () => resolve(true)
          })
        ])
        pool.wake = undefined
        if (!woken) {
          return
        }
      }
    }
  )
}
