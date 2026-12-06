import { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  ArrowRight,
  AlertTriangle,
  Ban,
  FileStack,
  FileText,
  Hourglass,
  Plus,
  ShieldCheck,
} from "lucide-react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { Link } from "react-router-dom";
import StatCard from "./StatCard";
import {
  getIssuerCertificateStats,
  type IssuerCertificateStats,
} from "../../../utils/certificateApi";

const statCards = [
  { key: "total", label: "Total certificates", icon: FileText },
  { key: "issued", label: "Issued", icon: ShieldCheck, color: "text-emerald-600", bg: "bg-emerald-50" },
  { key: "pendingRegistration", label: "Pending registration", icon: Hourglass, color: "text-amber-600", bg: "bg-amber-50" },
  { key: "failedRegistration", label: "Registration failed", icon: AlertTriangle, color: "text-rose-600", bg: "bg-rose-50" },
  { key: "revoked", label: "Revoked", icon: Ban, color: "text-slate-600", bg: "bg-slate-100" },
  { key: "issuedThisMonth", label: "Issued this month", icon: FileText, color: "text-blue-600", bg: "bg-blue-50" },
] as const;

export default function Overview() {
  const { getToken } = useAuth();
  const [stats, setStats] = useState<IssuerCertificateStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const statusBreakdown = stats
    ? [
        { name: "Issued", value: stats.issued, color: "#10B981" },
        { name: "Pending registration", value: stats.pendingRegistration, color: "#F59E0B" },
        { name: "Registration failed", value: stats.failedRegistration, color: "#F43F5E" },
        { name: "Revoked", value: stats.revoked, color: "#64748B" },
        {
          name: "Other statuses",
          value: Math.max(
            0,
            stats.total -
              stats.issued -
              stats.pendingRegistration -
              stats.failedRegistration -
              stats.revoked,
          ),
          color: "#CBD5E1",
        },
      ].filter((status) => status.value > 0)
    : [];
  const issuedShare =
    stats && stats.total > 0
      ? Math.round((stats.issued / stats.total) * 100)
      : stats
        ? 0
        : null;

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Your secure session is unavailable.");
        const currentStats = await getIssuerCertificateStats(token);
        if (active) {
          setStats(currentStats);
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load issuer dashboard data.",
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

  return (
    <div className="space-y-7">
      <section className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#000F3E] via-[#002A7A] to-[#0050F5] px-6 py-7 text-white shadow-[0_16px_40px_rgba(0,39,119,0.2)] sm:px-8 sm:py-9">
        <div aria-hidden="true" className="absolute -right-16 -top-28 -z-10 h-72 w-72 rounded-full border-[32px] border-white/[0.06]" />
        <div aria-hidden="true" className="absolute -bottom-36 right-28 -z-10 h-72 w-72 rounded-full bg-white/[0.05] blur-2xl" />
        <div className="relative flex flex-col gap-7 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-blue-100">
              <ShieldCheck size={14} />
              ISSUER WORKSPACE
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Your credentials, at a glance
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-blue-100/85 sm:text-base">
              Track certificate progress and keep your institution’s credentials moving.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/issuerdashboard/issue"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#0048D9] shadow-sm transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#003199]"
            >
              <Plus size={17} />
              Issue a certificate
            </Link>
            <Link
              to="/issuerdashboard/certificates"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              View certificates
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </section>

      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      <section aria-labelledby="certificate-stats-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="certificate-stats-heading" className="text-lg font-bold text-navy">
              Certificate performance
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              A snapshot of your institution’s certificate portfolio
            </p>
          </div>
          <span className="text-xs font-medium text-slate-400">Account totals</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-6">
          {statCards.map((card) => (
            <StatCard
              key={card.key}
              icon={card.icon}
              label={card.label}
              value={loading ? "—" : (stats?.[card.key] ?? 0)}
              iconBg={"bg" in card ? card.bg : undefined}
              iconColor={"color" in card ? card.color : undefined}
            />
          ))}
        </div>
      </section>

      <section
        aria-labelledby="portfolio-status-heading"
        className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]"
      >
        <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-2">
            <h2 id="portfolio-status-heading" className="font-bold text-navy">
              Portfolio status
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Current distribution of your certificates
            </p>
          </div>
          {loading ? (
            <div className="flex min-h-[220px] items-center justify-center">
              <div className="h-40 w-40 animate-pulse rounded-full bg-slate-100" />
            </div>
          ) : !stats || stats.total === 0 ? (
            <p className="py-16 text-center text-sm text-slate-400">
              Issue certificates to see your portfolio breakdown.
            </p>
          ) : (
            <div className="grid items-center gap-2 sm:grid-cols-[minmax(200px,0.9fr)_minmax(0,1.1fr)]">
              <div className="relative h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusBreakdown}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={62}
                      outerRadius={88}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {statusBreakdown.map((status) => (
                        <Cell key={status.name} fill={status.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value, name) => [
                        Number(value).toLocaleString(),
                        name,
                      ]}
                      contentStyle={{
                        border: "1px solid #EEF2F9",
                        borderRadius: 10,
                        boxShadow: "0 4px 12px rgba(0,15,62,0.08)",
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-extrabold text-navy">
                    {stats.total.toLocaleString()}
                  </span>
                  <span className="text-xs font-medium text-slate-400">
                    certificates
                  </span>
                </div>
              </div>
              <div className="space-y-3 pb-2">
                {statusBreakdown.map((status) => (
                  <div
                    key={status.name}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="flex min-w-0 items-center gap-2.5 text-slate-600">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: status.color }}
                      />
                      <span className="truncate">{status.name}</span>
                    </span>
                    <span className="font-semibold tabular-nums text-navy">
                      {status.value.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[#DCE7FF] bg-gradient-to-br from-[#F0F5FF] to-white p-5 sm:p-6">
          <div>
            <p className="text-sm font-semibold text-slate-500">
              Issued share
            </p>
            <p className="mt-2 text-4xl font-extrabold tracking-tight text-navy">
              {loading || issuedShare === null ? "—" : `${issuedShare}%`}
            </p>
            <p className="mt-2 text-sm leading-5 text-slate-500">
              {loading
                ? "Loading portfolio statistics."
                : !stats
                  ? "Portfolio statistics are unavailable."
                : `${stats.issued.toLocaleString()} of ${stats.total.toLocaleString()} certificates are currently issued.`}
            </p>
          </div>
          <div className="mt-6">
            <div
              aria-label={
                stats
                  ? `${issuedShare}% of certificates are currently issued`
                  : "Portfolio status unavailable"
              }
              aria-valuemax={100}
              aria-valuemin={0}
              aria-valuenow={issuedShare ?? 0}
              className="h-2.5 overflow-hidden rounded-full bg-white"
              role="progressbar"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#0050F5] to-[#10B981] transition-[width] duration-700"
                style={{ width: `${issuedShare ?? 0}%` }}
              />
            </div>
            <div className="mt-2 flex justify-between text-xs font-medium text-slate-400">
              <span>Issued</span>
              <span>Portfolio total</span>
            </div>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-[#DCE7FF] bg-gradient-to-r from-[#F0F5FF] to-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-brand shadow-sm">
            <FileStack size={21} />
          </span>
          <div>
            <h2 className="font-bold text-navy">Ready to manage your portfolio?</h2>
            <p className="mt-1 text-sm leading-5 text-slate-500">
              Review issued credentials, check registration status, or prepare your next batch.
            </p>
          </div>
        </div>
        <Link
          to="/issuerdashboard/certificates"
          className="inline-flex shrink-0 items-center gap-2 text-sm font-bold text-brand transition hover:text-[#003FC2]"
        >
          Go to certificates
          <ArrowRight size={16} />
        </Link>
      </section>
    </div>
  );
}
