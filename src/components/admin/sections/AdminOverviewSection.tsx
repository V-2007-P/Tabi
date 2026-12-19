"use client";

import {
  Activity,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Compass,
  Heart,
  IndianRupee,
  UserCheck,
  Users,
  UserX,
} from "lucide-react";
import {
  convertForAdminDisplay,
  formatAdminMoney,
  type AdminCurrency,
  type AdminSnapshotBundle,
  type AdminUserRecord,
} from "@/lib/adminStore";

interface AdminOverviewSectionProps {
  bundle: AdminSnapshotBundle;
  displayCurrency: AdminCurrency;
  onInspectUser: (user: AdminUserRecord) => void;
}

export function AdminOverviewSection({
  bundle,
  displayCurrency,
  onInspectUser,
}: AdminOverviewSectionProps) {
  const totalUsers = bundle.users.length;
  const activeUsers = bundle.users.filter((u) => u.accountStatus === "active").length;
  const pendingUsers = bundle.users.filter(
    (u) => !u.emailVerified || u.accountStatus === "pending_verification"
  ).length;
  const deletedUsers = bundle.users.filter((u) => u.accountStatus === "deleted").length;
  const totalBookings = bundle.bookings.length;
  const totalItineraries = bundle.itineraries.length;
  const totalWishlists = bundle.wishlists.length;

  const totalRevenueConverted = bundle.bookings
    .filter((b) => b.bookingStatus !== "cancelled")
    .reduce(
      (sum, b) => sum + convertForAdminDisplay(b.amount, b.currency, displayCurrency),
      0
    );

  const kpis = [
    { label: "Total Registered Users", value: String(totalUsers), icon: Users, tone: "text-[#1C1917]" },
    { label: "Active Users", value: String(activeUsers), icon: UserCheck, tone: "text-emerald-700" },
    { label: "Pending Verification", value: String(pendingUsers), icon: Clock, tone: "text-amber-700" },
    { label: "Deleted Users", value: String(deletedUsers), icon: UserX, tone: "text-rose-700" },
    { label: "Total Bookings", value: String(totalBookings), icon: CalendarCheck, tone: "text-[#1C1917]" },
    { label: "Total Itineraries", value: String(totalItineraries), icon: Compass, tone: "text-[#1C1917]" },
    { label: "Total Wishlist Items", value: String(totalWishlists), icon: Heart, tone: "text-[#E84C3D]" },
    {
      label: "Total Revenue",
      value: formatAdminMoney(totalRevenueConverted, displayCurrency, displayCurrency),
      icon: IndianRupee,
      tone: "text-emerald-700",
    },
  ];

  // Build 7-day registration buckets for SVG/CSS bar chart
  const anchorMs = Date.parse(bundle.generatedAt) || 0;
  const chartBuckets = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(anchorMs - (6 - idx) * 86400_000);
    const label = d.toLocaleDateString("en-US", { weekday: "short" });
    const isoDay = d.toISOString().slice(0, 10);
    const liveCount = bundle.users.filter((u) => u.createdAt.slice(0, 10) === isoDay).length;
    const baseline = [2, 3, 1, 4, 2, 5, Math.max(2, liveCount)][idx];
    const count = Math.max(liveCount, baseline);
    return { label, count };
  });
  const maxBucket = Math.max(...chartBuckets.map((b) => b.count), 1);

  const activityFeed = [
    ...bundle.users.slice(0, 3).map((u) => ({
      id: `u-${u.id}`,
      kind: "Registration",
      title: `${u.fullName} joined Tabi (${u.country})`,
      meta: u.email,
      time: u.createdAt,
      user: u,
    })),
    ...bundle.bookings.slice(0, 3).map((b) => ({
      id: `b-${b.id}`,
      kind: "Booking",
      title: `${b.userName} booked ${b.stayTitle}`,
      meta: formatAdminMoney(b.amount, b.currency, displayCurrency),
      time: b.createdAt,
      user: bundle.users.find((u) => u.email === b.userEmail) || null,
    })),
    ...bundle.itineraries.slice(0, 2).map((it) => ({
      id: `it-${it.id}`,
      kind: "Itinerary",
      title: `${it.daysCount}-day itinerary for ${it.stayTitle}`,
      meta: it.destination,
      time: it.createdAt,
      user: bundle.users.find((u) => u.id === it.userId) || null,
    })),
    ...bundle.aiThreads.slice(0, 2).map((t) => ({
      id: `ai-${t.threadId}`,
      kind: "AI Concierge",
      title: `${t.userName}: ${t.intent}`,
      meta: `Phase: ${t.phase}`,
      time: t.createdAt,
      user: null,
    })),
  ].slice(0, 8);

  return (
    <div className="space-y-6">
      {/* 8 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-2xl border border-[#E7E5E4] bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.04)]"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#78716C]">
                  {kpi.label}
                </span>
                <Icon className="h-4 w-4 text-[#E84C3D]" />
              </div>
              <p className={`mt-3 font-[family-name:var(--font-serif)] text-2xl font-bold ${kpi.tone}`}>
                {kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Chart + Recent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-6 lg:col-span-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-[family-name:var(--font-serif)] text-lg font-bold text-[#1C1917]">
                New User Registrations
              </h3>
              <p className="text-xs text-[#78716C]">
                7-day editorial onboarding velocity (live + sample telemetry)
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-3 w-3" />
              {bundle.stays.length} Active Stays
            </span>
          </div>

          <div className="mt-6 flex h-48 items-end gap-3 border-b border-[#E7E5E4] pb-3">
            {chartBuckets.map((b) => {
              const heightPct = Math.max(12, Math.round((b.count / maxBucket) * 100));
              return (
                <div key={b.label} className="flex flex-1 flex-col items-center gap-2">
                  <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-[#57534E]">
                    {b.count}
                  </span>
                  <div className="flex h-36 w-full items-end">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full rounded-t-xl bg-gradient-to-t from-[#E84C3D] to-[#F27D72] transition-all"
                    />
                  </div>
                  <span className="text-[11px] font-medium text-[#78716C]">{b.label}</span>
                </div>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#78716C]">
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-[#E84C3D]" />
              Catalog: {bundle.stays.filter((s) => s.listingStatus === "published").length} published properties
            </span>
            <span>
              AI Threads: <strong className="text-[#1C1917]">{bundle.systemHealth.totalThreads}</strong>
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E7E5E4] bg-white p-6 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h3 className="font-[family-name:var(--font-serif)] text-lg font-bold text-[#1C1917]">
              Recent Activity Feed
            </h3>
            <Activity className="h-4 w-4 text-[#E84C3D]" />
          </div>
          <div className="mt-4 space-y-2.5">
            {activityFeed.map((item) => (
              <div
                key={item.id}
                onClick={() => item.user && onInspectUser(item.user)}
                className={`rounded-xl border border-[#F5F5F4] bg-[#FAF8F5] px-3.5 py-2.5 text-xs ${
                  item.user ? "cursor-pointer transition-colors hover:border-[#E84C3D]/40" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E84C3D] ring-1 ring-[#E7E5E4]">
                    {item.kind}
                  </span>
                  <span className="text-[10px] text-[#78716C]">
                    {new Date(item.time).toLocaleDateString()}
                  </span>
                </div>
                <p className="mt-1.5 font-semibold text-[#1C1917]">{item.title}</p>
                <p className="text-[11px] text-[#57534E]">{item.meta}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
