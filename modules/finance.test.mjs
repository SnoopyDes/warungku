import test from "node:test";
import assert from "node:assert/strict";
import { occurrences } from "./finance.mjs";

test("Monthly bills stay anchored to original day. Payment and receipt apply to one period.", () => {
  const bills = occurrences(
    [
      {
        id: "a",
        date: "2024-01-31",
        due: "2024-02-02",
        repeat: "Bulanan",
        paid: true,
        receipt: "x",
        amount: 123,
      },
    ],
    "2024-03-31",
  );
  assert.deepEqual(
    bills.map((b) => b.date),
    ["2024-01-31", "2024-02-29", "2024-03-31"],
  );
  assert.equal(bills[1].due, "2024-03-02");
  assert.equal(bills[1].paid, false);
  assert.ok(!bills[1].receipt);
});
import { apply, notifications, report } from "./finance.mjs";
const date = "2026-12-16";
const now = "2026-12-16T06:00:00Z";
const ctx = { now, branch: "A", can: (k) => k === "expenses", uid: "u" };
const payload = {
  date,
  due: date,
  amount: 3000,
  paid: false,
  receipt: null,
  variable: false,
  category: "Air",
  note: "",
  repeat: "Sekali",
  excluded: false,
};
test("Profit uses sale snapshot and WIB. Settlement, transfers and stock purchases do not change profit.", () => {
  const sale = {
    branch: "A",
    at: "2026-12-15T17:00:00Z",
    kind: "sale",
    revenue: 35000,
    cogs: 27000,
  };
  const data = {
    prefs: {},
    expenses: [],
    moves: [
      sale,
      { ...sale, branch: "B" },
      { ...sale, kind: "sent" },
      { ...sale, at: "2026-12-15T16:59:59Z" },
    ],
  };
  apply(data, "finance.add", payload, ctx);
  apply(data, "finance.add", { ...payload, excluded: true }, ctx);
  const r = report(data, "A", date, date);
  assert.equal(r.gross, 8000);
  assert.equal(r.net, 5000);
  assert.equal(report(data, "all", date, date).net, 13000);
  data.products = [{ prices: { A: { pcs: 4200 } } }];
  const update = { id: data.expenses[0].id, date, paid: true, amount: 3000 };
  assert.throws(() =>
    apply(data, "finance.update", update, { ...ctx, branch: "B" }),
  );
  apply(data, "finance.update", update, ctx);
  assert.deepEqual(report(data, "A", date, date), r);
});
test("Variable bills, invalid dates, permissions and push preferences", () => {
  const data = { prefs: { u: { stars: ["x"] } }, expenses: [], moves: [] };
  const no = { ...ctx, can: () => false };
  assert.throws(() => apply(data, "finance.add", payload, no));
  assert.throws(() =>
    apply(data, "finance.add", { ...payload, date: "2026-02-30" }, ctx),
  );
  apply(data, "finance.add", { ...payload, variable: true, amount: null }, ctx);
  assert.equal(report(data, "A", date, date).pending, 1);
  assert.deepEqual(notifications(data, no), []);
  assert.deepEqual(notifications(data, ctx, true), []);
  apply(
    data,
    "finance.prefs",
    { push: true, time: "13:00", disabled: [] },
    ctx,
  );
  assert.deepEqual(data.prefs.u.stars, ["x"]);
  assert.equal(notifications(data, ctx, true).length, 1);
  assert.equal(
    notifications(data, { ...ctx, now: "2026-12-16T05:59:00Z" }, true).length,
    0,
  );
  apply(data, "finance.read", {}, ctx);
  assert.deepEqual(notifications(data, ctx, true), []);
});
test("Stock reminders use branch threshold, hide loss warnings without cost permission and deduplicate lots", () => {
  const data = {
    products: [
      {
        id: "p",
        name: "Air",
        mins: { A: 2 },
        unit: "pcs",
        prices: { A: { pcs: 10 } },
      },
    ],
    balances: [
      {
        product: "p",
        qty: 2,
        cost: 20,
        branch: "A",
        batches: Array(2).fill({ qty: 1, expiry: date }),
      },
    ],
  };
  const items = notifications(data, {
    ...ctx,
    can: (k) => ["view", "price"].includes(k),
  });
  assert.deepEqual(
    items.map((m) => m.kind),
    ["Stok", "Kedaluwarsa"],
  );
});
