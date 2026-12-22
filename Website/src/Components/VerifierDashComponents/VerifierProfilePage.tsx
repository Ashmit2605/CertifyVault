import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useAuth, useClerk } from "@clerk/clerk-react";
import {
  Bell,
  CheckCircle,
  Loader2,
  Mail,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { getSettings, removeAvatar, updateProfile, uploadAvatar } from "../../utils/settingsApi";

const PREFERENCES_KEY = "certifyvault:verifier:preferences";

interface Preferences {
  emailUpdates: boolean;
  verificationAlerts: boolean;
}

interface PreferenceState {
  preferences: Preferences;
  error: string;
}

const defaultPreferences: Preferences = {
  emailUpdates: true,
  verificationAlerts: true,
};

function readPreferences(): PreferenceState {
  try {
    const stored = localStorage.getItem(PREFERENCES_KEY);
    if (!stored) return { preferences: defaultPreferences, error: "" };

    const parsed: unknown = JSON.parse(stored);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("emailUpdates" in parsed) ||
      typeof parsed.emailUpdates !== "boolean" ||
      !("verificationAlerts" in parsed) ||
      typeof parsed.verificationAlerts !== "boolean"
    ) {
      throw new Error("Notification preference data has an invalid format.");
    }

    return {
      preferences: {
        emailUpdates: parsed.emailUpdates,
        verificationAlerts: parsed.verificationAlerts,
      },
      error: "",
    };
  } catch (error) {
    return {
      preferences: defaultPreferences,
      error: error instanceof Error ? error.message : "Could not load notification preferences.",
    };
  }
}

