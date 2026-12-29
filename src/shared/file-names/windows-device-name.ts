const WINDOWS_RESERVED_FILENAME =
  /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[1-9\u00B9\u00B2\u00B3]|lpt[1-9\u00B9\u00B2\u00B3])(?:\.|$)/iu

/** Windows reads names like `NUL.txt` or `COM1 .log` as devices, so most tools can't open them. */
export function escapeWindowsDeviceName(filename: string, platform: NodeJS.Platform): string {
  if (platform !== 'win32') {
    return filename
  }
  const stem = filename.split('.', 1)[0].trimEnd()
  return WINDOWS_RESERVED_FILENAME.test(stem) ? `_${filename}` : filename
}
