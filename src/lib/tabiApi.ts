import { STAY_LISTINGS, type StayCategory, type StayListing } from "@/data/stays";

import { getAudioFilenameForMime } from "@/lib/voiceUtils";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  (process.env.NODE_ENV === "production" ? "" : "http://localhost:8000");

export type PriceSource = "demo" | "indicative" | "actual";

export interface PriceInfo {
  native_amount: number;
  native_currency: string;
  price_source: PriceSource;
  display_amount: number;
  display_currency: string;
  is_converted: boolean;
  is_estimate: boolean;
  fx_rate_used?: number | null;
  fx_direction?: string | null;
  fx_provider?: string | null;
  fx_as_of?: string | null;
}

export interface BackendStay {
  id: string;
  slug: string;
  title: string;
  location: string;
  category: string;
  badge: string;
  price_per_night: number;
  currency?: string;
  price_source?: PriceSource;
  cleaning_fee_source?: PriceSource;
  price_info?: PriceInfo | null;
  rating: number;
  review_count: number;
  max_guests: number;
  bedrooms: number;
  bathrooms: number;
  summary: string;
  description: string;
  highlights: string[];
  amenities: string[];
  suggested_activities: Array<{
    title: string;
    distance: string;
    duration: string;
  }>;
  images: { hero?: string; gallery?: string[] };
  coordinates: { lat?: number; lng?: number };
  vibe_tags: string[];
  house_rules: string[];
  check_in_out: { checkIn?: string; checkOut?: string; cancellation?: string };
  host: { name?: string; role?: string; responseTime?: string; superhost?: boolean };
  budget_evaluation?: {
    nights?: number;
    accommodation_total?: number;
    cleaning_fee?: number;
    service_fee?: number;
    stay_currency?: string;
    fits_budget?: boolean;
    accommodation_price_info?: PriceInfo | null;
    overall_trip_price_info?: PriceInfo | null;
  } | null;
}

