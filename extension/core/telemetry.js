/**
 * Auto-Gifter Chrome Extension Telemetry & Error Tracing Engine (MV3 Compatible)
 *
 * Responsibilities:
 * - Captures unhandled runtime errors, rejection events, and custom error boundaries.
 * - Measures DOM injection latency and asynchronous task performance.
 * - Buffers structured logs in chrome.storage.local (capped to last 200 events).
 * - Keeps all diagnostic logs strictly local (no automatic remote telemetry POSTs).
 * - Provides export functionality for user-initiated local diagnostic JSON downloads.
 */

(function (global) {
  var LOGS_STORAGE_KEY = 'autogifter_telemetry_logs';
  var SYNC_STATUS_STORAGE_KEY = 'yearly_sync_status';
  var PERIODIC_SYNC_ALARM_NAME = 'yearly_periodic_sync';
  var MAX_STORED_LOGS = 200;
  var FLUSH_BATCH_SIZE = 5;
  var inMemoryBuffer = [];
  var isFlushing = false;
  var pendingFlushCallbacks = [];
  var localStorageWriter = null;

  function getPiiRedactor() {
    if (global && global.AutoGifterPiiRedactor) return global.AutoGifterPiiRedactor;
    if (global && global.PiiRedactor) return global.PiiRedactor;
    if (typeof AutoGifterPiiRedactor !== 'undefined') return AutoGifterPiiRedactor;
    if (typeof PiiRedactor !== 'undefined') return PiiRedactor;
    if (typeof require !== 'undefined') {
      try {
        return require('./piiRedactor.js');
      } catch (_) {}
    }
    return null;
  }

  function redactEntrySafe(entry) {
    var redactor = getPiiRedactor();
    if (redactor && typeof redactor.redactEntry === 'function') {
      return redactor.redactEntry(entry);
    }
    return entry;
  }

  function sanitizePageUrl(rawUrl) {
    var redactor = getPiiRedactor();
    if (redactor && typeof redactor.sanitizeUrl === 'function') {
      return redactor.sanitizeUrl(rawUrl);
    }
    if (!rawUrl || typeof rawUrl !== 'string') return 'unknown';
    return rawUrl.split('#')[0].split('?')[0] || 'unknown';
  }

  function generateTraceId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID().slice(0, 8);
    }
    return Math.random().toString(36).substring(2, 10);
  }

  function getChromeStorage() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local;
    }
    return null;
  }

  function detectDefaultSurface() {
    if (typeof window !== 'undefined') {
      if (
        window.location &&
        window.location.href &&
        window.location.href.indexOf('calendar.google.com') !== -1
      ) {
        return 'extension_content';
      }
      return 'extension_popup';
    }
    if (typeof self !== 'undefined') {
      return 'extension_background';
    }
    return 'extension_popup';
  }

  function log(severity, component, message, meta, error, surface) {
    var entry = {
      traceId: generateTraceId(),
      timestamp: new Date().toISOString(),
      surface: surface || detectDefaultSurface(),
      severity: severity || 'INFO',
      component: component || 'General',
      message: message || '',
      meta: meta || {},
    };

    if (meta && typeof meta.durationMs === 'number') {
      entry.durationMs = meta.durationMs;
    }

    if (error) {
      entry.error = {
        name: error.name || 'Error',
        message: error.message || String(error),
        stack: error.stack || null,
      };
    }

    entry = redactEntrySafe(entry);

    // Output to browser console
    var prefix = '[Auto-Gifter Telemetry]';
    if (severity === 'ERROR' || severity === 'CRITICAL') {
      console.error(prefix, entry);
    } else if (severity === 'WARN') {
      console.warn(prefix, entry);
    } else {
      console.log(prefix, entry);
    }

    bufferLog(entry);
    return entry;
  }

  function sanitizeTelemetryToken(value, fallback) {
    if (value === undefined || value === null) return fallback || '';
    var cleaned = String(value)
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 64);
    return cleaned || fallback || '';
  }

  /**
   * Privacy-safe outbound affiliate click logger.
   * Strictly allowlists non-PII attribution fields (timestamp, surface, occasion, slot, actionType, sku).
   * Never records recipient names, calendar event titles, email addresses, or event IDs.
   * Flushes asynchronously so it never blocks or cancels native link navigation.
   */
  function logOutboundClick(details) {
    var d = details && typeof details === 'object' ? details : {};
    var defaultSurface =
      typeof window !== 'undefined' &&
      window.location &&
      window.location.href.indexOf('calendar.google.com') !== -1
        ? 'ext_modal'
        : 'ext_popup';

    var surface = sanitizeTelemetryToken(d.surface, defaultSurface);
    var occasion = sanitizeTelemetryToken(String(d.occasion || 'general').toLowerCase(), 'general');
    var rawSlot =
      typeof d.slot === 'number' && isFinite(d.slot)
        ? 'slot' + Math.max(1, Math.floor(d.slot))
        : String(d.slot || 'unknown').toLowerCase();
    var slot = sanitizeTelemetryToken(rawSlot, 'unknown');
    var actionType = sanitizeTelemetryToken(String(d.actionType || 'order').toLowerCase(), 'order');
    var sku =
      d.sku !== undefined && d.sku !== null && String(d.sku).trim() !== ''
        ? sanitizeTelemetryToken(String(d.sku), '') || null
        : null;

    var clickMeta = {
      eventType: 'outbound_click',
      surface: surface,
      occasion: occasion,
      slot: slot,
      actionType: actionType,
      sku: sku,
    };

    var entry = log('INFO', 'AffiliateClick', 'outbound_click', clickMeta, null, surface);

    // Asynchronously persist click without blocking native link navigation
    try {
      Promise.resolve()
        .then(function () {
          return flush();
        })
        .catch(function () {});
    } catch (_) {}

    return entry;
  }

  function summarizeOutboundClicks(logs) {
    var list = Array.isArray(logs) ? logs : [];
    var summary = {
      total: 0,
      bySurface: {},
      byOccasion: {},
      bySlot: {},
      byGroup: {},
    };

    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry) continue;
      var meta = entry.meta || {};
      var isClick = entry.component === 'AffiliateClick' || meta.eventType === 'outbound_click';
      if (!isClick) continue;

      var surface = sanitizeTelemetryToken(meta.surface || entry.surface, 'unknown');
      var occasion = sanitizeTelemetryToken(meta.occasion, 'general');
      var slot = sanitizeTelemetryToken(meta.slot, 'unknown');
      var groupKey = surface + '__' + occasion + '__' + slot;

      summary.total += 1;
      summary.bySurface[surface] = (summary.bySurface[surface] || 0) + 1;
      summary.byOccasion[occasion] = (summary.byOccasion[occasion] || 0) + 1;
      summary.bySlot[slot] = (summary.bySlot[slot] || 0) + 1;
      summary.byGroup[groupKey] = (summary.byGroup[groupKey] || 0) + 1;
    }

    return summary;
  }

  function captureError(component, error, meta, surface) {
    return log('ERROR', component, (error && error.message) || String(error), meta, error, surface);
  }

  function measure(component, actionName, fn) {
    var start =
      typeof performance !== 'undefined' && performance.now
        ? performance.now()
        : new Date().getTime();
    try {
      var result = fn();
      var duration = Math.round(
        (typeof performance !== 'undefined' && performance.now
          ? performance.now()
          : new Date().getTime()) - start
      );
      if (duration > 300) {
        log('WARN', component, actionName + ' completed with high latency (' + duration + 'ms)', {
          durationMs: duration,
        });
      }
      return result;
    } catch (err) {
      var errDuration = Math.round(
        (typeof performance !== 'undefined' && performance.now
          ? performance.now()
          : new Date().getTime()) - start
      );
      log(
        'ERROR',
        component,
        actionName + ' failed (' + errDuration + 'ms): ' + (err && err.message ? err.message : err),
        { durationMs: errDuration },
        err
      );
      throw err;
    }
  }

  function measureAsync(component, actionName, asyncFn) {
    var start =
      typeof performance !== 'undefined' && performance.now
        ? performance.now()
        : new Date().getTime();
    return Promise.resolve()
      .then(function () {
        return asyncFn();
      })
      .then(function (res) {
        var duration = Math.round(
          (typeof performance !== 'undefined' && performance.now
            ? performance.now()
            : new Date().getTime()) - start
        );
        if (duration > 500) {
          log('WARN', component, actionName + ' took ' + duration + 'ms (threshold: 500ms)', {
            durationMs: duration,
          });
        }
        return res;
      })
      .catch(function (err) {
        var errDuration = Math.round(
          (typeof performance !== 'undefined' && performance.now
            ? performance.now()
            : new Date().getTime()) - start
        );
        log(
          'ERROR',
          component,
          actionName +
            ' failed (' +
            errDuration +
            'ms): ' +
            (err && err.message ? err.message : err),
          { durationMs: errDuration },
          err
        );
        throw err;
      });
  }

  function bufferLog(entry) {
    var redacted = redactEntrySafe(entry);
    inMemoryBuffer.push(redacted);
    if (
      inMemoryBuffer.length >= FLUSH_BATCH_SIZE ||
      (redacted && (redacted.severity === 'ERROR' || redacted.severity === 'CRITICAL'))
    ) {
      flush();
    }
  }

  function getStoredLogs(callback) {
    var storage = getChromeStorage();
    if (!storage) {
      if (callback) callback(inMemoryBuffer.slice());
      return Promise.resolve(inMemoryBuffer.slice());
    }

    return new Promise(function (resolve) {
      storage.get([LOGS_STORAGE_KEY], function (result) {
        var logs = (result && result[LOGS_STORAGE_KEY]) || [];
        if (callback) callback(logs);
        resolve(logs);
      });
    });
  }

  function setStorageWriter(writer) {
    localStorageWriter = writer && typeof writer === 'object' ? writer : null;
  }

  function isBackgroundContext() {
    return detectDefaultSurface() === 'extension_background';
  }

  function canUseRuntimeMessaging() {
    return (
      !isBackgroundContext() &&
      typeof chrome !== 'undefined' &&
      Boolean(chrome.runtime && typeof chrome.runtime.sendMessage === 'function')
    );
  }

  function sendTelemetryRuntimeMessage(payload) {
    return new Promise(function (resolve) {
      if (!canUseRuntimeMessaging()) {
        resolve({ ok: false });
        return;
      }
      var settled = false;
      function done(result) {
        if (settled) return;
        settled = true;
        resolve(result);
      }
      try {
        chrome.runtime.sendMessage(payload, function (response) {
          if (hasChromeRuntimeError() || !response || response.ok !== true) {
            done({ ok: false });
            return;
          }
          done({ ok: true, response: response });
        });
      } catch (_) {
        done({ ok: false });
      }
    });
  }

  function clearStoredLogsDirect() {
    var storage = getChromeStorage();
    if (storage) {
      return new Promise(function (resolve) {
        var update = {};
        update[LOGS_STORAGE_KEY] = [];
        try {
          storage.set(update, function () {
            resolve();
          });
        } catch (_) {
          resolve();
        }
      });
    }
    return Promise.resolve();
  }

  function clearStoredLogs() {
    inMemoryBuffer = [];
    if (localStorageWriter && typeof localStorageWriter.clearLogs === 'function') {
      return Promise.resolve()
        .then(function () {
          return localStorageWriter.clearLogs();
        })
        .then(function (res) {
          if (res && res.ok === true) return;
          return clearStoredLogsDirect();
        })
        .catch(function () {
          return clearStoredLogsDirect();
        });
    }
    if (canUseRuntimeMessaging()) {
      return sendTelemetryRuntimeMessage({
        type: 'TELEMETRY_CLEAR_LOGS',
        action: 'TELEMETRY_CLEAR_LOGS',
      }).then(function (res) {
        if (res && res.ok === true) return;
        return clearStoredLogsDirect();
      });
    }
    return clearStoredLogsDirect();
  }

  function hasChromeRuntimeError() {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.lastError);
  }

  function requeueBatch(batch) {
    if (!Array.isArray(batch) || batch.length === 0) return;
    inMemoryBuffer = batch.concat(inMemoryBuffer).slice(-MAX_STORED_LOGS);
  }

  function finishFlush() {
    isFlushing = false;
    var callbacks = pendingFlushCallbacks.slice();
    pendingFlushCallbacks = [];
    for (var i = 0; i < callbacks.length; i++) {
      try {
        callbacks[i]();
      } catch (_) {}
    }
  }

  function writeBatchDirect(redactedBatch, onSuccess, onFailure) {
    var storage = getChromeStorage();
    if (!storage) {
      onFailure();
      return;
    }

    var settled = false;
    function failDirect() {
      if (settled) return;
      settled = true;
      onFailure();
    }

    var getThrew = false;
    try {
      storage.get([LOGS_STORAGE_KEY], function (res) {
        if (settled) return;
        if (hasChromeRuntimeError()) {
          failDirect();
          return;
        }

        var update = {};
        try {
          var existing = (res && res[LOGS_STORAGE_KEY]) || [];
          var combined = existing.concat(redactedBatch).slice(-MAX_STORED_LOGS);
          update[LOGS_STORAGE_KEY] = combined;
        } catch (_) {
          failDirect();
          return;
        }

        var setThrew = false;
        try {
          storage.set(update, function () {
            if (settled) return;
            if (hasChromeRuntimeError()) {
              failDirect();
              return;
            }
            settled = true;
            onSuccess();
          });
        } catch (_) {
          setThrew = true;
        } finally {
          if (setThrew) {
            failDirect();
          }
        }
      });
    } catch (_) {
      getThrew = true;
    } finally {
      if (getThrew) {
        failDirect();
      }
    }
  }

  function flush() {
    if (isFlushing) {
      return new Promise(function (resolve) {
        pendingFlushCallbacks.push(resolve);
      });
    }
    if (inMemoryBuffer.length === 0) {
      finishFlush();
      return Promise.resolve();
    }

    var hasWriter = Boolean(
      localStorageWriter && typeof localStorageWriter.appendLogs === 'function'
    );
    var useMessaging = !hasWriter && canUseRuntimeMessaging();
    var storage = getChromeStorage();
    if (!hasWriter && !useMessaging && !storage) {
      finishFlush();
      return Promise.resolve();
    }

    isFlushing = true;
    var batch = inMemoryBuffer.slice();
    inMemoryBuffer = [];

    return new Promise(function (resolve) {
      pendingFlushCallbacks.push(resolve);

      var settled = false;
      function failFlush() {
        if (settled) return;
        settled = true;
        requeueBatch(batch);
        finishFlush();
      }

      function succeedFlush() {
        if (settled) return;
        settled = true;
        // Diagnostic logs remain strictly local in chrome.storage.local and are never
        // automatically transmitted to external servers. Users may manually export
        // diagnostics via exportDiagnosticsJson() if needed for support.
        isFlushing = false;
        if (inMemoryBuffer.length > 0) {
          flush();
        } else {
          finishFlush();
        }
      }

      var redactedBatch;
      try {
        redactedBatch = batch.map(redactEntrySafe);
      } catch (_) {
        failFlush();
        return;
      }

      if (hasWriter) {
        Promise.resolve()
          .then(function () {
            return localStorageWriter.appendLogs(redactedBatch);
          })
          .then(function (res) {
            if (res && res.ok === true) {
              succeedFlush();
              return;
            }
            writeBatchDirect(redactedBatch, succeedFlush, failFlush);
          })
          .catch(function () {
            writeBatchDirect(redactedBatch, succeedFlush, failFlush);
          });
        return;
      }

      if (useMessaging) {
        sendTelemetryRuntimeMessage({
          type: 'TELEMETRY_APPEND_LOGS',
          action: 'TELEMETRY_APPEND_LOGS',
          entries: redactedBatch,
        }).then(function (res) {
          if (res && res.ok === true) {
            succeedFlush();
            return;
          }
          writeBatchDirect(redactedBatch, succeedFlush, failFlush);
        });
        return;
      }

      writeBatchDirect(redactedBatch, succeedFlush, failFlush);
    });
  }

  function buildAuthenticatedTelemetryPayload(logs, authToken) {
    var list = Array.isArray(logs) ? logs.map(redactEntrySafe) : [];
    var payload = {
      action: 'telemetry',
      logs: list,
    };
    if (typeof authToken === 'string' && authToken.trim()) {
      payload.token = authToken.trim();
    }
    return payload;
  }

  function getExtensionVersion() {
    try {
      if (
        typeof chrome !== 'undefined' &&
        chrome.runtime &&
        typeof chrome.runtime.getManifest === 'function'
      ) {
        var manifest = chrome.runtime.getManifest();
        if (manifest && typeof manifest.version === 'string' && manifest.version.trim()) {
          return manifest.version.trim();
        }
      }
    } catch (_) {}
    return 'unknown';
  }

  function getRedactedSyncStatus() {
    var storage = getChromeStorage();
    if (!storage) {
      return Promise.resolve(null);
    }
    return new Promise(function (resolve) {
      try {
        storage.get([SYNC_STATUS_STORAGE_KEY], function (result) {
          if (hasChromeRuntimeError()) {
            resolve(null);
            return;
          }
          var rawStatus = result && result[SYNC_STATUS_STORAGE_KEY];
          if (!rawStatus || typeof rawStatus !== 'object') {
            resolve(null);
            return;
          }
          resolve(redactEntrySafe(rawStatus));
        });
      } catch (_) {
        resolve(null);
      }
    });
  }

  function getPeriodicSyncAlarmState() {
    if (
      typeof chrome === 'undefined' ||
      !chrome.alarms ||
      typeof chrome.alarms.get !== 'function'
    ) {
      return Promise.resolve(null);
    }
    return new Promise(function (resolve) {
      try {
        chrome.alarms.get(PERIODIC_SYNC_ALARM_NAME, function (alarm) {
          if (hasChromeRuntimeError() || !alarm) {
            resolve(null);
            return;
          }
          resolve({
            name: alarm.name || PERIODIC_SYNC_ALARM_NAME,
            scheduledTime:
              typeof alarm.scheduledTime === 'number' && isFinite(alarm.scheduledTime)
                ? alarm.scheduledTime
                : null,
            periodInMinutes:
              typeof alarm.periodInMinutes === 'number' && isFinite(alarm.periodInMinutes)
                ? alarm.periodInMinutes
                : null,
          });
        });
      } catch (_) {
        resolve(null);
      }
    });
  }

  function exportDiagnosticsJson() {
    return flush()
      .then(function () {
        return Promise.all([getStoredLogs(), getRedactedSyncStatus(), getPeriodicSyncAlarmState()]);
      })
      .then(function (results) {
        var logs = results[0];
        var syncStatus = results[1];
        var alarmState = results[2];
        var rawHref =
          (typeof window !== 'undefined' && window.location && window.location.href) || '';
        var redactedLogs = Array.isArray(logs) ? logs.map(redactEntrySafe) : [];
        var dump = {
          exportedAt: new Date().toISOString(),
          extensionVersion: getExtensionVersion(),
          environment: {
            userAgent: (typeof navigator !== 'undefined' && navigator.userAgent) || 'unknown',
            url: rawHref ? sanitizePageUrl(rawHref) : 'unknown',
          },
          syncStatus: syncStatus,
          alarmState: alarmState,
          logCount: redactedLogs.length,
          outboundClicks: summarizeOutboundClicks(redactedLogs),
          logs: redactedLogs,
        };
        return JSON.stringify(dump, null, 2);
      });
  }

  function isExtensionPageContext() {
    if (typeof window === 'undefined' || !window.location) return false;
    if (window.location.protocol === 'chrome-extension:') return true;
    if (
      typeof window.location.href === 'string' &&
      window.location.href.indexOf('chrome-extension://') === 0
    ) {
      return true;
    }
    return false;
  }

  function getExtensionOriginPrefix() {
    var extId =
      typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id
        ? String(chrome.runtime.id).trim()
        : '';
    return extId ? 'chrome-extension://' + extId + '/' : 'chrome-extension://';
  }

  function matchesExtensionOrigin(text) {
    if (!text || typeof text !== 'string') return false;
    return text.indexOf(getExtensionOriginPrefix()) !== -1;
  }

  function isExtensionErrorEvent(event) {
    if (isExtensionPageContext()) return true;
    if (!event) return false;
    if (matchesExtensionOrigin(event.filename)) return true;
    var errObj = event.error;
    if (errObj && matchesExtensionOrigin(errObj.stack)) return true;
    return false;
  }

  function isExtensionRejectionEvent(event) {
    if (isExtensionPageContext()) return true;
    if (!event) return false;
    var reason = event.reason;
    if (reason && typeof reason === 'object' && matchesExtensionOrigin(reason.stack)) {
      return true;
    }
    return false;
  }

  // Setup Global Error & Lifecycle Flush Listeners in Browser / Service Worker
  if (typeof window !== 'undefined') {
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('error', function (event) {
        if (event && event.error && event.error.__autogifterHandled) return;
        if (!isExtensionErrorEvent(event)) return;
        captureError(
          'WindowGlobal',
          (event && event.error) || new Error((event && event.message) || 'Unknown error'),
          {
            filename: event && event.filename,
            lineno: event && event.lineno,
            colno: event && event.colno,
          }
        );
      });

      window.addEventListener('unhandledrejection', function (event) {
        if (!isExtensionRejectionEvent(event)) return;
        var reason = event && event.reason;
        var err = reason instanceof Error ? reason : new Error(String(reason));
        captureError('UnhandledPromise', err, { rawReason: String(reason) });
      });

      window.addEventListener('pagehide', function () {
        flush();
      });
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') {
          flush();
        }
      });
    }
  } else if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
    self.addEventListener('error', function (event) {
      if (event && event.error && event.error.__autogifterHandled) return;
      captureError(
        'ServiceWorkerGlobal',
        (event && event.error) || new Error((event && event.message) || 'Worker error'),
        {
          filename: event && event.filename,
          lineno: event && event.lineno,
          colno: event && event.colno,
        },
        'extension_background'
      );
    });

    self.addEventListener('unhandledrejection', function (event) {
      var reason = event && event.reason;
      var err = reason instanceof Error ? reason : new Error(String(reason));
      captureError(
        'ServiceWorkerUnhandledPromise',
        err,
        { rawReason: String(reason) },
        'extension_background'
      );
    });
  }

  var Telemetry = {
    log: log,
    logOutboundClick: logOutboundClick,
    summarizeOutboundClicks: summarizeOutboundClicks,
    captureError: captureError,
    measure: measure,
    measureAsync: measureAsync,
    bufferLog: bufferLog,
    flush: flush,
    getStoredLogs: getStoredLogs,
    clearStoredLogs: clearStoredLogs,
    setStorageWriter: setStorageWriter,
    exportDiagnosticsJson: exportDiagnosticsJson,
    buildAuthenticatedTelemetryPayload: buildAuthenticatedTelemetryPayload,
    sanitizePageUrl: sanitizePageUrl,
    LOGS_STORAGE_KEY: LOGS_STORAGE_KEY,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Telemetry;
  }
  global.AutoGifterTelemetry = Telemetry;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
