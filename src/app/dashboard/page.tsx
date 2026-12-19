"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Lock, Sparkles } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useSavedStays } from "@/context/SavedStaysContext";
import {
  UserDashboardShell,
  type DashboardTabId,
} from "@/components/dashboard/UserDashboardShell";
import { OverviewSection } from "@/components/dashboard/sections/OverviewSection";
import { BookingsSection } from "@/components/dashboard/sections/BookingsSection";
import { TripsSection } from "@/components/dashboard/sections/TripsSection";
import { WishlistSection } from "@/components/dashboard/sections/WishlistSection";
import { ProfileSection } from "@/components/dashboard/sections/ProfileSection";
import { SettingsSection } from "@/components/dashboard/sections/SettingsSection";
import { SupportSection } from "@/components/dashboard/sections/SupportSection";
import {
  cancelAccountBookingApi,
  createAccountItineraryApi,
  deleteAccountItineraryApi,
  fetchAccountBookingsApi,
  fetchAccountItinerariesApi,
  updateAccountItineraryApi,
  type BackendItineraryCreatePayload,
} from "@/lib/tabiApi";
import {
  mapBackendBookingToDashboard,
  mapBackendItineraryToSaved,
  type DashboardBooking,
  type SavedItinerary,
} from "@/lib/dashboardStore";

const VALID_TABS: DashboardTabId[] = [
  "overview",
  "bookings",
  "trips",
  "wishlist",
  "profile",
  "settings",
  "support",
];

function getInitialTab(): DashboardTabId {
  if (typeof window === "undefined") return "overview";
  const tabParam = new URLSearchParams(window.location.search).get("tab");
  if (tabParam && VALID_TABS.includes(tabParam as DashboardTabId)) {
    return tabParam as DashboardTabId;
  }
  return "overview";
}

const emptySubscribe = () => () => {};

