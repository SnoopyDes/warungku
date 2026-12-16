import { NextResponse } from "next/server";
import { serial, read, save, local, cloud } from "../../server/storage.mjs";
import { action, view, session, maintain } from "../../server/service.mjs";
import { check, context, filtered } from "../../server/core.mjs";
import { notifications } from "../../modules/finance.mjs";
import { sendNotification } from "web-push";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const env = process.env;
const response = (v: any, status = 200) =>
  NextResponse.json(v, { status, headers: { "Cache-Control": "no-store" } });
async function notify(db: any) {
  if (!env.VAPID_PRIVATE_KEY) return;
  for (const u of db.users.filter(
    (u: any) => u.push && u.active && u.role !== "admin",
  )) {
    try {
      const d = filtered(db, u),
        { ctx } = context(db, u, "all");
      const ids = d.branches
        .flatMap((b: any) =>
          notifications(d, { ...ctx, branch: b.id }, true).map((x) => x.id),
        )
        .filter((id: string) => !u.sent?.includes(id));
      if (!ids.length) continue;
      await sendNotification(
        u.push,
        JSON.stringify({
          body: "Buka WarungKu untuk melihat notifikasi baru.",
        }),
        {
          vapidDetails: {
            subject: env.VAPID_CONTACT,
            publicKey: env.VAPID_PUBLIC_KEY,
            privateKey: env.VAPID_PRIVATE_KEY,
          },
        },
      );
      u.sent = [...new Set([...ids, ...(u.sent || [])])].slice(0, 500);
    } catch (e: any) {
      if ([404, 410].includes(e.statusCode)) delete u.push;
    }
  }
}
async function run(req: any) {
  try {
    if (!local && !cloud) return response({ offline: true });
    if (local)
      check(
        /^localhost(:\d+)?$|^127\.0\.0\.1(:\d+)?$/.test(
          req.headers.get("host"),
        ),
      );
    const token = req.cookies.get("wk")?.value || "";
    const cron =
      env.CRON_SECRET &&
      req.headers.get("authorization") === "Bearer " + env.CRON_SECRET;
    const body =
      req.method === "POST"
        ? await (async () => {
            const origin = req.headers.get("origin");
            check(
              origin &&
                new URL(origin).host === req.headers.get("host") &&
                req.headers.get("x-warung") === "1",
            );
            const raw = await req.text();
            check(raw.length < 3500000, "Ukuran data terlalu besar");
            return JSON.parse(raw);
          })()
        : null;
    return await serial(async () => {
      const row = await read(),
        db = row.payload;
      let changed = maintain(db);
      if (cron) {
        await notify(db);
        await save(row);
        return response({ ok: true });
      }
      let user = session(db, token),
        result: any = {};
      if (body) {
        result = await action(db, user, token, body, env.WARUNG_SETUP_KEY);
        changed = true;
        if (result.token !== undefined) user = session(db, result.token);
      }
      if (changed) await save(row);
      if (result.error) return response({ error: result.error }, 400);
      const identity = db.shops.find(
        (x: any) =>
          x.id === req.nextUrl.searchParams.get("warung") && x.enabled,
      );
      const res = response({
        identity: identity
          ? { brand: identity.brand, logo: identity.logo, icon: identity.icon }
          : null,
        ...view(db, user),
        code: result.code,
        local,
        vapid: env.VAPID_PUBLIC_KEY,
      });
      if (result.token !== undefined)
        res.cookies.set("wk", result.token, {
          httpOnly: true,
          sameSite: "strict",
          secure: !local,
          path: "/",
          maxAge: result.token ? 43200 : 0,
        });
      return res;
    });
  } catch (e: any) {
    return response(
      {
        error:
          e.constructor === Error && e.message.length < 160
            ? e.message
            : "Permintaan gagal. Periksa data atau koneksi.",
      },
      400,
    );
  }
}
export const GET = run,
  POST = run;
