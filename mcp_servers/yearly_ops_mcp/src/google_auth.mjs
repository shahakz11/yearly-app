import crypto from 'node:crypto';

const tokenCache = new Map();
const inFlightTokenRequests = new Map();
let serviceAccountMemo = { raw: undefined, value: null };
let claspConfigMemo = { raw: undefined, value: null };

export function getYearlyConstants() {
  return {
    ga4PropertyId: (process.env.GA4_PROPERTY_ID || '561171728').trim(),
    ga4MeasurementId: (process.env.GA4_MEASUREMENT_ID || 'G-2KK154DBE3').trim(),
    googleAdsId: (process.env.GOOGLE_ADS_ID || 'AW-18531225974').trim(),
    gasScriptId: (
      process.env.GAS_SCRIPT_ID || '1npdnwVfvZjFN144mZbavVA5PkoMPh6hs8oK8lE8iqYfojG2rwjRB26NA'
    ).trim(),
    gasWebAppDeploymentId: (
      process.env.GAS_WEBAPP_DEPLOYMENT_ID ||
      'AKfycbxj8A8nR6GWPae55H78tCM9g5d_pwzA7zMsdlcGAl6C8zdyjBBLVsV3Cwvy0vhwmtcI'
    ).trim(),
    gasAddonDeploymentId: (
      process.env.GAS_ADDON_DEPLOYMENT_ID ||
      'AKfycbz6HLaUuVMPfzcdryqjXcYRmtgCCifgWsFuq9HT8JRu5ghBB3q9UwLN2EFBHqKC9cRc'
    ).trim(),
    gcpProjectId: (process.env.YEARLY_GCP_PROJECT_ID || 'yearly-app-prod-23354').trim(),
    gcpProjectNumber: (process.env.YEARLY_GCP_PROJECT_NUMBER || '729862306327').trim(),
    cwsExtensionId: (process.env.CWS_EXTENSION_ID || 'lhifmijfheppabhbjphipdeafeklnpnn').trim(),
    siteBaseUrl: (process.env.YEARLY_SITE_URL || 'https://yearly.click').trim().replace(/\/+$/, ''),
    githubRepo: (process.env.GITHUB_REPO || 'shahakz11/yearly-app').trim(),
  };
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function getCachedToken(cacheKey) {
  const entry = tokenCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() < entry.expiresAt - 60_000) {
    return entry.accessToken;
  }
  tokenCache.delete(cacheKey);
  return null;
}

function setCachedToken(cacheKey, accessToken, expiresInSec = 3600) {
  tokenCache.set(cacheKey, {
    accessToken,
    expiresAt: Date.now() + Math.max(60, Number(expiresInSec) || 3600) * 1000,
  });
}

function getOrFetchToken(cacheKey, fetcher) {
  const cached = getCachedToken(cacheKey);
  if (cached) return Promise.resolve(cached);

  const existing = inFlightTokenRequests.get(cacheKey);
  if (existing) return existing;

  const promise = Promise.resolve()
    .then(() => fetcher())
    .then(({ accessToken, expiresIn }) => {
      if (inFlightTokenRequests.get(cacheKey) === promise) {
        setCachedToken(cacheKey, accessToken, expiresIn);
      }
      return accessToken;
    })
    .finally(() => {
      if (inFlightTokenRequests.get(cacheKey) === promise) {
        inFlightTokenRequests.delete(cacheKey);
      }
    });

  inFlightTokenRequests.set(cacheKey, promise);
  return promise;
}

export function getServiceAccountConfig() {
  const rawEnv = process.env.GA_SERVICE_ACCOUNT_JSON || '';
  if (!rawEnv) {
    serviceAccountMemo = { raw: undefined, value: null };
    return null;
  }
  if (serviceAccountMemo.raw === rawEnv) {
    return serviceAccountMemo.value;
  }
  const raw = rawEnv.trim();
  let value = null;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.client_email && parsed?.private_key) {
        value = parsed;
      }
    } catch {
      value = null;
    }
  }
  serviceAccountMemo = { raw: rawEnv, value };
  return value;
}

