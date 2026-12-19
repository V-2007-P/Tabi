"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, LogOut, Search, Trash2 } from "lucide-react";
import { useAuth, type AuthUser } from "@/context/AuthContext";
import {
  COUNTRIES,
  SUPPORTED_CURRENCIES,
  getCountryByName,
} from "@/data/countries";
import {
  DEFAULT_USER_PREFERENCES,
  type UserPreferences,
} from "@/lib/dashboardStore";
import {
  AuthApiError,
  fetchPreferencesApi,
  forgotPasswordApi,
  updatePreferencesApi,
  type BackendPreferencesOut,
} from "@/lib/tabiApi";

function mapBackendPrefsToUi(p: BackendPreferencesOut): UserPreferences {
  return {
    bookingConfirmations: p.booking_confirmations,
    aiItineraryDigests: p.ai_itinerary_digests,
    editorialDispatches: p.editorial_dispatches,
    profileVisibility: p.profile_visibility,
    personalizedAi: p.personalized_ai,
  };
}

const PREF_KEY_TO_API: Record<keyof UserPreferences, keyof BackendPreferencesOut> = {
  bookingConfirmations: "booking_confirmations",
  aiItineraryDigests: "ai_itinerary_digests",
  editorialDispatches: "editorial_dispatches",
  profileVisibility: "profile_visibility",
  personalizedAi: "personalized_ai",
};

