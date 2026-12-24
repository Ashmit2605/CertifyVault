import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Eye,
  FileCheck2,
  FileSearch,
  FileWarning,
  Image as ImageIcon,
  Link2,
  Loader2,
  QrCode,
  RotateCcw,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import {
  fetchOriginalCertificatePdfBlob,
  verifyByReferenceApi,
  verifyDocumentUploadApi,
  type DocumentVerificationReport,
  type DocumentVerificationState,
  type FieldMatchStatus,
  type ReferenceVerificationReport,
} from "../../utils/documentVerificationApi";
import SendReportCard from "./SendReportCard";

type VerifyMode = "reference" | "upload";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg"];

function fieldLabel(key: string): string {
  return key
    .replaceAll("_", " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function matchBadgeClasses(status: FieldMatchStatus): string {
  switch (status) {
    case "MATCH":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "MISMATCH":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "INCONCLUSIVE":
      return "bg-amber-50 text-amber-800 border-amber-200";
    default:
      return "bg-slate-50 text-slate-600 border-slate-200";
  }
}

function cryptoBadgeClasses(status: string): string {
  if (status === "VALID" || status === "CONFIRMED" || status === "MATCH" || status === "ACTIVE") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (status === "INVALID" || status === "REVOKED" || status === "MISMATCH" || status === "INACTIVE") {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  if (status === "UNCONFIRMED" || status === "UNAVAILABLE" || status === "ERROR") {
    return "bg-amber-50 text-amber-800 border-amber-200";
  }
  return "bg-slate-50 text-slate-600 border-slate-200";
}

function reportBannerMeta(status: DocumentVerificationState) {
  switch (status) {
    case "VERIFIED_MATCH":
      return {
        label: "Verified Match",
        classes: "border-emerald-200 bg-emerald-50 text-emerald-900",
        Icon: ShieldCheck,
      };
    case "MISMATCH":
      return {
        label: "Mismatch Detected",
        classes: "border-rose-200 bg-rose-50 text-rose-900",
        Icon: ShieldAlert,
      };
    case "MANUAL_REVIEW":
      return {
        label: "Manual Review Required",
        classes: "border-amber-200 bg-amber-50 text-amber-900",
        Icon: AlertTriangle,
      };
    case "ORIGINAL_NOT_FOUND":
      return {
        label: "Original Certificate Not Found",
        classes: "border-amber-200 bg-amber-50 text-amber-900",
        Icon: FileSearch,
      };
    case "ORIGINAL_FILE_UNAVAILABLE":
      return {
        label: "Original File Unavailable",
        classes: "border-amber-200 bg-amber-50 text-amber-900",
        Icon: FileWarning,
      };
    case "PROCESSING_FAILED":
      return {
        label: "Processing Failed",
        classes: "border-rose-200 bg-rose-50 text-rose-900",
        Icon: XCircle,
      };
  }
}

function OriginalPdfViewer({
  certificateId,
  autoLoad = true,
}: {
  certificateId: string;
  autoLoad?: boolean;
}) {
  const { getToken } = useAuth();
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const currentUrlRef = useRef<string | null>(null);

  const cleanupUrl = () => {
    if (currentUrlRef.current) {
      URL.revokeObjectURL(currentUrlRef.current);
      currentUrlRef.current = null;
    }
  };

  const loadPdf = async () => {
    setLoading(true);
    setError("");
    cleanupUrl();
    setPdfUrl(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      const blob = await fetchOriginalCertificatePdfBlob(token, certificateId);
      const url = URL.createObjectURL(blob);
      currentUrlRef.current = url;
      setPdfUrl(url);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load original certificate PDF.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoLoad) {
      void loadPdf();
    }
    return () => {
      cleanupUrl();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [certificateId, autoLoad]);

  return (
    <div className="rounded-2xl border border-[#E2E6F0] bg-[#F7F8FC] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Eye size={17} className="text-brand" />
          <h3 className="text-sm font-bold text-navy">
            Original stored certificate ({certificateId})
          </h3>
        </div>
        <div className="flex items-center gap-2">
          {pdfUrl ? (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE3F0] bg-white px-3 py-1.5 text-xs font-semibold text-navy hover:bg-[#F0F2F8]"
            >
              <ExternalLink size={13} />
              Open in new tab
            </a>
          ) : (
            <button
              type="button"
              onClick={() => void loadPdf()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {loading ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <FileCheck2 size={13} />
              )}
              {loading ? "Loading PDF…" : "Load original PDF"}
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white text-sm text-[#6B7BA6]">
          <Loader2 size={18} className="mr-2 animate-spin text-brand" />
          Retrieving original certificate from trusted storage…
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {error}
        </p>
      )}

      {pdfUrl && !loading && (
        <iframe
          src={pdfUrl}
          title={`Original certificate ${certificateId}`}
          className="h-[520px] w-full rounded-xl border border-[#DCE3F0] bg-white"
        />
      )}
    </div>
  );
}

function ReferenceResultView({
  report,
  onReset,
}: {
  report: ReferenceVerificationReport;
  onReset: () => void;
}) {
  const isRevokedOrBad = [
    "revoked",
    "expired",
    "integrity_mismatch",
    "qr_invalid",
    "not_found",
  ].includes(report.status);

  const bannerClasses = report.valid
    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
    : isRevokedOrBad
      ? "border-rose-200 bg-rose-50 text-rose-900"
      : "border-amber-200 bg-amber-50 text-amber-900";
  const BannerIcon = report.valid
    ? ShieldCheck
    : isRevokedOrBad
      ? ShieldAlert
      : Clock3;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
            Direct reference check (No OCR)
          </p>
          <h2 className="mt-1 text-xl font-extrabold text-navy">
            {report.found ? "Certificate record found" : "Certificate not found"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-2 rounded-xl border border-[#DCE3F0] bg-white px-4 py-2 text-sm font-semibold text-navy hover:bg-[#F5F8FF]"
        >
          <RotateCcw size={15} />
          Verify another
        </button>
      </div>

      <div className={`rounded-2xl border p-5 ${bannerClasses}`}>
        <div className="flex items-start gap-3">
          <BannerIcon size={22} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-bold">
              {report.valid
                ? "Certificate exists and passed integrity checks"
                : report.found
                  ? `Status: ${report.status.replaceAll("_", " ")}`
                  : "No matching certificate exists in CertifyVault"}
            </p>
            <p className="mt-1 text-xs opacity-85">
              OCR was skipped for this direct lookup. Review the cryptographic
              checks and the original stored certificate below.
            </p>
          </div>
        </div>
      </div>

      {report.certificate && (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 sm:p-6 space-y-5">
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Certificate ID", report.certificate.certificateId],
              ["Certificate Number", report.certificate.certificateNumber ?? "—"],
              ["Student Name", report.certificate.studentName],
              ["Institution", report.certificate.institutionName ?? "—"],
              ["Title", report.certificate.title],
              ["Course", report.certificate.course],
              ["Grade / Score", report.certificate.grade ?? "—"],
              ["Issue Date", report.certificate.issueDate ?? "—"],
              ["Lifecycle Status", report.certificate.lifecycleStatus.replaceAll("_", " ")],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-[#F7F8FC] p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#8993B4]">
                  {label}
                </dt>
                <dd className="mt-1 break-all text-sm font-semibold text-navy">
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          {report.cryptographicChecks && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#E8ECF4] p-3.5">
                <p className="text-xs font-semibold text-[#6B7BA6]">W3C VC Signature</p>
                <span
                  className={`mt-2 inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${cryptoBadgeClasses(
                    report.cryptographicChecks.vcSignature.status,
                  )}`}
                >
                  {report.cryptographicChecks.vcSignature.status}
                </span>
                <p className="mt-1.5 text-xs text-[#6B7BA6]">
                  {report.cryptographicChecks.vcSignature.detail}
                </p>
              </div>
              <div className="rounded-xl border border-[#E8ECF4] p-3.5">
                <p className="text-xs font-semibold text-[#6B7BA6]">Blockchain Proof</p>
                <span
                  className={`mt-2 inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${cryptoBadgeClasses(
                    report.cryptographicChecks.blockchain.status,
                  )}`}
                >
                  {report.cryptographicChecks.blockchain.status}
                </span>
                <p className="mt-1.5 break-all text-xs text-[#6B7BA6]">
                  {report.cryptographicChecks.blockchain.network ?? "—"}
                </p>
              </div>
              <div className="rounded-xl border border-[#E8ECF4] p-3.5">
                <p className="text-xs font-semibold text-[#6B7BA6]">Stored PDF SHA-256</p>
                <span
                  className={`mt-2 inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${cryptoBadgeClasses(
                    report.cryptographicChecks.storedPdfHash.integrityStatus,
                  )}`}
                >
                  {report.cryptographicChecks.storedPdfHash.integrityStatus}
                </span>
                <p className="mt-1.5 break-all font-mono text-[10px] text-[#6B7BA6]">
                  {report.cryptographicChecks.storedPdfHash.expectedHash ?? "—"}
                </p>
              </div>
            </div>
          )}

          {report.warnings.length > 0 && (
            <ul className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              {report.warnings.map((w) => (
                <li key={w}>• {w}</li>
              ))}
            </ul>
          )}

          <OriginalPdfViewer
            certificateId={report.certificate.certificateId}
            autoLoad={report.certificate.hasOriginalPdf}
          />
        </div>
      )}

      <SendReportCard
        verificationMode={report.qrTokenValid !== null ? "qr_signed" : "reference_lookup"}
        certificateId={report.certificate?.certificateId ?? report.certificateId}
        status={report.status}
        overallOutcome={
          report.valid
            ? "VERIFIED_AUTHENTIC"
            : ["revoked", "integrity_mismatch", "qr_invalid"].includes(report.status)
              ? "VERIFIED_TAMPERED"
              : report.found
                ? "SUSPICIOUS"
                : "UNVERIFIED"
        }
        authenticityScore={
          report.valid ? 100 : ["revoked", "integrity_mismatch", "qr_invalid"].includes(report.status) ? 15 : null
        }
        riskScore={
          report.valid ? 0 : ["revoked", "integrity_mismatch", "qr_invalid"].includes(report.status) ? 85 : null
        }
        studentName={report.certificate?.studentName ?? null}
        certificateTitle={report.certificate?.title ?? null}
        institutionName={report.certificate?.institutionName ?? null}
        reportJson={report as unknown as Record<string, unknown>}
      />
    </div>
  );
}

function DocumentReportView({
  report,
  uploadedFile,
  onReset,
  onInspectCertificate,
}: {
  report: DocumentVerificationReport;
  uploadedFile: File | null;
  onReset: () => void;
  onInspectCertificate: (certificateId: string) => void;
}) {
  const banner = reportBannerMeta(report.status);
  const BannerIcon = banner.Icon;
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string | null>(null);
  const [forensicTab, setForensicTab] = useState<"original" | "uploaded" | "ssim" | "ela">("original");

  useEffect(() => {
    if (!uploadedFile) return;
    const url = URL.createObjectURL(uploadedFile);
    setUploadedPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [uploadedFile]);

  const fieldEntries = report.comparison
    ? Object.entries(report.comparison.field_results).filter(
        ([, val]) => val.status !== "NOT_AVAILABLE",
      )
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
            OCR &amp; Document Comparison Report
          </p>
          <h2 className="mt-1 text-xl font-extrabold text-navy">
            {banner.label}
          </h2>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-2 rounded-xl border border-[#DCE3F0] bg-white px-4 py-2 text-sm font-semibold text-navy hover:bg-[#F5F8FF]"
        >
          <RotateCcw size={15} />
          Verify another
        </button>
      </div>

      <div className={`rounded-2xl border p-5 ${banner.classes}`}>
        <div className="flex items-start gap-3">
          <BannerIcon size={22} className="mt-0.5 shrink-0" />
          <div className="space-y-1">
            <p className="font-bold">{banner.label}</p>
            {report.reasons.map((reason) => (
              <p key={reason} className="text-sm opacity-90">
                {reason}
              </p>
            ))}
            {report.matchedBy.length > 0 && (
              <p className="pt-1 text-xs font-semibold opacity-80">
                Matched institutional record by: {report.matchedBy.join(", ")}
              </p>
            )}
          </div>
        </div>
      </div>

      {report.authenticityAssessment && (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 sm:p-6 space-y-5">
          {(() => {
            const a = report.authenticityAssessment!;
            const styles =
              a.verdict === "AUTHENTIC"
                ? {
                    pill: "bg-emerald-50 text-emerald-700 border-emerald-200",
                    bar: "bg-emerald-500",
                    ring: "text-emerald-700",
                  }
                : a.verdict === "LOW_RISK"
                  ? {
                      pill: "bg-sky-50 text-sky-700 border-sky-200",
                      bar: "bg-sky-500",
                      ring: "text-sky-700",
                    }
                  : a.verdict === "SUSPICIOUS"
                    ? {
                        pill: "bg-amber-50 text-amber-800 border-amber-200",
                        bar: "bg-amber-500",
                        ring: "text-amber-700",
                      }
                    : a.verdict === "LIKELY_FRAUD"
                      ? {
                          pill: "bg-rose-50 text-rose-700 border-rose-200",
                          bar: "bg-rose-500",
                          ring: "text-rose-700",
                        }
                      : {
                          pill: "bg-slate-50 text-slate-700 border-slate-200",
                          bar: "bg-slate-400",
                          ring: "text-slate-700",
                        };
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
                      Multi-Layer Authenticity &amp; Fraud Score
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <span
                        className={`inline-flex rounded-full border px-3 py-1 text-xs font-extrabold tracking-wide ${styles.pill}`}
                      >
                        {a.verdict.replaceAll("_", " ")}
                      </span>
                      <span className="text-xs font-semibold text-[#6B7BA6]">
                        Fraud Risk: <strong className={styles.ring}>{a.riskScore}/100</strong>
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-[#6B7BA6]">{a.summary}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end rounded-2xl border border-[#E8ECF4] bg-[#F7F8FC] px-5 py-3">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8993B4]">
                      Authenticity Score
                    </span>
                    <span className={`text-3xl font-extrabold ${styles.ring}`}>
                      {a.authenticityScore}
                      <span className="text-base font-semibold text-[#8993B4]">/100</span>
                    </span>
                  </div>
                </div>

                <div className="h-3 w-full overflow-hidden rounded-full bg-[#E8ECF4]">
                  <div
                    className={`h-full rounded-full transition-all ${styles.bar}`}
                    style={{ width: `${a.authenticityScore}%` }}
                  />
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {a.factors.map((factor) => {
                    const badge =
                      factor.status === "PASS"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : factor.status === "FAIL"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : factor.status === "WARN"
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-slate-50 text-slate-600 border-slate-200";
                    return (
                      <div
                        key={factor.key}
                        className="rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-navy">
                            {factor.label}
                          </span>
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge}`}
                          >
                            {factor.status} ({factor.score >= 0 ? `+${factor.score}` : factor.score})
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#6B7BA6]">{factor.detail}</p>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#8993B4]">{a.disclaimer}</p>
              </>
            );
          })()}
        </div>
      )}

      {(report.qrAnalysis || report.pdfHashComparison || report.forensicAnalysis) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {report.qrAnalysis && (
            <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold text-navy">
                  <QrCode size={17} className="text-brand" />
                  Embedded QR Code Verification
                </h3>
                <span
                  className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    report.qrAnalysis.overallStatus === "VALID_MATCH"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : report.qrAnalysis.overallStatus === "INVALID" ||
                          report.qrAnalysis.overallStatus === "MISMATCH"
                        ? "bg-rose-50 text-rose-700 border-rose-200"
                        : "bg-slate-50 text-slate-600 border-slate-200"
                  }`}
                >
                  {report.qrAnalysis.overallStatus.replaceAll("_", " ")}
                </span>
              </div>
              <p className="text-xs text-[#6B7BA6]">{report.qrAnalysis.summary}</p>
              {report.qrAnalysis.codes.length > 0 && (
                <div className="space-y-2">
                  {report.qrAnalysis.codes.map((code, idx) => (
                    <div
                      key={`${code.sha256Hash}-${idx}`}
                      className="rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-3 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-navy">
                          Page {code.pageNumber} · {code.status.replaceAll("_", " ")}
                        </span>
                        {code.matchesOriginalQrHash !== null && (
                          <span
                            className={`font-semibold ${
                              code.matchesOriginalQrHash
                                ? "text-emerald-700"
                                : "text-rose-700"
                            }`}
                          >
                            {code.matchesOriginalQrHash
                              ? "QR Hash Matches Original"
                              : "QR Hash Mismatch"}
                          </span>
                        )}
                      </div>
                      <p className="break-all font-mono text-[10px] text-[#6B7BA6]">
                        SHA-256: {code.sha256Hash}
                      </p>
                      <p className="break-all text-[11px] text-slate-700">
                        Data: {code.rawData}
                      </p>
                      {code.tokenError && (
                        <p className="font-semibold text-rose-700">{code.tokenError}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {(report.pdfHashComparison || report.forensicAnalysis) && (
            <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-navy">
                PDF Hash, Digital Signature &amp; Forensics
              </h3>
              {report.pdfHashComparison && (
                <div className="rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-navy">Byte-level SHA-256 Hash</span>
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        report.pdfHashComparison.status === "EXACT_MATCH"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : report.pdfHashComparison.status === "DIFFERENT"
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-slate-50 text-slate-600 border-slate-200"
                      }`}
                    >
                      {report.pdfHashComparison.status.replaceAll("_", " ")}
                    </span>
                  </div>
                  <p className="text-[#6B7BA6]">{report.pdfHashComparison.note}</p>
                  <p className="break-all font-mono text-[10px] text-slate-600">
                    Uploaded: {report.pdfHashComparison.uploadedSha256}
                  </p>
                  {report.pdfHashComparison.originalSha256 && (
                    <p className="break-all font-mono text-[10px] text-slate-600">
                      Original: {report.pdfHashComparison.originalSha256}
                    </p>
                  )}
                </div>
              )}

              {report.forensicAnalysis && (
                <div className="space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-[#F7F8FC] p-2.5">
                      <span className="block text-[10px] font-semibold uppercase text-[#8993B4]">
                        Embedded PDF Signatures
                      </span>
                      <span className="font-bold text-navy">
                        {report.forensicAnalysis.digital_signatures_present
                          ? `${report.forensicAnalysis.digital_signatures.length} found`
                          : "None embedded"}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#F7F8FC] p-2.5">
                      <span className="block text-[10px] font-semibold uppercase text-[#8993B4]">
                        Incremental Updates
                      </span>
                      <span className="font-bold text-navy">
                        {report.forensicAnalysis.document_kind === "pdf"
                          ? `${report.forensicAnalysis.eof_marker_count} EOF marker(s)`
                          : "N/A (image)"}
                      </span>
                    </div>
                    {report.forensicAnalysis.metadata?.producer && (
                      <div className="col-span-2 rounded-lg bg-[#F7F8FC] p-2.5">
                        <span className="block text-[10px] font-semibold uppercase text-[#8993B4]">
                          PDF Producer / Creator
                        </span>
                        <span className="break-all font-semibold text-navy">
                          {report.forensicAnalysis.metadata.producer}
                          {report.forensicAnalysis.metadata.creator
                            ? ` · ${report.forensicAnalysis.metadata.creator}`
                            : ""}
                        </span>
                      </div>
                    )}
                    {report.forensicAnalysis.document_kind === "image" &&
                      typeof report.forensicAnalysis.ela_mean_error === "number" && (
                        <div className="col-span-2 rounded-lg bg-[#F7F8FC] p-2.5">
                          <span className="block text-[10px] font-semibold uppercase text-[#8993B4]">
                            Image ELA Indicator
                          </span>
                          <span className="font-semibold text-navy">
                            Mean diff: {report.forensicAnalysis.ela_mean_error} (max{" "}
                            {report.forensicAnalysis.ela_max_error})
                            {report.forensicAnalysis.ela_anomaly_detected
                              ? " — Anomaly flagged"
                              : " — Consistent"}
                          </span>
                        </div>
                      )}
                  </div>

                  {report.forensicAnalysis.flags.length > 0 && (
                    <ul className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                      {report.forensicAnalysis.flags.map((flag) => (
                        <li key={flag}>• {flag}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {report.academicConsistency && report.academicConsistency.checksPerformed > 0 && (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-navy">
                Academic Consistency Engine
              </h3>
              <p className="text-xs text-[#6B7BA6]">
                Profile: {report.academicConsistency.gradingProfileName} ·{" "}
                {report.academicConsistency.passed} passed,{" "}
                {report.academicConsistency.violations} violations,{" "}
                {report.academicConsistency.inconclusive} inconclusive
              </p>
            </div>
            <span
              className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                report.academicConsistency.overallStatus === "CONSISTENT"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : report.academicConsistency.overallStatus === "VIOLATIONS_FOUND"
                    ? "bg-rose-50 text-rose-700 border-rose-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {report.academicConsistency.overallStatus.replaceAll("_", " ")}
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {report.academicConsistency.checks.map((chk) => (
              <div
                key={chk.key}
                className="rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-navy">{chk.label}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      chk.status === "PASS"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : chk.status === "VIOLATION"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-amber-50 text-amber-800 border-amber-200"
                    }`}
                  >
                    {chk.status}
                  </span>
                </div>
                <p className="mt-1 text-[#6B7BA6]">{chk.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {report.forensicAnalysis?.signature_stamp_analysis && (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-navy">
              Digital &amp; Visual Signature / Stamp Analysis
            </h3>
            <div className="flex flex-wrap gap-2 text-[11px] font-bold">
              {report.forensicAnalysis.digital_signature_overall_status && (
                <span className="rounded-full border border-[#DCE3F0] bg-[#F7F8FC] px-2.5 py-0.5 text-navy">
                  PDF Sig: {report.forensicAnalysis.digital_signature_overall_status.replaceAll("_", " ")}
                </span>
              )}
              <span className="rounded-full border border-[#DCE3F0] bg-[#F7F8FC] px-2.5 py-0.5 text-navy">
                Visual Sig: {report.forensicAnalysis.signature_stamp_analysis.signature_status.replaceAll("_", " ")}
              </span>
              <span className="rounded-full border border-[#DCE3F0] bg-[#F7F8FC] px-2.5 py-0.5 text-navy">
                Stamp: {report.forensicAnalysis.signature_stamp_analysis.stamp_status.replaceAll("_", " ")}
              </span>
            </div>
          </div>
          {report.forensicAnalysis.signature_stamp_analysis.notes.length > 0 && (
            <ul className="space-y-1 text-xs text-[#6B7BA6]">
              {report.forensicAnalysis.signature_stamp_analysis.notes.map((n) => (
                <li key={n}>• {n}</li>
              ))}
            </ul>
          )}
          {(report.forensicAnalysis.signature_stamp_analysis.detected_signatures.some((s) => s.preview_base64) ||
            report.forensicAnalysis.signature_stamp_analysis.detected_stamps.some((s) => s.preview_base64)) && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ...report.forensicAnalysis.signature_stamp_analysis.detected_signatures,
                ...report.forensicAnalysis.signature_stamp_analysis.detected_stamps,
              ]
                .filter((r) => r.preview_base64)
                .map((r, i) => (
                  <figure
                    key={`${r.region_type}-${r.page_number}-${i}`}
                    className="rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-2"
                  >
                    <img
                      src={`data:image/png;base64,${r.preview_base64}`}
                      alt={`Detected ${r.region_type} page ${r.page_number}`}
                      className="h-24 w-full rounded bg-white object-contain"
                    />
                    <figcaption className="mt-1.5 text-center text-[11px] font-semibold capitalize text-[#6B7BA6]">
                      {r.region_type} · p{r.page_number} ({Math.round(r.confidence * 100)}%)
                    </figcaption>
                  </figure>
                ))}
            </div>
          )}
        </div>
      )}

      {report.templateComparison && report.templateComparison.status !== "NOT_AVAILABLE" && (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-navy">Institutional Template Layout Comparison</h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 font-bold ${
                report.templateComparison.status === "MATCH"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {report.templateComparison.status.replaceAll("_", " ")}
            </span>
          </div>
          <p className="text-[#6B7BA6]">{report.templateComparison.summary}</p>
          {report.templateComparison.deviations.length > 0 && (
            <ul className="space-y-1 text-amber-900">
              {report.templateComparison.deviations.map((d, idx) => (
                <li key={`${d.field_name}-${idx}`}>• <strong>{d.field_name}:</strong> {d.reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {report.ambiguousMatches && report.ambiguousMatches.candidates.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-white p-5">
          <h3 className="text-sm font-bold text-navy">
            Multiple matching institutional records ({report.ambiguousMatches.count})
          </h3>
          <p className="mt-1 text-xs text-[#6B7BA6]">
            Inspect a candidate manually or re-upload with a Certificate ID / Number hint.
          </p>
          <div className="mt-3 space-y-2">
            {report.ambiguousMatches.candidates.map((cand) => (
              <div
                key={cand.certificateId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-3 text-sm"
              >
                <div>
                  <p className="font-semibold text-navy">{cand.certificateId}</p>
                  <p className="text-xs text-[#6B7BA6]">
                    {cand.institutionName ?? "—"} · {cand.certificateType} ·{" "}
                    {cand.issueDate ?? "—"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectCertificate(cand.certificateId)}
                  className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Inspect record
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {report.comparison && (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap gap-2">
            {(["MATCH", "MISMATCH", "INCONCLUSIVE", "NOT_AVAILABLE"] as FieldMatchStatus[]).map(
              (statusKey) => (
                <span
                  key={statusKey}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${matchBadgeClasses(
                    statusKey,
                  )}`}
                >
                  {fieldLabel(statusKey)}: {report.comparison!.summary[statusKey] ?? 0}
                </span>
              ),
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#E8ECF4] text-xs font-bold uppercase tracking-wide text-[#8993B4]">
                  <th className="py-2.5 pr-4">Field</th>
                  <th className="py-2.5 pr-4">Uploaded (OCR)</th>
                  <th className="py-2.5 pr-4">Original (Trusted DB)</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2F8]">
                {fieldEntries.map(([key, item]) => (
                  <tr key={key}>
                    <td className="py-2.5 pr-4 font-semibold text-navy">
                      {fieldLabel(key)}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">
                      {formatValue(item.uploaded)}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">
                      {formatValue(item.original)}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${matchBadgeClasses(
                          item.status,
                        )}`}
                        title={item.reason ?? undefined}
                      >
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {report.comparison.subject_results.length > 0 && (
            <div className="border-t border-[#E8ECF4] pt-4">
              <h3 className="mb-3 text-sm font-bold text-navy">
                Subject-wise marks comparison
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E8ECF4] font-bold uppercase text-[#8993B4]">
                      <th className="py-2 pr-3">Subject</th>
                      <th className="py-2 pr-3">Uploaded Marks</th>
                      <th className="py-2 pr-3">Original Marks</th>
                      <th className="py-2 pr-3">Grade</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F2F8]">
                    {report.comparison.subject_results.map((subj) => (
                      <tr key={subj.subject_key}>
                        <td className="py-2 pr-3 font-semibold text-navy">
                          {subj.subject_name_original ??
                            subj.subject_name_uploaded ??
                            subj.subject_key}
                        </td>
                        <td className="py-2 pr-3">
                          {subj.marks_uploaded ?? "—"}
                          {subj.max_marks_uploaded ? ` / ${subj.max_marks_uploaded}` : ""}
                        </td>
                        <td className="py-2 pr-3">
                          {subj.marks_original ?? "—"}
                          {subj.max_marks_original ? ` / ${subj.max_marks_original}` : ""}
                        </td>
                        <td className="py-2 pr-3">
                          {subj.grade_uploaded ?? "—"} / {subj.grade_original ?? "—"}
                        </td>
                        <td className="py-2">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${matchBadgeClasses(
                              subj.status,
                            )}`}
                          >
                            {subj.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="border-t border-[#E8ECF4] pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-navy">
                Visual document comparison
              </h3>
              {typeof report.comparison.visual_analysis.overall_ssim_score === "number" && (
                <span className="rounded-full bg-[#F0F2F8] px-3 py-1 text-xs font-bold text-navy">
                  SSIM Similarity:{" "}
                  {(report.comparison.visual_analysis.overall_ssim_score * 100).toFixed(1)}%
                </span>
              )}
            </div>
            <p className="text-xs text-[#6B7BA6]">
              Status: {report.comparison.visual_analysis.status} · Suspicious regions:{" "}
              {report.comparison.visual_analysis.suspicious_regions.length}. Visual
              differences are review indicators, not standalone fraud verdicts.
            </p>
            {report.comparison.visual_analysis.pages.some((p) => p.diff_map_base64) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {report.comparison.visual_analysis.pages
                  .filter((p) => p.diff_map_base64)
                  .map((p) => (
                    <figure
                      key={p.page_number}
                      className="overflow-hidden rounded-xl border border-[#E2E6F0] bg-[#F7F8FC] p-2"
                    >
                      <img
                        src={`data:image/png;base64,${p.diff_map_base64}`}
                        alt={`Page ${p.page_number} visual difference overlay`}
                        className="w-full rounded-lg object-contain"
                      />
                      <figcaption className="mt-2 text-center text-xs text-[#6B7BA6]">
                        Page {p.page_number} highlighted difference regions
                      </figcaption>
                    </figure>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {report.cryptographicVerification && (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-navy">
              Institutional Record Cryptographic Checks (Trusted Original)
            </h3>
            <p className="mt-0.5 text-xs text-[#6B7BA6]">
              Verifies that the stored institutional record itself is intact and valid —
              independent of whether the uploaded file matches it.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              [
                "Uploaded vs Original Hash",
                report.pdfHashComparison?.status ?? "ORIGINAL_UNAVAILABLE",
                "SHA-256 of uploaded file vs stored PDF",
              ],
              [
                "W3C VC Signature",
                report.cryptographicVerification.vcSignature.status,
                "Stored credential EdDSA proof",
              ],
              [
                "Issuer Identity",
                report.cryptographicVerification.issuerIdentity.status,
                "Institution account status",
              ],
              [
                "Stored Original Integrity",
                report.cryptographicVerification.certificateHash.status,
                "Stored PDF vs DB SHA-256",
              ],
              [
                "Blockchain Proof",
                report.cryptographicVerification.blockchain.status,
                "On-chain hash vs DB record",
              ],
            ].map(([label, status, hint]) => (
              <div key={label} className="rounded-xl border border-[#E8ECF4] p-3">
                <p className="text-[11px] font-semibold text-[#6B7BA6]">{label}</p>
                <span
                  className={`mt-1.5 inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                    status === "EXACT_MATCH"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : status === "DIFFERENT"
                        ? "bg-rose-50 text-rose-700 border-rose-200"
                        : cryptoBadgeClasses(status)
                  }`}
                >
                  {status.replaceAll("_", " ")}
                </span>
                <p className="mt-1 text-[10px] text-[#8993B4]">{hint}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {(report.originalRecord || uploadedPreviewUrl || report.forensicAnalysis?.ela_heatmap_base64) && (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-navy">
              4-Layer Forensic Document Comparison Viewer
            </h3>
            <div className="flex flex-wrap gap-1.5 rounded-xl bg-[#F0F2F8] p-1 text-xs font-bold">
              {([
                ["original", "Trusted Original"],
                ["uploaded", "Uploaded Document"],
                ["ssim", "SSIM Difference"],
                ["ela", "ELA Heatmap"],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setForensicTab(key)}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    forensicTab === key
                      ? "bg-white text-brand shadow-sm"
                      : "text-[#6B7BA6] hover:text-navy"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {forensicTab === "original" && (
            report.originalRecord ? (
              <OriginalPdfViewer
                certificateId={report.originalRecord.certificateId}
                autoLoad={report.status !== "ORIGINAL_FILE_UNAVAILABLE"}
              />
            ) : (
              <p className="rounded-xl bg-[#F7F8FC] p-6 text-center text-sm text-[#6B7BA6]">
                No trusted original certificate PDF is available to display.
              </p>
            )
          )}

          {forensicTab === "uploaded" && (
            uploadedPreviewUrl && uploadedFile ? (
              <div className="rounded-2xl border border-[#E2E6F0] bg-[#F7F8FC] p-4">
                <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-navy">
                  {uploadedFile.type.startsWith("image/") ? (
                    <ImageIcon size={16} className="text-brand" />
                  ) : (
                    <FileCheck2 size={16} className="text-brand" />
                  )}
                  Uploaded document ({uploadedFile.name})
                </h4>
                {uploadedFile.type.startsWith("image/") ? (
                  <img
                    src={uploadedPreviewUrl}
                    alt="Uploaded certificate preview"
                    className="max-h-[540px] w-full rounded-xl border border-[#DCE3F0] bg-white object-contain"
                  />
                ) : (
                  <iframe
                    src={uploadedPreviewUrl}
                    title="Uploaded certificate PDF"
                    className="h-[540px] w-full rounded-xl border border-[#DCE3F0] bg-white"
                  />
                )}
              </div>
            ) : (
              <p className="rounded-xl bg-[#F7F8FC] p-6 text-center text-sm text-[#6B7BA6]">
                Uploaded document preview is unavailable.
              </p>
            )
          )}

          {forensicTab === "ssim" && (
            report.comparison?.visual_analysis.pages.some((p) => p.diff_map_base64) ? (
              <div className="grid gap-4 sm:grid-cols-2">
                {report.comparison.visual_analysis.pages
                  .filter((p) => p.diff_map_base64)
                  .map((p) => (
                    <figure
                      key={p.page_number}
                      className="rounded-xl border border-[#E2E6F0] bg-[#F7F8FC] p-2"
                    >
                      <img
                        src={`data:image/png;base64,${p.diff_map_base64}`}
                        alt={`Page ${p.page_number} SSIM difference`}
                        className="w-full rounded-lg object-contain"
                      />
                      <figcaption className="mt-2 text-center text-xs text-[#6B7BA6]">
                        Page {p.page_number} SSIM difference overlay (score:{" "}
                        {typeof p.ssim_score === "number" ? `${(p.ssim_score * 100).toFixed(1)}%` : "n/a"})
                      </figcaption>
                    </figure>
                  ))}
              </div>
            ) : (
              <p className="rounded-xl bg-[#F7F8FC] p-6 text-center text-sm text-[#6B7BA6]">
                No SSIM difference overlay generated (no suspicious visual diff regions or diff map disabled).
              </p>
            )
          )}

          {forensicTab === "ela" && (
            report.forensicAnalysis?.ela_heatmap_base64 ? (
              <div className="space-y-3">
                <figure className="rounded-xl border border-[#E2E6F0] bg-[#F7F8FC] p-3">
                  <img
                    src={`data:image/png;base64,${report.forensicAnalysis.ela_heatmap_base64}`}
                    alt="Spatial Error Level Analysis Heatmap"
                    className="mx-auto max-h-[540px] rounded-lg object-contain"
                  />
                  <figcaption className="mt-2 text-center text-xs text-[#6B7BA6]">
                    Spatial ELA heatmap (warmer regions show higher JPEG re-compression error variance).
                    ELA is an indicator for manual review, not proof of fraud.
                  </figcaption>
                </figure>
                {report.forensicAnalysis.ela_regions && report.forensicAnalysis.ela_regions.length > 0 && (
                  <p className="text-xs text-[#6B7BA6]">
                    Top anomaly regions detected: {report.forensicAnalysis.ela_regions.length}
                  </p>
                )}
              </div>
            ) : (
              <p className="rounded-xl bg-[#F7F8FC] p-6 text-center text-sm text-[#6B7BA6]">
                No ELA heatmap available for this document (applies to JPEG images and PDFs with eligible embedded raster images).
              </p>
            )
          )}
        </div>
      )}

      <SendReportCard
        verificationMode="ocr_document"
        certificateId={report.originalRecord?.certificateId ?? null}
        status={report.status}
        overallOutcome={
          report.authenticityAssessment?.overallOutcome ??
          (report.status === "VERIFIED_MATCH"
            ? "VERIFIED_AUTHENTIC"
            : report.status === "MISMATCH"
              ? "VERIFIED_TAMPERED"
              : report.status === "ORIGINAL_NOT_FOUND"
                ? "UNVERIFIED"
                : "SUSPICIOUS")
        }
        authenticityScore={report.authenticityAssessment?.authenticityScore ?? null}
        riskScore={report.authenticityAssessment?.riskScore ?? null}
        studentName={
          typeof report.uploadedDocument?.extraction.student_name.value === "string"
            ? report.uploadedDocument.extraction.student_name.value
            : null
        }
        certificateTitle={report.originalRecord?.certificateType ?? null}
        institutionName={
          report.originalRecord?.institutionName ??
          (typeof report.uploadedDocument?.extraction.institution_name.value === "string"
            ? report.uploadedDocument.extraction.institution_name.value
            : null)
        }
        reportJson={report as unknown as Record<string, unknown>}
      />

      <p className="text-xs leading-relaxed text-[#8993B4]">
        {report.disclaimer} Processed in {report.audit.processingMs} ms
        {report.audit.extractor ? ` using ${report.audit.extractor}` : ""}.
      </p>
    </div>
  );
}

export default function VerifyCertificatePage() {
  const { getToken } = useAuth();
  const [mode, setMode] = useState<VerifyMode>("reference");

  // Mode 1: Verification link / Certificate ID (no OCR)
  const [referenceInput, setReferenceInput] = useState("");
  const [refLoading, setRefLoading] = useState(false);
  const [refError, setRefError] = useState("");
  const [refReport, setRefReport] = useState<ReferenceVerificationReport | null>(null);

  // Mode 2: PDF / Image upload (OCR + comparison)
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [hintCertId, setHintCertId] = useState("");
  const [hintCertNumber, setHintCertNumber] = useState("");
  const [hintPrn, setHintPrn] = useState("");
  const [includeDiffMap, setIncludeDiffMap] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState("");
  const [docReport, setDocReport] = useState<DocumentVerificationReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runReferenceCheck = async (value: string) => {
    setRefLoading(true);
    setRefError("");
    setRefReport(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      const report = await verifyByReferenceApi(token, value);
      setRefReport(report);
    } catch (err) {
      setRefError(
        err instanceof Error ? err.message : "Could not verify this reference.",
      );
    } finally {
      setRefLoading(false);
    }
  };

  const handleReferenceSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!referenceInput.trim()) {
      setRefError("Enter a certificate ID or verification link.");
      return;
    }
    void runReferenceCheck(referenceInput);
  };

  const acceptFile = (file: File | null) => {
    setDocError("");
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const hasAllowedExt = ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    const hasAllowedMime = [
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/jpg",
    ].includes(file.type);
    if (!hasAllowedExt && !hasAllowedMime) {
      setDocError("Upload a PDF, PNG, JPG, or JPEG certificate file.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setDocError("Uploaded certificates must be 15 MB or smaller.");
      return;
    }
    setSelectedFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    acceptFile(file);
  };

  const handleDocumentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedFile) {
      setDocError("Select a PDF, PNG, JPG, or JPEG certificate to analyze.");
      return;
    }
    setDocLoading(true);
    setDocError("");
    setDocReport(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      const report = await verifyDocumentUploadApi(token, {
        file: selectedFile,
        certificateId: hintCertId,
        certificateNumber: hintCertNumber,
        prn: hintPrn,
        includeDiffMap,
      });
      setDocReport(report);
    } catch (err) {
      setDocError(
        err instanceof Error
          ? err.message
          : "Document OCR verification failed.",
      );
    } finally {
      setDocLoading(false);
    }
  };

  if (mode === "reference" && refReport) {
    return (
      <div className="mx-auto max-w-5xl">
        <ReferenceResultView
          report={refReport}
          onReset={() => {
            setRefReport(null);
            setRefError("");
          }}
        />
      </div>
    );
  }

  if (mode === "upload" && docReport) {
    return (
      <div className="mx-auto max-w-6xl">
        <DocumentReportView
          report={docReport}
          uploadedFile={selectedFile}
          onReset={() => {
            setDocReport(null);
            setDocError("");
          }}
          onInspectCertificate={(certificateId) => {
            setMode("reference");
            setReferenceInput(certificateId);
            setDocReport(null);
            void runReferenceCheck(certificateId);
          }}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
          Certificate Verification
        </p>
        <h1 className="mt-2 text-2xl font-extrabold text-navy">
          Verify a certificate
        </h1>
        <p className="mt-1 text-sm text-[#6B7BA6]">
          Check an existing verification link or certificate ID directly (no OCR),
          or upload a PDF / image to run OCR and compare against the trusted original.
        </p>
      </div>

      {/* Mode Switcher */}
      <div
        role="tablist"
        aria-label="Verification method"
        className="grid grid-cols-1 gap-2 rounded-2xl border border-[#E2E6F0] bg-white p-1.5 sm:grid-cols-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "reference"}
          onClick={() => {
            setMode("reference");
            setRefError("");
          }}
          className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
            mode === "reference"
              ? "bg-brand text-white shadow-sm"
              : "text-[#6B7BA6] hover:bg-[#F5F8FF] hover:text-navy"
          }`}
        >
          <Link2 size={16} />
          Verification link / ID
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "upload"}
          onClick={() => {
            setMode("upload");
            setDocError("");
          }}
          className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition ${
            mode === "upload"
              ? "bg-brand text-white shadow-sm"
              : "text-[#6B7BA6] hover:bg-[#F5F8FF] hover:text-navy"
          }`}
        >
          <ScanText size={16} />
          Upload PDF or Image (OCR)
        </button>
      </div>

      <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 shadow-sm sm:p-7">
        {mode === "reference" ? (
          <form className="space-y-5" onSubmit={handleReferenceSubmit}>
            <div className="flex items-start gap-3 rounded-2xl bg-[#F5F8FF] p-4">
              <div className="rounded-xl bg-white p-2 text-brand shadow-sm">
                <BadgeCheck size={20} />
              </div>
              <div>
                <h2 className="font-bold text-navy">
                  Direct record check (No OCR)
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-[#6B7BA6]">
                  Verifies whether the certificate exists in institutional records,
                  checks its W3C signature, SHA-256 hash, and blockchain proof, and
                  displays the original stored PDF for manual verification.
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="verifier-reference-input"
                className="mb-2 block text-sm font-semibold text-navy"
              >
                Certificate ID or verification link
              </label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative min-w-0 flex-1">
                  <Link2
                    size={17}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8993B4]"
                  />
                  <input
                    id="verifier-reference-input"
                    type="text"
                    value={referenceInput}
                    onChange={(event) => setReferenceInput(event.target.value)}
                    placeholder="CV-2026-… or https://…/credentials/CV-…"
                    autoComplete="off"
                    className="w-full rounded-xl border border-[#DCE3F0] bg-white py-3 pl-10 pr-4 text-sm text-navy outline-none transition focus:border-brand focus:ring-4 focus:ring-blue-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={refLoading}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {refLoading ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <ArrowRight size={16} />
                  )}
                  {refLoading ? "Checking record…" : "Verify certificate"}
                </button>
              </div>
            </div>

            {refError && (
              <p
                role="alert"
                className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700"
              >
                {refError}
              </p>
            )}
          </form>
        ) : (
          <form className="space-y-5" onSubmit={(e) => void handleDocumentSubmit(e)}>
            <div className="flex items-start gap-3 rounded-2xl bg-[#F5F8FF] p-4">
              <div className="rounded-xl bg-white p-2 text-brand shadow-sm">
                <ScanText size={20} />
              </div>
              <div>
                <h2 className="font-bold text-navy">
                  OCR &amp; original document comparison
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-[#6B7BA6]">
                  Extracts academic fields using PaddleOCR, retrieves the matching
                  original certificate from institutional storage, runs field-by-field
                  and visual SSIM comparison, and evaluates cryptographic proofs.
                </p>
              </div>
            </div>

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition ${
                isDragging
                  ? "border-brand bg-blue-50/60"
                  : "border-[#CBD5E1] bg-[#F7F8FC] hover:border-brand/60 hover:bg-[#F5F8FF]"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                onChange={(event) => acceptFile(event.target.files?.[0] ?? null)}
                className="hidden"
              />
              <Upload size={28} className="mx-auto text-brand" />
              {selectedFile ? (
                <div className="mt-3">
                  <p className="inline-flex items-center gap-1.5 text-sm font-bold text-navy">
                    <CheckCircle2 size={15} className="text-emerald-600" />
                    {selectedFile.name}
                  </p>
                  <p className="mt-1 text-xs text-[#6B7BA6]">
                    {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Click or
                    drop another file to replace
                  </p>
                </div>
              ) : (
                <div className="mt-3">
                  <p className="text-sm font-bold text-navy">
                    Drop a certificate PDF or image here, or click to browse
                  </p>
                  <p className="mt-1 text-xs text-[#6B7BA6]">
                    Supports PDF, PNG, JPG, JPEG (up to 15 MB)
                  </p>
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#6B7BA6]">
                  Certificate ID (optional)
                </label>
                <input
                  type="text"
                  value={hintCertId}
                  onChange={(e) => setHintCertId(e.target.value)}
                  placeholder="CV-2026-…"
                  className="w-full rounded-xl border border-[#DCE3F0] px-3 py-2 text-sm text-navy outline-none focus:border-brand"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#6B7BA6]">
                  Certificate No. (optional)
                </label>
                <input
                  type="text"
                  value={hintCertNumber}
                  onChange={(e) => setHintCertNumber(e.target.value)}
                  placeholder="CERT-…"
                  className="w-full rounded-xl border border-[#DCE3F0] px-3 py-2 text-sm text-navy outline-none focus:border-brand"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#6B7BA6]">
                  PRN / Roll No. (optional)
                </label>
                <input
                  type="text"
                  value={hintPrn}
                  onChange={(e) => setHintPrn(e.target.value)}
                  placeholder="Optional lookup hint"
                  className="w-full rounded-xl border border-[#DCE3F0] px-3 py-2 text-sm text-navy outline-none focus:border-brand"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-[#6B7BA6]">
              <input
                type="checkbox"
                checked={includeDiffMap}
                onChange={(e) => setIncludeDiffMap(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] text-brand"
              />
              Include visual difference overlay preview when anomalies are found
            </label>

            {docError && (
              <p
                role="alert"
                className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700"
              >
                {docError}
              </p>
            )}

            <button
              type="submit"
              disabled={docLoading || !selectedFile}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {docLoading ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <ScanText size={16} />
              )}
              {docLoading
                ? "Running OCR and comparing with original…"
                : "Analyze & compare certificate"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

