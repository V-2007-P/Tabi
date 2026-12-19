export const BOOKING_DRAFT_STORAGE_KEY = "tabi_active_booking_draft_v1";
export const BOOKING_DRAFT_TTL_MS = 30 * 60 * 1000; // 30 minutes

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROOM_MAP_ENTRIES = 20;

export interface BookingDraft {
  staySlug: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  unitsByRoomId?: Record<string, number>;
  allocationsByRoomId?: Record<string, number>;
}

export interface StoredBookingDraftEnvelope {
  version: 1;
  draft: BookingDraft;
  updatedAt: number;
  expiresAt: number;
}

export interface BookingDraftStorageOptions {
  now?: number;
  storage?: Storage | null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSafeSessionStorage(override?: Storage | null): Storage | null {
  if (override !== undefined) return override;
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function parseStrictIsoDateUtc(value: unknown): number | null {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return null;
  const [yStr, mStr, dStr] = value.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const ms = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(ms)) return null;
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function sanitizeNumberMap(
  raw: unknown
): { ok: true; map: Record<string, number> } | { ok: false } {
  if (!isPlainRecord(raw)) return { ok: false };
  const entries = Object.entries(raw);
  if (entries.length > MAX_ROOM_MAP_ENTRIES) return { ok: false };
  const result: Record<string, number> = {};
  for (const [key, val] of entries) {
    if (
      key.length > 0 &&
      key.length <= 64 &&
      typeof val === "number" &&
      Number.isInteger(val) &&
      val >= 0 &&
      val <= 50
    ) {
      result[key] = val;
    }
  }
  return { ok: true, map: result };
}

/**
 * Validate and strip an untrusted booking draft down to allowlisted, non-secret fields.
 */
export function validateBookingDraft(
  raw: unknown,
  expectedStaySlug?: string
): BookingDraft | null {
  if (!isPlainRecord(raw)) return null;
  if (
    typeof raw.staySlug !== "string" ||
    raw.staySlug.trim().length === 0 ||
    raw.staySlug.length > 128
  ) {
    return null;
  }
  const staySlug = raw.staySlug.trim();
  if (expectedStaySlug && staySlug !== expectedStaySlug) {
    return null;
  }

  if (
    typeof raw.guests !== "number" ||
    !Number.isInteger(raw.guests) ||
    raw.guests < 1 ||
    raw.guests > 50
  ) {
    return null;
  }

  const checkInMs = parseStrictIsoDateUtc(raw.checkIn);
  const checkOutMs = parseStrictIsoDateUtc(raw.checkOut);
  if (checkInMs === null || checkOutMs === null || checkOutMs <= checkInMs) {
    return null;
  }

  const out: BookingDraft = {
    staySlug,
    checkIn: raw.checkIn as string,
    checkOut: raw.checkOut as string,
    guests: raw.guests,
  };

  if (raw.unitsByRoomId !== undefined) {
    const units = sanitizeNumberMap(raw.unitsByRoomId);
    if (!units.ok) return null;
    if (Object.keys(units.map).length > 0) {
      out.unitsByRoomId = units.map;
    }
  }

  if (raw.allocationsByRoomId !== undefined) {
    const allocs = sanitizeNumberMap(raw.allocationsByRoomId);
    if (!allocs.ok) return null;
    if (Object.keys(allocs.map).length > 0) {
      out.allocationsByRoomId = allocs.map;
    }
  }

  return out;
}

export function saveBookingDraft(
  draft: BookingDraft,
  options?: BookingDraftStorageOptions
): StoredBookingDraftEnvelope | null {
  const validated = validateBookingDraft(draft);
  if (!validated) return null;

  const storage = getSafeSessionStorage(options?.storage);
  if (!storage) return null;

  const now = options?.now ?? Date.now();
  const envelope: StoredBookingDraftEnvelope = {
    version: 1,
    draft: validated,
    updatedAt: now,
    expiresAt: now + BOOKING_DRAFT_TTL_MS,
  };

  try {
    storage.setItem(BOOKING_DRAFT_STORAGE_KEY, JSON.stringify(envelope));
    return envelope;
  } catch {
    return null;
  }
}

export function readBookingDraft(
  expectedStaySlug: string,
  options?: BookingDraftStorageOptions
): BookingDraft | null {
  const storage = getSafeSessionStorage(options?.storage);
  if (!storage) return null;

  let rawJson: string | null = null;
  try {
    rawJson = storage.getItem(BOOKING_DRAFT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!rawJson) return null;

  const now = options?.now ?? Date.now();
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (
      !isPlainRecord(parsed) ||
      parsed.version !== 1 ||
      typeof parsed.updatedAt !== "number" ||
      typeof parsed.expiresAt !== "number" ||
      !Number.isFinite(parsed.updatedAt) ||
      !Number.isFinite(parsed.expiresAt) ||
      now >= parsed.expiresAt
    ) {
      clearBookingDraft({ storage });
      return null;
    }

    const validated = validateBookingDraft(parsed.draft, expectedStaySlug);
    if (!validated) {
      // Do not destroy a valid draft belonging to another stay if merely visiting a different stay;
      // only purge if the draft itself is structurally invalid.
      if (!validateBookingDraft(parsed.draft)) {
        clearBookingDraft({ storage });
      }
      return null;
    }
    return validated;
  } catch {
    clearBookingDraft({ storage });
    return null;
  }
}

export function clearBookingDraft(options?: { storage?: Storage | null }): void {
  const storage = getSafeSessionStorage(options?.storage);
  if (!storage) return;
  try {
    storage.removeItem(BOOKING_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}
