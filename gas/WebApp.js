/**
 * Auto-Gifter Google Apps Script Web App (JSON API)
 *
 * Exposes a headless JSON API for the Chrome Extension and external clients:
 * - Public read-only endpoints (doGet):
 *   - ?action=ping: Service health check
 *   - ?action=catalog: Affiliate gift card catalog
 * - Authenticated read-only endpoints (doGet, requires AUTOGIFTER_API_TOKEN):
 *   - ?action=events&days=14&token=...: Scans Google Calendar for celebrations in the next N days
 *   - ?action=get_settings&token=...: Reads reminder settings
 *   - ?action=history&token=...: Retrieves logged celebrations audit trail
 *   - ?action=health_logs&token=...: Retrieves diagnostic logs
 * - Authenticated state-changing & telemetry endpoints (doPost, JSON body with token):
 *   - action=save_settings: Saves reminder settings
 *   - action=sync_all: Batch enriches upcoming celebrations
 *   - action=log_gift: Logs a gift send
 *   - action=test_alert: Sends a test webhook alert
 *   - action=telemetry: Ingests structured telemetry logs
 */

/* global ContentService, Calendar, PropertiesService, CacheService, Session */

var TELEMETRY_TOKEN_PROP_KEY = 'AUTOGIFTER_TELEMETRY_TOKEN';
var TEST_ALERT_SECRET_PROP_KEY = 'AUTOGIFTER_TEST_ALERT_SECRET';
var MAX_PAYLOAD_BYTES = 32768;
var MAX_TELEMETRY_BATCH_SIZE = 20;
var RATE_LIMIT_WINDOW_SECONDS = 60;
var TELEMETRY_RATE_LIMIT_MAX = 30;
var TEST_ALERT_RATE_LIMIT_MAX = 5;

var API_TOKEN_PROPERTY_KEY = 'AUTOGIFTER_API_TOKEN';

var _core = (typeof AutoGifterCore !== 'undefined')
  ? AutoGifterCore
  : (typeof require !== 'undefined' ? require('./CoreEngine') : null);

var _obs = (typeof Observability !== 'undefined')
  ? Observability
  : (typeof require !== 'undefined' ? (function() {
      try { return require('./Observability'); } catch (_) { return null; }
    })() : null);

var _reminderHelper = (typeof ReminderHelper !== 'undefined')
  ? ReminderHelper
  : (typeof require !== 'undefined' ? (function() {
      try { return require('./ReminderHelper'); } catch (_) { return null; }
    })() : null);

var _fallbackRateLimits = {};

/**
 * Verifies that the HTTP caller has an active authenticated Google user session.
 * Works with least-privilege scopes (checks both Session.getActiveUser().getEmail()
 * and Session.getTemporaryActiveUserKey(), which does not require userinfo.email).
 * Fails closed when Session is unavailable or anonymous.
 *
 * @return {{ authorized: boolean, statusCode?: number, error?: string }}
 */
function requireAuthenticatedUser() {
  if (typeof Session === 'undefined' || !Session) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Unauthorized: active authenticated user session required.'
    };
  }

  var activeEmail = '';
  try {
    if (typeof Session.getActiveUser === 'function') {
      var user = Session.getActiveUser();
      if (user && typeof user.getEmail === 'function') {
        activeEmail = String(user.getEmail() || '').trim();
      }
    }
  } catch (_) {}

  var tempKey = '';
  try {
    if (typeof Session.getTemporaryActiveUserKey === 'function') {
      tempKey = String(Session.getTemporaryActiveUserKey() || '').trim();
    }
  } catch (_) {}

  if (!activeEmail && !tempKey) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Unauthorized: active authenticated user session required.'
    };
  }

  return { authorized: true };
}

/**
 * Constant-time string comparison to prevent timing side-channels when verifying tokens.
 *
 * @param {string} a
 * @param {string} b
 * @return {boolean}
 */
function constantTimeEqual(a, b) {
  return constantTimeEquals(a, b);
}

/**
 * Retrieves the configured telemetry shared secret from ScriptProperties (or UserProperties fallback).
 * Never logs the token value.
 *
 * @return {string|null}
 */
function getConfiguredTelemetryToken() {
  try {
    if (typeof PropertiesService !== 'undefined') {
      if (PropertiesService.getScriptProperties) {
        var scriptToken = PropertiesService.getScriptProperties().getProperty(TELEMETRY_TOKEN_PROP_KEY);
        if (scriptToken && String(scriptToken).trim()) return String(scriptToken).trim();
      }
      if (PropertiesService.getUserProperties) {
        var userToken = PropertiesService.getUserProperties().getProperty(TELEMETRY_TOKEN_PROP_KEY);
        if (userToken && String(userToken).trim()) return String(userToken).trim();
      }
    }
  } catch (_) {}
  return null;
}

/**
 * Verifies a caller-supplied shared token against the configured secret.
 * Fails closed when no secret is configured.
 *
 * @param {string} providedToken
 * @return {boolean}
 */
function isAuthorizedTelemetryRequest(providedToken) {
  var expected = getConfiguredTelemetryToken();
  if (!expected) return false;
  if (typeof providedToken !== 'string' || !providedToken) return false;
  return constantTimeEqual(providedToken, expected);
}

/**
 * Verifies that a test_alert caller presents either the configured telemetry token,
 * the dedicated test_alert shared secret in Script Properties, or an authenticated
 * Google Workspace session matching the deploying account.
 *
 * @param {Object} e HTTP event parameter
 * @param {Object} [payload] Parsed POST JSON payload or query parameters
 * @return {boolean}
 */
