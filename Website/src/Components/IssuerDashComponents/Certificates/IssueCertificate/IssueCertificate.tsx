import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import { PageHeader } from "../../../../Pages/IssuerDashLayout/IssuerDashLayout";
import {
  downloadCertificate,
  downloadConsolidatedBatchPdf,
  getBulkConsolidationStatus,
  issueCertificate,
  createBulkImportJob,
  getBulkImportJob,
  listActiveBulkImportJobs,
  listBulkImportHistory,
  queueIssuerClaimInvitation,
  retryBulkConsolidation,
  retryRegistration,
  type BatchConsolidationSummary,
  type BulkImportJob,
  type CertificateIssueInput,
  type CertificateRecord,
} from "../../../../utils/certificateApi";
import {
  listCertificateTemplates,
  templateHasQrCode,
  type CertificateTemplate,
} from "../../../../utils/templateApi";

const maxBulkDocuments = 500;

const initialForm = (): CertificateIssueInput => ({
  studentName: "",
  certificateNumber: null,
  certificateType: "degree",
  title: "",
  course: "",
  grade: null,
  issueDate: new Date().toISOString().slice(0, 10),
  expiryDate: null,
});

interface BulkRow {
  line: number;
  input: (CertificateIssueInput & {
    recipientEmail?: string | null;
    institutionReference?: string | null;
  }) | null;
  error: string | null;
  certificateNumber?: string;
  resultCertificateId?: string;
  resultStatus?: string;
  resultError?: string;
}

type ValidBulkRow = BulkRow & { input: NonNullable<BulkRow["input"]> };

interface BulkCompletionSummary {
  job: BulkImportJob;
  validRows: ValidBulkRow[];
  invalidRows: BulkRow[];
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field.trim());
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function getDynamicTemplateFields(template?: CertificateTemplate) {
  const fields = template?.version?.schemaJson.fields;
  if (!Array.isArray(fields)) return [] as { name: string; type: string; required: boolean }[];
  return fields.filter((field): field is { name: string; type: string; required: boolean; readOnly: boolean } =>
    typeof field === "object" &&
    field !== null &&
    "name" in field &&
    typeof field.name === "string" &&
    "type" in field &&
    typeof field.type === "string" &&
    "required" in field &&
    typeof field.required === "boolean" &&
    "readOnly" in field &&
    typeof field.readOnly === "boolean" &&
    !field.readOnly &&
    field.type !== "qrcode",
  );
}

function parseBulkRows(rows: string[][], template?: CertificateTemplate): BulkRow[] {
  if (rows.length < 2) {
    throw new Error("The spreadsheet must include a header and at least one certificate.");
  }
  if (rows.length > maxBulkDocuments + 1) {
    throw new Error(`Upload at most ${maxBulkDocuments} records per batch.`);
  }

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const dynamicFields = getDynamicTemplateFields(template);
  const required = template
    ? ["studentname", "issuedate"]
    : ["studentname", "title", "course", "issuedate"];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) {
    throw new Error(`Missing required columns: ${missing.join(", ")}.`);
  }

  const index = (name: string) => headers.indexOf(name);
  const dynamicIndexes = dynamicFields.map((field) => ({
    ...field,
    index: rows[0].findIndex((header) => header.trim() === field.name),
  }));
  const parsedRows = rows.slice(1).map((cells, rowIndex) => {
    const value = (name: string) => cells[index(name)]?.trim() ?? "";
    const input: NonNullable<BulkRow["input"]> = {
      studentName: value("studentname"),
      certificateNumber: value("certificatenumber") || null,
      certificateType: "degree",
      title: template?.templateName ?? value("title"),
      course: template?.templateName ?? value("course"),
      grade: value("grade") || null,
      issueDate: value("issuedate"),
      expiryDate: value("expirydate") || null,
      recipientEmail: value("recipientemail") || null,
      institutionReference: value("institutionreference") || null,
      ...(template ? {
        templateId: template.id,
        templateVersionId: template.version?.id ?? null,
        templateValues: Object.fromEntries(
          dynamicIndexes
            .filter(({ index: fieldIndex }) => fieldIndex >= 0)
            .map(({ name, index: fieldIndex }) => [name, cells[fieldIndex]?.trim() ?? ""]),
        ),
      } : {}),
    };
    const errors: string[] = [];
    if (template && !template.version?.id) errors.push("The selected template has no saved version.");
    for (const field of dynamicIndexes) {
      if (field.required && (field.index < 0 || !cells[field.index]?.trim())) {
        errors.push(`Template field "${field.name}" is required.`);
      }
    }
    if (!input.studentName) errors.push("Student name is required.");
    if (!template && !input.title) errors.push("Title is required.");
    if (!template && !input.course) errors.push("Course is required.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.issueDate)) {
      errors.push("Issue date must use YYYY-MM-DD.");
    }
    if (input.expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.expiryDate)) {
      errors.push("Expiry date must use YYYY-MM-DD.");
    }
    return {
      line: rowIndex + 2,
      input: errors.length ? null : input,
      error: errors.length ? errors.join(" ") : null,
      certificateNumber: input.certificateNumber ?? undefined,
    };
  });
  const certificateNumberCounts = new Map<string, number>();
  for (const row of parsedRows) {
    if (row.certificateNumber) {
      const key = row.certificateNumber.toLocaleLowerCase();
      certificateNumberCounts.set(key, (certificateNumberCounts.get(key) ?? 0) + 1);
    }
  }
  return parsedRows.map((row) => {
    if (
      row.certificateNumber &&
      (certificateNumberCounts.get(row.certificateNumber.toLocaleLowerCase()) ??
        0) > 1
    ) {
      return {
        ...row,
        input: null,
        error: [row.error, "Certificate number is duplicated in this file."]
          .filter(Boolean)
          .join(" "),
      };
    }
    return row;
  });
}

function excelCellToString(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  return value == null ? "" : String(value).trim();
}

function readImageAsDataUrl(file: File): Promise<string> {
  if (!["image/png", "image/jpeg"].includes(file.type)) {
    return Promise.reject(new Error("Template image fields accept PNG or JPEG files."));
  }
  if (file.size > 7_000_000) {
    return Promise.reject(new Error("Template images must be smaller than 7 MB."));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string"
      ? resolve(reader.result)
      : reject(new Error("The selected image could not be read."));
    reader.onerror = () => reject(new Error("The selected image could not be read."));
    reader.readAsDataURL(file);
  });
}

