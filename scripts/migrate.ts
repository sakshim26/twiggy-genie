import { Client } from "pg";
import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

function hash(sql: string) {
  return createHash("sha256")
    .update(sql)
    .digest("hex");
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED;

  if (!url) {
    throw new Error("DATABASE_URL_UNPOOLED is missing");
  }

  const files = (await readdir("migrations"))
    .filter((file) =>
      /^\d{3,}_[a-zA-Z0-9_-]+\.sql$/.test(file)
    )
    .sort();

  if (files.length === 0) {
    throw new Error("No migration files found");
  }

  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 15000,
  });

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

    for (const file of files) {
      const version = file.replace(/\.sql$/, "");

      const originalSql = (
        await readFile(
          join("migrations", file),
          "utf8"
        )
      ).replace(/^\uFEFF/, "");

      const sql = originalSql.replace(/\r\n/g, "\n");

      const checksum = hash(sql);

      const compatibleChecksums = new Set([
        checksum,
        hash(originalSql),
        hash(sql.replace(/\n/g, "\r\n")),
      ]);

      const existing = await client.query(
        `SELECT checksum
         FROM schema_migrations
         WHERE version = $1`,
        [version]
      );

      if (existing.rowCount) {
        if (
          !compatibleChecksums.has(
            existing.rows[0].checksum
          )
        ) {
          throw new Error(
            `Applied migration has been modified: ${version}`
          );
        }

        console.log(
          "Migration already applied:",
          version
        );

        continue;
      }

      await client.query(sql);

      await client.query(
        `INSERT INTO schema_migrations
         (version, checksum)
         VALUES ($1, $2)`,
        [version, checksum]
      );

      console.log(
        "Migration applied successfully:",
        version
      );
    }

    await client.query("COMMIT");

    const migrations = await client.query(`
      SELECT version, applied_at
      FROM schema_migrations
      ORDER BY version
    `);

    console.log("\nApplied migrations:");
    console.table(migrations.rows);

    const tables = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name
    `);

    console.log("\nDatabase tables:");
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
