import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'

export function skillNameMatcher(query: string) {
  const needle = query.trim().toLowerCase().normalize()
  return (name: string) => !needle || name.toLowerCase().normalize().includes(needle)
}

export function SkillSearch({
  query,
  onChange,
  includeProviders = false
}: {
  query: string
  onChange: (query: string) => void
  includeProviders?: boolean
}) {
  const t = useTranslate()
  const label = includeProviders
    ? t('skillLibrary.search', 'Search by skill or provider name')
    : t('skillLibrary.searchName', 'Search by skill name')
  return (
    <div className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        density="compact"
        inset="leadingIcon"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        placeholder={label}
      />
    </div>
  )
}

export function NoSkillMatches() {
  const t = useTranslate()
  return (
    <p role="status" className="py-2 text-xs text-muted-foreground">
      {t('skillLibrary.noMatches', 'No matching skills.')}
    </p>
  )
}
