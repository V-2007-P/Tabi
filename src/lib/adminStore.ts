"use client";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  (process.env.NODE_ENV === "production" ? "" : "http://localhost:8000");

export type AdminCurrency = "INR" | "USD";
export type DateRangePreset = "all" | "7d" | "30d" | "90d";
export type DataOrigin = "live" | "local" | "sample";

export interface AdminUserRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  country: string;
  countryFlag: string;
  emailVerified: boolean;
  accountStatus: "active" | "pending_verification" | "suspended" | "deleted";
  preferredCurrency: AdminCurrency;
  createdAt: string;
  lastLoginAt: string;
  lastActiveAt: string;
  loginHistory: { timestamp: string; device: string; location: string }[];
  aiChatCount: number;
  conversations: { threadId: string; summary: string; timestamp: string }[];
  recentlyViewed: string[];
  savedDestinations: string[];
  isAdmin?: boolean;
  deletedAt?: string | null;
  origin: DataOrigin;
}

export interface AdminBookingRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  stayId: string;
  staySlug: string;
  stayTitle: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  amount: number;
  currency: AdminCurrency;
  bookingStatus: "confirmed" | "completed" | "cancelled";
  paymentStatus: "paid" | "pending" | "refunded";
  createdAt: string;
  origin: DataOrigin;
}

export interface AdminItineraryRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  threadId: string;
  staySlug: string;
  stayTitle: string;
  destination: string;
  checkIn: string;
  checkOut: string;
  travellers: number;
  daysCount: number;
  days: { day: number; title: string; morning?: string; afternoon?: string; evening?: string }[];
  totalBudget: number;
  estimatedCost: number;
  currency: AdminCurrency;
  status: "Draft" | "Approved" | "Saved";
  dossierEmailStatus: "Sent" | "Pending" | "Not Sent";
  archivedAt?: string | null;
  createdAt: string;
  origin: DataOrigin;
}

export interface AdminWishlistRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  stayId: string;
  staySlug: string;
  stayTitle: string;
  location: string;
  pricePerNight: number;
  currency: AdminCurrency;
  addedAt: string;
  origin: DataOrigin;
}

export interface AdminStayRecord {
  id: string;
  slug: string;
  title: string;
  location: string;
  country: string;
  category: string;
  nightlyRate: number;
  currency: AdminCurrency;
  maxGuests: number;
  bedrooms?: number;
  bathrooms?: number;
  summary?: string;
  description?: string;
  amenities: string[];
  rating: number;
  coverImage: string;
  availabilityStatus: "available" | "unavailable";
  listingStatus: "published" | "draft";
  archivedAt?: string | null;
}

