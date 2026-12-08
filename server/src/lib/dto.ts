/* Convert database records into the camelCase shapes the frontend expects. */

const iso = (value: Date | null | undefined) => (value ? value.toISOString() : undefined)
const day = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : undefined)
const lower = (value: string) => value.toLowerCase()

interface EmployeeRow {
  id: string
  name: string
  email: string
  employeeNumber: string
  location?: string | null
  nationality?: string | null
  hireDate?: Date | null
  monthlySalary?: unknown
  managerId?: string | null
  role: string
  status: string
  department?: { name: string } | null
  position?: { name: string } | null
  dependents?: DependentRow[]
}

interface DependentRow {
  id: string
  name: string
  fatherName?: string | null
  grandfatherName?: string | null
  localName?: string | null
  relation: string
  birthDate?: Date | null
  gender: string
  idNumber: string
  emergencyContactName?: string | null
  emergencyContactPhone?: string | null
  email?: string | null
  phone?: string | null
  address?: string | null
}

export const toDependentDto = (dependent: DependentRow) => ({
  id: dependent.id,
  name: dependent.name,
  fatherName: dependent.fatherName ?? undefined,
  grandfatherName: dependent.grandfatherName ?? undefined,
  localName: dependent.localName ?? undefined,
  relation: dependent.relation,
  birthDate: day(dependent.birthDate) ?? '',
  gender: dependent.gender,
  idNumber: dependent.idNumber,
  emergencyContactName: dependent.emergencyContactName ?? undefined,
  emergencyContactPhone: dependent.emergencyContactPhone ?? undefined,
  email: dependent.email ?? undefined,
  phone: dependent.phone ?? undefined,
  address: dependent.address ?? undefined,
})

export const toEmployeeDto = (employee: EmployeeRow) => ({
  id: employee.id,
  name: employee.name,
  email: employee.email,
  employeeNumber: employee.employeeNumber,
  department: employee.department?.name ?? '',
  position: employee.position?.name ?? '',
  location: employee.location ?? '',
  nationality: employee.nationality ?? '',
  hireDate: day(employee.hireDate) ?? '',
  monthlySalary: employee.monthlySalary ? Number(employee.monthlySalary) : undefined,
  managerId: employee.managerId ?? null,
  role: lower(employee.role) as 'employee' | 'manager' | 'admin',
  status: lower(employee.status) as 'active' | 'inactive',
  dependents: (employee.dependents ?? []).map(toDependentDto),
})

interface TimelineRow {
  id: string
  at: Date
  label: string
  by: string
  role: string
  note?: string | null
}

interface AttachmentRow {
  id: string
  name: string
  size: number
  type: string
}

interface RequestRow {
  id: string
  reference: string
  status: string
  employeeId: string
  submittedById?: string | null
  submittedByName: string
  submittedByRole: string
  values: unknown
  rejectionReason?: string | null
  approvalFlow: string[]
  approvalStage: number
  submittedAt: Date
  updatedAt: Date
  type: { key: string; title: string }
  employee: EmployeeRow
  timeline: TimelineRow[]
  attachments: AttachmentRow[]
}

export const toRequestDto = (request: RequestRow) => ({
  id: request.reference,
  typeId: request.type.key,
  typeTitle: request.type.title,
  status: lower(request.status) as
    | 'pending'
    | 'processing'
    | 'approved'
    | 'rejected'
    | 'cancelled',
  employeeId: request.employeeId,
  employeeName: request.employee.name,
  employeeNumber: request.employee.employeeNumber,
  department: request.employee.department?.name ?? '',
  submittedAt: request.submittedAt.toISOString(),
  updatedAt: request.updatedAt.toISOString(),
  submittedBy: {
    id: request.submittedById ?? undefined,
    name: request.submittedByName,
    role: request.submittedByRole,
  },
  values: (request.values ?? {}) as Record<string, string | boolean>,
  attachments: request.attachments.map(attachment => ({
    id: attachment.id,
    name: attachment.name,
    size: attachment.size,
    type: attachment.type,
  })),
  timeline: request.timeline.map(event => ({
    id: event.id,
    at: event.at.toISOString(),
    label: event.label,
    by: event.by,
    role: event.role,
    note: event.note ?? undefined,
  })),
  rejectionReason: request.rejectionReason ?? undefined,
  approvalFlow: request.approvalFlow as ('manager' | 'admin')[],
  approvalStage: request.approvalStage,
})

interface RequestTypeRow {
  id: string
  key: string
  title: string
  description?: string | null
  color: string
  category: string
  fields: unknown
  attachments?: unknown
  approvalFlow: string[]
  roles: string[]
  enabled: boolean
}

export const toRequestTypeDto = (type: RequestTypeRow) => ({
  id: type.key,
  title: type.title,
  description: type.description ?? '',
  color: type.color,
  category: type.category,
  fields: (type.fields ?? []) as unknown[],
  attachments: (type.attachments ?? undefined) as
    | { required: boolean; hint: string }
    | undefined,
  approvalFlow: type.approvalFlow as ('manager' | 'admin')[],
  roles: type.roles as ('employee' | 'manager' | 'admin')[],
  enabled: type.enabled,
})

export const toAttachmentDto = (attachment: AttachmentRow & { createdAt?: Date }) => ({
  id: attachment.id,
  name: attachment.name,
  size: attachment.size,
  type: attachment.type,
})

export const toAttendanceDto = (row: {
  id: string
  employeeId: string
  date: Date
  status: string
  shift?: string | null
  checkIn?: string | null
  checkOut?: string | null
  shortageMinutes: number
}) => ({
  id: row.id,
  employeeId: row.employeeId,
  date: day(row.date) ?? '',
  status: lower(row.status).replace('_', '-') as
    | 'present'
    | 'shortage'
    | 'absent'
    | 'leave'
    | 'missing-punch'
    | 'scheduled',
  shift: row.shift ?? '',
  checkIn: row.checkIn ?? undefined,
  checkOut: row.checkOut ?? undefined,
  shortageMinutes: row.shortageMinutes,
})

export const toDocumentDto = (row: {
  id: string
  employeeId: string
  category: string
  name: string
  type: string
  size: number
  uploadedAt: Date
}) => ({
  id: row.id,
  employeeId: row.employeeId,
  category: row.category,
  name: row.name,
  type: row.type,
  size: row.size,
  uploadedAt: row.uploadedAt.toISOString(),
})

export const toLeaveBalanceDto = (row: {
  employeeId: string
  entitled: number
  used: number
  sold: number
  donated: number
  received: number
}) => ({
  employeeId: row.employeeId,
  entitled: row.entitled,
  used: row.used,
  sold: row.sold,
  donated: row.donated,
  received: row.received,
})
