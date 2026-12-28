/**
 * Auto-Gifter Observability & Webhook Alert Engine (Google Apps Script & Node.js compatible)
 *
 * Responsibilities:
 * - Structured logging with severity levels (DEBUG, INFO, WARN, ERROR, CRITICAL).
 * - Execution duration measurement (measure).
 * - Dispatching rich webhook alerts (Google Chat, Discord, Slack, ntfy.sh) on ERROR and CRITICAL events.
 * - Integration with Google Cloud Logging (Stackdriver).
 */

/* global Utilities, PropertiesService, UrlFetchApp, console, PiiRedactor */

var _pii = (typeof PiiRedactor !== 'undefined')
  ? PiiRedactor
  : (typeof require !== 'undefined' ? (function () {
      try { return require('./PiiRedactor'); } catch (_) { return null; }
    })() : null);

function getPiiRedactor() {
  if (_pii) return _pii;
  if (typeof PiiRedactor !== 'undefined') return PiiRedactor;
  return null;
}

var WEBHOOK_PROP_KEY = 'AUTOGIFTER_GCHAT_WEBHOOK';
var WEBHOOK_URL_PATTERN = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]*)(\/[^?#]*)?(\?[^#]*)?(#.*)?$/;
var PATH_TRAVERSAL_PATTERN = /(?:^|\/)(?:\.\.|%2e%2e|%2e\.|\.%2e)(?:\/|$)/i;

/**
 * Strictly parses and validates an alert webhook URL against the explicit HTTPS provider allowlist.
 * Works identically in Google Apps Script V8 (where WHATWG URL is unavailable) and Node.js.
 *
 * Allowed providers:
 * - Google Chat: https://chat.googleapis.com/v1/spaces/...
 * - Discord:     https://discord.com/api/webhooks/...
 * - Slack:       https://hooks.slack.com/services/...
 * - ntfy.sh:     https://ntfy.sh/<non-empty-topic>
 *
 * @param {string} url
 * @return {{ valid: boolean, provider?: string, url?: string, host?: string, path?: string, reason?: string }}
 */
function validateWebhookUrl(url) {
  if (!url || typeof url !== 'string') {
    return { valid: false, reason: 'Webhook URL must be a non-empty string.' };
  }

  var trimmed = url.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Webhook URL must be a non-empty string.' };
  }

  if (/[\s\u0000-\u001F\u007F]/.test(trimmed) || trimmed.indexOf('\\') !== -1) {
    return { valid: false, reason: 'Webhook URL contains invalid characters.' };
  }

  var match = WEBHOOK_URL_PATTERN.exec(trimmed);
  if (!match) {
    return { valid: false, reason: 'Webhook URL is malformed.' };
  }

  var scheme = match[1].toLowerCase();
  var authority = match[2] || '';
  var path = match[3] || '';

  if (scheme !== 'https') {
    return { valid: false, reason: 'Webhook URL must use HTTPS.' };
  }

  if (!authority) {
    return { valid: false, reason: 'Webhook URL is missing a hostname.' };
  }

  if (authority.indexOf('@') !== -1) {
    return { valid: false, reason: 'Webhook URL must not contain embedded credentials.' };
  }

  if (authority.indexOf(':') !== -1) {
    return { valid: false, reason: 'Webhook URL must not specify a custom port.' };
  }

  if (PATH_TRAVERSAL_PATTERN.test(path)) {
    return { valid: false, reason: 'Webhook URL path must not contain traversal segments.' };
  }

  var host = authority.toLowerCase();
  var provider = null;

  if (host === 'chat.googleapis.com' && path.indexOf('/v1/spaces/') === 0 && path.length > '/v1/spaces/'.length) {
    provider = 'google_chat';
  } else if (host === 'discord.com' && path.indexOf('/api/webhooks/') === 0 && path.length > '/api/webhooks/'.length) {
    provider = 'discord';
  } else if (host === 'hooks.slack.com' && path.indexOf('/services/') === 0 && path.length > '/services/'.length) {
    provider = 'slack';
  } else if (host === 'ntfy.sh' && /^\/[^/]+/.test(path)) {
    provider = 'ntfy';
  }

  if (!provider) {
    return { valid: false, reason: 'Webhook URL is not an allowed provider endpoint.' };
  }

  return {
    valid: true,
    provider: provider,
    url: trimmed,
    host: host,
    path: path
  };
}

/**
 * Checks whether a webhook URL matches the strict HTTPS provider allowlist.
 *
 * @param {string} url
 * @return {boolean}
 */
function isAllowedWebhookUrl(url) {
  return validateWebhookUrl(url).valid;
}

/**
 * Retrieves the configured Google Chat Webhook URL from User or Script Properties.
 *
 * @return {string|null}
 */
function getWebhookUrl() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      var userProp = PropertiesService.getUserProperties().getProperty(WEBHOOK_PROP_KEY);
      if (userProp) return userProp;
    }
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties) {
      var scriptProp = PropertiesService.getScriptProperties().getProperty(WEBHOOK_PROP_KEY);
      if (scriptProp) return scriptProp;
    }
  } catch (_) {}
  return null;
}

