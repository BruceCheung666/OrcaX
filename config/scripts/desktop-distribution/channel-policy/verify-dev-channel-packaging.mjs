#!/usr/bin/env node
// Verify the checked-out ref embeds the same release source the workflow targets.

import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const { owner, repo } = require('../../../../src/shared/updater/release-target.json')
const releaseRepo = `${owner}/${repo}`

const CHANNEL_VERSION_ENV = {
  hourly: 'ORCA_HOURLY_BUILD_VERSION',
  adhoc: 'ORCA_ADHOC_BUILD_VERSION'
}

export function collectDevChannelPackagingProblems({ channel, platform, config, env }) {
  const problems = []
  if (!Object.hasOwn(CHANNEL_VERSION_ENV, channel)) {
    return [
      `Unknown dev channel "${channel}"; expected one of ${Object.keys(CHANNEL_VERSION_ENV).join(', ')}.`
    ]
  }

  const target = `${config.publish?.owner}/${config.publish?.repo}`
  if (config.publish?.provider !== 'github' || target !== releaseRepo) {
    problems.push(`Expected GitHub release target "${releaseRepo}", got "${target}".`)
  }
  const workflowRepo = env[`${channel.toUpperCase()}_REPO`]
  if (workflowRepo && workflowRepo !== releaseRepo) {
    problems.push(
      `Workflow target "${workflowRepo}" differs from the updater target "${releaseRepo}".`
    )
  }

  if (config.publish?.releaseType !== 'prerelease') {
    problems.push(
      `publish.releaseType is "${config.publish?.releaseType}" but dev-channel builds must publish as "prerelease".`
    )
  }

  // Why version too: `extraMetadata.version` is what stamps the tag the workflow
  // already created. A config that dropped it would package package.json's
  // version and upload into the wrong release entirely.
  const expectedVersion = env[CHANNEL_VERSION_ENV[channel]]
  if (expectedVersion && config.extraMetadata?.version !== expectedVersion) {
    problems.push(
      `extraMetadata.version is "${config.extraMetadata?.version}" but the workflow computed "${expectedVersion}".`
    )
  }

  if (platform === 'win32') {
    // The one that silently breaks updates rather than failing the build: a dev
    // build that advertises a publisherName can never install its own channel's
    // next build, because electron-updater verifies against the name baked into
    // the installed app.
    if (config.win?.verifyUpdateCodeSignature !== false) {
      problems.push(
        'win.verifyUpdateCodeSignature must be false for unsigned dev builds, or electron-updater will Authenticode-verify every installer this build downloads and reject all of them.'
      )
    }
    if (config.win?.signtoolOptions?.publisherName != null) {
      problems.push(
        `win.signtoolOptions.publisherName is set to "${config.win.signtoolOptions.publisherName}" on an unsigned dev build; it must be absent.`
      )
    }
  }

  if (platform === 'linux') {
    if (config.forceCodeSigning === true) {
      problems.push('forceCodeSigning must not be enabled on Linux dev builds.')
    }
    const expectedAppImageName =
      env.ORCA_LINUX_ARM64_RELEASE === '1' ? 'orcax-linux-arm64.${ext}' : 'orcax-linux.${ext}'
    if (config.appImage?.artifactName !== expectedAppImageName) {
      problems.push(
        `appImage.artifactName is "${config.appImage?.artifactName}" but expected "${expectedAppImageName}".`
      )
    }
  }

  return problems
}

function parseArgs(argv) {
  const args = {}
  for (const entry of argv) {
    const match = /^--([^=]+)=(.*)$/.exec(entry)
    if (match) {
      args[match[1]] = match[2]
    }
  }
  return args
}

function main() {
  const { channel, platform = process.platform } = parseArgs(process.argv.slice(2))
  if (!channel) {
    console.error(
      'Usage: verify-dev-channel-packaging.mjs --channel=<hourly|adhoc> [--platform=win32|linux]'
    )
    process.exit(1)
  }
  const config = require(resolve(import.meta.dirname, '../../../electron-builder.config.cjs'))
  const problems = collectDevChannelPackagingProblems({
    channel,
    platform,
    config,
    env: process.env
  })
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`::error::${problem}`)
    }
    process.exit(1)
  }
  console.log(
    `Dev-channel packaging verified: ${channel} on ${platform} → ${releaseRepo} @ ${config.extraMetadata?.version}`
  )
}

// Why the guard: the test imports the pure collector without running the CLI.
// pathToFileURL, not a `file://` template: this also runs on Windows, where a
// drive-letter path does not concatenate into a valid URL.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
