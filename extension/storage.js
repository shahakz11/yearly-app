/**
 * Auto-Gifter Storage & Settings Helper (Pure Client-Side Architecture)
 *
 * Direct Google Calendar OAuth2 integration via chrome.identity (getAuthToken + launchWebAuthFlow)
 * with fallback to in-tab DOM scanning. Zero external server dependencies.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var storageModule = factory();
    root.AutoGifterStorage = storageModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterStorage = storageModule;
    }
  }
})(
  typeof globalThis !== 'undefined'
    ? globalThis
    : typeof self !== 'undefined'
      ? self
      : typeof window !== 'undefined'
        ? window
        : this,
  function () {
    'use strict';

    var FALLBACK_OAUTH_CLIENT_ID =
      '729862306327-an80jd949sgt4j0crmleunlhm024ffd6.apps.googleusercontent.com';
    var DEFAULT_OAUTH_SCOPES = [
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    ];
    var SESSION_TOKEN_KEY = 'yearly_oauth_session_token';
    var OAUTH_CONSENTED_KEY = 'yearly_oauth_consented';
    var TOKEN_EXPIRY_MARGIN_MS = 60 * 1000;
    var MAX_BACKOFF_RETRIES = 3;
    var BACKOFF_BASE_DELAY_MS = 200;
    var MAX_PAGES_PER_CALENDAR = 20;

    var OAUTH_CLIENT_MAP = {
      bgdgkpagkiklhpphioaoncmiajeglfeg:
        '729862306327-jfbak715o5bep9nhsd19uiqt3135raqf.apps.googleusercontent.com',
      lhifmijfheppabhbjphipdeafeklnpnn:
        '729862306327-an80jd949sgt4j0crmleunlhm024ffd6.apps.googleusercontent.com',
    };

    var hasGrantedConsentInMemory = false;

    function getManifestOAuthConfig() {
      try {
        if (
          typeof chrome !== 'undefined' &&
          chrome.runtime &&
          typeof chrome.runtime.getManifest === 'function'
        ) {
          var manifest = chrome.runtime.getManifest();
          if (manifest && manifest.oauth2) {
            return manifest.oauth2;
          }
        }
      } catch (_) {}
      return null;
    }

    function getOAuthClientId() {
      var runtimeId =
        typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id
          ? chrome.runtime.id
          : '';
      if (runtimeId && OAUTH_CLIENT_MAP[runtimeId]) {
        return OAUTH_CLIENT_MAP[runtimeId];
      }
      var manifestOAuth = getManifestOAuthConfig();
      if (manifestOAuth && manifestOAuth.client_id) {
        return manifestOAuth.client_id;
      }
      return FALLBACK_OAUTH_CLIENT_ID;
    }

    function getOAuthScopes() {
      var manifestOAuth = getManifestOAuthConfig();
      if (manifestOAuth && Array.isArray(manifestOAuth.scopes) && manifestOAuth.scopes.length > 0) {
        return manifestOAuth.scopes.join(' ');
      }
      return DEFAULT_OAUTH_SCOPES.join(' ');
    }

    function getCoreEngine() {
      if (typeof AutoGifterCore !== 'undefined') return AutoGifterCore;
      if (typeof window !== 'undefined' && window.AutoGifterCore) return window.AutoGifterCore;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterCore)
        return globalThis.AutoGifterCore;
      try {
        return require('./core/CoreEngine.js');
      } catch (_e) {
        try {
          return require('../shared/CoreEngine.js');
        } catch (_err) {
          return null;
        }
      }
    }

    var DEFAULT_SETTINGS = {
      defaultTone: 'warm',
      reminders: [7, 3],
      floristAffiliateId: '2026097209',
      gasWebAppUrl: '',
      gasApiToken: '',
    };

    var CACHE_UPDATED_AT_KEY = 'autogifter_cache_updated_at';
    var LAST_SYNC_AT_KEY = 'autogifter_last_sync_at';

    // In-memory cache for fast synchronous retrieval
    var memoryStorage = {};
    var cachedCelebrationsData = null;
    var cachedCelebrationsUpdatedAt = 0;

    // Pre-load from localStorage if available (instant synchronous lookup)
    try {
      if (typeof localStorage !== 'undefined') {
        var rawCached = localStorage.getItem('autogifter_cached_celebrations');
        if (rawCached) {
          var parsedCached = JSON.parse(rawCached);
          if (Array.isArray(parsedCached) && parsedCached.length > 0) {
            cachedCelebrationsData = parsedCached;
          }
        }
        var rawUpdatedAt = localStorage.getItem(CACHE_UPDATED_AT_KEY);
        if (rawUpdatedAt) {
          var parsedUpdatedAt = Number(rawUpdatedAt);
          if (isFinite(parsedUpdatedAt) && parsedUpdatedAt > 0) {
            cachedCelebrationsUpdatedAt = parsedUpdatedAt;
          }
        }
      }
    } catch (_) {}

    function readLocalStorageCacheUpdatedAt() {
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem(CACHE_UPDATED_AT_KEY);
          if (raw) {
            var parsed = Number(raw);
            if (isFinite(parsed) && parsed > 0) {
              return parsed;
            }
          }
        }
      } catch (_) {}
      return 0;
    }

    function getCachedCelebrations() {
      if (cachedCelebrationsData && Array.isArray(cachedCelebrationsData)) {
        return cachedCelebrationsData;
      }
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem('autogifter_cached_celebrations');
          if (raw) {
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length > 0) {
              cachedCelebrationsData = parsed;
              return parsed;
            }
          }
        }
      } catch (_) {}
      return null;
    }

    function getCachedCelebrationsAsync() {
      return new Promise(function (resolve) {
        var mem = getCachedCelebrations();
        if (mem && mem.length > 0) {
          resolve(mem);
          return;
        }
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get(['autogifter_cached_celebrations'], function (res) {
            var data = res && res.autogifter_cached_celebrations;
            if (Array.isArray(data) && data.length > 0) {
              cachedCelebrationsData = data;
              resolve(data);
            } else {
              resolve([]);
            }
          });
        } else {
          resolve([]);
        }
      });
    }

    function saveCachedCelebrations(events, updatedAtOrOptions) {
      var toSave = Array.isArray(events) ? events : [];
      var explicitTs = null;
      if (typeof updatedAtOrOptions === 'number' && isFinite(updatedAtOrOptions)) {
        explicitTs = updatedAtOrOptions;
      } else if (
        updatedAtOrOptions &&
        typeof updatedAtOrOptions === 'object' &&
        typeof updatedAtOrOptions.updatedAt === 'number' &&
        isFinite(updatedAtOrOptions.updatedAt)
      ) {
        explicitTs = updatedAtOrOptions.updatedAt;
      }

      var localMaxTs = Math.max(cachedCelebrationsUpdatedAt, readLocalStorageCacheUpdatedAt());
      var candidateTs = explicitTs !== null ? explicitTs : Math.max(Date.now(), localMaxTs);

      if (candidateTs < localMaxTs) {
        return Promise.resolve(false);
      }

      function commitLocal(ts) {
        cachedCelebrationsData = toSave;
        cachedCelebrationsUpdatedAt = ts;
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('autogifter_cached_celebrations', JSON.stringify(toSave));
            localStorage.setItem(CACHE_UPDATED_AT_KEY, String(ts));
          }
        } catch (_) {}
      }

      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        if (typeof chrome.storage.local.get === 'function') {
          return new Promise(function (resolve) {
            try {
              chrome.storage.local.get(
                [CACHE_UPDATED_AT_KEY, 'autogifter_cached_celebrations'],
                function (res) {
                  var storedTs =
                    res &&
                    typeof res[CACHE_UPDATED_AT_KEY] === 'number' &&
                    isFinite(res[CACHE_UPDATED_AT_KEY])
                      ? res[CACHE_UPDATED_AT_KEY]
                      : 0;
                  if (storedTs > candidateTs) {
                    cachedCelebrationsUpdatedAt = storedTs;
                    if (res && Array.isArray(res.autogifter_cached_celebrations)) {
                      cachedCelebrationsData = res.autogifter_cached_celebrations;
                    }
                    resolve(false);
                    return;
                  }

                  commitLocal(candidateTs);
                  var payload = { autogifter_cached_celebrations: toSave };
                  payload[CACHE_UPDATED_AT_KEY] = candidateTs;
                  try {
                    chrome.storage.local.set(payload, function () {
                      resolve(true);
                    });
                  } catch (_) {
                    resolve(true);
                  }
                }
              );
            } catch (_) {
              commitLocal(candidateTs);
              resolve(true);
            }
          });
        }

        commitLocal(candidateTs);
        try {
          var fallbackPayload = { autogifter_cached_celebrations: toSave };
          fallbackPayload[CACHE_UPDATED_AT_KEY] = candidateTs;
          chrome.storage.local.set(fallbackPayload, function () {});
        } catch (_) {}
        return Promise.resolve(true);
      }

      commitLocal(candidateTs);
      return Promise.resolve(true);
    }

    function getSettings() {
      return new Promise(function (resolve) {
        var localData = null;
        var syncData = null;
        var webLocalData = null;

        try {
          if (typeof localStorage !== 'undefined') {
            var raw = localStorage.getItem('autogifter_settings');
            if (raw) webLocalData = JSON.parse(raw);
          }
        } catch (_) {}

        if (typeof chrome === 'undefined' || !chrome.storage) {
          var merged = Object.assign({}, DEFAULT_SETTINGS, memoryStorage, webLocalData || {});
          if (!Array.isArray(merged.reminders)) merged.reminders = [7, 3];
          resolve(merged);
          return;
        }

        var localPending = true;
        var syncPending = true;
        var fallbackTimer = null;

        function checkComplete() {
          if (!localPending && !syncPending) {
            if (fallbackTimer) {
              clearTimeout(fallbackTimer);
              fallbackTimer = null;
            }
            var result = Object.assign(
              {},
              DEFAULT_SETTINGS,
              memoryStorage,
              webLocalData || {},
              syncData || {},
              localData || {}
            );
            if (!Array.isArray(result.reminders)) {
              result.reminders = [7, 3];
            }
            resolve(result);
          }
        }

        fallbackTimer = setTimeout(function () {
          if (localPending || syncPending) {
            localPending = false;
            syncPending = false;
            checkComplete();
          }
        }, 500);

        if (chrome.storage.local) {
          chrome.storage.local.get(
            [
              'affiliateTag',
              'defaultTone',
              'demoMode',
              'reminders',
              'floristAffiliateId',
              'hasConnectedCalendar',
              'gasWebAppUrl',
              'gasApiToken',
              'gchatWebhookUrl',
              'telemetryAuthToken',
            ],
            function (res) {
              if (!chrome.runtime || !chrome.runtime.lastError) {
                localData = res || null;
              }
              localPending = false;
              checkComplete();
            }
          );
        } else {
          localPending = false;
        }

        if (chrome.storage.sync) {
          chrome.storage.sync.get(
            [
              'affiliateTag',
              'defaultTone',
              'demoMode',
              'reminders',
              'floristAffiliateId',
              'hasConnectedCalendar',
              'gasWebAppUrl',
              'gchatWebhookUrl',
            ],
            function (res) {
              if (!chrome.runtime || !chrome.runtime.lastError) {
                syncData = res || null;
              }
              syncPending = false;
              checkComplete();
            }
          );
        } else {
          syncPending = false;
        }
      });
    }

    function saveSettings(settings) {
      return new Promise(function (resolve) {
        getSettings().then(function (existing) {
          var toSave = Object.assign({}, DEFAULT_SETTINGS, existing, settings);
          cachedCelebrationsData = null;
          Object.assign(memoryStorage, toSave);

          var nonSecretSettings = Object.assign({}, toSave);
          delete nonSecretSettings.gasApiToken;
          delete nonSecretSettings.telemetryAuthToken;

          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('autogifter_settings', JSON.stringify(nonSecretSettings));
            }
          } catch (_) {}

          if (typeof chrome !== 'undefined' && chrome.storage) {
            if (chrome.storage.local) {
              chrome.storage.local.set(toSave, function () {});
            }
            if (chrome.storage.sync) {
              chrome.storage.sync.set(nonSecretSettings, function () {
                resolve(toSave);
              });
              return;
            }
          }
          resolve(toSave);
        });
      });
    }

    function clearSettings() {
      return new Promise(function (resolve) {
        cachedCelebrationsData = null;
        cachedCelebrationsUpdatedAt = 0;
        memoryStorage = {};
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.removeItem('autogifter_settings');
            localStorage.removeItem('autogifter_cached_celebrations');
            localStorage.removeItem(CACHE_UPDATED_AT_KEY);
          }
        } catch (_) {}
        if (typeof chrome !== 'undefined' && chrome.storage) {
          if (chrome.storage.local) chrome.storage.local.clear(function () {});
          if (chrome.storage.sync) {
            chrome.storage.sync.clear(function () {
              resolve();
            });
            return;
          }
        }
        resolve();
      });
    }

    /**
     * Records a gift sent locally in chrome.storage.local
     */
    async function logGiftSent(giftRecord) {
      var record = Object.assign({}, giftRecord, {
        timestamp: new Date().toISOString(),
        id: (giftRecord && giftRecord.id) || 'gift-' + Date.now(),
      });

      try {
        if (typeof localStorage !== 'undefined') {
          var existingRaw = localStorage.getItem('autogifter_gift_history');
          var history = existingRaw ? JSON.parse(existingRaw) : [];
          history.unshift(record);
          localStorage.setItem('autogifter_gift_history', JSON.stringify(history));
        }
      } catch (_) {}

      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        return new Promise(function (resolve) {
          chrome.storage.local.get(['autogifter_gift_history'], function (res) {
            var history = (res && res.autogifter_gift_history) || [];
            history.unshift(record);
            chrome.storage.local.set({ autogifter_gift_history: history }, function () {
              resolve({ ok: true, record: record });
            });
          });
        });
      }

      return { ok: true, record: record };
    }

    /**
     * Retrieves gift history from local storage
     */
    async function getCelebrationHistory() {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        return new Promise(function (resolve) {
          chrome.storage.local.get(['autogifter_gift_history'], function (res) {
            var history = (res && res.autogifter_gift_history) || [];
            resolve(history);
          });
        });
      }
      try {
        if (typeof localStorage !== 'undefined') {
          var raw = localStorage.getItem('autogifter_gift_history');
          if (raw) return JSON.parse(raw);
        }
      } catch (_) {}
      return [];
    }

    /**
     * Safely parses JSON response (retained for backward compatibility and test suites)
     */
    async function parseJsonResponse(response) {
      var text = '';
      if (typeof response.text === 'function') {
        text = await response.text();
      } else if (typeof response.json === 'function') {
        return await response.json();
      }

      if (!text || typeof text !== 'string') {
        throw new Error('Empty response from server');
      }

      var trimmed = text.trim();
      if (trimmed.startsWith('<')) {
        if (
          trimmed.indexOf('accounts.google.com') !== -1 ||
          trimmed.indexOf('ServiceLogin') !== -1 ||
          trimmed.indexOf('הרשאת גישה') !== -1 ||
          trimmed.indexOf('permission') !== -1 ||
          trimmed.indexOf('drive-logo') !== -1 ||
          trimmed.indexOf('request-access') !== -1
        ) {
          throw new Error(
            'Google Apps Script permission denied. Please deploy your Apps Script Web App with "Execute as: Me" and "Who has access: Anyone".'
          );
        }
        throw new Error(
          'Google Apps Script returned an HTML page instead of JSON. Check your Web App deployment settings.'
        );
      }

      try {
        return JSON.parse(text);
      } catch (_e) {
        throw new Error(
          'Invalid JSON response: ' +
            (trimmed.length > 80 ? trimmed.substring(0, 80) + '...' : trimmed)
        );
      }
    }

    /**
     * Test connection helper (pure client-side always ok)
     */
    async function testGasConnection(_gasUrl) {
      return { ok: true, status: 'ok' };
    }

    /**
     * Load celebrations: checks local cache first unless forceRefresh is set.
     */
    async function loadCelebrations(liveFetcher) {
      if (typeof liveFetcher === 'function') {
        try {
          var fetched = await liveFetcher();
          var list = Array.isArray(fetched)
            ? fetched
            : (fetched && (fetched.events || fetched.celebrations)) || [];
          if (list.length > 0) {
            saveCachedCelebrations(list);
            return {
              source: 'gas',
              celebrations: list,
            };
          }
        } catch (_) {}
      }

      var memCached = getCachedCelebrations();
      if (memCached && memCached.length > 0) {
        return {
          source: 'local',
          celebrations: memCached,
          cached: true,
        };
      }

      var asyncCached = await getCachedCelebrationsAsync();
      if (asyncCached && asyncCached.length > 0) {
        return {
          source: 'local',
          celebrations: asyncCached,
          cached: true,
        };
      }

      return {
        source: 'local',
        celebrations: [],
      };
    }

    function getSessionAuthToken() {
      return new Promise(function (resolve) {
        if (
          typeof chrome === 'undefined' ||
          !chrome.storage ||
          !chrome.storage.session ||
          !chrome.storage.session.get
        ) {
          resolve(null);
          return;
        }
        try {
          chrome.storage.session.get([SESSION_TOKEN_KEY], function (res) {
            if (chrome.runtime && chrome.runtime.lastError) {
              resolve(null);
              return;
            }
            var entry = res && res[SESSION_TOKEN_KEY];
            if (
              entry &&
              entry.token &&
              typeof entry.expiresAt === 'number' &&
              Date.now() < entry.expiresAt - TOKEN_EXPIRY_MARGIN_MS
            ) {
              resolve(entry.token);
              return;
            }
            resolve(null);
          });
        } catch (_) {
          resolve(null);
        }
      });
    }

    function saveSessionAuthToken(token, expiresInSeconds) {
      return new Promise(function (resolve) {
        if (
          !token ||
          typeof chrome === 'undefined' ||
          !chrome.storage ||
          !chrome.storage.session ||
          !chrome.storage.session.set
        ) {
          resolve();
          return;
        }
        var ttlSec =
          typeof expiresInSeconds === 'number' && isFinite(expiresInSeconds) && expiresInSeconds > 0
            ? expiresInSeconds
            : 3600;
        var payload = {};
        payload[SESSION_TOKEN_KEY] = {
          token: token,
          expiresAt: Date.now() + ttlSec * 1000,
        };
        try {
          chrome.storage.session.set(payload, function () {
            resolve();
          });
        } catch (_) {
          resolve();
        }
      });
    }

    function clearSessionAuthToken() {
      return new Promise(function (resolve) {
        if (
          typeof chrome === 'undefined' ||
          !chrome.storage ||
          !chrome.storage.session ||
          !chrome.storage.session.remove
        ) {
          resolve();
          return;
        }
        try {
          chrome.storage.session.remove([SESSION_TOKEN_KEY], function () {
            resolve();
          });
        } catch (_) {
          resolve();
        }
      });
    }

    function hasPriorOAuthConsent() {
      if (hasGrantedConsentInMemory) {
        return Promise.resolve(true);
      }
      return new Promise(function (resolve) {
        if (
          typeof chrome === 'undefined' ||
          !chrome.storage ||
          !chrome.storage.local ||
          !chrome.storage.local.get
        ) {
          resolve(false);
          return;
        }
        try {
          chrome.storage.local.get([OAUTH_CONSENTED_KEY, 'hasConnectedCalendar'], function (res) {
            if (chrome.runtime && chrome.runtime.lastError) {
              resolve(false);
              return;
            }
            var consented = Boolean(
              res && (res[OAUTH_CONSENTED_KEY] === true || res.hasConnectedCalendar === true)
            );
            if (consented) hasGrantedConsentInMemory = true;
            resolve(consented);
          });
        } catch (_) {
          resolve(false);
        }
      });
    }

    function markOAuthConsentGranted() {
      hasGrantedConsentInMemory = true;
      return new Promise(function (resolve) {
        if (
          typeof chrome === 'undefined' ||
          !chrome.storage ||
          !chrome.storage.local ||
          !chrome.storage.local.set
        ) {
          resolve();
          return;
        }
        var payload = {};
        payload[OAUTH_CONSENTED_KEY] = true;
        try {
          chrome.storage.local.set(payload, function () {
            resolve();
          });
        } catch (_) {
          resolve();
        }
      });
    }

    async function removeCachedAuthTokenAsync(token) {
      await clearSessionAuthToken();
      if (
        !token ||
        typeof chrome === 'undefined' ||
        !chrome.identity ||
        !chrome.identity.removeCachedAuthToken
      ) {
        return;
      }
      await new Promise(function (resolve) {
        try {
          chrome.identity.removeCachedAuthToken({ token: token }, function () {
            // Inspect lastError to prevent unchecked runtime error warnings
            if (chrome.runtime && chrome.runtime.lastError) {
              console.warn(
                '[Yearly] removeCachedAuthToken notice:',
                chrome.runtime.lastError.message
              );
            }
            resolve();
          });
        } catch (_) {
          resolve();
        }
      });
    }

    function isRetryableStatus(status) {
      return status === 429 || (status >= 500 && status < 600);
    }

    function computeBackoffDelayMs(attempt, retryAfterHeader) {
      if (retryAfterHeader) {
        var parsedSec = Number(retryAfterHeader);
        if (isFinite(parsedSec) && parsedSec > 0) {
          return Math.min(parsedSec * 1000, 5000);
        }
      }
      var expDelay = BACKOFF_BASE_DELAY_MS * Math.pow(2, attempt);
      var jitter = Math.floor(Math.random() * Math.max(1, Math.floor(expDelay * 0.5)));
      return expDelay + jitter;
    }

    function sleepMs(ms) {
      return new Promise(function (resolve) {
        setTimeout(resolve, ms);
      });
    }

    function remindersMatch(existingReminders, desiredOverrides) {
      if (
        !existingReminders ||
        existingReminders.useDefault !== false ||
        !Array.isArray(existingReminders.overrides)
      ) {
        return false;
      }
      if (
        !Array.isArray(desiredOverrides) ||
        existingReminders.overrides.length !== desiredOverrides.length
      ) {
        return false;
      }
      function normalize(list) {
        return list
          .map(function (r) {
            return {
              method: String((r && r.method) || 'popup'),
              minutes: Number(r && r.minutes),
            };
          })
          .sort(function (a, b) {
            if (a.method !== b.method) return a.method < b.method ? -1 : 1;
            return a.minutes - b.minutes;
          });
      }
      var cur = normalize(existingReminders.overrides);
      var want = normalize(desiredOverrides);
      for (var i = 0; i < want.length; i++) {
        if (cur[i].method !== want[i].method || cur[i].minutes !== want[i].minutes) {
          return false;
        }
      }
      return true;
    }

    function isAlreadyEnriched(item, desiredOverrides) {
      var desc = item && item.description ? String(item.description) : '';
      if (desc.indexOf('autogifter:start') === -1) {
        return false;
      }
      return remindersMatch(item && item.reminders, desiredOverrides);
    }

    /**
     * Robust Google OAuth token acquisition with chrome.storage.session caching
     * and fallback from getAuthToken to launchWebAuthFlow.
     */
    async function getGoogleAuthToken(interactive, options) {
      var isInteractive = interactive !== false;
      var opts = options || {};
      var bypassCache = opts.bypassCache === true;
      var lastErrorMessage = '';

      // 0. Reuse valid non-expired token cached in chrome.storage.session
      if (!bypassCache) {
        var sessionToken = await getSessionAuthToken();
        if (sessionToken) {
          return { ok: true, token: sessionToken, source: 'session' };
        }
      }

      // 1. Try native getAuthToken
      if (typeof chrome !== 'undefined' && chrome.identity && chrome.identity.getAuthToken) {
        var nativeToken = await new Promise(function (resolve) {
          chrome.identity.getAuthToken({ interactive: isInteractive }, function (authToken) {
            if (chrome.runtime && chrome.runtime.lastError) {
              lastErrorMessage = chrome.runtime.lastError.message || '';
              console.warn('[Yearly] getAuthToken notice:', lastErrorMessage);
              resolve(null);
            } else {
              resolve(authToken);
            }
          });
        });

        if (nativeToken) {
          await markOAuthConsentGranted();
          return { ok: true, token: nativeToken, source: 'identity' };
        }
      }

      // 2. Try launchWebAuthFlow (universal fallback across dev & production extension IDs)
      if (typeof chrome !== 'undefined' && chrome.identity && chrome.identity.launchWebAuthFlow) {
        try {
          var extId = (chrome.runtime && chrome.runtime.id) || 'lhifmijfheppabhbjphipdeafeklnpnn';
          var redirectUrl = chrome.identity.getRedirectURL
            ? chrome.identity.getRedirectURL()
            : 'https://' + extId + '.chromiumapp.org/';
          var scope = encodeURIComponent(getOAuthScopes());
          var clientId = getOAuthClientId();
          var priorConsent = await hasPriorOAuthConsent();
          var authUrl =
            'https://accounts.google.com/o/oauth2/v2/auth?' +
            'client_id=' +
            encodeURIComponent(clientId) +
            '&response_type=token' +
            '&redirect_uri=' +
            encodeURIComponent(redirectUrl) +
            '&scope=' +
            scope;

          // Only prompt for explicit consent during initial interactive authorization
          if (isInteractive && !priorConsent) {
            authUrl += '&prompt=consent';
          }

          var responseUrl = await new Promise(function (resolve) {
            chrome.identity.launchWebAuthFlow(
              { url: authUrl, interactive: isInteractive },
              function (resUrl) {
                if (chrome.runtime && chrome.runtime.lastError) {
                  lastErrorMessage = chrome.runtime.lastError.message || lastErrorMessage;
                  console.warn('[Yearly] launchWebAuthFlow notice:', lastErrorMessage);
                  resolve(null);
                } else {
                  resolve(resUrl);
                }
              }
            );
          });

          if (responseUrl) {
            var hash = responseUrl.split('#')[1] || responseUrl.split('?')[1] || '';
            var params = new URLSearchParams(hash);
            var token = params.get('access_token');
            if (token) {
              var expiresInRaw = params.get('expires_in');
              var expiresInSec = expiresInRaw ? parseInt(expiresInRaw, 10) : 3600;
              if (!isFinite(expiresInSec) || expiresInSec <= 0) {
                expiresInSec = 3600;
              }
              await saveSessionAuthToken(token, expiresInSec);
              await markOAuthConsentGranted();
              return { ok: true, token: token, expiresIn: expiresInSec, source: 'webAuthFlow' };
            }
          }
        } catch (err) {
          console.warn('[Yearly] launchWebAuthFlow exception:', err);
        }
      }

      return {
        ok: false,
        error: lastErrorMessage
          ? 'Google authorization: ' + lastErrorMessage
          : 'Google Calendar authorization could not be completed.',
      };
    }

    /**
     * Executes a Google Calendar API fetch with:
     * - Single bounded auth retry on HTTP 401 (awaiting token removal before acquiring a fresh token)
     * - Bounded exponential backoff with jitter on HTTP 429 and 5xx (at most 3 retries)
     */
    async function fetchWithAuthAndRetry(url, fetchOptions, authState) {
      var backoffAttempt = 0;

      while (true) {
        var headers = Object.assign({}, (fetchOptions && fetchOptions.headers) || {}, {
          Authorization: 'Bearer ' + authState.token,
        });
        var opts = Object.assign({}, fetchOptions || {}, { headers: headers });
        var response = await fetch(url, opts);

        if (response && response.status === 401 && !authState.authRetried) {
          authState.authRetried = true;
          await removeCachedAuthTokenAsync(authState.token);
          var refreshed = await getGoogleAuthToken(authState.interactive, { bypassCache: true });
          if (refreshed && refreshed.ok && refreshed.token) {
            authState.token = refreshed.token;
            continue;
          }
          return response;
        }

        if (
          response &&
          isRetryableStatus(response.status) &&
          backoffAttempt < MAX_BACKOFF_RETRIES
        ) {
          var retryAfter =
            response.headers && typeof response.headers.get === 'function'
              ? response.headers.get('Retry-After')
              : null;
          var delayMs = computeBackoffDelayMs(backoffAttempt, retryAfter);
          backoffAttempt += 1;
          await sleepMs(delayMs);
          continue;
        }

        return response;
      }
    }

    /**
     * Triggers Google OAuth authentication and fetches events directly from Google Calendar REST API.
     */
    async function fetchCalendarEventsViaOAuth(days, interactive) {
      var syncStartedAt = Date.now();
      var authRes = await getGoogleAuthToken(interactive);
      if (!authRes.ok || !authRes.token) {
        return { ok: false, error: authRes.error || 'Google authorization was not completed.' };
      }

      var authState = {
        token: authRes.token,
        interactive: interactive,
        authRetried: false,
      };

      try {
        var syncDays = days || 30;
        var now = new Date();
        // Cover today's events across all time zones
        var startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0);
        var timeMin = startOfToday.toISOString();
        var maxDate = new Date(now.getTime() + syncDays * 24 * 60 * 60 * 1000);
        var timeMax = maxDate.toISOString();

        var calendarIds = ['primary'];
        var calendarAccessRoles = { primary: 'owner' };
        try {
          var fetchedIds = [];
          var seenCalIds = {};
          var calListPageToken = null;
          var seenCalPageTokens = {};
          var calListPages = 0;
          var calListFallbackToPrimary = false;

          do {
            var calListUrl =
              'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader' +
              (calListPageToken ? '&pageToken=' + encodeURIComponent(calListPageToken) : '');
            var calListResp = await fetchWithAuthAndRetry(
              calListUrl,
              {
                headers: {
                  Accept: 'application/json',
                },
              },
              authState
            );

            if (!calListResp || !calListResp.ok) {
              if (calListResp && calListResp.status === 403) {
                console.warn('[Yearly] calendarList HTTP 403; falling back to primary calendar.');
              }
              calListFallbackToPrimary = true;
              break;
            }

            var calListData = await calListResp.json();
            if (calListData && Array.isArray(calListData.items)) {
              for (var cIdx = 0; cIdx < calListData.items.length; cIdx++) {
                var cItem = calListData.items[cIdx];
                if (!cItem || !cItem.id) continue;
                if (cItem.deleted === true || cItem.hidden === true) continue;
                if (cItem.selected === false && cItem.primary !== true) continue;
                var cId = cItem.id;
                var normalizedCalId = cId.toLowerCase();
                if (!seenCalIds[normalizedCalId]) {
                  seenCalIds[normalizedCalId] = true;
                  fetchedIds.push(cId);
                  calendarAccessRoles[cId] = cItem.accessRole || 'owner';
                }
              }
            }

            calListPageToken =
              calListData && calListData.nextPageToken ? calListData.nextPageToken : null;
            if (calListPageToken) {
              if (seenCalPageTokens[calListPageToken]) break;
              seenCalPageTokens[calListPageToken] = true;
            }
            calListPages += 1;
          } while (calListPageToken && calListPages < MAX_PAGES_PER_CALENDAR);

          if (!calListFallbackToPrimary && fetchedIds.length > 0) {
            calendarIds = fetchedIds;
          }
        } catch (listErr) {
          console.warn('[Yearly] calendarList fetch note:', listErr);
        }

        var items = [];
        var primaryFailed = false;
        var lastApiErrorStatus = 0;

        for (var calIndex = 0; calIndex < calendarIds.length; calIndex++) {
          var targetCalId = calendarIds[calIndex];
          var baseApiUrl =
            'https://www.googleapis.com/calendar/v3/calendars/' +
            encodeURIComponent(targetCalId) +
            '/events?' +
            'singleEvents=true&orderBy=startTime&maxResults=250' +
            '&timeMin=' +
            encodeURIComponent(timeMin) +
            '&timeMax=' +
            encodeURIComponent(timeMax);
          var pageToken = null;
          var seenPageTokens = {};
          var pageCount = 0;

          try {
            do {
              var apiUrl =
                baseApiUrl + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
              var response = await fetchWithAuthAndRetry(
                apiUrl,
                {
                  headers: {
                    Accept: 'application/json',
                  },
                },
                authState
              );

              if (!response || !response.ok) {
                var status = response ? response.status : 0;
                lastApiErrorStatus = status;
                if (targetCalId === 'primary' || calendarIds.length === 1) {
                  primaryFailed = true;
                  if (calendarIds.length === 1) {
                    return { ok: false, error: 'Google Calendar API error (HTTP ' + status + ')' };
                  }
                }
                break;
              }

              var data = await response.json();
              var calItems = (data && data.items) || [];
              for (var itemIdx = 0; itemIdx < calItems.length; itemIdx++) {
                var curItem = calItems[itemIdx];
                if (curItem) {
                  curItem._calendarId = targetCalId;
                  items.push(curItem);
                }
              }

              pageToken = data && data.nextPageToken ? data.nextPageToken : null;
              if (pageToken) {
                if (seenPageTokens[pageToken]) break;
                seenPageTokens[pageToken] = true;
              }
              pageCount += 1;
            } while (pageToken && pageCount < MAX_PAGES_PER_CALENDAR);
          } catch (fetchErr) {
            console.warn('[Yearly] Fetch events error for cal ' + targetCalId + ':', fetchErr);
          }
        }

        if (items.length === 0 && primaryFailed) {
          return {
            ok: false,
            error: lastApiErrorStatus
              ? 'Google Calendar API error (HTTP ' + lastApiErrorStatus + ')'
              : 'Google Calendar API error',
          };
        }
        var core = getCoreEngine();
        var celebrations = [];
        var seenKeys = {};
        var patchedCount = 0;
        var skippedPatchCount = 0;
        var patchFailures = [];

        var settings = await getSettings();
        var activeReminders =
          Array.isArray(settings.reminders) && settings.reminders.length > 0
            ? settings.reminders
            : [7, 3];
        var floristAffiliateId =
          settings.floristAffiliateId || (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209';

        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          var title = (item.summary || '').trim();
          var description = (item.description || '').trim();
          if (!title) continue;

          var result = core
            ? core.classifyEvent(title, description)
            : { isCelebration: /birthday|anniversary|milestone|🎂|💍|🎉|🎈/i.test(title) };
          if (result && result.isCelebration) {
            var rName = (result.recipientName || result.name || title.replace(/'s.*/i, '')).trim();
            var cType = result.celebrationType || result.type || 'birthday';
            var occasionCategory =
              result.occasionCategory ||
              (core && core.resolveOccasionCategory
                ? core.resolveOccasionCategory(cType, title + ' ' + description)
                : 'everyday');
            var startDate = '';
            var isAllDay = true;
            if (item.start) {
              startDate =
                item.start.date || (item.start.dateTime ? item.start.dateTime.split('T')[0] : '');
              isAllDay = !item.start.dateTime;
            }

            var dedupKey = item.id || rName + '_' + cType + '_' + startDate;
            if (seenKeys[dedupKey]) continue;
            seenKeys[dedupKey] = true;

            var daysUntil = 0;
            if (startDate) {
              var targetDate = new Date(startDate);
              var diffMs = targetDate.getTime() - now.getTime();
              daysUntil = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
            }

            var activeCards =
              core && typeof core.getActivePartners === 'function'
                ? core.getActivePartners({ category: 'digital_gift_card' })
                : [];
            var suggestedBrand = activeCards.length > 0 ? activeCards[0].id : 'giftcards_com';

            celebrations.push({
              id: item.id || 'gcal-' + i,
              recipientName: rName || 'Friend',
              celebrationType: cType,
              occasionCategory: occasionCategory,
              rawTitle: title,
              suggestedBrandId: suggestedBrand,
              suggestedAmount: 25,
              date: startDate || new Date().toISOString().split('T')[0],
              daysUntil: daysUntil,
            });

            // Enrich event description & apply reminders directly in Google Calendar
            var eventCalId = item._calendarId || 'primary';
            var calRole = calendarAccessRoles[eventCalId];
            var isWritableCalendar = !calRole || calRole === 'owner' || calRole === 'writer';

            if (item.id && isWritableCalendar && core && core.buildEnrichedEventDescription) {
              try {
                var reminderOverrides = activeReminders.map(function (d) {
                  var mins = isAllDay ? (d * 24 - 11) * 60 : d * 24 * 60;
                  return { method: 'popup', minutes: Math.max(1, mins) };
                });

                if (isAlreadyEnriched(item, reminderOverrides)) {
                  skippedPatchCount += 1;
                  continue;
                }

                var updatedDescription = core.buildEnrichedEventDescription({
                  recipientName: rName,
                  celebrationType: cType,
                  occasionCategory: occasionCategory,
                  existingNotes: description,
                  affiliateId: floristAffiliateId,
                  surface: 'cal_desc',
                });

                var patchUrl =
                  'https://www.googleapis.com/calendar/v3/calendars/' +
                  encodeURIComponent(eventCalId) +
                  '/events/' +
                  encodeURIComponent(item.id);
                var patchRes = await fetchWithAuthAndRetry(
                  patchUrl,
                  {
                    method: 'PATCH',
                    headers: {
                      'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                      description: updatedDescription,
                      reminders: {
                        useDefault: false,
                        overrides: reminderOverrides,
                      },
                    }),
                  },
                  authState
                );

                if (!patchRes || !patchRes.ok) {
                  var patchStatus = patchRes ? patchRes.status : 0;
                  patchFailures.push({
                    eventId: item.id,
                    calendarId: eventCalId,
                    status: patchStatus,
                  });
                  console.warn('[Yearly] Event enrich failed:', item.id, 'HTTP', patchStatus);
                } else {
                  patchedCount += 1;
                }
              } catch (patchErr) {
                patchFailures.push({
                  eventId: item.id,
                  calendarId: eventCalId,
                  status: 0,
                  error: patchErr && patchErr.message ? patchErr.message : String(patchErr),
                });
                console.warn('[Yearly] Event enrich notice:', item.id, patchErr);
              }
            }
          }
        }

        celebrations.sort(function (a, b) {
          return a.daysUntil - b.daysUntil;
        });

        await saveCachedCelebrations(celebrations, syncStartedAt);

        if (
          typeof chrome !== 'undefined' &&
          chrome.storage &&
          chrome.storage.local &&
          chrome.storage.local.set
        ) {
          try {
            var lastSyncPayload = {};
            lastSyncPayload[LAST_SYNC_AT_KEY] = Date.now();
            chrome.storage.local.set(lastSyncPayload, function () {});
          } catch (_) {}
        }

        return {
          ok: true,
          data: {
            status: 'ok',
            sync: {
              scanned: items.length,
              enriched: celebrations.length,
              patched: patchedCount,
              skipped: skippedPatchCount,
              patchFailures: patchFailures,
              events: celebrations,
            },
          },
        };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    }

    /**
     * Pure client-side batch sync:
     * 1. Delegates to background service worker via chrome.runtime.sendMessage when available
     * 2. Falls back to direct Google Calendar API OAuth sync via chrome.identity if background is unavailable
     * 3. Fallback to active Google Calendar tab DOM scan
     * 4. Fallback to cached celebrations
     */
    async function syncAllCelebrations(days, options) {
      var syncDays = days || 30;
      var opts = options || {};
      var isInteractive = opts.interactive !== false;
      var isForced = opts.force !== undefined ? opts.force === true : isInteractive;
      var shouldOpenCalendar = opts.openCalendar === true;
      var oauthError = '';
      var backgroundResponded = false;

      // 1. Primary: Route through Background Service Worker coordinator
      if (
        typeof chrome !== 'undefined' &&
        chrome.runtime &&
        typeof chrome.runtime.sendMessage === 'function'
      ) {
        try {
          var bgResult = await new Promise(function (resolve) {
            chrome.runtime.sendMessage(
              {
                action: 'sync_calendar_events',
                days: syncDays,
                force: isForced,
                interactive: isInteractive,
                openCalendar: shouldOpenCalendar,
              },
              function (response) {
                if (chrome.runtime && chrome.runtime.lastError) {
                  resolve(null);
                } else {
                  resolve(response);
                }
              }
            );
          });

          if (bgResult && typeof bgResult === 'object') {
            backgroundResponded = true;
            if (bgResult.ok) {
              return bgResult;
            }
            if (bgResult.error) {
              oauthError = bgResult.error;
            }
          }
        } catch (_) {}
      }

      // 2. Fallback: Direct Google Calendar API with OAuth when no background listener responded
      if (!backgroundResponded && typeof chrome !== 'undefined' && chrome.identity) {
        try {
          var oauthResult = await fetchCalendarEventsViaOAuth(syncDays, isInteractive);
          if (oauthResult && oauthResult.ok) {
            return oauthResult;
          } else if (oauthResult && oauthResult.error) {
            oauthError = oauthResult.error;
          }
        } catch (err) {
          oauthError = err && err.message ? err.message : String(err);
        }
      }

      // 2. Secondary: Query active Google Calendar tabs in Chrome
      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
        try {
          var tabs = await new Promise(function (resolve) {
            chrome.tabs.query({ url: '*://calendar.google.com/*' }, function (result) {
              resolve(result || []);
            });
          });

          if (Array.isArray(tabs) && tabs.length > 0 && chrome.tabs.sendMessage) {
            var tabId = tabs[0].id;
            var scanResponse = await new Promise(function (resolve) {
              chrome.tabs.sendMessage(
                tabId,
                { action: 'scan_calendar', days: syncDays },
                function (res) {
                  if (chrome.runtime && chrome.runtime.lastError) {
                    resolve(null);
                  } else {
                    resolve(res);
                  }
                }
              );
            });

            if (
              scanResponse &&
              scanResponse.ok &&
              Array.isArray(scanResponse.celebrations) &&
              scanResponse.celebrations.length > 0
            ) {
              var events = scanResponse.celebrations;
              saveCachedCelebrations(events);
              return {
                ok: true,
                data: {
                  status: 'ok',
                  sync: {
                    scanned: events.length,
                    enriched: events.length,
                    events: events,
                  },
                },
              };
            }
          }
        } catch (_) {}
      }

      // 3. Tertiary: Check local cached celebrations
      var cached = await getCachedCelebrationsAsync();
      if (Array.isArray(cached) && cached.length > 0) {
        return {
          ok: true,
          data: {
            status: 'ok',
            sync: {
              scanned: cached.length,
              enriched: cached.length,
              events: cached,
              fromCache: true,
            },
          },
        };
      }

      // 4. Return clear error diagnostic
      return {
        ok: false,
        error:
          oauthError ||
          'Could not connect to Google Calendar. Please grant Google Calendar permissions or open calendar.google.com in a tab.',
      };
    }

    return {
      DEFAULT_SETTINGS: DEFAULT_SETTINGS,
      getOAuthClientId: getOAuthClientId,
      getSettings: getSettings,
      saveSettings: saveSettings,
      clearSettings: clearSettings,
      getCachedCelebrations: getCachedCelebrations,
      getCachedCelebrationsAsync: getCachedCelebrationsAsync,
      saveCachedCelebrations: saveCachedCelebrations,
      testGasConnection: testGasConnection,
      loadCelebrations: loadCelebrations,
      getGoogleAuthToken: getGoogleAuthToken,
      fetchCalendarEventsViaOAuth: fetchCalendarEventsViaOAuth,
      syncAllCelebrations: syncAllCelebrations,
      logGiftSent: logGiftSent,
      getCelebrationHistory: getCelebrationHistory,
      parseJsonResponse: parseJsonResponse,
    };
  }
);
