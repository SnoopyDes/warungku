"use client";
import { useState } from "react";
import {
  day,
  occurrences,
  report,
  notifications,
  kinds,
  repeats,
} from "./finance.mjs";

async function readReceipt(file: File) {
  if (!file?.size) return null;
  if (file.size > 204800) throw Error("Ukuran nota melebihi 200 KB");
  const reader = new FileReader();
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Gagal membaca nota"));
    reader.readAsDataURL(file);
  });
}
function BillForm({ bill, save, today, busy, categories }: any) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        save(
          async () => {
            const details = {
              paid: f.has("paid"),
              amount: f.get("amount") ? Number(f.get("amount")) : null,
              receipt: await readReceipt(f.get("receipt") as File),
            };
            if (bill)
              return [
                "finance.update",
                { id: bill.id, date: bill.date, ...details },
              ];
            return [
              "finance.add",
              {
                ...Object.fromEntries(f),
                ...details,
                variable: f.has("variable"),
                excluded: f.has("excluded"),
              },
            ];
          },
          () => {
            form.reset();
            form.closest("details")?.removeAttribute("open");
          },
        );
      }}
    >
      <div className="grid">
        {!bill && (
          <>
            <label>
              Kategori
              <input
                required
                name="category"
                list="categories"
                placeholder="Misalnya listrik"
                maxLength={80}
              />
              <datalist id="categories">
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </datalist>
            </label>
            <label>
              Tanggal tagihan
              <input
                required
                type="date"
                name="date"
                min="2000-01-01"
                max={today}
                defaultValue={today}
              />
            </label>
            <label>
              Jatuh tempo
              <input required type="date" name="due" defaultValue={today} />
            </label>
            <label>
              Pengulangan
              <select name="repeat">
                {repeats.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label>
              Keterangan
              <input name="note" maxLength={500} />
            </label>
          </>
        )}
        <label>
          Nominal
          <input
            name="amount"
            type="number"
            min="1"
            max="1000000000000"
            defaultValue={bill?.amount ?? ""}
          />
        </label>
        <label>
          Nota (maks. 200 KB)
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            name="receipt"
          />
        </label>
      </div>
      {!bill && (
        <>
          <label>
            <input type="checkbox" name="variable" /> Nominal berubah tiap
            periode, boleh dikosongkan
          </label>
          <label>
            <input type="checkbox" name="excluded" /> Pembelian stok atau ongkir
            sudah masuk modal, kecualikan dari beban
          </label>
        </>
      )}
      <label>
        <input type="checkbox" name="paid" defaultChecked={bill?.paid} /> Sudah
        lunas
      </label>
      <button className="primary" disabled={busy}>
        Simpan pengeluaran
      </button>
    </form>
  );
}
export default function Finance({ data, branch, can, send, page }: any) {
  const now = new Date().toISOString();
  const today = day(now);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(25);
  async function save(build, done = () => {}) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const [type, payload] = await build();
      await send(type, payload);
      done();
      setMessage("Tersimpan");
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  const status = <p role="status">{message}</p>;
  const money = (v: number) =>
    v.toLocaleString("id-ID", {
      style: "currency",
      currency: data.currency || "IDR",
      maximumFractionDigits: 2,
    });
  if (page === "Pengeluaran" && can("expenses")) {
    const expenses = data.expenses.filter((b) => b.branch === branch);
    const rows = occurrences(expenses, today).sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    const latest = new Map();
    for (const b of rows) if (!latest.has(b.id)) latest.set(b.id, b);
    const matches = rows.filter((b) =>
      [b.category, b.note, b.date, b.paid ? "lunas" : "tertunda"]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
    return (
      <section>
        <details>
          <summary>Tambah pengeluaran</summary>
          <BillForm
            key={branch}
            busy={busy}
            today={today}
            save={save}
            categories={[...new Set(expenses.map((b) => b.category))]}
          />
        </details>
        {status}
        <input
          aria-label="Cari pengeluaran"
          type="search"
          placeholder="Cari kategori, tanggal, lunas atau tertunda"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!matches.length && <p>Belum ada pengeluaran yang cocok.</p>}
        {matches.slice(0, limit).map((b) => (
          <details key={b.id + b.date}>
            <summary>
              {b.category} ·{" "}
              {b.amount == null ? "Isi nominal" : money(b.amount)} ·{" "}
              {b.paid ? "Lunas" : "Tertunda"} · {b.date}
            </summary>
            <p>
              {b.note} · Jatuh tempo {b.due} · {b.repeat}
              {b.excluded ? " · Dikecualikan dari beban" : ""}
            </p>
            {b.receipt && (
              <a download="nota" href={b.receipt}>
                <img
                  alt="Unduh nota"
                  style={{ maxWidth: "100%", maxHeight: 180 }}
                  src={b.receipt}
                />
              </a>
            )}
            <BillForm
              key={String(b.paid) + b.amount}
              bill={b}
              save={save}
              busy={busy}
            />
            {b.repeat !== "Sekali" && !b.stop && latest.get(b.id) === b && (
              <button
                disabled={busy}
                onClick={() =>
                  save(() => [
                    "finance.update",
                    { id: b.id, date: b.date, stop: true },
                  ])
                }
              >
                Hentikan pengulangan berikutnya
              </button>
            )}
          </details>
        ))}
        {matches.length > limit && (
          <button onClick={() => setLimit(limit + 25)}>Lihat lainnya</button>
        )}
      </section>
    );
  }
  if (page === "Laporan" && can("reports")) {
    const valid = from && to && from <= to && to <= today;
    const r = valid && report(data, branch, from, to);
    const products = new Map(
      data.products.filter((p) => !p.deleted).map((p) => [p.id, p] as const),
    );
    let potential = 0,
      value = 0,
      unpriced = 0;
    for (const b of data.balances) {
      if (branch !== "all" && branch !== b.branch) continue;
      const p: any = products.get(b.product);
      if (!p || !b.qty) continue;
      value += b.qty * b.cost;
      const price = p.prices?.[b.branch]?.[p.unit];
      if (price == null) unpriced++;
      else potential += price * b.qty;
    }
    const labels = {
      revenue: "Omzet",
      cogs: "Modal terjual",
      gross: "Laba kotor",
      loss: "Kerugian barang",
      expenses: "Beban operasional",
      net: "Laba bersih tercatat",
      personal: "Pengambilan pribadi",
      returns: "Retur supplier",
      adjustments: "Koreksi stok",
      revaluation: "Penilaian ulang",
      refunds: "Pengembalian dana supplier",
      other: "Keluar lainnya",
    };
    return (
      <section>
        <h2>
          {data.name} ·{" "}
          {data.branches.find((b) => b.id === branch)?.name || "Semua cabang"}
        </h2>
        <div className="rowflex">
          {["Hari ini", "7 hari terakhir", "Bulan ini"].map((label, i) => (
            <button
              key={label}
              onClick={() => {
                setFrom(
                  [
                    today,
                    new Date(Date.parse(today) - 6 * 86400000)
                      .toISOString()
                      .slice(0, 10),
                    today.slice(0, 8) + "01",
                  ][i],
                );
                setTo(today);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid">
          <label>
            Dari
            <input
              type="date"
              value={from}
              max={today}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            Sampai
            <input
              type="date"
              max={today}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
        {!valid ? (
          <p>Periksa rentang tanggal.</p>
        ) : (
          <>
            {r.pending > 0 && (
              <p role="alert">
                Laporan sementara · {r.pending} tagihan belum memiliki nominal.
              </p>
            )}
            <table>
              <tbody>
                {Object.entries(labels).map(([key, label]) => (
                  <tr
                    key={key}
                    style={{
                      fontWeight: ["net", "gross"].includes(key) ? 700 : 400,
                    }}
                  >
                    <td>{label}</td>
                    <td style={{ textAlign: "right" }}>{money(r[key])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">
              Beban mengikuti tanggal tagihan. Baris di bawah laba bersih
              dicatat terpisah.
            </p>
            {branch === "all" &&
              data.branches.map((b) => {
                const s = report(data, b.id, from, to);
                return (
                  <p key={b.id}>
                    {b.name} · Omzet {money(s.revenue)} · Bersih {money(s.net)}{" "}
                    {s.pending ? "(sementara)" : ""}
                  </p>
                );
              })}
            {can("view") && (
              <p>
                Stok saat ini · Modal {money(value)} · Potensi omzet{" "}
                {money(potential)} {unpriced > 0 && " (harga belum lengkap)"}
              </p>
            )}
            <button onClick={() => window.print()}>Cetak laporan</button>
          </>
        )}
      </section>
    );
  }
  if (page !== "Notifikasi") return null;
  const uid = data.uid;
  const prefs = data.prefs[uid] || {};
  const items = notifications(data, { branch, can, uid, now });
  const unread = items.filter((m) => !prefs.read?.includes(m.id));
  return (
    <section>
      <details>
        <summary>Atur notifikasi</summary>
        <form
          key={uid}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save(() => [
              "finance.prefs",
              {
                time: f.get("time"),
                push: f.has("push"),
                disabled: kinds.filter((k) => !f.has(k)),
              },
            ]);
          }}
        >
          <div className="grid">
            {kinds.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  name={k}
                  defaultChecked={!prefs.disabled?.includes(k)}
                />{" "}
                {k}
              </label>
            ))}
          </div>
          <label>
            <input type="checkbox" name="push" defaultChecked={prefs.push} />{" "}
            Kirim ke perangkat yang sudah diizinkan
          </label>
          <label>
            Mulai pengiriman (WIB)
            <input
              type="time"
              name="time"
              required
              defaultValue={prefs.time || "08:00"}
            />
          </label>
          <button disabled={busy} className="primary">
            Simpan pengaturan
          </button>
        </form>
      </details>
      {status}
      {unread.length > 0 && (
        <button
          disabled={busy}
          onClick={() => save(() => ["finance.read", {}])}
        >
          Tandai semua dibaca ({unread.length})
        </button>
      )}
      {!items.length && <p>Belum ada notifikasi.</p>}
      {items.map((m) => (
        <div key={m.id}>
          <h3>
            {prefs.read?.includes(m.id) ? "" : "• "}
            {m.title}
          </h3>
          <p className="muted">
            {m.kind} · {m.body}
          </p>
        </div>
      ))}
    </section>
  );
}
