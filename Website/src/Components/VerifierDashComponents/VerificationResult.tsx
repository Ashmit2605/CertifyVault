import {
  BadgeCheck,
  CalendarDays,
  CheckCircle2,
  CircleHelp,
  Clock3,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { PublicCredentialPageData } from "../../utils/certificateApi";

interface Props {
  result: PublicCredentialPageData;
  onReset: () => void;
}

function credentialStatusLabel(status: string) {
  return status.replaceAll("_", " ");
}

function getResultState(result: PublicCredentialPageData) {
  if (result.valid) {
    return {
      label: "Credential verified",
      description: "The signed proof and blockchain record are valid.",
      classes: "border-emerald-200 bg-emerald-50 text-emerald-800",
      Icon: ShieldCheck,
    };
  }

  if (["revoked", "expired", "integrity_mismatch", "registration_failed"].includes(result.status)) {
    return {
      label: "Verification failed",
      description: "The credential is not currently valid. Review the checks below.",
      classes: "border-rose-200 bg-rose-50 text-rose-800",
      Icon: ShieldAlert,
    };
  }

  if (["blockchain_unconfirmed", "pending_registration", "revocation_pending"].includes(result.status)) {
    return {
      label: "Verification incomplete",
      description: "The credential needs a confirmed registry state before it can be trusted.",
      classes: "border-amber-200 bg-amber-50 text-amber-800",
      Icon: Clock3,
    };
  }

  return {
    label: "Could not confirm credential",
    description: "The credential was found, but its current status is not verified.",
    classes: "border-amber-200 bg-amber-50 text-amber-800",
    Icon: CircleHelp,
  };
}

export default function VerificationResult({ result, onReset }: Props) {
  const state = getResultState(result);
  const StateIcon = state.Icon;

  const blockchainCheck = {
    confirmed: {
      label: "Confirmed and matched",
      Icon: CheckCircle2,
      color: "text-emerald-700",
    },
    pending: {
      label: "Confirmation is pending",
      Icon: Clock3,
      color: "text-amber-700",
    },
    mismatch: {
      label: "Registry proof does not match",
      Icon: XCircle,
      color: "text-rose-700",
    },
    not_checked: {
      label: "Not checked for this credential status",
      Icon: CircleHelp,
      color: "text-slate-600",
    },
  }[result.blockchainProofStatus];
  const BlockchainIcon = blockchainCheck.Icon;

  return (
    <section className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">Verification result</p>
          <h1 className="mt-2 text-2xl font-extrabold text-navy">Credential integrity check</h1>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-2 rounded-xl border border-[#DCE3F0] bg-white px-4 py-2.5 text-sm font-semibold text-navy transition hover:bg-[#F5F8FF]"
        >
          <RotateCcw size={15} />
          Verify another
        </button>
      </div>

      <div className={`rounded-2xl border p-5 ${state.classes}`}>
        <div className="flex items-start gap-3">
          <StateIcon size={23} className="mt-0.5 shrink-0" />
          <div>
            <h2 className="font-bold">{state.label}</h2>
            <p className="mt-1 text-sm opacity-85">{state.description}</p>
            <p className="mt-2 text-xs font-medium capitalize">Current status: {credentialStatusLabel(result.status)}</p>
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 sm:p-7">
        <div className="mb-5">
          <h2 className="text-lg font-bold text-navy">{result.credential.title}</h2>
          <p className="mt-1 text-sm text-[#6B7BA6]">
            {result.credential.institutionName ?? "Issuing institution"}
          </p>
          {result.credential.recipientName && (
            <p className="mt-1 text-sm text-[#6B7BA6]">{result.credential.recipientName}</p>
          )}
        </div>

        <dl className="grid gap-3 border-t border-[#E8ECF4] pt-5 sm:grid-cols-2">
          <div className="rounded-xl bg-[#F7F8FC] p-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#8993B4]">Certificate ID</dt>
            <dd className="mt-1 break-all font-mono text-sm font-semibold text-navy">{result.certificateId}</dd>
          </div>
          {result.credential.issueDate && (
            <div className="rounded-xl bg-[#F7F8FC] p-3">
              <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#8993B4]">
                <CalendarDays size={13} /> Issue date
              </dt>
              <dd className="mt-1 text-sm font-semibold text-navy">
                {new Date(`${result.credential.issueDate}T00:00:00`).toLocaleDateString()}
              </dd>
            </div>
          )}
        </dl>

        <div className="mt-5 space-y-3">
          <div className="flex items-start gap-3 rounded-xl border border-[#E8ECF4] p-4">
            <BadgeCheck size={19} className={result.signedProofValid ? "mt-0.5 text-emerald-700" : "mt-0.5 text-rose-700"} />
            <div>
              <p className="text-sm font-semibold text-navy">Issuer-signed proof</p>
              <p className="mt-1 text-sm text-[#6B7BA6]">
                {result.signedProofValid ? "Signature is valid." : "Signature could not be validated."}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-[#E8ECF4] p-4">
            <BlockchainIcon size={19} className={`mt-0.5 ${blockchainCheck.color}`} />
            <div>
              <p className="text-sm font-semibold text-navy">Blockchain integrity</p>
              <p className="mt-1 text-sm text-[#6B7BA6]">{blockchainCheck.label}</p>
            </div>
          </div>
        </div>

        <p className="mt-5 border-t border-[#E8ECF4] pt-4 text-xs leading-relaxed text-[#8993B4]">
          Only details allowed by the holder’s sharing settings are displayed. This result does not assess document
          image alterations, OCR field matches, AI generation, or a fraud risk score.
        </p>
      </div>
    </section>
  );
}
