/** Project settings can move between hosts. Use the same relative spelling on each. */
export function memberWorktreePath(input: string): string | null {
  const path = input.trim().replaceAll('\\', '/')
  if (path.startsWith('/') || path.length > 4096 || /[:\0\r\n]/.test(input)) {
    return null
  }
  const parts = path.split('/').filter((part) => part && part !== '.')
  if (parts.some((part) => part === '..' || /[. ]$/.test(part) || /^(\.git|git~1)$/i.test(part))) {
    return null
  }
  const normalized = parts.join('/')
  return normalized && normalized === normalized.trim() ? normalized : null
}
