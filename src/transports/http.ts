import http from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { AppConfig } from "../config.js";
import { createMcpServer, SERVER_INFO } from "../mcp/server.js";
import { SportsScheduleService } from "../service.js";

const MAX_BODY_BYTES = 4 * 1024 * 1024; // 4 MiB

class HttpBodyError extends Error {
  readonly statusCode: number;
  readonly rpcCode: number;

  constructor(statusCode: number, rpcCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.rpcCode = rpcCode;
  }
}

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Accept, mcp-session-id, Last-Event-ID",
  );
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  if (res.headersSent) return;
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.end(JSON.stringify(payload));
}

function sendJsonRpcError(
  res: http.ServerResponse,
  statusCode: number,
  code: number,
  message: string,
  extraHeaders: Record<string, string> = {},
): void {
  sendJson(
    res,
    statusCode,
    {
      jsonrpc: "2.0",
      error: { code, message },
      id: null,
    },
    extraHeaders,
  );
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const contentLengthHeader = req.headers["content-length"];
  if (contentLengthHeader !== undefined) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (!Number.isNaN(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      throw new HttpBodyError(413, -32000, "Request body exceeds maximum size.");
    }
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new HttpBodyError(413, -32000, "Request body exceeds maximum size.");
    }
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  if (raw.length === 0) {
    throw new HttpBodyError(400, -32700, "Parse error: empty request body.");
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new HttpBodyError(400, -32700, "Parse error: invalid JSON body.");
  }
}

async function handleMcpPost(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  service: SportsScheduleService,
): Promise<void> {
  let body: unknown;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    if (error instanceof HttpBodyError) {
      sendJsonRpcError(res, error.statusCode, error.rpcCode, error.message);
      return;
    }
    sendJsonRpcError(res, 400, -32700, "Parse error: unable to read request body.");
    return;
  }

  // Stateless mode: fresh McpServer and transport per POST request
  const server = createMcpServer(service);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (error) {
    console.error(`[${SERVER_INFO.name}] HTTP MCP request error:`, error);
    if (!res.headersSent) {
      sendJsonRpcError(res, 500, -32603, "Internal server error.");
    }
  }
}

/**
 * Start a stateless Streamable HTTP MCP server with a `/health` endpoint and CORS support.
 */
export async function startHttpServer(
  service: SportsScheduleService,
  config: AppConfig,
): Promise<http.Server> {
  const mcpPath = config.http.path;

  const httpServer = http.createServer((req, res) => {
    setCorsHeaders(res);

    const method = (req.method ?? "GET").toUpperCase();
    const requestUrl = new URL(
      req.url ?? "/",
      `http://${req.headers.host ?? `${config.http.host}:${config.http.port}`}`,
    );
    const pathname = requestUrl.pathname;

    if (method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    if (method === "GET" && pathname === "/health") {
      sendJson(res, 200, {
        status: "ok",
        name: SERVER_INFO.name,
        version: SERVER_INFO.version,
        providers: service.getConfiguredProviders(),
      });
      return;
    }

    if (pathname === mcpPath) {
      if (method === "GET" || method === "DELETE") {
        sendJsonRpcError(
          res,
          405,
          -32000,
          "Method not allowed in stateless Streamable HTTP mode.",
          { Allow: "POST, OPTIONS" },
        );
        return;
      }

      if (method === "POST") {
        void handleMcpPost(req, res, service);
        return;
      }

      sendJsonRpcError(res, 405, -32000, "Method not allowed.", {
        Allow: "POST, OPTIONS",
      });
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      httpServer.off("listening", onListening);
      reject(error);
    };
    const onListening = (): void => {
      httpServer.off("error", onError);
      resolve();
    };

    httpServer.once("error", onError);
    httpServer.once("listening", onListening);
    httpServer.listen(config.http.port, config.http.host);
  });

  console.error(
    `[${SERVER_INFO.name}] v${SERVER_INFO.version} listening on http://${config.http.host}:${config.http.port}${mcpPath} (health: /health)`,
  );

  return httpServer;
}
