import { apiRequest } from '@/lib/auth/api'

export interface CertificateTemplate {
  id: number
  institutionId: number
  createdBy: number
  templateName: string
  description: string | null
  documentType: 'semester_result' | 'degree_certificate'
  pageSize: 'A4' | 'A3' | 'LETTER' | 'CUSTOM'
  orientation: 'portrait' | 'landscape'
  pageWidth: number
  pageHeight: number
  status: 'draft' | 'active' | 'archived'
  createdAt: string
  updatedAt: string
  version?: {
    id: number
    versionNumber: number
    layoutJson: Record<string, unknown>
    schemaJson: Record<string, unknown>
    backgroundAssetId: number | null
  } | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function dataOf(response: unknown): Record<string, unknown> {
  if (!isRecord(response) || !isRecord(response.data)) {
    throw new Error('The template service returned an invalid response.')
  }
  return response.data
}

function parseTemplate(value: unknown): CertificateTemplate {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    typeof value.institutionId !== 'number' ||
    typeof value.createdBy !== 'number' ||
    typeof value.templateName !== 'string' ||
    (typeof value.description !== 'string' && value.description !== null) ||
    !['semester_result', 'degree_certificate'].includes(String(value.documentType)) ||
    !['A4', 'A3', 'LETTER', 'CUSTOM'].includes(String(value.pageSize)) ||
    !['portrait', 'landscape'].includes(String(value.orientation)) ||
    typeof value.pageWidth !== 'number' ||
    typeof value.pageHeight !== 'number' ||
    !['draft', 'active', 'archived'].includes(String(value.status)) ||
    typeof value.createdAt !== 'string' ||
    typeof value.updatedAt !== 'string'
  ) {
    throw new Error('The template service returned invalid template data.')
  }
  let version: CertificateTemplate['version']
  if (value.version !== undefined && value.version !== null) {
    const raw = value.version
    if (
      !isRecord(raw) ||
      typeof raw.id !== 'number' ||
      typeof raw.versionNumber !== 'number' ||
      !isRecord(raw.layoutJson) ||
      !isRecord(raw.schemaJson) ||
      (typeof raw.backgroundAssetId !== 'number' && raw.backgroundAssetId !== null)
    ) {
      throw new Error('The template service returned an invalid template version.')
    }
    version = {
      id: raw.id,
      versionNumber: raw.versionNumber,
      layoutJson: raw.layoutJson,
      schemaJson: raw.schemaJson,
      backgroundAssetId: raw.backgroundAssetId,
    }
  } else {
    version = null
  }
  return {
    id: value.id,
    institutionId: value.institutionId,
    createdBy: value.createdBy,
    templateName: value.templateName,
    description: value.description,
    documentType: value.documentType as CertificateTemplate['documentType'],
    pageSize: value.pageSize as CertificateTemplate['pageSize'],
    orientation: value.orientation as CertificateTemplate['orientation'],
    pageWidth: value.pageWidth,
    pageHeight: value.pageHeight,
    status: value.status as CertificateTemplate['status'],
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    version,
  }
}

export async function listCertificateTemplates(token: string): Promise<CertificateTemplate[]> {
  const data = dataOf(await apiRequest('/issuer/templates', token))
  if (!Array.isArray(data.templates)) {
    throw new Error('The template service returned an invalid template list.')
  }
  return data.templates.map(parseTemplate)
}

export function templateHasQrCode(template: CertificateTemplate): boolean {
  const pdfmeTemplate = template.version?.layoutJson.pdfmeTemplate
  if (!isRecord(pdfmeTemplate) || !Array.isArray(pdfmeTemplate.schemas)) return false
  return pdfmeTemplate.schemas.some((page) =>
    Array.isArray(page) && page.some((field) =>
      isRecord(field) && field.type === 'qrcode',
    ),
  )
}
