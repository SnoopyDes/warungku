import test from "node:test";
import assert from "node:assert/strict";
import { initial } from "./storage.mjs";
import { action, session, view } from "./service.mjs";

const user = (name) => ({
  name,
  shopName: "Toko " + name,
  email: name + "@example.test",
  password: "test-password-" + name,
});
const item = {
  name: "Mi",
  code: "MI",
  unit: "pcs",
  units: [
    { name: "pcs", factor: 1 },
    { name: "dus", factor: 40 },
  ],
  prices: { pcs: 3500, dus: 140000 },
};
const fixture = async () => {
  let db = initial();
  const read = (token) => view(db, session(db, token));
  async function call(
    token,
    type,
    payload = {},
    branch,
    version = read(token).data?.version,
  ) {
    // As in the HTTP transaction, failed actions never replace the committed state.
    const next = structuredClone(db);
    const result = await action(
      next,
      session(next, token),
      token,
      { type, payload, branch, version },
      "setup-key",
    );
    db = next;
    return result;
  }
  const login = async (name) => (await call("", "login", user(name))).token;
  await call("", "setup", { ...user("admin"), secret: "setup-key" });
  const admin = await login("admin");
  await call(admin, "owner", user("satu"));
  const owner = await login("satu");
  const a = read(owner).data.branches[0].id;
  return { read, call, login, admin, owner, a };
};
test("Private, admin isolation, invalid login and revoked sessions", async () => {
  const { read, call, login, admin, owner } = await fixture();
  await assert.rejects(
    call("", "setup", { ...user("dua"), secret: "setup-key" }),
  );
  await assert.rejects(call("", "register", user("dua")));
  await assert.rejects(call(owner, "owner", user("dua")));
  assert.ok(
    (await call("", "login", { ...user("satu"), password: "wrong" })).error,
  );
  assert.equal(read(admin).data, undefined);
  assert.equal(read(admin).users[0].digest, undefined);
  assert.equal(read(owner).user.salt, undefined);
  const other = await login("satu");
  await call(owner, "logoutAll");
  for (const token of [other, owner]) {
    assert.equal(read(token).data, undefined);
    await assert.rejects(call(token, "backup"));
  }
});
test("Cross-shop IDs and backups, stale writes and stock recovery", async () => {
  const { read, call, login, admin, owner, a } = await fixture();
  await call(admin, "owner", user("dua"));
  const second = await login("dua");
  const before = read(second).data;
  const b = before.branches[0].id;
  await call(owner, "catalog.save", item, a);
  const product = read(owner).data.products[0].id;
  const delivery = { product, qty: 2, unit: "dus", total: 200000 };
  await assert.rejects(call(second, "stock.in", delivery, b));
  await assert.rejects(call(second, "catalog.save", item, a));
  await assert.rejects(
    call(owner, "catalog.import", { rows: [{ ...item, code: "X" }, item] }, a),
  );
  assert.equal(read(owner).data.products.length, 1);
  const version = read(owner).data.version;
  await call(owner, "stock.in", delivery, a, version);
  await assert.rejects(
    call(owner, "stock.in", delivery, a, version),
    /Data berubah/,
  );
  assert.equal(read(owner).data.balances[0].qty, 80);
  await call(owner, "backup");
  const id = read(owner).data.backups[0].id;
  await assert.rejects(
    call(second, "restore", { id, scope: "full", confirm: before.name }),
  );
  const restore = { id, scope: "stock", confirm: read(owner).data.name };
  await call(
    owner,
    "stock.out",
    { rows: [{ product, qty: 10, reason: "sale", price: 3500 }] },
    a,
  );
  await call(
    owner,
    "catalog.save",
    { id: product, prices: { pcs: 5000, dus: 200000 } },
    a,
  );
  const sold = read(owner).data.moves[0];
  assert.equal(sold.revenue - sold.cogs, 10000);
  await assert.rejects(
    call(owner, "restore", { ...restore, confirm: "wrong" }),
  );
  await call(owner, "restore", restore);
  const restored = read(owner).data;
  assert.equal(restored.balances[0].qty, 80);
  assert.equal(restored.moves.length, 1);
  assert.equal(restored.products[0].prices[a].pcs, 3500);
  assert.equal(restored.backups[0].reason, "Sebelum pemulihan");
  assert.equal(restored.backups[0].snapshot, undefined);
  await call(owner, "branch", { name: "Baru" });
  await assert.rejects(call(owner, "restore", restore));
  await call(owner, "restore", { ...restore, scope: "full" });
  assert.equal(read(owner).data.branches.length, 1);
  assert.deepEqual(read(second).data, before);
});
test("Staff branch restrictions, price and cost redaction, permission refresh", async () => {
  const { read, call, login, owner, a } = await fixture();
  await call(owner, "branch", { name: "Rahasia" });
  const b = read(owner).data.branches[1].id;
  await call(owner, "catalog.save", { ...item, sync: true }, a);
  const product = read(owner).data.products[0].id;
  await call(
    owner,
    "catalog.save",
    { id: product, prices: { pcs: 3600, dus: 144000 } },
    b,
  );
  for (const branch of [a, b])
    await call(
      owner,
      "stock.in",
      { product, qty: 1, unit: "dus", total: 100000 },
      branch,
    );
  await call(
    owner,
    "stock.out",
    { rows: [{ product, qty: 1, reason: "sale", price: 3500 }] },
    a,
  );
  await call(owner, "backup");
  const member = {
    ...user("staff"),
    active: true,
    branches: [a],
    perms: ["history", "in", "transfer"],
  };
  await call(owner, "staff", member);
  const staff = await login("staff");
  const d = read(staff).data;
  assert.equal(d.branches.length, 1);
  assert.equal(d.balances.length, 1);
  assert.equal(d.balances[0].cost, undefined);
  assert.equal(d.backups, undefined);
  assert.equal(d.staff, undefined);
  assert.deepEqual(d.products[0].prices, {});
  assert.equal(d.moves.length, 2);
  for (const m of d.moves)
    for (const k of ["price", "cost", "revenue", "cogs", "revaluation"])
      assert.equal(m[k], undefined);
  await assert.rejects(call(staff, "backup"));
  await assert.rejects(
    call(staff, "stock.transfer", { product, qty: 1, to: b }, a),
  );
  await assert.rejects(
    call(staff, "stock.in", { product, qty: 1, total: 1 }, b),
  );
  await assert.rejects(
    call(staff, "catalog.save", { id: product, prices: item.prices }, a),
  );
  await call(staff, "stock.in", { product, qty: 1, total: 1 }, a);
  assert.equal(read(owner).data.drafts.length, 1);
  assert.equal(read(staff).data.balances[0].qty, 39);
  await call(owner, "staff", { ...member, id: read(staff).user.id, perms: [] });
  assert.equal(read(staff).data, undefined);
  assert.equal(read(await login("staff")).data.moves.length, 0);
  assert.equal(
    JSON.stringify(d).includes(b),
    false,
    "Branch B metadata must be hidden",
  );
});
test("One staff slot permits one employee in addition to owner", async () => {
  const { call, admin, owner, a } = await fixture();
  await call(admin, "platform", {
    mode: "Private",
    shops: 0,
    branches: 0,
    staff: 1,
    products: 0,
  });
  const member = { ...user("staff1"), active: true, branches: [a], perms: [] };
  await call(owner, "staff", member);
  await assert.rejects(
    call(owner, "staff", { ...member, ...user("staff2") }),
    /Batas karyawan/,
  );
});
test("Full recovery removes optional attributes added after backup", async () => {
  const { call, read, owner } = await fixture();
  await call(owner, "backup");
  const s = read(owner).data;
  await call(owner, "settings", {
    name: s.name,
    brand: s.brand,
    color: s.color,
    currency: s.currency,
    phone: "08123",
  });
  assert.equal(read(owner).data.phone, "08123");
  await call(owner, "restore", {
    id: s.backups[0].id,
    scope: "full",
    confirm: s.name,
  });
  assert.equal(read(owner).data.phone, s.phone);
});
test("Admin can limit specific modules without affecting another shop", async () => {
  const { read, call, admin, owner, a } = await fixture();
  await call(admin, "features", {
    id: read(owner).user.id,
    disabled: ["import", "transfer", "expenses"],
  });
  await assert.rejects(call(owner, "catalog.import", { rows: [item] }, a));
  assert.deepEqual(read(owner).data.disabled, [
    "import",
    "transfer",
    "expenses",
  ]);
  await call(admin, "features", { id: read(owner).user.id, disabled: [] });
  await call(owner, "catalog.import", { rows: [item] }, a);
  assert.equal(read(owner).data.products.length, 1);
});
test("Scheduled snapshot runs once per WIB day, includes receipt and expires", async (testContext) => {
  const { maintain } = await import("./service.mjs");
  const { newShop } = await import("./core.mjs");
  const db = initial(),
    shop = newShop(db, { shopName: "Waktu" });
  shop.backupTime = "07:30";
  shop.retention = 2;
  shop.expenses.push({ receipt: "nota" });
  const t = Date.parse("2026-12-16T00:30:00Z");
  testContext.mock.timers.enable({ apis: ["Date"], now: t });
  maintain(db, t - 1);
  assert.equal(shop.backups.length, 0);
  maintain(db, t);
  maintain(db, t + 10);
  assert.equal(shop.backups.length, 1);
  shop.expenses[0].receipt = "baru";
  assert.equal(shop.backups[0].snapshot.expenses[0].receipt, "nota");
  testContext.mock.timers.tick(3 * 86400000);
  maintain(db);
  assert.equal(shop.backups.length, 1);
  assert.equal(shop.backups[0].snapshot.expenses[0].receipt, "baru");
});
test("OTP defaults, administrator-only policy and individual preference", async (t) => {
  const { read, call, admin, owner, login, a } = await fixture();
  const policy = { admin: "always", owner: "optional", staff: "off" };
  assert.deepEqual(read(admin).otpPolicy, policy);
  assert.equal(read(owner).user.otpEnabled, false);
  await call(owner, "staff", {
    ...user("pegawai"),
    branches: [a],
    active: true,
    perms: ["view"],
  });
  await assert.rejects(call(owner, "otpPolicy", policy));
  await assert.rejects(
    call(admin, "otpPolicy", { ...policy, admin: "invalid" }),
  );
  const saved = { ...process.env };
  t.after(() => {
    process.env = saved;
  });
  Object.assign(process.env, {
    WARUNG_LOCAL: "0",
    SUPABASE_URL: "https://example.test",
    SUPABASE_SERVICE_ROLE_KEY: "test",
    SUPABASE_ANON_KEY: "test",
  });
  const otp = t.mock.method(globalThis, "fetch", async (url, init) => {
    const payload = JSON.parse(init.body);
    return Response.json(
      payload.token
        ? {
            user: { email: payload.email },
            access_token: "test",
            refresh_token: "test",
            expires_in: 3600,
          }
        : {},
    );
  });
  assert.ok(await login("satu"));
  assert.ok(await login("pegawai"));
  assert.equal(otp.mock.callCount(), 0);
  assert.match(
    (await call("", "login", { ...user("admin"), otpEnabled: false })).error,
    /Kode dikirim/,
  );
  assert.ok(
    (await call("", "login", { ...user("admin"), otp: "123456" })).token,
  );
  await assert.rejects(login("admin"), /Gunakan kode/);
  await assert.rejects(
    call(await login("pegawai"), "otpPreference", { enabled: true }),
  );
  assert.match(
    (await call(owner, "otpPreference", { enabled: true })).error,
    /Kode dikirim/,
  );
  assert.equal(read(owner).user.otpEnabled, false);
  await call(owner, "otpPreference", { enabled: true, otp: "123456" });
  assert.equal(read(owner).user.otpEnabled, true);
  await assert.rejects(login("satu"), /Gunakan kode/);
  await call(admin, "otpPolicy", {
    admin: "always",
    owner: "off",
    staff: "first",
  });
  assert.ok(await login("satu"));
  assert.match(
    (await call("", "login", user("pegawai"))).error,
    /Kode dikirim/,
  );
  assert.ok(
    (await call("", "login", { ...user("pegawai"), otp: "123456" })).token,
  );
  assert.ok(await login("pegawai"));
});
