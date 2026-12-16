import {
  uid,
  key,
  check,
  label,
  account,
  publicUser,
  newShop,
  context,
  filtered,
  hash,
  verify,
  email,
} from "./core.mjs";
import { permissions, modes } from "../modules/options.mjs";
import * as catalog from "../modules/catalog.mjs";
import * as stock from "../modules/stock.mjs";
import * as finance from "../modules/finance.mjs";
import { verifyMail } from "./mail.mjs";
const defaultOtp = { admin: "always", owner: "optional", staff: "off" };
function policy(db) {
  return db.otpPolicy ?? defaultOtp;
}
function requiresOtp(db, user) {
  const mode = policy(db)[user.role];
  if (mode === "optional") return user.otpEnabled === true;
  if (mode === "first") return !user.verified;
  return mode !== "off";
}
const handlers = { catalog, stock, finance };
function number(x, max = 100000) {
  check(Number.isInteger(+x) && +x >= 0 && +x <= max, "Angka tidak valid");
  return +x;
}
function audit(db, u, type) {
  db.log.unshift({ type, by: u.name, at: new Date().toISOString() });
  db.log.length = Math.min(db.log.length, 300);
}
function revoke(db, id) {
  db.sessions = db.sessions.filter((x) => x.uid !== id);
}
export function session(db, token) {
  const sess = db.sessions.find(
    (x) => x.hash === hash(token) && x.until > Date.now(),
  );
  return db.users.find((u) => u.id === sess?.uid && u.active && !u.pending);
}
export function view(db, u) {
  const base = {
    mode: db.mode,
    setup: !db.users.length,
    announcement: db.announcement,
  };
  if (!u) return base;
  const user = {
    ...publicUser(u),
    otpMode: policy(db)[u.role],
    otpEnabled: !!u.otpEnabled,
  };
  if (u.role === "admin")
    return {
      ...base,
      user,
      users: db.users.filter((x) => x.role === "owner").map(publicUser),
      log: db.log,
      limits: db.limits,
      maintenance: db.maintenance,
      otpPolicy: policy(db),
      shops: db.shops.map(
        ({ id, name, enabled, branches, products, backups, disabled }) => ({
          id,
          name,
          enabled,
          branches: branches.length,
          products: products.length,
          backups: backups.length,
          disabled: disabled || [],
        }),
      ),
    };
  return { ...base, user, data: filtered(db, u) };
}
export function backup(s, reason) {
  const { backups, ...copy } = s;
  backups.unshift({
    id: uid(),
    at: new Date().toISOString(),
    reason,
    snapshot: structuredClone(copy),
  });
}
export function maintain(db, now = Date.now()) {
  const date = new Date(now + 7 * 3600000).toISOString();
  let changed = false;
  for (const s of db.shops) {
    if (
      s.auto &&
      date.slice(11, 16) >= s.backupTime &&
      s.last !== date.slice(0, 10)
    ) {
      s.last = date.slice(0, 10);
      s.version++;
      backup(s, "Otomatis");
      changed = true;
    }
    const kept = s.backups.filter(
      (x) => Date.parse(x.at) > now - s.retention * 86400000,
    );
    if (kept.length !== s.backups.length) {
      s.backups = kept;
      changed = true;
    }
    for (const p of s.products)
      if (
        p.deleted &&
        p.deletedAt &&
        !p.purged &&
        Date.parse(p.deletedAt) < now - s.trash * 86400000
      ) {
        p.purged = true;
        s.version++;
        p.photo = "";
        changed = true;
      }
  }
  return changed;
}
async function admin(db, u, t, p) {
  if (t === "otpPolicy") {
    const rules = {};
    for (const role of Object.keys(defaultOtp)) {
      check(
        ["always", "first", "optional", "off"].includes(p[role]),
        "Kebijakan OTP tidak valid",
      );
      rules[role] = p[role];
    }
    db.otpPolicy = rules;
    delete db.twoFactor;
  } else if (t === "platform") {
    check(modes.includes(p.mode));
    db.mode = p.mode;
    db.announcement = String(p.announcement || "").slice(0, 500);
    db.maintenance = !!p.maintenance;

    for (const k of ["shops", "staff", "branches", "products"])
      db.limits[k] = number(p[k]);
  } else if (t === "invite") {
    const code = key().slice(0, 20);
    db.invites.push({ hash: hash(code), expires: Date.now() + 7 * 86400000 });
    return { code };
  } else if (t === "backupAll") {
    for (const s of db.shops) {
      s.version++;
      backup(s, "Platform");
    }
  } else {
    const o = db.users.find((x) => x.role === "owner" && x.id === p.id);
    check(o);
    const s = db.shops.find((x) => x.id === o.shop);
    if (t === "features") {
      check(Array.isArray(p.disabled));
      s.disabled = ["import", "transfer", "expenses"].filter((k) =>
        p.disabled.includes(k),
      );
      s.version++;
    } else if (t === "approve") {
      check(o.pending);
      o.pending = false;
      o.active = true;
    } else if (t === "suspend") {
      s.enabled = !s.enabled;
      for (const member of db.users.filter((x) => x.shop === s.id))
        revoke(db, member.id);
    } else check(false);
  }
}
async function owner(db, s, t, p) {
  if (t === "branch") {
    check(
      !db.limits.branches || s.branches.length < db.limits.branches,
      "Batas cabang tercapai",
    );
    const name = label(p.name);
    check(!s.branches.some((x) => x.name === name), "Nama cabang sudah ada");
    s.branches.push({ id: uid(), name });
  } else if (t === "staff") {
    if (!p.id)
      check(
        !db.limits.staff ||
          db.users.filter((x) => x.shop === s.id && x.role === "staff").length <
            db.limits.staff,
        "Batas karyawan tercapai",
      );
    const member = p.id
      ? db.users.find(
          (x) => x.id === p.id && x.shop === s.id && x.role === "staff",
        )
      : await account(db, p, "staff", s.id);
    check(member);
    member.branches = s.branches
      .map((x) => x.id)
      .filter((id) => p.branches.includes(id));
    check(member.branches.length, "Pilih cabang");
    const rights = new Set(
      Object.keys(permissions).filter((x) => p.perms.includes(x)),
    );
    rights.add("view");
    if (rights.has("reports"))
      for (const k of ["price", "cost", "history"]) rights.add(k);
    if (rights.has("editCost")) rights.add("cost");
    if (rights.has("editPrice")) rights.add("price");
    member.perms = [...rights];
    member.active = !!p.active;
    revoke(db, member.id);
  } else if (t === "settings") {
    s.name = label(p.name);
    s.brand = label(p.brand);
    check(
      /^#[a-f0-9]{6}$/i.test(p.color) && /^[A-Z]{3}$/.test(p.currency),
      "Warna atau mata uang tidak valid",
    );
    check(
      (!s.moves.length && !s.expenses.length) || s.currency === p.currency,
      "Mata uang terkunci setelah transaksi",
    );
    s.currency = p.currency;
    s.color = p.color;
    for (const k of ["address", "phone"])
      s[k] = String(p[k] || "").slice(0, 240);
    for (const k of ["logo", "icon"])
      if (p[k]) {
        check(
          /^data:image\/(png|jpeg|webp);base64,/.test(p[k]) &&
            p[k].length < 200000,
          "Gambar maksimal 145 KB",
        );
        s[k] = p[k];
      }
  } else if (t === "schedule") {
    check(/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time));
    s.backupTime = p.time;
    s.auto = !!p.auto;
    s.retention = number(p.retention, 365) || 30;
    s.trash = number(p.trash, 365) || 30;
  } else if (t === "backup") backup(s, "Manual");
  else if (t === "restore") {
    const b = s.backups.find((x) => x.id === p.id)?.snapshot;
    check(b && b.id === s.id && p.confirm === s.name, "Verifikasi nama warung");
    backup(s, "Sebelum pemulihan");
    const { backups, version, enabled, audit, disabled } = s;
    if (p.scope === "full") {
      for (const k of Object.keys(s)) delete s[k];
      Object.assign(s, structuredClone(b), {
        backups,
        version,
        enabled,
        audit,
        disabled,
      });
    } else {
      const groups = {
        stock: [
          "balances",
          "moves",
          "transfers",
          "drafts",
          "fields",
          "products",
        ],
        expenses: ["expenses"],
        settings: ["brand", "color", "phone", "address", "logo", "icon"],
      };
      check(
        Object.hasOwn(groups, p.scope) &&
          JSON.stringify(b.branches) === JSON.stringify(s.branches) &&
          s.currency === b.currency,
        "Cabang atau mata uang berbeda, perlu pemulihan penuh",
      );
      for (const k of groups[p.scope]) s[k] = structuredClone(b[k]);
    }
  } else check(false);
}
export async function action(
  db,
  u,
  token,
  { type: t, payload: p = {}, branch, version },
  setupKey,
) {
  if (t === "setup" || t === "register" || t === "owner") {
    if (t === "setup")
      check(!db.users.length && setupKey && p.secret === setupKey);
    if (t === "owner") check(u?.role === "admin");
    if (t === "register") {
      check(db.mode !== "Private" && !db.maintenance);
      if (db.mode === "Invite Only") {
        const i = db.invites.findIndex(
          (x) => x.hash === hash(String(p.code)) && x.expires > Date.now(),
        );
        check(i >= 0, "Undangan tidak valid");
        db.invites.splice(i, 1);
      }
    }
    const a = await account(
      db,
      p,
      t === "setup" ? "admin" : "owner",
      t === "setup" ? null : newShop(db, p).id,
    );
    a.pending = t === "register" && db.mode === "Approval Required";
    audit(db, u || a, t);
    return {};
  }
  if (t === "login") {
    const mail = email(p.email),
      now = Date.now();
    db.failed = db.failed.filter((x) => x.at > now - 600000);
    check(
      db.failed.length < 100 &&
        db.failed.filter((x) => x.mail === mail).length < 6,
      "Coba lagi setelah 10 menit",
    );
    const a = db.users.find((x) => x.email === mail);
    if (!(await verify(a, p.password)) || !a.active || a.pending) {
      db.failed.push({ mail, at: now });
      return { error: "Akun belum aktif atau kredensial salah" };
    }
    if (a.role !== "admin") context(db, a, branch);
    if (requiresOtp(db, a) && !(await verifyMail(a, p.otp, now, true)))
      return { error: "Kode dikirim. Isi kode email dan tekan Masuk lagi." };
    const value = key();
    db.sessions = db.sessions.filter(
      (x) => x.until > now && x.hash !== hash(token),
    );
    db.sessions.push({ uid: a.id, hash: hash(value), until: now + 43200000 });
    audit(db, a, t);
    return { token: value };
  }
  if (t === "logout") {
    db.sessions = db.sessions.filter((x) => x.hash !== hash(token));
    return { token: "" };
  }
  check(u, "Sesi berakhir");
  if (t === "otpPreference") {
    check(policy(db)[u.role] === "optional" && typeof p.enabled === "boolean");
    if (p.enabled === !!u.otpEnabled) return {};
    if (!(await verifyMail(u, p.otp, Date.now(), true)))
      return {
        error:
          "Kode dikirim. Masukkan kode email untuk mengonfirmasi perubahan.",
      };
    u.otpEnabled = p.enabled;
    audit(db, u, p.enabled ? "OTP diaktifkan" : "OTP dinonaktifkan");
    return {};
  }
  if (t === "logoutAll") {
    revoke(db, u.id);
    return { token: "" };
  }
  if (u.role === "admin") {
    const result = await admin(db, u, t, p);
    audit(db, u, t);
    return result || {};
  }
  const { s, ctx } = context(db, u, branch);
  check(
    version === s.version,
    "Data berubah di perangkat lain. Periksa angka terbaru dan coba lagi.",
  );
  const before = new Map(
    s.products.map((x) => [x.id, structuredClone(x.prices)]),
  );
  const domain = t.split(".")[0];
  if (t === "subscribe") {
    const url = new URL(p.endpoint);
    check(
      url.protocol === "https:" &&
        !url.port &&
        /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com)$/.test(
          url.hostname,
        ),
    );
    u.push = p;
  } else if (Object.hasOwn(handlers, domain)) {
    check(ctx.allowedBranches.includes(branch) && ctx.can("view"));
    s.maxProducts = db.limits.products || undefined;
    await handlers[domain].apply(s, t, p, ctx);
  } else {
    check(ctx.can("owner"));
    await owner(db, s, t, p);
  }
  s.version++;
  for (const product of s.products) {
    if (!before.has(product.id)) continue;
    for (const b of s.branches) {
      const prev = before.get(product.id)[b.id],
        next = product.prices[b.id];
      if (JSON.stringify(prev) !== JSON.stringify(next))
        s.audit.unshift({
          by: u.name,
          at: ctx.now,
          type: "Harga " + product.name,
          branch: b.id,
          priceLog: { prev, next },
        });
    }
  }
  s.audit.unshift({
    type: t,
    branch: ctx.allowedBranches.includes(branch) ? branch : null,
    by: u.name,
    at: ctx.now,
  });
  return {};
}
