import { useCallback, useEffect, useRef, useState, createContext, useContext } from "react";
import type { ReactNode } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate, useParams } from "react-router-dom";
import { Designer } from "@pdfme/ui";
import { text, image, svg, barcodes, table, line, rectangle, ellipse, multiVariableText, list } from "@pdfme/schemas";
import type { Template } from "@pdfme/common";
import { BLANK_PDF } from "@pdfme/common";
import { PDFDocument } from "@pdfme/pdf-lib";
import { ArrowLeft, Copy, Eye, FileText, Loader2, Plus, Save, ScanText, Search, Trash2, UploadCloud, X } from "lucide-react";
import { PageHeader } from "../../../../Pages/IssuerDashLayout/IssuerDashLayout";
import {
  createCertificateTemplate,
  deleteCertificateTemplate,
  duplicateCertificateTemplate,
  extractTemplateOcrFields,
  getCertificateTemplate,
  listCertificateTemplates,
  updateCertificateTemplate,
  uploadCertificateTemplateAsset,
  fetchCertificateTemplateAsset,
  previewCertificateTemplate,
  templateHasQrCode,
  type CertificateTemplate,
  type TemplateOcrExtractionResult,
} from "../../../../utils/templateApi";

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

type TemplatesContextValue = {
  templates: CertificateTemplate[];
  reload: () => Promise<void>;
  error: string;
};

const TemplatesContext = createContext<TemplatesContextValue | null>(null);

function useTemplates() {
  const context = useContext(TemplatesContext);
  if (!context) throw new Error("useTemplates must be used within TemplatesProvider");
  return context;
}

async function extractFillablePdf(file: File) {
  const document = await PDFDocument.load(await file.arrayBuffer());
  const pages = document.getPages();
  if (pages.length === 0) throw new Error("The PDF does not contain any pages.");
  const form = document.getForm();
  const fields = form.getFields();
  if (fields.length === 0) {
    throw new Error("No fillable PDF form fields were found. Upload a PDF with interactive form fields.");
  }

  const schemas: Template["schemas"] = pages.map(() => [] as Template["schemas"][number]);
  const usedNames = new Set<string>();
  const uniqueName = (rawName: string) => {
    const baseName = rawName.trim().slice(0, 255) || "field";
    let name = baseName;
    let suffix = 2;
    while (usedNames.has(name)) {
      const suffixText = `_${suffix}`;
      name = `${baseName.slice(0, 255 - suffixText.length)}${suffixText}`;
      suffix += 1;
    }
    usedNames.add(name);
    return name;
  };

  for (const field of fields) {
    const widgets = field.acroField.getWidgets();
    if (widgets.length === 0) {
      throw new Error(`The PDF field "${field.getName()}" has no visible position.`);
    }
    for (const [widgetIndex, widget] of widgets.entries()) {
      const widgetPage = widget.P()?.toString();
      const pageIndex = pages.findIndex((page) => page.ref.toString() === widgetPage);
      if (pageIndex < 0) {
        if (pages.length !== 1) {
          throw new Error(`Could not determine which page contains PDF field "${field.getName()}".`);
        }
      }
      const resolvedPageIndex = pageIndex < 0 ? 0 : pageIndex;
      const page = pages[resolvedPageIndex];
      const pageSchemas = schemas[resolvedPageIndex];
      if (!page || !pageSchemas) {
        throw new Error(`Could not read the position of PDF field "${field.getName()}".`);
      }
      if (page.getRotation().angle !== 0) {
        throw new Error("Rotate all PDF pages upright before importing fillable fields.");
      }
      const mediaBox = page.getMediaBox();
      const rectangle = widget.getRectangle();
      if (rectangle.width <= 0 || rectangle.height <= 0) {
        throw new Error(`PDF field "${field.getName()}" has an invalid size.`);
      }
      const name = uniqueName(widgetIndex === 0 ? field.getName() : `${field.getName()}_${widgetIndex + 1}`);
      pageSchemas.push({
        name,
        type: "text",
        position: {
          x: rectangle.x - mediaBox.x,
          y: mediaBox.y + mediaBox.height - rectangle.y - rectangle.height,
        },
        width: rectangle.width,
        height: rectangle.height,
        fontSize: 10,
        required: field.isRequired(),
        readOnly: field.isReadOnly(),
      });
    }
  }

  const firstPage = pages[0];
  const firstPageSchemas = schemas[0];
  if (!firstPage || !firstPageSchemas) throw new Error("The PDF's first page could not be read.");
  const qrSize = Math.min(72, firstPage.getWidth() - 24, firstPage.getHeight() - 24);
  if (qrSize <= 0) throw new Error("The first PDF page is too small to place the required QR code.");
  firstPageSchemas.push({
    name: uniqueName("verification_qr"),
    type: "qrcode",
    position: {
      x: firstPage.getWidth() - qrSize - 12,
      y: firstPage.getHeight() - qrSize - 12,
    },
    width: qrSize,
    height: qrSize,
    fontSize: 10,
    required: true,
    readOnly: true,
  });

  form.flatten();
  return { pdfBytes: await document.save(), schemas, fieldCount: fields.length };
}

