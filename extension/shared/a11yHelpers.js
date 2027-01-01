/**
 * Shared accessibility utility for Chrome Extension MV3 popup and content scripts.
 *
 * Provides:
 * - Predictable keyboard focus restoration after dynamic tag removal or input dismissal
 *   (WCAG 2.2 SC 2.4.3 Focus Order, Technique G59).
 * - Polite live-region status announcements with frame-deferred re-announcement for
 *   repeated identical messages and optional debouncing for rapid search input
 *   (WCAG 2.2 SC 4.1.3 Status Messages, Technique ARIA22).
 * - Accessible-name formatting that places visible label text at the start of aria-label
 *   (WCAG 2.2 SC 2.5.3 Label in Name, Technique G208 & Technique G211).
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var helpersModule = factory();
    root.AutoGifterA11yHelpers = helpersModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterA11yHelpers = helpersModule;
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

    var DEFAULT_LIVE_REGION_ID = 'autogifter-a11y-live-region';
    var DEFAULT_LIVE_REGION_CLASS = 'sr-only autogifter-sr-only';
    var DEFAULT_DEBOUNCE_MS = 300;
    var validationErrorIdCounter = 0;
    var pendingHandles = typeof WeakMap === 'function' ? new WeakMap() : null;

    function isElementFocusable(el) {
      if (!el || typeof el.focus !== 'function') return false;
      if (el.isConnected === false) return false;
      if (el.disabled === true) return false;
      if (el.hidden === true) return false;
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('disabled') !== null) return false;
        if (el.getAttribute('hidden') !== null) return false;
        if (el.getAttribute('aria-hidden') === 'true') return false;
        var tabIndexAttr = el.getAttribute('tabindex');
        if (tabIndexAttr !== null && tabIndexAttr !== '') {
          var parsedTabIndex = parseInt(tabIndexAttr, 10);
          if (!isNaN(parsedTabIndex) && parsedTabIndex < 0) return false;
        }
      }
      if (el.classList && typeof el.classList.contains === 'function') {
        if (el.classList.contains('hidden') || el.classList.contains('autogifter-panel-hidden')) {
          return false;
        }
      }
      if (el.style) {
        if (el.style.display === 'none' || el.style.visibility === 'hidden') return false;
      }
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          var computed = window.getComputedStyle(el);
          if (computed && (computed.display === 'none' || computed.visibility === 'hidden')) {
            return false;
          }
        } catch (_) {}
      }
      return true;
    }

    function queryFocusableButtons(container, selector) {
      if (!container || !selector || typeof container.querySelectorAll !== 'function') {
        return [];
      }
      var nodes = container.querySelectorAll(selector);
      var result = [];
      for (var i = 0; i < nodes.length; i++) {
        if (isElementFocusable(nodes[i])) {
          result.push(nodes[i]);
        }
      }
      return result;
    }

    function resolveTagFocusTarget(options) {
      if (!options || typeof options !== 'object') return null;
      var action = options.action === 'remove' ? 'remove' : 'dismiss';
      var remaining = queryFocusableButtons(options.container, options.removeButtonSelector);
      var addButton = isElementFocusable(options.addButton) ? options.addButton : null;

      if (action === 'remove') {
        if (remaining.length > 0) {
          var removedIndex =
            typeof options.removedIndex === 'number' && !isNaN(options.removedIndex)
              ? options.removedIndex
              : 0;
          if (removedIndex >= 0 && removedIndex < remaining.length) {
            return remaining[removedIndex];
          }
          return remaining[remaining.length - 1];
        }
        return addButton;
      }

      if (addButton) {
        return addButton;
      }
      if (remaining.length > 0) {
        return remaining[remaining.length - 1];
      }
      return null;
    }

    function restoreTagFocus(options) {
      var target = resolveTagFocusTarget(options);
      if (target && typeof target.focus === 'function') {
        try {
          target.focus();
        } catch (_) {}
        return target;
      }
      return null;
    }

    function focusElement(el, preventScroll) {
      if (!el || typeof el.focus !== 'function') return false;
      try {
        if (preventScroll) {
          el.focus({ preventScroll: true });
        } else {
          el.focus();
        }
        return true;
      } catch (_) {
        try {
          el.focus();
          return true;
        } catch (_fallbackErr) {
          return false;
        }
      }
    }

    function resolveFocusCandidate(candidate, rootNode) {
      if (!candidate) return null;
      if (typeof candidate === 'function') {
        try {
          return resolveFocusCandidate(candidate(rootNode), rootNode);
        } catch (_) {
          return null;
        }
      }
      if (typeof candidate === 'string') {
        var selector = candidate.trim();
        if (!selector) return null;
        var queryRoot = rootNode || (typeof document !== 'undefined' ? document : null);
        if (queryRoot && typeof queryRoot.querySelector === 'function') {
          try {
            return queryRoot.querySelector(selector);
          } catch (_) {
            return null;
          }
        }
        return null;
      }
      return candidate;
    }

    function restoreFocusAfterRender(options) {
      if (!options || typeof options !== 'object') return null;
      var rootNode =
        options.rootNode || options.root || (typeof document !== 'undefined' ? document : null);
      var preventScroll = Boolean(options.preventScroll);
      var candidates = [];
      if (Array.isArray(options.candidates)) {
        candidates = options.candidates;
      } else if (options.candidates !== undefined && options.candidates !== null) {
        candidates = [options.candidates];
      }

      for (var i = 0; i < candidates.length; i++) {
        var candidateEl = resolveFocusCandidate(candidates[i], rootNode);
        if (isElementFocusable(candidateEl)) {
          focusElement(candidateEl, preventScroll);
          return candidateEl;
        }
      }

      if (options.fallback !== undefined && options.fallback !== null) {
        var fallbackRoot = options.fallbackRoot || rootNode;
        var fallbackEl = resolveFocusCandidate(options.fallback, fallbackRoot);
        if (isElementFocusable(fallbackEl)) {
          focusElement(fallbackEl, preventScroll);
          return fallbackEl;
        }
      }

      return null;
    }

    function toInputList(inputEl) {
      if (!inputEl) return [];
      if (Array.isArray(inputEl)) {
        var out = [];
        for (var i = 0; i < inputEl.length; i++) {
          if (inputEl[i]) out.push(inputEl[i]);
        }
        return out;
      }
      return [inputEl];
    }

    function addDescribedByToken(el, tokenId) {
      if (!el || !tokenId || typeof el.setAttribute !== 'function') return;
      var existing =
        typeof el.getAttribute === 'function' ? el.getAttribute('aria-describedby') || '' : '';
      var tokens = existing
        .trim()
        .split(/\s+/)
        .filter(function (t) {
          return Boolean(t);
        });
      if (tokens.indexOf(tokenId) === -1) {
        tokens.push(tokenId);
      }
      el.setAttribute('aria-describedby', tokens.join(' '));
    }

    function removeDescribedByToken(el, tokenId) {
      if (!el || !tokenId || typeof el.getAttribute !== 'function') return;
      var existing = el.getAttribute('aria-describedby') || '';
      if (!existing) return;
      var tokens = existing
        .trim()
        .split(/\s+/)
        .filter(function (t) {
          return Boolean(t) && t !== tokenId;
        });
      if (tokens.length > 0) {
        if (typeof el.setAttribute === 'function') {
          el.setAttribute('aria-describedby', tokens.join(' '));
        }
      } else if (typeof el.removeAttribute === 'function') {
        el.removeAttribute('aria-describedby');
      }
    }

    function setFieldValidationError(inputEl, errorEl, message, options) {
      var opts = options && typeof options === 'object' ? options : {};
      var inputs = toInputList(inputEl);
      var text = normalizeMessage(message);
      var errorId = '';

      if (errorEl) {
        if (!errorEl.id) {
          var preferredId =
            typeof opts.errorId === 'string' && opts.errorId.trim()
              ? opts.errorId.trim()
              : inputs[0] && inputs[0].id
                ? inputs[0].id + '-error'
                : 'autogifter-field-error-' + ++validationErrorIdCounter;
          errorEl.id = preferredId;
        }
        errorId = errorEl.id;
        if (typeof errorEl.setAttribute === 'function') {
          errorEl.setAttribute('id', errorId);
          if (opts.role !== null && (!errorEl.getAttribute || !errorEl.getAttribute('role'))) {
            errorEl.setAttribute(
              'role',
              typeof opts.role === 'string' && opts.role.trim() ? opts.role.trim() : 'alert'
            );
          }
        }
        errorEl.textContent = text;
        if (errorEl.classList && typeof errorEl.classList.remove === 'function') {
          if (typeof opts.hiddenClass === 'string' && opts.hiddenClass.trim()) {
            errorEl.classList.remove(opts.hiddenClass.trim());
          } else {
            errorEl.classList.remove('hidden');
            errorEl.classList.remove('autogifter-panel-hidden');
          }
        }
        if (errorEl.hidden === true) {
          errorEl.hidden = false;
        }
        if (typeof errorEl.removeAttribute === 'function') {
          errorEl.removeAttribute('hidden');
        }
      }

      for (var i = 0; i < inputs.length; i++) {
        var inp = inputs[i];
        if (typeof inp.setAttribute === 'function') {
          inp.setAttribute('aria-invalid', 'true');
        }
        if (errorId) {
          addDescribedByToken(inp, errorId);
        }
      }

      var focusedEl = null;
      if (opts.focus !== false) {
        for (var j = 0; j < inputs.length; j++) {
          if (isElementFocusable(inputs[j])) {
            focusElement(inputs[j], Boolean(opts.preventScroll));
            focusedEl = inputs[j];
            break;
          }
        }
      }

      return {
        errorId: errorId,
        focusedEl: focusedEl,
      };
    }

    function clearFieldValidationError(inputEl, errorEl, options) {
      var opts = options && typeof options === 'object' ? options : {};
      var inputs = toInputList(inputEl);
      var errorId =
        (errorEl && errorEl.id) || (typeof opts.errorId === 'string' ? opts.errorId.trim() : '');

      for (var i = 0; i < inputs.length; i++) {
        var inp = inputs[i];
        if (typeof inp.removeAttribute === 'function') {
          inp.removeAttribute('aria-invalid');
        }
        if (errorId) {
          removeDescribedByToken(inp, errorId);
        }
      }

      if (errorEl && opts.hideError !== false) {
        errorEl.textContent = '';
        if (errorEl.classList && typeof errorEl.classList.add === 'function') {
          var hiddenCls =
            typeof opts.hiddenClass === 'string' && opts.hiddenClass.trim()
              ? opts.hiddenClass.trim()
              : 'hidden';
          errorEl.classList.add(hiddenCls);
        }
      }

      return true;
    }

    function cancelPendingAnnouncement(region) {
      if (!region) return;
      var handle = pendingHandles ? pendingHandles.get(region) : region._a11yPendingHandle;
      if (!handle) return;
      if (handle.type === 'raf' && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(handle.id);
      } else if (handle.type === 'timeout') {
        clearTimeout(handle.id);
      }
      if (pendingHandles) {
        pendingHandles.delete(region);
      } else {
        region._a11yPendingHandle = null;
      }
    }

    function setPendingAnnouncement(region, handle) {
      if (!region) return;
      if (pendingHandles) {
        pendingHandles.set(region, handle);
      } else {
        region._a11yPendingHandle = handle;
      }
    }

    function ensureLiveRegion(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var doc = opts.doc || (typeof document !== 'undefined' ? document : null);
      if (!doc) return null;

      var id =
        typeof opts.id === 'string' && opts.id.trim() ? opts.id.trim() : DEFAULT_LIVE_REGION_ID;
      var className =
        typeof opts.className === 'string' && opts.className.trim()
          ? opts.className.trim()
          : DEFAULT_LIVE_REGION_CLASS;
      var container = opts.container || doc.body || doc.documentElement || null;

      var region = null;
      if (container && typeof container.querySelector === 'function') {
        try {
          region = container.querySelector('#' + id);
        } catch (_) {}
      }
      if (!region && !opts.container && typeof doc.getElementById === 'function') {
        region = doc.getElementById(id);
      }

      if (!region) {
        if (typeof doc.createElement !== 'function') return null;
        region = doc.createElement('div');
        region.id = id;
        region.className = className;
        if (typeof region.setAttribute === 'function') {
          region.setAttribute('role', 'status');
          region.setAttribute('aria-live', 'polite');
          region.setAttribute('aria-atomic', 'true');
        }
        if (container && typeof container.appendChild === 'function') {
          container.appendChild(region);
        }
      } else if (typeof region.setAttribute === 'function') {
        region.setAttribute('role', 'status');
        region.setAttribute('aria-live', 'polite');
        region.setAttribute('aria-atomic', 'true');
      }

      return region;
    }

    function normalizeMessage(message) {
      if (message === null || message === undefined) return '';
      return String(message).replace(/\s+/g, ' ').trim();
    }

    function cleanVisibleLabel(visibleLabel) {
      var text = normalizeMessage(visibleLabel);
      if (!text) return '';
      return text
        .replace(
          /^(?:[\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{27BF}\u{1F300}-\u{1FAFF}]|\uFE0E|\uFE0F|\u200D|\s)+/u,
          ''
        )
        .trim();
    }

    function buildLabelInName(visibleLabel, contextSuffix) {
      var cleanLabel = cleanVisibleLabel(visibleLabel);
      var cleanSuffix = normalizeMessage(contextSuffix);
      if (!cleanLabel) return cleanSuffix;
      if (!cleanSuffix) return cleanLabel;
      var prefix = cleanLabel.replace(/:+$/, '').trim();
      if (!prefix) return cleanSuffix;
      return prefix + ': ' + cleanSuffix;
    }

    function announcePolite(message, options) {
      var text = normalizeMessage(message);
      if (!text) return false;

      var opts = options && typeof options === 'object' ? options : {};
      var region = ensureLiveRegion(opts);
      if (!region) return false;

      cancelPendingAnnouncement(region);
      region.textContent = '';

      var writeText = function () {
        if (pendingHandles) {
          pendingHandles.delete(region);
        } else {
          region._a11yPendingHandle = null;
        }
        region.textContent = text;
      };

      if (typeof opts.schedule === 'function') {
        opts.schedule(writeText);
      } else if (typeof requestAnimationFrame === 'function') {
        var rafId = requestAnimationFrame(writeText);
        setPendingAnnouncement(region, { type: 'raf', id: rafId });
      } else {
        var timeoutId = setTimeout(writeText, 0);
        setPendingAnnouncement(region, { type: 'timeout', id: timeoutId });
      }

      return true;
    }

    function createDebouncedAnnouncer(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var debounceMs =
        typeof opts.debounceMs === 'number' && !isNaN(opts.debounceMs) && opts.debounceMs >= 0
          ? opts.debounceMs
          : DEFAULT_DEBOUNCE_MS;
      var timerId = null;
      var pendingMessage = '';

      function cancel() {
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        pendingMessage = '';
      }

      function announce(message) {
        cancel();
        var text = normalizeMessage(message);
        if (!text) return false;
        pendingMessage = text;
        timerId = setTimeout(function () {
          var nextMsg = pendingMessage;
          timerId = null;
          pendingMessage = '';
          announcePolite(nextMsg, opts);
        }, debounceMs);
        return true;
      }

      function announceNow(message) {
        cancel();
        return announcePolite(message, opts);
      }

      function flush() {
        if (timerId === null) return false;
        var nextMsg = pendingMessage;
        cancel();
        return announcePolite(nextMsg, opts);
      }

      return {
        announce: announce,
        announceNow: announceNow,
        cancel: cancel,
        flush: flush,
      };
    }

    return {
      DEFAULT_LIVE_REGION_ID: DEFAULT_LIVE_REGION_ID,
      DEFAULT_DEBOUNCE_MS: DEFAULT_DEBOUNCE_MS,
      isElementFocusable: isElementFocusable,
      resolveTagFocusTarget: resolveTagFocusTarget,
      restoreTagFocus: restoreTagFocus,
      restoreFocusAfterRender: restoreFocusAfterRender,
      setFieldValidationError: setFieldValidationError,
      clearFieldValidationError: clearFieldValidationError,
      ensureLiveRegion: ensureLiveRegion,
      announcePolite: announcePolite,
      createDebouncedAnnouncer: createDebouncedAnnouncer,
      buildLabelInName: buildLabelInName,
    };
  }
);
