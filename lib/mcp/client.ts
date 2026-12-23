import { Client } from "@modelcontextprotocol/sdk/client/index.js";

import {
  StreamableHTTPClientTransport
} from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export async function connectTwiggyMcp(
  baseUrl: string,
  token: string
) {
  const endpoint = new URL("/mcp", baseUrl);

  const transport = new StreamableHTTPClientTransport(
    endpoint,
    {
      requestInit: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    }
  );

  const client = new Client({
    name: "twiggy-genie-client",
    version: "1.0.0",
  });

  await client.connect(transport);

  return client;
}
