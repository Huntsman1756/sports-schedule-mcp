import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer, SERVER_INFO } from "../mcp/server.js";
import { SportsScheduleService } from "../service.js";

/**
 * Start the MCP server using the stdio transport.
 * All diagnostic logs are written strictly to stderr so stdout remains
 * clean for JSON-RPC messages.
 */
export async function startStdioServer(
  service: SportsScheduleService,
): Promise<void> {
  const server = createMcpServer(service);
  const transport = new StdioServerTransport();

  await server.connect(transport);

  const providers = service
    .getConfiguredProviders()
    .map((provider) => provider.id)
    .join(", ");
  console.error(
    `[${SERVER_INFO.name}] v${SERVER_INFO.version} running on stdio (providers: ${providers || "none"})`,
  );
}
