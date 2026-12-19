"use client";

import { useMemo, useState } from "react";
import { Mail, RefreshCw } from "lucide-react";
import type { AdminEmailLogRecord } from "@/lib/adminStore";

interface AdminEmailMonitoringSectionProps {
  emailLogs: AdminEmailLogRecord[];
  globalQuery: string;
  onRetryEmail?: (email: AdminEmailLogRecord) => void;
}

export function AdminEmailMonitoringSection({
  emailLogs,
  globalQuery,
  onRetryEmail,
}: AdminEmailMonitoringSectionProps) {
  const [typeFilter, setTypeFilter] = useState<string>("all");

  const stats = useMemo(() => {
    const sent = emailLogs.filter((e) => e.status === "Delivered").length;
    const verification = emailLogs.filter((e) => e.emailType === "email_verification").length;
    const reset = emailLogs.filter((e) => e.emailType === "password_reset").length;
    const booking = emailLogs.filter((e) => e.emailType === "booking_confirmation").length;
    const dossier = emailLogs.filter((e) => e.emailType === "travel_dossier").length;
    const pending = emailLogs.filter((e) => e.status === "Pending").length;
    const failed = emailLogs.filter((e) => e.status === "Failed").length;
    return { sent, verification, reset, booking, dossier, pending, failed };
  }, [emailLogs]);

  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    return emailLogs.filter((e) => {
      if (typeFilter !== "all" && e.emailType !== typeFilter) return false;
      if (!q) return true;
      return (
        e.recipientEmail.toLowerCase().includes(q) ||
        e.recipientName.toLowerCase().includes(q) ||
        e.subject.toLowerCase().includes(q)
      );
    });
  }, [emailLogs, typeFilter, globalQuery]);

  const cards = [
    { label: "Total Emails Sent", value: stats.sent, tone: "text-emerald-700" },
    { label: "Verification Emails", value: stats.verification, tone: "text-[#1C1917]" },
    { label: "Password Reset", value: stats.reset, tone: "text-[#1C1917]" },
    { label: "Booking Confirmation", value: stats.booking, tone: "text-[#1C1917]" },
    { label: "Travel Dossier", value: stats.dossier, tone: "text-[#1C1917]" },
    { label: "Pending Emails", value: stats.pending, tone: "text-amber-700" },
    { label: "Failed Emails", value: stats.failed, tone: "text-rose-700" },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {cards.map((c) => (
          <div key={c.label} className="rounded-2xl border border-[#E7E5E4] bg-white p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              {c.label}
            </p>
            <p className={`mt-2 font-[family-name:var(--font-serif)] text-2xl font-bold ${c.tone}`}>
              {c.value}
            </p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7E5E4] bg-white p-4">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter emails by type"
          className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1C1917]"
        >
          <option value="all">All Email Types</option>
          <option value="email_verification">Email Verification</option>
          <option value="password_reset">Password Reset</option>
          <option value="booking_confirmation">Booking Confirmation</option>
          <option value="travel_dossier">Travel Dossier</option>
        </select>

        <span className="inline-flex items-center gap-1.5 text-xs text-[#78716C]">
          <Mail className="h-3.5 w-3.5 text-[#E84C3D]" />
          {filtered.length} delivery events
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">Recipient</th>
                <th className="px-4 py-3">Email Type</th>
                <th className="px-4 py-3">Subject / Template</th>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Delivery Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {filtered.map((e) => (
                <tr key={e.id} className="hover:bg-[#FAF8F5]">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#1C1917]">{e.recipientName}</p>
                    <p className="text-[11px] text-[#78716C]">{e.recipientEmail}</p>
                  </td>
                  <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px] text-[#44403C]">
                    {e.emailType}
                  </td>
                  <td className="px-4 py-3 text-[#1C1917]">{e.subject}</td>
                  <td className="px-4 py-3 text-[#57534E]">
                    {new Date(e.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-medium text-[#44403C]">{e.provider}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        e.status === "Delivered"
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                          : e.status === "Pending"
                          ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                          : "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                      }`}
                    >
                      {e.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {onRetryEmail && e.status === "Failed" && e.origin === "live" ? (
                      <button
                        type="button"
                        onClick={() => onRetryEmail(e)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#E84C3D] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#E84C3D] hover:bg-[#E84C3D] hover:text-white cursor-pointer"
                      >
                        <RefreshCw className="h-3 w-3" /> Retry
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#78716C]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