export interface AdminAuditLogRecord {
  id: string;
  adminUserId: string | null;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  result: "success" | "rejected" | "error";
  detail: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AdminIdentityInfo {
  id: string;
  email: string;
  fullName: string;
  allowlistCount: number;
  activeAdminCount: number;
}

export interface AdminAiThreadRecord {
  threadId: string;
  userName: string;
  phase: string;
  intent: string;
  status: "completed" | "active" | "failed";
  tokensEst: number;
  createdAt: string;
  origin: DataOrigin;
}

export interface AdminEmailLogRecord {
  id: string;
  recipientEmail: string;
  recipientName: string;
  emailType: "email_verification" | "password_reset" | "booking_confirmation" | "travel_dossier";
  subject: string;
  provider: "Resend" | "SMTP";
  status: "Delivered" | "Pending" | "Failed";
  attempts: number;
  errorCode: string | null;
  createdAt: string;
  origin: DataOrigin;
}

export interface AdminSystemHealth {
  fastapiStatus: "healthy" | "degraded" | "offline";
  uptimeSeconds: number;
  postgresConnected: boolean;
  pgvectorEnabled: boolean;
  staysCount: number;
  bookingsCount: number;
  itinerariesCount: number;
  usersCount: number;
  redisConnected: boolean;
  redisLatencyMs: number | null;
  emailProvider: string;
  emailConfigured: boolean;
  rpmUsed: number;
  rpmLimit: number;
  chatModel: string;
  transcribeModel: string;
  embeddingModel: string;
  maxInputTokens: number;
  maxOutputTokens: number;
  totalThreads: number;
  checkpointCount: number;
  workers: Record<string, { status?: string; running?: boolean; consecutive_failures?: number; last_error?: string | null }>;
}

export interface AdminSnapshotBundle {
  generatedAt: string;
  backendOnline: boolean;
  users: AdminUserRecord[];
  bookings: AdminBookingRecord[];
  itineraries: AdminItineraryRecord[];
  wishlists: AdminWishlistRecord[];
  stays: AdminStayRecord[];
  aiThreads: AdminAiThreadRecord[];
  emailLogs: AdminEmailLogRecord[];
  auditLogs: AdminAuditLogRecord[];
  adminIdentity?: AdminIdentityInfo;
  systemHealth: AdminSystemHealth;
}

const USD_TO_INR = 85;

const COUNTRY_FLAGS: Record<string, string> = {
  India: "🇮🇳",
  "United States": "🇺🇸",
  "United Kingdom": "🇬🇧",
  Singapore: "🇸🇬",
  UAE: "🇦🇪",
  Japan: "🇯🇵",
  France: "🇫🇷",
};

export function countryFlagFor(country: string): string {
  return COUNTRY_FLAGS[country] || "🌍";
}

export function convertForAdminDisplay(
  amount: number,
  fromCurrency: AdminCurrency | string,
  targetCurrency: AdminCurrency
): number {
  const from = (fromCurrency || "USD").toUpperCase() === "INR" ? "INR" : "USD";
  if (from === targetCurrency) return Math.round(amount);
  if (from === "USD" && targetCurrency === "INR") return Math.round(amount * USD_TO_INR);
  return Math.round(amount / USD_TO_INR);
}

export function formatAdminMoney(
  amount: number,
  sourceCurrency: AdminCurrency | string,
  displayCurrency: AdminCurrency
): string {
  const converted = convertForAdminDisplay(amount, sourceCurrency, displayCurrency);
  return new Intl.NumberFormat(displayCurrency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency: displayCurrency,
    maximumFractionDigits: 0,
  }).format(converted);
}

