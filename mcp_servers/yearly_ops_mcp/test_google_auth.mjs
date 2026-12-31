import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  clearTokenCache,
  getClaspAccessToken,
  getClaspConfig,
  getCwsAccessToken,
  getServiceAccountAccessToken,
  getServiceAccountConfig,
} from './src/google_auth.mjs';

const { privateKey: TEST_RSA_PRIVATE_KEY } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const AUTH_ENV_KEYS = [
  'GA_SERVICE_ACCOUNT_JSON',
  'CLASPRC_JSON',
  'CWS_CLIENT_ID',
  'CWS_CLIENT_SECRET',
  'CWS_REFRESH_TOKEN',
];

async function withAuthTestHarness(envOverrides, fn) {
  const savedEnv = {};
  for (const key of AUTH_ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  const originalFetch = globalThis.fetch;
  const originalCreateSign = crypto.createSign;
  const originalJsonParse = JSON.parse;
  clearTokenCache();

  try {
    return await fn({ originalFetch, originalCreateSign, originalJsonParse });
  } finally {
    globalThis.fetch = originalFetch;
    crypto.createSign = originalCreateSign;
    JSON.parse = originalJsonParse;
    clearTokenCache();
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('getServiceAccountAccessToken coalesces 4 concurrent cold-start calls into 1 RSA signing and 1 OAuth POST', async () => {
  const saJson = JSON.stringify({
    client_email: 'test-sa@yearly-app.iam.gserviceaccount.com',
    private_key: TEST_RSA_PRIVATE_KEY,
    token_uri: 'https://oauth2.googleapis.com/token',
  });

  await withAuthTestHarness({ GA_SERVICE_ACCOUNT_JSON: saJson }, async ({ originalCreateSign }) => {
    let fetchCalls = 0;
    let signCalls = 0;

    crypto.createSign = (...args) => {
      signCalls += 1;
      return originalCreateSign.apply(crypto, args);
    };

    globalThis.fetch = async (url, init) => {
      fetchCalls += 1;
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      assert.equal(init.method, 'POST');
      await new Promise((r) => setTimeout(r, 15));
      return new Response(
        JSON.stringify({ access_token: 'sa-coalesced-token', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const tokens = await Promise.all([
      getServiceAccountAccessToken(),
      getServiceAccountAccessToken(),
      getServiceAccountAccessToken(),
      getServiceAccountAccessToken(),
    ]);

    assert.deepEqual(tokens, [
      'sa-coalesced-token',
      'sa-coalesced-token',
      'sa-coalesced-token',
      'sa-coalesced-token',
    ]);
    assert.equal(fetchCalls, 1, 'Expected exactly 1 OAuth token POST for 4 concurrent callers');
    assert.equal(signCalls, 1, 'Expected exactly 1 RSA-SHA256 JWT signing for 4 concurrent callers');

    // Subsequent warm hit uses tokenCache without calling fetch or createSign again
    const warmToken = await getServiceAccountAccessToken();
    assert.equal(warmToken, 'sa-coalesced-token');
    assert.equal(fetchCalls, 1);
    assert.equal(signCalls, 1);
  });
});

test('getClaspAccessToken coalesces 4 concurrent cold-start calls into 1 OAuth refresh', async () => {
  const clasprcJson = JSON.stringify({
    tokens: {
      default: {
        client_id: 'clasp-test-client-id',
        client_secret: 'clasp-test-client-secret',
        refresh_token: 'clasp-test-refresh-token',
      },
    },
  });

  await withAuthTestHarness({ CLASPRC_JSON: clasprcJson }, async () => {
    let fetchCalls = 0;

    globalThis.fetch = async (url, init) => {
      fetchCalls += 1;
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      assert.equal(init.method, 'POST');
      await new Promise((r) => setTimeout(r, 15));
      return new Response(
        JSON.stringify({ access_token: 'clasp-coalesced-token', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const tokens = await Promise.all([
      getClaspAccessToken(),
      getClaspAccessToken(),
      getClaspAccessToken(),
      getClaspAccessToken(),
    ]);

    assert.deepEqual(tokens, [
      'clasp-coalesced-token',
      'clasp-coalesced-token',
      'clasp-coalesced-token',
      'clasp-coalesced-token',
    ]);
    assert.equal(fetchCalls, 1, 'Expected exactly 1 Clasp OAuth refresh for 4 concurrent callers');
  });
});

test('getCwsAccessToken coalesces 4 concurrent cold-start calls into 1 OAuth refresh', async () => {
  await withAuthTestHarness(
    {
      CWS_CLIENT_ID: 'cws-test-client-id',
      CWS_CLIENT_SECRET: 'cws-test-client-secret',
      CWS_REFRESH_TOKEN: 'cws-test-refresh-token',
    },
    async () => {
      let fetchCalls = 0;

      globalThis.fetch = async (url, init) => {
        fetchCalls += 1;
        assert.equal(url, 'https://oauth2.googleapis.com/token');
        assert.equal(init.method, 'POST');
        await new Promise((r) => setTimeout(r, 15));
        return new Response(
          JSON.stringify({ access_token: 'cws-coalesced-token', expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      };

      const tokens = await Promise.all([
        getCwsAccessToken(),
        getCwsAccessToken(),
        getCwsAccessToken(),
        getCwsAccessToken(),
      ]);

      assert.deepEqual(tokens, [
        'cws-coalesced-token',
        'cws-coalesced-token',
        'cws-coalesced-token',
        'cws-coalesced-token',
      ]);
      assert.equal(fetchCalls, 1, 'Expected exactly 1 CWS OAuth refresh for 4 concurrent callers');
    },
  );
});

test('coalesced OAuth rejection fails all concurrent waiters and clears in-flight state for clean retry', async () => {
  const clasprcJson = JSON.stringify({
    tokens: {
      default: {
        client_id: 'clasp-retry-client-id',
        client_secret: 'clasp-retry-client-secret',
        refresh_token: 'clasp-retry-refresh-token',
      },
    },
  });

  await withAuthTestHarness({ CLASPRC_JSON: clasprcJson }, async () => {
    let fetchCalls = 0;

    globalThis.fetch = async () => {
      fetchCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      if (fetchCalls === 1) {
        return new Response(
          JSON.stringify({ error: 'temporarily_unavailable', error_description: 'transient 503' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ access_token: 'clasp-recovered-token', expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const settled = await Promise.allSettled([
      getClaspAccessToken(),
      getClaspAccessToken(),
      getClaspAccessToken(),
      getClaspAccessToken(),
    ]);

    assert.equal(fetchCalls, 1, 'Expected single failed OAuth attempt for concurrent burst');
    for (const outcome of settled) {
      assert.equal(outcome.status, 'rejected');
      assert.match(outcome.reason.message, /HTTP 503.*transient 503/);
    }

    // Subsequent call must retry cleanly and succeed
    const recovered = await getClaspAccessToken();
    assert.equal(recovered, 'clasp-recovered-token');
    assert.equal(fetchCalls, 2);
  });
});

test('getServiceAccountConfig and getClaspConfig memoize parsed objects and re-parse when env strings change', async () => {
  const saJson1 = JSON.stringify({
    client_email: 'sa-one@yearly-app.iam.gserviceaccount.com',
    private_key: TEST_RSA_PRIVATE_KEY,
  });
  const saJson2 = JSON.stringify({
    client_email: 'sa-two@yearly-app.iam.gserviceaccount.com',
    private_key: TEST_RSA_PRIVATE_KEY,
  });
  const claspJson1 = JSON.stringify({
    tokens: {
      default: {
        client_id: 'clasp-id-1',
        client_secret: 'clasp-secret-1',
        refresh_token: 'clasp-refresh-1',
      },
    },
  });
  const claspJson2 = JSON.stringify({
    tokens: {
      default: {
        client_id: 'clasp-id-2',
        client_secret: 'clasp-secret-2',
        refresh_token: 'clasp-refresh-2',
      },
    },
  });

  await withAuthTestHarness(
    { GA_SERVICE_ACCOUNT_JSON: saJson1, CLASPRC_JSON: claspJson1 },
    async ({ originalJsonParse }) => {
      let parseCalls = 0;
      JSON.parse = (...args) => {
        parseCalls += 1;
        return originalJsonParse.apply(JSON, args);
      };

      // Service account memoization
      const sa1 = getServiceAccountConfig();
      const sa1Again = getServiceAccountConfig();
      assert.ok(sa1);
      assert.strictEqual(sa1, sa1Again, 'Expected identical object reference on unchanged env');
      assert.equal(sa1.client_email, 'sa-one@yearly-app.iam.gserviceaccount.com');
      assert.equal(parseCalls, 1);

      // Update env -> immediate re-parse
      process.env.GA_SERVICE_ACCOUNT_JSON = saJson2;
      const sa2 = getServiceAccountConfig();
      assert.ok(sa2);
      assert.notStrictEqual(sa2, sa1);
      assert.equal(sa2.client_email, 'sa-two@yearly-app.iam.gserviceaccount.com');
      assert.equal(parseCalls, 2);

      // Clasp config memoization
      const clasp1 = getClaspConfig();
      const clasp1Again = getClaspConfig();
      assert.ok(clasp1);
      assert.strictEqual(clasp1, clasp1Again, 'Expected identical object reference on unchanged env');
      assert.equal(clasp1.clientId, 'clasp-id-1');
      assert.equal(parseCalls, 3);

      // Update env -> immediate re-parse
      process.env.CLASPRC_JSON = claspJson2;
      const clasp2 = getClaspConfig();
      assert.ok(clasp2);
      assert.notStrictEqual(clasp2, clasp1);
      assert.equal(clasp2.clientId, 'clasp-id-2');
      assert.equal(parseCalls, 4);

      // Clearing env returns null without parsing
      delete process.env.GA_SERVICE_ACCOUNT_JSON;
      delete process.env.CLASPRC_JSON;
      assert.equal(getServiceAccountConfig(), null);
      assert.equal(getClaspConfig(), null);
      assert.equal(parseCalls, 4);

      // clearTokenCache resets memoized configs
      process.env.GA_SERVICE_ACCOUNT_JSON = saJson2;
      const saBeforeClear = getServiceAccountConfig();
      assert.equal(parseCalls, 5);
      clearTokenCache();
      const saAfterClear = getServiceAccountConfig();
      assert.notStrictEqual(saAfterClear, saBeforeClear);
      assert.equal(parseCalls, 6);
    },
  );
});
