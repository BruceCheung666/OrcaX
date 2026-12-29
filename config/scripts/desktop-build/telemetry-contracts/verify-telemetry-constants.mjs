#!/usr/bin/env node

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { extractFile, listPackage, statFile } from '@electron/asar'

// The optional PostHog MCP integration is unrelated to product analytics.
const forbidden = [
  'posthog-node',
  'posthog-js',
  '@posthog/',
  'ORCA_POSTHOG_WRITE_KEY',
  'ORCA_DIAGNOSTICS_TOKEN_URL',
  '.i.posthog.com',
  'orca.dev/diagnostics/token',
  'orca.dev/v1/feedback',
  'diagnostics:uploadBundle',
  'crashReports:submit',
  'feedback:submit',
  'telemetry:setOptIn',
  'telemetry:track'
]

function findAsar(rootDir) {
  // Verify every platform and architecture even when they share a JavaScript build.
  const matches = []
  const stack = [rootDir]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        stack.push(fullPath)
      } else if (entry.isFile() && entry.name === 'app.asar') {
        matches.push(fullPath)
      }
    }
  }
  return matches
}

const distDir = process.argv[2] ?? 'dist'
if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
  console.error(`::error::dist directory not found at ${distDir}`)
  process.exit(1)
}

const asarMatches = findAsar(distDir)
if (asarMatches.length === 0) {
  console.error(`::error::could not locate app.asar under ${distDir}`)
  process.exit(1)
}
for (const archive of asarMatches) {
  let mainChunks = 0
  let checked = 0
  for (const entry of listPackage(archive)) {
    const file = entry.replace(/^[\\/]+/, '')
    const normalized = file.replaceAll('\\', '/')
    if (/^node_modules\/(?:posthog-node|posthog-js|@posthog)\//.test(normalized)) {
      throw new Error(`Unexpected telemetry dependency in ${archive}: ${normalized}`)
    }
    if (!/^out\/.*\.[cm]?js(?:\.br)?$/.test(normalized)) {
      continue
    }
    // afterPack prunes unused unpacked shared modules without rewriting the ASAR index.
    if (
      normalized.startsWith('out/shared/') &&
      normalized.endsWith('.js') &&
      statFile(archive, file).unpacked &&
      !statSync(join(`${archive}.unpacked`, file), { throwIfNoEntry: false })
    ) {
      continue
    }
    if (normalized.startsWith('out/main/')) {
      mainChunks++
    }
    // Mobile Web can ship only the Brotli copy of a chunk.
    const bytes = extractFile(archive, file)
    const source = (normalized.endsWith('.br') ? brotliDecompressSync(bytes) : bytes).toString(
      'utf8'
    )
    checked++
    const marker = forbidden.find((value) => source.includes(value))
    if (marker) {
      throw new Error(`Unexpected telemetry or upload marker in ${archive}/${file}: ${marker}`)
    }
  }
  if (!mainChunks) {
    throw new Error(`No main process JavaScript found in ${archive}`)
  }
  console.log(`Verified ${checked} JavaScript files for local diagnostics in ${archive}`)
}
