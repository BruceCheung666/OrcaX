import { Fragment, useState } from 'react'
import { Text } from 'react-native'
import { TextField } from '../../../components/composer-input/TextField'
import { MobileSwitch } from '../../../components/controls/MobileSwitch'
import { useThemedStyles } from '../../../theme/themed-styles'
import { newWorktreeFormStylesSheet } from './new-worktree-form-styles'
import { workspaceNamingIssue } from '../../../../../src/shared/workspace/naming/workspace-directory'
import { SectionHeader, ListGroup, ListRow } from '../../../components/list/ListGroup'
import { PickerModal } from '../../../components/sheets/PickerModal'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import type { useWorkspaceResources } from '../runtime/use-workspace-resources'
import {
  workspaceTemplateIssue,
  type WorkspaceResourceChoice
} from '../../../../../src/shared/workspace/workspace'

type Picker = NonNullable<ReturnType<typeof useWorkspaceResources>>

export function WorkspaceResourcePicker({
  picker,
  disabled
}: {
  picker: Picker
  disabled: boolean
}) {
  const t = useMobileTranslation()
  const [expanded, setExpanded] = useState(false)
  const [presetMemberId, setPresetMemberId] = useState<string>()
  const { resources, templates, plan, choose } = picker
  const choices = new Map<string, WorkspaceResourceChoice>(
    (plan?.resources ?? resources.map((entry) => ({ resourceId: entry.id }))).map((entry) => [
      entry.resourceId,
      entry
    ])
  )
  const issue = workspaceNamingIssue(plan)
  const styles = useThemedStyles(newWorktreeFormStylesSheet)
  const auto = t('workspace.branchChoice.automaticName', 'Automatic name')
  const existingLabel = t('workspace.branchChoice.existing', 'Existing branch')
  const available = new Map(resources.map((entry) => [entry.id, entry]))
  const presetMember = presetMemberId ? available.get(presetMemberId) : undefined
  const fullCheckout = t('tasks.workspaceOptionPickers.fullCheckout', 'Full checkout')
  const unavailable = t('sourceControl.folder.statusUnavailable', 'Unavailable')
  const sparseTitle = t('tasks.workspaceOptionPickers.sparseCheckoutTitle', 'Sparse Checkout')
  const update = (choice: WorkspaceResourceChoice) =>
    choose(
      [...choices.values()].map((item) => (item.resourceId === choice.resourceId ? choice : item))
    )
  const toggle = (id: string) => {
    const next = new Map(choices)
    if (!next.delete(id)) {
      next.set(id, { resourceId: id })
    }
    choose(resources.flatMap((entry) => next.get(entry.id) ?? []))
  }
  return (
    <>
      <SectionHeader
        title={t('components.newWorktreeProjectTargetFields.resources', 'Resources')}
        trailing={`${choices.size} / ${resources.length}`}
        expanded={expanded}
        onToggle={() => setExpanded(!expanded)}
      />
      {issue && (
        <Text style={styles.errorInline}>
          {issue === 'directory'
            ? t('newWorkspace.naming.invalid', 'Enter a single valid folder name without a path.')
            : t('newWorkspace.naming.invalidBranch', 'Enter a valid Git branch name.')}
        </Text>
      )}
      {expanded && (
        <>
          {picker.namingSupported && (
            <>
              {picker.workspaceRoot && (
                <Text numberOfLines={1} ellipsizeMode="middle" style={styles.fieldLabel}>
                  {picker.workspaceRoot}
                </Text>
              )}
              <TextField
                label={t('newWorkspace.naming.directory', 'Workspace directory')}
                editable={!disabled}
                autoCapitalize="none"
                autoCorrect={false}
                monospace
                placeholder={auto}
                value={plan?.directory ?? ''}
                onChangeText={(value) => choose(plan?.resources, { directory: value || undefined })}
              />
              {picker.showBranch && (
                <TextField
                  label={t('newWorkspace.naming.branch', 'Default new branch')}
                  editable={!disabled}
                  autoCapitalize="none"
                  autoCorrect={false}
                  monospace
                  placeholder={auto}
                  maxLength={256}
                  value={plan?.branch ?? ''}
                  onChangeText={(value) => choose(plan?.resources, { branch: value || undefined })}
                />
              )}
            </>
          )}
          {templates.length > 0 && (
            <ListGroup>
              {templates.map((template) => {
                const issue = workspaceTemplateIssue(available, template.resources)
                return (
                  <ListRow
                    key={template.name}
                    title={template.name}
                    subtitle={issue ? unavailable : t('chat.botCards.offer.template', 'Template')}
                    disabled={disabled || !!issue}
                    onPress={() => choose(template.resources)}
                  />
                )
              })}
            </ListGroup>
          )}
          {resources.length > 0 && (
            <ListGroup>
              {resources.map((resource) => {
                const choice = choices.get(resource.id)
                const shared = resource.kind === 'folder' || choice?.mode === 'existing'
                const reuse = choice?.mode === 'existing-branch'
                const presets = resource.sparsePresets ?? []
                return (
                  <Fragment key={resource.id}>
                    <ListRow
                      title={resource.displayName}
                      accessibilityRole="checkbox"
                      selected={!!choice}
                      disabled={disabled}
                      onPress={() => toggle(resource.id)}
                      subtitle={
                        shared
                          ? t(
                              'components.newWorktreeProjectTargetFields.shared',
                              'Edits affect the original files.'
                            )
                          : picker.namingSupported
                            ? undefined
                            : choice?.baseRef
                      }
                    />
                    {picker.namingSupported &&
                      picker.memberExistingBranchSupported &&
                      choice &&
                      !shared && (
                        <ListRow
                          title={existingLabel}
                          subtitle={
                            reuse
                              ? t(
                                  'workspace.branchChoice.existingHint',
                                  'New commits go on this branch.'
                                )
                              : undefined
                          }
                          accessory={
                            <MobileSwitch
                              accessibilityLabel={`${resource.displayName} · ${existingLabel}`}
                              disabled={disabled}
                              value={reuse}
                              onValueChange={(value) =>
                                update({
                                  ...choice,
                                  mode: value ? 'existing-branch' : 'worktree',
                                  baseRef: undefined
                                })
                              }
                            />
                          }
                        />
                      )}
                    {picker.namingSupported && choice && !shared && !reuse && (
                      <TextField
                        label={t('workspaceRepos.baseLabel', 'Base')}
                        accessibilityLabel={t('workspaceRepos.base', 'Base branch for {{repo}}', {
                          repo: resource.displayName
                        })}
                        editable={!disabled}
                        autoCapitalize="none"
                        autoCorrect={false}
                        monospace
                        placeholder={
                          resource.defaultBaseBranch ||
                          t('workspaceRepos.default', 'Default branch')
                        }
                        maxLength={256}
                        value={choice.baseRef ?? ''}
                        onChangeText={(value) =>
                          update({ ...choice, baseRef: value.trim() || undefined })
                        }
                      />
                    )}
                    {picker.namingSupported && choice && !shared && (
                      <TextField
                        label={
                          reuse
                            ? t('components.smartWorkspaceAdvancedFields.branchName', 'Branch name')
                            : t('workspace.branchChoice.newName', 'New branch name')
                        }
                        accessibilityLabel={
                          reuse
                            ? `${resource.displayName} · ${existingLabel}`
                            : t('newWorkspace.naming.forMember', 'New branch for {{name}}', {
                                name: resource.displayName
                              })
                        }
                        editable={!disabled}
                        autoCapitalize="none"
                        autoCorrect={false}
                        monospace
                        placeholder={reuse ? existingLabel : plan?.branch || auto}
                        maxLength={256}
                        value={choice.branch ?? ''}
                        onChangeText={(value) =>
                          update({ ...choice, branch: value.trim() || undefined })
                        }
                      />
                    )}
                    {choice && !shared && (presets.length > 0 || choice.sparsePresetId) && (
                      <ListRow
                        title={sparseTitle}
                        value={
                          choice.sparsePresetId
                            ? (presets.find((preset) => preset.id === choice.sparsePresetId)
                                ?.name ?? unavailable)
                            : fullCheckout
                        }
                        disabled={disabled}
                        picker
                        onPress={() => setPresetMemberId(resource.id)}
                      />
                    )}
                  </Fragment>
                )
              })}
            </ListGroup>
          )}
          {presetMember && (
            <PickerModal
              visible
              title={sparseTitle}
              subtitle={presetMember.displayName}
              options={[
                { value: '', label: fullCheckout },
                ...(presetMember.sparsePresets ?? []).map((preset) => ({
                  value: preset.id,
                  label: preset.name,
                  subtitle: preset.directories.join(', ')
                }))
              ]}
              selected={choices.get(presetMember.id)?.sparsePresetId ?? ''}
              onClose={() => setPresetMemberId(undefined)}
              onSelect={(value) =>
                choose(
                  [...choices.values()].map((item) =>
                    item.resourceId === presetMember.id
                      ? { ...item, sparsePresetId: value || undefined }
                      : item
                  )
                )
              }
            />
          )}
        </>
      )}
    </>
  )
}
