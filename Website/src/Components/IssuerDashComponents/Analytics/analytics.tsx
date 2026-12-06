import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { CheckCircle2, Clock, Link as LinkIcon, Loader2, RefreshCw, XCircle } from "lucide-react";
import { PageHeader } from "../../../Pages/IssuerDashLayout/IssuerDashLayout";
import {
  getIssuerAnalytics,
  type AnalyticsData,
  type AnalyticsDays,
} from "../../../utils/certificateApi";

/* ─── theme ────────────────────────────────────────────────────── */

const C = {
  brand:   "#0050F5",
  navy:    "#000F3E",
  emerald: "#10B981",
  amber:   "#F59E0B",
  rose:    "#F43F5E",
  violet:  "#8B5CF6",
  cyan:    "#06B6D4",
  slate:   "#64748B",
  grid:    "#EEF2F9",
  axis:    "#94A3B8",
};

const PIE_PALETTE = [C.brand, C.emerald, C.amber, C.rose, C.violet, C.cyan, C.slate];

const TYPE_LABELS: Record<string, string> = {
  degree: "Degree", diploma: "Diploma", bonafide: "Bonafide",
  course: "Course", internship: "Internship", training: "Training",
  achievement: "Achievement", custom: "Custom",
};

const STATUS_LABELS: Record<string, string> = {
  issued: "Issued",
  pending_registration: "Pending reg.",
  registration_failed: "Reg. failed",
  revocation_pending: "Revocation pending",
  revoked: "Revoked",
  expired: "Expired",
};

const STATUS_COLORS: Record<string, string> = {
  issued: C.emerald,
  pending_registration: C.amber,
  registration_failed: C.rose,
  revocation_pending: C.amber,
  revoked: C.slate,
  expired: C.slate,
};

/* ─── helpers ──────────────────────────────────────────────────── */

const axisProps = {
  tick: { fontSize: 11, fill: C.axis },
  tickLine: false,
  axisLine: { stroke: C.grid },
};

const tooltipStyle = {
  fontSize: 12,
  borderRadius: 10,
  border: `1px solid ${C.grid}`,
  boxShadow: "0 4px 12px rgba(0,15,62,0.08)",
};

/** Format a bucket label for display on the X-axis. */
function fmtBucket(bucket: string, unit: string): string {
  if (unit === "month") {
    const [y, m] = bucket.split("-");
    return new Date(Number(y), Number(m) - 1).toLocaleString("en", { month: "short", year: "2-digit" });
  }
  if (unit === "week") {
    const d = new Date(bucket);
    return d.toLocaleString("en", { month: "short", day: "numeric" });
  }
  // day
  const d = new Date(bucket);
  return d.toLocaleString("en", { month: "short", day: "numeric" });
}