export function SettingsSection({ user }: { user: AuthUser }) {
  const { updateProfile, deleteAccount, logout } = useAuth();

  // Region & Currency
  const [countrySearch, setCountrySearch] = useState("");
  const [countryName, setCountryName] = useState(user.country);
  const [currencyCode, setCurrencyCode] = useState(user.currencyCode);
  const [regionSaving, setRegionSaving] = useState(false);
  const [regionMsg, setRegionMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Password Reset
  const [resetSending, setResetSending] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Email & Privacy Preferences
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Account Deletion Confirmation
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchPreferencesApi()
      .then((res) => {
        if (!active) return;
        setPrefs(mapBackendPrefsToUi(res));
      })
      .catch((err) => {
        if (!active) return;
        setPrefsMsg({
          ok: false,
          text:
            err instanceof AuthApiError
              ? err.detail
              : "Unable to load saved preferences.",
        });
      })
      .finally(() => {
        if (active) setPrefsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.currencyCode.toLowerCase().includes(q)
    );
  }, [countrySearch]);

  const handleSaveRegion = async () => {
    if (regionSaving) return;
    setRegionSaving(true);
    setRegionMsg(null);
    const countryObj = getCountryByName(countryName);
    const res = await updateProfile({
      country: countryObj.name,
      currencyCode,
    });
    setRegionSaving(false);
    if (res.ok) {
      setRegionMsg({ ok: true, text: "Country & currency preferences saved." });
    } else {
      setRegionMsg({ ok: false, text: res.error });
    }
  };

  const handleSendPasswordReset = async () => {
    setPwMsg(null);
    setResetSending(true);
    try {
      const res = await forgotPasswordApi(user.email);
      setPwMsg({ ok: true, text: res.message });
    } catch (err) {
      setPwMsg({
        ok: false,
        text:
          err instanceof AuthApiError
            ? err.detail
            : "Unable to send password reset email right now.",
      });
    } finally {
      setResetSending(false);
    }
  };

  const togglePref = async (key: keyof UserPreferences) => {
    if (prefsLoading || prefsSaving) return;
    const prev = prefs;
    const nextVal = !prev[key];
    setPrefs({ ...prev, [key]: nextVal });
    setPrefsSaving(true);
    setPrefsMsg(null);
    try {
      const apiKey = PREF_KEY_TO_API[key];
      const updated = await updatePreferencesApi({ [apiKey]: nextVal });
      setPrefs(mapBackendPrefsToUi(updated));
    } catch (err) {
      setPrefs(prev);
      setPrefsMsg({
        ok: false,
        text:
          err instanceof AuthApiError
            ? err.detail
            : "Unable to update preference right now.",
      });
    } finally {
      setPrefsSaving(false);
    }
  };

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (deleting) return;
    setDeleteError(null);
    if (deleteConfirmText.trim() !== "DELETE") {
      setDeleteError('Please type "DELETE" to confirm account deletion.');
      return;
    }
    if (!deletePassword) {
      setDeleteError("Please enter your current password to confirm.");
      return;
    }

    setDeleting(true);
    const res = await deleteAccount(deletePassword, deleteConfirmText.trim());
    setDeleting(false);
    if (!res.ok) {
      setDeleteError(res.error);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
          ACCOUNT &amp; PREFERENCES
        </p>
        <h1 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917] sm:text-4xl">
          Account Settings
        </h1>
      </div>

      {/* Country & Currency Preferences */}
      <div className="rounded-3xl border border-[#E7E5E4] bg-white p-6">
        <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
          Country &amp; Currency Preferences
        </h2>
        <p className="mt-1 text-xs text-[#6B7280]">
          Selecting a country auto-updates your preferred currency; you can override it anytime.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
              Search &amp; Select Country
            </label>
            <div className="relative mt-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                placeholder="Filter countries..."
                className="h-9 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] pl-8 pr-3 text-xs text-[#1C1917]"
              />
            </div>
            <select
              aria-label="Country"
              value={countryName}
              onChange={(e) => {
                const next = getCountryByName(e.target.value);
                setCountryName(next.name);
                setCurrencyCode(next.currencyCode);
              }}
              className="mt-2 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917] cursor-pointer"
            >
              {filteredCountries.map((c) => (
                <option key={c.code} value={c.name}>
                  {c.flag} {c.name} ({c.currencyCode})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
              Preferred Currency
            </label>
            <select
              aria-label="Preferred Currency"
              value={currencyCode}
              onChange={(e) => setCurrencyCode(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917] cursor-pointer"
            >
              {SUPPORTED_CURRENCIES.map((curr) => (
                <option key={curr.code} value={curr.code}>
                  {curr.code} ({curr.symbol}) — {curr.name}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs text-[#6B7280]">
              Active display:{" "}
              <strong className="text-[#E84C3D]">
                {user.countryFlag} {user.country} · {user.currencyCode} ({user.currencySymbol})
              </strong>
            </p>
          </div>
        </div>

        {regionMsg && (
          <p
            role="status"
            className={`mt-3 flex items-center gap-1.5 text-xs font-medium ${
              regionMsg.ok ? "text-[#059669]" : "text-[#DC2626]"
            }`}
          >
            {regionMsg.ok && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
            {regionMsg.text}
          </p>
        )}

        <button
          type="button"
          disabled={regionSaving}
          onClick={() => void handleSaveRegion()}
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-[#E84C3D] px-5 text-xs font-bold text-white hover:bg-[#D63D2E] disabled:opacity-60 cursor-pointer"
        >
          {regionSaving ? "Saving..." : "Save Region & Currency"}
        </button>
      </div>

      {/* Change Password via Verified Reset Flow */}
      <div className="rounded-3xl border border-[#E7E5E4] bg-white p-6">
        <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
          Change Password
        </h2>
        <p className="mt-1 text-xs text-[#6B7280]">
          For your security, password changes use a single-use reset link sent to{" "}
          <strong className="text-[#1C1917]">{user.email}</strong> and sign out all active sessions.
        </p>
        {pwMsg && (
          <p
            role="status"
            className={`mt-3 flex items-center gap-1.5 text-xs font-medium ${
              pwMsg.ok ? "text-[#059669]" : "text-[#DC2626]"
            }`}
          >
            {pwMsg.ok && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
            {pwMsg.text}
          </p>
        )}
        <button
          type="button"
          disabled={resetSending}
          onClick={() => void handleSendPasswordReset()}
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-[#1C1917] px-5 text-xs font-bold text-white hover:bg-[#E84C3D] disabled:opacity-60 cursor-pointer"
        >
          {resetSending ? "Sending Reset Link..." : "Send Password Reset Email"}
        </button>
      </div>

      {/* Email & Privacy Preferences */}
      {prefsMsg && (
        <p role="alert" className="text-xs font-medium text-[#DC2626]">
          {prefsMsg.text}
        </p>
      )}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="rounded-3xl border border-[#E7E5E4] bg-white p-6">
          <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
            Email Preferences
          </h2>
          <div className="mt-4 space-y-3 text-xs">
            {(
              [
                ["bookingConfirmations", "Booking confirmations & receipts"],
                ["aiItineraryDigests", "AI itinerary digests"],
                ["editorialDispatches", "Editorial sanctuary dispatches"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[#4B5563]">{label}</span>
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  disabled={prefsLoading || prefsSaving}
                  onChange={() => void togglePref(key)}
                  className="h-4 w-4 accent-[#E84C3D] cursor-pointer disabled:opacity-50"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="rounded-3xl border border-[#E7E5E4] bg-white p-6">
          <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
            Privacy Settings
          </h2>
          <div className="mt-4 space-y-3 text-xs">
            {(
              [
                ["profileVisibility", "Show profile name on host inquiries"],
                ["personalizedAi", "Personalize AI Concierge recommendations"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-[#4B5563]">{label}</span>
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  disabled={prefsLoading || prefsSaving}
                  onChange={() => void togglePref(key)}
                  className="h-4 w-4 accent-[#E84C3D] cursor-pointer disabled:opacity-50"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Danger Zone & Session */}
      <div className="rounded-3xl border border-[#DC2626]/25 bg-white p-6">
        <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
          Session &amp; Danger Zone
        </h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-4 text-xs font-semibold text-[#1C1917] hover:border-[#1C1917] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Logout
          </button>
          <button
            type="button"
            onClick={() => {
              setShowDeleteConfirm((prev) => !prev);
              setDeleteError(null);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#DC2626]/35 bg-[#FEF2F2] px-4 text-xs font-semibold text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Delete Account
          </button>
        </div>

        {showDeleteConfirm && (
          <form
            onSubmit={(e) => void handleDeleteAccount(e)}
            className="mt-4 rounded-2xl border border-[#DC2626]/30 bg-[#FEF2F2]/60 p-4 space-y-3"
          >
            <div className="flex items-start gap-2 text-xs text-[#991B1B]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Deleting your account signs out all active sessions and disables future sign-ins. Historical booking records are retained for financial &amp; audit integrity.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="delete-confirm-word"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#7F1D1D]"
                >
                  Type &ldquo;DELETE&rdquo; to confirm
                </label>
                <input
                  id="delete-confirm-word"
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="mt-1 h-10 w-full rounded-xl border border-[#FCA5A5] bg-white px-3 text-xs text-[#1C1917]"
                />
              </div>
              <div>
                <label
                  htmlFor="delete-confirm-password"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-[#7F1D1D]"
                >
                  Current Password
                </label>
                <input
                  id="delete-confirm-password"
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Enter password"
                  className="mt-1 h-10 w-full rounded-xl border border-[#FCA5A5] bg-white px-3 text-xs text-[#1C1917]"
                />
              </div>
            </div>
            {deleteError && (
              <p role="alert" className="text-xs font-medium text-[#DC2626]">
                {deleteError}
              </p>
            )}
            <div className="flex gap-2.5">
              <button
                type="submit"
                disabled={
                  deleting ||
                  deleteConfirmText.trim() !== "DELETE" ||
                  !deletePassword
                }
                className="inline-flex h-9 items-center rounded-xl bg-[#DC2626] px-4 text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer"
              >
                {deleting ? "Deleting Account..." : "Confirm Permanent Deletion"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeletePassword("");
                  setDeleteConfirmText("");
                  setDeleteError(null);
                }}
                className="inline-flex h-9 items-center rounded-xl border border-[#E7E5E4] bg-white px-4 text-xs font-semibold text-[#1C1917] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
