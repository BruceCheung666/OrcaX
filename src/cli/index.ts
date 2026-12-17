#!/usr/bin/env node
import './runtime/app-launch/packaged-cli-interpreter'

// Accept the public CLI variables without leaking duplicate credentials to child processes.
for (const key of [
  'USER_DATA_PATH',
  'APP_EXECUTABLE',
  'SERVE_RUNTIME',
  'TERMINAL_HANDLE',
  'ENVIRONMENT',
  'PAIRING_CODE',
  'INSTANCE_ID',
  'TERMINAL_PROCESS_CEILING',
  'TERMINAL_MEMORY_MAX',
  'TERMINAL_MEMORY_SWAP_MAX'
]) {
  const name = `ORCAX_${key}`
  const value = process.env[name]
  if (value !== undefined) {
    process.env[`ORCA_${key}`] = key === 'SERVE_RUNTIME' && value === 'server' ? 'orcad' : value
    delete process.env[name]
  }
}

// The SSH bridge runs here, but ORCA_CLI_CWD carries the remote caller's directory.
function resolveInvocationCwd(): string {
  const override = process.env.ORCA_CLI_CWD
  return typeof override === 'string' && override.length > 0 ? override : process.cwd()
}

export async function main(
  argv = process.argv.slice(2),
  cwd = resolveInvocationCwd(),
  configureExecutable?: (commandPath: readonly string[]) => void
): Promise<void> {
  if (argv[0] === 'mcp' && argv[1] === 'stdio-bridge') {
    const { runMcpStdioBridge } = await import('./mcp/mcp-stdio-bridge.js')
    await runMcpStdioBridge(argv.slice(2), cwd)
    return
  }
  const { runCliMain } = await import('./cli-main.js')
  await runCliMain(argv, cwd, configureExecutable)
}

if (require.main === module) {
  const argv = process.argv.slice(2)
  const cwd = resolveInvocationCwd()
  if (argv[0] === 'mcp' && argv[1] === 'stdio-bridge') {
    void main(argv, cwd)
  } else {
    void import('./cli-main.js').then(({ runCliExecutable }) => runCliExecutable(argv, cwd))
  }
}
