const apiBaseUrl = (import.meta.env.VITE_API_URL || "http://localhost:5000/api").replace(/\/+$/, "");

export interface TemplateAsset {
  id: number;
  assetType: "background" | "logo" | "signature" | "image";
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  createdAt: string;
}

export interface CertificateTemplate {
  id: number;
  institutionId: number;
  createdBy: number;
  templateName: string;
  description: string | null;
  documentType: "semester_result" | "degree_certificate";
  pageSize: "A4" | "A3" | "LETTER" | "CUSTOM";
  orientation: "portrait" | "landscape";
  pageWidth: number;
  pageHeight: number;
  status: "draft" | "active" | "archived";
  createdAt: string;
  updatedAt: string;
  version?: { id: number; versionNumber: number; layoutJson: Record<string, unknown>; schemaJson: Record<string, unknown>; backgroundAssetId: number | null } | null;
  assets?: TemplateAsset[];
}

export function templateHasQrCode(template: CertificateTemplate) {
  const layout = template.version?.layoutJson;
  if (!layout || typeof layout !== "object") return false;
  const pdfmeTemplate = layout.pdfmeTemplate;
  if (!pdfmeTemplate || typeof pdfmeTemplate !== "object" || !("schemas" in pdfmeTemplate)) return false;
  const schemas = pdfmeTemplate.schemas;
  return Array.isArray(schemas) && schemas.some((page) =>
    Array.isArray(page) && page.some((field) =>
      typeof field === "object" && field !== null && "type" in field && field.type === "qrcode",
    ),
  );
}

async function request(path: string, token: string, options: RequestInit = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body instanceof FormData ? {} : options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof result === "object" && result !== null && "message" in result && typeof result.message === "string"
      ? result.message
      : "The template service could not complete this request.";
    throw new Error(message);
  }
  if (typeof result !== "object" || result === null || !("data" in result) || typeof result.data !== "object" || result.data === null) {
    throw new Error("The template service returned an invalid response.");
  }
  return result.data as Record<string, unknown>;
}

export async function listCertificateTemplates(token: string) {
  const data = await request("/issuer/templates", token);
  if (!Array.isArray(data.templates)) throw new Error("The template service returned an invalid template list.");
  return data.templates as CertificateTemplate[];
}

export async function createCertificateTemplate(token: string, input: {
  templateName: string;
  pageSize: "A4" | "A3" | "LETTER" | "CUSTOM";
  orientation: "portrait" | "landscape";
  pageWidth?: number;
  pageHeight?: number;
  description?: string;
}) {
  const data = await request("/issuer/templates", token, { method: "POST", body: JSON.stringify(input) });
  return data.template as CertificateTemplate;
}

export async function getCertificateTemplate(token: string, id: number) {
  const data = await request(`/issuer/templates/${id}`, token);
  return data.template as CertificateTemplate;
}

export async function updateCertificateTemplate(token: string, id: number, input: {
  templateName?: string;
  description?: string;
  status?: "draft" | "active" | "archived";
  layout?: Record<string, unknown>;
  schema?: Record<string, unknown>;
  backgroundAssetId?: number | null;
}) {
  const data = await request(`/issuer/templates/${id}`, token, { method: "PUT", body: JSON.stringify(input) });
  return data.template as CertificateTemplate;
}

export async function duplicateCertificateTemplate(token: string, id: number) {
  const data = await request(`/issuer/templates/${id}/duplicate`, token, { method: "POST" });
  return data.template as CertificateTemplate;
}

export async function deleteCertificateTemplate(token: string, id: number) {
  await request(`/issuer/templates/${id}`, token, { method: "DELETE" });
}

export async function uploadCertificateTemplateAsset(
  token: string,
  templateId: number,
  file: Blob,
  filename: string,
  mimeType: string,
  assetType: "background" | "logo" | "signature" | "image",
) {
  const data = await request(`/issuer/templates/${templateId}/assets`, token, {
    method: "POST",
    body: file,
    headers: {
      "Content-Type": mimeType,
      "X-File-Name": filename,
      "X-Asset-Type": assetType,
    },
  });
  return data.asset as TemplateAsset;
}

export function certificateTemplateAssetUrl(templateId: number, assetId: number) {
  return `${apiBaseUrl}/issuer/templates/${templateId}/assets/${assetId}`;
}

export async function fetchCertificateTemplateAsset(token: string, templateId: number, assetId: number) {
  const response = await fetch(certificateTemplateAssetUrl(templateId, assetId), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error("Unable to load the template background.");
  return response.blob();
}

export async function previewCertificateTemplate(token: string, templateId: number) {
  const response = await fetch(`${apiBaseUrl}/issuer/templates/${templateId}/preview`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(result?.message ?? "Unable to generate template preview.");
  }
  return response.blob();
}

export interface TemplateOcrField {
  name: string;
  text: string;
  pageIndex: number;
  pageNumber: number;
  normalizedBbox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  confidence: number;
  source: "text_layer" | "ocr";
  matchedAcademicField: string | null;
  fontName: string | null;
  fontSize: number | null;
  fontWeight: "normal" | "bold" | null;
  fontStyle: "normal" | "italic" | null;
  fontColor: string | null;
}

export interface TemplateOcrPageSummary {
  pageNumber: number;
  width: number;
  height: number;
  extractionMethod: "text_layer" | "ocr" | "hybrid";
  blockCount: number;
  averageConfidence: number | null;
}

export interface TemplateOcrExtractionResult {
  pageCount: number;
  pages: TemplateOcrPageSummary[];
  fields: TemplateOcrField[];
  warnings: string[];
  processingMs: number;
  extractor: string;
}

export async function extractTemplateOcrFields(
  token: string,
  file: Blob,
  filename = "template.pdf",
): Promise<TemplateOcrExtractionResult> {
  const data = await request("/issuer/templates/extract-ocr-fields", token, {
    method: "POST",
    body: file,
    headers: {
      "Content-Type": "application/pdf",
      "X-File-Name": encodeURIComponent(filename),
    },
  });
  if (!Array.isArray(data.fields) || !Array.isArray(data.pages)) {
    throw new Error("The OCR template service returned an invalid extraction response.");
  }
  return data as unknown as TemplateOcrExtractionResult;
}