export function exportToCsv(filename: string, rows: Record<string, unknown>[]): void {
  if (typeof window === "undefined") return;
  if (!rows.length) {
    const blob = new Blob(["\uFEFFNo rows to export\n"], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  const headers = Object.keys(rows[0]);
  const escapeCell = (val: unknown): string => {
    const raw = val == null ? "" : String(val);
    if (/[",\n\r]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  };

  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => headers.map((h) => escapeCell(row[h])).join(",")),
  ];

  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function filterByDateRange<T>(
  items: T[],
  getDate: (item: T) => string | null | undefined,
  preset: DateRangePreset
): T[] {
  if (preset === "all") return items;
  const days = preset === "7d" ? 7 : preset === "30d" ? 30 : 90;
  const cutoff = Date.now() - days * 86400_000;
  return items.filter((item) => {
    const raw = getDate(item);
    if (!raw) return true;
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? true : ms >= cutoff;
  });
}

export function sortRecords<T>(
  items: T[],
  dir: "asc" | "desc",
  getValue: (item: T) => string | number
): T[] {
  return [...items].sort((a, b) => {
    const va = getValue(a);
    const vb = getValue(b);
    if (typeof va === "number" && typeof vb === "number") {
      return dir === "asc" ? va - vb : vb - va;
    }
    const cmp = String(va).localeCompare(String(vb));
    return dir === "asc" ? cmp : -cmp;
  });
}

export function paginateRecords<T>(
  items: T[],
  page: number,
  pageSize: number
): { slice: T[]; totalPages: number; safePage: number } {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    slice: items.slice(start, start + pageSize),
    totalPages,
    safePage,
  };
}

function safeReadLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86400_000).toISOString();
}

const SAMPLE_USERS: AdminUserRecord[] = [
  {
    id: "sample-u-1",
    fullName: "Aarav Mehta",
    email: "aarav.mehta@example.in",
    phone: "+91 98201 44120",
    country: "India",
    countryFlag: "🇮🇳",
    emailVerified: true,
    accountStatus: "active",
    preferredCurrency: "INR",
    createdAt: daysAgoIso(24),
    lastLoginAt: daysAgoIso(1),
    lastActiveAt: daysAgoIso(0),
    loginHistory: [
      { timestamp: daysAgoIso(1), device: "macOS · Safari", location: "Mumbai, IN" },
      { timestamp: daysAgoIso(6), device: "iOS · Mobile Web", location: "Mumbai, IN" },
    ],
    aiChatCount: 14,
    conversations: [
      { threadId: "sample-th-101", summary: "Udaipur lakeside haveli · ₹90,000 budget", timestamp: daysAgoIso(1) },
    ],
    recentlyViewed: ["Lake Pichola White Marble Haveli", "Morni Hills Pine Crest Retreat"],
    savedDestinations: ["Udaipur", "Manali"],
    origin: "sample",
  },
  {
    id: "sample-u-2",
    fullName: "Meera Nair",
    email: "meera.nair@example.in",
    phone: "+91 99450 88211",
    country: "India",
    countryFlag: "🇮🇳",
    emailVerified: true,
    accountStatus: "active",
    preferredCurrency: "INR",
    createdAt: daysAgoIso(16),
    lastLoginAt: daysAgoIso(2),
    lastActiveAt: daysAgoIso(2),
    loginHistory: [{ timestamp: daysAgoIso(2), device: "Windows · Chrome", location: "Bengaluru, IN" }],
    aiChatCount: 9,
    conversations: [
      { threadId: "sample-th-102", summary: "Coorg estate 4-day itinerary", timestamp: daysAgoIso(2) },
    ],
    recentlyViewed: ["Deodar Forest Glass Chalet"],
    savedDestinations: ["Manali", "Coorg"],
    origin: "sample",
  },
  {
    id: "sample-u-3",
    fullName: "Claire Laurent",
    email: "claire.laurent@example.com",
    phone: "+44 7700 900412",
    country: "United Kingdom",
    countryFlag: "🇬🇧",
    emailVerified: false,
    accountStatus: "pending_verification",
    preferredCurrency: "USD",
    createdAt: daysAgoIso(3),
    lastLoginAt: daysAgoIso(3),
    lastActiveAt: daysAgoIso(3),
    loginHistory: [{ timestamp: daysAgoIso(3), device: "macOS · Chrome", location: "London, UK" }],
    aiChatCount: 2,
    conversations: [],
    recentlyViewed: ["Stok Valley Mudbrick Sanctuary"],
    savedDestinations: ["Leh"],
    origin: "sample",
  },
  {
    id: "sample-u-4",
    fullName: "Rohan Kapoor",
    email: "rohan.kapoor@example.in",
    phone: "+91 98111 33409",
    country: "India",
    countryFlag: "🇮🇳",
    emailVerified: true,
    accountStatus: "deleted",
    preferredCurrency: "INR",
    createdAt: daysAgoIso(52),
    lastLoginAt: daysAgoIso(40),
    lastActiveAt: daysAgoIso(40),
    loginHistory: [],
    aiChatCount: 4,
    conversations: [],
    recentlyViewed: [],
    savedDestinations: [],
    origin: "sample",
  },
];

const SAMPLE_AI_THREADS: AdminAiThreadRecord[] = [
  {
    threadId: "sample-th-101",
    userName: "Aarav Mehta",
    phase: "plan",
    intent: "Udaipur · ₹90,000 total_trip · 4 days",
    status: "completed",
    tokensEst: 1840,
    createdAt: daysAgoIso(1),
    origin: "sample",
  },
  {
    threadId: "sample-th-102",
    userName: "Meera Nair",
    phase: "inspect",
    intent: "Manali · ₹54,700 accommodation_total · 3 nights",
    status: "completed",
    tokensEst: 1420,
    createdAt: daysAgoIso(2),
    origin: "sample",
  },
  {
    threadId: "sample-th-103",
    userName: "Guest Explorer",
    phase: "discover",
    intent: "Leh Ladakh · Voice STT lookup",
    status: "active",
    tokensEst: 910,
    createdAt: daysAgoIso(0),
    origin: "sample",
  },
];

const SAMPLE_EMAIL_LOGS: AdminEmailLogRecord[] = [
  {
    id: "sample-em-1",
    recipientEmail: "aarav.mehta@example.in",
    recipientName: "Aarav Mehta",
    emailType: "booking_confirmation",
    subject: "Booking Confirmed — Lake Pichola White Marble Haveli",
    provider: "Resend",
    status: "Delivered",
    attempts: 1,
    errorCode: null,
    createdAt: daysAgoIso(1),
    origin: "sample",
  },
  {
    id: "sample-em-2",
    recipientEmail: "meera.nair@example.in",
    recipientName: "Meera Nair",
    emailType: "travel_dossier",
    subject: "Your Tabi Trip Dossier — Deodar Forest Glass Chalet",
    provider: "Resend",
    status: "Delivered",
    attempts: 1,
    errorCode: null,
    createdAt: daysAgoIso(2),
    origin: "sample",
  },
  {
    id: "sample-em-3",
    recipientEmail: "claire.laurent@example.com",
    recipientName: "Claire Laurent",
    emailType: "email_verification",
    subject: "Verify your Tabi account",
    provider: "Resend",
    status: "Pending",
    attempts: 1,
    errorCode: null,
    createdAt: daysAgoIso(3),
    origin: "sample",
  },
];

export class AdminAccessError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AdminAccessError";
    this.status = status;
  }
}

