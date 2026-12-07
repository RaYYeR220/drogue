import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { clientKey } from "@/server/limits";
import { createMcpServer } from "@/server/mcp";

export const maxDuration = 60;

/** Stateless Streamable HTTP MCP endpoint: one server + transport per request. */
async function handle(request: Request): Promise<Response> {
  const server = createMcpServer(clientKey(request));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    void server.close();
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
