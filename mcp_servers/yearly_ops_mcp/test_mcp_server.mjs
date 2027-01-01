import assert from 'node:assert/strict';
import asyncHooks from 'node:async_hooks';
import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import {
  auditYearlySite,
  clearGscSiteCache,
  ga4GetPropertySummary,
  gscInspectUrl,
  gscListSites,
  gscQueryAnalytics,
} from './src/analytics_client.mjs';
import { mapWithConcurrency } from './src/concurrency.mjs';
import { cwsUploadFromGitHubArtifact, extractZipEntries } from './src/cws_client.mjs';
import { gasCreateVersionAndDeploy, gasListVersions } from './src/gas_client.mjs';
import { checkExternalUrls } from './src/github_ops_client.mjs';
import { clearTokenCache, googleAuthedJsonFetch } from './src/google_auth.mjs';
import { gwmAuditListingReadiness, gwmCheckLiveListing } from './src/gwm_client.mjs';
import { createAppServer, isAuthorizedRequest } from './src/server.mjs';
import { pinnedHttpsFetch } from './src/url_guard.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.join(__dirname, 'src', 'server.mjs');
const ALL_MCP_ROUTES = ['/analytics/mcp', '/gas/mcp', '/cws/mcp', '/gwm/mcp', '/ops/mcp'];

function buildZipBuffer(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const method = entry.method ?? 0;
    const compressed = method === 8 ? zlib.deflateRawSync(rawData) : rawData;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const cdHeader = Buffer.alloc(46);
    cdHeader.writeUInt32LE(0x02014b50, 0);
    cdHeader.writeUInt16LE(20, 4);
    cdHeader.writeUInt16LE(20, 6);
    cdHeader.writeUInt16LE(0, 8);
    cdHeader.writeUInt16LE(method, 10);
    cdHeader.writeUInt32LE(0, 16);
    cdHeader.writeUInt32LE(compressed.length, 20);
    cdHeader.writeUInt32LE(rawData.length, 24);
    cdHeader.writeUInt16LE(nameBuf.length, 28);
    cdHeader.writeUInt16LE(0, 30);
    cdHeader.writeUInt16LE(0, 32);
    cdHeader.writeUInt32LE(offset, 42);

    cdParts.push(cdHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildReleaseArtifactZip({
  zipName = 'yearly-extension-v1.0.9.zip',
  innerBytes = Buffer.from('PK\x03\x04verified-main-release-payload'),
  shaOverride,
  omitSha = false,
  method = 8,
} = {}) {
  const digest = crypto.createHash('sha256').update(innerBytes).digest('hex');
  const entries = [{ name: zipName, data: innerBytes, method }];
  if (!omitSha) {
    entries.push({
      name: `${zipName}.sha256`,
      data: shaOverride ?? `${digest}  ${zipName}\n`,
      method,
    });
  }
  return { zipBuffer: buildZipBuffer(entries), digest, innerBytes };
}

async function withMockedExternalFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  const savedEnv = {
    MCP_AUTH_TOKEN: process.env.MCP_AUTH_TOKEN,
    GITHUB_TOKEN: process.env.GITHUB_TOKEN,
    CWS_CLIENT_ID: process.env.CWS_CLIENT_ID,
    CWS_CLIENT_SECRET: process.env.CWS_CLIENT_SECRET,
    CWS_REFRESH_TOKEN: process.env.CWS_REFRESH_TOKEN,
    CWS_EXTENSION_ID: process.env.CWS_EXTENSION_ID,
  };
  process.env.GITHUB_TOKEN = 'test-gh-token';
  process.env.CWS_CLIENT_ID = 'test-cws-client-id';
  process.env.CWS_CLIENT_SECRET = 'test-cws-client-secret';
  process.env.CWS_REFRESH_TOKEN = 'test-cws-refresh-token';
  process.env.CWS_EXTENSION_ID = 'testext1234567890';
  clearTokenCache();
  clearGscSiteCache();

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.startsWith('http://127.0.0.1:')) {
      return originalFetch(input, init);
    }
    return handler(url, init);
  };

  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
    clearTokenCache();
    clearGscSiteCache();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function startTestServer(host = '127.0.0.1') {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, host, resolve));
  const addr = server.address();
  const connectHost = host === '0.0.0.0' ? '127.0.0.1' : host;
  return {
    server,
    baseUrl: `http://${connectHost}:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function withSavedEnv(fn) {
  const prevToken = process.env.MCP_AUTH_TOKEN;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowInsecure = process.env.ALLOW_INSECURE_LOCAL_DEV;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prevToken === undefined) delete process.env.MCP_AUTH_TOKEN;
      else process.env.MCP_AUTH_TOKEN = prevToken;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevAllowInsecure === undefined) delete process.env.ALLOW_INSECURE_LOCAL_DEV;
      else process.env.ALLOW_INSECURE_LOCAL_DEV = prevAllowInsecure;
    });
}

async function mcpPost(baseUrl, routePath, body, headers = {}) {
  const resp = await fetch(`${baseUrl}${routePath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  return { status: resp.status, json: await resp.json() };
}

test('GET / and GET /health return minimal liveness fields without exposing auth or config state', async () => {
  await withSavedEnv(async () => {
    process.env.MCP_AUTH_TOKEN = 'test-secret-token';
    const srv = await startTestServer();
    try {
      for (const route of ['/health', '/']) {
        const resp = await fetch(`${srv.baseUrl}${route}`);
        assert.equal(resp.status, 200);
        const data = await resp.json();
        assert.deepEqual(data, {
          ok: true,
          service: 'yearly-ops-mcp',
        });
        assert.equal('configured' in data, false);
        assert.equal('auth_enabled' in data, false);
        assert.equal('targets' in data, false);
        assert.equal(JSON.stringify(data).includes('test-secret-token'), false);
      }
    } finally {
      await srv.close();
    }
  });
});

test('MCP endpoints fail closed with HTTP 503 when MCP_AUTH_TOKEN is unset, empty, or whitespace', async () => {
  const invalidTokens = [
    { label: 'unset', value: undefined },
    { label: 'empty', value: '' },
    { label: 'whitespace', value: '   \t\n  ' },
  ];

  for (const { label, value } of invalidTokens) {
    await withSavedEnv(async () => {
      if (value === undefined) delete process.env.MCP_AUTH_TOKEN;
      else process.env.MCP_AUTH_TOKEN = value;
      delete process.env.ALLOW_INSECURE_LOCAL_DEV;
      delete process.env.NODE_ENV;

      assert.equal(
        isAuthorizedRequest({ headers: {} }),
        false,
        `isAuthorizedRequest should return false when MCP_AUTH_TOKEN is ${label}`,
      );
      assert.equal(
        isAuthorizedRequest({ headers: { authorization: 'Bearer anything' } }),
        false,
        `isAuthorizedRequest should return false with Bearer header when MCP_AUTH_TOKEN is ${label}`,
      );

      const srv = await startTestServer();
      try {
        for (const route of ALL_MCP_ROUTES) {
          const res = await mcpPost(srv.baseUrl, route, {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/list',
          });
          assert.equal(res.status, 503, `${route} should return 503 when token is ${label}`);
          assert.equal(res.json.jsonrpc, '2.0');
          assert.equal(res.json.error?.code, -32001);
          assert.match(res.json.error?.message || '', /authentication is not configured/i);
        }
      } finally {
        await srv.close();
      }
    });
  }
});

test('ALLOW_INSECURE_LOCAL_DEV=true allows unauthenticated requests only on loopback in non-production', async () => {
  await withSavedEnv(async () => {
    delete process.env.MCP_AUTH_TOKEN;
    process.env.ALLOW_INSECURE_LOCAL_DEV = 'true';
    process.env.NODE_ENV = 'development';

    const loopbackSrv = await startTestServer('127.0.0.1');
    try {
      const ok = await mcpPost(loopbackSrv.baseUrl, '/ops/mcp', {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      });
      assert.equal(ok.status, 200);
      assert.ok(Array.isArray(ok.json.result?.tools));
    } finally {
      await loopbackSrv.close();
    }

    const wildcardSrv = await startTestServer('0.0.0.0');
    try {
      const blocked = await mcpPost(wildcardSrv.baseUrl, '/ops/mcp', {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
      });
      assert.equal(blocked.status, 503);
    } finally {
      await wildcardSrv.close();
    }

    process.env.NODE_ENV = 'production';
    const prodLoopbackSrv = await startTestServer('127.0.0.1');
    try {
      const blockedProd = await mcpPost(prodLoopbackSrv.baseUrl, '/ops/mcp', {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/list',
      });
      assert.equal(blockedProd.status, 503);
    } finally {
      await prodLoopbackSrv.close();
    }
  });
});

test('server refuses to start in production when MCP_AUTH_TOKEN is unset, empty, or whitespace', async () => {
  for (const tokenValue of [undefined, '', '   ']) {
    const childEnv = { ...process.env, NODE_ENV: 'production', PORT: '0' };
    if (tokenValue === undefined) delete childEnv.MCP_AUTH_TOKEN;
    else childEnv.MCP_AUTH_TOKEN = tokenValue;

    await assert.rejects(
      () => execFileAsync(process.execPath, [SERVER_PATH], { env: childEnv, timeout: 5000 }),
      (err) => {
        assert.notEqual(err.code, 0);
        assert.match(err.stderr || '', /MCP_AUTH_TOKEN/);
        return true;
      },
    );
  }
});

test('MCP endpoints enforce Bearer / X-API-Key authentication', async () => {
  await withSavedEnv(async () => {
    process.env.MCP_AUTH_TOKEN = 'test-secret-token';
    const srv = await startTestServer();
    try {
      const unauth = await mcpPost(srv.baseUrl, '/analytics/mcp', {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      });
      assert.equal(unauth.status, 401);

      const wrong = await mcpPost(
        srv.baseUrl,
        '/analytics/mcp',
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        { Authorization: 'Bearer wrong-token' },
      );
      assert.equal(wrong.status, 401);

      const okBearer = await mcpPost(
        srv.baseUrl,
        '/analytics/mcp',
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { Authorization: 'Bearer test-secret-token' },
      );
      assert.equal(okBearer.status, 200);
      assert.ok(Array.isArray(okBearer.json.result?.tools));
      assert.ok(okBearer.json.result.tools.some((t) => t.name === 'ga4_run_report'));

      const okApiKey = await mcpPost(
        srv.baseUrl,
        '/gas/mcp',
        { jsonrpc: '2.0', id: 3, method: 'tools/list' },
        { 'X-API-Key': 'test-secret-token' },
      );
      assert.equal(okApiKey.status, 200);
      assert.ok(okApiKey.json.result.tools.some((t) => t.name === 'gas_create_version_and_deploy'));
    } finally {
      await srv.close();
    }
  });
});

test('All 5 MCP endpoints expose their expected tool sets', async () => {
  await withSavedEnv(async () => {
    process.env.MCP_AUTH_TOKEN = 'test-secret-token';
    const srv = await startTestServer();
    const auth = { Authorization: 'Bearer test-secret-token' };
    const expected = {
      '/analytics/mcp': [
        'ga4_get_property_summary',
        'ga4_run_report',
        'ga4_get_realtime_report',
        'ga4_get_yearly_funnel',
        'ga4_list_key_events_and_dimensions',
        'audit_yearly_site',
        'gsc_list_sites',
        'gsc_query_analytics',
        'gsc_inspect_url',
      ],
      '/gas/mcp': [
        'gas_get_project_info',
        'gas_list_deployments',
        'gas_list_versions',
        'gas_list_processes',
        'gas_read_cloud_logs',
        'gas_create_version_and_deploy',
        'gas_trigger_gated_deploy',
      ],
      '/cws/mcp': [
        'cws_get_live_store_listing',
        'cws_get_item_status',
        'cws_upload_from_github_artifact',
        'cws_publish_item',
        'cws_trigger_gated_deploy',
      ],
      '/gwm/mcp': [
        'gwm_check_live_listing',
        'gwm_audit_listing_readiness',
        'gwm_sync_addon_deployment',
        'gwm_get_marketplace_analytics',
      ],
      '/ops/mcp': [
        'github_list_workflow_runs',
        'github_get_run_jobs',
        'github_check_deploy_secrets',
        'github_trigger_deploy_workflow',
        'check_external_urls',
      ],
    };
    try {
      let totalTools = 0;
      for (const [endpoint, expectedTools] of Object.entries(expected)) {
        const res = await mcpPost(
          srv.baseUrl,
          endpoint,
          { jsonrpc: '2.0', id: 10, method: 'tools/list' },
          auth,
        );
        assert.equal(res.status, 200, `${endpoint} returned ${res.status}`);
        const tools = res.json.result?.tools || [];
        totalTools += tools.length;
        const names = tools.map((t) => t.name);
        assert.deepEqual(
          [...names].sort(),
          [...expectedTools].sort(),
          `Unexpected tool inventory on ${endpoint}: ${names.join(', ')}`,
        );
        for (const tool of tools) {
          assert.equal(
            typeof tool.description,
            'string',
            `${endpoint}:${tool.name} should have a string description`,
          );
          assert.ok(
            tool.description.trim().length > 0,
            `${endpoint}:${tool.name} should have a non-empty description`,
          );
          assert.equal(
            typeof tool.inputSchema,
            'object',
            `${endpoint}:${tool.name} should have an object inputSchema`,
          );
          assert.notEqual(
            tool.inputSchema,
            null,
            `${endpoint}:${tool.name} should have a non-null inputSchema`,
          );
          assert.equal(
            tool.inputSchema.type,
            'object',
            `${endpoint}:${tool.name} inputSchema.type should be 'object'`,
          );
        }
      }
      assert.equal(totalTools, 30, `Expected 30 total tools across all 5 endpoints, got ${totalTools}`);
    } finally {
      await srv.close();
    }
  });
});

test('cws_publish_item defaults to safe dry-run preview without executing mutations', async () => {
  await withSavedEnv(async () => {
    process.env.MCP_AUTH_TOKEN = 'test-secret-token';
    const srv = await startTestServer();
    try {
      const res = await mcpPost(
        srv.baseUrl,
        '/cws/mcp',
        {
          jsonrpc: '2.0',
          id: 20,
          method: 'tools/call',
          params: { name: 'cws_publish_item', arguments: {} },
        },
        { Authorization: 'Bearer test-secret-token' },
      );
      assert.equal(res.status, 200);
      const payload = JSON.parse(res.json.result.content[0].text);
      assert.equal(payload.dryRun, true);
      assert.equal(payload.published, false);
      assert.equal(payload.target, 'trustedTesters');
    } finally {
      await srv.close();
    }
  });
});

function sendChunkedPost(baseUrl, routePath, chunks, headers = {}) {
  const url = new URL(routePath, baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Transfer-Encoding': 'chunked',
          ...headers,
        },
      },
      (res) => {
        const resChunks = [];
        res.on('data', (chunk) => resChunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(resChunks).toString('utf8');
          resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null });
        });
      },
    );

    req.on('error', (err) => {
      // Ignore write errors if the server already rejected and closed the connection after 413
      if (req.res) return;
      reject(err);
    });

    (async () => {
      for (const chunk of chunks) {
        if (req.destroyed || req.writableEnded) break;
        req.write(chunk);
        await new Promise((r) => setImmediate(r));
      }
      if (!req.destroyed && !req.writableEnded) {
        req.end();
      }
    })();
  });
}

