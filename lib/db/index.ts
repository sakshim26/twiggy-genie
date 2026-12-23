import { Client } from "pg";

export async function withDb<T>(
  work: (client: Client) => Promise<T>
): Promise<T> {
  const url = process.env.DATABASE_URL;

  if (!url) {
    throw new Error("DATABASE_URL is missing");
  }

  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 15000,
  });

  try {
    await client.connect();
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}

export async function withTransaction<T>(
  work: (client: Client) => Promise<T>
): Promise<T> {
  return withDb(async client => {
    await client.query("BEGIN");

    try {
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
}