function isAuthorizedTestAlertRequest(e, payload) {
  var params = (e && e.parameter) || {};
  var body = payload || {};
  var providedToken = body.token || params.token || '';
  var providedSecret = body.secret || body.token || params.secret || params.token || '';

  // 1. Verified telemetry shared token (AUTOGIFTER_TELEMETRY_TOKEN)
  if (isAuthorizedTelemetryRequest(providedToken)) {
    return true;
  }

  // 2. Verified dedicated test_alert shared secret (AUTOGIFTER_TEST_ALERT_SECRET)
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties) {
      var expectedSecret = PropertiesService.getScriptProperties().getProperty(TEST_ALERT_SECRET_PROP_KEY);
      if (expectedSecret && typeof expectedSecret === 'string' && expectedSecret.trim()) {
        if (typeof providedSecret === 'string' && providedSecret.length > 0 && constantTimeEqual(providedSecret, expectedSecret.trim())) {
          return true;
        }
      }
    }
  } catch (_) {}

  // 3. Authenticated Google Workspace caller matching the deploying user
  try {
    if (typeof Session !== 'undefined' && Session.getActiveUser && Session.getEffectiveUser) {
      var activeEmail = Session.getActiveUser().getEmail();
      var effectiveEmail = Session.getEffectiveUser().getEmail();
      if (activeEmail && effectiveEmail && String(activeEmail).toLowerCase() === String(effectiveEmail).toLowerCase()) {
        return true;
      }
    }
  } catch (_) {}

  return false;
}

/**
 * Enforces a fixed-window rate limit using Apps Script CacheService (with in-memory fallback).
 *
 * @param {string} bucket
 * @param {number} maxRequests
 * @param {number} windowSeconds
 * @return {{ allowed: boolean, count: number, limit: number }}
 */
function checkRateLimit(bucket, maxRequests, windowSeconds) {
  var windowId = Math.floor(Date.now() / (windowSeconds * 1000));
  var cacheKey = 'rl:' + bucket + ':' + windowId;

  try {
    if (typeof CacheService !== 'undefined' && CacheService.getScriptCache) {
      var cache = CacheService.getScriptCache();
      var currentRaw = cache.get(cacheKey);
      var current = currentRaw ? parseInt(currentRaw, 10) : 0;
      if (isNaN(current) || current < 0) current = 0;
      if (current >= maxRequests) {
        return { allowed: false, count: current, limit: maxRequests };
      }
      var nextCount = current + 1;
      cache.put(cacheKey, String(nextCount), windowSeconds);
      return { allowed: true, count: nextCount, limit: maxRequests };
    }
  } catch (_) {}

  var memCount = _fallbackRateLimits[cacheKey] || 0;
  if (memCount >= maxRequests) {
    return { allowed: false, count: memCount, limit: maxRequests };
  }
  _fallbackRateLimits[cacheKey] = memCount + 1;
  return { allowed: true, count: memCount + 1, limit: maxRequests };
}

/**
 * Reads the configured deployment API secret token from UserProperties or ScriptProperties.
 * Fails closed (returns null) if PropertiesService is unavailable or the token is missing/empty.
 *
 * @return {string|null}
 */
function getConfiguredApiToken() {
  try {
    if (typeof PropertiesService === 'undefined' || !PropertiesService) {
      return null;
    }
    if (typeof PropertiesService.getUserProperties === 'function') {
      var userProps = PropertiesService.getUserProperties();
      var userToken = userProps && typeof userProps.getProperty === 'function'
        ? userProps.getProperty(API_TOKEN_PROPERTY_KEY)
        : null;
      if (typeof userToken === 'string' && userToken.trim().length > 0) {
        return userToken.trim();
      }
    }
    if (typeof PropertiesService.getScriptProperties === 'function') {
      var scriptProps = PropertiesService.getScriptProperties();
      var scriptToken = scriptProps && typeof scriptProps.getProperty === 'function'
        ? scriptProps.getProperty(API_TOKEN_PROPERTY_KEY)
        : null;
      if (typeof scriptToken === 'string' && scriptToken.trim().length > 0) {
        return scriptToken.trim();
      }
    }
  } catch (_) {
    return null;
  }
  return null;
}

/**
 * Constant-time string comparison to prevent timing side-channel leaks.
 * Never returns early on length mismatch and rejects empty strings.
 *
 * @param {string} a
 * @param {string} b
 * @return {boolean}
 */
function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  var lenA = a.length;
  var lenB = b.length;
  var maxLen = lenA > lenB ? lenA : lenB;
  var diff = lenA ^ lenB;
  for (var i = 0; i < maxLen; i++) {
    var codeA = i < lenA ? a.charCodeAt(i) : 0;
    var codeB = i < lenB ? b.charCodeAt(i) : 0;
    diff |= (codeA ^ codeB);
  }
  return diff === 0 && lenA > 0;
}

/**
 * Extracts a caller-supplied API token from a request parameter or JSON body object.
 *
 * @param {Object} source
 * @return {string}
 */
function extractRequestToken(source) {
  if (!source || typeof source !== 'object') {
    return '';
  }
  if (typeof source.token === 'string' && source.token.length > 0) {
    return source.token;
  }
  if (typeof source.apiToken === 'string' && source.apiToken.length > 0) {
    return source.apiToken;
  }
  return '';
}

/**
 * Validates the caller-supplied token against AUTOGIFTER_API_TOKEN.
 * Fails closed when the server-side token is missing or empty.
 * Never logs or includes raw token values in error messages.
 *
 * @param {Object} source Request parameters (GET) or JSON body (POST)
 * @return {{authorized: boolean, statusCode?: number, error?: string}}
 */
function authorizeRequest(source) {
  var configuredToken = getConfiguredApiToken();
  if (!configuredToken) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Unauthorized: server API token is not configured.'
    };
  }
  var providedToken = extractRequestToken(source);
  if (!providedToken || !constantTimeEquals(providedToken, configuredToken)) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Unauthorized: missing or invalid API token.'
    };
  }
  return { authorized: true };
}

/**
 * Validates the caller-supplied token against AUTOGIFTER_API_TOKEN or AUTOGIFTER_TELEMETRY_TOKEN
 * for telemetry/diagnostic endpoints (health_logs, telemetry, test_alert).
 * Fails closed when neither server-side token is configured.
 *
 * @param {Object} source Request parameters (GET) or JSON body (POST)
 * @return {{authorized: boolean, statusCode?: number, error?: string}}
 */