export function mapBackendStayToListing(stay: BackendStay): StayListing {
  const category = (
    stay.category === "Beach" || stay.category === "Alpine" || stay.category === "City"
      ? stay.category
      : "City"
  ) as StayCategory;

  const hero = stay.images?.hero || "/images/dest-beach.jpg";
  const gallery =
    Array.isArray(stay.images?.gallery) && stay.images.gallery.length > 0
      ? stay.images.gallery
      : [hero];

  return {
    id: stay.id,
    slug: stay.slug,
    title: stay.title,
    category,
    badge: stay.badge || category,
    location: stay.location,
    coordinates: {
      lat: Number(stay.coordinates?.lat ?? 0),
      lng: Number(stay.coordinates?.lng ?? 0),
    },
    pricePerNight: stay.price_per_night,
    currency: stay.currency || "USD",
    priceSource: stay.price_source || "demo",
    cleaningFeeSource: stay.cleaning_fee_source || "demo",
    priceInfo: stay.price_info ?? null,
    rating: stay.rating,
    reviewCount: stay.review_count,
    maxGuests: stay.max_guests,
    bedrooms: stay.bedrooms,
    bathrooms: stay.bathrooms,
    heroImage: hero,
    galleryImages: gallery,
    shortSummary: stay.summary,
    detailedDescription: stay.description,
    amenities: stay.amenities || [],
    highlights: stay.highlights || [],
    houseRules: stay.house_rules || [],
    checkInOut: {
      checkIn: stay.check_in_out?.checkIn || "2:00 PM",
      checkOut: stay.check_in_out?.checkOut || "11:00 AM",
      cancellation:
        stay.check_in_out?.cancellation ||
        "Flexible — free cancellation up to 48 hours prior",
    },
    host: {
      name: stay.host?.name || "Tabi Curator",
      role: stay.host?.role || "Local Host",
      responseTime: stay.host?.responseTime || "Within 30 mins",
      superhost: Boolean(stay.host?.superhost),
    },
    suggestedActivities: stay.suggested_activities || [],
    aiContextTags: stay.vibe_tags || [],
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 6000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchStays(params?: {
  category?: string;
  q?: string;
  sort?: string;
  currency?: string;
}): Promise<StayListing[]> {
  try {
    const qs = new URLSearchParams();
    if (params?.category && params.category !== "All") {
      qs.set("category", params.category);
    }
    if (params?.q) qs.set("q", params.q);
    if (params?.sort) qs.set("sort", params.sort);
    if (params?.currency) qs.set("currency", params.currency);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";

    const res = await fetchWithTimeout(`${API_BASE_URL}/api/stays${suffix}`, {
      credentials: "include",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { items: BackendStay[] };
    return data.items.map(mapBackendStayToListing);
  } catch {
    return STAY_LISTINGS;
  }
}

export async function fetchStayBySlug(
  slug: string,
  currency?: string
): Promise<StayListing | undefined> {
  try {
    const qs = currency ? `?currency=${encodeURIComponent(currency)}` : "";
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/stays/${encodeURIComponent(slug)}${qs}`,
      { credentials: "include" }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as BackendStay;
    return mapBackendStayToListing(data);
  } catch {
    return STAY_LISTINGS.find((s) => s.slug === slug);
  }
}

export interface RoomTypeAvailability {
  room_type_id: string;
  slug: string;
  name: string;
  description: string;
  is_entire_property: boolean;
  max_guests: number;
  total_units: number;
  booked_units: number;
  available_units: number;
  price_per_night: number;
  currency?: string;
  price_source?: PriceSource;
  price_info?: PriceInfo | null;
  subtotal: number;
  cleaning_fee: number;
  cleaning_fee_source?: PriceSource;
  service_fee: number;
  tax_amount?: number;
  total_price: number;
  total_price_info?: PriceInfo | null;
  amenities: string[];
}

export interface AvailabilityResult {
  available: boolean;
  stay_slug: string;
  check_in: string;
  check_out: string;
  nights: number;
  nightly_rate: number;
  currency?: string;
  price_source?: PriceSource;
  cleaning_fee: number;
  cleaning_fee_source?: PriceSource;
  service_fee: number;
  tax_amount?: number;
  total_price: number;
  nightly_rate_info?: PriceInfo | null;
  total_price_info?: PriceInfo | null;
  conflicting_ranges: Array<{ check_in: string; check_out: string; status: string }>;
  room_types: RoomTypeAvailability[];
}

export interface PricePreviewRequest {
  check_in: string;
  check_out: string;
  room_selections: BookingRoomSelectionPayload[];
  currency?: string;
}

export interface RoomPricePreviewItem {
  room_type_id: string;
  name: string;
  units: number;
  guests_allocated: number;
  nightly_rate: number;
  currency: string;
  price_source: PriceSource;
  price_info: PriceInfo;
}

export interface PricePreviewResponse {
  stay_slug: string;
  nights: number;
  currency: string;
  price_source: PriceSource;
  rooms: RoomPricePreviewItem[];
  subtotal: number;
  cleaning_fee: number;
  cleaning_fee_source: PriceSource;
  service_fee: number;
  tax_amount: number;
  total_price: number;
  subtotal_price_info: PriceInfo;
  cleaning_fee_price_info: PriceInfo;
  service_fee_price_info: PriceInfo;
  total_price_info: PriceInfo;
}

export async function checkStayAvailability(
  slug: string,
  checkIn: string,
  checkOut: string,
  currency?: string
): Promise<AvailabilityResult | null> {
  try {
    const qs = new URLSearchParams({ check_in: checkIn, check_out: checkOut });
    if (currency) qs.set("currency", currency);
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/stays/${encodeURIComponent(slug)}/availability?${qs.toString()}`,
      { credentials: "include" }
    );
    if (!res.ok) return null;
    return (await res.json()) as AvailabilityResult;
  } catch {
    return null;
  }
}

export async function previewStayPrice(
  slug: string,
  payload: PricePreviewRequest
): Promise<{ ok: true; data: PricePreviewResponse } | { ok: false; status: number; error: string }> {
  try {
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/stays/${encodeURIComponent(slug)}/price-preview`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      }
    );
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: typeof body?.detail === "string" ? body.detail : `HTTP ${res.status}`,
      };
    }
    return { ok: true, data: body as PricePreviewResponse };
  } catch {
    return { ok: false, status: 0, error: "Could not reach price preview service." };
  }
}

export interface BookingRoomSelectionPayload {
  room_type_id: string;
  units: number;
  guests_allocated: number;
}

export interface CreateBookingPayload {
  stay_id?: string;
  stay_slug?: string;
  guest_name: string;
  guest_email: string;
  check_in: string;
  check_out: string;
  guests: number;
  room_selections?: BookingRoomSelectionPayload[];
  idempotency_key?: string;
  display_currency?: string;
}

export interface BackendBookingRoomOut {
  id: string;
  room_type_id: string;
  units_booked: number;
  guests_allocated: number;
  nightly_rate_snapshot: number;
  currency?: string;
}

export interface BackendBookingStaySummary {
  id: string;
  slug: string;
  title: string;
  location: string;
  hero_image: string;
  price_per_night: number;
  currency?: string;
  price_source?: PriceSource;
}

export interface BackendBookingOut {
  id: string;
  stay_id: string;
  guest_name: string;
  guest_email: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  subtotal_snapshot?: number | null;
  cleaning_fee_snapshot: number;
  cleaning_fee_source?: PriceSource;
  service_fee_snapshot: number;
  tax_amount_snapshot?: number;
  total_price: number;
  currency?: string;
  price_source?: PriceSource;
  display_currency?: string | null;
  fx_rate_snapshot?: number | null;
  fx_provider?: string | null;
  fx_as_of?: string | null;
  display_total_snapshot?: number | null;
  total_price_info?: PriceInfo | null;
  status: string;
  idempotency_key?: string | null;
  access_token?: string | null;
  created_at: string;
  stay?: BackendBookingStaySummary | null;
  rooms?: BackendBookingRoomOut[];
}

export interface BackendBookingListOut {
  items: BackendBookingOut[];
  total: number;
}

export async function createBooking(
  payload: CreateBookingPayload,
  recoverySecret?: string | null
): Promise<{ ok: true; data: BackendBookingOut } | { ok: false; status: number; error: string }> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (recoverySecret) {
      headers["X-Tabi-Recovery-Secret"] = recoverySecret;
    }
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/bookings`,
      {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(payload),
      },
      8000
    );
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      return {
        ok: false,
        status: res.status,
        error: String((errBody as { detail?: string }).detail || `HTTP ${res.status}`),
      };
    }
    const data = (await res.json()) as BackendBookingOut;
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

export type AgentAction =
  | "select_stay"
  | "confirm_booking"
  | "approve_itinerary"
  | "send_email";

export interface AgentChatPayload {
  thread_id?: string | null;
  message: string;
  action?: AgentAction;
  stay_slug?: string;
  booking_params?: Record<string, unknown>;
  recipient_email?: string;
  days?: number;
  idempotency_key?: string;
}

export interface AgentItineraryDay {
  day: number;
  title: string;
  morning: string;
  afternoon: string;
  evening: string;
}

export interface AgentRoomCombination {
  label: string;
  total_units: number;
  total_capacity: number;
  total_nightly_rate: number;
  room_selections: Array<{
    room_type_id: string;
    name?: string;
    units: number;
    guests_allocated: number;
    price_per_night?: number;
  }>;
}

export interface AgentBookingDraft {
  stay_id?: string;
  stay_slug?: string;
  check_in?: string | null;
  check_out?: string | null;
  guests?: number;
  guest_name?: string | null;
  guest_email?: string | null;
  room_selections?: Array<{
    room_type_id: string;
    name?: string;
    units: number;
    guests_allocated: number;
    price_per_night?: number;
  }>;
  available_combinations?: AgentRoomCombination[];
  nights?: number | null;
  currency?: string;
  price_source?: PriceSource;
  cleaning_fee?: number;
  cleaning_fee_source?: PriceSource;
  service_fee?: number;
  tax_amount?: number;
  total_price?: number | null;
  total_price_info?: PriceInfo | null;
  available?: boolean | null;
  idempotency_key?: string;
  booking_id?: string | null;
  confirmed?: boolean;
  [key: string]: unknown;
}

export interface AgentStateSnapshot {
  thread_id: string;
  thread_token?: string | null;
  phase: "discover" | "inspect" | "plan" | "email";
  reply: string;
  show_stay_cards?: boolean;
  candidate_stays: BackendStay[];
  selected_stay: BackendStay | null;
  booking_draft: AgentBookingDraft | null;
  itinerary: {
    trip_id?: string;
    stay_id?: string;
    stay_title?: string;
    location?: string;
    check_in?: string | null;
    check_out?: string | null;
    guests?: number | null;
    days?: AgentItineraryDay[];
    currency?: string;
    accommodation_cost?: number | null;
    accommodation_currency?: string | null;
    accommodation_price_source?: PriceSource;
    local_spend_estimate?: number | null;
    local_spend_currency?: string | null;
    local_spend_price_source?: PriceSource;
    estimated_budget?: number;
    accommodation_price_info?: PriceInfo | null;
    local_spend_price_info?: PriceInfo | null;
    total_price_info?: PriceInfo | null;
    status?: "draft" | "modified" | "stale" | "approved";
    version?: number;
    saved_itinerary_id?: string | null;
    approved_at?: string | null;
    needs_reapproval?: boolean;
  } | null;
  email_status: {
    ready_to_send?: boolean;
    sent?: boolean;
    mode?: string;
    recipient_email?: string | null;
    subject?: string;
    html_preview?: string;
    error?: string;
  } | null;
  messages: Array<{ role: "user" | "assistant"; content: string; timestamp?: string }>;
}

export async function createAgentThread(
  clientRequestId?: string,
  recoverySecret?: string | null
): Promise<{ thread_id: string; thread_token: string } | null> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (recoverySecret) {
      headers["X-Tabi-Recovery-Secret"] = recoverySecret;
    }
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/agent/threads`,
      {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(
          clientRequestId ? { client_request_id: clientRequestId } : {}
        ),
      },
      8000
    );
    if (!res.ok) return null;
    return (await res.json()) as { thread_id: string; thread_token: string };
  } catch {
    return null;
  }
}

export async function sendAgentChat(
  payload: AgentChatPayload,
  threadToken?: string | null
): Promise<AgentStateSnapshot | null> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (threadToken) {
      headers["X-Tabi-Thread-Token"] = threadToken;
    }
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/agent/chat`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      },
      20000
    );
    if (!res.ok) return null;
    return (await res.json()) as AgentStateSnapshot;
  } catch {
    return null;
  }
}

