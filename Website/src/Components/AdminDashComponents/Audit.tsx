import { useAuth } from "@clerk/clerk-react";
import { useEffect, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import AdminPageState from "./AdminPageState";
import {
  ADMIN_PAGE_SIZE,
  formatAdminDate,
  getAdminAuditLogs,
  type AdminPagination,
  type AdminAuditLog,
} from "../../utils/adminDashboardApi";

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function exportAuditLogs(logs: AdminAuditLog[]) {
  const rows = [
    ["Action", "Certificate", "Actor", "Actor email", "Time", "Metadata"],
    ...logs.map((log) => [
      log.action,
      log.target ?? "",
      log.actor,
      log.actorEmail ?? "",
      log.createdAt,
      log.metadata == null ? "" : JSON.stringify(log.metadata),
    ]),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "certifyvault-audit-log.csv";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function AdminAudit() {
  const { getToken } = useAuth();
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [pagination, setPagination] = useState<AdminPagination>({
    page: 1,
    pageSize: ADMIN_PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [page, setPage] = useState(1);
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
        const result = await getAdminAuditLogs(token, {
          search: submittedSearch,
          page,
          pageSize: ADMIN_PAGE_SIZE,
        });
        if (active) {
          setLogs(result.logs);
          setPagination(result.pagination);
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load audit logs.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [getToken, page, retry, submittedSearch]);

  const applySearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setSubmittedSearch(search.trim());
  };

  if (loading || error) {
    return <AdminPageState loading={loading} error={error} onRetry={() => setRetry((value) => value + 1)} />;
  }

  return (
    <div className="space-y-6" style={{ fontFamily: "'Figtree', sans-serif" }}>
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/50">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-600">Audit Logs</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Admin and platform activity trail</h2>
            <p className="mt-2 text-sm text-slate-600">Latest recorded actions, actors, certificate references, and event metadata.</p>
          </div>
          <button
            type="button"
            disabled={logs.length === 0}
            onClick={() => exportAuditLogs(logs)}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" /> Export current page
          </button>
        </div>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50">
        <form onSubmit={applySearch} className="flex flex-col gap-3 sm:flex-row">
          <label className="flex flex-1 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search action, actor, or certificate..."
              className="w-full border-none bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400"
              maxLength={200}
            />
          </label>
          <button type="submit" className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800">Search logs</button>
        </form>

        <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200">
          <table className="min-w-[740px] w-full divide-y divide-slate-200 text-left">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              <tr><th className="px-4 py-4">Action</th><th className="px-4 py-4">Certificate</th><th className="px-4 py-4">Actor</th><th className="px-4 py-4">Time</th><th className="px-4 py-4">Metadata</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white text-sm text-slate-700">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-4 font-medium text-slate-800">{log.action}</td>
                  <td className="px-4 py-4 font-mono text-slate-600">{log.target ?? "—"}</td>
                  <td className="px-4 py-4 text-slate-600">{log.actor}{log.actorEmail ? <span className="block text-xs text-slate-400">{log.actorEmail}</span> : null}</td>
                  <td className="whitespace-nowrap px-4 py-4 text-slate-600"><time dateTime={log.createdAt}>{formatAdminDate(log.createdAt)}</time></td>
                  <td className="max-w-64 truncate px-4 py-4 text-slate-500" title={log.metadata == null ? undefined : JSON.stringify(log.metadata)}>
                    {log.metadata == null ? "—" : JSON.stringify(log.metadata)}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr><td className="px-4 py-8 text-center text-slate-500" colSpan={5}>No audit events match this search.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-500">
            {pagination.total === 0
              ? "No audit events"
              : `Showing ${(pagination.page - 1) * pagination.pageSize + 1}–${(pagination.page - 1) * pagination.pageSize + logs.length} of ${pagination.total} events`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage(pagination.page - 1)}
              disabled={pagination.page <= 1}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronLeft className="h-4 w-4" /> Previous
            </button>
            <span className="min-w-20 text-center text-sm text-slate-600">
              Page {pagination.page} of {Math.max(pagination.totalPages, 1)}
            </span>
            <button
              type="button"
              onClick={() => setPage(pagination.page + 1)}
              disabled={pagination.page >= pagination.totalPages}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
