import { api, fetchFileUrl } from '@/lib/api'
import type { Attachment } from '@/types'

/* Request attachments are stored on the server before the request is
   created. The API accepts them with `requestId` omitted and links them
   when the request is submitted with their ids. */

export async function uploadAttachment(file: File): Promise<Attachment> {
  const form = new FormData()
  form.append('file', file, file.name)
  const data = await api<{ attachment: Attachment }>('/uploads?kind=attachment', {
    method: 'POST',
    formData: form,
  })
  return data.attachment
}

/** Open an authenticated attachment in a new tab. */
export async function openAttachment(attachmentId: string): Promise<void> {
  /* Open the tab synchronously so popup blockers allow it, then point it at
     the authenticated blob once the download finishes. */
  const tab = window.open('', '_blank')
  if (tab) tab.opener = null

  try {
    const url = await fetchFileUrl(`/uploads/${attachmentId}/download`)
    if (tab) tab.location.href = url
    else window.open(url, '_blank')
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (error) {
    tab?.close()
    throw error
  }
}
