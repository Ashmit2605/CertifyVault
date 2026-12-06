import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import {
  ArrowLeft,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { PageHeader } from "../../../Pages/IssuerDashLayout/IssuerDashLayout";
import {
  createIssuerRecipientRecord,
  listIssuerRecipients,
  listRecipientCertificates,
  type IssuerRecipient,
  type RecipientCertificate,
} from "../../../utils/issuerLifecycleApi";
import {
  getCertificate,
  type CertificateRecord,
} from "../../../utils/certificateApi";

/* ─── helpers ─────────────────────────────────────────────────── */

function fmtDate(value: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

const STATUS_STYLES: Record<string, string> = {
  issued: "bg-emerald-50 text-emerald-700",
  pending_registration: "bg-amber-50 text-amber-700",
  registration_failed: "bg-rose-50 text-rose-600",
  revocation_pending: "bg-orange-50 text-orange-700",
  revoked: "bg-slate-100 text-slate-500",
  expired: "bg-slate-100 text-slate-400",
};

function StatusPill({ status }: { status: string }) {
  const label = status.replace(/_/g, " ");
  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${STATUS_STYLES[status] ?? "bg-slate-100 text-slate-500"}`}
    >
      {label}
    </span>
  );
}

function EmailBadge({ verified }: { verified: boolean }) {
  return verified ? (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
      <BadgeCheck size={13} /> Verified
    </span>
  ) : (
    <span className="text-xs text-slate-400">Unverified</span>
  );
}

/* ─── add-recipient modal ──────────────────────────────────────── */

interface AddRecipientModalProps {
  onClose: () => void;
  onAdded: () => void;
}

function AddRecipientModal({ onClose, onAdded }: AddRecipientModalProps) {
  const { getToken } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => { nameRef.current?.focus(); }, []);

  const canSubmit = name.trim().length > 0;

  const handleSubmit = async () => {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await createIssuerRecipientRecord(token, {
        recipientName: name.trim(),
        email: email.trim() || null,
        institutionReference: ref.trim() || null,
      });
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Recipient could not be created.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h3 className="font-bold text-navy text-base">Add Recipient</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-navy transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3.5">
          <div>
            <label className="text-xs font-semibold text-navy">Full name *</label>
            <input
              ref={nameRef}
              value={name}
              maxLength={255}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aditi Rao"
              className="w-full mt-1.5 px-3 py-2.5 rounded-lg bg-brand-light text-sm text-navy outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-navy">Email (optional)</label>
            <input
              type="email"
              value={email}
              maxLength={320}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@example.edu"
              className="w-full mt-1.5 px-3 py-2.5 rounded-lg bg-brand-light text-sm text-navy outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-navy">Institution reference (optional)</label>
            <input
              value={ref}
              maxLength={255}
              onChange={(e) => setRef(e.target.value)}
              placeholder="e.g. STU-2026-041"
              className="w-full mt-1.5 px-3 py-2.5 rounded-lg bg-brand-light text-sm text-navy outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          <button
            disabled={!canSubmit || busy}
            onClick={() => void handleSubmit()}
            className="w-full mt-1 py-2.5 rounded-lg text-sm font-semibold transition-colors bg-brand text-white hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {busy && <Loader2 size={15} className="animate-spin" />}
            {busy ? "Adding…" : "Add Recipient"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── recipients list page ─────────────────────────────────────── */

export default function Students() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [recipients, setRecipients] = useState<IssuerRecipient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [showAdd, setShowAdd] = useState(false);
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(recipients.length / pageSize));
  const visibleRecipients = recipients.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );

  const load = async (search?: string) => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      setRecipients(await listIssuerRecipients(token, search));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Recipients could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  // debounced search
  useEffect(() => {
    const id = window.setTimeout(() => { void load(query.trim() || undefined); }, 300);
    return () => window.clearTimeout(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      <PageHeader
        title="Recipients"
        description="Manage credential recipients. Each recipient can hold one or more certificates."
        action={{ label: "Add Recipient", icon: <UserPlus size={15} />, onClick: () => setShowAdd(true) }}
      />

      <div className="p-6">
        <div className="flex flex-wrap items-center gap-3 mb-5">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={15} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name or reference…"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-brand-light text-sm text-navy outline-none focus:ring-2 focus:ring-brand/40"
            />
          </div>
          <button
            onClick={() => void load(query.trim() || undefined)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-600 hover:bg-slate-50 transition-colors"
            aria-label="Refresh"
          >
            <RefreshCw size={14} />
          </button>
        </div>

        {error && (
          <p role="alert" className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </p>
        )}

        <div className="rounded-xl border border-slate-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-brand-light">
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Name</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Email</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Reference</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Added</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy"></th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="text-center py-12">
                      <Loader2 size={20} className="animate-spin text-brand mx-auto" />
                    </td>
                  </tr>
                ) : recipients.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-10 text-sm text-slate-400">
                      {query ? "No recipients match your search." : "No recipients yet. Add one to get started."}
                    </td>
                  </tr>
                ) : (
                  visibleRecipients.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50/50 transition-colors">
                      <td className="px-5 py-3.5 font-semibold text-navy whitespace-nowrap">{r.recipientName}</td>
                      <td className="px-5 py-3.5">
                        {r.email ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="flex items-center gap-1.5 text-slate-600">
                              <Mail size={12} className="text-slate-400 shrink-0" />
                              {r.email}
                            </span>
                            <EmailBadge verified={!!r.emailVerifiedAt} />
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-500 font-mono text-xs">
                        {r.institutionReference ?? "—"}
                      </td>
                      <td className="px-5 py-3.5 text-slate-400 text-xs whitespace-nowrap">
                        {fmtDate(r.createdAt)}
                      </td>
                      <td className="px-5 py-3.5">
                        <button
                          onClick={() => navigate(`/issuerdashboard/students/${r.id}`)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold bg-brand-light text-brand hover:bg-brand/10 transition-colors"
                        >
                          <FileCheck2 size={13} /> Certificates
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {!loading && recipients.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              Showing {(page - 1) * pageSize + 1}–
              {Math.min(page * pageSize, recipients.length)} of{" "}
              {recipients.length} recipients
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={page === 1}
                aria-label="Previous page"
                className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="min-w-[5rem] text-center text-xs text-slate-500">
                Page {page} of {pageCount}
              </span>
              <button
                type="button"
                onClick={() =>
                  setPage((current) => Math.min(pageCount, current + 1))
                }
                disabled={page === pageCount}
                aria-label="Next page"
                className="rounded-lg border border-slate-200 p-2 text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {showAdd && (
        <AddRecipientModal
          onClose={() => setShowAdd(false)}
          onAdded={() => {
            setPage(1);
            void load(query.trim() || undefined);
          }}
        />
      )}
    </div>
  );
}

/* ─── certificate history page ─────────────────────────────────── */

export function StudentCertificateHistory() {
  const { recipientId } = useParams<{ recipientId: string }>();
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [recipient, setRecipient] = useState<IssuerRecipient | null>(null);
  const [certs, setCerts] = useState<RecipientCertificate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedCertificate, setSelectedCertificate] =
    useState<CertificateRecord | null>(null);
  const [requestedCertificateId, setRequestedCertificateId] =
    useState<string | null>(null);
  const [certificateDetailsLoading, setCertificateDetailsLoading] =
    useState(false);
  const [certificateDetailsError, setCertificateDetailsError] = useState("");
  const certificateRequestId = useRef(0);

  useEffect(() => {
    const id = Number(recipientId);
    if (!Number.isInteger(id) || id < 1) {
      setError("Invalid recipient.");
      setLoading(false);
      return;
    }
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const [allRecipients, certificates] = await Promise.all([
          listIssuerRecipients(token),
          listRecipientCertificates(token, id),
        ]);
        const found = allRecipients.find((r) => r.id === id) ?? null;
        setRecipient(found);
        setCerts(certificates);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Data could not be loaded.");
      } finally {
        setLoading(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipientId]);

  const openCertificate = async (certificateId: string) => {
    const requestId = ++certificateRequestId.current;
    setRequestedCertificateId(certificateId);
    setSelectedCertificate(null);
    setCertificateDetailsError("");
    setCertificateDetailsLoading(true);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const certificate = await getCertificate(token, certificateId);
      if (requestId === certificateRequestId.current) {
        setSelectedCertificate(certificate);
      }
    } catch (loadError) {
      if (requestId === certificateRequestId.current) {
        setCertificateDetailsError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load certificate details.",
        );
      }
    } finally {
      if (requestId === certificateRequestId.current) {
        setCertificateDetailsLoading(false);
      }
    }
  };

  const closeCertificateDetails = () => {
    certificateRequestId.current += 1;
    setRequestedCertificateId(null);
    setSelectedCertificate(null);
    setCertificateDetailsError("");
    setCertificateDetailsLoading(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={24} className="animate-spin text-brand" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-8">
        <p className="text-sm text-rose-600">{error}</p>
        <button
          onClick={() => navigate("/issuerdashboard/students")}
          className="mt-4 flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy transition-colors"
        >
          <ArrowLeft size={15} /> Back to Recipients
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      <PageHeader
        title={recipient?.recipientName ?? "Recipient"}
        description={recipient?.institutionReference ? `Ref: ${recipient.institutionReference}` : "Certificate history"}
      />

      <div className="p-6">
        <button
          onClick={() => navigate("/issuerdashboard/students")}
          className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy mb-5 transition-colors"
        >
          <ArrowLeft size={15} /> Back to Recipients
        </button>

        {recipient && (
          <div className="flex flex-wrap items-center gap-5 mb-6 rounded-xl bg-brand-light px-5 py-4">
            {recipient.email && (
              <div className="flex items-center gap-2 text-sm text-navy">
                <Mail size={14} className="text-brand shrink-0" />
                <span>{recipient.email}</span>
                <EmailBadge verified={!!recipient.emailVerifiedAt} />
              </div>
            )}
            {recipient.institutionReference && (
              <span className="text-xs font-mono text-slate-500 bg-white border border-slate-200 rounded px-2 py-1">
                {recipient.institutionReference}
              </span>
            )}
            <span className="text-xs text-slate-400 ml-auto">
              Added {fmtDate(recipient.createdAt)}
            </span>
          </div>
        )}

        <div className="rounded-xl border border-slate-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-brand-light">
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Certificate ID</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Title</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Type</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Issue date</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy">Status</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-navy"></th>
                </tr>
              </thead>
              <tbody>
                {certs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-10 text-sm text-slate-400">
                      No certificates issued to this recipient yet.
                    </td>
                  </tr>
                ) : (
                  certs.map((c) => (
                    <tr key={c.id} className="border-t border-slate-100 hover:bg-slate-50/50 transition-colors">
                      <td className="px-5 py-3.5 font-mono text-xs text-navy">{c.certificateId}</td>
                      <td className="px-5 py-3.5 font-semibold text-navy">{c.title}</td>
                      <td className="px-5 py-3.5 text-slate-500 capitalize">{c.certificateType}</td>
                      <td className="px-5 py-3.5 text-slate-500 whitespace-nowrap">{fmtDate(c.issueDate)}</td>
                      <td className="px-5 py-3.5">
                        <StatusPill status={c.status} />
                      </td>
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => void openCertificate(c.certificateId)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold bg-brand-light text-brand hover:bg-brand/10 transition-colors"
                        >
                          <FileCheck2 size={13} /> View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {certs.length > 0 && (
          <p className="mt-3 text-xs text-slate-400">{certs.length} certificate{certs.length !== 1 ? "s" : ""}</p>
        )}
      </div>

      {requestedCertificateId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          onClick={closeCertificateDetails}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-certificate-details-title"
            className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-2xl bg-white p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="student-certificate-details-title"
                  className="text-lg font-semibold text-navy"
                >
                  {selectedCertificate
                    ? "Certificate details"
                    : certificateDetailsError
                      ? "Unable to load certificate"
                      : "Loading certificate…"}
                </h2>
                <p className="mt-1 break-all text-sm text-slate-500">
                  {requestedCertificateId}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close certificate details"
                onClick={closeCertificateDetails}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            {selectedCertificate ? (
              <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Student</dt>
                  <dd className="font-medium text-navy">{selectedCertificate.studentName}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Title</dt>
                  <dd className="font-medium text-navy">{selectedCertificate.title}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Course</dt>
                  <dd className="font-medium text-navy">{selectedCertificate.course}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Issue date</dt>
                  <dd className="font-medium text-navy">{fmtDate(selectedCertificate.issueDate)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Lifecycle status</dt>
                  <dd className="font-medium capitalize text-navy">
                    {selectedCertificate.status.replaceAll("_", " ")}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Blockchain status</dt>
                  <dd className="font-medium capitalize text-navy">
                    {selectedCertificate.registrationStatus}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">SHA-256 of final PDF</dt>
                  <dd className="break-all font-mono text-xs text-navy">
                    {selectedCertificate.certificateHash}
                  </dd>
                </div>
                {selectedCertificate.blockchainTxHash && (
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Blockchain transaction</dt>
                    <dd className="break-all font-mono text-xs text-navy">
                      {selectedCertificate.blockchainTxHash}
                    </dd>
                  </div>
                )}
              </dl>
            ) : certificateDetailsLoading ? (
              <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
                <Loader2 size={16} className="animate-spin" />
                Loading certificate details…
              </div>
            ) : (
              <p role="alert" className="py-6 text-sm text-rose-700">
                {certificateDetailsError}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
