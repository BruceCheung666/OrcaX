import { getRuntimePathBasename } from '../../../../src/shared/file-access/cross-platform-path'
import { attachmentBase64Ranges } from '../../../../src/shared/agent-session/agent-session-attachment-paged-read'
import { createMobileChatAttachmentReader } from '../../files/attachments/mobile-chat-attachment-read'
import { decodeCanonicalBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import {
  MOBILE_MEDIA_MAX_BYTES,
  type MobileMediaSink
} from '../../files/media/mobile-file-media-download'
import { BridgeNativeVerbRefusedError } from '../../mobile-web-shell/host-bridge/bridge-host-errors'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

export type HostFileRequest =
  | { worktreeId: string; relativePath: string; executionHost?: `runtime:${string}` }
  | { attachmentPath: string; executionHost?: `runtime:${string}` }

/** The host-side name of the requested file: its workspace path or its attachment store path. */
export function hostFileRequestPath(request: HostFileRequest): string {
  return 'attachmentPath' in request ? request.attachmentPath : request.relativePath
}

// A chat attachment lives in the host's attachment store, read by range like the page's preview.
export async function downloadChatAttachment(
  client: RpcClient,
  path: string,
  sink: MobileMediaSink,
  signal: AbortSignal
): Promise<string> {
  const read = createMobileChatAttachmentReader(client)
  for await (const range of attachmentBase64Ranges(
    (request) => read(request, signal),
    path,
    MOBILE_MEDIA_MAX_BYTES
  )) {
    const bytes = decodeCanonicalBase64Bytes(range.base64)
    if (!bytes) {
      throw new Error('the attachment reply was not base64')
    }
    await sink.append(bytes)
  }
  return sink.finish()
}

export function safeStageBasename(relativePath: string): string {
  const basename = getRuntimePathBasename(relativePath)
  if (
    !basename ||
    basename === '.' ||
    basename === '..' ||
    basename.includes('/') ||
    basename.includes('\\') ||
    basename.includes('\0')
  ) {
    throw new BridgeNativeVerbRefusedError('native_verb_params', 'invalid file name')
  }
  return basename
}
