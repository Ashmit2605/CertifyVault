import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth, useClerk } from "@clerk/clerk-react";
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";
import {
  CheckCircle,
  KeyRound,
  Loader2,
  LogOut,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  createPasskeyAuthenticationOptions,
  createPasskeyRegistrationOptions,
  listPasskeys,
  revokePasskey,
  verifyPasskeyAuthentication,
  verifyPasskeyRegistration,
  type PasskeyRecord,
} from "../../utils/passkeyApi";
import {
  getSettings,
  removeAvatar,
  revokeAllSessions,
  updateProfile,
  uploadAvatar,
} from "../../utils/settingsApi";

/*
 * The full page scrolls naturally when the profile and security content
 * exceeds the available viewport height.
 */
export default function HolderSettings() {
  return (
    <main className="mx-auto min-w-0 w-full max-w-[1440px] flex-1 px-4 pt-5 pb-8 xl:px-10 xl:pt-7 xl:pb-[50px]">
    <div
      className="flex flex-col gap-4"
      style={{ fontFamily: "'Figtree', sans-serif" }}
    >
      <div className="shrink-0 rounded-3xl border border-slate-200 bg-white px-6 py-4 shadow-sm shadow-slate-200/50">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-600">Settings</p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Account settings</h2>
        <p className="mt-1 text-sm text-slate-600">Manage your profile and account security.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        {/* Left: Profile */}
        <div className="flex flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 lg:col-span-2">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Your profile</h3>
            <p className="mt-0.5 text-sm text-slate-500">Manage your CertifyVault account profile.</p>
          </div>
          <ProfileSection />
        </div>

        {/* Right: Security */}
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 lg:col-span-3">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Security</h3>
            <p className="mt-0.5 text-sm text-slate-500">Manage sign-in security and registered passkeys.</p>
          </div>
          <SecuritySection />
        </div>
      </div>

      <style>{`
        .field-input {
          width: 100%;
          padding: 10px 13px;
          font-family: inherit;
          font-size: 14px;
          color: #0F1729;
          border: 1.5px solid #E6E9F0;
          border-radius: 10px;
          background: #fff;
          transition: border-color .15s ease, box-shadow .15s ease;
        }
        .field-input:focus {
          outline: none;
          border-color: #0050F5;
          box-shadow: 0 0 0 4px #EFF4FF;
        }
        .field-input:disabled { background: #F7F8FB; }
        .btn-primary {
          font-family: inherit;
          font-size: 14px;
          font-weight: 600;
          border-radius: 10px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 10px 20px;
          background: #0050F5;
          color: #fff;
          border: none;
          transition: opacity .15s ease;
        }
        .btn-primary:hover { opacity: 0.92; }
        .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
        .btn-ghost {
          font-family: inherit;
          font-size: 14px;
          font-weight: 600;
          border-radius: 10px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 10px 20px;
          background: #fff;
          border: 1.5px solid #E6E9F0;
          color: #0F1729;
          transition: background .15s ease;
        }
        .btn-ghost:hover { background: #F7F8FB; }
        .btn-ghost:disabled { opacity: 0.5; cursor: not-allowed; }
      `}</style>
    </div>
    </main>
  );
}

/* ------------------------------------------------------------------ */
/*  Profile                                                            */
/* ------------------------------------------------------------------ */

