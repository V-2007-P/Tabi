"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  Calendar,
  MapPin,
  Users,
  X,
} from "lucide-react";
import type { AuthUser } from "@/context/AuthContext";
import {
  formatMoney,
  formatPriceDisplay,
  type DashboardBooking,
  type DashboardBookingStatus,
} from "@/lib/dashboardStore";

type BookingFilter = "All" | "Upcoming" | "Completed" | "Cancelled";

interface BookingsSectionProps {
  user: AuthUser;
  bookings: DashboardBooking[];
  onCancelBooking: (bookingId: string) => Promise<void> | void;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  cancellingId?: string | null;
}

const STATUS_BADGES: Record<
  DashboardBookingStatus,
  { label: string; className: string }
> = {
  confirmed: {
    label: "Confirmed",
    className: "bg-[#10B981]/12 text-[#059669]",
  },
  completed: {
    label: "Completed",
    className: "bg-[#1C1917]/8 text-[#1C1917]",
  },
  cancelled: {
    label: "Cancelled",
    className: "bg-[#DC2626]/10 text-[#DC2626]",
  },
};

export function BookingsSection({
  user,
  bookings,
  onCancelBooking,
  isLoading = false,
  error = null,
  onRetry,
  cancellingId = null,
}: BookingsSectionProps) {
  const [filter, setFilter] = useState<BookingFilter>("All");
  const [selectedBooking, setSelectedBooking] =
    useState<DashboardBooking | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const counts = {
    All: bookings.length,
    Upcoming: bookings.filter((b) => b.status === "confirmed").length,
    Completed: bookings.filter((b) => b.status === "completed").length,
    Cancelled: bookings.filter((b) => b.status === "cancelled").length,
  };

  const filtered = bookings.filter((b) => {
    if (filter === "Upcoming") return b.status === "confirmed";
    if (filter === "Completed") return b.status === "completed";
    if (filter === "Cancelled") return b.status === "cancelled";
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
            RESERVATIONS
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-condensed)] text-3xl text-[#1C1917] sm:text-4xl">
            My Bookings
          </h1>
        </div>
        <p className="text-xs text-[#6B7280]">
          Showing amounts in{" "}
          <strong className="text-[#1C1917]">
            {user.currencyCode} ({user.currencySymbol})
          </strong>
          . Sample bookings are labelled for preview.
        </p>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(["All", "Upcoming", "Completed", "Cancelled"] as BookingFilter[]).map(
          (tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                filter === tab
                  ? "border-[#1C1917] bg-[#1C1917] text-white"
                  : "border-[#E7E5E4] bg-white text-[#4B5563] hover:border-[#1C1917]"
              }`}
            >
              <span>{tab}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  filter === tab ? "bg-white/20 text-white" : "bg-[#FAF8F5] text-[#6B7280]"
                }`}
              >
                {counts[tab]}
              </span>
            </button>
          )
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DC2626]/30 bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]"
        >
          <span>{error}</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-lg border border-[#DC2626]/30 bg-white px-3 py-1 font-semibold text-[#991B1B] hover:bg-[#FEE2E2] cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Booking Cards */}
      {isLoading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-36 animate-pulse rounded-3xl border border-[#E7E5E4] bg-white p-5"
            />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#E7E5E4] bg-white p-10 text-center text-sm text-[#6B7280]">
          No bookings yet. Explore Tabi sanctuaries to reserve your next stay.
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#E7E5E4] bg-white p-10 text-center text-sm text-[#6B7280]">
          No bookings in &ldquo;{filter}&rdquo;.
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((booking) => {
            const badge = STATUS_BADGES[booking.status];
            return (
              <div
                key={booking.id}
                className="flex flex-col gap-4 rounded-3xl border border-[#E7E5E4] bg-white p-5 shadow-2xs sm:flex-row"
              >
                <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-2xl bg-[#EDE6DC] sm:w-48">
                  <Image
                    src={booking.heroImage}
                    alt={booking.stayTitle}
                    fill
                    sizes="200px"
                    className="object-cover"
                  />
                </div>

                <div className="flex flex-1 flex-col justify-between">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-[#6B7280]">
                          #{booking.id}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {booking.isDemo && (
                          <span className="rounded-full bg-[#FAF8F5] px-2.5 py-0.5 text-[10px] font-semibold text-[#6B7280] ring-1 ring-[#E7E5E4]">
                            Sample Booking
                          </span>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="font-[family-name:var(--font-display)] text-base font-bold text-[#1C1917]">
                          {
                            formatPriceDisplay(
                              booking.totalPriceInfo,
                              booking.totalUsd,
                              booking.currency || "USD",
                              booking.priceSource || "demo"
                            ).primary
                          }
                        </p>
                        {(() => {
                          const sec = formatPriceDisplay(
                            booking.totalPriceInfo,
                            booking.totalUsd,
                            booking.currency || "USD",
                            booking.priceSource || "demo"
                          ).secondary;
                          return sec ? (
                            <p className="text-[10px] text-[#6B7280]">{sec}</p>
                          ) : null;
                        })()}
                      </div>
                    </div>

                    <h2 className="mt-1.5 font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
                      {booking.stayTitle}
                    </h2>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-[#6B7280]">
                      <MapPin className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                      {booking.location}
                    </p>

                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#4B5563]">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                        {booking.checkIn} → {booking.checkOut} ({booking.nights} nights)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                        {booking.guests} guests
                      </span>
                      <span>{booking.roomSummary}</span>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[#E7E5E4] pt-3">
                    <button
                      type="button"
                      onClick={() => setSelectedBooking(booking)}
                      className="inline-flex h-9 items-center justify-center rounded-xl bg-[#1C1917] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#E84C3D] cursor-pointer"
                    >
                      View Booking Details
                    </button>
                    <Link
                      href={`/stays/${booking.staySlug}`}
                      className="inline-flex h-9 items-center justify-center rounded-xl border border-[#E7E5E4] bg-[#FAF8F5] px-4 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#1C1917]"
                    >
                      Open Stay
                    </Link>
                    {booking.status === "confirmed" && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(booking.id)}
                        className="inline-flex h-9 items-center justify-center rounded-xl border border-[#DC2626]/30 bg-white px-4 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#DC2626]/8 cursor-pointer"
                      >
                        Cancel Booking
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Booking Receipt Details Modal */}
      {selectedBooking && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Booking details receipt"
          onClick={() => setSelectedBooking(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
              <div>
                <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-[#E84C3D]">
                  BOOKING RECEIPT #{selectedBooking.id}
                </p>
                <h3 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
                  {selectedBooking.stayTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#6B7280] hover:bg-[#FAF8F5] cursor-pointer"
                aria-label="Close receipt"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Destination</span>
                <span className="font-semibold text-[#1C1917]">{selectedBooking.location}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Dates</span>
                <span className="font-semibold text-[#1C1917]">
                  {selectedBooking.checkIn} → {selectedBooking.checkOut} ({selectedBooking.nights} nights)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Rooms &amp; Guests</span>
                <span className="font-semibold text-[#1C1917]">
                  {selectedBooking.roomSummary} · {selectedBooking.guests} guests
                </span>
              </div>
              <div className="flex justify-between border-t border-[#E7E5E4] pt-2.5">
                <span className="text-[#6B7280]">
                  Cleaning fee
                  {selectedBooking.cleaningFeeSource && selectedBooking.cleaningFeeSource !== "actual"
                    ? ` (${selectedBooking.cleaningFeeSource})`
                    : ""}
                </span>
                <span className="font-medium text-[#1C1917]">
                  {formatMoney(
                    selectedBooking.cleaningFeeUsd,
                    selectedBooking.currency || "USD"
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Tabi service fee</span>
                <span className="font-medium text-[#1C1917]">
                  {formatMoney(
                    selectedBooking.serviceFeeUsd,
                    selectedBooking.currency || "USD"
                  )}
                </span>
              </div>
              <div className="flex justify-between border-t border-[#E7E5E4] pt-2.5 text-sm font-bold text-[#1C1917]">
                <span>Total ({selectedBooking.currency || "USD"})</span>
                <span className="text-[#E84C3D]">
                  {formatMoney(
                    selectedBooking.totalUsd,
                    selectedBooking.currency || "USD"
                  )}
                </span>
              </div>
              {selectedBooking.totalPriceInfo?.is_converted && (
                <div className="flex justify-between text-[11px] text-[#6B7280]">
                  <span>Estimated display ({selectedBooking.totalPriceInfo.display_currency})</span>
                  <span>
                    {
                      formatPriceDisplay(
                        selectedBooking.totalPriceInfo,
                        selectedBooking.totalUsd,
                        selectedBooking.currency || "USD",
                        selectedBooking.priceSource || "demo"
                      ).primary
                    }
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cancel Confirmation Dialog */}
      {confirmCancelId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm booking cancellation"
          onClick={() => setConfirmCancelId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-2xl"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#DC2626]/10 text-[#DC2626]">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <h3 className="mt-3 font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
              Cancel booking #{confirmCancelId}?
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">
              This will mark your reservation as cancelled in your dashboard. Free
              cancellation terms depend on the property&apos;s policy.
            </p>
            {cancelError && (
              <p className="mt-2 rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                {cancelError}
              </p>
            )}
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={cancellingId === confirmCancelId}
                onClick={async () => {
                  if (!confirmCancelId) return;
                  setCancelError(null);
                  try {
                    await onCancelBooking(confirmCancelId);
                    setConfirmCancelId(null);
                  } catch (err) {
                    setCancelError(
                      err instanceof Error
                        ? err.message
                        : "Unable to cancel booking."
                    );
                  }
                }}
                className="flex h-10 flex-1 items-center justify-center rounded-xl bg-[#DC2626] text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-60 cursor-pointer"
              >
                {cancellingId === confirmCancelId ? "Cancelling..." : "Yes, Cancel"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmCancelId(null)}
                className="flex h-10 flex-1 items-center justify-center rounded-xl border border-[#E7E5E4] bg-white text-xs font-semibold text-[#1C1917] cursor-pointer"
              >
                Keep Booking
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
