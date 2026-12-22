import { useState, type FormEvent } from "react";
import { ArrowRight, Link2, ShieldCheck } from "lucide-react";
import { parseCredentialReference } from "../../utils/credentialReference";

interface Props {
  onVerify: (certificateId: string, shareToken?: string) => void;
  loading: boolean;
}

export default function VerificationInput({ onVerify, loading }: Props) {
  const [credentialInput, setCredentialInput] = useState("");
  const [inputError, setInputError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const parsed = parseCredentialReference(credentialInput);
      setInputError("");
      onVerify(parsed.certificateId, parsed.shareToken);
    } catch (error) {
      setInputError(error instanceof Error ? error.message : "Enter a valid credential.");
    }
  }

  return (
    <form className="space-y-5" onSubmit={submit}>
      <div className="flex items-start gap-3 rounded-2xl bg-[#F5F8FF] p-4">
        <div className="rounded-xl bg-white p-2 text-brand shadow-sm">
          <ShieldCheck size={20} />
        </div>
        <div>
          <h2 className="font-bold text-navy">Verify a credential’s proof</h2>
          <p className="mt-1 text-sm leading-relaxed text-[#6B7BA6]">
            Enter its ID or paste the credential URL encoded in its QR code. The server checks its signed proof,
            lifecycle status, and available blockchain record.
          </p>
        </div>
      </div>

      <div>
        <label htmlFor="verifier-credential-input" className="mb-2 block text-sm font-semibold text-navy">
          Certificate ID or credential QR link
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Link2 size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8993B4]" />
            <input
              id="verifier-credential-input"
              type="text"
              value={credentialInput}
              onChange={(event) => setCredentialInput(event.target.value)}
              placeholder="CV-2026-… or https://…/credentials/CV-…"
              autoComplete="off"
              className="w-full rounded-xl border border-[#DCE3F0] bg-white py-3 pl-10 pr-4 text-sm text-navy outline-none transition focus:border-brand focus:ring-4 focus:ring-blue-100"
              aria-invalid={Boolean(inputError)}
              aria-describedby={inputError ? "verifier-input-error" : "verifier-input-help"}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Checking proof…" : "Verify credential"}
            {!loading && <ArrowRight size={16} />}
          </button>
        </div>
        {inputError ? (
          <p id="verifier-input-error" role="alert" className="mt-2 text-sm text-rose-700">{inputError}</p>
        ) : (
          <p id="verifier-input-help" className="mt-2 text-xs text-[#8993B4]">
            Private credentials require a permitted share link. No document is uploaded by this check.
          </p>
        )}
      </div>
    </form>
  );
}