/**
 * Saves or clears the alert Webhook URL in User Properties.
 * Empty/null/undefined values clear the stored property.
 * Non-empty invalid URLs are rejected without modifying PropertiesService.
 *
 * @param {string} url
 * @return {boolean} True if cleared or saved, false if rejected
 */
function setWebhookUrl(url) {
  if (url === null || url === undefined || (typeof url === 'string' && !url.trim())) {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
      PropertiesService.getUserProperties().deleteProperty(WEBHOOK_PROP_KEY);
    }
    return true;
  }

  var validation = validateWebhookUrl(url);
  if (!validation.valid) {
    return false;
  }

  if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
    PropertiesService.getUserProperties().setProperty(WEBHOOK_PROP_KEY, validation.url);
  }
  return true;
}

/**
 * Redacts PII and escapes HTML strings for Google Chat Card widgets.
 *
 * @param {string} str
 * @return {string}
 */
function sanitizeForChat(str) {
  if (!str) return '';
  var redactor = getPiiRedactor();
  var clean = redactor && redactor.redactString ? redactor.redactString(String(str)) : String(str);
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Generates an 8-character trace identifier.
 *
 * @return {string}
 */
function generateTraceId() {
  if (typeof Utilities !== 'undefined' && Utilities.getUuid) {
    return Utilities.getUuid().slice(0, 8);
  }
  return Math.random().toString(36).substring(2, 10);
}

/**
 * Formats and sends a rich alert to allowlisted Webhooks (Google Chat, Discord, Slack, ntfy.sh).
 *
 * @param {Object} entry Telemetry log entry
 * @param {string} [targetUrl] Optional explicit webhook URL override (never persisted)
 * @return {boolean} Success status
 */
function sendWebhookAlert(entry, targetUrl) {
  var rawUrl = (targetUrl !== undefined && targetUrl !== null) ? targetUrl : getWebhookUrl();
  var validation = validateWebhookUrl(rawUrl);
  if (!validation.valid) {
    return false;
  }

  if (typeof UrlFetchApp === 'undefined') {
    return false;
  }

  var redactor = getPiiRedactor();
  var safeEntry = (redactor && redactor.redactEntry) ? redactor.redactEntry(entry || {}) : (entry || {});
  var webhookUrl = validation.url;
  var provider = validation.provider;
  var isCritical = safeEntry.severity === 'CRITICAL';
  var statusEmoji = isCritical ? '🔴 CRITICAL' : '⚠️ ERROR';
  var payload = null;

  // 1. Discord Webhook
  if (provider === 'discord') {
    payload = {
      username: 'Auto-Gifter Alerts',
      embeds: [{
        title: statusEmoji + ': ' + (safeEntry.component || 'System'),
        description: safeEntry.message || 'Error occurred',
        color: isCritical ? 15158332 : 16753920,
        fields: [
          { name: 'Trace ID', value: safeEntry.traceId, inline: true },
          { name: 'Surface', value: safeEntry.surface || 'gas_addon', inline: true },
          safeEntry.durationMs !== undefined ? { name: 'Duration', value: safeEntry.durationMs + 'ms', inline: true } : null,
          safeEntry.error && safeEntry.error.stack ? { name: 'Stack Trace', value: '```' + safeEntry.error.stack.slice(0, 400) + '```' } : null
        ].filter(Boolean),
        timestamp: safeEntry.timestamp
      }]
    };
  }
  // 2. Slack Webhook
  else if (provider === 'slack') {
    payload = {
      text: statusEmoji + ' *Auto-Gifter Alert: ' + (safeEntry.component || 'System') + '*\n' + safeEntry.message + '\n`Trace ID: ' + safeEntry.traceId + '`'
    };
  }
  // 3. ntfy.sh (Free push notifications without account)
  else if (provider === 'ntfy') {
    try {
      var ntfyResponse = UrlFetchApp.fetch(webhookUrl, {
        method: 'post',
        headers: {
          'Title': 'Auto-Gifter: ' + (safeEntry.component || 'System'),
          'Priority': isCritical ? 'urgent' : 'high',
          'Tags': isCritical ? 'rotating_light,warning' : 'warning'
        },
        payload: safeEntry.message + '\nTrace: ' + safeEntry.traceId,
        muteHttpExceptions: true
      });
      return Boolean(
        ntfyResponse &&
        typeof ntfyResponse.getResponseCode === 'function' &&
        ntfyResponse.getResponseCode() >= 200 &&
        ntfyResponse.getResponseCode() < 300
      );
    } catch (_) {
      return false;
    }
  }
  // 4. Google Chat Card v2 Webhook
  else if (provider === 'google_chat') {
    var iconUrl = isCritical
      ? 'https://fonts.gstatic.com/s/i/short-term/release/googleyolo/error/24px.svg'
      : 'https://fonts.gstatic.com/s/i/short-term/release/googleyolo/warning/24px.svg';

    var widgets = [
      {
        decoratedText: {
          topLabel: 'Event / Component',
          text: '<b>' + sanitizeForChat(safeEntry.component || 'System') + '</b>',
          wrapText: true
        }
      },
      {
        decoratedText: {
          topLabel: 'Message',
          text: sanitizeForChat(safeEntry.message || 'Unknown error occurred'),
          wrapText: true
        }
      }
    ];

    if (safeEntry.durationMs !== undefined && safeEntry.durationMs !== null) {
      widgets.push({
        decoratedText: {
          topLabel: 'Execution Duration',
          text: safeEntry.durationMs + ' ms'
        }
      });
    }

    if (safeEntry.error && safeEntry.error.stack) {
      widgets.push({
        textParagraph: {
          text: '<code>' + sanitizeForChat(safeEntry.error.stack.slice(0, 600)) + '</code>'
        }
      });
    }

    widgets.push({
      decoratedText: {
        topLabel: 'Trace ID & Timestamp',
        text: '<code>' + safeEntry.traceId + '</code> • ' + safeEntry.timestamp
      }
    });

    payload = {
      cardsV2: [{
        cardId: 'autogifter-alert-' + safeEntry.traceId,
        card: {
          header: {
            title: statusEmoji + ' - Auto-Gifter',
            subtitle: safeEntry.surface || 'Google Apps Script',
            imageUrl: iconUrl
          },
          sections: [{
            widgets: widgets
          }]
        }
      }]
    };
  } else {
    return false;
  }

  try {
    var response = UrlFetchApp.fetch(webhookUrl, {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    return Boolean(
      response &&
      typeof response.getResponseCode === 'function' &&
      response.getResponseCode() >= 200 &&
      response.getResponseCode() < 300
    );
  } catch (err) {
    console.warn('[Observability] Webhook alert failed to send.');
    return false;
  }
}

var sendGoogleChatAlert = sendWebhookAlert;

/**
 * Main structured logger.
 *
 * @param {string} severity 'DEBUG'|'INFO'|'WARN'|'ERROR'|'CRITICAL'
 * @param {string} component Component name (e.g. 'AddOn', 'DailyScan', 'Extension')
 * @param {string} message Summary of the log event
 * @param {Object} [meta] Optional metadata (duration, count, etc.)
 * @param {Error|Object} [error] Optional error instance
 * @param {string} [surface] Optional surface identifier ('gas_addon'|'gas_trigger'|'extension')
 * @return {Object} The structured log entry
 */
function log(severity, component, message, meta, error, surface) {
  var entry = {
    traceId: generateTraceId(),
    timestamp: new Date().toISOString(),
    surface: surface || 'gas_addon',
    severity: severity || 'INFO',
    component: component || 'General',
    message: message || '',
    meta: meta || {}
  };

  if (meta && typeof meta.durationMs === 'number') {
    entry.durationMs = meta.durationMs;
  }

  if (error) {
    entry.error = {
      name: error.name || 'Error',
      message: error.message || String(error),
      stack: error.stack || null
    };
  }

  // Apply PII redaction before every output sink (console & webhook)
  var redactor = getPiiRedactor();
  if (redactor && redactor.redactEntry) {
    entry = redactor.redactEntry(entry);
  }

  // 1. Output to standard console (Google Cloud Logging / Stackdriver)
  var logPayload = JSON.stringify(entry);
  if (severity === 'CRITICAL' || severity === 'ERROR') {
    console.error(logPayload);
  } else if (severity === 'WARN') {
    console.warn(logPayload);
  } else {
    console.log(logPayload);
  }

  // 2. Dispatch webhook alert for ERROR or CRITICAL
  if (severity === 'ERROR' || severity === 'CRITICAL') {
    try {
      sendGoogleChatAlert(entry);
    } catch (_) {}
  }

  return entry;
}

/**
 * Measures synchronous execution time and logs outcome.
 *
 * @param {string} component
 * @param {string} operationName
 * @param {Function} fn
 * @param {string} [surface]
 * @return {*} Result of fn()
 */
function measure(component, operationName, fn, surface) {
  var start = new Date().getTime();
  try {
    var result = fn();
    var duration = new Date().getTime() - start;
    log('INFO', component, operationName + ' succeeded (' + duration + 'ms)', { durationMs: duration }, null, surface);
    return result;
  } catch (err) {
    var errDuration = new Date().getTime() - start;
    log('ERROR', component, operationName + ' failed (' + errDuration + 'ms): ' + (err.message || err), { durationMs: errDuration }, err, surface);
    throw err;
  }
}

/**
 * Sends a test alert to verify webhook configuration without mutating persisted settings.
 *
 * @param {string} [customUrl] Optional URL to test without saving
 * @return {Object} { success: boolean, message: string }
 */
function sendTestAlert(customUrl) {
  var hasCustomUrl = customUrl !== undefined && customUrl !== null && customUrl !== '';
  var targetUrl = hasCustomUrl ? customUrl : getWebhookUrl();
  var validation = validateWebhookUrl(targetUrl);

  if (!validation.valid) {
    return {
      success: false,
      message: hasCustomUrl
        ? 'Invalid webhook URL. Allowed HTTPS endpoints: Google Chat, Discord, Slack, or ntfy.sh.'
        : 'Could not deliver test alert. Check webhook URL.'
    };
  }

  var testEntry = {
    traceId: generateTraceId(),
    timestamp: new Date().toISOString(),
    surface: 'gas_addon',
    severity: 'INFO',
    component: 'Diagnostics',
    message: '🎉 Auto-Gifter alert integration test successful! Google Chat alerts are active.'
  };

  var ok = sendWebhookAlert(testEntry, validation.url);

  return {
    success: ok,
    message: ok ? 'Test alert delivered to Google Chat.' : 'Could not deliver test alert. Check webhook URL.'
  };
}

var Observability = {
  log: log,
  measure: measure,
  sanitizeForChat: sanitizeForChat,
  getWebhookUrl: getWebhookUrl,
  setWebhookUrl: setWebhookUrl,
  validateWebhookUrl: validateWebhookUrl,
  isAllowedWebhookUrl: isAllowedWebhookUrl,
  sendWebhookAlert: sendWebhookAlert,
  sendGoogleChatAlert: sendGoogleChatAlert,
  sendTestAlert: sendTestAlert
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Observability;
}
