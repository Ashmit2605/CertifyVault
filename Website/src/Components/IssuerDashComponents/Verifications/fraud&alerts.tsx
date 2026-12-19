import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  ShieldAlert, AlertTriangle, ShieldCheck, Link as LinkIcon,
  FileWarning, ShieldOff, RefreshCw, Loader2, Search,
  Ban, Activity, ChevronLeft, ChevronRight,
  ArrowUpRight, ExternalLink,
  Clock3, CheckCircle2, XCircle, X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { listCertificates, type CertificateRecord } from "../../../utils/certificateApi";

/* ── types ── */
type RiskLevel = "High" | "Medium" | "Low";
type AlertStatus = "Needs Review" | "Resolved";
type FlagKind = "blockchain" | "revoked" | "failed" | "warning";


interface FraudFlag { kind: FlagKind; text: string }

interface FraudAlert {
  id: string;
  certificateId: string;
  studentName: string;
  title: string;
  course: string;
  risk: number;
  riskLevel: RiskLevel;
  status: AlertStatus;
  flags: FraudFlag[];
  issuedAt: string | null;
  registrationStatus: string;
  revocationStatus: string;
  revocationReason: string | null;
  blockchainTxHash: string | null;
  blockchainNetwork: string | null;
  blockchainBlockNumber: string | null;
}

const TABS = ["All", "High Risk", "Medium Risk", "Low Risk", "Resolved"] as const;
type Tab = (typeof TABS)[number];
const PAGE_SIZE = 25;

/* ── risk engine ── */
function computeRisk(cert: CertificateRecord): number {
  let score = 0;
  if (cert.registrationStatus === "failed") score += 45;
  if (cert.status === "registration_failed") score += 40;
  if (cert.revocationStatus === "failed") score += 20;
  if (cert.status === "revoked") score += 30;
  if (!cert.blockchainTxHash && cert.registrationStatus !== "not_submitted" && cert.registrationStatus !== "failed") score += 15;
  if (cert.revocationReason?.toLowerCase().includes("fraud")) score += 25;
  return Math.min(score, 100);
}

function buildFlags(cert: CertificateRecord): FraudFlag[] {
  const flags: FraudFlag[] = [];
  if (cert.registrationStatus === "failed" || cert.status === "registration_failed")
    flags.push({ kind: "blockchain", text: "Blockchain registration failed" });
  if (cert.status === "revoked")
    flags.push({ kind: "revoked", text: cert.revocationReason ? `Revoked: ${cert.revocationReason}` : "Certificate revoked" });
  if (cert.revocationStatus === "failed")
    flags.push({ kind: "failed", text: "Revocation blockchain submission failed" });
  if (!cert.blockchainTxHash && cert.registrationStatus !== "not_submitted" && cert.registrationStatus !== "failed")
    flags.push({ kind: "warning", text: "No blockchain transaction hash recorded" });
  return flags;
}

function toAlert(cert: CertificateRecord): FraudAlert {
  const risk = computeRisk(cert);
  const riskLevel: RiskLevel = risk >= 70 ? "High" : risk >= 35 ? "Medium" : "Low";
  const status: AlertStatus =
    cert.status === "revoked" && cert.revocationStatus === "confirmed" ? "Resolved" : "Needs Review";
  return {
    id: String(cert.id),
    certificateId: cert.certificateId,
    studentName: cert.studentName,
    title: cert.title,
    course: cert.course,
    risk,
    riskLevel,
    status,
    flags: buildFlags(cert),
    issuedAt: cert.issuedAt ?? cert.issueDate,
    registrationStatus: cert.registrationStatus,
    revocationStatus: cert.revocationStatus,
    revocationReason: cert.revocationReason,
    blockchainTxHash: cert.blockchainTxHash,
    blockchainNetwork: typeof (cert as any).blockchainNetwork === "string" ? (cert as any).blockchainNetwork : null,
    blockchainBlockNumber: typeof (cert as any).blockchainBlockNumber === "string" ? (cert as any).blockchainBlockNumber : null,
  };
}

function isFlagged(cert: CertificateRecord): boolean {
  return (
    cert.registrationStatus === "failed" ||
    cert.status === "registration_failed" ||
    cert.status === "revoked" ||
    cert.revocationStatus === "failed"
  );
}

