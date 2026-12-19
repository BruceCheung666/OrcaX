import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { LoaderCircle, Minus, Plus } from 'lucide-react'
import {
  GIT_INDEX_HUNKS_CAPABILITY,
  type GitIndexHunkFile,
  type GitIndexHunkReview
} from '../../../../../../shared/git/diff/git-index-hunks'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useTranslate } from '@/i18n/use-translate'
import { runWithFinally } from '@/lib/run-with-finally'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel, DialogError } from '@/components/ui/dialog-parts'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { DiffLines } from './DiffLines'

const OpenHunks = createContext<((file: GitIndexHunkFile) => void) | null>(null)
export function useOpenIndexHunks() {
  return useContext(OpenHunks)
}

type Owner = { target: RuntimeClientTarget; worktreeId: string; refresh: () => Promise<void> }
export function IndexHunksProvider({
  children,
  worktreeId,
  refresh,
  target
}: Omit<Owner, 'target'> & { target: RuntimeClientTarget | null; children: ReactNode }) {
  const [file, setFile] = useState<GitIndexHunkFile | null>(null)
  const capability = useStructuredAgentSessionHostCapabilityState(
    target,
    GIT_INDEX_HUNKS_CAPABILITY
  )
  const supported = target && (target.kind === 'local' || capability === 'supported')
  return (
    <OpenHunks.Provider value={supported ? setFile : null}>
      {children}
      {file && supported && (
        <IndexHunksDialog
          target={target}
          worktreeId={worktreeId}
          refresh={refresh}
          file={file}
          close={() => setFile(null)}
        />
      )}
    </OpenHunks.Provider>
  )
}

function IndexHunksDialog({
  target,
  worktreeId,
  refresh,
  file,
  close
}: Owner & { file: GitIndexHunkFile; close: () => void }) {
  const t = useTranslate()
  const [review, setReview] = useState<GitIndexHunkReview>()
  const [failure, setFailure] = useState<string>()
  const [pending, setPending] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const worktree = toRuntimeWorktreeSelector(worktreeId)
  const staged = file.area === 'staged'
  const label = staged
    ? t('sourceControl.multiRepo.unstageHunk', 'Unstage hunk')
    : t('sourceControl.multiRepo.stageHunk', 'Stage hunk')
  useEffect(() => {
    const controller = new AbortController()
    void callRuntimeRpc<GitIndexHunkReview>(
      target,
      'git.indexHunks',
      { worktree, ...file },
      { signal: controller.signal, timeoutMs: 30_000 }
    ).then(
      (result) => {
        if (!controller.signal.aborted) {
          setReview(result)
        }
      },
      (error) => {
        if (!controller.signal.aborted) {
          setFailure(readIpcErrorDetail(error) ?? String(error))
        }
      }
    )
    return () => controller.abort()
  }, [target, worktree, file, attempt])
  async function apply(index: number) {
    if (!review || pending !== null || failure) {
      return
    }
    setPending(index)
    await runWithFinally(async () => {
      try {
        await callRuntimeRpc(
          target,
          'git.applyIndexHunk',
          { worktree, ...file, index, fingerprint: review.fingerprint },
          { timeoutMs: 30_000 }
        )
        close()
      } catch (error) {
        setFailure(readIpcErrorDetail(error) ?? String(error))
        setPending(null)
      }
    }, refresh)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && pending === null) {
          close()
        }
      }}
    >
      <DialogContent size="review" busy={pending !== null} initialFocus="cancel">
        <DialogHeader>
          <DialogTitle>
            {staged
              ? t('sourceControl.multiRepo.unstageByHunk', 'Unstage by hunk')
              : t('sourceControl.multiRepo.stageByHunk', 'Stage by hunk')}
          </DialogTitle>
          <DialogDescription>
            <code className="block truncate" title={file.filePath}>
              {file.filePath}
            </code>
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 space-y-3 overflow-auto scrollbar-sleek">
          {!review && !failure && (
            <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle className="size-3 motion-safe:animate-spin" />
              {t('sourceControl.multiRepo.loadingDiff', 'Loading diff...')}
            </p>
          )}
          {review?.hunks.length === 0 && (
            <p role="status" className="text-xs text-muted-foreground">
              {t(
                'sourceControl.multiRepo.noHunks',
                'No text hunks are available. Refresh or use the whole-file action.'
              )}
            </p>
          )}
          {review?.hunks.map((hunk, index) => {
            const end = hunk.indexOf('\n')
            const header = hunk.slice(0, end)
            return (
              <section key={header} className="overflow-hidden rounded-md border border-border">
                <div className="flex items-center gap-2 bg-muted/60 px-2.5 py-1">
                  <code className="flex-1 truncate text-2xs text-muted-foreground">{header}</code>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs-tight"
                    disabled={pending !== null || !!failure}
                    onClick={() => void apply(index)}
                  >
                    {pending === index ? (
                      <LoaderCircle className="size-3 motion-safe:animate-spin" />
                    ) : staged ? (
                      <Minus className="size-3" />
                    ) : (
                      <Plus className="size-3" />
                    )}
                    {label}
                  </Button>
                </div>
                <DiffLines text={hunk.slice(end + 1).replace(/\n$/, '')} />
              </section>
            )
          })}
        </div>
        {failure && (
          <DialogError
            onRetry={() => {
              setReview(undefined)
              setFailure(undefined)
              setAttempt((n) => n + 1)
            }}
          >
            {failure}
          </DialogError>
        )}
        <DialogFooter>
          <DialogCancel />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
