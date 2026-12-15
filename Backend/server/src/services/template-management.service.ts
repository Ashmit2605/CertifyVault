import { and, desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { db } from "../db/index.js";
import { documentTemplates, templateAssets, templateVersions, users } from "../db/schema.js";

export class TemplateServiceError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
  }
}

const registry: Record<string, Set<string>> = {
  semester_result: new Set([
    "student_name","prn","roll_number","enrollment_number","course_name","branch","department","academic_year","semester","examination_session","date_of_birth","sgpa","cgpa","total_marks","obtained_marks","percentage","result_status","credits_earned","issue_date","institution_name","institution_logo","institution_address","university_name","authorized_signatory","signatory_designation",
  ]),
  degree_certificate: new Set([
    "student_name","prn","enrollment_number","course_name","degree_name","branch","specialization","passing_year","completion_date","institution_name","institution_logo","university_name","institution_address","authorized_signatory","signatory_designation","institution_seal","certificate_number","issue_date","verification_url","qr_code",
  ]),
};

const subjectFields = new Set([
  "subject_code","subject_name","maximum_marks","obtained_marks","grade","credits","grade_points","subject_result",
]);

function pageDimensions(pageSize: string, orientation: string, width?: number, height?: number) {
  const normalized = pageSize.toUpperCase();
  let base: [number, number];
  if (normalized === "A3") base = [841.89, 1190.55];
  else if (normalized === "LETTER") base = [612, 792];
  else if (normalized === "CUSTOM") base = [width ?? 595.28, height ?? 841.89];
  else base = [595.28, 841.89];
  if (orientation === "landscape") return { width: Math.round(base[1]), height: Math.round(base[0]) };
  return { width: Math.round(base[0]), height: Math.round(base[1]) };
}

async function issuerForClerkId(clerkUserId: string) {
  const [issuer] = await db.select({ id: users.id, role: users.role, isActive: users.isActive }).from(users).where(eq(users.clerkId, clerkUserId)).limit(1);
  if (!issuer || !issuer.isActive || issuer.role !== "issuer") throw new TemplateServiceError("An active issuer profile is required.", 403);
  return issuer;
}

async function ownedTemplate(templateId: number, issuerId: number) {
  const [template] = await db.select().from(documentTemplates).where(and(eq(documentTemplates.id, templateId), eq(documentTemplates.institutionId, issuerId))).limit(1);
  if (!template) throw new TemplateServiceError("Template not found.", 404);
  return template;
}

export async function listTemplates(clerkUserId: string) {
  const issuer = await issuerForClerkId(clerkUserId);
  const rows = await db.select().from(documentTemplates).where(eq(documentTemplates.institutionId, issuer.id)).orderBy(desc(documentTemplates.updatedAt));
  return Promise.all(rows.map(async (template) => {
    const [version] = await db.select().from(templateVersions).where(eq(templateVersions.templateId, template.id)).orderBy(desc(templateVersions.versionNumber)).limit(1);
    return { ...template, version };
  }));
}

export async function createTemplate(clerkUserId: string, input: Record<string, unknown>) {
  const issuer = await issuerForClerkId(clerkUserId);
  const templateName = typeof input.templateName === "string" ? input.templateName.trim() : "";
  const documentType = typeof input.documentType === "string" ? input.documentType : "";
  const pageSize = typeof input.pageSize === "string" ? input.pageSize : "";
  const orientation = typeof input.orientation === "string" ? input.orientation : "";
  if (!templateName) throw new TemplateServiceError("Template name is required.");
  if (!["semester_result", "degree_certificate"].includes(documentType)) throw new TemplateServiceError("Invalid document type.");
  if (!["A4", "A3", "LETTER", "CUSTOM"].includes(pageSize)) throw new TemplateServiceError("Invalid page size.");
  if (!["portrait", "landscape"].includes(orientation)) throw new TemplateServiceError("Invalid page orientation.");
  const dimensions = pageDimensions(pageSize, orientation, typeof input.pageWidth === "number" ? input.pageWidth : undefined, typeof input.pageHeight === "number" ? input.pageHeight : undefined);
  const [template] = await db.insert(documentTemplates).values({
    institutionId: issuer.id,
    createdBy: issuer.id,
    templateName,
    description: typeof input.description === "string" ? input.description.trim() : null,
    documentType,
    pageSize,
    orientation,
    pageWidth: dimensions.width,
    pageHeight: dimensions.height,
    status: "draft",
  }).returning();
  if (!template) throw new TemplateServiceError("Unable to create template.", 500);
  const layout = { document: { type: documentType, pageSize, orientation, width: dimensions.width, height: dimensions.height, unit: "pt" }, background: null, elements: [] };
  await db.insert(templateVersions).values({ templateId: template.id, versionNumber: 1, layoutJson: layout, schemaJson: { documentType, fields: [] } });
  return getTemplate(clerkUserId, template.id);
}

