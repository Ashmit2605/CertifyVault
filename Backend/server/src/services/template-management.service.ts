import { and, desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { db } from "../db/index.js";
import { certificates, documentTemplates, templateAssets, templateVersions, users } from "../db/schema.js";
import { generate } from "@pdfme/generator";
import { text, image, svg, barcodes, table, line, rectangle, ellipse, multiVariableText, list } from "@pdfme/schemas";
import type { Template } from "@pdfme/common";

export class TemplateServiceError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
  }
}

const pdfmePlugins = {
  text,
  image,
  svg,
  ...barcodes,
  table,
  line,
  rectangle,
  ellipse,
  multiVariableText,
  list,
};

const dynamicSchemaTypes = new Set([
  "text", "multiVariableText", "image", "signature", "svg", "table", "list",
  "date", "dateTime", "time", "select", "radioGroup", "checkbox", "circleMark",
  "qrcode", "japanpost", "ean13", "ean8", "code39", "code128", "nw7",
  "itf14", "upca", "upce", "gs1datamatrix", "pdf417",
]);
const supportedSchemaTypes = new Set([...dynamicSchemaTypes, "line", "rectangle", "ellipse"]);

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
  const documentType = typeof input.documentType === "string" ? input.documentType : "degree_certificate";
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
  const layout = {
    document: { type: documentType, pageSize, orientation, width: dimensions.width, height: dimensions.height, unit: "pt" },
    pdfmeTemplate: {
      basePdf: { width: dimensions.width, height: dimensions.height, padding: [0, 0, 0, 0] },
      schemas: [[]],
    },
  };
  await db.insert(templateVersions).values({ templateId: template.id, versionNumber: 1, layoutJson: layout, schemaJson: { documentType, fields: [] } });
  return getTemplate(clerkUserId, template.id);
}

function validateLayout(layout: unknown) {
  if (typeof layout !== "object" || layout === null) throw new TemplateServiceError("Invalid layout.");
  const record = layout as Record<string, unknown>;
  const pdfmeTemplate = record.pdfmeTemplate;
  if (typeof pdfmeTemplate !== "object" || pdfmeTemplate === null) throw new TemplateServiceError("A pdfme template is required.");
  const pdfmeRecord = pdfmeTemplate as Record<string, unknown>;
  if (!Array.isArray(pdfmeRecord.schemas)) throw new TemplateServiceError("pdfme schemas must be a page array.");
  for (const page of pdfmeRecord.schemas) {
    if (!Array.isArray(page)) throw new TemplateServiceError("Each pdfme page must contain a schema array.");
  }
  return record;
}

