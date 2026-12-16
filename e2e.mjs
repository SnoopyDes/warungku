import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "wk-"));
const secret = randomUUID(),
  pw = randomUUID();
const port = 3473,
  url = "http://127.0.0.1:" + port;
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    String(port),
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      WARUNG_DIR: dir,
      WARUNG_LOCAL: "1",
      WARUNG_SETUP_KEY: secret,
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
    },
  },
);
let browser;
try {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(url + "/api")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  browser = await chromium.launch({ channel: "msedge" });
  const p = await browser.newPage();
  p.setDefaultTimeout(6500);
  const errors = [];
  p.on("response", async (r) => {
    if (r.status() >= 400 && r.url().endsWith("/api"))
      console.log(r.status(), (await r.json()).error);
  });
  p.on("pageerror", (e) => {
    console.log(e.message);
    errors.push(e.message);
  });
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const fill = (n, v) =>
    p
      .locator('[name="' + n + '"]')
      .first()
      .fill(v);
  const enter = async (name) => {
    await fill("email", name + "@example.test");
    await fill("password", pw);
    await click("Masuk");
  };
  await p.goto(url);
  await fill("secret", secret);
  await fill("name", "Admin");
  await fill("email", "admin@example.test");
  await fill("password", pw);
  await click("Buat admin");
  await p.getByText("Masuk ke warung").waitFor();
  await enter("admin");
  await fill("shopName", "Warung Berkah");
  await fill("name", "Pemilik");
  await fill("email", "pemilik@example.test");
  await fill("password", pw);
  await click("Buat warung");
  await p.getByText("Warung Berkah", { exact: true }).waitFor();
  await click("Keluar");
  await p.getByText("Masuk ke warung").waitFor();
  await enter("pemilik");
  await p
    .getByRole("heading", { name: "Dashboard" })
    .waitFor()
    .catch(async (e) => {
      console.log((await p.locator("body").innerText()).slice(0, 300));
      throw e;
    });
  async function post(type, payload) {
    const v = await p.evaluate(
      async ({ type, payload }) => {
        const r = await (await fetch("/api")).json();
        return fetch("/api", {
          method: "POST",
          headers: { "x-warung": "1", "Content-Type": "application/json" },
          body: JSON.stringify({
            type,
            payload,
            version: r.data.version,
            branch: r.data.branches[0].id,
          }),
        }).then((r) => r.json());
      },
      { type, payload },
    );
    assert(!v.error, v.error);
    return v.data;
  }
  let data = await post("catalog.save", {
    name: "Indomie Goreng",
    code: "MI",
    unit: "pcs",
    units: [{ name: "pcs", factor: 1 }],
    prices: { pcs: 3500 },
  });
  const product = data.products[0].id;
  await post("stock.in", { product, qty: 20, unit: "pcs", total: 50000 });
  data = await post("stock.in", {
    product,
    qty: 40,
    unit: "pcs",
    total: 112000,
  });
  assert.equal(data.balances[0].cost, 2700);
  await post("backup", {});
  await p.reload();
  await p.getByText("60 pcs", { exact: true }).waitFor();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: 860 });
    for (const [i, name] of [
      "Dashboard",
      "Katalog",
      "Stok",
      "Kalkulator",
      "Pengeluaran",
      "Laporan",
      "Notifikasi",
      "Riwayat",
      "Karyawan",
      "Pengaturan",
      "Backup",
    ].entries()) {
      if (width <= 820 && i > 2) await click("Menu");
      await p
        .locator(".rail")
        .getByRole("button", { name: new RegExp("^" + name) })
        .first()
        .click();
      await p.waitForTimeout(85);
      const diff = await p.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      if (diff > 0)
        errors.push([
          name,
          width,
          diff,
          await p.evaluate(() =>
            Array.from(document.querySelectorAll("main *"))
              .filter((x) => x.getBoundingClientRect().right > innerWidth)
              .slice(0, 4)
              .map((x) => x.tagName + "." + x.className),
          ),
        ]);
      if (!i && [390, 1440].includes(width) && process.env.WK_SHOTS)
        await p.screenshot({
          path: join(process.env.WK_SHOTS, "WarungKu-" + width + ".png"),
        });
    }
    console.log("Checked", width);
  }
  await click("Keluar");
  await p.getByText("Masuk ke warung").waitFor();
  await click("Coba demo tanpa akun");
  await p.getByText("Aqua 600 ml").first().waitFor();
  await click("Kalkulator");
  await p.getByLabel("Modal per satuan", { exact: true }).fill("2800");
  await p.getByText("Harga jual IDR 3.500").waitFor();
  await click("Dashboard");
  for (const width of [1440, 390]) {
    await p.setViewportSize({ width, height: 900 });
    if (process.env.WK_SHOTS)
      await p.screenshot({
        path: join(process.env.WK_SHOTS, "WarungKu-" + width + ".png"),
      });
  }
  await click("Katalog");
  await click("Tambah barang");
  await p.getByRole("heading", { name: "Tambah barang" }).waitFor();
  await click("Keluar");
  await p.getByText("Masuk ke warung").waitFor();
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.kill();
}
