"use client";

import { useMemo } from "react";
import { Award, Heart } from "lucide-react";
import {
  formatAdminMoney,
  type AdminCurrency,
  type AdminUserRecord,
  type AdminWishlistRecord,
} from "@/lib/adminStore";

interface AdminWishlistSectionProps {
  wishlists: AdminWishlistRecord[];
  users: AdminUserRecord[];
  displayCurrency: AdminCurrency;
  globalQuery: string;
  onInspectUser: (user: AdminUserRecord) => void;
}

export function AdminWishlistSection({
  wishlists,
  users,
  displayCurrency,
  globalQuery,
  onInspectUser,
}: AdminWishlistSectionProps) {
  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return wishlists;
    return wishlists.filter(
      (w) =>
        w.stayTitle.toLowerCase().includes(q) ||
        w.location.toLowerCase().includes(q) ||
        w.userName.toLowerCase().includes(q) ||
        w.userEmail.toLowerCase().includes(q)
    );
  }, [wishlists, globalQuery]);

  const leaderboard = useMemo(() => {
    const counts = new Map<string, { title: string; location: string; count: number }>();
    for (const w of wishlists) {
      const cur = counts.get(w.staySlug) || { title: w.stayTitle, location: w.location, count: 0 };
      cur.count += 1;
      counts.set(w.staySlug, cur);
    }
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  }, [wishlists]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
              Total Saved Properties
            </span>
            <Heart className="h-4 w-4 text-[#E84C3D]" />
          </div>
          <p className="mt-3 font-[family-name:var(--font-serif)] text-3xl font-bold text-[#1C1917]">
            {wishlists.length}
          </p>
          <p className="mt-1 text-xs text-[#78716C]">Across PostgreSQL & localStorage</p>
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5 md:col-span-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#78716C]">
              Most Wishlisted Properties Leaderboard
            </span>
            <Award className="h-4 w-4 text-[#E84C3D]" />
          </div>
          {leaderboard.length === 0 ? (
            <p className="mt-3 text-xs text-[#78716C]">No wishlisted properties recorded yet.</p>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {leaderboard.map((item, idx) => (
                <div
                  key={item.title}
                  className="flex items-center justify-between rounded-xl bg-[#FAF8F5] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#1C1917]">
                      #{idx + 1} {item.title}
                    </p>
                    <p className="truncate text-[11px] text-[#78716C]">{item.location}</p>
                  </div>
                  <span className="ml-2 rounded-full bg-white px-2.5 py-0.5 font-bold text-[#E84C3D] ring-1 ring-[#E7E5E4]">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">User Details</th>
                <th className="px-4 py-3">Property Name</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Property Price / Night</th>
                <th className="px-4 py-3">Date Added</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-[#78716C]">
                    No wishlist records match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((w) => {
                  const matchedUser = users.find(
                    (u) => u.id === w.userId || u.email.toLowerCase() === w.userEmail.toLowerCase()
                  );
                  return (
                    <tr key={w.id} className="transition-colors hover:bg-[#FAF8F5]">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => matchedUser && onInspectUser(matchedUser)}
                          className={`text-left ${
                            matchedUser ? "cursor-pointer hover:text-[#E84C3D]" : ""
                          }`}
                        >
                          <p className="font-semibold text-[#1C1917]">{w.userName}</p>
                          <p className="text-[11px] text-[#78716C]">{w.userEmail}</p>
                        </button>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1C1917]">{w.stayTitle}</td>
                      <td className="px-4 py-3 text-[#57534E]">{w.location}</td>
                      <td className="px-4 py-3 font-semibold text-[#1C1917]">
                        {formatAdminMoney(w.pricePerNight, w.currency, displayCurrency)}
                      </td>
                      <td className="px-4 py-3 text-[#57534E]">
                        {new Date(w.addedAt).toLocaleDateString()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
