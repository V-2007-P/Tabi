"use client";

import { useMemo, useState } from "react";
import { Eye, Mail, X } from "lucide-react";
import {
  formatAdminMoney,
  paginateRecords,
  type AdminCurrency,
  type AdminItineraryRecord,
  type AdminUserRecord,
} from "@/lib/adminStore";

interface AdminItinerariesSectionProps {
  itineraries: AdminItineraryRecord[];
  users: AdminUserRecord[];
  displayCurrency: AdminCurrency;
  globalQuery: string;
  pageSize: number;
  onInspectUser: (user: AdminUserRecord) => void;
  onArchiveItinerary?: (itinerary: AdminItineraryRecord, archived: boolean) => void;
}

export function AdminItinerariesSection({
  itineraries,
  users,
  displayCurrency,
  globalQuery,
  pageSize,
  onInspectUser,
  onArchiveItinerary,
}: AdminItinerariesSectionProps) {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [previewItem, setPreviewItem] = useState<AdminItineraryRecord | null>(null);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    return itineraries.filter((it) => {
      if (statusFilter !== "all" && it.status !== statusFilter) return false;
      if (!q) return true;
      return (
        it.id.toLowerCase().includes(q) ||
        it.destination.toLowerCase().includes(q) ||
        it.stayTitle.toLowerCase().includes(q) ||
        it.userName.toLowerCase().includes(q)
      );
    });
  }, [itineraries, statusFilter, globalQuery]);

  const { slice, totalPages, safePage } = paginateRecords(filtered, page, pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7E5E4] bg-white p-4">
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter itineraries by status"
          className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1C1917]"
        >
          <option value="all">All Itinerary Statuses</option>
          <option value="Saved">Saved</option>
          <option value="Approved">Approved</option>
          <option value="Draft">Draft</option>
        </select>

        <span className="text-xs text-[#78716C]">
          Showing <strong className="text-[#1C1917]">{filtered.length}</strong> itineraries
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">Itinerary ID</th>
                <th className="px-4 py-3">User Details</th>
                <th className="px-4 py-3">Destination</th>
                <th className="px-4 py-3">Travel Dates</th>
                <th className="px-4 py-3">Travellers</th>
                <th className="px-4 py-3">Total Budget</th>
                <th className="px-4 py-3">Currency</th>
                <th className="px-4 py-3">Estimated Cost</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Dossier Email</th>
                <th className="px-4 py-3 text-right">Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {slice.map((it) => {
                const matchedUser = users.find(
                  (u) => u.id === it.userId || u.email.toLowerCase() === it.userEmail.toLowerCase()
                );
                return (
                  <tr key={it.id} className="transition-colors hover:bg-[#FAF8F5]">
                    <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px] text-[#78716C]">
                      {it.id.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => matchedUser && onInspectUser(matchedUser)}
                        className={`text-left ${
                          matchedUser ? "cursor-pointer hover:text-[#E84C3D]" : ""
                        }`}
                      >
                        <p className="font-semibold text-[#1C1917]">{it.userName}</p>
                        <p className="text-[11px] text-[#78716C]">{it.userEmail}</p>
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#1C1917]">{it.stayTitle}</p>
                      <p className="text-[11px] text-[#78716C]">{it.destination}</p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#44403C]">
                      {it.checkIn} → {it.checkOut}
                    </td>
                    <td className="px-4 py-3">{it.travellers}</td>
                    <td className="px-4 py-3 font-medium">
                      {formatAdminMoney(it.totalBudget, it.currency, displayCurrency)}
                    </td>
                    <td className="px-4 py-3 font-[family-name:var(--font-mono)]">{it.currency}</td>
                    <td className="px-4 py-3 font-semibold text-[#1C1917]">
                      {formatAdminMoney(it.estimatedCost, it.currency, displayCurrency)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            it.status === "Saved" || it.status === "Approved"
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                              : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                          }`}
                        >
                          {it.status}
                        </span>
                        {it.archivedAt && (
                          <span className="inline-flex rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-700 ring-1 ring-stone-200">
                            Archived
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                          it.dossierEmailStatus === "Sent"
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            : it.dossierEmailStatus === "Pending"
                            ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                            : "bg-stone-100 text-stone-600 ring-1 ring-stone-200"
                        }`}
                      >
                        <Mail className="h-2.5 w-2.5" />
                        {it.dossierEmailStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {onArchiveItinerary && it.origin === "live" && (
                          <button
                            type="button"
                            onClick={() => onArchiveItinerary(it, !it.archivedAt)}
                            className="rounded-full border border-[#E7E5E4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917] cursor-pointer"
                          >
                            {it.archivedAt ? "Restore" : "Archive"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPreviewItem(it)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#E7E5E4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] hover:border-[#E84C3D] hover:text-[#E84C3D] cursor-pointer"
                        >
                          <Eye className="h-3 w-3" /> View
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-[#E7E5E4] bg-[#FAF8F5] px-4 py-2.5 text-xs text-[#57534E]">
          <span>
            Page {safePage} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-[#E7E5E4] bg-white px-2.5 py-1 disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-[#E7E5E4] bg-white px-2.5 py-1 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {previewItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E7E5E4] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-[family-name:var(--font-serif)] text-lg font-bold text-[#1C1917]">
                  {previewItem.stayTitle}
                </h3>
                <p className="text-xs text-[#78716C]">
                  {previewItem.destination} · {previewItem.daysCount} Days ·{" "}
                  {formatAdminMoney(previewItem.estimatedCost, previewItem.currency, displayCurrency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="rounded-full p-1 text-[#57534E] hover:bg-[#FAF8F5] cursor-pointer"
                aria-label="Close itinerary preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2.5">
              {previewItem.days.map((d) => (
                <div key={d.day} className="rounded-xl bg-[#FAF8F5] p-3 text-xs">
                  <p className="font-bold text-[#1C1917]">
                    Day {d.day}: {d.title}
                  </p>
                  {d.morning && <p className="mt-1 text-[#57534E]">Morning: {d.morning}</p>}
                  {d.afternoon && <p className="mt-0.5 text-[#57534E]">Afternoon: {d.afternoon}</p>}
                  {d.evening && <p className="mt-0.5 text-[#57534E]">Evening: {d.evening}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
