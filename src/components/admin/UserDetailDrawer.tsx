"use client";

import { useEffect } from "react";
import {
  Calendar,
  CheckCircle2,
  Compass,
  Heart,
  Mail,
  MessageSquare,
  Phone,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  formatAdminMoney,
  type AdminBookingRecord,
  type AdminCurrency,
  type AdminItineraryRecord,
  type AdminUserRecord,
  type AdminWishlistRecord,
} from "@/lib/adminStore";

interface UserDetailDrawerProps {
  user: AdminUserRecord | null;
  displayCurrency: AdminCurrency;
  bookings: AdminBookingRecord[];
  itineraries: AdminItineraryRecord[];
  wishlists: AdminWishlistRecord[];
  onClose: () => void;
  onUserAction?: (
    user: AdminUserRecord,
    action: "suspend" | "reactivate" | "soft_delete" | "restore"
  ) => void;
}

export function UserDetailDrawer({
  user,
  displayCurrency,
  bookings,
  itineraries,
  wishlists,
  onClose,
  onUserAction,
}: UserDetailDrawerProps) {
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [user, onClose]);

  if (!user) return null;

  const userBookings = bookings.filter(
    (b) => b.userId === user.id || b.userEmail.toLowerCase() === user.email.toLowerCase()
  );
  const userItineraries = itineraries.filter(
    (i) => i.userId === user.id || i.userEmail.toLowerCase() === user.email.toLowerCase()
  );
  const userWishlists = wishlists.filter(
    (w) => w.userId === user.id || w.userEmail.toLowerCase() === user.email.toLowerCase()
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1C1917]/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Inspect ${user.fullName}`}
    >
      <div className="absolute inset-0" onClick={onClose} />
      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-[#E7E5E4] bg-[#FAF8F5] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#E7E5E4] bg-white px-6 py-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg">{user.countryFlag}</span>
              <h2 className="font-[family-name:var(--font-serif)] text-xl font-bold text-[#1C1917]">
                {user.fullName}
              </h2>
              <span className="rounded-full border border-[#E7E5E4] bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#78716C]">
                {user.origin}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#57534E]">{user.email}</p>
            <p className="mt-0.5 font-[family-name:var(--font-mono)] text-[11px] text-[#78716C]">
              ID: {user.id}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7E5E4] bg-white text-[#57534E] transition-colors hover:bg-[#F5F5F4] hover:text-[#1C1917] cursor-pointer"
            aria-label="Close user detail drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Quick Profile & Controls */}
          <section className="rounded-2xl border border-[#E7E5E4] bg-white p-4">
            <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#78716C]">
              Profile & Controls
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <div className="flex items-center gap-2 text-[#44403C]">
                <Mail className="h-3.5 w-3.5 text-[#E84C3D]" />
                <span className="truncate">{user.email}</span>
              </div>
              <div className="flex items-center gap-2 text-[#44403C]">
                <Phone className="h-3.5 w-3.5 text-[#E84C3D]" />
                <span>{user.phone || "—"}</span>
              </div>
              <div className="text-[#57534E]">
                Country: <strong className="text-[#1C1917]">{user.country}</strong>
              </div>
              <div className="text-[#57534E]">
                Currency: <strong className="text-[#1C1917]">{user.preferredCurrency}</strong>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#F5F5F4] pt-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                  user.emailVerified
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {user.emailVerified ? "Email Verified" : "Pending Verification"}
              </span>

              <span className="rounded-full border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1 text-xs font-semibold capitalize text-[#1C1917]">
                {user.accountStatus.replace("_", " ")}
              </span>

              {user.isAdmin && (
                <span className="rounded-full bg-[#1C1917] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                  Administrator
                </span>
              )}
            </div>

            {onUserAction && user.origin === "live" && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#F5F5F4] pt-3">
                {user.deletedAt || user.accountStatus === "deleted" ? (
                  <button
                    type="button"
                    onClick={() => onUserAction(user, "restore")}
                    className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                  >
                    Restore Account
                  </button>
                ) : (
                  <>
                    {user.accountStatus === "suspended" ? (
                      <button
                        type="button"
                        onClick={() => onUserAction(user, "reactivate")}
                        className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                      >
                        Reactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onUserAction(user, "suspend")}
                        className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 hover:bg-amber-100 cursor-pointer"
                      >
                        Suspend
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onUserAction(user, "soft_delete")}
                      className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      Soft Delete
                    </button>
                  </>
                )}
              </div>
            )}
          </section>

          {/* Login History */}
          <section className="rounded-2xl border border-[#E7E5E4] bg-white p-4">
            <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#78716C]">
              Login History
            </h3>
            {user.loginHistory.length === 0 ? (
              <p className="mt-2 text-xs text-[#78716C]">No recorded login sessions.</p>
            ) : (
              <ul className="mt-2.5 space-y-2">
                {user.loginHistory.map((h, i) => (
                  <li
                    key={`${h.timestamp}-${i}`}
                    className="flex items-center justify-between rounded-xl bg-[#FAF8F5] px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-[#1C1917]">{h.device}</span>
                    <span className="text-[#78716C]">
                      {h.location} · {new Date(h.timestamp).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Bookings */}
          <section className="rounded-2xl border border-[#E7E5E4] bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#78716C]">
                <Calendar className="h-3.5 w-3.5 text-[#E84C3D]" />
                Bookings ({userBookings.length})
              </h3>
            </div>
            {userBookings.length === 0 ? (
              <p className="mt-2 text-xs text-[#78716C]">No bookings found for this user.</p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {userBookings.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-xl bg-[#FAF8F5] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#1C1917]">{b.stayTitle}</p>
                      <p className="text-[#78716C]">
                        {b.checkIn} → {b.checkOut} · {b.guests} guests
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-[#1C1917]">
                        {formatAdminMoney(b.amount, b.currency, displayCurrency)}
                      </p>
                      <span className="text-[10px] font-semibold uppercase text-emerald-700">
                        {b.bookingStatus}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Saved Itineraries */}
          <section className="rounded-2xl border border-[#E7E5E4] bg-white p-4">
            <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#78716C]">
              <Compass className="h-3.5 w-3.5 text-[#E84C3D]" />
              Saved Itineraries ({userItineraries.length})
            </h3>
            {userItineraries.length === 0 ? (
              <p className="mt-2 text-xs text-[#78716C]">No saved itineraries yet.</p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {userItineraries.map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center justify-between rounded-xl bg-[#FAF8F5] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#1C1917]">{it.stayTitle}</p>
                      <p className="text-[#78716C]">
                        {it.daysCount} days · {it.destination}
                      </p>
                    </div>
                    <span className="font-semibold text-[#1C1917]">
                      {formatAdminMoney(it.estimatedCost, it.currency, displayCurrency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Wishlist & AI Concierge */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <section className="rounded-2xl border border-[#E7E5E4] bg-white p-4">
              <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#78716C]">
                <Heart className="h-3.5 w-3.5 text-[#E84C3D]" />
                Wishlist ({userWishlists.length})
              </h3>
              {userWishlists.length === 0 ? (
                <p className="mt-2 text-xs text-[#78716C]">No saved stays.</p>
              ) : (
                <ul className="mt-2 space-y-1 text-xs text-[#1C1917]">
                  {userWishlists.map((w) => (
                    <li key={w.id} className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3 w-3 text-[#E84C3D]" />
                      <span className="truncate">{w.stayTitle}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-[#E7E5E4] bg-white p-4">
              <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#78716C]">
                <MessageSquare className="h-3.5 w-3.5 text-[#E84C3D]" />
                AI Sessions ({user.aiChatCount})
              </h3>
              {user.conversations.length === 0 ? (
                <p className="mt-2 text-xs text-[#78716C]">
                  {user.aiChatCount > 0 ? `${user.aiChatCount} chats recorded.` : "No AI chat sessions."}
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {user.conversations.map((c) => (
                    <li key={c.threadId} className="rounded-lg bg-[#FAF8F5] p-2">
                      <p className="font-medium text-[#1C1917]">{c.summary}</p>
                      <p className="font-[family-name:var(--font-mono)] text-[10px] text-[#78716C]">
                        {c.threadId}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </aside>
    </div>
  );
}
