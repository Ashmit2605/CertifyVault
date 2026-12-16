import { useRef, useState, type FormEvent } from "react";
import { CalendarDays, Check, FileText, Send, Upload } from "lucide-react";
import PageContainer from "./PageContainer";
import {
  INITIAL_RAISED_ISSUES,
  RAISE_ISSUE_CERTIFICATES,
  RAISE_ISSUE_TYPES,
  type RaisedIssue,
  type RaisedIssueStatus,
  type RaiseIssueType,
} from "../../data/raiseIssueMockData";

const cardClass =
  "rounded-2xl border border-[#EAF1FF] bg-white p-6 shadow-[0_1px_2px_rgba(0,15,62,0.04)]";

const statusClass: Record<RaisedIssueStatus, string> = {
  Pending: "bg-[#FFF6E5] text-[#B7791F]",
  "In review": "bg-[#EAF1FF] text-[#0050F5]",
  Resolved: "bg-[#E8F9EF] text-[#1AAE5F]",
  Rejected: "bg-[#FDEDEE] text-[#E5484D]",
};

function formatToday() {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date());
}

export default function RaiseIssue() {
  const [selectedCertificateId, setSelectedCertificateId] = useState("");
  const [issueType, setIssueType] = useState<RaiseIssueType | "">("");
  const [description, setDescription] = useState("");
  const [supportingFileName, setSupportingFileName] = useState("");
  const [issues, setIssues] = useState<RaisedIssue[]>(INITIAL_RAISED_ISSUES);
  const [successMessage, setSuccessMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedCertificate = RAISE_ISSUE_CERTIFICATES.find(
    (certificate) => certificate.id === selectedCertificateId,
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCertificate || !issueType || !description.trim()) return;

    setIssues((currentIssues) => [
      {
        id: `issue-${Date.now()}`,
        certificateName: selectedCertificate.title,
        issueType,
        date: formatToday(),
        status: "Pending",
      },
      ...currentIssues,
    ]);
    setSuccessMessage(
      `Your issue was submitted to ${selectedCertificate.issuer}. The issuer can now review your report.`,
    );
    setSelectedCertificateId("");
    setIssueType("");
    setDescription("");
    setSupportingFileName("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <PageContainer className="space-y-6">
      <header>
        <h1 className="text-[26px] font-semibold tracking-tight text-[#000F3E]">
          Raise an issue
        </h1>
        <p className="mt-1 text-[14.5px] text-[#6B7494]">
          Found a mistake in your certificate? Report it to the issuer.
        </p>
      </header>

      {successMessage && (
        <p
          role="status"
          className="rounded-xl border border-emerald-100 bg-[#E8F9EF] px-4 py-3 text-sm text-[#168A4B]"
        >
          {successMessage}
        </p>
      )}

      <section className={cardClass} aria-labelledby="select-certificate-title">
        <div className="mb-5">
          <h2
            id="select-certificate-title"
            className="text-base font-semibold text-[#000F3E]"
          >
            Select certificate
          </h2>
          <p className="mt-1 text-sm text-[#6B7494]">
            Choose the certificate that needs a correction.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {RAISE_ISSUE_CERTIFICATES.map((certificate) => {
            const isSelected = selectedCertificateId === certificate.id;
            return (
              <button
                key={certificate.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedCertificateId(certificate.id);
                  setSuccessMessage("");
                }}
                className={`flex min-w-0 w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
                  isSelected
                    ? "border-[#0050F5] bg-[#F5F8FF] ring-2 ring-[#0050F5]/15"
                    : "border-[#E4EAFB] bg-white hover:bg-[#F8FAFF]"
                }`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF1FF] text-xl">
                  {certificate.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold text-[#000F3E]">
                    {certificate.title}
                  </span>
                  <span className="mt-1 block break-words text-xs text-[#6B7494]">
                    {certificate.issuer}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[#8993B4]">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                    Issued {certificate.issueDate}
                  </span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-medium ${
                    certificate.status === "Revoked"
                      ? "bg-[#FDEDEE] text-[#E5484D]"
                      : "bg-[#E8F9EF] text-[#1AAE5F]"
                  }`}
                >
                  {certificate.status}
                </span>
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    isSelected
                      ? "border-[#0050F5] bg-[#0050F5] text-white"
                      : "border-[#C9D3E8] bg-white text-transparent"
                  }`}
                >
                  <Check className="h-3 w-3" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <form onSubmit={handleSubmit} className={cardClass}>
        <div className="mb-5">
          <h2 className="text-base font-semibold text-[#000F3E]">Issue details</h2>
          <p className="mt-1 text-sm text-[#6B7494]">
            Tell the issuer what needs to be corrected.
          </p>
        </div>

        <div className="grid gap-5">
          <label className="block text-sm font-medium text-[#4A5578]">
            Issue type
            <select
              required
              value={issueType}
              onChange={(event) => {
                setIssueType(event.target.value as RaiseIssueType | "");
                setSuccessMessage("");
              }}
              className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10"
            >
              <option value="">Select an issue type</option>
              {RAISE_ISSUE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm font-medium text-[#4A5578]">
            Description <span className="text-[#E5484D]">*</span>
            <textarea
              required
              maxLength={500}
              rows={5}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setSuccessMessage("");
              }}
              placeholder="Describe the mistake and the correction needed..."
              className="mt-1.5 w-full resize-y rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none placeholder:text-[#A0A9C1] focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10"
            />
            <span className="mt-1 block text-right text-xs text-[#8993B4]">
              {description.length}/500
            </span>
          </label>

          <div>
            <span className="block text-sm font-medium text-[#4A5578]">
              Supporting document <span className="font-normal text-[#8993B4]">(optional)</span>
            </span>
            <label
              htmlFor="supporting-document"
              className="mt-1.5 flex w-full cursor-pointer flex-wrap items-center gap-2 rounded-xl border border-dashed border-[#C9D7F2] bg-[#F8FAFF] px-4 py-3 text-sm text-[#4A5578] hover:bg-[#F5F8FF]"
            >
              <Upload className="h-4 w-4 shrink-0 text-[#0050F5]" />
              <span>{supportingFileName || "Upload a PDF or image"}</span>
              <input
                ref={fileInputRef}
                id="supporting-document"
                type="file"
                accept="application/pdf,image/*"
                className="sr-only"
                onChange={(event) =>
                  setSupportingFileName(event.target.files?.[0]?.name ?? "")
                }
              />
            </label>
            <p className="mt-1.5 text-xs text-[#8993B4]">
              PDF or image file. It will be shared with the issuer for review.
            </p>
          </div>
        </div>

        <button
          type="submit"
          disabled={!selectedCertificateId || !issueType || !description.trim()}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0041CC] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          <Send className="h-4 w-4" />
          Submit to issuer
        </button>
      </form>

      <section className={cardClass} aria-labelledby="raised-issues-title">
        <div className="mb-5">
          <h2
            id="raised-issues-title"
            className="text-base font-semibold text-[#000F3E]"
          >
            My raised issues
          </h2>
          <p className="mt-1 text-sm text-[#6B7494]">
            Review the status of your certificate correction requests.
          </p>
        </div>
        {issues.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#DCE6FB] py-8 text-center text-sm text-[#8993B4]">
            You haven&apos;t raised any issues yet.
          </p>
        ) : (
          <ul className="divide-y divide-[#F0F3FC]">
            {issues.map((issue) => (
              <li
                key={issue.id}
                className="flex min-w-0 flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF1FF] text-[#0050F5]">
                    <FileText className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium text-[#000F3E]">
                      {issue.certificateName}
                    </p>
                    <p className="mt-1 text-xs text-[#6B7494]">
                      {issue.issueType} <span className="mx-1.5 text-[#C2C9DC]">·</span>
                      {issue.date}
                    </p>
                  </div>
                </div>
                <span
                  className={`w-fit shrink-0 rounded-full px-3 py-1 text-xs font-medium ${statusClass[issue.status]}`}
                >
                  {issue.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageContainer>
  );
}
