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
  if (type === "catalog.import" && payload.sheet) {
    const result = planImport(
      data,
      payload.sheet,
      ctx,
      payload.replaceStock === true,
    );
    data.products = result.products;
    data.balances = result.balances;
    data.moves = result.moves.concat(data.moves);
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
import { importBalance } from "./stock.mjs";
const columns = [
  "Kode",
  "Nama",
  "Satuan",
  "Harga Modal",
  "Harga Jual",
  "Stok Awal",
  "Kategori",
  "Barcode",
  "Alias",
  "Supplier",
  "Minimum",
  "Kemasan (JSON)",
];
export function templateSheets(fields = []) {
  const headers = [
    ...columns,
    ...fields.filter((f) => f.mode !== "hidden").map((f) => "Kolom " + f.name),
  ];
  const title = (names) =>
    names.map((value) => ({
      value,
      backgroundColor: "#00795B",
      color: "#FFFFFF",
      fontWeight: "bold",
    }));
  const widths = headers.map((h, i) => ({
    width: i === 1 ? 32 : i === 11 ? 50 : Math.max(18, h.length + 4),
  }));
  const info = [
    [
      "Kode",
      "Unik, format teks. Kode yang sudah ada memperbarui barang tersebut.",
    ],
    [
      "Nama & Satuan",
      "Wajib untuk barang baru. Satuan dasar barang lama tidak dapat diganti.",
    ],
    [
      "Harga Modal",
      "Modal per satuan dasar, bukan harga satu dus. Isikan 0 jika gratis.",
    ],
    [
      "Harga Jual",
      "Harga jual per satuan dasar. Gunakan angka tanpa simbol mata uang.",
    ],
    [
      "Stok Awal",
      "Jumlah dalam satuan dasar. Stok lama hanya diganti jika opsi koreksi dipilih.",
    ],
    ["Sel kosong", "Nilai lama dipertahankan. Angka 0 berarti nol."],
    ["Barcode", "Gunakan format teks agar nol di depan tetap ada."],
    ["Kemasan (JSON)", "Opsional. Contoh tersedia di lembar Contoh."],
    ...fields
      .filter((f) => f.mode !== "hidden")
      .map((f) => [
        "Kolom " + f.name,
        f.mode === "required" ? "Wajib diisi untuk barang baru" : "Opsional",
      ]),
  ];
  return [
    { sheet: "Barang", columns: widths, data: [title(headers)] },
    {
      sheet: "Contoh",
      columns: widths,
      data: [
        title(headers),
        [
          "BRG001",
          "Mi Goreng",
          "pcs",
          2700,
          3500,
          40,
          "Makanan",
          "001234567",
          "Mi",
          "Grosir",
          10,
          '[{"name":"dus","factor":40,"price":130000}]',
        ],
        ["BRG002", "Gula Pasir", "kg", 15000, 18000, 12.5, "Sembako"],
      ],
    },
    {
      sheet: "Petunjuk",
      columns: [{ width: 26 }, { width: 102 }],
      data: [
        title(["WarungKu", "Isi lembar Barang. Lembar Contoh tidak diimpor."]),
        ...info,
      ],
    },
  ];
}
export function planImport(data, sheet, ctx, replaceStock = false) {
  check(
    ctx.can("import") &&
      data.branches.every((b) => ctx.allowedBranches.includes(b.id)),
  );
  check(
    Array.isArray(sheet) && Array.isArray(sheet[0]),
    "Lembar pertama kosong",
  );
  const headers = sheet[0]
    .map((h) => String(h ?? "").trim())
    .map((h) =>
      h === "Modal"
        ? "Harga Modal"
        : h === "Harga"
          ? "Harga Jual"
          : h === "Stok"
            ? "Stok Awal"
            : h,
    );
  check(headers.includes("Kode"), "Kolom Kode wajib ada pada baris pertama");
  check(
    new Set(headers.filter(Boolean)).size === headers.filter(Boolean).length,
    "Nama kolom duplikat",
  );
  const staged = {
    ...data,
    products: structuredClone(data.products),
    balances: structuredClone(data.balances),
    moves: [],
  };
  const seen = new Set(),
    summary = { created: 0, updated: 0, stocks: 0, skipped: 0 };
  const filled = (v) => v != null && String(v).trim() !== "";
  for (let i = 1; i < sheet.length; i++) {
    try {
      const line = sheet[i];
      if (!line || !line.some(filled)) continue;
      const get = (k) => {
        const v = line[headers.indexOf(k)];
        return filled(v) ? v : undefined;
      };
      const code = text(get("Kode"), "Kode", true);
      const key = code.toLowerCase();
      check(!seen.has(key), "Kode duplikat " + code);
      seen.add(key);
      const old = staged.products.find((x) => x.code.toLowerCase() === key);
      check(
        !old?.deleted && !old?.archived,
        "Pulihkan barang yang diarsipkan atau dihapus terlebih dahulu",
      );
      const unit = text(get("Satuan") ?? old?.unit, "Satuan", true);
      const units = structuredClone(old?.units || [{ name: unit, factor: 1 }]);
      if (get("Barcode") !== undefined) units[0].barcode = get("Barcode");
      let prices = {};
      if (get("Harga Jual") !== undefined) prices[unit] = get("Harga Jual");
      if (get("Kemasan (JSON)") !== undefined) {
        let extras;
        try {
          extras = JSON.parse(get("Kemasan (JSON)"));
        } catch {
          throw Error("Format Kemasan (JSON) salah");
        }
        check(Array.isArray(extras), "Kemasan harus berupa daftar JSON");
        for (const u of extras) {
          const name = text(u.name, "nama kemasan", true);
          check(name !== unit, "Kemasan sama dengan satuan dasar");
          const current = units.find((v) => v.name === name);
          if (current) {
            check(
              +u.factor === current.factor,
              "Konversi lama tidak boleh diganti lewat Excel",
            );
            if (filled(u.barcode)) current.barcode = u.barcode;
          } else units.push({ name, factor: u.factor, barcode: u.barcode });
          if (filled(u.price)) prices[name] = u.price;
        }
      }
      const extra = { ...old?.extra };
      for (const f of data.fields)
        if (f.mode !== "hidden" && get("Kolom " + f.name) !== undefined)
          extra[f.name] = get("Kolom " + f.name);
      const hasPrice = Object.keys(prices).length > 0;
      const record = {
        id: old?.id,
        code: old?.code ?? code,
        name: get("Nama") ?? old?.name ?? "",
        category: get("Kategori") ?? old?.category,
        alias: get("Alias") ?? old?.alias,
        supplier: get("Supplier") ?? old?.supplier,
        unit,
        units,
        extra,
        min: get("Minimum"),
      };
      apply(staged, "catalog.save", record, ctx);
      const p = old || staged.products.at(-1);
      if (hasPrice) {
        check(
          ctx.can("editPrice") && ctx.can("price"),
          "Perlu izin mengubah harga",
        );
        const map = (p.prices[ctx.branch] ??= {});
        for (const [k, v] of Object.entries(prices)) {
          const n = number(v, "harga jual");
          if (old && map[k] !== n)
            (p.priceChangedAt ??= {})[ctx.branch] = ctx.now;
          map[k] = n;
        }
      }
      const cost = get("Harga Modal"),
        stock = get("Stok Awal");
      const qty = old && !replaceStock ? undefined : stock;
      if (stock !== undefined && qty === undefined) summary.skipped++;
      if (qty !== undefined) summary.stocks++;
      if (cost !== undefined || qty !== undefined)
        importBalance(staged, ctx, p, !old, qty, cost);
      summary[old ? "updated" : "created"]++;
    } catch (e) {
      throw Error("Baris " + (i + 1) + " · " + e.message);
    }
  }
  check(seen.size, "Isi data di lembar pertama, di bawah judul kolom");
  return {
    summary,
    products: staged.products,
    balances: staged.balances,
    moves: staged.moves,
  };
}
