import { useComposerSkills } from '@/components/settings/skills/library/ComposerSkills'
import type { RefObject } from 'react'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import type { QuickSubmitOptions } from './composer-state/submission/quick-creation-request'
import { useComposerGroups } from './composer-state/use-composer-groups'
import type { ComposerStateInput } from './composer-state/workspace-target/composer-target-store'
import { buildComposerCardProps } from './composer-state/card-projection/composer-card-props'
import {
  composerSnapshotSource,
  readComposerFilled,
  type ComposerFilled,
  type ComposerSnapshotSource
} from './composer-state/composer-choices'
import type { ParentBranchPrefill } from './composer-state/workspace-start-point/parent-branch-start-point'
import type {
  ComposerCardActionProps,
  ComposerCardSourceProps
} from './composer-state/card-projection/composer-card-contract'

export type ComposerCardProps = ComposerCardSourceProps &
  ComposerCardActionProps & { skillSelection?: React.ReactNode }

export type UseComposerStateResult = {
  cardProps: ComposerCardProps
  composerRef: RefObject<HTMLDivElement | null>
  nameInputRef: RefObject<HTMLInputElement | null>
  submitQuick: (agent: TuiAgent | null, options?: QuickSubmitOptions) => Promise<void>
  createDisabled: boolean
  prompt: { value: string; onChange: (value: string) => void }
  parentBranchPrefill?: ParentBranchPrefill
  snapshotSource: ComposerSnapshotSource
  /** Reads refs, so only from an effect or event. */
  readFilled: () => ComposerFilled
  hasStoppedForSetup: boolean
  selectAddedProjectGroup: (groupId: string) => boolean
  selectAddedProjectRepo: (repoId: string) => void
}

export function useComposerState(options: ComposerStateInput): UseComposerStateResult {
  const groups = useComposerGroups(options)
  const { cardProps: builtCardProps, createDisabled } = buildComposerCardProps(groups)
  const { skillSelection, librarySkillIds } = useComposerSkills(builtCardProps)
  const cardProps: ComposerCardProps = { ...builtCardProps, skillSelection }
  return {
    cardProps,
    composerRef: groups.asyncComposerState.composerRef,
    nameInputRef: groups.asyncComposerState.nameInputRef,
    submitQuick: (agent, options) =>
      groups.quickSubmitAction.submitQuick(agent, { ...options, librarySkillIds }),
    createDisabled,
    prompt: {
      value: groups.sourceContextState.agentPrompt,
      onChange: groups.sourceContextState.setAgentPrompt
    },
    parentBranchPrefill: groups.workspaceIdentityState.parentBranchPrefill,
    snapshotSource: composerSnapshotSource(groups),
    readFilled: () => readComposerFilled(groups),
    hasStoppedForSetup: groups.asyncComposerState.hasStoppedForSetup,
    selectAddedProjectRepo: groups.branchStartPointActions.selectAddedProjectRepo,
    selectAddedProjectGroup: groups.projectTargetActions.selectAddedProjectGroup
  }
}
