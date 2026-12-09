import { useAuth } from "@clerk/clerk-react";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  FileCheck2,
  Minus,
  Users,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Link } from "react-router-dom";
import AdminPageState from "./AdminPageState";
import {
  formatAdminDate,
  getAdminOverview,
  type AdminOverview as OverviewData,
} from "../../utils/adminDashboardApi";

const statDefinitions = [
  {
    key: "issuerAccounts",
    label: "Issuer accounts",
    description: "Registered organizations",
    icon: Building2,
    tone: "sky",
  },
  {
    key: "verifierAccounts",
    label: "Verifier accounts",
    description: "Credential checking accounts",
    icon: Users,
    tone: "violet",
  },
  {
    key: "issuedCertificates",
    label: "Issued certificates",
    description: "Currently in issued state",
    icon: FileCheck2,
    tone: "emerald",
  },
  {
    key: "activeAccounts",
    label: "Active accounts",
    description: "Enabled platform accounts",
    icon: Activity,
    tone: "amber",
  },
] as const;

const toneClasses: Record<string, string> = {
  sky: "bg-sky-100 text-sky-700",
  violet: "bg-violet-100 text-violet-700",
  emerald: "bg-emerald-100 text-emerald-700",
  amber: "bg-amber-100 text-amber-700",
};

function formatDay(value: unknown) {
  const date = new Date(`${String(value)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function ComparisonCard({
  title,
  current,
  previous,
  color,
  icon: Icon,
}: {
  title: string;
  current: number;
  previous: number;
  color: string;
  icon: typeof FileCheck2;
}) {
  const difference = current - previous;
  const percentage = previous > 0 ? (difference / previous) * 100 : null;
  const TrendIcon = difference > 0 ? ArrowUpRight : difference < 0 ? ArrowDownRight : Minus;
  const trendColor =
    difference > 0 ? "text-emerald-700" : difference < 0 ? "text-rose-700" : "text-slate-500";
  const scale = Math.max(current, previous, 1);

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-700">{title}</p>
          <p className="mt-1 text-xs text-slate-500">Last 30 days vs previous 30 days</p>
        </div>
        <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${color}`}>
          <Icon className="h-5 w-5" />
        </span>
      </div>

      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-3xl font-bold tracking-tight text-slate-900">{current.toLocaleString()}</p>
          <p className="mt-1 text-xs font-medium text-slate-500">current period</p>
        </div>
        <div className={`flex items-center gap-1 text-sm font-semibold ${trendColor}`}>
          <TrendIcon className="h-4 w-4" />
          {percentage === null
            ? difference > 0
              ? "New activity"
              : "—"
            : `${Math.abs(percentage).toFixed(1)}%`}
        </div>
      </div>

      <div className="mt-5 space-y-3">
        <div>
          <div className="mb-1 flex justify-between text-xs text-slate-500">
            <span>Current</span><span>{current.toLocaleString()}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className={`h-full rounded-full ${color.split(" ")[0]}`} style={{ width: `${(current / scale) * 100}%` }} />
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-xs text-slate-500">
            <span>Previous</span><span>{previous.toLocaleString()}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-slate-300" style={{ width: `${(previous / scale) * 100}%` }} />
          </div>
        </div>
      </div>
    </article>
  );
}

