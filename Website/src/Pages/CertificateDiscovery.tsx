import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Link } from "react-router-dom";
import { Award, Building2, CalendarDays, Loader2, Search } from "lucide-react";
import {
  claimHolderDiscoveredCertificate,
  getHolderDiscoverableCertificates,
  type HolderDiscoverableCertificate,
} from "../utils/holderApi";

function formatDate(value: string) {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString();
}

export default function CertificateDiscovery() {
  const { getToken } = useAuth();
  const [certificates, setCertificates] = useState<
    HolderDiscoverableCertificate[]
  >([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [claimingCertificateId, setClaimingCertificateId] = useState<
    string | null
  >(null);
  const [claimedCertificateId, setClaimedCertificateId] = useState("");
  const [error, setError] = useState("");

  const loadCertificates = useCallback(async () => {
    setLoading(true);
    setError("");
    setCertificates([]);
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      setCertificates(await getHolderDiscoverableCertificates(token));
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Certificates could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadCertificates(), 0);
    return () => window.clearTimeout(timer);
  }, [loadCertificates]);

  const filteredCertificates = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return certificates;
    return certificates.filter((certificate) =>
      [
        certificate.title,
        certificate.institutionName ?? "",
        certificate.certificateId,
      ].some((value) => value.toLowerCase().includes(query)),
    );
  }, [certificates, search]);

  const claimCertificate = async (certificate: HolderDiscoverableCertificate) => {
    if (claimingCertificateId !== null) return;
    setClaimingCertificateId(certificate.certificateId);
    setClaimedCertificateId("");
    setError("");
    try {
      const sessionToken = await getToken();
      if (!sessionToken) throw new Error("Your secure session is unavailable.");
      await claimHolderDiscoveredCertificate(
        sessionToken,
        certificate.certificateId,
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
          Discover issued certificates matching your registered email after
          verifying your account email.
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

      <label className="relative block">
        <span className="sr-only">Search certificates</span>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8993B4]"
        />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search title, institution, or certificate ID"
          className="w-full rounded-xl border border-[#E4EAFB] bg-white py-3 pl-11 pr-4 text-sm text-[#000F3E] outline-none transition placeholder:text-[#A0A9C1] focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10"
        />
      </label>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <span>{error}</span>
          {!loading && (
            <button
              type="button"
              onClick={() => void loadCertificates()}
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
          Loading certificates...
        </div>
      ) : certificates.length === 0 ? (
        error ? null : (
          <p className="rounded-2xl border border-[#E4EAFB] bg-white px-5 py-12 text-center text-sm text-[#6B7494]">
            No eligible unclaimed certificates were found for your registered
            email.
          </p>
        )
      ) : filteredCertificates.length === 0 ? (
        <p className="rounded-2xl border border-[#E4EAFB] bg-white px-5 py-12 text-center text-sm text-[#6B7494]">
          No matching certificates found.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {filteredCertificates.map((certificate) => (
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
    </main>
  );
}
