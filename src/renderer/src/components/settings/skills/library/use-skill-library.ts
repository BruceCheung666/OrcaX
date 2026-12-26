import { useEffect, useEffectEvent, useState } from 'react'
import { useSettingsHostCapability } from '../../host-scope/use-settings-host-capability'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { INSTALLED_AGENT_SKILLS_CHANGED_EVENT } from '@/hooks/skills/discovery/installed-agent-skills-change-event'
import { useTranslate } from '@/i18n/use-translate'
import { parseRoutableExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { SKILL_LIBRARY_CAPABILITY } from '../../../../../../shared/skills/capabilities/skill-install-capability'
import type {
  LibraryScope,
  LibraryView
} from '../../../../../../shared/skills/library/skill-library'

export function skillLibraryTarget(hostId: string | null | undefined): RuntimeClientTarget | null {
  const host = parseRoutableExecutionHostId(hostId)
  return host && host.kind !== 'ssh' ? ipcOrRuntimeTargetForHostId(host.id) : null
}

export function changeSkill(ids: string[], id: string, checked: boolean): string[] {
  return checked ? [...ids, id] : ids.filter((item) => item !== id)
}

export function skillsChanged(): void {
  window.dispatchEvent(new Event(INSTALLED_AGENT_SKILLS_CHANGED_EVENT))
}

export function useSkillLibrary(target: RuntimeClientTarget | null, scope: LibraryScope) {
  const t = useTranslate()
  const { status: support, retry } = useSettingsHostCapability(target, SKILL_LIBRARY_CAPABILITY)
  const [generation, setGeneration] = useState(0)
  const [result, setResult] = useState<{ key: string; view?: LibraryView; error?: string }>()
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string>()
  const key = JSON.stringify([target, scope])
  const currentRequest = useEffectEvent(() => ({ target, scope }))
  const view = support === 'supported' && result?.key === key ? result.view : undefined
  const reload = () => {
    setFailure(undefined)
    if (support !== 'supported') {
      retry()
    }
    setGeneration((n) => n + 1)
  }
  useEffect(() => {
    if (support !== 'supported') {
      return
    }
    const { target: host, scope: request } = currentRequest()
    if (!host) {
      return
    }
    const controller = new AbortController()
    void callRuntimeRpc<LibraryView>(host, 'skills.libraryList', request, {
      signal: controller.signal,
      timeoutMs: 20000
    })
      .then((view) => {
        if (!controller.signal.aborted) {
          setResult({ key, view })
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ key, error: String(error) })
        }
      })
    return () => controller.abort()
  }, [key, generation, support])
  const save = async (ids: string[]): Promise<boolean> => {
    if (!view || !target || saving) {
      return false
    }
    setSaving(true)
    setFailure(undefined)
    return callRuntimeRpc(target, 'skills.librarySelect', { scope, ids, previous: view.selected })
      .then(() => {
        setResult({
          key,
          view: {
            ...view,
            selected: ids,
            defaults: scope.kind === 'workspace' ? view.defaults : ids
          }
        })
        if (scope.kind === 'workspace') {
          skillsChanged()
        }
        return true
      })
      .catch((error) => {
        setFailure(String(error))
        return false
      })
      .finally(() => setSaving(false))
  }
  const error = !target
    ? t('skillLibrary.unsupportedHost', 'Skills require a local or paired OrcaX host.')
    : support === 'unreachable'
      ? t('skillLibrary.unreachable', 'Could not connect to this host.')
      : support === 'unsupported'
        ? t('skillLibrary.updateHost', 'Update OrcaX on this host to use the skill library.')
        : (failure ?? (result?.key === key ? result.error : undefined))
  return { view, error, saving, save, reload, support }
}
