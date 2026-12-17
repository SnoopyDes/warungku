export const reasons = {
  sale: "Terjual",
  damaged: "Rusak",
  lost: "Hilang",
  expired: "Kedaluwarsa",
  personal: "Pemakaian pribadi",
  supplier: "Retur supplier",
  other: "Lainnya",
};
export function units(p) {
  return [
    { name: p.unit, factor: 1 },
    ...p.units.filter((u) => u.name !== p.unit),
  ];
}
function check(ok, message = "Data stok tidak valid") {
  if (!ok) throw Error(message);
}
function round(n) {
  const scaled = Math.round(n * 1e6);
  check(Number.isSafeInteger(scaled), "Nilai di luar batas");
  return scaled / 1e6;
}
function amount(n, zero = false) {
  check(
    (typeof n === "number" ||
      (typeof n === "string" && /^\d+(\.\d{1,6})?$/.test(n))) &&
      Number.isFinite(+n) &&
      +n >= 0 &&
      (zero || +n > 0) &&
      round(+n) === +n,
    "Masukkan angka valid, maksimal 6 desimal",
  );
  return +n;
}
export function preview(balance, qty, total, fee, method, manual) {
  const paid = round(amount(total, true) + amount(fee, true));
  const old = round(balance.qty * balance.cost);
  const incoming = round(paid / amount(qty));
  const after = round(balance.qty + Number(qty));
  const cost =
    method === "latest"
      ? incoming
      : method === "manual"
        ? amount(manual, true)
        : round((old + paid) / after);
  return {
    cost,
    incoming,
    old,
    after,
    value: round(after * cost),
    revaluation: round(after * cost - old - paid),
  };
}
function take(balance, qty) {
  check(qty <= balance.qty, "Stok tidak cukup");
  const batches = [];
  balance.batches.sort((a, b) =>
    (a.expiry || "99999").localeCompare(b.expiry || "99999"),
  );
  for (const batch of balance.batches) {
    if (!qty) break;
    const part = Math.min(qty, batch.qty);
    batches.push({ ...batch, qty: part });
    batch.qty = round(batch.qty - part);
    qty = round(qty - part);
  }
  check(qty === 0, "Saldo batch tidak cocok");
  balance.batches = balance.batches.filter((b) => b.qty);
  return batches;
}
export function apply(data, type, payload, ctx) {
  const { branch, now: at, name: by, can } = ctx;
  const permit = (key) => check(can(key), "Izin tidak cukup");
  permit("view");
  if (type === "stock.reverse") {
    permit("owner");
    const m = data.moves.find(
      (x) => x.id === payload.id && x.branch === branch,
    );
    check(
      m &&
        m.qty < 0 &&
        ["sale", "loss", "personal", "supplier", "other"].includes(m.kind) &&
        !data.moves.some((x) => x.reverse === m.id),
      "Catatan tidak bisa dibalik",
    );
    check(
      data.products.some((x) => x.id === m.product && !x.deleted),
      "Pulihkan produk terlebih dahulu",
    );
    const b = data.balances.find(
      (x) => x.product === m.product && x.branch === branch,
    );
    const qty = round(b.qty - m.qty);
    const cost = round((b.qty * b.cost + m.cogs) / qty);
    b.qty = qty;
    b.cost = cost;
    b.batches.push(...structuredClone(m.batches));
    data.moves.unshift({
      ...m,
      at,
      by,
      id: crypto.randomUUID(),
      reverse: m.id,
      qty: -m.qty,
      revenue: -m.revenue,
      cogs: -m.cogs,
      refund: -(m.refund || 0),
      note: "Pembalik " + m.id,
    });
    return;
  }

  const rows = type === "stock.out" ? payload.rows : [payload];
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 100);
  // Stage the entire request so an invalid later line never posts a partial issue.
  const state = structuredClone({
    balances: data.balances,
    transfers: data.transfers,
    drafts: data.drafts,
  });
  const moves = [];
  for (const row of rows) {
    const base = { branch, at, by, id: crypto.randomUUID() };
    const draft =
      type === "stock.in" && row.draftId
        ? state.drafts.find((d) => d.id === row.draftId && d.branch === branch)
        : null;
    if (row.draftId) check(draft, "Draf sudah diproses atau tidak tersedia");
    const transit =
      type === "stock.receive"
        ? state.transfers.find(
            (t) => t.id === row.id && t.to === branch && !t.receivedAt,
          )
        : null;
    if (type === "stock.receive")
      check(transit, "Kiriman sudah diterima atau tidak tersedia");
    const source = draft || transit || row;
    const product = source.product;
    const p = data.products.find(
      (p) => p.id === product && !p.deleted && !p.archived,
    );
    check(p, "Barang tidak tersedia");
    let b = state.balances.find(
      (b) => b.branch === branch && b.product === product,
    );
    if (!b) {
      b = { branch, product, qty: 0, cost: 0, batches: [] };
      state.balances.push(b);
    }
    b.batches ??= [];
    const remaining = round(b.qty - b.batches.reduce((n, x) => n + x.qty, 0));
    check(remaining >= 0);
    if (remaining) b.batches.push({ qty: remaining, expiry: "" });
    const unit = source.unit || p.unit;
    const factor = amount(
      (draft || transit)?.factor ??
        units(p).find((u) => u.name === unit)?.factor,
    );
    const qty =
      draft || transit
        ? source.qty
        : round(amount(row.qty, type === "stock.count") * factor);
    check(qty > 0 || type === "stock.count");
    const move = {
      ...base,
      product,
      unit,
      factor,
      qty,
      cost: b.cost,
      revenue: 0,
      cogs: 0,
      kind: "in",
    };
    if (type === "stock.in") {
      permit("in");
      const expiry = source.expiry || "";
      if (expiry)
        check(
          typeof expiry === "string" &&
            /^\d{4}-\d\d-\d\d$/.test(expiry) &&
            Number.isFinite(Date.parse(expiry)) &&
            new Date(expiry).toISOString().slice(0, 10) === expiry,
          "Tanggal tidak valid",
        );
      if (!can("editCost") || !can("cost")) {
        check(!draft);
        state.drafts.push({ ...base, product, qty, unit, factor, expiry });
        continue;
      }
      const method = row.method || "average";
      if (method !== "average") permit("owner");
      check(["average", "manual", "latest"].includes(method));
      const calc = preview(b, qty, row.total, row.fee ?? 0, method, row.manual);
      b.cost = calc.cost;
      Object.assign(move, {
        expiry,
        cost: calc.incoming,
        revaluation: calc.revaluation,
        method,
      });
      b.batches.push({ qty, expiry });
      if (draft) state.drafts.splice(state.drafts.indexOf(draft), 1);
    } else if (type === "stock.receive") {
      permit("transfer");
      move.kind = "received";
      move.transferId = transit.id;
      move.cost = transit.cost;
      b.cost = round((b.qty * b.cost + qty * transit.cost) / (b.qty + qty));
      b.batches.push(...structuredClone(transit.batches));
      Object.assign(transit, { receivedAt: at, receivedBy: by });
    } else if (type === "stock.transfer") {
      permit("transfer");
      const to = row.to;
      check(
        to !== branch &&
          data.branches.some((x) => x.id === to) &&
          (can("owner") || ctx.allowedBranches?.includes(to)),
        "Cabang tujuan tidak tersedia",
      );
      move.kind = "sent";
      move.qty = -qty;
      state.transfers.push({
        ...base,
        product,
        qty,
        to,
        unit,
        factor,
        cost: b.cost,
        batches: take(b, qty),
      });
    } else if (type === "stock.count") {
      permit("adjust");
      move.kind = "adjust";
      move.qty = round(qty - b.qty);
      check(move.qty !== 0, "Jumlah sama dengan saldo");
      if (move.qty > 0) b.batches.push({ qty: move.qty, expiry: "" });
      else take(b, -move.qty);
    } else if (type === "stock.out") {
      permit("out");
      const reason = row.reason;
      check(Object.hasOwn(reasons, reason));
      move.kind = ["damaged", "lost", "expired"].includes(reason)
        ? "loss"
        : reason;
      move.reason = reason;
      move.qty = -qty;
      move.cogs = round(qty * b.cost);
      if (reason === "sale") {
        permit("price");
        const price = p.prices[branch]?.[unit];
        if (+row.price !== price) permit("editPrice");
        move.price = amount(row.price, true);
        move.revenue = round(move.price * amount(row.qty));
      }
      if (reason === "other" || reason === "supplier") {
        check(
          typeof row.note === "string" &&
            row.note.trim() &&
            row.note.length <= 200,
          "Isi alasan atau referensi penerimaan",
        );
        move.note = row.note.trim();
        if (reason === "supplier") {
          permit("cost");
          move.refund = amount(row.refund, true);
        }
      }
      move.batches = take(b, qty);
    } else throw Error("Operasi tidak dikenal");
    b.qty = round(b.qty + move.qty);
    moves.push(move);
  }
  Object.assign(data, state);
  data.moves.unshift(...moves);
}
export function suggest(cost, mode, value, step) {
  const raw = round(
    mode === "markup"
      ? cost * (1 + value / 100)
      : mode === "nominal"
        ? cost + value
        : value,
  );
  const price = step ? Math.ceil(raw / step) * step : raw;
  const profit = round(price - cost);
  return {
    price,
    profit,
    margin: price ? (profit / price) * 100 : null,
    markup: cost ? (profit / cost) * 100 : null,
  };
}

