import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTH_CROSS_TAB_INTENT_KEY,
  AUTH_INTENT_LOCK_NAME,
  AUTH_INTENT_STORAGE_KEY,
  AUTH_INTENT_TTL_MS,
  PENDING_POST_AUTH_ACTION_KEY,
  clearAuthIntent,
  clearPendingPostAuthAction,
  consumeAuthIntent,
  consumePendingPostAuthAction,
  isIntentExpired,
  isNonNavigationIntent,
  peekAuthIntent,
  peekPendingPostAuthAction,
  sanitizeReturnPath,
  saveAuthIntent,
  savePendingPostAuthAction,
  validateAuthIntent,
} from "./authIntent.ts";

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key) {
      map.delete(key);
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

test("sanitizeReturnPath accepts safe relative paths and rejects unsafe redirect URLs", () => {
  assert.equal(
    sanitizeReturnPath("/stays/manali-deodar-glass-chalet"),
    "/stays/manali-deodar-glass-chalet"
  );
  assert.equal(sanitizeReturnPath("/dashboard?tab=bookings#top"), "/dashboard?tab=bookings#top");

  const unsafeInputs = [
    "",
    "   ",
    "https://evil.example/phish",
    "http://localhost:3000/stays/x",
    "//evil.example/steal",
    "///evil.example/steal",
    "/\\evil.example",
    "\\evil.example",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "/%2f/evil.example",
    "%2F%2Fevil.example",
    "/%5cevil.example",
    "https%3A%2F%2Fevil.example",
    "/stays/foo\nLocation: https://evil.example",
    "stays/no-leading-slash",
  ];
  for (const bad of unsafeInputs) {
    assert.equal(sanitizeReturnPath(bad), null, `Expected null for ${bad}`);
  }
});

test("save, peek, and consume lifecycle supports every intent type and consumes exactly once", async () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;

  const cases = [
    {
      type: "navigate",
      returnTo: "/stays/udaipur-pichola-lake-haveli",
      staySlug: "udaipur-pichola-lake-haveli",
    },
    {
      type: "open_concierge",
      returnTo: "/#discover",
      mode: "voice",
      prompt: "Plan a 3-day misty tea estate trip in Munnar",
    },
    {
      type: "apply_filter",
      returnTo: "/#discover",
      category: "Alpine",
      state: "Kerala",
      searchQuery: "tea",
      sortBy: "top_rated",
    },
    {
      type: "toggle_save",
      returnTo: "/#discover",
      stayId: "stay-26",
    },
    {
      type: "toggle_compare",
      returnTo: "/#discover",
      stayId: "stay-27",
    },
    {
      type: "open_saved_drawer",
      returnTo: "/#discover",
    },
    {
      type: "remove_saved",
      returnTo: "/stays/munnar-high-range-tea-bungalow",
      stayId: "stay-26",
    },
    {
      type: "clear_saved",
      returnTo: "/dashboard",
    },
    {
      type: "open_compare_modal",
      returnTo: "/#discover",
    },
    {
      type: "remove_compare",
      returnTo: "/stays/munnar-high-range-tea-bungalow",
      stayId: "stay-27",
    },
    {
      type: "clear_compare",
      returnTo: "/#discover",
    },
    {
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "select_stay",
      stayId: "stay-2",
    },
    {
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "select_days",
      stayId: "stay-2",
      dayCount: 4,
    },
    {
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "toggle_activity",
      stayId: "stay-2",
      dayNumber: 2,
      activityId: "d2-m",
    },
    {
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "add_activity",
      stayId: "stay-2",
      dayNumber: 1,
      activityTitle: "Sunset chai by the river",
    },
    {
      type: "resume_booking",
      returnTo: "/stays/munnar-high-range-tea-bungalow",
      staySlug: "munnar-high-range-tea-bungalow",
      checkIn: "2027-02-10",
      checkOut: "2027-02-13",
      guests: 2,
      unitsByRoomId: { "rt-stay-26": 1 },
      allocationsByRoomId: { "rt-stay-26": 2 },
    },
  ];

  for (const intent of cases) {
    const saved = saveAuthIntent(intent, { now: baseNow, storage });
    assert.ok(saved);
    assert.equal(saved.expiresAt, baseNow + AUTH_INTENT_TTL_MS);

    // Peek reads without consuming
    const peeked1 = peekAuthIntent({ now: baseNow + 1000, storage });
    const peeked2 = peekAuthIntent({ now: baseNow + 2000, storage });
    assert.deepEqual(peeked1, intent);
    assert.deepEqual(peeked2, intent);

    // Consume returns once, then null
    const consumed = await consumeAuthIntent({ now: baseNow + 3000, storage });
    assert.deepEqual(consumed, intent);
    assert.equal(peekAuthIntent({ now: baseNow + 4000, storage }), null);
    assert.equal(await consumeAuthIntent({ now: baseNow + 5000, storage }), null);
  }
});

