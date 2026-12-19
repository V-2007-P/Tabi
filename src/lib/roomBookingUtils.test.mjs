import test from "node:test";
import assert from "node:assert/strict";
import {
  autoAllocateGuests,
  buildBookingIntentSignature,
  buildRoomSelectionsPayload,
  canIncrementRoomUnit,
  computeMaxBookableGuests,
  computeSelectionCapacity,
  deduplicateStayCards,
  generateIdempotencyKey,
  generateRecoverySecret,
  hasConfirmedBackendBooking,
  isValidEmail,
  updateRoomUnitSelection,
  validateGuestAllocations,
} from "./roomBookingUtils.ts";

const ENTIRE_PROPERTY_RT = {
  room_type_id: "rt-entire",
  slug: "entire-property",
  name: "Entire Property",
  description: "Full chalet",
  is_entire_property: true,
  max_guests: 4,
  total_units: 1,
  booked_units: 0,
  available_units: 1,
  price_per_night: 140,
  subtotal: 420,
  cleaning_fee: 45,
  service_fee: 34,
  total_price: 499,
  amenities: ["Wi-Fi", "Fireplace"],
};

const DELUXE_RT = {
  room_type_id: "rt-deluxe",
  slug: "deluxe-room",
  name: "Deluxe Room",
  description: "2-guest room",
  is_entire_property: false,
  max_guests: 2,
  total_units: 3,
  booked_units: 0,
  available_units: 3,
  price_per_night: 100,
  subtotal: 300,
  cleaning_fee: 45,
  service_fee: 24,
  total_price: 369,
  amenities: ["Wi-Fi"],
};

const FAMILY_RT = {
  room_type_id: "rt-family",
  slug: "family-suite",
  name: "Family Suite",
  description: "4-guest suite",
  is_entire_property: false,
  max_guests: 4,
  total_units: 2,
  booked_units: 0,
  available_units: 2,
  price_per_night: 180,
  subtotal: 540,
  cleaning_fee: 45,
  service_fee: 43,
  total_price: 628,
  amenities: ["Wi-Fi", "Balcony"],
};

const MULTI_ROOM_LIST = [ENTIRE_PROPERTY_RT, DELUXE_RT, FAMILY_RT];

test("1. Single entire-property booking compatibility", () => {
  const units = { "rt-entire": 1 };
  const alloc = autoAllocateGuests([ENTIRE_PROPERTY_RT], units, 3);
  const validation = validateGuestAllocations([ENTIRE_PROPERTY_RT], units, alloc, 3);
  assert.equal(validation.valid, true);
  assert.equal(validation.totalAllocated, 3);

  const payload = buildRoomSelectionsPayload([ENTIRE_PROPERTY_RT], units, alloc);
  assert.deepEqual(payload, [{ room_type_id: "rt-entire", units: 1, guests_allocated: 3 }]);
});

test("2. Multiple identical room selection (2x Deluxe for 3 guests)", () => {
  const units = { "rt-deluxe": 2 };
  const alloc = autoAllocateGuests(MULTI_ROOM_LIST, units, 3);
  const validation = validateGuestAllocations(MULTI_ROOM_LIST, units, alloc, 3);
  assert.equal(validation.valid, true);
  assert.equal(validation.totalCapacity, 4);
  assert.deepEqual(buildRoomSelectionsPayload(MULTI_ROOM_LIST, units, alloc), [
    { room_type_id: "rt-deluxe", units: 2, guests_allocated: 3 },
  ]);
});

test("3. Multiple room types in one property (1x Deluxe + 1x Family for 5 guests)", () => {
  const units = { "rt-deluxe": 1, "rt-family": 1 };
  const alloc = autoAllocateGuests(MULTI_ROOM_LIST, units, 5);
  const validation = validateGuestAllocations(MULTI_ROOM_LIST, units, alloc, 5);
  assert.equal(validation.valid, true);
  assert.equal(validation.totalAllocated, 5);
  assert.equal(validation.totalCapacity, 6);
  const payload = buildRoomSelectionsPayload(MULTI_ROOM_LIST, units, alloc);
  assert.equal(payload.length, 2);
  assert.equal(payload[0].guests_allocated + payload[1].guests_allocated, 5);
});