function authorizeTelemetryOrApiRequest(source) {
  var configuredApiToken = getConfiguredApiToken();
  var configuredTelemetryToken = getConfiguredTelemetryToken();
  if (!configuredApiToken && !configuredTelemetryToken) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Unauthorized: server API token is not configured.'
    };
  }
  var providedToken = extractRequestToken(source);
  if (!providedToken) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Unauthorized: missing or invalid API token.'
    };
  }
  var matchesApi = Boolean(configuredApiToken && constantTimeEquals(providedToken, configuredApiToken));
  var matchesTelemetry = Boolean(configuredTelemetryToken && constantTimeEquals(providedToken, configuredTelemetryToken));
  if (!matchesApi && !matchesTelemetry) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Unauthorized: missing or invalid API token.'
    };
  }
  return { authorized: true };
}

/**
 * Parses reminder day arrays from JSON strings, comma-separated strings, or arrays.
 *
 * @param {*} rawParam
 * @param {number[]} fallback
 * @return {number[]}
 */
function parseRemindersParam(rawParam, fallback) {
  var defaultReminders = Array.isArray(fallback) && fallback.length > 0 ? fallback : [7, 3];
  var parsed = defaultReminders;
  if (rawParam !== undefined && rawParam !== null && rawParam !== '') {
    try {
      if (typeof rawParam === 'string') {
        if (rawParam.indexOf('[') !== -1) {
          parsed = JSON.parse(rawParam);
        } else {
          parsed = rawParam.split(',')
            .map(function (s) { return parseInt(s.trim(), 10); })
            .filter(function (n) { return !isNaN(n) && n > 0; });
        }
      } else if (Array.isArray(rawParam)) {
        parsed = rawParam
          .map(function (n) { return parseInt(n, 10); })
          .filter(function (n) { return !isNaN(n) && n > 0; });
      }
    } catch (_) {
      parsed = defaultReminders;
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return defaultReminders;
  }
  return parsed;
}

/**
 * HTTP GET Request Handler
 *
 * @param {Object} e HTTP event parameter
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doGet(e) {
  try {
    var sessionAuth = requireAuthenticatedUser();
    if (!sessionAuth.authorized) {
      return jsonResponse({
        status: 'error',
        code: sessionAuth.statusCode,
        error: sessionAuth.error
      }, sessionAuth.statusCode);
    }

    var params = (e && e.parameter) || {};
    var action = params.action || 'ping';

    var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);

    switch (action) {
      case 'ping':
        return jsonResponse({
          status: 'ok',
          service: 'Auto-Gifter GAS Backend',
          version: '1.0.0',
          timestamp: new Date().toISOString()
        });

      case 'catalog': {
        var catalog = core && core.getCatalog ? core.getCatalog() : [];
        return jsonResponse({
          status: 'ok',
          catalog: catalog
        });
      }

      case 'save_settings':
      case 'sync_all':
      case 'log_gift': {
        var mutateAuth = authorizeRequest(params);
        if (!mutateAuth.authorized) {
          return jsonResponse({
            status: 'error',
            code: mutateAuth.statusCode,
            error: mutateAuth.error
          }, mutateAuth.statusCode);
        }
        return jsonResponse({
          status: 'error',
          code: 405,
          error: 'Method not allowed: action "' + action + '" must be sent via POST with JSON body.'
        }, 405);
      }

      case 'test_alert': {
        var testAlertGetAuth = authorizeTelemetryOrApiRequest(params);
        if (!testAlertGetAuth.authorized) {
          return jsonResponse({
            status: 'error',
            code: testAlertGetAuth.statusCode,
            error: testAlertGetAuth.error
          }, testAlertGetAuth.statusCode);
        }
        return jsonResponse({
          status: 'error',
          code: 405,
          error: 'Method not allowed: action "test_alert" must be sent via POST with JSON body.'
        }, 405);
      }

      case 'events': {
        var eventsAuth = authorizeRequest(params);
        if (!eventsAuth.authorized) {
          return jsonResponse({
            status: 'error',
            code: eventsAuth.statusCode,
            error: eventsAuth.error
          }, eventsAuth.statusCode);
        }
        var days = parseInt(params.days || '14', 10);
        if (isNaN(days) || days <= 0) days = 14;
        var upcoming = getUpcomingCelebrations(days);
        return jsonResponse({
          status: 'ok',
          days: days,
          count: upcoming.length,
          events: upcoming
        });
      }

      case 'get_settings': {
        var settingsAuth = authorizeRequest(params);
        if (!settingsAuth.authorized) {
          return jsonResponse({
            status: 'error',
            code: settingsAuth.statusCode,
            error: settingsAuth.error
          }, settingsAuth.statusCode);
        }
        var currentReminders = getUserReminderSettings();
        return jsonResponse({
          status: 'ok',
          reminders: currentReminders
        });
      }

      case 'history': {
        var historyAuth = authorizeRequest(params);
        if (!historyAuth.authorized) {
          return jsonResponse({
            status: 'error',
            code: historyAuth.statusCode,
            error: historyAuth.error
          }, historyAuth.statusCode);
        }
        return jsonResponse({
          status: 'ok',
          count: 0,
          history: []
        });
      }

      case 'health_logs': {
        var healthAuth = authorizeTelemetryOrApiRequest(params);
        if (!healthAuth.authorized) {
          return jsonResponse({
            status: 'error',
            code: healthAuth.statusCode,
            error: healthAuth.error
          }, healthAuth.statusCode);
        }
        return jsonResponse({
          status: 'ok',
          count: 0,
          logs: []
        });
      }

      default:
        return jsonResponse({
          status: 'error',
          error: 'Unknown action: ' + action
        }, 400);
    }
  } catch (err) {
    return jsonResponse({
      status: 'error',
      error: err && err.message ? err.message : String(err)
    }, 500);
  }
}

/**
 * HTTP POST Request Handler
 *
 * Requires a valid AUTOGIFTER_API_TOKEN in the JSON request body (`token`).
 *
 * @param {Object} e HTTP event parameter
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function doPost(e) {
  try {
    var sessionAuth = requireAuthenticatedUser();
    if (!sessionAuth.authorized) {
      return jsonResponse({
        status: 'error',
        code: sessionAuth.statusCode,
        error: sessionAuth.error
      }, sessionAuth.statusCode);
    }

    var rawContents = (e && e.postData && typeof e.postData.contents === 'string') ? e.postData.contents : '';
    var payload = {};
    if (rawContents) {
      try {
        var parsedBody = JSON.parse(rawContents);
        if (parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
          payload = parsedBody;
        }
      } catch (_) {
        payload = {};
      }
    }

    var action = (typeof payload.action === 'string' && payload.action)
      || ((e && e.parameter && e.parameter.action) || 'log_gift');

    var auth;
    if (action === 'test_alert') {
      var tokenAuth = authorizeTelemetryOrApiRequest(payload);
      if (tokenAuth.authorized || isAuthorizedTestAlertRequest(null, payload)) {
        auth = { authorized: true };
      } else {
        auth = tokenAuth;
      }
    } else if (action === 'telemetry') {
      auth = authorizeTelemetryOrApiRequest(payload);
    } else {
      auth = authorizeRequest(payload);
    }
    if (!auth.authorized) {
      return jsonResponse({
        status: 'error',
        code: auth.statusCode,
        error: auth.error
      }, auth.statusCode);
    }

    if (action === 'telemetry') {
      var payloadSize = rawContents ? rawContents.length : JSON.stringify(payload).length;
      if (payloadSize > MAX_PAYLOAD_BYTES) {
        return jsonResponse({
          status: 'error',
          code: 413,
          error: 'Payload exceeds maximum allowed size (' + MAX_PAYLOAD_BYTES + ' bytes)'
        }, 413);
      }

      var logs = payload.logs;
      if (logs === undefined && payload.log) {
        logs = [payload.log];
      } else if (logs === undefined) {
        logs = [];
      }
      if (!Array.isArray(logs)) {
        return jsonResponse({
          status: 'error',
          code: 400,
          error: 'Invalid telemetry payload: logs must be an array'
        }, 400);
      }
      if (logs.length > MAX_TELEMETRY_BATCH_SIZE) {
        return jsonResponse({
          status: 'error',
          code: 400,
          error: 'Telemetry batch exceeds maximum length of ' + MAX_TELEMETRY_BATCH_SIZE
        }, 400);
      }

      var telemetryRate = checkRateLimit('telemetry', TELEMETRY_RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_SECONDS);
      if (!telemetryRate.allowed) {
        return jsonResponse({
          status: 'error',
          code: 429,
          error: 'Rate limit exceeded for telemetry'
        }, 429);
      }

      var received = 0;
      for (var k = 0; k < logs.length; k++) {
        var item = logs[k];
        if (item && typeof item === 'object' && _obs) {
          _obs.log(
            item.severity || 'INFO',
            item.component || 'Extension',
            item.message || '',
            item.meta || {},
            item.error || null,
            item.surface || 'extension'
          );
          received++;
        }
      }
      return jsonResponse({
        status: 'ok',
        received: received
      });
    }

    if (action === 'test_alert') {
      var alertPayloadSize = rawContents ? rawContents.length : JSON.stringify(payload).length;
      if (alertPayloadSize > MAX_PAYLOAD_BYTES) {
        return jsonResponse({
          status: 'error',
          code: 413,
          error: 'Payload exceeds maximum allowed size (' + MAX_PAYLOAD_BYTES + ' bytes)'
        }, 413);
      }

      var customWebhook = payload.url || payload.webhookUrl || null;
      if (customWebhook && (!_obs || !_obs.isAllowedWebhookUrl || !_obs.isAllowedWebhookUrl(customWebhook))) {
        return jsonResponse({
          status: 'error',
          code: 400,
          error: 'Webhook URL is not on the approved host allowlist'
        }, 400);
      }

      var alertRate = checkRateLimit('test_alert', TEST_ALERT_RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_SECONDS);
      if (!alertRate.allowed) {
        return jsonResponse({
          status: 'error',
          code: 429,
          error: 'Rate limit exceeded for test_alert'
        }, 429);
      }

      var alertOutcome = _obs && _obs.sendTestAlert
        ? _obs.sendTestAlert(customWebhook)
        : { success: false, message: 'Observability unavailable' };
      return jsonResponse({
        status: alertOutcome.success ? 'ok' : 'error',
        message: alertOutcome.message
      }, alertOutcome.success ? 200 : 400);
    }

    if (action === 'save_settings') {
      var newReminders = parseRemindersParam(payload.reminders, [7, 3]);
      saveUserReminderSettings(newReminders);
      return jsonResponse({
        status: 'ok',
        saved: true,
        reminders: newReminders
      });
    }

    if (action === 'sync_all') {
      var syncDays = parseInt(payload.days || '90', 10);
      if (isNaN(syncDays) || syncDays <= 0) syncDays = 90;
      var reminderDays = getUserReminderSettings();
      if (payload.reminders !== undefined && payload.reminders !== null) {
        reminderDays = parseRemindersParam(payload.reminders, reminderDays);
        saveUserReminderSettings(reminderDays);
      }
      var syncResult = syncAllCelebrations(syncDays, reminderDays);
      return jsonResponse({
        status: 'ok',
        sync: syncResult
      });
    }

    if (action === 'log_gift') {
      return jsonResponse({
        status: 'ok',
        logged: false,
        message: 'Google Sheets logging is disabled (least-privilege zero-database mode).'
      });
    }

    return jsonResponse({
      status: 'error',
      error: 'Unsupported POST action: ' + action
    }, 400);
  } catch (err) {
    return jsonResponse({
      status: 'error',
      error: err && err.message ? err.message : String(err)
    }, 500);
  }
}

/**
 * Helper to get user-configured reminder days from persistent PropertiesService.
 */
function getUserReminderSettings() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var val = PropertiesService.getUserProperties().getProperty('autogifter_reminders');
      if (val) {
        var parsed = JSON.parse(val);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    }
  } catch (_) {}
  return [7, 3];
}

