import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import { PageHeader } from "../../../Pages/IssuerDashLayout/IssuerDashLayout";
import {
  getIssuerAuditLogs,
  type CertificateAuditRecord,
} from "../../../utils/certificateApi";

const AUDIT_LOG_LIMIT = 100;
const PAGE_SIZE = 10;

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function formatAuditDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function exportAuditLogs(logs: CertificateAuditRecord[]) {
  const rows = [
    ["Action", "Certificate", "Time", "Metadata"],
    ...logs.map((log) => [
      log.action,
      log.certificateId,
      log.createdAt,
      log.metadata == null ? "" : JSON.stringify(log.metadata),
    ]),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "certifyvault-issuer-audit-log.csv";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function AuditLogs() {
  const { getToken } = useAuth();
  const [logs, setLogs] = useState<CertificateAuditRecord[]>([]);
  const [query, setQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("All actions");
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
        if (!token) throw new Error("Your secure session is unavailable.");
        const records = await getIssuerAuditLogs(token, AUDIT_LOG_LIMIT);
        if (active) setLogs(records);
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Audit logs could not be loaded.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [getToken, retry]);

  const actions = useMemo(
    () => [...new Set(logs.map((log) => log.action))].sort(),
    [logs],
  );
  const filteredLogs = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return logs.filter((log) => {
      const matchesQuery =
        !normalizedQuery ||
        log.action.toLowerCase().includes(normalizedQuery) ||
        log.certificateId.toLowerCase().includes(normalizedQuery) ||
        JSON.stringify(log.metadata ?? {}).toLowerCase().includes(normalizedQuery);
      const matchesAction =
        actionFilter === "All actions" || log.action === actionFilter;
      return matchesQuery && matchesAction;
    });
  }, [actionFilter, logs, query]);
  const pageCount = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleLogs = filteredLogs.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      <PageHeader
        title="Audit Logs"
        description="A record of certificate activity for your institution."
      />

      <div className="p-6">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <label className="relative min-w-[220px] flex-1">
            <Search
              size={15}
              className="absolute left-3 top-2.5 text-slate-400"
            />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Search action, certificate, or details…"
              aria-label="Search audit logs"
              className="w-full rounded-lg bg-brand-light py-2 pl-9 pr-3 text-sm text-navy outline-none"
            />
          </label>
          <label className="sr-only" htmlFor="issuer-audit-action">
            Filter by action
          </label>
          <select
            id="issuer-audit-action"
            value={actionFilter}
            onChange={(event) => {
              setActionFilter(event.target.value);
              setPage(1);
            }}
            className="appearance-none cursor-pointer rounded-lg bg-brand-light py-2 pl-3 pr-8 text-sm font-medium text-navy outline-none"
          >
            <option>All actions</option>
            {actions.map((action) => (
              <option key={action} value={action}>
                {action}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={filteredLogs.length === 0}
            onClick={() => exportAuditLogs(filteredLogs)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download size={16} /> Export CSV
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
              className="font-semibold underline"
            >
              Try again
            </button>
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-slate-100">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <thead>
                <tr className="bg-brand-light text-left">
                  <th className="px-5 py-3 text-xs font-semibold text-navy">
                    Action
                  </th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">
                    Certificate
                  </th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">
                    When
                  </th>
                  <th className="px-5 py-3 text-xs font-semibold text-navy">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleLogs.map((log) => (
                  <tr key={log.id} className="border-t border-slate-100">
                    <td className="whitespace-nowrap px-5 py-3.5 font-medium text-navy">
                      {log.action}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 font-mono text-slate-600">
                      {log.certificateId}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-slate-500">
                      {formatAuditDate(log.createdAt)}
                    </td>
                    <td
                      className="max-w-80 truncate px-5 py-3.5 text-slate-500"
                      title={
                        log.metadata == null
                          ? undefined
                          : JSON.stringify(log.metadata)
                      }
                    >
                      {log.metadata == null
                        ? "—"
                        : JSON.stringify(log.metadata)}
                    </td>
                  </tr>
                ))}
                {!loading && filteredLogs.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-10 text-center text-sm text-slate-400"
                    >
                      {error
                        ? "Audit logs are unavailable."
                        : "No matching audit log entries."}
                    </td>
                  </tr>
                )}
                {loading && (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      Loading audit logs…
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-400">
          {filteredLogs.length === 0
            ? "No audit entries to display."
            : `Showing ${(currentPage - 1) * PAGE_SIZE + 1}–${Math.min(
                currentPage * PAGE_SIZE,
                filteredLogs.length,
              )} of ${filteredLogs.length} matching entries.`}{" "}
          The latest {AUDIT_LOG_LIMIT} audit events are loaded.
        </p>
        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            disabled={currentPage <= 1}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronLeft className="h-4 w-4" /> Previous
          </button>
          <span className="min-w-20 text-center text-sm text-slate-600">
            Page {currentPage} of {pageCount}
          </span>
          <button
            type="button"
            onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
            disabled={currentPage >= pageCount}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
