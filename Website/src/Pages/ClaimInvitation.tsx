import { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import {
  completeCredentialClaim,
  publicVerifyClaimInvitation,
  sendClaimEmailOtp,
  verifyClaimInvitation,
  verifyClaimEmailOtp,
} from "../utils/holderApi";

type ClaimDetails = {
  claimId: number;
  certificateId: string;
  title: string;
  institutionName: string | null;
};

export default function ClaimInvitation() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const claimIdValue = Number(searchParams.get("claimId"));
  const invitationToken = searchParams.get("token") ?? "";
  const [details, setDetails] = useState<ClaimDetails | null>(null);
  const [claimed, setClaimed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [publicDetails, setPublicDetails] = useState<(ClaimDetails & { recipientEmailMasked: string }) | null>(null);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [maskedEmail, setMaskedEmail] = useState("");

  useEffect(() => {
    let active = true;
    if (!isLoaded || !Number.isSafeInteger(claimIdValue) || claimIdValue < 1 || !invitationToken) {
      return () => { active = false; };
    }
    void (async () => {
      setBusy(true);
      setError("");
      try {
        if (!isSignedIn) {
          const verified = await publicVerifyClaimInvitation(claimIdValue, invitationToken);
          if (active) setPublicDetails(verified);
          return;
        }
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const verified = await verifyClaimInvitation(token, claimIdValue, invitationToken);
        if (active) setDetails(verified);
      } catch (verificationError) {
        if (active) {
          const message = verificationError instanceof Error ? verificationError.message : "The invitation could not be verified.";
          if (/verify|email/i.test(message)) {
            try {
              const authToken = await getToken();
              if (!authToken) throw verificationError;
              const sent = await sendClaimEmailOtp(authToken, undefined, claimIdValue, invitationToken);
              setOtpSent(true);
              setMaskedEmail(sent.maskedEmail);
            } catch {
              setError(message);
            }
          } else {
            setError(message);
          }
        }
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => { active = false; };
  }, [claimIdValue, getToken, invitationToken, isLoaded, isSignedIn]);

  const claimCredential = async () => {
    if (!details) return;
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await completeCredentialClaim(token, details.claimId, invitationToken);
      setClaimed(true);
    } catch (claimError) {
      setError(claimError instanceof Error ? claimError.message : "The credential could not be claimed.");
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await verifyClaimEmailOtp(token, otp, undefined, claimIdValue, invitationToken);
      setOtpVerified(true);
      const verified = await verifyClaimInvitation(token, claimIdValue, invitationToken);
      setDetails(verified);
    } catch (verificationError) {
      setError(verificationError instanceof Error ? verificationError.message : "The verification code is invalid.");
    } finally {
      setBusy(false);
    }
  };

  const returnTo = `${location.pathname}${location.search}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F5F8FF] px-4 py-10">
      <section className="w-full max-w-xl rounded-3xl border border-[#E4EAFB] bg-white p-7 shadow-[0_12px_40px_rgba(0,15,62,0.08)] sm:p-10">
        <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EAF1FF] text-[#0050F5]">
          {claimed ? <CheckCircle2 className="h-6 w-6" /> : <ShieldCheck className="h-6 w-6" />}
        </div>
        <h1 className="text-2xl font-semibold text-[#000F3E]">Claim your credential</h1>
        <p className="mt-2 text-sm leading-6 text-[#6B7494]">
          Sign in or register to claim this credential. If your account email differs, we will verify the institution-issued email with a one-time code.
        </p>

        {!isLoaded || busy ? (
          <div className="mt-7 flex items-center gap-2 text-sm text-[#6B7494]"><Loader2 className="h-4 w-4 animate-spin" />Verifying invitation…</div>
        ) : !isSignedIn ? (
          <div className="mt-7 space-y-3">
            {publicDetails && (
              <div className="rounded-xl border border-[#E4EAFB] bg-[#FBFCFF] p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#8993B4]">From {publicDetails.institutionName ?? "your institution"}</p>
                <p className="mt-2 font-semibold text-[#000F3E]">{publicDetails.title}</p>
                <p className="mt-1 text-xs text-[#8993B4]">Invitation sent to {publicDetails.recipientEmailMasked}</p>
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <Link to="/app/login" state={{ from: returnTo }} className="inline-flex rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white no-underline hover:bg-[#0041CC]">Sign in</Link>
              <Link to="/app/register" state={{ from: returnTo }} className="inline-flex rounded-xl border border-[#0050F5] px-5 py-3 text-sm font-semibold text-[#0050F5] no-underline">Create account</Link>
            </div>
          </div>
        ) : otpSent && !otpVerified ? (
          <div className="mt-7 rounded-2xl border border-[#E4EAFB] bg-[#FBFCFF] p-5">
            <p className="text-sm text-[#4A5578]">Enter the 6-digit code sent to {maskedEmail}.</p>
            <input value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength={6} className="mt-3 w-full rounded-xl border border-[#E4EAFB] px-4 py-3 text-center text-lg tracking-[0.35em]" />
            <button type="button" disabled={busy || otp.length !== 6} onClick={() => void verifyOtp()} className="mt-4 w-full rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">Verify code</button>
          </div>
        ) : claimed ? (
          <div className="mt-7">
            <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Credential claimed and added to your wallet.</p>
            <Link to="/holderdashboard/certificates" className="mt-4 inline-flex rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white no-underline hover:bg-[#0041CC]">Open wallet</Link>
          </div>
        ) : details ? (
          <div className="mt-7 rounded-2xl border border-[#E4EAFB] bg-[#FBFCFF] p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#8993B4]">From {details.institutionName ?? "your institution"}</p>
            <h2 className="mt-2 text-lg font-semibold text-[#000F3E]">{details.title}</h2>
            <p className="mt-1 break-all text-xs text-[#8993B4]">{details.certificateId}</p>
            <button type="button" disabled={busy} onClick={() => void claimCredential()} className="mt-5 w-full rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white hover:bg-[#0041CC] disabled:opacity-50">Claim credential</button>
          </div>
        ) : (
          <p className="mt-7 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">This invitation link is invalid or expired.</p>
        )}
        {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      </section>
    </main>
  );
}
