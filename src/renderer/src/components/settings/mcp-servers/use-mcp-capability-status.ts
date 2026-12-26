import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { MCP_SERVERS_RUNTIME_CAPABILITY } from '../../../../../shared/mcp-servers/mcp-servers'
import { useSettingsHostCapability } from '../host-scope/use-settings-host-capability'

export type { SettingsHostCapabilityStatus as McpCapabilityStatus } from '../host-scope/use-settings-host-capability'

export function useMcpCapabilityStatus(target: RuntimeClientTarget | null) {
  return useSettingsHostCapability(target, MCP_SERVERS_RUNTIME_CAPABILITY)
}
