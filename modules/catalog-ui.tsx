"use client";
import { useState, useRef, useEffect } from "react";
import { ScanBarcode, Star, Plus, FileDown, FileUp } from "lucide-react";
import { matches, templateSheets, planImport } from "./catalog.mjs";

export function Scanner({ onCode }: { onCode: (value: string) => void }) {
  const [active, start] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const callback = useRef(onCode);
  callback.current = onCode;
  useEffect(() => {
    if (!active) return;
    let stream: MediaStream,
      timer: number,
      closed = false;
    async function scan() {
      try {
        const detector = new (window as any).BarcodeDetector();
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
        });
        if (closed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const el = video.current!;
        el.srcObject = stream;
        await el.play();
        async function tick() {
          if (closed) return;
          const [code] = await detector.detect(el);
          if (closed) return;
          if (code) {
            start(false);
            callback.current(code.rawValue);
          } else timer = window.setTimeout(() => tick().catch(fail), 200);
        }
        await tick();
      } catch {
        fail();
      }
    }
    function fail() {
      if (!closed) {
        start(false);
        alert(
          "Pemindaian gagal. Cek izin kamera dan dukungan browser HTTPS, atau gunakan pemindai USB.",
        );
      }
    }
    scan();
    return () => {
      closed = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [active]);
  return (
    <>
      <button
        type="button"
        title="Pindai barcode"
        aria-label="Pindai barcode"
        onClick={() => start(!active)}
      >
        <ScanBarcode size={20} />
        {active && "Tutup kamera"}
      </button>
      {active && (
        <video
          muted
          playsInline
          ref={video}
          style={{ width: "100%", maxWidth: 300 }}
        />
      )}
    </>
  );
}

export default function Catalog({
  data,
  branch,
  can,
  send,
  uid,
  query = "",
}: any) {
  const [q, search] = useState(query);
  useEffect(() => search(query), [query]);
  const [filter, setFilter] = useState("Aktif"),
    [category, setCategory] = useState(""),
    [sort, setSort] = useState("Nama");
  const [form, edit] = useState<any>(null),
    [fields, configure] = useState<any>(null);
  const [ids, select] = useState<string[]>([]),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const prefs = { stars: [], recent: [], ...data.prefs?.[uid ?? data.uid] };
  const shared = data.shared !== false;
  const products = data.products.filter((p) => !p.purged);
  const editable = shared && can(form?.id ? "edit" : "create");
  const price = can("price"),
    priceEdit = price && can("editPrice");
  const visible = data.fields.filter((f) => f.mode !== "hidden");
  const balance = (p) =>
    data.balances.find((b) => b.branch === branch && b.product === p.id);
  const qty = (p) => balance(p)?.qty ?? 0;
  const min = (p) => p.mins?.[branch] ?? p.min ?? 0;
  const list = products
    .filter(
      (p) =>
        matches(p, q) &&
        (!category || p.category === category) &&
        (filter === "Sampah"
          ? p.deleted
          : !p.deleted &&
            (filter === "Arsip"
              ? p.archived
              : !p.archived &&
                (filter === "Favorit"
                  ? prefs.stars.includes(p.id)
                  : filter === "Terakhir dibuka"
                    ? prefs.recent.includes(p.id)
                    : filter === "Stok rendah"
                      ? qty(p) <= min(p)
                      : true))),
    )
    .sort((a, b) =>
      filter === "Terakhir dibuka"
        ? prefs.recent.indexOf(a.id) - prefs.recent.indexOf(b.id)
        : sort === "Stok"
          ? qty(a) - qty(b)
          : a.name.localeCompare(b.name, "id"),
    );
  const selected = list.filter((p) => ids.includes(p.id)).map((p) => p.id);
  const categories = Array.from(
    new Set<string>(products.map((p) => p.category)),
  );
  async function run(action) {
    lock(true);
    warn("");
    try {
      await action();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  const change = (type, payload) =>
    run(async () => {
      await send("catalog." + type, payload);
      select([]);
      edit(null);
      configure(null);
    });
  const status = (status) => {
    if (confirm("Ubah status " + selected.length + " barang di semua cabang?"))
      change("status", { ids: selected, status });
  };
  const header = [
    "Kode",
    "Nama",
    "Kategori",
    "Satuan",
    "Barcode",
    "Alias",
    "Supplier",
    "Minimum",
    "Kemasan (JSON)",
    ...(price ? ["Harga"] : []),
    ...visible.map((f) => "Kolom " + f.name),
    "Stok",
    ...(can("cost") ? ["Modal"] : []),
  ];
  async function download() {
    const { default: write } = await import("write-excel-file/browser");
    const rows = list.map((p) => [
      p.code,
      p.name,
      p.category,
      p.unit,
      p.units[0]?.barcode || "",
      p.alias || "",
      p.supplier || "",
      min(p),
      JSON.stringify(
        p.units.slice(1).map((u) => ({
          ...u,
          ...(price ? { price: p.prices?.[branch]?.[u.name] ?? 0 } : {}),
        })),
      ),
      ...(price ? [p.prices?.[branch]?.[p.unit] ?? 0] : []),
      ...visible.map((f) => p.extra?.[f.name] || ""),
      qty(p),
      ...(can("cost") ? [balance(p)?.cost ?? 0] : []),
    ]);
    await write([header, ...rows]).toFile("Katalog.xlsx");
  }

  const [pending, review] = useState<any>(null);
  const [notice, notify] = useState("");
  async function template() {
    const { default: write } = await import("write-excel-file/browser");
    await write(templateSheets(visible) as any).toFile(
      "Template-WarungKu.xlsx",
    );
  }
  function preview(sheet, replaceStock = false) {
    const { summary } = planImport(
      data,
      sheet,
      {
        can,
        branch,
        allowedBranches: data.branches.map((b) => b.id),
        now: new Date().toISOString(),
        name: "Pratinjau",
      },
      replaceStock,
    );
    review({ sheet, summary, replaceStock, version: data.version });
  }
  async function upload(file: File) {
    notify("");
    const { readSheet } = await import("read-excel-file/browser");
    preview(await readSheet(file));
  }
  async function commit() {
    if (data.version !== pending.version)
      throw Error("Data berubah. Batalkan dan pilih ulang file.");
    const { sheet, replaceStock, summary } = pending;
    await send("catalog.import", { sheet, replaceStock });
    review(null);
    notify(
      "Impor berhasil · " +
        summary.created +
        " barang baru · " +
        summary.updated +
        " barang diperbarui.",
    );
  }
  const patch = (changes) => edit((prev) => ({ ...prev, ...changes }));
  const unitPatch = (i, changes) =>
    patch({
      units: form.units.map((u, j) => (i === j ? { ...u, ...changes } : u)),
    });
  function open(p) {
    warn("");
    edit({
      ...p,
      min: min(p),
      extra: p.extra ?? {},
      units: p.units.map((u) => ({
        ...u,
        price: p.prices?.[branch]?.[u.name] ?? 0,
      })),
    });
    if (p.id) run(() => send("catalog.recent", { id: p.id }));
  }
  const message = error && (
    <p role="alert" style={{ color: "#ab233a" }}>
      {error}
    </p>
  );
  if (pending)
    return (
      <section>
        <h2>Pratinjau impor Excel</h2>
        <p>
          {data.branches.find((b) => b.id === branch)?.name} ·{" "}
          {pending.summary.created} barang baru · {pending.summary.updated}{" "}
          barang lama
        </p>
        <p>
          Nama dan detail katalog berlaku di semua cabang. Harga, modal per
          satuan dasar dan stok hanya berlaku di cabang ini. Sel kosong
          mempertahankan nilai lama.
        </p>
        <p>
          Stok diisi pada {pending.summary.stocks} barang. Stok lama dilewati
          pada {pending.summary.skipped} barang.
        </p>
        {(pending.summary.skipped > 0 || pending.replaceStock) && (
          <label>
            <input
              type="checkbox"
              checked={pending.replaceStock}
              disabled={busy || !can("adjust")}
              onChange={(e) => {
                const next = e.target.checked;
                run(() => preview(pending.sheet, next));
              }}
            />{" "}
            Ganti stok barang lama sesuai Excel (termasuk 0). Selisih dicatat
            sebagai koreksi stok.
          </label>
        )}
        {message}
        <div className="rowflex">
          <button
            disabled={busy}
            onClick={() => {
              review(null);
              warn("");
            }}
          >
            Batal
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => run(commit)}
          >
            Konfirmasi impor
          </button>
        </div>
      </section>
    );
  if (fields)
    return (
      <section>
        <h2>Kolom tambahan</h2>
        {fields.map((f, i) => (
          <div className="rowflex" key={i}>
            <input
              aria-label="Nama kolom"
              value={f.name}
              onChange={(e) =>
                configure(
                  fields.map((g, j) =>
                    i === j ? { ...f, name: e.target.value } : g,
                  ),
                )
              }
            />
            <select
              aria-label="Aturan"
              value={f.mode}
              onChange={(e) =>
                configure(
                  fields.map((g, j) =>
                    i === j ? { ...f, mode: e.target.value } : g,
                  ),
                )
              }
            >
              <option value="optional">Opsional</option>
              <option value="required">Wajib</option>
              <option value="hidden">Tersembunyi</option>
            </select>
          </div>
        ))}
        <p>
          Nama baru membuat kolom baru. Sembunyikan kolom lama agar datanya
          tetap tersimpan.
        </p>
        <div className="rowflex">
          <button
            onClick={() =>
              configure([...fields, { name: "", mode: "optional" }])
            }
          >
            + Kolom
          </button>
          <button onClick={() => configure(null)}>Batal</button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => change("fields", { fields })}
          >
            Simpan aturan
          </button>
        </div>
        {message}
      </section>
    );
  if (form)
    return (
      <section>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const {
              id,
              name,
              code,
              category,
              alias,
              supplier,
              extra,
              photo,
              units,
              min,
            } = form;
            change("save", {
              id,
              ...(editable
                ? {
                    name,
                    code,
                    category,
                    alias,
                    supplier,
                    extra,
                    photo,
                    unit: units[0].name,
                    units,
                  }
                : {}),
              ...(can(id ? "edit" : "create") ? { min } : {}),
              ...(priceEdit
                ? {
                    prices: Object.fromEntries(
                      units.map((u) => [u.name, u.price]),
                    ),
                    sync: form.sync,
                  }
                : {}),
            });
          }}
        >
          <h2>{form.id ? form.name : "Tambah barang"}</h2>
          <div className="grid">
            {Object.entries({
              name: "Nama barang",
              code: "Kode",
              category: "Kategori",
              alias: "Alias",
              supplier: "Supplier",
            }).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  required={["name", "code", "category"].includes(key)}
                  disabled={
                    !editable || (key === "category" && !can("category"))
                  }
                  list={key === "category" ? "kategori" : undefined}
                  value={form[key] ?? ""}
                  onChange={(e) => patch({ [key]: e.target.value })}
                />
              </label>
            ))}
            <datalist id="kategori">
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </datalist>
            {visible.map((f) => (
              <label key={f.name}>
                {f.name}
                {f.mode === "required" ? " *" : ""}
                <input
                  disabled={!editable}
                  required={f.mode === "required"}
                  value={form.extra[f.name] ?? ""}
                  onChange={(e) =>
                    patch({
                      extra: { ...form.extra, [f.name]: e.target.value },
                    })
                  }
                />
              </label>
            ))}
            <label>
              Stok minimum cabang
              <input
                disabled={!can(form.id ? "edit" : "create")}
                type="number"
                min="0"
                step="any"
                required
                value={form.min}
                onChange={(e) => patch({ min: e.target.value })}
              />
            </label>
            {editable && (
              <label>
                Foto hingga 320 KB
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const f = e.target.files[0];
                    if (!f) return;
                    if (f.size > 327680)
                      return warn("Ukuran foto melebihi 320 KB");
                    const reader = new FileReader();
                    reader.onload = () => patch({ photo: reader.result });
                    reader.readAsDataURL(f);
                  }}
                />
              </label>
            )}
            {form.photo && <img alt={form.name} width={95} src={form.photo} />}
          </div>
          {form.units.map((u, i) => (
            <div key={i} className="grid">
              <label>
                {i ? "Kemasan" : "Satuan dasar"}
                <input
                  required
                  disabled={!editable || (!i && !!form.id)}
                  value={u.name}
                  onChange={(e) => unitPatch(i, { name: e.target.value })}
                />
              </label>
              {!!i && (
                <label>
                  Isi ({form.units[0].name})
                  <input
                    required
                    disabled={!editable}
                    type="number"
                    min="0"
                    step="any"
                    value={u.factor}
                    onChange={(e) => unitPatch(i, { factor: e.target.value })}
                  />
                </label>
              )}
              <label>
                Barcode
                <input
                  disabled={!editable}
                  value={u.barcode ?? ""}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  onChange={(e) => unitPatch(i, { barcode: e.target.value })}
                />
              </label>
              {editable && (
                <Scanner onCode={(barcode) => unitPatch(i, { barcode })} />
              )}
              {price && (
                <label>
                  Harga jual
                  <input
                    required
                    disabled={!priceEdit}
                    type="number"
                    min="0"
                    step="any"
                    value={u.price}
                    onChange={(e) => unitPatch(i, { price: e.target.value })}
                  />
                </label>
              )}
              {!!i && editable && (
                <button
                  type="button"
                  onClick={() =>
                    patch({ units: form.units.filter((_, j) => j !== i) })
                  }
                >
                  Hapus kemasan
                </button>
              )}
            </div>
          ))}
          {editable && (
            <button
              type="button"
              onClick={() =>
                patch({
                  units: [...form.units, { name: "", factor: 1, price: 0 }],
                })
              }
            >
              + Kemasan
            </button>
          )}
          {shared && priceEdit && data.branches.length > 1 && (
            <label>
              <input
                type="checkbox"
                checked={!!form.sync}
                onChange={(e) => patch({ sync: e.target.checked })}
              />{" "}
              Salin harga ke semua cabang saat disimpan
            </label>
          )}
          {message}
          <div className="rowflex">
            <button
              type="button"
              onClick={() => {
                edit(null);
                warn("");
              }}
            >
              Kembali
            </button>
            {(editable || priceEdit || can("edit")) && (
              <button className="primary" disabled={busy}>
                Simpan barang
              </button>
            )}
          </div>
        </form>
      </section>
    );

  const bulk = shared && (can("delete") || (can("edit") && can("category")));
  return (
    <section>
      <div className="rowflex">
        {notice && <p role="status">{notice}</p>}
        {shared && can("create") && (
          <button
            className="primary"
            onClick={() =>
              open({
                name: "",
                category: "Umum",
                units: [{ name: "pcs", factor: 1 }],
              })
            }
          >
            <Plus size={16} />
            Tambah barang
          </button>
        )}
        {can("owner") && (
          <button onClick={() => configure(data.fields)}>Atur kolom</button>
        )}
        {can("export") && (
          <button disabled={busy} onClick={() => run(download)}>
            <FileDown size={16} />
            Ekspor Excel
          </button>
        )}
        {shared && (can("create") || can("edit")) && can("import") && (
          <>
            <button disabled={busy} onClick={() => run(template)}>
              <FileDown size={16} />
              Download Template Excel
            </button>
            <button disabled={busy} onClick={() => file.current.click()}>
              <FileUp size={16} />
              Impor Excel
            </button>
            <input
              hidden
              style={{ display: "none" }}
              ref={file}
              type="file"
              accept=".xlsx"
              onChange={(e) => {
                const f = e.target.files[0];
                e.target.value = "";
                if (f) run(() => upload(f));
              }}
            />
          </>
        )}
      </div>
      <div className="rowflex">
        <input
          type="search"
          style={{ flex: "1 1 230px" }}
          aria-label="Cari barang"
          placeholder="Cari nama, alias, kode atau scan USB"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <Scanner onCode={search} />
        <select
          aria-label="Status"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {[
            "Aktif",
            "Favorit",
            "Terakhir dibuka",
            "Stok rendah",
            "Arsip",
            "Sampah",
          ].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label="Kategori"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">Semua kategori</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select
          aria-label="Urutan"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option>Nama</option>
          <option>Stok</option>
        </select>
      </div>
      {message}
      {selected.length > 0 && (
        <div className="rowflex">
          <span>{selected.length} dipilih</span>
          {can("edit") && can("category") && (
            <button
              disabled={busy}
              onClick={() => {
                const category = prompt("Kategori baru");
                if (category) change("bulk", { ids: selected, category });
              }}
            >
              Ubah kategori
            </button>
          )}
          {can("delete") && (
            <>
              {["Sampah", "Arsip"].includes(filter) ? (
                <button onClick={() => status("active")}>Pulihkan</button>
              ) : (
                <button onClick={() => status("archived")}>Arsipkan</button>
              )}
              {filter !== "Sampah" && (
                <button onClick={() => status("deleted")}>Ke sampah</button>
              )}
            </>
          )}
        </div>
      )}
      <style>
        {
          ".catline{display:grid;grid-template-columns:minmax(0,1fr) 22% 20%;align-items:center;border-bottom:1px solid #dae8e3;padding:10px 0;overflow-wrap:anywhere}.catitem{display:flex;align-items:center;min-width:0}.catitem button{text-align:left;min-width:0}.catitem img{object-fit:cover;border-radius:9px}.catline input{width:17px;flex:none}@media(max-width:680px){.catline{grid-template-columns:1fr auto;gap:8px;border:1px solid #dae8e3;padding:12px;border-radius:12px;margin-top:10px}.catitem{grid-column:1/-1}}"
        }
      </style>
      <div className="catline muted">
        <div className="catitem">
          {bulk && (
            <input
              type="checkbox"
              aria-label="Pilih semua"
              checked={!!list.length && selected.length === list.length}
              onChange={(e) =>
                select(e.target.checked ? list.map((p) => p.id) : [])
              }
            />
          )}
          {list.length} barang
        </div>
        <span>{price ? "Harga jual" : ""}</span>Stok
      </div>
      {list.map((p) => (
        <div className="catline" key={p.id}>
          <div className="catitem">
            {bulk && (
              <input
                type="checkbox"
                aria-label={"Pilih " + p.name}
                checked={ids.includes(p.id)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...ids, p.id]
                      : ids.filter((id) => id !== p.id),
                  )
                }
              />
            )}
            <button
              aria-label={"Favorit " + p.name}
              disabled={busy}
              onClick={() => run(() => send("catalog.star", { id: p.id }))}
            >
              <Star
                size={16}
                fill={prefs.stars.includes(p.id) ? "currentColor" : "none"}
              />
            </button>
            {p.photo && <img width={36} height={36} alt="" src={p.photo} />}
            <button disabled={p.deleted || busy} onClick={() => open(p)}>
              <span>
                {p.name}
                <br />
                <span className="muted">
                  {p.code} · {p.category}
                </span>
              </span>
            </button>
          </div>
          <span>
            {price &&
              (p.prices?.[branch]?.[p.unit]?.toLocaleString("id-ID", {
                style: "currency",
                currency: data.currency || "IDR",
                maximumFractionDigits: 2,
              }) ??
                "—")}
          </span>
          <b style={{ color: qty(p) <= min(p) ? "#a34e03" : undefined }}>
            {qty(p)} {p.unit}
          </b>
        </div>
      ))}
      {!list.length && <p>Belum ada barang yang cocok.</p>}
    </section>
  );
}
