import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useLocation, useNavigate } from "react-router-dom";
import { CalendarDays, Check, FileText, Send, Upload } from "lucide-react";
import PageContainer from "./PageContainer";
import {
  createHolderIssue,
  getHolderIssues,
  getIssueCertificates,
  getIssueTypeOptions,
  IssueApiError,
  type HolderIssue,
  type IssueCertificate,
} from "../../api/issues";
import {
  HOLDER_ISSUE_STATUS_LABELS,
  type IssueStatus,
  type IssueType,
  type IssueTypeOption,
} from "../../types/issues";

const cardClass =
  "rounded-2xl border border-[#EAF1FF] bg-white p-6 shadow-[0_1px_2px_rgba(0,15,62,0.04)]";

const statusClass: Record<IssueStatus, string> = {
  NEW: "bg-[#FFF6E5] text-[#B7791F]",
  UNDER_REVIEW: "bg-[#EAF1FF] text-[#0050F5]",
  RESOLVED: "bg-[#E8F9EF] text-[#1AAE5F]",
  DECLINED: "bg-[#FDEDEE] text-[#E5484D]",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(value));
}

export default function RaiseIssue() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [selectedCertificateId, setSelectedCertificateId] = useState("");
  const [issueType, setIssueType] = useState<IssueType | "">("");
  const [description, setDescription] = useState("");
  const [supportingFileName, setSupportingFileName] = useState("");
  const [certificates, setCertificates] = useState<IssueCertificate[]>([]);
  const [issueTypes, setIssueTypes] = useState<IssueTypeOption[]>([]);
  const [issues, setIssues] = useState<HolderIssue[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedCertificate = certificates.find(
    (certificate) => certificate.certificateId === selectedCertificateId,
  );

  useEffect(() => {
    let active = true;
    const loadPage = async () => {
      setIsLoading(true);
      setLoadError("");
      try {
        const token = await getToken();
        if (!token) {
          navigate("/app/login", {
            replace: true,
            state: { from: `${location.pathname}${location.search}` },
          });
          return;
        }
        const [loadedCertificates, loadedTypes, loadedIssues] = await Promise.all([
          getIssueCertificates(token),
          getIssueTypeOptions(token),
          getHolderIssues(token),
        ]);
        if (active) {
          setCertificates(loadedCertificates);
          setIssueTypes(loadedTypes);
          setIssues(loadedIssues);
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof IssueApiError && error.status === 401) {
          navigate("/app/login", {
            replace: true,
            state: { from: `${location.pathname}${location.search}` },
          });
          return;
        }
        setLoadError(
          error instanceof Error ? error.message : "Unable to load your issues.",
        );
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void loadPage();
    return () => {
      active = false;
    };
  }, [getToken, location.pathname, location.search, navigate, reloadKey]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCertificate || !issueType || !description.trim()) return;

    setIsSubmitting(true);
    setSubmitError("");
    setSuccessMessage("");
    try {
      const token = await getToken();
      if (!token) {
        navigate("/app/login", {
          replace: true,
          state: { from: `${location.pathname}${location.search}` },
        });
        return;
      }
      const formData = new FormData();
      formData.append("certificateId", selectedCertificate.certificateId);
      formData.append("issueType", issueType);
      formData.append("description", description.trim());
      const file = fileInputRef.current?.files?.[0];
      if (file) formData.append("file", file);
      await createHolderIssue(token, formData);
      setSuccessMessage(
        `Your issue was submitted to ${selectedCertificate.issuer}. The issuer can now review your report.`,
      );
      setSelectedCertificateId("");
      setIssueType("");
      setDescription("");
      setSupportingFileName("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setReloadKey((current) => current + 1);
    } catch (error) {
      if (error instanceof IssueApiError && error.status === 401) {
        navigate("/app/login", {
          replace: true,
          state: { from: `${location.pathname}${location.search}` },
        });
        return;
      }
      setSubmitError(
        error instanceof Error ? error.message : "Unable to submit your issue.",
      );
    } finally {
      setIsSubmitting(false);
    }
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
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setReloadKey((current) => current + 1)}
            className="font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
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
          {isLoading ? (
            Array.from({ length: 3 }, (_, index) => (
              <div
                key={index}
                className="h-28 animate-pulse rounded-xl border border-[#E4EAFB] bg-[#F8FAFF]"
              />
            ))
          ) : loadError ? (
            <p className="col-span-full rounded-xl bg-rose-50 px-4 py-3 text-center text-sm text-rose-700">
              Certificate data is unavailable. Use Retry above to try again.
            </p>
          ) : certificates.length === 0 ? (
            <p className="col-span-full rounded-xl border border-dashed border-[#DCE6FB] py-8 text-center text-sm text-[#8993B4]">
              No claimed certificates are available for raising an issue.
            </p>
          ) : certificates.map((certificate) => {
            const isSelected = selectedCertificateId === certificate.certificateId;
            return (
              <button
                key={certificate.certificateId}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedCertificateId(certificate.certificateId);
                  setSuccessMessage("");
                }}
                className={`flex min-w-0 w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
                  isSelected
                    ? "border-[#0050F5] bg-[#F5F8FF] ring-2 ring-[#0050F5]/15"
                    : "border-[#E4EAFB] bg-white hover:bg-[#F8FAFF]"
                }`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF1FF] text-xl">
                  <FileText className="h-5 w-5" />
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
                    Issued {certificate.issueDate ? formatDate(certificate.issueDate) : "Date unavailable"}
                  </span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-medium ${
                    certificate.status.toLowerCase() === "revoked"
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
                setIssueType(event.target.value as IssueType | "");
                setSuccessMessage("");
                setSubmitError("");
              }}
              className="mt-1.5 w-full rounded-xl border border-[#E4EAFB] bg-white px-3.5 py-3 text-sm text-[#000F3E] outline-none focus:border-[#0050F5] focus:ring-2 focus:ring-[#0050F5]/10"
            >
              <option value="">Select an issue type</option>
              {issueTypes.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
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
                accept="application/pdf,image/png,image/jpeg,image/gif,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  setSubmitError("");
                  if (file && file.size > 10 * 1024 * 1024) {
                    setSubmitError("Attachments must be 10 MB or smaller.");
                    event.target.value = "";
                    setSupportingFileName("");
                    return;
                  }
                  setSupportingFileName(file?.name ?? "");
                }}
              />
            </label>
            <p className="mt-1.5 text-xs text-[#8993B4]">
              PDF or image file. It will be shared with the issuer for review.
            </p>
          </div>
        </div>

        {submitError && (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {submitError}
          </p>
        )}
        <button
          type="submit"
          disabled={!selectedCertificateId || !issueType || !description.trim() || isSubmitting}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0050F5] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0041CC] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          <Send className="h-4 w-4" />
          {isSubmitting ? "Submitting..." : "Submit to issuer"}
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
        {isLoading ? (
          <div className="space-y-4" aria-label="Loading raised issues" aria-busy="true">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="h-14 animate-pulse rounded-lg bg-[#F5F7FC]" />
            ))}
          </div>
        ) : loadError ? (
          <p className="rounded-xl bg-rose-50 px-4 py-3 text-center text-sm text-rose-700">
            Your issue list is unavailable. Use Retry above to try again.
          </p>
        ) : issues.length === 0 ? (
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
                      {issue.credential}
                    </p>
                    <p className="mt-1 text-xs text-[#6B7494]">
                      {issueTypes.find((type) => type.value === issue.issueType)?.label ?? issue.issueType} <span className="mx-1.5 text-[#C2C9DC]">·</span>
                      {formatDate(issue.createdAt)} <span className="mx-1.5 text-[#C2C9DC]">·</span>
                      {issue.referenceNo}
                    </p>
                    {issue.latestIssuerNote && (
                      <p className="mt-2 rounded-lg bg-[#F5F8FF] px-3 py-2 text-xs leading-5 text-[#4A5578]">
                        Issuer note: {issue.latestIssuerNote}
                      </p>
                    )}
                  </div>
                </div>
                <span
                  className={`w-fit shrink-0 rounded-full px-3 py-1 text-xs font-medium ${statusClass[issue.status]}`}
                >
                  {HOLDER_ISSUE_STATUS_LABELS[issue.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageContainer>
  );
}
