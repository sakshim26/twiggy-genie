import { Client } from "pg";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED;

  if (!url) {
    throw new Error("DATABASE_URL_UNPOOLED is missing");
  }

  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 15000,
  });

  const version = "001_init";
  const sql = (
    await readFile("migrations/001_init.sql", "utf8")
  ).replace(/^\uFEFF/, "");

  const checksum = createHash("sha256")
    .update(sql)
    .digest("hex");

  await client.connect();

  try {
    await client.query("BEGIN");

    await client.query(
      "SELECT pg_advisory_xact_lock(917123)"
    );

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const existing = await client.query(
      "SELECT checksum FROM schema_migrations WHERE version = $1",
      [version]
    );

    if (existing.rowCount) {
      if (existing.rows[0].checksum !== checksum) {
        throw new Error("Applied migration has been modified");
      }

      console.log("Migration already applied:", version);
    } else {
      await client.query(sql);

      await client.query(
        "INSERT INTO schema_migrations(version, checksum) VALUES ($1, $2)",
        [version, checksum]
      );

      console.log("Migration applied successfully:", version);
    }

    await client.query("COMMIT");

    const tables = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    console.table(tables.rows);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Migration failed:", error.message);
  process.exitCode = 1;
});
