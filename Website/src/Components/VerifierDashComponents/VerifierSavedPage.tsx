import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Bookmark, BookmarkCheck, Loader2, RefreshCw, Search } from "lucide-react";
import {
  listVerifierReportsApi,
  toggleSaveReportApi,
  type SavedVerificationReportSummary,
} from "../../utils/documentVerificationApi";

function statusBadgeClasses(uiStatus: SavedVerificationReportSummary["uiStatus"]): string {
  if (uiStatus === "verified") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (uiStatus === "failed") return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-amber-50 text-amber-800 border-amber-200";
}

export default function VerifierSavedPage() {
  const { getToken } = useAuth();
  const [reports, setReports] = useState<SavedVerificationReportSummary[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      const data = await listVerifierReportsApi(token, { pageSize: 100 });
      setReports(data.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load saved verification reports.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateSaved = async (reportId: number, shouldSave: boolean) => {
    try {
      const token = await getToken();
      if (!token) return;
      const updated = await toggleSaveReportApi(token, reportId, shouldSave);
      setReports((prev) => prev.map((r) => (r.id === reportId ? updated : r)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update saved state.");
    }
  };

  const q = search.trim().toLowerCase();
  const savedRecords = reports.filter((r) => r.isSaved);
  const availableRecords = reports.filter((r) => !r.isSaved);
  const filteredSaved = savedRecords.filter((item) =>
    !q ||
    `${item.reportRef} ${item.certificateId ?? ""} ${item.certificateTitle ?? ""} ${item.studentName ?? ""} ${item.institutionName ?? ""}`
      .toLowerCase()
      .includes(q),
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="mb-2 flex items-center gap-2 text-brand">
            <Bookmark size={18} />
            <span className="text-xs font-bold uppercase tracking-[0.16em]">Saved</span>
          </div>
          <h1 className="text-2xl font-extrabold text-navy">Saved certificates</h1>
          <p className="mt-1 text-sm text-[#6B7BA6]">
            Bookmarked verification reports stored in your CertifyVault account.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-[#DCE3F0] bg-white px-3.5 py-2 text-xs font-bold text-navy hover:bg-[#F5F8FF]"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      <section className="rounded-3xl border border-[#E2E6F0] bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-navy">Your saved records</h2>
            <p className="mt-1 text-xs text-[#6B7BA6]">{savedRecords.length} saved</p>
          </div>
          {savedRecords.length > 0 && (
            <label className="flex items-center gap-2 rounded-xl border border-[#E2E6F0] px-3 py-2">
              <Search size={15} className="text-[#6B7BA6]" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search saved"
                aria-label="Search saved certificates"
                className="w-40 bg-transparent text-sm text-navy outline-none placeholder:text-[#9AA6C4]"
              />
            </label>
          )}
        </div>
        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : filteredSaved.length ? (
          <div className="space-y-3">
            {filteredSaved.map((item) => (
              <article
                key={item.id}
                className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#E2E6F0] bg-white p-4"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0F2F8] text-brand">
                  <BookmarkCheck size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-bold text-navy">
                    {item.certificateTitle ?? "Certificate verification"}
                  </h3>
                  <p className="mt-0.5 truncate font-mono text-xs text-[#6B7BA6]">
                    {item.reportRef} · {item.certificateId ?? "No certificate ID"}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[#6B7BA6]">
                    {item.studentName ?? "—"} · {item.institutionName ?? "—"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-full border px-2.5 py-1 text-xs font-bold capitalize ${statusBadgeClasses(item.uiStatus)}`}
                  >
                    {item.overallOutcome.replaceAll("_", " ")}
                  </span>
                  <button
                    type="button"
                    onClick={() => void updateSaved(item.id, false)}
                    className="rounded-lg px-3 py-2 text-xs font-bold text-[#6B7BA6] transition-colors hover:bg-rose-50 hover:text-rose-600"
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl bg-[#F7F8FC] px-5 py-8 text-center">
            <Bookmark size={24} className="mx-auto mb-3 text-[#9AA6C4]" />
            <p className="font-semibold text-navy">
              {savedRecords.length ? "No matching records" : "No saved certificates yet"}
            </p>
            <p className="mt-1 text-sm text-[#6B7BA6]">
              {savedRecords.length
                ? "Try another search."
                : "Bookmark a verification report below or from the Verify page."}
            </p>
          </div>
        )}
      </section>

      {!loading && availableRecords.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="font-bold text-navy">Other recent reports</h2>
            <p className="mt-1 text-sm text-[#6B7BA6]">Save a record to keep it pinned above.</p>
          </div>
          {availableRecords.map((item) => (
            <article
              key={item.id}
              className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#E2E6F0] bg-white p-4"
            >
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-bold text-navy">
                  {item.certificateTitle ?? "Certificate verification"}
                </h3>
                <p className="mt-0.5 truncate font-mono text-xs text-[#6B7BA6]">
                  {item.reportRef} · {item.certificateId ?? "—"}
                </p>
                <p className="mt-0.5 truncate text-xs text-[#6B7BA6]">
                  {item.studentName ?? "—"} · {item.institutionName ?? "—"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void updateSaved(item.id, true)}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E2E6F0] px-3 py-2 text-xs font-bold text-brand transition-colors hover:bg-[#F0F2F8]"
              >
                <Bookmark size={14} />
                Save
              </button>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