export interface StreamAgentHandlers {
  onPhase?: (
    phase: AgentStateSnapshot["phase"],
    threadId: string,
    threadToken?: string
  ) => void;
  onStays?: (stays: BackendStay[]) => void;
  onBooking?: (data: {
    selected_stay: BackendStay | null;
    booking_draft: Record<string, unknown> | null;
  }) => void;
  onItinerary?: (itinerary: AgentStateSnapshot["itinerary"]) => void;
  onToken?: (text: string) => void;
  onDone?: (snapshot: AgentStateSnapshot) => void;
}

export async function streamAgentChat(
  payload: AgentChatPayload,
  handlers: StreamAgentHandlers,
  threadToken?: string | null
): Promise<AgentStateSnapshot | null> {
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (threadToken) {
      headers["X-Tabi-Thread-Token"] = threadToken;
    }
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/agent/stream`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      },
      45000
    );

    if (!res.ok || !res.body) return null;

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalSnapshot: AgentStateSnapshot | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() || "";

      for (const block of blocks) {
        const lines = block.split("\n");
        let eventName = "message";
        let dataRaw = "";

        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataRaw += line.slice(5).trim();
          }
        }

        if (!dataRaw) continue;
        const parsed = JSON.parse(dataRaw);

        if (eventName === "phase") {
          handlers.onPhase?.(parsed.phase, parsed.thread_id, parsed.thread_token);
        } else if (eventName === "stays") {
          handlers.onStays?.(parsed.stays || []);
        } else if (eventName === "booking") {
          handlers.onBooking?.(parsed);
        } else if (eventName === "itinerary") {
          handlers.onItinerary?.(parsed);
        } else if (eventName === "token") {
          handlers.onToken?.(parsed.text || "");
        } else if (eventName === "done") {
          finalSnapshot = parsed as AgentStateSnapshot;
          handlers.onDone?.(finalSnapshot);
        }
      }
    }

    return finalSnapshot;
  } catch {
    return null;
  }
}

export async function getAgentThread(
  threadId: string,
  threadToken?: string | null
): Promise<AgentStateSnapshot | null> {
  if (!threadToken) return null;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/agent/threads/${encodeURIComponent(threadId)}`,
      {
        headers: { "X-Tabi-Thread-Token": threadToken },
      }
    );
    if (!res.ok) return null;
    return (await res.json()) as AgentStateSnapshot;
  } catch {
    return null;
  }
}

