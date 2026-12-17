import { APP_CLI_NAME, APP_DISPLAY_NAME } from '../app-lifecycle/identity/app-identity'
import { isCatalogObject } from './i18n-catalog-object'

// Translate the product in built-in templates before interpolation. User text and plugin catalogs stay verbatim.
export function productCopy(template: string, key?: string): string {
  if (!/orca/i.test(template) || key?.startsWith('plugins.displayText.')) {
    return template
  }
  return template
    .replaceAll('orca://', `${APP_CLI_NAME}://`)
    .replaceAll('orca.yaml', `${APP_CLI_NAME}.yaml`)
    .replace(
      /\bORCA_(ROOT_PATH|WORKSPACE_NAME|WORKTREE_PATH|WORKSPACE_ROOT|WORKSPACE_ID|WORKTREE_ID|ENVIRONMENT|SERVE_RUNTIME|TERMINAL_HANDLE|(?:BITBUCKET|GITEA|AZURE_DEVOPS|CLOUD)_\w*)\b/g,
      'ORCAX_$1'
    )
    .replace(/(^|[^\w./@:-])orca-dev\b/g, `$1${APP_CLI_NAME}-dev`)
    .replace(/(^|[^\w./@:-])orca(?:-ide)?(?![\w-]|\.\w)/g, `$1${APP_CLI_NAME}`)
    .replace(/\b(?:Orca(?: Mobile)?|ORCA)\b/g, APP_DISPLAY_NAME)
}

export function productCatalog(
  catalog: Record<string, unknown>,
  prefix = ''
): Record<string, unknown> {
  const entries = Object.entries(catalog).map(([key, value]) => {
    const path = prefix + key
    if (typeof value === 'string') {
      return [key, productCopy(value, path)]
    }
    return [key, isCatalogObject(value) ? productCatalog(value, `${path}.`) : value]
  })
  return Object.fromEntries(entries)
}
