import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import {
  buildTwinR2Keys,
  verifyAppUpdateYmlContent,
  verifyAsarPackageJson
} from './verify-windows-azure-twin.mjs'
const require = createRequire(import.meta.url)
const { buildElectronBuilderExtraMetadata } = require('./windows-pe-short-version.cjs')

describe('verify-windows-azure-twin', () => {
  it('requires dual bridge publisherName list in packaged app-update.yml', () => {
    const dualYaml = [
      'owner: BruceCheung666',
      'repo: OrcaX',
      'provider: github',
      'releaseType: draft',
      'publisherName:',
      '  - SignPath Foundation',
      '  - Lovecast Inc. d/b/a Stably AI'
    ].join('\n')
    expect(verifyAppUpdateYmlContent(dualYaml).publisherName).toEqual([
      'SignPath Foundation',
      'Lovecast Inc. d/b/a Stably AI'
    ])

    const upstreamYaml = dualYaml.replace(
      'owner: BruceCheung666\nrepo: OrcaX',
      'owner: stablyai\nrepo: orca'
    )
    expect(() => verifyAppUpdateYmlContent(upstreamYaml)).toThrow(/unexpected publish target/)

    const azureOnlyYaml = dualYaml.replace('  - SignPath Foundation\n', '')
    expect(() => verifyAppUpdateYmlContent(azureOnlyYaml)).toThrow(/publisherName mismatch/)
  })

  it('computes isolated R2 paths and rejects non-stable release tags', () => {
    expect(buildTwinR2Keys({ mode: 'release', tag: 'v1.4.311' })).toEqual({
      exeName: 'orcax-windows-setup.exe',
      versionedExeKey: 'releases/v1.4.311/azure/orcax-windows-setup.exe',
      latestExeKey: 'latest/azure/orcax-windows-setup.exe',
      versionedMetaKey: 'releases/v1.4.311/azure/release.json',
      latestMetaKey: 'latest/azure/release.json'
    })

    expect(buildTwinR2Keys({ mode: 'test', runId: '49252973114' })).toEqual({
      exeName: 'orcax-windows-setup.exe',
      versionedExeKey: 'test/azure-twin/49252973114/orcax-windows-setup.exe',
      latestExeKey: null,
      versionedMetaKey: 'test/azure-twin/49252973114/metadata.json',
      latestMetaKey: null
    })

    expect(() => buildTwinR2Keys({ mode: 'release', tag: 'v1.4.311-rc.1' })).toThrow(
      /non-stable release tag/
    )
  })

  it('validates Windows signing metadata in the packaged manifest', () => {
    const azureMeta = buildElectronBuilderExtraMetadata({
      packageVersion: '1.4.311',
      isWindowsBuild: true,
      windowsSigningProvider: 'azure'
    })
    expect(azureMeta.orcaSigningProvider).toBe('azure')
    expect(
      verifyAsarPackageJson(
        { version: '1.4.311', ...azureMeta },
        { expectedVersion: '1.4.311', expectedSigningProvider: 'azure' }
      ).orcaSigningProvider
    ).toBe('azure')

    expect(
      buildElectronBuilderExtraMetadata({
        packageVersion: '1.4.311',
        isWindowsBuild: true,
        windowsSigningProvider: 'signpath'
      }).orcaSigningProvider
    ).toBe('signpath')

    expect(
      buildElectronBuilderExtraMetadata({
        packageVersion: '1.4.311',
        isWindowsBuild: true
      }).orcaSigningProvider
    ).toBe('unsigned')

    expect(
      buildElectronBuilderExtraMetadata({
        packageVersion: '1.4.311',
        isWindowsBuild: false,
        windowsSigningProvider: 'azure'
      }).orcaSigningProvider
    ).toBeUndefined()

    expect(() =>
      buildElectronBuilderExtraMetadata({
        packageVersion: '1.4.311',
        isWindowsBuild: true,
        windowsSigningProvider: 'bogus'
      })
    ).toThrow(/Invalid ORCA_WINDOWS_SIGNING_PROVIDER/)
  })
})
