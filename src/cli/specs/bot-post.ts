import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
export const TEXT_FILE = 'Use --text-file <path> for multiline text. Pass - to read from stdin.'

export const BOT_POST_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['bot', 'post'],
    summary: "Post a message to this bot's owner in their paired Feishu, Telegram or iMessage DM",
    usage:
      'orca bot post --to owner (--text <text> | --text-file <path|->) [--bot <name>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'to', 'text', 'text-file', 'bot'],
    notes: ["Run from a bot's chat, or name the bot with --bot.", TEXT_FILE]
  }
]
