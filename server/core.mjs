import {
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { cloud } from "./storage.mjs";
const derive = promisify(scrypt);
export const uid = () => randomUUID();
export const key = () => randomBytes(32).toString("hex");
export const hash = (x) => createHash("sha256").update(x).digest("hex");
export function check(ok, msg = "Akses ditolak") {
  if (!ok) throw Error(msg);
}
export function label(v, max = 80) {
  check(
    typeof v === "string" && v.trim().length && v.length <= max,
    "Isian kosong atau terlalu panjang",
  );
  return v.trim();
}
export function email(v) {
  const e = label(v, 180).toLowerCase();
  check(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e), "Email tidak valid");
  return e;
}
export async function account(db, p, role, shop) {
  const mail = email(p.email);
  check(!db.users.some((x) => x.email === mail), "Email sudah digunakan");
  const user = {
    id: uid(),
    email: mail,
    name: label(p.name),
    role,
    shop,
    active: true,
    perms: [],
    branches: [],
  };
  check(
    typeof p.password === "string" &&
      p.password.length >= 12 &&
      p.password.length <= 128,
    "Kata sandi harus 12–128 karakter",
  );
  user.salt = key();
  user.digest = (await derive(p.password, user.salt, 64)).toString("hex");
  db.users.push(user);
  return user;
}
export async function verify(user, password) {
  if (typeof password !== "string" || password.length > 128) return false;
  const candidate = await derive(password, user?.salt || "invalid", 64);
  return !!user && timingSafeEqual(candidate, Buffer.from(user.digest, "hex"));
}
export function publicUser({
  id,
  email,
  name,
  role,
  shop,
  active,
  perms,
  branches,
  pending,
}) {
  return { id, email, name, role, shop, active, perms, branches, pending };
}
export function newShop(db, p) {
  check(
    !db.limits.shops || db.shops.length < db.limits.shops,
    "Batas warung tercapai",
  );
  const s = {
    id: uid(),
    name: label(p.shopName),
    brand: "WarungKu",
    color: "#00795b",
    currency: "IDR",
    version: 0,
    branches: [{ id: uid(), name: "Cabang Utama" }],
    products: [],
    balances: [],
    moves: [],
    expenses: [],
    transfers: [],
    drafts: [],
    audit: [],
    fields: [],
    prefs: {},
    backups: [],
    retention: 30,
    trash: 30,
    backupTime: "00:00",
    auto: true,
    enabled: true,
  };
  db.shops.push(s);
  return s;
}
export function context(db, u, branch) {
  const s = db.shops.find((x) => x.id === u.shop);
  check(s?.enabled && !db.maintenance, "Warung sedang tidak aktif");
  const owner = u.role === "owner";
  const allowedBranches = s.branches
    .map((x) => x.id)
    .filter((id) => owner || u.branches.includes(id));
  const can = (k) =>
    !s.disabled?.includes(k) &&
    (owner || (k !== "owner" && u.perms.includes(k)));
  return {
    s,
    ctx: {
      branch,
      can,
      allowedBranches,
      name: u.name,
      uid: u.id,
      now: new Date().toISOString(),
    },
  };
}
export function filtered(db, u) {
  const {
    s,
    ctx: { allowedBranches: ids, can },
  } = context(db, u);
  const { backups, prefs, ...base } = s;
  const d = structuredClone(base);
  d.shared = ids.length === s.branches.length;
  d.uid = u.id;
  d.prefs = { [u.id]: prefs[u.id] || {} };
  d.branches = d.branches.filter((b) => ids.includes(b.id));
  const visible = (x) => ids.includes(x.branch);
  d.products = can("view")
    ? d.products.map((p) => {
        for (const k of ["mins", "prices", "priceChangedAt"])
          p[k] = Object.fromEntries(
            Object.entries(p[k] || {}).filter(
              ([b]) => ids.includes(b) && (k === "mins" || can("price")),
            ),
          );
        if (!can("owner") && p.extra)
          for (const k of Object.keys(p.extra))
            if (!s.fields.some((f) => f.name === k && f.mode !== "hidden"))
              delete p.extra[k];
        return p;
      })
    : [];
  for (const k of ["balances", "moves", "drafts", "transfers"]) {
    d[k] = d[k]
      .filter(
        (x) =>
          visible(x) &&
          (k !== "transfers" || ids.includes(x.to)) &&
          (k !== "moves" || can("history")) &&
          can("view"),
      )
      .map((x) => {
        if (!can("cost"))
          for (const field of [
            "cost",
            "cogs",
            "revaluation",
            "refund",
            "total",
            "oldCost",
            "newCost",
          ])
            delete x[field];
        if (!can("price"))
          for (const field of ["price", "revenue"]) delete x[field];
        return x;
      });
  }
  d.expenses =
    can("expenses") || can("reports") ? d.expenses.filter(visible) : [];
  d.audit = can("history")
    ? d.audit.filter(
        (x) => (can("owner") || visible(x)) && (!x.priceLog || can("price")),
      )
    : [];
  if (can("owner")) {
    d.staff = db.users
      .filter((x) => x.shop === s.id && x.role === "staff")
      .map(publicUser);
    d.backups = backups.map(({ id, at, reason, snapshot }) => ({
      id,
      at,
      reason,
      counts: counts(snapshot),
    }));
  }
  return d;
}
export const counts = (s) =>
  Object.fromEntries(
    ["products", "balances", "moves", "expenses", "branches"].map((k) => [
      k,
      s[k].length,
    ]),
  );