async function parseBulkExcel(file: File, template?: CertificateTemplate): Promise<BulkRow[]> {
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const worksheets = await readXlsxFile(file);
  const firstWorksheet = worksheets[0];
  if (!firstWorksheet) {
    throw new Error("The Excel workbook does not contain a worksheet.");
  }
  return parseBulkRows(
    firstWorksheet.data
      .filter((row) => row.some((value) => value != null && String(value).trim()))
      .map((row) => row.map(excelCellToString)),
    template,
  );
}

function StatusMessage({ certificate }: { certificate: CertificateRecord }) {
  if (certificate.status === "issued") {
    return (
      <p className="mt-1 text-sm text-emerald-700">
        Blockchain registration confirmed.
      </p>
    );
  }
  if (certificate.status === "registration_failed") {
    return (
      <p className="mt-1 text-sm text-rose-600">
        Registration failed. The private PDF is not available until confirmation.
      </p>
    );
  }
  return (
    <p className="mt-1 text-sm text-amber-700">
      Registration submitted. The certificate is not issued until confirmation.
    </p>
  );
}

const SESSION_KEY = "cv_bulk_job_id";

export default function IssueCertificate() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"single" | "bulk">("single");
  const [form, setForm] = useState<CertificateIssueInput>(initialForm);
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [templateLoadError, setTemplateLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<CertificateRecord | null>(null);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientReference, setRecipientReference] = useState("");
  const [confirmRecipientEmail, setConfirmRecipientEmail] = useState(false);
  const [invitationMessage, setInvitationMessage] = useState("");
  const [bulkRows, setBulkRows] = useState<BulkRow[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(0);
  const [bulkError, setBulkError] = useState("");
  const [bulkSummary, setBulkSummary] = useState<BulkCompletionSummary | null>(null);
  const [bulkJobId, setBulkJobId] = useState<number | null>(() => {
    const stored = sessionStorage.getItem(SESSION_KEY);
    return stored ? Number(stored) : null;
  });
  const [activeJobs, setActiveJobs] = useState<{ id: number; status: string; totalDocuments: number; completedDocuments: number }[]>([]);
  const [batchHistory, setBatchHistory] = useState<BatchConsolidationSummary[]>([]);
  const [consolidationBusyId, setConsolidationBusyId] = useState<number | null>(null);
  const [consolidationActionError, setConsolidationActionError] = useState("");
  const [summaryConsolidation, setSummaryConsolidation] = useState<BatchConsolidationSummary | null>(null);
  const [selectedFileMeta, setSelectedFileMeta] = useState<{ name: string; size: number } | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [showAllBatches, setShowAllBatches] = useState(false);
  const [expandedErrorIds, setExpandedErrorIds] = useState<Set<number>>(() => new Set());
  // Ref so the poll loop can check if it should stop after unmount.
  const pollingRef = useRef(false);

  const toggleBatchError = (jobId: number) => {
    setExpandedErrorIds((current) => {
      const next = new Set(current);
      if (next.has(jobId)) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const formatBatchDate = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  const loadBatchHistory = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) return;
      const batches = await listBulkImportHistory(token, 20);
      setBatchHistory(batches);
    } catch {
      // Non-critical background history refresh.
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
          setTemplates(loaded.filter((template) => template.status === "active" && templateHasQrCode(template)));
          setTemplateLoadError("");
        }
      } catch (loadError) {
        if (active) {
          setTemplateLoadError(loadError instanceof Error ? loadError.message : "Unable to load certificate templates.");
        }
      }
    })();
    return () => { active = false; };
  }, [getToken]);

  // On mount: fetch any in-progress jobs from the server so the issuer can
  // reconnect even after a page refresh.
  useEffect(() => {
    void (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const jobs = await listActiveBulkImportJobs(token);
        setActiveJobs(jobs);
        void loadBatchHistory();
        // If we have a persisted job ID that is still active, switch to bulk tab.
        const stored = sessionStorage.getItem(SESSION_KEY);
        if (stored && jobs.some((j) => j.id === Number(stored))) {
          setActiveTab("bulk");
        }
      } catch {
        // Non-critical — silently ignore.
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll batch consolidation status while any completed batch is still pending/processing.
  const hasPendingConsolidation = batchHistory.some(
    (batch) =>
      batch.batchStatus === "completed" &&
      (batch.consolidationStatus === "pending" || batch.consolidationStatus === "processing"),
  );
  useEffect(() => {
    if (!hasPendingConsolidation) return;
    const timer = window.setInterval(() => {
      void loadBatchHistory();
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [hasPendingConsolidation, loadBatchHistory]);

  // Poll the completion modal's consolidation status until terminal.
  const summaryJobId = bulkSummary?.job.id ?? null;
  const summaryConsolidationStatus = summaryConsolidation?.consolidationStatus ?? null;
  const summaryBatchStatus = summaryConsolidation?.batchStatus ?? bulkSummary?.job.status ?? null;
  useEffect(() => {
    if (
      summaryJobId === null ||
      summaryBatchStatus !== "completed" ||
      summaryConsolidationStatus === "completed" ||
      summaryConsolidationStatus === "failed"
    ) {
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const token = await getToken();
        if (!token || !active) return;
        const status = await getBulkConsolidationStatus(token, summaryJobId);
        if (active) {
          setSummaryConsolidation(status);
          if (status.consolidationStatus === "completed" || status.consolidationStatus === "failed") {
            void loadBatchHistory();
          }
        }
      } catch {
        // Ignore transient polling errors.
      }
    };
    const timer = window.setInterval(() => {
      void refresh();
    }, 2_500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [getToken, loadBatchHistory, summaryBatchStatus, summaryConsolidationStatus, summaryJobId]);

  // Keep sessionStorage in sync with bulkJobId.
  useEffect(() => {
    if (bulkJobId !== null) {
      sessionStorage.setItem(SESSION_KEY, String(bulkJobId));
    } else {
      sessionStorage.removeItem(SESSION_KEY);
    }
  }, [bulkJobId]);

  const updateForm = <K extends keyof CertificateIssueInput>(
    key: K,
    value: CertificateIssueInput[K],
  ) => setForm((current) => ({ ...current, [key]: value }));
  const selectedTemplate = templates.find((template) => template.id === form.templateId);
  const dynamicFields = getDynamicTemplateFields(selectedTemplate);
  const missingRequiredTemplateValue = dynamicFields.some(
    (field) => field.required && !form.templateValues?.[field.name]?.trim(),
  );
  const updateTemplateValue = (name: string, value: string) => {
    setForm((current) => ({
      ...current,
      templateValues: { ...current.templateValues, [name]: value },
    }));
  };

  const handleIssue = async () => {
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const email = recipientEmail.trim() || null;
      const certificate = await issueCertificate(token, {
        ...form,
        certificateType: "degree",
        title: selectedTemplate?.templateName ?? form.title,
        course: selectedTemplate?.templateName ?? form.course,
        recipientDetails: {
          email,
          institutionReference: recipientReference.trim() || null,
          contactVerified: Boolean(email && confirmRecipientEmail),
          ...(email && confirmRecipientEmail
            ? {
                contactVerificationEvidence:
                  "Issuer confirmed this recipient email against institution-held records before issuing the credential.",
              }
            : {}),
        },
      });
      setIssued(certificate);
    } catch (issueError) {
      setError(
        issueError instanceof Error
          ? issueError.message
          : "Certificate issuance failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleInvitation = async () => {
    if (!issued || issued.status !== "issued") return;
    setBusy(true);
    setError("");
    setInvitationMessage("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await queueIssuerClaimInvitation(token, issued.certificateId);
      setInvitationMessage("Claim invitation queued. Delivery status is available in the credential record.");
    } catch (invitationError) {
      setError(invitationError instanceof Error ? invitationError.message : "The invitation could not be queued.");
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    if (!issued) return;
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      setIssued(await retryRegistration(token, issued.certificateId));
    } catch (retryError) {
      setError(
        retryError instanceof Error
          ? retryError.message
          : "Registration retry failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (certificate: CertificateRecord) => {
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const blob = await downloadCertificate(token, certificate.certificateId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${certificate.certificateId}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "Certificate download failed.",
      );
    }
  };

  const handleBulkFile = async (file: File | undefined) => {
    setBulkError("");
    setBulkRows([]);
    setSelectedFileMeta(null);
    if (!file) return;
    if (file.size > 1_000_000) {
      setBulkError("Spreadsheet files must be smaller than 1 MB.");
      return;
    }
    try {
      const extension = file.name.split(".").pop()?.toLowerCase();
      if (extension === "csv") {
        setBulkRows(parseBulkRows(parseCsv(await file.text()), selectedTemplate));
        setSelectedFileMeta({ name: file.name, size: file.size });
      } else if (extension === "xlsx") {
        setBulkRows(await parseBulkExcel(file, selectedTemplate));
        setSelectedFileMeta({ name: file.name, size: file.size });
      } else {
        throw new Error("Choose a CSV or Excel workbook (.xlsx) file.");
      }
    } catch (parseError) {
      setBulkError(
        parseError instanceof Error
          ? parseError.message
          : "The spreadsheet could not be read.",
      );
    }
  };

  // Poll until the job reaches a terminal state. No attempt cap — the job
  // runs on the server regardless of session state. Interval grows with
  // back-off (3 s → 6 s → 12 s → capped at 30 s) to avoid hammering the API
  // while still giving live feedback.
  const pollBulkJob = async (
    jobId: number,
    validRows: ValidBulkRow[],
  ): Promise<BulkImportJob | null> => {
    pollingRef.current = true;
    let interval = 3_000;
    try {
      while (pollingRef.current) {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const currentJob = await getBulkImportJob(token, jobId);
        const documentByRow = new Map(
          currentJob.documents.map((d) => [d.rowNumber, d]),
        );
        setBulkRows((current) =>
          current.map((row) => {
            const validIndex = validRows.findIndex((vr) => vr.line === row.line);
            const doc = validIndex >= 0 ? documentByRow.get(validIndex + 1) : undefined;
            if (!doc) return row;
            return {
              ...row,
              resultCertificateId: doc.certificateId ?? undefined,
              resultStatus: doc.status,
              resultError: doc.error ?? undefined,
            };
          }),
        );
        setBulkProgress(currentJob.completedDocuments);
        if (["completed", "completed_with_errors", "failed"].includes(currentJob.status)) {
          return currentJob;
        }
        await new Promise((resolve) => window.setTimeout(resolve, interval));
        // Back-off: double the interval up to 30 s.
        interval = Math.min(interval * 2, 30_000);
      }
    } finally {
      pollingRef.current = false;
    }
    return null;
  };

  const stopPolling = () => { pollingRef.current = false; };

  const finishBulkJob = (
    job: BulkImportJob,
    validRows: ValidBulkRow[],
  ) => {
    setBulkSummary({
      job,
      validRows,
      invalidRows: bulkRows.filter((row) => row.input === null),
    });
    setSummaryConsolidation(job.consolidation ?? null);
    setBulkJobId(null);
    setActiveJobs((jobs) => jobs.filter((activeJob) => activeJob.id !== job.id));
    void loadBatchHistory();
  };

  const handleDownloadConsolidated = async (batch: BatchConsolidationSummary) => {
    setConsolidationBusyId(batch.jobId);
    setConsolidationActionError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const blob = await downloadConsolidatedBatchPdf(token, batch.jobId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = batch.filename ?? `certifyvault-batch-${batch.jobId}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setConsolidationActionError(
        downloadError instanceof Error
          ? downloadError.message
          : "Consolidated PDF download failed.",
      );
    } finally {
      setConsolidationBusyId(null);
    }
  };

  const handleRetryConsolidated = async (jobId: number) => {
    setConsolidationBusyId(jobId);
    setConsolidationActionError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const { consolidation } = await retryBulkConsolidation(token, jobId);
      setBatchHistory((current) =>
        current.map((item) => (item.jobId === jobId ? consolidation : item)),
      );
      if (bulkSummary?.job.id === jobId) {
        setSummaryConsolidation(consolidation);
      }
      void loadBatchHistory();
    } catch (retryError) {
      setConsolidationActionError(
        retryError instanceof Error
          ? retryError.message
          : "Consolidation retry failed.",
      );
    } finally {
      setConsolidationBusyId(null);
    }
  };

  const closeBulkSummary = () => {
    setBulkSummary(null);
    setSummaryConsolidation(null);
    setBulkRows([]);
    setSelectedFileMeta(null);
    setBulkProgress(0);
    setBulkError("");
    setBulkJobId(null);
  };

  const handleBulkIssue = async () => {
    const validRows = bulkRows.filter(
      (row): row is ValidBulkRow =>
        row.input !== null,
    );
    if (!validRows.length) return;
    setBulkBusy(true);
    setBulkProgress(0);
    setBulkError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const job = await createBulkImportJob(
        token,
        crypto.randomUUID(),
        validRows.map(({ input }) => ({
          studentName: input.studentName,
          certificateNumber: input.certificateNumber,
          certificateType: input.certificateType,
          title: input.title,
          course: input.course,
          grade: input.grade,
          issueDate: input.issueDate,
          expiryDate: input.expiryDate,
          recipientEmail: input.recipientEmail ?? null,
          institutionReference: input.institutionReference ?? null,
          templateId: input.templateId ? String(input.templateId) : null,
          templateVersionId: input.templateVersionId ? String(input.templateVersionId) : null,
          templateValuesJson: input.templateValues ? JSON.stringify(input.templateValues) : null,
        })),
      );
      setBulkJobId(job.id);
      const completedJob = await pollBulkJob(job.id, validRows);
      if (completedJob) finishBulkJob(completedJob, validRows);
    } catch (batchError) {
      setBulkError(
        batchError instanceof Error
          ? batchError.message
          : "Bulk issuance could not start.",
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleResumeBulkJob = async (jobId: number) => {
    const validRows = bulkRows.filter((row): row is ValidBulkRow => row.input !== null);
    setBulkBusy(true);
    setBulkError("");
    setBulkJobId(jobId);
    try {
      const completedJob = await pollBulkJob(jobId, validRows);
      if (completedJob) finishBulkJob(completedJob, validRows);
    } catch (pollError) {
      setBulkError(pollError instanceof Error ? pollError.message : "The import job status could not be loaded.");
    } finally {
      setBulkBusy(false);
    }
  };

  const resetSingle = () => {
    setIssued(null);
    setError("");
    setForm(initialForm());
    setRecipientEmail("");
    setRecipientReference("");
    setConfirmRecipientEmail(false);
    setInvitationMessage("");
  };

  const validBulkCount = bulkRows.filter((row) => row.input).length;
  const invalidBulkCount = bulkRows.length - validBulkCount;
  const initialBatchLimit = 5;
  const visibleBatches = showAllBatches
    ? batchHistory
    : batchHistory.slice(0, initialBatchLimit);
  const hasHiddenBatches = batchHistory.length > initialBatchLimit;
  const requiredColumnsText = `studentName, issueDate${!selectedTemplate ? ", title, course" : ""}`;

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
        <PageHeader
          title="Issue Certificate"
          description="Generate a signed, verifiable certificate for a student"
        />
        <div className="flex gap-2 border-b border-slate-100 px-6 pt-2.5">
          {(["single", "bulk"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
                activeTab === tab
                  ? "border-brand text-brand"
                  : "border-transparent text-slate-500 hover:text-navy"
              }`}
            >
              {tab === "single" ? "Single issuance" : "Bulk upload"}
            </button>
          ))}
        </div>
        {activeTab === "single" && (
          <div className="border-b border-slate-100 bg-slate-50/60 px-6 py-3.5">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500" htmlFor="certificate-template">
              Certificate design
            </label>
            <select
              id="certificate-template"
              value={form.templateId ?? ""}
              onChange={(event) => {
                const templateId = event.target.value ? Number(event.target.value) : null;
                const template = templates.find((item) => item.id === templateId);
                setForm((current) => ({
                  ...current,
                  templateId,
                  templateVersionId: template?.version?.id ?? null,
                  templateValues: template ? {} : undefined,
                }));
                setBulkRows([]);
                setSelectedFileMeta(null);
                setBulkError("");
              }}
              className="w-full max-w-xl rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand/40"
            >
              <option value="">Built-in certificate layout</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.templateName}
                </option>
              ))}
            </select>
            {templateLoadError ? (
              <p role="alert" className="mt-1 text-xs text-rose-600">{templateLoadError}</p>
            ) : (
              <p className="mt-1 text-xs text-slate-500">
                {selectedTemplate
                  ? "Dynamic values are taken from this saved template. Static fields are filled in the Designer."
                  : "Choose an active template or use the built-in layout."}
              </p>
            )}
          </div>
        )}

        {activeTab === "single" && (
          <div className="grid gap-8 p-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
            <div className="space-y-4">
              {!selectedTemplate && <div>
                <label className="mb-1.5 block text-sm font-medium text-navy">
                  Certificate title
                </label>
                <input
                  value={form.title}
                  maxLength={255}
                  onChange={(event) => updateForm("title", event.target.value)}
                  placeholder="Bachelor of Technology"
                  className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                  required
                />
              </div>}

              <div>
                <label className="mb-1.5 block text-sm font-medium text-navy">
                  Student name
                </label>
                <input
                  value={form.studentName}
                  maxLength={255}
                  onChange={(event) => updateForm("studentName", event.target.value)}
                  className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                  required
                />
              </div>

              {!issued && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-navy">Recipient email (optional)</label>
                      <input type="email" value={recipientEmail} maxLength={320} onChange={(event) => setRecipientEmail(event.target.value)} className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40" />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-navy">Institution reference (optional)</label>
                      <input value={recipientReference} maxLength={255} onChange={(event) => setRecipientReference(event.target.value)} className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40" />
                    </div>
                  </div>
                  {recipientEmail.trim() && (
                    <label className="flex items-start gap-2 text-xs leading-5 text-slate-600">
                      <input type="checkbox" checked={confirmRecipientEmail} onChange={(event) => setConfirmRecipientEmail(event.target.checked)} className="mt-1 h-4 w-4 accent-brand" />
                      I verified this email address against institution-held records and authorize claim invitations to it.
                    </label>
                  )}
                </>
              )}

              <div>
                <label className="mb-1.5 block text-sm font-medium text-navy">
                  Certificate number (optional)
                </label>
                <input
                  value={form.certificateNumber ?? ""}
                  maxLength={100}
                  onChange={(event) =>
                    updateForm("certificateNumber", event.target.value || null)
                  }
                  className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                />
              </div>

              {!selectedTemplate && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-navy">
                      Degree / course
                    </label>
                    <input
                      value={form.course}
                      maxLength={255}
                      onChange={(event) => updateForm("course", event.target.value)}
                      className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-navy">
                      Grade / CGPA
                    </label>
                    <input
                      value={form.grade ?? ""}
                      maxLength={50}
                      onChange={(event) =>
                        updateForm("grade", event.target.value || null)
                      }
                      className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-navy">
                    Issue date
                  </label>
                  <input
                    type="date"
                    value={form.issueDate}
                    onChange={(event) => updateForm("issueDate", event.target.value)}
                    className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-navy">
                    Expiry date (optional)
                  </label>
                  <input
                    type="date"
                    value={form.expiryDate ?? ""}
                    min={form.issueDate}
                    onChange={(event) =>
                      updateForm("expiryDate", event.target.value || null)
                    }
                    className="w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                  />
                </div>
              </div>

              {dynamicFields.length > 0 && !issued && (
                <>
                  {dynamicFields.map((field) => {
                    const value = form.templateValues?.[field.name] ?? "";
                    const inputType = field.type === "date" ? "date"
                      : field.type === "dateTime" ? "datetime-local"
                      : field.type === "time" ? "time"
                      : "text";
                    return (
                      <label key={field.name} className="mb-1.5 block text-sm font-medium text-navy">
                        {field.name}{field.required ? " *" : ""}
                        {field.type === "image" || field.type === "signature" ? (
                          <input
                            type="file"
                            accept="image/png,image/jpeg"
                            required={field.required}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (!file) {
                                updateTemplateValue(field.name, "");
                                return;
                              }
                              void readImageAsDataUrl(file).then(
                                (dataUrl) => updateTemplateValue(field.name, dataUrl),
                                (cause: unknown) => setError(cause instanceof Error ? cause.message : "The image could not be read."),
                              );
                            }}
                            className="mt-1 block w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                          />
                        ) : field.type === "multiVariableText" || field.type === "table" || field.type === "list" ? (
                          <textarea
                            value={value}
                            required={field.required}
                            onChange={(event) => updateTemplateValue(field.name, event.target.value)}
                            rows={3}
                            className="mt-1 w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                          />
                        ) : (
                          <input
                            type={inputType}
                            value={value}
                            required={field.required}
                            onChange={(event) => updateTemplateValue(field.name, event.target.value)}
                            className="mt-1 w-full rounded-lg bg-brand-light px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/40"
                          />
                        )}
                      </label>
                    );
                  })}
                </>
              )}

              {error && (
                <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                  {error}
                </p>
              )}

              {!issued ? (
                <button
                  type="button"
                  onClick={() => void handleIssue()}
                  disabled={
                    busy ||
                    !form.studentName.trim() ||
                    (!selectedTemplate && (!form.title.trim() || !form.course.trim())) ||
                    !form.issueDate ||
                    missingRequiredTemplateValue ||
                    (selectedTemplate && !form.templateVersionId)
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                  {busy ? "Generating and registering…" : "Review & issue"}
                </button>
              ) : (
                <div className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-start gap-3">
                    {issued.status === "issued" ? (
                      <CheckCircle2 className="mt-0.5 text-emerald-500" size={20} />
                    ) : (
                      <AlertTriangle className="mt-0.5 text-amber-500" size={20} />
                    )}
                    <div className="min-w-0">
                      <p className="break-all font-semibold text-navy">
                        {issued.certificateId}
                      </p>
                      <StatusMessage certificate={issued} />
                      {issued.blockchainTxHash && (
                        <p className="mt-2 break-all text-xs text-slate-500">
                          Transaction: {issued.blockchainTxHash}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {issued.status === "issued" && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDownload(issued)}
                          className="flex items-center gap-2 rounded-lg bg-brand-light px-3 py-2 text-sm font-medium text-brand"
                        >
                          <Download size={15} /> Download PDF
                        </button>
                        {recipientEmail.trim() && confirmRecipientEmail && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleInvitation()}
                            className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 disabled:opacity-50"
                          >
                            {busy ? "Queueing…" : "Send claim invitation"}
                          </button>
                        )}
                      </>
                    )}
                    {(issued.status === "registration_failed" ||
                      issued.status === "pending_registration") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRetry()}
                        className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 disabled:opacity-50"
                      >
                        {busy ? "Checking…" : "Check / retry registration"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={resetSingle}
                      className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
                    >
                      Issue another
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate("/issuerdashboard/certificates")}
                      className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
                    >
                      <ArrowLeft size={14} /> Certificates
                    </button>
                  </div>
                  {invitationMessage && <p className="mt-3 text-sm text-emerald-700">{invitationMessage}</p>}
                </div>
              )}
            </div>

            <div className="self-start rounded-2xl border-2 border-brand/20 bg-brand-light p-8 text-center">
              <ShieldCheck className="mx-auto mb-3 text-brand" size={34} />
              <p className="text-xs uppercase tracking-widest text-slate-500">
                {selectedTemplate?.templateName ?? "Built-in certificate"}
              </p>
              <h2 className="mt-2 break-words text-2xl font-bold text-navy">
                {form.title || "Certificate title"}
              </h2>
              <p className="mt-4 text-sm text-slate-500">This is to certify that</p>
              <p className="mt-1 break-words text-xl font-semibold text-brand">
                {form.studentName || "Student name"}
              </p>
              <p className="mt-3 text-sm text-slate-500">has completed</p>
              <p className="break-words font-medium text-navy">
                {form.course || "Degree / course"}
              </p>
              {form.grade && (
                <p className="mt-1 text-sm text-slate-500">
                  Grade / CGPA: {form.grade}
                </p>
              )}
              <p className="mt-6 border-t border-brand/20 pt-4 text-xs text-slate-500">
                Issue date: {form.issueDate || "—"}
              </p>
            </div>
          </div>
        )}

        {activeTab === "bulk" && (
            <div className="p-5">
              {/* Active jobs banner — compact bar when server has in-progress jobs */}
              {activeJobs.length > 0 && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-amber-800">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Loader2 size={13} className="animate-spin" />
                      Active on server:
                    </span>
                    {activeJobs.map((job) => (
                      <span key={job.id} className="inline-flex items-center gap-2">
                        <span>
                          Batch #{job.id} ({job.completedDocuments}/{job.totalDocuments})
                        </span>
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void handleResumeBulkJob(job.id)}
                          className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-200 disabled:opacity-50 transition-colors"
                        >
                          Track
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(340px,0.92fr)] lg:items-start">
                {/* Left Column: Certificate Upload */}
                <section
                  aria-labelledby="bulk-upload-heading"
                  className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5">
                    <div className="min-w-0">
                      <h2 id="bulk-upload-heading" className="text-sm font-semibold text-navy">
                        Upload certificate batch
                      </h2>
                      <p className="text-xs text-slate-500">
                        CSV or Excel (.xlsx), up to {maxBulkDocuments} records. Queued durably in the background.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const headers = [
                          "studentName", "certificateNumber",
                          ...(!selectedTemplate ? ["title", "course", "grade"] : []),
                          "issueDate", "expiryDate", "recipientEmail", "institutionReference",
                          ...dynamicFields.map((field) => field.name),
                        ];
                        const example = [
                          "Example Student", "INST-2026-001",
                          ...(!selectedTemplate ? ["Bachelor of Science", "Computer Science", "8.5"] : []),
                          "2026-06-01", "", "", "",
                          ...dynamicFields.map(() => ""),
                        ];
                        const csvCell = (value: string) => /[",\r\n]/.test(value)
                          ? `"${value.replace(/"/g, '""')}"`
                          : value;
                        const csv = [headers, example].map((row) => row.map(csvCell).join(",")).join("\r\n");
                        const link = document.createElement("a");
                        link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
                        link.download = "certifyvault-certificates.csv";
                        link.click();
                        URL.revokeObjectURL(link.href);
                      }}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand/20 bg-brand-light px-2.5 py-1.5 text-xs font-semibold text-brand transition-colors hover:bg-brand/10"
                    >
                      <Download size={13} />
                      CSV template
                    </button>
                  </div>

                  <div className="space-y-4 p-4">
                    {/* Compact Certificate Design Selector */}
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-navy" htmlFor="certificate-template">
                          Certificate design
                        </label>
                        <span className="truncate text-[11px] text-slate-400">
                          {selectedTemplate ? "Saved template" : "Built-in layout"}
                        </span>
                      </div>
                      <select
                        id="certificate-template"
                        value={form.templateId ?? ""}
                        onChange={(event) => {
                          const templateId = event.target.value ? Number(event.target.value) : null;
                          const template = templates.find((item) => item.id === templateId);
                          setForm((current) => ({
                            ...current,
                            templateId,
                            templateVersionId: template?.version?.id ?? null,
                            templateValues: template ? {} : undefined,
                          }));
                          setBulkRows([]);
                          setSelectedFileMeta(null);
                          setBulkError("");
                        }}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm text-navy outline-none transition focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/20"
                      >
                        <option value="">Built-in certificate layout</option>
                        {templates.map((template) => (
                          <option key={template.id} value={template.id}>
                            {template.templateName}
                          </option>
                        ))}
                      </select>
                      {templateLoadError ? (
                        <p role="alert" className="mt-1 text-xs text-rose-600">{templateLoadError}</p>
                      ) : (
                        <p className="mt-1 text-[11px] text-slate-500">
                          {selectedTemplate
                            ? "Dynamic values come from the spreadsheet; static fields use the Designer."
                            : "Choose an active template or continue with the built-in layout."}
                        </p>
                      )}
                    </div>

                    {/* Compact Drag-and-Drop Zone */}
                    <label
                      onDragOver={(event) => {
                        event.preventDefault();
                        if (!bulkBusy) setIsDraggingFile(true);
                      }}
                      onDragLeave={(event) => {
                        event.preventDefault();
                        setIsDraggingFile(false);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        setIsDraggingFile(false);
                        if (bulkBusy) return;
                        void handleBulkFile(event.dataTransfer.files?.[0]);
                      }}
                      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
                        bulkBusy
                          ? "cursor-not-allowed border-slate-200 bg-slate-50/60 opacity-70"
                          : isDraggingFile
                            ? "border-brand bg-brand-light/70"
                            : "border-slate-200 bg-slate-50/40 hover:border-brand/40 hover:bg-brand-light/30"
                      }`}
                    >
                      <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-brand-light text-brand">
                        <UploadCloud size={20} />
                      </div>
                      <span className="text-sm font-semibold text-navy">
                        Drop your CSV or Excel file here, or <span className="text-brand underline underline-offset-2">browse</span>
                      </span>
                      <span className="mt-1 text-xs text-slate-500">
                        Required: <span className="font-medium text-slate-600">{requiredColumnsText}</span>
                        {dynamicFields.length > 0 && (
                          <span className="block mt-0.5 text-[11px] text-slate-400">
                            Template fields: {dynamicFields.map((field) => field.name).join(", ")}
                          </span>
                        )}
                      </span>
                      <span className="mt-1 text-[11px] text-slate-400">
                        Supports .csv and .xlsx · max 1 MB · max {maxBulkDocuments} rows
                      </span>
                      <input
                        type="file"
                        accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                        className="hidden"
                        disabled={bulkBusy}
                        onChange={(event) => {
                          void handleBulkFile(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />
                    </label>

                    {/* Selected File Info */}
                    {selectedFileMeta && (
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <FileSpreadsheet size={16} className="shrink-0 text-brand" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-navy">
                              {selectedFileMeta.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatFileSize(selectedFileMeta.size)} · {bulkRows.length} row{bulkRows.length === 1 ? "" : "s"} parsed
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            stopPolling();
                            setBulkRows([]);
                            setSelectedFileMeta(null);
                            setBulkProgress(0);
                            setBulkError("");
                            setBulkJobId(null);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-navy"
                        >
                          <X size={13} /> Clear
                        </button>
                      </div>
                    )}

                    {bulkError && (
                      <p role="alert" className="rounded-lg border border-rose-200/70 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
                        {bulkError}
                      </p>
                    )}

                    {/* Parsed Batch Preview & Controls */}
                    {bulkRows.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-light/70 px-3 py-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-navy">
                              {bulkRows.length} total
                            </span>
                            <span className="rounded-full bg-emerald-100/80 px-2 py-0.5 font-medium text-emerald-700">
                              {validBulkCount} valid
                            </span>
                            {invalidBulkCount > 0 && (
                              <span className="rounded-full bg-rose-100/80 px-2 py-0.5 font-medium text-rose-700">
                                {invalidBulkCount} invalid
                              </span>
                            )}
                          </div>
                          {!selectedFileMeta && (
                            <button
                              type="button"
                              onClick={() => {
                                stopPolling();
                                setBulkRows([]);
                                setSelectedFileMeta(null);
                                setBulkProgress(0);
                                setBulkError("");
                                setBulkJobId(null);
                              }}
                              className="inline-flex items-center gap-1 text-slate-500 hover:text-navy"
                            >
                              <X size={13} /> Clear batch
                            </button>
                          )}
                        </div>

                        <div className="max-h-56 overflow-auto rounded-lg border border-slate-200">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              <tr>
                                <th className="w-12 px-3 py-2">Row</th>
                                <th className="px-3 py-2">Student</th>
                                <th className="px-3 py-2">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {bulkRows.map((row) => (
                                <tr key={row.line} className="hover:bg-slate-50/60">
                                  <td className="px-3 py-1.5 tabular-nums text-slate-400">{row.line}</td>
                                  <td className="max-w-[160px] truncate px-3 py-1.5 font-medium text-navy">
                                    {row.input?.studentName ?? "—"}
                                  </td>
                                  <td
                                    className={`px-3 py-1.5 ${
                                      row.error || row.resultError
                                        ? "text-rose-600"
                                        : row.resultStatus === "issued"
                                          ? "text-emerald-600"
                                          : "text-slate-500"
                                    }`}
                                  >
                                    {row.error ??
                                      row.resultError ??
                                      (row.resultCertificateId
                                        ? `${row.resultStatus ?? "issued"}: ${row.resultCertificateId}`
                                        : row.resultStatus) ??
                                      (bulkBusy ? "Waiting…" : "Ready")}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {bulkBusy ? (
                            <p className="text-xs text-slate-500">
                              Processed <span className="font-semibold text-navy">{bulkProgress}/{validBulkCount}</span> · safe to leave page
                            </p>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              PDF merges automatically once complete.
                            </span>
                          )}
                          <div className="ml-auto flex flex-wrap items-center gap-2">
                            {bulkBusy && (
                              <button
                                type="button"
                                onClick={stopPolling}
                                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                              >
                                Stop tracking
                              </button>
                            )}
                            {bulkJobId !== null && !bulkBusy && (
                              <button
                                type="button"
                                onClick={() => void handleResumeBulkJob(bulkJobId)}
                                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-navy hover:bg-slate-50"
                              >
                                Refresh #{bulkJobId}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={bulkBusy || validBulkCount === 0 || bulkJobId !== null}
                              onClick={() => void handleBulkIssue()}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {bulkBusy && <Loader2 size={14} className="animate-spin" />}
                              {bulkBusy ? `Processing ${bulkProgress}/${validBulkCount}…` : "Queue valid rows"}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Standalone Clear Batch when file failed or tracking a job without parsed rows */}
                    {bulkRows.length === 0 && (bulkJobId !== null || bulkError) && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            stopPolling();
                            setBulkRows([]);
                            setSelectedFileMeta(null);
                            setBulkProgress(0);
                            setBulkError("");
                            setBulkJobId(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-navy"
                        >
                          <X size={13} /> Clear batch
                        </button>
                      </div>
                    )}
                  </div>
                </section>

                {/* Right Column: Recent Bulk Batches */}
                <section
                  aria-labelledby="recent-batches-heading"
                  className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 id="recent-batches-heading" className="text-sm font-semibold text-navy">
                          Recent bulk batches
                        </h2>
                        {batchHistory.length > 0 && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                            {batchHistory.length}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        Consolidated PDFs are ready to download once batches finish.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadBatchHistory()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-navy"
                    >
                      <RefreshCw size={12} /> Refresh
                    </button>
                  </div>

                  {consolidationActionError && (
                    <p role="alert" className="mx-4 mt-3 rounded-lg border border-rose-200/70 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {consolidationActionError}
                    </p>
                  )}

                  {batchHistory.length === 0 ? (
                    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                      <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                        <FileText size={18} />
                      </div>
                      <p className="text-sm font-medium text-navy">No batches yet</p>
                      <p className="mt-1 max-w-xs text-xs text-slate-500">
                        Upload a CSV or Excel file on the left to generate certificates and create a consolidated PDF.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div
                        className={`divide-y divide-slate-100 ${
                          showAllBatches ? "max-h-[460px] overflow-y-auto" : ""
                        }`}
                      >
                        {visibleBatches.map((batch) => {
                          const isBusy = consolidationBusyId === batch.jobId;
                          const isGenerating =
                            batch.batchStatus === "queued" ||
                            batch.batchStatus === "processing";
                          const isConsolidating =
                            batch.batchStatus === "completed" &&
                            (batch.consolidationStatus === "pending" ||
                              batch.consolidationStatus === "processing");
                          const isCompleted = batch.consolidationStatus === "completed";
                          const isFailed = batch.consolidationStatus === "failed";
                          const errorExpanded = expandedErrorIds.has(batch.jobId);

                          const statusBadgeClass = isCompleted
                            ? "border-emerald-200/70 bg-emerald-50 text-emerald-700"
                            : isFailed
                              ? "border-rose-200/70 bg-rose-50 text-rose-700"
                              : "border-blue-200/70 bg-blue-50 text-blue-700";

                          const statusLabel = isGenerating
                            ? "Generating"
                            : isCompleted
                              ? "PDF Completed"
                              : isFailed
                                ? "PDF Failed"
                                : batch.consolidationStatus === "processing"
                                  ? "Processing"
                                  : "Pending";

                          return (
                            <div
                              key={batch.jobId}
                              className="px-4 py-3 transition-colors hover:bg-slate-50/60"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <span className="text-xs font-semibold tabular-nums text-navy">
                                      Batch #{batch.jobId}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClass}`}
                                    >
                                      {(isGenerating || isConsolidating) && (
                                        <Loader2 size={10} className="animate-spin" />
                                      )}
                                      {statusLabel}
                                    </span>
                                    <span className="text-[11px] text-slate-400">
                                      {formatBatchDate(batch.createdAt)}
                                    </span>
                                  </div>

                                  <p className="truncate text-[11px] text-slate-500">
                                    <span className="font-medium text-slate-600 tabular-nums">
                                      {batch.completedDocuments}/{batch.totalDocuments}
                                    </span>{" "}
                                    cert{batch.totalDocuments === 1 ? "" : "s"}
                                    {batch.failedDocuments > 0 && (
                                      <span className="text-rose-600">
                                        {" "}· {batch.failedDocuments} failed
                                      </span>
                                    )}
                                    {batch.pageCount
                                      ? ` · ${batch.pageCount} pg${batch.pageCount === 1 ? "" : "s"}`
                                      : ""}
                                    {batch.filename ? ` · ${batch.filename}` : ""}
                                  </p>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                  {batch.canDownload && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      title={`Download ${batch.filename ?? `certifyvault-batch-${batch.jobId}.pdf`}`}
                                      onClick={() => void handleDownloadConsolidated(batch)}
                                      className="inline-flex items-center gap-1 rounded-lg bg-brand px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-brand/90 disabled:opacity-50"
                                    >
                                      {isBusy ? (
                                        <Loader2 size={12} className="animate-spin" />
                                      ) : (
                                        <Download size={12} />
                                      )}
                                      <span>Download PDF</span>
                                    </button>
                                  )}
                                  {batch.canRetry && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleRetryConsolidated(batch.jobId)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-50"
                                    >
                                      {isBusy ? (
                                        <Loader2 size={12} className="animate-spin" />
                                      ) : (
                                        <RefreshCw size={12} />
                                      )}
                                      <span>Retry</span>
                                    </button>
                                  )}
                                  {isFailed && batch.error && (
                                    <button
                                      type="button"
                                      aria-expanded={errorExpanded}
                                      title={batch.error}
                                      onClick={() => toggleBatchError(batch.jobId)}
                                      className="inline-flex items-center gap-0.5 rounded-lg border border-rose-200/80 bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-700 transition-colors hover:bg-rose-100"
                                    >
                                      <span>Error</span>
                                      {errorExpanded ? (
                                        <ChevronUp size={12} />
                                      ) : (
                                        <ChevronDown size={12} />
                                      )}
                                    </button>
                                  )}
                                </div>
                              </div>

                              {isFailed && batch.error && errorExpanded && (
                                <p className="mt-2 rounded-lg border border-rose-200/60 bg-rose-50/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-rose-700">
                                  {batch.error}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {hasHiddenBatches && (
                        <div className="border-t border-slate-100 px-4 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setShowAllBatches((current) => !current)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                          >
                            {showAllBatches ? (
                              <>
                                Show less <ChevronUp size={13} />
                              </>
                            ) : (
                              <>
                                View all ({batchHistory.length}) <ChevronDown size={13} />
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </section>
              </div>
            </div>
        )}
      </div>

      {bulkSummary && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#000F3E]/50 p-4 backdrop-blur-sm"
          onClick={closeBulkSummary}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-completion-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="border-b border-slate-100 px-6 py-5">
              <div className="flex items-start gap-3">
                {bulkSummary.job.failedDocuments === 0 &&
                bulkSummary.job.status === "completed" ? (
                  <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={22} />
                ) : (
                  <AlertTriangle className="mt-0.5 shrink-0 text-amber-600" size={22} />
                )}
                <div>
                  <h2 id="bulk-completion-title" className="text-lg font-bold text-navy">
                    {bulkSummary.job.failedDocuments === 0 &&
                    bulkSummary.job.status === "completed"
                      ? "Bulk upload complete"
                      : "Bulk upload finished with issues"}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Review the result for every row submitted in this batch.
                  </p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-emerald-50 px-4 py-3">
                  <p className="text-xs font-medium text-emerald-700">Created</p>
                  <p className="mt-1 text-xl font-bold text-emerald-800">
                    {bulkSummary.job.documents.filter((document) => document.status === "issued").length}
                  </p>
                </div>
                <div className="rounded-xl bg-rose-50 px-4 py-3">
                  <p className="text-xs font-medium text-rose-700">Failed</p>
                  <p className="mt-1 text-xl font-bold text-rose-800">
                    {bulkSummary.job.failedDocuments}
                  </p>
                </div>
                {bulkSummary.invalidRows.length > 0 && (
                  <div className="rounded-xl bg-slate-100 px-4 py-3">
                    <p className="text-xs font-medium text-slate-600">Not submitted</p>
                    <p className="mt-1 text-xl font-bold text-slate-700">
                      {bulkSummary.invalidRows.length}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="max-h-[52vh] space-y-2 overflow-y-auto px-6 py-4">
              {bulkSummary.job.documents.map((document) => {
                const row = bulkSummary.validRows[document.rowNumber - 1];
                const succeeded = document.status === "issued";
                return (
                  <div
                    key={document.id}
                    className="flex items-start justify-between gap-4 rounded-xl border border-slate-100 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-navy">
                        {row?.input.studentName ?? `Certificate row ${document.rowNumber}`}
                      </p>
                      <p className="mt-1 break-all text-xs text-slate-500">
                        {document.certificateId
                          ? `Certificate ID: ${document.certificateId}`
                          : document.error ?? "No certificate was created."}
                      </p>
                      {row && (
                        <p className="mt-1 text-xs text-slate-400">
                          Spreadsheet row {row.line}
                        </p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${
                        succeeded
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {succeeded ? "Created" : "Failed"}
                    </span>
                  </div>
                );
              })}

              {bulkSummary.invalidRows.length > 0 && (
                <div className="pt-3">
                  <h3 className="mb-2 text-sm font-semibold text-slate-600">
                    Rows not submitted
                  </h3>
                  {bulkSummary.invalidRows.map((row) => (
                    <div
                      key={row.line}
                      className="mb-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3"
                    >
                      <p className="text-sm font-semibold text-navy">
                        Row {row.line}: {row.input?.studentName || "Unnamed student"}
                      </p>
                      <p className="mt-1 text-xs text-rose-600">{row.error}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 px-6 py-4">
              {bulkSummary.job.status === "completed" && summaryConsolidation && (
                <div className="mb-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-semibold text-navy">
                      {(summaryConsolidation.consolidationStatus === "pending" ||
                        summaryConsolidation.consolidationStatus === "processing") && (
                        <Loader2 size={15} className="animate-spin text-brand" />
                      )}
                      {summaryConsolidation.consolidationStatus === "completed"
                        ? "Consolidated PDF ready"
                        : summaryConsolidation.consolidationStatus === "failed"
                          ? "PDF consolidation failed"
                          : "Consolidating certificates into a single PDF…"}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {summaryConsolidation.consolidationStatus === "completed"
                        ? `${summaryConsolidation.filename ?? `certifyvault-batch-${summaryConsolidation.jobId}.pdf`} · ${summaryConsolidation.pageCount ?? bulkSummary.job.totalDocuments} page${(summaryConsolidation.pageCount ?? bulkSummary.job.totalDocuments) === 1 ? "" : "s"}`
                        : summaryConsolidation.consolidationStatus === "failed"
                          ? summaryConsolidation.error ?? "Unable to merge the generated PDFs."
                          : "Each certificate will occupy its own page."}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {summaryConsolidation.canDownload && (
                      <button
                        type="button"
                        disabled={consolidationBusyId === summaryConsolidation.jobId}
                        onClick={() => void handleDownloadConsolidated(summaryConsolidation)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand/90 disabled:opacity-50"
                      >
                        {consolidationBusyId === summaryConsolidation.jobId ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Download size={13} />
                        )}
                        Download Consolidated PDF
                      </button>
                    )}
                    {summaryConsolidation.canRetry && (
                      <button
                        type="button"
                        disabled={consolidationBusyId === summaryConsolidation.jobId}
                        onClick={() => void handleRetryConsolidated(summaryConsolidation.jobId)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <RefreshCw size={13} />
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              )}
              {consolidationActionError && (
                <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {consolidationActionError}
                </p>
              )}
              <p className="mb-4 text-xs leading-5 text-slate-500">
                Created certificates may still be awaiting blockchain registration. You can check their latest lifecycle status from the Certificates page.
              </p>
              <button
                type="button"
                onClick={closeBulkSummary}
                className="w-full rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand/90"
              >
                Return to bulk upload
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