test('Oversized Content-Length bodies return HTTP 413 across all 5 MCP routes', async () => {
  await withSavedEnv(async () => {
    process.env.MCP_AUTH_TOKEN = 'test-secret-token';
    delete process.env.MCP_MAX_BODY_BYTES;
    const srv = await startTestServer();
    const baseJson = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const oversized5MiB =
      ' '.repeat(5 * 1024 * 1024 - Buffer.byteLength(baseJson, 'utf8')) + baseJson;
    const oversizedOver1MiB =
      ' '.repeat(1024 * 1024 + 64 - Buffer.byteLength(baseJson, 'utf8')) + baseJson;

    try {
      // Verify the exact 5 MiB regression scenario on /ops/mcp
      const opsRes = await fetch(`${srv.baseUrl}/ops/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: 'Bearer test-secret-token',
        },
        body: oversized5MiB,
      });
      assert.equal(opsRes.status, 413);
      const opsJson = await opsRes.json();
      assert.equal(opsJson.jsonrpc, '2.0');
      assert.equal(opsJson.error.code, -32000);
      assert.match(opsJson.error.message, /Payload too large/i);

      // Verify all 5 MCP routes reject payloads over 1 MiB
      for (const route of ALL_MCP_ROUTES) {
        const res = await fetch(`${srv.baseUrl}${route}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: 'Bearer test-secret-token',
          },
          body: oversizedOver1MiB,
        });
        assert.equal(res.status, 413, `${route} returned ${res.status}`);
        const json = await res.json();
        assert.equal(json.jsonrpc, '2.0');
        assert.equal(json.error.code, -32000);
      }
    } finally {
      await srv.close();
    }
  });
});

test('Oversized chunked transfer-encoded bodies without Content-Length return HTTP 413', async () => {
  await withSavedEnv(async () => {
    process.env.MCP_AUTH_TOKEN = 'test-secret-token';
    delete process.env.MCP_MAX_BODY_BYTES;
    const srv = await startTestServer();
    const baseJson = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    // 18 x 64 KiB = 1.125 MiB (> 1 MiB default limit)
    const chunk64KiB = ' '.repeat(64 * 1024);
    const chunks = Array.from({ length: 18 }, () => chunk64KiB);
    chunks.push(baseJson);

    try {
      const res = await sendChunkedPost(srv.baseUrl, '/ops/mcp', chunks, {
        Authorization: 'Bearer test-secret-token',
      });
      assert.equal(res.status, 413);
      assert.equal(res.json.jsonrpc, '2.0');
      assert.equal(res.json.error.code, -32000);
      assert.match(res.json.error.message, /Payload too large/i);
    } finally {
      await srv.close();
    }
  });
});

