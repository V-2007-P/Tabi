import test from "node:test";
import assert from "node:assert/strict";

function createWishlistController(api) {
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
        const res = await api.fetchWishlist(userId);
        if (mySeq !== seq || activeUserId !== userId) return;
        items = res.items;
      } catch (err) {
        if (mySeq !== seq || activeUserId !== userId) return;
        error = err.message;
      } finally {
        if (mySeq === seq && activeUserId === userId) {
          loading = false;
        }
      }
    },
    async toggle(stayId) {
      if (!activeUserId) return;
      const uid = activeUserId;
      const mySeq = ++seq;
      const exists = items.some((i) => i.stay_id === stayId);
      error = null;
      try {
        if (exists) {
          await api.removeStay(uid, stayId);
        } else {
          await api.addStay(uid, stayId);
        }
        const latest = await api.fetchWishlist(uid);
        if (mySeq !== seq || activeUserId !== uid) return;
        items = latest.items;
      } catch (err) {
        if (mySeq !== seq || activeUserId !== uid) return;
        error = err.message;
      }
    },
  };
}

test("wishlist controller handles login, logout, account switching, stale async responses, and failed API calls", async () => {
  let resolveUserA;
  const userAList = [{ stay_id: "stay-01", title: "Deodar Chalet" }];
  const userBList = [{ stay_id: "stay-09", title: "Jaipur Haveli" }];

  const api = {
    fetchWishlist(uid) {
      if (uid === "user-a") {
        return new Promise((resolve) => {
          resolveUserA = () => resolve({ items: userAList });
        });
      }
      return Promise.resolve({ items: userBList });
    },
    async addStay() {
      throw new Error("Server error 500");
    },
    async removeStay() {},
  };

  const ctrl = createWishlistController(api);

  // 1. Start login as User A (slow response), then switch to User B before A resolves
  const pA = ctrl.setUser("user-a");
  assert.equal(ctrl.getState().loading, true);
  assert.deepEqual(ctrl.getState().items, []);

  await ctrl.setUser("user-b");
  assert.deepEqual(ctrl.getState().items, userBList);
  assert.equal(ctrl.getState().loading, false);

  // 2. Stale User A response resolves later -> must NOT overwrite User B
  resolveUserA();
  await pA;
  assert.equal(ctrl.getState().activeUserId, "user-b");
  assert.deepEqual(ctrl.getState().items, userBList);

  // 3. Failed API call must NOT falsely update items
  await ctrl.toggle("stay-02");
  assert.equal(ctrl.getState().error, "Server error 500");
  assert.deepEqual(ctrl.getState().items, userBList);

  // 4. Logout clears account-specific wishlist state
  await ctrl.setUser(null);
  assert.deepEqual(ctrl.getState().items, []);
  assert.equal(ctrl.getState().error, null);
});
