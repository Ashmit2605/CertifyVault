
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  Award,
  Building2,
  CalendarDays,
  FileUp,
  Loader2,
  Mail,
  Search,
  ShieldCheck,
  Send,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";

import {
  claimHolderDiscoveredCertificate,
  completeHolderClaimWithCode,
  claimHolderCertificateByInstitution,
  getHolderClaimRequests,
  getHolderDiscoverableCertificates,
  getActiveIssuerInstitutions,
  getHolderInvitations,
  searchHolderCertificatesByInstitution,
  sendInstitutionClaimEmailOtp,
  verifyInstitutionClaimEmailOtp,
  CLAIM_PROOF_TYPE_OPTIONS,
  requestInstitutionCertificateApproval,
  sendClaimEmailOtp,
  verifyClaimEmailOtp,
  verifyHolderClaimCode,
  type ClaimProofType,
  type HolderClaimRequest,
  type HolderDiscoverableCertificate,
  type HolderInstitutionCertificate,
  type HolderInvitation,
} from "../../utils/holderApi";
import PageContainer from "./PageContainer";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none transition focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10 placeholder:text-[#A0A9C1] disabled:cursor-not-allowed disabled:bg-[#F8FAFF]";

const labelClass = "text-sm font-medium text-[#4A5578]";

const buttonClass =
  "flex items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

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

  const [claimEmail, setClaimEmail] = useState("");
  const [emailOtp, setEmailOtp] = useState("");
  const [emailCertificates, setEmailCertificates] = useState<
    HolderDiscoverableCertificate[]
  >([]);
  const [loadingEmailCertificates, setLoadingEmailCertificates] = useState(false);
  const claimEmailInput = useRef<HTMLInputElement>(null);
  const [claimingEmailCertificateId, setClaimingEmailCertificateId] =
    useState<string | null>(null);
  const [claimedEmailCertificateId, setClaimedEmailCertificateId] = useState("");
  const [directClaimCode, setDirectClaimCode] = useState("");
  const [verifiedCodeClaim, setVerifiedCodeClaim] = useState<{
    certificateId: string;
    title: string;
    institutionName: string | null;
  } | null>(null);
  const [claimCodeBusy, setClaimCodeBusy] = useState(false);
  const [claimCodeMessage, setClaimCodeMessage] = useState("");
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
  const [institutions, setInstitutions] = useState<string[]>([]);
  const [discoveryHolderFullName, setDiscoveryHolderFullName] = useState("");
  const [discoveryDateOfBirth, setDiscoveryDateOfBirth] = useState("");
  const [discoveryInstitutionReference, setDiscoveryInstitutionReference] =
    useState("");
  const [discoveryPrn, setDiscoveryPrn] = useState("");
  const [discoverySeatNumber, setDiscoverySeatNumber] = useState("");
  const [discoveryMotherName, setDiscoveryMotherName] = useState("");
  const [discoveryUseReference, setDiscoveryUseReference] = useState(true);
  const [discoveryVerificationOtp, setDiscoveryVerificationOtp] =
    useState("");
  const [discoveryMaskedEmail, setDiscoveryMaskedEmail] = useState("");
  const [discoveryOtpSent, setDiscoveryOtpSent] = useState(false);
  const [discoveryOtpVerified, setDiscoveryOtpVerified] = useState(false);
  const [discoveryVerificationBusy, setDiscoveryVerificationBusy] =
    useState(false);
  const [discoveryApprovalSubmitted, setDiscoveryApprovalSubmitted] =
    useState(false);
  const [showProofUploadForm, setShowProofUploadForm] = useState(false);
  const [proofType, setProofType] = useState<ClaimProofType>("student_id");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofNote, setProofNote] = useState("");
  const proofFileInputRef = useRef<HTMLInputElement>(null);
  const [discoveryCriteria, setDiscoveryCriteria] = useState<{
    institutionName: string;
    holderFullName: string;
    institutionReference?: string;
    prn?: string;
    seatNumber?: string;
    dateOfBirth?: string;
    motherName?: string;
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

      const [pendingInvitations, requests, issuerInstitutions] = await Promise.all([
        getHolderInvitations(token),
        getHolderClaimRequests(token),
        getActiveIssuerInstitutions(token),
      ]);

      setError("");
      setInvitations(pendingInvitations);
      setClaims(requests);
      setInstitutions(issuerInstitutions);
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
    if (!claimEmailInput.current?.reportValidity()) return;
    setSendingEmailOtp(true);
    setOtpFeedback(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const email = claimEmail.trim().toLowerCase();
      const result = await sendClaimEmailOtp(token, email);
      setEmailOtp("");
      setEmailOtpSent(true);
      setEmailOtpVerified(false);
      setEmailCertificates([]);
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
      const email = claimEmail.trim().toLowerCase();
      const message = await verifyClaimEmailOtp(token, emailOtp, email);
      setLoadingEmailCertificates(true);
      const certificates = await getHolderDiscoverableCertificates(token, email);
      setEmailCertificates(certificates);
      setEmailOtpVerified(true);
      setOtpFeedback({ type: "success", message });
    } catch (verifyError) {
      setOtpFeedback({
        type: "error",
        message:
          verifyError instanceof Error
            ? verifyError.message
            : "The verification code could not be verified.",
      });
    } finally {
      setLoadingEmailCertificates(false);
      setVerifyingEmailOtp(false);
    }
  };

  const claimEmailCertificate = async (
    certificate: HolderDiscoverableCertificate,
  ) => {
    if (claimingEmailCertificateId !== null || !emailOtpVerified) return;
    setClaimingEmailCertificateId(certificate.certificateId);
    setClaimedEmailCertificateId("");
    setOtpFeedback(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await claimHolderDiscoveredCertificate(
        token,
        certificate.certificateId,
        claimEmail.trim().toLowerCase(),
      );
      setEmailCertificates((current) =>
        current.filter(
          (item) => item.certificateId !== certificate.certificateId,
        ),
      );
      setClaimedEmailCertificateId(certificate.certificateId);
      setEmailOtp("");
      setEmailOtpSent(false);
      setEmailOtpVerified(false);
      setOtpFeedback({
        type: "success",
        message:
          "Certificate claimed. Verify your email again before claiming another certificate.",
      });
    } catch (claimError) {
      setOtpFeedback({
        type: "error",
        message:
          claimError instanceof Error
            ? claimError.message
            : "The certificate could not be claimed.",
      });
    } finally {
      setClaimingEmailCertificateId(null);
    }
  };

  const checkClaimCode = async () => {
    setClaimCodeBusy(true);
    setClaimCodeMessage("");
    setVerifiedCodeClaim(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const result = await verifyHolderClaimCode(token, directClaimCode.trim());
      setVerifiedCodeClaim(result);
    } catch (verificationError) {
      setClaimCodeMessage(
        verificationError instanceof Error
          ? verificationError.message
          : "The claim code could not be verified.",
      );
    } finally {
      setClaimCodeBusy(false);
    }
  };

  const submitClaimCode = async () => {
    if (!verifiedCodeClaim || claimCodeBusy) return;
    setClaimCodeBusy(true);
    setClaimCodeMessage("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await completeHolderClaimWithCode(token, directClaimCode.trim());
      setClaimCodeMessage("Certificate claimed and added to your wallet.");
      setVerifiedCodeClaim(null);
      setDirectClaimCode("");
      await loadClaims();
    } catch (claimError) {
      setClaimCodeMessage(
        claimError instanceof Error
          ? claimError.message
          : "The certificate could not be claimed.",
      );
    } finally {
      setClaimCodeBusy(false);
    }
  };

  const searchInstitutionCertificates = async (criteria: {
    institutionName: string;
    holderFullName: string;
    institutionReference?: string;
    prn?: string;
    seatNumber?: string;
    dateOfBirth?: string;
    motherName?: string;
  }) => {
    setDiscoveryLoading(true);
    setDiscoveryError("");
    setDiscoveryCertificates([]);
    setClaimedCertificateId("");
    setDiscoverySearched(true);
    setDiscoveryCriteria(criteria);
    setDiscoveryOtpSent(false);
    setDiscoveryOtpVerified(false);
    setDiscoveryVerificationOtp("");
    setDiscoveryMaskedEmail("");
    setDiscoveryApprovalSubmitted(false);
    setShowProofUploadForm(false);
    setProofType("student_id");
    setProofFile(null);
    setProofNote("");
    if (proofFileInputRef.current) proofFileInputRef.current.value = "";
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const results = await searchHolderCertificatesByInstitution(
        token,
        criteria.institutionName,
        criteria.holderFullName,
        criteria,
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
      ...(discoveryUseReference
        ? { institutionReference: discoveryInstitutionReference.trim() }
        : {
            prn: discoveryPrn.trim() || undefined,
            seatNumber: discoverySeatNumber.trim() || undefined,
            dateOfBirth: discoveryDateOfBirth || undefined,
            motherName: discoveryMotherName.trim() || undefined,
          }),
    });
  };

  const sendDiscoveryVerificationOtp = async () => {
    if (!discoveryCriteria || discoveryCertificates.length !== 1) return;
    setDiscoveryVerificationBusy(true);
    setDiscoveryError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const candidate = discoveryCertificates[0];
      const result = await sendInstitutionClaimEmailOtp(
        token,
        candidate.certificateId,
        discoveryCriteria.institutionName,
        discoveryCriteria.holderFullName,
        discoveryCriteria,
      );
      setDiscoveryMaskedEmail(result.maskedEmail);
      setDiscoveryOtpSent(true);
      setDiscoveryOtpVerified(false);
      setDiscoveryVerificationOtp("");
    } catch (sendError) {
      setDiscoveryError(
        sendError instanceof Error
          ? sendError.message
          : "The original issued email verification could not be started.",
      );
    } finally {
      setDiscoveryVerificationBusy(false);
    }
  };

  const verifyDiscoveryOtp = async () => {
    if (
      !discoveryCriteria ||
      discoveryCertificates.length !== 1 ||
      discoveryVerificationOtp.length !== 6
    ) return;
    setDiscoveryVerificationBusy(true);
    setDiscoveryError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await verifyInstitutionClaimEmailOtp(
        token,
        discoveryCertificates[0].certificateId,
        discoveryCriteria.institutionName,
        discoveryCriteria.holderFullName,
        discoveryVerificationOtp,
        discoveryCriteria,
      );
      setDiscoveryOtpVerified(true);
    } catch (verifyError) {
      setDiscoveryError(
        verifyError instanceof Error
          ? verifyError.message
          : "The verification code could not be verified.",
      );
    } finally {
      setDiscoveryVerificationBusy(false);
    }
  };

  const requestDiscoveryApproval = async () => {
    if (!discoveryCriteria || discoveryCertificates.length !== 1) return;
    if (!proofFile) {
      setDiscoveryError("Upload a supporting proof document (PDF or image) to continue.");
      return;
    }
    if (proofFile.size > 10 * 1024 * 1024) {
      setDiscoveryError("Supporting proof must be 10 MB or smaller.");
      return;
    }
    setDiscoveryVerificationBusy(true);
    setDiscoveryError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await requestInstitutionCertificateApproval(
        token,
        discoveryCertificates[0].certificateId,
        discoveryCriteria.institutionName,
        discoveryCriteria.holderFullName,
        discoveryCriteria,
        {
          proofType,
          note: proofNote,
          file: proofFile,
        },
      );
      setDiscoveryCertificates([]);
      setDiscoveryError("");
      setDiscoverySearched(true);
      setDiscoveryMaskedEmail("");
      setDiscoveryOtpSent(false);
      setDiscoveryOtpVerified(false);
      setShowProofUploadForm(false);
      setProofFile(null);
      setProofNote("");
      if (proofFileInputRef.current) proofFileInputRef.current.value = "";
      setDiscoveryApprovalSubmitted(true);
      await loadClaims();
    } catch (requestError) {
      setDiscoveryError(
        requestError instanceof Error
          ? requestError.message
          : "The institutional approval request could not be submitted.",
      );
    } finally {
      setDiscoveryVerificationBusy(false);
    }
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
        discoveryCriteria,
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
          Claim an invitation or request ownership verification for an eligible certificate.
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

            

            <div>
              <h2 className="font-semibold text-[#000F3E]">
                1. Claim through Email Invitation
              </h2>

              <p className="mt-1 text-sm text-[#6B7494]">
                Use the invitation link in your email or enter the one-time claim code below.
              </p>
            </div>

          </div>
        </div>

        <div className="space-y-5 p-5 sm:p-6">

          <div className="rounded-xl border border-[#E4EAFB] bg-[#FBFCFF] p-4">
            <label htmlFor="direct-claim-code" className={labelClass}>
              Invitation claim code
            </label>
            <p className="mt-1 text-xs text-[#8993B4]">
              Enter the unique code sent by your institution. Claim codes can only be used once.
            </p>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              <input
                id="direct-claim-code"
                value={directClaimCode}
                onChange={(event) => {
                  setDirectClaimCode(event.target.value.toUpperCase());
                  setVerifiedCodeClaim(null);
                  setClaimCodeMessage("");
                }}
                autoComplete="one-time-code"
                maxLength={23}
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                className={inputClass}
                aria-label="Invitation claim code"
              />
              <button
                type="button"
                disabled={claimCodeBusy || directClaimCode.replace(/[\s-]/g, "").length !== 20}
                onClick={() => void checkClaimCode()}
                className={`${buttonClass} shrink-0`}
              >
                {claimCodeBusy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                Verify code
              </button>
            </div>
            {verifiedCodeClaim && (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-sm font-semibold text-emerald-900">{verifiedCodeClaim.title}</p>
                <p className="mt-1 text-xs text-emerald-800">
                  Issued by {verifiedCodeClaim.institutionName ?? "your institution"}
                </p>
                <button
                  type="button"
                  disabled={claimCodeBusy}
                  onClick={() => void submitClaimCode()}
                  className={`${buttonClass} mt-3`}
                >
                  {claimCodeBusy ? <Loader2 size={16} className="animate-spin" /> : null}
                  Confirm and claim
                </button>
              </div>
            )}
            {claimCodeMessage && (
              <p role="status" className="mt-3 text-sm text-[#4A5578]">
                {claimCodeMessage}
              </p>
            )}
          </div>

        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#EAF1FF] bg-white">
        <div className="border-b border-[#EDF1FA] bg-[#F8FAFF] px-5 py-4">
          <h2 className="font-semibold text-[#000F3E]">
            2. Claim through issuer email
          </h2>
          <p className="mt-1 text-sm text-[#6B7494]">
            Enter the email address on your certificate, verify it with an OTP,
            and view all eligible unclaimed certificates.
          </p>
        </div>
        <div className="space-y-5 p-5 sm:p-6">
          <div>
            <label className={labelClass}>
              Email address used by the issuer
            </label>
            <input
              ref={claimEmailInput}
              type="email"
              required
              maxLength={320}
              autoComplete="email"
              value={claimEmail}
              onChange={(event) => {
                setClaimEmail(event.target.value);
                setEmailOtp("");
                setEmailOtpSent(false);
                setEmailOtpVerified(false);
                setEmailCertificates([]);
                setClaimedEmailCertificateId("");
                setOtpFeedback(null);
              }}
              disabled={
                sendingEmailOtp ||
                verifyingEmailOtp ||
                (emailOtpSent && !emailOtpVerified)
              }
              className={inputClass}
              placeholder="Enter the email address on your certificate"
            />
            <p className="mt-2 text-xs text-[#8993B4]">
              We’ll send a one-time code to this address if it has eligible
              unclaimed certificates. This can differ from your account email.
            </p>
          </div>

          {/* SEND OTP BUTTON */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">

            <p className="text-xs text-[#8993B4]">
              Receive a 6-digit verification code in your email.
            </p>

            <button
              type="button"
              disabled={sendingEmailOtp || !claimEmail.trim()}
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
              {maskedOtpEmail
                ? `Enter the code sent to ${maskedOtpEmail}.`
                : "Enter the 6-digit code sent to the issuer email."}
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

          {loadingEmailCertificates && (
            <div role="status" className="flex items-center gap-2 text-sm text-[#6B7494]">
              <Loader2 size={16} className="animate-spin" />
              Loading certificates for this email…
            </div>
          )}

          {(emailOtpVerified || claimedEmailCertificateId) &&
            !loadingEmailCertificates &&
            emailCertificates.length === 0 && (
            <p className="rounded-xl border border-[#E4EAFB] bg-[#F8FAFF] px-4 py-3 text-sm text-[#6B7494]">
              {claimedEmailCertificateId
                ? "There are no more eligible unclaimed certificates for this email."
                : "No eligible unclaimed certificates were found for this email."}
            </p>
          )}

          {emailCertificates.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[#000F3E]">
                Unclaimed certificates for {maskedOtpEmail}
              </h3>
              <ul className="grid gap-3 sm:grid-cols-2">
                {emailCertificates.map((certificate) => (
                  <li
                    key={certificate.certificateId}
                    className="rounded-xl border border-[#E4EAFB] bg-[#FBFCFF] p-4"
                  >
                    <p className="font-semibold text-[#000F3E]">{certificate.title}</p>
                    <p className="mt-1 text-sm text-[#6B7494]">
                      {certificate.institutionName ?? "Issuing institution"}
                    </p>
                    <p className="mt-2 break-all text-xs text-[#8993B4]">
                      Certificate ID: {certificate.certificateId}
                    </p>
                    <button
                      type="button"
                      disabled={
                        !emailOtpVerified ||
                        claimingEmailCertificateId !== null
                      }
                      onClick={() => void claimEmailCertificate(certificate)}
                      className={`${buttonClass} mt-4 w-full`}
                    >
                      {claimingEmailCertificateId === certificate.certificateId ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <ShieldCheck size={16} />
                      )}
                      Claim certificate
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

        </div>
      </section>

      <section className="space-y-5 rounded-2xl border border-[#EAF1FF] bg-white p-5 sm:p-6">
        <header>
          <h2 className="font-semibold text-[#000F3E]">
            3. Personal / Institutional Identification
          </h2>
          <p className="mt-1 text-sm text-[#6B7494]">
            Identify a certificate by institution reference or verified institutional details.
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
                {institutions.length > 0
                  ? "Select an institution"
                  : "No issuer institutions available"}
              </option>
              {institutions.map((institution) => (
                <option key={institution} value={institution}>
                  {institution}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="sm:col-span-2">
            <legend className={labelClass}>Identification method</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setDiscoveryUseReference(true)}
                className={`rounded-lg px-3 py-2 text-sm font-medium ${
                  discoveryUseReference
                    ? "bg-[#0050F5] text-white"
                    : "border border-[#E4EAFB] bg-white text-[#4A5578]"
                }`}
              >
                Institution Reference
              </button>
              <button
                type="button"
                onClick={() => setDiscoveryUseReference(false)}
                className={`rounded-lg px-3 py-2 text-sm font-medium ${
                  !discoveryUseReference
                    ? "bg-[#0050F5] text-white"
                    : "border border-[#E4EAFB] bg-white text-[#4A5578]"
                }`}
              >
                Institution details (no reference)
              </button>
            </div>
          </fieldset>

          {discoveryUseReference ? (
            <label className={`${labelClass} sm:col-span-2`}>
              Institution Reference
              <input
                required
                type="text"
                maxLength={255}
                value={discoveryInstitutionReference}
                onChange={(event) =>
                  setDiscoveryInstitutionReference(event.target.value)
                }
                className={inputClass}
                placeholder="Enter the reference provided by your institution"
              />
            </label>
          ) : (
            <>
              <label className={labelClass}>
                Full name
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
                PRN / Enrollment number
                <input
                  type="text"
                  maxLength={255}
                  value={discoveryPrn}
                  onChange={(event) => setDiscoveryPrn(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className={labelClass}>
                Seat / Roll number
                <input
                  type="text"
                  maxLength={255}
                  value={discoverySeatNumber}
                  onChange={(event) =>
                    setDiscoverySeatNumber(event.target.value)
                  }
                  className={inputClass}
                />
              </label>
              <label className={labelClass}>
                Date of birth
                <input
                  type="date"
                  value={discoveryDateOfBirth}
                  onChange={(event) =>
                    setDiscoveryDateOfBirth(event.target.value)
                  }
                  className={inputClass}
                />
              </label>
              <label className={labelClass}>
                Mother's name
                <input
                  type="text"
                  maxLength={255}
                  value={discoveryMotherName}
                  onChange={(event) =>
                    setDiscoveryMotherName(event.target.value)
                  }
                  className={inputClass}
                />
              </label>
            </>
          )}

          <button
            type="submit"
            disabled={
              discoveryLoading ||
              !discoveryInstitution ||
              (discoveryUseReference
                ? !discoveryInstitutionReference.trim()
                : !(
                    discoveryHolderFullName.trim() &&
                    (
                      discoveryPrn.trim() ||
                      discoverySeatNumber.trim() ||
                      discoveryDateOfBirth ||
                      discoveryMotherName.trim()
                    )
                  ))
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

        {discoveryApprovalSubmitted && (
          <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Institutional approval has been requested. You can track its status below.
          </p>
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
        ) : discoveryCertificates.length > 1 ? (
          <p className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-800">
            Multiple eligible certificates matched. Add a PRN, seat number, date of birth,
            or mother's name and search again.
          </p>
        ) : discoveryCertificates.length === 1 && !discoveryOtpVerified ? (
          <div className="rounded-2xl border border-[#E4EAFB] bg-[#FBFCFF] p-5">
            <h3 className="font-semibold text-[#000F3E]">
              Verify ownership
            </h3>
            <p className="mt-1 text-sm text-[#6B7494]">
              Identification is complete. Certificate details will only be shown after trusted verification.
            </p>
            {!discoveryOtpSent ? (
              <button
                type="button"
                disabled={discoveryVerificationBusy}
                onClick={() => void sendDiscoveryVerificationOtp()}
                className={`${buttonClass} mt-4`}
              >
                {discoveryVerificationBusy ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Mail size={16} />
                )}
                Send code to original issued email
              </button>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-xs text-[#8993B4]">
                  Enter the 6-digit code sent to {discoveryMaskedEmail}.
                </p>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={discoveryVerificationOtp}
                  onChange={(event) =>
                    setDiscoveryVerificationOtp(
                      event.target.value.replace(/\D/g, "").slice(0, 6),
                    )
                  }
                  className={inputClass}
                  placeholder="Enter 6-digit OTP"
                  autoComplete="one-time-code"
                />
                <button
                  type="button"
                  disabled={
                    discoveryVerificationBusy ||
                    discoveryVerificationOtp.length !== 6
                  }
                  onClick={() => void verifyDiscoveryOtp()}
                  className={buttonClass}
                >
                  {discoveryVerificationBusy ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <ShieldCheck size={16} />
                  )}
                  Verify ownership
                </button>
              </div>
            )}
            {!showProofUploadForm ? (
              <button
                type="button"
                disabled={discoveryVerificationBusy}
                onClick={() => {
                  setDiscoveryError("");
                  setShowProofUploadForm(true);
                }}
                className="mt-4 block text-sm font-semibold text-[#0050F5] underline underline-offset-2"
              >
                No access to the original email? Request institutional approval
              </button>
            ) : (
              <div className="mt-5 space-y-4 rounded-xl border border-[#DCE7FF] bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[#000F3E]">
                      Upload supporting proof of ownership
                    </h4>
                    <p className="mt-0.5 text-xs text-[#6B7494]">
                      Your institution will review this document side-by-side with your certificate before approving access.
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Cancel supporting proof upload"
                    onClick={() => {
                      setShowProofUploadForm(false);
                      setProofFile(null);
                      setProofNote("");
                      if (proofFileInputRef.current) proofFileInputRef.current.value = "";
                    }}
                    className="rounded-lg p-1 text-[#8993B4] hover:bg-slate-100 hover:text-[#000F3E]"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div>
                  <label htmlFor="claim-proof-type" className={labelClass}>
                    Proof document type <span className="text-rose-500">*</span>
                  </label>
                  <select
                    id="claim-proof-type"
                    value={proofType}
                    onChange={(event) => setProofType(event.target.value as ClaimProofType)}
                    disabled={discoveryVerificationBusy}
                    className={inputClass}
                  >
                    {CLAIM_PROOF_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="claim-proof-file" className={labelClass}>
                    Supporting proof file (PDF or image, max 10 MB){" "}
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    ref={proofFileInputRef}
                    id="claim-proof-file"
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/gif,image/webp"
                    disabled={discoveryVerificationBusy}
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      if (file && file.size > 10 * 1024 * 1024) {
                        setDiscoveryError("Supporting proof must be 10 MB or smaller.");
                        setProofFile(null);
                        event.target.value = "";
                        return;
                      }
                      setDiscoveryError("");
                      setProofFile(file);
                    }}
                    className="mt-1.5 block w-full cursor-pointer rounded-xl border border-dashed border-[#C7D7FE] bg-[#F8FAFF] px-3.5 py-3 text-sm text-[#4A5578] file:mr-3 file:rounded-lg file:border-0 file:bg-[#EAF1FF] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#0050F5] hover:file:bg-[#DCE7FF] disabled:cursor-not-allowed disabled:opacity-60"
                  />
                  {proofFile && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#E4EAFB] bg-[#FBFCFF] px-3 py-2 text-xs text-[#000F3E]">
                      <span className="flex min-w-0 items-center gap-2">
                        <FileUp size={14} className="shrink-0 text-[#0050F5]" />
                        <span className="truncate font-medium">{proofFile.name}</span>
                        <span className="shrink-0 text-[#8993B4]">
                          ({(proofFile.size / 1024 / 1024).toFixed(2)} MB)
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setProofFile(null);
                          if (proofFileInputRef.current) proofFileInputRef.current.value = "";
                        }}
                        className="shrink-0 font-semibold text-rose-600 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="claim-proof-note" className={labelClass}>
                    Note for the issuer <span className="text-[#8993B4]">(optional)</span>
                  </label>
                  <textarea
                    id="claim-proof-note"
                    rows={2}
                    maxLength={500}
                    value={proofNote}
                    onChange={(event) => setProofNote(event.target.value)}
                    disabled={discoveryVerificationBusy}
                    placeholder="Briefly explain why you cannot access the original issued email or describe your attached proof."
                    className={inputClass}
                  />
                </div>

                <p className="rounded-lg bg-[#F8FAFF] px-3 py-2 text-[11px] text-[#6B7494]">
                  Stored privately and accessible only to the issuing institution to verify this claim.
                </p>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={discoveryVerificationBusy || !proofFile}
                    onClick={() => void requestDiscoveryApproval()}
                    className={buttonClass}
                  >
                    {discoveryVerificationBusy ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Send size={16} />
                    )}
                    Submit approval request
                  </button>
                  <button
                    type="button"
                    disabled={discoveryVerificationBusy}
                    onClick={() => {
                      setShowProofUploadForm(false);
                      setProofFile(null);
                      setProofNote("");
                      if (proofFileInputRef.current) proofFileInputRef.current.value = "";
                    }}
                    className="text-sm font-medium text-[#6B7494] hover:text-[#000F3E]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : discoveryOtpVerified ? (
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
        ) : null}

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
