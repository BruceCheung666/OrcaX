import { useTranslate } from '@/i18n/use-translate'
import type { SlackMirrorCopy } from '../../../../../shared/connectors/slack-mirror-state'

export function useSlackMirrorCopy(): (copy: SlackMirrorCopy) => string {
  const t = useTranslate()
  return (copy) => t(copy.key, copy.text, copy.values)
}

export function NativeChatSlackMirrorItem(): null {
  return null
}
