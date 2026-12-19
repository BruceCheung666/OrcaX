// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TerminalErrorToast } from './TerminalErrorToast'

afterEach(cleanup)

it('says the session runs in another tab when Retry skipped a duplicate resume', async () => {
  render(
    <TooltipProvider>
      <TerminalErrorToast
        error="terminal_pane_owner_unverified_unasked_daemon"
        onDismiss={() => {}}
        onRetry={async () => 'running-elsewhere'}
      />
    </TooltipProvider>
  )
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry' })))
  expect(screen.getByText('This agent session is already running in another tab.')).toBeTruthy()
  expect(screen.queryByText(/Still held/)).toBeNull()
})