test('Normal requests under cap succeed and malformed JSON under cap returns HTTP 400', async () => {
  await withSavedEnv(async () => {
    process.env.MCP_AUTH_TOKEN = 'test-secret-token';
    const prevLimit = process.env.MCP_MAX_BODY_BYTES;
    process.env.MCP_MAX_BODY_BYTES = '256';
    const srv = await startTestServer();
    const auth = { Authorization: 'Bearer test-secret-token' };

    try {
      // Valid JSON-RPC request under custom 256-byte limit succeeds
      const okRes = await mcpPost(
        srv.baseUrl,
        '/ops/mcp',
        { jsonrpc: '2.0', id: 30, method: 'tools/list' },
        auth,
      );
      assert.equal(okRes.status, 200);
      assert.ok(Array.isArray(okRes.json.result?.tools));

      // Malformed JSON under custom limit still returns HTTP 400 (-32700)
      const badJsonRes = await fetch(`${srv.baseUrl}/ops/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...auth,
        },
        body: '{"jsonrpc": "2.0", invalid',
      });
      assert.equal(badJsonRes.status, 400);
      const badJson = await badJsonRes.json();
      assert.equal(badJson.error.code, -32700);

      // Payload exceeding custom 256-byte limit returns HTTP 413
      const overCustomRes = await fetch(`${srv.baseUrl}/ops/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...auth,
        },
        body: ' '.repeat(300) + JSON.stringify({ jsonrpc: '2.0', id: 31, method: 'tools/list' }),
      });
      assert.equal(overCustomRes.status, 413);
    } finally {
      if (prevLimit === undefined) {
        delete process.env.MCP_MAX_BODY_BYTES;
      } else {
        process.env.MCP_MAX_BODY_BYTES = prevLimit;
      }
      await srv.close();
    }
  });
});

test('createAppServer configures explicit HTTP server timeouts', () => {
  const server = createAppServer();
  assert.equal(typeof server.keepAliveTimeout, 'number');
  assert.equal(typeof server.headersTimeout, 'number');
  assert.equal(typeof server.requestTimeout, 'number');
  assert.ok(server.keepAliveTimeout > 0);
  assert.ok(server.headersTimeout > server.keepAliveTimeout);
  assert.ok(server.requestTimeout >= server.headersTimeout);
});

test('audit_yearly_site and check_external_urls block loopback and metadata URLs with zero requests sent', async () => {
  await withSavedEnv(async () => {
    process.env.MCP_AUTH_TOKEN = 'test-secret-token';
    let markerHits = 0;
    const markerServer = http.createServer((_req, res) => {
      markerHits += 1;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<html><head><title>INTERNAL_SECRET_MARKER</title></head><body>secret</body></html>');
    });
    await new Promise((resolve) => markerServer.listen(0, '127.0.0.1', resolve));
    const markerPort = markerServer.address().port;

    const srv = await startTestServer();
    const auth = { Authorization: 'Bearer test-secret-token' };

    try {
      const blockedTargets = [
        `http://127.0.0.1:${markerPort}/internal-probe`,
        'https://127.0.0.1/internal-probe',
        'http://169.254.169.254/latest/meta-data/',
        'https://169.254.169.254/latest/meta-data/',
        'https://metadata.google.internal/computeMetadata/v1/',
      ];

      for (const targetUrl of blockedTargets) {
        const auditRes = await mcpPost(
          srv.baseUrl,
          '/analytics/mcp',
          {
            jsonrpc: '2.0',
            id: 30,
            method: 'tools/call',
            params: { name: 'audit_yearly_site', arguments: { paths: [targetUrl] } },
          },
          auth,
        );
        const auditStr = JSON.stringify(auditRes.json);
        assert.equal(
          auditStr.includes('INTERNAL_SECRET_MARKER'),
          false,
          `audit_yearly_site leaked marker for ${targetUrl}`,
        );
        assert.ok(
          auditRes.json.error || auditRes.json.result?.isError === true,
          `Expected audit_yearly_site to return an error for ${targetUrl}, got: ${auditStr}`,
        );

        const checkRes = await mcpPost(
          srv.baseUrl,
          '/ops/mcp',
          {
            jsonrpc: '2.0',
            id: 31,
            method: 'tools/call',
            params: { name: 'check_external_urls', arguments: { urls: [targetUrl] } },
          },
          auth,
        );
        const checkStr = JSON.stringify(checkRes.json);
        assert.equal(
          checkStr.includes('INTERNAL_SECRET_MARKER'),
          false,
          `check_external_urls leaked marker for ${targetUrl}`,
        );
        assert.ok(
          checkRes.json.error || checkRes.json.result?.isError === true,
          `Expected check_external_urls to return an error for ${targetUrl}, got: ${checkStr}`,
        );
      }

      assert.equal(
        markerHits,
        0,
        `Expected 0 requests to loopback marker server, got ${markerHits}`,
      );
    } finally {
      await srv.close();
      await new Promise((resolve) => markerServer.close(resolve));
    }
  });
});

