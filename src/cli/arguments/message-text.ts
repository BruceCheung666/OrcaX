import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import { readTextOrFileFlag } from './command-body-input'

type MessageFileReader = (path: string, cwd: string) => Promise<string>

/** A message's words from --text or --text-file <path|->; words that are only blanks post nothing. */
export function readMessageText(
  flags: HandlerContext['flags'],
  cwd: string,
  required: true
): Promise<string>
export function readMessageText(
  flags: HandlerContext['flags'],
  cwd: string,
  required: boolean,
  readFileInput?: MessageFileReader
): Promise<string | undefined>
export async function readMessageText(
  flags: HandlerContext['flags'],
  cwd: string,
  required: boolean,
  readFileInput?: MessageFileReader
): Promise<string | undefined> {
  const text = await readTextOrFileFlag(flags, cwd, 'text', required, readFileInput)
  if (text !== undefined && !text.trim()) {
    throw new RuntimeClientError('invalid_argument', 'The text is empty.')
  }
  return text
}
