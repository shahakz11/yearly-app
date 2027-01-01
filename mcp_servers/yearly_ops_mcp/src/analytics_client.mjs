import { mapWithConcurrency } from './concurrency.mjs';
import {
  getCwsAccessToken,
  getCwsConfig,
  getServiceAccountAccessToken,
  getServiceAccountConfig,
  getYearlyConstants,
  googleAuthedJsonFetch,
} from './google_auth.mjs';
import {
  getAllowedSiteHosts,
  resolveSiteAuditUrl,
  safeFetch,
  UrlValidationError,
} from './url_guard.mjs';

const GA4_SCOPE = ['https://www.googleapis.com/auth/analytics.readonly'];
const GSC_SCOPE = ['https://www.googleapis.com/auth/webmasters.readonly'];
const AUDIT_YEARLY_SITE_CONCURRENCY = 4;
const GSC_SITE_CACHE_TTL_MS = 10 * 60 * 1000;

const gscSiteCache = new Map();
const inFlightGscSiteRequests = new Map();

function getGscSiteCacheKey() {
  const cws = getCwsConfig();
  if (cws.configured) {
    return `cws:${cws.clientId}`;
  }
  const sa = getServiceAccountConfig();
  if (sa?.client_email) {
    return `sa:${sa.client_email}`;
  }
  return 'unconfigured';
}

function getCachedGscSiteUrl(cacheKey) {
  const entry = gscSiteCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() < entry.expiresAt) {
    return entry.siteUrl;
  }
  gscSiteCache.delete(cacheKey);
  return null;
}

function setCachedGscSiteUrl(cacheKey, siteUrl, ttlMs = GSC_SITE_CACHE_TTL_MS) {
  gscSiteCache.set(cacheKey, {
    siteUrl,
    expiresAt: Date.now() + ttlMs,
  });
}

export function clearGscSiteCache() {
  gscSiteCache.clear();
  inFlightGscSiteRequests.clear();
}

async function getGscBearerToken() {
  if (getCwsConfig().configured) {
    return getCwsAccessToken();
  }
  return getServiceAccountAccessToken(GSC_SCOPE);
}

function gscFetch(url, options = {}) {
  return googleAuthedJsonFetch(url, options, {
    getToken: getGscBearerToken,
    errorPrefix: 'Google Search Console API error',
  });
}

async function resolveGscSiteUrl(siteUrl) {
  const trimmed = (siteUrl || '').trim();
  if (trimmed) return trimmed;

  const cacheKey = getGscSiteCacheKey();
  const cached = getCachedGscSiteUrl(cacheKey);
  if (cached) return cached;

  const existing = inFlightGscSiteRequests.get(cacheKey);
  if (existing) return existing;

  const promise = Promise.resolve()
    .then(async () => {
      const listed = await gscListSites();
      const match =
        listed.sites.find((s) => s.siteUrl.includes('yearly.click')) || listed.sites[0];
      if (!match) {
        throw new Error(
          'No verified Google Search Console properties found for the authenticated account. Re-run `python3 scripts/connect_cws.py --sync` to grant Search Console read access.',
        );
      }
      return match.siteUrl;
    })
    .then((resolvedSiteUrl) => {
      if (inFlightGscSiteRequests.get(cacheKey) === promise) {
        setCachedGscSiteUrl(cacheKey, resolvedSiteUrl);
      }
      return resolvedSiteUrl;
    })
    .finally(() => {
      if (inFlightGscSiteRequests.get(cacheKey) === promise) {
        inFlightGscSiteRequests.delete(cacheKey);
      }
    });

  inFlightGscSiteRequests.set(cacheKey, promise);
  return promise;
}

export async function gscListSites() {
  const data = await gscFetch('https://www.googleapis.com/webmasters/v3/sites');
  return {
    sites: (data.siteEntry || []).map((s) => ({
      siteUrl: s.siteUrl,
      permissionLevel: s.permissionLevel,
    })),
  };
}

