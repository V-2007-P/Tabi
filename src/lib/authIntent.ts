export const AUTH_INTENT_STORAGE_KEY = "tabi_pending_auth_intent_v1";
export const AUTH_CROSS_TAB_INTENT_KEY = "tabi_cross_tab_intent_v1";
export const PENDING_POST_AUTH_ACTION_KEY = "tabi_pending_post_auth_action_v1";
export const AUTH_INTENT_LOCK_NAME = "tabi_consume_auth_intent";
export const AUTH_INTENT_TTL_MS = 30 * 60 * 1000; // 30 minutes

export type AuthIntentCategory = "All" | "Beach" | "Alpine" | "City";
export type AuthIntentSortOption =
  | "recommended"
  | "price_asc"
  | "price_desc"
  | "top_rated";

export interface NavigateAuthIntent {
  type: "navigate";
  returnTo: string;
  staySlug?: string;
  label?: string;
}

export type AuthIntentConciergeMode = "chat" | "voice";

export interface OpenConciergeAuthIntent {
  type: "open_concierge";
  returnTo: string;
  mode?: AuthIntentConciergeMode;
  prompt?: string;
}

export interface ApplyFilterAuthIntent {
  type: "apply_filter";
  returnTo: string;
  category?: AuthIntentCategory;
  state?: string;
  searchQuery?: string;
  sortBy?: AuthIntentSortOption;
}

export interface ToggleSaveAuthIntent {
  type: "toggle_save";
  returnTo: string;
  stayId: string;
}

export interface ToggleCompareAuthIntent {
  type: "toggle_compare";
  returnTo: string;
  stayId: string;
}

export interface OpenSavedDrawerAuthIntent {
  type: "open_saved_drawer";
  returnTo: string;
}

export interface RemoveSavedAuthIntent {
  type: "remove_saved";
  returnTo: string;
  stayId: string;
}

export interface ClearSavedAuthIntent {
  type: "clear_saved";
  returnTo: string;
}

export interface OpenCompareModalAuthIntent {
  type: "open_compare_modal";
  returnTo: string;
}

export interface RemoveCompareAuthIntent {
  type: "remove_compare";
  returnTo: string;
  stayId: string;
}

export interface ClearCompareAuthIntent {
  type: "clear_compare";
  returnTo: string;
}

export type ItineraryOperation =
  | "select_stay"
  | "select_days"
  | "toggle_activity"
  | "add_activity";

export interface CustomizeItineraryAuthIntent {
  type: "customize_itinerary";
  returnTo: string;
  operation: ItineraryOperation;
  stayId?: string;
  dayCount?: number;
  dayNumber?: number;
  activityId?: string;
  activityTitle?: string;
}

export interface ResumeBookingAuthIntent {
  type: "resume_booking";
  returnTo: string;
  staySlug: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  unitsByRoomId?: Record<string, number>;
  allocationsByRoomId?: Record<string, number>;
}

export type AuthIntent =
  | NavigateAuthIntent
  | OpenConciergeAuthIntent
  | ApplyFilterAuthIntent
  | ToggleSaveAuthIntent
  | ToggleCompareAuthIntent
  | OpenSavedDrawerAuthIntent
  | RemoveSavedAuthIntent
  | ClearSavedAuthIntent
  | OpenCompareModalAuthIntent
  | RemoveCompareAuthIntent
  | ClearCompareAuthIntent
  | CustomizeItineraryAuthIntent
  | ResumeBookingAuthIntent;

export type NonNavigationAuthIntent = Exclude<AuthIntent, NavigateAuthIntent>;

export interface StoredAuthIntentEnvelope {
  version: 1;
  intent: AuthIntent;
  createdAt: number;
  expiresAt: number;
}

export interface PendingPostAuthAction {
  version: 1;
  id: string;
  intent: NonNavigationAuthIntent;
  queuedAt: number;
  expiresAt: number;
}

