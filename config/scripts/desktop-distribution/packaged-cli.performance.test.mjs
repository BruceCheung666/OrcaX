import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'

describe.skipIf(process.platform === 'win32').each(['darwin', 'linux'])(
  '%s packaged CLI',
  (platform) => {
    function fixture() {
      const home = realpathSync(mkdtempSync(join(tmpdir(), 'orca-cli-')))
      onTestFinished(() => rmSync(home, { recursive: true, force: true }))
      const mac = platform === 'darwin'
      const app = mac ? join(home, 'OrcaX.app', 'Contents') : join(home, 'OrcaX')
      const resources = join(app, mac ? 'Resources' : 'resources')
      const source = mac ? 'orca' : 'orca-ide'
      const launcher = join(resources, 'bin', 'orcax')
      const electron = join(app, mac ? 'MacOS/OrcaX' : 'orcax')
      const metadata = join(resources, 'app.asar.unpacked/out/package.json')
      for (const file of [launcher, electron, metadata]) {
        mkdirSync(dirname(file), { recursive: true })
      }
      copyFileSync(`resources/${platform}/bin/${source}`, launcher)
      writeFileSync(electron, '#!/bin/sh\necho electron\n', { mode: 0o755 })
      writeFileSync(metadata, '{"version":"1.2.3"}\n')
      const custom = join(home, 'custom profile')
      const config = join(home, mac ? 'Library/Application Support' : '.config')
      const run = (publicProfile) =>
        spawnSync('bash', ['-x', launcher, 'status'], {
          env: {
            HOME: home,
            PATH: process.env.PATH,
            ORCA_USER_DATA_PATH: custom,
            ORCAX_USER_DATA_PATH: publicProfile,
            ORCA_BACKGROUND_LAUNCH: '1'
          },
          encoding: 'utf8'
        })
      return { resources, metadata, custom, config, run }
    }

    // #69472 made ordinary CLI calls read package metadata even without a Bun installation.
    it('skips version and marker probes without a Bun runtime directory', () => {
      const { metadata, run } = fixture()
      const { stdout, stderr, status } = run()
      expect(status).toBe(0)
      expect(stdout.trim()).toBe('electron')
      expect(stderr).not.toContain(metadata)
      expect(stderr).not.toContain('.cli-enabled')
    })

    function install(profile, output) {
      const runtime = join(profile, 'runtime/bun-aot/1.2.3')
      mkdirSync(runtime, { recursive: true })
      writeFileSync(join(runtime, '.cli-enabled'), '1\n')
      writeFileSync(join(runtime, 'orca-runtime'), `#!/bin/sh\necho "${output}"\n`, { mode: 0o755 })
    }

    it('reads the version once and falls back to the OrcaX runtime', () => {
      const { custom, config, run } = fixture()
      mkdirSync(join(custom, 'runtime/bun-aot'), { recursive: true })
      install(join(config, 'orcax'), '$@')
      const { stdout, stderr, status } = run()
      expect(status).toBe(0)
      expect(stdout.trim()).toBe('--orca-internal-child cli status')
      expect(stderr.match(/read_packaged_version /g)).toHaveLength(1)
    })

    it('avoids default directory probes when the custom runtime works', () => {
      const { custom, run } = fixture()
      install(custom, 'inherited')
      const profile = join(custom, 'override')
      install(profile, 'custom')
      const { stdout, stderr } = run(profile)
      expect(stdout.trim()).toBe('custom')
      expect(stderr.match(/ -d .*\/runtime\/bun-aot/g)).toHaveLength(1)
    })

    // #70680: the runtime lives in the profile and cannot locate the app's resources itself.
    it('names the app root for the runtime', () => {
      const { resources, custom, run } = fixture()
      install(custom, '$ORCA_CLI_APP_ROOT')
      expect(run().stdout.trim()).toBe(join(resources, 'app.asar.unpacked'))
    })

    it('does not execute the original application’s runtime', () => {
      const { config, run } = fixture()
      install(join(config, 'orca'), 'foreign')
      install(join(config, 'Orca'), 'foreign')
      const { status, stdout } = run()
      expect(status).toBe(0)
      expect(stdout.trim()).toBe('electron')
    })
  }
)