const PT_TO_MM = 25.4 / 72;

async function buildPdfmeSchemasFromOcr(
  pdfBytes: ArrayBuffer,
  ocrResult: TemplateOcrExtractionResult,
  options: {
    maskOriginalText: boolean;
    existingSchemas?: Template["schemas"];
    keepExistingFields?: boolean;
  },
) {
  const pdfDoc = await PDFDocument.load(pdfBytes);
  const pages = pdfDoc.getPages();
  if (pages.length === 0) throw new Error("The PDF does not contain any pages.");

  const schemas: Template["schemas"] = pages.map((_, index) =>
    options.keepExistingFields && options.existingSchemas?.[index]
      ? [...options.existingSchemas[index]]
      : [],
  );

  const usedNames = new Set<string>();
  for (const pageSchemas of schemas) {
    for (const field of pageSchemas) {
      if (field?.name) usedNames.add(field.name);
    }
  }
  const uniqueName = (rawName: string) => {
    const baseName = rawName.trim().slice(0, 255) || "field";
    let name = baseName;
    let suffix = 2;
    while (usedNames.has(name)) {
      const suffixText = `_${suffix}`;
      name = `${baseName.slice(0, 255 - suffixText.length)}${suffixText}`;
      suffix += 1;
    }
    usedNames.add(name);
    return name;
  };

  let addedFieldCount = 0;
  for (const extracted of ocrResult.fields) {
    const page = pages[extracted.pageIndex];
    const pageSchemas = schemas[extracted.pageIndex];
    if (!page || !pageSchemas) continue;

    const pageWidthPt = page.getWidth();
    const pageHeightPt = page.getHeight();
    const pageWidthMm = pageWidthPt * PT_TO_MM;
    const pageHeightMm = pageHeightPt * PT_TO_MM;

    const rawX = extracted.normalizedBbox.x * pageWidthMm;
    const rawY = extracted.normalizedBbox.y * pageHeightMm;
    const rawW = extracted.normalizedBbox.width * pageWidthMm;
    const rawH = extracted.normalizedBbox.height * pageHeightMm;

    const x = Math.max(0, Math.min(rawX, Math.max(0, pageWidthMm - 4)));
    const y = Math.max(0, Math.min(rawY, Math.max(0, pageHeightMm - 3.5)));
    const width = Math.max(4, Math.min(rawW + 2, pageWidthMm - x));
    const height = Math.max(3.8, Math.min(rawH + 1, pageHeightMm - y));
    const estimatedFontSize = Math.round(
      Math.max(6, Math.min(36, extracted.normalizedBbox.height * pageHeightPt * 0.72)),
    );
    const preservedFontSize = extracted.fontSize && Number.isFinite(extracted.fontSize)
      ? Math.round(Math.max(6, Math.min(72, extracted.fontSize)))
      : estimatedFontSize;

    pageSchemas.push({
      name: uniqueName(extracted.name),
      type: "text",
      content: extracted.text,
      position: {
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
      },
      width: Number(width.toFixed(2)),
      height: Number(height.toFixed(2)),
      fontSize: preservedFontSize,
      lineHeight: 1.1,
      characterSpacing: 0,
      alignment: "left",
      verticalAlignment: "middle",
      fontColor: extracted.fontColor ?? "#000000",
      // PDFme uses registered font files for fontName. Keep the extracted
      // family as metadata for future font registration, but do not pass an
      // unregistered PDF font name to the generator.
      ...(extracted.fontName ? { _sourceFontName: extracted.fontName } : {}),
      ...(extracted.fontWeight ? { _sourceFontWeight: extracted.fontWeight } : {}),
      ...(extracted.fontStyle ? { _sourceFontStyle: extracted.fontStyle } : {}),
      backgroundColor: options.maskOriginalText ? "#FFFFFF" : "",
      required: false,
      readOnly: false,
    } as Template["schemas"][number][number]);
    addedFieldCount += 1;
  }

  const hasQr = schemas.some((pageSchemas) =>
    pageSchemas.some((field) => field.type === "qrcode"),
  );
  if (!hasQr && pages[0] && schemas[0]) {
    const firstWidthMm = pages[0].getWidth() * PT_TO_MM;
    const firstHeightMm = pages[0].getHeight() * PT_TO_MM;
    const qrSize = Math.min(25, firstWidthMm - 8, firstHeightMm - 8);
    if (qrSize > 6) {
      schemas[0].push({
        name: uniqueName("verification_qr"),
        type: "qrcode",
        position: {
          x: Number((firstWidthMm - qrSize - 4).toFixed(2)),
          y: Number((firstHeightMm - qrSize - 4).toFixed(2)),
        },
        width: Number(qrSize.toFixed(2)),
        height: Number(qrSize.toFixed(2)),
        required: true,
        readOnly: true,
      } as Template["schemas"][number][number]);
    }
  }

  const firstPage = pages[0];
  const firstPageWidthPt = Math.round(firstPage.getWidth());
  const firstPageHeightPt = Math.round(firstPage.getHeight());
  return {
    schemas,
    fieldCount: addedFieldCount,
    pageCount: pages.length,
    firstPageWidthPt,
    firstPageHeightPt,
  };
}

