import { useCallback, useEffect, useRef, useState, createContext, useContext } from "react";
import type { ReactNode } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Canvas, Circle, Group, Rect, Textbox,
} from "fabric";
import type { FabricObject } from "fabric";
import * as pdfjs from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {
  ArrowLeft, Copy, Eye, FileText, Grid3X3, Image as ImageIcon,
  Layers3, Minus, Plus, Redo2, Save, Search, Trash2, Undo2,
  UploadCloud, X,
} from "lucide-react";
import { PageHeader } from "../../../../Pages/IssuerDashLayout/IssuerDashLayout";
import {
  createCertificateTemplate,
  deleteCertificateTemplate,
  duplicateCertificateTemplate,
  getCertificateTemplate,
  listCertificateTemplates,
  updateCertificateTemplate,
  uploadCertificateTemplateAsset,
  fetchCertificateTemplateAsset,
  type CertificateTemplate,
} from "../../../../utils/templateApi";

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;

interface FieldDefinition {
  key: string;
  name: string;
  type: "text" | "number" | "date" | "image";
  required?: boolean;
  repeatable?: boolean;
  example: string;
}

const semesterFields: FieldDefinition[] = [
  ["student_name","Student Name","text",true,"Rahul Sharma"],["prn","PRN","text",true,"123456789"],
  ["roll_number","Roll Number","text",false,"CS-2021-042"],["enrollment_number","Enrollment Number","text",false,"ENR20210042"],
  ["course_name","Course Name","text",true,"B.E. Computer Engineering"],["branch","Branch","text",false,"Computer Engineering"],
  ["department","Department","text",false,"Computer Engineering"],["academic_year","Academic Year","text",true,"2025-2026"],
  ["semester","Semester","text",true,"Semester 6"],["examination_session","Examination Session","text",false,"June 2026"],
  ["date_of_birth","Date of Birth","date",false,"15 Aug 2003"],["sgpa","SGPA","number",false,"8.75"],
  ["cgpa","CGPA","number",false,"8.42"],["total_marks","Total Marks","number",false,"600"],
  ["obtained_marks","Obtained Marks","number",false,"511"],["percentage","Percentage","number",false,"85.17"],
  ["result_status","Result Status","text",false,"PASS"],["credits_earned","Credits Earned","number",false,"22"],
  ["issue_date","Issue Date","date",false,"10 July 2026"],["institution_name","Institution Name","text",true,"Example University"],
  ["institution_logo","Institution Logo","image",false,"Institution logo"],["institution_address","Institution Address","text",false,"Mumbai, India"],
  ["university_name","University Name","text",false,"Example University"],["authorized_signatory","Authorized Signatory","text",false,"Prof. A. Rao"],
  ["signatory_designation","Signatory Designation","text",false,"Controller of Examinations"],
].map((row) => ({ key: row[0] as string, name: row[1] as string, type: row[2] as "text" | "number" | "date" | "image", required: row[3] as boolean, example: row[4] as string }));

const degreeFields: FieldDefinition[] = [
  ["student_name","Student Name","text",true,"Rahul Sharma"],["prn","PRN","text",true,"123456789"],
  ["enrollment_number","Enrollment Number","text",false,"ENR20210042"],["course_name","Course Name","text",true,"Computer Engineering"],
  ["degree_name","Degree Name","text",true,"Bachelor of Engineering"],["branch","Branch","text",false,"Computer Engineering"],
  ["specialization","Specialization","text",false,"Artificial Intelligence"],["passing_year","Passing Year","text",true,"2026"],
  ["completion_date","Completion Date","date",false,"10 July 2026"],["institution_name","Institution Name","text",true,"Example University"],
  ["institution_logo","Institution Logo","image",false,"Institution logo"],["university_name","University Name","text",false,"Example University"],
  ["institution_address","Institution Address","text",false,"Mumbai, India"],["authorized_signatory","Authorized Signatory","text",false,"Prof. A. Rao"],
  ["signatory_designation","Signatory Designation","text",false,"Vice Chancellor"],["institution_seal","Institution Seal","image",false,"Institution seal"],
  ["certificate_number","Certificate Number","text",true,"CV-2026-00042"],["issue_date","Issue Date","date",false,"10 July 2026"],
  ["verification_url","Verification URL","text",false,"https://certifyvault.test/verify"],["qr_code","QR Code","image",false,"QR preview"],
].map((row) => ({ key: row[0] as string, name: row[1] as string, type: row[2] as "text" | "number" | "date" | "image", required: row[3] as boolean, example: row[4] as string }));