export async function fetchAdminSnapshot(): Promise<AdminSnapshotBundle> {
  const res = await fetch(`${API_BASE_URL}/api/admin/snapshot`, {
    credentials: "include",
    cache: "no-store",
  });

  if (res.status === 401) {
    throw new AdminAccessError(401, "Authentication required to access the Admin Console.");
  }
  if (res.status === 403) {
    throw new AdminAccessError(
      403,
      "Administrator privileges are required for this account."
    );
  }
  if (!res.ok) {
    throw new AdminAccessError(res.status, `Admin telemetry unavailable (HTTP ${res.status}).`);
  }

  const apiData = (await res.json()) as Record<string, unknown>;
  const backendOnline = true;

  const staysRaw = Array.isArray(apiData?.stays) ? (apiData?.stays as Record<string, unknown>[]) : [];
  const stays: AdminStayRecord[] = staysRaw.map((s) => {
    const loc = String(s.location || "");
    const parts = loc.split(",").map((p) => p.trim()).filter(Boolean);
    return {
      id: String(s.id || ""),
      slug: String(s.slug || ""),
      title: String(s.title || ""),
      location: loc,
      country: parts[parts.length - 1] || "India",
      category: String(s.category || "Heritage"),
      nightlyRate: Number(s.nightly_rate_usd || 0),
      currency: String(s.currency || "USD").toUpperCase() === "INR" ? "INR" : "USD",
      maxGuests: Number(s.max_guests || 2),
      bedrooms: Number(s.bedrooms || 1),
      bathrooms: Number(s.bathrooms || 1),
      summary: String(s.summary || ""),
      description: String(s.description || ""),
      amenities: Array.isArray(s.amenities) ? s.amenities.map(String) : [],
      rating: Number(s.rating || 4.8),
      coverImage: String(s.cover_image || ""),
      availabilityStatus: s.availability_status === "unavailable" ? "unavailable" : "available",
      listingStatus: s.listing_status === "draft" ? "draft" : "published",
      archivedAt: s.archived_at ? String(s.archived_at) : null,
    };
  });

  // Users: Live DB + localStorage + Sample Telemetry
  const usersMap = new Map<string, AdminUserRecord>();
  const apiUsers = Array.isArray(apiData?.users) ? (apiData?.users as Record<string, unknown>[]) : [];
  for (const u of apiUsers) {
    const email = String(u.email || "").toLowerCase();
    const country = String(u.country || "India");
    usersMap.set(email || String(u.id), {
      id: String(u.id),
      fullName: String(u.full_name || "Tabi Member"),
      email,
      phone: String(u.phone || "—"),
      country,
      countryFlag: countryFlagFor(country),
      emailVerified: Boolean(u.email_verified),
      accountStatus: (u.account_status as AdminUserRecord["accountStatus"]) || "active",
      preferredCurrency: String(u.preferred_currency || "INR").toUpperCase() === "USD" ? "USD" : "INR",
      createdAt: String(u.created_at || daysAgoIso(1)),
      lastLoginAt: String(u.updated_at || u.created_at || daysAgoIso(0)),
      lastActiveAt: String(u.updated_at || daysAgoIso(0)),
      loginHistory: [{ timestamp: String(u.updated_at || daysAgoIso(0)), device: "Web Session", location: country }],
      aiChatCount: 0,
      conversations: [],
      recentlyViewed: [],
      savedDestinations: [],
      isAdmin: Boolean(u.is_admin),
      deletedAt: u.deleted_at ? String(u.deleted_at) : null,
      origin: "live",
    });
  }

  const localReg = safeReadLocalJson<Record<string, unknown>[]>("tabi_registered_users_v1", []);
  const localAuth = safeReadLocalJson<Record<string, unknown> | null>("tabi_auth_user_v1", null);
  for (const lu of [...localReg, ...(localAuth ? [localAuth] : [])]) {
    if (!lu || typeof lu !== "object") continue;
    const email = String(lu.email || "").toLowerCase();
    if (!email || usersMap.has(email)) continue;
    const country = String(lu.country || "India");
    usersMap.set(email, {
      id: String(lu.id || `local-${email}`),
      fullName: String(lu.fullName || lu.full_name || "Local Member"),
      email,
      phone: String(lu.phone || "—"),
      country,
      countryFlag: countryFlagFor(country),
      emailVerified: Boolean(lu.emailVerified ?? true),
      accountStatus: "active",
      preferredCurrency: String(lu.currencyCode || "INR").toUpperCase() === "USD" ? "USD" : "INR",
      createdAt: String(lu.createdAt || daysAgoIso(0)),
      lastLoginAt: daysAgoIso(0),
      lastActiveAt: daysAgoIso(0),
      loginHistory: [{ timestamp: daysAgoIso(0), device: "Browser localStorage", location: country }],
      aiChatCount: 1,
      conversations: [],
      recentlyViewed: [],
      savedDestinations: [],
      origin: "local",
    });
  }

  for (const su of SAMPLE_USERS) {
    if (!usersMap.has(su.email)) {
      usersMap.set(su.email, su);
    }
  }
  const users = Array.from(usersMap.values());

  // Bookings: Live DB + localStorage
  const bookingsMap = new Map<string, AdminBookingRecord>();
  const apiBookings = Array.isArray(apiData?.bookings) ? (apiData?.bookings as Record<string, unknown>[]) : [];
  for (const b of apiBookings) {
    const id = String(b.id || "");
    const statusRaw = String(b.status || "confirmed");
    const bookingStatus: AdminBookingRecord["bookingStatus"] =
      statusRaw === "cancelled" ? "cancelled" : statusRaw === "completed" ? "completed" : "confirmed";
    bookingsMap.set(id, {
      id,
      userId: String(b.user_id || b.guest_email || "guest"),
      userName: String(b.guest_name || "Guest"),
      userEmail: String(b.guest_email || "guest@tabi.travel"),
      stayId: String(b.stay_id || ""),
      staySlug: String(b.stay_slug || ""),
      stayTitle: String(b.stay_title || "Tabi Stay"),
      destination: String(b.location || "India"),
      checkIn: String(b.check_in || ""),
      checkOut: String(b.check_out || ""),
      guests: Number(b.guests || 2),
      nights: Number(b.nights || 1),
      amount: Number(b.total_price || 0),
      currency: String(b.currency || "USD").toUpperCase() === "INR" ? "INR" : "USD",
      bookingStatus,
      paymentStatus: bookingStatus === "cancelled" ? "refunded" : "paid",
      createdAt: String(b.created_at || daysAgoIso(0)),
      origin: "live",
    });
  }

  const localBookings = safeReadLocalJson<Record<string, unknown>[]>("tabi_user_bookings_v1", []);
  for (const lb of localBookings) {
    const id = String(lb.id || lb.bookingId || "");
    if (!id || bookingsMap.has(id)) continue;
    bookingsMap.set(id, {
      id,
      userId: String(lb.userId || "local-user"),
      userName: String(lb.guestName || localAuth?.fullName || "Local Traveller"),
      userEmail: String(lb.guestEmail || localAuth?.email || "local@tabi.travel"),
      stayId: String(lb.stayId || lb.staySlug || ""),
      staySlug: String(lb.staySlug || ""),
      stayTitle: String(lb.stayTitle || "Tabi Sanctuary"),
      destination: String(lb.location || "India"),
      checkIn: String(lb.checkIn || ""),
      checkOut: String(lb.checkOut || ""),
      guests: Number(lb.guests || 2),
      nights: Number(lb.nights || 3),
      amount: Number(lb.totalPrice || 540),
      currency: String(lb.currency || "USD").toUpperCase() === "INR" ? "INR" : "USD",
      bookingStatus: lb.status === "cancelled" ? "cancelled" : "confirmed",
      paymentStatus: lb.status === "cancelled" ? "refunded" : "paid",
      createdAt: String(lb.createdAt || daysAgoIso(1)),
      origin: "local",
    });
  }
  const bookings = Array.from(bookingsMap.values());

  // Itineraries: Live DB + localStorage
  const itinMap = new Map<string, AdminItineraryRecord>();
  const apiItins = Array.isArray(apiData?.itineraries) ? (apiData?.itineraries as Record<string, unknown>[]) : [];
  const usersById = new Map(users.map((u) => [u.id, u]));
  for (const it of apiItins) {
    const id = String(it.id || "");
    const u = it.user_id ? usersById.get(String(it.user_id)) : undefined;
    const daysArr = Array.isArray(it.days) ? (it.days as AdminItineraryRecord["days"]) : [];
    const est = Number(it.estimated_budget || 0);
    itinMap.set(id, {
      id,
      userId: String(it.user_id || "guest"),
      userName: u?.fullName || "Tabi Concierge User",
      userEmail: u?.email || "concierge@tabi.travel",
      threadId: String(it.thread_id || "—"),
      staySlug: String(it.stay_slug || ""),
      stayTitle: String(it.stay_title || "Curated Stay"),
      destination: String(it.destination || "India"),
      checkIn: String(it.check_in || "Flexible"),
      checkOut: String(it.check_out || "Flexible"),
      travellers: Number(it.travellers || 2),
      daysCount: daysArr.length || 3,
      days: daysArr,
      totalBudget: est,
      estimatedCost: est,
      currency: String(it.currency || "USD").toUpperCase() === "INR" ? "INR" : "USD",
      status: "Saved",
      dossierEmailStatus: it.email_sent ? "Sent" : "Not Sent",
      archivedAt: it.archived_at ? String(it.archived_at) : null,
      createdAt: String(it.created_at || daysAgoIso(1)),
      origin: "live",
    });
  }
  const localItins = safeReadLocalJson<Record<string, unknown>[]>("tabi_saved_itineraries_v1", []);
  for (const li of localItins) {
    const id = String(li.id || "");
    if (!id || itinMap.has(id)) continue;
    const daysArr = Array.isArray(li.days) ? (li.days as AdminItineraryRecord["days"]) : [];
    const est = Number(li.estimatedBudget || li.estimated_budget || 850);
    itinMap.set(id, {
      id,
      userId: "local-user",
      userName: String(localAuth?.fullName || "Local Traveller"),
      userEmail: String(localAuth?.email || "local@tabi.travel"),
      threadId: String(li.threadId || "local-thread"),
      staySlug: String(li.staySlug || ""),
      stayTitle: String(li.stayTitle || "Tabi Sanctuary"),
      destination: String(li.destination || li.location || "India"),
      checkIn: String(li.checkIn || "Flexible"),
      checkOut: String(li.checkOut || "Flexible"),
      travellers: Number(li.travellers || 2),
      daysCount: daysArr.length || 3,
      days: daysArr,
      totalBudget: est,
      estimatedCost: est,
      currency: "USD",
      status: "Saved",
      dossierEmailStatus: "Not Sent",
      createdAt: String(li.createdAt || daysAgoIso(1)),
      origin: "local",
    });
  }
  const itineraries = Array.from(itinMap.values());

  // Wishlists: Live DB + localStorage
  const wishlists: AdminWishlistRecord[] = [];
  const apiWishes = Array.isArray(apiData?.wishlists) ? (apiData?.wishlists as Record<string, unknown>[]) : [];
  for (const w of apiWishes) {
    const u = usersById.get(String(w.user_id || ""));
    wishlists.push({
      id: `${w.user_id}-${w.stay_id}`,
      userId: String(w.user_id || ""),
      userName: u?.fullName || "Tabi Member",
      userEmail: u?.email || "member@tabi.travel",
      stayId: String(w.stay_id || ""),
      staySlug: String(w.stay_slug || ""),
      stayTitle: String(w.stay_title || "Tabi Stay"),
      location: String(w.location || "India"),
      pricePerNight: Number(w.price_per_night || 0),
      currency: String(w.currency || "USD").toUpperCase() === "INR" ? "INR" : "USD",
      addedAt: String(w.created_at || daysAgoIso(1)),
      origin: "live",
    });
  }
  const localSavedSlugs = safeReadLocalJson<string[]>("tabi_saved_stays_v1", []);
  for (const slug of localSavedSlugs) {
    const matched = stays.find((s) => s.slug === slug || s.id === slug);
    wishlists.push({
      id: `local-${slug}`,
      userId: "local-user",
      userName: String(localAuth?.fullName || "Local Traveller"),
      userEmail: String(localAuth?.email || "local@tabi.travel"),
      stayId: matched?.id || slug,
      staySlug: matched?.slug || slug,
      stayTitle: matched?.title || slug,
      location: matched?.location || "India",
      pricePerNight: matched?.nightlyRate || 185,
      currency: matched?.currency || "USD",
      addedAt: daysAgoIso(0),
      origin: "local",
    });
  }

  // AI Threads: Live DB + Sample Telemetry
  const aiStatsRaw = (apiData?.ai_stats as Record<string, unknown> | undefined) || {};
  const recentThreads = Array.isArray(aiStatsRaw.recent_threads)
    ? (aiStatsRaw.recent_threads as Record<string, unknown>[])
    : [];
  const aiThreads: AdminAiThreadRecord[] = [
    ...recentThreads.map((t) => {
      const u = t.user_id ? usersById.get(String(t.user_id)) : undefined;
      return {
        threadId: String(t.thread_id || ""),
        userName: u?.fullName || "Guest Session",
        phase: "active",
        intent: "Live LangGraph Checkpoint Thread",
        status: "completed" as const,
        tokensEst: 1250,
        createdAt: String(t.created_at || daysAgoIso(0)),
        origin: "live" as const,
      };
    }),
    ...SAMPLE_AI_THREADS,
  ];

  // Email Logs: Live Outbox + Sample Telemetry
  const apiEmails = Array.isArray(apiData?.email_logs) ? (apiData?.email_logs as Record<string, unknown>[]) : [];
  const emailLogs: AdminEmailLogRecord[] = [
    ...apiEmails.map((e) => {
      const st = String(e.status || "pending");
      const mappedStatus: AdminEmailLogRecord["status"] =
        st === "sent" ? "Delivered" : st === "failed" ? "Failed" : "Pending";
      return {
        id: String(e.id || ""),
        recipientEmail: String(e.recipient_email || ""),
        recipientName: String(e.recipient_name || "Recipient"),
        emailType: (e.email_type as AdminEmailLogRecord["emailType"]) || "email_verification",
        subject: `Tabi ${String(e.email_type || "notification").replace(/_/g, " ")}`,
        provider: "Resend" as const,
        status: mappedStatus,
        attempts: Number(e.attempt_count || 0),
        errorCode: e.last_error_code ? String(e.last_error_code) : null,
        createdAt: String(e.created_at || daysAgoIso(0)),
        origin: "live" as const,
      };
    }),
    ...SAMPLE_EMAIL_LOGS,
  ];

  const healthRaw = (apiData?.system_health as Record<string, unknown> | undefined) || {};
  const systemHealth: AdminSystemHealth = {
    fastapiStatus: backendOnline
      ? healthRaw.fastapi_status === "degraded"
        ? "degraded"
        : "healthy"
      : "offline",
    uptimeSeconds: Number(healthRaw.uptime_seconds || 0),
    postgresConnected: Boolean(healthRaw.postgres_connected),
    pgvectorEnabled: Boolean(healthRaw.pgvector_enabled),
    staysCount: Number(healthRaw.stays_count || stays.length),
    bookingsCount: Number(healthRaw.bookings_count || bookings.length),
    itinerariesCount: Number(healthRaw.itineraries_count || itineraries.length),
    usersCount: Number(healthRaw.users_count || users.length),
    redisConnected: Boolean(healthRaw.redis_connected),
    redisLatencyMs: healthRaw.redis_latency_ms != null ? Number(healthRaw.redis_latency_ms) : null,
    emailProvider: String(healthRaw.email_provider || "Resend"),
    emailConfigured: Boolean(healthRaw.email_configured),
    rpmUsed: Number(aiStatsRaw.rpm_used || 0),
    rpmLimit: Number(aiStatsRaw.rpm_limit || 12),
    chatModel: String(aiStatsRaw.chat_model || "gemini-3.5-flash-lite"),
    transcribeModel: String(aiStatsRaw.transcribe_model || "gemini-3.5-transcribe"),
    embeddingModel: String(aiStatsRaw.embedding_model || "gemini-embedding-001"),
    maxInputTokens: Number(aiStatsRaw.max_input_tokens || 2400),
    maxOutputTokens: Number(aiStatsRaw.max_output_tokens || 650),
    totalThreads: Number(aiStatsRaw.total_threads || aiThreads.length),
    checkpointCount: Number(aiStatsRaw.checkpoint_count || 0),
    workers: (healthRaw.workers as AdminSystemHealth["workers"]) || {},
  };

  const apiAuditLogs = Array.isArray(apiData?.audit_logs)
    ? (apiData?.audit_logs as Record<string, unknown>[])
    : [];
  const auditLogs: AdminAuditLogRecord[] = apiAuditLogs.map((a) => ({
    id: String(a.id || ""),
    adminUserId: a.admin_user_id ? String(a.admin_user_id) : null,
    adminEmail: String(a.admin_email || ""),
    action: String(a.action || ""),
    targetType: String(a.target_type || ""),
    targetId: String(a.target_id || ""),
    result:
      a.result === "rejected"
        ? "rejected"
        : a.result === "error"
        ? "error"
        : "success",
    detail: a.detail ? String(a.detail) : null,
    metadata:
      a.metadata && typeof a.metadata === "object"
        ? (a.metadata as Record<string, unknown>)
        : {},
    createdAt: String(a.created_at || daysAgoIso(0)),
  }));

  const adminIdRaw = apiData?.admin_identity as Record<string, unknown> | undefined;
  const adminIdentity: AdminIdentityInfo | undefined = adminIdRaw
    ? {
        id: String(adminIdRaw.id || ""),
        email: String(adminIdRaw.email || ""),
        fullName: String(adminIdRaw.full_name || "Admin"),
        allowlistCount: Number(adminIdRaw.allowlist_count || 0),
        activeAdminCount: Number(adminIdRaw.active_admin_count || 0),
      }
    : undefined;

  return {
    generatedAt: String(apiData?.generated_at || new Date().toISOString()),
    backendOnline,
    users,
    bookings,
    itineraries,
    wishlists,
    stays,
    aiThreads,
    emailLogs,
    auditLogs,
    adminIdentity,
    systemHealth,
  };
}

