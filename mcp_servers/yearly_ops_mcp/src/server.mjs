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

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return undefined;
  return JSON.parse(raw);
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
  } catch {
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
  return http.createServer(async (req, res) => {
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
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = Number(process.env.PORT || 8080);
  const server = createAppServer();
  server.listen(port, '0.0.0.0', () => {
    console.log(`yearly-ops-mcp listening on http://0.0.0.0:${port}`);
  });
}
