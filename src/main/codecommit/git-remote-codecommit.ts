import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'
import { getAppEnvironment, hasAppEnvironment } from '#shared/app-lifecycle/app-environment'
import { withTimeout } from '#shared/concurrency/promise-timeout-fallback'
import { runCliFsReadsAsync } from '#shared/shell/command-resolution/cli-fs-reads'
import { firstRunnable } from '#shared/shell/command-resolution/node-cli-command-resolution'

const HELPER = 'git-remote-codecommit'

// Only the signed transport has its own credentials. Plain CodeCommit HTTPS still needs Git's helpers.
const launcher = `#!/bin/sh
set -f
IFS=:
clean=
for dir in $PATH; do
  case "$dir" in
    /*) [ "$dir/${HELPER}" -ef "$0" ] || clean="\${clean:+$clean:}$dir" ;;
  esac
done
[ -n "$clean" ] || exit 127
PATH="$clean" exec git -c credential.helper= remote-codecommit "$@"
`

let installation: { dir: string; ready: Promise<boolean> } | undefined
let probe: { path: string; expires: number; result: Promise<string | null> } | undefined

function findCodeCommitHelper(path: string): Promise<string | null> {
  // Do not advertise an absent helper or scan PATH on every background fetch.
  if (probe?.path !== path || Date.now() >= probe.expires) {
    const dirs = path.split(delimiter).filter(isAbsolute)
    probe = {
      path,
      expires: Date.now() + 60_000,
      result: withTimeout(runCliFsReadsAsync(firstRunnable('darwin', dirs, [HELPER])), 1000, null)
    }
  }
  return probe.result
}

async function installLauncher(dir: string): Promise<boolean> {
  const temporary = `${dir}.${randomUUID()}.tmp`
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const entry = await lstat(dir)
    if (!entry.isDirectory() || entry.uid !== process.getuid?.() || (entry.mode & 0o022) !== 0) {
      return false
    }
    // A sibling executable on the prepended PATH could shadow Git or its interpreter.
    if ((await readdir(dir)).some((name) => name !== HELPER)) {
      return false
    }
    await writeFile(temporary, launcher, { flag: 'wx', mode: 0o700 })
    await rename(temporary, join(dir, HELPER))
    return true
  } catch {
    // A read-only profile must not block unrelated Git operations.
    await rm(temporary, { force: true }).catch(() => undefined)
    return false
  }
}

export async function prependCodeCommitHelper(env: NodeJS.ProcessEnv): Promise<void> {
  if (process.platform !== 'darwin' || !env.PATH || !hasAppEnvironment()) {
    return
  }
  const dir = join(getAppEnvironment().getPath('userData'), 'codecommit-bin')
  if (!isAbsolute(dir) || dir.includes(delimiter)) {
    return
  }
  const path = env.PATH.split(delimiter)
    .filter((entry) => entry !== dir)
    .join(delimiter)
  if (!(await findCodeCommitHelper(path))) {
    return
  }
  if (installation?.dir !== dir) {
    installation = { dir, ready: installLauncher(dir) }
  }
  const current = installation
  if (await current.ready) {
    env.PATH = dir + delimiter + path
  } else if (installation === current) {
    installation = undefined
  }
}
