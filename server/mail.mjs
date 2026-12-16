import { createClient } from "@supabase/supabase-js";
import { check } from "./core.mjs";
// A separate client keeps end-user sessions out of the service role connection.
export async function verifyMail(user, code, now, required) {
  const env = process.env;
  if (env.WARUNG_LOCAL === "1") return true;
  if (
    !env.SUPABASE_URL ||
    !env.SUPABASE_SERVICE_ROLE_KEY ||
    (user.verified && !required)
  )
    return true;
  check(env.SUPABASE_ANON_KEY, "Kunci publik Supabase belum dikonfigurasi");
  const auth = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth;
  const email = user.email;
  if (!code) {
    check(
      !user.lastMail || now - user.lastMail >= 60000,
      "Gunakan kode yang baru dikirim atau tunggu 1 menit.",
    );
    const { error } = await auth.signInWithOtp({ email });
    check(!error, "Pengiriman kode gagal. Periksa konfigurasi email Supabase.");
    user.lastMail = now;
    return false;
  }
  const { data, error } = await auth.verifyOtp({
    email,
    token: String(code),
    type: "email",
  });
  check(
    !error && data.user?.email === email,
    "Kode email salah atau kedaluwarsa",
  );
  user.verified = true;
  return true;
}
