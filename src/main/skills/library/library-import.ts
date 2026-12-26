import { createHash, randomUUID } from 'node:crypto'
import { copyFile, lstat, mkdir, mkdtemp, opendir, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { parsePluginGitInstallInput } from '../../../shared/plugins/installation/plugin-git-install-input'
import { declaredSkillMetadata } from '../../../shared/skills/discovery/skill-metadata'
import type {
  LibraryCandidate,
  LibraryEntry,
  LibraryImport,
  LibrarySource
} from '../../../shared/skills/library/skill-library'
import {
  validateSkillPackageName,
  validateSkillPackagePath
} from '../../../shared/skills/packages/skill-package-manifest'
import {
  observeSkillPackage,
  type ObservedSkillPackage
} from '../package-archive/skill-package-identity'
import { changeLibrary, readLibrary } from './library-store'

function exactDigest(observed: ObservedSkillPackage): string {
  return createHash('sha256')
    .update(
      JSON.stringify(observed.files.map((file) => [file.path, file.executable, file.exactSha256]))
    )
    .digest('hex')
}

async function inspect(directory: string): Promise<ObservedSkillPackage> {
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error('Invalid skill directory')
  }
  const contents = await observeSkillPackage(
    directory,
    undefined,
    undefined,
    undefined,
    process.platform,
    false,
    async (path) => basename(path) === '.git'
  )
  for (const file of contents.files) {
    validateSkillPackagePath(file.path)
    if (file.path.toLowerCase().endsWith('/skill.md')) {
      throw new Error(`Nested SKILL.md in ${directory}`)
    }
  }
  return contents
}

function countImportBytes(previous: number, observed: ObservedSkillPackage): number {
  const bytes = observed.files.reduce((sum, file) => sum + file.size, previous)
  if (bytes > 128 * 1024 * 1024) {
    throw new Error('Import exceeds 128 MiB')
  }
  return bytes
}

export async function copyVerifiedSkill(
  source: string,
  destination: string,
  digest: string,
  previousBytes = 0
): Promise<number> {
  const observed = await inspect(source)
  const bytes = countImportBytes(previousBytes, observed)
  if (exactDigest(observed) !== digest) {
    throw new Error('Skill changed since preview')
  }
  await mkdir(destination, { mode: 0o700 })
  for (const file of observed.files) {
    const path = join(destination, file.path)
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    await copyFile(join(source, file.path), path)
  }
  if (exactDigest(await inspect(destination)) !== digest) {
    throw new Error('Skill changed during copy')
  }
  return bytes
}

// Unlike installed-agent discovery, imports never traverse linked directories.
async function findDirectories(root: string): Promise<string[]> {
  const result: string[] = []
  let remaining = 12000
  async function visit(path: string, depth: number): Promise<void> {
    const children: string[] = []
    for await (const item of await opendir(path)) {
      if (--remaining < 0 || result.length >= 128) {
        throw new Error('Too many files. Select a smaller skill folder.')
      }
      if (item.name === 'SKILL.md' && item.isFile()) {
        result.push(path)
        return
      }
      if (depth < 8 && item.isDirectory() && !['.git', 'node_modules'].includes(item.name)) {
        children.push(join(path, item.name))
      }
    }
    for (const child of children.sort()) {
      await visit(child, depth + 1)
    }
  }
  await visit(root, 0)
  return result
}

async function fromSource<T>(
  source: LibrarySource,
  commit: string | undefined,
  readSource: (directory: string, commit?: string) => Promise<T>
): Promise<T> {
  if (source.kind === 'directory') {
    if (!isAbsolute(source.location) || commit) {
      throw new Error('Choose an absolute folder path on the selected host')
    }
    return readSource(await realpath(source.location))
  }
  const parsed = parsePluginGitInstallInput(source.location)
  if (!parsed.ok || source.location.includes('?')) {
    throw new Error('Use a Git HTTPS or SSH repository URL without credentials')
  }
  const destination = await mkdtemp(join(tmpdir(), 'orcax-library-'))
  try {
    const { checkoutPluginGitSource } =
      await import('../../plugins/installation/plugin-git-repository')
    const sha = await checkoutPluginGitSource({
      url: parsed.url,
      ref: commit ?? parsed.ref,
      workingDirectory: tmpdir(),
      destination
    })
    if (commit && commit !== sha) {
      throw new Error('Git commit changed. Preview again.')
    }
    return await readSource(await realpath(destination), sha)
  } finally {
    await rm(destination, { recursive: true, force: true })
  }
}

