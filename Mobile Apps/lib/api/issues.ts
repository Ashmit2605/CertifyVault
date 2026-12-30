import * as FileSystem from 'expo-file-system/legacy'
import { apiBaseUrl } from '@/lib/auth/config'
import { apiRequest } from '@/lib/auth/api'
import { downloadAuthenticatedFile } from '@/lib/api/authenticatedFile'

export type IssueStatus = 'NEW' | 'UNDER_REVIEW' | 'RESOLVED' | 'DECLINED'
export type IssueType =
  | 'INCORRECT_INFORMATION'
  | 'NAME_CHANGE'
  | 'MISSING_CREDENTIAL_DETAIL'
  | 'CERTIFICATE_NOT_ACCESSIBLE'
  | 'OTHER'

export interface IssueTypeOption {
  value: IssueType
  label: string
}

export interface IssueCertificate {
  certificateId: string
  title: string
  issuer: string
  issueDate: string | null
  status: string
}

export interface HolderIssue {
  id: number
  referenceNo: string
  issueType: IssueType
  description: string
  status: IssueStatus
  priority: 'HIGH' | 'NORMAL'
  submittedAt: string
  certificateId: string
  credential: string
  latestIssuerNote: string | null
}

export interface IssueAttachment {
  id: number
  fileName: string
  mimeType: string
  size: number
}

export interface IssueActivity {
  id: number
  label: string
  note: string | null
  actorId: number
  actorName: string
  actorRole: string
  createdAt: string
}

export interface IssuerIssue {
  id: number
  referenceNo: string
  holderName: string
  email: string
  certificateId: string
  credential: string
  issueType: IssueType
  description: string
  submittedAt: string
  status: IssueStatus
  priority: 'HIGH' | 'NORMAL'
}

export interface IssuerIssueDetail extends IssuerIssue {
  attachments: IssueAttachment[]
  activity: IssueActivity[]
}

export interface IssuerIssueCounts {
  all: number
  NEW: number
  UNDER_REVIEW: number
  RESOLVED: number
  DECLINED: number
}

export interface IssuerIssueList {
  items: IssuerIssue[]
  total: number
  page: number
  pageSize: number
  counts: IssuerIssueCounts
}

export interface HolderIssueDetail extends Omit<HolderIssue, 'latestIssuerNote'> {
  holderName: string
  email: string
  attachments: IssueAttachment[]
  activity: IssueActivity[]
}

export interface SelectedIssueFile {
  uri: string
  name: string
  mimeType: string
  size: number | null
}

type NativeFilePart = { uri: string; name: string; type: string }
type ReactNativeFormData = FormData & {
  append(name: string, value: NativeFilePart): void
}

const ISSUE_TYPES: readonly IssueType[] = [
  'INCORRECT_INFORMATION',
  'NAME_CHANGE',
  'MISSING_CREDENTIAL_DETAIL',
  'CERTIFICATE_NOT_ACCESSIBLE',
  'OTHER',
]
const ISSUE_STATUSES: readonly IssueStatus[] = ['NEW', 'UNDER_REVIEW', 'RESOLVED', 'DECLINED']
const MIME_EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
}
const MAX_FILE_BYTES = 10 * 1024 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function nullableString(value: unknown): value is string | null {
  return typeof value === 'string' || value === null
}

function dataOf(response: unknown, service: string) {
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error(`The ${service} service returned an invalid response.`)
  }
  return response.data
}

function isIssueType(value: unknown): value is IssueType {
  return typeof value === 'string' && ISSUE_TYPES.includes(value as IssueType)
}

function isIssueStatus(value: unknown): value is IssueStatus {
  return typeof value === 'string' && ISSUE_STATUSES.includes(value as IssueStatus)
}

