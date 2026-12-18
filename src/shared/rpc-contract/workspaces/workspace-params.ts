import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { memberWorktreePath } from '../../workspace/member-worktree-path'
import { WORKSPACE_RESOURCE_MODES } from '../../workspace/workspace'

const sparsePresetId = () => z.string().trim().min(1).max(256)

export function projectMemberWorktreeFields() {
  const path = z.string().refine((value) => memberWorktreePath(value) === value)
  return {
    worktreeSharedPaths: z.array(path).max(256).optional(),
    sparsePresets: z
      .array(
        z.object({
          id: sparsePresetId(),
          name: z.string().trim().min(1).max(80),
          directories: z.array(path).min(1).max(1024),
          createdAt: z.number(),
          updatedAt: z.number()
        })
      )
      .max(128)
      .refine((presets) => new Set(presets.map((preset) => preset.id)).size === presets.length)
      .optional()
  }
}

function resourceSchema() {
  return z
    .object({
      mode: z.enum(WORKSPACE_RESOURCE_MODES).optional(),
      resourceId: z.string().trim().min(1).max(256),
      sparsePresetId: sparsePresetId().optional(),
      branch: z.string().trim().min(1).max(256).optional(),
      baseRef: z.string().trim().min(1).max(256).optional()
    })
    .strict()
    .refine(({ mode, branch, baseRef }) => mode !== 'existing-branch' || (!!branch && !baseRef))
}
export function workspaceTemplatesSchema() {
  return z
    .array(
      z
        .object({
          name: z.string().trim().min(1).max(64),
          resources: z
            .array(
              resourceSchema().refine((entry) => !entry.branch || entry.mode === 'existing-branch')
            )
            .max(128)
        })
        .strict()
    )
    .max(32)
}
function workspaceNaming() {
  return {
    directory: z.string().min(1).max(255).optional(),
    branch: z.string().trim().min(1).max(256).optional()
  }
}

export function workspacePlanSchema() {
  return z
    .object({
      ...workspaceNaming(),
      projectId: z.string().trim().min(1).max(1024).optional(),
      resources: z.array(resourceSchema()).max(128).optional()
    })
    .strict()
    .refine((plan) => plan.resources !== undefined || !!plan.directory || !!plan.branch)
}
const id = () => z.string().trim().min(1).max(1024)
const projectDirectory = () => z.string().min(1).max(4096)
export const WorkspacePreviewParams = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z
      .object({
        kind: z.literal('project'),
        name: z.string().trim().max(256),
        directory: projectDirectory().optional()
      })
      .strict(),
    z
      .object({
        kind: z.literal('workspace'),
        name: z.string().trim().max(256),
        projectId: id(),
        repoId: id(),
        directory: workspaceNaming().directory
      })
      .strict()
  ])
)
export const WorkspaceProjectCreateParams = lazyZodSchema(() =>
  z
    .object({
      name: z.string().trim().min(1).max(256),
      directory: projectDirectory().optional(),
      repoIds: z.array(id()).max(128).optional()
    })
    .strict()
)
export const ProjectSetDirectoryParams = lazyZodSchema(() =>
  z.object({ projectId: id(), directory: projectDirectory() }).strict()
)
export const ProjectResourcesParams = lazyZodSchema(() => z.object({ projectId: id() }).strict())
export const ProjectResourceChangeParams = lazyZodSchema(() =>
  z.discriminatedUnion('action', [
    z.object({ projectId: id(), action: z.literal('add'), repoId: id() }).strict(),
    z.object({ projectId: id(), action: z.literal('remove'), resourceId: id() }).strict()
  ])
)
export const WorkspaceCreateParams = lazyZodSchema(() =>
  z
    .object({
      projectId: id(),
      name: z.string().trim().min(1).max(256),
      ...workspaceNaming(),
      resources: workspacePlanSchema().shape.resources,
      template: z.string().trim().min(1).max(64).optional(),
      clientMutationId: z.string().trim().min(1).max(256).optional()
    })
    .strict()
)
export const WorkspaceListParams = lazyZodSchema(() =>
  z.object({ projectId: id().optional() }).strict()
)
export const WorkspaceShowParams = lazyZodSchema(() => z.object({ workspaceId: id() }).strict())
export const WorkspaceSetArchivedParams = lazyZodSchema(() =>
  z.object({ workspaceId: z.string().uuid(), archived: z.boolean() }).strict()
)
export const WorkspaceMemberChangeParams = lazyZodSchema(() =>
  z
    .object({
      workspaceId: z.string().uuid(),
      resourceId: z.string().trim().min(1).max(256),
      action: z.enum(['attach', 'detach', 'retry']),
      sparsePresetId: sparsePresetId().nullish(),
      branch: z.string().trim().min(1).max(256).nullish(),
      baseRef: z.string().trim().min(1).max(256).nullish(),
      mode: z.enum(WORKSPACE_RESOURCE_MODES).optional()
    })
    .strict()
)
