import type { NextFunction, Request, Response } from "express";
import {
  extractTemplateFieldsWithOcr,
  OcrServiceError,
} from "../services/template-ocr.service.js";
import {
  TemplateServiceError,
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  getTemplate,
  listTemplates,
  previewTemplate,
  readTemplateAsset,
  storeTemplateAsset,
  updateTemplate,
} from "../services/template-management.service.js";

function clerkId(res: Response) {
  const id = res.locals.clerkUserId;
  if (!id) throw new TemplateServiceError("Authentication required.", 401);
  return id;
}

function handle(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof TemplateServiceError) {
    res.status(error.statusCode).json({ success: false, message: error.message });
    return;
  }
  next(error);
}

export async function listIssuerTemplates(_req: Request, res: Response, next: NextFunction) {
  try { res.json({ success: true, data: { templates: await listTemplates(clerkId(res)) } }); } catch (error) { handle(error, res, next); }
}

export async function createIssuerTemplate(req: Request, res: Response, next: NextFunction) {
  try { res.status(201).json({ success: true, data: { template: await createTemplate(clerkId(res), req.body ?? {}) } }); } catch (error) { handle(error, res, next); }
}

export async function getIssuerTemplate(req: Request, res: Response, next: NextFunction) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new TemplateServiceError("Invalid template ID.");
    res.json({ success: true, data: { template: await getTemplate(clerkId(res), id) } });
  } catch (error) { handle(error, res, next); }
}

export async function updateIssuerTemplate(req: Request, res: Response, next: NextFunction) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new TemplateServiceError("Invalid template ID.");
    res.json({ success: true, data: { template: await updateTemplate(clerkId(res), id, req.body ?? {}) } });
  } catch (error) { handle(error, res, next); }
}

export async function duplicateIssuerTemplate(req: Request, res: Response, next: NextFunction) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new TemplateServiceError("Invalid template ID.");
    res.status(201).json({ success: true, data: { template: await duplicateTemplate(clerkId(res), id) } });
  } catch (error) { handle(error, res, next); }
}

export async function deleteIssuerTemplate(req: Request, res: Response, next: NextFunction) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new TemplateServiceError("Invalid template ID.");
    await deleteTemplate(clerkId(res), id);
    res.json({ success: true, data: {} });
  } catch (error) { handle(error, res, next); }
}

export async function uploadIssuerTemplateAsset(req: Request, res: Response, next: NextFunction) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new TemplateServiceError("Invalid template ID.");
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes)) throw new TemplateServiceError("Upload the asset as raw file bytes.");
    const contentType = req.header("content-type");
    const mimeType = contentType ? (contentType.split(";")[0] ?? "").toLowerCase() : "";
    const filenameHeader = req.header("x-file-name");
    const filename = filenameHeader ? filenameHeader.trim() : "asset";
    const assetType = req.header("x-asset-type");
    if (assetType !== "background" && assetType !== "logo" && assetType !== "signature" && assetType !== "image") {
      throw new TemplateServiceError("Invalid asset type.");
    }
    const normalizedAssetType: "background" | "logo" | "signature" | "image" = assetType;
    const asset = await storeTemplateAsset(clerkId(res), id, { bytes, mimeType, filename, assetType: normalizedAssetType });
    res.status(201).json({ success: true, data: { asset } });
  } catch (error) { handle(error, res, next); }
}

export async function downloadIssuerTemplateAsset(req: Request, res: Response, next: NextFunction) {
  try {
    const templateId = Number(req.params.id);
    const assetId = Number(req.params.assetId);
    if (!Number.isInteger(templateId) || !Number.isInteger(assetId)) throw new TemplateServiceError("Invalid asset ID.");
    const { asset, bytes } = await readTemplateAsset(clerkId(res), templateId, assetId);
    res.setHeader("Content-Type", asset.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(bytes);
  } catch (error) { handle(error, res, next); }
}

export async function previewIssuerTemplate(req: Request, res: Response, next: NextFunction) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new TemplateServiceError("Invalid template ID.");
    const pdf = await previewTemplate(clerkId(res), id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(pdf);
  } catch (error) { handle(error, res, next); }
}

export async function extractIssuerTemplateOcrFields(req: Request, res: Response, next: NextFunction) {
  try {
    // Ensure caller is authenticated before running OCR.
    clerkId(res);
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
      throw new TemplateServiceError("Upload the PDF as raw file bytes.", 400);
    }
    const filenameHeader = req.header("x-file-name");
    let filename = "template.pdf";
    if (filenameHeader) {
      try {
        filename = decodeURIComponent(filenameHeader).trim() || "template.pdf";
      } catch {
        filename = filenameHeader.trim() || "template.pdf";
      }
    }
    const result = await extractTemplateFieldsWithOcr(bytes, filename);
    res.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof OcrServiceError) {
      res.status(error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 503).json({
        success: false,
        message: error.message,
        code: error.code,
      });
      return;
    }
    if (error instanceof Error && !(error instanceof TemplateServiceError)) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    handle(error, res, next);
  }
}