export async function gscQueryAnalytics({
  siteUrl,
  startDate,
  endDate,
  dimensions = ['query'],
  rowLimit = 50,
  searchType = 'web',
} = {}) {
  const targetSite = await resolveGscSiteUrl(siteUrl);

  const today = new Date();
  const defaultEnd = new Date(today.getTime() - 2 * 86400_000).toISOString().slice(0, 10);
  const defaultStart = new Date(today.getTime() - 30 * 86400_000).toISOString().slice(0, 10);

  const body = {
    startDate: startDate || defaultStart,
    endDate: endDate || defaultEnd,
    dimensions,
    rowLimit: Math.min(Math.max(1, Number(rowLimit) || 50), 250),
    type: searchType,
  };

  const data = await gscFetch(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(targetSite)}/searchAnalytics/query`,
    { method: 'POST', body: JSON.stringify(body) },
  );

  return {
    siteUrl: targetSite,
    startDate: body.startDate,
    endDate: body.endDate,
    dimensions,
    rows: (data.rows || []).map((r) => ({
      keys: r.keys,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: Number((r.ctr || 0).toFixed(4)),
      position: Number((r.position || 0).toFixed(2)),
    })),
  };
}

export async function gscInspectUrl({ inspectionUrl, siteUrl } = {}) {
  const targetSite = await resolveGscSiteUrl(siteUrl);
  const data = await gscFetch(
    'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
    {
      method: 'POST',
      body: JSON.stringify({
        inspectionUrl: inspectionUrl || 'https://yearly.click/',
        siteUrl: targetSite,
      }),
    },
  );
  const idx = data.inspectionResult?.indexStatusResult || {};
  return {
    siteUrl: targetSite,
    inspectionUrl: inspectionUrl || 'https://yearly.click/',
    verdict: idx.verdict || null,
    coverageState: idx.coverageState || null,
    indexingState: idx.indexingState || null,
    lastCrawlTime: idx.lastCrawlTime || null,
    googleCanonical: idx.googleCanonical || null,
    userCanonical: idx.userCanonical || null,
    robotsTxtState: idx.robotsTxtState || null,
  };
}

function gaFetch(url, options = {}) {
  return googleAuthedJsonFetch(url, options, {
    getToken: () => getServiceAccountAccessToken(GA4_SCOPE),
    errorPrefix: 'GA4 API error',
  });
}

function formatReportRows(report) {
  const dimHeaders = (report.dimensionHeaders || []).map((h) => h.name);
  const metricHeaders = (report.metricHeaders || []).map((h) => h.name);
  const rows = (report.rows || []).map((row) => {
    const obj = {};
    (row.dimensionValues || []).forEach((v, idx) => {
      obj[dimHeaders[idx] || `dim_${idx}`] = v.value;
    });
    (row.metricValues || []).forEach((v, idx) => {
      const raw = v.value;
      const num = Number(raw);
      obj[metricHeaders[idx] || `metric_${idx}`] = Number.isFinite(num) && raw !== '' ? num : raw;
    });
    return obj;
  });
  const totals = (report.totals || []).map((t) => {
    const obj = {};
    (t.metricValues || []).forEach((v, idx) => {
      const num = Number(v.value);
      obj[metricHeaders[idx] || `metric_${idx}`] = Number.isFinite(num) ? num : v.value;
    });
    return obj;
  });
  return {
    rowCount: report.rowCount ?? rows.length,
    dimensions: dimHeaders,
    metrics: metricHeaders,
    totals,
    rows,
  };
}

export async function ga4GetPropertySummary(propertyId) {
  const constants = getYearlyConstants();
  const pid = String(propertyId || constants.ga4PropertyId).replace(/^properties\//, '');
  const [property, streams] = await Promise.all([
    gaFetch(`https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(pid)}`),
    gaFetch(
      `https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(pid)}/dataStreams`,
    ),
  ]);
  return {
    propertyId: pid,
    displayName: property.displayName,
    timeZone: property.timeZone,
    currencyCode: property.currencyCode,
    createTime: property.createTime,
    dataStreams: (streams.dataStreams || []).map((s) => ({
      name: s.name,
      type: s.type,
      displayName: s.displayName,
      measurementId: s.webStreamData?.measurementId || null,
      defaultUri: s.webStreamData?.defaultUri || null,
    })),
  };
}

export async function ga4RunReport({
  propertyId,
  startDate = '28daysAgo',
  endDate = 'today',
  metrics = ['activeUsers', 'sessions', 'screenPageViews', 'eventCount', 'engagementRate'],
  dimensions = ['date'],
  dimensionFilter,
  orderByMetric,
  orderDesc = true,
  limit = 50,
} = {}) {
  const constants = getYearlyConstants();
  const pid = String(propertyId || constants.ga4PropertyId).replace(/^properties\//, '');
  const body = {
    dateRanges: [{ startDate, endDate }],
    metrics: metrics.map((name) => ({ name })),
    dimensions: dimensions.map((name) => ({ name })),
    limit: Math.min(Math.max(1, Number(limit) || 50), 250),
  };
  if (dimensionFilter && dimensionFilter.fieldName && dimensionFilter.value) {
    body.dimensionFilter = {
      filter: {
        fieldName: dimensionFilter.fieldName,
        stringFilter: {
          matchType: dimensionFilter.matchType || 'CONTAINS',
          value: dimensionFilter.value,
          caseSensitive: false,
        },
      },
    };
  }
  if (orderByMetric) {
    body.orderBys = [{ metric: { metricName: orderByMetric }, desc: Boolean(orderDesc) }];
  } else if (dimensions.includes('date')) {
    body.orderBys = [{ dimension: { dimensionName: 'date' }, desc: false }];
  }

  const report = await gaFetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(pid)}:runReport`,
    { method: 'POST', body: JSON.stringify(body) },
  );
  return {
    propertyId: pid,
    dateRange: { startDate, endDate },
    ...formatReportRows(report),
  };
}

