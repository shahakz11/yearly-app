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
var ALLOWED_WEBHOOK_PREFIXES = [
  'https://chat.googleapis.com/',
  'https://discord.com/api/webhooks/',
  'https://hooks.slack.com/',
  'https://ntfy.sh/'
];

/**
 * Checks whether a webhook URL matches the manifest urlFetchWhitelist prefixes.
 *
 * @param {string} url
 * @return {boolean}
 */
function isAllowedWebhookUrl(url) {
  if (!url || typeof url !== 'string') return false;
  var trimmed = url.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  var lower = trimmed.toLowerCase();
  var matchedPrefix = false;
  for (var i = 0; i < ALLOWED_WEBHOOK_PREFIXES.length; i++) {
    if (lower.indexOf(ALLOWED_WEBHOOK_PREFIXES[i]) === 0) {
      matchedPrefix = true;
      break;
    }
  }
  if (!matchedPrefix) return false;
  // Reject embedded credentials in authority (e.g. https://chat.googleapis.com@evil.com/)
  var afterScheme = trimmed.slice('https://'.length);
  var slashIdx = afterScheme.indexOf('/');
  var authority = slashIdx === -1 ? afterScheme : afterScheme.slice(0, slashIdx);
  if (authority.indexOf('@') !== -1) return false;
  return true;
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
 * Saves the Google Chat Webhook URL into User Properties.
 *
 * @param {string} url
 */
function setWebhookUrl(url) {
  if (typeof PropertiesService !== 'undefined' && PropertiesService.getUserProperties) {
    if (!url || typeof url !== 'string' || !url.trim()) {
      PropertiesService.getUserProperties().deleteProperty(WEBHOOK_PROP_KEY);
    } else {
      PropertiesService.getUserProperties().setProperty(WEBHOOK_PROP_KEY, url.trim());
    }
  }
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
 * Formats and sends a rich alert to whitelisted Webhooks (Google Chat, Discord, Slack, ntfy.sh).
 *
 * @param {Object} entry Telemetry log entry
 * @param {string} [overrideUrl] Optional whitelisted webhook URL to use instead of stored URL
 * @return {boolean} Success status
 */
function sendWebhookAlert(entry, overrideUrl) {
  var webhookUrl = overrideUrl || getWebhookUrl();
  var redactor = getPiiRedactor();
  var safeEntry = (redactor && redactor.redactEntry) ? redactor.redactEntry(entry || {}) : (entry || {});
  var isCritical = safeEntry.severity === 'CRITICAL';
  var statusEmoji = isCritical ? '🔴 CRITICAL' : '⚠️ ERROR';

  if (!webhookUrl || !isAllowedWebhookUrl(webhookUrl)) {
    return false;
  }

  if (typeof UrlFetchApp === 'undefined') {
    return false;
  }

  var lowerUrl = webhookUrl.toLowerCase();
  var payload = null;

  // 1. Discord Webhook
  if (lowerUrl.indexOf('discord.com/api/webhooks') !== -1) {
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
  else if (lowerUrl.indexOf('hooks.slack.com') !== -1) {
    payload = {
      text: statusEmoji + ' *Auto-Gifter Alert: ' + (safeEntry.component || 'System') + '*\n' + safeEntry.message + '\n`Trace ID: ' + safeEntry.traceId + '`'
    };
  }
  // 3. ntfy.sh (Free push notifications without account)
  else if (lowerUrl.indexOf('ntfy.sh') !== -1) {
    try {
      UrlFetchApp.fetch(webhookUrl, {
        method: 'post',
        headers: {
          'Title': 'Auto-Gifter: ' + (safeEntry.component || 'System'),
          'Priority': isCritical ? 'urgent' : 'high',
          'Tags': isCritical ? 'rotating_light,warning' : 'warning'
        },
        payload: safeEntry.message + '\nTrace: ' + safeEntry.traceId,
        muteHttpExceptions: true
      });
      return true;
    } catch (_) {
      return false;
    }
  }
  // 4. Google Chat Card v2 Webhook
  else {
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
  }

  try {
    var response = UrlFetchApp.fetch(webhookUrl, {
      method: 'post',
      contentType: 'application/json; charset=UTF-8',
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    return response.getResponseCode() >= 200 && response.getResponseCode() < 300;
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
 * Sends a test alert to a whitelisted webhook to verify configuration.
 *
 * @param {string} [customUrl] Optional URL to test
 * @param {Object} [options] Optional settings ({ persist: boolean })
 * @return {Object} { success: boolean, message: string }
 */
function sendTestAlert(customUrl, options) {
  var shouldPersist = !(options && options.persist === false);
  var targetUrl = customUrl ? String(customUrl).trim() : getWebhookUrl();

  if (!targetUrl || !isAllowedWebhookUrl(targetUrl)) {
    return {
      success: false,
      message: 'Rejected: webhook URL is not on the approved host allowlist.'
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

  var ok = sendWebhookAlert(testEntry, targetUrl);

  if (ok && customUrl && shouldPersist) {
    setWebhookUrl(targetUrl);
  }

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
  isAllowedWebhookUrl: isAllowedWebhookUrl,
  sendWebhookAlert: sendWebhookAlert,
  sendGoogleChatAlert: sendGoogleChatAlert,
  sendTestAlert: sendTestAlert
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Observability;
}
