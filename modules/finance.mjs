export const day = (iso) =>
  new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(0, 10);
const shift = (date, n) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const repeats = ["Sekali", "Harian", "Mingguan", "Bulanan", "Tahunan"];
const validDate = (s) =>
  typeof s === "string" &&
  /^20\d\d-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  shift(s, 0) === s;
function next(date, repeat, n) {
  if (repeat === "Harian" || repeat === "Mingguan")
    return shift(date, n * (repeat === "Harian" ? 1 : 7));
  const d = new Date(date);
  const month = d.getUTCMonth() + n * (repeat === "Tahunan" ? 12 : 1);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), month + 1, 0),
  ).getUTCDate();
  d.setUTCMonth(month, Math.min(last, d.getUTCDate()));
  return d.toISOString().slice(0, 10);
}
export function occurrences(expenses, today) {
  const rows = [];
  for (const { overrides, ...bill } of expenses) {
    let date = bill.date;
    for (let n = 0; date <= today; n++) {
      const due = shift(
        bill.due || bill.date,
        (Date.parse(date) - Date.parse(bill.date)) / 86400000,
      );
      rows.push({
        ...bill,
        date,
        due,
        ...(n
          ? {
              paid: false,
              receipt: null,
              amount: bill.variable ? null : bill.amount,
            }
          : {}),
        ...overrides?.[date],
      });
      if (!bill.repeat || bill.repeat === "Sekali" || date >= bill.stop) break;
      date = next(bill.date, bill.repeat, n + 1);
    }
  }
  return rows;
}
export function report(data, branch, from, to) {
  const match = (row) => branch === "all" || row.branch === branch;
  const inside = (date) => date >= from && date <= to;
  let revenue = 0,
    cogs = 0,
    loss = 0,
    expenses = 0,
    pending = 0,
    personal = 0,
    returns = 0,
    adjustments = 0,
    revaluation = 0,
    refunds = 0,
    other = 0;
  for (const m of data.moves) {
    if (!match(m) || !inside(day(m.at))) continue;
    if (m.kind === "sale") {
      revenue += m.revenue;
      cogs += m.cogs;
    } else if (m.kind === "loss") loss += m.cogs;
    else if (m.kind === "personal") personal += m.cogs;
    else if (m.kind === "supplier") {
      returns += m.cogs;
      refunds += m.refund || 0;
    } else if (m.kind === "other") other += m.cogs;
    else if (m.kind === "in") revaluation += m.revaluation || 0;
    else if (m.kind === "adjust") adjustments += m.qty * m.cost;
  }
  for (const b of occurrences(data.expenses.filter(match), to)) {
    if (!inside(b.date) || b.excluded) continue;
    if (b.amount == null) pending++;
    else expenses += b.amount;
  }
  const gross = revenue - cogs;
  return {
    revenue,
    cogs,
    gross,
    loss,
    expenses,
    pending,
    net: gross - loss - expenses,
    personal,
    returns,
    adjustments,
    revaluation,
    refunds,
    other,
  };
}

