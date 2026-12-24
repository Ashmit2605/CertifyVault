import { useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  Bookmark,
  CheckCircle2,
  Loader2,
  Send,
  UserCheck,
  Building2,
  Users,
} from "lucide-react";
import {
  saveVerificationReportApi,
  type ReportRecipient,
} from "../../utils/documentVerificationApi";

interface SendReportCardProps {
  verificationMode: "ocr_document" | "reference_lookup" | "qr_signed";
  certificateId: string | null;
  status: string;
  overallOutcome: string;
  authenticityScore: number | null;
  riskScore: number | null;
  studentName: string | null;
  certificateTitle: string | null;
  institutionName: string | null;
  reportJson: Record<string, unknown>;
}

const RECIPIENT_OPTIONS: Array<{
  value: ReportRecipient;
  label: string;
  description: string;
  Icon: typeof Send;
}> = [
  {
    value: "none",
    label: "Save Only",
    description: "Store in your history & saved reports",
    Icon: Bookmark,
  },
  {
    value: "holder",
    label: "Send to Holder",
    description: "Visible on Holder's Verification page",
    Icon: UserCheck,
  },
  {
    value: "issuer",
    label: "Send to Issuer",
    description: "Visible on Issuer's Fraud & Alerts page",
    Icon: Building2,
  },
  {
    value: "both",
    label: "Send to Both",
    description: "Share with Holder and Issuer simultaneously",
    Icon: Users,
  },
];

export default function SendReportCard(props: SendReportCardProps) {
  const { getToken } = useAuth();
  const [sendTo, setSendTo] = useState<ReportRecipient>("both");
  const [note, setNote] = useState("");
  const [saveBookmark, setSaveBookmark] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [savedResult, setSavedResult] = useState<{
    reportRef: string;
    sentTo: ReportRecipient;
    issuerLinked: boolean;
    holderLinked: boolean;
  } | null>(null);

  const handleSubmit = async () => {
    setSubmitting(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      const result = await saveVerificationReportApi(token, {
        verificationMode: props.verificationMode,
        certificateId: props.certificateId,
        status: props.status,
        overallOutcome: props.overallOutcome,
        authenticityScore: props.authenticityScore,
        riskScore: props.riskScore,
        studentName: props.studentName,
        certificateTitle: props.certificateTitle,
        institutionName: props.institutionName,
        verifierNote: note.trim() || null,
        reportJson: props.reportJson,
        sendTo,
        isSaved: saveBookmark,
      });
      setSavedResult({
        reportRef: result.report.reportRef,
        sentTo: result.report.sentTo,
        issuerLinked: result.delivery.issuerLinked,
        holderLinked: result.delivery.holderLinked,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save or send the verification report.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-3xl border border-[#DCE3F0] bg-[#F5F8FF] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-navy">
            <Send size={16} className="text-brand" />
            Save &amp; Share Verification Report
          </h3>
          <p className="mt-1 text-xs text-[#6B7BA6]">
            Save this report to your verifier history and optionally notify the
            Holder (Verification page), Issuer (Fraud &amp; Alerts page), or both.
          </p>
        </div>
      </div>

      {savedResult ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 space-y-1.5">
          <p className="flex items-center gap-2 font-bold">
            <CheckCircle2 size={17} className="text-emerald-600" />
            Report saved ({savedResult.reportRef})
          </p>
          <p className="text-xs">
            {savedResult.sentTo === "none"
              ? "Stored in your verifier history & reports."
              : savedResult.sentTo === "holder"
                ? savedResult.holderLinked
                  ? "Sent to the linked Holder's Verification page."
                  : "Saved for Holder, though no claimed Holder account is linked to this certificate yet."
                : savedResult.sentTo === "issuer"
                  ? savedResult.issuerLinked
                    ? "Sent to the Issuer's Fraud & Alerts page."
                    : "Saved for Issuer, though no institutional issuer record is linked yet."
                  : `Shared with both parties (Issuer linked: ${savedResult.issuerLinked ? "Yes" : "No"}, Holder linked: ${savedResult.holderLinked ? "Yes" : "No"}).`}
          </p>
          <button
            type="button"
            onClick={() => setSavedResult(null)}
            className="mt-1 text-xs font-bold text-emerald-700 underline"
          >
            Save / send again
          </button>
        </div>
      ) : (
        <>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {RECIPIENT_OPTIONS.map(({ value, label, description, Icon }) => {
              const active = sendTo === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => setSendTo(value)}
                  className={`flex flex-col items-start rounded-2xl border p-3 text-left transition ${
                    active
                      ? "border-brand bg-white ring-2 ring-brand/20"
                      : "border-[#DCE3F0] bg-white/70 hover:bg-white"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold text-navy">
                    <Icon size={14} className={active ? "text-brand" : "text-[#6B7BA6]"} />
                    {label}
                  </div>
                  <p className="mt-1 text-[11px] text-[#6B7BA6]">{description}</p>
                </button>
              );
            })}
          </div>

          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="Optional note for the Holder or Issuer (e.g., reason for flagging or manual review findings)…"
            className="w-full rounded-xl border border-[#DCE3F0] bg-white px-3.5 py-2.5 text-sm text-navy outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#6B7BA6]">
              <input
                type="checkbox"
                checked={saveBookmark}
                onChange={(e) => setSaveBookmark(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] text-brand"
              />
              Also bookmark in Saved certificates
            </label>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Send size={15} />
              )}
              {submitting
                ? "Saving report…"
                : sendTo === "none"
                  ? "Save report"
                  : sendTo === "both"
                    ? "Save & send to Both"
                    : sendTo === "issuer"
                      ? "Save & send to Issuer"
                      : "Save & send to Holder"}
            </button>
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  );
}

