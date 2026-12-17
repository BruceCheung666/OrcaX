import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parse } from 'yaml'
import { forkVersion, repository } from './fork-version.mjs'

async function readYaml(path) {
  return parse(await readFile(path, 'utf8'), { maxAliasCount: 0 })
}

export async function stageDesktop(directory, platform, arch, version) {
  const suffix = arch === 'arm64' ? '-arm64' : ''
  const isMac = platform === 'darwin'
  const resources = isMac
    ? join(`mac${suffix}`, 'OrcaX.app', 'Contents', 'Resources')
    : join(`${platform === 'win32' ? 'win' : 'linux'}${suffix}-unpacked`, 'resources')
  const config = await readYaml(join(directory, resources, 'app-update.yml'))
  if (config.provider !== 'github' || `${config.owner}/${config.repo}` !== repository) {
    throw new Error(`Packaged updater does not target ${repository}`)
  }
  if (platform === 'win32' && !config.publisherName?.length) {
    throw new Error('Windows updater publisher verification is missing')
  }

  const channel = isMac ? 'latest-mac' : platform === 'linux' ? `latest-linux${suffix}` : 'latest'
  const manifest = await readYaml(join(directory, `${channel}.yml`))
  if (manifest.version !== version) {
    throw new Error(`Unexpected ${channel} version: ${manifest.version}`)
  }
  const staged = join(directory, 'fork-release')
  await mkdir(staged)
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:dmg|zip|blockmap|exe|AppImage|deb|rpm)$/.test(entry.name)) {
      await rename(join(directory, entry.name), join(staged, entry.name))
    }
  }
  // Keep the publishing job dependency-free. Only the build runners need the YAML parser.
  await writeFile(join(staged, 'manifest.json'), JSON.stringify(manifest))
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  await stageDesktop('dist', process.platform, process.arch, forkVersion())
}