export const kinds = [
  "Stok",
  "Kedaluwarsa",
  "Perubahan harga",
  "Harga rugi",
  "Aktivitas",
  "Tagihan",
  "Ringkasan",
];
export function notifications(data, { branch, can, uid, now }, push = false) {
  const today = day(now);
  const prefs = data.prefs?.[uid] || {};
  if (
    push &&
    (!prefs.push ||
      new Date(Date.parse(now) + 25200000).toISOString().slice(11, 16) <
        (prefs.time || "08:00"))
  )
    return [];
  const messages = new Map();
  function add(kind, key, title, body) {
    const id = [branch, kind, key].join(":");
    if (!prefs.disabled?.includes(kind) && !(push && prefs.read?.includes(id)))
      messages.set(id, { id, title, body, kind });
  }
  if (can("expenses") || can("reports")) {
    for (const bill of occurrences(
      data.expenses.filter((e) => e.branch === branch),
      today,
    )) {
      if (!bill.paid && bill.due <= shift(today, 3))
        add(
          "Tagihan",
          bill.id + bill.date,
          bill.category,
          "Jatuh tempo " +
            bill.due +
            (bill.amount == null ? " · Isi nominal" : ""),
        );
    }
  }
  if (can("view")) {
    const products = new Map(
      data.products.filter((p) => !p.deleted).map((p) => [p.id, p]),
    );
    if (can("price"))
      for (const p of products.values()) {
        const at = p.priceChangedAt?.[branch];
        if (at && day(at) === today)
          add("Perubahan harga", p.id + at, p.name, "Harga jual diperbarui");
      }
    const balances = new Map(
      data.balances
        .filter((b) => b.branch === branch)
        .map((b) => [b.product, b]),
    );
    for (const p of products.values()) {
      const b = balances.get(p.id) ?? { qty: 0 };
      if (b.qty <= (p.mins?.[branch] ?? p.min ?? 0))
        add(
          "Stok",
          p.id + "-" + today,
          p.name,
          b.qty ? "Tersisa " + b.qty + " " + p.unit : "Stok habis",
        );
      for (const lot of b.batches || [])
        if (lot.qty > 0 && lot.expiry && lot.expiry <= shift(today, 7))
          add(
            "Kedaluwarsa",
            p.id + lot.expiry,
            p.name,
            "Kedaluwarsa " + lot.expiry,
          );
      if (can("price") && can("cost")) {
        const price = p.prices?.[branch]?.[p.unit];
        if (price != null && price < b.cost)
          add("Harga rugi", p.id, p.name, "Harga jual di bawah modal");
      }
    }
  }
  if (can("history"))
    for (const a of data.audit || []) {
      if (
        a.branch !== branch ||
        day(a.at) !== today ||
        a.type.startsWith("finance.")
      )
        continue;
      const price = /price/i.test(a.type);
      if (price && !can("price")) continue;
      add(
        price ? "Perubahan harga" : "Aktivitas",
        a.at + a.type,
        price ? "Harga diperbarui" : "Aktivitas cabang",
        a.by +
          " · " +
          new Date(Date.parse(a.at) + 25200000).toISOString().slice(11, 16) +
          " WIB",
      );
    }
  if (can("reports")) {
    const r = report(data, branch, today, today);
    add(
      "Ringkasan",
      today,
      "Ringkasan harian · " + today,
      "Omzet " +
        r.revenue.toLocaleString("id-ID") +
        " · Laba bersih " +
        r.net.toLocaleString("id-ID") +
        (r.pending ? " (sementara)" : ""),
    );
  }
  return [...messages.values()];
}
const check = (condition, message = "Data tidak valid") => {
  if (!condition) throw Error(message);
};
function validateDetails({ amount, paid, receipt }) {
  check(
    amount === null ||
      (Number.isSafeInteger(amount) && amount > 0 && amount <= 1e12),
    "Isi nominal positif maksimal 1 triliun",
  );
  check(
    typeof paid === "boolean" && (!paid || amount !== null),
    "Isi nominal sebelum melunasi",
  );
  check(
    receipt === null ||
      (typeof receipt === "string" &&
        receipt.length < 274000 &&
        /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(receipt)),
    "Gunakan nota PNG, JPEG, WebP maksimal 200 KB",
  );
}
export function apply(data, type, p, ctx) {
  const { branch, can, uid, now } = ctx;
  const pref = data.prefs[uid] || {};
  if (type === "finance.prefs") {
    const { push, time, disabled } = p;
    check(
      typeof push === "boolean" &&
        typeof time === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(time) &&
        Array.isArray(disabled) &&
        disabled.length <= kinds.length &&
        disabled.every((k) => kinds.includes(k)),
    );
    data.prefs[uid] = { ...pref, push, time, disabled };
    return;
  }
  if (type === "finance.read") {
    const ids = notifications(data, ctx).map((m) => m.id);
    data.prefs[uid] = {
      ...pref,
      read: [...new Set([...(pref.read || []), ...ids])].slice(-1000),
    };
    return;
  }
  check(can("expenses"), "Akses pengeluaran ditolak");
  const today = day(now);
  const {
    date,
    due,
    category,
    repeat,
    amount,
    paid,
    receipt,
    variable,
    excluded,
    note,
  } = p;
  if (type === "finance.add") {
    check(
      validDate(date) && date <= today && validDate(due),
      "Periksa tanggal tagihan dan jatuh tempo",
    );
    check(
      typeof category === "string" &&
        category.trim() &&
        category.length <= 80 &&
        typeof note === "string" &&
        note.length <= 500,
      "Periksa kategori atau keterangan",
    );
    check(
      repeats.includes(repeat) &&
        typeof variable === "boolean" &&
        typeof excluded === "boolean" &&
        (amount !== null || variable),
    );
    validateDetails(p);
    data.expenses.push({
      id: crypto.randomUUID(),
      branch,
      date,
      due,
      category: category.trim(),
      repeat,
      amount,
      paid,
      receipt,
      variable,
      excluded,
      note,
    });
    return;
  }
  check(type === "finance.update");
  const bill = data.expenses.find((b) => b.id === p.id && b.branch === branch);
  check(
    bill &&
      validDate(date) &&
      occurrences([bill], today).some((b) => b.date === date),
    "Tagihan tidak ditemukan",
  );
  if (p.stop) {
    check(!bill.stop && date === occurrences([bill], today).at(-1).date);
    bill.stop = date;
    return;
  }
  const old = bill.overrides?.[date] || bill;
  const details = {
    amount,
    paid,
    receipt:
      receipt ??
      (date === bill.date || bill.overrides?.[date] ? old.receipt : null),
  };
  validateDetails(details);
  check(amount !== null || bill.variable);
  bill.overrides ??= {};
  bill.overrides[date] = details;
}
