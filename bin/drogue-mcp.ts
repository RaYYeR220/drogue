#!/usr/bin/env -S npx tsx
/** Drogue as a local stdio MCP server:  npx tsx bin/drogue-mcp.ts  (reads CMC_PRO_API_KEY from .env.local). */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadEnv } from "../scripts/env";
import { createMcpServer } from "../src/server/mcp";

loadEnv();
void createMcpServer().connect(new StdioServerTransport());