export default function AdminOverview() {
  const { getToken } = useAuth();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const token = await getToken();
        if (!token) throw new Error("Unable to establish a secure session.");
        const overview = await getAdminOverview(token);
        if (active) setData(overview);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load platform metrics.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [getToken, retry]);

  if (loading || error || !data) {
    return <AdminPageState loading={loading} error={error} onRetry={() => setRetry((value) => value + 1)} />;
  }

  return (
    <div className="space-y-6" style={{ fontFamily: "'Figtree', sans-serif" }}>
      <section
        className="relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-blue-950/15 sm:p-8"
        style={{
          backgroundColor: "#0c4a6e",
          backgroundImage:
            "linear-gradient(135deg, #0f172a 0%, #172554 45%, #075985 100%)",
        }}
      >
        <div className="pointer-events-none absolute -right-10 -top-20 h-64 w-64 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-2 -top-12 h-48 w-48 rounded-full border border-white/10" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide text-sky-100">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              LIVE PLATFORM OVERVIEW
            </span>
            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Platform at a glance</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100 sm:text-base">
              A real-time view of platform adoption, credential issuance, and recent growth.
            </p>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-sm">
            <p className="text-xs font-medium uppercase tracking-wider text-blue-100">Pending account reviews</p>
            <p className="mt-1 text-2xl font-bold">{data.stats.pendingAccountReviews.toLocaleString()}</p>
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statDefinitions.map(({ key, label, description, icon: Icon, tone }) => (
          <article key={key} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 transition-shadow hover:shadow-md">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-500">{label}</p>
                <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">{data.stats[key].toLocaleString()}</p>
              </div>
              <span className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${toneClasses[tone]}`}>
                <Icon className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">{description}</p>
          </article>
        ))}
      </div>

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">Period comparison</p>
            <h3 className="mt-1 text-xl font-bold text-slate-900">Growth over the last 30 days</h3>
          </div>
          <p className="text-xs text-slate-500">Compared with the preceding 30-day period</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <ComparisonCard
            title="Certificates issued"
            current={data.comparison.certificates.current}
            previous={data.comparison.certificates.previous}
            color="bg-sky-100 text-sky-700"
            icon={FileCheck2}
          />
          <ComparisonCard
            title="New platform accounts"
            current={data.comparison.accounts.current}
            previous={data.comparison.accounts.previous}
            color="bg-violet-100 text-violet-700"
            icon={Users}
          />
        </div>
      </section>

      <section>
        <div className="mb-4">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-sky-700">Platform activity</p>
          <h3 className="mt-1 text-xl font-bold text-slate-900">Daily activity trends</h3>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <article className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="font-semibold text-slate-900">Certificate issuance</h4>
                <p className="mt-1 text-sm text-slate-500">Issued credentials per day · last 30 days</p>
              </div>
              <span className="rounded-xl bg-sky-50 px-3 py-2 text-sm font-bold text-sky-700">
                {data.comparison.certificates.current.toLocaleString()} total
              </span>
            </div>
            <div className="mt-5 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.trends.certificates} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="issuedArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#0284c7" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#e8edf5" strokeDasharray="4 4" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={formatDay} tickLine={false} axisLine={false} minTickGap={24} tick={{ fill: "#64748b", fontSize: 11 }} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={34} tick={{ fill: "#64748b", fontSize: 11 }} />
                  <Tooltip
                    labelFormatter={(value) => formatDay(value)}
                    formatter={(value) => [Number(value).toLocaleString(), "Certificates"]}
                    contentStyle={{ borderRadius: 12, borderColor: "#e2e8f0", boxShadow: "0 8px 24px rgba(15,23,42,.08)" }}
                  />
                  <Area type="monotone" dataKey="count" stroke="#0284c7" strokeWidth={2.5} fill="url(#issuedArea)" activeDot={{ r: 5 }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </article>

          <article className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="font-semibold text-slate-900">Account registrations</h4>
                <p className="mt-1 text-sm text-slate-500">New accounts per day · last 30 days</p>
              </div>
              <span className="rounded-xl bg-violet-50 px-3 py-2 text-sm font-bold text-violet-700">
                {data.comparison.accounts.current.toLocaleString()} total
              </span>
            </div>
            <div className="mt-5 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.trends.accounts} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="#e8edf5" strokeDasharray="4 4" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={formatDay} tickLine={false} axisLine={false} minTickGap={24} tick={{ fill: "#64748b", fontSize: 11 }} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={34} tick={{ fill: "#64748b", fontSize: 11 }} />
                  <Tooltip
                    labelFormatter={(value) => formatDay(value)}
                    formatter={(value) => [Number(value).toLocaleString(), "Accounts"]}
                    contentStyle={{ borderRadius: 12, borderColor: "#e2e8f0", boxShadow: "0 8px 24px rgba(15,23,42,.08)" }}
                  />
                  <Bar dataKey="count" fill="#7c3aed" radius={[5, 5, 0, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </article>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Recent platform activity</h3>
            <p className="mt-1 text-sm text-slate-500">Latest records from the audit trail.</p>
          </div>
          <Link to="/admindashboard/audit" className="text-sm font-semibold text-sky-700 hover:text-sky-900">
            View all audit logs
          </Link>
        </div>
        {data.recentActivity.length === 0 ? (
          <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No platform activity has been recorded yet.</p>
        ) : (
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {data.recentActivity.slice(0, 4).map((entry) => (
              <div key={entry.id} className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800">{entry.action}</p>
                  <p className="mt-1 truncate text-sm text-slate-500">
                    {entry.target ? `Certificate ${entry.target} · ` : ""}{entry.actor}
                  </p>
                </div>
                <time className="shrink-0 text-xs text-slate-500" dateTime={entry.createdAt}>
                  {formatAdminDate(entry.createdAt)}
                </time>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}