function parseCertificate(value: unknown): IssueCertificate {
  if (
    !isRecord(value) ||
    typeof value.certificateId !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.issuer !== 'string' ||
    !nullableString(value.issueDate) ||
    typeof value.status !== 'string'
  ) {
    throw new Error('The certificate service returned an invalid certificate.')
  }
  return {
    certificateId: value.certificateId,
    title: value.title,
    issuer: value.issuer,
    issueDate: value.issueDate,
    status: value.status,
  }
}

function parseListIssue(value: unknown): HolderIssue {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    typeof value.referenceNo !== 'string' ||
    !isIssueType(value.issueType) ||
    typeof value.description !== 'string' ||
    !isIssueStatus(value.status) ||
    (value.priority !== 'HIGH' && value.priority !== 'NORMAL') ||
    typeof value.createdAt !== 'string' ||
    typeof value.certificateId !== 'string' ||
    typeof value.credential !== 'string' ||
    !nullableString(value.latestIssuerNote)
  ) {
    throw new Error('The issues service returned an invalid issue.')
  }
  return {
    id: value.id,
    referenceNo: value.referenceNo,
    issueType: value.issueType,
    description: value.description,
    status: value.status,
    priority: value.priority,
    submittedAt: value.createdAt,
    certificateId: value.certificateId,
    credential: value.credential,
    latestIssuerNote: value.latestIssuerNote,
  }
}

function parseAttachment(value: unknown): IssueAttachment {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    typeof value.fileName !== 'string' ||
    typeof value.mimeType !== 'string' ||
    typeof value.size !== 'number' ||
    !Number.isSafeInteger(value.size) ||
    value.size < 1 ||
    value.size > MAX_FILE_BYTES
  ) {
    throw new Error('The issues service returned invalid attachment information.')
  }
  return { id: value.id, fileName: value.fileName, mimeType: value.mimeType, size: value.size }
}

function parseActivity(value: unknown): IssueActivity {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    typeof value.label !== 'string' ||
    !nullableString(value.note) ||
    typeof value.actorId !== 'number' ||
    typeof value.actorName !== 'string' ||
    typeof value.actorRole !== 'string' ||
    typeof value.createdAt !== 'string'
  ) {
    throw new Error('The issues service returned invalid issue history.')
  }
  return {
    id: value.id,
    label: value.label,
    note: value.note,
    actorId: value.actorId,
    actorName: value.actorName,
    actorRole: value.actorRole,
    createdAt: value.createdAt,
  }
}

function parseIssueDetail(value: unknown): HolderIssueDetail {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    typeof value.referenceNo !== 'string' ||
    !isIssueType(value.issueType) ||
    typeof value.description !== 'string' ||
    !isIssueStatus(value.status) ||
    (value.priority !== 'HIGH' && value.priority !== 'NORMAL') ||
    typeof value.submittedAt !== 'string' ||
    typeof value.certificateId !== 'string' ||
    typeof value.credential !== 'string' ||
    typeof value.holderName !== 'string' ||
    typeof value.email !== 'string' ||
    !Array.isArray(value.attachments) ||
    !Array.isArray(value.activity)
  ) {
    throw new Error('The issues service returned invalid issue details.')
  }
  return {
    id: value.id,
    referenceNo: value.referenceNo,
    issueType: value.issueType,
    description: value.description,
    status: value.status,
    priority: value.priority,
    submittedAt: value.submittedAt,
    certificateId: value.certificateId,
    credential: value.credential,
    holderName: value.holderName,
    email: value.email,
    attachments: value.attachments.map(parseAttachment),
    activity: value.activity.map(parseActivity),
  }
}

function parseIssuerIssue(value: unknown): IssuerIssue {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    typeof value.referenceNo !== 'string' ||
    typeof value.holderName !== 'string' ||
    typeof value.email !== 'string' ||
    typeof value.certificateId !== 'string' ||
    typeof value.credential !== 'string' ||
    !isIssueType(value.issueType) ||
    typeof value.description !== 'string' ||
    typeof value.submittedAt !== 'string' ||
    !isIssueStatus(value.status) ||
    (value.priority !== 'HIGH' && value.priority !== 'NORMAL')
  ) {
    throw new Error('The issues service returned an invalid issuer issue.')
  }
  return {
    id: value.id,
    referenceNo: value.referenceNo,
    holderName: value.holderName,
    email: value.email,
    certificateId: value.certificateId,
    credential: value.credential,
    issueType: value.issueType,
    description: value.description,
    submittedAt: value.submittedAt,
    status: value.status,
    priority: value.priority,
  }
}

