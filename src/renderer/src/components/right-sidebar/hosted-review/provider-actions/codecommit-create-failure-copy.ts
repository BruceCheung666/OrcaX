import type { Translate } from '@/i18n/use-translate'
import type { CreateHostedReviewFailureReason } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'

export function codeCommitCreateFailureDetail(
  reason: Extract<CreateHostedReviewFailureReason, `codecommit_${string}`>,
  t: Translate
): string {
  switch (reason) {
    case 'codecommit_target_changed':
      return t(
        'codeCommit.targetChanged',
        'the CodeCommit repository, AWS profile or region changed. Refresh and check the target before creating the pull request.'
      )
    case 'codecommit_branch_mismatch':
      return t(
        'sourceControl.createReviewFailure.codeCommitBranchMismatch',
        'the CodeCommit branch differs from your local commit. Check the AWS profile, push your branch and refresh.'
      )
    case 'codecommit_text_limit':
      return t(
        'sourceControl.createReviewFailure.codeCommitTextLimit',
        'CodeCommit allows up to 150 characters in the title and 10,240 in the description.'
      )
  }
}
