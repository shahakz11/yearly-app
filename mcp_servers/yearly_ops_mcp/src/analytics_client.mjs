import { getServiceAccountAccessToken, getYearlyConstants } from './google_auth.mjs';

const GA4_SCOPE = ['https://www.googleapis.com/auth/analytics.readonly'];

async function gaFetch(url, options = {}) {
  const token = await getServiceAccountAccessToken(GA4_SCOPE);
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
    throw new Error(`GA4 API error (HTTP ${resp.status}): ${msg}`);
  }
  return json;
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

export async function auditYearlySite(paths = ['/', '/quiz/', '/privacy.html', '/terms.html']) {
  const { siteBaseUrl, ga4MeasurementId, googleAdsId, cwsExtensionId, gcpProjectNumber } =
    getYearlyConstants();
  const results = [];
  for (const rawPath of paths) {
    const cleanPath = rawPath.startsWith('http')
      ? rawPath
      : `${siteBaseUrl}${rawPath.startsWith('/') ? '' : '/'}${rawPath}`;
    const start = Date.now();
    try {
      const resp = await fetch(cleanPath, {
        redirect: 'follow',
        headers: { 'User-Agent': 'YearlyOpsMCP/1.0' },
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
      results.push({
        url: cleanPath,
        finalUrl: resp.url,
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
      });
    } catch (err) {
      results.push({
        url: cleanPath,
        ok: false,
        latencyMs: Date.now() - start,
        error: err.message,
      });
    }
  }
  return { siteBaseUrl, auditedAtUtc: new Date().toISOString(), pages: results };
}
