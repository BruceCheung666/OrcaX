import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { botAddressArgument, botSendTarget, formatBotRosterEntry } from './bot-roster'
import { quotePosixDoubleQuotedUnlessPlain } from './shell/launch/shell-argument-quoting'

// Bot names keep spaces, quotes, backslashes and `$`; `New bot` is the default.
const names = ['New bot', 'Ops $HOME `echo X`', '@ops', 'a\\b', "it's"]

// Capture argv without executing a real CLI or relying on hyphenated shell function names.
function shArgv(commandLine: string): string[] {
  expect(commandLine.startsWith('orcax ')).toBe(true)
  const args = commandLine.slice('orcax '.length)
  const out = spawnSync('/bin/sh', ['-c', `set -- ${args}; printf '%s\\n' "$@"`], {
    encoding: 'utf8'
  })
  return out.stdout.split('\n').slice(0, -1)
}

describe.skipIf(process.platform === 'win32')('bot names in pasted commands', () => {
  it.each(names)('keeps %s one literal argument', (name) => {
    expect(shArgv(`orcax --bot ${quotePosixDoubleQuotedUnlessPlain(name)}`)).toEqual([
      '--bot',
      name
    ])
    expect(shArgv(`orcax --to ${botAddressArgument(name)}`)).toEqual(['--to', `bot:${name}`])
    expect(shArgv(`orcax ${botSendTarget('bot:x', { name, on: name })}`)).toEqual([
      '--on',
      name,
      '--to',
      'bot:x'
    ])

    const roster = formatBotRosterEntry({
      id: 'bot-1',
      name,
      agent: 'claude',
      paused: false,
      specialty: null,
      linked: [],
      chats: { count: 2, home: true }
    })
    const list = roster.slice(roster.indexOf('list them with: ') + 'list them with: '.length, -1)
    expect(shArgv(list)).toEqual(['bot', 'chats', '--bot', name])
  })
})

describe('quotePosixDoubleQuotedUnlessPlain', () => {
  it('quotes a leading @ and leaves a lone backslash as PowerShell reads it', () => {
    expect(quotePosixDoubleQuotedUnlessPlain('@ops')).toBe('"@ops"')
    expect(quotePosixDoubleQuotedUnlessPlain('a\\b')).toBe('"a\\b"')
  })
})