export async function ga4RunRealtimeReport({
  propertyId,
  metrics = ['activeUsers', 'screenPageViews', 'eventCount'],
  dimensions = ['unifiedScreenName'],
  limit = 25,
} = {}) {
  const constants = getYearlyConstants();
  const pid = String(propertyId || constants.ga4PropertyId).replace(/^properties\//, '');
  const body = {
    metrics: metrics.map((name) => ({ name })),
    dimensions: dimensions.map((name) => ({ name })),
    limit: Math.min(Math.max(1, Number(limit) || 25), 100),
  };
  const report = await gaFetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(pid)}:runRealtimeReport`,
    { method: 'POST', body: JSON.stringify(body) },
  );
  return {
    propertyId: pid,
    realtime: true,
    ...formatReportRows(report),
  };
}

export async function ga4GetYearlyFunnel({ propertyId, days = 28 } = {}) {
  const startDate = `${Math.min(Math.max(1, Number(days) || 28), 365)}daysAgo`;
  const [daily, events, pages, channels] = await Promise.all([
    ga4RunReport({
      propertyId,
      startDate,
      endDate: 'today',
      metrics: ['activeUsers', 'newUsers', 'sessions', 'screenPageViews', 'eventCount', 'engagementRate'],
      dimensions: ['date'],
      limit: 90,
    }),
    ga4RunReport({
      propertyId,
      startDate,
      endDate: 'today',
      metrics: ['eventCount', 'totalUsers'],
      dimensions: ['eventName'],
      orderByMetric: 'eventCount',
      limit: 30,
    }),
    ga4RunReport({
      propertyId,
      startDate,
      endDate: 'today',
      metrics: ['screenPageViews', 'activeUsers', 'sessions', 'engagementRate'],
      dimensions: ['pagePath'],
      orderByMetric: 'screenPageViews',
      limit: 25,
    }),
    ga4RunReport({
      propertyId,
      startDate,
      endDate: 'today',
      metrics: ['sessions', 'activeUsers', 'engagementRate'],
      dimensions: ['sessionDefaultChannelGroup'],
      orderByMetric: 'sessions',
      limit: 15,
    }),
  ]);

  return {
    propertyId: daily.propertyId,
    windowDays: days,
    dailyTrend: daily.rows,
    eventBreakdown: events.rows,
    topPages: pages.rows,
    acquisitionChannels: channels.rows,
  };
}

export async function ga4ListCustomDefinitions(propertyId) {
  const constants = getYearlyConstants();
  const pid = String(propertyId || constants.ga4PropertyId).replace(/^properties\//, '');
  const [keyEvents, customDimensions] = await Promise.all([
    gaFetch(
      `https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(pid)}/keyEvents`,
    ).catch((err) => ({ error: err.message, keyEvents: [] })),
    gaFetch(
      `https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(pid)}/customDimensions`,
    ).catch((err) => ({ error: err.message, customDimensions: [] })),
  ]);
  return {
    propertyId: pid,
    keyEvents: keyEvents.keyEvents || [],
    customDimensions: customDimensions.customDimensions || [],
  };
}

export async function auditYearlySite(
  paths = ['/', '/quiz/', '/privacy.html', '/terms.html'],
  fetchOptions = {},
) {
  const { siteBaseUrl, ga4MeasurementId, googleAdsId, cwsExtensionId, gcpProjectNumber } =
    getYearlyConstants();
  const allowedHosts = getAllowedSiteHosts(siteBaseUrl);
  const results = await mapWithConcurrency(
    paths,
    AUDIT_YEARLY_SITE_CONCURRENCY,
    async (rawPath) => {
      const start = Date.now();
      let targetUrl = typeof rawPath === 'string' ? rawPath : String(rawPath);
      try {
        targetUrl = resolveSiteAuditUrl(rawPath, siteBaseUrl).toString();
        const { response: resp, finalUrl } = await safeFetch(targetUrl, {
          allowedHosts,
          headers: { 'User-Agent': 'YearlyOpsMCP/1.0' },
          ...fetchOptions,
        });
        const html = await resp.text();
        const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const descMatch = html.match(
          /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i,
        );
        const canonicalMatch = html.match(
          /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i,
        );
        const gwmFlagMatch = html.match(/YEARLY_GWM_MARKETPLACE_APPROVED\s*=\s*(true|false)/i);
        return {
          url: targetUrl,
          finalUrl,
          status: resp.status,
          ok: resp.ok,
          latencyMs: Date.now() - start,
          title: titleMatch ? titleMatch[1].trim() : null,
          metaDescriptionLength: descMatch ? descMatch[1].trim().length : 0,
          canonical: canonicalMatch ? canonicalMatch[1].trim() : null,
          hasGa4Tag: html.includes(ga4MeasurementId),
          hasGoogleAdsTag: html.includes(googleAdsId),
          hasCwsLink: html.includes(cwsExtensionId),
          hasGwmLink: html.includes(`workspace.google.com/marketplace/app/yearly/${gcpProjectNumber}`),
          gwmMarketplaceApprovedFlag: gwmFlagMatch ? gwmFlagMatch[1].toLowerCase() === 'true' : null,
        };
      } catch (err) {
        const blocked = err instanceof UrlValidationError;
        return {
          url: targetUrl,
          ok: false,
          blocked,
          latencyMs: Date.now() - start,
          error: err?.message || 'Outbound site audit request failed.',
        };
      }
    },
  );
  return { siteBaseUrl, auditedAtUtc: new Date().toISOString(), pages: results };
}
