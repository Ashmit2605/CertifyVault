import { useEffect, useMemo, useState } from "react";
import { useAuth, useUser } from "@clerk/clerk-react";
import {
  CheckCircle2,
  Eye,
  FileCheck2,
  Loader2,
  Share2,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  getHolderCredentials,
  type HolderCredential,
} from "../../utils/holderApi";
import PageContainer from "./PageContainer";

function isRevoked(status: string) {
  return status.toLowerCase().includes("revok");
}

function isVerified(status: string) {
  return status.toLowerCase() === "issued";
}

function formatDate(value: string | null) {
  if (!value) return "Date not available";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString();
}

export default function Home() {
  const { getToken } = useAuth();
  const { user } = useUser();
  const [credentials, setCredentials] = useState<HolderCredential[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const items = await getHolderCredentials(token);
        if (active) {
          setCredentials(items);
          setError("");
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "The wallet could not be loaded.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [getToken]);

  const stats = useMemo(
    () => [
      {
        label: "Total Certificates",
        value: credentials.length,
        icon: FileCheck2,
        iconBg: "bg-[#EAF1FF]",
        iconColor: "text-[#0050F5]",
      },
      {
        label: "Verified",
        value: credentials.filter((credential) => isVerified(credential.status))
          .length,
        icon: ShieldCheck,
        iconBg: "bg-[#E8F9EF]",
        iconColor: "text-[#1AAE5F]",
      },
      {
        label: "Revoked",
        value: credentials.filter((credential) => isRevoked(credential.status))
          .length,
        icon: ShieldOff,
        iconBg: "bg-[#FDEDEE]",
        iconColor: "text-[#E5484D]",
      },
    ],
    [credentials],
  );

  const recentCertificate = credentials[0];
  const recentActivity = credentials.slice(0, 3);
  const firstName = user?.firstName?.trim();

  return (
    <PageContainer className="space-y-6">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight text-[#000F3E]">
          Welcome{firstName ? `, ${firstName}` : ""} 👋
        </h1>
        <p className="mt-1 text-[14.5px] text-[#6B7494]">
          Your credentials are safe and verified.
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex items-center gap-4 rounded-2xl border border-[#EAF1FF] bg-white p-6 shadow-[0_1px_2px_rgba(0,15,62,0.04)]"
          >
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${stat.iconBg}`}
            >
              <stat.icon
                className={`h-6 w-6 ${stat.iconColor}`}
                strokeWidth={2}
              />
            </span>
            <div>
              <p className="text-[13px] font-medium text-[#6B7494]">
                {stat.label}
              </p>
              <p className="text-[26px] font-semibold text-[#000F3E]">
                {loading ? "—" : stat.value}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-[#EAF1FF] bg-white p-7 shadow-[0_1px_2px_rgba(0,15,62,0.04)] lg:col-span-2">
          <p className="mb-4 text-[13px] font-semibold uppercase tracking-wide text-[#8993B4]">
            Recent Certificate
          </p>
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2
                className="h-6 w-6 animate-spin text-[#0050F5]"
                aria-label="Loading credentials"
              />
            </div>
          ) : recentCertificate ? (
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#EAF1FF] text-2xl">
                  🎓
                </span>
                <div>
                  <h2 className="text-[18px] font-semibold text-[#000F3E]">
                    {recentCertificate.title}
                  </h2>
                  <p className="text-[14px] text-[#6B7494]">
                    {recentCertificate.institutionName ?? "Issuing institution"}
                  </p>
                  <p className="mt-1 text-[13px] text-[#9AA3C2]">
                    Issued: {formatDate(recentCertificate.issueDate)}
                  </p>
                  <span
                    className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium ${
                      isRevoked(recentCertificate.status)
                        ? "bg-[#FDEDEE] text-[#E5484D]"
                        : isVerified(recentCertificate.status)
                          ? "bg-[#E8F9EF] text-[#1AAE5F]"
                          : "bg-[#EAF1FF] text-[#0050F5]"
                    }`}
                  >
                    {isRevoked(recentCertificate.status) ? (
                      <ShieldOff className="h-3.5 w-3.5" />
                    ) : (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    )}
                    {isVerified(recentCertificate.status)
                      ? "Verified"
                      : recentCertificate.status.replace(/_/g, " ")}
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 gap-3">
                <Link
                  to="/holderdashboard/certificates"
                  className="flex items-center gap-2 rounded-xl border border-[#DCE6FB] bg-white px-4 py-2.5 text-[13.5px] font-medium text-[#000F3E] no-underline hover:bg-[#F5F8FF]"
                >
                  <Eye className="h-4 w-4" />
                  View
                </Link>
                <Link
                  to={`/holderdashboard/share?certificate=${encodeURIComponent(recentCertificate.certificateId)}`}
                  className="flex items-center gap-2 rounded-xl bg-[#0050F5] px-4 py-2.5 text-[13.5px] font-medium text-white no-underline hover:bg-[#0041CC]"
                >
                  <Share2 className="h-4 w-4" />
                  Share
                </Link>
              </div>
            </div>
          ) : (
            <p className="py-6 text-sm text-[#8993B4]">
              No credentials have been claimed into this wallet yet.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-[#EAF1FF] bg-white p-7 shadow-[0_1px_2px_rgba(0,15,62,0.04)]">
          <p className="mb-4 text-[13px] font-semibold uppercase tracking-wide text-[#8993B4]">
            Recent Activity
          </p>
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2
                className="h-6 w-6 animate-spin text-[#0050F5]"
                aria-label="Loading activity"
              />
            </div>
          ) : recentActivity.length ? (
            <ul className="flex flex-col gap-4">
              {recentActivity.map((credential) => (
                <li
                  key={credential.claimId}
                  className="flex items-start gap-3"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E8F9EF]">
                    <CheckCircle2 className="h-4 w-4 text-[#1AAE5F]" />
                  </span>
                  <div>
                    <p className="text-[13.5px] leading-snug text-[#000F3E]">
                      Credential added to your wallet
                    </p>
                    <p className="text-[12px] text-[#6B7494]">
                      {credential.title}
                    </p>
                    <p className="text-[12px] text-[#9AA3C2]">
                      {formatDate(credential.claimedAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-[#8993B4]">
              Your credential activity will appear here.
            </p>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
