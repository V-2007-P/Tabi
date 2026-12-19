import { STAY_LISTINGS } from "@/data/stays";
import type { ConfirmedBooking } from "@/components/stays/BookingSidebarCard";
import {
  getAgentThread,
  type BackendBookingOut,
  type BackendItineraryOut,
  type PriceInfo,
  type PriceSource,
} from "@/lib/tabiApi";

const BOOKINGS_STORAGE_KEY = "tabi_user_bookings_v1";
const CONFIRMED_BOOKING_KEY = "tabi_confirmed_booking_v1";
const ITINERARIES_STORAGE_KEY = "tabi_saved_itineraries_v1";
const PREFERENCES_STORAGE_KEY = "tabi_user_preferences_v1";
const THREAD_STORAGE_KEY = "tabi_agent_thread_v1";

export type DashboardBookingStatus = "confirmed" | "completed" | "cancelled";

export interface DashboardBooking {
  id: string;
  stayId: string;
  staySlug: string;
  stayTitle: string;
  location: string;
  heroImage: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  roomSummary: string;
  cleaningFeeUsd: number;
  serviceFeeUsd: number;
  totalUsd: number;
  currency?: string;
  priceSource?: PriceSource;
  cleaningFeeSource?: PriceSource;
  totalPriceInfo?: PriceInfo | null;
  status: DashboardBookingStatus;
  createdAt: string;
  isDemo?: boolean;
}

export interface SavedItineraryDay {
  day: number;
  title: string;
  morning: string;
  afternoon: string;
  evening: string;
}

export interface SavedItinerary {
  id: string;
  stayId: string;
  staySlug: string;
  stayTitle: string;
  destination: string;
  heroImage: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  daysCount: number;
  travellers: number;
  summary: string;
  days: SavedItineraryDay[];
  estimatedBudget?: number;
  currency?: string;
  accommodationCost?: number | null;
  accommodationPriceSource?: PriceSource;
  localSpendEstimate?: number | null;
  localSpendPriceSource?: PriceSource;
  totalPriceInfo?: PriceInfo | null;
  updatedAt: string;
  isDemo?: boolean;
}

export interface UserPreferences {
  bookingConfirmations: boolean;
  aiItineraryDigests: boolean;
  editorialDispatches: boolean;
  profileVisibility: boolean;
  personalizedAi: boolean;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  bookingConfirmations: true,
  aiItineraryDigests: true,
  editorialDispatches: false,
  profileVisibility: true,
  personalizedAi: true,
};

export {
  formatMoney,
  formatPriceDisplay,
  formatPriceSourceTag,
} from "@/lib/priceFormat";

const SAMPLE_BOOKINGS: DashboardBooking[] = [
  {
    id: "TB-9041A2",
    stayId: "stay-03",
    staySlug: "south-goa-sunset-cove-sanctuary",
    stayTitle: "Sunset Cove Sanctuary",
    location: "Agonda, South Goa, India",
    heroImage: "/images/dest-beach.jpg",
    checkIn: "2027-01-18",
    checkOut: "2027-01-21",
    nights: 3,
    guests: 2,
    roomSummary: "1× Entire Property",
    cleaningFeeUsd: 45,
    serviceFeeUsd: 40,
    totalUsd: 580,
    status: "confirmed",
    createdAt: "2026-12-10T09:30:00Z",
    isDemo: true,
  },
  {
    id: "TB-7814C9",
    stayId: "stay-07",
    staySlug: "manali-himalayan-cedar-chalet",
    stayTitle: "Himalayan Cedar Chalet",
    location: "Old Manali, Himachal Pradesh, India",
    heroImage: "/images/stay-alpine-interior.jpg",
    checkIn: "2026-10-12",
    checkOut: "2026-10-15",
    nights: 3,
    guests: 2,
    roomSummary: "1× Entire Property",
    cleaningFeeUsd: 45,
    serviceFeeUsd: 34,
    totalUsd: 499,
    status: "completed",
    createdAt: "2026-09-20T14:15:00Z",
    isDemo: true,
  },
  {
    id: "TB-6620F1",
    stayId: "stay-01",
    staySlug: "uluwatu-cliffside-oceanfront-villa",
    stayTitle: "Cliffside Oceanfront Villa",
    location: "Uluwatu, Bali, Indonesia",
    heroImage: "/images/stay-bali-villa.jpg",
    checkIn: "2026-11-04",
    checkOut: "2026-11-07",
    nights: 3,
    guests: 4,
    roomSummary: "1× Entire Property",
    cleaningFeeUsd: 45,
    serviceFeeUsd: 58,
    totalUsd: 823,
    status: "cancelled",
    createdAt: "2026-10-01T11:00:00Z",
    isDemo: true,
  },
];

