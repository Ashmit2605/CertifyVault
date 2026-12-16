import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FileCheck2,
  Files,
  Loader2,
  RefreshCw,
  Search,
  ShieldOff,
  X,
} from "lucide-react";
import { PageHeader } from "../../../Pages/IssuerDashLayout/IssuerDashLayout";
import {
  getCertificate,
  listCertificates,
  retryRevocation,
  revokeCertificate,
  type CertificateRecord,
  type CertificateStatus,
} from "../../../utils/certificateApi";

const REVOKE_REASONS = [
  "Incorrect information",
  "Certificate issued in error",
  "Fraud identified",
  "Duplicate certificate",
  "Student disciplinary or legal reason",
];

const PAGE_SIZE = 100;
const DISPLAY_PAGE_SIZE = 10;
const TABS = ["Active Certificates", "Revoked"] as const;
type Tab = (typeof TABS)[number];
type RevocationListStatus = Extract<CertificateStatus, "issued" | "revocation_pending" | "revoked">;

async function listAllByStatus(token: string, status: RevocationListStatus) {
  const certificates: CertificateRecord[] = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    const result = await listCertificates(token, {
      search: "",
      status,
      page,
      pageSize: PAGE_SIZE,
    });
    if (result.certificates.length === 0) break;
    certificates.push(...result.certificates);
    hasMore = certificates.length < result.pagination.total;
    page += 1;
  }

  return certificates;
}

