import { useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Link } from "react-router-dom";
import { Award, Building2, CalendarDays, Loader2, Search } from "lucide-react";
import {
  claimHolderDiscoveredCertificate,
  claimHolderCertificateByInstitution,
  getHolderDiscoverableCertificates,
  searchHolderCertificatesByInstitution,
  sendClaimEmailOtp,
  verifyClaimEmailOtp,
  type HolderDiscoverableCertificate,
  type HolderInstitutionCertificate,
} from "../utils/holderApi";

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

function formatDate(value: string) {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString();
}

export default function CertificateDiscovery() {
  const { getToken } = useAuth();
  const [process2Email, setProcess2Email] = useState("");
  const [process2Otp, setProcess2Otp] = useState("");
  const [process2OtpSent, setProcess2OtpSent] = useState(false);
  const [process2OtpVerified, setProcess2OtpVerified] = useState(false);
  const [process2OtpTarget, setProcess2OtpTarget] = useState("");
  const [process2VerifiedEmail, setProcess2VerifiedEmail] = useState("");
  const [process2OtpSending, setProcess2OtpSending] = useState(false);
  const [process2OtpVerifying, setProcess2OtpVerifying] = useState(false);
  const [process2Loading, setProcess2Loading] = useState(false);
  const [process2Certificates, setProcess2Certificates] = useState<
    HolderDiscoverableCertificate[]
  >([]);
  const [process2ClaimingCertificateId, setProcess2ClaimingCertificateId] =
    useState<string | null>(null);
  const [process2ClaimedCertificateId, setProcess2ClaimedCertificateId] =
    useState("");
  const [process2Error, setProcess2Error] = useState("");
  const [process2Feedback, setProcess2Feedback] = useState("");
  const process2EmailInput = useRef<HTMLInputElement>(null);

  const [certificates, setCertificates] = useState<HolderInstitutionCertificate[]>([]);
  const [institutionName, setInstitutionName] = useState("");
  const [holderFullName, setHolderFullName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [searchCriteria, setSearchCriteria] = useState<{
    institutionName: string;
    holderFullName: string;
  } | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [claimingCertificateId, setClaimingCertificateId] = useState<
    string | null
  >(null);
  const [claimedCertificateId, setClaimedCertificateId] = useState("");
  const [error, setError] = useState("");

  const loadProcess2Certificates = async (
    email: string,
    sessionToken?: string,
  ) => {
    setProcess2Loading(true);
    setProcess2Error("");
    try {
      const token = sessionToken ?? (await getToken());
      if (!token) throw new Error("Your secure session is unavailable.");
      const results = await getHolderDiscoverableCertificates(token, email);
      setProcess2Certificates(results);
    } catch (loadError) {
      setProcess2Error(
        loadError instanceof Error
          ? loadError.message
          : "Certificates could not be loaded.",
      );
    } finally {
      setProcess2Loading(false);
    }
  };

  const changeProcess2Email = (email: string) => {
    setProcess2Email(email);
    setProcess2Otp("");
    setProcess2OtpSent(false);
    setProcess2OtpVerified(false);
    setProcess2OtpTarget("");
    setProcess2VerifiedEmail("");
    setProcess2Certificates([]);
    setProcess2ClaimedCertificateId("");
    setProcess2Error("");
    setProcess2Feedback("");
  };

  const sendProcess2Otp = async () => {
    if (!process2EmailInput.current?.reportValidity()) return;

    const email = process2Email.trim().toLowerCase();
    setProcess2OtpSending(true);
    setProcess2Error("");
    setProcess2Feedback("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const result = await sendClaimEmailOtp(token, email);
      setProcess2Otp("");
      setProcess2OtpSent(true);
      setProcess2OtpVerified(false);
      setProcess2OtpTarget(email);
      setProcess2VerifiedEmail("");
      setProcess2Certificates([]);
      setProcess2ClaimedCertificateId("");
      setProcess2Feedback(result.message);
    } catch (sendError) {
      setProcess2Error(
        sendError instanceof Error
          ? sendError.message
          : "The verification code could not be sent.",
      );
    } finally {
      setProcess2OtpSending(false);
    }
  };

  const verifyProcess2Otp = async () => {
    setProcess2OtpVerifying(true);
    setProcess2Error("");
    setProcess2Feedback("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const message = await verifyClaimEmailOtp(
        token,
        process2Otp,
        process2OtpTarget,
      );
      setProcess2OtpVerified(true);
      setProcess2VerifiedEmail(process2OtpTarget);
      setProcess2Feedback(message);
      await loadProcess2Certificates(process2OtpTarget, token);
    } catch (verifyError) {
      setProcess2Error(
        verifyError instanceof Error
          ? verifyError.message
          : "The verification code could not be verified.",
      );
    } finally {
      setProcess2OtpVerifying(false);
    }
  };

  const claimProcess2Certificate = async (
    certificate: HolderDiscoverableCertificate,
  ) => {
    if (
      process2ClaimingCertificateId !== null ||
      !process2VerifiedEmail
    ) {
      return;
    }
    setProcess2ClaimingCertificateId(certificate.certificateId);
    setProcess2ClaimedCertificateId("");
    setProcess2Error("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await claimHolderDiscoveredCertificate(
        token,
        certificate.certificateId,
        process2VerifiedEmail,
      );
      setProcess2Certificates((current) =>
        current.filter(
          (item) => item.certificateId !== certificate.certificateId,
        ),
      );
      setProcess2ClaimedCertificateId(certificate.certificateId);
      setProcess2OtpSent(false);
      setProcess2OtpVerified(false);
      setProcess2OtpTarget("");
      setProcess2VerifiedEmail("");
      setProcess2Otp("");
      setProcess2Feedback(
        "Email verification was used for this claim. Verify again before claiming another certificate.",
      );
    } catch (claimError) {
      setProcess2Error(
        claimError instanceof Error
          ? claimError.message
          : "The certificate could not be claimed.",
      );
    } finally {
      setProcess2ClaimingCertificateId(null);
    }
  };

  const runSearch = async (criteria: {
    institutionName: string;
    holderFullName: string;
  }) => {
    setLoading(true);
    setError("");
    setCertificates([]);
    setClaimedCertificateId("");
    setHasSearched(true);
    setSearchCriteria(criteria);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const results = await searchHolderCertificatesByInstitution(
        token,
        criteria.institutionName,
        criteria.holderFullName,
      );
      setCertificates(results);
    } catch (searchError) {
      setError(
        searchError instanceof Error
          ? searchError.message
          : "Certificates could not be searched.",
      );
    } finally {
      setLoading(false);
    }
  };

  const submitSearch = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runSearch({
      institutionName,
      holderFullName: holderFullName.trim(),
    });
  };

  const claimCertificate = async (certificate: HolderInstitutionCertificate) => {
    if (claimingCertificateId !== null) return;
    if (!searchCriteria) return;
    setClaimingCertificateId(certificate.certificateId);
    setClaimedCertificateId("");
    setError("");
    try {
      const sessionToken = await getToken();
      if (!sessionToken) throw new Error("Your secure session is unavailable.");
      await claimHolderCertificateByInstitution(
        sessionToken,
        certificate.certificateId,
        searchCriteria.institutionName,
        searchCriteria.holderFullName,
      );
      setCertificates((current) =>
        current.filter(
          (item) => item.certificateId !== certificate.certificateId,
        ),
      );
      setClaimedCertificateId(certificate.certificateId);
    } catch (claimError) {
      setError(
        claimError instanceof Error
          ? claimError.message
          : "The certificate could not be claimed.",
      );
    } finally {
      setClaimingCertificateId(null);
    }
  };

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:px-6 xl:px-10 xl:py-8">
      <header>
        <h1 className="text-2xl font-semibold text-[#000F3E]">
          Certificate discovery
        </h1>
        <p className="mt-1 text-sm text-[#6B7494]">
          Find issued certificates by institution and holder name.
        </p>
      </header>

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

      <section className="space-y-5 rounded-2xl border border-[#EAF1FF] bg-white p-5 sm:p-6">
        <header>
          <h2 className="font-semibold text-[#000F3E]">
            Process 2 — Claim using verified email
          </h2>
          <p className="mt-1 text-sm text-[#6B7494]">
            Verify the email address associated with the certificate to find
            eligible issued certificates.
          </p>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-[#4A5578]">
            Email address
            <input
              ref={process2EmailInput}
              required
              type="email"
              maxLength={320}
              autoComplete="email"
              value={process2Email}
              onChange={(event) => changeProcess2Email(event.target.value)}
              disabled={
                process2OtpSending ||
                process2OtpVerifying ||
                process2Loading ||
                process2ClaimingCertificateId !== null
              }
              className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none transition focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10 disabled:cursor-not-allowed disabled:bg-[#F8FAFF]"
            />
          </label>

          <div className="flex items-end">
            <button
              type="button"
              disabled={
                process2OtpSending ||
                process2OtpVerifying ||
                process2Loading ||
                process2ClaimingCertificateId !== null
              }
              onClick={() => void sendProcess2Otp()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {process2OtpSending ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Search aria-hidden="true" className="h-4 w-4" />
              )}
              {process2OtpSent ? "Resend OTP" : "Send OTP"}
            </button>
          </div>

          <label className="text-sm font-medium text-[#4A5578]">
            6-digit verification code
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={process2Otp}
              onChange={(event) =>
                setProcess2Otp(
                  event.target.value.replace(/\D/g, "").slice(0, 6),
                )
              }
              disabled={!process2OtpSent || process2OtpVerified}
              placeholder="Enter 6-digit OTP"
              className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none transition focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10 disabled:cursor-not-allowed disabled:bg-[#F8FAFF]"
            />
          </label>

          <div className="flex items-end">
            <button
              type="button"
              disabled={
                !process2OtpSent ||
                process2Otp.length !== 6 ||
                process2OtpVerifying ||
                process2OtpVerified
              }
              onClick={() => void verifyProcess2Otp()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {process2OtpVerifying ? (
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Award aria-hidden="true" className="h-4 w-4" />
              )}
              {process2OtpVerified ? "Email verified" : "Verify OTP"}
            </button>
          </div>
        </div>

        {process2Feedback && (
          <p
            role="status"
            className="text-sm text-emerald-700"
          >
            {process2Feedback}
          </p>
        )}

        {process2Error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <span>{process2Error}</span>
            {!process2Loading && process2VerifiedEmail && (
              <button
                type="button"
                onClick={() =>
                  void loadProcess2Certificates(process2VerifiedEmail)
                }
                className="font-semibold underline underline-offset-2"
              >
                Retry discovery
              </button>
            )}
          </div>
        )}

        {process2ClaimedCertificateId && (
          <p
            role="status"
            className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            Certificate {process2ClaimedCertificateId} was successfully
            claimed.{" "}
            <Link
              to="/holderdashboard/certificates"
              className="font-semibold underline underline-offset-2"
            >
              View My Certificates
            </Link>
          </p>
        )}

        {process2Loading ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 rounded-2xl border border-[#E4EAFB] bg-white px-5 py-12 text-sm text-[#6B7494]"
          >
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            Loading eligible certificates...
          </div>
        ) : process2OtpVerified && process2Certificates.length === 0 ? (
          process2Error ? null : (
            <p className="rounded-2xl border border-[#E4EAFB] bg-white px-5 py-12 text-center text-sm text-[#6B7494]">
              No eligible unclaimed certificates were found for this email.
            </p>
          )
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {process2Certificates.map((certificate) => (
              <li
                key={certificate.certificateId}
                className="flex flex-col rounded-2xl border border-[#E4EAFB] bg-white p-5 shadow-[0_8px_24px_rgba(0,15,62,0.04)]"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF1FF] text-[#0050F5]">
                    <Award aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[#000F3E]">
                      {certificate.title}
                    </h3>
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-[#6B7494]">
                      <Building2
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0"
                      />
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
                        <CalendarDays
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        />
                        Issued: {formatDate(certificate.issueDate)}
                      </span>
                    )}
                    {certificate.expiryDate && (
                      <span>Expires: {formatDate(certificate.expiryDate)}</span>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  disabled={
                    !process2VerifiedEmail ||
                    process2ClaimingCertificateId !== null ||
                    process2Loading
                  }
                  onClick={() => void claimProcess2Certificate(certificate)}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {process2ClaimingCertificateId === certificate.certificateId && (
                    <Loader2
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin"
                    />
                  )}
                  Claim
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-5">
        <header>
          <h2 className="font-semibold text-[#000F3E]">
            Process 3 — Find and claim by institution
          </h2>
        </header>

      <form
        onSubmit={(event) => void submitSearch(event)}
        className="grid gap-4 rounded-2xl border border-[#EAF1FF] bg-white p-5 sm:grid-cols-2 sm:p-6"
      >
        <label className="text-sm font-medium text-[#4A5578]">
          Institution
          <select
            required
            value={institutionName}
            onChange={(event) => setInstitutionName(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none transition focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10"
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

        <label className="text-sm font-medium text-[#4A5578]">
          Holder full name
          <input
            required
            type="text"
            maxLength={255}
            value={holderFullName}
            onChange={(event) => setHolderFullName(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none transition focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10"
          />
        </label>

        <label className="text-sm font-medium text-[#4A5578]">
          Date of birth
          <input
            required
            type="date"
            value={dateOfBirth}
            onChange={(event) => setDateOfBirth(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none transition focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10"
          />
        </label>

        <p className="self-end text-xs text-[#8993B4]">
          Date of birth is collected on this form only and is not used to match
          certificates.
        </p>

        <button
          type="submit"
          disabled={loading || !institutionName || !holderFullName.trim() || !dateOfBirth}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2"
        >
          {loading ? (
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <Search aria-hidden="true" className="h-4 w-4" />
          )}
          Search
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <span>{error}</span>
          {!loading && searchCriteria && (
            <button
              type="button"
              onClick={() => void runSearch(searchCriteria)}
              className="font-semibold underline underline-offset-2"
            >
              Try again
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div
          role="status"
          className="flex items-center justify-center gap-2 rounded-2xl border border-[#E4EAFB] bg-white px-5 py-12 text-sm text-[#6B7494]"
        >
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
          Searching certificates...
        </div>
      ) : hasSearched && certificates.length === 0 ? (
        error ? null : (
          <p className="rounded-2xl border border-[#E4EAFB] bg-white px-5 py-12 text-center text-sm text-[#6B7494]">
            No eligible certificates were found for that institution and holder
            name.
          </p>
        )
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {certificates.map((certificate) => (
            <li
              key={certificate.certificateId}
              className="flex flex-col rounded-2xl border border-[#E4EAFB] bg-white p-5 shadow-[0_8px_24px_rgba(0,15,62,0.04)]"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF1FF] text-[#0050F5]">
                  <Award aria-hidden="true" className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-semibold text-[#000F3E]">
                    {certificate.title}
                  </h2>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-[#6B7494]">
                    <Building2
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0"
                    />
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
                      <CalendarDays
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                      Issued: {formatDate(certificate.issueDate)}
                    </span>
                  )}
                  {certificate.expiryDate && (
                    <span>Expires: {formatDate(certificate.expiryDate)}</span>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={claimingCertificateId !== null}
                onClick={() => void claimCertificate(certificate)}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {claimingCertificateId === certificate.certificateId && (
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                )}
                Claim
              </button>
            </li>
          ))}
        </ul>
      )}
      </section>
    </main>
  );
}
