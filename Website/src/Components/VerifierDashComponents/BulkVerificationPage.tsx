import { useState, type ChangeEvent } from "react";
import { Download, FileSpreadsheet, LoaderCircle, ShieldCheck } from "lucide-react";
import {
  MAX_BULK_CSV_BYTES,
  MAX_BULK_VERIFICATIONS,
  parseBulkCredentialCsv,
  type BulkCredentialReference,
} from "../../utils/bulkVerificationCsv";
import { getPublicCredential, type PublicCredentialPageData } from "../../utils/certificateApi";
import { parseCredentialReference } from "../../utils/credentialReference";

interface BulkVerificationResult {
  lineNumber: number;
  input: string;
  certificateId?: string;
  result?: PublicCredentialPageData;
  error?: string;
}

function csvCell(value: string) {
  return `"${value.replaceAll('"', '""')}"`;
}

function safeReference(value: string) {
  try {
    const url = new URL(value);
    if (url.searchParams.has("share")) {
      url.searchParams.set("share", "[redacted]");
    }
    return url.toString();
  } catch {
    return value;
  }
}

function downloadResults(results: BulkVerificationResult[]) {
  const header = [
    "CSV row",
    "Input",
    "Certificate ID",
    "Outcome",
    "Credential status",
    "Signed proof",
    "Blockchain proof",
    "Error",
  ];
  const rows = results.map((item) => [
    String(item.lineNumber),
    safeReference(item.input),
    item.certificateId ?? item.result?.certificateId ?? "",
    item.result ? (item.result.valid ? "verified" : "not_verified") : "error",
    item.result?.status ?? "",
    item.result ? (item.result.signedProofValid ? "valid" : "invalid") : "",
    item.result?.blockchainProofStatus ?? "",
    item.error ?? "",
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "certifyvault-bulk-verification-results.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function BulkVerificationPage() {
  const [fileName, setFileName] = useState("");
  const [references, setReferences] = useState<BulkCredentialReference[]>([]);
  const [results, setResults] = useState<BulkVerificationResult[]>([]);
  const [error, setError] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [completed, setCompleted] = useState(0);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    setError("");
    setResults([]);
    setReferences([]);
    setCompleted(0);
    setFileName("");

    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("Choose a CSV file.");
      return;
    }
    if (file.size > MAX_BULK_CSV_BYTES) {
      setError("The CSV must be no larger than 1 MB.");
      return;
    }

    try {
      const parsed = parseBulkCredentialCsv(await file.text());
      setReferences(parsed);
      setFileName(file.name);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "The CSV could not be read.");
    }
  }

  async function verifyBatch() {
    setError("");
    setResults([]);
    setCompleted(0);
    setIsVerifying(true);

    const processed: BulkVerificationResult[] = [];
    try {
      for (const reference of references) {
        let row: BulkVerificationResult = {
          lineNumber: reference.lineNumber,
          input: reference.value,
        };
        try {
          const parsed = parseCredentialReference(reference.value);
          row = { ...row, certificateId: parsed.certificateId };
          row.result = await getPublicCredential(parsed.certificateId, parsed.shareToken);
        } catch (verificationError) {
          row.error =
            verificationError instanceof Error
              ? verificationError.message
              : "This credential could not be verified.";
        }

        processed.push(row);
        setResults([...processed]);
        setCompleted(processed.length);
      }
    } finally {
      setIsVerifying(false);
    }
  }

  const verifiedCount = results.filter((item) => item.result?.valid).length;
  const failedCount = results.filter((item) => item.result && !item.result.valid).length;
  const errorCount = results.filter((item) => item.error).length;

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">Batch verification</p>
        <h1 className="mt-2 text-2xl font-extrabold text-navy">Verify multiple credentials</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-[#6B7BA6]">
          Select a CSV containing certificate IDs or credential QR URLs. Each entry is checked against its signed
          proof, lifecycle state, and available blockchain record.
        </p>
      </header>

      <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 shadow-sm sm:p-7">
        <div className="flex items-start gap-3 rounded-2xl bg-[#F5F8FF] p-4">
          <div className="rounded-xl bg-white p-2 text-brand shadow-sm">
            <FileSpreadsheet size={20} />
          </div>
          <div className="text-sm text-[#526184]">
            <p className="font-semibold text-navy">CSV format</p>
            <p className="mt-1">
              Use one ID or URL per row, or include a <code>certificate_id</code> or{" "}
              <code>credential_url</code> column. Up to {MAX_BULK_VERIFICATIONS} entries and 1 MB per file.
            </p>
            <p className="mt-1 text-xs">
              Rows are verified one at a time. The CSV is read in your browser; only each ID/link is sent for checking.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#DCE3F0] px-4 py-3 text-sm font-semibold text-navy transition hover:bg-[#F5F8FF]">
            <FileSpreadsheet size={16} />
            Choose CSV
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(event) => void handleFileChange(event)}
              disabled={isVerifying}
            />
          </label>
          {fileName && (
            <p className="min-w-0 flex-1 truncate text-sm text-[#6B7BA6]">
              {fileName} · {references.length} credential{references.length === 1 ? "" : "s"}
            </p>
          )}
          <button
            type="button"
            onClick={() => void verifyBatch()}
            disabled={isVerifying || references.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isVerifying ? <LoaderCircle size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
            {isVerifying ? `Checking ${completed} of ${references.length}…` : "Verify batch"}
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </p>
        )}

        {isVerifying && (
          <div className="mt-5">
            <div className="mb-2 flex justify-between text-xs text-[#6B7BA6]">
              <span>Verifying credentials sequentially</span>
              <span>{completed}/{references.length}</span>
            </div>
            <progress
              className="h-2 w-full overflow-hidden rounded-full accent-blue-600"
              value={completed}
              max={references.length}
              aria-label="Bulk verification progress"
            />
          </div>
        )}
      </div>

      {results.length > 0 && (
        <div className="overflow-hidden rounded-3xl border border-[#E2E6F0] bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8ECF4] px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-bold text-navy">Batch results</h2>
              <p className="mt-1 text-xs text-[#6B7BA6]">
                {verifiedCount} verified · {failedCount} not verified · {errorCount} errors
              </p>
            </div>
            {!isVerifying && (
              <button
                type="button"
                onClick={() => downloadResults(results)}
                className="inline-flex items-center gap-2 rounded-xl border border-[#DCE3F0] px-3.5 py-2 text-sm font-semibold text-navy transition hover:bg-[#F5F8FF]"
              >
                <Download size={15} />
                Export CSV
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-[#F7F8FC] text-xs uppercase tracking-wide text-[#8993B4]">
                <tr>
                  <th className="px-5 py-3 font-semibold">CSV row</th>
                  <th className="px-5 py-3 font-semibold">Credential</th>
                  <th className="px-5 py-3 font-semibold">Outcome</th>
                  <th className="px-5 py-3 font-semibold">Signed proof</th>
                  <th className="px-5 py-3 font-semibold">Blockchain</th>
                  <th className="px-5 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8ECF4]">
                {results.map((item, index) => (
                  <tr key={`${item.lineNumber}-${index}`} className="align-top">
                    <td className="whitespace-nowrap px-5 py-4 text-[#6B7BA6]">{item.lineNumber}</td>
                    <td className="max-w-[280px] px-5 py-4">
                      <p className="break-all font-mono text-xs font-semibold text-navy">
                        {item.certificateId ?? item.result?.certificateId ?? safeReference(item.input)}
                      </p>
                      {item.result?.credential.title && (
                        <p className="mt-1 truncate text-xs text-[#8993B4]">{item.result.credential.title}</p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      {item.result ? (
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          item.result.valid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"
                        }`}>
                          {item.result.valid ? "Verified" : item.result.status.replaceAll("_", " ")}
                        </span>
                      ) : item.error ? (
                        <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">Error</span>
                      ) : (
                        <span className="text-xs text-[#8993B4]">Pending</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs text-[#526184]">
                      {item.result ? (item.result.signedProofValid ? "Valid" : "Invalid") : "—"}
                    </td>
                    <td className="px-5 py-4 text-xs capitalize text-[#526184]">
                      {item.result?.blockchainProofStatus.replaceAll("_", " ") ?? "—"}
                    </td>
                    <td className="max-w-[260px] px-5 py-4 text-xs text-rose-700">
                      {item.error ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