function parseIssuerIssueDetail(value: unknown): IssuerIssueDetail {
  const summary = parseIssuerIssue(value)
  if (!isRecord(value) || !Array.isArray(value.attachments) || !Array.isArray(value.activity)) {
    throw new Error('The issues service returned invalid issue details.')
  }
  return {
    ...summary,
    attachments: value.attachments.map(parseAttachment),
    activity: value.activity.map(parseActivity),
  }
}

function parseIssuerIssueCounts(value: unknown): IssuerIssueCounts {
  if (
    !isRecord(value) ||
    typeof value.all !== 'number' ||
    typeof value.NEW !== 'number' ||
    typeof value.UNDER_REVIEW !== 'number' ||
    typeof value.RESOLVED !== 'number' ||
    typeof value.DECLINED !== 'number'
  ) {
    throw new Error('The issuer issue counts response is invalid.')
  }
  return {
    all: value.all,
    NEW: value.NEW,
    UNDER_REVIEW: value.UNDER_REVIEW,
    RESOLVED: value.RESOLVED,
    DECLINED: value.DECLINED,
  }
}

export async function getIssueTypeOptions(token: string): Promise<IssueTypeOption[]> {
  const types = dataOf(await apiRequest('/issues/types', token), 'issue types').types
  if (!Array.isArray(types)) throw new Error('The issue types response is invalid.')
  return types.map((value): IssueTypeOption => {
    if (!isRecord(value) || !isIssueType(value.value) || typeof value.label !== 'string') {
      throw new Error('The issue types response is invalid.')
    }
    return { value: value.value, label: value.label }
  })
}

export async function getIssueCertificates(token: string): Promise<IssueCertificate[]> {
  const certificates = dataOf(await apiRequest('/certificates/mine', token), 'certificate').certificates
  if (!Array.isArray(certificates)) throw new Error('The certificate list response is invalid.')
  return certificates.map(parseCertificate)
}

export async function getHolderIssues(token: string): Promise<HolderIssue[]> {
  const issues = dataOf(await apiRequest('/issues/mine', token), 'issues').issues
  if (!Array.isArray(issues)) throw new Error('The issue list response is invalid.')
  return issues.map(parseListIssue)
}

export async function getHolderIssueDetail(token: string, issueId: number): Promise<HolderIssueDetail> {
  const data = dataOf(await apiRequest(`/issues/${issueId}`, token), 'issues')
  return parseIssueDetail(data.issue)
}

export async function createHolderIssue(
  token: string,
  certificateId: string,
  issueType: IssueType,
  description: string,
  file?: SelectedIssueFile,
): Promise<HolderIssueDetail> {
  const formData = new FormData()
  formData.append('certificateId', certificateId)
  formData.append('issueType', issueType)
  formData.append('description', description)
  if (file) {
    if (!MIME_EXTENSIONS[file.mimeType]) {
      throw new Error('Upload a PDF or a PNG, JPEG, GIF, or WebP image.')
    }
    const nativeFormData = formData as ReactNativeFormData
    nativeFormData.append('file', {
      uri: file.uri,
      name: file.name,
      type: file.mimeType,
    })
  }
  const data = dataOf(await apiRequest('/issues', token, { method: 'POST', body: formData }), 'issues')
  return parseIssueDetail(data.issue)
}

