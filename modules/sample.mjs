import { apply as catalog } from "./catalog.mjs";
import { apply as stock } from "./stock.mjs";
import { apply as finance } from "./finance.mjs";
export function simulate(data, type, payload, branch) {
  const ctx = {
    branch,
    uid: "demo",
    name: "Andi",
    now: new Date().toISOString(),
    can: () => true,
    allowedBranches: ["utama", "timur"],
  };
  const handler = { catalog, stock, finance }[type.split(".")[0]];
  if (!handler) throw Error("Fitur ini perlu akun.");
  handler(data, type, payload, ctx);
  data.audit.unshift({ type, branch, by: ctx.name, at: ctx.now });
  return data;
}
export function sample() {
  const d = {
    name: "Warung Berkah",
    brand: "WarungKu",
    currency: "IDR",
    uid: "demo",
    shared: true,
    branches: [
      { name: "Cabang Utama", id: "utama" },
      { name: "Cabang Timur", id: "timur" },
    ],
    products: [],
    balances: [],
    prefs: { demo: {} },
    fields: [],
    drafts: [],
    transfers: [],
    moves: [],
    audit: [],
    expenses: [],
  };
  const rows = [
    ["Indomie Goreng", "Makanan", 3500, 2700, 60],
    ["Aqua 600 ml", "Minuman", 4000, 3000, 4],
    ["Gula Pasir 1 kg", "Sembako", 18000, 15200, 0],
    ["Kopi Kapal Api", "Minuman", 2000, 1600, 8],
    ["Minyak Goreng 1 L", "Sembako", 19500, 17800, 17],
    ["Susu UHT 250 ml", "Minuman", 6500, 5400, 24],
  ];
  rows.forEach(([name, category, price, cost, n], i) => {
    const units = [{ name: "pcs", factor: 1 }];
    const prices = { pcs: price };
    if (!i) {
      units.push({ name: "dus", factor: 40 });
      prices.dus = 130000;
    }
    simulate(
      d,
      "catalog.save",
      {
        name,
        code: "BRG-00" + (i + 1),
        category,
        unit: "pcs",
        units,
        prices,
        min: 10,
        sync: true,
      },
      "utama",
    );
    const product = d.products.find((p) => p.name === name).id;
    for (const branch of ["utama", "timur"]) {
      const qty = branch === "utama" ? n + 10 : i + 12;
      simulate(
        d,
        "stock.in",
        { product, qty, unit: "pcs", total: cost * qty },
        branch,
      );
    }
    simulate(
      d,
      "stock.out",
      { rows: [{ product, qty: 10, reason: "sale", price, unit: "pcs" }] },
      "utama",
    );
  });
  return {
    mode: "Private",
    user: { id: "demo", role: "owner", name: "Andi" },
    data: d,
    announcement:
      "Data contoh · Perubahan hanya berlaku di tab ini sampai dimuat ulang.",
  };
}