test("expired, malformed, invalid-type, and secret-bearing payloads are rejected safely", async () => {
  const storage = createMemoryStorage();
  const baseNow = 1_700_000_000_000;

  // Expiry check
  saveAuthIntent(
    { type: "navigate", returnTo: "/dashboard" },
    { now: baseNow, storage }
  );
  assert.equal(
    isIntentExpired({ expiresAt: baseNow + AUTH_INTENT_TTL_MS }, baseNow + AUTH_INTENT_TTL_MS),
    true
  );
  assert.equal(peekAuthIntent({ now: baseNow + AUTH_INTENT_TTL_MS + 1, storage }), null);
  assert.equal(storage.getItem(AUTH_INTENT_STORAGE_KEY), null);

  // Malformed JSON
  storage.setItem(AUTH_INTENT_STORAGE_KEY, "{not-valid-json");
  assert.equal(peekAuthIntent({ now: baseNow, storage }), null);
  assert.equal(storage.getItem(AUTH_INTENT_STORAGE_KEY), null);

  // Invalid intent type
  storage.setItem(
    AUTH_INTENT_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      createdAt: baseNow,
      expiresAt: baseNow + 60_000,
      intent: { type: "exec_arbitrary", returnTo: "/dashboard" },
    })
  );
  assert.equal(await consumeAuthIntent({ now: baseNow, storage }), null);

  // Unknown/secret properties are stripped by validateAuthIntent
  const validated = validateAuthIntent({
    type: "navigate",
    returnTo: "/dashboard",
    password: "should-not-persist",
    accessToken: "secret-token",
  });
  assert.ok(validated);
  assert.equal("password" in validated, false);
  assert.equal("accessToken" in validated, false);

  // Unsafe returnTo cannot be saved
  assert.equal(
    saveAuthIntent(
      { type: "navigate", returnTo: "https://evil.example" },
      { now: baseNow, storage }
    ),
    null
  );

  // clearAuthIntent removes stored item cleanly
  saveAuthIntent({ type: "navigate", returnTo: "/dashboard" }, { now: baseNow, storage });
  clearAuthIntent({ storage });
  assert.equal(peekAuthIntent({ now: baseNow, storage }), null);
});

test("missing sessionStorage or SSR environment degrades safely without throwing", async () => {
  assert.equal(
    saveAuthIntent({ type: "navigate", returnTo: "/dashboard" }, { storage: null }),
    null
  );
  assert.equal(peekAuthIntent({ storage: null }), null);
  assert.equal(await consumeAuthIntent({ storage: null }), null);
  assert.doesNotThrow(() => clearAuthIntent({ storage: null }));

  // In Node without window global, default storage resolves to null safely
  assert.equal(peekAuthIntent(), null);
  assert.equal(await consumeAuthIntent(), null);
});