async function adminMutateJson<T>(path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    credentials: "include",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 || res.status === 403) {
    throw new AdminAccessError(res.status, String(data.detail || "Administrator authorization failed."));
  }
  if (!res.ok) {
    throw new Error(String(data.detail || `Request failed (HTTP ${res.status})`));
  }
  return data as T;
}

export async function adminUpdateUserStatus(
  userId: string,
  action: "suspend" | "reactivate" | "soft_delete" | "restore",
  confirm = true
): Promise<{ id: string; account_status: string; deleted_at: string | null }> {
  return adminMutateJson(`/api/admin/users/${encodeURIComponent(userId)}/status`, "PATCH", {
    action,
    confirm,
  });
}

export async function adminUpdateBookingStatus(
  bookingId: string,
  status: "confirmed" | "completed" | "cancelled",
  confirm = true
): Promise<{ id: string; status: string }> {
  return adminMutateJson(`/api/admin/bookings/${encodeURIComponent(bookingId)}/status`, "PATCH", {
    status,
    confirm,
  });
}

export interface AdminStayCreatePayload {
  title: string;
  slug: string;
  location: string;
  category: string;
  price_per_night: number;
  currency: AdminCurrency;
  max_guests: number;
  bedrooms: number;
  bathrooms: number;
  summary: string;
  description: string;
  amenities: string[];
  availability_status: "available" | "unavailable";
  listing_status: "published" | "draft";
}

export async function adminCreateStay(payload: AdminStayCreatePayload): Promise<{ id: string; slug: string }> {
  return adminMutateJson("/api/admin/stays", "POST", payload);
}

export async function adminUpdateStay(
  stayId: string,
  payload: Partial<AdminStayCreatePayload> & { archived?: boolean; confirm?: boolean }
): Promise<{ id: string }> {
  return adminMutateJson(`/api/admin/stays/${encodeURIComponent(stayId)}`, "PATCH", payload);
}

export async function adminArchiveItinerary(
  itineraryId: string,
  archived: boolean,
  confirm = true
): Promise<{ id: string; archived_at: string | null }> {
  return adminMutateJson(`/api/admin/itineraries/${encodeURIComponent(itineraryId)}/archive`, "PATCH", {
    archived,
    confirm,
  });
}

export async function adminRetryOutboxEmail(
  outboxId: string,
  confirm = true
): Promise<{ id: string; status: string; attempt_count: number; dispatched: boolean }> {
  return adminMutateJson(`/api/admin/email-logs/${encodeURIComponent(outboxId)}/retry`, "POST", {
    confirm,
  });
}
