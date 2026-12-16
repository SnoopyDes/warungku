import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
test("PostgreSQL: private table, service read/write, stale revision rejected", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await db.exec(
      await readFile(new URL("./schema.sql", import.meta.url), "utf8"),
    );
    await db.exec(
      "set role service_role; insert into public.warungku_state values(1,1,'{}');",
    );
    assert.equal(
      (
        await db.query(
          "update public.warungku_state set revision=2 where revision=1 returning revision",
        )
      ).rows.length,
      1,
    );
    assert.equal(
      (
        await db.query(
          "update public.warungku_state set revision=3 where revision=1 returning revision",
        )
      ).rows.length,
      0,
    );
    for (const role of ["anon", "authenticated"]) {
      await db.exec("reset role; set role " + role);
      await assert.rejects(
        db.query("select payload from public.warungku_state"),
        /permission denied/,
      );
    }
  } finally {
    await db.close();
  }
});
