import { RuntimeClientError } from '../runtime/connection/types'
import { randomUUID } from 'node:crypto'
import {
  getRequiredStringFlag,
  getPresentNonBlankRepeatedStringFlag,
  getPresentNonBlankStringFlag
} from '../arguments/flags'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import type { ProjectResources, Workspace } from '../../shared/workspace/workspace'
import type { Project } from '../../shared/project/project-types'
import { readWorkspacePlan } from './workspace-plan'

function formatWorkspace(workspace: Workspace): string {
  const resources = workspace.members.map(
    (member) =>
      `  ${member.memberId}  ${member.mode ?? member.kind}  ${member.branch ?? ''}  ${member.checkoutPath}`
  )
  const failures =
    workspace.failures?.map((entry) => `  ${entry.resourceId}  ${entry.message}`) ?? []
  return [
    `${workspace.name}  ${workspace.id}  ${workspace.status}`,
    workspace.root,
    ...resources,
    ...failures
  ].join('\n')
}

function formatResources({
  projectId,
  resources,
  templates,
  workspaceRoot
}: ProjectResources): string {
  return [
    projectId,
    ...(workspaceRoot ? [workspaceRoot] : []),
    ...resources.map((member) => `  ${member.id}  ${member.kind}  ${member.displayName}`),
    ...templates.map(
      (template) =>
        `  template  ${template.name}  ${template.resources.map((entry) => entry.resourceId).join(', ')}`
    )
  ].join('\n')
}

function setArchived(archived: boolean): CommandHandler {
  return async ({ flags, client, json }) => {
    const reply = await client.call<{ workspace: Workspace }>('workspace.setArchived', {
      workspaceId: getRequiredStringFlag(flags, 'workspace-id'),
      archived
    })
    printResult(reply, json, ({ workspace }) => formatWorkspace(workspace))
  }
}

export const WORKSPACE_HANDLERS: Record<string, CommandHandler> = {
  'workspace archive': setArchived(true),
  'workspace restore': setArchived(false),
  'project resources': async ({ flags, client, json }) => {
    const reply = await client.call<ProjectResources>('project.resources', {
      projectId: getRequiredStringFlag(flags, 'project')
    })
    printResult(reply, json, formatResources)
  },
  'project member': async ({ flags, client, json }) => {
    const action = getRequiredStringFlag(flags, 'action')
    if (
      (action !== 'add' && action !== 'remove') ||
      flags.has(action === 'add' ? 'member' : 'repo')
    ) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Use --action add --repo <id> or --action remove --member <id>.'
      )
    }
    const reply = await client.call<ProjectResources>('project.changeResource', {
      projectId: getRequiredStringFlag(flags, 'project'),
      action,
      ...(action === 'add'
        ? { repoId: getRequiredStringFlag(flags, 'repo') }
        : { resourceId: getRequiredStringFlag(flags, 'member') })
    })
    printResult(reply, json, formatResources)
  },
  'project create': async ({ flags, client, json }) => {
    const reply = await client.call<{ project: Project }>('project.create', {
      name: getRequiredStringFlag(flags, 'name'),
      directory: getPresentNonBlankStringFlag(flags, 'directory'),
      repoIds: getPresentNonBlankRepeatedStringFlag(flags, 'repo')
    })
    printResult(reply, json, ({ project }) =>
      [
        `${project.displayName}  ${project.id}`,
        ...(project.members ?? []).map((member) => `  ${member.id}  ${member.displayName}`)
      ].join('\n')
    )
  },
  'workspace create': async ({ flags, client, json }) => {
    const plan = readWorkspacePlan(flags)
    const reply = await client.call<{ workspace: Workspace; warning?: string }>(
      'workspace.create',
      {
        projectId: getRequiredStringFlag(flags, 'project'),
        name: getRequiredStringFlag(flags, 'name'),
        directory: getPresentNonBlankStringFlag(flags, 'directory'),
        branch: getPresentNonBlankStringFlag(flags, 'branch'),
        resources: plan?.resources,
        template: getPresentNonBlankStringFlag(flags, 'template'),
        clientMutationId: randomUUID()
      },
      { timeoutMs: 600_000 }
    )
    printResult(reply, json, ({ workspace, warning }) =>
      [formatWorkspace(workspace), warning].filter(Boolean).join('\n')
    )
  },
  'workspace list': async ({ flags, client, json }) => {
    const reply = await client.call<{ workspaces: Workspace[]; truncated: boolean }>(
      'workspace.list',
      { projectId: getPresentNonBlankStringFlag(flags, 'project') }
    )
    printResult(
      reply,
      json,
      ({ workspaces, truncated }) =>
        [...workspaces.map(formatWorkspace), truncated ? 'More workspaces available.' : '']
          .filter(Boolean)
          .join('\n') || 'No workspaces'
    )
  },
  'workspace show': async ({ flags, client, json }) => {
    const reply = await client.call<{ workspace: Workspace }>('workspace.show', {
      workspaceId: getRequiredStringFlag(flags, 'workspace-id')
    })
    printResult(reply, json, ({ workspace }) => formatWorkspace(workspace))
  },
  'workspace member': async ({ flags, client, json }) => {
    const result = await client.call<{ members: { displayName: string }[]; warning?: string }>(
      'workspace.changeMember',
      {
        workspaceId: getRequiredStringFlag(flags, 'workspace-id'),
        resourceId: getRequiredStringFlag(flags, 'member'),
        action: getRequiredStringFlag(flags, 'action'),
        mode: getPresentNonBlankStringFlag(flags, 'mode'),
        branch: getPresentNonBlankStringFlag(flags, 'branch'),
        baseRef: getPresentNonBlankStringFlag(flags, 'base-branch')
      }
    )
    printResult(result, json, ({ members, warning }) =>
      [members.map((entry) => entry.displayName).join(', ') || 'No resources', warning]
        .filter(Boolean)
        .join('\n')
    )
  }
}
