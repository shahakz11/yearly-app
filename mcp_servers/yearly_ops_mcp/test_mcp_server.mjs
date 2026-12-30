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

test('audit_yearly_site and check_external_urls block loopback and metadata URLs with zero requests sent', async () => {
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

    assert.equal(markerHits, 0, `Expected 0 requests to loopback marker server, got ${markerHits}`);
  } finally {
    await srv.close();
    await new Promise((resolve) => markerServer.close(resolve));
  }
});
