import { directPairingInstallationIds } from '../../src/host-descriptors/direct-pairing-installations'
import { isHostWorkspaceStorageKey } from '../../src/mobile-web-shell/page-storage/page-storage-keys'
import { routeViewOf } from '../../src/mobile-web-shell/routing/page-route-policy'
import { serveNativeClipboardVerb } from '../../src/platform/clipboard/native-clipboard'
import {
  BRIDGE_FAULT_GRANT,
  BRIDGE_RPC_ENVELOPE_GRANT,
  BRIDGE_HOST_CATALOGS_GRANT,
  BRIDGE_SESSION_PANE_RETURN_GRANT,
  BRIDGE_LONG_EXTERNAL_LINK_GRANT,
  BRIDGE_RELAYED_GROUP_ROUTE_GRANT
} from '../../src/mobile-web-shell/bridge/protocol/bridge-frame-fields'
import { createHarmonyMedia, mediaGrants } from './media'
import { serveWorkspaceStore } from './workspace-store'
import { createHarmonyHandoff, handoffGrants } from './handoff'

const pageCapabilities = [
  'navigate',
  'haptics',
  'storage',
  'externalLink',
  'native.link.open',
  'externalNavigation',
  'screencastBinary',
  'native.clipboard.write',
  'native.clipboard.read',
  'native.pairings.installations',
  ...handoffGrants,
  ...mediaGrants
]

// Older desktops list recording as mandatory even for text-only chats.
const chatRoutes = new Set(['/h/[hostId]/session/[worktreeId]', '/h/[hostId]/group/[groupId]'])
const recordingGrants = new Set(['native.audio.start', 'native.audio.read', 'native.audio.stop'])

export function harmonyWorkspaceClient(client) {
  const page = Object.create(client)
  page.sendRequest = (method, ...args) => {
    // These pages determine mic visibility from the model list even without recording grants.
    if (method === 'speech.models.list') {
      return Promise.resolve({
        id: 'local-speech',
        ok: true,
        result: { enabled: false, models: [] }
      })
    }
    if (method.startsWith('speech.dictation.') || method.startsWith('speech.models.')) {
      return Promise.reject(new Error('voice_dictation_disabled'))
    }
    return client.sendRequest(method, ...args)
  }
  return page
}

// One ArkWeb document owns this host, including when Home opened a detail directly.
export function harmonyRouteView(routes, hostPath, saved) {
  const supported = new Set(pageCapabilities)
  if (saved) {
    supported.add('native.store.rows')
  }
  const available = routes
    .map((route) => ({
      ...route,
      grants: chatRoutes.has(route.pathname)
        ? route.grants.filter((name) => !recordingGrants.has(name))
        : route.grants,
      optionalGrants: route.optionalGrants?.filter((name) => supported.has(name))
    }))
    .filter((route) => route.grants.every((name) => supported.has(name)))
  return {
    ...routeViewOf(available, hostPath, true),
    supportedShellGrants: [
      BRIDGE_FAULT_GRANT,
      BRIDGE_RPC_ENVELOPE_GRANT,
      BRIDGE_HOST_CATALOGS_GRANT,
      BRIDGE_SESSION_PANE_RETURN_GRANT,
      BRIDGE_LONG_EXTERNAL_LINK_GRANT,
      BRIDGE_RELAYED_GROUP_ROUTE_GRANT
    ]
  }
}

export function createWorkspaceDevice({
  shell,
  key,
  id,
  client,
  grants,
  workspaceStorage,
  isFocused
}) {
  const media = createHarmonyMedia(shell, key, grants.includes('native.media.skipped'))
  const files = createHarmonyHandoff({ shell, key, client, isFocused })

  async function serve(verb, params) {
    if (verb === 'native.storage.read' && isHostWorkspaceStorageKey(params.key, id)) {
      return { value: workspaceStorage.get(params.key) ?? null }
    }
    if (verb === 'native.store.rows' && grants.includes(verb)) {
      return serveWorkspaceStore(id, params)
    }
    if (verb === 'native.pairings.installations') {
      return { installationIds: directPairingInstallationIds(id) }
    }
    if (!isFocused() && verb !== 'native.media.release') {
      throw new Error('Inactive document')
    }
    if (verb === 'native.link.open') {
      return { opened: await shell.link(key, params.url) }
    }
    if (handoffGrants.includes(verb)) {
      return files.serve(verb, params)
    }
    if (mediaGrants.includes(verb)) {
      return media.serve(verb, params)
    }
    if (verb === 'native.clipboard.write' || verb === 'native.clipboard.read') {
      return serveNativeClipboardVerb(verb, params)
    }
    throw new Error('Unsupported capability')
  }
  return {
    serve,
    pause() {
      files.dispose()
    },
    dispose() {
      files.dispose()
      media.dispose()
    }
  }
}
