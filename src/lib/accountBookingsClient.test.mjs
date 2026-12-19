import assert from "node:assert/strict";
import { register } from "node:module";
import test from "node:test";

const rootUrl = new URL("../../src/", import.meta.url).href;
register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(specifier, context, nextResolve) {
        if (specifier.startsWith("@/")) {
          const target = ${JSON.stringify(rootUrl)} + specifier.slice(2) + (specifier.endsWith(".ts") ? "" : ".ts");
          return nextResolve(target, context);
        }
        return nextResolve(specifier, context);
      }`
    )
);

const {
  cancelAccountBookingApi,
  createAgentThread,
  createBooking,
  fetchAccountBookingApi,
  fetchAccountBookingsApi,
} = await import("./tabiApi.ts");

function mockFetchSequence(handlers) {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  globalThis.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
  let idx = 0;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const handler = handlers[Math.min(idx, handlers.length - 1)];
    idx += 1;
    return handler(String(url), init);
  };
  return {
    calls,
    restore() {
      globalThis.fetch = originalFetch;
      if (originalWindow === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = originalWindow;
      }
    },
  };
}

test("createBooking and createAgentThread include credentials", async () => {
  const mock = mockFetchSequence([
    async () =>
      new Response(
        JSON.stringify({
          id: "b-1",
          stay_id: "stay-01",
          guest_name: "Alice",
          guest_email: "alice@example.com",
          check_in: "2027-02-01",
          check_out: "2027-02-03",
          guests: 2,
          nights: 2,
          cleaning_fee_snapshot: 45,
          service_fee_snapshot: 20,
          total_price: 265,
          status: "confirmed",
          created_at: "2026-12-14T10:00:00Z",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      ),
    async () =>
      new Response(
        JSON.stringify({ thread_id: "t-1", thread_token: "tok-1" }),
        { status: 201, headers: { "Content-Type": "application/json" } }
      ),
  ]);

  try {
    const bookingRes = await createBooking({
      stay_id: "stay-01",
      guest_name: "Alice",
      guest_email: "alice@example.com",
      check_in: "2027-02-01",
      check_out: "2027-02-03",
      guests: 2,
    });
    assert.equal(bookingRes.ok, true);
    assert.equal(mock.calls[0].init.credentials, "include");
    assert.match(mock.calls[0].url, /\/api\/bookings$/);

    const threadRes = await createAgentThread("req-1");
    assert.deepEqual(threadRes, { thread_id: "t-1", thread_token: "tok-1" });
    assert.equal(mock.calls[1].init.credentials, "include");
    assert.match(mock.calls[1].url, /\/api\/agent\/threads$/);
  } finally {
    mock.restore();
  }
});

test("account booking APIs send credentials and handle list/detail/cancel", async () => {
  const sampleBooking = {
    id: "b-123",
    stay_id: "stay-03",
    guest_name: "Alice",
    guest_email: "alice@example.com",
    check_in: "2027-03-01",
    check_out: "2027-03-04",
    guests: 2,
    nights: 3,
    cleaning_fee_snapshot: 45,
    service_fee_snapshot: 30,
    total_price: 495,
    status: "confirmed",
    created_at: "2026-12-14T10:00:00Z",
    stay: {
      id: "stay-03",
      slug: "agonda-palolem-palm-cove-villa",
      title: "Palm Cove Villa",
      location: "Goa, India",
      hero_image: "/images/stays/goa.jpg",
      price_per_night: 140,
    },
    rooms: [],
  };

  const mock = mockFetchSequence([
    async () =>
      new Response(
        JSON.stringify({ items: [sampleBooking], total: 1 }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      ),
    async () =>
      new Response(JSON.stringify(sampleBooking), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    async () =>
      new Response(
        JSON.stringify({ ...sampleBooking, status: "cancelled" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      ),
    async () =>
      new Response(JSON.stringify({ detail: "Booking not found." }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }),
  ]);

  try {
    const list = await fetchAccountBookingsApi(25, 0);
    assert.equal(list.total, 1);
    assert.equal(list.items[0].id, "b-123");
    assert.equal(mock.calls[0].init.credentials, "include");
    assert.match(mock.calls[0].url, /\/api\/account\/bookings\?limit=25&offset=0$/);

    const detail = await fetchAccountBookingApi("b-123");
    assert.equal(detail.id, "b-123");
    assert.equal(mock.calls[1].init.credentials, "include");
    assert.match(mock.calls[1].url, /\/api\/account\/bookings\/b-123$/);

    const cancelled = await cancelAccountBookingApi("b-123");
    assert.equal(cancelled.status, "cancelled");
    assert.equal(mock.calls[2].init.method, "PATCH");
    assert.equal(mock.calls[2].init.credentials, "include");
    assert.match(mock.calls[2].url, /\/api\/account\/bookings\/b-123\/cancel$/);

    await assert.rejects(() => fetchAccountBookingApi("missing"), /Booking not found\./);
  } finally {
    mock.restore();
  }
});