function fmtDate(v: string | null) {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/* ── colour helpers ── */
function riskBg(level: RiskLevel) {
  if (level === "High") return "bg-rose-50 text-rose-600 border-rose-100";
  if (level === "Medium") return "bg-amber-50 text-amber-700 border-amber-100";
  return "bg-emerald-50 text-emerald-700 border-emerald-100";
}
function riskBar(level: RiskLevel) {
  if (level === "High") return "bg-rose-500";
  if (level === "Medium") return "bg-amber-500";
  return "bg-emerald-500";
}
function riskText(level: RiskLevel) {
  if (level === "High") return "text-rose-500";
  if (level === "Medium") return "text-amber-600";
  return "text-emerald-600";
}

/* ── flag icon ── */
function FlagIcon({ kind }: { kind: FlagKind }) {
  if (kind === "blockchain") return <LinkIcon size={12} className="shrink-0 text-rose-500" />;
  if (kind === "revoked") return <ShieldOff size={12} className="shrink-0 text-rose-500" />;
  if (kind === "failed") return <Ban size={12} className="shrink-0 text-amber-500" />;
  return <FileWarning size={12} className="shrink-0 text-amber-500" />;
}

/* ── summary card ── */
function SummaryCard({ label, value, icon: Icon, tone, active, onClick }: {
  label: string; value: number | string; icon: typeof ShieldAlert;
  tone: "rose" | "amber" | "emerald" | "blue";
  active?: boolean; onClick?: () => void;
}) {
  const iconCls = {
    rose: "bg-rose-50 text-rose-500",
    amber: "bg-amber-50 text-amber-600",
    emerald: "bg-emerald-50 text-emerald-600",
    blue: "bg-[#EAF1FF] text-brand",
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-between rounded-2xl border p-4 shadow-sm transition-all sm:p-5 w-full text-left ${
        active
          ? "border-brand bg-[#EAF1FF] shadow-[0_0_0_2px_#0050F5]"
          : "border-slate-100 bg-white hover:border-slate-200 hover:shadow-md"
      }`}
    >
      <div>
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        <p className="mt-1 text-2xl font-extrabold tracking-tight text-navy">{value}</p>
      </div>
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${iconCls}`}>
        <Icon size={19} />
      </span>
    </button>
  );
}

