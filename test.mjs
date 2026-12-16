import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(4000);
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: 900 });
    await p.goto(pathToFileURL("out/index.html").href);
    async function check() {
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        String(width),
      );
    }
    await check();
    await click("Masuk demo");
    await p.getByText("Data contoh").first().waitFor();
    await check();
    await click("Aktivitas");
    await check();
    await click("Inventaris");
    await p.getByPlaceholder("Cari barang...").fill("zzzz");
    await p.getByText("Barang tidak ditemukan").waitFor();
    await p.getByPlaceholder("Cari barang...").fill("");
    await click("Stok habis");
    assert.equal(await p.locator("article").count(), 1);
    await check();
    await click("Keluar");
    await p.getByText("Masuk demo").waitFor();
    console.log(width, "OK");
  }
} finally {
  await browser.close();
}

