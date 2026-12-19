"use client";

import { useState } from "react";
import { Check, LogOut } from "lucide-react";
import type { AdminCurrency, AdminIdentityInfo } from "@/lib/adminStore";

export type AdminThemeMode = "alabaster" | "warm-sand";

interface AdminSettingsSectionProps {
  adminName: string;
  adminEmail: string;
  adminIdentity?: AdminIdentityInfo;
  defaultCurrency: AdminCurrency;
  pageSize: number;
  autoRefreshSeconds: number;
  themeMode: AdminThemeMode;
  sessionStartedAt: string;
  onSaveSettings: (next: {
    adminName: string;
    adminEmail: string;
    defaultCurrency: AdminCurrency;
    pageSize: number;
    autoRefreshSeconds: number;
    themeMode: AdminThemeMode;
  }) => void;
  onAdminSignOut: () => void;
}

export function AdminSettingsSection({
  adminName,
  adminEmail,
  adminIdentity,
  defaultCurrency,
  pageSize,
  autoRefreshSeconds,
  themeMode,
  sessionStartedAt,
  onSaveSettings,
  onAdminSignOut,
}: AdminSettingsSectionProps) {
  const [name, setName] = useState(adminName);
  const [email] = useState(adminEmail);
  const [currency, setCurrency] = useState<AdminCurrency>(defaultCurrency);
  const [rows, setRows] = useState(pageSize);
  const [refreshSec, setRefreshSec] = useState(autoRefreshSeconds);
  const [theme, setTheme] = useState<AdminThemeMode>(themeMode);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      adminName: name.trim() || "Tabi Curator",
      adminEmail: email.trim() || "ops@tabi.travel",
      defaultCurrency: currency,
      pageSize: rows,
      autoRefreshSeconds: refreshSec,
      themeMode: theme,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="space-y-4 rounded-2xl border border-[#E7E5E4] bg-white p-6">
        <h3 className="font-[family-name:var(--font-serif)] text-lg font-bold text-[#1C1917]">
          Admin Profile
        </h3>
        <div>
          <label className="block text-xs font-semibold text-[#57534E]">Admin Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#57534E]">
            Admin Email (Server-Enforced Allowlist)
          </label>
          <input
            type="email"
            value={adminIdentity?.email || email}
            readOnly
            className="mt-1.5 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-sm text-[#57534E]"
          />
        </div>

        <div className="pt-2">
          <h4 className="font-[family-name:var(--font-serif)] text-base font-bold text-[#1C1917]">
            Identity, Permissions & Session
          </h4>
          <div className="mt-2 space-y-1.5 rounded-xl bg-[#FAF8F5] p-3 text-xs text-[#57534E]">
            <p>
              Admin ID:{" "}
              <strong className="font-[family-name:var(--font-mono)] text-[11px] text-[#1C1917]">
                {adminIdentity?.id || "—"}
              </strong>
            </p>
            <p>
              Authorization Source:{" "}
              <strong className="text-[#1C1917]">
                Backend ADMIN_EMAILS Allowlist ({adminIdentity?.allowlistCount ?? 0} configured ·{" "}
                {adminIdentity?.activeAdminCount ?? 0} active)
              </strong>
            </p>
            <p>
              Last-Admin Protection:{" "}
              <strong className="text-emerald-700">
                Enabled (cannot suspend/delete self or last active admin)
              </strong>
            </p>
            <p>
              Session Started:{" "}
              <strong className="text-[#1C1917]">
                {new Date(sessionStartedAt).toLocaleString()}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onAdminSignOut}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-4 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out of Admin Console
          </button>
        </div>
      </div>

      <div className="space-y-4 rounded-2xl border border-[#E7E5E4] bg-white p-6">
        <h3 className="font-[family-name:var(--font-serif)] text-lg font-bold text-[#1C1917]">
          Dashboard & Theme Preferences
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[#57534E]">Default Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as AdminCurrency)}
              className="mt-1.5 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]"
            >
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#57534E]">Rows Per Page</label>
            <select
              value={rows}
              onChange={(e) => setRows(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]"
            >
              <option value={10}>10 rows</option>
              <option value={25}>25 rows</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#57534E]">
              Auto-Refresh Interval
            </label>
            <select
              value={refreshSec}
              onChange={(e) => setRefreshSec(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]"
            >
              <option value={0}>Manual only</option>
              <option value={30}>Every 30s</option>
              <option value={60}>Every 60s</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#57534E]">Editorial Theme</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as AdminThemeMode)}
              className="mt-1.5 w-full rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]"
            >
              <option value="alabaster">Editorial Alabaster</option>
              <option value="warm-sand">Warm Sand High-Contrast</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3 pt-4">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1917] px-5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#E84C3D] transition-colors cursor-pointer"
          >
            Save Preferences
          </button>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <Check className="h-3.5 w-3.5" /> Saved
            </span>
          )}
        </div>
      </div>
    </form>
  );
}
