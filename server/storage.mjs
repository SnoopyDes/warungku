import { createClient } from "@supabase/supabase-js";
import { readFile, mkdir, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
const env = process.env;
export const cloud =
  env.WARUNG_LOCAL !== "1" && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;
export const local = !cloud && !env.VERCEL && env.WARUNG_LOCAL === "1";
const dir = resolve(env.WARUNG_DIR || ".local");
const file = dir + "/state.json";
export function initial() {
  return {
    mode: "Private",
    users: [],
    shops: [],
    sessions: [],
    invites: [],
    log: [],
    failed: [],
    limits: {},
    announcement: "",
    maintenance: false,
  };
}
export async function read() {
  if (cloud) {
    const { data, error } = await cloud
      .from("warungku_state")
      .select()
      .eq("id", 1)
      .maybeSingle();
    if (error) throw Error("Database Supabase belum siap");
    return data || { revision: 0, payload: initial() };
  }
  if (!local) throw Error("Server belum dikonfigurasi");
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return { revision: 0, payload: initial() };
    throw e;
  }
}
export async function save({ revision, payload }) {
  const row = { id: 1, revision: revision + 1, payload };
  if (cloud) {
    const table = cloud.from("warungku_state");
    const result = await (
      revision
        ? table.update(row).eq("id", 1).eq("revision", revision)
        : table.insert(row)
    ).select("revision");
    if (result.error || !result.data.length)
      throw Error("Gagal menyimpan. Muat ulang dan periksa perubahan terbaru.");
  } else {
    if (!local) throw Error("Penyimpanan belum aktif");
    await mkdir(dir, { recursive: true });
    const temp = file + "." + randomUUID();
    await writeFile(temp, JSON.stringify(row), { mode: 0o600 });
    await rename(temp, file);
  }
}
let queue = Promise.resolve();
export function serial(fn) {
  const result = queue.then(fn);
  queue = result.catch(() => {});
  return result;
}
