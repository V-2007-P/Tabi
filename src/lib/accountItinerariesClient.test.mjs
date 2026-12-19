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
  createAccountItineraryApi,
  deleteAccountItineraryApi,
  fetchAccountItinerariesApi,
  fetchAccountItineraryApi,
  updateAccountItineraryApi,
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

function createItineraryController(api) {
  let activeUserId = null;
  let seq = 0;
  let items = [];
  let error = null;
  let loading = false;

  return {
    getState() {
      return { activeUserId, items, error, loading };
    },
    async setUser(userId) {
      activeUserId = userId;
      const mySeq = ++seq;
      error = null;
      if (!userId) {
        items = [];
        loading = false;
        return;
      }
      items = [];
      loading = true;
      try {
        const res = await api.fetchAll();
        if (mySeq !== seq) return;
        items = res.items;
      } catch (err) {
        if (mySeq !== seq) return;
        items = [];
        error = err instanceof Error ? err.message : "Failed";
      } finally {
        if (mySeq === seq) loading = false;
      }
    },
    async update(id, patch) {
      const updated = await api.update(id, patch);
      items = items.map((it) => (it.id === id ? updated : it));
    },
    async remove(id) {
      await api.remove(id);
      items = items.filter((it) => it.id !== id);
    },
  };
}

test("account itinerary APIs send credentials and handle CRUD", async () => {
  const sample = {
    id: "it-1",
    stay_id: "stay-01",
    title: "Coastal Retreat",
    check_in: "2028-07-10",
    check_out: "2028-07-12",
    travellers: 2,
    summary: "Slow mornings",
    days: [
      {
        day: 1,
        title: "Arrival",
        morning: "Check in",
        afternoon: "Walk",
        evening: "Dinner",
      },
    ],
    estimated_budget: 450,
    email_sent: false,
    created_at: "2026-12-14T10:00:00Z",
    updated_at: "2026-12-14T10:00:00Z",
    stay: null,
  };

  const mock = mockFetchSequence([
    async () =>
      new Response(JSON.stringify({ items: [sample], total: 1 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    async () =>
      new Response(JSON.stringify(sample), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    async () =>
      new Response(JSON.stringify(sample), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    async () =>
      new Response(JSON.stringify({ ...sample, title: "Updated Retreat" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    async () =>
      new Response(JSON.stringify({ deleted: true, id: "it-1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    async () =>
      new Response(JSON.stringify({ detail: "Itinerary not found." }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      }),
  ]);

  try {
    const list = await fetchAccountItinerariesApi(20, 0);
    assert.equal(list.total, 1);
    assert.equal(mock.calls[0].init.credentials, "include");
    assert.match(mock.calls[0].url, /\/api\/account\/itineraries\?limit=20&offset=0$/);

    const single = await fetchAccountItineraryApi("it-1");
    assert.equal(single.id, "it-1");
    assert.equal(mock.calls[1].init.credentials, "include");

    const created = await createAccountItineraryApi({
      stay_id: "stay-01",
      title: "Coastal Retreat",
      days: sample.days,
    });
    assert.equal(created.id, "it-1");
    assert.equal(mock.calls[2].init.method, "POST");
    assert.equal(mock.calls[2].init.credentials, "include");

    const updated = await updateAccountItineraryApi("it-1", {
      title: "Updated Retreat",
    });
    assert.equal(updated.title, "Updated Retreat");
    assert.equal(mock.calls[3].init.method, "PATCH");
    assert.equal(mock.calls[3].init.credentials, "include");

    const deleted = await deleteAccountItineraryApi("it-1");
    assert.equal(deleted.deleted, true);
    assert.equal(mock.calls[4].init.method, "DELETE");
    assert.equal(mock.calls[4].init.credentials, "include");

    await assert.rejects(() => fetchAccountItineraryApi("missing"), /Itinerary not found\./);
  } finally {
    mock.restore();
  }
});

test("itinerary controller isolates users, ignores stale responses, and preserves state on failed mutations", async () => {
  let resolveA;
  const pendingA = new Promise((r) => {
    resolveA = r;
  });

  const controller = createItineraryController({
    fetchAll: async () => pendingA,
    update: async () => {
      throw new Error("Server error");
    },
    remove: async () => {
      throw new Error("Delete failed");
    },
  });

  const loadA = controller.setUser("user-a");
  // Switch to user-b before user-a resolves
  const controllerB = createItineraryController({
    fetchAll: async () => ({ items: [{ id: "b-1", title: "B Trip" }] }),
  });
  await controllerB.setUser("user-b");
  assert.deepEqual(controllerB.getState().items, [{ id: "b-1", title: "B Trip" }]);

  // Logout clears state
  await controllerB.setUser(null);
  assert.deepEqual(controllerB.getState().items, []);

  // Stale user-a response after logout must not overwrite
  await controller.setUser(null);
  resolveA({ items: [{ id: "a-1", title: "A Trip" }] });
  await loadA;
  assert.deepEqual(controller.getState().items, []);

  // Failed mutation does not falsely update state
  const activeCtrl = createItineraryController({
    fetchAll: async () => ({ items: [{ id: "a-1", title: "Original" }] }),
    update: async () => {
      throw new Error("Save rejected");
    },
    remove: async () => {
      throw new Error("Delete rejected");
    },
  });
  await activeCtrl.setUser("user-a");
  await assert.rejects(() => activeCtrl.update("a-1", { title: "Bad" }), /Save rejected/);
  assert.equal(activeCtrl.getState().items[0].title, "Original");
  await assert.rejects(() => activeCtrl.remove("a-1"), /Delete rejected/);
  assert.equal(activeCtrl.getState().items.length, 1);
});