/* ── tab bar ── */
function TabBar({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  return (
    <div className="flex gap-1 p-1 rounded-xl bg-[#EAF1FF] w-fit flex-wrap">
      {TABS.map((t) => (
        <button key={t} type="button" onClick={() => onChange(t)}
          className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors ${
            active === t ? "bg-brand text-white shadow-sm" : "text-slate-500 hover:bg-white/60 hover:text-navy"
          }`}>
          {t}
        </button>
      ))}
    </div>
  );
}

/* ── alert detail modal ── */
function AlertModal({ alert, onClose, onPrev, onNext, hasPrev, hasNext }: {
  alert: FraudAlert; onClose: () => void;
  onPrev: () => void; onNext: () => void;
  hasPrev: boolean; hasNext: boolean;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && hasPrev) onPrev();
      if (e.key === "ArrowRight" && hasNext) onNext();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPrev, onNext, hasPrev, hasNext]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-navy/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 flex flex-col w-full max-w-2xl max-h-[90vh] rounded-2xl bg-white shadow-2xl overflow-hidden">
        <AlertDetail alert={alert} onClose={onClose} onPrev={onPrev} onNext={onNext} hasPrev={hasPrev} hasNext={hasNext} />
      </div>
    </div>
  );
}

function AlertDetail({ alert, onClose, onPrev, onNext, hasPrev, hasNext }: {
  alert: FraudAlert; onClose: () => void;
  onPrev: () => void; onNext: () => void;
  hasPrev: boolean; hasNext: boolean;
}) {
  const statusCls = alert.status === "Resolved"
    ? "bg-emerald-50 text-emerald-700 border-emerald-100"
    : "bg-amber-50 text-amber-700 border-amber-100";

  const integrityChecks = [
    {
      label: "Blockchain registration",
      pass: alert.registrationStatus === "confirmed",
      detail: alert.registrationStatus === "confirmed" ? "Confirmed on-chain"
        : alert.registrationStatus === "failed" ? "Registration failed"
        : "Pending / not submitted",
    },
    {
      label: "Transaction hash",
      pass: !!alert.blockchainTxHash,
      detail: alert.blockchainTxHash
        ? `${alert.blockchainTxHash.slice(0, 14)}…${alert.blockchainTxHash.slice(-8)}`
        : "No transaction hash recorded",
    },
    {
      label: "Revocation status",
      pass: alert.revocationReason === null,
      detail: alert.revocationReason ?? "Not revoked",
    },
    {
      label: "Blockchain network",
      pass: !!alert.blockchainNetwork,
      detail: alert.blockchainNetwork ?? "Not recorded",
    },
  ];

  const timeline = [
    { label: "Certificate issued", done: true, detail: fmtDate(alert.issuedAt) },
    { label: "Blockchain registration", done: alert.registrationStatus === "confirmed", detail: alert.registrationStatus.replace(/_/g, " ") },
    { label: "Flag detected", done: alert.flags.length > 0, detail: alert.flags.length > 0 ? `${alert.flags.length} issue(s) found` : "No flags" },
    { label: "Revocation submitted", done: alert.revocationStatus === "submitted" || alert.revocationStatus === "confirmed", detail: alert.revocationStatus.replace(/_/g, " ") },
    { label: "Resolved", done: alert.status === "Resolved", detail: alert.status === "Resolved" ? "Confirmed on-chain" : "Pending" },
  ];

  return (
    <article className="flex flex-col min-w-0 h-full">
      {/* header */}
      <div className="border-b border-slate-100 bg-white px-5 py-4 sm:px-6 shrink-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Alert detail</p>
            <h2 className="mt-0.5 text-base font-extrabold text-navy truncate">{alert.studentName}</h2>
            <p className="mt-0.5 text-xs text-slate-500 truncate">{alert.title} · {alert.course}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`rounded-full border px-3 py-1 text-xs font-bold ${statusCls}`}>
              {alert.status}
            </span>
            <div className="flex items-center gap-1">
              <button type="button" onClick={onPrev} disabled={!hasPrev}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed"
                aria-label="Previous alert">
                <ChevronLeft size={14} />
              </button>
              <button type="button" onClick={onNext} disabled={!hasNext}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed"
                aria-label="Next alert">
                <ChevronRight size={14} />
              </button>
            </div>
            <button type="button" onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy"
              aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* scrollable body */}
      <div className="overflow-y-auto flex-1 p-5 sm:p-6 space-y-4">
        {/* risk meter */}
        <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Risk Score</span>
            <span className={`text-xl font-extrabold ${riskText(alert.riskLevel)}`}>
              {alert.risk}<span className="text-sm font-semibold text-slate-400">/100</span>
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div className={`h-full rounded-full transition-all duration-700 ${riskBar(alert.riskLevel)}`}
              style={{ width: `${alert.risk}%` }} />
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] font-medium text-slate-400">
            <span>Low</span><span>Medium</span><span>High</span>
          </div>
        </div>

        {/* cert info */}
        <div className="rounded-xl border border-[#DCE7FF] bg-[#F7F9FF] p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Certificate</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-brand">{alert.certificateId}</p>
              <p className="mt-0.5 text-xs text-slate-500">Issued {fmtDate(alert.issuedAt)}</p>
              {alert.blockchainNetwork && <p className="mt-0.5 text-xs text-slate-500">Network: {alert.blockchainNetwork}</p>}
              {alert.blockchainBlockNumber && <p className="mt-0.5 text-xs text-slate-500">Block: #{alert.blockchainBlockNumber}</p>}
            </div>
            <Link to="/issuerdashboard/certificates"
              className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline">
              View <ArrowUpRight size={12} />
            </Link>
          </div>
        </div>

        {/* integrity checks + flags */}
        <div className="rounded-xl border border-slate-100 bg-white overflow-hidden">
          <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-100 bg-slate-50/70">
            <Activity size={12} className="text-slate-400" />
            <span className="text-[10px] font-bold text-navy uppercase tracking-wider">Integrity checks</span>
            <span className={`ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
              integrityChecks.every(c => c.pass) ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-500"
            }`}>
              {integrityChecks.filter(c => c.pass).length}/{integrityChecks.length} passed
            </span>
          </div>
          <div className="grid grid-cols-2 divide-x divide-y divide-slate-100">
            {integrityChecks.map((c) => (
              <div key={c.label} className="flex items-start gap-2 px-3 py-2">
                <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                  c.pass ? "bg-emerald-50" : "bg-rose-50"
                }`}>
                  {c.pass
                    ? <ShieldCheck size={9} className="text-emerald-600" />
                    : <ShieldAlert size={9} className="text-rose-500" />}
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold text-slate-500 leading-tight">{c.label}</p>
                  <p className={`text-[11px] font-medium truncate ${
                    c.pass ? "text-emerald-600" : "text-rose-500"
                  }`}>{c.detail}</p>
                </div>
              </div>
            ))}
          </div>

          {alert.flags.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-3 py-2 border-t border-slate-100 bg-slate-50/70">
                <AlertTriangle size={12} className="text-slate-400" />
                <span className="text-[10px] font-bold text-navy uppercase tracking-wider">Detected flags</span>
                <span className="ml-auto text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-500">
                  {alert.flags.length}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 px-3 py-2.5">
                {alert.flags.map((f, i) => (
                  <span key={i} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    f.kind === "blockchain" || f.kind === "revoked"
                      ? "bg-rose-50 text-rose-600"
                      : "bg-amber-50 text-amber-700"
                  }`}>
                    <FlagIcon kind={f.kind} />
                    {f.text}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>

        {/* timeline — horizontal stepper */}
        <div className="rounded-xl border border-slate-100 bg-white overflow-hidden">
          <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-100 bg-slate-50/70">
            <Clock3 size={12} className="text-slate-400" />
            <span className="text-[10px] font-bold text-navy uppercase tracking-wider">Timeline</span>
          </div>
          <div className="px-3 py-3">
            <div className="flex items-start">
              {timeline.map((step, idx) => (
                <div key={step.label} className="flex flex-1 flex-col items-center relative">
                  {idx < timeline.length - 1 && (
                    <div className={`absolute top-[9px] left-1/2 w-full h-0.5 ${
                      step.done ? "bg-brand" : "bg-slate-100"
                    }`} />
                  )}
                  <span className={`relative z-10 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-2 ${
                    step.done ? "border-brand bg-brand" : "border-slate-200 bg-white"
                  }`}>
                    {step.done
                      ? <CheckCircle2 size={9} className="text-white" />
                      : <XCircle size={9} className="text-slate-300" />}
                  </span>
                  <p className={`mt-1.5 text-center text-[9px] font-semibold leading-tight px-0.5 ${
                    step.done ? "text-navy" : "text-slate-400"
                  }`}>{step.label}</p>
                  <p className="text-center text-[9px] text-slate-400 capitalize leading-tight px-0.5">{step.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* actions */}
        <div className="border-t border-slate-100 pt-4 flex flex-wrap gap-2">
          <Link to="/issuerdashboard/revocations"
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand/90">
            <ExternalLink size={14} /> Manage in Revocations
          </Link>
          <Link to="/issuerdashboard/certificates"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-navy transition hover:bg-slate-50">
            <ArrowUpRight size={14} /> View Certificate
          </Link>
        </div>
      </div>
    </article>
  );
}

/* ── table row ── */
function TableRow({ alert, selected, onClick }: { alert: FraudAlert; selected: boolean; onClick: () => void }) {
  return (
    <tr
      onClick={onClick}
      className={`border-t border-slate-100 cursor-pointer transition-colors ${
        selected ? "bg-[#EAF1FF]/60 shadow-[inset_3px_0_0_#0050F5]" : "hover:bg-slate-50/70"
      }`}
    >
      <td className="px-5 py-3">
        <p className="font-semibold text-navy text-sm leading-tight">{alert.studentName}</p>
        <p className="text-xs text-slate-500 mt-0.5 truncate max-w-[180px]">{alert.title}</p>
      </td>
      <td className="px-5 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">{alert.certificateId}</td>
      <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">{alert.course}</td>
      <td className="px-5 py-3">
        <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${riskBg(alert.riskLevel)}`}>
          {alert.riskLevel}
        </span>
      </td>
      <td className="px-5 py-3">
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 shrink-0">
            <div className={`h-full rounded-full ${riskBar(alert.riskLevel)}`} style={{ width: `${alert.risk}%` }} />
          </div>
          <span className="text-xs font-semibold text-slate-500 tabular-nums">{alert.risk}</span>
        </div>
      </td>
      <td className="px-5 py-3">
        <div className="flex flex-wrap gap-1">
          {alert.flags.slice(0, 2).map((f, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 whitespace-nowrap">
              <FlagIcon kind={f.kind} />
              {f.text.length > 20 ? f.text.slice(0, 20) + "…" : f.text}
            </span>
          ))}
          {alert.flags.length > 2 && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
              +{alert.flags.length - 2}
            </span>
          )}
          {alert.flags.length === 0 && <span className="text-xs text-slate-400">—</span>}
        </div>
      </td>
      <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">{fmtDate(alert.issuedAt)}</td>
      <td className="px-5 py-3">
        <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
          alert.status === "Resolved"
            ? "bg-emerald-50 text-emerald-700 border-emerald-100"
            : "bg-amber-50 text-amber-700 border-amber-100"
        }`}>
          {alert.status}
        </span>
      </td>
    </tr>
  );
}

/* ── split list row ── */
function SplitRow({ alert, selected, onClick }: { alert: FraudAlert; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={`w-full border-t border-slate-100 px-4 py-3.5 text-left transition-colors ${
        selected ? "bg-[#EAF1FF]/60 shadow-[inset_3px_0_0_#0050F5]" : "hover:bg-slate-50/80"
      }`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-navy">{alert.studentName}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">{alert.title}</p>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${riskBg(alert.riskLevel)}`}>
          {alert.riskLevel}
        </span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-400">
        <span className="truncate font-mono font-medium text-slate-500">{alert.certificateId}</span>
        <span className="shrink-0 font-semibold tabular-nums">{alert.risk}/100</span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${riskBar(alert.riskLevel)}`} style={{ width: `${alert.risk}%` }} />
      </div>
      {alert.flags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {alert.flags.slice(0, 2).map((f, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
              <FlagIcon kind={f.kind} />
              {f.text.length > 26 ? f.text.slice(0, 26) + "…" : f.text}
            </span>
          ))}
          {alert.flags.length > 2 && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
              +{alert.flags.length - 2}
            </span>
          )}
        </div>
      )}
    </button>
  );
}

/* ══════════════════════════════════════════════════════
   MAIN PAGE
   ══════════════════════════════════════════════════════ */
export default function FraudAlerts() {
  const { getToken } = useAuth();
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [tab, setTab] = useState<Tab>("All");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const [failed, revoked, pending] = await Promise.all([
        listCertificates(token, { search: "", status: "registration_failed", page: 1, pageSize: 500 }),
        listCertificates(token, { search: "", status: "revoked", page: 1, pageSize: 500 }),
        listCertificates(token, { search: "", status: "revocation_pending", page: 1, pageSize: 500 }),
      ]);
      const seen = new Set<string>();
      const all: CertificateRecord[] = [];
      for (const cert of [...failed.certificates, ...revoked.certificates, ...pending.certificates]) {
        if (!seen.has(cert.certificateId) && isFlagged(cert)) {
          seen.add(cert.certificateId);
          all.push(cert);
        }
      }
      const sorted = all.map(toAlert).sort((a, b) => b.risk - a.risk);
      setAlerts(sorted);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load fraud alerts.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load, retry]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return alerts.filter((a) => {
      const matchesTab =
        tab === "All" ? true :
        tab === "Resolved" ? a.status === "Resolved" :
        tab === "High Risk" ? a.riskLevel === "High" :
        tab === "Medium Risk" ? a.riskLevel === "Medium" :
        a.riskLevel === "Low";
      const matchesSearch = !q ||
        a.certificateId.toLowerCase().includes(q) ||
        a.studentName.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        a.course.toLowerCase().includes(q);
      return matchesTab && matchesSearch;
    });
  }, [alerts, tab, search]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const selectedAlert = alerts.find((a) => a.id === selectedId) ?? null;

  const counts = useMemo(() => ({
    total: alerts.length,
    high: alerts.filter((a) => a.riskLevel === "High").length,
    medium: alerts.filter((a) => a.riskLevel === "Medium").length,
    low: alerts.filter((a) => a.riskLevel === "Low").length,
    resolved: alerts.filter((a) => a.status === "Resolved").length,
  }), [alerts]);

  function handleTabClick(t: Tab) { setTab(t); setPage(1); }
  function handleSelectAlert(id: string) { setSelectedId(id); setModalOpen(true); }

  const selectedIndex = filtered.findIndex((a) => a.id === selectedId);
  function handlePrev() {
    if (selectedIndex > 0) setSelectedId(filtered[selectedIndex - 1].id);
  }
  function handleNext() {
    if (selectedIndex < filtered.length - 1) setSelectedId(filtered[selectedIndex + 1].id);
  }

  function renderToolbar() {
    return (
      <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <TabBar active={tab} onChange={handleTabClick} />
          <div className="flex items-center gap-2">
            <label className="relative block flex-1 sm:w-64 sm:flex-none">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search student, certificate, course…"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-sm text-navy outline-none transition focus:border-brand/50 focus:ring-2 focus:ring-brand/10"
              />
            </label>
            <button type="button" onClick={() => setRetry((v) => v + 1)} disabled={loading}
              aria-label="Refresh"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40 transition-colors">
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  function renderPagination() {
    if (filtered.length <= PAGE_SIZE) return null;
    return (
      <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
        <p className="text-xs text-slate-500">
          {`Showing ${(currentPage - 1) * PAGE_SIZE + 1}–${Math.min(currentPage * PAGE_SIZE, filtered.length)} of ${filtered.length} alerts`}
        </p>
        <div className="flex items-center gap-2">
          <button type="button" disabled={currentPage === 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
            <ChevronLeft size={13} /> Prev
          </button>
          <span className="text-xs font-medium text-slate-500 tabular-nums">{currentPage} / {pageCount}</span>
          <button type="button" disabled={currentPage === pageCount}
            onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
            Next <ChevronRight size={13} />
          </button>
        </div>
      </div>
    );
  }

  function renderEmpty() {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <ShieldCheck size={32} className="text-slate-300" />
        <p className="mt-3 text-sm font-semibold text-navy">No alerts found</p>
        <p className="mt-1 text-xs text-slate-400">
          {search.trim() ? "Try a different search term." : "No flagged certificates in this category."}
        </p>
      </div>
    );
  }

  return (
    <div className="font-figtree space-y-4">

      {/* summary cards */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Alert summary">
        <SummaryCard label="Total flagged" value={loading ? "—" : counts.total} icon={Activity} tone="blue"
          active={tab === "All"} onClick={() => handleTabClick("All")} />
        <SummaryCard label="High risk" value={loading ? "—" : counts.high} icon={ShieldAlert} tone="rose"
          active={tab === "High Risk"} onClick={() => handleTabClick("High Risk")} />
        <SummaryCard label="Medium risk" value={loading ? "—" : counts.medium} icon={AlertTriangle} tone="amber"
          active={tab === "Medium Risk"} onClick={() => handleTabClick("Medium Risk")} />
        <SummaryCard label="Low risk" value={loading ? "—" : counts.low} icon={ShieldCheck} tone="emerald"
          active={tab === "Low Risk"} onClick={() => handleTabClick("Low Risk")} />
        <SummaryCard label="Resolved" value={loading ? "—" : counts.resolved} icon={CheckCircle2} tone="blue"
          active={tab === "Resolved"} onClick={() => handleTabClick("Resolved")} />
      </section>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
          <button type="button" onClick={() => setRetry((v) => v + 1)} className="ml-auto font-semibold underline">Retry</button>
        </div>
      )}

      {/* table */}
      <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
        {renderToolbar()}
        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-brand" /></div>
        ) : visible.length === 0 ? renderEmpty() : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead>
                <tr className="bg-[#EAF1FF]">
                  <th className="px-5 py-3 text-xs font-semibold text-navy">Student / Title</th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">Certificate ID</th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">Course</th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">Risk Level</th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">Score</th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">Flags</th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">Issued</th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">Status</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((a) => (
                  <TableRow key={a.id} alert={a} selected={selectedId === a.id} onClick={() => handleSelectAlert(a.id)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {renderPagination()}
      </div>

      {/* modal */}
      {modalOpen && selectedAlert && (
        <AlertModal
          alert={selectedAlert}
          onClose={() => { setModalOpen(false); setSelectedId(null); }}
          onPrev={handlePrev}
          onNext={handleNext}
          hasPrev={selectedIndex > 0}
          hasNext={selectedIndex < filtered.length - 1}
        />
      )}

      <p className="text-center text-xs text-slate-400">
        Alerts are derived from blockchain registration failures, revocations, and integrity anomalies in your issued certificates.
      </p>
    </div>
  );
}