const SAMPLE_ITINERARIES: SavedItinerary[] = [
  {
    id: "itin-sample-goa",
    stayId: "stay-03",
    staySlug: "south-goa-sunset-cove-sanctuary",
    stayTitle: "Sunset Cove Sanctuary",
    destination: "Agonda, South Goa, India",
    heroImage: "/images/dest-beach.jpg",
    checkIn: "2027-01-18",
    checkOut: "2027-01-21",
    nights: 3,
    daysCount: 4,
    travellers: 2,
    summary:
      "Slow coastal mornings on Agonda beach, backwater kayaking, and Cabo de Rama golden-hour viewpoints.",
    days: [
      {
        day: 1,
        title: "Arrival & Agonda Shoreline",
        morning: "Arrive via Dabolim / Manohar International and settle into the palm garden cottage.",
        afternoon: "Barefoot walk along Agonda crescent beach and fresh Konkan lunch.",
        evening: "Sunset hammocks on the verandah and coastal seafood dinner.",
      },
      {
        day: 2,
        title: "Butterfly Beach & Backwaters",
        morning: "Guided kayak paddle to Butterfly Beach before midday sun.",
        afternoon: "Creative recharge in the garden studio with 150 Mbps fiber.",
        evening: "Cabo de Rama Fort cliffside sunset overlook.",
      },
      {
        day: 3,
        title: "Palolem Birding & Local Markets",
        morning: "Early morning backwater birding excursion near Palolem.",
        afternoon: "Restorative yoga deck session and spice-farm tasting.",
        evening: "Farewell candlelit dinner by the palms.",
      },
    ],
    updatedAt: "2026-12-11T10:00:00Z",
    isDemo: true,
  },
  {
    id: "itin-sample-manali",
    stayId: "stay-07",
    staySlug: "manali-himalayan-cedar-chalet",
    stayTitle: "Himalayan Cedar Chalet",
    destination: "Old Manali, Himachal Pradesh, India",
    heroImage: "/images/stay-alpine-interior.jpg",
    checkIn: "2027-02-14",
    checkOut: "2027-02-17",
    nights: 3,
    daysCount: 4,
    travellers: 4,
    summary:
      "Apple-orchard mornings, Jogini pine trail, and fireside evenings beside the Bukhari stove.",
    days: [
      {
        day: 1,
        title: "Orchard Check-In & Old Manali",
        morning: "Settle into the deodar-wood chalet with herbal mountain tea.",
        afternoon: "Old Manali artisan café hop along the Beas river.",
        evening: "Wood-fired Bukhari hearth evening and Himachali dinner.",
      },
      {
        day: 2,
        title: "Jogini Waterfall Pine Hike",
        morning: "Guided pine-forest trail to Jogini Waterfall.",
        afternoon: "Attic workspace recharge overlooking snow-dusted ridges.",
        evening: "Stargazing from the orchard balcony.",
      },
      {
        day: 3,
        title: "Solang Ridge & Farewell",
        morning: "Morning drive to Solang Valley ridge viewpoints.",
        afternoon: "Local cedar craft shopping and quiet reading.",
        evening: "Warm apple-cider supper at the chalet.",
      },
    ],
    updatedAt: "2026-12-12T12:00:00Z",
    isDemo: true,
  },
];

