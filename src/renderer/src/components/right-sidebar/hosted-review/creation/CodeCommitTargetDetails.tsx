import type { CodeCommitReviewTarget } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { useTranslate } from '@/i18n/use-translate'

export function CodeCommitTargetDetails({ target }: { target: CodeCommitReviewTarget }) {
  const t = useTranslate()
  return (
    <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs select-text">
      <dt className="text-muted-foreground">{t('codeCommit.profile', 'AWS Profile')}</dt>
      <dd className="font-mono wrap-anywhere" dir="ltr">
        {target.profile}
      </dd>
      <dt className="text-muted-foreground">{t('codeCommit.region', 'AWS Region')}</dt>
      <dd className="font-mono wrap-anywhere" dir="ltr">
        {target.region ?? t('codeCommit.unresolved', 'Unresolved')}
      </dd>
    </dl>
  )
}