test("triple-encoded redirects, literal % in queries, malformed path encoding, and booking date/map validation", () => {
  // Legitimate percent character in query string is allowed
  assert.equal(sanitizeReturnPath("/stays?q=100%"), "/stays?q=100%");
  assert.equal(sanitizeReturnPath("/stays?q=50%25&sort=top"), "/stays?q=50%25&sort=top");

  // Triple-encoded redirect attempts are rejected
  assert.equal(sanitizeReturnPath("/%25252f/evil.example"), null);
  assert.equal(sanitizeReturnPath("%25252F%25252Fevil.example"), null);
  assert.equal(sanitizeReturnPath("/%25255cevil.example"), null);

  // Malformed percent encoding in pathname is rejected
  assert.equal(sanitizeReturnPath("/stays/%E0%A4%A"), null);
  assert.equal(sanitizeReturnPath("/stays/%ZZ"), null);
  assert.equal(sanitizeReturnPath("/stays/100%"), null);

  const baseBooking = {
    type: "resume_booking",
    returnTo: "/stays/manali-deodar-glass-chalet",
    staySlug: "manali-deodar-glass-chalet",
    checkIn: "2027-03-10",
    checkOut: "2027-03-13",
    guests: 2,
  };

  // Checkout equal to check-in -> rejected
  assert.equal(
    validateAuthIntent({ ...baseBooking, checkIn: "2027-03-10", checkOut: "2027-03-10" }),
    null
  );

  // Checkout earlier than check-in -> rejected
  assert.equal(
    validateAuthIntent({ ...baseBooking, checkIn: "2027-03-10", checkOut: "2027-03-08" }),
    null
  );

  // Invalid calendar dates -> rejected
  assert.equal(
    validateAuthIntent({ ...baseBooking, checkIn: "2027-02-30", checkOut: "2027-03-02" }),
    null
  );
  assert.equal(
    validateAuthIntent({ ...baseBooking, checkIn: "2027-04-30", checkOut: "2027-04-31" }),
    null
  );
  assert.equal(
    validateAuthIntent({ ...baseBooking, checkIn: "2027-13-01", checkOut: "2027-13-05" }),
    null
  );

  // Excessive room-map entries (> 20) -> rejected
  const oversizedMap = {};
  for (let i = 0; i < 21; i += 1) {
    oversizedMap[`rt-${i}`] = 1;
  }
  assert.equal(
    validateAuthIntent({ ...baseBooking, unitsByRoomId: oversizedMap }),
    null
  );
  assert.equal(
    validateAuthIntent({ ...baseBooking, allocationsByRoomId: oversizedMap }),
    null
  );

  // Valid 20-entry map succeeds
  const maxValidMap = {};
  for (let i = 0; i < 20; i += 1) {
    maxValidMap[`rt-${i}`] = 1;
  }
  assert.ok(validateAuthIntent({ ...baseBooking, unitsByRoomId: maxValidMap }));
});

test("cross-tab intent bridge restores intent in a new tab and clears both stores on consume", async () => {
  const tabA_session = createMemoryStorage();
  const tabB_session = createMemoryStorage();
  const sharedLocal = createMemoryStorage();
  const now = 1_700_000_000_000;

  const intent = {
    type: "open_concierge",
    returnTo: "/#discover",
    prompt: "Find a misty tea estate in Munnar",
  };

  saveAuthIntent(intent, {
    now,
    storage: tabA_session,
    crossTabStorage: sharedLocal,
  });

  // Tab B has empty sessionStorage, but can peek & consume via shared localStorage
  assert.deepEqual(
    peekAuthIntent({ now: now + 1000, storage: tabB_session, crossTabStorage: sharedLocal }),
    intent
  );

  const consumed = await consumeAuthIntent({
    now: now + 2000,
    storage: tabB_session,
    crossTabStorage: sharedLocal,
  });
  assert.deepEqual(consumed, intent);

  // Both Tab A sessionStorage and shared localStorage are cleared after consumption
  assert.equal(sharedLocal.getItem(AUTH_CROSS_TAB_INTENT_KEY), null);
  assert.equal(
    await consumeAuthIntent({ now: now + 3000, storage: tabB_session, crossTabStorage: sharedLocal }),
    null
  );
});

function createMockWebLocks() {
  const queues = new Map();
  const requestedNames = [];
  return {
    requestedNames,
    request(name, callback) {
      requestedNames.push(name);
      const prev = queues.get(name) ?? Promise.resolve();
      const next = prev.then(() => Promise.resolve().then(() => callback()));
      queues.set(name, next.catch(() => {}));
      return next;
    },
  };
}