function validateLayout(layout: unknown, documentType: string) {
  if (typeof layout !== "object" || layout === null) throw new TemplateServiceError("Invalid layout.");
  const record = layout as Record<string, unknown>;
  if (!Array.isArray(record.elements)) throw new TemplateServiceError("Layout elements must be an array.");
  for (const element of record.elements) {
    if (typeof element !== "object" || element === null) throw new TemplateServiceError("Invalid layout element.");
    const el = element as Record<string, unknown>;
    if (typeof el.id !== "string" || typeof el.type !== "string") throw new TemplateServiceError("Layout elements require id and type.");
    if (el.type === "dynamic_text" || el.type === "subject_table") {
      if (el.type === "dynamic_text") {
        if (typeof el.fieldKey !== "string" || !registry[documentType]?.has(el.fieldKey)) throw new TemplateServiceError(`Invalid dynamic field: ${String(el.fieldKey)}`);
      } else {
        if (!Array.isArray(el.columns)) throw new TemplateServiceError("Subject table columns are required.");
        for (const column of el.columns as unknown[]) {
          if (typeof column !== "object" || column === null || typeof (column as Record<string, unknown>).fieldKey !== "string") throw new TemplateServiceError("Invalid subject table column.");
          if (!subjectFields.has((column as Record<string, unknown>).fieldKey as string)) throw new TemplateServiceError("Invalid subject field mapping.");
        }
      }
    }
  }
  return record;
}

export async function getTemplate(clerkUserId: string, templateId: number) {
  const issuer = await issuerForClerkId(clerkUserId);
  const template = await ownedTemplate(templateId, issuer.id);
  const [version] = await db.select().from(templateVersions).where(eq(templateVersions.templateId, template.id)).orderBy(desc(templateVersions.versionNumber)).limit(1);
  const assets = await db.select().from(templateAssets).where(eq(templateAssets.templateId, template.id)).orderBy(desc(templateAssets.createdAt));
  return { ...template, version, assets };
}

export async function updateTemplate(clerkUserId: string, templateId: number, input: Record<string, unknown>) {
  const issuer = await issuerForClerkId(clerkUserId);
  const template = await ownedTemplate(templateId, issuer.id);
  const layout = validateLayout(input.layout, template.documentType);
  const [latest] = await db.select().from(templateVersions).where(eq(templateVersions.templateId, template.id)).orderBy(desc(templateVersions.versionNumber)).limit(1);
  const versionNumber = (latest?.versionNumber ?? 0) + 1;
  await db.insert(templateVersions).values({
    templateId: template.id,
    versionNumber,
    layoutJson: layout,
    schemaJson: { documentType: template.documentType, fields: input.schema ?? [] },
    backgroundAssetId: typeof input.backgroundAssetId === "number" ? input.backgroundAssetId : null,
  });
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof input.templateName === "string" && input.templateName.trim()) updates.templateName = input.templateName.trim();
  if (typeof input.description === "string") updates.description = input.description.trim();
  if (typeof input.status === "string" && ["draft", "active", "archived"].includes(input.status)) updates.status = input.status;
  await db.update(documentTemplates).set(updates).where(eq(documentTemplates.id, template.id));
  return getTemplate(clerkUserId, template.id);
}

