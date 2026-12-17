import { MAIN_RELEASE_REPO, RELEASES_URL } from '../../../../shared/updater/release-repository'
import type { Platform } from './MobileHero'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type InstallCopy = { ctaLabel: string; url: string }

const guide = `https://github.com/${MAIN_RELEASE_REPO}/blob/main/mobile/README.md`
export const ANDROID_INSTALL_GUIDE_URL = `${guide}#android`

export function getInstallCopy(platform: Platform, t: Translate = translate): InstallCopy {
  return platform === 'android'
    ? { ctaLabel: t('distribution.githubReleases', 'GitHub Releases'), url: RELEASES_URL }
    : {
        ctaLabel: t('auto.components.mobile.MobileHero.androidHelp.guide', 'Install guide'),
        url: `${guide}#${platform}`
      }
}