export async function sendAgentReport(
  threadId: string,
  recipientEmail: string,
  threadToken?: string | null
): Promise<{
  thread_id: string;
  phase: string;
  email_status: AgentStateSnapshot["email_status"];
} | null> {
  if (!threadToken) return null;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/agent/threads/${encodeURIComponent(threadId)}/send-report`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Tabi-Thread-Token": threadToken,
        },
        body: JSON.stringify({ recipient_email: recipientEmail }),
      },
      12000
    );
    if (!res.ok) return null;
    return (await res.json()) as {
      thread_id: string;
      phase: string;
      email_status: AgentStateSnapshot["email_status"];
    };
  } catch {
    return null;
  }
}

export async function fetchDossierPreviewHtml(
  threadId: string,
  threadToken?: string | null
): Promise<string | null> {
  if (!threadToken) return null;
  try {
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/agent/threads/${encodeURIComponent(threadId)}/dossier-preview`,
      {
        headers: { "X-Tabi-Thread-Token": threadToken },
      }
    );
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export async function transcribeVoiceAudio(
  blob: Blob,
  language = "en"
): Promise<{
  transcript: string;
  mode: string;
  duration_ms: number;
  error?: string;
  error_code?: string;
} | null> {
  try {
    const formData = new FormData();
    const filename = getAudioFilenameForMime(blob.type);
    formData.append("file", blob, filename);
    formData.append("language", language);
    const res = await fetchWithTimeout(
      `${API_BASE_URL}/api/voice/transcribe`,
      {
        method: "POST",
        body: formData,
      },
      15000
    );
    if (!res.ok) {
      return {
        transcript: "",
        mode: "error",
        duration_ms: 0,
        error_code: `http_${res.status}`,
        error: "Transcription service returned an error. Please try again.",
      };
    }
    return (await res.json()) as {
      transcript: string;
      mode: string;
      duration_ms: number;
      error?: string;
      error_code?: string;
    };
  } catch {
    return {
      transcript: "",
      mode: "error",
      duration_ms: 0,
      error_code: "network_error",
      error: "Unable to reach transcription service. Please try again.",
    };
  }
}