export async function duplicateTemplate(clerkUserId: string, templateId: number) {
  const issuer = await issuerForClerkId(clerkUserId);
  const source = await ownedTemplate(templateId, issuer.id);
  const [latest] = await db.select().from(templateVersions).where(eq(templateVersions.templateId, source.id)).orderBy(desc(templateVersions.versionNumber)).limit(1);
  const [copy] = await db.insert(documentTemplates).values({
    institutionId: issuer.id, createdBy: issuer.id, templateName: `${source.templateName} (Copy)`,
    description: source.description, documentType: source.documentType, pageSize: source.pageSize,
    orientation: source.orientation, pageWidth: source.pageWidth, pageHeight: source.pageHeight, status: "draft",
  }).returning();
  if (!copy) throw new TemplateServiceError("Unable to duplicate template.", 500);
  await db.insert(templateVersions).values({
    templateId: copy.id, versionNumber: 1,
    layoutJson: latest?.layoutJson ?? { document: {}, elements: [] },
    schemaJson: latest?.schemaJson ?? { documentType: source.documentType, fields: [] },
    backgroundAssetId: latest?.backgroundAssetId ?? null,
  });
  return getTemplate(clerkUserId, copy.id);
}

export async function deleteTemplate(clerkUserId: string, templateId: number) {
  const issuer = await issuerForClerkId(clerkUserId);
  await ownedTemplate(templateId, issuer.id);
  const assets = await db.select().from(templateAssets).where(eq(templateAssets.templateId, templateId));
  await db.delete(documentTemplates).where(and(eq(documentTemplates.id, templateId), eq(documentTemplates.institutionId, issuer.id)));
  for (const asset of assets) await removeAssetFile(asset.storagePath);
}

function assetRoot() {
  return path.resolve(process.env.TEMPLATE_ASSET_STORAGE_PATH ?? path.join(process.cwd(), "private-template-assets"));
}

export async function storeTemplateAsset(clerkUserId: string, templateId: number, input: { bytes: Buffer; mimeType: string; filename: string; assetType: "background" | "logo" | "signature" | "image" }) {
  const issuer = await issuerForClerkId(clerkUserId);
  await ownedTemplate(templateId, issuer.id);
  if (input.bytes.length === 0 || input.bytes.length > 10 * 1024 * 1024) throw new TemplateServiceError("Asset must be between 1 byte and 10MB.", 413);
  const allowed = new Set(["application/pdf", "image/png", "image/jpeg"]);
  if (!allowed.has(input.mimeType)) throw new TemplateServiceError("Only PDF, PNG, JPG, and JPEG assets are supported.");
  const validContent =
    (input.mimeType === "application/pdf" && input.bytes.subarray(0, 5).toString("ascii") === "%PDF-") ||
    (input.mimeType === "image/png" && input.bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (input.mimeType === "image/jpeg" && input.bytes.length >= 3 && input.bytes[0] === 0xff && input.bytes[1] === 0xd8 && input.bytes[2] === 0xff);
  if (!validContent) throw new TemplateServiceError("The uploaded file content does not match its file type.");
  const key = `${randomUUID()}-${input.filename.replace(/[^a-zA-Z0-9.-]/g, "_").slice(0, 180)}`;
  const storagePath = `templates/${issuer.id}/${templateId}/${key}`;
  const root = assetRoot();
  const filePath = path.resolve(root, storagePath);
  if (!filePath.startsWith(`${root}${path.sep}`)) throw new TemplateServiceError("Invalid asset path.");
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await writeFile(filePath, input.bytes, { flag: "wx", mode: 0o600 });
  try {
    const [asset] = await db.insert(templateAssets).values({
      institutionId: issuer.id, templateId, assetType: input.assetType,
      originalFilename: input.filename, storagePath, mimeType: input.mimeType, fileSize: input.bytes.length,
    }).returning();
    return asset;
  } catch (error) {
    await rm(filePath, { force: true });
    throw error;
  }
}

async function removeAssetFile(storagePath: string) {
  const root = assetRoot();
  const filePath = path.resolve(root, storagePath);
  if (filePath.startsWith(`${root}${path.sep}`)) await rm(filePath, { force: true });
}

export async function readTemplateAsset(clerkUserId: string, templateId: number, assetId: number) {
  const issuer = await issuerForClerkId(clerkUserId);
  await ownedTemplate(templateId, issuer.id);
  const [asset] = await db.select().from(templateAssets).where(and(eq(templateAssets.id, assetId), eq(templateAssets.templateId, templateId), eq(templateAssets.institutionId, issuer.id))).limit(1);
  if (!asset) throw new TemplateServiceError("Asset not found.", 404);
  const root = assetRoot();
  const filePath = path.resolve(root, asset.storagePath);
  if (!filePath.startsWith(`${root}${path.sep}`)) throw new TemplateServiceError("Invalid asset path.");
  return { asset, bytes: await readFile(filePath) };
}
