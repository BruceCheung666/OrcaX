import { useMemo } from 'react'
import {
  updateDurableDraftField,
  useDurableDraftField
} from '../../../../drafts/durable-draft-fields'

export type Fields = { title: string; body: string; base: string; draft: boolean; provider: string }

export function keepCreateField(key: string, patch: Partial<Fields>): void {
  for (const [name, value] of Object.entries(patch)) {
    updateDurableDraftField(key, name, value === true ? 'yes' : value === false ? '' : value)
  }
}

// The first edit keeps the whole form. The provider is never empty, so it is what marks a kept draft.
export function keepCreateFields(key: string, fields: Fields | null): void {
  keepCreateField(key, fields ?? { provider: '', title: '', body: '', base: '', draft: false })
}

export function useKeptCreateFields(key: string | null): Fields | null {
  const [provider] = useDurableDraftField(key, 'provider')
  const [title] = useDurableDraftField(key, 'title')
  const [body] = useDurableDraftField(key, 'body')
  const [base] = useDurableDraftField(key, 'base')
  const [draft] = useDurableDraftField(key, 'draft')
  return useMemo(
    () => (provider ? { title, body, base, draft: draft === 'yes', provider } : null),
    [base, body, draft, provider, title]
  )
}
