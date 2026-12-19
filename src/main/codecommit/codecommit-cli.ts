import { createHash } from 'node:crypto'
import type { CodeCommitReviewTarget } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import { wslDistroForCommand } from '../../shared/file-access/wsl-paths'
import { PrioritySemaphore } from '../../shared/concurrency/priority-semaphore'
import { isCodeCommitRegion } from '../../shared/git/remotes/codecommit-endpoint'
import { addWslEnvKeys } from '../../shared/shell/wsl/wsl-env'
import { resolveCommandAsync } from '../git/command-runner/host-routing/wsl-command-resolution'
import { withBridgeCliDistroSlot } from '../git/command-runner/hosted-cli/bridge-cli-distro-gate'
import { execFileCaptureToTermination } from '../git/command-runner/process-capture/exec-file-capture'
import {
  extractExecError,
  isMissingCommandBinaryError
} from '../git/command-runner/process-capture/exec-error'
import { withConfiguredProxyEnv } from '../network/configured-proxy-child-env'
import type { CodeCommitTarget } from './repository-ref'

const slots = new PrioritySemaphore(4)
type Operation = 'get-branch' | 'list-pull-requests' | 'get-pull-request' | 'create-pull-request'
type Failure = 'auth' | 'not_found' | 'rejected' | 'unavailable'

export class CodeCommitError extends Error {
  constructor(readonly kind: Failure) {
    super(`AWS CodeCommit request failed (${kind}).`)
  }
}

function classifyFailure(error: unknown, isRegionQuery: boolean): CodeCommitError {
  if (error instanceof CodeCommitError) {
    return error
  }
  // Never surface CLI diagnostics: they can echo the entire request or local profile details.
  const { stderr } = extractExecError(
    error && typeof error === 'object' && 'stderr' in error ? { stderr: error.stderr } : {}
  )
  if (
    isMissingCommandBinaryError(error) ||
    (isRegionQuery && error && typeof error === 'object' && 'code' in error && error.code === 1) ||
    /unable to locate credentials|partial credentials|profile .*could not be found|unknown options?:.*--no-cli-(?:pager|auto-prompt)|SSO (?:session|token)|token has expired|error loading sso|accessdenied|invalidclienttokenid|invalidsignature|expiredtoken|unrecognizedclient|signaturedoesnotmatch|must specify a region|aws: (?:command )?not found/i.test(
      stderr
    )
  ) {
    return new CodeCommitError('auth')
  }
  if (/RepositoryDoesNotExistException|PullRequestDoesNotExistException/.test(stderr)) {
    return new CodeCommitError('not_found')
  }
  if (
    /Invalid\w+Exception|ReferenceDoesNotExistException|IdenticalFileContentException|TipsDivergenceExceededException|MaximumOpenPullRequestsExceededException|InvalidArgument|parameter validation failed/i.test(
      stderr
    )
  ) {
    return new CodeCommitError('rejected')
  }
  return new CodeCommitError('unavailable')
}

async function runAws(target: CodeCommitTarget, command: string[], write = false): Promise<string> {
  const args = [...command, '--no-cli-pager', '--no-cli-auto-prompt', '--output', 'json']
  if (target.region) {
    args.push('--region', target.region)
  }
  if (target.profile) {
    args.push('--profile', target.profile)
  }
  return runCommand(target, 'aws', args, write)
}

async function runCommand(
  target: CodeCommitTarget,
  binary: 'aws' | 'sh',
  args: string[],
  write = false
): Promise<string> {
  const env = { ...(withConfiguredProxyEnv(undefined) ?? process.env) }
  if (target.fips) {
    env.AWS_USE_FIPS_ENDPOINT = 'true'
    addWslEnvKeys(env, ['AWS_USE_FIPS_ENDPOINT'])
  }
  const timeoutMs = write ? 30_000 : 15_000
  const release = await slots.acquire(write ? 0 : 1, AbortSignal.timeout(timeoutMs))
  try {
    const resolved = await resolveCommandAsync(binary, args, target.cwd, target.wslDistro, {
      env,
      literalArgIndices: args.map((_, index) => index),
      useWslLoginShell: true,
      captureLoginShellOutput: true,
      terminationBarrier: true
    })
    const { stdout } = await withBridgeCliDistroSlot(
      resolved,
      { timeoutMs, urgent: write },
      (timeout) =>
        execFileCaptureToTermination(
          resolved.binary,
          resolved.args,
          {
            cwd: resolved.cwd,
            env,
            encoding: 'utf8',
            timeout,
            maxBuffer: 2 * 1024 * 1024
          },
          resolved.termination
        )
    )
    const output = resolved.captured ? resolved.captured.readStdout(String(stdout)) : String(stdout)
    if (output == null) {
      throw new CodeCommitError('unavailable')
    }
    return output.trim()
  } catch (error) {
    throw classifyFailure(error, args[0] === 'configure')
  } finally {
    release()
  }
}

async function readAwsDefaults(target: CodeCommitTarget) {
  if (!wslDistroForCommand(target.cwd, target.wslDistro)) {
    return {
      profile: process.env.AWS_PROFILE || process.env.AWS_DEFAULT_PROFILE,
      region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION
    }
  }
  // Only read selector names in the guest login environment used by aws.
  const output = await runCommand(target, 'sh', [
    '-c',
    'printf "%s\\0%s\\0" "${AWS_PROFILE:-${AWS_DEFAULT_PROFILE:-}}" "${AWS_REGION:-${AWS_DEFAULT_REGION:-}}"'
  ])
  const [profile, region] = output.split('\0')
  return { profile, region }
}

export type ResolvedCodeCommitTarget = CodeCommitTarget & { preview: CodeCommitReviewTarget }

export async function resolveCodeCommitCliTarget(
  target: CodeCommitTarget
): Promise<ResolvedCodeCommitTarget> {
  const defaults = target.profile && target.region ? undefined : await readAwsDefaults(target)
  const profile = target.profile || defaults?.profile || 'default'
  let region = target.region || defaults?.region
  if (!region) {
    try {
      region = await runAws(target, ['configure', 'get', 'region'])
    } catch (error) {
      if (!(error instanceof CodeCommitError && error.kind === 'auth')) {
        throw error
      }
    }
  }
  const location = region && isCodeCommitRegion(region) ? region : null
  // Explicit --profile and the ambient credential chain can differ even for the same name.
  const key = createHash('sha256')
    .update(JSON.stringify([target.repositoryName, target.fips, target.profile, profile, location]))
    .digest('hex')
  return { ...target, region: location ?? undefined, preview: { profile, region: location, key } }
}

export async function withCodeCommitRegion(target: CodeCommitTarget): Promise<CodeCommitTarget> {
  if (target.region) {
    return target
  }
  const resolved = await resolveCodeCommitCliTarget(target)
  if (!resolved.region) {
    throw new CodeCommitError('auth')
  }
  return resolved
}

export async function codeCommitRequest(
  target: CodeCommitTarget,
  operation: Operation,
  input: Record<string, unknown>
): Promise<unknown> {
  const reply = await runAws(
    target,
    ['codecommit', operation, '--cli-input-json', JSON.stringify(input), '--no-paginate'],
    operation === 'create-pull-request'
  )
  try {
    return JSON.parse(reply)
  } catch {
    throw new CodeCommitError('unavailable')
  }
}