test("simultaneous cross-tab consumption with Web Locks allows exactly one consumer", async () => {
  const tabA_session = createMemoryStorage();
  const tabB_session = createMemoryStorage();
  const tabC_session = createMemoryStorage();
  const sharedLocal = createMemoryStorage();
  const locks = createMockWebLocks();
  const now = 1_700_000_000_000;

  const intent = {
    type: "toggle_save",
    returnTo: "/#discover",
    stayId: "stay-12",
  };

  saveAuthIntent(intent, {
    now,
    storage: tabA_session,
    crossTabStorage: sharedLocal,
  });

  const [resB, resC] = await Promise.all([
    consumeAuthIntent({
      now: now + 1000,
      storage: tabB_session,
      crossTabStorage: sharedLocal,
      locks,
    }),
    consumeAuthIntent({
      now: now + 1000,
      storage: tabC_session,
      crossTabStorage: sharedLocal,
      locks,
    }),
  ]);

  assert.deepEqual(locks.requestedNames, [AUTH_INTENT_LOCK_NAME, AUTH_INTENT_LOCK_NAME]);
  const successes = [resB, resC].filter((r) => r !== null);
  assert.equal(successes.length, 1);
  assert.deepEqual(successes[0], intent);
  assert.equal(sharedLocal.getItem(AUTH_CROSS_TAB_INTENT_KEY), null);
});

test("consumeAuthIntent handles Web Locks unavailable and lock rejection safely", async () => {
  const storage = createMemoryStorage();
  const crossTab = createMemoryStorage();
  const now = 1_700_000_000_000;

  const intent = {
    type: "apply_filter",
    returnTo: "/#discover",
    category: "Beach",
  };

  // Web Locks unavailable (locks: null) still works safely
  saveAuthIntent(intent, { now, storage, crossTabStorage: crossTab });
  const consumedNoLocks = await consumeAuthIntent({
    now: now + 500,
    storage,
    crossTabStorage: crossTab,
    locks: null,
  });
  assert.deepEqual(consumedNoLocks, intent);
  assert.equal(storage.getItem(AUTH_INTENT_STORAGE_KEY), null);
  assert.equal(crossTab.getItem(AUTH_CROSS_TAB_INTENT_KEY), null);

  // Lock rejection/failure fails closed without consuming or throwing
  saveAuthIntent(intent, { now, storage, crossTabStorage: crossTab });
  const failingLocks = {
    async request() {
      throw new Error("SecurityError: Web Locks blocked");
    },
  };
  const consumedOnError = await consumeAuthIntent({
    now: now + 500,
    storage,
    crossTabStorage: crossTab,
    locks: failingLocks,
  });
  assert.equal(consumedOnError, null);
});

test("non-navigation intents survive login into pending post-auth handoff and consume once (StrictMode-safe)", async () => {
  const tabA_session = createMemoryStorage();
  const tabB_session = createMemoryStorage();
  const sharedLocal = createMemoryStorage();
  const locks = createMockWebLocks();
  const now = 1_700_000_000_000;

  const nonNavIntents = [
    {
      type: "open_concierge",
      returnTo: "/#discover",
      mode: "voice",
      prompt: "Plan 3 nights in Coorg",
    },
    {
      type: "apply_filter",
      returnTo: "/#discover",
      category: "Alpine",
      state: "Himachal Pradesh",
      searchQuery: "chalet",
    },
    {
      type: "toggle_save",
      returnTo: "/#discover",
      stayId: "stay-42",
    },
    {
      type: "toggle_compare",
      returnTo: "/#discover",
      stayId: "stay-43",
    },
    {
      type: "open_saved_drawer",
      returnTo: "/dashboard",
    },
    {
      type: "remove_saved",
      returnTo: "/stays/udaipur-pichola-lake-haveli",
      stayId: "stay-11",
    },
    {
      type: "clear_saved",
      returnTo: "/#discover",
    },
    {
      type: "open_compare_modal",
      returnTo: "/#discover",
    },
    {
      type: "remove_compare",
      returnTo: "/#discover",
      stayId: "stay-12",
    },
    {
      type: "clear_compare",
      returnTo: "/#discover",
    },
    {
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "add_activity",
      stayId: "stay-5",
      dayNumber: 2,
      activityTitle: "Morning heritage walk",
    },
    {
      type: "resume_booking",
      returnTo: "/stays/munnar-high-range-tea-bungalow",
      staySlug: "munnar-high-range-tea-bungalow",
      checkIn: "2027-04-10",
      checkOut: "2027-04-14",
      guests: 2,
      unitsByRoomId: { "rt-1": 1 },
      allocationsByRoomId: { "rt-1": 2 },
    },
  ];

  for (const intent of nonNavIntents) {
    assert.equal(isNonNavigationIntent(intent), true);

    saveAuthIntent(intent, {
      now,
      storage: tabA_session,
      crossTabStorage: sharedLocal,
    });

    const consumed = await consumeAuthIntent({
      now: now + 1000,
      storage: tabB_session,
      crossTabStorage: sharedLocal,
      locks,
    });
    assert.deepEqual(consumed, intent);
    assert.equal(isNonNavigationIntent(consumed), true);

    const queued = savePendingPostAuthAction(consumed, {
      now: now + 1000,
      storage: tabB_session,
    });
    assert.ok(queued);
    assert.deepEqual(queued.intent, intent);

    // Mismatched handler type does NOT discard the queued action
    const wrongType = intent.type === "open_concierge" ? "toggle_save" : "open_concierge";
    assert.equal(
      consumePendingPostAuthAction(wrongType, { now: now + 1500, storage: tabB_session }),
      null
    );
    assert.ok(peekPendingPostAuthAction({ now: now + 1500, storage: tabB_session }));

    // StrictMode simulation: double effect call consumes exactly once
    const first = consumePendingPostAuthAction(intent.type, {
      now: now + 2000,
      storage: tabB_session,
    });
    const second = consumePendingPostAuthAction(intent.type, {
      now: now + 2000,
      storage: tabB_session,
    });
    assert.deepEqual(first, intent);
    assert.equal(second, null);
    assert.equal(tabB_session.getItem(PENDING_POST_AUTH_ACTION_KEY), null);
  }
});

