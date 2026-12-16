function check(ok, message = "Akses ditolak") {
  if (!ok) throw Error(message);
}
function text(value, label, required = false) {
  const s = String(value ?? "").trim();
  check(
    s.length <= 180 && (!required || s) && !Object.hasOwn(Object.prototype, s),
    "Periksa " + label,
  );
  return s;
}
function number(v, label) {
  const n = Number(v);
  check(
    ["number", "string"].includes(typeof v) &&
      String(v).trim() &&
      Number.isFinite(n) &&
      n >= 0 &&
      n <= 1e12,
    "Periksa " + label,
  );
  return n;
}
function near(word, key) {
  if (key.length < 4 || Math.abs(word.length - key.length) > 1) return false;
  let i = 0;
  while (i < word.length && word[i] === key[i]) i++;
  if (word.length === key.length)
    return (
      word.slice(i + 1) === key.slice(i + 1) ||
      (word[i] === key[i + 1] &&
        word[i + 1] === key[i] &&
        word.slice(i + 2) === key.slice(i + 2))
    );
  return word.length > key.length
    ? word.slice(i + 1) === key.slice(i)
    : word.slice(i) === key.slice(i + 1);
}
export function matches(p, query) {
  const words = [p.name, p.alias, p.code, ...p.units.map((u) => u.barcode)]
    .join(" ")
    .toLowerCase();
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every(
      (k) =>
        words.includes(k) ||
        (!/\d/.test(k) && words.split(/\s+/).some((w) => near(w, k))),
    );
}
export function apply(data, type, payload, ctx) {
  const { can, uid, branch, allowedBranches, now } = ctx;
  const { products, branches, fields } = data;
  check(
    can("view") &&
      branches.some((b) => b.id === branch) &&
      allowedBranches.includes(branch),
  );
  const shared = branches.every((b) => allowedBranches.includes(b.id));
  function get(id) {
    const p = products.find((x) => x.id === id);
    check(p && !p.purged, "Barang tidak ditemukan");
    return p;
  }
  if (type === "catalog.star" || type === "catalog.recent") {
    const id = get(payload.id).id;
    const prefs = (data.prefs[uid] ??= { stars: [], recent: [] });
    const key = type === "catalog.star" ? "stars" : "recent";
    prefs[key] ??= [];
    const list = prefs[key].filter((x) => x !== id);
    if (key === "recent" || !prefs[key].includes(id)) list.unshift(id);
    prefs[key] = key === "recent" ? list.slice(0, 15) : list;
    return;
  }
  if (type === "catalog.fields") {
    check(can("owner") && shared);
    const names = new Set();
    data.fields = payload.fields.map((f) => {
      const name = text(f.name, "nama kolom", true);
      check(
        !names.has(name.toLowerCase()) &&
          ["required", "optional", "hidden"].includes(f.mode),
        "Kolom ganda atau aturan tidak sah",
      );
      names.add(name.toLowerCase());
      return { name, mode: f.mode };
    });
    return;
  }
  if (type === "catalog.status") {
    check(
      shared &&
        can("delete") &&
        ["active", "archived", "deleted"].includes(payload.status),
    );
    const list = payload.ids.map(get);
    for (const p of list) {
      if (payload.status === "deleted")
        check(
          !data.balances.some((b) => b.product === p.id && b.qty > 0) &&
            !data.transfers.some((t) => t.product === p.id && !t.receivedAt) &&
            !data.drafts.some((d) => d.product === p.id),
          "Selesaikan stok dan dokumen tertunda dahulu.",
        );
    }
    for (const p of list) {
      p.archived = payload.status === "archived";
      p.deleted = payload.status === "deleted";
      p.deletedAt = p.deleted ? now : null;
    }
    return;
  }
  function save(r) {
    const old = r.id ? get(r.id) : null;
    check(!old?.deleted);
    const p = old
      ? structuredClone(old)
      : { id: crypto.randomUUID(), prices: {}, min: 0, category: "Umum" };
    if (!old || r.name !== undefined) {
      check(shared && can(old ? "edit" : "create"));
      p.name = text(r.name, "nama", true);
      p.code = text(r.code, "kode", true);
      if (r.category !== undefined && r.category !== p.category) {
        check(can("category"));
        p.category = text(r.category, "kategori", true);
      }
      p.alias = text(r.alias, "alias");
      p.supplier = text(r.supplier, "supplier");
      p.unit = text(r.unit, "satuan dasar", true);
      check(!old || p.unit === old.unit, "Satuan dasar tidak bisa diganti");
      p.units = r.units.map((u) => ({
        name: text(u.name, "kemasan", true),
        factor: number(u.factor, "konversi"),
        barcode: text(u.barcode, "barcode"),
      }));
      check(
        p.units[0]?.name === p.unit &&
          p.units[0].factor === 1 &&
          p.units.every((u) => u.factor > 0) &&
          new Set(p.units.map((u) => u.name.toLowerCase())).size ===
            p.units.length,
        "Periksa satuan dan konversi",
      );
      const ids = [
        p.code,
        ...p.units.map((u) => u.barcode).filter(Boolean),
      ].map((s) => s.toLowerCase());
      check(
        new Set(ids.slice(1)).size === ids.length - 1 &&
          !products.some(
            (q) =>
              q.id !== p.id &&
              [q.code, ...q.units.map((u) => u.barcode)].some(
                (s) => s && ids.includes(s.toLowerCase()),
              ),
          ),
        "Kode atau barcode duplikat untuk " + p.code,
      );
      if (old && !(can("price") && can("editPrice"))) {
        check(
          old.units.every((u) =>
            p.units.some((v) => u.name === v.name && u.factor === v.factor),
          ),
          "Mengganti kemasan lama perlu izin harga",
        );
      }
      p.extra ??= {};
      for (const field of fields)
        if (field.mode !== "hidden")
          p.extra[field.name] = text(
            r.extra?.[field.name],
            field.name,
            field.mode === "required",
          );
      if (r.photo !== undefined) {
        check(
          typeof r.photo === "string" &&
            r.photo.length < 450000 &&
            (!r.photo ||
              /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(
                r.photo,
              )),
          "Gunakan foto JPG, PNG atau WebP maksimal 320 KB",
        );
        p.photo = r.photo;
      }
      for (const map of Object.values(p.prices))
        for (const name of Object.keys(map))
          if (!p.units.some((u) => u.name === name)) delete map[name];
    }
    if (r.min !== undefined) {
      check(can(old ? "edit" : "create"));
      p.mins ??= {};
      p.mins[branch] = number(r.min, "stok minimum");
    }
    if (r.prices !== undefined) {
      check(can("editPrice") && can("price") && (!r.sync || shared));
      const prices = Object.fromEntries(
        p.units.map((u) => [
          u.name,
          number(r.prices[u.name], "harga " + u.name),
        ]),
      );
      for (const b of branches)
        if (r.sync || b.id === branch) {
          if (
            old &&
            p.units.some((u) => p.prices[b.id]?.[u.name] !== prices[u.name])
          ) {
            p.priceChangedAt ??= {};
            p.priceChangedAt[b.id] = now;
          }
          p.prices[b.id] = { ...prices };
        }
    }
    if (old) Object.assign(old, p);
    else {
      check(
        products.length < (data.maxProducts ?? Infinity),
        "Batas barang tercapai",
      );
      products.push(p);
    }
  }
  if (type === "catalog.save") return save(payload);
  if (type === "catalog.bulk") {
    check(shared && can("edit") && can("category"));
    const category = text(payload.category, "kategori", true);
    for (const p of payload.ids.map(get)) p.category = category;
    return;
  }
  check(
    type === "catalog.import" &&
      can("import") &&
      Array.isArray(payload.rows) &&
      payload.rows.length > 0,
  );
  const count = products.length;
  try {
    for (const [i, row] of payload.rows.entries()) {
      try {
        check(!row.id);
        save(row);
      } catch (e) {
        throw Error("Baris " + (i + 2) + " · " + e.message);
      }
    }
  } catch (e) {
    products.length = count;
    throw e;
  }
}
