import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  BadgeCheck,
  CheckCircle2,
  Columns2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  ShieldAlert,
  UserRound,
  X,
} from "lucide-react";
import { downloadCertificate } from "../../../utils/certificateApi";
import {
  CLAIM_PROOF_TYPE_LABELS,
  decideIssuerClaim,
  fetchIssuerClaimEvidence,
  listIssuerClaims,
  type IssuerClaimEvidenceFile,
  type IssuerClaimRequest,
} from "../../../utils/issuerLifecycleApi";

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatProofLabel(value: string | null) {
  if (!value) return "Not provided";
  return CLAIM_PROOF_TYPE_LABELS[value] ?? value.replaceAll("_", " ");
}

function normalizeText(value: string | null) {
  return value ? value.trim().toLowerCase().replace(/\s+/g, " ") : "";
}

function getIdentityMatch(claim: IssuerClaimRequest) {
  const reqName = normalizeText(claim.requesterName);
  const recName = normalizeText(claim.studentName);
  const nameMatches = Boolean(reqName && recName && reqName === recName);

  const reqEmail = normalizeText(claim.requesterEmail);
  const recEmail = normalizeText(claim.recordEmail);
  const emailComparable = Boolean(reqEmail && recEmail);
  const emailMatches = emailComparable && reqEmail === recEmail;

  return { nameMatches, hasRequesterName: Boolean(reqName), emailComparable, emailMatches };
}

function statusBadgeClass(status: string) {
  if (status === "claimed" || status === "approved") {
    return "bg-emerald-50 text-emerald-700";
  }
  if (status === "rejected") {
    return "bg-rose-50 text-rose-700";
  }
  return "bg-amber-50 text-amber-800";
}