export function mapBackendBookingToDashboard(
  item: BackendBookingOut
): DashboardBooking {
  const catalogStay = STAY_LISTINGS.find(
    (s) => s.id === item.stay_id || (item.stay?.slug && s.slug === item.stay.slug)
  );
  const rooms = Array.isArray(item.rooms) ? item.rooms : [];
  const totalUnits = rooms.reduce((sum, r) => sum + (r.units_booked || 0), 0);
  const roomSummary =
    totalUnits > 0
      ? rooms.length > 1
        ? `${totalUnits}× Rooms (${rooms.length} types)`
        : `${totalUnits}× Sanctuary Room${totalUnits > 1 ? "s" : ""}`
      : "1× Sanctuary Stay";

  const todayIso = new Date().toISOString().slice(0, 10);
  let status: DashboardBookingStatus = "confirmed";
  if (item.status === "cancelled") {
    status = "cancelled";
  } else if (item.check_out < todayIso) {
    status = "completed";
  }

  return {
    id: item.id,
    stayId: item.stay_id,
    staySlug: item.stay?.slug || catalogStay?.slug || item.stay_id,
    stayTitle: item.stay?.title || catalogStay?.title || "Tabi Sanctuary",
    location: item.stay?.location || catalogStay?.location || "India",
    heroImage:
      item.stay?.hero_image ||
      catalogStay?.heroImage ||
      "/images/dest-beach.jpg",
    checkIn: item.check_in,
    checkOut: item.check_out,
    nights: item.nights,
    guests: item.guests,
    roomSummary,
    cleaningFeeUsd: item.cleaning_fee_snapshot,
    serviceFeeUsd: item.service_fee_snapshot,
    totalUsd: item.total_price,
    currency: item.currency || "USD",
    priceSource: item.price_source || "demo",
    cleaningFeeSource: item.cleaning_fee_source || "demo",
    totalPriceInfo: item.total_price_info ?? null,
    status,
    createdAt: item.created_at,
    isDemo: false,
  };
}

export function mapBackendItineraryToSaved(
  item: BackendItineraryOut
): SavedItinerary {
  const catalogStay = STAY_LISTINGS.find(
    (s) => s.id === item.stay_id || (item.stay?.slug && s.slug === item.stay.slug)
  );
  const days: SavedItineraryDay[] = Array.isArray(item.days)
    ? item.days.map((d, idx) => ({
        day: Number(d?.day || idx + 1),
        title: String(d?.title || `Day ${idx + 1}`),
        morning: String(d?.morning || ""),
        afternoon: String(d?.afternoon || ""),
        evening: String(d?.evening || ""),
      }))
    : [];

  let nights = Math.max(1, days.length);
  if (item.check_in && item.check_out) {
    const start = Date.parse(`${item.check_in}T00:00:00Z`);
    const end = Date.parse(`${item.check_out}T00:00:00Z`);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      nights = Math.max(1, Math.round((end - start) / 86400000));
    }
  }
  const daysCount = days.length > 0 ? days.length : nights + 1;

  const fallbackSummary = days[0]?.title
    ? `${days[0].title}${days[0].morning ? ` — ${days[0].morning}` : ""}`
    : "Curated sanctuary itinerary.";

  return {
    id: item.id,
    stayId: item.stay_id,
    staySlug: item.stay?.slug || catalogStay?.slug || item.stay_id,
    stayTitle:
      item.title || item.stay?.title || catalogStay?.title || "Tabi Sanctuary",
    destination: item.stay?.location || catalogStay?.location || "India",
    heroImage:
      item.stay?.hero_image ||
      catalogStay?.heroImage ||
      "/images/dest-beach.jpg",
    checkIn: item.check_in || "Flexible",
    checkOut: item.check_out || "Flexible",
    nights,
    daysCount,
    travellers: item.travellers ?? 2,
    summary: item.summary || fallbackSummary,
    days,
    estimatedBudget: item.estimated_budget,
    currency: item.currency || "USD",
    accommodationCost: item.accommodation_cost ?? null,
    accommodationPriceSource: item.accommodation_price_source || "demo",
    localSpendEstimate: item.local_spend_estimate ?? null,
    localSpendPriceSource: item.local_spend_price_source || "indicative",
    totalPriceInfo: item.total_price_info ?? null,
    updatedAt: item.updated_at,
    isDemo: false,
  };
}

