/**
 * Yearly Extension Background Service Worker (Manifest V3)
 *
 * Runs scheduled daily/weekly background calendar syncs via chrome.alarms.
 * Silently refreshes Google OAuth tokens, scans upcoming celebrations (30-day rolling window),
 * enriches descriptions with FloristOne bouquet links, and schedules Google Calendar reminder alarms.
 * Automatically opens or focuses Google Calendar upon installation or sync.
 */
try {
  importScripts('core/CoreEngine.js', 'storage.js');
} catch (e) {
  // Module environment fallback
}

var ALARM_NAME = 'yearly_periodic_sync';
var SYNC_LOCK_KEY = 'yearly_sync_lock';
var SYNC_LOCK_STALE_MS = 2 * 60 * 1000;
var localSyncLockHeld = false;

function acquireSyncLock() {
  if (localSyncLockHeld) {
    return Promise.resolve(null);
  }
  localSyncLockHeld = true;

  var lockId = 'lock-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session || !chrome.storage.session.get || !chrome.storage.session.set) {
    return Promise.resolve(lockId);
  }

  return new Promise(function (resolve) {
    try {
      chrome.storage.session.get([SYNC_LOCK_KEY], function (res) {
        if (chrome.runtime && chrome.runtime.lastError) {
          console.warn('[Yearly Background] Failed to read sync lock:', chrome.runtime.lastError.message);
          resolve(lockId);
          return;
        }

        var existing = res && res[SYNC_LOCK_KEY];
        var now = Date.now();
        if (existing && typeof existing.lockedAt === 'number' && (now - existing.lockedAt) < SYNC_LOCK_STALE_MS) {
          localSyncLockHeld = false;
          resolve(null);
          return;
        }

        var payload = {};
        payload[SYNC_LOCK_KEY] = {
          lockedAt: now,
          lockId: lockId
        };

        chrome.storage.session.set(payload, function () {
          if (chrome.runtime && chrome.runtime.lastError) {
            console.warn('[Yearly Background] Failed to set sync lock:', chrome.runtime.lastError.message);
          }
          resolve(lockId);
        });
      });
    } catch (err) {
      console.warn('[Yearly Background] Sync lock acquire error:', err);
      resolve(lockId);
    }
  });
}

function releaseSyncLock() {
  localSyncLockHeld = false;

  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.session || !chrome.storage.session.remove) {
    return Promise.resolve();
  }

  return new Promise(function (resolve) {
    try {
      chrome.storage.session.remove([SYNC_LOCK_KEY], function () {
        if (chrome.runtime && chrome.runtime.lastError) {
          console.warn('[Yearly Background] Failed to release sync lock:', chrome.runtime.lastError.message);
        }
        resolve();
      });
    } catch (err) {
      console.warn('[Yearly Background] Sync lock release error:', err);
      resolve();
    }
  });
}

/**
 * Focuses an existing Google Calendar tab or opens a new tab.
 */
async function openOrFocusGoogleCalendar() {
  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.tabs.query) {
    return null;
  }

  return new Promise(function (resolve) {
    chrome.tabs.query({ url: '*://calendar.google.com/*' }, function (tabs) {
      if (chrome.runtime && chrome.runtime.lastError) {
        chrome.tabs.create({ url: 'https://calendar.google.com/' }, function (newTab) {
          resolve(newTab || null);
        });
        return;
      }

      if (Array.isArray(tabs) && tabs.length > 0) {
        var existingTab = tabs[0];
        chrome.tabs.update(existingTab.id, { active: true }, function (updatedTab) {
          if (typeof chrome.windows !== 'undefined' && chrome.windows.update && existingTab.windowId) {
            chrome.windows.update(existingTab.windowId, { focused: true }, function () {});
          }
          resolve(updatedTab || existingTab);
        });
      } else {
        chrome.tabs.create({ url: 'https://calendar.google.com/' }, function (newTab) {
          resolve(newTab || null);
        });
      }
    });
  });
}

/**
 * Executes a calendar sync with optional user interactivity and optional calendar tab launch.
 * Survives popup window closure when Google OAuth prompts for user consent.
 */