test("4. Guest allocation validation rejects over-capacity and mismatched sums", () => {
  // 5 guests across 2x Deluxe (capacity 4) -> invalid
  const units = { "rt-deluxe": 2 };
  const over = validateGuestAllocations(MULTI_ROOM_LIST, units, { "rt-deluxe": 5 }, 5);
  assert.equal(over.valid, false);

  // Mismatched allocation sum (allocated 3 when 4 guests requested) -> invalid
  const mismatch = validateGuestAllocations(MULTI_ROOM_LIST, units, { "rt-deluxe": 3 }, 4);
  assert.equal(mismatch.valid, false);
});

test("5. Inventory quantity limits clamp at available_units and block unavailable rooms", () => {
  const limited = { ...DELUXE_RT, available_units: 2 };
  const soldOut = { ...FAMILY_RT, available_units: 0 };
  const list = [limited, soldOut];

  const afterOverflow = updateRoomUnitSelection(list, {}, "rt-deluxe", 5);
  assert.equal(afterOverflow["rt-deluxe"], 2);
  assert.equal(canIncrementRoomUnit(limited, list, afterOverflow), false);
  assert.equal(canIncrementRoomUnit(soldOut, list, afterOverflow), false);
});

test("6. Entire-property versus individual-room exclusivity", () => {
  const withIndividual = { "rt-deluxe": 1 };
  assert.equal(canIncrementRoomUnit(ENTIRE_PROPERTY_RT, MULTI_ROOM_LIST, withIndividual), false);

  const switchedToEntire = updateRoomUnitSelection(MULTI_ROOM_LIST, withIndividual, "rt-entire", 1);
  assert.deepEqual(switchedToEntire, { "rt-entire": 1 });
  assert.equal(canIncrementRoomUnit(DELUXE_RT, MULTI_ROOM_LIST, switchedToEntire), false);

  const summary = computeSelectionCapacity(MULTI_ROOM_LIST, switchedToEntire);
  assert.equal(summary.hasEntirePropertySelected, true);
  assert.equal(summary.hasIndividualRoomsSelected, false);
});

test("7. Room selection payload omits zero-unit rooms and preserves allocations", () => {
  const units = { "rt-deluxe": 2, "rt-family": 0 };
  const allocs = { "rt-deluxe": 3, "rt-family": 1 };
  const payload = buildRoomSelectionsPayload(MULTI_ROOM_LIST, units, allocs);
  assert.deepEqual(payload, [
    { room_type_id: "rt-deluxe", units: 2, guests_allocated: 3 },
  ]);
});

test("8 & 12. Booking review intent signature & idempotency key lifecycle", () => {
  const baseParams = {
    stayId: "stay-07",
    checkIn: "2027-01-10",
    checkOut: "2027-01-13",
    guests: 3,
    roomSelections: [{ room_type_id: "rt-deluxe", units: 2, guests_allocated: 3 }],
  };
  const sig1 = buildBookingIntentSignature(baseParams);
  const sigRetry = buildBookingIntentSignature({ ...baseParams });
  assert.equal(sig1, sigRetry);

  const sigChangedRoom = buildBookingIntentSignature({
    ...baseParams,
    roomSelections: [{ room_type_id: "rt-family", units: 1, guests_allocated: 3 }],
  });
  assert.notEqual(sig1, sigChangedRoom);

  const k1 = generateIdempotencyKey("web");
  const k2 = generateIdempotencyKey("web");
  assert.ok(k1.startsWith("web-"));
  assert.notEqual(k1, k2);
  const r1 = generateRecoverySecret();
  const r2 = generateRecoverySecret();
  assert.ok(r1.length >= 40);
  assert.notEqual(r1, r2);
  assert.equal(isValidEmail("guest@tabi.travel"), true);
  assert.equal(isValidEmail("invalid-email"), false);
});