function extractTemplateFields(pdfmeTemplate: Record<string, unknown>) {
  const fields: { name: string; type: string; required: boolean; readOnly: boolean }[] = [];
  const names = new Set<string>();
  for (const page of pdfmeTemplate.schemas as unknown[][]) {
    for (const item of page) {
      if (typeof item !== "object" || item === null) throw new TemplateServiceError("Invalid pdfme schema.");
      const schema = item as Record<string, unknown>;
      if (typeof schema.name !== "string" || !schema.name.trim() || schema.name !== schema.name.trim() || schema.name.length > 255) {
        throw new TemplateServiceError("Every pdfme field must have a valid name.");
      }
      if (typeof schema.type !== "string" || !supportedSchemaTypes.has(schema.type)) {
        throw new TemplateServiceError(`Unsupported pdfme field type: ${String(schema.type)}`);
      }
      if (names.has(schema.name)) throw new TemplateServiceError(`Duplicate pdfme field name: ${schema.name}`);
      names.add(schema.name);
      fields.push({
        name: schema.name,
        type: schema.type,
        required: schema.required === true,
        readOnly: schema.readOnly === true,
      });
    }
  }
  return fields;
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
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  let versionFields: ReturnType<typeof extractTemplateFields> | undefined;
  let pendingLayout: Record<string, unknown> | undefined;
  let pendingBackgroundAssetId: number | null = null;
  if (typeof input.templateName === "string" && input.templateName.trim()) updates.templateName = input.templateName.trim();
  if (typeof input.description === "string") updates.description = input.description.trim();
  if (typeof input.status === "string") {
    if (!["draft", "active", "archived"].includes(input.status)) throw new TemplateServiceError("Invalid template status.");
    updates.status = input.status;
  }
  if (input.layout !== undefined) {
    const layout = validateLayout(input.layout);
    const pdfmeTemplate = layout.pdfmeTemplate as Record<string, unknown>;
    const fields = extractTemplateFields(pdfmeTemplate);
    versionFields = fields;
    pendingLayout = layout;
    pendingBackgroundAssetId = typeof input.backgroundAssetId === "number" ? input.backgroundAssetId : null;
  } else if (input.status === undefined && input.templateName === undefined && input.description === undefined) {
    throw new TemplateServiceError("No template changes were provided.");
  }
  const activating = input.status === "active" || (template.status === "active" && input.status === undefined);
  if (activating) {
    if (!versionFields) {
      const [latest] = await db.select().from(templateVersions)
        .where(eq(templateVersions.templateId, template.id))
        .orderBy(desc(templateVersions.versionNumber))
        .limit(1);
      const latestLayout = latest?.layoutJson as Record<string, unknown> | undefined;
      const latestPdfmeTemplate = latestLayout?.pdfmeTemplate;
      if (typeof latestPdfmeTemplate !== "object" || latestPdfmeTemplate === null) {
        throw new TemplateServiceError("Add a QR code element to the design before activating this template.");
      }
      versionFields = extractTemplateFields(latestPdfmeTemplate as Record<string, unknown>);
    }
    if (!versionFields.some((field) => field.type === "qrcode")) {
      throw new TemplateServiceError("Add a QR code element to the design before activating this template.");
    }
  }
  if (pendingLayout) {
    const [latest] = await db.select().from(templateVersions)
      .where(eq(templateVersions.templateId, template.id))
      .orderBy(desc(templateVersions.versionNumber))
      .limit(1);
    const schemaJson = { documentType: template.documentType, fields: versionFields };
    const unchanged = latest &&
      isDeepStrictEqual(latest.layoutJson, pendingLayout) &&
      isDeepStrictEqual(latest.schemaJson, schemaJson) &&
      latest.backgroundAssetId === pendingBackgroundAssetId;
    if (!unchanged) {
      const [issuedFromLatest] = latest
        ? await db.select({ id: certificates.id })
          .from(certificates)
          .where(eq(certificates.templateVersionId, latest.id))
          .limit(1)
        : [];
      if (latest && !issuedFromLatest) {
        await db.update(templateVersions).set({
          layoutJson: pendingLayout,
          schemaJson,
          backgroundAssetId: pendingBackgroundAssetId,
          updatedAt: new Date(),
        }).where(eq(templateVersions.id, latest.id));
      } else {
        await db.insert(templateVersions).values({
          templateId: template.id,
          versionNumber: (latest?.versionNumber ?? 0) + 1,
          layoutJson: pendingLayout,
          schemaJson,
          backgroundAssetId: pendingBackgroundAssetId,
        });
      }
    }
  }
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
  const [issuedCertificate] = await db.select({ id: certificates.id })
    .from(certificates)
    .innerJoin(templateVersions, eq(certificates.templateVersionId, templateVersions.id))
    .where(eq(templateVersions.templateId, templateId))
    .limit(1);
  if (issuedCertificate) {
    throw new TemplateServiceError("Templates used for issued certificates cannot be deleted. Archive the template instead.", 409);
  }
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

export async function previewTemplate(clerkUserId: string, templateId: number) {
  const issuer = await issuerForClerkId(clerkUserId);
  const template = await ownedTemplate(templateId, issuer.id);
  const [version] = await db.select().from(templateVersions).where(eq(templateVersions.templateId, templateId)).orderBy(desc(templateVersions.versionNumber)).limit(1);
  if (!version) throw new TemplateServiceError("Template version not found.", 404);
  const layout = version.layoutJson as Record<string, unknown>;
  const pdfmeTemplate = layout.pdfmeTemplate as Record<string, unknown> | undefined;
  if (!pdfmeTemplate || !Array.isArray(pdfmeTemplate.schemas)) throw new TemplateServiceError("The template does not contain a valid pdfme layout.");
  let basePdf = pdfmeTemplate.basePdf;
  if (typeof basePdf === "string" && basePdf.startsWith("asset:")) {
    const assetId = Number(basePdf.slice(6));
    if (!assetId) throw new TemplateServiceError("The template base PDF is missing.");
    const result = await readTemplateAsset(clerkUserId, templateId, assetId);
    basePdf = new Uint8Array(result.bytes);
  }

  const sampleValues: Record<string, string> = {
    text: "Sample text",
    multiVariableText: "Sample text",
    qrcode: "https://example.test/verify/sample",
    table: '[["Sample"]]',
    list: '["Sample"]',
    image: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l7sAAAAASUVORK5CYII=",
    signature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l7sAAAAASUVORK5CYII=",
  };
  const inputs: Record<string, string> = {};
  for (const field of extractTemplateFields(pdfmeTemplate)) {
    if (field.type === "qrcode") {
      inputs[field.name] = sampleValues.qrcode ?? "";
      continue;
    }
    if (field.readOnly || !dynamicSchemaTypes.has(field.type)) continue;
    inputs[field.name] = sampleValues[field.type] ?? "Sample value";
  }
  const templateForGenerator = { ...pdfmeTemplate, basePdf } as Template;
  const result = await generate({
    template: templateForGenerator,
    inputs: [inputs],
    plugins: pdfmePlugins,
  });
  return Buffer.from(result);
}

export async function renderTemplateForIssuance(
  clerkUserId: string,
  templateId: number,
  templateVersionId: number,
  values: Record<string, string>,
  verificationUrl: string,
) {
  const issuer = await issuerForClerkId(clerkUserId);
  const template = await ownedTemplate(templateId, issuer.id);
  if (template.status !== "active") throw new TemplateServiceError("An active template is required.", 409);
  const [version] = await db.select().from(templateVersions).where(and(
    eq(templateVersions.id, templateVersionId),
    eq(templateVersions.templateId, template.id),
  )).limit(1);
  if (!version) throw new TemplateServiceError("Template version not found.", 404);
  const layout = version.layoutJson as Record<string, unknown>;
  const pdfmeTemplate = layout.pdfmeTemplate as Record<string, unknown> | undefined;
  if (!pdfmeTemplate || !Array.isArray(pdfmeTemplate.schemas)) throw new TemplateServiceError("The template does not contain a valid pdfme layout.");
  let basePdf = pdfmeTemplate.basePdf;
  if (typeof basePdf === "string" && basePdf.startsWith("asset:")) {
    const assetId = Number(basePdf.slice(6));
    if (!assetId) throw new TemplateServiceError("The template base PDF is missing.");
    const asset = await readTemplateAsset(clerkUserId, templateId, assetId);
    basePdf = new Uint8Array(asset.bytes);
  }
  const fields = extractTemplateFields(pdfmeTemplate);
  const qrFields = fields.filter((field) => field.type === "qrcode");
  if (qrFields.length === 0) throw new TemplateServiceError("The active template must include a QR code element.", 409);
  const dynamicFields = fields.filter((field) => !field.readOnly && field.type !== "qrcode" && dynamicSchemaTypes.has(field.type));
  const allowedFieldNames = new Set(dynamicFields.map((field) => field.name));
  for (const name of Object.keys(values)) {
    if (!allowedFieldNames.has(name)) throw new TemplateServiceError(`Unknown dynamic field: ${name}`);
  }
  const valueSize = Object.values(values).reduce((total, value) => total + Buffer.byteLength(value, "utf8"), 0);
  if (valueSize > 10 * 1024 * 1024) throw new TemplateServiceError("Dynamic field data exceeds the 10MB limit.", 413);
  const inputs: Record<string, string> = {};
  for (const field of dynamicFields) {
    const value = values[field.name] ?? "";
    if (field.required && !value.trim()) throw new TemplateServiceError(`Dynamic field "${field.name}" is required.`);
    if (field.type === "image" || field.type === "signature") {
      if (value && !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value)) {
        throw new TemplateServiceError(`Image field "${field.name}" must contain a PNG or JPEG data URL.`);
      }
    }
    inputs[field.name] = value;
  }
  for (const field of qrFields) inputs[field.name] = verificationUrl;
  const result = await generate({
    template: { ...pdfmeTemplate, basePdf } as Template,
    inputs: [inputs],
    plugins: pdfmePlugins,
  });
  return { pdf: Buffer.from(result), templateVersionId: version.id };
}