test('cws_upload_from_github_artifact skips newer pull_request runs and uploads verified main release', async () => {
  process.env.MCP_AUTH_TOKEN = 'test-secret-token';
  const auth = { Authorization: 'Bearer test-secret-token' };
  const releaseArtifact = buildReleaseArtifactZip({
    innerBytes: Buffer.from('PK\x03\x04MAIN_RELEASE_9000'),
  });
  const prArtifact = buildReleaseArtifactZip({
    innerBytes: Buffer.from('PK\x03\x04UNTRUSTED_PR_9001'),
  });

  const uploadedBodies = [];
  const requestedUrls = [];

  await withMockedExternalFetch(
    async (url, init) => {
      requestedUrls.push(url);
      if (url.includes('/actions/workflows/deploy.yml/runs')) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 9001,
                name: 'Deploy',
                event: 'pull_request',
                head_branch: 'untrusted-pr-branch',
                head_sha: 'badc0ffee1234567',
                status: 'completed',
                conclusion: 'success',
                created_at: '2026-12-30T10:00:00Z',
                updated_at: '2026-12-30T10:05:00Z',
                html_url: 'https://github.com/shahakz11/yearly-app/actions/runs/9001',
              },
              {
                id: 9000,
                name: 'Deploy',
                event: 'push',
                head_branch: 'main',
                head_sha: 'deadbeef87654321',
                status: 'completed',
                conclusion: 'success',
                created_at: '2026-12-30T09:00:00Z',
                updated_at: '2026-12-30T09:05:00Z',
                html_url: 'https://github.com/shahakz11/yearly-app/actions/runs/9000',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/actions/runs/9001/artifacts')) {
        return new Response(
          JSON.stringify({
            artifacts: [
              {
                id: 5001,
                name: 'yearly-extension-verify-9001-1',
                expired: false,
                size_in_bytes: prArtifact.zipBuffer.length,
                created_at: '2026-12-30T10:04:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/actions/runs/9000/artifacts')) {
        return new Response(
          JSON.stringify({
            artifacts: [
              {
                id: 5000,
                name: 'yearly-extension-release-deadbeef87654321',
                expired: false,
                size_in_bytes: releaseArtifact.zipBuffer.length,
                created_at: '2026-12-30T09:04:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/actions/artifacts/5000/zip')) {
        return new Response(releaseArtifact.zipBuffer, { status: 200 });
      }
      if (url.endsWith('/actions/artifacts/5001/zip')) {
        return new Response(prArtifact.zipBuffer, { status: 200 });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'mock-cws-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://www.googleapis.com/upload/chromewebstore/v1.1/items/testext1234567890') {
        assert.equal(init.method, 'PUT');
        uploadedBodies.push(Buffer.from(init.body));
        return new Response(JSON.stringify({ uploadState: 'SUCCESS' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    },
    async () => {
      const srv = await startTestServer();
      try {
        const dryRes = await mcpPost(
          srv.baseUrl,
          '/cws/mcp',
          {
            jsonrpc: '2.0',
            id: 30,
            method: 'tools/call',
            params: { name: 'cws_upload_from_github_artifact', arguments: {} },
          },
          auth,
        );
        assert.equal(dryRes.status, 200);
        assert.equal(dryRes.json.result.isError, undefined);
        const dryPayload = JSON.parse(dryRes.json.result.content[0].text);
        assert.equal(dryPayload.dryRun, true);
        assert.equal(dryPayload.runId, 9000);
        assert.equal(dryPayload.branch, 'main');
        assert.equal(dryPayload.event, 'push');
        assert.equal(dryPayload.sha, 'deadbeef');
        assert.equal(dryPayload.artifact.name, 'yearly-extension-release-deadbeef87654321');
        assert.ok(
          requestedUrls.some(
            (u) => u.includes('/actions/workflows/deploy.yml/runs') && u.includes('branch=main'),
          ),
        );

        const uploadRes = await mcpPost(
          srv.baseUrl,
          '/cws/mcp',
          {
            jsonrpc: '2.0',
            id: 31,
            method: 'tools/call',
            params: {
              name: 'cws_upload_from_github_artifact',
              arguments: { dry_run: false, confirm: true },
            },
          },
          auth,
        );
        assert.equal(uploadRes.status, 200);
        assert.equal(uploadRes.json.result.isError, undefined);
        const uploadPayload = JSON.parse(uploadRes.json.result.content[0].text);
        assert.equal(uploadPayload.uploaded, true);
        assert.equal(uploadPayload.runId, 9000);
        assert.equal(uploadPayload.sha256, releaseArtifact.digest);
        assert.equal(uploadedBodies.length, 1);
        assert.deepEqual(uploadedBodies[0], releaseArtifact.innerBytes);
      } finally {
        await srv.close();
      }
    },
  );
});

test('cws_upload_from_github_artifact rejects explicit pull_request run_id and non-main workflow_dispatch, but allows main workflow_dispatch', async () => {
  process.env.MCP_AUTH_TOKEN = 'test-secret-token';
  const auth = { Authorization: 'Bearer test-secret-token' };
  const releaseArtifact = buildReleaseArtifactZip();
  let cwsUploadCalled = false;

  const runsById = {
    9001: {
      id: 9001,
      name: 'Deploy',
      event: 'pull_request',
      head_branch: 'untrusted-pr-branch',
      head_sha: 'badc0ffee1234567',
      status: 'completed',
      conclusion: 'success',
    },
    9002: {
      id: 9002,
      name: 'Deploy',
      event: 'workflow_dispatch',
      head_branch: 'feature-branch',
      head_sha: 'feedface12345678',
      status: 'completed',
      conclusion: 'success',
    },
    9003: {
      id: 9003,
      name: 'Deploy',
      event: 'workflow_dispatch',
      head_branch: 'main',
      head_sha: 'cafebabe87654321',
      status: 'completed',
      conclusion: 'success',
    },
  };

  await withMockedExternalFetch(
    async (url) => {
      const runMatch = url.match(/\/actions\/runs\/(\d+)$/);
      if (runMatch) {
        const run = runsById[Number(runMatch[1])];
        return new Response(JSON.stringify(run), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/actions/runs/9003/artifacts')) {
        return new Response(
          JSON.stringify({
            artifacts: [
              {
                id: 5003,
                name: 'yearly-extension-release-cafebabe87654321',
                expired: false,
                size_in_bytes: releaseArtifact.zipBuffer.length,
                created_at: '2026-12-30T11:00:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/upload/chromewebstore/')) {
        cwsUploadCalled = true;
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    },
    async () => {
      const srv = await startTestServer();
      try {
        const prRes = await mcpPost(
          srv.baseUrl,
          '/cws/mcp',
          {
            jsonrpc: '2.0',
            id: 40,
            method: 'tools/call',
            params: {
              name: 'cws_upload_from_github_artifact',
              arguments: { run_id: 9001, dry_run: false, confirm: true },
            },
          },
          auth,
        );
        assert.equal(prRes.status, 200);
        assert.equal(prRes.json.result.isError, true);
        assert.match(prRes.json.result.content[0].text, /not a verified main release run/i);

        const nonMainDispatchRes = await mcpPost(
          srv.baseUrl,
          '/cws/mcp',
          {
            jsonrpc: '2.0',
            id: 41,
            method: 'tools/call',
            params: {
              name: 'cws_upload_from_github_artifact',
              arguments: { run_id: 9002, dry_run: true },
            },
          },
          auth,
        );
        assert.equal(nonMainDispatchRes.status, 200);
        assert.equal(nonMainDispatchRes.json.result.isError, true);
        assert.match(
          nonMainDispatchRes.json.result.content[0].text,
          /not a verified main release run/i,
        );

        const mainDispatchRes = await mcpPost(
          srv.baseUrl,
          '/cws/mcp',
          {
            jsonrpc: '2.0',
            id: 42,
            method: 'tools/call',
            params: {
              name: 'cws_upload_from_github_artifact',
              arguments: { run_id: 9003, dry_run: true },
            },
          },
          auth,
        );
        assert.equal(mainDispatchRes.status, 200);
        assert.equal(mainDispatchRes.json.result.isError, undefined);
        const payload = JSON.parse(mainDispatchRes.json.result.content[0].text);
        assert.equal(payload.runId, 9003);
        assert.equal(payload.branch, 'main');
        assert.equal(payload.event, 'workflow_dispatch');
        assert.equal(payload.sha, 'cafebabe');
        assert.equal(cwsUploadCalled, false);
      } finally {
        await srv.close();
      }
    },
  );
});

test('cws_upload_from_github_artifact rejects tampered or missing SHA-256 checksums before uploading', async () => {
  process.env.MCP_AUTH_TOKEN = 'test-secret-token';
  const auth = { Authorization: 'Bearer test-secret-token' };
  const tamperedArtifact = buildReleaseArtifactZip({
    shaOverride: `${'0'.repeat(64)}  yearly-extension-v1.0.9.zip\n`,
  });
  const missingShaArtifact = buildReleaseArtifactZip({ omitSha: true });
  let cwsUploadCalled = false;

  await withMockedExternalFetch(
    async (url) => {
      if (url.endsWith('/actions/runs/9100') || url.endsWith('/actions/runs/9101')) {
        const id = url.endsWith('/9100') ? 9100 : 9101;
        return new Response(
          JSON.stringify({
            id,
            name: 'Deploy',
            event: 'push',
            head_branch: 'main',
            head_sha: '1111222233334444',
            status: 'completed',
            conclusion: 'success',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/actions/runs/9100/artifacts')) {
        return new Response(
          JSON.stringify({
            artifacts: [
              { id: 6100, name: 'yearly-extension-release-11112222', expired: false },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/actions/runs/9101/artifacts')) {
        return new Response(
          JSON.stringify({
            artifacts: [
              { id: 6101, name: 'yearly-extension-release-11112222', expired: false },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/actions/artifacts/6100/zip')) {
        return new Response(tamperedArtifact.zipBuffer, { status: 200 });
      }
      if (url.endsWith('/actions/artifacts/6101/zip')) {
        return new Response(missingShaArtifact.zipBuffer, { status: 200 });
      }
      if (url.includes('/upload/chromewebstore/')) {
        cwsUploadCalled = true;
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    },
    async () => {
      const srv = await startTestServer();
      try {
        const tamperedRes = await mcpPost(
          srv.baseUrl,
          '/cws/mcp',
          {
            jsonrpc: '2.0',
            id: 50,
            method: 'tools/call',
            params: {
              name: 'cws_upload_from_github_artifact',
              arguments: { run_id: 9100, dry_run: false, confirm: true },
            },
          },
          auth,
        );
        assert.equal(tamperedRes.status, 200);
        assert.equal(tamperedRes.json.result.isError, true);
        assert.match(tamperedRes.json.result.content[0].text, /SHA-256 checksum mismatch/i);

        const missingRes = await mcpPost(
          srv.baseUrl,
          '/cws/mcp',
          {
            jsonrpc: '2.0',
            id: 51,
            method: 'tools/call',
            params: {
              name: 'cws_upload_from_github_artifact',
              arguments: { run_id: 9101, dry_run: false, confirm: true },
            },
          },
          auth,
        );
        assert.equal(missingRes.status, 200);
        assert.equal(missingRes.json.result.isError, true);
        assert.match(missingRes.json.result.content[0].text, /missing required SHA-256/i);
        assert.equal(cwsUploadCalled, false);
      } finally {
        await srv.close();
      }
    },
  );
});

test('extractZipEntries enforces decompression size bounds, entry count caps, and offset validation', async () => {
  // 1. Oversized deflated entry (zip bomb) rejected by default 50 MiB limit
  const bombPayload = Buffer.alloc(52 * 1024 * 1024, 0);
  const bombZip = buildZipBuffer([{ name: 'bomb.bin', data: bombPayload, method: 8 }]);
  await assert.rejects(
    () => extractZipEntries(bombZip),
    /exceeds maximum decompressed size/i,
  );

  // 2. Oversized deflated entry rejected by custom limit
  const smallZip = buildZipBuffer([{ name: 'big.txt', data: Buffer.alloc(4096, 65), method: 8 }]);
  await assert.rejects(
    () => extractZipEntries(smallZip, { maxTotalBytes: 1024 }),
    /exceeds maximum decompressed size/i,
  );

  // 3. Entry count cap enforced
  const manyEntries = Array.from({ length: 5 }, (_, idx) => ({
    name: `file-${idx}.txt`,
    data: 'ok',
    method: 0,
  }));
  const manyZip = buildZipBuffer(manyEntries);
  await assert.rejects(
    () => extractZipEntries(manyZip, { maxEntries: 3 }),
    /exceeds maximum allowed entry count/i,
  );

  // 4. Out-of-bounds central directory offset rejected cleanly
  const badCdZip = Buffer.from(smallZip);
  const eocdOffset = badCdZip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  badCdZip.writeUInt32LE(badCdZip.length + 100, eocdOffset + 16);
  await assert.rejects(
    () => extractZipEntries(badCdZip),
    /central directory bounds exceed archive size/i,
  );
});

test('extractZipEntries keeps the event loop and /health responsive while inflating a large archive', async () => {
  // Build a 40 MiB semi-compressible deflated archive so inflation takes >100ms
  // on the libuv threadpool, allowing timers and concurrent HTTP probes to run.
  const payloadBytes = 40 * 1024 * 1024;
  const payload = Buffer.allocUnsafe(payloadBytes);
  const block = crypto.randomBytes(4096);
  for (let i = 0; i < payloadBytes; i += 4096) {
    block.copy(payload, i, 0, Math.min(4096, payloadBytes - i));
    payload[i] = (i >>> 12) & 0xff;
  }
  const largeZip = buildZipBuffer([{ name: 'release-bundle.bin', data: payload, method: 8 }]);

  const srv = await startTestServer();
  try {
    // Warm up /health so TCP/HTTP initialization does not skew latency
    const warmupRes = await fetch(`${srv.baseUrl}/health`);
    assert.equal(warmupRes.status, 200);
    await warmupRes.text();

    let ticksDuringExtract = 0;
    let lastTick = performance.now();
    let maxTimerGapMs = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      maxTimerGapMs = Math.max(maxTimerGapMs, now - lastTick);
      lastTick = now;
      ticksDuringExtract += 1;
    }, 5);

    try {
      const extractPromise = extractZipEntries(largeZip);

      // Issue a concurrent /health probe while DEFLATE inflation is in flight
      const healthStart = performance.now();
      const healthRes = await fetch(`${srv.baseUrl}/health`);
      assert.equal(healthRes.status, 200);
      await healthRes.text();
      const healthLatencyMs = performance.now() - healthStart;

      const entries = await extractPromise;
      const observedTicks = ticksDuringExtract;

      assert.equal(entries.length, 1);
      assert.equal(entries[0].name, 'release-bundle.bin');
      assert.equal(entries[0].data.length, payloadBytes);
      assert.equal(entries[0].data[0], payload[0]);
      assert.equal(entries[0].data[payloadBytes - 1], payload[payloadBytes - 1]);
      assert.ok(
        observedTicks >= 3,
        `Expected timer callbacks to fire during async ZIP inflation, got ${observedTicks} ticks`,
      );
      assert.ok(
        healthLatencyMs < 100,
        `Expected concurrent GET /health to stay responsive (<100ms), got ${healthLatencyMs.toFixed(1)}ms`,
      );
      assert.ok(
        maxTimerGapMs < 100,
        `Expected event loop not to stall during async ZIP inflation (<100ms gap), got ${maxTimerGapMs.toFixed(1)}ms`,
      );
    } finally {
      clearInterval(timer);
    }
  } finally {
    await srv.close();
  }
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('mapWithConcurrency caps peak concurrency and preserves exact input order', async () => {
  assert.deepEqual(await mapWithConcurrency([], 4, async (x) => x), []);

  let inFlight = 0;
  let peak = 0;
  const items = [40, 10, 30, 5, 25, 15, 20];
  const output = await mapWithConcurrency(items, 3, async (ms, idx) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await delay(ms);
    inFlight -= 1;
    return `${idx}:${ms}`;
  });

  assert.equal(peak, 3);
  assert.deepEqual(output, ['0:40', '1:10', '2:30', '3:5', '4:25', '5:15', '6:20']);
});

test('checkExternalUrls runs 20 mocked 100ms URLs in <600ms with peak concurrency <= 5 and exact input order', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  let inFlight = 0;
  let peak = 0;

  const mockFetch = async (url) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    try {
      await delay(100);
      return new Response('ok', { status: 200 });
    } finally {
      inFlight -= 1;
    }
  };

  const urls = Array.from({ length: 20 }, (_, i) => `https://example.com/link-${i}`);
  const start = performance.now();
  const res = await checkExternalUrls(urls, { dnsLookup: publicDns, fetchImpl: mockFetch });
  const elapsedMs = performance.now() - start;

  assert.equal(res.results.length, 20);
  assert.ok(elapsedMs < 600, `Expected <600ms for 20x100ms URLs at concurrency 5, got ${elapsedMs.toFixed(1)}ms`);
  assert.ok(peak > 1 && peak <= 5, `Expected peak concurrency in (1..5], got ${peak}`);
  assert.deepEqual(
    res.results.map((r) => r.url),
    urls,
  );
  assert.ok(res.results.every((r) => r.ok === true && r.status === 200));
});

test('checkExternalUrls defaults to HEAD, falls back once to GET on 405/501, and does not retry on 403/404/500', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  const requests = [];
  let cancelledFallbackBodies = 0;

  const mockFetch = async (url, init) => {
    requests.push({ url, method: init.method });
    const pathname = new URL(url).pathname;

    if (pathname === '/ok') {
      return new Response(null, { status: 200 });
    }
    if (pathname === '/method-not-allowed') {
      if (init.method === 'HEAD') {
        return new Response(null, { status: 405 });
      }
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('full-html-body-405'));
        },
        cancel() {
          cancelledFallbackBodies += 1;
        },
      });
      return new Response(stream, { status: 200 });
    }
    if (pathname === '/not-implemented') {
      if (init.method === 'HEAD') {
        return new Response(null, { status: 501 });
      }
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('full-html-body-501'));
        },
        cancel() {
          cancelledFallbackBodies += 1;
        },
      });
      return new Response(stream, { status: 200 });
    }
    if (pathname === '/forbidden') {
      return new Response(null, { status: 403 });
    }
    if (pathname === '/not-found') {
      return new Response(null, { status: 404 });
    }
    if (pathname === '/server-error') {
      return new Response(null, { status: 500 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const urls = [
    'https://example.com/ok',
    'https://example.com/method-not-allowed',
    'https://example.com/not-implemented',
    'https://example.com/forbidden',
    'https://example.com/not-found',
    'https://example.com/server-error',
  ];

  const res = await checkExternalUrls(urls, { dnsLookup: publicDns, fetchImpl: mockFetch });
  assert.equal(typeof res.checkedAtUtc, 'string');
  assert.equal(res.results.length, 6);

  assert.equal(res.results[0].status, 200);
  assert.equal(res.results[0].ok, true);
  assert.equal(res.results[1].status, 200);
  assert.equal(res.results[1].ok, true);
  assert.equal(res.results[2].status, 200);
  assert.equal(res.results[2].ok, true);
  assert.equal(res.results[3].status, 403);
  assert.equal(res.results[3].ok, false);
  assert.equal(res.results[4].status, 404);
  assert.equal(res.results[4].ok, false);
  assert.equal(res.results[5].status, 500);
  assert.equal(res.results[5].ok, false);

  const methodsByPath = (pathname) =>
    requests.filter((r) => new URL(r.url).pathname === pathname).map((r) => r.method);

  assert.deepEqual(methodsByPath('/ok'), ['HEAD']);
  assert.deepEqual(methodsByPath('/method-not-allowed'), ['HEAD', 'GET']);
  assert.deepEqual(methodsByPath('/not-implemented'), ['HEAD', 'GET']);
  assert.deepEqual(methodsByPath('/forbidden'), ['HEAD']);
  assert.deepEqual(methodsByPath('/not-found'), ['HEAD']);
  assert.deepEqual(methodsByPath('/server-error'), ['HEAD']);
  assert.equal(cancelledFallbackBodies, 2);
});

test('checkExternalUrls preserves explicit caller fetchOptions.method without triggering fallback retries', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  const seen = [];

  const mockFetch = async (url, init) => {
    seen.push({ url, method: init.method });
    return new Response(null, { status: 405 });
  };

  const explicitHead = await checkExternalUrls(['https://example.com/only-head'], {
    method: 'HEAD',
    dnsLookup: publicDns,
    fetchImpl: mockFetch,
  });
  assert.equal(explicitHead.results[0].status, 405);
  assert.equal(explicitHead.results[0].ok, false);
  assert.deepEqual(
    seen.filter((r) => r.url.endsWith('/only-head')).map((r) => r.method),
    ['HEAD'],
  );

  const explicitGet = await checkExternalUrls(['https://example.com/only-get'], {
    method: 'GET',
    dnsLookup: publicDns,
    fetchImpl: mockFetch,
  });
  assert.equal(explicitGet.results[0].status, 405);
  assert.equal(explicitGet.results[0].ok, false);
  assert.deepEqual(
    seen.filter((r) => r.url.endsWith('/only-get')).map((r) => r.method),
    ['GET'],
  );
});

test('checkExternalUrls preserves HEAD across 301, 302, 307, and 308 redirects and reports exact finalUrl', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  const seen = [];

  const mockFetch = async (url, init) => {
    seen.push({ url, method: init.method });
    const pathname = new URL(url).pathname;
    if (pathname === '/r301') {
      return new Response(null, { status: 301, headers: { location: 'https://example.com/r302' } });
    }
    if (pathname === '/r302') {
      return new Response(null, { status: 302, headers: { location: 'https://example.com/r307' } });
    }
    if (pathname === '/r307') {
      return new Response(null, { status: 307, headers: { location: 'https://example.com/r308' } });
    }
    if (pathname === '/r308') {
      return new Response(null, { status: 308, headers: { location: 'https://example.com/final' } });
    }
    if (pathname === '/final') {
      return new Response(null, { status: 200 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const res = await checkExternalUrls(['https://example.com/r301'], {
    dnsLookup: publicDns,
    fetchImpl: mockFetch,
  });

  assert.equal(res.results.length, 1);
  assert.equal(res.results[0].status, 200);
  assert.equal(res.results[0].ok, true);
  assert.equal(res.results[0].finalUrl, 'https://example.com/final');
  assert.equal(seen.length, 5);
  assert.ok(
    seen.every((r) => r.method === 'HEAD'),
    `Expected all redirect hops to remain HEAD, got: ${seen.map((r) => r.method).join(', ')}`,
  );
});

test('checkExternalUrls spans latencyMs across HEAD + GET fallback and caps fallback timeout to remaining budget', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];

  // 1. Both HEAD (50ms -> 405) and GET (50ms -> 200) fit within 300ms budget; latencyMs covers both
  const mockWithinBudget = async (_url, init) => {
    await delay(50);
    if (init.method === 'HEAD') {
      return new Response(null, { status: 405 });
    }
    return new Response('ok', { status: 200 });
  };

  const okRes = await checkExternalUrls(['https://example.com/fallback-timing'], {
    timeoutMs: 300,
    dnsLookup: publicDns,
    fetchImpl: mockWithinBudget,
  });
  assert.equal(okRes.results[0].status, 200);
  assert.equal(okRes.results[0].ok, true);
  assert.ok(
    okRes.results[0].latencyMs >= 90,
    `Expected latencyMs to cover both HEAD and GET (~100ms), got ${okRes.results[0].latencyMs}ms`,
  );

  // 2. HEAD consumes 90ms of a 140ms budget; GET fallback waits 200ms and must abort via remaining ~50ms signal
  const mockOverBudget = async (_url, init) => {
    if (init.method === 'HEAD') {
      await delay(90);
      return new Response(null, { status: 405 });
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response('late', { status: 200 })), 250);
      init.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        reject(init.signal.reason || Object.assign(new Error('Aborted'), { name: 'TimeoutError' }));
      });
    });
  };

  const start = performance.now();
  const timeoutRes = await checkExternalUrls(['https://example.com/fallback-timeout'], {
    timeoutMs: 140,
    dnsLookup: publicDns,
    fetchImpl: mockOverBudget,
  });
  const wallMs = performance.now() - start;

  assert.equal(timeoutRes.results[0].ok, false);
  assert.equal(timeoutRes.results[0].blocked, false);
  assert.match(timeoutRes.results[0].error || '', /timed out/i);
  assert.ok(
    wallMs < 230,
    `Expected fallback timeout to be capped to remaining per-URL budget (<230ms), took ${wallMs.toFixed(1)}ms`,
  );
});

test('checkExternalUrls transfers zero body bytes and allocates zero decompression streams over gzipped HTTPS', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-mcp-head-tls-'));
  const keyPath = path.join(tempDir, 'key.pem');
  const certPath = path.join(tempDir, 'cert.pem');
  let key;
  let cert;
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certPath,
        '-days',
        '1',
        '-subj',
        '/CN=yearly.click',
        '-addext',
        'subjectAltName=DNS:yearly.click',
      ],
      { stdio: 'ignore' },
    );
    key = fs.readFileSync(keyPath);
    cert = fs.readFileSync(certPath);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  const gzippedBody = zlib.gzipSync(
    Buffer.from('<html><head><title>Yearly</title></head><body>' + '<p>payload</p>'.repeat(120) + '</body></html>'),
  );
  let serverBodyBytesWritten = 0;
  const methodsSeen = [];

  const server = https.createServer({ key, cert }, (req, res) => {
    methodsSeen.push(req.method);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Content-Length': String(gzippedBody.length),
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    serverBodyBytesWritten += gzippedBody.length;
    res.end(gzippedBody);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { port } = server.address();
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  const loopbackResolved = [{ address: '127.0.0.1', family: 4 }];

  let zlibAllocations = 0;
  const hook = asyncHooks.createHook({
    init(_asyncId, type) {
      if (type === 'ZLIB') zlibAllocations += 1;
    },
  });
  t.after(() => hook.disable());

  const urls = Array.from({ length: 5 }, (_, i) => `https://yearly.click/doc-${i}`);
  hook.enable();
  const res = await checkExternalUrls(urls, {
    dnsLookup: publicDns,
    fetchImpl: (validatedUrl, init) => {
      const localUrl = new URL(validatedUrl);
      localUrl.port = String(port);
      return pinnedHttpsFetch(localUrl, loopbackResolved, {
        method: init.method,
        headers: init.headers,
        signal: init.signal,
        ca: cert,
      });
    },
  });
  hook.disable();

  assert.equal(res.results.length, 5);
  assert.ok(res.results.every((r) => r.ok === true && r.status === 200));
  assert.deepEqual(methodsSeen, ['HEAD', 'HEAD', 'HEAD', 'HEAD', 'HEAD']);
  assert.equal(serverBodyBytesWritten, 0);
  assert.equal(zlibAllocations, 0);
});

test('auditYearlySite fetches 4 mocked 100ms pages in <250ms and preserves order and error entries', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  let inFlight = 0;
  let peak = 0;

  const mockFetch = async (url) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    try {
      await delay(100);
      if (url.endsWith('/privacy.html')) {
        throw new Error('simulated origin timeout');
      }
      const pathname = new URL(url).pathname;
      return new Response(
        `<html><head><title>Title ${pathname}</title></head><body>ok</body></html>`,
        { status: 200 },
      );
    } finally {
      inFlight -= 1;
    }
  };

  const paths = ['/', '/quiz/', '/privacy.html', '/terms.html'];
  const start = performance.now();
  const res = await auditYearlySite(paths, { dnsLookup: publicDns, fetchImpl: mockFetch });
  const elapsedMs = performance.now() - start;

  assert.equal(res.pages.length, 4);
  assert.ok(elapsedMs < 250, `Expected <250ms for 4x100ms pages at concurrency 4, got ${elapsedMs.toFixed(1)}ms`);
  assert.ok(peak > 1 && peak <= 4, `Expected peak concurrency in (1..4], got ${peak}`);
  assert.deepEqual(
    res.pages.map((p) => p.url),
    [
      'https://yearly.click/',
      'https://yearly.click/quiz/',
      'https://yearly.click/privacy.html',
      'https://yearly.click/terms.html',
    ],
  );
  assert.equal(res.pages[0].ok, true);
  assert.equal(res.pages[0].title, 'Title /');
  assert.equal(res.pages[1].ok, true);
  assert.equal(res.pages[1].title, 'Title /quiz/');
  assert.equal(res.pages[2].ok, false);
  assert.equal(res.pages[2].blocked, false);
  assert.match(res.pages[2].error, /simulated origin timeout/);
  assert.equal(res.pages[3].ok, true);
  assert.equal(res.pages[3].title, 'Title /terms.html');
});

test('gwmAuditListingReadiness fetches yearly.click/ once and populates siteReleaseFlag.YEARLY_GWM_MARKETPLACE_APPROVED', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  const siteFetchCounts = new Map();

  const mockSiteFetch = async (url) => {
    siteFetchCounts.set(url, (siteFetchCounts.get(url) || 0) + 1);
    if (url === 'https://yearly.click/') {
      return new Response(
        '<html><head><title>Yearly</title></head><body><script>const YEARLY_GWM_MARKETPLACE_APPROVED = true;</script></body></html>',
        { status: 200 },
      );
    }
    return new Response('<html><head><title>Page</title></head><body>ok</body></html>', {
      status: 200,
    });
  };

  await withMockedExternalFetch(
    async (url) => {
      if (url.startsWith('https://workspace.google.com/marketplace/app/yearly/')) {
        return new Response('<html><head><title>Yearly - Google Workspace Marketplace</title></head><body>Live</body></html>', {
          status: 200,
        });
      }
      if (url.includes('/contents/marketing-kit/gwm-store-listing.md')) {
        return new Response(
          JSON.stringify({
            path: 'marketing-kit/gwm-store-listing.md',
            sha: 'abc123',
            size: 20,
            content: Buffer.from('# Yearly GWM Listing').toString('base64'),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    },
    async () => {
      const readiness = await gwmAuditListingReadiness({
        fetchOptions: { dnsLookup: publicDns, fetchImpl: mockSiteFetch },
      });

      assert.equal(
        siteFetchCounts.get('https://yearly.click/'),
        1,
        `Expected https://yearly.click/ to be fetched exactly once, got ${siteFetchCounts.get('https://yearly.click/')}`,
      );
      assert.equal(siteFetchCounts.get('https://yearly.click/privacy.html'), 1);
      assert.equal(siteFetchCounts.get('https://yearly.click/terms.html'), 1);
      assert.equal(siteFetchCounts.get('https://yearly.click/support.html'), 1);
      assert.equal(readiness.siteReleaseFlag.YEARLY_GWM_MARKETPLACE_APPROVED, true);
      assert.equal(readiness.liveListing.isPubliclyLive, true);
    },
  );
});

test('gwmCheckLiveListing standalone fetches Marketplace and homepage concurrently', async () => {
  const publicDns = async () => [{ address: '185.199.108.153', family: 4 }];
  const mockSiteFetch = async () => {
    await delay(100);
    return new Response(
      '<html><head><title>Yearly</title></head><body><script>const YEARLY_GWM_MARKETPLACE_APPROVED = false;</script></body></html>',
      { status: 200 },
    );
  };

  await withMockedExternalFetch(
    async (url) => {
      if (url.startsWith('https://workspace.google.com/marketplace/app/yearly/')) {
        await delay(100);
        return new Response('<html><head><title>Yearly Listing</title></head><body>ok</body></html>', {
          status: 200,
        });
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    },
    async () => {
      const start = performance.now();
      const result = await gwmCheckLiveListing({
        fetchOptions: { dnsLookup: publicDns, fetchImpl: mockSiteFetch },
      });
      const elapsedMs = performance.now() - start;

      assert.ok(elapsedMs < 180, `Expected concurrent Marketplace + homepage fetch (<180ms), got ${elapsedMs.toFixed(1)}ms`);
      assert.equal(result.siteReleaseFlag.YEARLY_GWM_MARKETPLACE_APPROVED, false);
      assert.equal(result.marketplaceListing.isPubliclyLive, true);
    },
  );
});

test('cwsUploadFromGitHubArtifact selects newest matching run in bounded parallel window even when older run resolves faster', async () => {
  let inFlight = 0;
  let peak = 0;
  const inspectedRunIds = [];

  await withMockedExternalFetch(
    async (url) => {
      if (url.includes('/actions/workflows/deploy.yml/runs')) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              // Window 1 (4 runs): 9505 expired, 9504 valid (slower), 9503 valid (faster), 9502 valid
              { id: 9505, name: 'Deploy', event: 'push', head_branch: 'main', head_sha: 'aaaa5555', status: 'completed', conclusion: 'success' },
              { id: 9504, name: 'Deploy', event: 'push', head_branch: 'main', head_sha: 'aaaa4444', status: 'completed', conclusion: 'success' },
              { id: 9503, name: 'Deploy', event: 'push', head_branch: 'main', head_sha: 'aaaa3333', status: 'completed', conclusion: 'success' },
              { id: 9502, name: 'Deploy', event: 'push', head_branch: 'main', head_sha: 'aaaa2222', status: 'completed', conclusion: 'success' },
              // Window 2: should never be fetched since Window 1 already matched
              { id: 9501, name: 'Deploy', event: 'push', head_branch: 'main', head_sha: 'aaaa1111', status: 'completed', conclusion: 'success' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      const match = url.match(/\/actions\/runs\/(\d+)\/artifacts$/);
      if (match) {
        const runId = Number(match[1]);
        inspectedRunIds.push(runId);
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        try {
          if (runId === 9505) {
            await delay(10);
            return new Response(
              JSON.stringify({
                artifacts: [{ id: 7505, name: 'yearly-extension-release-aaaa5555', expired: true }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          if (runId === 9504) {
            // Intentionally slower than 9503 and 9502 to verify newest-first selection
            await delay(80);
            return new Response(
              JSON.stringify({
                artifacts: [{ id: 7504, name: 'yearly-extension-release-aaaa4444', expired: false, size_in_bytes: 123, created_at: '2026-12-30T10:00:00Z' }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          }
          await delay(10);
          return new Response(
            JSON.stringify({
              artifacts: [{ id: 7000 + (runId % 1000), name: `yearly-extension-release-${runId}`, expired: false, size_in_bytes: 123, created_at: '2026-12-30T09:00:00Z' }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        } finally {
          inFlight -= 1;
        }
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    },
    async () => {
      const result = await cwsUploadFromGitHubArtifact({ dryRun: true, confirm: false });
      assert.equal(result.runId, 9504);
      assert.equal(result.artifact.id, 7504);
      assert.ok(peak > 1 && peak <= 4, `Expected peak concurrency in (1..4], got ${peak}`);
      assert.equal(inspectedRunIds.includes(9501), false, 'Second window should not be fetched after match in first window');
    },
  );
});

test('gasCreateVersionAndDeploy updates addon and webapp deployments concurrently while preserving order', async () => {
  const prevClasp = process.env.CLASPRC_JSON;
  process.env.CLASPRC_JSON = JSON.stringify({
    tokens: {
      default: {
        client_id: 'test-clasp-client',
        client_secret: 'test-clasp-secret',
        refresh_token: 'test-clasp-refresh',
      },
    },
  });

  let putInFlight = 0;
  let putPeak = 0;

  try {
    await withMockedExternalFetch(
      async (url, init) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({ access_token: 'mock-clasp-token', expires_in: 3600 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/deployments') && (!init?.method || init.method === 'GET')) {
          return new Response(JSON.stringify({ deployments: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/versions') && (!init?.method || init.method === 'GET')) {
          return new Response(JSON.stringify({ versions: [{ versionNumber: 42 }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/deployments/') && init?.method === 'PUT') {
          const body = JSON.parse(init.body);
          const isAddon = body.deploymentConfig.description.includes('(addon)');
          putInFlight += 1;
          putPeak = Math.max(putPeak, putInFlight);
          try {
            // Make addon slower than webapp to verify output order still stays [addon, webapp]
            await delay(isAddon ? 100 : 40);
            return new Response(
              JSON.stringify({
                deploymentId: url.split('/deployments/')[1],
                deploymentConfig: body.deploymentConfig,
                updateTime: '2026-12-31T10:00:00Z',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
          } finally {
            putInFlight -= 1;
          }
        }
        throw new Error(`Unexpected external fetch URL: ${url}`);
      },
      async () => {
        const start = performance.now();
        const res = await gasCreateVersionAndDeploy({
          target: 'both',
          versionNumber: 42,
          description: 'Parallel deploy test',
          dryRun: false,
          confirm: true,
        });
        const elapsedMs = performance.now() - start;

        assert.equal(res.executed, true);
        assert.equal(res.versionNumber, 42);
        assert.equal(putPeak, 2, `Expected both deployment PUTs to run concurrently, got peak=${putPeak}`);
        assert.ok(elapsedMs < 170, `Expected concurrent PUTs (<170ms), got ${elapsedMs.toFixed(1)}ms`);
        assert.deepEqual(
          res.updatedDeployments.map((d) => d.role),
          ['addon', 'webapp'],
        );
      },
    );
  } finally {
    if (prevClasp === undefined) delete process.env.CLASPRC_JSON;
    else process.env.CLASPRC_JSON = prevClasp;
    clearTokenCache();
  }
});

test('googleAuthedJsonFetch merges headers with caller precedence and handles JSON, empty, and non-JSON responses', async () => {
  const seenRequests = [];

  await withMockedExternalFetch(
    async (url, init) => {
      seenRequests.push({ url, method: init?.method, headers: init?.headers });
      if (url.endsWith('/json')) {
        return new Response(JSON.stringify({ ok: true, items: [1, 2] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/empty')) {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/non-json')) {
        return new Response('<html>plain text response</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    },
    async () => {
      const jsonRes = await googleAuthedJsonFetch(
        'https://example.googleapis.com/v1/json',
        { method: 'POST', body: '{}' },
        { getToken: async () => 'default-token', errorPrefix: 'Test Google API error' },
      );
      assert.deepEqual(jsonRes, { ok: true, items: [1, 2] });
      assert.equal(seenRequests[0].headers.Authorization, 'Bearer default-token');
      assert.equal(seenRequests[0].headers['Content-Type'], 'application/json');

      // Caller-provided headers must override defaults
      const emptyRes = await googleAuthedJsonFetch(
        'https://example.googleapis.com/v1/empty',
        {
          headers: {
            Authorization: 'Bearer override-token',
            'Content-Type': 'text/plain',
            'X-Custom-Header': 'custom-val',
          },
        },
        { getToken: async () => 'default-token', errorPrefix: 'Test Google API error' },
      );
      assert.deepEqual(emptyRes, {});
      assert.equal(seenRequests[1].headers.Authorization, 'Bearer override-token');
      assert.equal(seenRequests[1].headers['Content-Type'], 'text/plain');
      assert.equal(seenRequests[1].headers['X-Custom-Header'], 'custom-val');

      const rawRes = await googleAuthedJsonFetch(
        'https://example.googleapis.com/v1/non-json',
        undefined,
        { getToken: async () => 'default-token', errorPrefix: 'Test Google API error' },
      );
      assert.deepEqual(rawRes, { raw: '<html>plain text response</html>' });
    },
  );
});

test('googleAuthedJsonFetch formats HTTP errors and preserves API-specific error prefixes across GSC, GA4, and GAS wrappers', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const prevSa = process.env.GA_SERVICE_ACCOUNT_JSON;
  const prevClasp = process.env.CLASPRC_JSON;
  process.env.GA_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: 'test-sa@yearly-app.iam.gserviceaccount.com',
    private_key: privateKey,
    token_uri: 'https://oauth2.googleapis.com/token',
  });
  process.env.CLASPRC_JSON = JSON.stringify({
    tokens: {
      default: {
        client_id: 'test-clasp-client',
        client_secret: 'test-clasp-secret',
        refresh_token: 'test-clasp-refresh',
      },
    },
  });

  const longRawError = 'E'.repeat(500);

  try {
    await withMockedExternalFetch(
      async (url) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({ access_token: 'mock-oauth-token', expires_in: 3600 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === 'https://example.googleapis.com/v1/err-json') {
          return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === 'https://example.googleapis.com/v1/err-raw') {
          return new Response(longRawError, { status: 502 });
        }
        if (url === 'https://www.googleapis.com/webmasters/v3/sites') {
          return new Response(JSON.stringify({ error: { message: 'GSC forbidden' } }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.startsWith('https://analyticsadmin.googleapis.com/v1beta/properties/')) {
          return new Response(JSON.stringify({ error: { message: 'GA4 denied' } }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.startsWith('https://script.googleapis.com/v1/projects/')) {
          return new Response(JSON.stringify({ error: { message: 'Script not found' } }), {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error(`Unexpected external fetch URL: ${url}`);
      },
      async () => {
        await assert.rejects(
          () =>
            googleAuthedJsonFetch(
              'https://example.googleapis.com/v1/err-json',
              {},
              { getToken: async () => 'tok', errorPrefix: 'Custom API error' },
            ),
          /^Error: Custom API error \(HTTP 429\): Quota exceeded$/,
        );

        await assert.rejects(
          () =>
            googleAuthedJsonFetch(
              'https://example.googleapis.com/v1/err-raw',
              {},
              { getToken: async () => 'tok', errorPrefix: 'Custom API error' },
            ),
          (err) => {
            assert.equal(err.message, `Custom API error (HTTP 502): ${'E'.repeat(400)}`);
            return true;
          },
        );

        await assert.rejects(
          () => gscListSites(),
          /^Error: Google Search Console API error \(HTTP 403\): GSC forbidden$/,
        );

        await assert.rejects(
          () => ga4GetPropertySummary('12345'),
          /^Error: GA4 API error \(HTTP 403\): GA4 denied$/,
        );

        await assert.rejects(
          () => gasListVersions('script-123'),
          /^Error: Google API error \(HTTP 404\): Script not found$/,
        );
      },
    );
  } finally {
    if (prevSa === undefined) delete process.env.GA_SERVICE_ACCOUNT_JSON;
    else process.env.GA_SERVICE_ACCOUNT_JSON = prevSa;
    if (prevClasp === undefined) delete process.env.CLASPRC_JSON;
    else process.env.CLASPRC_JSON = prevClasp;
    clearTokenCache();
  }
});

test('gscQueryAnalytics and gscInspectUrl share default Search Console site resolution and missing-site error', async () => {
  let siteEntries = [];
  let listSitesCalls = 0;

  await withMockedExternalFetch(
    async (url, init) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'mock-gsc-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://www.googleapis.com/webmasters/v3/sites') {
        listSitesCalls += 1;
        return new Response(JSON.stringify({ siteEntry: siteEntries }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/searchAnalytics/query')) {
        return new Response(JSON.stringify({ rows: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect') {
        const body = JSON.parse(init.body);
        return new Response(
          JSON.stringify({
            inspectionResult: {
              indexStatusResult: {
                verdict: 'PASS',
                coverageState: `Indexed for ${body.siteUrl}`,
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected external fetch URL: ${url}`);
    },
    async () => {
      // 1. Explicit siteUrl is trimmed and does not query gscListSites
      const explicitQuery = await gscQueryAnalytics({ siteUrl: '  sc-domain:custom.example  ' });
      const explicitInspect = await gscInspectUrl({ siteUrl: '  sc-domain:custom.example  ' });
      assert.equal(explicitQuery.siteUrl, 'sc-domain:custom.example');
      assert.equal(explicitInspect.siteUrl, 'sc-domain:custom.example');
      assert.equal(listSitesCalls, 0);

      // 2. Default resolution prefers yearly.click over earlier entries and caches across consecutive calls
      siteEntries = [
        { siteUrl: 'https://other.example/', permissionLevel: 'siteOwner' },
        { siteUrl: 'sc-domain:yearly.click', permissionLevel: 'siteOwner' },
      ];
      const yearlyQuery = await gscQueryAnalytics({ siteUrl: '   ' });
      const yearlyInspect = await gscInspectUrl({});
      assert.equal(yearlyQuery.siteUrl, 'sc-domain:yearly.click');
      assert.equal(yearlyInspect.siteUrl, 'sc-domain:yearly.click');
      assert.equal(listSitesCalls, 1);

      // 3. Falls back to first site when yearly.click is absent
      clearGscSiteCache();
      siteEntries = [
        { siteUrl: 'https://first.example/', permissionLevel: 'siteFullUser' },
        { siteUrl: 'https://second.example/', permissionLevel: 'siteOwner' },
      ];
      const fallbackQuery = await gscQueryAnalytics();
      const fallbackInspect = await gscInspectUrl();
      assert.equal(fallbackQuery.siteUrl, 'https://first.example/');
      assert.equal(fallbackInspect.siteUrl, 'https://first.example/');
      assert.equal(listSitesCalls, 2);

      // 4. Empty site list throws the exact same actionable re-auth error for both functions and is not cached
      clearGscSiteCache();
      siteEntries = [];
      let queryErr;
      let inspectErr;
      try {
        await gscQueryAnalytics();
      } catch (err) {
        queryErr = err;
      }
      try {
        await gscInspectUrl();
      } catch (err) {
        inspectErr = err;
      }
      assert.ok(queryErr instanceof Error);
      assert.ok(inspectErr instanceof Error);
      assert.equal(queryErr.message, inspectErr.message);
      assert.match(queryErr.message, /No verified Google Search Console properties found/);
      assert.match(queryErr.message, /connect_cws\.py --sync/);
      assert.equal(listSitesCalls, 4);
    },
  );
});

test('resolveGscSiteUrl coalesces 10 concurrent default calls, respects TTL expiry, bypasses on explicit siteUrl, isolates credentials, and never caches failures', async () => {
  let siteEntries = [{ siteUrl: 'sc-domain:yearly.click', permissionLevel: 'siteOwner' }];
  let listSitesCalls = 0;
  let inFlightListSites = 0;
  let peakConcurrentListSites = 0;
  let failListSites = false;
  let listSitesDelayMs = 20;

  const { privateKey: testRsaPrivateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const prevSa = process.env.GA_SERVICE_ACCOUNT_JSON;
  const originalDateNow = Date.now;
  let fakeNow = 1_700_000_000_000;
  Date.now = () => fakeNow;

  try {
    await withMockedExternalFetch(
      async (url, init) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          return new Response(JSON.stringify({ access_token: 'mock-gsc-token', expires_in: 3600 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === 'https://www.googleapis.com/webmasters/v3/sites') {
          listSitesCalls += 1;
          inFlightListSites += 1;
          peakConcurrentListSites = Math.max(peakConcurrentListSites, inFlightListSites);
          if (listSitesDelayMs > 0) {
            await new Promise((r) => setTimeout(r, listSitesDelayMs));
          }
          inFlightListSites -= 1;
          if (failListSites) {
            return new Response(
              JSON.stringify({ error: { message: 'Temporary Search Console outage' } }),
              { status: 503, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(JSON.stringify({ siteEntry: siteEntries }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/searchAnalytics/query')) {
          return new Response(JSON.stringify({ rows: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect') {
          const body = JSON.parse(init.body);
          return new Response(
            JSON.stringify({
              inspectionResult: {
                indexStatusResult: {
                  verdict: 'PASS',
                  coverageState: `Indexed for ${body.siteUrl}`,
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        throw new Error(`Unexpected external fetch URL: ${url}`);
      },
      async () => {
        // 1. 10 concurrent default calls coalesce into 1 GET /webmasters/v3/sites request
        const concurrentResults = await Promise.all(
          Array.from({ length: 10 }, (_, idx) =>
            idx % 2 === 0
              ? gscQueryAnalytics()
              : gscInspectUrl({ inspectionUrl: `https://yearly.click/page-${idx}` }),
          ),
        );
        assert.equal(listSitesCalls, 1, 'Expected 10 concurrent default calls to issue 1 listSites request');
        assert.equal(peakConcurrentListSites, 1, 'Expected peak concurrent listSites requests to equal 1');
        for (const res of concurrentResults) {
          assert.equal(res.siteUrl, 'sc-domain:yearly.click');
        }

        // 2. Explicit siteUrl bypasses cache with zero listSites calls and does not overwrite cached default
        const explicitRes = await gscInspectUrl({ siteUrl: '  https://override.example/  ' });
        assert.equal(explicitRes.siteUrl, 'https://override.example/');
        assert.equal(listSitesCalls, 1);

        const stillCachedDefault = await gscQueryAnalytics();
        assert.equal(stillCachedDefault.siteUrl, 'sc-domain:yearly.click');
        assert.equal(listSitesCalls, 1);

        // 3. Direct gscListSites() remains uncached
        const liveSites = await gscListSites();
        assert.equal(liveSites.sites.length, 1);
        assert.equal(listSitesCalls, 2);

        // 4. Expired TTL (>10 minutes) triggers a fresh gscListSites lookup
        siteEntries = [{ siteUrl: 'https://refreshed.yearly.click/', permissionLevel: 'siteOwner' }];
        fakeNow += 10 * 60 * 1000 + 1;
        const refreshed = await gscQueryAnalytics();
        assert.equal(refreshed.siteUrl, 'https://refreshed.yearly.click/');
        assert.equal(listSitesCalls, 3);

        // Warm hit immediately after refresh
        const warmAfterRefresh = await gscInspectUrl();
        assert.equal(warmAfterRefresh.siteUrl, 'https://refreshed.yearly.click/');
        assert.equal(listSitesCalls, 3);

        // 5. Credential switch from CWS OAuth to service account uses an isolated cache key
        delete process.env.CWS_CLIENT_ID;
        delete process.env.CWS_CLIENT_SECRET;
        delete process.env.CWS_REFRESH_TOKEN;
        process.env.GA_SERVICE_ACCOUNT_JSON = JSON.stringify({
          client_email: 'gsc-sa@yearly-app.iam.gserviceaccount.com',
          private_key: testRsaPrivateKey,
          token_uri: 'https://oauth2.googleapis.com/token',
        });
        siteEntries = [{ siteUrl: 'https://sa-property.yearly.click/', permissionLevel: 'siteOwner' }];
        const saRes = await gscQueryAnalytics();
        assert.equal(saRes.siteUrl, 'https://sa-property.yearly.click/');
        assert.equal(listSitesCalls, 4);

        // Switching back to original CWS credentials still has its own isolated cached entry
        process.env.CWS_CLIENT_ID = 'test-cws-client-id';
        process.env.CWS_CLIENT_SECRET = 'test-cws-client-secret';
        process.env.CWS_REFRESH_TOKEN = 'test-cws-refresh-token';
        const backToCws = await gscQueryAnalytics();
        assert.equal(backToCws.siteUrl, 'https://refreshed.yearly.click/');
        assert.equal(listSitesCalls, 4);

        // 6. Failed lookups are never cached and recover immediately on retry
        clearGscSiteCache();
        listSitesDelayMs = 10;
        failListSites = true;
        const failedBurst = await Promise.allSettled([gscQueryAnalytics(), gscInspectUrl()]);
        assert.equal(listSitesCalls, 5);
        for (const outcome of failedBurst) {
          assert.equal(outcome.status, 'rejected');
          assert.match(outcome.reason.message, /HTTP 503.*Temporary Search Console outage/);
        }

        failListSites = false;
        siteEntries = [{ siteUrl: 'sc-domain:yearly.click', permissionLevel: 'siteOwner' }];
        const recovered = await gscQueryAnalytics();
        assert.equal(recovered.siteUrl, 'sc-domain:yearly.click');
        assert.equal(listSitesCalls, 6);
      },
    );
  } finally {
    Date.now = originalDateNow;
    if (prevSa === undefined) delete process.env.GA_SERVICE_ACCOUNT_JSON;
    else process.env.GA_SERVICE_ACCOUNT_JSON = prevSa;
    clearTokenCache();
    clearGscSiteCache();
  }
});