export async function synthesizeVoiceSpeech(
  text: string,
  voiceStyle = "editorial"
): Promise<{ mode: string; text: string; voice_style: string } | null> {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/api/voice/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice_style: voiceStyle }),
    });
    if (!res.ok) return null;
    return (await res.json()) as {
      mode: string;
      text: string;
      voice_style: string;
    };
  } catch {
    return null;
  }
}

// ================= AUTHENTICATION APIs (Phase 1E.2) =================

export interface BackendUserOut {
  id: string;
  full_name: string;
  email: string;
  phone?: string | null;
  country: string;
  preferred_currency: string;
  email_verified: boolean;
  account_status: string;
  is_admin?: boolean;
  created_at: string;
}

export class AuthApiError extends Error {
  status: number;
  detail: string;
  isNetworkError: boolean;

  constructor(status: number, detail: string, isNetworkError = false) {
    super(detail);
    this.name = "AuthApiError";
    this.status = status;
    this.detail = detail;
    this.isNetworkError = isNetworkError;
  }
}

async function authFetchJson<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 10000
): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${API_BASE_URL}${path}`,
      {
        ...init,
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(init.headers || {}),
        },
      },
      timeoutMs
    );
  } catch {
    throw new AuthApiError(
      0,
      "Unable to reach authentication server. Please check your connection.",
      true
    );
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    let detail = `Request failed (HTTP ${res.status}).`;
    if (data && typeof data === "object") {
      const rec = data as { detail?: unknown; message?: unknown };
      if (typeof rec.detail === "string" && rec.detail.trim()) {
        detail = rec.detail;
      } else if (Array.isArray(rec.detail) && rec.detail.length > 0) {
        const first = rec.detail[0] as { msg?: unknown };
        if (typeof first?.msg === "string") {
          detail = first.msg.replace(/^Value error,\s*/i, "");
        }
      } else if (typeof rec.message === "string" && rec.message.trim()) {
        detail = rec.message;
      }
    }
    throw new AuthApiError(res.status, detail);
  }

  return data as T;
}

export async function signupApi(payload: {
  full_name: string;
  email: string;
  password: string;
  country: string;
  preferred_currency: string;
  phone?: string;
}): Promise<{ message: string; email_verification_required: boolean }> {
  return authFetchJson("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function verifyEmailApi(token: string): Promise<{
  verified: boolean;
  message: string;
}> {
  return authFetchJson("/api/auth/verify-email", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export async function resendVerificationApi(email: string): Promise<{
  message: string;
}> {
  return authFetchJson("/api/auth/resend-verification", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function loginApi(payload: {
  email: string;
  password: string;
  remember_me: boolean;
}): Promise<BackendUserOut> {
  return authFetchJson("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function logoutApi(): Promise<{ logged_out: boolean }> {
  return authFetchJson("/api/auth/logout", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function fetchCurrentUserApi(): Promise<BackendUserOut | null> {
  try {
    return await authFetchJson<BackendUserOut>("/api/auth/me", {
      method: "GET",
    });
  } catch (err) {
    if (err instanceof AuthApiError && err.status === 401) {
      return null;
    }
    throw err;
  }
}

export async function forgotPasswordApi(email: string): Promise<{
  message: string;
}> {
  return authFetchJson("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export async function resetPasswordApi(payload: {
  token: string;
  new_password: string;
  confirm_password?: string;
}): Promise<{ reset: boolean; message: string }> {
  return authFetchJson("/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ================= ACCOUNT APIs (Milestone 2 Step 1) =================

export interface BackendPreferencesOut {
  booking_confirmations: boolean;
  ai_itinerary_digests: boolean;
  editorial_dispatches: boolean;
  profile_visibility: boolean;
  personalized_ai: boolean;
}

export async function updateProfileApi(payload: {
  full_name?: string;
  phone?: string;
  country?: string;
  preferred_currency?: string;
}): Promise<BackendUserOut> {
  return authFetchJson("/api/account/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchPreferencesApi(): Promise<BackendPreferencesOut> {
  return authFetchJson("/api/account/preferences", {
    method: "GET",
  });
}

export async function updatePreferencesApi(
  payload: Partial<BackendPreferencesOut>
): Promise<BackendPreferencesOut> {
  return authFetchJson("/api/account/preferences", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteAccountApi(payload: {
  password: string;
  confirmation: string;
}): Promise<{ deleted: boolean; message: string }> {
  return authFetchJson("/api/account", {
    method: "DELETE",
    body: JSON.stringify(payload),
  });
}

// ================= WISHLIST APIs (Milestone 2 Step 2) =================

export interface BackendWishlistItemOut {
  stay_id: string;
  slug: string;
  title: string;
  location: string;
  category: string;
  badge: string;
  price_per_night: number;
  currency?: string;
  price_source?: PriceSource;
  price_info?: PriceInfo | null;
  rating: number;
  review_count: number;
  hero_image: string;
  saved_at: string;
}

export interface BackendWishlistListOut {
  items: BackendWishlistItemOut[];
  stay_ids: string[];
  count: number;
}

export interface BackendWishlistMutationOut {
  stay_id: string;
  saved: boolean;
  count: number;
}

export interface BackendWishlistClearOut {
  cleared: boolean;
  deleted_count: number;
}

export async function fetchWishlistApi(): Promise<BackendWishlistListOut> {
  return authFetchJson("/api/account/wishlist", {
    method: "GET",
  });
}

export async function addWishlistStayApi(
  stayId: string
): Promise<BackendWishlistMutationOut> {
  return authFetchJson(`/api/account/wishlist/${encodeURIComponent(stayId)}`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function removeWishlistStayApi(
  stayId: string
): Promise<BackendWishlistMutationOut> {
  return authFetchJson(`/api/account/wishlist/${encodeURIComponent(stayId)}`, {
    method: "DELETE",
  });
}

export async function clearWishlistApi(): Promise<BackendWishlistClearOut> {
  return authFetchJson("/api/account/wishlist", {
    method: "DELETE",
  });
}

export async function fetchAccountBookingsApi(
  limit = 20,
  offset = 0
): Promise<BackendBookingListOut> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return authFetchJson(`/api/account/bookings?${params.toString()}`, {
    method: "GET",
  });
}

export async function fetchAccountBookingApi(
  bookingId: string
): Promise<BackendBookingOut> {
  return authFetchJson(
    `/api/account/bookings/${encodeURIComponent(bookingId)}`,
    {
      method: "GET",
    }
  );
}

export async function cancelAccountBookingApi(
  bookingId: string
): Promise<BackendBookingOut> {
  return authFetchJson(
    `/api/account/bookings/${encodeURIComponent(bookingId)}/cancel`,
    {
      method: "PATCH",
      body: JSON.stringify({}),
    }
  );
}

export interface BackendItineraryDay {
  day: number;
  title: string;
  morning: string;
  afternoon: string;
  evening: string;
}

export interface BackendItineraryStaySummary {
  id: string;
  slug: string;
  title: string;
  location: string;
  hero_image: string;
  price_per_night: number;
}

export interface BackendItineraryOut {
  id: string;
  stay_id: string;
  booking_id?: string | null;
  thread_id?: string | null;
  title?: string | null;
  check_in?: string | null;
  check_out?: string | null;
  travellers?: number | null;
  summary?: string | null;
  days: BackendItineraryDay[];
  estimated_budget: number;
  currency?: string;
  accommodation_cost?: number | null;
  accommodation_currency?: string | null;
  accommodation_price_source?: PriceSource;
  local_spend_estimate?: number | null;
  local_spend_currency?: string | null;
  local_spend_price_source?: PriceSource;
  accommodation_price_info?: PriceInfo | null;
  local_spend_price_info?: PriceInfo | null;
  total_price_info?: PriceInfo | null;
  email_sent: boolean;
  created_at: string;
  updated_at: string;
  stay?: BackendItineraryStaySummary | null;
}

export interface BackendItineraryListOut {
  items: BackendItineraryOut[];
  total: number;
}

export interface BackendItineraryCreatePayload {
  stay_id: string;
  booking_id?: string | null;
  thread_id?: string | null;
  title?: string | null;
  check_in?: string | null;
  check_out?: string | null;
  travellers?: number | null;
  summary?: string | null;
  days: BackendItineraryDay[];
  estimated_budget?: number;
}

export interface BackendItineraryUpdatePayload {
  stay_id?: string;
  title?: string | null;
  check_in?: string | null;
  check_out?: string | null;
  travellers?: number | null;
  summary?: string | null;
  days?: BackendItineraryDay[];
  estimated_budget?: number;
}

export interface BackendItineraryDeleteOut {
  deleted: boolean;
  id: string;
}

export async function fetchAccountItinerariesApi(
  limit = 20,
  offset = 0
): Promise<BackendItineraryListOut> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return authFetchJson(`/api/account/itineraries?${params.toString()}`, {
    method: "GET",
  });
}

export async function fetchAccountItineraryApi(
  itineraryId: string
): Promise<BackendItineraryOut> {
  return authFetchJson(
    `/api/account/itineraries/${encodeURIComponent(itineraryId)}`,
    {
      method: "GET",
    }
  );
}

export async function createAccountItineraryApi(
  payload: BackendItineraryCreatePayload
): Promise<BackendItineraryOut> {
  return authFetchJson("/api/account/itineraries", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAccountItineraryApi(
  itineraryId: string,
  payload: BackendItineraryUpdatePayload
): Promise<BackendItineraryOut> {
  return authFetchJson(
    `/api/account/itineraries/${encodeURIComponent(itineraryId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteAccountItineraryApi(
  itineraryId: string
): Promise<BackendItineraryDeleteOut> {
  return authFetchJson(
    `/api/account/itineraries/${encodeURIComponent(itineraryId)}`,
    {
      method: "DELETE",
    }
  );
}
