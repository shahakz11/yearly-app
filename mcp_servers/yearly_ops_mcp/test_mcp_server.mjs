import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createAppServer, isAuthorizedRequest } from './src/server.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_PATH = path.join(__dirname, 'src', 'server.mjs');
const ALL_MCP_ROUTES = ['/analytics/mcp', '/gas/mcp', '/cws/mcp', '/gwm/mcp', '/ops/mcp'];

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
