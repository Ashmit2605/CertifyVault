/**
 * CSV/XLSX parsing and row validation for bulk issuance, matching the
 * website's IssueCertificate (`parseCsv`, `parseBulkRows`, `parseBulkExcel`).
 */
import * as XLSX from 'xlsx'
import type { CertificateTemplate } from '@/lib/api/templates'

export const MAX_BULK_DOCUMENTS = 500
export const MAX_BULK_FILE_BYTES = 1_000_000

export type BulkInput = {
  studentName: string
  certificateNumber: string | null
  certificateType: string
  title: string
  course: string
  grade: string | null
  issueDate: string
  expiryDate: string | null
  recipientEmail: string | null
  institutionReference: string | null
  templateId?: number
  templateVersionId?: number
  templateValues?: Record<string, string>
}

export type BulkRow = {
  line: number
  studentName: string
  input: BulkInput | null
  error: string | null
  certificateNumber?: string
  resultCertificateId?: string
  resultStatus?: string
  resultError?: string
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Fields an issuer fills during issuance (dynamic, not system QR). */
export interface DynamicTemplateField {
  name: string
  type: string
  required: boolean
  readOnly: boolean
}

export function getDynamicTemplateFields(template?: CertificateTemplate): DynamicTemplateField[] {
  const fields = template?.version?.schemaJson.fields
  if (!Array.isArray(fields)) return []
  return fields.filter((field): field is DynamicTemplateField =>
    typeof field === 'object' &&
    field !== null &&
    'name' in field &&
    typeof field.name === 'string' &&
    'type' in field &&
    typeof field.type === 'string' &&
    'required' in field &&
    typeof field.required === 'boolean' &&
    'readOnly' in field &&
    typeof field.readOnly === 'boolean' &&
    !field.readOnly &&
    field.type !== 'qrcode',
  )
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (character === '"') {
        quoted = false
      } else {
        field += character
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true
    } else if (character === ',') {
      row.push(field.trim())
      field = ''
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      row.push(field.trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      field = ''
    } else {
      field += character
    }
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.')
  row.push(field.trim())
  if (row.some(Boolean)) rows.push(row)
  return rows
}

export function parseBulkRows(rows: string[][], template?: CertificateTemplate): BulkRow[] {
  if (rows.length < 2) throw new Error('The spreadsheet must include a header and at least one certificate.')
  if (rows.length > MAX_BULK_DOCUMENTS + 1) throw new Error(`Upload at most ${MAX_BULK_DOCUMENTS} records per batch.`)

  const headers = rows[0].map(h => h.trim().toLowerCase())
  const dynamicFields = getDynamicTemplateFields(template)
  const required = template ? ['studentname', 'issuedate'] : ['studentname', 'title', 'course', 'issuedate']
  const missing = required.filter(h => !headers.includes(h))
  if (missing.length) throw new Error(`Missing required columns: ${missing.join(', ')}.`)

  const index = (name: string) => headers.indexOf(name)
  const dynamicIndexes = dynamicFields.map(f => ({ name: f.name, index: rows[0].findIndex(h => h.trim() === f.name) }))

  const parsed: BulkRow[] = rows.slice(1).map((cells, rowIndex) => {
    const value = (name: string) => cells[index(name)]?.trim() ?? ''
    const input: BulkInput = {
      studentName: value('studentname'),
      certificateNumber: value('certificatenumber') || null,
      certificateType: 'degree',
      title: template?.templateName ?? value('title'),
      course: template?.templateName ?? value('course'),
      grade: value('grade') || null,
      issueDate: value('issuedate'),
      expiryDate: value('expirydate') || null,
      recipientEmail: value('recipientemail') || null,
      institutionReference: value('institutionreference') || null,
      ...(template
        ? {
            templateId: template.id,
            templateVersionId: template.version?.id,
            templateValues: Object.fromEntries(dynamicIndexes.filter(d => d.index >= 0).map(d => [d.name, cells[d.index]?.trim() ?? ''])),
          }
        : {}),
    }
    const errors: string[] = []
    if (template && !template.version?.id) errors.push('The selected template has no saved version.')
    for (const d of dynamicIndexes) {
      const field = dynamicFields.find(item => item.name === d.name)
      if (field?.required && (d.index < 0 || !cells[d.index]?.trim())) errors.push(`Template field "${d.name}" is required.`)
    }
    if (!input.studentName) errors.push('Student name is required.')
    if (!template && !input.title) errors.push('Title is required.')
    if (!template && !input.course) errors.push('Course is required.')
    if (!DATE.test(input.issueDate)) errors.push('Issue date must use YYYY-MM-DD.')
    if (input.expiryDate && !DATE.test(input.expiryDate)) errors.push('Expiry date must use YYYY-MM-DD.')
    return {
      line: rowIndex + 2,
      studentName: input.studentName,
      input: errors.length ? null : input,
      error: errors.length ? errors.join(' ') : null,
      certificateNumber: input.certificateNumber ?? undefined,
    }
  })

  const counts = new Map<string, number>()
  for (const row of parsed) {
    if (row.certificateNumber) {
      const key = row.certificateNumber.toLocaleLowerCase()
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  return parsed.map(row =>
    row.certificateNumber && (counts.get(row.certificateNumber.toLocaleLowerCase()) ?? 0) > 1
      ? { ...row, input: null, error: [row.error, 'Certificate number is duplicated in this file.'].filter(Boolean).join(' ') }
      : row)
}

function excelCellToString(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  return value == null ? '' : String(value).trim()
}

export function parseBulkWorkbook(bytes: Uint8Array, template?: CertificateTemplate): BulkRow[] {
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: true })
  const firstSheetName = workbook.SheetNames[0]
  if (!firstSheetName) throw new Error('The Excel workbook does not contain a worksheet.')
  const worksheet = workbook.Sheets[firstSheetName]
  if (!worksheet) throw new Error('The Excel workbook does not contain a worksheet.')
  const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' })
    .filter(row => row.some(value => value != null && String(value).trim()))
    .map(row => row.map(excelCellToString))
  return parseBulkRows(rows, template)
}

/** The "Download CSV template" file: headers plus one example row. */
export function buildCsvTemplate(template?: CertificateTemplate) {
  const dynamicFields = getDynamicTemplateFields(template)
  const headers = [
    'studentName', 'certificateNumber',
    ...(!template ? ['title', 'course', 'grade'] : []),
    'issueDate', 'expiryDate', 'recipientEmail', 'institutionReference',
    ...dynamicFields.map(f => f.name),
  ]
  const example = [
    'Example Student', 'INST-2026-001',
    ...(!template ? ['Bachelor of Science', 'Computer Science', '8.5'] : []),
    '2026-06-01', '', '', '',
    ...dynamicFields.map(() => ''),
  ]
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [headers, example].map(r => r.map(cell).join(',')).join('\r\n')
}