async function candidates(
  root: string,
  source: LibrarySource,
  commit?: string,
  updateId?: string
): Promise<LibraryCandidate[]> {
  return fromSource(source, commit, async (directory, sha) => {
    const { entries } = await readLibrary(root)
    const items: LibraryCandidate[] = []
    let bytes = 0
    for (const folder of await findDirectories(directory)) {
      const relativePath = relative(directory, folder).split(sep).join('/')
      if (updateId && !entries.some((e) => e.id === updateId && e.relativePath === relativePath)) {
        continue
      }
      const contents = await inspect(folder)
      bytes = countImportBytes(bytes, contents)
      const document = await readFile(join(folder, 'SKILL.md'))
      const expected = contents.files.find((file) => file.path === 'SKILL.md')
      if (createHash('sha256').update(document).digest('hex') !== expected?.exactSha256) {
        throw new Error('Skill changed during preview')
      }
      const markdown = document.toString('utf8')
      const metadata = declaredSkillMetadata(markdown)
      if (!metadata) {
        throw new Error(`Missing skill name or description in ${relativePath || 'SKILL.md'}`)
      }
      validateSkillPackageName(metadata.name)
      const previous = entries.find((e) => e.name === metadata.name)
      if (updateId && previous?.id !== updateId) {
        throw new Error('Updated skill name changed. Import as a new skill.')
      }
      items.push({
        source,
        relativePath,
        name: metadata.name,
        description: metadata.description.slice(0, 4096),
        ...(sha ? { commit: sha } : {}),
        digest: exactDigest(contents),
        markdown: markdown.length > 16384 ? `${markdown.slice(0, 16384)}…` : markdown,
        files: contents.files.map((f) => f.path),
        ...(previous ? { previous } : {})
      })
    }
    return items
  })
}
export async function previewLibrary(
  root: string,
  request: { source: LibrarySource; updateId?: string }
): Promise<LibraryCandidate[]> {
  return candidates(root, request.source, undefined, request.updateId)
}

export async function importLibrary(root: string, input: LibraryImport): Promise<void> {
  if (input.source.kind === 'git' && !input.commit) {
    throw new Error('Preview the repository first')
  }
  const revisions: string[] = []
  const retired: string[] = []
  try {
    const staged = await fromSource(input.source, input.commit, async (directory, sha) => {
      const next: LibraryEntry[] = []
      const objects = join(root, 'objects')
      await mkdir(objects, { recursive: true, mode: 0o700 })
      let bytes = 0
      for (const choice of input.choices) {
        validateSkillPackageName(choice.name)
        if (next.some((e) => e.name === choice.name)) {
          throw new Error('Choose one version of each skill')
        }
        if (choice.relativePath) {
          validateSkillPackagePath(choice.relativePath)
        }
        const folder = join(directory, choice.relativePath)
        if ((await realpath(folder)) !== folder) {
          throw new Error('Linked skill paths cannot be imported')
        }
        const revision = randomUUID()
        const target = join(objects, revision)
        revisions.push(target)
        bytes = await copyVerifiedSkill(folder, target, choice.digest, bytes)
        const metadata = declaredSkillMetadata(await readFile(join(target, 'SKILL.md'), 'utf8'))
        if (!metadata || metadata.name !== choice.name) {
          throw new Error('Skill changed. Preview again.')
        }
        next.push({
          name: metadata.name,
          description: metadata.description.slice(0, 4096),
          source: input.source,
          relativePath: choice.relativePath,
          ...(sha ? { commit: sha } : {}),
          digest: choice.digest,
          revision,
          id: randomUUID()
        })
      }
      return next
    })
    await changeLibrary(root, (state) => {
      for (const [i, entry] of staged.entries()) {
        const previous = state.entries.find((e) => e.name === entry.name)
        if (previous?.revision !== input.choices[i]!.previousRevision) {
          throw new Error('Library changed. Preview again.')
        }
        if (previous) {
          retired.push(previous.revision)
          state.entries[state.entries.indexOf(previous)] = { ...entry, id: previous.id }
        } else {
          state.entries.push(entry)
        }
      }
    })
  } catch (error) {
    await Promise.all(revisions.map((path) => rm(path, { recursive: true, force: true })))
    throw error
  }
  await Promise.all(
    retired.map((id) =>
      rm(join(root, 'objects', id), { recursive: true, force: true }).catch(() => undefined)
    )
  )
}

export async function removeLibraryEntry(
  root: string,
  entry: Pick<LibraryEntry, 'id' | 'revision'>
): Promise<void> {
  await changeLibrary(root, (state) => {
    if (!state.entries.some((e) => e.id === entry.id && e.revision === entry.revision)) {
      throw new Error('Skill changed. Refresh the list.')
    }
    state.entries = state.entries.filter((e) => e.id !== entry.id)
    for (const table of [state.defaults, state.workspaces]) {
      for (const [key, ids] of Object.entries(table)) {
        table[key] = ids.filter((id) => id !== entry.id)
        if (!table[key].length) {
          delete table[key]
        }
      }
    }
  })
  await rm(join(root, 'objects', entry.revision), { recursive: true, force: true }).catch((error) =>
    console.warn('[skill-library] Unable to clean up old revision', error)
  )
}
