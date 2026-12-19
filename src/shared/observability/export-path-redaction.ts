// Exported diagnostics strip local paths that are useful when debugging in place.
const EXPORT_PATH_KEY_EXACT = new Set([
  'cwd',
  'workdir',
  'working_dir',
  'working_directory',
  'worktree_root',
  'repo_root',
  'workspace_root',
  'home_dir',
  'homedir'
])

const EXPORT_PATH_KEY_SUFFIX = /(?:^|[._-])(?:path|dir|cwd)$/i

// Forward-slash WSL roots (//wsl/, //wsl$/, //wsl.localhost/) that the backslash UNC rule cannot match.
// Quoted paths keep spaces; unquoted ones keep escaped spaces and still match after a label:// prefix.
export const QUOTED_FORWARD_SLASH_WSL_PATH_SOURCE =
  /(["'`])\/\/wsl(?:\$|\.localhost)?[\\/](?:(?!\1)[^<>\n\r])+\1/.source
export const UNQUOTED_FORWARD_SLASH_WSL_PATH_SOURCE =
  /(?<![A-Za-z0-9._/-])\/\/wsl(?:\$|\.localhost)?[\\/](?:\\ |[^\s"'`<>)])*/.source

const EXPORT_PATH_PATTERNS = [
  /file:\/\/[^\s"'`<>)]+/gi,
  /(["'`])(?:\/[A-Za-z0-9._-]+\/|~[\\/])(?:(?!\1)[^<>\n\r])+\1/gi,
  new RegExp(QUOTED_FORWARD_SLASH_WSL_PATH_SOURCE, 'gi'),
  /(["'`])[A-Za-z]:[\\/](?:(?!\1)[^<>\n\r])+\1/gi,
  /(["'`])\\\\[^\\\s"'`<>\n\r)]+\\(?:(?!\1)[^<>\n\r])+\1/gi,
  new RegExp(UNQUOTED_FORWARD_SLASH_WSL_PATH_SOURCE, 'gi'),
  /(?<![A-Za-z0-9._/-])~[\\/](?:\\ |[^\s"'`<>)])+/g,
  /(?<![A-Za-z0-9./])\/[A-Za-z0-9._-]+\/(?:\\ |[^\s"'`<>)]*)/g,
  /(?<![A-Za-z0-9])[A-Za-z]:[\\/](?:\\ |[^\s"'`<>\n\r)]*)/gi,
  /\\\\[^\\\s"'`<>\n\r)]+\\(?:\\ |[^\s"'`<>\n\r)]*)/gi,
  /%(?:USERPROFILE|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH)%[^\s"'`<>)]*/gi
]

export function isExportPathKey(key: string): boolean {
  const normalized = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
  return EXPORT_PATH_KEY_EXACT.has(normalized) || EXPORT_PATH_KEY_SUFFIX.test(normalized)
}

/** Redacts embedded local filesystem paths (POSIX, macOS, Windows, UNC, file://, ~/, ~\, %ENV%) idempotently. */
export function redactExportPaths(input: string): string {
  if (typeof input !== 'string' || input.length === 0) {
    return input
  }
  let out = input
  for (const pattern of EXPORT_PATH_PATTERNS) {
    out = out.replace(pattern, '[redacted:path]')
  }
  return out
}
