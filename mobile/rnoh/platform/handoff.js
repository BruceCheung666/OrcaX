import { CLIPBOARD_IMAGE_MAX_SOURCE_BYTES } from '../../../src/shared/clipboard/clipboard-image'
import { TEXT_ATTACHMENT_HOST_UPDATE_ERROR } from '../../src/files/attachments/mobile-chat-attachment-read'
import { mobileFileMediaMime } from '../../src/files/media/mobile-file-media'
import {
  downloadMobileFileMedia,
  MOBILE_MEDIA_MAX_BYTES,
  MobileMediaHostOutdatedError,
  MobileMediaTooLargeError
} from '../../src/files/media/mobile-file-media-download'
import { BridgeNativeVerbRefusedError } from '../../src/mobile-web-shell/host-bridge/bridge-host-errors'
import {
  downloadChatAttachment,
  hostFileRequestPath,
  safeStageBasename
} from '../../src/platform/host-file-handoff/host-file-download'
import {
  decodeCanonicalBase64Bytes,
  encodeBase64Bytes
} from '../../src/transport/encryption/base64-byte-codec'
import { scopeRpcClientToExecutionHost } from '../../src/worktree/execution-hosts/execution-host-scoped-rpc-client'

const imageVerb = 'native.image.act'
const pdfVerb = 'native.pdf.view'
const shareVerb = 'native.file.share'
export const handoffGrants = [imageVerb, pdfVerb, 'native.document.view', shareVerb]

export function createHarmonyHandoff({ shell, key, client, isFocused }) {
  const pending = new Map()
  let next = 0

  function cancel(verb, transfer = pending.get(verb)) {
    if (!transfer || pending.get(verb) !== transfer) {
      return
    }
    pending.delete(verb)
    transfer.controller.abort()
    shell.discardTransfer(key, transfer.id)
  }

  function start(verb) {
    cancel(verb)
    const transfer = { id: ++next, size: 0, controller: new AbortController() }
    pending.set(verb, transfer)
    return transfer
  }

  function assertActive(transfer) {
    if (transfer.controller.signal.aborted || !isFocused()) {
      throw new Error('Inactive transfer')
    }
  }

  async function openFile(verb, request) {
    const name = safeStageBasename(hostFileRequestPath(request))
    const scoped = request.executionHost
      ? scopeRpcClientToExecutionHost(client, request.executionHost)
      : client
    const transfer = start(verb)
    const { id, controller } = transfer
    const sink = {
      async append(bytes) {
        assertActive(transfer)
        await shell.writeTransfer(key, id, transfer.size, encodeBase64Bytes(bytes))
        transfer.size += bytes.byteLength
      },
      finish: () => name,
      dispose: () => cancel(verb, transfer)
    }
    try {
      await shell.beginTransfer(key, id, name, MOBILE_MEDIA_MAX_BYTES)
      assertActive(transfer)
      if ('attachmentPath' in request) {
        await downloadChatAttachment(scoped, request.attachmentPath, sink, controller.signal)
      } else {
        await downloadMobileFileMedia(scoped, request, sink, controller.signal, () => {}, {
          allowEmpty: verb === shareVerb
        })
      }
      assertActive(transfer)
      const shown = await shell.presentTransfer(
        key,
        id,
        verb === shareVerb ? 'fileShare' : 'view',
        mobileFileMediaMime(name) ?? ''
      )
      if (!shown) {
        throw new BridgeNativeVerbRefusedError(
          verb === pdfVerb ? 'native_pdf_no_viewer' : 'native_document_no_viewer',
          'No document viewer available'
        )
      }
    } catch (error) {
      if (
        error instanceof MobileMediaHostOutdatedError ||
        error.message === TEXT_ATTACHMENT_HOST_UPDATE_ERROR
      ) {
        throw new BridgeNativeVerbRefusedError(
          verb === pdfVerb ? 'native_pdf_host_outdated' : 'native_file_host_outdated',
          error.message
        )
      }
      if (error instanceof MobileMediaTooLargeError) {
        throw new BridgeNativeVerbRefusedError('native_media_too_large', error.message)
      }
      throw error
    } finally {
      cancel(verb, transfer)
    }
  }

  async function imageAction(request) {
    const stage = request.action === 'stage'
    const remote = !stage && request.source.kind === 'url'
    const fresh = stage ? request.offset === 0 : remote
    const transfer = fresh ? start(imageVerb) : pending.get(imageVerb)
    if (!transfer || transfer.presenting) {
      throw new BridgeNativeVerbRefusedError('native_media_range', 'No staged image')
    }
    try {
      if (fresh) {
        await shell.beginTransfer(key, transfer.id, 'image.bin', CLIPBOARD_IMAGE_MAX_SOURCE_BYTES)
      }
      assertActive(transfer)
      if (stage) {
        const bytes = decodeCanonicalBase64Bytes(request.base64)
        if (!bytes || bytes.length === 0 || transfer.size !== request.offset) {
          throw new BridgeNativeVerbRefusedError('native_media_range', 'Invalid image chunk')
        }
        if (transfer.size + bytes.length > CLIPBOARD_IMAGE_MAX_SOURCE_BYTES) {
          throw new BridgeNativeVerbRefusedError('native_media_too_large', 'Image too large')
        }
        await shell.writeTransfer(key, transfer.id, transfer.size, request.base64)
        transfer.size += bytes.length
        return
      }
      if (!remote && transfer.size !== request.source.byteLength) {
        throw new BridgeNativeVerbRefusedError('native_media_range', 'Incomplete staged image')
      }
      transfer.presenting = true
      await shell.presentTransfer(
        key,
        transfer.id,
        request.operation,
        remote ? request.source.url : ''
      )
    } catch (error) {
      cancel(imageVerb, transfer)
      throw error
    }
    cancel(imageVerb, transfer)
  }

  return {
    async serve(verb, request) {
      if (request.action === 'cancel') {
        cancel(verb)
      } else if (verb === imageVerb) {
        await imageAction(request)
      } else {
        await openFile(verb, request)
      }
      return {}
    },
    dispose() {
      for (const verb of pending.keys()) {
        cancel(verb)
      }
    }
  }
}
