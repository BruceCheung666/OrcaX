import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isTuiAgent } from '../../agent-launch/catalog/tui-agent-config'
import { AGENT_PERMISSION_CHOICES } from '../../agent-launch/permissions/tui-agent-permission-choice'
import type { TuiAgent } from '../../agent-launch/catalog/tui-agent'
import { isCodexProfileId, parseCodexProfile } from '../../agent-accounts/codex/codex-profiles'

const Agent = lazyZodSchema(() =>
  z.custom<TuiAgent>((value) => typeof value === 'string' && isTuiAgent(value))
)
const Value = lazyZodSchema(() =>
  z
    .string()
    .max(8 * 1024)
    .refine((value) => !value.includes('\0'), 'Invalid value')
)
const ChoiceValue = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(512)
    .refine((value) => !value.includes('\0'))
)
export const OptionKey = lazyZodSchema(() =>
  ChoiceValue.refine(
    (key) =>
      !['__proto__', 'constructor', 'prototype', 'agentId', 'model', 'permissionMode'].includes(key)
  )
)
export const ChoicePatch = lazyZodSchema(() =>
  z
    .object({
      model: ChoiceValue.nullable().optional(),
      options: z
        .record(OptionKey, ChoiceValue.nullable())
        .refine((value) => Object.keys(value).length <= 32)
        .optional(),
      permissionMode: z.enum([...AGENT_PERMISSION_CHOICES, 'default']).optional()
    })
    .strict()
)
const Name = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(256)
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Invalid variable name')
)

export const AgentLaunchSettingsMutation = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z
      .object({
        type: z.literal('save-codex-profile'),
        create: z.boolean(),
        profile: z
          .object({
            id: z.string(),
            name: z.string(),
            model: z.string(),
            baseUrl: z.string(),
            apiKeyEnv: z.string(),
            models: z.array(z.string()).max(128).optional(),
            linked: z
              .object({
                provider: z.string(),
                credentials: z.enum(['env', 'auth-json']),
                configModel: z.string(),
                binding: z.string()
              })
              .strict()
              .optional()
          })
          .strict()
          .refine((value) => 'profile' in parseCodexProfile(value))
      })
      .strict(),
    z
      .object({ type: z.literal('remove-codex-profile'), id: z.custom<string>(isCodexProfileId) })
      .strict(),
    z
      .object({
        type: z.literal('default'),
        agent: z.union([Agent, z.literal('blank'), z.null()]),
        setupOnly: z.boolean().optional()
      })
      .strict(),
    z.object({ type: z.literal('availability'), agent: Agent, enabled: z.boolean() }).strict(),
    z
      .object({
        type: z.literal('permissions'),
        mode: z.enum(['manual', 'yolo', 'auto']),
        agent: Agent.optional(),
        exceptAuto: z.literal(true).optional(),
        syncNativeChat: z.literal(true).optional()
      })
      .strict(),
    z
      .object({
        type: z.literal('permission'),
        choice: z.enum([...AGENT_PERMISSION_CHOICES, 'default']),
        agent: Agent.optional(),
        withoutAuto: z.literal(true).optional()
      })
      .strict(),
    // A new permission choice value needs seed.v2: an unknown choice rejects the whole seed on older hosts.
    z
      .object({
        type: z.literal('seed-permission'),
        choice: z.enum(AGENT_PERMISSION_CHOICES),
        // Agents this host doesn't know are dropped by the host, not refused.
        overrides: z
          .record(z.string().max(64), z.enum(AGENT_PERMISSION_CHOICES))
          .refine((value) => Object.keys(value).length <= 128)
      })
      .strict(),
    z
      .object({
        type: z.literal('launch-choices'),
        agent: Agent,
        patch: ChoicePatch.optional(),
        userArgs: Value.optional()
      })
      .strict()
      .refine((value) => value.patch !== undefined || value.userArgs !== undefined),
    z.object({ type: z.literal('command'), agent: Agent, value: Value }).strict(),
    z.object({ type: z.literal('arguments'), agent: Agent, value: Value }).strict(),
    z.object({ type: z.literal('user-arguments'), agent: Agent, value: Value }).strict(),
    z
      .object({ type: z.literal('environment-set'), agent: Agent, name: Name, value: Value })
      .strict(),
    z.object({ type: z.literal('environment-remove'), agent: Agent, name: Name }).strict()
  ])
)

export const CodexProfileTool = lazyZodSchema(() => {
  const path = z.string().min(1).max(4096)
  const id = z.custom<string>(isCodexProfileId)
  const binding = z.string().regex(/^[a-f0-9]{32}$/)
  const baseUrl = z.string().max(2048)
  const apiKeyEnv = z.string().max(128)
  return z.discriminatedUnion('action', [
    z.object({ action: z.literal('inspect'), path }).strict(),
    z.object({ action: z.literal('read'), id }).strict(),
    z.object({ action: z.literal('link'), path, binding }).strict(),
    z
      .object({
        action: z.literal('create'),
        path,
        provider: z.string().max(64),
        model: z.string().max(128),
        baseUrl,
        apiKeyEnv
      })
      .strict(),
    z
      .object({ action: z.literal('models'), id, baseUrl, apiKeyEnv, binding: binding.optional() })
      .strict()
  ])
})