function ProfileSection() {
  const { getToken } = useAuth();
  const { openUserProfile } = useClerk();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Unable to establish a secure session.");
        const settings = await getSettings(token);
        if (!active) return;
        setFullName(settings.fullName);
        setEmail(settings.email);
        setPhoto(settings.avatarData);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load profile.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [getToken]);

  const saveProfile = () => {
    void (async () => {
      setSaving(true);
      setError("");
      setSaved(false);
      try {
        const token = await getToken();
        if (!token) throw new Error("Unable to establish a secure session.");
        const settings = await updateProfile(token, fullName);
        setFullName(settings.fullName);
        setEmail(settings.email);
        setPhoto(settings.avatarData);
        setSaved(true);
      } catch (saveError) {
        setError(saveError instanceof Error ? saveError.message : "Unable to save profile.");
      } finally {
        setSaving(false);
      }
    })();
  };

  const handlePhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    void (async () => {
      setSaving(true);
      setError("");
      try {
        const token = await getToken();
        if (!token) throw new Error("Unable to establish a secure session.");
        setPhoto(await uploadAvatar(token, file));
        setSaved(true);
      } catch (uploadError) {
        setError(uploadError instanceof Error ? uploadError.message : "Unable to save photo.");
      } finally {
        setSaving(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    })();
  };

  const removePhoto = () => {
    void (async () => {
      setSaving(true);
      setError("");
      try {
        const token = await getToken();
        if (!token) throw new Error("Unable to establish a secure session.");
        await removeAvatar(token);
        setPhoto(null);
        setSaved(true);
      } catch (removeError) {
        setError(removeError instanceof Error ? removeError.message : "Unable to remove photo.");
      } finally {
        setSaving(false);
      }
    })();
  };

  const initials =
    fullName
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?";

  return (
    <div className="flex flex-1 flex-col">
      {error && <ErrorMessage>{error}</ErrorMessage>}

      <div className="mb-5 flex items-center gap-4">
        <div
          className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full text-xl font-bold text-white shadow-[0_4px_16px_-4px_rgba(0,80,245,0.45)]"
          style={{ background: "linear-gradient(155deg,#0050F5,#0040C4)" }}
        >
          {photo ? <img src={photo} alt="Profile" className="h-full w-full object-cover" /> : initials}
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={loading || saving}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-[13px] font-semibold text-sky-700 transition-colors hover:bg-sky-100 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload photo
            </button>
            <button
              type="button"
              disabled={loading || saving || !photo}
              onClick={removePhoto}
              className="inline-flex items-center gap-1.5 px-1.5 py-2 text-[13px] font-semibold text-slate-500 transition-colors hover:text-rose-600 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={handlePhoto}
          />
          <span className="text-xs text-slate-400">JPG, PNG or WEBP.</span>
        </div>
      </div>

      <Field label="Full name">
        <input
          value={fullName}
          disabled={loading || saving}
          onChange={(event) => {
            setFullName(event.target.value);
            setSaved(false);
          }}
          className="field-input"
        />
      </Field>

      <Field label="Email">
        <input value={email} readOnly disabled className="field-input cursor-not-allowed" />
        <p className="mt-1.5 text-xs text-slate-400">
          Email changes require verification.{" "}
          <button type="button" onClick={() => openUserProfile()} className="font-semibold text-sky-700">
            Manage email and account
          </button>
        </p>
      </Field>

      <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
        <button type="button" disabled={loading || saving} onClick={saveProfile} className="btn-primary">
          <Save className="h-4 w-4" />
          Save changes
        </button>
        {saved && (
          <span role="status" className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600">
            <CheckCircle className="h-4 w-4" />
            Saved.
          </span>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Security                                                           */
/* ------------------------------------------------------------------ */

function SecuritySection() {
  const { getToken } = useAuth();
  const { signOut, openUserProfile } = useClerk();
  const [passkeys, setPasskeys] = useState<PasskeyRecord[]>([]);
  const [deviceName, setDeviceName] = useState("");
  const [supported] = useState(() => browserSupportsWebAuthn());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPasskeys = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const items = await listPasskeys(token);
      setError("");
      setPasskeys(items);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Passkeys could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadPasskeys(), 0);
    return () => window.clearTimeout(timer);
  }, [loadPasskeys]);

  const register = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const options = await createPasskeyRegistrationOptions(token);
      const response = await startRegistration({ optionsJSON: options });
      await verifyPasskeyRegistration(token, response, deviceName.trim());
      setDeviceName("");
      setNotice("Passkey registered. You can now use it for an additional account verification step.");
      await loadPasskeys();
    } catch (registrationError) {
      setError(registrationError instanceof Error ? registrationError.message : "Passkey registration failed.");
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      const options = await createPasskeyAuthenticationOptions(token);
      const response = await startAuthentication({ optionsJSON: options });
      await verifyPasskeyAuthentication(token, response);
      setNotice("Passkey verification succeeded.");
      await loadPasskeys();
    } catch (verificationError) {
      setError(verificationError instanceof Error ? verificationError.message : "Passkey verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: number) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await revokePasskey(token, id);
      setNotice("Passkey revoked.");
      await loadPasskeys();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Passkey could not be revoked.");
    } finally {
      setBusy(false);
    }
  };

  const revokeAll = async () => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your secure session is unavailable.");
      await revokeAllSessions(token);
      await signOut();
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Sessions could not be revoked.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {notice && (
        <p role="status" className="mb-3.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {!supported && (
        <p className="mb-3.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This browser does not support WebAuthn passkeys.
        </p>
      )}

      <SecurityRow
        icon={ShieldCheck}
        title="Password and two-factor authentication"
        subtitle="Manage secure sign-in settings through Clerk."
        right={
          <button
            type="button"
            onClick={() => openUserProfile()}
            className="shrink-0 text-[13px] font-semibold text-sky-700"
          >
            Manage
          </button>
        }
      />

      {/* Add a passkey */}
      <div className="mb-3 rounded-[11px] border border-[#E6E9F0] bg-[#F7F8FB] p-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-[#E6E9F0] bg-white">
            <KeyRound className="h-4 w-4 text-[#5B647A]" />
          </div>
          <div>
            <p className="m-0 text-[13.5px] font-semibold">Add a passkey</p>
            <span className="text-xs text-[#5B647A]">
              Use a device screen lock, biometric check, or security key to register.
            </span>
          </div>
        </div>

        <div className="mt-3.5">
          <label className="mb-1.5 block text-[13px] font-semibold">Device label (optional)</label>
          <input
            maxLength={100}
            value={deviceName}
            onChange={(event) => setDeviceName(event.target.value)}
            placeholder="e.g. Personal laptop"
            className="field-input"
          />
        </div>

        <div className="mt-3.5 flex flex-wrap gap-2.5">
          <button type="button" disabled={!supported || busy} onClick={() => void register()} className="btn-primary">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Register passkey
          </button>
          <button
            type="button"
            disabled={!supported || busy || passkeys.every((passkey) => passkey.revokedAt !== null)}
            onClick={() => void verify()}
            className="btn-ghost"
          >
            <ShieldCheck className="h-4 w-4" />
            Verify with passkey
          </button>
        </div>
      </div>

      {/* Registered passkeys */}
      <div className="mb-3 overflow-hidden rounded-[11px] border border-[#E6E9F0]">
        <div className="border-b border-[#E6E9F0] bg-[#F7F8FB] px-3.5 py-3">
          <h4 className="m-0 text-[13.5px] font-semibold">Registered passkeys</h4>
        </div>
        {loading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="h-5 w-5 animate-spin text-[#0050F5]" />
          </div>
        ) : passkeys.length === 0 ? (
          <p className="p-6 text-center text-sm text-[#8993B4]">No passkeys registered.</p>
        ) : (
          <div className="divide-y divide-[#E6E9F0]">
            {passkeys.map((passkey) => (
              <article
                key={passkey.id}
                className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <h5 className="m-0 text-[13.5px] font-semibold text-slate-900">
                    {passkey.deviceName || "Unnamed passkey"}
                  </h5>
                  <p className="mt-1 text-xs text-[#5B647A]">
                    Added {new Date(passkey.createdAt).toLocaleString()}
                    {passkey.lastUsedAt ? ` · Last used ${new Date(passkey.lastUsedAt).toLocaleString()}` : ""}
                  </p>
                </div>
                {passkey.revokedAt ? (
                  <span className="w-fit rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500">Revoked</span>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void revoke(passkey.id)}
                    className="flex w-fit items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </div>

      <p className="mb-4 text-xs leading-5 text-[#8993B4]">
        If you lose all registered passkeys, recover access through your account provider and revoke lost
        authenticators here. Passkeys do not replace account recovery.
      </p>

      {/* Log out everywhere */}
      <div className="flex items-center justify-between gap-3.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5">
        <div className="flex flex-1 items-center gap-3">
          <div className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg border border-rose-200 bg-white">
            <LogOut className="h-4 w-4 text-rose-600" />
          </div>
          <div>
            <p className="m-0 text-[13.5px] font-semibold text-rose-700">Log out of all devices</p>
            <span className="text-xs text-rose-600">End every active Clerk session.</span>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void revokeAll()}
          className="shrink-0 cursor-pointer rounded-lg border border-rose-200 bg-white px-3.5 py-1.5 text-[12.5px] font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50"
        >
          Log out all
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Small reusable pieces                                              */
/* ------------------------------------------------------------------ */

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-3.5">
      <label className="mb-1.5 block text-[13px] font-semibold">{label}</label>
      {children}
    </div>
  );
}

function SecurityRow({
  icon: Icon,
  title,
  subtitle,
  right,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  right: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3.5 rounded-[11px] border border-[#E6E9F0] bg-[#F7F8FB] p-3.5">
      <div className="flex flex-1 items-center gap-3">
        <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-[#E6E9F0] bg-white">
          <Icon className="h-4 w-4 text-[#5B647A]" />
        </div>
        <div>
          <p className="m-0 text-[13.5px] font-semibold">{title}</p>
          <span className="text-xs text-[#5B647A]">{subtitle}</span>
        </div>
      </div>
      {right}
    </div>
  );
}

function ErrorMessage({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mb-3.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
      {children}
    </p>
  );
}