function PreferenceToggle({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:bg-slate-50"
    >
      <span>
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className="mt-1 block text-xs text-slate-500">{description}</span>
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-[#0050F5]" : "bg-slate-300"}`}>
        <span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`} />
      </span>
    </button>
  );
}

export default function VerifierProfilePage() {
  const { getToken } = useAuth();
  const { openUserProfile } = useClerk();
  const [preferenceState, setPreferenceState] = useState<PreferenceState>(readPreferences);
  const [profileSaved, setProfileSaved] = useState(false);
  const [preferencesSaved, setPreferencesSaved] = useState(false);
  const [storageError, setStorageError] = useState(preferenceState.error);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [avatarData, setAvatarData] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const initials =
    fullName
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?";
  const preferences = preferenceState.preferences;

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
        setAvatarData(settings.avatarData);
      } catch (loadError) {
        if (active) setStorageError(loadError instanceof Error ? loadError.message : "Could not load profile.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [getToken]);

  const updatePreference = (key: keyof Preferences) => {
    const next = { ...preferences, [key]: !preferences[key] };
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
      setPreferenceState({ preferences: next, error: "" });
      setPreferencesSaved(true);
      setStorageError("");
      window.setTimeout(() => setPreferencesSaved(false), 1800);
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : "Could not save notification preferences.");
    }
  };

  const saveProfile = async () => {
    setSaving(true);
    setProfileSaved(false);
    setStorageError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Unable to establish a secure session.");
      const settings = await updateProfile(token, fullName);
      setFullName(settings.fullName);
      setEmail(settings.email);
      setAvatarData(settings.avatarData);
      setProfileSaved(true);
    } catch (saveError) {
      setStorageError(saveError instanceof Error ? saveError.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    void (async () => {
      setSaving(true);
      setProfileSaved(false);
      setStorageError("");
      try {
        const token = await getToken();
        if (!token) throw new Error("Unable to establish a secure session.");
        setAvatarData(await uploadAvatar(token, file));
        setProfileSaved(true);
      } catch (uploadError) {
        setStorageError(uploadError instanceof Error ? uploadError.message : "Could not save profile photo.");
      } finally {
        setSaving(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    })();
  };

  const removeAvatarPhoto = () => {
    void (async () => {
      setSaving(true);
      setProfileSaved(false);
      setStorageError("");
      try {
        const token = await getToken();
        if (!token) throw new Error("Unable to establish a secure session.");
        await removeAvatar(token);
        setAvatarData(null);
        setProfileSaved(true);
      } catch (removeError) {
        setStorageError(removeError instanceof Error ? removeError.message : "Could not remove profile photo.");
      } finally {
        setSaving(false);
      }
    })();
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="shrink-0 rounded-3xl border border-slate-200 bg-white px-6 py-4 shadow-sm shadow-slate-200/50">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-600">Settings</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Account settings</h1>
        <p className="mt-1 text-sm text-slate-600">Manage your profile and account security.</p>
      </header>

      {storageError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {storageError}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <section className="flex flex-col rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 lg:col-span-2">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Your profile</h2>
            <p className="mt-0.5 text-sm text-slate-500">Manage your CertifyVault account profile.</p>
          </div>

          <div className="mb-5 flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-[#0050F5] to-[#0040C4] text-xl font-bold text-white shadow-[0_4px_16px_-4px_rgba(0,80,245,0.45)]">
              {avatarData ? <img src={avatarData} alt="Profile" className="h-full w-full object-cover" /> : initials}
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap gap-2">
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
                  disabled={loading || saving || !avatarData}
                  onClick={removeAvatarPhoto}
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
                onChange={handleAvatar}
              />
              <span className="text-xs text-slate-400">JPG, PNG or WEBP.</span>
            </div>
          </div>

          <label className="mb-3.5 block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-900">Full name</span>
            <input
              value={fullName}
              disabled={loading || saving}
              onChange={(event) => {
                setFullName(event.target.value);
                setProfileSaved(false);
              }}
              className="w-full rounded-[10px] border-[1.5px] border-slate-200 bg-white px-[13px] py-2.5 text-sm text-slate-900 transition focus:border-[#0050F5] focus:outline-none focus:ring-4 focus:ring-blue-50 disabled:bg-slate-50"
            />
          </label>

          <label className="mb-3.5 block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-900">Email</span>
            <input
              value={email}
              readOnly
              disabled
              className="w-full cursor-not-allowed rounded-[10px] border-[1.5px] border-slate-200 bg-slate-50 px-[13px] py-2.5 text-sm text-slate-500"
            />
            <span className="mt-1.5 block text-xs text-slate-400">
              Email changes require verification.{" "}
              <button type="button" onClick={() => openUserProfile()} className="font-semibold text-sky-700">
                Manage email and account
              </button>
            </span>
          </label>

          <div className="mt-auto flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              disabled={loading || saving || !fullName.trim()}
              onClick={() => void saveProfile()}
              className="inline-flex items-center gap-2 rounded-[10px] bg-[#0050F5] px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save changes
            </button>
            {profileSaved && (
              <span role="status" className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600">
                <CheckCircle className="h-4 w-4" />
                Saved.
              </span>
            )}
          </div>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 lg:col-span-3">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Security</h2>
            <p className="mt-0.5 text-sm text-slate-500">Manage your sign-in security and verifier account.</p>
          </div>

          <div className="mb-3 flex items-center justify-between gap-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white">
                <ShieldCheck className="h-4 w-4 text-slate-600" />
              </div>
              <div>
                <p className="text-[13.5px] font-semibold text-slate-900">Password and two-factor authentication</p>
                <span className="text-xs text-slate-500">Manage secure sign-in settings through your account provider.</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openUserProfile()}
              className="shrink-0 text-[13px] font-semibold text-sky-700"
            >
              Manage
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-slate-500">
                <SettingsIcon className="h-4 w-4" />
                <p className="text-xs font-semibold uppercase tracking-wide">Account role</p>
              </div>
              <p className="mt-2 font-semibold text-slate-900">Verifier</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-slate-500">
                <ShieldCheck className="h-4 w-4" />
                <p className="text-xs font-semibold uppercase tracking-wide">Sign-in provider</p>
              </div>
              <p className="mt-2 font-semibold text-slate-900">Secure account</p>
            </div>
          </div>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Notifications</h2>
              <p className="mt-0.5 text-sm text-slate-500">Choose which updates appear in this dashboard.</p>
            </div>
            {preferencesSaved && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <CheckCircle className="h-3.5 w-3.5" />
                Saved
              </span>
            )}
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <PreferenceToggle
              title="Verification alerts"
              description="Show updates about certificates you verify."
              checked={preferences.verificationAlerts}
              onChange={() => updatePreference("verificationAlerts")}
            />
            <PreferenceToggle
              title="Product updates"
              description="Receive occasional updates about CertifyVault."
              checked={preferences.emailUpdates}
              onChange={() => updatePreference("emailUpdates")}
            />
          </div>
          <div className="mt-4 flex items-start gap-2 rounded-xl bg-blue-50 p-3 text-xs leading-relaxed text-blue-800">
            <Bell className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              These controls update local dashboard preferences only; they do not change your account or contact the server.
            </span>
          </div>
          <p className="mt-3 flex items-center gap-2 text-xs text-slate-400">
            <Mail className="h-3.5 w-3.5" />
            Account email: {email || "Loading…"}
          </p>
        </section>
      </div>
    </div>
  );
}
