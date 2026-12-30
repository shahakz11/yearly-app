import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createAppServer } from './src/server.mjs';

async function startTestServer() {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function mcpPost(baseUrl, path, body, headers = {}) {
  const resp = await fetch(`${baseUrl}${path}`, {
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

test('GET /health reports all 5 endpoints and boolean configuration without exposing secrets', async () => {
  process.env.MCP_AUTH_TOKEN = 'test-secret-token';
  const srv = await startTestServer();
  try {
    const resp = await fetch(`${srv.baseUrl}/health`);
    assert.equal(resp.status, 200);
    const data = await resp.json();
    assert.equal(data.ok, true);
    assert.equal(data.service, 'yearly-ops-mcp');
    assert.deepEqual(Object.keys(data.endpoints).sort(), ['analytics', 'cws', 'gas', 'gwm', 'ops']);
    assert.equal(data.configured.auth_enabled, true);
    assert.equal(JSON.stringify(data).includes('test-secret-token'), false);
  } finally {
    await srv.close();
  }
});

test('MCP endpoints enforce Bearer / X-API-Key authentication', async () => {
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

test('All 5 MCP endpoints expose their expected tool sets', async () => {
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

test('cws_publish_item defaults to safe dry-run preview without executing mutations', async () => {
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

function sendChunkedPost(baseUrl, path, chunks, headers = {}) {
  const url = new URL(path, baseUrl);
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
      }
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
  process.env.MCP_AUTH_TOKEN = 'test-secret-token';
  delete process.env.MCP_MAX_BODY_BYTES;
  const srv = await startTestServer();
  const routes = ['/analytics/mcp', '/gas/mcp', '/cws/mcp', '/gwm/mcp', '/ops/mcp'];
  const baseJson = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const oversized5MiB = ' '.repeat(5 * 1024 * 1024 - Buffer.byteLength(baseJson, 'utf8')) + baseJson;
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
    for (const route of routes) {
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

test('Oversized chunked transfer-encoded bodies without Content-Length return HTTP 413', async () => {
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

test('Normal requests under cap succeed and malformed JSON under cap returns HTTP 400', async () => {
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
      auth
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

test('createAppServer configures explicit HTTP server timeouts', () => {
  const server = createAppServer();
  assert.equal(typeof server.keepAliveTimeout, 'number');
  assert.equal(typeof server.headersTimeout, 'number');
  assert.equal(typeof server.requestTimeout, 'number');
  assert.ok(server.keepAliveTimeout > 0);
  assert.ok(server.headersTimeout > server.keepAliveTimeout);
  assert.ok(server.requestTimeout >= server.headersTimeout);
});

