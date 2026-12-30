import crypto from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  createAnalyticsMcpServer,
  createCwsMcpServer,
  createGasMcpServer,
  createGitHubOpsMcpServer,
  createGwmMcpServer,
} from './mcp_servers.mjs';

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024; // 1 MiB
const DEFAULT_KEEP_ALIVE_TIMEOUT_MS = 5_000;
const DEFAULT_HEADERS_TIMEOUT_MS = 15_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

function getPositiveIntEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed > 0) return parsed;
  return fallback;
}

export function getMaxBodyBytes() {
  return getPositiveIntEnv('MCP_MAX_BODY_BYTES', DEFAULT_MAX_BODY_BYTES);
}

export class PayloadTooLargeError extends Error {
  constructor(maxBytes) {
    super(`Request body exceeds maximum allowed size of ${maxBytes} bytes.`);
    this.name = 'PayloadTooLargeError';
    this.statusCode = 413;
    this.maxBytes = maxBytes;
  }
}

function getAuthToken() {
  return (process.env.MCP_AUTH_TOKEN || '').trim();
}

function isProductionEnv() {
  return (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

function isLoopbackHost(host) {
  const normalized = String(host || '').trim();
  return normalized === '127.0.0.1' || normalized === '::1';
}

export function isInsecureLocalDevAllowed(bindHost) {
  return (
    process.env.ALLOW_INSECURE_LOCAL_DEV === 'true' &&
    !isProductionEnv() &&
    isLoopbackHost(bindHost)
  );
}

function constantTimeEqual(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isAuthorizedRequest(req, options = {}) {
  const expected = getAuthToken();
  if (!expected) {
    return isInsecureLocalDevAllowed(options.bindHost);
  }

  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const apiKeyHeader = String(req.headers['x-api-key'] || '').trim();
  const candidate = bearer || apiKeyHeader;
  if (!candidate) return false;
  return constantTimeEqual(candidate, expected);
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

export function readJsonBody(req, maxBytes = getMaxBodyBytes()) {
  const rawContentLength = req.headers['content-length'];
  if (rawContentLength !== undefined) {
    const contentLength = Number(rawContentLength);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      req.pause();
      return Promise.reject(new PayloadTooLargeError(maxBytes));
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onData = (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        req.pause();
        fail(new PayloadTooLargeError(maxBytes));
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const raw = Buffer.concat(chunks, totalBytes).toString('utf8').trim();
      if (!raw) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    };

    const onError = (err) => fail(err);
    const onAborted = () => fail(new Error('Request aborted'));

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

async function handleMcpEndpoint(req, res, serverFactory, options = {}) {
  const expected = getAuthToken();
  if (!expected && !isInsecureLocalDevAllowed(options.bindHost)) {
    sendJson(res, 503, {
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Service Unavailable: authentication is not configured.',
      },
      id: null,
    });
    return;
  }

  if (!isAuthorizedRequest(req, options)) {
    sendJson(res, 401, {
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: valid Bearer token or X-API-Key required.' },
      id: null,
    });
    return;
  }

  if (req.method === 'GET' || req.method === 'DELETE') {
    sendJson(res, 405, {
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Stateless Streamable HTTP MCP endpoint expects POST requests.',
      },
      id: null,
    });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  let parsedBody;
  try {
    parsedBody = await readJsonBody(req);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      sendJson(
        res,
        413,
        {
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message: `Payload too large: request body exceeds ${err.maxBytes} bytes.`,
          },
          id: null,
        },
        { Connection: 'close' }
      );
      return;
    }
    sendJson(res, 400, {
      jsonrpc: '2.0',
      error: { code: -32700, message: 'Parse error: invalid JSON body.' },
      id: null,
    });
    return;
  }

  const server = serverFactory();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, {
        jsonrpc: '2.0',
        error: { code: -32603, message: err?.message || 'Internal MCP server error' },
        id: null,
      });
    }
  }
}

const ROUTES = {
  '/analytics/mcp': createAnalyticsMcpServer,
  '/gas/mcp': createGasMcpServer,
  '/cws/mcp': createCwsMcpServer,
  '/gwm/mcp': createGwmMcpServer,
  '/ops/mcp': createGitHubOpsMcpServer,
};

export function createAppServer() {
  const server = http.createServer(async (req, res) => {
    const pathname =
      new URL(req.url || '/', 'http://localhost').pathname.replace(/\/+$/, '') || '/';

    if (req.method === 'GET' && (pathname === '/' || pathname === '/health')) {
      sendJson(res, 200, {
        ok: true,
        service: 'yearly-ops-mcp',
      });
      return;
    }

    const factory = ROUTES[pathname];
    if (factory) {
      const addr = server.address();
      const bindHost = addr && typeof addr === 'object' ? addr.address : undefined;
      await handleMcpEndpoint(req, res, factory, { bindHost });
      return;
    }

    sendJson(res, 404, {
      error: 'Not found',
      endpoints: ['/health', ...Object.keys(ROUTES)],
    });
  });

  server.keepAliveTimeout = getPositiveIntEnv(
    'MCP_KEEP_ALIVE_TIMEOUT_MS',
    DEFAULT_KEEP_ALIVE_TIMEOUT_MS
  );
  server.headersTimeout = getPositiveIntEnv(
    'MCP_HEADERS_TIMEOUT_MS',
    DEFAULT_HEADERS_TIMEOUT_MS
  );
  server.requestTimeout = getPositiveIntEnv(
    'MCP_REQUEST_TIMEOUT_MS',
    DEFAULT_REQUEST_TIMEOUT_MS
  );

  return server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  if (isProductionEnv() && !getAuthToken()) {
    console.error(
      'Fatal: MCP_AUTH_TOKEN must be set to a non-empty value when NODE_ENV=production.',
    );
    process.exit(1);
  }

  const port = Number(process.env.PORT || 8080);
  const host = (process.env.HOST || '0.0.0.0').trim() || '0.0.0.0';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`yearly-ops-mcp listening on http://${host}:${port}`);
  });
}