export function TemplatesProvider({ children }: { children: ReactNode }) {
  const { getToken } = useAuth();
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const loaded = await listCertificateTemplates(token);
      setTemplates(loaded);
      setError("");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unable to load templates.";
      setError(message);
      throw cause;
    }
  }, [getToken]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const loaded = await listCertificateTemplates(token);
        if (active) {
          setTemplates(loaded);
          setError("");
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load templates.");
      }
    })();
    return () => { active = false; };
  }, [getToken]);
  return <TemplatesContext.Provider value={{ templates, reload, error }}>{children}</TemplatesContext.Provider>;
}

export default function Templates() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const { templates, reload, error: loadError } = useTemplates();
  const [search, setSearch] = useState("");
  const [setup, setSetup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [sourcePdf, setSourcePdf] = useState<File | null>(null);
  const [pdfImportMode, setPdfImportMode] = useState<"ocr" | "fillable">("ocr");
  const [maskOriginalText, setMaskOriginalText] = useState(true);
  const [form, setForm] = useState({
    templateName: "",
    pageSize: "A4" as "A4" | "A3" | "LETTER" | "CUSTOM",
    orientation: "portrait" as "portrait" | "landscape",
    pageWidth: 595,
    pageHeight: 842,
    description: "",
  });

  const visible = templates.filter((template) =>
    template.templateName.toLowerCase().includes(search.toLowerCase()),
  );

  const createTemplate = async () => {
    if (!form.templateName.trim()) { setError("Template name is required."); return; }
    const uploadedPdf = sourcePdf;
    if (uploadedPdf && (!uploadedPdf.name.toLowerCase().endsWith(".pdf") || uploadedPdf.size > 10 * 1024 * 1024)) {
      setError("Choose a PDF smaller than 10 MB.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");

      let createPayload = form;
      let pdfBytesToUpload: ArrayBuffer | null = null;
      let extractedSchemas: Template["schemas"] | null = null;

      if (uploadedPdf) {
        if (pdfImportMode === "ocr") {
          const rawBytes = await uploadedPdf.arrayBuffer();
          const ocrResult = await extractTemplateOcrFields(token, uploadedPdf, uploadedPdf.name);
          const built = await buildPdfmeSchemasFromOcr(rawBytes, ocrResult, {
            maskOriginalText,
          });
          pdfBytesToUpload = rawBytes;
          extractedSchemas = built.schemas;
          if (built.firstPageWidthPt > 0 && built.firstPageHeightPt > 0) {
            createPayload = {
              ...form,
              pageSize: "CUSTOM",
              orientation: built.firstPageWidthPt >= built.firstPageHeightPt ? "landscape" : "portrait",
              pageWidth: built.firstPageWidthPt,
              pageHeight: built.firstPageHeightPt,
            };
          }
        } else {
          const extracted = await extractFillablePdf(uploadedPdf);
          pdfBytesToUpload = new Uint8Array(extracted.pdfBytes).buffer;
          extractedSchemas = extracted.schemas;
        }
      }

      const created = await createCertificateTemplate(token, createPayload);
      if (uploadedPdf && pdfBytesToUpload && extractedSchemas) {
        try {
          const background = await uploadCertificateTemplateAsset(
            token,
            created.id,
            new Blob([pdfBytesToUpload], { type: "application/pdf" }),
            uploadedPdf.name,
            "application/pdf",
            "background",
          );
          await updateCertificateTemplate(token, created.id, {
            layout: {
              pdfmeTemplate: {
                basePdf: `asset:${background.id}`,
                schemas: extractedSchemas,
              },
            },
            backgroundAssetId: background.id,
          });
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : "The PDF could not be imported.";
          try {
            await deleteCertificateTemplate(token, created.id);
          } catch (cleanupError) {
            const cleanupMessage = cleanupError instanceof Error ? cleanupError.message : "The incomplete template could not be removed.";
            throw new Error(`${message} ${cleanupMessage}`);
          }
          throw new Error(message);
        }
      }
      await reload();
      setSetup(false);
      setSourcePdf(null);
      navigate(`/issuerdashboard/templates/${created.id}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to create template."); }
    finally { setSaving(false); }
  };

  const duplicate = async (id: number) => {
    try {
      const token = await getToken();
      if (!token) return;
      await duplicateCertificateTemplate(token, id);
      await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to duplicate template."); }
  };

  const remove = async (id: number) => {
    try {
      const token = await getToken();
      if (!token) return;
      await deleteCertificateTemplate(token, id);
      setDeleteId(null);
      await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to delete template."); }
  };

  const toggleTemplateStatus = async (template: CertificateTemplate) => {
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await updateCertificateTemplate(token, template.id, {
        status: template.status === "active" ? "draft" : "active",
      });
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update template status.");
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
      <PageHeader title="Templates" description="Create and manage certificate templates" />
      <div className="p-6">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search templates"
                className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm sm:w-64" />
            </div>
          </div>
          <button onClick={() => setSetup(true)} className="flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white">
            <Plus size={16} /> Create Template
          </button>
        </div>
        {(error || loadError) && <div className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{error || loadError}</div>}
        {visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-16 text-center">
            <FileText size={32} className="mx-auto mb-3 text-slate-300" />
            <p className="font-semibold text-navy">No templates found</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visible.map((template) => (
              <article key={template.id} className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
                <button onClick={() => navigate(`/issuerdashboard/templates/${template.id}`)} className="flex h-44 w-full items-center justify-center bg-slate-50">
                  <div className="h-36 w-24 rounded-sm border border-slate-200 bg-white shadow-sm" />
                </button>
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2"><h3 className="font-semibold text-navy">{template.templateName}</h3><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase">{template.status}</span></div>
                  <p className="mt-1 text-xs text-slate-400">{template.pageSize} · {template.orientation}</p>
                  {template.status !== "active" && !templateHasQrCode(template) && <p className="mt-2 text-xs text-amber-700">Add a QR code element to activate.</p>}
                  <div className="mt-3 grid grid-cols-5 gap-1">
                    <button title="Edit" onClick={() => navigate(`/issuerdashboard/templates/${template.id}`)} className="rounded-lg border p-2"><FileText size={15} className="mx-auto" /></button>
                    <button title="Preview" onClick={() => navigate(`/issuerdashboard/templates/${template.id}?preview=1`)} className="rounded-lg border p-2"><Eye size={15} className="mx-auto" /></button>
                    <button title="Duplicate" onClick={() => void duplicate(template.id)} className="rounded-lg border p-2"><Copy size={15} className="mx-auto" /></button>
                    <button title={template.status === "active" ? "Deactivate" : templateHasQrCode(template) ? "Activate" : "Add a QR code before activating"} disabled={template.status !== "active" && !templateHasQrCode(template)} onClick={() => void toggleTemplateStatus(template)} className="rounded-lg border p-2 text-brand disabled:cursor-not-allowed disabled:opacity-40">
                      <span className="mx-auto block text-[10px] font-semibold">{template.status === "active" ? "Off" : "On"}</span>
                    </button>
                    <button title="Delete" onClick={() => setDeleteId(template.id)} className="rounded-lg border p-2 text-rose-500"><Trash2 size={15} className="mx-auto" /></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      {setup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6">
            <div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-bold text-navy">Create Template</h2><button onClick={() => setSetup(false)}><X size={18} /></button></div>
            <div className="space-y-4">
              <label className="block text-sm font-medium">Template Name<input value={form.templateName} onChange={(event) => setForm({ ...form, templateName: event.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
              <label className="block text-sm font-medium">
                Upload PDF (optional)
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(event) => {
                    setSourcePdf(event.target.files?.[0] ?? null);
                    setError("");
                  }}
                  className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                />
                <span className="mt-1 block text-xs font-normal text-slate-500">
                  Upload any certificate PDF (digital or scanned) to extract editable text fields via OCR, or switch to fillable form fields below.
                </span>
                {sourcePdf && <span className="mt-1 block text-xs font-medium text-brand">{sourcePdf.name}</span>}
              </label>
              {sourcePdf && (
                <div className="space-y-2.5 rounded-xl border border-[#DCE7FF] bg-[#F7F9FF] p-3 text-xs">
                  <p className="font-semibold text-navy">PDF extraction method</p>
                  <div className="flex flex-wrap gap-3">
                    <label className="flex cursor-pointer items-center gap-1.5 font-medium text-navy">
                      <input
                        type="radio"
                        name="pdf-import-mode"
                        checked={pdfImportMode === "ocr"}
                        onChange={() => setPdfImportMode("ocr")}
                        className="accent-brand"
                      />
                      OCR extract all text fields
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5 text-slate-600">
                      <input
                        type="radio"
                        name="pdf-import-mode"
                        checked={pdfImportMode === "fillable"}
                        onChange={() => setPdfImportMode("fillable")}
                        className="accent-brand"
                      />
                      Interactive form fields
                    </label>
                  </div>
                  {pdfImportMode === "ocr" && (
                    <label className="flex cursor-pointer items-start gap-2 pt-1 text-slate-600">
                      <input
                        type="checkbox"
                        checked={maskOriginalText}
                        onChange={(event) => setMaskOriginalText(event.target.checked)}
                        className="mt-0.5 accent-brand"
                      />
                      <span>
                        Cover original printed text with a white box so you can type cleanly over the template (logos, borders, and seals stay visible).
                      </span>
                    </label>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm font-medium">Page Size<select value={form.pageSize} onChange={(event) => setForm({ ...form, pageSize: event.target.value as typeof form.pageSize })} className="mt-1 w-full rounded-lg border px-3 py-2"><option>A4</option><option>A3</option><option>LETTER</option><option>CUSTOM</option></select></label>
                <label className="text-sm font-medium">Orientation<select value={form.orientation} onChange={(event) => setForm({ ...form, orientation: event.target.value as typeof form.orientation })} className="mt-1 w-full rounded-lg border px-3 py-2"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
              </div>
              {form.pageSize === "CUSTOM" && <div className="grid grid-cols-2 gap-3"><label className="text-sm">Width (pt)<input type="number" value={form.pageWidth} onChange={(event) => setForm({ ...form, pageWidth: Number(event.target.value) })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label><label className="text-sm">Height (pt)<input type="number" value={form.pageHeight} onChange={(event) => setForm({ ...form, pageHeight: Number(event.target.value) })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label></div>}
              <label className="block text-sm font-medium">Description<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
            </div>
            {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
            <div className="mt-6 flex justify-end gap-2"><button onClick={() => setSetup(false)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button><button disabled={saving} onClick={() => void createTemplate()} className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{saving && <Loader2 size={14} className="animate-spin" />}{saving ? (sourcePdf && pdfImportMode === "ocr" ? "Running OCR..." : "Creating...") : "Open Designer"}</button></div>
          </div>
        </div>
      )}
      {deleteId !== null && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"><div className="w-full max-w-sm rounded-2xl bg-white p-6"><h2 className="font-bold">Delete template?</h2><div className="mt-5 flex justify-end gap-2"><button onClick={() => setDeleteId(null)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button><button onClick={() => void remove(deleteId)} className="rounded-lg bg-rose-600 px-4 py-2 text-sm text-white">Delete</button></div></div></div>}
    </div>
  );
}

export function TemplateEditor() {
  const { templateId } = useParams();
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const designerRef = useRef<HTMLDivElement>(null);
  const designer = useRef<Designer | null>(null);
  const latestDesignerTemplate = useRef<Template | null>(null);
  const [template, setTemplate] = useState<CertificateTemplate | null>(null);
  const [pdfmeTemplate, setPdfmeTemplate] = useState<Template | null>(null);
  const [designerReady, setDesignerReady] = useState(false);
  const [error, setError] = useState("");
  const [savedStatus, setSavedStatus] = useState("Saved");
  const [saveNotice, setSaveNotice] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrFile, setOcrFile] = useState<File | null>(null);
  const [ocrMaskOriginal, setOcrMaskOriginal] = useState(true);
  const [ocrReplaceFields, setOcrReplaceFields] = useState(true);
  const [ocrWarnings, setOcrWarnings] = useState<string[]>([]);

  useEffect(() => {
    if (!saveNotice) return;
    const timeout = window.setTimeout(() => setSaveNotice(""), 2500);
    return () => window.clearTimeout(timeout);
  }, [saveNotice]);

  useEffect(() => {
    if (!templateId) return;
    let active = true;
    void (async () => {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const loaded = await getCertificateTemplate(token, Number(templateId));
      if (!active) return;
      const stored = loaded.version?.layoutJson as Record<string, unknown> | undefined;
      const candidate = stored?.pdfmeTemplate as Template | undefined;
      let basePdf: Template["basePdf"] = {
        width: loaded.pageWidth,
        height: loaded.pageHeight,
        padding: [0, 0, 0, 0],
      };
      if (candidate?.basePdf) basePdf = candidate.basePdf;
      if (typeof basePdf === "string" && basePdf.startsWith("asset:")) {
        const assetId = Number(basePdf.slice(6));
        if (assetId) {
          const blob = await fetchCertificateTemplateAsset(token, loaded.id, assetId);
          basePdf = await blob.arrayBuffer();
        }
      }
      if (!active) return;
      const nextTemplate: Template = {
        basePdf,
        schemas: candidate?.schemas ?? [[]],
        pdfmeVersion: candidate?.pdfmeVersion,
      };
      setTemplate(loaded);
      latestDesignerTemplate.current = nextTemplate;
      setPdfmeTemplate(nextTemplate);
      setDesignerReady(true);
    })().catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load template."));
    return () => { active = false; };
  }, [getToken, templateId]);

  useEffect(() => {
    if (!designerRef.current || !designerReady) return;
    const initialTemplate = latestDesignerTemplate.current;
    if (!initialTemplate) return;
    const instance = new Designer({
      domContainer: designerRef.current,
      template: initialTemplate,
      plugins: pdfmePlugins,
      options: { lang: "en", sidebarOpen: true, zoomLevel: 1, requiredByDefault: false },
    });
    instance.onChangeTemplate((next) => {
      latestDesignerTemplate.current = next;
      setPdfmeTemplate(next);
      setSavedStatus("Unsaved changes");
    });
    designer.current = instance;
    return () => {
      if (designer.current === instance) designer.current = null;
      instance.destroy();
    };
  }, [template?.id, designerReady]);

  const save = async () => {
    if (!template || !pdfmeTemplate) return;
    setSavedStatus("Saving...");
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const current = designer.current?.getTemplate() as Template | undefined;
      const source = current ?? pdfmeTemplate;
      const schemas = source.schemas.flat();
      const backgroundAssetId = template.version?.backgroundAssetId;
      let basePdf = source.basePdf;
      if (typeof basePdf !== "string" && !(typeof basePdf === "object" && "width" in basePdf) && backgroundAssetId) {
        basePdf = `asset:${backgroundAssetId}`;
      } else if (typeof basePdf !== "string" && typeof basePdf === "object" && "byteLength" in basePdf && backgroundAssetId) {
        basePdf = `asset:${backgroundAssetId}`;
      }
      const layoutPdfmeTemplate = { ...source, basePdf };
      const fields = schemas.map((schema) => ({
        name: schema.name,
        type: schema.type,
        required: Boolean(schema.required),
        readOnly: Boolean(schema.readOnly),
      }));
      const saved = await updateCertificateTemplate(token, template.id, {
        templateName: template.templateName,
        description: template.description ?? "",
        layout: { pdfmeTemplate: layoutPdfmeTemplate },
        schema: { documentType: template.documentType, fields },
        backgroundAssetId: backgroundAssetId ?? null,
      });
      setTemplate(saved);
      setSavedStatus("Saved");
      setSaveNotice("Template saved");
    } catch (cause) {
      setSavedStatus("Save failed");
      setSaveNotice("");
      setError(cause instanceof Error ? cause.message : "Unable to save template.");
    }
  };

  const setFieldReadOnly = (name: string, readOnly: boolean) => {
    if (!pdfmeTemplate) return;
    const next: Template = {
      ...pdfmeTemplate,
      schemas: pdfmeTemplate.schemas.map((page) => page.map((field) =>
        field.name === name ? { ...field, readOnly } : field,
      )),
    };
    latestDesignerTemplate.current = next;
    designer.current?.updateTemplate(next);
    setPdfmeTemplate(next);
    setSavedStatus("Unsaved changes");
  };

  const handleBackground = async (file: File) => {
    if (!template) return;
    if (file.type !== "application/pdf") throw new Error("The base PDF must be a PDF file.");
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const asset = await uploadCertificateTemplateAsset(token, template.id, file, file.name, file.type, "background");
      const arrayBuffer = await file.arrayBuffer();
      setTemplate({ ...template, version: {
        ...(template.version ?? { id: 0, versionNumber: 0, layoutJson: {}, schemaJson: {}, backgroundAssetId: null }),
        backgroundAssetId: asset.id,
      } });
      const next = { ...(pdfmeTemplate ?? { basePdf: BLANK_PDF, schemas: [[]] }), basePdf: arrayBuffer };
      latestDesignerTemplate.current = next;
      designer.current?.updateTemplate(next);
      setPdfmeTemplate(next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to upload PDF."); }
  };

  const hasPdfBackground = Boolean(
    pdfmeTemplate?.basePdf &&
      typeof pdfmeTemplate.basePdf === "object" &&
      "byteLength" in pdfmeTemplate.basePdf &&
      pdfmeTemplate.basePdf.byteLength > 0,
  );

  const runOcrExtractionInEditor = async () => {
    if (!template) return;
    setOcrBusy(true);
    setError("");
    setOcrWarnings([]);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");

      let pdfBytes: ArrayBuffer;
      let filename = "template.pdf";
      let nextBackgroundAssetId = template.version?.backgroundAssetId ?? null;

      if (ocrFile) {
        if (!ocrFile.name.toLowerCase().endsWith(".pdf") || ocrFile.size > 10 * 1024 * 1024) {
          throw new Error("Choose a PDF smaller than 10 MB.");
        }
        pdfBytes = await ocrFile.arrayBuffer();
        filename = ocrFile.name;
        const asset = await uploadCertificateTemplateAsset(
          token,
          template.id,
          ocrFile,
          ocrFile.name,
          "application/pdf",
          "background",
        );
        nextBackgroundAssetId = asset.id;
      } else if (hasPdfBackground && pdfmeTemplate?.basePdf && typeof pdfmeTemplate.basePdf === "object" && "byteLength" in pdfmeTemplate.basePdf) {
        const rawBase = pdfmeTemplate.basePdf;
        pdfBytes = rawBase instanceof ArrayBuffer
          ? rawBase.slice(0)
          : new Uint8Array(rawBase).slice().buffer;
      } else {
        throw new Error("Upload a PDF file to extract text fields.");
      }

      const ocrResult = await extractTemplateOcrFields(
        token,
        new Blob([pdfBytes], { type: "application/pdf" }),
        filename,
      );
      const current = (designer.current?.getTemplate() as Template | undefined) ?? pdfmeTemplate;
      const built = await buildPdfmeSchemasFromOcr(pdfBytes, ocrResult, {
        maskOriginalText: ocrMaskOriginal,
        existingSchemas: current?.schemas,
        keepExistingFields: !ocrReplaceFields,
      });

      const nextTemplate: Template = {
        basePdf: pdfBytes,
        schemas: built.schemas,
      };
      if (nextBackgroundAssetId !== template.version?.backgroundAssetId) {
        setTemplate({
          ...template,
          version: {
            ...(template.version ?? { id: 0, versionNumber: 0, layoutJson: {}, schemaJson: {}, backgroundAssetId: null }),
            backgroundAssetId: nextBackgroundAssetId,
          },
        });
      }
      latestDesignerTemplate.current = nextTemplate;
      designer.current?.updateTemplate(nextTemplate);
      setPdfmeTemplate(nextTemplate);
      setSavedStatus("Unsaved changes");
      setOcrWarnings(ocrResult.warnings ?? []);
      setOcrModalOpen(false);
      setOcrFile(null);
      setSaveNotice(`Extracted ${built.fieldCount} editable text field${built.fieldCount === 1 ? "" : "s"} from ${built.pageCount} page${built.pageCount === 1 ? "" : "s"}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "OCR field extraction failed.");
    } finally {
      setOcrBusy(false);
    }
  };

  const preview = async () => {
    if (!template) return;
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const blob = await previewCertificateTemplate(token, template.id);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to generate preview."); }
  };

  if (!template) return <div className="rounded-xl bg-white p-8 text-sm text-slate-500">{error || "Loading template..."}</div>;

  const fields = pdfmeTemplate?.schemas.flat() ?? [];

  return (
    <div className="relative flex h-[calc(100vh-96px)] min-h-[620px] flex-col overflow-hidden bg-white">
      <div className="flex h-14 items-center justify-between border-b px-3">
        <div className="flex items-center gap-2"><button onClick={() => navigate("/issuerdashboard/templates")}><ArrowLeft size={18} /></button><div><p className="text-sm font-semibold">{template.templateName}</p><p className="text-[11px] text-slate-400">Add a QR code element in the designer before activating; it is populated automatically during issuance.</p></div></div>
        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1 rounded-lg border px-3 py-2 text-xs"><UploadCloud size={15} /> Base PDF<input type="file" accept="application/pdf" className="hidden" onChange={(event) => event.target.files?.[0] && void handleBackground(event.target.files[0])} /></label>
          <button onClick={() => { setError(""); setOcrModalOpen(true); }} className="flex items-center gap-1 rounded-lg border border-[#DCE7FF] bg-[#F7F9FF] px-3 py-2 text-xs font-medium text-brand hover:bg-[#EAF1FF]"><ScanText size={15} /> Extract Text (OCR)</button>
          <button onClick={() => setFieldsOpen(true)} className="rounded-lg border px-3 py-2 text-xs">Schema fields</button>
          <button onClick={() => void preview()} className="flex items-center gap-1 rounded-lg border px-3 py-2 text-xs"><Eye size={15} />Preview</button>
          <button onClick={() => void save()} className="flex items-center gap-1 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white"><Save size={15} />{savedStatus === "Saving..." ? "Saving…" : "Save"}</button>
        </div>
      </div>
      {error && <div className="bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</div>}
      {ocrWarnings.length > 0 && (
        <div className="flex items-center justify-between gap-2 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          <span>OCR notes: {ocrWarnings.join(" · ")}</span>
          <button type="button" onClick={() => setOcrWarnings([])} aria-label="Dismiss OCR warnings"><X size={14} /></button>
        </div>
      )}
      {saveNotice && <div role="status" className="absolute right-4 top-16 z-50 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-lg">{saveNotice}</div>}
      <div ref={designerRef} className="min-h-0 flex-1" />
      {fieldsOpen && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/40 p-4">
          <section className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl">
            <header className="flex items-center justify-between border-b p-4">
              <div><h3 className="text-base font-bold">schema fields</h3><p className="mt-1 text-xs text-slate-500">Choose whether each field is static or collected from the issuer during issuance. QR codes are always filled automatically.</p></div>
              <button onClick={() => setFieldsOpen(false)} aria-label="Close schema fields"><X size={18} /></button>
            </header>
            <div className="space-y-3 overflow-y-auto p-4">
              {fields.length === 0 ? <p className="text-sm text-slate-400">Add fields in the Designer first.</p> : fields.map((field) => (
                <div key={field.name} className="flex items-center justify-between gap-4 rounded-lg border p-3 text-xs">
                  <div>
                    <span className="font-semibold">{field.name}</span>
                    <span className="ml-2 text-slate-400">{field.type}{field.required ? " · required" : ""}</span>
                  </div>
                  {field.type === "qrcode" ? (
                    <span className="shrink-0 font-medium text-brand">System-filled QR</span>
                  ) : (
                    <label className="flex shrink-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={Boolean(field.readOnly)}
                        onChange={(event) => setFieldReadOnly(field.name, event.target.checked)}
                        className="h-4 w-4 accent-brand"
                      />
                      <span>{field.readOnly ? "Static" : "Dynamic"}</span>
                    </label>
                  )}
                </div>
              ))}
            </div>
            <footer className="flex items-center justify-between border-t p-4"><span className="text-xs text-slate-400">{savedStatus}</span><button onClick={() => setFieldsOpen(false)} className="rounded-lg bg-brand px-4 py-2 text-sm text-white">Done</button></footer>
          </section>
        </div>
      )}
      {previewUrl && <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4"><div className="flex h-[90%] w-[90%] flex-col overflow-hidden rounded-xl bg-white"><div className="flex justify-end border-b p-2"><button onClick={() => { URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }} aria-label="Close preview"><X size={18} /></button></div><iframe title="Certificate preview" src={previewUrl} className="min-h-0 flex-1" /></div></div>}
      {ocrModalOpen && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-navy">
                <ScanText size={18} className="text-brand" /> Extract Text Fields (OCR)
              </h3>
              <button type="button" onClick={() => setOcrModalOpen(false)} aria-label="Close OCR modal">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Runs OCR on the PDF and turns every detected text line into an editable text field positioned directly on your template. Click any field afterwards to edit or type new text.
            </p>
            <div className="mt-4 space-y-3 text-xs">
              <label className="block font-medium text-navy">
                {hasPdfBackground ? "Upload a different PDF (optional — leave empty to scan current Base PDF)" : "Upload PDF (max 10 MB)"}
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  disabled={ocrBusy}
                  onChange={(event) => {
                    setOcrFile(event.target.files?.[0] ?? null);
                    setError("");
                  }}
                  className="mt-1.5 w-full rounded-lg border px-3 py-2 text-xs"
                />
                {ocrFile && <span className="mt-1 block font-medium text-brand">{ocrFile.name}</span>}
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-slate-600">
                <input
                  type="checkbox"
                  checked={ocrMaskOriginal}
                  disabled={ocrBusy}
                  onChange={(event) => setOcrMaskOriginal(event.target.checked)}
                  className="mt-0.5 accent-brand"
                />
                <span>Cover original printed text with a white box so typed edits read cleanly.</span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 text-slate-600">
                <input
                  type="checkbox"
                  checked={ocrReplaceFields}
                  disabled={ocrBusy}
                  onChange={(event) => setOcrReplaceFields(event.target.checked)}
                  className="mt-0.5 accent-brand"
                />
                <span>Replace existing fields on the canvas (uncheck to keep existing fields and append).</span>
              </label>
            </div>
            {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={ocrBusy}
                onClick={() => setOcrModalOpen(false)}
                className="rounded-lg border px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={ocrBusy || (!ocrFile && !hasPdfBackground)}
                onClick={() => void runOcrExtractionInEditor()}
                className="flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {ocrBusy ? <Loader2 size={14} className="animate-spin" /> : <ScanText size={14} />}
                {ocrBusy ? "Running OCR..." : "Extract Editable Fields"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