const RANGE_OPTIONS: { label: string; days: AnalyticsDays }[] = [
  { label: "Last 7 days",  days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
  { label: "Last year",    days: 365 },
];

/* ─── shared card shell ────────────────────────────────────────── */

function ChartCard({
  title, description, children, className = "",
}: {
  title: string; description?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={`bg-white rounded-2xl border border-slate-100 shadow-sm p-5 ${className}`}>
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-navy">{title}</h3>
        {description && <p className="text-xs text-slate-400 mt-0.5">{description}</p>}
      </div>
      {children}
    </div>
  );
}

/* ─── skeleton ─────────────────────────────────────────────────── */

function ChartSkeleton({ height = 220 }: { height?: number }) {
  return (
    <div
      className="w-full rounded-xl bg-slate-100 animate-pulse"
      style={{ height }}
    />
  );
}

/* ─── analytics page ───────────────────────────────────────────── */

export default function Analytics() {
  const { getToken } = useAuth();
  const [days, setDays] = useState<AnalyticsDays>(30);
  const [committedDays, setCommittedDays] = useState<AnalyticsDays>(30);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Debounce the selector: only commit after the user stops changing for 400 ms.
  useEffect(() => {
    const id = window.setTimeout(() => setCommittedDays(days), 400);
    return () => window.clearTimeout(id);
  }, [days]);

  const load = useCallback(async (selectedDays: AnalyticsDays) => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      setData(await getIssuerAnalytics(token, selectedDays));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analytics could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  // Only fire when committedDays changes, not on every render.
  useEffect(() => { void load(committedDays); }, [committedDays, load]);

  const unit = data?.window.unit ?? "day";

  // Derived series with display labels
  const issuanceSeries = (data?.issuanceTrend ?? []).map((r) => ({
    label: fmtBucket(r.bucket, unit), issued: r.value,
  }));

  const revocationSeries = (data?.revocationTrend ?? []).map((r) => ({
    label: fmtBucket(r.bucket, unit), revoked: r.value,
  }));

  const claimSeries = (data?.claimTrend ?? []).map((r) => ({
    label: fmtBucket(r.bucket, unit),
    claimed: r.claimed, requested: r.requested, rejected: r.rejected,
  }));

  const typeSeries = (data?.typeBreakdown ?? []).map((r) => ({
    type: TYPE_LABELS[r.type] ?? r.type, count: r.count,
  }));
  const typesTotal = typeSeries.reduce((s, r) => s + r.count, 0);

  const statusSeries = (data?.statusBreakdown ?? []).map((r) => ({
    status: STATUS_LABELS[r.status] ?? r.status,
    count: r.count,
    color: STATUS_COLORS[r.status] ?? C.slate,
  }));

  const bc = data?.blockchain;
  const bcTotal = bc ? bc.confirmed + bc.submitted + bc.failed + bc.notSubmitted : 0;
  const bcSuccessRate = bcTotal > 0 ? `${((bc!.confirmed / bcTotal) * 100).toFixed(1)}%` : "—";

  return (
    <div className="space-y-6">
      {/* header row */}
      <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#E2E6F0]">
          <div>
            <h1 className="text-xl font-semibold text-navy">Analytics</h1>
            <p className="mt-1 text-sm text-slate-500">
              Trends across issuance, claims, and on-chain activity.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value) as AnalyticsDays)}
              className="pl-3 pr-8 py-2 rounded-lg bg-brand-light text-sm font-medium text-navy outline-none appearance-none cursor-pointer focus:ring-2 focus:ring-brand/40"
            >
              {RANGE_OPTIONS.map((o) => (
                <option key={o.days} value={o.days}>{o.label}</option>
              ))}
            </select>
            <button
              onClick={() => void load(committedDays)}
              disabled={loading}
              className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 transition-colors disabled:opacity-40"
              aria-label="Refresh"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="mx-6 mt-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </p>
        )}
      </div>

      <div className="grid xl:grid-cols-2 gap-6">

        {/* 1. Issuance trend */}
        <ChartCard
          title="Certificates Issued"
          description="Volume of certificates issued in the selected window"
        >
          {loading ? <ChartSkeleton /> : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={issuanceSeries}>
                <CartesianGrid stroke={C.grid} vertical={false} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Line type="monotone" dataKey="issued" name="Issued" stroke={C.brand} strokeWidth={2.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 2. Claim activity */}
        <ChartCard
          title="Claim Activity"
          description="Credential claims by outcome over time"
        >
          {loading ? <ChartSkeleton /> : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={claimSeries}>
                <CartesianGrid stroke={C.grid} vertical={false} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="claimed"   name="Claimed"   stackId="c" fill={C.emerald} radius={[0,0,0,0]} />
                <Bar dataKey="requested" name="Pending"   stackId="c" fill={C.amber}   radius={[0,0,0,0]} />
                <Bar dataKey="rejected"  name="Rejected"  stackId="c" fill={C.rose}    radius={[4,4,0,0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 3. Certificate type breakdown */}
        <ChartCard
          title="Certificate Types"
          description={loading ? "All-time breakdown" : `${typesTotal.toLocaleString()} certificates total`}
        >
          {loading ? <ChartSkeleton /> : typeSeries.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-400">No certificates issued yet.</p>
          ) : (
            <div className="flex items-center gap-4">
              <ResponsiveContainer width="55%" height={220}>
                <PieChart>
                  <Pie data={typeSeries} dataKey="count" nameKey="type" innerRadius={55} outerRadius={85} paddingAngle={2}>
                    {typeSeries.map((_, i) => (
                      <Cell key={i} fill={PIE_PALETTE[i % PIE_PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex-1 space-y-1.5">
                {typeSeries.map((t, i) => (
                  <div key={t.type} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-slate-600">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: PIE_PALETTE[i % PIE_PALETTE.length] }} />
                      {t.type}
                    </span>
                    <span className="font-semibold text-navy">{t.count.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </ChartCard>

        {/* 4. Status snapshot */}
        <ChartCard
          title="Certificate Status Snapshot"
          description="Current distribution across all certificates"
        >
          {loading ? <ChartSkeleton /> : statusSeries.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-400">No certificates issued yet.</p>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={statusSeries} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid stroke={C.grid} horizontal={false} />
                <XAxis type="number" {...axisProps} allowDecimals={false} />
                <YAxis type="category" dataKey="status" {...axisProps} width={120} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Certificates" radius={[0, 6, 6, 0]} barSize={16}>
                  {statusSeries.map((s, i) => (
                    <Cell key={i} fill={s.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 5. Revocation trend */}
        <ChartCard
          title="Revocations"
          description="Certificates revoked in the selected window"
        >
          {loading ? <ChartSkeleton /> : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={revocationSeries}>
                <CartesianGrid stroke={C.grid} vertical={false} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="revoked" name="Revoked" fill={C.rose} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        {/* 6. Blockchain registration health */}
        <ChartCard
          title="Blockchain Registration Health"
          description="All-time on-chain registration outcomes"
        >
          {loading ? <ChartSkeleton /> : (
            <>
              <div className="grid grid-cols-3 gap-3 mb-5">
                <div className="rounded-xl bg-brand-light p-3">
                  <div className="flex items-center gap-1.5 text-slate-500 text-[11px] font-medium mb-1">
                    <LinkIcon size={12} /> Total
                  </div>
                  <div className="text-lg font-bold text-navy">{bcTotal.toLocaleString()}</div>
                </div>
                <div className="rounded-xl bg-emerald-50 p-3">
                  <div className="flex items-center gap-1.5 text-emerald-600 text-[11px] font-medium mb-1">
                    <CheckCircle2 size={12} /> Confirmed
                  </div>
                  <div className="text-lg font-bold text-navy">{bcSuccessRate}</div>
                </div>
                <div className="rounded-xl bg-rose-50 p-3">
                  <div className="flex items-center gap-1.5 text-rose-500 text-[11px] font-medium mb-1">
                    <XCircle size={12} /> Failed
                  </div>
                  <div className="text-lg font-bold text-navy">{(bc?.failed ?? 0).toLocaleString()}</div>
                </div>
              </div>

              {bcTotal === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400">No blockchain registrations yet.</p>
              ) : (
                <ResponsiveContainer width="100%" height={130}>
                  <BarChart
                    data={[
                      { label: "Confirmed",    value: bc?.confirmed ?? 0,    fill: C.emerald },
                      { label: "Submitted",    value: bc?.submitted ?? 0,    fill: C.amber },
                      { label: "Failed",       value: bc?.failed ?? 0,       fill: C.rose },
                      { label: "Not submitted",value: bc?.notSubmitted ?? 0, fill: C.slate },
                    ]}
                  >
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" {...axisProps} />
                    <YAxis {...axisProps} allowDecimals={false} />
                    <Tooltip contentStyle={tooltipStyle} />
                    <Bar dataKey="value" name="Certificates" radius={[4, 4, 0, 0]}>
                      {[C.emerald, C.amber, C.rose, C.slate].map((color, i) => (
                        <Cell key={i} fill={color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </>
          )}
        </ChartCard>

      </div>
    </div>
  );
}
