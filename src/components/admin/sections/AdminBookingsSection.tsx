"use client";

import { useMemo, useState } from "react";
import { ArrowUpDown } from "lucide-react";
import {
  formatAdminMoney,
  paginateRecords,
  sortRecords,
  type AdminBookingRecord,
  type AdminCurrency,
  type AdminUserRecord,
} from "@/lib/adminStore";

interface AdminBookingsSectionProps {
  bookings: AdminBookingRecord[];
  users: AdminUserRecord[];
  displayCurrency: AdminCurrency;
  globalQuery: string;
  pageSize: number;
  onInspectUser: (user: AdminUserRecord) => void;
  onUpdateBookingStatus?: (
    booking: AdminBookingRecord,
    status: AdminBookingRecord["bookingStatus"]
  ) => void;
}

export function AdminBookingsSection({
  bookings,
  users,
  displayCurrency,
  globalQuery,
  pageSize,
  onInspectUser,
  onUpdateBookingStatus,
}: AdminBookingsSectionProps) {
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"date" | "amount" | "status">("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    const base = bookings.filter((b) => {
      if (statusFilter !== "all" && b.bookingStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        b.id.toLowerCase().includes(q) ||
        b.userName.toLowerCase().includes(q) ||
        b.userEmail.toLowerCase().includes(q) ||
        b.stayTitle.toLowerCase().includes(q) ||
        b.destination.toLowerCase().includes(q)
      );
    });
    return sortRecords(base, sortDir, (b) => {
      if (sortBy === "amount") return b.amount;
      if (sortBy === "status") return b.bookingStatus;
      return b.createdAt;
    });
  }, [bookings, statusFilter, globalQuery, sortBy, sortDir]);

  const { slice, totalPages, safePage } = paginateRecords(filtered, page, pageSize);

  const toggleSort = (col: "date" | "amount" | "status") => {
    if (sortBy === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(col);
      setSortDir("desc");
    }
  };

  const findUser = (b: AdminBookingRecord): AdminUserRecord | undefined =>
    users.find((u) => u.id === b.userId || u.email.toLowerCase() === b.userEmail.toLowerCase());

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7E5E4] bg-white p-4">
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter bookings by status"
          className="rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-medium text-[#1C1917]"
        >
          <option value="all">All Booking Statuses</option>
          <option value="confirmed">Confirmed</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>

        <span className="text-xs text-[#78716C]">
          Showing <strong className="text-[#1C1917]">{filtered.length}</strong> bookings
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E7E5E4] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] text-left text-xs">
            <thead className="border-b border-[#E7E5E4] bg-[#FAF8F5] text-[11px] font-bold uppercase tracking-[0.08em] text-[#78716C]">
              <tr>
                <th className="px-4 py-3">Booking ID</th>
                <th className="px-4 py-3">User Details</th>
                <th className="px-4 py-3">Property Name</th>
                <th className="px-4 py-3">Destination</th>
                <th className="px-4 py-3">Check-in / Check-out</th>
                <th className="px-4 py-3">Guests</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("amount")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#1C1917]"
                  >
                    Amount <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">Currency</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("status")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#1C1917]"
                  >
                    Booking Status <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("date")}
                    className="inline-flex items-center gap-1 cursor-pointer hover:text-[#1C1917]"
                  >
                    Booking Date <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F4]">
              {slice.map((b) => {
                const matchedUser = findUser(b);
                return (
                  <tr key={b.id} className="transition-colors hover:bg-[#FAF8F5]">
                    <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px] text-[#78716C]">
                      {b.id.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => matchedUser && onInspectUser(matchedUser)}
                        className={`text-left ${
                          matchedUser ? "cursor-pointer hover:text-[#E84C3D]" : ""
                        }`}
                      >
                        <p className="font-semibold text-[#1C1917]">{b.userName}</p>
                        <p className="text-[11px] text-[#78716C]">{b.userEmail}</p>
                      </button>
                    </td>
                    <td className="px-4 py-3 font-medium text-[#1C1917]">{b.stayTitle}</td>
                    <td className="px-4 py-3 text-[#57534E]">{b.destination}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#44403C]">
                      {b.checkIn} → {b.checkOut}
                    </td>
                    <td className="px-4 py-3">{b.guests}</td>
                    <td className="px-4 py-3 font-semibold text-[#1C1917]">
                      {formatAdminMoney(b.amount, b.currency, displayCurrency)}
                    </td>
                    <td className="px-4 py-3 font-[family-name:var(--font-mono)]">{b.currency}</td>
                    <td className="px-4 py-3">
                      {onUpdateBookingStatus && b.origin === "live" ? (
                        <select
                          value={b.bookingStatus}
                          onChange={(e) =>
                            onUpdateBookingStatus(
                              b,
                              e.target.value as AdminBookingRecord["bookingStatus"]
                            )
                          }
                          aria-label={`Update status for booking ${b.id}`}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                            b.bookingStatus === "confirmed"
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                              : b.bookingStatus === "completed"
                              ? "bg-stone-100 text-stone-700 ring-1 ring-stone-200"
                              : "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                          }`}
                        >
                          <option value="confirmed">Confirmed</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      ) : (
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                            b.bookingStatus === "confirmed"
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                              : b.bookingStatus === "completed"
                              ? "bg-stone-100 text-stone-700 ring-1 ring-stone-200"
                              : "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                          }`}
                        >
                          {b.bookingStatus}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          b.paymentStatus === "paid"
                            ? "bg-emerald-50 text-emerald-700"
                            : b.paymentStatus === "refunded"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {b.paymentStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#57534E]">
                      {new Date(b.createdAt).toLocaleDateString()}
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
    </div>
  );
}
