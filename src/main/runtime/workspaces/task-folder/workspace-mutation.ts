const active = new Set<string>()

export async function withWorkspaceMutation<T>(
  workspaceId: string,
  run: () => Promise<T>
): Promise<T> {
  if (active.has(workspaceId)) {
    throw new Error('The workspace is already being changed. Try again when it finishes.')
  }
  active.add(workspaceId)
  try {
    return await run()
  } finally {
    active.delete(workspaceId)
  }
}
