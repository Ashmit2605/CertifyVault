import { useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Printer,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { SavedVerificationReportDetail } from "../../utils/documentVerificationApi";

function outcomePill(outcome: string): string {
  if (outcome === "VERIFIED_AUTHENTIC") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (outcome === "VERIFIED_TAMPERED") return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-amber-50 text-amber-800 border-amber-200";
}

function statusPill(status: string): string {
  const s = status.toUpperCase();
  if (["MATCH", "PASS", "VALID", "CONFIRMED", "ACTIVE", "EXACT_MATCH", "VALID_MATCH", "CONSISTENT"].includes(s)) {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (["MISMATCH", "FAIL", "VIOLATION", "INVALID", "REVOKED", "DIFFERENT", "INACTIVE", "VIOLATIONS_FOUND"].includes(s)) {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  if (["INCONCLUSIVE", "WARN", "SUSPICIOUS", "UNCONFIRMED", "UNAVAILABLE", "ERROR"].includes(s)) {
    return "bg-amber-50 text-amber-800 border-amber-200";
  }
  return "bg-slate-50 text-slate-600 border-slate-200";
}

function prettyLabel(key: string): string {
  return key.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function asObj(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asArr(val: unknown): Array<Record<string, unknown>> {
  return Array.isArray(val)
    ? val.filter((item): item is Record<string, unknown> => asObj(item) !== null)
    : [];
}

function formatVal(val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

interface Props {
  detail: SavedVerificationReportDetail | null;
  loading: boolean;
  onClose: () => void;
}

export default function DetailedReportModal({ detail, loading, onClose }: Props) {
  const [showRawJson, setShowRawJson] = useState(false);
  const printableRef = useRef<HTMLDivElement>(null);

  if (!detail && !loading) return null;

  const json = detail ? asObj(detail.reportJson) : null;
  const reasons = Array.isArray(json?.reasons) ? (json!.reasons as string[]) : [];
  const assessment = asObj(json?.authenticityAssessment);
  const factors = asArr(assessment?.factors);
  const comparison = asObj(json?.comparison);
  const fieldResults = asObj(comparison?.field_results);
  const subjectResults = asArr(comparison?.subject_results);
  const consistency = asObj(json?.academicConsistency);
  const consistencyChecks = asArr(consistency?.checks);
  const qr = asObj(json?.qrAnalysis);
  const qrCodes = asArr(qr?.codes);
  const forensics = asObj(json?.forensicAnalysis);
  const forensicFlags = Array.isArray(forensics?.flags) ? (forensics!.flags as string[]) : [];
  const pdfHash = asObj(json?.pdfHashComparison);
  const cryptoOcr = asObj(json?.cryptographicVerification);
  const cryptoRef = asObj(json?.cryptographicChecks);

  const downloadJson = () => {
    if (!detail) return;
    const blob = new Blob([JSON.stringify(detail, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${detail.reportRef}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    const source = printableRef.current;
    if (!source || !detail) return;

    // Clone only the report content into an isolated hidden iframe so the
    // background dashboard and fixed modal overlay never duplicate across pages.
    const clone = source.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".no-print").forEach((el) => el.remove());

    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    const printDoc = iframe.contentWindow?.document;
    if (!printDoc) {
      document.body.removeChild(iframe);
      return;
    }

    const styles = Array.from(
      document.querySelectorAll('link[rel="stylesheet"], style'),
    )
      .map((node) => node.outerHTML)
      .join("\n");

    printDoc.open();
    printDoc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>CertifyVault Report - ${detail.reportRef}</title>
    ${styles}
    <style>
      @page { size: A4; margin: 12mm; }
      html, body {
        background: #ffffff !important;
        margin: 0 !important;
        padding: 0 !important;
        height: auto !important;
        overflow: visible !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .cv-print-root {
        position: static !important;
        max-height: none !important;
        max-width: 100% !important;
        width: 100% !important;
        overflow: visible !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        display: block !important;
      }
      .cv-print-root .overflow-y-auto,
      .cv-print-root .overflow-x-auto,
      .cv-print-root .overflow-hidden {
        overflow: visible !important;
        max-height: none !important;
      }
      .cv-print-root section,
      .cv-print-root dl > div,
      .cv-print-root tr {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .cv-print-root table {
        min-width: 0 !important;
        width: 100% !important;
      }
    </style>
  </head>
  <body>
    <div class="cv-print-root">${clone.innerHTML}</div>
  </body>
</html>`);
    printDoc.close();

    const cleanup = () => {
      window.setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 250);
    };

    iframe.onload = () => {
      window.setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          cleanup();
        }
      }, 150);
    };
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-navy/45 backdrop-blur-sm" onClick={onClose} />
      <div
        ref={printableRef}
        className="relative z-10 flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E6F0] px-6 py-4 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-brand">
                {detail?.reportRef ?? "Loading…"}
              </span>
              {detail && (
                <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${outcomePill(detail.overallOutcome)}`}>
                  {detail.overallOutcome.replaceAll("_", " ")}
                </span>
              )}
            </div>
            <h2 className="mt-1 truncate text-lg font-extrabold text-navy">
              {detail?.certificateTitle ?? "Verification Report Detail"}
            </h2>
            {detail && (
              <p className="mt-0.5 text-xs text-[#6B7BA6]">
                {detail.studentName ?? "Unknown student"} · {detail.institutionName ?? "Unknown institution"} ·{" "}
                {new Date(detail.createdAt).toLocaleString()}
              </p>
            )}
          </div>
          <div className="no-print flex items-center gap-2 shrink-0">
            {detail && (
              <>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE3F0] px-3 py-1.5 text-xs font-bold text-navy hover:bg-[#F5F8FF]"
                >
                  <Printer size={13} /> Print
                </button>
                <button
                  type="button"
                  onClick={downloadJson}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE3F0] px-3 py-1.5 text-xs font-bold text-navy hover:bg-[#F5F8FF]"
                >
                  <Download size={13} /> JSON
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close report"
              className="rounded-xl p-1.5 text-[#6B7BA6] hover:bg-[#F0F2F8] hover:text-navy"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading && !detail ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-7 w-7 animate-spin text-brand" />
            </div>
          ) : detail && (
            <>
              {/* Key metadata grid */}
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["Certificate ID", detail.certificateId ?? "—"],
                  ["Verification Mode", detail.verificationMode.replaceAll("_", " ")],
                  ["Authenticity Score", detail.authenticityScore !== null ? `${detail.authenticityScore} / 100` : "—"],
                  ["Fraud Risk Score", detail.riskScore !== null ? `${detail.riskScore} / 100` : "—"],
                  ["Shared With", detail.sentTo === "none" ? "Private (Verifier only)" : detail.sentTo],
                  ["Issuer Alert Status", detail.sentTo === "issuer" || detail.sentTo === "both" ? detail.issuerStatus : "—"],
                  ["Verified By", detail.verifierName || "Verifier"],
                  ["Bookmarked", detail.isSaved ? "Yes" : "No"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-3">
                    <dt className="text-[10px] font-bold uppercase tracking-wide text-[#8993B4]">{label}</dt>
                    <dd className="mt-1 break-all text-xs font-bold capitalize text-navy">{value}</dd>
                  </div>
                ))}
              </dl>

              {detail.verifierNote && (
                <div className="rounded-2xl border border-[#DCE3F0] bg-[#F5F8FF] p-4 text-xs text-navy">
                  <p className="font-bold uppercase tracking-wide text-brand">Verifier Note</p>
                  <p className="mt-1 leading-relaxed">{detail.verifierNote}</p>
                </div>
              )}

              {reasons.length > 0 && (
                <div className="rounded-2xl border border-[#E8ECF4] bg-white p-4 space-y-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-navy">
                    {detail.overallOutcome === "VERIFIED_AUTHENTIC" ? (
                      <ShieldCheck size={15} className="text-emerald-600" />
                    ) : (
                      <ShieldAlert size={15} className="text-amber-600" />
                    )}
                    Verification Findings
                  </p>
                  <ul className="space-y-1 text-xs text-[#6B7BA6]">
                    {reasons.map((r, i) => (
                      <li key={i}>• {r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Score Breakdown */}
              {factors.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="text-sm font-bold text-navy">Authenticity Score Breakdown</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {factors.map((f, idx) => (
                      <div key={String(f.key ?? idx)} className="rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-navy">{String(f.label ?? f.key)}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPill(String(f.status ?? ""))}`}>
                            {String(f.status ?? "")} ({Number(f.score ?? 0) >= 0 ? `+${String(f.score ?? 0)}` : String(f.score ?? 0)})
                          </span>
                        </div>
                        <p className="mt-1 text-[#6B7BA6]">{String(f.detail ?? "")}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Cryptographic Checks (OCR or Reference mode) */}
              {(cryptoOcr || cryptoRef || pdfHash) && (
                <section className="space-y-2.5">
                  <h3 className="text-sm font-bold text-navy">Cryptographic &amp; Hash Integrity</h3>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                    {pdfHash && (
                      <div className="rounded-xl border border-[#E8ECF4] p-3">
                        <p className="text-[10px] font-bold uppercase text-[#8993B4]">Uploaded vs Original Hash</p>
                        <span className={`mt-1.5 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPill(String(pdfHash.status ?? ""))}`}>
                          {String(pdfHash.status ?? "").replaceAll("_", " ")}
                        </span>
                      </div>
                    )}
                    {(() => {
                      const vc = asObj(cryptoOcr?.vcSignature ?? cryptoRef?.vcSignature);
                      return vc ? (
                        <div className="rounded-xl border border-[#E8ECF4] p-3">
                          <p className="text-[10px] font-bold uppercase text-[#8993B4]">W3C VC Signature</p>
                          <span className={`mt-1.5 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPill(String(vc.status ?? ""))}`}>
                            {String(vc.status ?? "")}
                          </span>
                        </div>
                      ) : null;
                    })()}
                    {(() => {
                      const bc = asObj(cryptoOcr?.blockchain ?? cryptoRef?.blockchain);
                      return bc ? (
                        <div className="rounded-xl border border-[#E8ECF4] p-3">
                          <p className="text-[10px] font-bold uppercase text-[#8993B4]">Blockchain Proof</p>
                          <span className={`mt-1.5 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPill(String(bc.status ?? ""))}`}>
                            {String(bc.status ?? "")}
                          </span>
                        </div>
                      ) : null;
                    })()}
                    {(() => {
                      const h = asObj(cryptoOcr?.certificateHash);
                      const refH = asObj(cryptoRef?.storedPdfHash);
                      const st = h ? String(h.status ?? "") : refH ? String(refH.integrityStatus ?? "") : null;
                      return st ? (
                        <div className="rounded-xl border border-[#E8ECF4] p-3">
                          <p className="text-[10px] font-bold uppercase text-[#8993B4]">Stored Original Integrity</p>
                          <span className={`mt-1.5 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPill(st)}`}>
                            {st}
                          </span>
                        </div>
                      ) : null;
                    })()}
                  </div>
                </section>
              )}

              {/* Embedded QR Analysis */}
              {qr && (
                <section className="rounded-2xl border border-[#E8ECF4] bg-white p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-navy">
                      <QrCode size={15} className="text-brand" /> Embedded QR Analysis
                    </h3>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusPill(String(qr.overallStatus ?? ""))}`}>
                      {String(qr.overallStatus ?? "").replaceAll("_", " ")}
                    </span>
                  </div>
                  <p className="text-[#6B7BA6]">{String(qr.summary ?? "")}</p>
                  {qrCodes.map((c, idx) => (
                    <div key={idx} className="rounded-lg bg-[#F7F8FC] p-2.5 font-mono text-[10px] text-slate-600 break-all">
                      p{String(c.pageNumber ?? 1)} · {String(c.status ?? "")} · SHA-256: {String(c.sha256Hash ?? "")}
                    </div>
                  ))}
                </section>
              )}

              {/* Field Comparison Table */}
              {fieldResults && Object.keys(fieldResults).length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-bold text-navy">OCR Field Comparison</h3>
                  <div className="overflow-x-auto rounded-2xl border border-[#E8ECF4]">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead className="bg-[#F7F8FC] font-bold uppercase text-[#8993B4]">
                        <tr>
                          <th className="px-3 py-2.5">Field</th>
                          <th className="px-3 py-2.5">Uploaded</th>
                          <th className="px-3 py-2.5">Original</th>
                          <th className="px-3 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0F2F8]">
                        {Object.entries(fieldResults)
                          .filter(([, val]) => String(asObj(val)?.status ?? "") !== "NOT_AVAILABLE")
                          .map(([key, raw]) => {
                            const item = asObj(raw) ?? {};
                            return (
                              <tr key={key}>
                                <td className="px-3 py-2 font-semibold text-navy">{prettyLabel(key)}</td>
                                <td className="px-3 py-2 text-slate-700">{formatVal(item.uploaded)}</td>
                                <td className="px-3 py-2 text-slate-700">{formatVal(item.original)}</td>
                                <td className="px-3 py-2">
                                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPill(String(item.status ?? ""))}`}>
                                    {String(item.status ?? "")}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Subject-wise Marks */}
              {subjectResults.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-bold text-navy">Subject-wise Marks Comparison</h3>
                  <div className="overflow-x-auto rounded-2xl border border-[#E8ECF4]">
                    <table className="w-full min-w-[520px] text-left text-xs">
                      <thead className="bg-[#F7F8FC] font-bold uppercase text-[#8993B4]">
                        <tr>
                          <th className="px-3 py-2">Subject</th>
                          <th className="px-3 py-2">Uploaded</th>
                          <th className="px-3 py-2">Original</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0F2F8]">
                        {subjectResults.map((s, idx) => (
                          <tr key={String(s.subject_key ?? idx)}>
                            <td className="px-3 py-2 font-semibold text-navy">
                              {String(s.subject_name_original ?? s.subject_name_uploaded ?? s.subject_key)}
                            </td>
                            <td className="px-3 py-2">{formatVal(s.marks_uploaded)}</td>
                            <td className="px-3 py-2">{formatVal(s.marks_original)}</td>
                            <td className="px-3 py-2">
                              <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPill(String(s.status ?? ""))}`}>
                                {String(s.status ?? "")}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Academic Consistency */}
              {consistencyChecks.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-bold text-navy">Academic Consistency Checks</h3>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {consistencyChecks.map((c, idx) => (
                      <div key={String(c.key ?? idx)} className="rounded-xl border border-[#E8ECF4] bg-[#F7F8FC] p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-navy">{String(c.label ?? c.key)}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusPill(String(c.status ?? ""))}`}>
                            {String(c.status ?? "")}
                          </span>
                        </div>
                        <p className="mt-1 text-[#6B7BA6]">{String(c.detail ?? "")}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Forensics summary */}
              {forensics && (
                <section className="rounded-2xl border border-[#E8ECF4] bg-white p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-navy">PDF &amp; Forensic Indicators</h3>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusPill(String(forensics.digital_signature_overall_status ?? "UNSIGNED"))}`}>
                      PDF Sig: {String(forensics.digital_signature_overall_status ?? "UNSIGNED").replaceAll("_", " ")}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-4 text-[#6B7BA6]">
                    <span>EOF markers: <strong className="text-navy">{String(forensics.eof_marker_count ?? 0)}</strong></span>
                    <span>Overlay annotations: <strong className="text-navy">{String(forensics.overlay_annotation_count ?? 0)}</strong></span>
                    <span>ELA anomaly: <strong className="text-navy">{forensics.ela_anomaly_detected ? "Yes" : "No"}</strong></span>
                  </div>
                  {forensicFlags.length > 0 ? (
                    <ul className="space-y-1 rounded-lg bg-amber-50 p-2.5 text-amber-900">
                      {forensicFlags.map((flag, i) => (
                        <li key={i}>• {flag}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="flex items-center gap-1.5 text-emerald-700">
                      <CheckCircle2 size={14} /> No forensic warning flags recorded.
                    </p>
                  )}
                </section>
              )}

              {/* Collapsible Raw JSON */}
              <div className="no-print rounded-2xl border border-[#E8ECF4]">
                <button
                  type="button"
                  onClick={() => setShowRawJson((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-[#6B7BA6] hover:text-navy"
                >
                  <span>Raw Audit JSON Snapshot</span>
                  {showRawJson ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
                {showRawJson && (
                  <pre className="max-h-72 overflow-auto rounded-b-2xl bg-slate-900 p-4 text-[11px] text-slate-100">
                    {JSON.stringify(detail.reportJson, null, 2)}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

