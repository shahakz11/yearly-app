/**
 * Auto-Gifter Observability Engine (Google Apps Script & Node.js compatible)
 *
 * Responsibilities:
 * - Structured logging with severity levels (DEBUG, INFO, WARN, ERROR, CRITICAL).
 * - Execution duration measurement (measure).
 * - Integration with Google Cloud Logging (Stackdriver) only.
 * - Zero external webhook or email alert dispatches.
 */

/* global Utilities, console, PiiRedactor */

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
 * Main structured logger.
 * Writes JSON-structured entries strictly to Google Cloud Logging (Stackdriver)
 * via console methods with zero external HTTP or email transmissions.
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

  // Apply PII redaction before writing to Google Cloud Logging (Stackdriver)
  var redactor = getPiiRedactor();
  if (redactor && redactor.redactEntry) {
    entry = redactor.redactEntry(entry);
  }

  // Output to standard console (Google Cloud Logging / Stackdriver)
  var logPayload = JSON.stringify(entry);
  if (severity === 'CRITICAL' || severity === 'ERROR') {
    console.error(logPayload);
  } else if (severity === 'WARN') {
    console.warn(logPayload);
  } else {
    console.log(logPayload);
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

var Observability = {
  log: log,
  measure: measure
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Observability;
}
