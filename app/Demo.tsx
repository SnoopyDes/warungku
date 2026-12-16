"use client";
import { useState } from "react";
import {
  Store,
  LayoutDashboard,
  Package,
  ArrowLeftRight,
  LogOut,
  Search,
  TriangleAlert,
  PackageX,
  ChevronRight,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  Boxes,
} from "lucide-react";
const goods = [
  ["Indomie Goreng", "Makanan", 3500, 48, "🍜"],
  ["Aqua 600 ml", "Minuman", 4000, 4, "💧"],
  ["Gula Pasir 1 kg", "Sembako", 18000, 0, "🍚"],
  ["Kopi Kapal Api", "Minuman", 2000, 8, "☕"],
  ["Minyak Goreng 1 L", "Sembako", 19500, 17, "🫗"],
  ["Susu UHT 250 ml", "Minuman", 6500, 24, "🥛"],
  ["Telur Ayam", "Sembako", 2200, 32, "🥚"],
  ["Teh Celup", "Minuman", 7500, 5, "🍵"],
] as const;
const moves = [
  [0, 40, "14.32"],
  [1, -10, "13.15"],
  [2, -3, "12.40"],
  [4, 12, "10.22"],
  [5, 24, "09.10"],
] as const;
const tabs = ["Dashboard", "Inventaris", "Aktivitas"];
const filters = ["Semua", "Stok menipis", "Stok habis"];
const status = (n: number) => (n === 0 ? 2 : n <= 10 ? 1 : 0);
function Brand() {
  return (
    <div className="brand">
      <i>
        <Store />
      </i>
      WarungKu
    </div>
  );
}
export default function Page() {
  const [inside, enter] = useState(false);
  return inside ? (
    <Dashboard exit={() => enter(false)} />
  ) : (
    <main className="login">
      <section>
        <Brand />
        <small>PRATINJAU • TAHAP 1</small>
        <h1>Selamat datang</h1>
        <p>Coba kelola inventaris Warung Berkah dengan data contoh.</p>
        <label>
          Akun demo
          <input readOnly value="Andi · Pemilik" />
        </label>
        <button onClick={() => enter(true)}>
          Masuk demo <ArrowRight size={18} />
        </button>
        <p>Tanpa kata sandi. Data hanya untuk simulasi.</p>
      </section>
    </main>
  );
}
function Dashboard({ exit }: { exit: () => void }) {
  const [tab, show] = useState(0),
    [filter, setFilter] = useState(0),
    [q, search] = useState("");
  function go(t: number, f = 0) {
    show(t);
    setFilter(f);
    search("");
    window.scrollTo(0, 0);
  }
  const list = goods.filter(
    ([name, , , n]) =>
      (!filter || filter === status(n)) &&
      name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <div className="shell">
      <aside>
        <Brand />
        <nav>
          {[LayoutDashboard, Package, ArrowLeftRight, LogOut].map((Icon, i) => (
            <button
              key={i}
              className={tab === i ? "active" : ""}
              onClick={() => (i === 3 ? exit() : go(i))}
            >
              <Icon size={20} />
              {tabs[i] || "Keluar"}
            </button>
          ))}
        </nav>
      </aside>
      <main className="content">
        <header>
          <Brand />
          <b className="shop">Warung Berkah · Cabang Utama</b>
          <small>Data contoh</small>
          <strong>AN</strong>
        </header>
        <div className="wrap">
          <h1>{tabs[tab]}</h1>
          <p>
            {
              [
                "Ringkasan stok Warung Berkah hari ini.",
                "Harga jual dan stok per satuan.",
                "Riwayat barang masuk dan keluar.",
              ][tab]
            }
          </p>
          {tab === 0 && (
            <div className="stats">
              {[Boxes, TriangleAlert, PackageX].map((Icon, i) => (
                <button key={i} onClick={() => go(1, i)}>
                  <i className={"s" + i}>
                    <Icon />
                  </i>
                  <span>
                    {i ? filters[i] : "Total barang"}
                    <b>
                      {goods.filter((g) => !i || status(g[3]) === i).length}
                    </b>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          )}
          <div className={tab === 0 ? "columns" : ""}>
            {tab !== 2 && (
              <section>
                <div className="title">
                  <h2>Daftar barang</h2>
                  {!tab && (
                    <button onClick={() => go(1)}>
                      Lihat semua <ArrowRight size={15} />
                    </button>
                  )}
                </div>
                <label className="search">
                  <Search size={18} />
                  <input
                    type="search"
                    placeholder="Cari barang..."
                    aria-label="Cari barang"
                    value={q}
                    onChange={(e) => search(e.target.value)}
                  />
                </label>
                {tab === 1 && (
                  <div className="filters">
                    {filters.map((f, i) => (
                      <button
                        key={f}
                        aria-pressed={filter === i}
                        onClick={() => setFilter(i)}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
                <div className="row head">
                  <span>Barang</span>
                  <span>Harga jual</span>
                  <span>Stok</span>
                </div>
                {list
                  .slice(0, !tab && !q ? 5 : undefined)
                  .map(([name, cat, price, n, emoji]) => (
                    <article key={name} className="row">
                      <div>
                        <i>{emoji}</i>
                        <b>
                          {name}
                          <em>{cat}</em>
                        </b>
                      </div>
                      <span>Rp{price.toLocaleString("id-ID")}</span>
                      <mark className={"s" + status(n)}>
                        {n ? n + " pcs" : "Habis"}
                      </mark>
                    </article>
                  ))}
                {!list.length && <p role="status">Barang tidak ditemukan</p>}
              </section>
            )}
            {tab !== 1 && (
              <section>
                <div className="title">
                  <h2>Aktivitas stok</h2>
                </div>
                {moves.map(([id, n, time]) => (
                  <div className="move" key={id}>
                    <i className={n > 0 ? "s0" : "s1"}>
                      {n > 0 ? <ArrowDownLeft /> : <ArrowUpRight />}
                    </i>
                    <b>
                      {goods[id][0]}
                      <em>
                        {n > 0 ? "Masuk" : "Keluar"} · {time} WIB
                      </em>
                    </b>
                    <b>
                      {n > 0 ? "+" : ""}
                      {n}
                    </b>
                  </div>
                ))}
                {!tab && (
                  <button className="all" onClick={() => go(2)}>
                    Lihat aktivitas <ChevronRight size={16} />
                  </button>
                )}
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
