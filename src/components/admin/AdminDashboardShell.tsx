"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  Bot,
  Building2,
  CalendarCheck,
  Compass,
  Download,
  Heart,
  LayoutDashboard,
  Mail,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  AdminAccessError,
  adminArchiveItinerary,
  adminCreateStay,
  adminRetryOutboxEmail,
  adminUpdateBookingStatus,
  adminUpdateStay,
  adminUpdateUserStatus,
  exportToCsv,
  fetchAdminSnapshot,
  filterByDateRange,
  type AdminBookingRecord,
  type AdminCurrency,
  type AdminEmailLogRecord,
  type AdminItineraryRecord,
  type AdminSnapshotBundle,
  type AdminStayCreatePayload,
  type AdminStayRecord,
  type AdminUserRecord,
  type DateRangePreset,
} from "@/lib/adminStore";
import { AdminConfirmModal } from "@/components/admin/AdminConfirmModal";
import { AdminAuditLogsSection } from "@/components/admin/sections/AdminAuditLogsSection";
import { UserDetailDrawer } from "@/components/admin/UserDetailDrawer";
import { AdminOverviewSection } from "@/components/admin/sections/AdminOverviewSection";
import { AdminUsersSection } from "@/components/admin/sections/AdminUsersSection";
import { AdminUserActivitySection } from "@/components/admin/sections/AdminUserActivitySection";
import { AdminBookingsSection } from "@/components/admin/sections/AdminBookingsSection";
import { AdminItinerariesSection } from "@/components/admin/sections/AdminItinerariesSection";
import { AdminWishlistSection } from "@/components/admin/sections/AdminWishlistSection";
import { AdminPropertiesSection } from "@/components/admin/sections/AdminPropertiesSection";
import { AdminAiMonitoringSection } from "@/components/admin/sections/AdminAiMonitoringSection";
import { AdminEmailMonitoringSection } from "@/components/admin/sections/AdminEmailMonitoringSection";
import { AdminSystemHealthSection } from "@/components/admin/sections/AdminSystemHealthSection";
import {
  AdminSettingsSection,
  type AdminThemeMode,
} from "@/components/admin/sections/AdminSettingsSection";

type SectionId =
  | "overview"
  | "users"
  | "activity"
  | "bookings"
  | "itineraries"
  | "wishlist"
  | "properties"
  | "ai"
  | "email"
  | "audit"
  | "health"
  | "settings";

const NAV_GROUPS: {
  group: string;
  items: { id: SectionId; label: string; icon: typeof LayoutDashboard }[];
}[] = [
  {
    group: "Platform",
    items: [
      { id: "overview", label: "Overview", icon: LayoutDashboard },
      { id: "users", label: "Users", icon: Users },
      { id: "activity", label: "User Activity", icon: Activity },
    ],
  },
  {
    group: "Operations",
    items: [
      { id: "bookings", label: "Bookings", icon: CalendarCheck },
      { id: "itineraries", label: "Itineraries", icon: Compass },
      { id: "wishlist", label: "Wishlist", icon: Heart },
      { id: "properties", label: "Properties", icon: Building2 },
    ],
  },
  {
    group: "Intelligence & Ops",
    items: [
      { id: "ai", label: "AI Monitoring", icon: Bot },
      { id: "email", label: "Email Logs", icon: Mail },
      { id: "audit", label: "Audit Logs", icon: ShieldCheck },
      { id: "health", label: "System Health", icon: Server },
      { id: "settings", label: "Settings", icon: Settings },
    ],
  },
];

