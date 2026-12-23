import { Client } from "pg";

async function checkConnection(name: string, url?: string) {
  if (!url) {
    throw new Error(`${name} connection string is missing`);
  }

  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 15000,
  });

  try {
    await client.connect();

    const result = await client.query("SELECT 1 AS connected");

    if (result.rows[0].connected !== 1) {
      throw new Error("Unexpected database response");
    }

    console.log(`${name}: connection successful`);
  } finally {
    await client.end();
  }
}

async function main() {
  await checkConnection("Pooled", process.env.DATABASE_URL);
  await checkConnection("Direct", process.env.DATABASE_URL_UNPOOLED);
}

main().catch((error) => {
  console.error("Database connection failed:", error.message);
  process.exitCode = 1;
});