function fieldsFor(type: CertificateTemplate["documentType"]) {
  return type === "semester_result" ? semesterFields : degreeFields;
}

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

export function TemplatesProvider({ children }: { children: ReactNode }) {
  const { getToken } = useAuth();
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      setTemplates(await listCertificateTemplates(token));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unable to load templates.";
      setError(message);
      throw cause;
    }
  }, [getToken]);
  useEffect(() => { void reload().catch(() => undefined); }, [reload]);
  return <TemplatesContext.Provider value={{ templates, reload, error }}>{children}</TemplatesContext.Provider>;
}

export default function Templates() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const { templates, reload, error: loadError } = useTemplates();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [setup, setSetup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [form, setForm] = useState({
    templateName: "", documentType: "semester_result" as "semester_result" | "degree_certificate",
    pageSize: "A4" as "A4" | "A3" | "LETTER" | "CUSTOM", orientation: "portrait" as "portrait" | "landscape",
    pageWidth: 595, pageHeight: 842, description: "",
  });

  const visible = templates.filter((template) =>
    (typeFilter === "all" || template.documentType === typeFilter) &&
    template.templateName.toLowerCase().includes(search.toLowerCase()),
  );

  const createTemplate = async () => {
    if (!form.templateName.trim()) { setError("Template name is required."); return; }
    setSaving(true); setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const created = await createCertificateTemplate(token, form);
      await reload();
      setSetup(false);
      navigate(`/issuerdashboard/templates/${created.id}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to create template."); }
    finally { setSaving(false); }
  };

  const duplicate = async (id: number) => {
    try {
      const token = await getToken(); if (!token) return;
      await duplicateCertificateTemplate(token, id); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to duplicate template."); }
  };
  const remove = async (id: number) => {
    try {
      const token = await getToken(); if (!token) return;
      await deleteCertificateTemplate(token, id); setDeleteId(null); await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to delete template."); }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      <PageHeader title="Templates" description="Create and manage certificate layout templates" />
      <div className="p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-5">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search templates"
                className="w-full sm:w-64 rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-brand/20" />
            </div>
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <option value="all">All document types</option>
              <option value="semester_result">Semester-wise Result</option>
              <option value="degree_certificate">Degree Certificate</option>
            </select>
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
            <p className="mt-1 text-sm text-slate-400">Create a template to open the visual designer.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visible.map((template) => (
              <article key={template.id} className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
                <button onClick={() => navigate(`/issuerdashboard/templates/${template.id}`)} className="flex h-44 w-full items-center justify-center bg-slate-50">
                  <div className="relative h-36 w-24 rounded-sm border border-slate-200 bg-white shadow-sm">
                    <div className="absolute left-3 right-3 top-5 h-2 rounded bg-brand/20" />
                    <div className="absolute left-4 right-8 top-10 h-1 rounded bg-slate-200" />
                    <div className="absolute left-4 right-4 top-16 h-12 rounded border border-slate-100" />
                  </div>
                </button>
                <div className="p-4">
                  <div className="mb-1 flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-navy">{template.templateName}</h3>
                    <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase text-slate-500">{template.status}</span>
                  </div>
                  <p className="text-xs text-slate-500">{template.documentType === "semester_result" ? "Semester-wise Result" : "Degree Certificate"}</p>
                  <p className="mt-1 text-xs text-slate-400">{template.pageSize} · {template.orientation}</p>
                  <p className="mt-2 text-[11px] text-slate-400">Modified {new Date(template.updatedAt).toLocaleDateString()}</p>
                  <div className="mt-3 grid grid-cols-4 gap-1">
                    <button title="Edit" onClick={() => navigate(`/issuerdashboard/templates/${template.id}`)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"><FileText size={15} className="mx-auto" /></button>
                    <button title="Preview" onClick={() => navigate(`/issuerdashboard/templates/${template.id}?preview=1`)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"><Eye size={15} className="mx-auto" /></button>
                    <button title="Duplicate" onClick={() => void duplicate(template.id)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"><Copy size={15} className="mx-auto" /></button>
                    <button title="Delete" onClick={() => setDeleteId(template.id)} className="rounded-lg border border-slate-200 p-2 text-rose-500 hover:bg-rose-50"><Trash2 size={15} className="mx-auto" /></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      {setup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-bold text-navy">Create Template</h2><button onClick={() => setSetup(false)}><X size={18} /></button></div>
            <div className="space-y-4">
              <label className="block text-sm font-medium text-navy">Template Name<input value={form.templateName} onChange={(event) => setForm({ ...form, templateName: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" /></label>
              <label className="block text-sm font-medium text-navy">Document Type<select value={form.documentType} onChange={(event) => setForm({ ...form, documentType: event.target.value as typeof form.documentType })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"><option value="semester_result">Semester-wise Result</option><option value="degree_certificate">Degree Certificate</option></select></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm font-medium text-navy">Page Size<select value={form.pageSize} onChange={(event) => setForm({ ...form, pageSize: event.target.value as typeof form.pageSize })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"><option>A4</option><option>A3</option><option>LETTER</option><option>CUSTOM</option></select></label>
                <label className="text-sm font-medium text-navy">Orientation<select value={form.orientation} onChange={(event) => setForm({ ...form, orientation: event.target.value as typeof form.orientation })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
              </div>
              {form.pageSize === "CUSTOM" && <div className="grid grid-cols-2 gap-3"><label className="text-sm">Width (pt)<input type="number" value={form.pageWidth} onChange={(event) => setForm({ ...form, pageWidth: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" /></label><label className="text-sm">Height (pt)<input type="number" value={form.pageHeight} onChange={(event) => setForm({ ...form, pageHeight: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" /></label></div>}
              <label className="block text-sm font-medium text-navy">Description<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" /></label>
            </div>
            {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
            <div className="mt-6 flex justify-end gap-2"><button onClick={() => setSetup(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button><button disabled={saving} onClick={() => void createTemplate()} className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">{saving ? "Creating..." : "Open Designer"}</button></div>
          </div>
        </div>
      )}
      {deleteId !== null && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"><div className="w-full max-w-sm rounded-2xl bg-white p-6"><h2 className="font-bold text-navy">Delete template?</h2><p className="mt-2 text-sm text-slate-500">This removes the template and its asset files.</p><div className="mt-5 flex justify-end gap-2"><button onClick={() => setDeleteId(null)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button><button onClick={() => void remove(deleteId)} className="rounded-lg bg-rose-600 px-4 py-2 text-sm text-white">Delete</button></div></div></div>}
    </div>
  );
}

type MetaFabricObject = FabricObject & {
  elementType?: string;
  fieldKey?: string;
  displayLabel?: string;
  overflow?: "wrap" | "shrink" | "flag";
  required?: boolean;
  columns?: { fieldKey: string; heading: string; width: number; align: "left" | "center" | "right" }[];
};

export function TemplateEditor() {
  const { templateId } = useParams();
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const canvasElementRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<Canvas | null>(null);
  const undoRef = useRef<string[]>([]);
  const redoRef = useRef<string[]>([]);
  const [template, setTemplate] = useState<CertificateTemplate | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"Unsaved changes" | "Saving..." | "Saved" | "Save failed">("Saved");
  const [zoom, setZoom] = useState(0.82);
  const [tab, setTab] = useState<"static" | "fields" | "assets" | "table" | "layers">("static");
  const [selected, setSelected] = useState<MetaFabricObject | null>(null);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfPages, setPdfPages] = useState(1);
  const [pdfPage, setPdfPage] = useState(1);
  const [error, setError] = useState("");

  const snapshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas) return JSON.stringify(canvas.toJSON());
  }, []);

  useEffect(() => {
    if (!templateId) return;
    let active = true;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const loaded = await getCertificateTemplate(token, Number(templateId));
        if (!active) return;
        setTemplate(loaded);
        setSaveStatus("Saved");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Unable to load template.");
      }
    })();
    return () => { active = false; };
  }, [getToken, templateId]);

  useEffect(() => {
    if (!template || !canvasElementRef.current) return;
    canvasRef.current?.dispose();
    const width = template.pageWidth;
    const height = template.pageHeight;
    const canvas = new Canvas(canvasElementRef.current, {
      width: Math.round(width * zoom),
      height: Math.round(height * zoom),
      backgroundColor: "transparent",
      preserveObjectStacking: true,
    });
    canvas.setDimensions({ width: Math.round(width * zoom), height: Math.round(height * zoom) });
    canvas.setZoom(zoom);
    canvasRef.current = canvas;

    const layout = template.version?.layoutJson as { fabricJson?: Record<string, unknown>; backgroundAssetId?: number } | undefined;
    if (layout?.fabricJson) {
      void canvas.loadFromJSON(layout.fabricJson).then(() => canvas.requestRenderAll());
    }
    const markChanged = () => {
      setSaveStatus("Unsaved changes");
      setSelected((canvas.getActiveObject() as MetaFabricObject | null) ?? null);
    };
    canvas.on("object:modified", markChanged);
    canvas.on("object:added", markChanged);
    canvas.on("selection:created", (event) => setSelected((event.selected?.[0] as MetaFabricObject) ?? null));
    canvas.on("selection:updated", (event) => setSelected((event.selected?.[0] as MetaFabricObject) ?? null));
    canvas.on("selection:cleared", () => setSelected(null));

    let active = true;
    const backgroundAssetId = template.version?.backgroundAssetId;
    if (backgroundAssetId) {
      void (async () => {
        const token = await getToken();
        if (!token || !active) return;
        const blob = await fetchCertificateTemplateAsset(token, template.id, backgroundAssetId);
        if (active) setBackgroundUrl(URL.createObjectURL(blob));
      })().catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to load background."));
    }
    return () => {
      active = false;
      canvas.dispose();
    };
  // Reinitialize only when template or major zoom changes.
  // eslint-disable-next-line react-hooks/exhaustive-hooks
  }, [template?.id]);

  const applyZoom = (nextZoom: number) => {
    const canvas = canvasRef.current;
    if (!canvas || !template) return;
    const next = Math.max(0.35, Math.min(1.5, nextZoom));
    const width = template.pageWidth;
    const height = template.pageHeight;
    canvas.setDimensions({ width: Math.round(width * next), height: Math.round(height * next) });
    canvas.setZoom(next);
    canvas.requestRenderAll();
    setZoom(next);
  };

  const pushUndo = () => {
    const value = snapshot();
    if (value) undoRef.current.push(value);
  };

  const addText = (dynamicField?: FieldDefinition) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushUndo();
    const text = new Textbox(dynamicField ? `{{${dynamicField.key}}}` : "Text", {
      left: 120, top: 120, width: dynamicField ? 260 : 220, fontSize: 18,
      fontFamily: "Arial", fill: dynamicField ? "#2563eb" : "#0f172a",
      textAlign: "left", editable: true,
    });
    const meta = text as MetaFabricObject;
    meta.elementType = dynamicField ? "dynamic_text" : "static_text";
    meta.fieldKey = dynamicField?.key;
    meta.displayLabel = dynamicField?.name;
    meta.overflow = "wrap";
    meta.required = dynamicField?.required;
    canvas.add(text);
    canvas.setActiveObject(text);
    canvas.requestRenderAll();
    setSaveStatus("Unsaved changes");
  };

  const addShape = (type: "rectangle" | "circle" | "line") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushUndo();
    let object: FabricObject;
    if (type === "circle") object = new Circle({ left: 180, top: 180, radius: 35, fill: "#e2e8f0", stroke: "#64748b", strokeWidth: 1 });
    else if (type === "line") object = new Rect({ left: 100, top: 180, width: 300, height: 2, fill: "#334155" });
    else object = new Rect({ left: 100, top: 100, width: 240, height: 100, fill: "#f8fafc", stroke: "#64748b", strokeWidth: 1 });
    const meta = object as MetaFabricObject;
    meta.elementType = type === "line" ? "divider" : type;
    canvas.add(object);
    canvas.setActiveObject(object);
    canvas.requestRenderAll();
    setSaveStatus("Unsaved changes");
  };

  const addSubjectTable = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushUndo();
    const columns = [
      { fieldKey: "subject_code", heading: "Code", width: 70, align: "center" as const },
      { fieldKey: "subject_name", heading: "Subject", width: 220, align: "left" as const },
      { fieldKey: "maximum_marks", heading: "Max", width: 70, align: "center" as const },
      { fieldKey: "obtained_marks", heading: "Obtained", width: 80, align: "center" as const },
      { fieldKey: "grade", heading: "Grade", width: 70, align: "center" as const },
      { fieldKey: "credits", heading: "Credits", width: 70, align: "center" as const },
    ];
    const sampleRows = [
      ["CS401", "Database Systems", "100", "85", "A", "4"],
      ["CS402", "Operating Systems", "100", "78", "B+", "4"],
    ];
    const rowHeight = 28;
    const objects: FabricObject[] = [];
    for (let row = 0; row <= sampleRows.length; row += 1) {
      let left = 70;
      columns.forEach((column, columnIndex) => {
        const top = 300 + row * rowHeight;
        objects.push(new Rect({
          left, top, width: column.width, height: rowHeight,
          fill: row === 0 ? "#eff6ff" : "#ffffff", stroke: "#94a3b8", strokeWidth: 0.6,
        }));
        const content = row === 0 ? column.heading : sampleRows[row - 1][columnIndex];
        objects.push(new Textbox(content, {
          left: left + 4, top: top + 8, width: column.width - 8, height: 14,
          fontSize: 9, fontFamily: "Arial", fontWeight: row === 0 ? "bold" : "normal",
          fill: "#334155", textAlign: column.align, editable: false,
        }));
        left += column.width;
      });
    }
    const table = new Group(objects);
    const meta = table as MetaFabricObject;
    meta.elementType = "subject_table";
    meta.columns = columns;
    canvas.add(table);
    canvas.setActiveObject(table);
    canvas.requestRenderAll();
    setSaveStatus("Unsaved changes");
  };

  const togglePreview = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const nextPreviewMode = !previewMode;
    const fields = fieldsFor(template?.documentType ?? "semester_result");
    for (const object of canvas.getObjects()) {
      const meta = object as MetaFabricObject & { text?: string };
      if (meta.elementType === "dynamic_text" && meta.fieldKey && typeof meta.text === "string") {
        const field = fields.find((candidate) => candidate.key === meta.fieldKey);
        meta.set({ text: nextPreviewMode ? field?.example ?? `{{${meta.fieldKey}}}` : `{{${meta.fieldKey}}}` });
      }
      meta.selectable = !nextPreviewMode;
      meta.evented = !nextPreviewMode;
    }
    canvas.selection = !nextPreviewMode;
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    setSelected(null);
    setPreviewMode(nextPreviewMode);
  };

  const deleteSelected = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const active = canvas.getActiveObject();
    if (active) { pushUndo(); canvas.remove(active); canvas.discardActiveObject(); canvas.requestRenderAll(); setSaveStatus("Unsaved changes"); }
  };

  const undo = () => {
    const canvas = canvasRef.current;
    const value = undoRef.current.pop();
    if (!canvas || !value) return;
    redoRef.current.push(snapshot() ?? "");
    void canvas.loadFromJSON(JSON.parse(value)).then(() => canvas.requestRenderAll());
    setSaveStatus("Unsaved changes");
  };

  const redo = () => {
    const canvas = canvasRef.current;
    const value = redoRef.current.pop();
    if (!canvas || !value) return;
    undoRef.current.push(snapshot() ?? "");
    void canvas.loadFromJSON(JSON.parse(value)).then(() => canvas.requestRenderAll());
    setSaveStatus("Unsaved changes");
  };

  const handleBackground = async (file: File) => {
    if (!template) return;
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      let uploadFile = file;
      let mimeType = file.type;
      if (file.type === "application/pdf") {
        setPdfFile(file);
        const source = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
        setPdfPages(source.numPages);
        if (source.numPages < 1) throw new Error("The PDF has no pages.");
        const page = await source.getPage(pdfPage);
        const viewport = page.getViewport({ scale: 1.5 });
        const renderCanvas = document.createElement("canvas");
        renderCanvas.width = Math.ceil(viewport.width);
        renderCanvas.height = Math.ceil(viewport.height);
        const context = renderCanvas.getContext("2d");
        if (!context) throw new Error("Unable to render PDF.");
        await page.render({ canvasContext: context, canvas: renderCanvas, viewport }).promise;
        const blob = await new Promise<Blob | null>((resolve) => renderCanvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("Unable to convert PDF page.");
        uploadFile = new File([blob], `${file.name}-page-${pdfPage}.png`, { type: "image/png" });
        mimeType = "image/png";
      }
      if (!["image/png", "image/jpeg"].includes(mimeType)) throw new Error("Upload a PDF, PNG, JPG, or JPEG.");
      const asset = await uploadCertificateTemplateAsset(token, template.id, uploadFile, uploadFile.name, mimeType, "background");
      const localUrl = URL.createObjectURL(uploadFile);
      setBackgroundUrl(localUrl);
      setTemplate({ ...template, version: { ...(template.version ?? { id: 0, layoutJson: {}, schemaJson: {} }), backgroundAssetId: asset.id } });
      setSaveStatus("Unsaved changes");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to upload background."); }
  };

  const save = async () => {
    if (!template || !canvasRef.current) return;
    setSaveStatus("Saving...");
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const fabricJson = canvasRef.current.toObject(["elementType","fieldKey","displayLabel","overflow","required","columns"]);
      const elements = (fabricJson.objects as Array<Record<string, unknown>>).map((object) => ({
        id: typeof object.name === "string" ? object.name : `element-${crypto.randomUUID()}`,
        type: typeof object.elementType === "string" ? object.elementType : "static_text",
        fieldKey: typeof object.fieldKey === "string" ? object.fieldKey : undefined,
        displayLabel: typeof object.displayLabel === "string" ? object.displayLabel : undefined,
        x: typeof object.left === "number" ? object.left : 0,
        y: typeof object.top === "number" ? object.top : 0,
        width: typeof object.width === "number" ? object.width : 0,
        height: typeof object.height === "number" ? object.height : 0,
        style: { fontFamily: object.fontFamily, fontSize: object.fontSize, fontWeight: object.fontWeight, fill: object.fill, textAlign: object.textAlign },
        overflow: typeof object.overflow === "string" ? object.overflow : "wrap",
        columns: Array.isArray(object.columns) ? object.columns : undefined,
      }));
      const layout = {
        document: { type: template.documentType, pageSize: template.pageSize, orientation: template.orientation, width: template.pageWidth, height: template.pageHeight, unit: "pt" },
        background: template.version?.backgroundAssetId ? { assetId: template.version.backgroundAssetId, locked: true, fit: "contain" } : null,
        elements,
        fabricJson,
      };
      const saved = await updateCertificateTemplate(token, template.id, {
        templateName: template.templateName,
        description: template.description ?? "",
        layout,
        schema: { documentType: template.documentType, fields: elements.filter((element) => element.fieldKey).map((element) => element.fieldKey) },
        backgroundAssetId: template.version?.backgroundAssetId ?? null,
      });
      setTemplate(saved);
      setSaveStatus("Saved");
    } catch (cause) {
      setSaveStatus("Save failed");
      setError(cause instanceof Error ? cause.message : "Unable to save template.");
    }
  };

  const removeBackground = () => {
    if (!template) return;
    setBackgroundUrl(null);
    setTemplate({ ...template, version: template.version ? { ...template.version, backgroundAssetId: null } : { id: 0, layoutJson: {}, schemaJson: {}, backgroundAssetId: null } });
    setSaveStatus("Unsaved changes");
  };

  if (!template) return <div className="rounded-xl bg-white p-8 text-sm text-slate-500">{error || "Loading template..."}</div>;

  const width = template.pageWidth;
  const height = template.pageHeight;
  const displayObjects = canvasRef.current?.getObjects() ?? [];

  return (
    <div className="h-[calc(100vh-128px)] min-h-[620px] overflow-hidden rounded-2xl border border-slate-100 bg-white">
      <div className="flex h-14 items-center justify-between border-b border-slate-100 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <button onClick={() => navigate("/issuerdashboard/templates")} className="rounded-lg p-2 text-slate-500 hover:bg-slate-50"><ArrowLeft size={18} /></button>
          <div className="min-w-0"><p className="truncate text-sm font-semibold text-navy">{template.templateName}</p><p className="text-[11px] text-slate-400">{template.documentType === "semester_result" ? "Semester-wise Result" : "Degree Certificate"}</p></div>
        </div>
        <div className="flex items-center gap-1">
          <button title="Undo" onClick={undo} className="rounded-lg p-2 text-slate-500 hover:bg-slate-50"><Undo2 size={16} /></button>
          <button title="Redo" onClick={redo} className="rounded-lg p-2 text-slate-500 hover:bg-slate-50"><Redo2 size={16} /></button>
          <button title="Zoom out" onClick={() => applyZoom(zoom - 0.1)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-50"><Minus size={16} /></button>
          <span className="w-12 text-center text-xs text-slate-500">{Math.round(zoom * 100)}%</span>
          <button title="Zoom in" onClick={() => applyZoom(zoom + 0.1)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-50"><Plus size={16} /></button>
          <button onClick={togglePreview} className="ml-2 flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium"><Eye size={15} />{previewMode ? "Edit" : "Preview"}</button>
          <button onClick={() => void save()} className="ml-1 flex items-center gap-1 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white"><Save size={15} />Save</button>
        </div>
      </div>
      <div className="flex h-[calc(100%-56px)]">
        {!previewMode && (
          <aside className="w-60 shrink-0 border-r border-slate-100 p-3">
            <div className="grid grid-cols-5 gap-1 border-b border-slate-100 pb-2">
              {(["static","fields","assets","table","layers"] as const).map((item) => <button key={item} onClick={() => setTab(item)} title={item} className={`rounded p-2 ${tab === item ? "bg-brand-light text-brand" : "text-slate-400"}`}>{item === "static" ? <TextIcon /> : item === "fields" ? <Layers3 size={16} /> : item === "assets" ? <ImageIcon size={16} /> : item === "table" ? <Grid3X3 size={16} /> : <FileText size={16} />}</button>)}
            </div>
            <div className="mt-3 max-h-[calc(100%-52px)] overflow-y-auto">
              {tab === "static" && <div className="space-y-2"><button onClick={() => addText()} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm">Text</button><button onClick={() => addShape("rectangle")} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm">Rectangle</button><button onClick={() => addShape("circle")} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm">Circle</button><button onClick={() => addShape("line")} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm">Divider</button></div>}
              {tab === "fields" && <div className="space-y-1">{fieldsFor(template.documentType).map((field) => <button key={field.key} onClick={() => addText(field)} className="w-full rounded-lg border border-blue-100 bg-blue-50/50 px-2 py-2 text-left text-xs text-blue-700"><span className="font-semibold">{field.name}</span><br /><span className="text-[10px]">{`{{${field.key}}}`}</span></button>)}</div>}
              {tab === "assets" && <div><label className="flex cursor-pointer flex-col items-center rounded-lg border border-dashed border-slate-300 p-4 text-xs text-slate-500"><UploadCloud size={20} />Upload PDF or image<input type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden" onChange={(event) => event.target.files?.[0] && void handleBackground(event.target.files[0])} /></label>{pdfFile && <div className="mt-3"><p className="text-xs text-slate-500">PDF page: {pdfPages} pages</p><input type="number" min={1} max={pdfPages} value={pdfPage} onChange={(event) => setPdfPage(Number(event.target.value))} className="mt-1 w-full rounded border px-2 py-1 text-sm" /><button onClick={() => void handleBackground(pdfFile)} className="mt-2 w-full rounded bg-brand-light py-2 text-xs text-brand">Render page</button></div>}<button onClick={removeBackground} className="mt-3 w-full rounded-lg border border-slate-200 py-2 text-xs text-rose-600">Remove background</button></div>}
              {tab === "table" && <button onClick={addSubjectTable} disabled={template.documentType !== "semester_result"} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm disabled:opacity-40">Insert Subject Table</button>}
              {tab === "layers" && <div className="space-y-1">{displayObjects.map((object, index) => { const meta = object as MetaFabricObject; return <button key={index} onClick={() => { canvasRef.current?.setActiveObject(object); canvasRef.current?.requestRenderAll(); }} className="w-full truncate rounded px-2 py-1.5 text-left text-xs text-slate-600 hover:bg-slate-50">{meta.elementType ?? object.type}</button>; })}</div>}
            </div>
          </aside>
        )}
        <main className="relative flex-1 overflow-auto bg-slate-100 p-8">
          {error && <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-lg bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</div>}
          <div className="mx-auto shadow-lg" style={{ width: width * zoom, height: height * zoom, backgroundImage: backgroundUrl ? `url(${backgroundUrl})` : undefined, backgroundSize: "100% 100%", backgroundColor: "#fff" }}>
            <canvas ref={canvasElementRef} />
          </div>
        </main>
        {!previewMode && (
          <aside className="w-64 shrink-0 border-l border-slate-100 p-3">
            <h3 className="mb-3 text-sm font-semibold text-navy">Properties</h3>
            {selected ? (
              <div className="space-y-3 text-xs">
                <p className="rounded bg-slate-50 px-2 py-1.5 text-slate-500">{(selected as MetaFabricObject).elementType}</p>
                {(selected as MetaFabricObject).elementType === "dynamic_text" && <label className="block">Field Key<input value={(selected as MetaFabricObject).fieldKey ?? ""} readOnly className="mt-1 w-full rounded border px-2 py-1.5" /></label>}
                {"fontSize" in selected && <label className="block">Font size<input type="number" value={typeof selected.fontSize === "number" ? selected.fontSize : 18} onChange={(event) => { selected.set({ fontSize: Number(event.target.value) }); canvasRef.current?.requestRenderAll(); setSaveStatus("Unsaved changes"); }} className="mt-1 w-full rounded border px-2 py-1.5" /></label>}
                {"fill" in selected && <label className="block">Color<input type="color" value={typeof selected.fill === "string" && selected.fill.startsWith("#") ? selected.fill : "#0f172a"} onChange={(event) => { selected.set({ fill: event.target.value }); canvasRef.current?.requestRenderAll(); setSaveStatus("Unsaved changes"); }} className="mt-1 h-9 w-full rounded border" /></label>}
                <button onClick={deleteSelected} className="w-full rounded-lg border border-rose-200 py-2 text-rose-600">Delete element</button>
              </div>
            ) : <p className="text-xs text-slate-400">Select an element to edit properties.</p>}
          </aside>
        )}
      </div>
      <div className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-500 shadow">{saveStatus}</div>
    </div>
  );
}

function TextIcon() {
  return <span className="text-sm font-bold">T</span>;
}
