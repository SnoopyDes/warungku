"use client";
import { useState, useEffect, useRef } from "react";
import {
  Store,
  LayoutDashboard,
  Boxes,
  ArrowLeftRight,
  Calculator,
  Wallet,
  ChartColumn,
  Bell,
  History,
  Users,
  Settings2,
  DatabaseBackup,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import { sample, simulate } from "../modules/sample.mjs";
import Catalog from "../modules/catalog-ui";
import Stock from "../modules/stock-ui";
import Finance from "../modules/finance-ui";
import { Admin, Gate, Log, Settings } from "../modules/manage";
import { matches } from "../modules/catalog.mjs";
import { notifications } from "../modules/finance.mjs";
const nav: any[] = [
  ["Dashboard", LayoutDashboard],
  ["Katalog", Boxes],
  ["Stok", ArrowLeftRight],
  ["Kalkulator", Calculator, "cost"],
  ["Pengeluaran", Wallet, "expenses"],
  ["Laporan", ChartColumn, "reports"],
  ["Notifikasi", Bell],
  ["Riwayat", History, "history"],
  ["Karyawan", Users, "owner"],
  ["Pengaturan", Settings2, "owner"],
  ["Backup", DatabaseBackup, "owner"],
];
async function request(body?: any) {
  const r = await fetch(
    "/api" + location.search,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-warung": "1" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error || "Server tidak tersedia");
  return v;
}
export default function Page() {
  const [state, set] = useState<any>({}),
    [page, go] = useState("Dashboard"),
    [selected, pick] = useState(""),
    [demo, tryDemo] = useState(false),
    [menu, expand] = useState(false),
    [msg, say] = useState("");
  const busy = useRef(false),
    epoch = useRef(0);
  const d = state.data,
    u = state.user,
    branch =
      selected === "all" && ["Dashboard", "Laporan"].includes(page)
        ? "all"
        : d?.branches.find((x: any) => x.id === selected)?.id ||
          d?.branches[0]?.id;
  const can = (k: string) =>
    !k ||
    (!d?.disabled?.includes(k) &&
      (u?.role === "owner" || u?.perms?.includes(k)));
  const options = nav.filter((x) => can(x[2]) && (!demo || x[2] !== "owner"));
  function visit(t: string) {
    go(t);
    expand(false);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (demo) return;
    let active = true;
    async function sync() {
      if (busy.current) return;
      const mark = ++epoch.current;
      try {
        const v = await request();
        if (!active || mark !== epoch.current) return;
        set((old: any) =>
          old.data &&
          v.data &&
          old.data.version === v.data.version &&
          old.user?.id === v.user?.id &&
          old.user?.otpMode === v.user?.otpMode &&
          old.user?.otpEnabled === v.user?.otpEnabled &&
          old.announcement === v.announcement
            ? old
            : v,
        );
      } catch (e: any) {
        if (active && mark === epoch.current) {
          if (!e.message.includes("fetch")) set({});
          say(e.message);
        }
      }
    }
    sync();
    const interval = setInterval(sync, 15000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [demo]);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => say(""), 5500);
    return () => clearTimeout(t);
  }, [msg]);
  useEffect(() => {
    document.title = d?.brand || state.identity?.brand || "WarungKu";
    const el = document.createElement("link");
    el.rel = "icon";
    if (d?.icon || state.identity?.icon) {
      el.href = d?.icon || state.identity.icon;
      document.head.append(el);
    }
    return () => el.remove();
  }, [d?.brand, d?.icon, state.identity]);
  async function send(type: string, payload: any = {}) {
    if (busy.current) throw Error("Masih menyimpan");
    busy.current = true;
    epoch.current++;
    try {
      if (demo && type === "logout") {
        set({});
        tryDemo(false);
        visit("Dashboard");
        return;
      }
      const v = demo
        ? {
            ...state,
            data: simulate(structuredClone(d), type, payload, branch),
          }
        : await request({ type, payload, branch, version: d?.version });
      set(v);
      if (!v.user || type === "login") {
        visit("Dashboard");
        pick("");
      }
      if (v.code) prompt("Salin kode undangan", v.code);
      else if (type === "register")
        say("Pendaftaran diterima. Tunggu persetujuan bila diperlukan.");
      else if (!["login", "logout", "catalog.recent"].includes(type))
        say(demo ? "Simulasi diperbarui" : "Perubahan tersimpan");
    } catch (e: any) {
      say(e.message);
      if (e.message.includes("berubah")) set(await request());
      throw e;
    } finally {
      busy.current = false;
    }
  }
  useEffect(() => {
    if (
      !d ||
      !state.local ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    )
      return;
    function remind() {
      const notices = d.branches.flatMap((b: any) =>
        notifications(
          d,
          { branch: b.id, uid: u.id, can, now: new Date().toISOString() },
          true,
        ),
      );
      const key = "wk-notices-" + u.id;
      const seen = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
      const fresh = notices.filter((x: any) => !seen.has(x.id));
      if (!fresh.length) return;
      try {
        new Notification(d.brand, {
          body: "Ada " + fresh.length + " pemberitahuan baru di warung.",
          tag: key,
        });
        localStorage.setItem(
          key,
          JSON.stringify(
            [...fresh.map((x: any) => x.id), ...seen].slice(0, 500),
          ),
        );
      } catch {}
    }
    remind();
    const timer = setInterval(remind, 60000);
    return () => clearInterval(timer);
  }, [d, state.local, u?.id]);
  const alertBar = msg && (
    <div role="status" className="toast" onClick={() => say("")}>
      {msg}
    </div>
  );
  if (!u)
    return (
      <main className="workspace welcome">
        {alertBar}
        {state.mode || state.offline ? (
          <Gate
            state={state}
            send={send}
            demo={() => {
              epoch.current++;
              tryDemo(true);
              set(sample());
              visit("Dashboard");
              pick("");
            }}
          />
        ) : (
          <section>
            {msg || "Memuat WarungKu…"}
            <button onClick={() => location.reload()}>Muat ulang</button>
          </section>
        )}
      </main>
    );
  const props = { data: d, can, branch, page, send };
  const count = d
    ? notifications(d, {
        branch,
        can,
        uid: u.id,
        now: new Date().toISOString(),
      }).filter((x) => !d.prefs[u.id]?.read?.includes(x.id)).length
    : 0;
  const logout = (
    <button onClick={() => send("logout")}>
      <LogOut size={18} /> Keluar
    </button>
  );
  async function push() {
    try {
      if (state.local) {
        const result = await Notification.requestPermission();
        say(
          result === "granted"
            ? "Izin aktif selama aplikasi terbuka. Aktifkan pengiriman di preferensi."
            : "Izin tidak diberikan",
        );
        return;
      }
      const r = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await r.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: state.vapid,
      });
      await send("subscribe", sub.toJSON());
    } catch {
      say("Push tidak tersedia atau izin ditolak");
    }
  }
  return (
    <div
      className="workspace"
      style={{ "--accent": d?.color || "#00795b" } as any}
    >
      {alertBar}
      <div className="bar">
        <div className="brand">
          {d?.logo ? <img width="36" alt="" src={d.logo} /> : <Store />}
          {d?.brand || "WarungKu"}
        </div>
        <span>
          {state.local ? "Lokal · " : ""}
          {u.name}
        </span>
        {!state.local && u.otpMode === "optional" && (
          <details key={String(u.otpEnabled)}>
            <summary>OTP {u.otpEnabled ? "aktif" : "nonaktif"}</summary>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const otp = new FormData(e.currentTarget).get("otp");
                try {
                  await send("otpPreference", { enabled: !u.otpEnabled, otp });
                } catch {}
              }}
            >
              <p>
                Kirim kode ke email akun ini, lalu masukkan kodenya untuk{" "}
                {u.otpEnabled ? "menonaktifkan" : "mengaktifkan"} OTP setiap
                login.
              </p>
              <label>
                Kode email
                <input
                  name="otp"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  required
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  send("otpPreference", { enabled: !u.otpEnabled }).catch(
                    () => {},
                  )
                }
              >
                Kirim kode
              </button>
              <button className="primary">
                {u.otpEnabled ? "Nonaktifkan OTP" : "Aktifkan OTP"}
              </button>
            </form>
          </details>
        )}
        {logout}
      </div>
      <div className={d ? "desk" : ""}>
        {d && (
          <div className={"rail " + (menu ? "open" : "")}>
            {options.map(([name, Icon], i) => (
              <button
                key={name}
                className={
                  (page === name ? "active " : "") + (i > 2 ? "secondary" : "")
                }
                onClick={() => visit(name)}
              >
                <Icon size={19} />
                {name}
                {name === "Notifikasi" && count ? " (" + count + ")" : ""}
              </button>
            ))}
            <button className="more" onClick={() => expand(!menu)}>
              {menu ? <X /> : <Menu />} Menu
            </button>
          </div>
        )}
        <main className="panel">
          {state.announcement && <section>{state.announcement}</section>}
          {!d ? (
            <Admin state={state} send={send} />
          ) : (
            <>
              <div className="rowflex heading">
                <b>{d.name}</b>
                <select
                  aria-label="Cabang"
                  value={branch}
                  onChange={(e) => pick(e.target.value)}
                >
                  {["Dashboard", "Laporan"].includes(page) && (
                    <option value="all">Semua cabang</option>
                  )}
                  {d.branches.map((b: any) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button
                  aria-label="Notifikasi"
                  onClick={() => visit("Notifikasi")}
                >
                  <Bell size={18} />
                  {count}
                </button>
              </div>
              <div key={page + branch + u.id}>
                {page === "Dashboard" ? (
                  <Home {...props} visit={visit} />
                ) : page === "Katalog" ? (
                  <Catalog {...props} />
                ) : ["Stok", "Kalkulator"].includes(page) ? (
                  <Stock {...props} />
                ) : ["Pengeluaran", "Laporan", "Notifikasi"].includes(page) ? (
                  <>
                    {page === "Notifikasi" && (state.vapid || state.local) && (
                      <button onClick={push}>
                        {state.local
                          ? "Izinkan notifikasi saat aplikasi terbuka"
                          : "Hubungkan push perangkat"}
                      </button>
                    )}
                    <Finance {...props} />
                  </>
                ) : page === "Riwayat" ? (
                  <Log
                    rows={d.audit.filter(
                      (x: any) => !x.branch || x.branch === branch,
                    )}
                  />
                ) : can("owner") ? (
                  <Settings {...props} />
                ) : null}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
function Home({ data: d, branch, visit, can }: any) {
  const [q, search] = useState(""),
    [filter, pick] = useState(0);
  const items = d.products.filter((p: any) => !p.deleted && !p.archived);
  const rows = d.branches
    .filter((b: any) => branch === "all" || branch === b.id)
    .flatMap((b: any) =>
      items.map((p: any) => {
        const qty =
          d.balances.find((x: any) => x.product === p.id && x.branch === b.id)
            ?.qty || 0;
        return {
          p,
          b,
          qty,
          status: qty === 0 ? 2 : qty <= (p.mins?.[b.id] ?? p.min) ? 1 : 0,
        };
      }),
    );
  return (
    <>
      <h1>Dashboard</h1>
      <p>Ringkasan persediaan {branch === "all" ? "per cabang" : "hari ini"}</p>
      <div className="stats">
        {["Semua stok", "Stok menipis", "Stok habis"].map((s, i) => (
          <button key={s} aria-pressed={filter === i} onClick={() => pick(i)}>
            <span>
              {s}
              <b>{rows.filter((x: any) => !i || x.status === i).length}</b>
            </span>
          </button>
        ))}
      </div>
      <section>
        <div className="rowflex">
          <h2>Daftar barang</h2>
          <button onClick={() => visit("Katalog")}>Buka katalog →</button>
        </div>
        <input
          type="search"
          value={q}
          placeholder="Cari barang..."
          onChange={(e) => search(e.target.value)}
        />
        {!rows.length && (
          <p>Belum ada barang. Buka katalog untuk menambah barang pertama.</p>
        )}
        {rows
          .filter(
            (x: any) => (!filter || filter === x.status) && matches(x.p, q),
          )
          .slice(0, 50)
          .map(({ p, b, qty, status }: any) => (
            <div className="rowflex item" key={p.id + b.id}>
              <b>
                {p.name}
                <em>
                  {b.name} · {p.category}
                </em>
              </b>
              {can("price") && p.prices[b.id]?.[p.unit] != null && (
                <span>
                  {d.currency} {p.prices[b.id][p.unit].toLocaleString("id-ID")}
                </span>
              )}
              <mark className={"s" + status}>
                {qty} {p.unit}
              </mark>
            </div>
          ))}
      </section>
    </>
  );
}
