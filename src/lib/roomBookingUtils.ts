import type {
  BackendBookingOut,
  RoomTypeAvailability,
} from "@/lib/tabiApi";

export interface RoomSelectionInput {
  room_type_id: string;
  units: number;
  guests_allocated: number;
}

export interface SelectionCapacitySummary {
  totalUnits: number;
  totalCapacity: number;
  hasEntirePropertySelected: boolean;
  hasIndividualRoomsSelected: boolean;
  selectedRoomTypeIds: string[];
}

export interface GuestAllocationValidation {
  valid: boolean;
  totalAllocated: number;
  totalCapacity: number;
  error: string | null;
}

export function generateIdempotencyKey(prefix = "web"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Generate a 256-bit CSPRNG recovery secret (in-memory only, never persisted to storage).
 */
export function generateRecoverySecret(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, "");
  }
  return `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Summarize selected room units, total capacity, and entire-property vs individual exclusivity.
 */
export function computeSelectionCapacity(
  roomTypes: RoomTypeAvailability[],
  unitsByRoomId: Record<string, number>
): SelectionCapacitySummary {
  let totalUnits = 0;
  let totalCapacity = 0;
  let hasEntirePropertySelected = false;
  let hasIndividualRoomsSelected = false;
  const selectedRoomTypeIds: string[] = [];

  for (const rt of roomTypes) {
    const units = Math.max(0, Math.floor(unitsByRoomId[rt.room_type_id] ?? 0));
    if (units <= 0) continue;
    totalUnits += units;
    totalCapacity += rt.max_guests * units;
    selectedRoomTypeIds.push(rt.room_type_id);
    if (rt.is_entire_property) {
      hasEntirePropertySelected = true;
    } else {
      hasIndividualRoomsSelected = true;
    }
  }

  return {
    totalUnits,
    totalCapacity,
    hasEntirePropertySelected,
    hasIndividualRoomsSelected,
    selectedRoomTypeIds,
  };
}

/**
 * Determine whether a room type can be incremented without violating inventory or exclusivity.
 */
export function canIncrementRoomUnit(
  rt: RoomTypeAvailability,
  roomTypes: RoomTypeAvailability[],
  unitsByRoomId: Record<string, number>
): boolean {
  if (rt.available_units <= 0) return false;
  const currentUnits = Math.max(0, Math.floor(unitsByRoomId[rt.room_type_id] ?? 0));
  if (currentUnits >= rt.available_units) return false;

  const summary = computeSelectionCapacity(roomTypes, unitsByRoomId);
  if (rt.is_entire_property && summary.hasIndividualRoomsSelected) return false;
  if (!rt.is_entire_property && summary.hasEntirePropertySelected) return false;
  return true;
}

/**
 * Clamp and enforce exclusivity when updating a room type's unit count.
 */
export function updateRoomUnitSelection(
  roomTypes: RoomTypeAvailability[],
  unitsByRoomId: Record<string, number>,
  roomTypeId: string,
  requestedUnits: number
): Record<string, number> {
  const target = roomTypes.find((r) => r.room_type_id === roomTypeId);
  if (!target) return unitsByRoomId;

  const clamped = Math.max(0, Math.min(target.available_units, Math.floor(requestedUnits)));
  const next: Record<string, number> = { ...unitsByRoomId };

  if (clamped === 0) {
    delete next[roomTypeId];
    return next;
  }

  // Enforce exclusivity: selecting entire-property clears individual rooms and vice versa
  for (const rt of roomTypes) {
    if (rt.room_type_id === roomTypeId) continue;
    if (target.is_entire_property !== rt.is_entire_property) {
      delete next[rt.room_type_id];
    }
  }
  next[roomTypeId] = clamped;
  return next;
}

/**
 * Greedily allocate totalGuests across selected room types (each selected room type gets >= 1 guest,
 * up to rt.max_guests * units). Returns allocation map if valid, or partial map for display.
 */
export function autoAllocateGuests(
  roomTypes: RoomTypeAvailability[],
  unitsByRoomId: Record<string, number>,
  totalGuests: number
): Record<string, number> {
  const selected = roomTypes.filter(
    (rt) => (unitsByRoomId[rt.room_type_id] ?? 0) > 0
  );
  if (selected.length === 0) return {};

  const allocations: Record<string, number> = {};
  let remaining = Math.max(0, Math.floor(totalGuests));

  // Give at least 1 guest per selected room type first (backend requires guests_allocated >= 1)
  for (const rt of selected) {
    const units = unitsByRoomId[rt.room_type_id] ?? 0;
    const cap = rt.max_guests * units;
    const initial = Math.min(cap, remaining > 0 ? 1 : 0);
    allocations[rt.room_type_id] = initial;
    remaining -= initial;
  }

  // Distribute remaining guests up to each room type's capacity
  for (const rt of selected) {
    if (remaining <= 0) break;
    const units = unitsByRoomId[rt.room_type_id] ?? 0;
    const cap = rt.max_guests * units;
    const current = allocations[rt.room_type_id] ?? 0;
    const add = Math.min(cap - current, remaining);
    allocations[rt.room_type_id] = current + add;
    remaining -= add;
  }

  return allocations;
}

/**
 * Validate guest allocation across selected rooms against backend rules.
 */
export function validateGuestAllocations(
  roomTypes: RoomTypeAvailability[],
  unitsByRoomId: Record<string, number>,
  allocationsByRoomId: Record<string, number>,
  totalGuests: number
): GuestAllocationValidation {
  const summary = computeSelectionCapacity(roomTypes, unitsByRoomId);

  if (summary.totalUnits === 0) {
    return {
      valid: false,
      totalAllocated: 0,
      totalCapacity: 0,
      error: "Select at least one available room.",
    };
  }

  if (summary.hasEntirePropertySelected && summary.hasIndividualRoomsSelected) {
    return {
      valid: false,
      totalAllocated: 0,
      totalCapacity: summary.totalCapacity,
      error: "Cannot mix entire-property and individual room selections.",
    };
  }

  if (totalGuests < 1) {
    return {
      valid: false,
      totalAllocated: 0,
      totalCapacity: summary.totalCapacity,
      error: "At least 1 guest is required.",
    };
  }

  if (totalGuests > summary.totalCapacity) {
    return {
      valid: false,
      totalAllocated: 0,
      totalCapacity: summary.totalCapacity,
      error: `Selected rooms hold up to ${summary.totalCapacity} guests (${totalGuests} requested). Add another room or adjust guests.`,
    };
  }

  let totalAllocated = 0;
  for (const rtId of summary.selectedRoomTypeIds) {
    const rt = roomTypes.find((r) => r.room_type_id === rtId);
    if (!rt) continue;
    const units = unitsByRoomId[rtId] ?? 0;
    if (units > rt.available_units) {
      return {
        valid: false,
        totalAllocated,
        totalCapacity: summary.totalCapacity,
        error: `Only ${rt.available_units} unit(s) of ${rt.name} available.`,
      };
    }
    const alloc = Math.floor(allocationsByRoomId[rtId] ?? 0);
    const maxCap = rt.max_guests * units;
    if (alloc < 1) {
      return {
        valid: false,
        totalAllocated,
        totalCapacity: summary.totalCapacity,
        error: `Assign at least 1 guest to ${rt.name} or remove it.`,
      };
    }
    if (alloc > maxCap) {
      return {
        valid: false,
        totalAllocated,
        totalCapacity: summary.totalCapacity,
        error: `${rt.name} (${units}x) fits up to ${maxCap} guests.`,
      };
    }
    totalAllocated += alloc;
  }

  if (totalAllocated !== totalGuests) {
    return {
      valid: false,
      totalAllocated,
      totalCapacity: summary.totalCapacity,
      error: `Allocated ${totalAllocated} of ${totalGuests} guests. Total allocated guests must equal ${totalGuests}.`,
    };
  }

  return {
    valid: true,
    totalAllocated,
    totalCapacity: summary.totalCapacity,
    error: null,
  };
}

/**
 * Build the exact RoomSelectionInput array expected by POST /api/bookings and LangGraph confirm_booking.
 */
export function buildRoomSelectionsPayload(
  roomTypes: RoomTypeAvailability[],
  unitsByRoomId: Record<string, number>,
  allocationsByRoomId: Record<string, number>
): RoomSelectionInput[] {
  const items: RoomSelectionInput[] = [];
  for (const rt of roomTypes) {
    const units = Math.floor(unitsByRoomId[rt.room_type_id] ?? 0);
    if (units <= 0) continue;
    const guestsAllocated = Math.floor(allocationsByRoomId[rt.room_type_id] ?? 0);
    items.push({
      room_type_id: rt.room_type_id,
      units,
      guests_allocated: guestsAllocated,
    });
  }
  return items;
}

/**
 * Compute price breakdown aligned with backend availability & booking_service.
 */
/**
 * Deterministic intent signature for idempotency-key lifecycle.
 * Changing dates, stay, guests, or selected room units/allocations creates a new intent.
 */
export function buildBookingIntentSignature(params: {
  stayId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  roomSelections: RoomSelectionInput[];
}): string {
  const sortedRooms = [...params.roomSelections]
    .sort((a, b) => a.room_type_id.localeCompare(b.room_type_id))
    .map((r) => `${r.room_type_id}:${r.units}:${r.guests_allocated}`)
    .join("|");
  return `${params.stayId}::${params.checkIn}::${params.checkOut}::${params.guests}::${sortedRooms}`;
}

/**
 * Compute max bookable guests across available rooms (respecting entire-property vs individual exclusivity).
 */
export function computeMaxBookableGuests(
  roomTypes: RoomTypeAvailability[],
  fallbackMaxGuests: number
): number {
  if (!roomTypes || roomTypes.length === 0) return fallbackMaxGuests;
  const individualCap = roomTypes
    .filter((r) => !r.is_entire_property && r.available_units > 0)
    .reduce((sum, r) => sum + r.max_guests * r.available_units, 0);
  const entireCap = roomTypes
    .filter((r) => r.is_entire_property && r.available_units > 0)
    .reduce((max, r) => Math.max(max, r.max_guests), 0);
  const combined = Math.max(individualCap, entireCap);
  return combined > 0 ? combined : fallbackMaxGuests;
}

/**
 * Deduplicate stay cards by id/slug so chat never renders duplicate stay cards.
 */
export function deduplicateStayCards<T extends { id: string; slug: string }>(
  cards: T[]
): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const card of cards) {
    const key = card.id || card.slug;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(card);
  }
  return result;
}

/**
 * Extract confirmed booking summary from a backend BookingOut response.
 */
export function hasConfirmedBackendBooking(
  booking: BackendBookingOut | null | undefined
): booking is BackendBookingOut {
  return Boolean(booking && booking.id && booking.status !== "cancelled");
}
