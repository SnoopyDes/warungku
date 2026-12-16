import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
const secret = randomBytes(24).toString("hex");
const port = process.env.PORT || "3410";
if (
  await fetch("http://127.0.0.1:" + port + "/api", {
    signal: AbortSignal.timeout(2500),
  }).then(
    () => true,
    () => false,
  )
) {
  console.log("Server sudah berjalan.");
  process.exit(0);
}
if (!existsSync(".local/state.json")) {
  mkdirSync(".local", { recursive: true });
  writeFileSync(".local/penyiapan.txt", secret, { mode: 0o600 });
  console.log("Kunci penyiapan hanya ada di file .local/penyiapan.txt");
}
const proc = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", port],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      WARUNG_LOCAL: "1",
      WARUNG_SETUP_KEY: secret,
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      WARUNG_DIR: ".local",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
);
const timer = setInterval(
  () =>
    fetch("http://127.0.0.1:" + port + "/api")
      .then((r) => {
        if (!r.ok) console.error("Periksa status backup dan penyimpanan.");
      })
      .catch(() => {}),
  60000,
);
proc.on("exit", (code) => {
  clearInterval(timer);
  process.exitCode = code;
});
