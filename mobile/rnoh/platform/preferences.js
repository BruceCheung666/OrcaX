import { shell } from '../crypto'

// Only non-secret preferences live on disk. Keep diagnostics and other caches process-local.
const memory = new Map()
export const chatTextKey = 'orca:nativeChatText'

function chatText(value) {
  if (!value || value.length > 256) {
    return null
  }
  try {
    const { size, font, lineSpacing } = JSON.parse(value)
    if (!Number.isInteger(size) || size < 11 || size > 28) {
      return null
    }
    if (font !== undefined && !['system', 'serif', 'mono'].includes(font)) {
      return null
    }
    if (!['compact', 'default', 'relaxed'].includes(lineSpacing)) {
      return null
    }
    return JSON.stringify({ size, font, lineSpacing, v: 2 })
  } catch {
    return null
  }
}

const choice =
  (...values) =>
  (value) =>
    values.includes(value) ? value : null
export const pagePreferences = new Map([
  ['orca:defaultSessionView', choice('terminal', 'chat')],
  ['orca:newAgentSurface', choice('terminal', 'chat')],
  ['orca:usagePercentageDisplay', choice('used', 'remaining')],
  [chatTextKey, chatText]
])
const persistent = (key) =>
  key === 'orca:appearance' ||
  key === 'orca:uiLanguage' ||
  key === 'orca:inAppNotifications' ||
  pagePreferences.has(key) ||
  key === 'orca:homeTabOrder:v1' ||
  key.startsWith('orca:homeTabHost:') ||
  key === 'orca:agentListView' ||
  key.startsWith('orca:harmony:')

async function getItem(key) {
  if (!persistent(key)) {
    return memory.get(key) ?? null
  }
  return (await shell.preference(key, 'read', '')) || null
}
async function setItem(key, value) {
  if (persistent(key)) {
    await shell.preference(key, 'write', value)
  } else {
    memory.set(key, value)
  }
}
async function removeItem(key) {
  if (persistent(key)) {
    await shell.preference(key, 'remove', '')
  } else {
    memory.delete(key)
  }
}
export default {
  getItem,
  setItem,
  removeItem,
  multiGet: (keys) => Promise.all(keys.map(async (key) => [key, await getItem(key)]))
}