export async function getServiceAccountAccessToken(
  scopes = ['https://www.googleapis.com/auth/analytics.readonly'],
) {
  const sa = getServiceAccountConfig();
  if (!sa) {
    throw new Error(
      'GA_SERVICE_ACCOUNT_JSON is not configured on yearly-ops-mcp. Run scripts/setup_yearly_mcp_from_local.py to sync private/ga-service-account.json.',
    );
  }
  const scopeStr = [...scopes].sort().join(' ');
  const cacheKey = `sa:${sa.client_email}:${scopeStr}`;

  return getOrFetchToken(cacheKey, async () => {
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: sa.client_email,
        scope: scopeStr,
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      }),
    );
    const signingInput = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = base64UrlEncode(signer.sign(sa.private_key));
    const assertion = `${signingInput}.${signature}`;

    const resp = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.access_token) {
      throw new Error(
        `Failed to exchange Google service account JWT (HTTP ${resp.status}): ${data.error_description || data.error || 'unknown error'}`,
      );
    }
    return { accessToken: data.access_token, expiresIn: data.expires_in };
  });
}

export function getClaspConfig() {
  const rawEnv = process.env.CLASPRC_JSON || '';
  if (!rawEnv) {
    claspConfigMemo = { raw: undefined, value: null };
    return null;
  }
  if (claspConfigMemo.raw === rawEnv) {
    return claspConfigMemo.value;
  }
  const raw = rawEnv.trim();
  let value = null;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const def = parsed?.tokens?.default || parsed?.token || parsed;
      const oauth = parsed?.oauth2ClientSettings || {};
      const clientId = (def?.client_id || oauth?.clientId || '').trim();
      const clientSecret = (def?.client_secret || oauth?.clientSecret || '').trim();
      const refreshToken = (def?.refresh_token || '').trim();
      if (clientId && clientSecret && refreshToken) {
        value = { clientId, clientSecret, refreshToken };
      }
    } catch {
      value = null;
    }
  }
  claspConfigMemo = { raw: rawEnv, value };
  return value;
}

export async function getClaspAccessToken() {
  const cfg = getClaspConfig();
  if (!cfg) {
    throw new Error(
      'CLASPRC_JSON is not configured on yearly-ops-mcp. Run scripts/setup_yearly_mcp_from_local.py to sync ~/.clasprc.json.',
    );
  }
  const cacheKey = `clasp:${cfg.clientId}`;

  return getOrFetchToken(cacheKey, async () => {
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: cfg.refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.access_token) {
      throw new Error(
        `Failed to refresh Clasp OAuth token (HTTP ${resp.status}): ${data.error_description || data.error || 'unknown error'}`,
      );
    }
    return { accessToken: data.access_token, expiresIn: data.expires_in };
  });
}

export function getCwsConfig() {
  const clientId = (process.env.CWS_CLIENT_ID || '').trim();
  const clientSecret = (process.env.CWS_CLIENT_SECRET || '').trim();
  const refreshToken = (process.env.CWS_REFRESH_TOKEN || '').trim();
  const extensionId = getYearlyConstants().cwsExtensionId;
  return {
    configured: Boolean(clientId && clientSecret && refreshToken),
    clientId,
    clientSecret,
    refreshToken,
    extensionId,
  };
}

export async function getCwsAccessToken() {
  const cfg = getCwsConfig();
  if (!cfg.configured) {
    throw new Error(
      'Chrome Web Store OAuth credentials (CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN) are not configured yet. Run `python3 scripts/connect_cws.py` locally to authorize Chrome Web Store and sync credentials to Cloud Run & GitHub Actions.',
    );
  }
  const cacheKey = `cws:${cfg.clientId}`;

  return getOrFetchToken(cacheKey, async () => {
    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: cfg.refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.access_token) {
      throw new Error(
        `Failed to refresh Chrome Web Store OAuth token (HTTP ${resp.status}): ${data.error_description || data.error || 'unknown error'}`,
      );
    }
    return { accessToken: data.access_token, expiresIn: data.expires_in };
  });
}

export async function googleAuthedJsonFetch(
  url,
  options = {},
  { getToken, errorPrefix = 'Google API error' } = {},
) {
  const token = await getToken();
  const resp = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await resp.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!resp.ok) {
    const msg = json?.error?.message || text.slice(0, 400);
    throw new Error(`${errorPrefix} (HTTP ${resp.status}): ${msg}`);
  }
  return json;
}

export function getGitHubToken() {
  return (process.env.GITHUB_TOKEN || '').trim();
}

export function clearTokenCache() {
  tokenCache.clear();
  inFlightTokenRequests.clear();
  serviceAccountMemo = { raw: undefined, value: null };
  claspConfigMemo = { raw: undefined, value: null };
}
