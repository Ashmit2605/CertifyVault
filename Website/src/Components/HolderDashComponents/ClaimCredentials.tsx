
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  Award,
  Building2,
  CalendarDays,
  Loader2,
  Mail,
  Search,
  ShieldCheck,
  Send,
} from "lucide-react";
import { Link } from "react-router-dom";

import {
  claimHolderCertificateByInstitution,
  getHolderClaimRequests,
  getHolderInvitations,
  searchHolderCertificatesByInstitution,
  sendClaimEmailOtp,
  verifyClaimEmailOtp,
  type HolderClaimRequest,
  type HolderInstitutionCertificate,
  type HolderInvitation,
} from "../../utils/holderApi";
import PageContainer from "./PageContainer";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none transition focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10 placeholder:text-[#A0A9C1] disabled:cursor-not-allowed disabled:bg-[#F8FAFF]";

const labelClass = "text-sm font-medium text-[#4A5578]";

const buttonClass =
  "flex items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

const institutions = [
  "PCCOE",
  "PCCOER",
  "NMIT",
  "PCET NUTAN",
  "PCU",
  "VIT",
  "COEP",
  "VIIT",
  "PICT",
  "CUMMINS",
];

function formatDiscoveryDate(value: string) {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString();
}

type ClaimStatusLabel =
  | "Invitation pending"
  | "Request pending"
  | "Claimed"
  | "Rejected"
  | "Revoked"
  | "Expired";

const claimStatusClasses: Record<ClaimStatusLabel, string> = {
  "Invitation pending": "bg-blue-50 text-blue-700",
  "Request pending": "bg-amber-50 text-amber-800",
  Claimed: "bg-emerald-50 text-emerald-700",
  Rejected: "bg-rose-50 text-rose-700",
  Revoked: "bg-slate-100 text-slate-700",
  Expired: "bg-slate-100 text-slate-700",
};

type ConsolidatedClaimStatus = {
  certificateId: string;
  title: string;
  institutionName: string | null;
  invitations: HolderInvitation[];
  claims: HolderClaimRequest[];
};

function consolidateClaimStatuses(
  invitations: HolderInvitation[],
  claims: HolderClaimRequest[],
) {
  const statusesByCertificate = new Map<string, ConsolidatedClaimStatus>();
  const getStatus = (
    certificateId: string,
    title: string,
    institutionName: string | null,
  ) => {
    let status = statusesByCertificate.get(certificateId);
    if (!status) {
      status = {
        certificateId,
        title,
        institutionName,
        invitations: [],
        claims: [],
      };
      statusesByCertificate.set(certificateId, status);
    }
    return status;
  };

  for (const claim of claims) {
    getStatus(
      claim.certificateId,
      claim.title,
      claim.institutionName,
    ).claims.push(claim);
  }
  for (const invitation of invitations) {
    getStatus(
      invitation.certificateId,
      invitation.title,
      invitation.institutionName,
    ).invitations.push(invitation);
  }

  const now = Date.now();
  return Array.from(statusesByCertificate.values()).map((entry) => {
    const claimed =
      entry.claims.some((claim) => claim.status === "claimed") ||
      entry.invitations.some(
        (invitation) =>
          invitation.claimStatus === "claimed" || invitation.usedAt !== null,
      );
    const rejected = entry.claims.some((claim) => claim.status === "rejected");
    const pendingInvitation = entry.invitations.some(
      (invitation) =>
        invitation.usedAt === null &&
        invitation.revokedAt === null &&
        new Date(invitation.expiresAt).getTime() > now,
    );
    const pendingRequest = entry.claims.some(
      (claim) =>
        claim.status === "requested" &&
        claim.claimMethod !== "issuer_invitation",
    );
    const revokedInvitation = entry.invitations.some(
      (invitation) =>
        invitation.usedAt === null && invitation.revokedAt !== null,
    );
    const expiredInvitation = entry.invitations.some(
      (invitation) =>
        invitation.usedAt === null &&
        invitation.revokedAt === null &&
        new Date(invitation.expiresAt).getTime() <= now,
    );
    const invitationRequestWithoutToken = entry.claims.some(
      (claim) =>
        claim.status === "requested" &&
        claim.claimMethod === "issuer_invitation" &&
        entry.invitations.length === 0,
    );

    let status: ClaimStatusLabel;
    if (claimed) {
      status = "Claimed";
    } else if (rejected) {
      status = "Rejected";
    } else if (pendingInvitation || invitationRequestWithoutToken) {
      status = "Invitation pending";
    } else if (pendingRequest) {
      status = "Request pending";
    } else if (revokedInvitation) {
      status = "Revoked";
    } else if (expiredInvitation) {
      status = "Expired";
    } else {
      status = "Request pending";
    }

    return { ...entry, status };
  });
}

export default function ClaimCredentials() {
  const { getToken } = useAuth();

  const [emailOtp, setEmailOtp] = useState("");
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpVerified, setEmailOtpVerified] = useState(false);
  const [maskedOtpEmail, setMaskedOtpEmail] = useState("");
  const [sendingEmailOtp, setSendingEmailOtp] = useState(false);
  const [verifyingEmailOtp, setVerifyingEmailOtp] = useState(false);
  const [otpFeedback, setOtpFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [invitations, setInvitations] = useState<HolderInvitation[]>([]);
  const [claims, setClaims] = useState<HolderClaimRequest[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [discoveryInstitution, setDiscoveryInstitution] = useState("");
  const [discoveryHolderFullName, setDiscoveryHolderFullName] = useState("");
  const [discoveryDateOfBirth, setDiscoveryDateOfBirth] = useState("");
  const [discoveryCriteria, setDiscoveryCriteria] = useState<{
    institutionName: string;
    holderFullName: string;
  } | null>(null);
  const [discoveryCertificates, setDiscoveryCertificates] = useState<
    HolderInstitutionCertificate[]
  >([]);
  const [discoverySearched, setDiscoverySearched] = useState(false);
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryError, setDiscoveryError] = useState("");
  const [claimingCertificateId, setClaimingCertificateId] = useState<
    string | null
  >(null);
  const [claimedCertificateId, setClaimedCertificateId] = useState("");

  const loadClaims = useCallback(async () => {
    try {
      const token = await getToken();

      if (!token) {
        throw new Error("Your secure session is unavailable.");
      }

      const [pendingInvitations, requests] = await Promise.all([
        getHolderInvitations(token),
        getHolderClaimRequests(token),
      ]);

      setError("");
      setInvitations(pendingInvitations);
      setClaims(requests);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Claim information could not be loaded."
      );
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadClaims(), 0);

    return () => window.clearTimeout(timer);
  }, [loadClaims]);

  const sendEmailOtp = async () => {
    setSendingEmailOtp(true);
    setOtpFeedback(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const result = await sendClaimEmailOtp(token);
      setEmailOtp("");
      setEmailOtpSent(true);
      setEmailOtpVerified(false);
      setMaskedOtpEmail(result.maskedEmail);
      setOtpFeedback({ type: "success", message: result.message });
    } catch (sendError) {
      setOtpFeedback({
        type: "error",
        message:
          sendError instanceof Error
            ? sendError.message
            : "The verification code could not be sent.",
      });
    } finally {
      setSendingEmailOtp(false);
    }
  };

  const verifyEmailOtp = async () => {
    setVerifyingEmailOtp(true);
    setOtpFeedback(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const message = await verifyClaimEmailOtp(token, emailOtp);
      setEmailOtpVerified(true);
      setOtpFeedback({ type: "success", message });
      window.location.assign("/holderdashboard/certificate-discovery");
    } catch (verifyError) {
      setOtpFeedback({
        type: "error",
        message:
          verifyError instanceof Error
            ? verifyError.message
            : "The verification code could not be verified.",
      });
    } finally {
      setVerifyingEmailOtp(false);
    }
  };

  const searchInstitutionCertificates = async (criteria: {
    institutionName: string;
    holderFullName: string;
  }) => {
    setDiscoveryLoading(true);
    setDiscoveryError("");
    setDiscoveryCertificates([]);
    setClaimedCertificateId("");
    setDiscoverySearched(true);
    setDiscoveryCriteria(criteria);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const results = await searchHolderCertificatesByInstitution(
        token,
        criteria.institutionName,
        criteria.holderFullName,
      );
      setDiscoveryCertificates(results);
    } catch (searchError) {
      setDiscoveryError(
        searchError instanceof Error
          ? searchError.message
          : "Certificates could not be searched.",
      );
    } finally {
      setDiscoveryLoading(false);
    }
  };

  const submitInstitutionSearch = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    await searchInstitutionCertificates({
      institutionName: discoveryInstitution,
      holderFullName: discoveryHolderFullName.trim(),
    });
  };

  const claimInstitutionCertificate = async (
    certificate: HolderInstitutionCertificate,
  ) => {
    if (claimingCertificateId !== null || !discoveryCriteria) return;
    setClaimingCertificateId(certificate.certificateId);
    setClaimedCertificateId("");
    setDiscoveryError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await claimHolderCertificateByInstitution(
        token,
        certificate.certificateId,
        discoveryCriteria.institutionName,
        discoveryCriteria.holderFullName,
      );
      setDiscoveryCertificates((current) =>
        current.filter(
          (item) => item.certificateId !== certificate.certificateId,
        ),
      );
      setClaimedCertificateId(certificate.certificateId);
      await loadClaims();
    } catch (claimError) {
      setDiscoveryError(
        claimError instanceof Error
          ? claimError.message
          : "The certificate could not be claimed.",
      );
    } finally {
      setClaimingCertificateId(null);
    }
  };

  const busy =
    sendingEmailOtp ||
    verifyingEmailOtp ||
    discoveryLoading ||
    claimingCertificateId !== null;
  const statusEntries = consolidateClaimStatuses(invitations, claims);

  return (
    <PageContainer className="space-y-6">

      {/* PAGE HEADING */}
      <header>
        <h1 className="text-2xl font-semibold text-[#000F3E]">
          Claim credentials
        </h1>

        <p className="mt-1 text-sm text-[#6B7494]">
          Claim an invitation, verify your account email to discover and claim credentials, or search for eligible certificates without an invitation.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      {/* ===================================== */}
      {/* OPTION 1: CLAIM THROUGH EMAIL INVITATION */}
      {/* ===================================== */}

      <section className="overflow-hidden rounded-2xl border border-[#EAF1FF] bg-white">

        <div className="border-b border-[#EDF1FA] bg-[#F8FAFF] px-5 py-4">
          <div className="flex items-center gap-3">

            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAF1FF] text-[#0050F5]">
              <Mail size={20} />
            </div>

            <div>
              <h2 className="font-semibold text-[#000F3E]">
                1. Claim through Email Invitation
              </h2>

              <p className="mt-1 text-sm text-[#6B7494]">
                Verify your CertifyVault account email to continue.
              </p>
            </div>

          </div>
        </div>

        <div className="space-y-5 p-5 sm:p-6">

          {/* ACCOUNT EMAIL */}
          <div>
            <label className={labelClass}>
              Your registered CertifyVault email
            </label>

            <div className="mt-1.5 flex items-center gap-3 rounded-xl border border-[#E4EAFB] bg-[#F8FAFF] px-3.5 py-3">

              <Mail size={17} className="shrink-0 text-[#0050F5]" />

              <span className="text-sm font-medium text-[#000F3E]">
                {maskedOtpEmail || "Will appear after OTP is sent"}
              </span>

              <span className="ml-auto rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
                Account email
              </span>

            </div>

            <p className="mt-2 text-xs text-[#8993B4]">
              Your verification code will be sent to the email address
              associated with your logged-in CertifyVault account.
            </p>
          </div>

          {/* SEND OTP BUTTON */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">

            <p className="text-xs text-[#8993B4]">
              Receive a 6-digit verification code in your email.
            </p>

            <button
              type="button"
              disabled={sendingEmailOtp}
              onClick={() => void sendEmailOtp()}
              className={buttonClass}
            >
              {sendingEmailOtp ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Send size={16} />
              )}
              {emailOtpSent ? "Resend OTP" : "Send OTP"}
            </button>

          </div>

          {/* OTP INPUT */}
          <div>
            <label className={labelClass}>
              Enter 6-digit verification code
            </label>

            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={emailOtp}
              onChange={(event) =>
                setEmailOtp(
                  event.target.value.replace(/\D/g, "").slice(0, 6)
                )
              }
              placeholder="Enter 6-digit OTP"
              className={inputClass}
              autoComplete="one-time-code"
              disabled={!emailOtpSent || emailOtpVerified}
            />
          </div>

          {otpFeedback && (
            <p
              role={otpFeedback.type === "error" ? "alert" : "status"}
              className={`text-sm ${
                otpFeedback.type === "error"
                  ? "text-rose-700"
                  : "text-emerald-700"
              }`}
            >
              {otpFeedback.message}
            </p>
          )}

          {/* VERIFY OTP */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">

            <p className="text-xs text-[#8993B4]">
              Enter the OTP received in your registered email.
            </p>

            <button
              type="button"
              disabled={
                !emailOtpSent ||
                emailOtp.length !== 6 ||
                verifyingEmailOtp ||
                emailOtpVerified
              }
              onClick={() => void verifyEmailOtp()}
              className={buttonClass}
            >
              {verifyingEmailOtp ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <ShieldCheck size={16} />
              )}
              {emailOtpVerified ? "Email verified" : "Verify OTP"}
            </button>

          </div>

        </div>
      </section>

      <section className="space-y-5 rounded-2xl border border-[#EAF1FF] bg-white p-5 sm:p-6">
        <header>
          <h2 className="font-semibold text-[#000F3E]">
            3. Find and claim without invitation
          </h2>
          <p className="mt-1 text-sm text-[#6B7494]">
            Search issued certificates using your institution and full name.
          </p>
        </header>

        <form
          onSubmit={(event) => void submitInstitutionSearch(event)}
          className="grid gap-4 sm:grid-cols-2"
        >
          <label className={labelClass}>
            Institution
            <select
              required
              value={discoveryInstitution}
              onChange={(event) => setDiscoveryInstitution(event.target.value)}
              className={inputClass}
            >
              <option value="" disabled>
                Select an institution
              </option>
              {institutions.map((institution) => (
                <option key={institution} value={institution}>
                  {institution}
                </option>
              ))}
            </select>
          </label>

          <label className={labelClass}>
            Holder full name
            <input
              required
              type="text"
              maxLength={255}
              value={discoveryHolderFullName}
              onChange={(event) =>
                setDiscoveryHolderFullName(event.target.value)
              }
              className={inputClass}
            />
          </label>

          <label className={labelClass}>
            Date of birth
            <input
              required
              type="date"
              value={discoveryDateOfBirth}
              onChange={(event) => setDiscoveryDateOfBirth(event.target.value)}
              className={inputClass}
            />
          </label>

          <p className="self-end text-xs text-[#8993B4]">
            Date of birth is collected on this form only and is not used to
            match certificates.
          </p>

          <button
            type="submit"
            disabled={
              discoveryLoading ||
              !discoveryInstitution ||
              !discoveryHolderFullName.trim() ||
              !discoveryDateOfBirth
            }
            className={`${buttonClass} sm:col-span-2`}
          >
            {discoveryLoading ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Search size={16} />
            )}
            Search certificates
          </button>
        </form>

        {discoveryError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <span>{discoveryError}</span>
            {!discoveryLoading && discoveryCriteria && (
              <button
                type="button"
                onClick={() => void searchInstitutionCertificates(discoveryCriteria)}
                className="font-semibold underline underline-offset-2"
              >
                Try again
              </button>
            )}
          </div>
        )}

        {discoveryLoading ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 rounded-2xl border border-[#E4EAFB] bg-white px-5 py-12 text-sm text-[#6B7494]"
          >
            <Loader2 size={16} className="animate-spin" />
            Searching eligible certificates...
          </div>
        ) : discoverySearched &&
          discoveryCertificates.length === 0 &&
          !claimedCertificateId &&
          !discoveryError ? (
          <p className="rounded-2xl border border-[#E4EAFB] bg-white px-5 py-12 text-center text-sm text-[#6B7494]">
            No eligible certificates were found.
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {discoveryCertificates.map((certificate) => (
              <li
                key={certificate.certificateId}
                className="flex flex-col rounded-2xl border border-[#E4EAFB] bg-white p-5 shadow-[0_8px_24px_rgba(0,15,62,0.04)]"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF1FF] text-[#0050F5]">
                    <Award size={20} />
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[#000F3E]">
                      {certificate.title}
                    </h3>
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-[#6B7494]">
                      <Building2 size={16} className="shrink-0" />
                      {certificate.institutionName ?? "Issuing institution"}
                    </p>
                  </div>
                </div>

                <p className="mt-4 break-all text-xs text-[#8993B4]">
                  Certificate ID: {certificate.certificateId}
                </p>
                {(certificate.issueDate || certificate.expiryDate) && (
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#6B7494]">
                    {certificate.issueDate && (
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarDays size={14} />
                        Issued: {formatDiscoveryDate(certificate.issueDate)}
                      </span>
                    )}
                    {certificate.expiryDate && (
                      <span>
                        Expires: {formatDiscoveryDate(certificate.expiryDate)}
                      </span>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  disabled={
                    claimingCertificateId !== null || discoveryLoading
                  }
                  onClick={() => void claimInstitutionCertificate(certificate)}
                  className={`${buttonClass} mt-5 w-full`}
                >
                  {claimingCertificateId === certificate.certificateId && (
                    <Loader2 size={16} className="animate-spin" />
                  )}
                  Claim
                </button>
              </li>
            ))}
          </ul>
        )}

        {claimedCertificateId && (
          <p
            role="status"
            className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            Certificate {claimedCertificateId} was successfully claimed.{" "}
            <Link
              to="/holderdashboard/certificates"
              className="font-semibold underline underline-offset-2"
            >
              View My Certificates
            </Link>
          </p>
        )}
      </section>

      {/* ===================================== */}
      {/* EXISTING INVITATION AND CLAIM STATUS */}
      {/* ===================================== */}

      <section className="rounded-2xl border border-[#EAF1FF] bg-white">

        <div className="border-b border-[#EDF1FA] px-5 py-4">
          <h2 className="font-semibold text-[#000F3E]">
            Invitation and request status
          </h2>
        </div>

        {loading ? (
          <div className="flex justify-center p-10">
            <Loader2 className="h-5 w-5 animate-spin text-[#0050F5]" />
          </div>
        ) : statusEntries.length === 0 ? (
          <p className="p-8 text-center text-sm text-[#8993B4]">
            No invitations or claim requests found.
          </p>
        ) : (
          <div className="divide-y divide-[#EDF1FA]">
            {statusEntries.map((entry) => (
              <article
                key={entry.certificateId}
                className="flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <h3 className="font-medium text-[#000F3E]">
                    {entry.title}
                  </h3>

                  <p className="mt-1 text-sm text-[#6B7494]">
                    {entry.institutionName ?? "Issuing institution"} ·{" "}
                    {entry.certificateId}
                  </p>
                </div>

                <span
                  className={`w-fit rounded-full px-3 py-1 text-xs font-medium ${claimStatusClasses[entry.status]}`}
                >
                  <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />
                  {entry.status}
                </span>
              </article>
            ))}
          </div>
        )}
      </section>

      {busy && (
        <p className="sr-only" aria-live="polite">
          Submitting request
        </p>
      )}

    </PageContainer>
  );
}