/**
 * Helper to save user-configured reminder days to persistent PropertiesService.
 */
function saveUserReminderSettings(reminders) {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().setProperty('autogifter_reminders', JSON.stringify(reminders));
    }
  } catch (_) {}
}

/**
 * Helper to read configured FloristOne affiliate ID from PropertiesService with default fallback.
 */
function getConfiguredFloristAffiliateId(core) {
  try {
    if (typeof PropertiesService !== 'undefined') {
      var userProps = PropertiesService.getUserProperties ? PropertiesService.getUserProperties() : null;
      var userVal = userProps && (userProps.getProperty('floristAffiliateId') || userProps.getProperty('autogifter_florist_affiliate_id'));
      if (userVal && String(userVal).trim()) {
        return String(userVal).trim();
      }
      var scriptProps = PropertiesService.getScriptProperties ? PropertiesService.getScriptProperties() : null;
      var scriptVal = scriptProps && (scriptProps.getProperty('floristAffiliateId') || scriptProps.getProperty('autogifter_florist_affiliate_id'));
      if (scriptVal && String(scriptVal).trim()) {
        return String(scriptVal).trim();
      }
    }
  } catch (_) {}
  return (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209';
}

/**
 * Pads a number to 2 digits for YYYY-MM-DD formatting.
 */
function webPad2(n) {
  return n < 10 ? '0' + n : String(n);
}

/**
 * Formats year, 0-indexed month, and day into YYYY-MM-DD.
 */
function webFormatDateYMD(year, monthZeroIndexed, day) {
  return year + '-' + webPad2(monthZeroIndexed + 1) + '-' + webPad2(day);
}

/**
 * Returns true if a Calendar API v3 event is an all-day event.
 */
function webIsAllDayEvent(event) {
  return Boolean(event && event.start && event.start.date && !event.start.dateTime);
}

/**
 * Extracts a safe local Date from a Calendar API v3 event's start field.
 */
function webGetEventStartDate(event) {
  if (event && event.start) {
    if (event.start.date) {
      var parts = String(event.start.date).split('-');
      if (parts.length === 3) {
        return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
      }
    }
    if (event.start.dateTime) {
      var parsed = new Date(event.start.dateTime);
      if (!isNaN(parsed.getTime())) return parsed;
    }
  }
  return new Date();
}

/**
 * Extracts YYYY-MM-DD from a Calendar API v3 event.
 */
function webGetEventDateString(event) {
  if (event && event.start && event.start.date) {
    return String(event.start.date).slice(0, 10);
  }
  var d = webGetEventStartDate(event);
  try {
    return d.toISOString().split('T')[0];
  } catch (_) {
    return String(d).slice(0, 10);
  }
}

/**
 * Extracts the end Date from a Calendar API v3 event.
 */
function webGetEventEndDate(event, fallbackStart) {
  if (event && event.end) {
    if (event.end.dateTime) {
      var parsed = new Date(event.end.dateTime);
      if (!isNaN(parsed.getTime())) return parsed;
    }
    if (event.end.date) {
      var parts = String(event.end.date).split('-');
      if (parts.length === 3) {
        return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
      }
    }
  }
  var base = fallbackStart || webGetEventStartDate(event);
  return new Date(base.getTime() + 3600000);
}

/**
 * Lists all events in a calendar within [startDate, endDate] via Calendar.Events.list.
 */
function webListEventsInRange(calendarId, startDate, endDate) {
  var items = [];
  if (typeof Calendar === 'undefined' || !Calendar.Events || typeof Calendar.Events.list !== 'function') {
    return items;
  }
  var pageToken = null;
  do {
    var args = {
      timeMin: startDate.toISOString(),
      timeMax: endDate.toISOString(),
      singleEvents: true,
      orderBy: 'startTime'
    };
    if (pageToken) args.pageToken = pageToken;
    var resp = Calendar.Events.list(calendarId, args);
    if (resp && Array.isArray(resp.items)) {
      for (var i = 0; i < resp.items.length; i++) {
        items.push(resp.items[i]);
      }
    }
    pageToken = resp && resp.nextPageToken ? resp.nextPageToken : null;
  } while (pageToken);
  return items;
}

/**
 * Calculates reminder minutes before a Calendar API v3 event so alerts trigger at
 * 11:00 AM in the user's Google Calendar timezone.
 */
function getReminderMinutesFor11Am(event, days, timeZone) {
  var helper = _reminderHelper || (typeof ReminderHelper !== 'undefined' ? ReminderHelper : null);
  if (helper && typeof helper.getReminderMinutesFor11Am === 'function') {
    return helper.getReminderMinutesFor11Am(event, days, timeZone);
  }
  var d = Number(days);
  if (isNaN(d) || d <= 0) d = 1;
  return (d * 24 - 11) * 60;
}

/**
 * Builds Calendar API v3 reminders payload for a list of reminder days.
 */
function webBuildRemindersPayload(event, reminders) {
  var overrides = [];
  for (var r = 0; r < reminders.length; r++) {
    var rDays = Number(reminders[r]);
    if (!isNaN(rDays) && rDays > 0) {
      overrides.push({
        method: 'popup',
        minutes: getReminderMinutesFor11Am(event, rDays)
      });
    }
  }
  return {
    useDefault: false,
    overrides: overrides
  };
}

/**
 * Batch scans and enriches all upcoming celebrations in the calendar via Calendar Advanced Service.
 *
 * @param {number} [days=30]
 * @param {number[]} [reminderDays]
 * @return {Object}
 */
function syncAllCelebrations(days, reminderDays) {
  var d = (typeof days === 'number' && days > 0) ? days : 30;
  var reminders = (Array.isArray(reminderDays) && reminderDays.length > 0) ? reminderDays : getUserReminderSettings();
  var now = new Date();
  var startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  var future = new Date(now.getTime() + d * 24 * 60 * 60 * 1000);

  console.log('[Auto-Gifter WebApp] syncAllCelebrations started for ' + d + ' days (' + startDate.toISOString() + ' to ' + future.toISOString() + ') with reminders: ' + JSON.stringify(reminders));

  if (typeof Calendar === 'undefined' || !Calendar.Events) {
    console.error('[Auto-Gifter WebApp] Calendar Advanced Service not defined');
    return { scanned: 0, enriched: 0, events: [] };
  }

  var cals = [];
  var seenIds = {};
  var allCals = [];
  try {
    if (Calendar.CalendarList && typeof Calendar.CalendarList.list === 'function') {
      var pageToken = null;
      do {
        var listResp = Calendar.CalendarList.list(pageToken ? { pageToken: pageToken } : {});
        if (listResp && Array.isArray(listResp.items)) {
          for (var ci = 0; ci < listResp.items.length; ci++) {
            allCals.push(listResp.items[ci]);
          }
        }
        pageToken = listResp && listResp.nextPageToken ? listResp.nextPageToken : null;
      } while (pageToken);
    }
  } catch (err) {
    console.log('[Auto-Gifter WebApp] Note fetching all calendars: ' + err);
  }

  var primaryAdded = false;
  for (var pi = 0; pi < allCals.length; pi++) {
    if (allCals[pi] && (allCals[pi].primary || allCals[pi].id === 'primary')) {
      cals.push(allCals[pi]);
      seenIds['primary'] = true;
      if (allCals[pi].id) seenIds[String(allCals[pi].id).toLowerCase()] = true;
      primaryAdded = true;
      break;
    }
  }
  if (!primaryAdded) {
    cals.push({ id: 'primary', summary: 'Primary Calendar', primary: true, accessRole: 'owner' });
    seenIds['primary'] = true;
  }

  for (var k = 0; k < allCals.length; k++) {
    var aCal = allCals[k];
    if (!aCal || !aCal.id) continue;
    var aId = String(aCal.id).toLowerCase();
    if (seenIds[aId]) continue;

    var cName = String(aCal.summary || '').toLowerCase();
    var isOwned = aCal.accessRole === 'owner';
    var isHolidayOrObservance = aId.indexOf('holiday') !== -1 ||
                                aId.indexOf('group.v.calendar.google.com') !== -1 ||
                                cName.indexOf('holiday') !== -1 ||
                                cName.indexOf('observance') !== -1 ||
                                cName.indexOf('festivo') !== -1 ||
                                cName.indexOf('feriado') !== -1 ||
                                cName.indexOf('dia') !== -1;
    var isContacts = aId.indexOf('contacts') !== -1 || cName.indexOf('birthday') !== -1 || cName.indexOf('cumpleaño') !== -1;

    if (isOwned || isHolidayOrObservance || isContacts) {
      cals.push(aCal);
      seenIds[aId] = true;
    }
  }

  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);

  var enrichedList = [];
  var scannedTotal = 0;
  var newlyEnrichedCount = 0;
  var scanStartTime = Date.now();
  var matchedCelebrations = [];
  var processedIds = {};

  for (var c = 0; c < cals.length; c++) {
    var cal = cals[c];
    if (!cal) continue;

    var calId = cal.primary ? 'primary' : (cal.id || 'primary');
    var calName = cal.summary || 'Primary Calendar';
    var isReadOnly = (cal.accessRole && cal.accessRole !== 'owner' && cal.accessRole !== 'writer') ||
      String(calId).toLowerCase().indexOf('contacts') !== -1 ||
      String(calId).toLowerCase().indexOf('group.v.calendar.google.com') !== -1 ||
      String(calId).toLowerCase().indexOf('holiday') !== -1;

    var events = [];
    try {
      events = webListEventsInRange(calId, startDate, future);
    } catch (err) {
      console.log('[Auto-Gifter WebApp] Error getting events from ' + calName + ': ' + err);
      continue;
    }
    scannedTotal += events.length;

    for (var i = 0; i < events.length; i++) {
      var event = events[i];
      var eventId = event.id || ('evt_' + c + '_' + i);
      if (processedIds[eventId]) continue;
      processedIds[eventId] = true;

      var title = event.summary || '';
      var notes = event.description || '';

      var classification = core ? core.classifyEvent(title, notes) : null;
      if (classification && classification.isCelebration) {
        var startTime = webGetEventStartDate(event);
        var isAlreadyEnriched = notes &&
          notes.indexOf('<a href="https://www.floristone.com') !== -1 &&
          notes.indexOf('🔔 Reminder') === -1 &&
          notes.indexOf('http://www.floristone.com/index.cfm') === -1 &&
          notes.indexOf('   🛒 Order on FloristOne') === -1 &&
          notes.indexOf('   https://www.floristone.com') === -1;

        matchedCelebrations.push({
          event: event,
          calId: calId,
          isReadOnly: isReadOnly,
          eventId: eventId,
          title: title,
          notes: notes,
          classification: classification,
          startTime: startTime,
          dateStr: webGetEventDateString(event),
          isAlreadyEnriched: isAlreadyEnriched
        });
      }
    }
  }

  // Sort upcoming celebrations by date ascending
  matchedCelebrations.sort(function (a, b) {
    var ta = a.startTime ? (typeof a.startTime.getTime === 'function' ? a.startTime.getTime() : 0) : 0;
    var tb = b.startTime ? (typeof b.startTime.getTime === 'function' ? b.startTime.getTime() : 0) : 0;
    return ta - tb;
  });

  for (var m = 0; m < matchedCelebrations.length; m++) {
    var item = matchedCelebrations[m];
    var timeElapsed = Date.now() - scanStartTime;
    var remindersPayload = webBuildRemindersPayload(item.event, reminders);

    // 1. Always ensure reminders match user's active settings at 11:00 AM on editable events
    if (!item.isReadOnly && typeof Calendar.Events.patch === 'function') {
      try {
        var currentOverrides = (item.event.reminders && item.event.reminders.useDefault === false && Array.isArray(item.event.reminders.overrides))
          ? item.event.reminders.overrides
          : [];
        var currentMins = currentOverrides
          .filter(function (o) { return o && o.method === 'popup'; })
          .map(function (o) { return o.minutes; });
        var targetMins = remindersPayload.overrides.map(function (o) { return o.minutes; });
        var matches = currentMins.length === targetMins.length;
        if (matches) {
          for (var ti = 0; ti < targetMins.length; ti++) {
            if (currentMins.indexOf(targetMins[ti]) === -1) {
              matches = false;
              break;
            }
          }
        }
        if (!matches) {
          Calendar.Events.patch({ reminders: remindersPayload }, item.calId, item.eventId);
          item.event.reminders = remindersPayload;
        }
      } catch (_) {}
    }

    // 2. Enriched Description (under batch limit and time budget)
    if (!item.isAlreadyEnriched && newlyEnrichedCount < 15 && timeElapsed < 22000) {
      try {
        var occasionCategory = item.classification.occasionCategory || item.classification.celebrationType || 'birthday';
        var desc = core.buildEnrichedEventDescription({
          recipientName: item.classification.recipientName || 'Friend',
          celebrationType: item.classification.celebrationType || 'birthday',
          occasionCategory: occasionCategory,
          existingNotes: item.notes,
          reminders: reminders,
          affiliateId: getConfiguredFloristAffiliateId(core),
          surface: 'cal_desc'
        });

        var descUpdated = false;
        if (!item.isReadOnly && typeof Calendar.Events.patch === 'function') {
          try {
            Calendar.Events.patch({
              description: desc,
              reminders: remindersPayload
            }, item.calId, item.eventId);
            item.event.description = desc;
            newlyEnrichedCount++;
            descUpdated = true;
          } catch (_) {}

          if (item.event.recurringEventId && item.event.recurringEventId !== item.eventId) {
            try {
              Calendar.Events.patch({
                description: desc,
                reminders: remindersPayload
              }, item.calId, item.event.recurringEventId);
              descUpdated = true;
            } catch (_) {}
          }
        }

        // Fallback for read-only events: bridge to primary editable calendar
        if (!descUpdated) {
          try {
            var isAllDay = webIsAllDayEvent(item.event);
            var celebrationType = item.classification.celebrationType || 'birthday';
            var celebrationEmoji = (core && typeof core.getCelebrationEmoji === 'function')
              ? core.getCelebrationEmoji(celebrationType)
              : '🎂';
            var rawTitle = item.title ? item.title.trim() : '';
            var celebrantTitle;
            if (rawTitle && (/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(rawTitle))) {
              celebrantTitle = rawTitle;
            } else if (celebrationType === 'birthday' && item.classification.recipientName) {
              celebrantTitle = celebrationEmoji + " " + item.classification.recipientName;
            } else if (rawTitle) {
              celebrantTitle = celebrationEmoji + " " + rawTitle;
            } else {
              celebrantTitle = celebrationEmoji + " " + (item.classification.recipientName || "Celebration");
            }

            var startTimeObj = item.startTime || new Date();
            var eventYear = startTimeObj.getFullYear();
            var eventMonth = startTimeObj.getMonth();
            var eventDay = startTimeObj.getDate();

            var searchStart = new Date(eventYear, eventMonth, eventDay, 0, 0, 0);
            var searchEnd = new Date(eventYear, eventMonth, eventDay, 23, 59, 59);
            var peEvents = webListEventsInRange('primary', searchStart, searchEnd);
            var found = null;
            var searchName = (item.classification.recipientName || '').toLowerCase();
            var cleanTitleWithoutEmoji = rawTitle.replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\s]+/u, '').toLowerCase();

            for (var p = 0; p < peEvents.length; p++) {
              var pEvt = peEvents[p];
              if (pEvt.id !== item.eventId) {
                var pTitle = (pEvt.summary || '').toLowerCase();
                var pDesc = (pEvt.description || '');
                if ((searchName && pTitle.indexOf(searchName) !== -1) ||
                    (cleanTitleWithoutEmoji && pTitle.indexOf(cleanTitleWithoutEmoji) !== -1) ||
                    (pDesc.indexOf('FloristOne') !== -1 && (searchName && pDesc.indexOf(searchName) !== -1 || cleanTitleWithoutEmoji && pTitle.indexOf(cleanTitleWithoutEmoji) !== -1))) {
                  found = pEvt;
                  break;
                }
              }
            }
            if (found && typeof Calendar.Events.patch === 'function') {
              Calendar.Events.patch({
                description: desc,
                reminders: webBuildRemindersPayload(found, reminders)
              }, 'primary', found.id);
              newlyEnrichedCount++;
            } else if (typeof Calendar.Events.insert === 'function') {
              var newResource;
              if (isAllDay) {
                var sDateStr = webFormatDateYMD(eventYear, eventMonth, eventDay);
                var nextD = new Date(eventYear, eventMonth, eventDay + 1, 12, 0, 0);
                var eDateStr = webFormatDateYMD(nextD.getFullYear(), nextD.getMonth(), nextD.getDate());
                newResource = {
                  summary: celebrantTitle,
                  description: desc,
                  start: { date: sDateStr },
                  end: { date: eDateStr },
                  reminders: remindersPayload
                };
              } else {
                var endTime = webGetEventEndDate(item.event, item.startTime);
                newResource = {
                  summary: celebrantTitle,
                  description: desc,
                  start: { dateTime: item.startTime.toISOString() },
                  end: { dateTime: endTime.toISOString() },
                  reminders: remindersPayload
                };
              }
              var newCreated = Calendar.Events.insert(newResource, 'primary');
              if (newCreated) {
                newlyEnrichedCount++;
              }
            }
          } catch (_) {}
        }
      } catch (err) {
        console.error('[Auto-Gifter WebApp] Error enriching description: ' + err);
      }
    }

    enrichedList.push({
      id: item.eventId,
      title: item.title,
      recipientName: item.classification.recipientName || 'Friend',
      celebrationType: item.classification.celebrationType || 'birthday',
      date: item.dateStr || 'Upcoming',
      status: item.isAlreadyEnriched ? 'Active' : 'Enriched'
    });
  }

  console.log('[Auto-Gifter WebApp] syncAllCelebrations complete. Scanned: ' + scannedTotal + ', Enriched: ' + enrichedList.length);

  return {
    scanned: scannedTotal,
    enriched: enrichedList.length,
    events: enrichedList
  };
}

