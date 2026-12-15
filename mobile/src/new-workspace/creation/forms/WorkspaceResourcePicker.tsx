import { Fragment, useState } from 'react'
import { Text } from 'react-native'
import { TextField } from '../../../components/composer-input/TextField'
import { useThemedStyles } from '../../../theme/themed-styles'
import { newWorktreeFormStylesSheet } from './new-worktree-form-styles'
import { workspaceNamingIssue } from '../../../../../src/shared/workspace/naming/workspace-directory'
import { SectionHeader, ListGroup, ListRow } from '../../../components/list/ListGroup'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import type { useWorkspaceResources } from '../runtime/use-workspace-resources'
import type { WorkspaceResourceChoice } from '../../../../../src/shared/workspace/workspace'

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
  const available = new Set(resources.map((entry) => entry.id))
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
              {templates.map((template) => (
                <ListRow
                  key={template.name}
                  title={template.name}
                  subtitle={t('chat.botCards.offer.template', 'Template')}
                  disabled={
                    disabled || template.resources.some((entry) => !available.has(entry.resourceId))
                  }
                  onPress={() => choose(template.resources)}
                />
              ))}
            </ListGroup>
          )}
          {resources.length > 0 && (
            <ListGroup>
              {resources.map((resource) => {
                const choice = choices.get(resource.id)
                const shared = resource.kind === 'folder' || choice?.mode === 'existing'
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
                          : choice?.baseRef
                      }
                    />
                    {picker.namingSupported && choice && !shared && (
                      <TextField
                        label={t('workspace.branchChoice.newName', 'New branch name')}
                        accessibilityLabel={t(
                          'newWorkspace.naming.forMember',
                          'New branch for {{name}}',
                          { name: resource.displayName }
                        )}
                        editable={!disabled}
                        autoCapitalize="none"
                        autoCorrect={false}
                        monospace
                        placeholder={plan?.branch || auto}
                        maxLength={256}
                        value={choice.branch ?? ''}
                        onChangeText={(value) =>
                          choose(
                            [...choices.values()].map((item) =>
                              item.resourceId === resource.id
                                ? { ...item, branch: value.trim() || undefined }
                                : item
                            )
                          )
                        }
                      />
                    )}
                  </Fragment>
                )
              })}
            </ListGroup>
          )}
        </>
      )}
    </>
  )
}
