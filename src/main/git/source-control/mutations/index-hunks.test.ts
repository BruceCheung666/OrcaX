import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import { applyGitIndexHunk, reviewGitIndexHunks } from './index-hunks'

it('applies only the reviewed hunk to the index, even after an earlier insertion shifts line numbers', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'orca-index-hunks-'))
  const git = async (...args: string[]) => (await gitExecFileAsync(args, { cwd })).stdout
  const filePath = 'order[1].txt'
  const original = 'one\n2\n3\n4\n5\n6\n7\n8\n9\nten\n'
  const working = 'one\nextra\nextra\n2\n3\n4\n5\n6\n7\n8\n9\nTEN\n'
  const file = join(cwd, filePath)
  const unstaged = { filePath, area: 'unstaged' } as const
  const staged = { filePath, area: 'staged' } as const
  try {
    await git('init', '--quiet')
    await git('config', 'core.autocrlf', 'false')
    await git('config', 'core.hooksPath', '.git/no-hooks')
    await writeFile(file, original)
    await writeFile(join(cwd, 'order1.txt'), 'other\n')
    await git('add', '.')
    await git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--no-gpg-sign',
      '-qm',
      'base'
    )
    await writeFile(join(cwd, 'order1.txt'), 'other change\n')
    await writeFile(file, working)
    const { fingerprint } = await reviewGitIndexHunks(cwd, unstaged)
    await applyGitIndexHunk(cwd, { ...unstaged, fingerprint, index: 1 })
    expect(await git('show', ':order[1].txt')).toBe('one\n2\n3\n4\n5\n6\n7\n8\n9\nTEN\n')
    await expect(applyGitIndexHunk(cwd, { ...unstaged, fingerprint, index: 0 })).rejects.toThrow()
    await git('add', '--', ':(literal)order[1].txt')
    const review = await reviewGitIndexHunks(cwd, staged)
    await applyGitIndexHunk(cwd, { ...staged, fingerprint: review.fingerprint, index: 1 })
    expect(await git('show', ':order[1].txt')).toBe(
      'one\nextra\nextra\n2\n3\n4\n5\n6\n7\n8\n9\nten\n'
    )
    expect(await git('show', ':order1.txt')).toBe('other\n')
    expect(await readFile(file, 'utf8')).toBe(working)
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})
