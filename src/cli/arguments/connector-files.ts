import { open, stat, unlink, type FileHandle } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import { escapeWindowsDeviceName } from '../../shared/browser/downloads/browser-download-filename'
import { resolveCallerFilePath } from './caller-file-path'
import { getWslCallerDistro, toWslCallerPath } from '../hosts/wsl-caller-distro'
import { RuntimeClientError } from '../runtime/connection/types'

type LocalFile = { path: string; name: string; size: number }
type DownloadedFile = { id: string; name: string; data: string }

// A forwarded shell's files are on another machine, out of this process's reach; a WSL shell's are here.
export function refuseForwardedShell(): void {
  if (process.env.ORCA_CLI_CWD && !getWslCallerDistro()) {
    throw new RuntimeClientError(
      'invalid_environment',
      "This shell forwards orcax to another machine, whose files this command can't reach. Run it from a shell on the machine that has them."
    )
  }
}

/** The file to attach, found here, where the bot's agent named it. */
export async function localFile(cwd: string, path: string): Promise<LocalFile> {
  refuseForwardedShell()
  const file = resolveCallerFilePath(path, cwd)
  // A pipe or device has no size to cut an upload slot for, and opening a pipe waits for a writer.
  const found = await stat(file).catch((error: unknown) => {
    throw error instanceof Error && 'code' in error && error.code === 'ENOENT'
      ? new RuntimeClientError('invalid_argument', `${path} doesn't exist.`)
      : error
  })
  if (!found.isFile()) {
    throw new RuntimeClientError('invalid_argument', `${basename(file)} isn't a file.`)
  }
  return { path: file, name: basename(file), size: found.size }
}

/** A new file for a download: at --out, never over what is there, or else under its own name here,
 *  numbered past any older file of that name (a stale image.png must not pass for a new one). */
async function openDownload(
  cwd: string,
  out: string | undefined,
  file: DownloadedFile
): Promise<{ path: string; handle: FileHandle }> {
  if (out !== undefined) {
    const path = resolveCallerFilePath(out, cwd)
    return { path, handle: await open(path, 'wx').catch(refuseExisting(path)) }
  }
  // The last segment of either separator, with no control characters or any Windows refuses in a
  // name, and no trailing dots or spaces, which Windows drops (so the printed path is the real one).
  const safe = [...(file.name.split(/[/\\]/).pop() ?? '')]
    .map((char) => (char < ' ' || '<>:"|?*'.includes(char) ? '_' : char))
    .join('')
    .replace(/[. ]+$/, '')
  const name = escapeWindowsDeviceName(safe || file.id, process.platform)
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let n = 1; ; n++) {
    const path = resolve(cwd, n === 1 ? name : `${stem}-${n}${ext}`)
    try {
      return { path, handle: await open(path, 'wx') }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
        throw error
      }
    }
  }
}

export async function saveDownload(
  cwd: string,
  out: string | undefined,
  file: DownloadedFile
): Promise<string> {
  const { path, handle } = await openDownload(cwd, out, file)
  let saved = false
  try {
    await handle.writeFile(Buffer.from(file.data, 'base64'))
    saved = true
    return toWslCallerPath(path)
  } finally {
    await handle.close()
    if (!saved) {
      await unlink(path).catch(() => {})
    }
  }
}

const refuseExisting = (path: string) => (error: unknown) => {
  throw error instanceof Error && 'code' in error && error.code === 'EEXIST'
    ? new RuntimeClientError(
        'invalid_argument',
        `${path} already exists; pass --out with a new path.`
      )
    : error
}

/** A file read whole into one host request as base64 (Google's uploads and draft attachments, which
 *  ride inside a paired server's request), up to what that request leaves room for. */
export async function attachedFile(
  cwd: string,
  path: string,
  limit: { maxBytes: number; verb: string }
): Promise<{ name: string; data: string }> {
  const file = await localFile(cwd, path)
  const handle = await open(file.path, 'r')
  try {
    // One byte past the cap tells a file that grew since; the stat size isn't trusted.
    const buffer = Buffer.alloc(limit.maxBytes + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length)
      if (bytesRead === 0) {
        break
      }
      length += bytesRead
    }
    if (length > limit.maxBytes) {
      throw new RuntimeClientError(
        'invalid_argument',
        `${file.name} is too large; ${limit.verb} takes up to ${Math.floor(limit.maxBytes / 1024)} KB.`
      )
    }
    return { name: file.name, data: buffer.subarray(0, length).toString('base64') }
  } finally {
    await handle.close()
  }
}