test("pending post-auth actions reject expired, invalid, or navigate payloads and clean up", () => {
  const storage = createMemoryStorage();
  const now = 1_700_000_000_000;

  // Navigate intent cannot be queued as a pending non-navigation action
  assert.equal(
    savePendingPostAuthAction({ type: "navigate", returnTo: "/dashboard" }, { now, storage }),
    null
  );

  // Expired pending action is rejected and purged
  savePendingPostAuthAction(
    { type: "toggle_save", returnTo: "/#discover", stayId: "stay-7" },
    { now, storage }
  );
  assert.equal(
    peekPendingPostAuthAction({ now: now + AUTH_INTENT_TTL_MS + 1, storage }),
    null
  );
  assert.equal(storage.getItem(PENDING_POST_AUTH_ACTION_KEY), null);

  // Malformed JSON is rejected and purged
  storage.setItem(PENDING_POST_AUTH_ACTION_KEY, "{broken-json");
  assert.equal(peekPendingPostAuthAction({ now, storage }), null);
  assert.equal(storage.getItem(PENDING_POST_AUTH_ACTION_KEY), null);

  // clearPendingPostAuthAction removes stored item
  savePendingPostAuthAction(
    { type: "open_concierge", returnTo: "/#discover", prompt: "Goa" },
    { now, storage }
  );
  clearPendingPostAuthAction({ storage });
  assert.equal(peekPendingPostAuthAction({ now, storage }), null);
});

test("remove_saved and remove_compare reject missing or oversized stayId", () => {
  assert.equal(
    validateAuthIntent({ type: "remove_saved", returnTo: "/#discover", stayId: "" }),
    null
  );
  assert.equal(
    validateAuthIntent({ type: "remove_compare", returnTo: "/#discover", stayId: "   " }),
    null
  );
  assert.equal(
    validateAuthIntent({
      type: "remove_saved",
      returnTo: "/#discover",
      stayId: "x".repeat(65),
    }),
    null
  );
  assert.equal(
    validateAuthIntent({
      type: "clear_compare",
      returnTo: "https://evil.example",
    }),
    null
  );
});

test("open_concierge preserves mode chat/voice and ignores invalid mode values", () => {
  assert.deepEqual(
    validateAuthIntent({
      type: "open_concierge",
      returnTo: "/#discover",
      mode: "voice",
      prompt: "Beach stay in Goa",
    }),
    {
      type: "open_concierge",
      returnTo: "/#discover",
      mode: "voice",
      prompt: "Beach stay in Goa",
    }
  );
  assert.deepEqual(
    validateAuthIntent({
      type: "open_concierge",
      returnTo: "/",
      mode: "invalid_mode",
    }),
    {
      type: "open_concierge",
      returnTo: "/",
    }
  );
});

