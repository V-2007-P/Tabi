"use client";

import { useMemo } from "react";
import { Clock, Compass, Eye, MessageSquare } from "lucide-react";
import type { AdminUserRecord } from "@/lib/adminStore";

interface AdminUserActivitySectionProps {
  users: AdminUserRecord[];
  globalQuery: string;
  onInspectUser: (user: AdminUserRecord) => void;
}

export function AdminUserActivitySection({
  users,
  globalQuery,
  onInspectUser,
}: AdminUserActivitySectionProps) {
  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.savedDestinations.some((d) => d.toLowerCase().includes(q)) ||
        u.recentlyViewed.some((p) => p.toLowerCase().includes(q))
    );
  }, [users, globalQuery]);

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Account Created</th>
                <th className="px-4 py-3">Last Login Time</th>
                <th className="px-4 py-3">Last Active Time</th>
                <th className="px-4 py-3">AI Chat Usage</th>
                <th className="px-4 py-3">Conversations Preview</th>
                <th className="px-4 py-3">Recently Viewed Properties</th>
                <th className="px-4 py-3">Saved Destinations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {filtered.map((u) => (
                <tr
                  key={u.id}
                  onClick={() => onInspectUser(u)}
                  className="cursor-pointer transition-colors hover:bg-[#FAF8F5]"
                >
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#1C1917]">{u.fullName}</p>
                    <p className="text-[11px] text-[#78716C]">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 text-[#57534E]">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-[#57534E]">
                    {new Date(u.lastLoginAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-[#57534E]">
                    {new Date(u.lastActiveAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2.5 py-0.5 font-semibold text-[#1C1917] ring-1 ring-[#E7E5E4]">
                      <MessageSquare className="h-3 w-3 text-[#E84C3D]" />
                      {u.aiChatCount}
                    </span>
                  </td>
                  <td className="px-4 py-3 max-w-[200px] truncate text-[#44403C]">
                    {u.conversations[0]?.summary || "No active threads"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(u.recentlyViewed.length ? u.recentlyViewed : ["Catalog Browsing"]).map((p) => (
                        <span
                          key={p}
                          className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] text-[#44403C] ring-1 ring-[#E7E5E4]"
                        >
                          <Eye className="h-2.5 w-2.5 text-[#E84C3D]" />
                          {p}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(u.savedDestinations.length ? u.savedDestinations : ["—"]).map((d) => (
                        <span
                          key={d}
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700"
                        >
                          <Compass className="h-2.5 w-2.5" />
                          {d}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Timeline */}
      <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
        <h3 className="font-[family-name:var(--font-serif)] text-base font-bold text-[#1C1917]">
          Login & Session Audit Timeline
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered
            .flatMap((u) =>
              u.loginHistory.map((h, idx) => ({
                id: `${u.id}-${idx}`,
                user: u,
                ...h,
              }))
            )
            .slice(0, 6)
            .map((entry) => (
              <div
                key={entry.id}
                onClick={() => onInspectUser(entry.user)}
                className="flex items-center justify-between rounded-xl border border-[#F5F5F4] bg-[#FAF8F5] px-4 py-2.5 text-xs cursor-pointer hover:border-[#E84C3D]/40"
              >
                <div className="flex items-center gap-2.5">
                  <Clock className="h-3.5 w-3.5 text-[#E84C3D]" />
                  <div>
                    <p className="font-semibold text-[#1C1917]">{entry.user.fullName}</p>
                    <p className="text-[11px] text-[#78716C]">
                      {entry.device} · {entry.location}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] text-[#57534E]">
                  {new Date(entry.timestamp).toLocaleDateString()}
                </span>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
