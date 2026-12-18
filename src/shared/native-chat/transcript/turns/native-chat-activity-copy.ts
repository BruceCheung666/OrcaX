import type { CopyTranslate } from '../../../i18n/english-translate'
import { formatNativeChatDuration } from './native-chat-duration'

// Older hosts send only the English label. Match the exact wire format, never arbitrary prose.
export function formatNativeChatActivity(text: string, t: CopyTranslate): string {
  switch (text) {
    case 'Drafting a response':
      return t('components.native-chat.activity.draftingResponse', 'Drafting a response')
    case 'Updating the plan':
      return t('components.native-chat.activity.updatingPlan', 'Updating the plan')
    case 'Thinking through the request':
      return t(
        'components.native-chat.activity.thinkingThroughRequest',
        'Thinking through the request'
      )
    case 'Running a command':
      return t('components.native-chat.activity.runningCommand', 'Running a command')
    case 'Editing files':
      return t('components.native-chat.activity.editingFiles', 'Editing files')
    case 'Using an external tool':
      return t('components.native-chat.activity.usingExternalTool', 'Using an external tool')
    case 'Reviewing tool results':
      return t('components.native-chat.activity.reviewingToolResults', 'Reviewing tool results')
    case 'Coordinating with another agent':
      return t('components.native-chat.activity.coordinating', 'Coordinating with another agent')
    case 'Searching the web':
      return t('components.native-chat.activity.searchingWeb', 'Searching the web')
    case 'Inspecting an image':
      return t('components.native-chat.activity.inspectingImage', 'Inspecting an image')
    case 'Generating an image':
      return t('components.native-chat.activity.generatingImage', 'Generating an image')
    case 'Reviewing changes':
      return t('components.native-chat.activity.reviewingChanges', 'Reviewing changes')
    case 'Processing workspace guidance':
      return t(
        'components.native-chat.activity.processingGuidance',
        'Processing workspace guidance'
      )
    case 'Waiting':
      return t('components.native-chat.activity.waiting', 'Waiting')
  }
  const wait = /^Waiting for (?:(\d+)h )?(?:(\d+)m )?(\d+)s$/.exec(text)
  if (!wait) {
    return text
  }
  const seconds = Number(wait[1] ?? 0) * 3600 + Number(wait[2] ?? 0) * 60 + Number(wait[3])
  if (
    !Number.isSafeInteger(seconds) ||
    seconds <= 0 ||
    text !== `Waiting for ${formatNativeChatDuration(seconds)}`
  ) {
    return text
  }
  return t('components.native-chat.activity.waitingDuration', 'Waiting for {{duration}}', {
    duration: formatNativeChatDuration(seconds, t)
  })
}