async function performBackgroundSync(options) {
  var opts = options || {};
  var isInteractive = opts.interactive === true;
  var shouldOpenCalendar = opts.openCalendar === true;

  var lockId = await acquireSyncLock();
  if (!lockId) {
    return { ok: false, skipped: true, reason: 'sync_in_progress', error: 'Sync already in progress' };
  }

  try {
    var storage = (typeof AutoGifterStorage !== 'undefined') ? AutoGifterStorage : null;
    if (!storage && typeof require !== 'undefined') {
      try { storage = require('./storage.js'); } catch (_) {}
    }

    if (!storage || !storage.fetchCalendarEventsViaOAuth) {
      return { ok: false, error: 'Storage module unavailable' };
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        yearly_sync_status: {
          inProgress: true,
          startTime: Date.now(),
          lastError: null
        }
      });
    }

    var res = await storage.fetchCalendarEventsViaOAuth(30, isInteractive);

    if (res && res.ok && res.data && res.data.sync) {
      var events = res.data.sync.events || [];
      var upcomingCount = events.filter(function (e) { return e.daysUntil <= 7; }).length;

      if (typeof chrome !== 'undefined' && chrome.action && chrome.action.setBadgeText) {
        chrome.action.setBadgeText({ text: upcomingCount > 0 ? String(upcomingCount) : '' });
        if (chrome.action.setBadgeBackgroundColor) {
          chrome.action.setBadgeBackgroundColor({ color: '#e11d48' });
        }
      }

      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({
          yearly_sync_status: {
            inProgress: false,
            lastSyncTime: Date.now(),
            celebrationCount: events.length,
            lastError: null
          }
        });
      }

      if (storage.saveSettings) {
        try {
          await storage.saveSettings({ hasConnectedCalendar: true });
        } catch (_) {}
      }

      if (shouldOpenCalendar) {
        await openOrFocusGoogleCalendar();
      }

      return res;
    } else {
      var errMsg = (res && res.error) || 'Failed to sync calendar events';
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({
          yearly_sync_status: {
            inProgress: false,
            lastError: errMsg
          }
        });
      }
      return { ok: false, error: errMsg };
    }
  } catch (err) {
    var caughtMsg = err && err.message ? err.message : String(err);
    console.warn('[Yearly Background] Sync notice:', err);
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({
        yearly_sync_status: {
          inProgress: false,
          lastError: caughtMsg
        }
      });
    }
    return { ok: false, error: caughtMsg };
  } finally {
    await releaseSyncLock();
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  if (chrome.runtime.onInstalled) {
    chrome.runtime.onInstalled.addListener(function (details) {
      if (chrome.alarms && chrome.alarms.create) {
        chrome.alarms.create(ALARM_NAME, {
          periodInMinutes: 1440 // Daily 24-hour rolling sync
        }, function () {
          if (chrome.runtime && chrome.runtime.lastError) {
            console.warn('[Yearly Background] Failed to create periodic sync alarm:', chrome.runtime.lastError.message);
          }
        });
      }

      // Automatically open or focus Google Calendar when first installed
      if (details && details.reason === 'install') {
        openOrFocusGoogleCalendar();
      }

      performBackgroundSync();
    });
  }

  if (chrome.runtime.onStartup) {
    chrome.runtime.onStartup.addListener(function () {
      if (chrome.alarms && chrome.alarms.get) {
        chrome.alarms.get(ALARM_NAME, function (alarm) {
          if (chrome.runtime && chrome.runtime.lastError) {
            console.warn('[Yearly Background] Failed to check periodic sync alarm:', chrome.runtime.lastError.message);
            return;
          }
          if (!alarm && chrome.alarms.create) {
            chrome.alarms.create(ALARM_NAME, {
              periodInMinutes: 1440
            }, function () {
              if (chrome.runtime && chrome.runtime.lastError) {
                console.warn('[Yearly Background] Failed to create periodic sync alarm on startup:', chrome.runtime.lastError.message);
              }
            });
          }
        });
      }
      performBackgroundSync();
    });
  }

  if (chrome.alarms && chrome.alarms.onAlarm) {
    chrome.alarms.onAlarm.addListener(function (alarm) {
      if (chrome.runtime && chrome.runtime.lastError) {
        console.warn('[Yearly Background] Alarm listener error:', chrome.runtime.lastError.message);
        return;
      }
      if (alarm && alarm.name === ALARM_NAME) {
        performBackgroundSync();
      }
    });
  }

  // Communication channel with popup and content scripts
  if (chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
      if (!message || typeof message !== 'object') return false;

      if (message.action === 'trigger_sync') {
        (async function () {
          var syncRes = await performBackgroundSync({
            interactive: message.interactive !== false,
            openCalendar: message.openCalendar === true
          });
          sendResponse(syncRes);
        })();
        return true; // Keep message channel open for async response
      }

      if (message.action === 'open_calendar') {
        (async function () {
          var tab = await openOrFocusGoogleCalendar();
          sendResponse({ ok: true, tab: tab });
        })();
        return true;
      }

      return false;
    });
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    performBackgroundSync: performBackgroundSync,
    openOrFocusGoogleCalendar: openOrFocusGoogleCalendar,
    ALARM_NAME: ALARM_NAME,
    SYNC_LOCK_KEY: SYNC_LOCK_KEY,
    SYNC_LOCK_STALE_MS: SYNC_LOCK_STALE_MS
  };
}