test("customize_itinerary enforces operation-specific allowlists and rejects invalid payloads", () => {
  assert.equal(
    validateAuthIntent({
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "exec_script",
    }),
    null
  );
  assert.equal(
    validateAuthIntent({
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "select_days",
      dayCount: 9,
    }),
    null
  );
  assert.equal(
    validateAuthIntent({
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "toggle_activity",
      stayId: "stay-1",
      dayNumber: 0,
      activityId: "d1-m",
    }),
    null
  );
  assert.equal(
    validateAuthIntent({
      type: "customize_itinerary",
      returnTo: "/#itinerary",
      operation: "add_activity",
      dayNumber: 2,
      activityTitle: "   ",
    }),
    null
  );

  const valid = validateAuthIntent({
    type: "customize_itinerary",
    returnTo: "/#itinerary",
    operation: "add_activity",
    stayId: "stay-3",
    dayNumber: 2,
    activityTitle: "Tea tasting",
    unexpectedField: "strip-me",
  });
  assert.deepEqual(valid, {
    type: "customize_itinerary",
    returnTo: "/#itinerary",
    operation: "add_activity",
    stayId: "stay-3",
    dayNumber: 2,
    activityTitle: "Tea tasting",
  });
});

test("open_saved_drawer from stay detail sanitizes returnTo and consumes exactly once", async () => {
  const storage = createMemoryStorage();
  const crossTab = createMemoryStorage();
  const now = 1_700_000_000_000;

  const intent = {
    type: "open_saved_drawer",
    returnTo: "/stays/agonda-palolem-palm-cove-villa",
  };

  assert.equal(
    validateAuthIntent({ type: "open_saved_drawer", returnTo: "https://evil.example" }),
    null
  );

  const saved = saveAuthIntent(intent, { now, storage, crossTabStorage: crossTab });
  assert.ok(saved);
  assert.deepEqual(saved.intent, intent);

  const consumed = await consumeAuthIntent({ now: now + 500, storage, crossTabStorage: crossTab });
  assert.deepEqual(consumed, intent);

  const queued = savePendingPostAuthAction(consumed, { now: now + 500, storage });
  assert.ok(queued);

  assert.deepEqual(
    consumePendingPostAuthAction("open_saved_drawer", { now: now + 1000, storage }),
    intent
  );
  assert.equal(
    consumePendingPostAuthAction("open_saved_drawer", { now: now + 1000, storage }),
    null
  );
});

test("consumeAuthIntent Web Locks unavailable fallback rejects corrupt/expired intents and consumes once in single tab", async () => {
  const storage = createMemoryStorage();
  const crossTab = createMemoryStorage();
  const now = 1_700_000_000_000;

  // Corrupt JSON rejected safely without Web Locks
  storage.setItem(AUTH_INTENT_STORAGE_KEY, "{corrupt");
  assert.equal(
    await consumeAuthIntent({ now, storage, crossTabStorage: crossTab, locks: null }),
    null
  );
  assert.equal(storage.getItem(AUTH_INTENT_STORAGE_KEY), null);

  // Expired intent rejected safely without Web Locks
  saveAuthIntent(
    { type: "open_concierge", returnTo: "/", mode: "chat", prompt: "Goa" },
    { now, storage, crossTabStorage: crossTab }
  );
  assert.equal(
    await consumeAuthIntent({
      now: now + AUTH_INTENT_TTL_MS + 1,
      storage,
      crossTabStorage: crossTab,
      locks: null,
    }),
    null
  );

  // Single-tab valid intent consumed once when Web Locks unavailable
  const valid = { type: "open_concierge", returnTo: "/", mode: "voice", prompt: "Coorg" };
  saveAuthIntent(valid, { now, storage, crossTabStorage: crossTab });
  assert.deepEqual(
    await consumeAuthIntent({ now: now + 100, storage, crossTabStorage: crossTab, locks: null }),
    valid
  );
  assert.equal(
    await consumeAuthIntent({ now: now + 200, storage, crossTabStorage: crossTab, locks: null }),
    null
  );
});