/**
 * Helper to retrieve upcoming celebrations in the next N days via Calendar.Events.list.
 *
 * @param {number} [days=14]
 * @param {Date} [customNow]
 * @return {Array<Object>}
 */
function getUpcomingCelebrations(days, customNow) {
  var d = (typeof days === 'number' && days > 0) ? days : 14;
  var now = customNow instanceof Date ? customNow : new Date();
  var future = new Date(now.getTime() + d * 24 * 60 * 60 * 1000);

  if (typeof Calendar === 'undefined' || !Calendar.Events) {
    return [];
  }

  var events = webListEventsInRange('primary', now, future);
  var core = _core || (typeof AutoGifterCore !== 'undefined' ? AutoGifterCore : null);
  var celebrations = [];

  events.forEach(function (event) {
    var title = event.summary || '';
    var notes = event.description || '';

    var classification = core ? core.classifyEvent(title, notes) : null;
    if (!classification || !classification.isCelebration) {
      return;
    }

    var recipientName = classification.recipientName || 'Friend';
    var celebrationType = classification.celebrationType || 'birthday';
    var startTime = webGetEventStartDate(event);
    var dateStr = webGetEventDateString(event);

    var daysUntil = Math.max(0, Math.round((startTime.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

    var greeting = core ? core.generateGreeting({
      recipientName: recipientName,
      celebrationType: celebrationType,
      tone: 'warm'
    }) : 'Happy Celebration!';

    var occasionCategory = classification.occasionCategory || celebrationType;
    var bestsellers = core && core.getBestsellers ? core.getBestsellers(occasionCategory, 5) : [];
    var affiliateId = getConfiguredFloristAffiliateId(core);
    var defaultGiftUrl = (bestsellers.length > 0 && core && typeof core.getFloristOneCartUrl === 'function')
      ? core.getFloristOneCartUrl(bestsellers[0].id, {
          affiliateId: affiliateId,
          surface: 'gas_webapp',
          occasion: occasionCategory,
          slot: 1
        })
      : '';

    celebrations.push({
      id: event.id || ('event_' + celebrations.length),
      title: title,
      date: dateStr,
      eventDate: dateStr,
      daysUntil: daysUntil,
      celebrationType: celebrationType,
      occasionCategory: occasionCategory,
      recipientName: recipientName,
      confidenceScore: classification.confidenceScore,
      suggestedGreeting: greeting,
      giftUrl: defaultGiftUrl,
      whatsAppUrl: defaultGiftUrl,
      bestsellers: bestsellers
    });
  });

  return celebrations;
}

/**
 * Creates ContentService JSON TextOutput response.
 *
 * @param {Object} data
 * @param {number} [statusCode=200]
 * @return {GoogleAppsScript.Content.TextOutput}
 */
function jsonResponse(data, statusCode) {
  if (typeof ContentService !== 'undefined' && ContentService.createTextOutput) {
    var output = ContentService.createTextOutput(JSON.stringify(data));
    if (ContentService.MimeType && ContentService.MimeType.JSON) {
      output.setMimeType(ContentService.MimeType.JSON);
    }
    return output;
  }

  // Fallback for non-GAS or test environment
  return {
    getContent: function () { return JSON.stringify(data); },
    getMimeType: function () { return 'application/json'; },
    statusCode: statusCode || 200,
    parsed: data
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    API_TOKEN_PROPERTY_KEY: API_TOKEN_PROPERTY_KEY,
    getConfiguredApiToken: getConfiguredApiToken,
    constantTimeEquals: constantTimeEquals,
    authorizeRequest: authorizeRequest,
    requireAuthenticatedUser: requireAuthenticatedUser,
    getReminderMinutesFor11Am: getReminderMinutesFor11Am,
    doGet: doGet,
    doPost: doPost,
    syncAllCelebrations: syncAllCelebrations,
    getUpcomingCelebrations: getUpcomingCelebrations,
    jsonResponse: jsonResponse,
    constantTimeEqual: constantTimeEqual,
    isAuthorizedTelemetryRequest: isAuthorizedTelemetryRequest,
    isAuthorizedTestAlertRequest: isAuthorizedTestAlertRequest,
    checkRateLimit: checkRateLimit,
    TELEMETRY_TOKEN_PROP_KEY: TELEMETRY_TOKEN_PROP_KEY,
    TEST_ALERT_SECRET_PROP_KEY: TEST_ALERT_SECRET_PROP_KEY,
    MAX_PAYLOAD_BYTES: MAX_PAYLOAD_BYTES,
    MAX_TELEMETRY_BATCH_SIZE: MAX_TELEMETRY_BATCH_SIZE,
    TELEMETRY_RATE_LIMIT_MAX: TELEMETRY_RATE_LIMIT_MAX,
    TEST_ALERT_RATE_LIMIT_MAX: TEST_ALERT_RATE_LIMIT_MAX
  };
}
