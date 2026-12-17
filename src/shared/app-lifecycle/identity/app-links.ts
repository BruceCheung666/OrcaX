export const APP_LINK_SCHEME = 'orcax'
export const APP_LINK_PREFIX = `${APP_LINK_SCHEME}://`

// Accept legacy links on input without registering the original app's protocol.
const protocols = [`${APP_LINK_SCHEME}:`, 'orca:']
const prefixes = protocols.map((protocol) => `${protocol}//`)

export function isAppLinkProtocol(protocol: string): boolean {
  return protocols.includes(protocol)
}

export function hasAppLinkPrefix(value: string): boolean {
  return prefixes.some((prefix) => value.slice(0, prefix.length).toLowerCase() === prefix)
}
