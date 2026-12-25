import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { version } from "../../package.json";
import { createServer, settingsFrom, Trouble } from "./server.ts";
import { type Answer, TOOLS } from "./tools.ts";

const INSTRUCTIONS =
  "leinwand is a slide editor that a person has open in the browser while you change the same slides. Read before you change, look at the picture after, and let the person's hand win.";

const settings = settingsFrom(process.env, `agent-${crypto.randomUUID()}`);
const leinwand = createServer(settings);
const mcp = new McpServer({ name: "leinwand", version }, { instructions: INSTRUCTIONS });

const contentOf = ({ text, png }: Answer): CallToolResult["content"] => [
  ...(png ? [{ type: "image" as const, data: png.toBase64(), mimeType: "image/png" }] : []),
  { type: "text", text },
];

for (const { name, description, input, isReadOnly, run } of TOOLS) {
  const annotations = { readOnlyHint: isReadOnly, destructiveHint: false, openWorldHint: false };
  mcp.registerTool(
    name,
    { description, inputSchema: input, annotations },
    async (given: Record<string, unknown>, { signal }: { signal: AbortSignal }) => {
      try {
        return { content: contentOf(await run(leinwand, given, signal)) };
      } catch (error) {
        if (!(error instanceof Trouble)) throw error;
        return { isError: true, content: contentOf({ text: error.message }) };
      }
    },
  );
}

await mcp.connect(new StdioServerTransport());
process.stdin.on("end", () => process.exit(0));