function formatDate(value: string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

function Tabs({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  return (
    <div role="tablist" aria-label="Certificate revocation status" className="flex w-fit gap-1 rounded-xl bg-brand-light p-1">
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          aria-selected={active === tab}
          onClick={() => onChange(tab)}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${active === tab ? "bg-brand text-white" : "text-navy hover:bg-white/60"
            }`}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}

export default function Revocations() {
  const { getToken } = useAuth();
  const [records, setRecords] = useState<CertificateRecord[]>([]);
  const [tab, setTab] = useState<Tab>("Active Certificates");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedCertificateId, setSelectedCertificateId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const [issued, pending, revoked] = await Promise.all([
        listAllByStatus(token, "issued"),
        listAllByStatus(token, "revocation_pending"),
        listAllByStatus(token, "revoked"),
      ]);
      setRecords([...issued, ...pending, ...revoked]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Certificates could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadRecords(), 0);
    return () => window.clearTimeout(timer);
  }, [loadRecords]);

  const rows = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return records
      .filter((record) =>
        tab === "Active Certificates"
          ? record.status === "issued" || record.status === "revocation_pending"
          : record.status === "revoked",
      )
      .filter((record) =>
        [
          record.certificateId,
          record.studentName,
          record.title,
          record.course,
          record.revocationReason,
        ].some((value) => value?.toLowerCase().includes(normalizedSearch)),
      );
  }, [records, search, tab]);
  const pageCount = Math.max(1, Math.ceil(rows.length / DISPLAY_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = rows.slice(
    (currentPage - 1) * DISPLAY_PAGE_SIZE,
    currentPage * DISPLAY_PAGE_SIZE,
  );
  const summaryCards = [
    {
      label: "Total certificates",
      value: records.length,
      icon: Files,
      tone: "bg-blue-50 text-brand",
    },
    {
      label: "Issued",
      value: records.filter((record) => record.status === "issued").length,
      icon: FileCheck2,
      tone: "bg-emerald-50 text-emerald-600",
    },
    {
      label: "Revocation pending",
      value: records.filter((record) => record.status === "revocation_pending").length,
      icon: Clock3,
      tone: "bg-amber-50 text-amber-600",
    },
    {
      label: "Revoked",
      value: records.filter((record) => record.status === "revoked").length,
      icon: ShieldOff,
      tone: "bg-rose-50 text-rose-600",
    },
  ];

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
      <PageHeader title="Revocations" description="Revoke certificates and track those awaiting or completing withdrawal." />

      <div className="p-6">
        <section aria-label="Revocation summary" className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {summaryCards.map(({ label, value, icon: Icon, tone }) => (
            <article key={label} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white p-4 shadow-sm">
              <div>
                <p className="text-sm font-medium text-slate-500">{label}</p>
                <p className="mt-1 text-2xl font-bold tracking-tight text-navy">{value}</p>
              </div>
              <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${tone}`}>
                <Icon size={19} />
              </span>
            </article>
          ))}
        </section>

        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="relative block w-full min-w-0 sm:flex-1 sm:max-w-[44rem]">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              placeholder="Search certificate or student"
              aria-label="Search certificates"
              className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-navy outline-none focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
          </label>
          <div className="shrink-0">
            <Tabs active={tab} onChange={(nextTab) => { setTab(nextTab); setPage(1); }} />
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <AlertTriangle size={17} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-100">
          {loading ? (
            <div className="flex justify-center p-12"><Loader2 className="h-6 w-6 animate-spin text-brand" aria-label="Loading certificates" /></div>
          ) : rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">
              {search.trim() ? "No certificates match your search." : "No certificates in this list."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead>
                  <tr className="bg-brand-light">
                    <th scope="col" className="px-5 py-3 text-xs font-semibold text-navy">Certificate ID</th>
                    <th scope="col" className="px-5 py-3 text-xs font-semibold text-navy">Student</th>
                    {tab === "Active Certificates" ? (
                      <>
                        <th scope="col" className="px-5 py-3 text-xs font-semibold text-navy">Issued on</th>
                        <th scope="col" className="px-5 py-3 text-xs font-semibold text-navy">Status</th>
                      </>
                    ) : (
                      <>
                        <th scope="col" className="px-5 py-3 text-xs font-semibold text-navy">Reason</th>
                        <th scope="col" className="px-5 py-3 text-xs font-semibold text-navy">Status</th>
                      </>
                    )}
                    <th scope="col" className="px-5 py-3 text-right text-xs font-semibold text-navy">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((record) => (
                    <tr key={record.id} className="border-t border-slate-100">
                      <td className="px-5 py-3.5 font-semibold text-navy">{record.certificateId}</td>
                      <td className="px-5 py-3.5 text-slate-600">
                        <span className="font-medium text-navy">{record.studentName}</span>
                        <span className="mt-0.5 block text-xs text-slate-500">{record.title}</span>
                      </td>
                      {tab === "Active Certificates" ? (
                        <>
                          <td className="px-5 py-3.5 text-slate-500">{formatDate(record.issuedAt ?? record.issueDate)}</td>
                          <td className="px-5 py-3.5">
                            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${record.status === "revocation_pending" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
                              {record.status === "revocation_pending" ? "Revocation pending" : "Issued"}
                            </span>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="max-w-sm px-5 py-3.5 text-slate-600">{record.revocationReason ?? "Reason not available"}</td>
                          <td className="px-5 py-3.5">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-600">
                              <Ban size={12} /> Revoked
                            </span>
                          </td>
                        </>
                      )}
                      <td className="px-5 py-3.5 text-right">
                        {record.status === "issued" ? (
                          <button
                            type="button"
                            onClick={() => setSelectedCertificateId(record.certificateId)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-100"
                          >
                            <Ban size={13} /> Revoke
                          </button>
                        ) : record.status === "revocation_pending" ? (
                          <button
                            type="button"
                            onClick={() => setSelectedCertificateId(record.certificateId)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-100"
                          >
                            <RefreshCw size={13} /> Check status
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Complete</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {!loading && rows.length > 0 && (
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500">
              Showing {(currentPage - 1) * DISPLAY_PAGE_SIZE + 1}–{Math.min(currentPage * DISPLAY_PAGE_SIZE, rows.length)} of {rows.length} certificates
            </p>
            <nav aria-label="Certificate revocation pagination" className="flex items-center justify-between gap-2 sm:justify-end">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setPage((previousPage) => Math.max(1, previousPage - 1))}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
              >
                Previous
              </button>
              <span aria-live="polite" className="min-w-20 text-center text-xs font-medium text-slate-500">
                Page {currentPage} of {pageCount}
              </span>
              <button
                type="button"
                disabled={currentPage === pageCount}
                onClick={() => setPage((previousPage) => Math.min(pageCount, previousPage + 1))}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
              >
                Next
              </button>
            </nav>
          </div>
        )}
      </div>
      {selectedCertificateId && (
        <RevocationDialog
          certificateId={selectedCertificateId}
          onClose={() => setSelectedCertificateId(null)}
          onUpdated={(updated) => {
            setRecords((currentRecords) =>
              currentRecords.map((record) =>
                record.certificateId === updated.certificateId ? updated : record,
              ),
            );
          }}
        />
      )}
    </div>
  );
}

export function RevokeCertificate() {
  const { certId } = useParams();
  const navigate = useNavigate();
  if (!certId) {
    return <p className="text-sm text-slate-500">Certificate ID is missing.</p>;
  }
  return (
    <RevocationDialog
      certificateId={certId}
      onClose={() => navigate("/issuerdashboard/revocations")}
      onUpdated={() => undefined}
    />
  );
}

function RevocationDialog({
  certificateId,
  onClose,
  onUpdated,
}: {
  certificateId: string;
  onClose: () => void;
  onUpdated: (certificate: CertificateRecord) => void;
}) {
  const { getToken } = useAuth();
  const [record, setRecord] = useState<CertificateRecord | null>(null);
  const [reason, setReason] = useState(REVOKE_REASONS[0]);
  const [notes, setNotes] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadCertificate = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      setRecord(await getCertificate(token, certificateId));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Certificate could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [certificateId, getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadCertificate(), 0);
    return () => window.clearTimeout(timer);
  }, [loadCertificate]);

  const fullReason = notes.trim() ? `${reason}: ${notes.trim()}` : reason;
  const alreadyRevoked = record?.status === "revoked";
  const revocationPending = record?.status === "revocation_pending";

  const handleConfirm = async () => {
    if (!record) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const updated = await revokeCertificate(token, record.certificateId, fullReason);
      setRecord(updated);
      onUpdated(updated);
      setNotice(
        updated.status === "revoked"
          ? "Certificate revocation confirmed on the blockchain."
          : "Revocation submitted and awaiting blockchain confirmation.",
      );
      setConfirmOpen(false);
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Certificate could not be revoked.");
    } finally {
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    if (!record) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const updated = await retryRevocation(token, record.certificateId);
      setRecord(updated);
      onUpdated(updated);
      setNotice(
        updated.status === "revoked"
          ? "Certificate revocation confirmed on the blockchain."
          : "Revocation is still awaiting blockchain confirmation.",
      );
    } catch (retryError) {
      setError(retryError instanceof Error ? retryError.message : "Revocation status could not be checked.");
    } finally {
      setBusy(false);
    }
  };

  const steps = [
    { label: "Certificate loaded", done: !!record },
    { label: "Revocation submitted", done: revocationPending || alreadyRevoked },
    { label: "Blockchain confirmation", done: alreadyRevoked },
    { label: "Verification reflects revoked status", done: alreadyRevoked },
  ];

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-navy/45 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="revoke-dialog-title"
        className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div>
            <h2 id="revoke-dialog-title" className="text-xl font-bold text-navy">
              {record ? `Certificate ${record.certificateId}` : "Certificate revocation"}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {record ? `Manage revocation for ${record.studentName}` : "Loading certificate details"}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close revocation dialog"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-navy disabled:opacity-50"
          >
            <X size={19} />
          </button>
        </header>

        <div className="max-h-[calc(90vh-80px)] overflow-y-auto p-5 sm:p-6">
          {loading ? (
            <div className="flex justify-center p-12"><Loader2 className="h-6 w-6 animate-spin text-brand" aria-label="Loading certificate" /></div>
          ) : !record ? (
            <div>
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {error || "The selected certificate could not be loaded."}
              </p>
              <button
                type="button"
                onClick={() => void loadCertificate()}
                className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw size={15} /> Try again
              </button>
            </div>
          ) : (
            <>
              {error && <p role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
              {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

              {alreadyRevoked ? (
                <div className="flex items-start gap-3 rounded-xl border border-rose-100 bg-rose-50 p-5">
                  <ShieldOff size={20} className="mt-0.5 shrink-0 text-rose-500" />
                  <div>
                    <p className="font-semibold text-rose-700">This certificate has been revoked.</p>
                    <p className="mt-1 text-sm text-rose-600">{record.revocationReason ?? "No reason recorded."}</p>
                  </div>
                </div>
              ) : revocationPending ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
                  <p className="font-semibold text-amber-800">Revocation is awaiting blockchain confirmation.</p>
                  <p className="mt-1 text-sm text-amber-700">Check the transaction status or retry if the submission failed.</p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRetry()}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                    {busy ? "Checking..." : "Check / retry revocation"}
                  </button>
                </div>
              ) : record.status === "issued" ? (
                <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
                  <div className="space-y-4">
                    <div className="rounded-xl bg-brand-light p-4">
                      <p className="font-semibold text-navy">{record.title}</p>
                      <p className="mt-1 text-sm text-slate-600">{record.studentName} · {record.course}</p>
                      <p className="mt-1 text-xs text-slate-500">Issued {formatDate(record.issuedAt ?? record.issueDate)}</p>
                    </div>
                    <label className="block text-xs font-semibold text-navy">
                      Reason for revocation
                      <span className="relative mt-1.5 block">
                        <select
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                          disabled={busy}
                          className="w-full appearance-none rounded-lg bg-brand-light py-2.5 pl-3 pr-9 text-sm font-normal text-navy outline-none focus:ring-4 focus:ring-brand/10"
                        >
                          {REVOKE_REASONS.map((item) => <option key={item} value={item}>{item}</option>)}
                        </select>
                        <ChevronDown size={15} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      </span>
                    </label>
                    <label className="block text-xs font-semibold text-navy">
                      Additional details <span className="font-normal text-slate-500">(optional)</span>
                      <textarea
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                        disabled={busy}
                        maxLength={900}
                        rows={3}
                        placeholder="Add context for the revocation audit log."
                        className="mt-1.5 w-full resize-y rounded-lg bg-brand-light px-3 py-2.5 text-sm font-normal text-navy outline-none focus:ring-4 focus:ring-brand/10"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmOpen(true)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-rose-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-50"
                    >
                      <Ban size={16} /> Revoke certificate
                    </button>
                  </div>

                  <div className="h-fit rounded-xl bg-brand-light p-5">
                    <h2 className="mb-4 text-xs font-bold text-navy">REVOCATION STATUS</h2>
                    {steps.map((step, index) => (
                      <div key={step.label} className="flex items-start gap-3">
                        <div className="flex flex-col items-center">
                          <div className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${step.done ? "border-brand bg-brand" : "border-slate-200 bg-white"}`}>
                            {step.done && <CheckCircle2 size={13} className="text-white" />}
                          </div>
                          {index < steps.length - 1 && <div className="h-[30px] w-0.5 bg-slate-200" />}
                        </div>
                        <p className={`pt-px text-sm font-medium ${step.done ? "text-navy" : "text-slate-400"}`}>{step.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
                  This certificate is not in a state that can be revoked. Current status: {record.status.replaceAll("_", " ")}.
                </p>
              )}
            </>
          )}
        </div>

        {confirmOpen && record && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-navy/45 p-4 backdrop-blur-sm">
            <section role="dialog" aria-modal="true" aria-labelledby="confirm-revoke-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <h2 id="confirm-revoke-title" className="text-base font-bold text-navy">Revoke {record.certificateId}?</h2>
              <p className="mb-5 mt-2 text-sm text-slate-500">
                This action cannot be undone. The revocation will take effect after blockchain confirmation.
                <span className="mt-2 block"><strong>Reason:</strong> {fullReason}</span>
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmOpen(false)}
                  className="rounded-lg bg-brand-light px-4 py-2 text-sm font-semibold text-navy disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirm()}
                  className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {busy && <Loader2 size={15} className="animate-spin" />}
                  {busy ? "Submitting..." : "Confirm revocation"}
                </button>
              </div>
            </section>
          </div>
        )}
      </section>
    </div>
  );
}
