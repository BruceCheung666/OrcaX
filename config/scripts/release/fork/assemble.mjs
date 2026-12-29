import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, lstat, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  formatManifestYaml,
  mergeManifests,
  stageManifest
} from '../../desktop-distribution/macos/adhoc-mac-manifests.mjs'
import { createUpdateManifestReleaseInfo } from '../publication/update-manifest-release-info.cjs'
import { forkVersion } from './fork-version.mjs'

const architectures = ['x64', 'arm64']

async function digest(file, algorithm = 'sha256') {
  const hash = createHash(algorithm)
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk)
  }
  return hash.digest(algorithm === 'sha512' ? 'base64' : 'hex')
}

async function requireFile(path) {
  const file = await lstat(path)
  if (!file.isFile() || file.size <= 0 || file.size >= 2 ** 31) {
    throw new Error(`Not an uploadable GitHub release asset: ${path}`)
  }
  return file.size
}

export async function inventory(directory) {
  const files = new Map()
  const lines = []
  for (const name of (await readdir(directory)).sort()) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) {
      throw new Error(`Invalid release asset name: ${name}`)
    }
    const path = join(directory, name)
    const size = await requireFile(path)
    const hash = await digest(path)
    files.set(name, { size, digest: `sha256:${hash}` })
    if (name !== 'SHA256SUMS.txt') {
      lines.push(`${hash}  ${name}\n`)
    }
  }
  const checksums = lines.join('')
  return { files, checksums, sha256: createHash('sha256').update(checksums).digest('hex') }
}

async function readManifest(dir, version, manualInstall) {
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  const { vendor } = createUpdateManifestReleaseInfo()
  if (
    manifest.version !== version ||
    manifest.vendor?.daemonProtocolVersion !== vendor.daemonProtocolVersion
  ) {
    throw new Error(`Wrong release or daemon version in ${dir}`)
  }
  if (
    manifest.packages ||
    !Array.isArray(manifest.files) ||
    !manifest.files.some((file) => file.url === manifest.path && file.sha512 === manifest.sha512)
  ) {
    throw new Error(`Invalid installer metadata in ${dir}`)
  }
  const { path, sha512, releaseDate, minimumSystemVersion } = manifest
  return {
    version,
    files: manifest.files.map(({ url, sha512, size, blockMapSize }) => ({
      url,
      sha512,
      size,
      blockMapSize
    })),
    path,
    sha512,
    vendor: manualInstall ? { ...vendor, manualInstall: true } : vendor,
    releaseDate,
    minimumSystemVersion
  }
}

async function collectFiles(dir, output, names) {
  for (const name of names) {
    const file = join(dir, name)
    await requireFile(file)
    await rename(file, join(output, name))
  }
}

async function collectDesktop(dir, output, version, channel, names, manualInstall) {
  const manifest = await readManifest(dir, version, manualInstall)
  const remaining = new Set(names)
  for (const file of manifest.files) {
    if (!remaining.delete(file.url)) {
      throw new Error(`Unexpected asset in ${channel}: ${file.url}`)
    }
    const path = join(dir, file.url)
    if ((await requireFile(path)) !== file.size || (await digest(path, 'sha512')) !== file.sha512) {
      throw new Error(`Updater checksum or size mismatch: ${file.url}`)
    }
  }
  if (remaining.size) {
    throw new Error(`Missing installers in ${channel}: ${[...remaining].join(', ')}`)
  }
  await collectFiles(dir, output, manualInstall ? [...names, `${names[0]}.blockmap`] : names)
  await writeFile(join(output, channel), `${formatManifestYaml(manifest)}\n`)
}

async function collectMacs(input, output, version) {
  const records = []
  for (const arch of architectures) {
    const dir = join(input, `fork-mac-${arch}`)
    const manifest = await readManifest(dir, version, true)
    if (!manifest.minimumSystemVersion) {
      throw new Error('Missing minimum macOS system version')
    }
    const record = await stageManifest(manifest, arch, version, dir)
    records.push(record)
    await collectFiles(
      dir,
      output,
      record.assets.map((file) => file.name)
    )
  }
  const merged = mergeManifests(records, version, null)
  await writeFile(join(output, 'latest-mac.yml'), `${formatManifestYaml(merged)}\n`)
  const template = await readFile(new URL('../../../../Casks/orcax.rb.in', import.meta.url), 'utf8')
  const cask = template
    .replace('@VERSION@', version)
    .replace('@ARM64_SHA256@', await digest(join(output, 'orcax-macos-arm64.dmg')))
    .replace('@X64_SHA256@', await digest(join(output, 'orcax-macos-x64.dmg')))
  await writeFile(join(output, 'orcax.rb'), cask)
}

async function collectServer(input, output, version, arch) {
  const base = `orcax-server-linux-${arch}`
  const name = `${base}.tar.gz`
  const file = join(input, base, name)
  await requireFile(file)
  const checksum = `${await digest(file)}  ${name}\n`
  if ((await readFile(`${file}.sha256`, 'utf8')) !== checksum) {
    throw new Error(`Server checksum mismatch: ${name}`)
  }
  const metadata = execFileSync(
    'tar',
    ['-xOzf', file, `orcax-server-${version}-linux-${arch}/VERSION`],
    { encoding: 'utf8' }
  )
  if (
    !metadata.startsWith(`orcax ${version}\n`) ||
    !metadata.includes(`\ntarget linux-${arch}-glibc\n`)
  ) {
    throw new Error(`Server identity mismatch: ${name}`)
  }
  await rename(file, join(output, name))
  return checksum
}

export async function assemble(input, output, version) {
  await mkdir(output)
  await collectMacs(input, output, version)
  await collectDesktop(
    join(input, 'fork-win-x64'),
    output,
    version,
    'stable.yml',
    ['orcax-windows-setup.exe'],
    true
  )
  const servers = []
  for (const arch of architectures) {
    const suffix = arch === 'arm64' ? '-arm64' : ''
    await collectDesktop(
      join(input, `fork-linux-${arch}`),
      output,
      version,
      `latest-linux${suffix}.yml`,
      [
        `orcax-linux${suffix}.AppImage`,
        `orcax_${version}_${suffix ? 'arm64' : 'amd64'}.deb`,
        `orcax-${version}.${suffix ? 'aarch64' : 'x86_64'}.rpm`
      ],
      false
    )
    servers.push(await collectServer(input, output, version, arch))
  }
  await writeFile(join(output, 'orcax-server-sha256sums.txt'), servers.join(''))
  const { checksums, sha256 } = await inventory(output)
  await writeFile(join(output, 'SHA256SUMS.txt'), checksums)
  return sha256
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const sha256 = await assemble('incoming', 'release', forkVersion())
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, `sha256=${sha256}\n`)
  }
}