test("9 & 14. Successful booking vs premature/cancelled booking check", () => {
  assert.equal(hasConfirmedBackendBooking(null), false);
  assert.equal(
    hasConfirmedBackendBooking({
      id: "b-1",
      stay_id: "stay-07",
      guest_name: "Asha",
      guest_email: "asha@example.com",
      check_in: "2027-01-10",
      check_out: "2027-01-13",
      guests: 2,
      nights: 3,
      cleaning_fee_snapshot: 45,
      service_fee_snapshot: 34,
      total_price: 499,
      status: "cancelled",
      created_at: "2027-01-01T00:00:00Z",
    }),
    false
  );
  assert.equal(
    hasConfirmedBackendBooking({
      id: "b-2",
      stay_id: "stay-07",
      guest_name: "Asha",
      guest_email: "asha@example.com",
      check_in: "2027-01-10",
      check_out: "2027-01-13",
      guests: 2,
      nights: 3,
      cleaning_fee_snapshot: 45,
      service_fee_snapshot: 34,
      total_price: 499,
      status: "confirmed",
      created_at: "2027-01-01T00:00:00Z",
    }),
    true
  );
});

test("10 & 11 & 13. Stale inventory, changed price, and max bookable guests", () => {
  const refreshed = [
    { ...ENTIRE_PROPERTY_RT, available_units: 0 },
    { ...DELUXE_RT, available_units: 1, price_per_night: 125 },
    { ...FAMILY_RT, available_units: 0 },
  ];
  // Max bookable guests reflects live available rooms (1x Deluxe = 2)
  assert.equal(computeMaxBookableGuests(refreshed, 6), 2);
  // Stale selection (2 units when only 1 available) fails validation
  const staleCheck = validateGuestAllocations(
    refreshed,
    { "rt-deluxe": 2 },
    { "rt-deluxe": 2 },
    2
  );
  assert.equal(staleCheck.valid, false);
  // Valid single available unit passes guest allocation
  const validCheck = validateGuestAllocations(
    refreshed,
    { "rt-deluxe": 1 },
    { "rt-deluxe": 2 },
    2
  );
  assert.equal(validCheck.valid, true);
});

test("15. Deduplicate stay cards prevents duplicate chat cards", () => {
  const deduped = deduplicateStayCards([
    { id: "stay-01", slug: "s1", title: "One" },
    { id: "stay-01", slug: "s1", title: "One Dup" },
    { id: "stay-02", slug: "s2", title: "Two" },
  ]);
  assert.equal(deduped.length, 2);
  assert.deepEqual(
    deduped.map((d) => d.id),
    ["stay-01", "stay-02"]
  );
});

test("16. Unavailable room omission and refreshed pricing reconciliation", () => {
  const refreshedRooms = [
    {
      ...ENTIRE_PROPERTY_RT,
      room_type_id: "rt-available",
      slug: "garden-suite",
      name: "Garden Suite",
      is_entire_property: false,
      max_guests: 2,
      total_units: 2,
      available_units: 1,
      price_per_night: 320,
      subtotal: 960,
      cleaning_fee: 40,
      service_fee: 26,
    },
  ];

  // Clamping rt-available to available_units (1) and omitting missing rt-deleted in payload
  const clamped = updateRoomUnitSelection(
    refreshedRooms,
    { "rt-deleted": 1, "rt-available": 2 },
    "rt-available",
    2
  );
  assert.equal(clamped["rt-available"], 1);

  const payload = buildRoomSelectionsPayload(
    refreshedRooms,
    clamped,
    { "rt-deleted": 2, "rt-available": 2 }
  );
  assert.deepEqual(payload, [
    { room_type_id: "rt-available", units: 1, guests_allocated: 2 },
  ]);
  const cap = computeSelectionCapacity(refreshedRooms, clamped);
  assert.equal(cap.totalUnits, 1);
  assert.equal(cap.totalCapacity, 2);
});
