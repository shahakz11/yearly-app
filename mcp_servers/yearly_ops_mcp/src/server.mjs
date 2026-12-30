import crypto from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  getClaspConfig,
  getCwsConfig,
  getGitHubToken,
  getServiceAccountConfig,
  getYearlyConstants,
} from './google_auth.mjs';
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

function constantTimeEqual(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isAuthorizedRequest(req) {
  const expected = getAuthToken();
  if (!expected) return true;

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

async function handleMcpEndpoint(req, res, serverFactory) {
  if (!isAuthorizedRequest(req)) {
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
      const constants = getYearlyConstants();
      sendJson(res, 200, {
        ok: true,
        service: 'yearly-ops-mcp',
        endpoints: {
          analytics: '/analytics/mcp',
          gas: '/gas/mcp',
          cws: '/cws/mcp',
          gwm: '/gwm/mcp',
          ops: '/ops/mcp',
        },
        targets: {
          ga4PropertyId: constants.ga4PropertyId,
          ga4MeasurementId: constants.ga4MeasurementId,
          gasScriptId: constants.gasScriptId,
          cwsExtensionId: constants.cwsExtensionId,
          gcpProjectId: constants.gcpProjectId,
          githubRepo: constants.githubRepo,
          siteBaseUrl: constants.siteBaseUrl,
        },
        configured: {
          auth_enabled: Boolean(getAuthToken()),
          ga_service_account: Boolean(getServiceAccountConfig()),
          clasp_oauth: Boolean(getClaspConfig()),
          cws_oauth: getCwsConfig().configured,
          github_token: Boolean(getGitHubToken()),
        },
      });
      return;
    }

    const factory = ROUTES[pathname];
    if (factory) {
      await handleMcpEndpoint(req, res, factory);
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
  const port = Number(process.env.PORT || 8080);
  const server = createAppServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`yearly-ops-mcp listening on http://0.0.0.0:${port}`);
  });
}
