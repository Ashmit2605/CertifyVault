
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  Loader2,
  Mail,
  Search,
  ShieldCheck,
  Send,
} from "lucide-react";

import {
  getHolderClaimRequests,
  getHolderInvitations,
  requestCredentialDiscovery,
  sendClaimEmailOtp,
  verifyClaimEmailOtp,
  type HolderClaimRequest,
  type HolderInvitation,
} from "../../utils/holderApi";
import PageContainer from "./PageContainer";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none transition focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10 placeholder:text-[#A0A9C1] disabled:cursor-not-allowed disabled:bg-[#F8FAFF]";

const labelClass = "text-sm font-medium text-[#4A5578]";

const buttonClass =
  "flex items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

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
  const [institutionName, setInstitutionName] = useState("");
  const [institutionReference, setInstitutionReference] = useState("");

  const [invitations, setInvitations] = useState<HolderInvitation[]>([]);
  const [claims, setClaims] = useState<HolderClaimRequest[]>([]);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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

  const discover = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await requestCredentialDiscovery(
        token,
        institutionName.trim(),
        institutionReference.trim(),
      );
      setNotice("Request submitted. The institution will review matching credentials.");
      await loadClaims();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The request could not be submitted.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageContainer className="space-y-6">

      {/* PAGE HEADING */}
      <header>
        <h1 className="text-2xl font-semibold text-[#000F3E]">
          Claim credentials
        </h1>

        <p className="mt-1 text-sm text-[#6B7494]">
          Accept an institution invitation or request a search using your verified account email and institution reference.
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
      {notice && (
        <p
          role="status"
          className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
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

      {/* OR SEPARATOR */}
      <div className="flex items-center gap-4">
        <div className="h-px flex-1 bg-[#EAF1FF]" />

        <span className="text-xs font-semibold text-[#8993B4]">
          OR
        </span>

        <div className="h-px flex-1 bg-[#EAF1FF]" />
      </div>

      <form
        onSubmit={(event) => void discover(event)}
        className="grid gap-4 rounded-2xl border border-[#EAF1FF] bg-white p-6 sm:grid-cols-2"
      >
        <div className="sm:col-span-2">
          <h2 className="font-semibold text-[#000F3E]">Find an unclaimed credential</h2>
          <p className="mt-1 text-sm text-[#6B7494]">
            The institution receives a request only when an exact name and verified-email/reference match is found. The response does not reveal whether a record exists.
          </p>
        </div>
        <label className="text-sm font-medium text-[#4A5578]">
          Institution name
          <input
            required
            maxLength={255}
            value={institutionName}
            onChange={(event) => setInstitutionName(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] px-3.5 py-3"
          />
        </label>
        <label className="text-sm font-medium text-[#4A5578]">
          Student / institution reference
          <input
            required
            maxLength={255}
            value={institutionReference}
            onChange={(event) => setInstitutionReference(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] px-3.5 py-3"
          />
        </label>
        <button
          type="submit"
          disabled={
            busy ||
            !institutionName.trim() ||
            !institutionReference.trim()
          }
          className="flex items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-2"
        >
          <Search size={16} />
          Request credential search
        </button>
      </form>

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
        ) : invitations.length === 0 && claims.length === 0 ? (
          <p className="p-8 text-center text-sm text-[#8993B4]">
            No invitations or claim requests found.
          </p>
        ) : (
          <div className="divide-y divide-[#EDF1FA]">

            {invitations.map((invite, index) => (
              <article
                key={`${invite.claimId}-${invite.expiresAt}-${index}`}
                className="flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <h3 className="font-medium text-[#000F3E]">
                    {invite.title}
                  </h3>

                  <p className="mt-1 text-sm text-[#6B7494]">
                    {invite.institutionName ?? "Issuing institution"} ·{" "}
                    {invite.certificateId}
                  </p>
                </div>

                <span className="w-fit rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">
                  {invite.usedAt
                    ? "Claimed"
                    : invite.revokedAt
                    ? "Revoked"
                    : "Invitation sent"}
                </span>
              </article>
            ))}

            {claims.map((claim) => (
              <article
                key={claim.claimId}
                className="flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <h3 className="font-medium text-[#000F3E]">
                    {claim.title}
                  </h3>

                  <p className="mt-1 text-sm text-[#6B7494]">
                    {claim.institutionName ?? "Issuing institution"} ·{" "}
                    {claim.certificateId}
                  </p>
                </div>

                <span
                  className={`w-fit rounded-full px-3 py-1 text-xs font-medium ${
                    claim.status === "rejected"
                      ? "bg-rose-50 text-rose-700"
                      : "bg-amber-50 text-amber-800"
                  }`}
                >
                  <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />
                  {claim.status}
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
