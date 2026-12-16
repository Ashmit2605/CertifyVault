import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  CheckCircle2,
  CircleAlert,
  Eye,
  Loader2,
  Mail,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import {
  downloadCertificate,
} from "../../../utils/certificateApi";
import {
  createIssuerRecipientRecord,
  attestAndInviteBulkImport,
  listIssuerRecipientCertificateGroups,
  listIssuerRecipients,
  queueIssuerClaimInvitation,
  verifyIssuerRecipientRecord,
  type IssuerBulkCertificate,
  type IssuerCertificateRecipient,
  type IssuerRecipient,
} from "../../../utils/issuerLifecycleApi";

type RecipientFilter = "all" | "attested" | "pending" | "no-email";
type RecipientView = "recipients" | "individual" | "bulk";
type BulkImportGroup = {
  jobId: number;
  jobCreatedAt: string;
  jobStatus: string;
  certificates: IssuerBulkCertificate[];
};

const inputClassName =
  "mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-navy outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10";

export default function IssuerRecipients() {
  const { getToken } = useAuth();
  const [recipients, setRecipients] = useState<IssuerRecipient[]>([]);
  const [activeView, setActiveView] = useState<RecipientView>("recipients");
  const [individualCertificates, setIndividualCertificates] = useState<IssuerCertificateRecipient[]>([]);
  const [bulkCertificates, setBulkCertificates] = useState<IssuerBulkCertificate[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [reference, setReference] = useState("");
  const [evidence, setEvidence] = useState("");
  const [confirmContact, setConfirmContact] = useState(false);
  const [query, setQuery] = useState("");
  const [individualQuery, setIndividualQuery] = useState("");
  const [bulkQuery, setBulkQuery] = useState("");
  const [viewingBulkQuery, setViewingBulkQuery] = useState("");
  const [filter, setFilter] = useState<RecipientFilter>("all");
  const [page, setPage] = useState(1);
  const [showAddModal, setShowAddModal] = useState(false);
  const [attestingRecipient, setAttestingRecipient] = useState<IssuerRecipient | null>(null);
  const [viewingCertificate, setViewingCertificate] = useState<IssuerCertificateRecipient | null>(null);
  const [certificatePreviewUrl, setCertificatePreviewUrl] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [viewingBulkGroup, setViewingBulkGroup] = useState<BulkImportGroup | null>(null);
  const [attestingBulkJob, setAttestingBulkJob] = useState<number | null>(null);
  const [bulkEvidence, setBulkEvidence] = useState("");
  const [bulkConfirmed, setBulkConfirmed] = useState(false);
  const [bulkBusyJob, setBulkBusyJob] = useState<number | null>(null);
  const [invitingCertificate, setInvitingCertificate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRecipients = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const [items, certificateGroups] = await Promise.all([
        listIssuerRecipients(token),
        listIssuerRecipientCertificateGroups(token),
      ]);
      setError("");
      setRecipients(items);
      setIndividualCertificates(certificateGroups.individualCertificates);
      setBulkCertificates(certificateGroups.bulkCertificates);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Recipient records could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadRecipients(), 0);
    return () => window.clearTimeout(timer);
  }, [loadRecipients]);

  useEffect(() => () => {
    if (certificatePreviewUrl) URL.revokeObjectURL(certificatePreviewUrl);
  }, [certificatePreviewUrl]);

  const filteredRecipients = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return recipients.filter((recipient) => {
      const matchesQuery =
        !normalizedQuery ||
        [recipient.recipientName, recipient.email, recipient.institutionReference]
          .some((value) => value?.toLowerCase().includes(normalizedQuery));
      const matchesFilter =
        filter === "all" ||
        (filter === "attested" && !!recipient.emailVerifiedAt) ||
        (filter === "pending" && !!recipient.email && !recipient.emailVerifiedAt) ||
        (filter === "no-email" && !recipient.email);
      return matchesQuery && matchesFilter;
    });
  }, [filter, query, recipients]);

  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filteredRecipients.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleRecipients = filteredRecipients.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const successfulIndividualCertificates = useMemo(
    () => individualCertificates.filter((certificate) => certificate.status === "issued"),
    [individualCertificates],
  );
  const filteredIndividualCertificates = useMemo(() => {
    const normalizedQuery = individualQuery.trim().toLowerCase();
    return successfulIndividualCertificates.filter((certificate) =>
      [
        certificate.title,
        certificate.certificateId,
        certificate.certificateNumber,
        certificate.recipientName,
        certificate.studentName,
        certificate.email,
        certificate.course,
        certificate.institutionReference,
      ].some((value) => value?.toLowerCase().includes(normalizedQuery)),
    );
  }, [individualQuery, successfulIndividualCertificates]);
  const successfulBulkCertificates = useMemo(
    () => bulkCertificates.filter((certificate) => certificate.status === "issued"),
    [bulkCertificates],
  );
  const bulkImportGroups = useMemo(() => {
    const groups = new Map<number, BulkImportGroup>();
    for (const certificate of successfulBulkCertificates) {
      const group = groups.get(certificate.jobId);
      if (group) {
        group.certificates.push(certificate);
      } else {
        groups.set(certificate.jobId, {
          jobId: certificate.jobId,
          jobCreatedAt: certificate.jobCreatedAt,
          jobStatus: certificate.jobStatus,
          certificates: [certificate],
        });
      }
    }
    return [...groups.values()];
  }, [successfulBulkCertificates]);
  const filteredBulkImportGroups = useMemo(() => {
    const normalizedQuery = bulkQuery.trim().toLowerCase();
    return bulkImportGroups.filter((group) =>
      [
        String(group.jobId),
        group.jobCreatedAt,
        group.jobStatus,
        ...group.certificates.flatMap((certificate) => [
          certificate.title,
          certificate.certificateId,
          certificate.certificateNumber,
          certificate.recipientName,
          certificate.studentName,
          certificate.email,
          certificate.course,
          certificate.institutionReference,
        ]),
      ].some((value) => value?.toLowerCase().includes(normalizedQuery)),
    );
  }, [bulkImportGroups, bulkQuery]);
  const filteredViewingBulkCertificates = useMemo(() => {
    const normalizedQuery = viewingBulkQuery.trim().toLowerCase();
    return (viewingBulkGroup?.certificates ?? []).filter((certificate) =>
      [
        certificate.title,
        certificate.certificateId,
        certificate.certificateNumber,
        certificate.recipientName,
        certificate.studentName,
        certificate.email,
        certificate.course,
        certificate.institutionReference,
      ].some((value) => value?.toLowerCase().includes(normalizedQuery)),
    );
  }, [viewingBulkGroup, viewingBulkQuery]);

  const totalAttested = recipients.filter((recipient) => recipient.emailVerifiedAt).length;
  const pendingAttestation = recipients.filter(
    (recipient) => recipient.email && !recipient.emailVerifiedAt,
  ).length;
  const missingEmail = recipients.filter((recipient) => !recipient.email).length;

  const createRecipient = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await createIssuerRecipientRecord(token, {
        recipientName: name.trim(),
        email: email.trim() || null,
        institutionReference: reference.trim() || null,
      });
      setName("");
      setEmail("");
      setReference("");
      setShowAddModal(false);
      setNotice("Recipient record created.");
      await loadRecipients();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Recipient could not be created.");
    } finally {
      setBusy(false);
    }
  };

  const verifyContact = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!attestingRecipient) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await verifyIssuerRecipientRecord(token, attestingRecipient.id, evidence.trim());
      setEvidence("");
      setConfirmContact(false);
      setAttestingRecipient(null);
      setNotice("Recipient email attestation recorded.");
      await loadRecipients();
    } catch (verificationError) {
      setError(verificationError instanceof Error ? verificationError.message : "Contact verification could not be recorded.");
    } finally {
      setBusy(false);
    }
  };

  const attestBulkImport = async (
    event: React.FormEvent<HTMLFormElement>,
    jobId: number,
  ) => {
    event.preventDefault();
    setBulkBusyJob(jobId);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const result = await attestAndInviteBulkImport(token, jobId, bulkEvidence.trim());
      setBulkEvidence("");
      setBulkConfirmed(false);
      setAttestingBulkJob(null);
      setNotice(
        `Attested ${result.attestedRecipients} recipient email(s); queued ${result.queuedInvitations} invitation(s). ` +
        `${result.invitationAlreadyHandled} invitation(s) already queued or sent, ${result.alreadyClaimed} already claimed, ` +
        `${result.skippedWithoutEmail} missing email, ${result.skippedNotIssued} not yet issued.`,
      );
      await loadRecipients();
    } catch (bulkError) {
      setError(bulkError instanceof Error ? bulkError.message : "The bulk attestation could not be completed.");
    } finally {
      setBulkBusyJob(null);
    }
  };

  const sendIndividualInvitation = async (certificate: IssuerCertificateRecipient) => {
    setInvitingCertificate(certificate.certificateId);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await queueIssuerClaimInvitation(token, certificate.certificateId);
      setNotice(`Claim invitation queued for ${certificate.email}.`);
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "The claim invitation could not be queued.");
    } finally {
      setInvitingCertificate(null);
    }
  };

  const previewCertificate = async () => {
    if (!viewingCertificate) return;
    setPreviewBusy(true);
    setPreviewError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const pdf = await downloadCertificate(token, viewingCertificate.certificateId);
      setCertificatePreviewUrl(URL.createObjectURL(pdf));
    } catch (previewError) {
      setPreviewError(previewError instanceof Error ? previewError.message : "The certificate PDF could not be opened.");
    } finally {
      setPreviewBusy(false);
    }
  };

  const closeCertificatePreview = () => {
    setViewingCertificate(null);
    setCertificatePreviewUrl(null);
    setPreviewError("");
  };

  const closeAddModal = () => {
    if (busy) return;
    setShowAddModal(false);
    setName("");
    setEmail("");
    setReference("");
  };

  const closeAttestationModal = () => {
    if (busy) return;
    setAttestingRecipient(null);
    setEvidence("");
    setConfirmContact(false);
  };

  return (
    <main className="mx-auto max-w-7xl space-y-7">
      <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">Issuer workspace</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-navy">Recipient records</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Manage recipient details and attest email addresses against your institution’s records.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:justify-end">
          <nav aria-label="Recipient dashboard view" className="inline-flex w-fit rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
            {([
              ["recipients", "Recipients"],
              ["individual", "Individual attestation"],
              ["bulk", "Bulk attestation"],
            ] as const).map(([view, label]) => (
              <button
                key={view}
                type="button"
                aria-pressed={activeView === view}
                onClick={() => setActiveView(view)}
                className={`whitespace-nowrap rounded-md px-3 py-2 text-xs font-semibold transition sm:px-3.5 ${activeView === view ? "bg-brand text-white shadow-sm" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {label}
              </button>
            ))}
          </nav>
          {activeView === "recipients" && (
            <button
              type="button"
              onClick={() => { setError(""); setShowAddModal(true); }}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20"
            >
              <Plus size={18} />
              Add recipient
            </button>
          )}
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {activeView !== "recipients" && (
      <section aria-label="Certificates by issuance type" className="space-y-5">
        <div>
          <h2 className="text-xl font-bold text-navy">
            {activeView === "individual" ? "Individual certificate attestation" : "Bulk certificate attestation"}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            {activeView === "individual"
              ? "Review individually issued certificates and attest recipient email addresses."
              : "Review bulk-issued certificates by import and attest recipient email addresses for each group."}
          </p>
        </div>

        {activeView === "individual" && (
        <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <header className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-bold text-navy">Issued individually</h3>
              <p className="mt-1 text-sm text-slate-500">
                {filteredIndividualCertificates.length} of {successfulIndividualCertificates.length} certificate{successfulIndividualCertificates.length === 1 ? "" : "s"}
              </p>
            </div>
            <label className="relative block sm:w-80">
              <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={individualQuery}
                onChange={(event) => setIndividualQuery(event.target.value)}
                placeholder="Search certificates or recipients"
                aria-label="Search individual certificates"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
              />
            </label>
          </header>
          {loading ? (
            <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>
          ) : successfulIndividualCertificates.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No individually issued certificates yet.</p>
          ) : filteredIndividualCertificates.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No individual certificates match your search.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredIndividualCertificates.map((certificate) => (
                <article key={certificate.id} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h4 className="truncate font-semibold text-navy">{certificate.title}</h4>
                    <p className="mt-1 text-sm text-slate-600">
                      {certificate.recipientName ?? certificate.studentName}
                      {certificate.email ? ` · ${certificate.email}` : " · No recipient email"}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {certificate.certificateId} · {certificate.status.replaceAll("_", " ")}
                      {certificate.emailVerifiedAt ? " · Email attested" : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setViewingCertificate(certificate)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Eye size={14} /> View certificate
                    </button>
                    {certificate.email && certificate.recipientId && !certificate.emailVerifiedAt && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setAttestingRecipient({
                          id: certificate.recipientId!,
                          recipientName: certificate.recipientName ?? certificate.studentName,
                          email: certificate.email,
                          institutionReference: certificate.institutionReference,
                          emailVerifiedAt: null,
                          createdAt: certificate.issuedAt ?? "",
                        })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-brand/20 bg-brand/5 px-3 py-2 text-xs font-semibold text-brand hover:bg-brand/10 disabled:opacity-50"
                      >
                        <ShieldCheck size={14} /> Attest email
                      </button>
                    )}
                    {certificate.email && certificate.emailVerifiedAt && (
                      <button
                        type="button"
                        disabled={certificate.status !== "issued" || invitingCertificate === certificate.certificateId}
                        onClick={() => void sendIndividualInvitation(certificate)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand/90 disabled:opacity-50"
                      >
                        <Send size={14} />
                        {invitingCertificate === certificate.certificateId ? "Queueing…" : "Send claim invitation"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        )}

        {activeView === "bulk" && (
        <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <header className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-bold text-navy">Bulk imports</h3>
              <p className="mt-1 text-sm text-slate-500">
                Only successfully issued certificates are shown; each upload stays separate.
              </p>
            </div>
            <label className="relative block sm:w-80">
              <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={bulkQuery}
                onChange={(event) => setBulkQuery(event.target.value)}
                placeholder="Search imports or certificates"
                aria-label="Search bulk certificates"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
              />
            </label>
          </header>
          {loading ? (
            <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-brand" /></div>
          ) : bulkImportGroups.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No bulk-imported certificates yet.</p>
          ) : filteredBulkImportGroups.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No bulk imports match your search.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredBulkImportGroups.map((group) => (
                <article key={group.jobId} className="p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h4 className="font-semibold text-navy">Import #{group.jobId}</h4>
                      <p className="mt-1 text-sm text-slate-500">
                        {new Date(group.jobCreatedAt).toLocaleString()} · {group.certificates.length} successful certificate{group.certificates.length === 1 ? "" : "s"} · {group.jobStatus.replaceAll("_", " ")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setViewingBulkQuery(""); setViewingBulkGroup(group); }}
                      className="inline-flex items-center gap-2 self-start rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:self-auto"
                    >
                      <Eye size={14} />
                      View certificates
                    </button>
                  </div>

                  <div className="mt-4">
                    {attestingBulkJob === group.jobId ? (
                      <form onSubmit={(event) => void attestBulkImport(event, group.jobId)} className="space-y-3 rounded-xl bg-slate-50 p-4">
                        <p className="text-sm text-slate-600">
                          This attests email addresses for issued certificates in this import and queues a claim invitation for each eligible, unclaimed certificate. Missing-email or not-yet-issued rows are skipped.
                        </p>
                        <label className="block text-sm font-medium text-navy">
                          Verification evidence
                          <textarea required minLength={10} maxLength={1000} value={bulkEvidence} onChange={(event) => setBulkEvidence(event.target.value)} placeholder="Describe the institution-held records used to confirm the emails in this import." className={`${inputClassName} min-h-24 resize-y`} />
                        </label>
                        <label className="flex items-start gap-2.5 text-sm leading-5 text-slate-600">
                          <input required type="checkbox" checked={bulkConfirmed} onChange={(event) => setBulkConfirmed(event.target.checked)} className="mt-1 accent-brand" />
                          I verified the eligible recipient email addresses in this import against institution-held records and authorize claim invitations to those addresses.
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button type="submit" disabled={!bulkConfirmed || bulkEvidence.trim().length < 10 || bulkBusyJob !== null} className="inline-flex items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand/90 disabled:opacity-50">
                            {bulkBusyJob === group.jobId ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                            {bulkBusyJob === group.jobId ? "Processing…" : "Attest emails and queue invitations"}
                          </button>
                          <button type="button" disabled={bulkBusyJob !== null} onClick={() => { setAttestingBulkJob(null); setBulkEvidence(""); setBulkConfirmed(false); }} className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-white disabled:opacity-50">Cancel</button>
                        </div>
                      </form>
                    ) : (
                      <button type="button" disabled={bulkBusyJob !== null} onClick={() => { setAttestingBulkJob(group.jobId); setBulkEvidence(""); setBulkConfirmed(false); }} className="inline-flex items-center gap-1.5 rounded-lg border border-brand/20 bg-brand/5 px-3 py-2 text-xs font-semibold text-brand hover:bg-brand/10 disabled:opacity-50">
                        <ShieldCheck size={14} /> Attest emails and invite this group
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
        )}
      </section>
      )}

      {activeView === "recipients" && (
      <>
      <section aria-label="Recipient summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={Users} label="Total recipients" value={recipients.length} tone="brand" />
        <SummaryCard icon={ShieldCheck} label="Email attested" value={totalAttested} tone="green" />
        <SummaryCard icon={CircleAlert} label="Awaiting attestation" value={pendingAttestation} tone="amber" />
        <SummaryCard icon={Mail} label="Missing email" value={missingEmail} tone="slate" />
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-navy">Recipients</h2>
            <p className="mt-1 text-sm text-slate-500">Search and review recipient email attestation status.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <label className="relative block sm:w-72">
              <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(event) => { setQuery(event.target.value); setPage(1); }}
                placeholder="Search name, email or reference"
                aria-label="Search recipients"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
              />
            </label>
            <label className="sr-only" htmlFor="recipient-filter">Filter recipients</label>
            <select
              id="recipient-filter"
              value={filter}
              onChange={(event) => { setFilter(event.target.value as RecipientFilter); setPage(1); }}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-navy outline-none focus:border-brand focus:ring-4 focus:ring-brand/10"
            >
              <option value="all">All statuses</option>
              <option value="attested">Attested</option>
              <option value="pending">Awaiting attestation</option>
              <option value="no-email">Missing email</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center p-14"><Loader2 className="h-6 w-6 animate-spin text-brand" aria-label="Loading recipients" /></div>
        ) : filteredRecipients.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Users size={22} /></div>
            <h3 className="mt-4 font-semibold text-navy">{recipients.length ? "No matching recipients" : "No recipient records yet"}</h3>
            <p className="mt-1 text-sm text-slate-500">
              {recipients.length ? "Try another search or status filter." : "Add a recipient to start managing email attestations."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-slate-50/80">
                <tr className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th scope="col" className="w-20 px-5 py-3.5">Sr no.</th>
                  <th scope="col" className="px-5 py-3.5">Name</th>
                  <th scope="col" className="px-5 py-3.5">Email</th>
                  <th scope="col" className="px-5 py-3.5">Status</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRecipients.map((recipient, index) => (
                  <tr key={recipient.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="px-5 py-4 text-sm tabular-nums text-slate-400">{String((currentPage - 1) * pageSize + index + 1).padStart(2, "0")}</td>
                    <td className="px-5 py-4">
                      <p className="font-semibold text-navy">{recipient.recipientName}</p>
                      {recipient.institutionReference && <p className="mt-1 text-xs text-slate-500">Ref: {recipient.institutionReference}</p>}
                    </td>
                    <td className="px-5 py-4 text-sm text-slate-600">{recipient.email ?? <span className="text-slate-400">No email added</span>}</td>
                    <td className="px-5 py-4"><RecipientStatus recipient={recipient} /></td>
                    <td className="px-5 py-4 text-right">
                      {recipient.email && !recipient.emailVerifiedAt ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => { setError(""); setAttestingRecipient(recipient); }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-brand/20 bg-brand/5 px-3 py-2 text-xs font-semibold text-brand transition hover:border-brand/40 hover:bg-brand/10 disabled:opacity-50"
                        >
                          <ShieldCheck size={14} />
                          Attest this email
                        </button>
                      ) : recipient.emailVerifiedAt ? (
                        <span className="text-xs font-medium text-emerald-700">Attested</span>
                      ) : (
                        <span className="text-xs text-slate-400">Add an email first</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredRecipients.length)} of {filteredRecipients.length} recipients
              </p>
              <nav aria-label="Recipient table pagination" className="flex items-center justify-between gap-2 sm:justify-end">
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
          </div>
        )}
      </section>
      </>
      )}

      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy/45 p-4 backdrop-blur-sm"
          onMouseDown={(event) => { if (event.target === event.currentTarget) closeAddModal(); }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="add-recipient-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="add-recipient-title" className="text-xl font-bold text-navy">Add recipient</h2>
                <p className="mt-1 text-sm text-slate-500">Enter the recipient details to create a record.</p>
              </div>
              <button type="button" onClick={closeAddModal} aria-label="Close dialog" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-navy"><X size={19} /></button>
            </div>
            <form onSubmit={(event) => void createRecipient(event)} className="mt-6 space-y-4">
              <label className="block text-sm font-medium text-navy">
                Full name <span className="text-rose-500">*</span>
                <input required autoFocus maxLength={255} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Aditi Rao" className={inputClassName} />
              </label>
              <label className="block text-sm font-medium text-navy">
                Email address
                <input type="email" maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@example.edu" className={inputClassName} />
              </label>
              <label className="block text-sm font-medium text-navy">
                Institution reference <span className="font-normal text-slate-400">(optional)</span>
                <input maxLength={255} value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Student or recipient ID" className={inputClassName} />
              </label>
              {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2.5 text-sm text-rose-700">{error}</p>}
              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button type="button" disabled={busy} onClick={closeAddModal} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={busy || !name.trim()} className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand/90 disabled:opacity-50">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                  {busy ? "Adding..." : "Add recipient"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {attestingRecipient && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy/45 p-4 backdrop-blur-sm"
          onMouseDown={(event) => { if (event.target === event.currentTarget) closeAttestationModal(); }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="attest-email-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="attest-email-title" className="text-xl font-bold text-navy">Attest recipient email</h2>
                <p className="mt-1 text-sm text-slate-500">Confirm the address using institution-held records.</p>
              </div>
              <button type="button" onClick={closeAttestationModal} aria-label="Close dialog" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-navy"><X size={19} /></button>
            </div>
            <div className="mt-5 rounded-xl bg-slate-50 px-4 py-3">
              <p className="font-semibold text-navy">{attestingRecipient.recipientName}</p>
              <p className="mt-1 text-sm text-slate-500">{attestingRecipient.email}</p>
            </div>
            <form onSubmit={(event) => void verifyContact(event)} className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-navy">
                Verification evidence
                <textarea
                  required
                  minLength={10}
                  maxLength={1000}
                  value={evidence}
                  onChange={(event) => setEvidence(event.target.value)}
                  placeholder="Describe the institution-held source used to confirm this email."
                  className={`${inputClassName} min-h-28 resize-y`}
                />
              </label>
              <label className="flex items-start gap-2.5 text-sm leading-5 text-slate-600">
                <input required type="checkbox" checked={confirmContact} onChange={(event) => setConfirmContact(event.target.checked)} className="mt-1 accent-brand" />
                I verified this recipient’s email against institution-held records.
              </label>
              {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2.5 text-sm text-rose-700">{error}</p>}
              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button type="button" disabled={busy} onClick={closeAttestationModal} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={busy || !confirmContact || evidence.trim().length < 10} className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand/90 disabled:opacity-50">
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                  {busy ? "Recording..." : "Attest this email"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {viewingBulkGroup && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-navy/45 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setViewingBulkGroup(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-certificates-title"
            className="max-h-[90vh] w-full max-w-6xl overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
              <div>
                <h2 id="bulk-certificates-title" className="text-xl font-bold text-navy">
                  Certificates from import #{viewingBulkGroup.jobId}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {new Date(viewingBulkGroup.jobCreatedAt).toLocaleString()} · {viewingBulkGroup.certificates.length} certificate{viewingBulkGroup.certificates.length === 1 ? "" : "s"} · {viewingBulkGroup.jobStatus.replaceAll("_", " ")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingBulkGroup(null)}
                aria-label="Close bulk certificates"
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-navy"
              >
                <X size={19} />
              </button>
            </header>
            <div className="max-h-[calc(90vh-88px)] overflow-auto p-4 sm:p-6">
              <label className="relative mb-4 block sm:max-w-sm">
                <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={viewingBulkQuery}
                  onChange={(event) => setViewingBulkQuery(event.target.value)}
                  placeholder="Search recipient or certificate"
                  aria-label="Search certificates in this bulk import"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
                />
              </label>
              {filteredViewingBulkCertificates.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No certificates in this import match your search.</p>
              ) : (
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Recipient</th>
                      <th className="px-4 py-3">Email / attestation</th>
                      <th className="px-4 py-3">Certificate</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">View</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredViewingBulkCertificates.map((certificate) => (
                      <tr key={certificate.id}>
                        <td className="px-4 py-3 font-medium text-navy">{certificate.recipientName ?? certificate.studentName}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {certificate.email ?? "No email"}
                          {certificate.email && (
                            <span className={`ml-2 text-xs ${certificate.emailVerifiedAt ? "text-emerald-700" : "text-amber-700"}`}>
                              {certificate.emailVerifiedAt ? "Attested" : "Pending"}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{certificate.title} · {certificate.certificateId}</td>
                        <td className="px-4 py-3 capitalize text-slate-600">{certificate.status.replaceAll("_", " ")}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setViewingCertificate(certificate)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Eye size={13} /> View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      {viewingCertificate && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-navy/45 p-4 backdrop-blur-sm"
          onMouseDown={(event) => { if (event.target === event.currentTarget) closeCertificatePreview(); }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="issuer-certificate-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="issuer-certificate-title" className="text-xl font-bold text-navy">{viewingCertificate.title}</h2>
                <p className="mt-1 break-all text-sm text-slate-500">{viewingCertificate.certificateId}</p>
              </div>
              <button type="button" onClick={closeCertificatePreview} aria-label="Close certificate details" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-navy"><X size={19} /></button>
            </div>
            <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-500">Recipient</dt><dd className="mt-1 font-medium text-navy">{viewingCertificate.recipientName ?? viewingCertificate.studentName}</dd></div>
              <div><dt className="text-slate-500">Email</dt><dd className="mt-1 break-all font-medium text-navy">{viewingCertificate.email ?? "Not provided"}</dd></div>
              <div><dt className="text-slate-500">Course</dt><dd className="mt-1 font-medium text-navy">{viewingCertificate.course}</dd></div>
              <div><dt className="text-slate-500">Certificate number</dt><dd className="mt-1 font-medium text-navy">{viewingCertificate.certificateNumber ?? "Not provided"}</dd></div>
              <div><dt className="text-slate-500">Status</dt><dd className="mt-1 capitalize font-medium text-navy">{viewingCertificate.status.replaceAll("_", " ")}</dd></div>
              <div><dt className="text-slate-500">Email attestation</dt><dd className="mt-1 font-medium text-navy">{viewingCertificate.emailVerifiedAt ? "Attested" : viewingCertificate.email ? "Awaiting attestation" : "Email not provided"}</dd></div>
              <div><dt className="text-slate-500">Institution reference</dt><dd className="mt-1 font-medium text-navy">{viewingCertificate.institutionReference ?? "Not provided"}</dd></div>
              <div><dt className="text-slate-500">Issued</dt><dd className="mt-1 font-medium text-navy">{viewingCertificate.issuedAt ? new Date(viewingCertificate.issuedAt).toLocaleString() : "Not issued yet"}</dd></div>
            </dl>
            {viewingCertificate.status === "issued" && (
              <button type="button" disabled={previewBusy} onClick={() => void previewCertificate()} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand/90 disabled:opacity-50">
                {previewBusy ? <Loader2 size={15} className="animate-spin" /> : <Eye size={15} />}
                {previewBusy ? "Loading certificate…" : "Preview certificate PDF"}
              </button>
            )}
            {previewError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{previewError}</p>}
            {certificatePreviewUrl && (
              <iframe
                title={`Certificate PDF ${viewingCertificate.certificateId}`}
                src={certificatePreviewUrl}
                className="mt-4 h-[60vh] w-full rounded-lg border border-slate-200"
              />
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Users;
  label: string;
  value: number;
  tone: "brand" | "green" | "amber" | "slate";
}) {
  const tones = {
    brand: "bg-blue-50 text-brand",
    green: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    slate: "bg-slate-100 text-slate-500",
  };
  return (
    <article className="flex items-center justify-between rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
      <div>
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <p className="mt-2 text-3xl font-bold tracking-tight text-navy">{value}</p>
      </div>
      <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${tones[tone]}`}><Icon size={20} /></span>
    </article>
  );
}

function RecipientStatus({ recipient }: { recipient: IssuerRecipient }) {
  if (!recipient.email) {
    return <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">Email needed</span>;
  }
  return recipient.emailVerifiedAt ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"><CheckCircle2 size={14} />Attested</span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700"><CircleAlert size={14} />Pending</span>
  );
}