export default function IssuerClaims() {
  const { getToken } = useAuth();
  const [claims, setClaims] = useState<IssuerClaimRequest[]>([]);
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyClaim, setBusyClaim] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [activeClaim, setActiveClaim] = useState<IssuerClaimRequest | null>(null);

  const loadClaims = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const items = await listIssuerClaims(token);
      setError("");
      setClaims(items);
      setActiveClaim((current) =>
        current ? items.find((item) => item.id === current.id) ?? current : null,
      );
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : "Claim requests could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadClaims(), 0);
    return () => window.clearTimeout(timer);
  }, [loadClaims]);

  const decide = async (
    claim: IssuerClaimRequest,
    decision: "approve" | "reject",
    reasonOverride?: string,
  ): Promise<boolean> => {
    const reason = (reasonOverride ?? reasons[claim.id] ?? "").trim();
    if (reason.length < 10) {
      setError("Enter at least 10 characters explaining the review decision.");
      return false;
    }
    setBusyClaim(claim.id);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await decideIssuerClaim(token, claim.id, decision, reason);
      setReasons((current) => ({ ...current, [claim.id]: "" }));
      await loadClaims();
      return true;
    } catch (decisionError) {
      setError(
        decisionError instanceof Error
          ? decisionError.message
          : "The claim decision could not be saved.",
      );
      return false;
    } finally {
      setBusyClaim(null);
    }
  };

  const pending = claims.filter((claim) => claim.status === "requested");
  const history = claims.filter((claim) => claim.status !== "requested");

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-navy">Credential claims</h1>
          <p className="mt-1 text-sm text-slate-500">
            Compare supporting proof documents side-by-side with the original certificate before granting wallet access.
          </p>
        </div>
        {pending.length > 0 && (
          <span className="rounded-full bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-800">
            {pending.length} awaiting review
          </span>
        )}
      </header>

      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex justify-center rounded-2xl bg-white p-12">
          <Loader2 className="h-5 w-5 animate-spin text-brand" />
        </div>
      ) : claims.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
          No claim requests have been submitted.
        </p>
      ) : (
        <div className="space-y-8">
          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Pending requests ({pending.length})
            </h2>
            {pending.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-8 text-center text-sm text-slate-500">
                No claim requests are currently awaiting review.
              </p>
            ) : (
              pending.map((claim) => {
                const reviewable =
                  claim.status === "requested" && claim.claimMethod === "institution_search";
                const match = getIdentityMatch(claim);
                const hasProof = claim.evidenceFiles.length > 0;
                return (
                  <article
                    key={claim.id}
                    className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <h3 className="font-semibold text-navy">{claim.title}</h3>
                        <p className="mt-1 text-sm text-slate-600">
                          {claim.studentName} · <span className="font-mono text-xs">{claim.certificateId}</span>
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {claim.claimMethod.replaceAll("_", " ")} ·{" "}
                          {new Date(claim.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex w-fit items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${statusBadgeClass(claim.status)}`}
                        >
                          <ShieldAlert size={14} />
                          {claim.status}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setError("");
                            setActiveClaim(claim);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE7FF] bg-[#F7F9FF] px-3 py-1.5 text-xs font-semibold text-brand transition hover:bg-[#EAF1FF]"
                        >
                          <Columns2 size={14} />
                          {reviewable ? "Review side-by-side" : "View comparison"}
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
                        <p className="font-semibold uppercase tracking-wide text-slate-400">
                          Requester account
                        </p>
                        <p className="mt-1 font-medium text-navy">
                          {claim.requesterName ?? "Not linked"}
                        </p>
                        <p className="truncate text-slate-500">
                          {claim.requesterEmail ?? "—"}
                        </p>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
                        <p className="font-semibold uppercase tracking-wide text-slate-400">
                          Identity check
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {match.hasRequesterName && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                match.nameMatches
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-800"
                              }`}
                            >
                              {match.nameMatches ? "Name match" : "Name differs"}
                            </span>
                          )}
                          {match.emailComparable && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                match.emailMatches
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-amber-50 text-amber-800"
                              }`}
                            >
                              {match.emailMatches ? "Email match" : "Different email"}
                            </span>
                          )}
                          {!match.hasRequesterName && !match.emailComparable && (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
                        <p className="font-semibold uppercase tracking-wide text-slate-400">
                          Supporting proof
                        </p>
                        <p className="mt-1 font-medium text-navy">
                          {hasProof
                            ? `${formatProofLabel(claim.evidenceFiles[0].proofType)}${
                                claim.evidenceFiles.length > 1
                                  ? ` (+${claim.evidenceFiles.length - 1})`
                                  : ""
                              }`
                            : formatProofLabel(claim.evidenceCategory)}
                        </p>
                        <p className="text-slate-500">
                          {hasProof
                            ? `${claim.evidenceFiles[0].fileName} · ${formatFileSize(claim.evidenceFiles[0].size)}`
                            : "No proof file attached"}
                        </p>
                      </div>
                    </div>

                    {reviewable && (
                      <div className="mt-4 border-t border-slate-100 pt-4">
                        <label className="block text-sm font-medium text-navy">
                          Decision rationale
                          <textarea
                            value={reasons[claim.id] ?? ""}
                            onChange={(event) =>
                              setReasons((current) => ({
                                ...current,
                                [claim.id]: event.target.value,
                              }))
                            }
                            minLength={10}
                            maxLength={1000}
                            placeholder="Record the proof checked and reason for your decision."
                            className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:border-brand focus:bg-white"
                          />
                        </label>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyClaim !== null}
                            onClick={() => void decide(claim, "approve")}
                            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                          >
                            Approve claim
                          </button>
                          <button
                            type="button"
                            disabled={busyClaim !== null}
                            onClick={() => void decide(claim, "reject")}
                            className="rounded-lg border border-rose-200 px-4 py-2 text-sm font-medium text-rose-700 disabled:opacity-50"
                          >
                            Reject claim
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>

          {history.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                Decision history ({history.length})
              </h2>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
                {history.map((claim) => {
                  const isApproved = claim.status === "claimed" || claim.status === "approved";
                  const recipient = claim.requesterName
                    ? claim.requesterEmail
                      ? `${claim.requesterName} (${claim.requesterEmail})`
                      : claim.requesterName
                    : claim.requesterEmail ?? claim.studentName;
                  const decidedAt = claim.reviewedAt ?? claim.createdAt;
                  return (
                    <li
                      key={claim.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            isApproved
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {isApproved ? <BadgeCheck size={13} /> : <ShieldAlert size={13} />}
                          {isApproved ? "Approved" : "Rejected"}
                        </span>
                        <span className="truncate text-slate-700">
                          <span className="font-semibold text-navy">{claim.title}</span>{" "}
                          <span className="font-mono text-xs text-slate-400">
                            ({claim.certificateId})
                          </span>{" "}
                          {isApproved ? "approved for" : "rejected for"}{" "}
                          <span className="font-medium text-navy">{recipient}</span>
                        </span>
                      </div>
                      <span className="shrink-0 text-xs text-slate-400">
                        {new Date(decidedAt).toLocaleDateString()}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}

      {activeClaim && (
        <ClaimSideBySideModal
          claim={activeClaim}
          getToken={getToken}
          initialReason={reasons[activeClaim.id] ?? ""}
          onReasonChange={(value) =>
            setReasons((current) => ({ ...current, [activeClaim.id]: value }))
          }
          isSubmitting={busyClaim === activeClaim.id}
          onDecide={async (decision, reason) => {
            const ok = await decide(activeClaim, decision, reason);
            if (ok) setActiveClaim(null);
          }}
          onClose={() => setActiveClaim(null)}
        />
      )}
    </main>
  );
}

function ClaimSideBySideModal({
  claim,
  getToken,
  initialReason,
  onReasonChange,
  isSubmitting,
  onDecide,
  onClose,
}: {
  claim: IssuerClaimRequest;
  getToken: () => Promise<string | null>;
  initialReason: string;
  onReasonChange: (value: string) => void;
  isSubmitting: boolean;
  onDecide: (decision: "approve" | "reject", reason: string) => Promise<void>;
  onClose: () => void;
}) {
  const [selectedFileIndex, setSelectedFileIndex] = useState(0);
  const [reason, setReason] = useState(initialReason);
  const [validationError, setValidationError] = useState("");

  const [proofUrl, setProofUrl] = useState<string | null>(null);
  const [proofMime, setProofMime] = useState<string>("");
  const [proofLoading, setProofLoading] = useState(false);
  const [proofError, setProofError] = useState("");
  const proofUrlRef = useRef<string | null>(null);

  const [certUrl, setCertUrl] = useState<string | null>(null);
  const [certLoading, setCertLoading] = useState(false);
  const [certError, setCertError] = useState("");
  const certUrlRef = useRef<string | null>(null);

  const selectedFile: IssuerClaimEvidenceFile | undefined =
    claim.evidenceFiles[selectedFileIndex] ?? claim.evidenceFiles[0];
  const reviewable =
    claim.status === "requested" && claim.claimMethod === "institution_search";
  const match = getIdentityMatch(claim);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  useEffect(() => {
    setSelectedFileIndex(0);
  }, [claim.id]);

  // Load supporting proof blob
  useEffect(() => {
    let active = true;
    const revokePrevious = () => {
      if (proofUrlRef.current) {
        URL.revokeObjectURL(proofUrlRef.current);
        proofUrlRef.current = null;
      }
    };

    if (!selectedFile) {
      revokePrevious();
      setProofUrl(null);
      setProofMime("");
      setProofError("");
      setProofLoading(false);
      return;
    }

    const loadProof = async () => {
      setProofLoading(true);
      setProofError("");
      revokePrevious();
      setProofUrl(null);
      try {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const blob = await fetchIssuerClaimEvidence(token, claim.id, selectedFile.id);
        if (!active) return;
        const mime = blob.type || selectedFile.mimeType;
        const typedBlob = blob.type ? blob : new Blob([blob], { type: mime });
        const url = URL.createObjectURL(typedBlob);
        proofUrlRef.current = url;
        setProofMime(mime);
        setProofUrl(url);
      } catch (err) {
        if (!active) return;
        setProofError(
          err instanceof Error ? err.message : "Unable to load supporting proof.",
        );
      } finally {
        if (active) setProofLoading(false);
      }
    };

    void loadProof();
    return () => {
      active = false;
      revokePrevious();
    };
  }, [claim.id, getToken, selectedFile]);

  // Load original certificate PDF blob
  useEffect(() => {
    let active = true;
    const revokePrevious = () => {
      if (certUrlRef.current) {
        URL.revokeObjectURL(certUrlRef.current);
        certUrlRef.current = null;
      }
    };

    const loadCertificate = async () => {
      setCertLoading(true);
      setCertError("");
      revokePrevious();
      setCertUrl(null);
      try {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const pdf = await downloadCertificate(token, claim.certificateId);
        if (!active) return;
        const url = URL.createObjectURL(pdf);
        certUrlRef.current = url;
        setCertUrl(url);
      } catch (err) {
        if (!active) return;
        setCertError(
          err instanceof Error ? err.message : "Unable to load original certificate PDF.",
        );
      } finally {
        if (active) setCertLoading(false);
      }
    };

    void loadCertificate();
    return () => {
      active = false;
      revokePrevious();
    };
  }, [claim.certificateId, getToken]);

  const handleDecision = async (decision: "approve" | "reject") => {
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setValidationError("Enter at least 10 characters explaining your review decision.");
      return;
    }
    setValidationError("");
    await onDecide(decision, trimmed);
  };

  const isProofImage = proofMime.startsWith("image/");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy/50 p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="claim-review-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF1FF] px-2.5 py-0.5 text-[11px] font-semibold text-brand">
                <Columns2 size={12} /> Side-by-side verification
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadgeClass(claim.status)}`}
              >
                {claim.status}
              </span>
            </div>
            <h2 id="claim-review-title" className="mt-1.5 text-lg font-bold text-navy">
              {claim.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Certificate ID: <span className="font-mono font-semibold text-slate-700">{claim.certificateId}</span>
              {claim.course ? ` · ${claim.course}` : ""}
              {claim.issueDate ? ` · Issued ${claim.issueDate}` : ""}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close side-by-side review"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-navy"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Identity comparison strip */}
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs">
              <p className="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-slate-400">
                <UserRound size={13} /> Requester (Holder Account)
              </p>
              <p className="mt-1.5 text-sm font-bold text-navy">
                {claim.requesterName ?? "Not available"}
              </p>
              <p className="mt-0.5 flex items-center gap-1 break-all text-slate-600">
                <Mail size={12} className="shrink-0 text-slate-400" />
                {claim.requesterEmail ?? "—"}
              </p>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs">
              <p className="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-slate-400">
                <FileText size={13} /> Institutional Certificate Record
              </p>
              <p className="mt-1.5 text-sm font-bold text-navy">{claim.studentName}</p>
              <p className="mt-0.5 flex items-center gap-1 break-all text-slate-600">
                <Mail size={12} className="shrink-0 text-slate-400" />
                {claim.recordEmail ?? "No email on record"}
              </p>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-xs">
              <p className="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-slate-400">
                <CheckCircle2 size={13} /> Quick Match Indicators
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {match.hasRequesterName ? (
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      match.nameMatches
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {match.nameMatches ? "Account name matches" : "Account name differs"}
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-500">
                    Requester name unavailable
                  </span>
                )}
                {match.emailComparable ? (
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      match.emailMatches
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {match.emailMatches ? "Email matches record" : "Different email from record"}
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-500">
                    No record email to compare
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Side-by-side panes */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* LEFT: Supporting proof */}
            <section className="flex flex-col overflow-hidden rounded-xl border border-[#DCE7FF] bg-[#FBFCFF]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE7FF] bg-[#F3F7FF] px-4 py-2.5">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-navy">
                    Uploaded Supporting Proof
                  </h3>
                  <p className="truncate text-[11px] text-slate-500">
                    {selectedFile
                      ? `${formatProofLabel(selectedFile.proofType)} · ${selectedFile.fileName} (${formatFileSize(selectedFile.size)})`
                      : "No supporting proof uploaded"}
                  </p>
                </div>
                {proofUrl && selectedFile && (
                  <div className="flex items-center gap-2">
                    <a
                      href={proofUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-brand shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      <ExternalLink size={12} /> Open
                    </a>
                    <a
                      href={proofUrl}
                      download={selectedFile.fileName}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      <Download size={12} /> Save
                    </a>
                  </div>
                )}
              </div>

              {claim.evidenceFiles.length > 1 && (
                <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-white px-3 py-2">
                  {claim.evidenceFiles.map((file, index) => (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => setSelectedFileIndex(index)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        index === selectedFileIndex
                          ? "bg-brand text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {formatProofLabel(file.proofType)}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex h-[54vh] min-h-[360px] items-center justify-center bg-slate-100/70 p-2">
                {proofLoading ? (
                  <div className="flex items-center gap-2 text-sm text-slate-500">
                    <Loader2 size={16} className="animate-spin text-brand" /> Loading supporting proof…
                  </div>
                ) : proofError ? (
                  <p role="alert" className="max-w-sm rounded-lg bg-rose-50 px-4 py-3 text-center text-xs text-rose-700">
                    {proofError}
                  </p>
                ) : !selectedFile ? (
                  <p className="px-6 text-center text-xs text-slate-500">
                    No proof file was attached to this claim request.
                  </p>
                ) : proofUrl && isProofImage ? (
                  <img
                    src={proofUrl}
                    alt={`Supporting proof: ${selectedFile.fileName}`}
                    className="max-h-full max-w-full rounded-lg bg-white object-contain shadow-sm"
                  />
                ) : proofUrl ? (
                  <iframe
                    src={proofUrl}
                    title={`Supporting proof: ${selectedFile.fileName}`}
                    className="h-full w-full rounded-lg bg-white"
                  />
                ) : null}
              </div>

              {selectedFile?.note && (
                <div className="border-t border-slate-100 bg-white px-4 py-2.5 text-xs text-slate-600">
                  <span className="font-semibold text-navy">Holder note:</span> {selectedFile.note}
                </div>
              )}
            </section>

            {/* RIGHT: Original certificate PDF */}
            <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-navy">
                    Original Certificate (Institution Record)
                  </h3>
                  <p className="truncate text-[11px] text-slate-500">
                    {claim.studentName} · {claim.certificateId}
                  </p>
                </div>
                {certUrl && (
                  <div className="flex items-center gap-2">
                    <a
                      href={certUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-brand shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      <ExternalLink size={12} /> Open
                    </a>
                    <a
                      href={certUrl}
                      download={`${claim.certificateId}.pdf`}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
                    >
                      <Download size={12} /> Save
                    </a>
                  </div>
                )}
              </div>

              <div className="flex h-[54vh] min-h-[360px] items-center justify-center bg-slate-100/70 p-2">
                {certLoading ? (
                  <div className="flex items-center gap-2 text-sm text-slate-500">
                    <Loader2 size={16} className="animate-spin text-brand" /> Loading original certificate…
                  </div>
                ) : certError ? (
                  <p role="alert" className="max-w-sm rounded-lg bg-rose-50 px-4 py-3 text-center text-xs text-rose-700">
                    {certError}
                  </p>
                ) : certUrl ? (
                  <iframe
                    src={certUrl}
                    title={`Original certificate ${claim.certificateId}`}
                    className="h-full w-full rounded-lg bg-white"
                  />
                ) : null}
              </div>
            </section>
          </div>
        </div>

        {/* Footer decision bar */}
        {reviewable ? (
          <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
            {validationError && (
              <p role="alert" className="mb-2 text-xs font-medium text-rose-600">
                {validationError}
              </p>
            )}
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <label className="flex-1 text-xs font-semibold text-navy">
                Decision rationale (min 10 characters)
                <input
                  type="text"
                  value={reason}
                  onChange={(event) => {
                    setReason(event.target.value);
                    onReasonChange(event.target.value);
                    if (validationError) setValidationError("");
                  }}
                  maxLength={1000}
                  placeholder="e.g., Student ID name, photo, and PRN match the issued certificate record."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-navy outline-none focus:border-brand focus:ring-2 focus:ring-brand/10"
                />
              </label>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleDecision("reject")}
                  className="rounded-lg border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                >
                  Reject claim
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleDecision("approve")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {isSubmitting && <Loader2 size={14} className="animate-spin" />}
                  Approve claim
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-5 py-3 text-xs text-slate-500">
            <span>
              {claim.decisionReason
                ? `Decision note: ${claim.decisionReason}`
                : "This claim is not awaiting manual review."}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
