// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import * as rpc from '@/runtime/rpc/calls/runtime-rpc-call'
import { createGlobalSettingsFixture } from '../../../../../shared/settings/global-settings-test-fixture'
import { LOCAL_SETTINGS_HOST_SCOPE } from '../host-scope/settings-host-scope'
import { ClaudeSubagentNavigationSetting } from './AgentsPane'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ClaudeSubagentNavigationSetting', () => {
  it('hides nested policy card when allowed or when host RPC fails', async () => {
    vi.spyOn(rpc, 'callRuntimeRpc').mockRejectedValue(new Error('unknown method'))

    render(
      <TooltipProvider>
        <ClaudeSubagentNavigationSetting
          settings={createGlobalSettingsFixture({ claudeSubagentNavigationEnabled: true })}
          updateSettings={vi.fn()}
          hostScope={LOCAL_SETTINGS_HOST_SCOPE}
        />
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(rpc.callRuntimeRpc).toHaveBeenCalled()
    })
    expect(screen.queryByText('Skipped automatically.')).toBeNull()
  })

  it('resets policyBlocked immediately on host switch and skips RPC when host is unavailable', async () => {
    let resolveSecond!: (value: { blocked: boolean }) => void
    const callSpy = vi
      .spyOn(rpc, 'callRuntimeRpc')
      .mockResolvedValueOnce({ blocked: true })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve
          })
      )

    const { rerender } = render(
      <TooltipProvider>
        <ClaudeSubagentNavigationSetting
          settings={createGlobalSettingsFixture({ claudeSubagentNavigationEnabled: true })}
          updateSettings={vi.fn()}
          hostScope={LOCAL_SETTINGS_HOST_SCOPE}
        />
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Skipped automatically.')).toBeTruthy()
    })
    expect(callSpy).toHaveBeenCalledTimes(1)

    // Rerendering with a fresh object for the same local host should not refire the RPC.
    rerender(
      <TooltipProvider>
        <ClaudeSubagentNavigationSetting
          settings={createGlobalSettingsFixture({ claudeSubagentNavigationEnabled: true })}
          updateSettings={vi.fn()}
          hostScope={{ target: { kind: 'local' }, available: true }}
        />
      </TooltipProvider>
    )
    expect(callSpy).toHaveBeenCalledTimes(1)

    // Switching to an unavailable host resets the card and skips RPC.
    rerender(
      <TooltipProvider>
        <ClaudeSubagentNavigationSetting
          settings={createGlobalSettingsFixture({ claudeSubagentNavigationEnabled: true })}
          updateSettings={vi.fn()}
          hostScope={{
            target: { kind: 'environment', environmentId: 'env-offline' },
            available: false
          }}
        />
      </TooltipProvider>
    )
    expect(screen.queryByText('Skipped automatically.')).toBeNull()
    expect(callSpy).toHaveBeenCalledTimes(1)

    // Switching to an available remote host starts cleared while pending.
    rerender(
      <TooltipProvider>
        <ClaudeSubagentNavigationSetting
          settings={createGlobalSettingsFixture({ claudeSubagentNavigationEnabled: true })}
          updateSettings={vi.fn()}
          hostScope={{
            target: { kind: 'environment', environmentId: 'env-online' },
            available: true
          }}
        />
      </TooltipProvider>
    )
    expect(callSpy).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Skipped automatically.')).toBeNull()
    resolveSecond({ blocked: false })
  })
})
