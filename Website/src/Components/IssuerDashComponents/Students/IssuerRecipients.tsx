import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  CheckCircle2,
  CircleAlert,
  Loader2,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import {
  createIssuerRecipientRecord,
  listIssuerRecipients,
  verifyIssuerRecipientRecord,
  type IssuerRecipient,
} from "../../../utils/issuerLifecycleApi";

type RecipientFilter = "all" | "attested" | "pending" | "no-email";

const inputClassName =
  "mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-navy outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10";

export default function IssuerRecipients() {
  const { getToken } = useAuth();
  const [recipients, setRecipients] = useState<IssuerRecipient[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [reference, setReference] = useState("");
  const [evidence, setEvidence] = useState("");
  const [confirmContact, setConfirmContact] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<RecipientFilter>("all");
  const [page, setPage] = useState(1);
  const [showAddModal, setShowAddModal] = useState(false);
  const [attestingRecipient, setAttestingRecipient] = useState<IssuerRecipient | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRecipients = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const items = await listIssuerRecipients(token);
      setError("");
      setRecipients(items);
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
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">Issuer workspace</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-navy">Recipient records</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Manage recipient details and attest email addresses against your institution’s records.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setError(""); setShowAddModal(true); }}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20"
        >
          <Plus size={18} />
          Add recipient
        </button>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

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