// Absolute opening balances and explicit stock counts never create sales.
export function importBalance(data, ctx, p, opening, quantity, cost) {
  const { can, branch, now: at, name: by } = ctx;
  let b = data.balances.find((x) => x.product === p.id && x.branch === branch);
  const initial = opening || !b;
  if (cost !== undefined) {
    check(can("cost") && can("editCost"), "Perlu izin mengubah modal");
    cost = amount(cost, true);
  }
  if (quantity !== undefined) {
    check(
      can(initial ? "in" : "adjust"),
      initial ? "Perlu izin stok masuk" : "Perlu izin koreksi stok",
    );
    quantity = amount(quantity, true);
    check(
      !quantity || b || cost !== undefined,
      "Isi Harga Modal untuk stok pertama (0 jika gratis)",
    );
  }
  if (!b) {
    b = { product: p.id, branch, cost: 0, qty: 0, batches: [] };
    data.balances.push(b);
  }
  const previous = b.cost;
  const delta = round((quantity ?? b.qty) - b.qty);
  const next = cost ?? previous;
  const movement = (kind, qty, revaluation) =>
    data.moves.unshift({
      id: crypto.randomUUID(),
      at,
      by,
      product: p.id,
      branch,
      kind,
      qty,
      unit: p.unit,
      factor: 1,
      cost: next,
      revaluation,
      cogs: 0,
      revenue: 0,
      note: "Impor Excel",
    });
  if (previous !== next && !initial)
    movement("in", 0, round(b.qty * (next - previous)));
  b.cost = next;
  if (delta) {
    if (delta > 0) b.batches.push({ qty: delta, expiry: "" });
    else take(b, -delta);
    b.qty = quantity;
    movement(initial ? "in" : "adjust", delta, 0);
  } else if (initial && cost !== undefined) movement("in", 0, 0);
}