export function AdminDashboardShell() {
  const router = useRouter();
  const { user: authUser, isAuthLoading, logout } = useAuth();
  const [accessError, setAccessError] = useState<{ status: number; message: string } | null>(
    null
  );

  const [activeSection, setActiveSection] = useState<SectionId>("overview");
  const [bundle, setBundle] = useState<AdminSnapshotBundle | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [globalQuery, setGlobalQuery] = useState("");
  const [dateRange, setDateRange] = useState<DateRangePreset>("all");
  const [displayCurrency, setDisplayCurrency] = useState<AdminCurrency>("INR");
  const [pageSize, setPageSize] = useState<number>(10);
  const [autoRefreshSeconds, setAutoRefreshSeconds] = useState<number>(0);
  const [themeMode, setThemeMode] = useState<AdminThemeMode>("alabaster");
  const [customAdminName, setCustomAdminName] = useState<string | null>(null);
  const [customAdminEmail, setCustomAdminEmail] = useState<string | null>(null);
  const [sessionStartedAt] = useState(() => new Date().toISOString());
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(
    null
  );
  const [isMutating, setIsMutating] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: "danger" | "default";
    run: () => Promise<string>;
  } | null>(null);

  const adminName = customAdminName ?? authUser?.fullName ?? "Tabi Operations Lead";
  const adminEmail = customAdminEmail ?? authUser?.email ?? "ops@tabi.travel";

  const loadSnapshot = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await fetchAdminSnapshot();
      setBundle(data);
      setAccessError(null);
    } catch (err) {
      setBundle(null);
      if (err instanceof AdminAccessError) {
        setAccessError({ status: err.status, message: err.message });
      } else {
        setAccessError({ status: 503, message: "Unable to verify admin authorization." });
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthLoading || !authUser) return;
    let active = true;
    fetchAdminSnapshot()
      .then((data) => {
        if (!active) return;
        setBundle(data);
        setAccessError(null);
        setIsLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setBundle(null);
        if (err instanceof AdminAccessError) {
          setAccessError({ status: err.status, message: err.message });
        } else {
          setAccessError({ status: 503, message: "Unable to verify admin authorization." });
        }
        setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthLoading, authUser]);

  useEffect(() => {
    if (autoRefreshSeconds <= 0 || !authUser || accessError) return;
    const id = window.setInterval(() => {
      void loadSnapshot();
    }, autoRefreshSeconds * 1000);
    return () => window.clearInterval(id);
  }, [autoRefreshSeconds, authUser, accessError, loadSnapshot]);

  const handleAdminSignOut = () => {
    setBundle(null);
    setAccessError(null);
    void logout();
  };

  const filteredBundle = useMemo(() => {
    if (!bundle) return null;
    return {
      ...bundle,
      users: filterByDateRange(bundle.users, (u) => u.createdAt, dateRange),
      bookings: filterByDateRange(bundle.bookings, (b) => b.createdAt, dateRange),
      itineraries: filterByDateRange(bundle.itineraries, (i) => i.createdAt, dateRange),
      wishlists: filterByDateRange(bundle.wishlists, (w) => w.addedAt, dateRange),
      aiThreads: filterByDateRange(bundle.aiThreads, (t) => t.createdAt, dateRange),
      emailLogs: filterByDateRange(bundle.emailLogs, (e) => e.createdAt, dateRange),
    };
  }, [bundle, dateRange]);

  const selectedUser = useMemo(() => {
    if (!selectedUserId || !bundle) return null;
    return bundle.users.find((u) => u.id === selectedUserId) || null;
  }, [selectedUserId, bundle]);

  const quickSearchHits = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q || !bundle) return [];
    const hits: { label: string; section: SectionId }[] = [];
    for (const u of bundle.users) {
      if (u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) {
        hits.push({ label: `User: ${u.fullName}`, section: "users" });
      }
    }
    for (const b of bundle.bookings) {
      if (b.id.toLowerCase().includes(q) || b.stayTitle.toLowerCase().includes(q)) {
        hits.push({ label: `Booking: ${b.id.slice(0, 8)} · ${b.stayTitle}`, section: "bookings" });
      }
    }
    for (const s of bundle.stays) {
      if (s.title.toLowerCase().includes(q) || s.location.toLowerCase().includes(q)) {
        hits.push({ label: `Stay: ${s.title}`, section: "properties" });
      }
    }
    return hits.slice(0, 5);
  }, [globalQuery, bundle]);

  const handleExportActiveCsv = () => {
    if (!filteredBundle) return;
    if (activeSection === "users" || activeSection === "activity") {
      exportToCsv(
        `tabi-users-${dateRange}.csv`,
        filteredBundle.users.map((u) => ({
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          country: u.country,
          verified: u.emailVerified,
          status: u.accountStatus,
          currency: u.preferredCurrency,
          createdAt: u.createdAt,
        }))
      );
      return;
    }
    if (activeSection === "bookings") {
      exportToCsv(
        `tabi-bookings-${dateRange}.csv`,
        filteredBundle.bookings.map((b) => ({
          id: b.id,
          user: b.userName,
          email: b.userEmail,
          property: b.stayTitle,
          checkIn: b.checkIn,
          checkOut: b.checkOut,
          guests: b.guests,
          amount: b.amount,
          currency: b.currency,
          status: b.bookingStatus,
        }))
      );
      return;
    }
    if (activeSection === "itineraries") {
      exportToCsv(
        `tabi-itineraries-${dateRange}.csv`,
        filteredBundle.itineraries.map((i) => ({
          id: i.id,
          user: i.userName,
          property: i.stayTitle,
          destination: i.destination,
          days: i.daysCount,
          estimatedCost: i.estimatedCost,
          currency: i.currency,
          status: i.status,
          dossierEmail: i.dossierEmailStatus,
        }))
      );
      return;
    }
    if (activeSection === "wishlist") {
      exportToCsv(
        `tabi-wishlist-${dateRange}.csv`,
        filteredBundle.wishlists.map((w) => ({
          user: w.userName,
          property: w.stayTitle,
          location: w.location,
          pricePerNight: w.pricePerNight,
          currency: w.currency,
          addedAt: w.addedAt,
        }))
      );
      return;
    }
    if (activeSection === "properties") {
      exportToCsv(
        `tabi-properties.csv`,
        filteredBundle.stays.map((s) => ({
          id: s.id,
          title: s.title,
          location: s.location,
          category: s.category,
          nightlyRate: s.nightlyRate,
          currency: s.currency,
          maxGuests: s.maxGuests,
          rating: s.rating,
          availability: s.availabilityStatus,
          listing: s.listingStatus,
        }))
      );
      return;
    }
    if (activeSection === "ai") {
      exportToCsv(
        `tabi-ai-logs-${dateRange}.csv`,
        filteredBundle.aiThreads.map((t) => ({
          threadId: t.threadId,
          user: t.userName,
          phase: t.phase,
          intent: t.intent,
          status: t.status,
          tokensEst: t.tokensEst,
        }))
      );
      return;
    }
    exportToCsv(
      `tabi-email-logs-${dateRange}.csv`,
      filteredBundle.emailLogs.map((e) => ({
        id: e.id,
        recipient: e.recipientEmail,
        type: e.emailType,
        status: e.status,
        provider: e.provider,
        createdAt: e.createdAt,
      }))
    );
  };

  useEffect(() => {
    if (!isAuthLoading && (!authUser || accessError?.status === 401)) {
      router.replace("/login?redirect=%2Fadmin");
    }
  }, [isAuthLoading, authUser, accessError, router]);

  const handleUserAction = (
    targetUser: AdminUserRecord,
    action: "suspend" | "reactivate" | "soft_delete" | "restore"
  ) => {
    const isDestructive = action === "suspend" || action === "soft_delete";
    const labels: Record<typeof action, { title: string; desc: string; btn: string }> = {
      suspend: {
        title: "Suspend User Account?",
        desc: `Suspend ${targetUser.email}? Active sessions will be revoked immediately.`,
        btn: "Suspend User",
      },
      soft_delete: {
        title: "Soft-Delete User Account?",
        desc: `Soft-delete ${targetUser.email}? Active sessions will be revoked and the account can be restored later.`,
        btn: "Soft Delete",
      },
      reactivate: {
        title: "Reactivate User Account?",
        desc: `Reactivate ${targetUser.email} so they can sign in again?`,
        btn: "Reactivate",
      },
      restore: {
        title: "Restore Soft-Deleted Account?",
        desc: `Restore ${targetUser.email} from soft-deleted state?`,
        btn: "Restore Account",
      },
    };
    setPendingConfirm({
      title: labels[action].title,
      description: labels[action].desc,
      confirmLabel: labels[action].btn,
      tone: isDestructive ? "danger" : "default",
      run: async () => {
        const res = await adminUpdateUserStatus(targetUser.id, action, true);
        return `User ${targetUser.email} status updated to ${res.account_status}.`;
      },
    });
  };

  if (isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] px-4">
        <div className="rounded-3xl border border-[#E7E5E4] bg-white px-8 py-6 text-xs font-medium text-[#57534E] shadow-sm">
          Verifying administrator session…
        </div>
      </div>
    );
  }

  if (!authUser || accessError?.status === 401) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] px-4">
        <div className="w-full max-w-md rounded-3xl border border-[#E7E5E4] bg-white p-8 shadow-sm">
          <div className="flex items-center gap-2 text-[#E84C3D]">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-bold uppercase tracking-[0.14em]">
              Restricted Access
            </span>
          </div>
          <h1 className="mt-3 font-[family-name:var(--font-serif)] text-2xl font-bold text-[#1C1917]">
            Redirecting to Sign In…
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
            This read-only operations console requires a verified administrator session.
          </p>

          <div className="mt-6 flex items-center gap-3">
            <Link
              href="/login?redirect=%2Fadmin"
              className="flex-1 rounded-full bg-[#1C1917] px-5 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#E84C3D]"
            >
              Sign In
            </Link>
            <Link
              href="/"
              className="rounded-full border border-[#E7E5E4] px-4 py-2.5 text-xs font-semibold text-[#57534E] hover:text-[#1C1917]"
            >
              Return Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (accessError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF8F5] px-4">
        <div className="w-full max-w-md rounded-3xl border border-[#E7E5E4] bg-white p-8 shadow-sm">
          <div className="flex items-center gap-2 text-rose-600">
            <ShieldCheck className="h-5 w-5" />
            <span className="text-xs font-bold uppercase tracking-[0.14em]">
              Access Denied ({accessError.status})
            </span>
          </div>
          <h1 className="mt-3 font-[family-name:var(--font-serif)] text-2xl font-bold text-[#1C1917]">
            Administrator Access Required
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[#57534E]">
            {accessError.message} Signed in as{" "}
            <span className="font-semibold text-[#1C1917]">{authUser.email}</span>.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="rounded-full bg-[#1C1917] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition-colors hover:bg-[#E84C3D]"
            >
              My Dashboard
            </Link>
            <Link
              href="/"
              className="rounded-full border border-[#E7E5E4] px-4 py-2.5 text-xs font-semibold text-[#57534E] hover:text-[#1C1917]"
            >
              Home
            </Link>
            <button
              type="button"
              onClick={handleAdminSignOut}
              className="rounded-full border border-[#E7E5E4] px-4 py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const canvasBg = themeMode === "warm-sand" ? "bg-[#F3EFE8]" : "bg-[#FAF8F5]";

  return (
    <div className={`min-h-screen overflow-x-hidden ${canvasBg} text-[#1C1917]`}>
      <div className="mx-auto flex max-w-[1600px] flex-col lg:flex-row">
        {/* Desktop 260px Sticky Left Navigation Rail */}
        <aside className="hidden w-[260px] shrink-0 border-r border-[#E7E5E4] bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
          <div className="flex items-center justify-between border-b border-[#E7E5E4] px-6 py-5">
            <div>
              <Link
                href="/"
                className="font-[family-name:var(--font-condensed)] text-2xl tracking-[0.06em] text-[#1C1917]"
              >
                Tabi
              </Link>
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#E84C3D]">
                Editorial Admin
              </p>
            </div>
            <span
              title={bundle?.backendOnline ? "Backend Connected" : "Local / Fallback Mode"}
              className={`h-2.5 w-2.5 rounded-full ${
                bundle?.backendOnline ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
          </div>

          <nav className="flex-1 space-y-5 overflow-y-auto px-4 py-5" aria-label="Admin sections">
            {NAV_GROUPS.map((g) => (
              <div key={g.group}>
                <p className="px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-[#78716C]">
                  {g.group}
                </p>
                <div className="mt-2 space-y-1">
                  {g.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveSection(item.id)}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? "bg-[#1C1917] text-white"
                            : "text-[#44403C] hover:bg-[#FAF8F5] hover:text-[#1C1917]"
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 ${active ? "text-[#E84C3D]" : "text-[#78716C]"}`}
                        />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="border-t border-[#E7E5E4] p-4">
            <Link
              href="/"
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[#57534E] hover:bg-[#FAF8F5] hover:text-[#1C1917]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Return to Storefront
            </Link>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="min-w-0 flex-1">
          {/* Mobile Header + Horizontal Pill Navigation */}
          <div className="border-b border-[#E7E5E4] bg-white px-4 py-3 lg:hidden">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Link
                  href="/"
                  className="font-[family-name:var(--font-condensed)] text-xl tracking-[0.06em]"
                >
                  Tabi
                </Link>
                <span className="rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E84C3D] ring-1 ring-[#E7E5E4]">
                  Admin
                </span>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  href="/"
                  className="inline-flex items-center gap-1 rounded-full border border-[#E7E5E4] bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-semibold text-[#57534E] hover:text-[#1C1917]"
                >
                  <ArrowLeft className="h-3 w-3" /> Storefront
                </Link>
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                    bundle?.backendOnline ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      bundle?.backendOnline ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {bundle?.backendOnline ? "Live" : "Local"}
                </span>
              </div>
            </div>

            <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
              {NAV_GROUPS.flatMap((g) => g.items).map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      active
                        ? "bg-[#1C1917] text-white"
                        : "bg-[#FAF8F5] text-[#57534E] ring-1 ring-[#E7E5E4]"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sticky Global Features Toolbar */}
          <header className="sticky top-0 z-30 border-b border-[#E7E5E4] bg-white/95 px-4 py-3 backdrop-blur-md sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[220px] flex-1 max-w-md">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#78716C]" />
                <input
                  type="search"
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  placeholder="Search users, booking IDs, properties, itineraries..."
                  className="w-full rounded-full border border-[#E7E5E4] bg-[#FAF8F5] py-1.5 pr-3 pl-8 text-xs text-[#1C1917] placeholder:text-[#78716C]"
                />
                {quickSearchHits.length > 0 && (
                  <div className="absolute right-0 left-0 top-9 z-40 rounded-2xl border border-[#E7E5E4] bg-white p-1.5 shadow-lg">
                    {quickSearchHits.map((hit, idx) => (
                      <button
                        key={`${hit.section}-${idx}`}
                        type="button"
                        onClick={() => setActiveSection(hit.section)}
                        className="flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-left text-xs hover:bg-[#FAF8F5] cursor-pointer"
                      >
                        <span className="truncate font-medium text-[#1C1917]">{hit.label}</span>
                        <span className="ml-2 text-[10px] font-bold uppercase text-[#E84C3D]">
                          Jump →
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={dateRange}
                  onChange={(e) => setDateRange(e.target.value as DateRangePreset)}
                  aria-label="Date range filter"
                  className="rounded-full border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1C1917]"
                >
                  <option value="all">All Time</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="90d">Last 90 Days</option>
                </select>

                <button
                  type="button"
                  onClick={() => setDisplayCurrency((c) => (c === "INR" ? "USD" : "INR"))}
                  className="rounded-full border border-[#E7E5E4] bg-[#FAF8F5] px-3 py-1.5 font-[family-name:var(--font-mono)] text-xs font-bold text-[#1C1917] hover:border-[#E84C3D] cursor-pointer"
                >
                  {displayCurrency === "INR" ? "INR ₹" : "USD $"}
                </button>

                <button
                  type="button"
                  onClick={() => void loadSnapshot()}
                  disabled={isLoading}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E5E4] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:border-[#E84C3D] cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>

                <button
                  type="button"
                  onClick={handleExportActiveCsv}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#E84C3D] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#d43f31] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>
            </div>
          </header>

          {/* Active Section Content */}
          <main className="p-4 sm:p-6">
            {feedback && (
              <div
                className={`mb-4 flex items-center justify-between rounded-2xl border px-4 py-3 text-xs font-medium ${
                  feedback.kind === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                }`}
              >
                <span>{feedback.message}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="ml-3 text-[11px] font-bold uppercase tracking-wider opacity-70 hover:opacity-100 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
            {!filteredBundle ? (
              <div className="rounded-2xl border border-[#E7E5E4] bg-white p-8 text-center text-sm text-[#78716C]">
                Loading live Tabi operations snapshot...
              </div>
            ) : (
              <>
                {activeSection === "overview" && (
                  <AdminOverviewSection
                    bundle={filteredBundle}
                    displayCurrency={displayCurrency}
                    onInspectUser={(u) => setSelectedUserId(u.id)}
                  />
                )}
                {activeSection === "users" && (
                  <AdminUsersSection
                    users={filteredBundle.users}
                    globalQuery={globalQuery}
                    pageSize={pageSize}
                    onInspectUser={(u) => setSelectedUserId(u.id)}
                    onUserAction={handleUserAction}
                  />
                )}
                {activeSection === "activity" && (
                  <AdminUserActivitySection
                    users={filteredBundle.users}
                    globalQuery={globalQuery}
                    onInspectUser={(u) => setSelectedUserId(u.id)}
                  />
                )}
                {activeSection === "bookings" && (
                  <AdminBookingsSection
                    bookings={filteredBundle.bookings}
                    users={filteredBundle.users}
                    displayCurrency={displayCurrency}
                    globalQuery={globalQuery}
                    pageSize={pageSize}
                    onInspectUser={(u) => setSelectedUserId(u.id)}
                    onUpdateBookingStatus={(booking: AdminBookingRecord, nextStatus) => {
                      if (nextStatus === "cancelled") {
                        setPendingConfirm({
                          title: "Cancel Booking?",
                          description: `Cancel booking ${booking.id.slice(0, 10)} for ${booking.userName}? Financial and booking history will be preserved.`,
                          confirmLabel: "Cancel Booking",
                          tone: "danger",
                          run: async () => {
                            await adminUpdateBookingStatus(booking.id, "cancelled", true);
                            return `Booking ${booking.id.slice(0, 10)} cancelled.`;
                          },
                        });
                      } else {
                        void (async () => {
                          try {
                            await adminUpdateBookingStatus(booking.id, nextStatus, true);
                            await loadSnapshot();
                            setFeedback({
                              kind: "success",
                              message: `Booking ${booking.id.slice(0, 10)} updated to ${nextStatus}.`,
                            });
                          } catch (err) {
                            setFeedback({
                              kind: "error",
                              message: err instanceof Error ? err.message : "Booking update failed.",
                            });
                          }
                        })();
                      }
                    }}
                  />
                )}
                {activeSection === "itineraries" && (
                  <AdminItinerariesSection
                    itineraries={filteredBundle.itineraries}
                    users={filteredBundle.users}
                    displayCurrency={displayCurrency}
                    globalQuery={globalQuery}
                    pageSize={pageSize}
                    onInspectUser={(u) => setSelectedUserId(u.id)}
                    onArchiveItinerary={(itinerary: AdminItineraryRecord, archived: boolean) => {
                      setPendingConfirm({
                        title: archived ? "Archive Itinerary?" : "Restore Itinerary?",
                        description: archived
                          ? `Archive itinerary ${itinerary.id.slice(0, 10)} (${itinerary.stayTitle})? User ownership and booking links will be preserved.`
                          : `Restore itinerary ${itinerary.id.slice(0, 10)} to active user view?`,
                        confirmLabel: archived ? "Archive Itinerary" : "Restore Itinerary",
                        tone: archived ? "danger" : "default",
                        run: async () => {
                          await adminArchiveItinerary(itinerary.id, archived, true);
                          return archived ? "Itinerary archived." : "Itinerary restored.";
                        },
                      });
                    }}
                  />
                )}
                {activeSection === "wishlist" && (
                  <AdminWishlistSection
                    wishlists={filteredBundle.wishlists}
                    users={filteredBundle.users}
                    displayCurrency={displayCurrency}
                    globalQuery={globalQuery}
                    onInspectUser={(u) => setSelectedUserId(u.id)}
                  />
                )}
                {activeSection === "properties" && (
                  <AdminPropertiesSection
                    stays={filteredBundle.stays}
                    displayCurrency={displayCurrency}
                    globalQuery={globalQuery}
                    pageSize={pageSize}
                    onCreateStay={async (payload: AdminStayCreatePayload) => {
                      await adminCreateStay(payload);
                      await loadSnapshot();
                      setFeedback({ kind: "success", message: `Created property ${payload.title}.` });
                    }}
                    onUpdateStay={async (stayId, payload) => {
                      try {
                        await adminUpdateStay(stayId, payload);
                        await loadSnapshot();
                        setFeedback({ kind: "success", message: "Property updated." });
                      } catch (err) {
                        setFeedback({
                          kind: "error",
                          message: err instanceof Error ? err.message : "Property update failed.",
                        });
                        throw err;
                      }
                    }}
                    onArchiveStay={(stay: AdminStayRecord, archived: boolean) => {
                      if (archived) {
                        setPendingConfirm({
                          title: "Archive Property?",
                          description: `Archive "${stay.title}"? It will be hidden from public discovery while preserving all existing bookings, images, and itineraries.`,
                          confirmLabel: "Archive Property",
                          tone: "danger",
                          run: async () => {
                            await adminUpdateStay(stay.id, { archived: true, confirm: true });
                            return `Archived ${stay.title}.`;
                          },
                        });
                      } else {
                        void (async () => {
                          try {
                            await adminUpdateStay(stay.id, { archived: false, listing_status: "published" });
                            await loadSnapshot();
                            setFeedback({ kind: "success", message: `Restored ${stay.title}.` });
                          } catch (err) {
                            setFeedback({
                              kind: "error",
                              message: err instanceof Error ? err.message : "Restore failed.",
                            });
                          }
                        })();
                      }
                    }}
                  />
                )}
                {activeSection === "ai" && (
                  <AdminAiMonitoringSection
                    aiThreads={filteredBundle.aiThreads}
                    health={filteredBundle.systemHealth}
                    usersCount={filteredBundle.users.length}
                    globalQuery={globalQuery}
                  />
                )}
                {activeSection === "email" && (
                  <AdminEmailMonitoringSection
                    emailLogs={filteredBundle.emailLogs}
                    globalQuery={globalQuery}
                    onRetryEmail={(email: AdminEmailLogRecord) => {
                      setPendingConfirm({
                        title: "Retry Failed Email?",
                        description: `Retry delivery of ${email.emailType} to ${email.recipientEmail}? Only failed outbox entries are retried to prevent duplicates.`,
                        confirmLabel: "Retry Delivery",
                        tone: "default",
                        run: async () => {
                          const res = await adminRetryOutboxEmail(email.id, true);
                          return `Retry processed (status: ${res.status}, attempts: ${res.attempt_count}).`;
                        },
                      });
                    }}
                  />
                )}
                {activeSection === "audit" && (
                  <AdminAuditLogsSection
                    auditLogs={filteredBundle.auditLogs}
                    globalQuery={globalQuery}
                    pageSize={pageSize}
                  />
                )}
                {activeSection === "health" && (
                  <AdminSystemHealthSection health={filteredBundle.systemHealth} />
                )}
                {activeSection === "settings" && (
                  <AdminSettingsSection
                    adminName={adminName}
                    adminEmail={adminEmail}
                    adminIdentity={filteredBundle.adminIdentity}
                    defaultCurrency={displayCurrency}
                    pageSize={pageSize}
                    autoRefreshSeconds={autoRefreshSeconds}
                    themeMode={themeMode}
                    sessionStartedAt={sessionStartedAt}
                    onSaveSettings={(next) => {
                      setCustomAdminName(next.adminName);
                      setCustomAdminEmail(next.adminEmail);
                      setDisplayCurrency(next.defaultCurrency);
                      setPageSize(next.pageSize);
                      setAutoRefreshSeconds(next.autoRefreshSeconds);
                      setThemeMode(next.themeMode);
                    }}
                    onAdminSignOut={handleAdminSignOut}
                  />
                )}
              </>
            )}
          </main>
        </div>
      </div>

      <UserDetailDrawer
        user={selectedUser}
        displayCurrency={displayCurrency}
        bookings={bundle?.bookings || []}
        itineraries={bundle?.itineraries || []}
        wishlists={bundle?.wishlists || []}
        onClose={() => setSelectedUserId(null)}
        onUserAction={handleUserAction}
      />

      <AdminConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ""}
        description={pendingConfirm?.description || ""}
        confirmLabel={pendingConfirm?.confirmLabel || "Confirm"}
        tone={pendingConfirm?.tone || "danger"}
        isBusy={isMutating}
        onCancel={() => {
          if (!isMutating) setPendingConfirm(null);
        }}
        onConfirm={() => {
          if (!pendingConfirm) return;
          setIsMutating(true);
          void pendingConfirm
            .run()
            .then(async (msg) => {
              await loadSnapshot();
              setFeedback({ kind: "success", message: msg });
              setPendingConfirm(null);
            })
            .catch((err) => {
              setFeedback({
                kind: "error",
                message: err instanceof Error ? err.message : "Administrative action failed.",
              });
              setPendingConfirm(null);
            })
            .finally(() => {
              setIsMutating(false);
            });
        }}
      />
    </div>
  );
}