export function readDashboardBookings(): DashboardBooking[] {
  if (typeof window === "undefined") return SAMPLE_BOOKINGS;
  try {
    let list: DashboardBooking[];
    const raw = window.localStorage.getItem(BOOKINGS_STORAGE_KEY);
    if (!raw) {
      list = [...SAMPLE_BOOKINGS];
      window.localStorage.setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(list));
    } else {
      const parsed = JSON.parse(raw);
      list = Array.isArray(parsed) ? (parsed as DashboardBooking[]) : [...SAMPLE_BOOKINGS];
    }

    // Merge live confirmed booking from BookingSidebarCard if not already ingested
    const liveRaw = window.localStorage.getItem(CONFIRMED_BOOKING_KEY);
    if (liveRaw) {
      const live = JSON.parse(liveRaw) as ConfirmedBooking;
      if (live && live.bookingId) {
        const refId = live.bookingId.slice(0, 8).toUpperCase();
        const exists = list.some(
          (b) => b.id === live.bookingId || b.id === refId || b.id === `#${refId}`
        );
        if (!exists) {
          const stayMeta = STAY_LISTINGS.find((s) => s.id === live.stayId);
          const roomSummary =
            live.rooms && live.rooms.length > 0
              ? live.rooms.map((r) => `${r.unitsBooked}× ${r.name}`).join(", ")
              : "1× Entire Property";
          const ingested: DashboardBooking = {
            id: refId,
            stayId: live.stayId,
            staySlug: live.staySlug,
            stayTitle: live.stayTitle,
            location: live.location,
            heroImage: stayMeta?.heroImage || "/images/dest-beach.jpg",
            checkIn: live.checkIn,
            checkOut: live.checkOut,
            nights: live.nights,
            guests: live.guests,
            roomSummary,
            cleaningFeeUsd: live.cleaningFee ?? 45,
            serviceFeeUsd: live.serviceFee ?? 0,
            totalUsd: live.totalPrice,
            status: "confirmed",
            createdAt: live.reservedAt,
            isDemo: false,
          };
          list = [ingested, ...list];
          window.localStorage.setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(list));
        }
      }
    }
    return list;
  } catch {
    return SAMPLE_BOOKINGS;
  }
}

