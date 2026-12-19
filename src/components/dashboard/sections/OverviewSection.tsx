"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowUpRight,
  CalendarCheck,
  Compass,
  Heart,
  Map,
  MapPin,
  Sparkles,
  Users,
} from "lucide-react";
import type { AuthUser } from "@/context/AuthContext";
import type { DashboardTabId } from "@/components/dashboard/UserDashboardShell";
import {
  formatPriceDisplay,
  openConciergeWithContext,
  type DashboardBooking,
} from "@/lib/dashboardStore";

interface OverviewSectionProps {
  user: AuthUser;
  bookings: DashboardBooking[];
  wishlistCount: number;
  itinerariesCount?: number;
  onNavigateTab: (tab: DashboardTabId) => void;
  isLoading?: boolean;
  error?: string | null;
}

export function OverviewSection({
  user,
  bookings,
  wishlistCount,
  itinerariesCount = 0,
  onNavigateTab,
  isLoading = false,
  error = null,
}: OverviewSectionProps) {
  const firstName = user.fullName.trim().split(/\s+/)[0] || "Traveller";
  const upcomingBookings = bookings.filter((b) => b.status === "confirmed");
  const featuredUpcoming = upcomingBookings[0] ?? null;
  const recentBooking = bookings[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Editorial Header & Profile Summary */}
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-[#E7E5E4] bg-white p-6 shadow-xs sm:flex-row sm:items-center sm:p-8">
        <div>
          <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E84C3D]">
            TRAVELLER DASHBOARD
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-condensed)] text-4xl tracking-[0.02em] text-[#1C1917] sm:text-5xl">
            Welcome back, {firstName}!
          </h1>
          <p className="mt-1 text-sm text-[#6B7280]">
            Manage your upcoming sanctuaries, saved itineraries, and personalized currency preferences.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E7E5E4] bg-[#FAF8F5] px-4 py-3 text-xs">
          <span className="text-base" aria-hidden="true">
            {user.countryFlag}
          </span>
          <div>
            <p className="font-semibold text-[#1C1917]">{user.country}</p>
            <p className="text-[11px] text-[#6B7280]">
              Display currency:{" "}
              <strong className="text-[#E84C3D]">
                {user.currencyCode} ({user.currencySymbol})
              </strong>
            </p>
          </div>
          <span className="ml-2 rounded-full bg-[#1C1917] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
            Member
          </span>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigateTab("bookings")}
          className="flex items-center justify-between rounded-2xl border border-[#E7E5E4] bg-white p-5 text-left transition-colors hover:border-[#E84C3D]/50 cursor-pointer"
        >
          <div>
            <p className="text-xs font-medium text-[#6B7280]">Upcoming Trips</p>
            <p className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold text-[#1C1917]">
              {upcomingBookings.length}
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E84C3D]/10 text-[#E84C3D]">
            <CalendarCheck className="h-5 w-5" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("bookings")}
          className="flex items-center justify-between rounded-2xl border border-[#E7E5E4] bg-white p-5 text-left transition-colors hover:border-[#E84C3D]/50 cursor-pointer"
        >
          <div>
            <p className="text-xs font-medium text-[#6B7280]">Recent Bookings</p>
            <p className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold text-[#1C1917]">
              {bookings.length}
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1C1917]/8 text-[#1C1917]">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("wishlist")}
          className="flex items-center justify-between rounded-2xl border border-[#E7E5E4] bg-white p-5 text-left transition-colors hover:border-[#E84C3D]/50 cursor-pointer"
        >
          <div>
            <p className="text-xs font-medium text-[#6B7280]">Saved Wishlist Stays</p>
            <p className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold text-[#1C1917]">
              {wishlistCount}
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E84C3D]/10 text-[#E84C3D]">
            <Heart className="h-5 w-5" aria-hidden="true" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("trips")}
          className="flex items-center justify-between rounded-2xl border border-[#E7E5E4] bg-white p-5 text-left transition-colors hover:border-[#E84C3D]/50 cursor-pointer"
        >
          <div>
            <p className="text-xs font-medium text-[#6B7280]">Saved Itineraries</p>
            <p className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold text-[#1C1917]">
              {itinerariesCount}
            </p>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1C1917]/8 text-[#1C1917]">
            <Map className="h-5 w-5" aria-hidden="true" />
          </span>
        </button>
      </div>

      {/* Featured Upcoming Trip + Recent Booking */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-3xl border border-[#E7E5E4] bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <span className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.14em] text-[#E84C3D]">
              FEATURED UPCOMING TRIP
            </span>
            {featuredUpcoming?.isDemo && (
              <span className="rounded-full bg-[#FAF8F5] px-2.5 py-0.5 text-[10px] font-semibold text-[#6B7280] ring-1 ring-[#E7E5E4]">
                Sample Booking
              </span>
            )}
          </div>

          {isLoading ? (
            <div className="mt-4 h-36 animate-pulse rounded-2xl bg-[#FAF8F5]" />
          ) : error ? (
            <div className="mt-4 rounded-2xl border border-[#DC2626]/30 bg-[#FEF2F2] p-5 text-center text-xs text-[#991B1B]">
              {error}
            </div>
          ) : featuredUpcoming ? (
            <div className="mt-4 flex flex-col gap-4 sm:flex-row">
              <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-2xl bg-[#EDE6DC] sm:w-44">
                <Image
                  src={featuredUpcoming.heroImage}
                  alt={featuredUpcoming.stayTitle}
                  fill
                  sizes="180px"
                  className="object-cover"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between">
                <div>
                  <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-[#6B7280]">
                    #{featuredUpcoming.id}
                  </p>
                  <h2 className="mt-0.5 font-[family-name:var(--font-display)] text-lg font-bold text-[#1C1917]">
                    {featuredUpcoming.stayTitle}
                  </h2>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-[#6B7280]">
                    <MapPin className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                    {featuredUpcoming.location}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-3 text-xs text-[#4B5563]">
                    <span>
                      {featuredUpcoming.checkIn} → {featuredUpcoming.checkOut}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                      {featuredUpcoming.guests} guests
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#E7E5E4] pt-3">
                  <div>
                    <p className="text-sm font-bold text-[#1C1917]">
                      {
                        formatPriceDisplay(
                          featuredUpcoming.totalPriceInfo,
                          featuredUpcoming.totalUsd,
                          featuredUpcoming.currency || "USD",
                          featuredUpcoming.priceSource || "demo"
                        ).primary
                      }
                    </p>
                    {(() => {
                      const sec = formatPriceDisplay(
                        featuredUpcoming.totalPriceInfo,
                        featuredUpcoming.totalUsd,
                        featuredUpcoming.currency || "USD",
                        featuredUpcoming.priceSource || "demo"
                      ).secondary;
                      return sec ? (
                        <p className="text-[10px] text-[#6B7280]">{sec}</p>
                      ) : null;
                    })()}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab("bookings")}
                    className="inline-flex items-center gap-1 rounded-full bg-[#1C1917] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#E84C3D] cursor-pointer"
                  >
                    View Details
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-dashed border-[#E7E5E4] bg-[#FAF8F5] p-6 text-center text-sm text-[#6B7280]">
              No upcoming trips yet. Explore Tabi sanctuaries to reserve your next stay.
            </div>
          )}
        </div>

        {/* Recent Booking + Quick Actions */}
        <div className="space-y-4 lg:col-span-5">
          {recentBooking && (
            <div className="rounded-2xl border border-[#E7E5E4] bg-white p-5">
              <div className="flex items-center justify-between">
                <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6B7280]">
                  RECENT BOOKING
                </p>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                    recentBooking.status === "confirmed"
                      ? "bg-[#10B981]/12 text-[#059669]"
                      : recentBooking.status === "completed"
                        ? "bg-[#1C1917]/8 text-[#1C1917]"
                        : "bg-[#DC2626]/10 text-[#DC2626]"
                  }`}
                >
                  {recentBooking.status}
                </span>
              </div>
              <p className="mt-2 font-[family-name:var(--font-display)] text-sm font-bold text-[#1C1917]">
                {recentBooking.stayTitle}
              </p>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                {recentBooking.checkIn} → {recentBooking.checkOut} ·{" "}
                {
                  formatPriceDisplay(
                    recentBooking.totalPriceInfo,
                    recentBooking.totalUsd,
                    recentBooking.currency || "USD",
                    recentBooking.priceSource || "demo"
                  ).primary
                }
              </p>
            </div>
          )}

          {/* Two Quick Action Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <Link
              href="/#discover"
              className="group flex items-center justify-between rounded-2xl border border-[#E7E5E4] bg-white p-4 transition-colors hover:border-[#E84C3D]"
            >
              <div>
                <p className="text-xs font-bold text-[#1C1917]">Explore Stays</p>
                <p className="mt-0.5 text-[11px] text-[#6B7280]">
                  Browse curated beach, alpine &amp; city sanctuaries
                </p>
              </div>
              <ArrowUpRight
                className="h-4 w-4 text-[#E84C3D] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
            </Link>

            <button
              type="button"
              onClick={() => openConciergeWithContext()}
              className="group flex w-full items-center justify-between rounded-2xl border border-[#E84C3D]/30 bg-[#E84C3D]/6 p-4 text-left transition-colors hover:bg-[#E84C3D]/12 cursor-pointer"
            >
              <div>
                <p className="flex items-center gap-1.5 text-xs font-bold text-[#1C1917]">
                  <Sparkles className="h-3.5 w-3.5 text-[#E84C3D]" aria-hidden="true" />
                  Plan a Trip with AI Concierge
                </p>
                <p className="mt-0.5 text-[11px] text-[#6B7280]">
                  Launch Tabi AI to check rooms &amp; build itineraries
                </p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
