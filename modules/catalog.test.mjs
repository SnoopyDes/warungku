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
test("Excel upsert respects blanks, cost, unit prices, branch and physical stock", () => {
  const db = {
    products: [],
    branches: [{ id: "a" }, { id: "b" }],
    fields: [],
    balances: [],
    moves: [],
  };
  const ctx = {
    branch: "a",
    allowedBranches: ["a", "b"],
    name: "Andi",
    now: new Date().toISOString(),
    can: () => true,
  };
  const run = (sheet, replaceStock = false, c = ctx) =>
    apply(db, "catalog.import", { sheet, replaceStock }, c);
  const grid = [
    [
      "Kode",
      "Nama",
      "Satuan",
      "Harga Modal",
      "Harga Jual",
      "Stok Awal",
      "Barcode",
      "Kemasan (JSON)",
    ],
    [
      "A01",
      "Mi",
      "pcs",
      2700,
      3500,
      40,
      "001",
      '[{"name":"dus","factor":40,"price":130000}]',
    ],
  ];
  run(grid);
  assert.equal(db.balances[0].qty, 40);
  assert.equal(db.balances[0].cost, 2700);
  assert.equal(db.moves[0].qty, 40);
  const id = db.products[0].id;
  const patch = [
    ["Kode", "Harga", "Modal", "Stok", "Nama"],
    ["a01", 3700, 2800, 25, ""],
  ];
  run(patch);
  assert.equal(db.balances[0].qty, 40);
  assert.equal(db.products[0].name, "Mi");
  assert.equal(db.products[0].units[0].barcode, "001");
  assert.equal(db.products[0].prices.a.dus, 130000);
  assert.equal(db.products[0].prices.a.pcs, 3700);
  assert.equal(db.products[0].id, id);
  assert.equal(db.balances[0].cost, 2800);
  run(patch, true);
  assert.equal(db.moves[0].qty, -15);
  assert.equal(db.balances[0].batches[0].qty, 25);
  const n = db.moves.length;
  run(patch, true);
  assert.equal(db.moves.length, n);
  run(grid, false, { ...ctx, branch: "b" });
  assert.equal(db.products.length, 1);
  assert.equal(db.products[0].prices.a.pcs, 3700);
  const before = structuredClone(db);
  assert.throws(() => run([...patch, ["A01", 3000]], true), /duplikat/);
  assert.throws(
    () => run([patch[0], ["A01", 5000], ["B01", -1]], true),
    /Baris 3/,
  );
  for (const perm of ["editCost", "editPrice", "adjust", "edit", "import"])
    assert.throws(() => run(grid, true, { ...ctx, can: (k) => k !== perm }));
  assert.deepEqual(db, before);
  run(
    [
      ["Kode", "Stok Awal"],
      ["A01", 0],
    ],
    true,
  );
  assert.equal(db.balances[0].qty, 0);
});
