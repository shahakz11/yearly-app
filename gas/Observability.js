/**
 * Auto-Gifter Observability & Webhook Alert Engine (Google Apps Script & Node.js compatible)
 *
 * Responsibilities:
 * - Structured logging with severity levels (DEBUG, INFO, WARN, ERROR, CRITICAL).
 * - Execution duration measurement (measure).
 * - Dispatching rich webhook alerts (Google Chat, Discord, Slack, ntfy.sh) on ERROR and CRITICAL events.
 * - Integration with Google Cloud Logging (Stackdriver).
 */

/* global Utilities, PropertiesService, UrlFetchApp, console */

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
  var lower = url.trim().toLowerCase();
  for (var i = 0; i < ALLOWED_WEBHOOK_PREFIXES.length; i++) {
    if (lower.indexOf(ALLOWED_WEBHOOK_PREFIXES[i]) === 0) {
      return true;
    }
  }
  return false;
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
 * Formats and escapes HTML strings for Google Chat Card widgets.
 *
 * @param {string} str
 * @return {string}
 */
function sanitizeForChat(str) {
  if (!str) return '';
  return String(str)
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
 * @return {boolean} Success status
 */
function sendWebhookAlert(entry) {
  var webhookUrl = getWebhookUrl();
  var isCritical = entry.severity === 'CRITICAL';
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
        title: statusEmoji + ': ' + (entry.component || 'System'),
        description: entry.message || 'Error occurred',
        color: isCritical ? 15158332 : 16753920,
        fields: [
          { name: 'Trace ID', value: entry.traceId, inline: true },
          { name: 'Surface', value: entry.surface || 'gas_addon', inline: true },
          entry.durationMs !== undefined ? { name: 'Duration', value: entry.durationMs + 'ms', inline: true } : null,
          entry.error && entry.error.stack ? { name: 'Stack Trace', value: '```' + entry.error.stack.slice(0, 400) + '```' } : null
        ].filter(Boolean),
        timestamp: entry.timestamp
      }]
    };
  }
  // 2. Slack Webhook
  else if (lowerUrl.indexOf('hooks.slack.com') !== -1) {
    payload = {
      text: statusEmoji + ' *Auto-Gifter Alert: ' + (entry.component || 'System') + '*\n' + entry.message + '\n`Trace ID: ' + entry.traceId + '`'
    };
  }
  // 3. ntfy.sh (Free push notifications without account)
  else if (lowerUrl.indexOf('ntfy.sh') !== -1) {
    try {
      UrlFetchApp.fetch(webhookUrl, {
        method: 'post',
        headers: {
          'Title': 'Auto-Gifter: ' + (entry.component || 'System'),
          'Priority': isCritical ? 'urgent' : 'high',
          'Tags': isCritical ? 'rotating_light,warning' : 'warning'
        },
        payload: entry.message + '\nTrace: ' + entry.traceId,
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
          text: '<b>' + sanitizeForChat(entry.component || 'System') + '</b>',
          wrapText: true
        }
      },
      {
        decoratedText: {
          topLabel: 'Message',
          text: sanitizeForChat(entry.message || 'Unknown error occurred'),
          wrapText: true
        }
      }
    ];

    if (entry.durationMs !== undefined && entry.durationMs !== null) {
      widgets.push({
        decoratedText: {
          topLabel: 'Execution Duration',
          text: entry.durationMs + ' ms'
        }
      });
    }

    if (entry.error && entry.error.stack) {
      widgets.push({
        textParagraph: {
          text: '<code>' + sanitizeForChat(entry.error.stack.slice(0, 600)) + '</code>'
        }
      });
    }

    widgets.push({
      decoratedText: {
        topLabel: 'Trace ID & Timestamp',
        text: '<code>' + entry.traceId + '</code> • ' + entry.timestamp
      }
    });

    payload = {
      cardsV2: [{
        cardId: 'autogifter-alert-' + entry.traceId,
        card: {
          header: {
            title: statusEmoji + ' - Auto-Gifter',
            subtitle: entry.surface || 'Google Apps Script',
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
    console.warn('[Observability] Webhook alert failed to send: ' + err);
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
 * Sends a test alert to Google Chat to verify webhook configuration.
 *
 * @param {string} [customUrl] Optional URL to test before saving
 * @return {Object} { success: boolean, message: string }
 */
function sendTestAlert(customUrl) {
  var previousUrl = getWebhookUrl();
  if (customUrl) {
    setWebhookUrl(customUrl);
  }

  var testEntry = {
    traceId: generateTraceId(),
    timestamp: new Date().toISOString(),
    surface: 'gas_addon',
    severity: 'INFO',
    component: 'Diagnostics',
    message: '🎉 Auto-Gifter alert integration test successful! Google Chat alerts are active.'
  };

  var ok = sendGoogleChatAlert(testEntry);

  if (customUrl && !ok) {
    // Revert if temporary test failed
    setWebhookUrl(previousUrl);
  }

  return {
    success: ok,
    message: ok ? 'Test alert delivered to Google Chat.' : 'Could not deliver test alert. Check webhook URL.'
  };
}

var Observability = {
  log: log,
  measure: measure,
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
