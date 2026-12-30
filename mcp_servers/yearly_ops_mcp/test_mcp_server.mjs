import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { extractZipEntries } from './src/cws_client.mjs';
import { clearTokenCache } from './src/google_auth.mjs';
import { createAppServer, isAuthorizedRequest } from './src/server.mjs';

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
      '/analytics/mcp': ['ga4_get_property_summary', 'ga4_run_report', 'ga4_get_realtime_report', 'ga4_get_yearly_funnel', 'audit_yearly_site', 'gsc_list_sites', 'gsc_query_analytics', 'gsc_inspect_url'],
      '/gas/mcp': ['gas_get_project_info', 'gas_list_deployments', 'gas_list_versions', 'gas_read_cloud_logs', 'gas_create_version_and_deploy', 'gas_trigger_gated_deploy'],
      '/cws/mcp': ['cws_get_live_store_listing', 'cws_get_item_status', 'cws_upload_from_github_artifact', 'cws_publish_item', 'cws_trigger_gated_deploy'],
      '/gwm/mcp': ['gwm_check_live_listing', 'gwm_audit_listing_readiness', 'gwm_sync_addon_deployment', 'gwm_get_marketplace_analytics'],
      '/ops/mcp': ['github_list_workflow_runs', 'github_get_run_jobs', 'github_check_deploy_secrets', 'github_trigger_deploy_workflow', 'check_external_urls'],
    };
    try {
      for (const [endpoint, expectedTools] of Object.entries(expected)) {
        const res = await mcpPost(
          srv.baseUrl,
          endpoint,
          { jsonrpc: '2.0', id: 10, method: 'tools/list' },
          auth,
        );
        assert.equal(res.status, 200, `${endpoint} returned ${res.status}`);
        const names = (res.json.result?.tools || []).map((t) => t.name);
        for (const toolName of expectedTools) {
          assert.ok(names.includes(toolName), `Expected ${toolName} on ${endpoint}, got: ${names.join(', ')}`);
        }
      }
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

test('extractZipEntries enforces decompression size bounds, entry count caps, and offset validation', () => {
  // 1. Oversized deflated entry (zip bomb) rejected by default 50 MiB limit
  const bombPayload = Buffer.alloc(52 * 1024 * 1024, 0);
  const bombZip = buildZipBuffer([{ name: 'bomb.bin', data: bombPayload, method: 8 }]);
  assert.throws(
    () => extractZipEntries(bombZip),
    /exceeds maximum decompressed size/i,
  );

  // 2. Oversized deflated entry rejected by custom limit
  const smallZip = buildZipBuffer([{ name: 'big.txt', data: Buffer.alloc(4096, 65), method: 8 }]);
  assert.throws(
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
  assert.throws(
    () => extractZipEntries(manyZip, { maxEntries: 3 }),
    /exceeds maximum allowed entry count/i,
  );

  // 4. Out-of-bounds central directory offset rejected cleanly
  const badCdZip = Buffer.from(smallZip);
  const eocdOffset = badCdZip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  badCdZip.writeUInt32LE(badCdZip.length + 100, eocdOffset + 16);
  assert.throws(
    () => extractZipEntries(badCdZip),
    /central directory bounds exceed archive size/i,
  );
});