export function cancelDashboardBooking(bookingId: string): DashboardBooking[] {
  if (typeof window === "undefined") return SAMPLE_BOOKINGS;
  const current = readDashboardBookings();
  const next = current.map((b) =>
    b.id === bookingId ? { ...b, status: "cancelled" as const } : b
  );
  try {
    window.localStorage.setItem(BOOKINGS_STORAGE_KEY, JSON.stringify(next));
    const liveRaw = window.localStorage.getItem(CONFIRMED_BOOKING_KEY);
    if (liveRaw) {
      const live = JSON.parse(liveRaw) as ConfirmedBooking;
      if (
        live?.bookingId &&
        (live.bookingId === bookingId ||
          live.bookingId.slice(0, 8).toUpperCase() === bookingId)
      ) {
        window.localStorage.removeItem(CONFIRMED_BOOKING_KEY);
      }
    }
    window.dispatchEvent(new Event("tabi:booking-updated"));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function readSavedItineraries(): SavedItinerary[] {
  if (typeof window === "undefined") return SAMPLE_ITINERARIES;
  try {
    const raw = window.localStorage.getItem(ITINERARIES_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(
        ITINERARIES_STORAGE_KEY,
        JSON.stringify(SAMPLE_ITINERARIES)
      );
      return [...SAMPLE_ITINERARIES];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as SavedItinerary[])
      : [...SAMPLE_ITINERARIES];
  } catch {
    return SAMPLE_ITINERARIES;
  }
}

export function saveItineraryRecord(updated: SavedItinerary): SavedItinerary[] {
  const current = readSavedItineraries();
  const exists = current.some((it) => it.id === updated.id);
  const next = exists
    ? current.map((it) => (it.id === updated.id ? updated : it))
    : [updated, ...current];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(ITINERARIES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export function deleteItineraryRecord(id: string): SavedItinerary[] {
  const next = readSavedItineraries().filter((it) => it.id !== id);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(ITINERARIES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

export async function hydrateItineraryFromConciergeThread(): Promise<
  SavedItinerary[]
> {
  if (typeof window === "undefined") return readSavedItineraries();
  try {
    const rawThread = window.localStorage.getItem(THREAD_STORAGE_KEY);
    if (!rawThread || !rawThread.startsWith("{")) return readSavedItineraries();
    const { threadId, threadToken } = JSON.parse(rawThread) as {
      threadId?: string;
      threadToken?: string;
    };
    if (!threadId || !threadToken) return readSavedItineraries();

    const snap = await getAgentThread(threadId, threadToken);
    if (!snap?.itinerary?.days || snap.itinerary.days.length === 0) {
      return readSavedItineraries();
    }

    const stayId = snap.itinerary.stay_id || snap.selected_stay?.id || "stay-07";
    const stayMeta = STAY_LISTINGS.find((s) => s.id === stayId);
    const syncedId = `concierge-${threadId.slice(0, 8)}`;

    const synced: SavedItinerary = {
      id: syncedId,
      stayId,
      staySlug: snap.selected_stay?.slug || stayMeta?.slug || "manali-himalayan-cedar-chalet",
      stayTitle: snap.itinerary.stay_title || snap.selected_stay?.title || stayMeta?.title || "Tabi Sanctuary",
      destination: snap.itinerary.location || snap.selected_stay?.location || stayMeta?.location || "India",
      heroImage: snap.selected_stay?.images?.hero || stayMeta?.heroImage || "/images/stay-alpine-interior.jpg",
      checkIn: String(snap.booking_draft?.check_in || "Flexible"),
      checkOut: String(snap.booking_draft?.check_out || "Flexible"),
      nights: snap.itinerary.days.length,
      daysCount: snap.itinerary.days.length + 1,
      travellers: Number(snap.booking_draft?.guests || 2),
      summary: `AI Concierge itinerary for ${snap.itinerary.stay_title || "your selected stay"}.`,
      days: snap.itinerary.days.map((d) => ({
        day: d.day,
        title: d.title,
        morning: d.morning,
        afternoon: d.afternoon,
        evening: d.evening,
      })),
      updatedAt: new Date().toISOString(),
      isDemo: false,
    };

    return saveItineraryRecord(synced);
  } catch {
    return readSavedItineraries();
  }
}

export function readUserPreferences(): UserPreferences {
  if (typeof window === "undefined") return DEFAULT_USER_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_PREFERENCES;
    return {
      ...DEFAULT_USER_PREFERENCES,
      ...(JSON.parse(raw) as Partial<UserPreferences>),
    };
  } catch {
    return DEFAULT_USER_PREFERENCES;
  }
}

export function writeUserPreferences(prefs: UserPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function openConciergeWithContext(prompt?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("tabi:open-concierge", { detail: { prompt } })
  );
}
