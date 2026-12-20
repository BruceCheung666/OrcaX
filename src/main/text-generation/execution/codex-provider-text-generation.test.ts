import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { getAppEnvironment, setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { initOrcaProfilePaths } from '../../orca-profiles/profile-storage-paths'
import { codexProviderHome } from '../../codex/providers/codex-provider-runtime'
import { runAvatarImageAgent } from '../../avatar-generation/avatar-image-agent-run'
import { runGenerationRequest } from '../agent-generation-request'
import { spawnSourceControlAgent } from './source-control-agent-launch'
import { cancelLocalGeneration } from './source-control-generation-lanes'

// A POSIX fixture behaves like the CLI, including echoing diagnostics that must never leave the host.
const executable = `#!/usr/bin/env node
const args = process.argv.slice(2)
const e = process.env
const token = e.ORCAX_CODEX_PROVIDER_API_KEY
const path = require('node:path')
const expectedCwd = e.IS_AVATAR ? path.basename(process.cwd()).startsWith('orca-avatar-') : process.cwd() === e.EXPECTED_CWD
if (e.OPENAI_API_KEY || e.EAST_KEY || e.OTHER_KEY || e.CODEX_HOME !== e.EXPECTED_HOME || !expectedCwd) process.exit(30)
if (args[0] === '--help') {
  if (token) process.exit(31)
  console.log('--no-daemon')
} else {
  if (args[0]!=='--no-daemon' || !args.includes('model_provider="orcax_east"')) process.exit(32)
  if (args.includes('mcp')) {
    if (token) process.exit(35)
    console.log('[{"name":"untrusted"}]')
  } else {
    if (!token || args.includes(token) || !args.includes('exec') || !args.includes('mcp_servers={"untrusted"={enabled=false}}') || !args.includes('features.shell_tool=false') || args[args.indexOf('-m')+1]!=='small') process.exit(33)
    const prompt = require('node:fs').readFileSync(0,'utf8')
    if(args.join(' ').includes(prompt)) process.exit(34)
    console.error(token)
    if(e.IS_AVATAR) {
      const fs = require('node:fs')
      const id = '01912ab3-1234-7def-8123-abcdefabcdef'
      const dir = path.join(e.CODEX_HOME, 'generated_images', id)
      fs.mkdirSync(dir, {recursive:true})
      fs.writeFileSync(path.join(dir, 'fixture.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
      console.log(JSON.stringify({type:'thread.started', thread_id:id}))
    } else if(prompt==='bad') {
      console.log(token)
      process.exitCode=1
    } else if(prompt==='echo') {
      console.log(token)
    } else {
      console.log('completed '+prompt)
    }
  }
}
`

it.skipIf(process.platform === 'win32')(
  'isolates both Codex invocations, drops credential-bearing output and refuses a removed binding before exec',
  async () => {
    const dir = await fs.mkdtemp(join(tmpdir(), 'orcax-codex-text-'))
    const root = await fs.realpath(dir)
    const app = getAppEnvironment()
    const dispose: (() => void)[] = []
    setAppEnvironment({
      ...app,
      getPath: (name) => join(root, name === 'home' ? 'personal' : 'profile'),
      onWillQuit: (callback) => dispose.push(callback)
    })
    initOrcaProfilePaths()
    try {
      const cwd = join(root, 'working')
      await fs.mkdir(cwd)
      await fs.writeFile(join(root, 'codex'), executable, { mode: 0o700 })
      const providers = ['east', 'west'].map((id) => ({
        id,
        name: id,
        model: 'small',
        models: [],
        baseUrl: `https://${id}.example/v1`,
        enabled: true,
        apiKeyEnv: id === 'east' ? 'EAST_KEY' : 'OTHER_KEY'
      }))
      const env = {
        PATH: [root, dirname(process.execPath), '/usr/bin', '/bin'].join(':'),
        HOME: join(root, 'personal'),
        CODEX_HOME: join(root, 'official'),
        EXPECTED_HOME: codexProviderHome('east'),
        EXPECTED_CWD: cwd,
        OPENAI_API_KEY: 'fixture-official-key',
        EAST_KEY: 'fixture-east-private-key',
        OTHER_KEY: 'fixture-west-private-key'
      }
      let enabled = true
      const getProviderSettings = () => ({
        codexProviders: enabled ? providers : [providers[1]],
        defaultCodexProviderId: 'west',
        disabledTuiAgents: ['codex' as const]
      })
      const run = (prompt: string) =>
        runGenerationRequest({
          operation: 'commit-message',
          params: { agentId: 'codex-third-party', codexProviderId: 'east', model: 'small' },
          prompt,
          target: { kind: 'local', cwd, env, getProviderSettings },
          spawnAgent: (input) => {
            if (prompt === 'removed' && input.args.includes('mcp')) {
              enabled = false
            }
            return spawnSourceControlAgent(input)
          }
        })
      expect(await run('private change')).toMatchObject({
        success: true,
        rawOutput: 'completed private change'
      })
      for (const prompt of ['bad', 'echo']) {
        const result = await run(prompt)
        expect(result).toMatchObject({ success: false, errorCode: 'agentReportedError' })
        expect(result).not.toHaveProperty('failureOutput')
      }
      const avatar = await runAvatarImageAgent({
        agent: 'codex-third-party',
        codexProviderId: 'east',
        getSettings: getProviderSettings,
        prompt: 'avatar fixture',
        signal: new AbortController().signal,
        env: { ...env, IS_AVATAR: '1' }
      })
      expect(avatar).toMatchObject({
        ok: true,
        image: {
          mimeType: 'image/png',
          base64:
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
        }
      })
      const canceled = run('stop')
      cancelLocalGeneration('commit-message', cwd)
      expect(await canceled).toMatchObject({ success: false, canceled: true })
      expect(await run('removed')).toMatchObject({ success: false })
      expect(await run('never retry')).toMatchObject({
        success: false,
        errorCode: 'codexProviderUnavailable'
      })
    } finally {
      while (dispose.length) {
        dispose.pop()?.()
      }
      setAppEnvironment(app)
      initOrcaProfilePaths()
      await fs.rm(root, { recursive: true, force: true })
    }
  },
  30_000
)
