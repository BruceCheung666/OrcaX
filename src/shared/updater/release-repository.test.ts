import { expect, it } from 'vitest'
import { hasOnlyReleaseAssets, releaseTagFromUrl } from './release-repository'

it('keeps release tags and all installer paths inside the fork, even on the same GitHub host', () => {
  const upstream = 'https://github.com/stablyai/orca/releases'
  const foreignAsset = `${upstream}/download/v1.4.311/Orca.exe`
  const files = [{ url: 'Orca.exe' }]

  expect(releaseTagFromUrl('https://github.com/brucecheung666/orcax/releases/tag/v1.4.311')).toBe(
    'v1.4.311'
  )
  expect(releaseTagFromUrl(`${upstream}/tag/v1.4.311`)).toBeNull()
  expect(hasOnlyReleaseAssets({ files, path: 'Orca.exe' })).toBe(true)
  expect(hasOnlyReleaseAssets({ files: [...files, { url: foreignAsset }] })).toBe(false)
  expect(
    hasOnlyReleaseAssets({ files, path: '/stablyai/orca/releases/download/v1.4.311/Orca.exe' })
  ).toBe(false)
  expect(hasOnlyReleaseAssets({ files, packages: { x64: { path: foreignAsset } } })).toBe(false)
})
