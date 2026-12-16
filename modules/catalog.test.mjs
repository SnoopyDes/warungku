import test from "node:test";
import assert from "node:assert/strict";
import { apply, matches } from "./catalog.mjs";

test("Catalog rejects duplicate batch, missing fields, cross-branch edits and purged records", () => {
  const shop = {
    products: [],
    branches: [{ id: "a" }, { id: "b" }],
    fields: [{ name: "Merk", mode: "required" }],
    prefs: { u: {} },
  };
  const ctx = {
    branch: "a",
    allowedBranches: ["a", "b"],
    uid: "u",
    can: () => true,
  };
  const p = {
    name: "Indomie",
    code: "X",
    unit: "pcs",
    units: [{ name: "pcs", factor: 1, barcode: "001" }],
    prices: { pcs: 3500 },
    sync: true,
  };
  assert.throws(() => apply(shop, "catalog.save", p, ctx), /Merk/);
  p.extra = { Merk: "Mi" };
  assert.throws(
    () => apply(shop, "catalog.import", { rows: [p, p] }, ctx),
    /duplikat/,
  );
  assert.equal(shop.products.length, 0);
  apply(shop, "catalog.save", p, ctx);
  const item = shop.products[0];
  assert.equal(item.prices.b.pcs, 3500);
  assert.ok(matches(item, "indome") && matches(item, "001"));
  apply(shop, "catalog.star", item, ctx);
  assert.deepEqual(shop.prefs.u.stars, [item.id]);
  assert.throws(() =>
    apply(
      shop,
      "catalog.save",
      { id: item.id, sync: true, prices: { pcs: 1 } },
      { ...ctx, allowedBranches: ["a"] },
    ),
  );
  item.purged = true;
  assert.throws(() =>
    apply(shop, "catalog.status", { ids: [item.id], status: "active" }, ctx),
  );
});