export default function DashboardPage() {
  const { user, isAuthenticated, isAuthLoading, openAuthModal } = useAuth();
  const { savedCount } = useSavedStays();
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [activeTab, setActiveTab] = useState<DashboardTabId>(getInitialTab);
  const [bookings, setBookings] = useState<DashboardBooking[]>([]);
  const [isBookingsLoading, setIsBookingsLoading] = useState<boolean>(false);
  const [bookingsError, setBookingsError] = useState<string | null>(null);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);
  const [itineraries, setItineraries] = useState<SavedItinerary[]>([]);
  const [isItinerariesLoading, setIsItinerariesLoading] = useState<boolean>(false);
  const [itinerariesError, setItinerariesError] = useState<string | null>(null);
  const [savingItineraryId, setSavingItineraryId] = useState<string | null>(null);
  const [deletingItineraryId, setDeletingItineraryId] = useState<string | null>(null);
  const itinerarySeqRef = useRef(0);

  const loadBookings = useCallback(async () => {
    if (!isAuthenticated || !user?.id) {
      setBookings([]);
      setBookingsError(null);
      setIsBookingsLoading(false);
      return;
    }
    setIsBookingsLoading(true);
    setBookingsError(null);
    try {
      const res = await fetchAccountBookingsApi(50, 0);
      setBookings(res.items.map(mapBackendBookingToDashboard));
    } catch (err) {
      setBookings([]);
      setBookingsError(
        err instanceof Error ? err.message : "Unable to load your bookings."
      );
    } finally {
      setIsBookingsLoading(false);
    }
  }, [isAuthenticated, user?.id]);

  // Fetch authenticated user's real bookings and clear on logout/session-expiry/account switch
  useEffect(() => {
    let active = true;
    if (!isAuthenticated || !user?.id) {
      return () => {
        active = false;
      };
    }

    let cancelled = false;
    Promise.resolve().then(() => {
      if (!active || cancelled) return;
      setIsBookingsLoading(true);
      setBookingsError(null);
      return fetchAccountBookingsApi(50, 0)
        .then((res) => {
          if (!active || cancelled) return;
          setBookings(res.items.map(mapBackendBookingToDashboard));
        })
        .catch((err) => {
          if (!active || cancelled) return;
          setBookings([]);
          setBookingsError(
            err instanceof Error ? err.message : "Unable to load your bookings."
          );
        })
        .finally(() => {
          if (active && !cancelled) setIsBookingsLoading(false);
        });
    });

    return () => {
      active = false;
      cancelled = true;
    };
  }, [isAuthenticated, user?.id, user?.currencyCode]);

  const visibleBookings = isAuthenticated && user?.id ? bookings : [];

  // Sync bookings on custom booking-updated events
  useEffect(() => {
    const syncBookings = () => {
      void loadBookings();
    };

    window.addEventListener("tabi:booking-updated", syncBookings);

    return () => {
      window.removeEventListener("tabi:booking-updated", syncBookings);
    };
  }, [loadBookings]);

  const loadItineraries = useCallback(async () => {
    const seq = ++itinerarySeqRef.current;
    if (!isAuthenticated || !user?.id) {
      setItineraries([]);
      setItinerariesError(null);
      setIsItinerariesLoading(false);
      return;
    }
    setIsItinerariesLoading(true);
    setItinerariesError(null);
    try {
      const res = await fetchAccountItinerariesApi(50, 0);
      if (seq !== itinerarySeqRef.current) return;
      setItineraries(res.items.map(mapBackendItineraryToSaved));
    } catch (err) {
      if (seq !== itinerarySeqRef.current) return;
      setItineraries([]);
      setItinerariesError(
        err instanceof Error ? err.message : "Unable to load your itineraries."
      );
    } finally {
      if (seq === itinerarySeqRef.current) {
        setIsItinerariesLoading(false);
      }
    }
  }, [isAuthenticated, user?.id]);

  // Fetch authenticated user's real itineraries with stale-response protection
  useEffect(() => {
    const seq = ++itinerarySeqRef.current;
    let active = true;
    if (!isAuthenticated || !user?.id) {
      return () => {
        active = false;
      };
    }

    Promise.resolve().then(() => {
      if (!active || seq !== itinerarySeqRef.current) return;
      setIsItinerariesLoading(true);
      setItinerariesError(null);
      return fetchAccountItinerariesApi(50, 0)
        .then((res) => {
          if (!active || seq !== itinerarySeqRef.current) return;
          setItineraries(res.items.map(mapBackendItineraryToSaved));
        })
        .catch((err) => {
          if (!active || seq !== itinerarySeqRef.current) return;
          setItineraries([]);
          setItinerariesError(
            err instanceof Error
              ? err.message
              : "Unable to load your itineraries."
          );
        })
        .finally(() => {
          if (active && seq === itinerarySeqRef.current) {
            setIsItinerariesLoading(false);
          }
        });
    });

    return () => {
      active = false;
    };
  }, [isAuthenticated, user?.id, user?.currencyCode]);

  const visibleItineraries = isAuthenticated && user?.id ? itineraries : [];

  const handleCancelBooking = useCallback(async (bookingId: string) => {
    setCancellingBookingId(bookingId);
    setBookingsError(null);
    try {
      const updated = await cancelAccountBookingApi(bookingId);
      const mapped = mapBackendBookingToDashboard(updated);
      setBookings((prev) =>
        prev.map((item) => (item.id === bookingId ? mapped : item))
      );
    } catch (err) {
      setBookingsError(
        err instanceof Error ? err.message : "Unable to cancel booking."
      );
      throw err;
    } finally {
      setCancellingBookingId(null);
    }
  }, []);

  const handleCreateItinerary = useCallback(
    async (payload: BackendItineraryCreatePayload) => {
      setItinerariesError(null);
      const created = await createAccountItineraryApi(payload);
      const mapped = mapBackendItineraryToSaved(created);
      setItineraries((prev) => [mapped, ...prev]);
    },
    []
  );

  const handleSaveItinerary = useCallback(async (record: SavedItinerary) => {
    setSavingItineraryId(record.id);
    setItinerariesError(null);
    const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
    try {
      const updated = await updateAccountItineraryApi(record.id, {
        title: record.stayTitle.trim() || null,
        check_in: isoDateRe.test(record.checkIn) ? record.checkIn : null,
        check_out: isoDateRe.test(record.checkOut) ? record.checkOut : null,
        travellers: record.travellers,
        summary: record.summary.trim() || null,
        days: record.days,
      });
      const mapped = mapBackendItineraryToSaved(updated);
      setItineraries((prev) =>
        prev.map((item) => (item.id === record.id ? mapped : item))
      );
    } finally {
      setSavingItineraryId(null);
    }
  }, []);

  const handleDeleteItinerary = useCallback(async (itineraryId: string) => {
    setDeletingItineraryId(itineraryId);
    setItinerariesError(null);
    try {
      await deleteAccountItineraryApi(itineraryId);
      setItineraries((prev) => prev.filter((item) => item.id !== itineraryId));
    } finally {
      setDeletingItineraryId(null);
    }
  }, []);

  if (!isHydrated || isAuthLoading) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] px-4 py-20 text-[#1C1917]">
        <div className="mx-auto max-w-md animate-pulse rounded-3xl border border-[#E7E5E4] bg-white p-8">
          <div className="h-4 w-24 rounded-full bg-[#F3EFE8]" />
          <div className="mt-4 h-8 w-3/4 rounded-xl bg-[#F3EFE8]" />
          <div className="mt-3 h-4 w-full rounded-lg bg-[#F3EFE8]" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
        <header className="border-b border-[#E7E5E4] bg-[#FAF8F5]/90 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#57534E] transition-colors hover:text-[#1C1917]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Discovery
            </Link>
            <Link
              href="/"
              className="font-[family-name:var(--font-bebas)] text-2xl tracking-[0.14em] text-[#1C1917]"
            >
              TABI
            </Link>
            <div className="w-24" />
          </div>
        </header>

        <main className="mx-auto flex max-w-xl flex-col items-center justify-center px-4 py-20 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E7E5E4] bg-white shadow-sm">
            <Lock className="h-6 w-6 text-[#E84C3D]" aria-hidden="true" />
          </div>
          <p className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-[#E7E5E4] bg-white px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#78716C]">
            <Sparkles className="h-3 w-3 text-[#E84C3D]" aria-hidden="true" />
            Member Sanctuary
          </p>
          <h1 className="mt-4 font-[family-name:var(--font-jakarta)] text-3xl font-bold tracking-tight text-[#1C1917] sm:text-4xl">
            Sign in to access your Tabi Dashboard
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#57534E]">
            View your confirmed stays, customize saved AI itineraries, manage your
            wishlist, and tailor your preferred travel currency.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => openAuthModal("login", "/dashboard")}
              className="inline-flex items-center gap-2 rounded-full bg-[#E84C3D] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#D43E30] cursor-pointer"
            >
              Sign In to Continue
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => openAuthModal("signup", "/dashboard")}
              className="inline-flex items-center gap-2 rounded-full border border-[#E7E5E4] bg-white px-6 py-3 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#F3EFE8] cursor-pointer"
            >
              Create Account
            </button>
          </div>

          <Link
            href="/login?redirect=/dashboard"
            className="mt-5 text-xs font-medium text-[#78716C] underline underline-offset-4 hover:text-[#1C1917]"
          >
            Or open full-page sign in
          </Link>
        </main>
      </div>
    );
  }

  return (
    <UserDashboardShell
      user={user}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
    >
      {activeTab === "overview" && (
        <OverviewSection
          user={user}
          bookings={visibleBookings}
          wishlistCount={savedCount}
          itinerariesCount={visibleItineraries.length}
          onNavigateTab={setActiveTab}
          isLoading={isBookingsLoading}
          error={bookingsError}
        />
      )}
      {activeTab === "bookings" && (
        <BookingsSection
          user={user}
          bookings={visibleBookings}
          onCancelBooking={handleCancelBooking}
          isLoading={isBookingsLoading}
          error={bookingsError}
          onRetry={loadBookings}
          cancellingId={cancellingBookingId}
        />
      )}
      {activeTab === "trips" && (
        <TripsSection
          itineraries={visibleItineraries}
          onSaveItinerary={handleSaveItinerary}
          onCreateItinerary={handleCreateItinerary}
          onDeleteItinerary={handleDeleteItinerary}
          isLoading={isItinerariesLoading}
          error={itinerariesError}
          onRetry={loadItineraries}
          savingId={savingItineraryId}
          deletingId={deletingItineraryId}
        />
      )}
      {activeTab === "wishlist" && <WishlistSection user={user} />}
      {activeTab === "profile" && <ProfileSection user={user} />}
      {activeTab === "settings" && <SettingsSection user={user} />}
      {activeTab === "support" && <SupportSection />}
    </UserDashboardShell>
  );
}
