import type { EmployeeDocument } from '@/store/hrOperationsStore'
import { api, fetchFileUrl } from '@/lib/api'

/* Documents now live in the backend object storage.
   These helpers keep the profile page unaware of the transport. */

export async function uploadDocument(
  employeeId: string,
  category: string,
  file: File,
): Promise<EmployeeDocument> {
  const form = new FormData()
  form.append('file', file, file.name)
  const query = new URLSearchParams({
    kind: 'document',
    employeeId,
    category,
  })
  const data = await api<{ document: EmployeeDocument }>(`/uploads?${query.toString()}`, {
    method: 'POST',
    formData: form,
  })
  return data.document
}

/** Backwards-compatible wrapper used by older call sites. */
export async function saveDocument(
  document: EmployeeDocument,
  blob: Blob,
): Promise<EmployeeDocument> {
  const file = new File([blob], document.name, { type: document.type })
  return uploadDocument(document.employeeId, document.category, file)
}

export async function openDocument(documentId: string): Promise<void> {
  const url = await fetchFileUrl(`/uploads/${documentId}/download`)
  window.open(url, '_blank', 'noopener')
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function deleteDocument(documentId: string): Promise<void> {
  await api(`/hr/documents/${documentId}`, { method: 'DELETE' })
}
