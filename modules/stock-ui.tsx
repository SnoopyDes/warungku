"use client";
import { useState } from "react";
import { preview, reasons, units } from "./stock.mjs";

const fmt = (n: number) =>
  n.toLocaleString("id-ID", { maximumFractionDigits: 4 });
export default function Stock(props: any) {
  return <Editor key={props.branch + props.page} {...props} />;
}
function Editor({ data, branch, can, send, page }: any) {
  const products = data.products.filter((p) => !p.deleted && !p.archived);
  const destinations = data.branches.filter((x) => x.id !== branch);
  const costing = can("cost") && can("editCost");
  const calculator = page === "Kalkulator";
  const tabs = [
    ["in", "Stok masuk", "in"],
    ["out", "Stok keluar", "out"],
    ["count", "Opname", "adjust"],
    ["transfer", "Transfer", "transfer"],
  ].filter((t) => can(t[2]));
  function blank(p = products[0], unit = p?.unit) {
    return {
      product: p?.id,
      unit,
      qty: "",
      reason: can("price") ? "sale" : "damaged",
      price: p?.prices?.[branch]?.[unit] ?? "",
      total: "",
      fee: "0",
      method: "average",
      manual: "",
      expiry: "",
      note: "",
      refund: "",
      to: destinations[0]?.id || "",
    };
  }
  const [mode, setMode] = useState(calculator ? "in" : tabs[0]?.[0]);
  const [rows, setRows] = useState<any[]>([blank()]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const name = (id) =>
    data.products.find((p) => p.id === id)?.name || "Barang diarsipkan";
  function reset(next = mode) {
    setMode(next);
    setRows([blank()]);
    setMessage("");
  }
  async function submit(type, payload) {
    if (busy) return;
    setBusy(true);
    try {
      await send("stock." + type, payload);
      if (type !== "receive") reset();
      setMessage(
        type === "in" && !costing
          ? "Draf disimpan. Menunggu persetujuan."
          : "Stok diperbarui.",
      );
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (!can("view") || (calculator && !can("cost")))
    return <section>Akses terbatas.</section>;
  const drafts = data.drafts.filter((d) => d.branch === branch);
  const transfers = data.transfers.filter(
    (t) => !t.receivedAt && (t.branch === branch || t.to === branch),
  );
  return (
    <>
      {calculator && (
        <PriceTool data={data} branch={branch} can={can} send={send} />
      )}
      {!calculator && (
        <div className="rowflex">
          {tabs.map(([id, label]) => (
            <button
              type="button"
              key={id}
              aria-pressed={id === mode}
              onClick={() => reset(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {mode && !!products.length && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!calculator) submit(mode, mode === "out" ? { rows } : rows[0]);
          }}
        >
          {rows.map((r, i) => {
            const p = products.find((p) => p.id === r.product);
            if (!p)
              return (
                <section key={i}>
                  Barang tidak tersedia. Pilih ulang menu stok.
                </section>
              );
            const b = data.balances.find(
              (b) => b.branch === branch && b.product === p.id,
            ) || { qty: 0, cost: 0 };
            const options = units(p);
            const factor =
              r.factor || options.find((u) => u.name === r.unit)?.factor;
            const qty = r.draftId
              ? r.base
              : Math.round(Number(r.qty) * factor * 1e6) / 1e6;
            function update(fields) {
              setRows(
                rows.map((old, j) => (i === j ? { ...old, ...fields } : old)),
              );
              setMessage("");
            }
            function field(key, label, type = "number", disabled = false) {
              return (
                <label>
                  {label}
                  <input
                    type={type}
                    disabled={disabled}
                    value={r[key]}
                    required={type !== "date"}
                    min={type === "number" ? 0 : undefined}
                    step="any"
                    onChange={(e) => update({ [key]: e.target.value })}
                  />
                </label>
              );
            }
            const price = p.prices?.[branch]?.[p.unit];
            let calc;
            if (mode === "in" && (calculator || costing) && qty > 0) {
              try {
                calc = preview(b, qty, r.total, r.fee, r.method, r.manual);
              } catch {}
            }
            return (
              <section key={i}>
                <div className="rowflex">
                  <h3>
                    {calculator
                      ? "Kalkulator modal"
                      : r.draftId
                        ? "Sahkan draf"
                        : tabs.find((t) => t[0] === mode)?.[1]}
                  </h3>
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRows(rows.filter((_, j) => i !== j))}
                    >
                      Hapus baris
                    </button>
                  )}
                </div>
                <div className="grid">
                  <label>
                    Barang
                    <select
                      disabled={!!r.draftId}
                      value={p.id}
                      onChange={(e) =>
                        update(
                          blank(products.find((x) => x.id === e.target.value)),
                        )
                      }
                    >
                      {products.map((x) => (
                        <option value={x.id} key={x.id}>
                          {x.name} · {x.code}
                        </option>
                      ))}
                    </select>
                  </label>
                  {field(
                    "qty",
                    mode === "count" ? "Jumlah fisik" : "Jumlah",
                    "number",
                    !!r.draftId,
                  )}
                  <label>
                    Satuan
                    <select
                      value={r.unit}
                      disabled={!!r.draftId}
                      onChange={(e) =>
                        update({
                          unit: e.target.value,
                          price: p.prices?.[branch]?.[e.target.value] ?? "",
                        })
                      }
                    >
                      {options.map((u) => (
                        <option key={u.name}>{u.name}</option>
                      ))}
                    </select>
                  </label>
                  {mode === "in" && (
                    <>
                      {!calculator &&
                        field(
                          "expiry",
                          "Kedaluwarsa (opsional)",
                          "date",
                          !!r.draftId,
                        )}
                      {(calculator || costing) && (
                        <>
                          {field("total", "Total harga beli")}
                          {field("fee", "Biaya langsung")}
                          {can("owner") && (
                            <label>
                              Modal akhir
                              <select
                                value={r.method}
                                onChange={(e) =>
                                  update({ method: e.target.value })
                                }
                              >
                                <option value="average">
                                  Rata-rata tertimbang
                                </option>
                                <option value="latest">Terbaru</option>
                                <option value="manual">Manual</option>
                              </select>
                            </label>
                          )}
                          {r.method === "manual" &&
                            field("manual", "Modal per " + p.unit)}
                        </>
                      )}
                    </>
                  )}
                  {mode === "transfer" && (
                    <label>
                      Cabang tujuan
                      <select
                        required
                        value={r.to}
                        onChange={(e) => update({ to: e.target.value })}
                      >
                        {destinations.map((x) => (
                          <option value={x.id} key={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {mode === "out" && (
                    <>
                      <label>
                        Alasan
                        <select
                          value={r.reason}
                          onChange={(e) => update({ reason: e.target.value })}
                        >
                          {Object.entries(reasons)
                            .filter(([k]) =>
                              k === "sale"
                                ? can("price")
                                : k === "supplier"
                                  ? can("cost")
                                  : true,
                            )
                            .map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                        </select>
                      </label>
                      {r.reason === "sale" &&
                        field(
                          "price",
                          "Harga aktual per " + r.unit,
                          "number",
                          !can("editPrice"),
                        )}
                      {r.reason === "other" &&
                        field("note", "Alasan khusus", "text")}
                      {r.reason === "supplier" && (
                        <>
                          {field("note", "Referensi penerimaan", "text")}
                          {field("refund", "Nilai retur")}
                        </>
                      )}
                    </>
                  )}
                </div>
                <p className="muted">
                  Saldo {fmt(b.qty)} {p.unit} ·{" "}
                  {mode === "count"
                    ? "Selisih " + fmt(qty - b.qty)
                    : "Jumlah " + fmt(qty)}{" "}
                  {p.unit}
                </p>
                {calc && (
                  <>
                    <strong>
                      Modal masuk {fmt(calc.incoming)} · Modal akhir{" "}
                      {fmt(calc.cost)} per {p.unit}
                    </strong>
                    <p>
                      Nilai stok {fmt(calc.old)} → {fmt(calc.value)} · Saldo
                      akhir {fmt(calc.after)} {p.unit}
                    </p>
                    {can("price") && price != null && (
                      <p>
                        Harga jual tetap {fmt(price)} · Laba per {p.unit}{" "}
                        {fmt(price - b.cost)} → {fmt(price - calc.cost)}{" "}
                        {price > 0 &&
                          "(" + fmt((100 * (price - calc.cost)) / price) + "%)"}
                      </p>
                    )}
                  </>
                )}
                {calculator && !calc && (
                  <p>
                    Isi jumlah dan biaya untuk melihat hasil. Simulasi tidak
                    mengubah stok.
                  </p>
                )}
              </section>
            );
          })}
          <div className="rowflex">
            {mode === "out" && rows.length < 100 && (
              <button type="button" onClick={() => setRows([...rows, blank()])}>
                + Tambah baris
              </button>
            )}
            {!calculator && (
              <button
                disabled={busy || (mode === "transfer" && !destinations.length)}
                className="primary"
              >
                {mode === "in" && !costing
                  ? "Simpan draf"
                  : mode === "transfer"
                    ? "Kirim stok"
                    : "Simpan stok"}
              </button>
            )}
          </div>
        </form>
      )}
      {!products.length && (
        <section>Tambahkan barang di Katalog terlebih dahulu.</section>
      )}
      {message && <p role="status">{message}</p>}
      {!calculator && can("in") && !!drafts.length && (
        <section>
          <h3>Draf tertunda</h3>
          {drafts.map((d) => (
            <div className="rowflex" key={d.id}>
              {name(d.product)} · {fmt(d.qty)}{" "}
              {products.find((x) => x.id === d.product)?.unit} · {d.by}
              {costing && (
                <button
                  onClick={() => {
                    setMode("in");
                    setRows([
                      {
                        ...blank(),
                        ...d,
                        draftId: d.id,
                        base: d.qty,
                        qty: d.qty / d.factor,
                      },
                    ]);
                    setMessage("");
                  }}
                >
                  Lengkapi biaya
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {!calculator && can("transfer") && !!transfers.length && (
        <section>
          <h3>Dalam perjalanan</h3>
          {transfers.map((t) => (
            <div key={t.id} className="rowflex">
              {name(t.product)} · {fmt(t.qty)}{" "}
              {products.find((x) => x.id === t.product)?.unit} ·{" "}
              {data.branches.find((x) => x.id === t.branch)?.name} →{" "}
              {data.branches.find((x) => x.id === t.to)?.name}
              {t.to === branch && (
                <button
                  disabled={busy}
                  onClick={() => submit("receive", { id: t.id })}
                >
                  Terima stok
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {!calculator && can("history") && (
        <section>
          <h3>Riwayat stok</h3>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Barang</th>
                  <th>Aktivitas</th>
                  <th>Jumlah dasar</th>
                  <th>Petugas</th>
                </tr>
              </thead>
              <tbody>
                {data.moves
                  .filter((m) => m.branch === branch)
                  .map((m) => (
                    <tr key={m.id}>
                      <td>{new Date(m.at).toLocaleString("id-ID")}</td>
                      <td>{name(m.product)}</td>
                      <td>
                        {reasons[m.reason || m.kind] ||
                          {
                            in: "Masuk",
                            adjust: "Opname",
                            sent: "Dikirim",
                            received: "Diterima",
                            loss: "Kerugian",
                          }[m.kind] ||
                          m.kind}{" "}
                        {m.note}
                      </td>
                      <td>{fmt(m.qty)}</td>
                      <td>
                        {m.by}
                        {can("owner") &&
                          m.qty < 0 &&
                          [
                            "sale",
                            "loss",
                            "personal",
                            "supplier",
                            "other",
                          ].includes(m.kind) &&
                          !data.moves.some((x) => x.reverse === m.id) && (
                            <button
                              disabled={busy}
                              onClick={() =>
                                confirm(
                                  "Kembalikan stok dan catat pembalik di periode berjalan?",
                                ) && submit("reverse", { id: m.id })
                              }
                            >
                              Balikkan
                            </button>
                          )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
import { suggest } from "./stock.mjs";
function PriceTool({ data, branch, can, send }: any) {
  const products = data.products.filter((p: any) => !p.deleted && !p.archived);
  const [id, select] = useState(""),
    [unit, choose] = useState(""),
    [mode, method] = useState("markup"),
    [value, target] = useState("25"),
    [step, increment] = useState(0),
    [cost, change] = useState("");
  const p = products.find((x: any) => x.id === id);
  const b = data.balances.find(
    (x: any) => x.product === id && x.branch === branch,
  );
  const u = p?.units.find((x: any) => x.name === unit);
  const amount = cost !== "" ? Number(cost) : (b?.cost || 0) * (u?.factor || 1);
  const result =
    value !== "" &&
    Number(value) >= 0 &&
    amount >= 0 &&
    amount < 1e8 &&
    Number(value) < 1e6
      ? suggest(amount, mode, +value, step)
      : null;
  const ratio = (n: number | null) => (n === null ? "—" : fmt(n) + "%");
  const current = p?.prices[branch] || {};
  const complete = p?.units.every(
    (x: any) => x.name === unit || current[x.name] != null,
  );
  return (
    <section>
      <h2>Kalkulator harga jual</h2>
      <div className="grid">
        <label>
          Barang
          <select
            value={id}
            onChange={(e) => {
              select(e.target.value);
              choose(
                products.find((x: any) => x.id === e.target.value)?.unit || "",
              );
              change("");
            }}
          >
            <option value="">Hitung tanpa barang</option>
            {products.map((x: any) => (
              <option value={x.id} key={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        {p && (
          <label>
            Satuan
            <select
              value={unit}
              onChange={(e) => {
                choose(e.target.value);
                change("");
              }}
            >
              {p.units.map((x: any) => (
                <option key={x.name}>{x.name}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Modal per {unit || "satuan"}
          <input
            type="number"
            min="0"
            value={cost}
            placeholder={fmt(amount)}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <label>
          Metode
          <select
            value={mode}
            onChange={(e) => {
              method(e.target.value);
              target("");
            }}
          >
            <option value="markup">Markup (%)</option>
            <option value="nominal">Target laba nominal</option>
            <option value="manual">Harga jual manual</option>
          </select>
        </label>
        <label>
          {mode === "markup"
            ? "Markup (%)"
            : mode === "manual"
              ? "Harga jual"
              : "Laba per satuan"}
          <input
            type="number"
            min="0"
            value={value}
            onChange={(e) => target(e.target.value)}
          />
        </label>
        <label>
          Pembulatan ke atas
          <select value={step} onChange={(e) => increment(+e.target.value)}>
            {[0, 100, 500, 1000].map((x) => (
              <option value={x} key={x}>
                {x ? fmt(x) : "Tanpa pembulatan"}
              </option>
            ))}
          </select>
        </label>
      </div>
      {result ? (
        <>
          <h3>
            Harga jual {data.currency} {fmt(result.price)}
          </h3>
          <p>
            Laba per satuan {fmt(result.profit)} · Margin {ratio(result.margin)}{" "}
            · Markup {ratio(result.markup)}
          </p>
          {result.profit < 0 && <p role="alert">Harga jual di bawah modal.</p>}
          {p &&
            can("editPrice") &&
            (complete ? (
              <button
                className="primary"
                onClick={() => {
                  if (
                    confirm(
                      "Ubah harga " +
                        p.name +
                        " per " +
                        unit +
                        " menjadi " +
                        fmt(result.price) +
                        "? Modal tidak berubah.",
                    )
                  )
                    send("catalog.save", {
                      id,
                      prices: { ...current, [unit]: result.price },
                    }).catch(() => {});
                }}
              >
                Terapkan harga
              </button>
            ) : (
              <p>Lengkapi harga satuan lain di katalog terlebih dahulu.</p>
            ))}
        </>
      ) : (
        <p>Isi angka yang valid.</p>
      )}
    </section>
  );
}
