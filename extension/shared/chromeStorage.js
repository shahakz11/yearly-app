/**
 * Shared defensive Chrome Storage wrapper for MV3 extension runtime surfaces
 * (background service worker, popup, and content scripts).
 *
 * Centralizes:
 * - chrome.storage.{local,sync,session}.{get,set,remove,clear} availability guards
 * - try/catch isolation around Chrome storage API invocations
 * - consistent chrome.runtime.lastError consumption inside callbacks
 * - uniform { ok, data, error, unavailable } result objects in both Promise and callback modes
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var chromeStorageModule = factory();
    root.AutoGifterChromeStorage = chromeStorageModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterChromeStorage = chromeStorageModule;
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

    var SUPPORTED_AREAS = {
      local: true,
      sync: true,
      session: true,
    };

    function getStorageArea(area) {
      if (typeof area !== 'string' || !SUPPORTED_AREAS[area]) {
        return null;
      }
      try {
        if (typeof chrome === 'undefined' || !chrome || !chrome.storage) {
          return null;
        }
        return chrome.storage[area] || null;
      } catch (_) {
        return null;
      }
    }

    function isAvailable(area, method) {
      var storageArea = getStorageArea(area);
      if (!storageArea) {
        return false;
      }
      if (method === undefined || method === null) {
        return true;
      }
      if (typeof method !== 'string' || !method) {
        return false;
      }
      try {
        return typeof storageArea[method] === 'function';
      } catch (_) {
        return false;
      }
    }

    function consumeLastError() {
      try {
        if (typeof chrome !== 'undefined' && chrome && chrome.runtime && chrome.runtime.lastError) {
          return chrome.runtime.lastError;
        }
      } catch (err) {
        return err;
      }
      return null;
    }

    function makeResult(ok, data, error, unavailable) {
      return {
        ok: Boolean(ok),
        data: data === undefined ? null : data,
        error: error === undefined ? null : error,
        unavailable: Boolean(unavailable),
      };
    }

    function runStorageOperation(area, method, arg, hasArg, onDone) {
      var storageArea = getStorageArea(area);
      var fn = null;
      try {
        fn = storageArea && typeof storageArea[method] === 'function' ? storageArea[method] : null;
      } catch (_) {
        fn = null;
      }

      if (!fn) {
        onDone(makeResult(false, null, null, true));
        return false;
      }

      var settled = false;
      function finish(result) {
        if (settled) return;
        settled = true;
        onDone(result);
      }

      function handleCallback(res) {
        var lastError = consumeLastError();
        if (lastError) {
          finish(makeResult(false, null, lastError, false));
          return;
        }
        finish(makeResult(true, method === 'get' ? res : null, null, false));
      }

      try {
        if (hasArg) {
          fn.call(storageArea, arg, handleCallback);
        } else {
          fn.call(storageArea, handleCallback);
        }
        return true;
      } catch (err) {
        finish(makeResult(false, null, err, false));
        return false;
      }
    }

    function execute(area, method, arg, hasArg, callback) {
      if (typeof callback === 'function') {
        return runStorageOperation(area, method, arg, hasArg, callback);
      }
      return new Promise(function (resolve) {
        runStorageOperation(area, method, arg, hasArg, resolve);
      });
    }

    function get(area, keys, callback) {
      return execute(area, 'get', keys, true, callback);
    }

    function set(area, payload, callback) {
      return execute(area, 'set', payload, true, callback);
    }

    function remove(area, keys, callback) {
      return execute(area, 'remove', keys, true, callback);
    }

    function clear(area, callback) {
      return execute(area, 'clear', undefined, false, callback);
    }

    return {
      isAvailable: isAvailable,
      consumeLastError: consumeLastError,
      get: get,
      set: set,
      remove: remove,
      clear: clear,
    };
  }
);
