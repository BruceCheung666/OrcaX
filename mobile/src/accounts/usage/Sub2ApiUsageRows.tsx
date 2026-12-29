import { Text, View } from 'react-native'
import type { Sub2ApiReading } from '../../../../src/shared/agent-usage/rate-limits/sub2api-usage'
import {
  sub2ApiBalance,
  sub2ApiFailureLabel,
  sub2ApiKindLabel,
  sub2ApiLimitText,
  sub2ApiPeriodLabel,
  sub2ApiStatus
} from '../../../../src/shared/agent-usage/display/sub2api-display'
import { useMobileTranslation, useMobileUiLocale } from '../../i18n/use-mobile-translation'
import { intlLocaleFor } from '../../i18n/ui-intl-locale'
import { spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { UsageBar } from './UsageBar'

export function Sub2ApiUsageRows({ accounts, now }: { accounts: Sub2ApiReading[]; now: number }) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const locale = useMobileUiLocale()
  const dates = new Intl.DateTimeFormat(intlLocaleFor(locale), {
    dateStyle: 'medium',
    timeStyle: 'short'
  })
  return (
    <View style={styles.container}>
      {accounts.map(({ id, name, usage, fetching, failure, updatedAt, retryAtMs }) => {
        const status = usage && sub2ApiStatus(usage, t, now)
        const balance = usage && sub2ApiBalance(usage, t)
        return (
          <View key={id} style={styles.account}>
            <Text style={styles.name}>{name}</Text>
            {fetching ? (
              <Text style={styles.meta}>{t('sub2api.refreshing', 'Refreshing usage…')}</Text>
            ) : null}
            {!usage && !fetching && !failure ? (
              <Text style={styles.meta}>{t('sub2api.unchecked', 'No reading yet')}</Text>
            ) : null}
            {failure ? <Text style={styles.warning}>{sub2ApiFailureLabel(failure, t)}</Text> : null}
            {retryAtMs ? (
              <Text style={styles.meta}>
                {t('sub2api.retry', 'Retry after {{date}}', { date: dates.format(retryAtMs) })}
              </Text>
            ) : null}
            {failure && usage ? (
              <Text style={styles.meta}>
                {t('sub2api.stale', 'Last successful reading · {{date}}', {
                  date: dates.format(updatedAt)
                })}
              </Text>
            ) : null}
            {usage ? (
              <View style={styles.account}>
                <Text style={styles.meta}>
                  {[
                    sub2ApiKindLabel(usage.kind, t),
                    balance &&
                      (usage.kind === 'wallet' || usage.unlimited
                        ? balance
                        : t('sub2api.left', '{{amount}} left', { amount: balance }))
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {status ? <Text style={styles.warning}>{status}</Text> : null}
                {usage.limits.map((row) => {
                  const label = sub2ApiPeriodLabel(row.period, t)
                  const reset =
                    row.resetsAt === null
                      ? null
                      : row.resetsAt <= now
                        ? t('sub2api.passed', 'Reset time passed. Refresh usage.')
                        : t('sub2api.reset', 'Resets {{date}}', {
                            date: dates.format(row.resetsAt)
                          })
                  return (
                    <View key={row.period}>
                      {row.usedPercent === null ? (
                        <Text style={styles.meta}>{label}</Text>
                      ) : (
                        <UsageBar label={label} usedPercent={row.usedPercent} unavailable={false} />
                      )}
                      <Text style={styles.meta}>{sub2ApiLimitText(row, t)}</Text>
                      {reset ? <Text style={styles.meta}>{reset}</Text> : null}
                    </View>
                  )
                })}
                {usage.expiresAt !== null ? (
                  <Text style={styles.meta}>
                    {t('sub2api.expiry', 'Expiry · {{date}}', {
                      date: dates.format(usage.expiresAt)
                    })}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  container: { gap: spacing.md, marginTop: spacing.sm },
  account: { gap: spacing.xs },
  name: { ...type.rowValue, fontWeight: '600', color: colors.textPrimary },
  meta: { ...type.meta, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  warning: { ...type.meta, color: colors.statusAmberText }
}))
