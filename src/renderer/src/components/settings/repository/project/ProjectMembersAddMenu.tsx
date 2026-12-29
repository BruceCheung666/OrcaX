import { orcaxServices } from '#shared/app-lifecycle/identity/orcax-services'
import { useState } from 'react'
import {
  ChevronDown,
  Cloud,
  Folder,
  FolderPlus,
  GitBranch,
  Link2,
  Plus,
  RefreshCw
} from 'lucide-react'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { RemoteFileBrowser } from '@/components/sidebar/host-path-browser/RemoteFileBrowser'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Button } from '../../../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '../../../ui/dropdown-menu'

type ProjectMembersAddMenuProps = {
  target: RuntimeClientTarget | null
  projectName: string
  saving: boolean
  availableRepos: Repo[]
  onPickLocal: () => void
  onPickRemote: (path: string) => void
  onScan?: () => void
  onLink: (repo: Repo) => void
}

export function ProjectMembersAddMenu({
  target,
  projectName,
  saving,
  availableRepos,
  onPickLocal,
  onPickRemote,
  onScan,
  onLink
}: ProjectMembersAddMenuProps): React.JSX.Element {
  const t = useTranslate()
  const [browsing, setBrowsing] = useState(false)
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="sm" variant="secondary" disabled={saving} aria-busy={saving}>
            <span className="relative inline-flex size-3.5">
              <Plus
                className={cn(
                  'size-3.5',
                  saving && 'opacity-0 transition-opacity delay-200 duration-0'
                )}
              />
              {saving && (
                <span className="absolute inline-flex transition-opacity delay-200 duration-0 starting:opacity-0">
                  <LoadingSpinner className="size-3.5" />
                </span>
              )}
            </span>
            {t('settings.project.members.addMenu', 'Add')}
            <ChevronDown className="size-3 opacity-70" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {target ? (
            <DropdownMenuItem
              onSelect={() => (target.kind === 'local' ? onPickLocal() : setBrowsing(true))}
            >
              <FolderPlus className="size-4" />
              {target.kind === 'local'
                ? t(
                    'settings.project.members.addPlainFolder',
                    'Add repository or folder from disk…'
                  )
                : t(
                    'settings.project.members.addFromServer',
                    'Add repository or folder from server…'
                  )}
            </DropdownMenuItem>
          ) : null}
          {target && onScan ? (
            <DropdownMenuItem onSelect={onScan}>
              <RefreshCw className="size-4" />
              {t('settings.project.members.refreshFolderRepos', 'Scan folder for repositories…')}
            </DropdownMenuItem>
          ) : null}
          {orcaxServices.accounts && (
            <DropdownMenuItem disabled>
              <Cloud className="size-4" />
              <div className="flex flex-col">
                <span>
                  {t('settings.project.members.connectGitHubRepo', 'Connect GitHub repository…')}
                </span>
                <span className="text-2xs text-muted-foreground">
                  {t(
                    'settings.project.members.connectGitHubRepoSoon',
                    'GitHub App · Coming with Cloud'
                  )}
                </span>
              </div>
            </DropdownMenuItem>
          )}
          {availableRepos.length > 0 ? (
            <>
              {target ? <DropdownMenuSeparator /> : null}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Link2 className="size-4" />
                  {t('settings.project.members.linkExistingSubmenu', 'Link existing repository')}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-60">
                  <div className="scrollbar-sleek max-h-64 overflow-y-auto">
                    {availableRepos.map((candidate) => (
                      <DropdownMenuItem key={candidate.id} onSelect={() => onLink(candidate)}>
                        {isFolderRepo(candidate) ? (
                          <Folder className="size-3.5 text-muted-foreground" />
                        ) : (
                          <GitBranch className="size-3.5 text-muted-foreground" />
                        )}
                        <span className="truncate">{candidate.displayName}</span>
                      </DropdownMenuItem>
                    ))}
                  </div>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {target?.kind === 'environment' && browsing ? (
        <ProjectMemberBrowser
          environmentId={target.environmentId}
          projectName={projectName}
          onCancel={() => setBrowsing(false)}
          onSelect={(path) => {
            setBrowsing(false)
            onPickRemote(path)
          }}
        />
      ) : null}
    </>
  )
}

function ProjectMemberBrowser({
  environmentId,
  projectName,
  onCancel,
  onSelect
}: {
  environmentId: string
  projectName: string
  onCancel: () => void
  onSelect: (path: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const host = useAppStoreKey(
    'runtimeEnvironments',
    (entries) => entries.find((entry) => entry.id === environmentId)?.name ?? environmentId
  )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onCancel()
        }
      }}
    >
      <DialogContent size="list" scrollable phoneSheet>
        <DialogHeader>
          <DialogTitle>
            {t(
              'auto.components.sidebar.AddRepoServerStartStep.ac66a3ed2d',
              'Browse host filesystem'
            )}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {t(
              'settings.project.members.serverDescription',
              'Choose a repository or folder on {{host}} to add to {{project}}.',
              { host, project: projectName }
            )}
          </DialogDescription>
        </DialogHeader>
        <RemoteFileBrowser
          purpose="member"
          runtimeEnvironmentId={environmentId}
          onSelect={onSelect}
          onCancel={onCancel}
        />
      </DialogContent>
    </Dialog>
  )
}
