import type { CodexProfile } from './codex-profiles'

export type CodexProfileToolRequest =
  | { action: 'inspect'; path: string }
  | { action: 'read'; id: string }
  | { action: 'link'; path: string; binding: string }
  | {
      action: 'create'
      path: string
      provider: string
      model: string
      baseUrl: string
      apiKeyEnv: string
    }
  | { action: 'models'; id: string; baseUrl: string; binding?: string; apiKeyEnv: string }

export type CodexProfileToolProblem =
  | 'directory'
  | 'occupied'
  | 'duplicate'
  | 'config'
  | 'credentials'
  | 'changed'
  | 'models'
  | 'unavailable'

export type CodexProfileToolResult =
  | { problem: CodexProfileToolProblem }
  | { profile: CodexProfile; path: string }
  | { models: string[] }