export async function downloadIssueAttachment(
  token: string,
  issueId: number,
  attachment: IssueAttachment,
): Promise<string> {
  const extension = MIME_EXTENSIONS[attachment.mimeType]
  if (!extension) throw new Error('This attachment type cannot be opened in the app.')
  if (!FileSystem.cacheDirectory) throw new Error('Temporary file storage is unavailable on this device.')

  const fileUri = `${FileSystem.cacheDirectory}issue-${issueId}-attachment-${attachment.id}.${extension}`
  let result: FileSystem.FileSystemDownloadResult
  try {
    result = await FileSystem.downloadAsync(
      `${apiBaseUrl}/issues/${issueId}/attachments/${attachment.id}`,
      fileUri,
      { headers: { Authorization: `Bearer ${token}`, Accept: attachment.mimeType } },
    )
  } catch (error) {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    throw error
  }

  if (result.status < 200 || result.status >= 300) {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    if (result.status === 401) throw new Error('Your session expired. Sign in again to access this attachment.')
    if (result.status === 403) throw new Error('You do not have permission to access this attachment.')
    if (result.status === 404) throw new Error('This attachment is no longer available.')
    throw new Error('The attachment could not be downloaded.')
  }

  const info = await FileSystem.getInfoAsync(fileUri)
  if (!info.exists || info.isDirectory || !info.size || info.size < 1) {
    await FileSystem.deleteAsync(fileUri, { idempotent: true }).catch(() => undefined)
    throw new Error('The attachment download was empty or incomplete.')
  }

  return fileUri
}

export async function getIssuerIssueTypeOptions(token: string): Promise<IssueTypeOption[]> {
  return getIssueTypeOptions(token)
}

export async function listIssuerIssues(
  token: string,
  filters: {
    status: IssueStatus | 'ALL'
    category: IssueType | 'ALL'
    search: string
    page: number
    pageSize: number
  },
): Promise<IssuerIssueList> {
  const query = new URLSearchParams({
    page: String(filters.page),
    pageSize: String(filters.pageSize),
  })
  if (filters.status !== 'ALL') query.set('status', filters.status)
  if (filters.category !== 'ALL') query.set('category', filters.category)
  if (filters.search.trim()) query.set('search', filters.search.trim())
  const data = dataOf(await apiRequest(`/issuer/issues?${query.toString()}`, token), 'issues')
  if (
    !Array.isArray(data.items) ||
    typeof data.total !== 'number' ||
    typeof data.page !== 'number' ||
    typeof data.pageSize !== 'number'
  ) {
    throw new Error('The issuer issue list response is invalid.')
  }
  return {
    items: data.items.map(parseIssuerIssue),
    total: data.total,
    page: data.page,
    pageSize: data.pageSize,
    counts: parseIssuerIssueCounts(data.counts),
  }
}

export async function getIssuerIssue(token: string, issueId: number): Promise<IssuerIssueDetail> {
  const data = dataOf(await apiRequest(`/issuer/issues/${issueId}`, token), 'issues')
  return parseIssuerIssueDetail(data.issue)
}

export async function updateIssuerIssueStatus(
  token: string,
  issueId: number,
  status: IssueStatus,
  note?: string,
): Promise<IssuerIssueDetail> {
  const data = dataOf(await apiRequest(`/issuer/issues/${issueId}/status`, token, {
    method: 'PATCH',
    body: JSON.stringify({ status, ...(note?.trim() ? { note: note.trim() } : {}) }),
  }), 'issues')
  return parseIssuerIssueDetail(data.issue)
}

export async function downloadIssuerIssueAttachment(
  token: string,
  issueId: number,
  attachment: IssueAttachment,
): Promise<string> {
  const extension = MIME_EXTENSIONS[attachment.mimeType]
  if (!extension) throw new Error('This attachment type cannot be opened in the app.')
  if (!FileSystem.cacheDirectory) throw new Error('Temporary file storage is unavailable on this device.')
  return downloadAuthenticatedFile(
    `${apiBaseUrl}/issues/${issueId}/attachments/${attachment.id}`,
    token,
    `${FileSystem.cacheDirectory}issuer-issue-${issueId}-attachment-${attachment.id}.${extension}`,
    attachment.mimeType,
  )
}
