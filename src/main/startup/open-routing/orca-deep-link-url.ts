import { orcaxServices } from '#shared/app-lifecycle/identity/orcax-services'
import { isPluginInstallLinkArgument } from '../../../shared/plugins/catalog/plugin-install-link'
import { parseSkillShareId } from '../../../shared/skills/sharing/skill-share-link'

/** macOS open-url: claim only links Orca routes, so other schemes keep their default handling. */
export function isRoutedOrcaDeepLink(url: string): boolean {
  return (
    (orcaxServices.cloudSharing && parseSkillShareId(url) !== null) ||
    isPluginInstallLinkArgument(url)
  )
}
