import { writeManagedScript } from '../../agent-hooks/installation/scripts/managed-hook-script-write'
import type { HookDefinition } from '../../agent-hooks/installation/configuration/hook-config-schema'
import {
  buildCodexManagedHook,
  computeOrcaCodexHookHashes,
  getCodexManagedHookInstallMaterial,
  getConfigPath,
  writeCodexHooksJson
} from '../hooks/definitions/codex-hook-definition'
import { createCodexHookTrustEntry } from '../hooks/definitions/codex-hook-identity'
import {
  getExplicitHomeCodexHookSourcePath,
  computeCodexTrustKey
} from '../trust/identity/codex-trust-identity'
import { readKnownCodexHookAnswerAsync } from '../trust/hooks/codex-hook-hash-lookup'

// The account installer also mirrors ~/.codex and promotes approvals back to it.
export async function isolatedCodexProfileHooks(home: string) {
  const path = getConfigPath(home)
  const hooks: Record<string, HookDefinition[]> = {}
  const state: Record<string, { enabled: true; trusted_hash: string }> = {}
  const answer = await readKnownCodexHookAnswerAsync()
  if (answer?.kind !== 'refused') {
    const material = getCodexManagedHookInstallMaterial()
    const hashes =
      answer?.kind === 'hashes' ? answer.hashes : computeOrcaCodexHookHashes(material.command)
    const source = getExplicitHomeCodexHookSourcePath(path)
    for (const event of material.events) {
      const hash = hashes[material.eventLabel[event]]
      if (hash === undefined) {
        continue
      }
      const hook = buildCodexManagedHook(material.command, event)
      const definition = { hooks: [hook] }
      const entry = createCodexHookTrustEntry(source, event, 0, 0, definition, hook)
      if (entry && hash) {
        state[computeCodexTrustKey(entry)] = { enabled: true, trusted_hash: hash }
      }
      hooks[event] = [definition]
    }
    writeManagedScript(material.scriptPath, material.script)
  }
  return {
    state,
    publish: () => writeCodexHooksJson(path, hooks)
  }
}
