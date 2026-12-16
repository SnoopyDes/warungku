import { test } from "node:test";
import assert from "node:assert/strict";
import { apply } from "./stock.mjs";
function setup() {
  const shop = {
    products: [
      {
        id: "p",
        unit: "pcs",
        units: [{ name: "dus", factor: 40 }],
        prices: { a: { pcs: 3500 } },
      },
    ],
    branches: [{ id: "a" }, { id: "b" }],
    balances: [],
    moves: [],
    drafts: [],
    transfers: [],
  };
  const post = (type, row, branch = "a", can = () => true) =>
    apply(shop, "stock." + type, row, {
      branch,
      can,
      name: "Test",
      now: new Date().toISOString(),
    });
  return { shop, post };
}
const box = { product: "p", qty: 1, unit: "dus", total: 112000 };
test("Average cost, FEFO, preserved history, atomic issue", () => {
  const { shop, post } = setup();
  post("in", { product: "p", qty: 20, total: 50000 });
  post("in", { ...box, expiry: "2028-10-20" });
  assert.equal(shop.balances[0].cost, 2700);
  const sale = { product: "p", qty: 10, reason: "sale", price: 3500 };
  assert.throws(() => post("out", { rows: [sale, { ...sale, qty: 51 }] }));
  assert.equal(shop.balances[0].qty, 60);
  post("out", { rows: [sale] });
  const m = shop.moves[0];
  shop.products[0].prices.a.pcs = 5000;
  assert.equal(m.revenue - m.cogs, 8000);
  assert.equal(m.batches[0].expiry, "2028-10-20");
});
test("No destination access, pending transfer, single receipt", () => {
  const { shop, post } = setup();
  post("in", { ...box, qty: 2, total: 224000 });
  assert.equal(shop.balances[0].qty, 80);
  assert.throws(() =>
    post("transfer", { ...box, to: "b" }, "a", (k) => k !== "owner"),
  );
  post("transfer", { ...box, to: "b" });
  assert.equal(shop.balances[0].qty, 40);
  const id = shop.transfers[0].id;
  assert.throws(() => post("receive", { id }));
  post("receive", { id }, "b");
  assert.throws(() => post("receive", { id }, "b"));
  assert.deepEqual(
    shop.balances.map((b) => [b.qty, b.cost]),
    [
      [40, 2800],
      [40, 2800],
    ],
  );
});
test("Draft cannot self-approve, opname accepts zero", () => {
  const { shop, post } = setup();
  const clerk = (k) => ["in", "view"].includes(k);
  post("in", box, "a", clerk);
  assert.equal(shop.balances[0].qty, 0);
  const approve = { draftId: shop.drafts[0].id, total: 112000 };
  assert.throws(() => post("in", approve, "a", clerk));
  post("in", approve);
  assert.throws(() => post("in", approve));
  post("count", { product: "p", qty: 0 });
  assert.equal(shop.moves[0].qty, -40);
});
test("Reversal restores sold batch and records negative revenue only once", () => {
  const { shop, post } = setup();
  post("in", box);
  post("out", {
    rows: [{ product: "p", qty: 10, reason: "sale", price: 3500 }],
  });
  const id = shop.moves[0].id;
  post("reverse", { id });
  assert.equal(shop.moves[0].revenue, -35000);
  assert.equal(shop.balances[0].qty, 40);
  assert.throws(() => post("reverse", { id }));
});
import { suggest } from "./stock.mjs";
test("Markup, nominal, manual, rounding and undefined ratios", () => {
  assert.equal(suggest(2800, "markup", 25, 0).price, 3500);
  assert.equal(suggest(2800, "nominal", 467, 500).profit, 700);
  assert.equal(suggest(2800, "manual", 0, 0).margin, null);
  assert.equal(suggest(0, "manual", 5500, 0).markup, null);
});
