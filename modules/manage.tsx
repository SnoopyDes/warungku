import { permissions, modes } from "./options.mjs";
import { useState } from "react";
function Form({
  type,
  send,
  children,
  title,
  extra = {},
  submit = "Simpan",
}: any) {
  return (
    <section>
      <h2>{title}</h2>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            f = new FormData(form),
            p: any = { ...extra };
          for (const [key, v] of f) {
            if (v instanceof File) {
              if (!v.size) continue;
              if (v.size > 148000) return alert("Gambar maksimal 145 KB");
              const reader = new FileReader();
              p[key] = await new Promise((r) => {
                reader.onload = () => r(reader.result);
                reader.readAsDataURL(v);
              });
            } else p[key] = v;
          }
          if (
            type === "otpPolicy" &&
            p.admin !== "always" &&
            !confirm(
              "OTP Super Admin tidak lagi wajib setiap login. Simpan pilihan ini?",
            )
          )
            return;
          if (type === "staff")
            for (const k of ["perms", "branches"]) p[k] = f.getAll(k);
          if (
            type === "restore" &&
            !confirm("Pulihkan data dari versi yang dipilih?")
          )
            return;
          try {
            await send(type, p);
            if (
              ["owner", "branch", "login", "register", "setup"].includes(type)
            )
              form.reset();
          } catch {}
        }}
      >
        {children}
        <button className="primary">{submit}</button>
      </form>
    </section>
  );
}
function input(
  name: string,
  title: string,
  value: any = "",
  type = "text",
  required = true,
) {
  return (
    <label key={name}>
      {title}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={value}
        minLength={type === "password" ? 12 : undefined}
        autoComplete={type === "password" ? "new-password" : "off"}
      />
    </label>
  );
}
function identity(login = false, shop = true) {
  return (
    <>
      {!login && input("name", "Nama lengkap")}
      {!login && shop && input("shopName", "Nama warung")}
      {input("email", "Email", "", "email")}
      {input("password", "Kata sandi · minimal 12 karakter", "", "password")}
    </>
  );
}
export function Gate({ state, send, demo }: any) {
  const [reg, toggle] = useState(false);
  const { setup, mode } = state;
  const type = setup ? "setup" : reg ? "register" : "login";
  return (
    <div className="gate">
      <div className="brand">
        {state.identity?.logo && (
          <img width="38" alt="" src={state.identity.logo} />
        )}
        {state.identity?.brand || "WarungKu"}
      </div>
      {state.offline ? (
        <section>Database belum terhubung. Mode demo tersedia.</section>
      ) : (
        <>
          <Form
            key={type}
            send={send}
            title={
              setup
                ? "Siapkan Super Admin"
                : reg
                  ? "Daftar sebagai pemilik"
                  : "Masuk ke warung"
            }
            type={type}
            submit={setup ? "Buat admin" : reg ? "Daftar" : "Masuk"}
          >
            {setup && state.local && (
              <p>
                Salin kunci dari file .local/penyiapan.txt di folder WarungKu.
              </p>
            )}
            {setup && input("secret", "Kunci penyiapan server", "", "password")}
            {identity(type === "login", !setup)}
            {type === "login" &&
              !state.local &&
              input("otp", "Kode email jika diminta", "", "text", false)}
            {reg && mode === "Invite Only" && input("code", "Kode undangan")}
          </Form>
          {!setup && mode !== "Private" && (
            <button onClick={() => toggle(!reg)}>
              {reg ? "Kembali ke login" : "Daftar warung"}
            </button>
          )}
        </>
      )}
      <button onClick={demo}>Coba demo tanpa akun</button>
    </div>
  );
}
export function Admin({ state, send }: any) {
  return (
    <>
      <h1>Platform</h1>
      {!state.local && state.otpPolicy && (
        <Form
          type="otpPolicy"
          title="Kebijakan OTP"
          send={send}
          submit="Simpan kebijakan OTP"
        >
          <p>
            Berlaku mulai login berikutnya. Pada mode opsional, setiap pengguna
            bisa mengaktifkan OTP di dashboard masing-masing.
          </p>
          <div className="grid">
            {Object.entries({
              admin: "Super Admin",
              owner: "Pemilik warung",
              staff: "Karyawan",
            }).map(([role, title]) => (
              <label key={role}>
                {title}
                <select name={role} defaultValue={state.otpPolicy[role]}>
                  <option value="always">Wajib setiap login</option>
                  <option value="first">Hanya verifikasi pertama</option>
                  <option value="optional">Opsional</option>
                  <option value="off">Nonaktif</option>
                </select>
              </label>
            ))}
          </div>
        </Form>
      )}
      <div className="grid">
        <Form title="Pendaftaran dan batas" send={send} type="platform">
          <label>
            Mode
            <select name="mode" defaultValue={state.mode}>
              {modes.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {input(
            "announcement",
            "Pengumuman",
            state.announcement,
            "text",
            false,
          )}

          <p>Isi 0 untuk tanpa batas.</p>
          {["shops", "branches", "staff", "products"].map((k, i) =>
            input(
              k,
              ["Warung", "Cabang", "Karyawan", "Barang"][i],
              state.limits[k] || 0,
              "number",
            ),
          )}
          <label>
            <input
              name="maintenance"
              type="checkbox"
              defaultChecked={state.maintenance}
            />{" "}
            Mode pemeliharaan
          </label>
        </Form>
        <div>
          <Form
            title="Tambah pemilik"
            type="owner"
            send={send}
            submit="Buat warung"
          >
            {identity()}
          </Form>
          <button onClick={() => send("invite")}>Buat undangan 7 hari</button>
          <button onClick={() => send("backupAll")}>
            Cadangkan semua warung
          </button>
        </div>
      </div>
      <section>
        <h2>Warung terdaftar · {state.shops.length}</h2>
        {state.users.map((u: any) => {
          const s = state.shops.find((x: any) => x.id === u.shop);
          return (
            <div className="rowflex" key={u.id}>
              <b>{s.name}</b>
              {u.email} · {s.branches} cabang · {s.products} barang ·{" "}
              {s.backups} backup
              <details>
                <summary>Fitur warung</summary>
                {["import", "transfer", "expenses"].map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={!s.disabled.includes(k)}
                      onChange={(e) =>
                        send("features", {
                          id: u.id,
                          disabled: e.target.checked
                            ? s.disabled.filter((x) => x !== k)
                            : [...s.disabled, k],
                        })
                      }
                    />{" "}
                    {permissions[k]}
                  </label>
                ))}
              </details>
              <button
                onClick={() =>
                  send(u.pending ? "approve" : "suspend", { id: u.id })
                }
              >
                {u.pending ? "Setujui" : s.enabled ? "Tangguhkan" : "Aktifkan"}
              </button>
            </div>
          );
        })}
      </section>
      <Log rows={state.log} />
    </>
  );
}
export function Log({ rows }: any) {
  return (
    <section>
      <h2>Riwayat aktivitas</h2>
      {rows.slice(0, 200).map((x: any, i: number) => (
        <p key={i}>
          {new Date(x.at).toLocaleString("id-ID")} · {x.by} · {x.type}
          {x.priceLog && (
            <em>
              {JSON.stringify(x.priceLog.prev || {})} →{" "}
              {JSON.stringify(x.priceLog.next || {})}
            </em>
          )}
        </p>
      ))}
    </section>
  );
}
export function Settings({ data: d, send, page }: any) {
  const [id, pick] = useState(""),
    [copy, paste] = useState("");
  const user = d.staff.find((x: any) => x.id === id);
  const template = d.staff.find((x: any) => x.id === copy) || user;
  const [version, setVersion] = useState("");
  const b = d.backups.find((x: any) => x.id === version) || d.backups[0];
  if (page === "Karyawan")
    return (
      <>
        <section>
          <h2>Akun karyawan</h2>
          <select
            value={id}
            onChange={(e) => {
              pick(e.target.value);
              paste("");
            }}
          >
            <option value="">Tambah akun</option>
            {d.staff.map((u: any) => (
              <option key={u.id} value={u.id}>
                {u.name} · {u.active ? "Aktif" : "Nonaktif"}
              </option>
            ))}
          </select>
          <label>
            Salin izin
            <select value={copy} onChange={(e) => paste(e.target.value)}>
              <option value="">Izin akun ini</option>
              <option value="stock">Petugas stok</option>
              {d.staff.map((u: any) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
        </section>
        <Form
          key={id + copy}
          type="staff"
          extra={{ id }}
          send={send}
          title={user?.email || "Karyawan baru"}
        >
          {!id && identity(false, false)}
          <label>
            <input
              type="checkbox"
              name="active"
              defaultChecked={user?.active ?? true}
            />{" "}
            Aktif
          </label>
          <h3>Cabang</h3>
          {d.branches.map((x: any) => (
            <label key={x.id}>
              <input
                name="branches"
                type="checkbox"
                value={x.id}
                defaultChecked={user ? user.branches.includes(x.id) : true}
              />{" "}
              {x.name}
            </label>
          ))}
          <h3>Hak akses</h3>
          <p>
            Laporan mencakup modal, harga, riwayat dan data pengeluaran.
            Mengubah harga atau modal juga memberi izin melihat nilainya.
          </p>
          <div className="grid">
            {Object.entries(permissions).map(([k, v]) => (
              <label key={k}>
                <input
                  name="perms"
                  type="checkbox"
                  value={k}
                  defaultChecked={
                    k === "view" ||
                    (copy === "stock"
                      ? ["in", "out", "price", "history"].includes(k)
                      : template?.perms.includes(k))
                  }
                  disabled={k === "view"}
                />{" "}
                {String(v)}
              </label>
            ))}
          </div>
        </Form>
      </>
    );
  if (page === "Backup")
    return (
      <>
        <Form title="Jadwal backup" send={send} type="schedule">
          <label>
            <input type="checkbox" name="auto" defaultChecked={d.auto} />{" "}
            Otomatis · WIB
          </label>
          {input("time", "Waktu", d.backupTime, "time")}
          {input("retention", "Retensi (hari)", d.retention, "number")}
          {input("trash", "Masa sampah (hari)", d.trash, "number")}
        </Form>
        <button onClick={() => send("backup")}>Buat backup sekarang</button>
        {b && (
          <Form type="restore" title="Pemulihan" submit="Pulihkan" send={send}>
            <select
              name="id"
              value={b.id}
              onChange={(e) => setVersion(e.target.value)}
            >
              {d.backups.map((x: any) => (
                <option key={x.id} value={x.id}>
                  {new Date(x.at).toLocaleString("id-ID")} · {x.reason}
                </option>
              ))}
            </select>
            <p>Jumlah saat ini → versi backup</p>
            {Object.keys(b.counts).map((k, i) => (
              <div key={k}>
                {
                  [
                    "Barang",
                    "Saldo stok",
                    "Pergerakan",
                    "Pengeluaran",
                    "Cabang",
                  ][i]
                }{" "}
                · {d[k].length} → {b.counts[k]}
              </div>
            ))}
            <select name="scope">
              <option value="full">
                Seluruh data usaha kecuali akun dan log
              </option>
              <option value="stock">
                Katalog dan stok termasuk riwayat penjualan
              </option>
              <option value="expenses">Pengeluaran</option>
              <option value="settings">Identitas</option>
            </select>
            {input("confirm", "Ketik nama warung untuk konfirmasi")}
          </Form>
        )}
      </>
    );
  return (
    <div className="grid">
      <Form title="Identitas warung" type="settings" send={send}>
        <a href={"?warung=" + d.id}>Tautan login warung</a>
        {input("brand", "Nama website", d.brand)}
        {input("name", "Nama warung", d.name)}
        {input("phone", "Telepon", d.phone, "tel", false)}
        {input("address", "Alamat", d.address, "text", false)}
        {input("currency", "Mata uang", d.currency)}
        {input("color", "Warna", d.color, "color")}
        {["logo", "icon"].map((k) => (
          <label key={k}>
            {k === "logo" ? "Logo" : "Favicon"}
            <input
              name={k}
              type="file"
              accept="image/png,image/jpeg,image/webp"
            />
          </label>
        ))}
      </Form>
      <div>
        <Form title="Tambah cabang" type="branch" send={send}>
          {input("name", "Nama cabang")}
        </Form>
        <button onClick={() => send("logoutAll")}>
          Keluar dari semua perangkat
        </button>
      </div>
    </div>
  );
}
