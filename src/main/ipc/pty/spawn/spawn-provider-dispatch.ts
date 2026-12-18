import { CODEX_PROFILE_ENV } from '../../../../shared/agent-accounts/codex/codex-profiles'
import { isCodexProfileHome } from '../../../codex/profiles/codex-profile-home'
import {
  terminalCodexProfileSpawnOptions,
  stripRelayKeysFromOfficialCodex
} from '../../../codex/profiles/codex-profile-terminal'
import type { PtySpawnResult } from '../../../providers/pty/spawn-result'
import type { PtySpawnOperationState } from './spawn-operation-state'

export function dispatchPtySpawn(
  ctx: PtySpawnOperationState,
  validateDispatch: () => void
): Promise<PtySpawnResult> {
  const options = ctx.spawnOptions
  if (!options.attachOnly && options.launchAgent === 'codex' && !ctx.args.connectionId) {
    const home = ctx.selectedCodexHomePath
    if (home && isCodexProfileHome(home)) {
      return terminalCodexProfileSpawnOptions(options, home, ctx.deps.getSettings).then(
        (isolated) => {
          validateDispatch()
          return ctx.provider.spawn(isolated)
        }
      )
    }
    if (options.env?.[CODEX_PROFILE_ENV] !== undefined) {
      throw new Error('Cannot launch a named Codex profile without its isolated home.')
    }
    stripRelayKeysFromOfficialCodex(options, ctx.deps.getSettings)
  }
  validateDispatch()
  return ctx.provider.spawn(options)
}
