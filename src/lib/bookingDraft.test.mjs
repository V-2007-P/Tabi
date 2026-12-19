import test from "node:test";
import assert from "node:assert/strict";
import {
  BOOKING_DRAFT_STORAGE_KEY,
  BOOKING_DRAFT_TTL_MS,
  clearBookingDraft,
  readBookingDraft,
  saveBookingDraft,
  validateBookingDraft,
} from "./bookingDraft.ts";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test("bookingDraft persists across simulated unmount, validates staySlug, and strips secrets", () => {
  const storage = createMemoryStorage();
  const now = 1_700_000_000_000;

  const saved = saveBookingDraft(
    {
      staySlug: "agonda-palolem-palm-cove-villa",
      checkIn: "2026-12-27",
      checkOut: "2026-12-30",
      guests: 3,
      unitsByRoomId: { "rt-stay-23": 1 },
      allocationsByRoomId: { "rt-stay-23": 3 },
      // @ts-expect-error testing runtime stripping of unexpected secret fields
      accessToken: "secret-access-token",
      recoverySecret: "secret-recovery",
      password: "secret-password",
    },
    { now, storage }
  );

  assert.ok(saved);
  assert.equal("accessToken" in saved.draft, false);
  assert.equal("recoverySecret" in saved.draft, false);
  assert.equal("password" in saved.draft, false);

  // Matching stay slug restores draft after unmount/remount
  const restored = readBookingDraft("agonda-palolem-palm-cove-villa", {
    now: now + 5000,
    storage,
  });
  assert.deepEqual(restored, {
    staySlug: "agonda-palolem-palm-cove-villa",
    checkIn: "2026-12-27",
    checkOut: "2026-12-30",
    guests: 3,
    unitsByRoomId: { "rt-stay-23": 1 },
    allocationsByRoomId: { "rt-stay-23": 3 },
  });

  // Stay slug mismatch returns null without destroying the draft for the original stay
  assert.equal(
    readBookingDraft("munnar-high-range-tea-bungalow", {
      now: now + 5000,
      storage,
    }),
    null
  );
  assert.ok(
    readBookingDraft("agonda-palolem-palm-cove-villa", {
      now: now + 5000,
      storage,
    })
  );
});

test("bookingDraft rejects expired, corrupted, or invalid date/guest payloads", () => {
  const storage = createMemoryStorage();
  const now = 1_700_000_000_000;

  // Invalid dates / guests
  assert.equal(
    validateBookingDraft({
      staySlug: "stay-a",
      checkIn: "2026-12-30",
      checkOut: "2026-12-27",
      guests: 2,
    }),
    null
  );
  assert.equal(
    validateBookingDraft({
      staySlug: "stay-a",
      checkIn: "2026-02-30",
      checkOut: "2026-03-02",
      guests: 2,
    }),
    null
  );
  assert.equal(
    validateBookingDraft({
      staySlug: "stay-a",
      checkIn: "2026-12-27",
      checkOut: "2026-12-30",
      guests: 0,
    }),
    null
  );

  // Expiry purges draft
  saveBookingDraft(
    {
      staySlug: "stay-a",
      checkIn: "2026-12-27",
      checkOut: "2026-12-30",
      guests: 2,
    },
    { now, storage }
  );
  assert.equal(
    readBookingDraft("stay-a", { now: now + BOOKING_DRAFT_TTL_MS, storage }),
    null
  );
  assert.equal(storage.getItem(BOOKING_DRAFT_STORAGE_KEY), null);

  // Corrupted JSON purges draft
  storage.setItem(BOOKING_DRAFT_STORAGE_KEY, "{not-json");
  assert.equal(readBookingDraft("stay-a", { now, storage }), null);
  assert.equal(storage.getItem(BOOKING_DRAFT_STORAGE_KEY), null);

  // Explicit clearBookingDraft removes draft
  saveBookingDraft(
    {
      staySlug: "stay-a",
      checkIn: "2026-12-27",
      checkOut: "2026-12-30",
      guests: 2,
    },
    { now, storage }
  );
  clearBookingDraft({ storage });
  assert.equal(readBookingDraft("stay-a", { now, storage }), null);
});
