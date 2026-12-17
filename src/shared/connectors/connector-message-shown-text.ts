import { readAgentPromptLabels } from '../agent-session/requests/agent-prompt-labels'

const OPENER = /^<{3,}$/

/** The asker's own words in a prompt connectorAskerPrompt built, read forward so no fenced text can
 *  change where a part ends; several messages sent together read one after another. Null for any
 *  other text. */
export function connectorMessageShownText(text: string): string | null {
  const lines = text.split('\n')
  const header = lines[0] ?? ''
  const labels = readAgentPromptLabels(header)
  if (!labels || !header.endsWith(']') || lines[1] !== labels.note) {
    return null
  }
  const messages: string[] = []
  let index = 2
  while (index < lines.length) {
    const label = lines[index] ?? ''
    // Only Orca's note can follow the messages, after a blank line.
    if (label === '' && messages.length > 0) {
      break
    }
    if (!label.startsWith(labels.prefix) || !label.endsWith(']')) {
      return null
    }
    const opener = lines[index + 1] ?? ''
    if (!OPENER.test(opener)) {
      index += 1
      continue
    }
    const close = lines.indexOf('>'.repeat(opener.length), index + 2)
    if (close === -1) {
      return null
    }
    if (label === labels.message) {
      messages.push(lines.slice(index + 2, close).join('\n'))
    }
    index = close + 1
  }
  return messages.length > 0 ? messages.join('\n\n') : null
}
