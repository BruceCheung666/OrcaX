// Last upstream engine implemented by this fork. App releases do not change the plugin contract.
export const ORCA_PLUGIN_COMPATIBILITY_VERSION = '1.4.314'

// These names are part of the plugin contract and do not follow the desktop product name.
export const ORCA_PLUGIN_SDK = {
  manifest: 'orca-plugin.json',
  catalog: 'orca-catalog.json',
  marketplace: 'orca-marketplace.json',
  workspace: '.orca',
  module: 'orca',
  global: 'orca'
} as const

export function isOrcaSdkImport(specifier: string): boolean {
  return specifier === ORCA_PLUGIN_SDK.module || specifier.startsWith(`${ORCA_PLUGIN_SDK.module}/`)
}

// Tests and frames must share one runtime instance. Only the test runner exposes the test kit.
export function orcaSdkImports(runtime: string, testing?: string): Record<string, string> {
  const name = ORCA_PLUGIN_SDK.module
  return {
    [name]: runtime,
    [`${name}/jsx-runtime`]: runtime,
    [`${name}/jsx-dev-runtime`]: runtime,
    ...(testing ? { [`${name}/testing`]: testing } : {})
  }
}