export interface WebLockManagerLike {
  request<T>(name: string, callback: () => Promise<T> | T): Promise<T>;
}

export interface AuthIntentStorageOptions {
  now?: number;
  storage?: Storage | null;
  crossTabStorage?: Storage | null;
  locks?: WebLockManagerLike | null;
}

const VALID_CATEGORIES = new Set<AuthIntentCategory>(["All", "Beach", "Alpine", "City"]);
const VALID_SORT_OPTIONS = new Set<AuthIntentSortOption>([
  "recommended",
  "price_asc",
  "price_desc",
  "top_rated",
]);
const VALID_ITINERARY_OPERATIONS = new Set<ItineraryOperation>([
  "select_stay",
  "select_days",
  "toggle_activity",
  "add_activity",
]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const SCHEME_PREFIX_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const MAX_ROOM_MAP_ENTRIES = 20;
const MAX_DECODE_PASSES = 4;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSafeStorage(override?: Storage | null): Storage | null {
  if (override !== undefined) {
    return override;
  }
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function decodeHexSequencesOnce(value: string): string {
  return value.replace(/%[0-9A-Fa-f]{2}/g, (match) => {
    try {
      return decodeURIComponent(match);
    } catch {
      return match;
    }
  });
}

function hasUnsafeDecodedForm(value: string): boolean {
  let current = value;
  for (let i = 0; i < MAX_DECODE_PASSES; i += 1) {
    const next = decodeHexSequencesOnce(current);
    const check = next.trim();
    if (
      CONTROL_CHAR_RE.test(check) ||
      check.includes("\\") ||
      check.startsWith("//") ||
      SCHEME_PREFIX_RE.test(check)
    ) {
      return true;
    }
    if (next === current) break;
    current = next;
  }
  return false;
}

/**
 * Validate and normalize a same-origin relative redirect path.
 * Rejects absolute URLs, protocol-relative URLs, backslashes, control chars,
 * malformed path percent-encoding, and multi-encoded redirect bypass attempts,
 * while permitting literal '%' characters in query strings (e.g. ?q=100%).
 */
export function sanitizeReturnPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  if (CONTROL_CHAR_RE.test(trimmed) || trimmed.includes("\\")) return null;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (SCHEME_PREFIX_RE.test(trimmed)) return null;
  if (hasUnsafeDecodedForm(trimmed)) return null;

  try {
    const parsed = new URL(trimmed, "https://tabi.local");
    if (parsed.origin !== "https://tabi.local") return null;
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return null;
    }

    // Strictly validate percent-encoding inside pathname (up to MAX_DECODE_PASSES)
    let pathCandidate = parsed.pathname;
    for (let i = 0; i < MAX_DECODE_PASSES; i += 1) {
      let decodedPath: string;
      try {
        decodedPath = decodeURIComponent(pathCandidate);
      } catch {
        return null;
      }
      if (
        CONTROL_CHAR_RE.test(decodedPath) ||
        decodedPath.includes("\\") ||
        decodedPath.startsWith("//") ||
        SCHEME_PREFIX_RE.test(decodedPath)
      ) {
        return null;
      }
      if (decodedPath === pathCandidate) break;
      pathCandidate = decodedPath;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function parseStrictIsoDateUtc(iso: unknown): number | null {
  if (typeof iso !== "string" || !ISO_DATE_RE.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const ts = Date.UTC(y, m - 1, d);
  const dt = new Date(ts);
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return ts;
}

function sanitizeNumberMap(
  raw: unknown
): { ok: true; map: Record<string, number> } | { ok: false } {
  if (!isPlainRecord(raw)) return { ok: false };
  const entries = Object.entries(raw);
  if (entries.length > MAX_ROOM_MAP_ENTRIES) {
    return { ok: false };
  }
  const result: Record<string, number> = {};
  for (const [key, val] of entries) {
    if (
      typeof key === "string" &&
      key.trim().length > 0 &&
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
 * Validate and strip an untrusted intent object down to allowlisted fields.
 * Never preserves unexpected properties or credential fields.
 */
export function validateAuthIntent(raw: unknown): AuthIntent | null {
  if (!isPlainRecord(raw)) return null;
  const returnTo = sanitizeReturnPath(raw.returnTo);
  if (!returnTo) return null;

  switch (raw.type) {
    case "navigate": {
      const out: NavigateAuthIntent = { type: "navigate", returnTo };
      if (typeof raw.staySlug === "string" && raw.staySlug.trim().length > 0) {
        out.staySlug = raw.staySlug.trim().slice(0, 128);
      }
      if (typeof raw.label === "string" && raw.label.trim().length > 0) {
        out.label = raw.label.trim().slice(0, 120);
      }
      return out;
    }

    case "open_concierge": {
      const out: OpenConciergeAuthIntent = { type: "open_concierge", returnTo };
      if (raw.mode === "chat" || raw.mode === "voice") {
        out.mode = raw.mode;
      }
      if (typeof raw.prompt === "string" && raw.prompt.trim().length > 0) {
        out.prompt = raw.prompt.trim().slice(0, 500);
      }
      return out;
    }

    case "apply_filter": {
      const out: ApplyFilterAuthIntent = { type: "apply_filter", returnTo };
      if (
        typeof raw.category === "string" &&
        VALID_CATEGORIES.has(raw.category as AuthIntentCategory)
      ) {
        out.category = raw.category as AuthIntentCategory;
      }
      if (typeof raw.state === "string" && raw.state.trim().length > 0) {
        out.state = raw.state.trim().slice(0, 80);
      }
      if (typeof raw.searchQuery === "string") {
        out.searchQuery = raw.searchQuery.slice(0, 120);
      }
      if (
        typeof raw.sortBy === "string" &&
        VALID_SORT_OPTIONS.has(raw.sortBy as AuthIntentSortOption)
      ) {
        out.sortBy = raw.sortBy as AuthIntentSortOption;
      }
      return out;
    }

    case "toggle_save": {
      if (
        typeof raw.stayId !== "string" ||
        raw.stayId.trim().length === 0 ||
        raw.stayId.length > 64
      ) {
        return null;
      }
      return {
        type: "toggle_save",
        returnTo,
        stayId: raw.stayId.trim(),
      };
    }

    case "toggle_compare": {
      if (
        typeof raw.stayId !== "string" ||
        raw.stayId.trim().length === 0 ||
        raw.stayId.length > 64
      ) {
        return null;
      }
      return {
        type: "toggle_compare",
        returnTo,
        stayId: raw.stayId.trim(),
      };
    }

    case "open_saved_drawer": {
      return {
        type: "open_saved_drawer",
        returnTo,
      };
    }

    case "remove_saved": {
      if (
        typeof raw.stayId !== "string" ||
        raw.stayId.trim().length === 0 ||
        raw.stayId.length > 64
      ) {
        return null;
      }
      return {
        type: "remove_saved",
        returnTo,
        stayId: raw.stayId.trim(),
      };
    }

    case "clear_saved": {
      return {
        type: "clear_saved",
        returnTo,
      };
    }

    case "open_compare_modal": {
      return {
        type: "open_compare_modal",
        returnTo,
      };
    }

    case "remove_compare": {
      if (
        typeof raw.stayId !== "string" ||
        raw.stayId.trim().length === 0 ||
        raw.stayId.length > 64
      ) {
        return null;
      }
      return {
        type: "remove_compare",
        returnTo,
        stayId: raw.stayId.trim(),
      };
    }

    case "clear_compare": {
      return {
        type: "clear_compare",
        returnTo,
      };
    }

    case "customize_itinerary": {
      if (
        typeof raw.operation !== "string" ||
        !VALID_ITINERARY_OPERATIONS.has(raw.operation as ItineraryOperation)
      ) {
        return null;
      }
      const operation = raw.operation as ItineraryOperation;
      const out: CustomizeItineraryAuthIntent = {
        type: "customize_itinerary",
        returnTo,
        operation,
      };

      if (
        typeof raw.stayId === "string" &&
        raw.stayId.trim().length > 0 &&
        raw.stayId.length <= 64
      ) {
        out.stayId = raw.stayId.trim();
      }
      if (
        typeof raw.dayCount === "number" &&
        Number.isInteger(raw.dayCount) &&
        raw.dayCount >= 2 &&
        raw.dayCount <= 5
      ) {
        out.dayCount = raw.dayCount;
      }
      if (
        typeof raw.dayNumber === "number" &&
        Number.isInteger(raw.dayNumber) &&
        raw.dayNumber >= 1 &&
        raw.dayNumber <= 5
      ) {
        out.dayNumber = raw.dayNumber;
      }
      if (
        typeof raw.activityId === "string" &&
        raw.activityId.trim().length > 0 &&
        raw.activityId.length <= 64
      ) {
        out.activityId = raw.activityId.trim();
      }
      if (
        typeof raw.activityTitle === "string" &&
        raw.activityTitle.trim().length > 0
      ) {
        out.activityTitle = raw.activityTitle.trim().slice(0, 160);
      }

      if (operation === "select_stay" && !out.stayId) return null;
      if (operation === "select_days" && out.dayCount === undefined) return null;
      if (
        operation === "toggle_activity" &&
        (!out.stayId || out.dayNumber === undefined || !out.activityId)
      ) {
        return null;
      }
      if (
        operation === "add_activity" &&
        (out.dayNumber === undefined || !out.activityTitle)
      ) {
        return null;
      }
      return out;
    }

    case "resume_booking": {
      if (
        typeof raw.staySlug !== "string" ||
        raw.staySlug.trim().length === 0 ||
        raw.staySlug.length > 128 ||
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

      const out: ResumeBookingAuthIntent = {
        type: "resume_booking",
        returnTo,
        staySlug: raw.staySlug.trim(),
        checkIn: raw.checkIn as string,
        checkOut: raw.checkOut as string,
        guests: raw.guests,
      };
      if (raw.unitsByRoomId !== undefined) {
        const units = sanitizeNumberMap(raw.unitsByRoomId);
        if (!units.ok) return null;
        out.unitsByRoomId = units.map;
      }
      if (raw.allocationsByRoomId !== undefined) {
        const allocs = sanitizeNumberMap(raw.allocationsByRoomId);
        if (!allocs.ok) return null;
        out.allocationsByRoomId = allocs.map;
      }
      return out;
    }

    default:
      return null;
  }
}

export function isIntentExpired(
  envelope: { expiresAt: number },
  now: number = Date.now()
): boolean {
  return !Number.isFinite(envelope.expiresAt) || now >= envelope.expiresAt;
}

function getSafeCrossTabStorage(override?: Storage | null): Storage | null {
  if (override !== undefined) {
    return override;
  }
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function readEnvelopeFromStore(
  store: Storage | null,
  key: string,
  now: number
): StoredAuthIntentEnvelope | null {
  if (!store) return null;
  let rawJson: string | null = null;
  try {
    rawJson = store.getItem(key);
  } catch {
    return null;
  }
  if (!rawJson) return null;

  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isPlainRecord(parsed) || parsed.version !== 1) {
      try {
        store.removeItem(key);
      } catch {
        // Ignore removal errors
      }
      return null;
    }
    if (
      typeof parsed.createdAt !== "number" ||
      typeof parsed.expiresAt !== "number" ||
      !Number.isFinite(parsed.createdAt) ||
      !Number.isFinite(parsed.expiresAt)
    ) {
      try {
        store.removeItem(key);
      } catch {
        // Ignore removal errors
      }
      return null;
    }

    if (isIntentExpired({ expiresAt: parsed.expiresAt }, now)) {
      try {
        store.removeItem(key);
      } catch {
        // Ignore removal errors
      }
      return null;
    }

    const validatedIntent = validateAuthIntent(parsed.intent);
    if (!validatedIntent) {
      try {
        store.removeItem(key);
      } catch {
        // Ignore removal errors
      }
      return null;
    }

    return {
      version: 1,
      intent: validatedIntent,
      createdAt: parsed.createdAt,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    try {
      store.removeItem(key);
    } catch {
      // Ignore removal errors
    }
    return null;
  }
}

function readAndValidateEnvelope(
  options?: AuthIntentStorageOptions
): StoredAuthIntentEnvelope | null {
  const now = options?.now ?? Date.now();
  const storage = getSafeStorage(options?.storage);
  const crossTab = getSafeCrossTabStorage(options?.crossTabStorage);

  const primary = readEnvelopeFromStore(storage, AUTH_INTENT_STORAGE_KEY, now);
  if (primary) return primary;

  return readEnvelopeFromStore(crossTab, AUTH_CROSS_TAB_INTENT_KEY, now);
}

export function saveAuthIntent(
  intent: AuthIntent,
  options?: AuthIntentStorageOptions
): StoredAuthIntentEnvelope | null {
  const validated = validateAuthIntent(intent);
  if (!validated) return null;

  const storage = getSafeStorage(options?.storage);
  const crossTab = getSafeCrossTabStorage(options?.crossTabStorage);
  if (!storage && !crossTab) return null;

  const now = options?.now ?? Date.now();
  const envelope: StoredAuthIntentEnvelope = {
    version: 1,
    intent: validated,
    createdAt: now,
    expiresAt: now + AUTH_INTENT_TTL_MS,
  };
  const serialized = JSON.stringify(envelope);

  let savedAny = false;
  if (storage) {
    try {
      storage.setItem(AUTH_INTENT_STORAGE_KEY, serialized);
      savedAny = true;
    } catch {
      // Ignore storage quota errors
    }
  }
  if (crossTab) {
    try {
      crossTab.setItem(AUTH_CROSS_TAB_INTENT_KEY, serialized);
      savedAny = true;
    } catch {
      // Ignore storage quota errors
    }
  }
  return savedAny ? envelope : null;
}

function getSafeLocks(override?: WebLockManagerLike | null): WebLockManagerLike | null {
  if (override !== undefined) {
    return override;
  }
  if (typeof navigator === "undefined") {
    return null;
  }
  try {
    const locks = (navigator as Navigator & { locks?: WebLockManagerLike }).locks;
    return locks && typeof locks.request === "function" ? locks : null;
  } catch {
    return null;
  }
}

function consumeAuthIntentUnlocked(options?: AuthIntentStorageOptions): AuthIntent | null {
  const envelope = readAndValidateEnvelope(options);
  clearAuthIntent({
    storage: options?.storage,
    crossTabStorage: options?.crossTabStorage,
  });
  return envelope ? envelope.intent : null;
}

export function peekAuthIntent(
  options?: AuthIntentStorageOptions
): AuthIntent | null {
  const envelope = readAndValidateEnvelope(options);
  return envelope ? envelope.intent : null;
}

/**
 * Consume the pending auth intent exactly once.
 * Uses the Web Locks API (`AUTH_INTENT_LOCK_NAME`) to enforce cross-tab mutual
 * exclusion over `localStorage` read + validate + delete.
 * When `navigator.locks` is unavailable, falls back to an unlocked read+delete
 * (which preserves same-tab `sessionStorage` behavior, but is NOT atomic across tabs).
 * If lock acquisition rejects or throws, fails closed and returns `null`.
 */
export async function consumeAuthIntent(
  options?: AuthIntentStorageOptions
): Promise<AuthIntent | null> {
  const locks = getSafeLocks(options?.locks);
  if (locks) {
    try {
      return await locks.request(AUTH_INTENT_LOCK_NAME, () =>
        consumeAuthIntentUnlocked(options)
      );
    } catch {
      return null;
    }
  }
  return consumeAuthIntentUnlocked(options);
}

export function clearAuthIntent(options?: {
  storage?: Storage | null;
  crossTabStorage?: Storage | null;
}): void {
  const storage = getSafeStorage(options?.storage);
  const crossTab = getSafeCrossTabStorage(options?.crossTabStorage);
  if (storage) {
    try {
      storage.removeItem(AUTH_INTENT_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
  }
  if (crossTab) {
    try {
      crossTab.removeItem(AUTH_CROSS_TAB_INTENT_KEY);
    } catch {
      // Ignore storage removal errors
    }
  }
}

export function isNonNavigationIntent(
  intent: AuthIntent
): intent is NonNavigationAuthIntent {
  return intent.type !== "navigate";
}

function generatePendingActionId(now: number): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Ignore crypto errors
  }
  return `act-${now}-${Math.random().toString(36).slice(2, 10)}`;
}

export function savePendingPostAuthAction(
  intent: NonNavigationAuthIntent,
  options?: { now?: number; storage?: Storage | null }
): PendingPostAuthAction | null {
  const validated = validateAuthIntent(intent);
  if (!validated || !isNonNavigationIntent(validated)) {
    return null;
  }

  const storage = getSafeStorage(options?.storage);
  if (!storage) return null;

  const now = options?.now ?? Date.now();
  const pending: PendingPostAuthAction = {
    version: 1,
    id: generatePendingActionId(now),
    intent: validated,
    queuedAt: now,
    expiresAt: now + AUTH_INTENT_TTL_MS,
  };

  try {
    storage.setItem(PENDING_POST_AUTH_ACTION_KEY, JSON.stringify(pending));
    return pending;
  } catch {
    return null;
  }
}

export function peekPendingPostAuthAction(options?: {
  now?: number;
  storage?: Storage | null;
}): PendingPostAuthAction | null {
  const storage = getSafeStorage(options?.storage);
  if (!storage) return null;

  let rawJson: string | null = null;
  try {
    rawJson = storage.getItem(PENDING_POST_AUTH_ACTION_KEY);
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
      typeof parsed.id !== "string" ||
      parsed.id.trim().length === 0 ||
      typeof parsed.queuedAt !== "number" ||
      typeof parsed.expiresAt !== "number" ||
      !Number.isFinite(parsed.queuedAt) ||
      !Number.isFinite(parsed.expiresAt) ||
      isIntentExpired({ expiresAt: parsed.expiresAt }, now)
    ) {
      clearPendingPostAuthAction({ storage });
      return null;
    }

    const validated = validateAuthIntent(parsed.intent);
    if (!validated || !isNonNavigationIntent(validated)) {
      clearPendingPostAuthAction({ storage });
      return null;
    }

    return {
      version: 1,
      id: parsed.id,
      intent: validated,
      queuedAt: parsed.queuedAt,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    clearPendingPostAuthAction({ storage });
    return null;
  }
}

export function consumePendingPostAuthAction<
  T extends NonNavigationAuthIntent["type"] = NonNavigationAuthIntent["type"],
>(
  expectedType?: T,
  options?: { now?: number; storage?: Storage | null }
): Extract<NonNavigationAuthIntent, { type: T }> | null {
  const pending = peekPendingPostAuthAction(options);
  if (!pending) return null;
  if (expectedType && pending.intent.type !== expectedType) {
    return null;
  }
  clearPendingPostAuthAction({ storage: options?.storage });
  return pending.intent as Extract<NonNavigationAuthIntent, { type: T }>;
}

export function clearPendingPostAuthAction(options?: {
  storage?: Storage | null;
}): void {
  const storage = getSafeStorage(options?.storage);
  if (!storage) return;
  try {
    storage.removeItem(PENDING_POST_AUTH_ACTION_KEY);
  } catch {
    // Ignore storage removal errors
  }
}
