import { useState } from 'react'
import { FolderOpen, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  LibraryView,
  LibrarySource,
  LibraryCandidate,
  LibraryEntry,
  LibraryImport
} from '../../../../../../shared/skills/library/skill-library'
import { skillsChanged } from './use-skill-library'
import { NoSkillMatches, SkillSearch, skillNameMatcher } from './SkillSearch'

export type LibraryAction = { kind: 'import' } | { kind: 'update' | 'remove'; entry: LibraryEntry }

export function SkillLibraryDialog({
  target,
  view,
  action,
  onDone,
  onClose
}: {
  target: RuntimeClientTarget
  view: LibraryView
  action: LibraryAction
  onDone: () => void
  onClose: () => void
}) {
  const t = useTranslate()
  const entry = action.kind === 'import' ? null : action.entry
  const removing = action.kind === 'remove'
  const usage = entry && view.usage[entry.id]
  const [source, setSource] = useState<LibrarySource>(
    entry?.source ?? { kind: 'directory', location: '' }
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [preview, setPreview] = useState<LibraryCandidate[]>()
  const [selected, setSelected] = useState<LibraryCandidate[]>([])
  const [query, setQuery] = useState('')
  const matches = skillNameMatcher(query)
  const visible = preview?.filter((item) => matches(item.name))
  const hiddenSelected = selected.filter((item) => !matches(item.name)).length
  const browse = async () => {
    try {
      const folder = await window.api.repos.pickFolder()
      if (folder) {
        setSource({ kind: 'directory', location: folder })
      }
    } catch (error) {
      setError(String(error))
    }
  }
  const applyAction = async () => {
    if (removing) {
      await callRuntimeRpc(target, 'skills.libraryRemove', {
        id: action.entry.id,
        revision: action.entry.revision
      })
    } else if (!preview) {
      const candidates = await callRuntimeRpc<LibraryCandidate[]>(
        target,
        'skills.libraryPreview',
        { source, updateId: entry?.id },
        { timeoutMs: 120000 }
      )
      if (!candidates.length) {
        setError(t('skillLibrary.noSkills', 'No matching SKILL.md files found.'))
        return
      }
      setPreview(candidates)
      setSelected(
        candidates.filter((item) =>
          entry
            ? item.previous?.id === entry.id
            : !item.previous && candidates.filter((other) => item.name === other.name).length === 1
        )
      )
      return
    } else {
      const input: LibraryImport = {
        source,
        commit: preview[0]?.commit,
        choices: selected.map((item) => ({
          name: item.name,
          digest: item.digest,
          relativePath: item.relativePath,
          previousRevision: item.previous?.revision
        }))
      }
      await callRuntimeRpc(target, 'skills.libraryImport', input, { timeoutMs: 120000 })
    }
    skillsChanged()
    onDone()
  }
  const submit = () => {
    if (busy) {
      return
    }
    setBusy(true)
    setError(undefined)
    void applyAction()
      .catch((error) => setError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  const title = removing
    ? t('skillLibrary.removeTitle', 'Remove {{name}}?', { name: action.entry.name })
    : entry
      ? t('skillLibrary.updateTitle', 'Update {{name}}', { name: entry.name })
      : t('skillLibrary.import', 'Import skills')
  const label =
    source.kind === 'git'
      ? t('skillLibrary.url', 'Git repository URL')
      : t('skillLibrary.path', 'Absolute folder path on this host')
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent
        size={removing ? 'confirm' : 'form'}
        surface="security"
        busy={busy}
        scrollable
        className="max-h-[85vh]"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {removing
              ? t(
                  'skillLibrary.removeHelp',
                  'This clears selections in {{projects}} project defaults and {{workspaces}} workspaces. Running chats and the original files stay unchanged.',
                  { projects: usage?.projects ?? 0, workspaces: usage?.workspaces ?? 0 }
                )
              : t(
                  'skillLibrary.trust',
                  'Only import skills you trust. Their instructions and scripts can run with the agent’s permissions.'
                )}
          </DialogDescription>
        </DialogHeader>
        {entry || preview ? (
          <div className="space-y-1 text-xs text-muted-foreground wrap-anywhere">
            <p className="select-text font-mono">{source.location}</p>
            {preview?.[0]?.commit && <p className="select-text font-mono">{preview[0].commit}</p>}
          </div>
        ) : (
          <>
            <Tabs
              value={source.kind}
              onValueChange={(value) => {
                setSource({ kind: value === 'git' ? 'git' : 'directory', location: '' })
                setError(undefined)
              }}
            >
              <TabsList>
                <TabsTrigger disabled={busy} value="directory">
                  {t('skillLibrary.folder', 'Folder')}
                </TabsTrigger>
                <TabsTrigger disabled={busy} value="git">
                  {t('skillLibrary.git', 'Git')}
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="flex items-center gap-2">
              <Input
                aria-label={label}
                placeholder={label}
                value={source.location}
                disabled={busy}
                onChange={(event) => setSource({ ...source, location: event.target.value })}
              />
              {source.kind === 'directory' && target.kind === 'local' && (
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label={t('skillLibrary.browse', 'Choose folder')}
                  disabled={busy}
                  onClick={() => void browse()}
                >
                  <FolderOpen />
                </Button>
              )}
            </div>
          </>
        )}
        {preview && preview.length > 1 && (
          <div className="space-y-2">
            <SkillSearch query={query} onChange={setQuery} />
            {hiddenSelected > 0 && (
              <p role="status" className="text-xs text-muted-foreground">
                {t(
                  'skillLibrary.hiddenSelected',
                  '{{count}} selected outside the current results',
                  {
                    count: hiddenSelected
                  }
                )}
              </p>
            )}
          </div>
        )}
        {visible && !visible.length && <NoSkillMatches />}
        {visible && visible.length > 0 && (
          <div className="scrollbar-sleek max-h-72 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {visible.map((item) => (
              <div key={item.relativePath} className="space-y-1 p-3">
                <label className="flex cursor-pointer items-start gap-3">
                  <Checkbox
                    className="mt-0.5"
                    disabled={busy}
                    checked={selected.includes(item)}
                    onCheckedChange={(checked) =>
                      setSelected((previous) => [
                        ...previous.filter((other) => other.name !== item.name),
                        ...(checked ? [item] : [])
                      ])
                    }
                  />
                  <span className="min-w-0 space-y-1 wrap-anywhere">
                    <span className="block text-sm font-medium">{item.name}</span>
                    <span className="block text-xs text-muted-foreground">{item.description}</span>
                    {item.relativePath && (
                      <span className="block font-mono text-xs text-muted-foreground">
                        {item.relativePath}
                      </span>
                    )}
                    {item.previous && (
                      <span className="block text-xs">
                        {item.previous.digest === item.digest
                          ? t('skillLibrary.unchanged', 'Same contents as the library copy.')
                          : t(
                              'skillLibrary.replace',
                              'Replaces the library copy and keeps existing selections.'
                            )}
                      </span>
                    )}
                  </span>
                </label>
                <details className="pl-7 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">
                    {t('skillLibrary.filename', 'SKILL.md')}
                  </summary>
                  <pre className="scrollbar-sleek my-1 max-h-48 select-text overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap wrap-anywhere">
                    {item.markdown}
                  </pre>
                </details>
                <details className="pl-7 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">
                    {t('skillLibrary.files', '{{count}} files', { count: item.files.length })}
                  </summary>
                  <ul className="mt-1 select-text font-mono wrap-anywhere">
                    {item.files.map((file) => (
                      <li key={file}>{file}</li>
                    ))}
                  </ul>
                </details>
              </div>
            ))}
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive wrap-anywhere">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (preview) {
                setPreview(undefined)
                setQuery('')
                setError(undefined)
              } else {
                onClose()
              }
            }}
          >
            {preview ? t('skillLibrary.back', 'Back') : t('skillLibrary.cancel', 'Cancel')}
          </Button>
          <Button
            variant={removing ? 'destructive' : 'default'}
            disabled={busy || !source.location.trim() || (!!preview && selected.length === 0)}
            onClick={submit}
          >
            {busy && <Loader2 className="animate-spin" />}
            {removing
              ? t('skillLibrary.remove', 'Remove')
              : !preview
                ? t('skillLibrary.preview', 'Preview')
                : entry
                  ? t('skillLibrary.update', 'Update')
                  : t('skillLibrary.confirmImport', 'Import selected ({{count}})', {
                      count: selected.length
                    })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
