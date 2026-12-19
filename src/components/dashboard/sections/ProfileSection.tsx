"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import { CheckCircle2, Edit3 } from "lucide-react";
import { useAuth, type AuthUser } from "@/context/AuthContext";
import {
  COUNTRIES,
  SUPPORTED_CURRENCIES,
  getCountryByName,
} from "@/data/countries";
import { getInitials } from "@/components/dashboard/UserDashboardShell";

const PRESET_AVATARS = [
  "",
  "/images/hero-traveler.png",
  "/images/dest-beach.jpg",
  "/images/dest-mountains.jpg",
];

export function ProfileSection({ user }: { user: AuthUser }) {
  const { updateProfile } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [countryName, setCountryName] = useState(user.country);
  const [currencyCode, setCurrencyCode] = useState(user.currencyCode);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice(null);
    const countryObj = getCountryByName(countryName);
    const res = await updateProfile({
      fullName,
      phone,
      country: countryObj.name,
      countryFlag: countryObj.flag,
      currencyCode,
      avatarUrl,
    });
    setSaving(false);
    if (res.ok) {
      setIsEditing(false);
      setNotice({ ok: true, text: "Profile & currency preferences updated." });
      window.setTimeout(() => setNotice(null), 3500);
    } else {
      setNotice({ ok: false, text: res.error });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
            TRAVELLER IDENTITY
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917] sm:text-4xl">
            My Profile
          </h1>
        </div>
        {!isEditing && (
          <button
            type="button"
            onClick={() => {
              setFullName(user.fullName);
              setPhone(user.phone ?? "");
              setCountryName(user.country);
              setCurrencyCode(user.currencyCode);
              setAvatarUrl(user.avatarUrl ?? "");
              setIsEditing(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#1C1917] px-4 text-xs font-semibold text-white hover:bg-[#E84C3D] cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
            Edit Profile
          </button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            notice.ok
              ? "border-[#10B981]/30 bg-[#10B981]/10 text-[#059669]"
              : "border-[#E5E0D8] bg-[#FAF8F5] text-[#57534E]"
          }`}
        >
          {notice.ok && <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          {notice.text}
        </div>
      )}

      <div className="rounded-3xl border border-[#E7E5E4] bg-white p-6 sm:p-8">
        <div className="flex flex-col items-start gap-5 border-b border-[#E7E5E4] pb-6 sm:flex-row sm:items-center">
          {user.avatarUrl ? (
            <div className="relative h-20 w-20 overflow-hidden rounded-full border-2 border-[#E84C3D]/30">
              <Image
                src={user.avatarUrl}
                alt={user.fullName}
                fill
                sizes="80px"
                className="object-cover"
              />
            </div>
          ) : (
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[#1C1917] font-[family-name:var(--font-display)] text-2xl font-bold text-[#FAF8F5]">
              {getInitials(user.fullName)}
            </span>
          )}
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-[#1C1917]">
              {user.fullName}
            </h2>
            <p className="text-sm text-[#6B7280]">{user.email}</p>
            <p className="mt-1 text-xs font-medium text-[#4B5563]">
              {user.countryFlag} {user.country} · Preferred Currency:{" "}
              <strong className="text-[#E84C3D]">
                {user.currencyCode} ({user.currencySymbol})
              </strong>
            </p>
          </div>
        </div>

        {!isEditing ? (
          <dl className="mt-6 grid grid-cols-1 gap-5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Full Name
              </dt>
              <dd className="mt-1 font-semibold text-[#1C1917]">{user.fullName}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Email Address
              </dt>
              <dd className="mt-1 font-semibold text-[#1C1917]">{user.email}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Phone Number
              </dt>
              <dd className="mt-1 font-semibold text-[#1C1917]">
                {user.phone || "Not provided"}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Country &amp; Currency
              </dt>
              <dd className="mt-1 font-semibold text-[#1C1917]">
                {user.countryFlag} {user.country} · {user.currencyCode} ({user.currencySymbol})
              </dd>
            </div>
          </dl>
        ) : (
          <form onSubmit={handleSave} className="mt-6 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                  Country
                </label>
                <select
                  value={countryName}
                  onChange={(e) => {
                    const next = getCountryByName(e.target.value);
                    setCountryName(next.name);
                    setCurrencyCode(next.currencyCode);
                  }}
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917]"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.name}>
                      {c.flag} {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                  Preferred Currency
                </label>
                <select
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-sm text-[#1C1917]"
                >
                  {SUPPORTED_CURRENCIES.map((curr) => (
                    <option key={curr.code} value={curr.code}>
                      {curr.code} ({curr.symbol}) — {curr.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4B5563]">
                Profile Avatar (Monogram or Preset / URL)
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2.5">
                {PRESET_AVATARS.map((preset, idx) => (
                  <button
                    key={preset || "monogram"}
                    type="button"
                    onClick={() => setAvatarUrl(preset)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      avatarUrl === preset
                        ? "border-[#E84C3D] bg-[#E84C3D]/10 text-[#E84C3D]"
                        : "border-[#E7E5E4] bg-[#FAF8F5] text-[#4B5563]"
                    }`}
                  >
                    {idx === 0 ? "Initials" : `Preset ${idx}`}
                  </button>
                ))}
                <input
                  type="text"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="Or paste image URL or /path..."
                  className="h-9 flex-1 rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 text-xs text-[#1C1917]"
                />
              </div>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-[#E84C3D] px-5 text-xs font-bold text-white hover:bg-[#D63D2E] disabled:opacity-60 cursor-pointer"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-[#E7E5E4] bg-white px-5 text-xs font-semibold text-[#1C1917] cursor-pointer"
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
