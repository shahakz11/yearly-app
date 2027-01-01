/**
 * Semantic DOM Adapter for Google Calendar Content Scripts.
 *
 * Isolates all Google Calendar DOM queries behind stable ARIA and data-*
 * attributes (zero obfuscated Closure CSS classes), provides self-mutation
 * filtering for Yearly UI edits, and resolves scoped MutationObserver targets.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var adapterModule = factory();
    root.AutoGifterCalendarDomAdapter = adapterModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterCalendarDomAdapter = adapterModule;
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

    var EVENT_CHIP_SELECTORS = [
      'div[data-eventid]',
      'div[role="button"][data-eventid]',
      'div[jsname][data-eventid]',
      'div[role="button"][data-eventchip]',
      'button[data-eventid]',
      'button[jsname][data-eventid]',
      'button[role="button"][data-eventchip]',
      'button[data-eventchip]',
    ];

    var EVENT_CHIP_SELECTOR = EVENT_CHIP_SELECTORS.join(', ');

    var YEARLY_DATA_ATTR_PREFIXES = ['data-yearly-', 'data-autogifter-'];

    function isYearlyDataAttribute(attrName) {
      if (!attrName || typeof attrName !== 'string') return false;
      var lower = attrName.toLowerCase();
      for (var i = 0; i < YEARLY_DATA_ATTR_PREFIXES.length; i++) {
        if (lower.indexOf(YEARLY_DATA_ATTR_PREFIXES[i]) === 0) {
          return true;
        }
      }
      return false;
    }

    function isYearlyUiNode(node) {
      var current = node;
      while (current) {
        if (current.id === 'autogifter-modal' || current.id === 'autogifter-modal-host') {
          return true;
        }
        if (
          current.classList &&
          typeof current.classList.contains === 'function' &&
          current.classList.contains('autogifter-badge')
        ) {
          return true;
        }
        if (typeof current.matches === 'function') {
          try {
            if (current.matches('.autogifter-badge, #autogifter-modal, #autogifter-modal-host')) {
              return true;
            }
          } catch (_) {}
        }
        current = current.parentNode;
      }
      return false;
    }

    function isSelfMutationRecord(mutation) {
      if (!mutation) return true;

      if (mutation.type === 'attributes') {
        if (isYearlyDataAttribute(mutation.attributeName)) {
          return true;
        }
        return Boolean(mutation.target && isYearlyUiNode(mutation.target));
      }

      if (mutation.type === 'characterData') {
        return Boolean(mutation.target && isYearlyUiNode(mutation.target));
      }

      if (mutation.target && isYearlyUiNode(mutation.target)) {
        return true;
      }

      var addedNodes = mutation.addedNodes || [];
      var removedNodes = mutation.removedNodes || [];
      var totalNodes = addedNodes.length + removedNodes.length;
      if (totalNodes === 0) {
        return false;
      }

      for (var a = 0; a < addedNodes.length; a++) {
        if (!isYearlyUiNode(addedNodes[a])) {
          return false;
        }
      }
      for (var r = 0; r < removedNodes.length; r++) {
        if (!isYearlyUiNode(removedNodes[r])) {
          return false;
        }
      }
      return true;
    }

    function isEventChip(node) {
      if (!node) return false;
      if (typeof node.matches === 'function') {
        try {
          return node.matches(EVENT_CHIP_SELECTOR);
        } catch (_) {}
      }
      var tag = node.tagName ? String(node.tagName).toUpperCase() : '';
      if ((tag === 'DIV' || tag === 'BUTTON') && typeof node.getAttribute === 'function') {
        if (node.getAttribute('data-eventid') !== null) {
          return true;
        }
        if (
          node.getAttribute('data-eventchip') !== null &&
          (tag === 'BUTTON' || node.getAttribute('role') === 'button')
        ) {
          return true;
        }
      }
      return false;
    }

    function findEventChips(rootElement) {
      if (!rootElement) return [];
      var chips = [];
      var seen = typeof Set !== 'undefined' ? new Set() : null;

      function addChip(el) {
        if (!el) return;
        if (seen) {
          if (seen.has(el)) return;
          seen.add(el);
        } else if (chips.indexOf(el) !== -1) {
          return;
        }
        chips.push(el);
      }

      if (isEventChip(rootElement)) {
        addChip(rootElement);
      }
      if (typeof rootElement.querySelectorAll === 'function') {
        var queried = rootElement.querySelectorAll(EVENT_CHIP_SELECTOR);
        for (var i = 0; i < queried.length; i++) {
          addChip(queried[i]);
        }
      }
      return chips;
    }

    function hasNonBadgeElementChildren(el) {
      if (!el || !el.children || el.children.length === 0) return false;
      for (var i = 0; i < el.children.length; i++) {
        if (!isYearlyUiNode(el.children[i])) {
          return true;
        }
      }
      return false;
    }

    function getCleanElementText(el) {
      if (!el || isYearlyUiNode(el)) return '';

      if (el.childNodes && el.childNodes.length > 0) {
        var parts = [];
        for (var i = 0; i < el.childNodes.length; i++) {
          var child = el.childNodes[i];
          if (!child) continue;
          if (child.nodeType === 3) {
            if (child.nodeValue) parts.push(child.nodeValue);
          } else if (child.nodeType === 1 && !isYearlyUiNode(child)) {
            var nested = getCleanElementText(child);
            if (nested) parts.push(nested);
          }
        }
        return parts.join(' ').replace(/\s+/g, ' ').trim();
      }

      var raw = (el.textContent || '').trim();
      if (!raw) return '';

      if (el.children && el.children.length > 0) {
        var hasBadgeChild = false;
        for (var c = 0; c < el.children.length; c++) {
          if (isYearlyUiNode(el.children[c])) {
            hasBadgeChild = true;
            break;
          }
        }
        if (hasBadgeChild) {
          raw = raw.replace(/^🎁\s*/, '').trim();
        }
      }
      return raw;
    }

    function getNonBadgeLeafContainers(chip) {
      if (!chip || typeof chip.querySelectorAll !== 'function') return [];
      var candidates = chip.querySelectorAll('span, div');
      var leaves = [];
      for (var i = 0; i < candidates.length; i++) {
        var node = candidates[i];
        if (!node || isYearlyUiNode(node)) continue;
        if (!hasNonBadgeElementChildren(node)) {
          leaves.push(node);
        }
      }
      return leaves;
    }

    function isValidTitleCandidate(cleaned, isTimeOnly, isDateOnly) {
      if (!cleaned || cleaned.length < 2) return false;
      if (typeof isTimeOnly === 'function' && isTimeOnly(cleaned)) return false;
      if (typeof isDateOnly === 'function' && isDateOnly(cleaned)) return false;
      return true;
    }

    function extractTitleFromChip(chip, helpers) {
      if (!chip) return '';
      var opts = helpers || {};
      var cleanTitle =
        typeof opts.cleanTitle === 'function'
          ? opts.cleanTitle
          : function (s) {
              return String(s || '').trim();
            };
      var isTimeOnly = opts.isTimeOnly;
      var isDateOnly = opts.isDateOnly;

      // 1. Check aria-label first (most stable semantic source in Google Calendar)
      if (typeof chip.getAttribute === 'function') {
        var ariaLabel = chip.getAttribute('aria-label');
        if (ariaLabel && ariaLabel.trim()) {
          var cleanedAria = cleanTitle(ariaLabel);
          if (isValidTitleCandidate(cleanedAria, isTimeOnly, isDateOnly)) {
            return cleanedAria;
          }
        }
      }

      // 2. Fallback to explicit .event-title semantic container
      if (typeof chip.querySelector === 'function') {
        var titleEl = chip.querySelector('.event-title');
        if (titleEl && !isYearlyUiNode(titleEl)) {
          var titleText = getCleanElementText(titleEl);
          var cleanedTitleEl = cleanTitle(titleText);
          if (isValidTitleCandidate(cleanedTitleEl, isTimeOnly, isDateOnly)) {
            return cleanedTitleEl;
          }
        }
      }

      // 3. Fallback to non-badge leaf text containers
      var leaves = getNonBadgeLeafContainers(chip);
      for (var l = 0; l < leaves.length; l++) {
        var leafText = getCleanElementText(leaves[l]);
        var cleanedLeaf = cleanTitle(leafText);
        if (isValidTitleCandidate(cleanedLeaf, isTimeOnly, isDateOnly)) {
          return cleanedLeaf;
        }
      }

      // 4. Fallback to any non-badge span/div text
      if (typeof chip.querySelectorAll === 'function') {
        var textNodes = chip.querySelectorAll('span, div');
        for (var i = 0; i < textNodes.length; i++) {
          var node = textNodes[i];
          if (isYearlyUiNode(node)) continue;
          var t = getCleanElementText(node);
          var cleanNode = cleanTitle(t);
          if (isValidTitleCandidate(cleanNode, isTimeOnly, isDateOnly)) {
            return cleanNode;
          }
        }
      }

      // 5. Final fallback to direct chip text
      var directText = getCleanElementText(chip);
      if (directText) {
        var cleanDirect = cleanTitle(directText);
        if (
          cleanDirect &&
          !(typeof isTimeOnly === 'function' && isTimeOnly(cleanDirect)) &&
          !(typeof isDateOnly === 'function' && isDateOnly(cleanDirect))
        ) {
          return cleanDirect;
        }
      }

      return '';
    }

    function findBadgeAnchor(chip, helpers) {
      if (!chip) return null;
      var isTimeOnly =
        helpers && typeof helpers.isTimeOnly === 'function' ? helpers.isTimeOnly : null;

      // 1. Prefer .event-title when present
      if (typeof chip.querySelector === 'function') {
        var explicitTitle = chip.querySelector('.event-title');
        if (explicitTitle && !isYearlyUiNode(explicitTitle)) {
          return explicitTitle;
        }
      }

      // 2. Anchor inside the first non-badge leaf text container inside the chip
      var leaves = getNonBadgeLeafContainers(chip);
      var firstNonEmptyLeaf = null;
      for (var i = 0; i < leaves.length; i++) {
        var leaf = leaves[i];
        var text = getCleanElementText(leaf);
        if (!text) continue;
        if (!firstNonEmptyLeaf) {
          firstNonEmptyLeaf = leaf;
        }
        if (!isTimeOnly || !isTimeOnly(text)) {
          return leaf;
        }
      }
      if (firstNonEmptyLeaf) {
        return firstNonEmptyLeaf;
      }

      // 3. Fallback to chip element itself
      return chip;
    }

    function findCalendarMain(doc) {
      var targetDoc = doc || (typeof document !== 'undefined' ? document : null);
      if (!targetDoc || typeof targetDoc.querySelector !== 'function') return null;
      return targetDoc.querySelector('[role="main"]');
    }

    function resolveObserverTarget(explicitTarget, doc) {
      if (explicitTarget) return explicitTarget;
      var targetDoc = doc || (typeof document !== 'undefined' ? document : null);
      if (!targetDoc) return null;
      return findCalendarMain(targetDoc) || targetDoc.body || null;
    }

    function isNodeConnected(node, doc) {
      if (!node) return false;
      if (typeof node.isConnected === 'boolean') {
        return node.isConnected;
      }
      var targetDoc = doc || (typeof document !== 'undefined' ? document : null);
      if (targetDoc && typeof targetDoc.contains === 'function') {
        return targetDoc.contains(node);
      }
      var current = node;
      while (current) {
        if (current === targetDoc || (targetDoc && current === targetDoc.body)) {
          return true;
        }
        current = current.parentNode;
      }
      return false;
    }

    function decodeBase64Ascii(normalized) {
      if (typeof atob === 'function') {
        return atob(normalized);
      }
      var bufCtor = typeof globalThis !== 'undefined' ? globalThis.Buffer : null;
      if (bufCtor && typeof bufCtor.from === 'function') {
        return bufCtor.from(normalized, 'base64').toString('latin1');
      }
      return null;
    }

    function decodeCalendarDomEventId(rawValue) {
      var raw = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
      var fallback = {
        eventId: raw,
        calendarId: '',
        rawDomEventId: raw,
      };
      if (!raw || raw.length < 4 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(raw)) {
        return fallback;
      }

      var unpadded = raw.replace(/=+$/, '');
      if (unpadded.length % 4 === 1) {
        return fallback;
      }

      var normalized = unpadded.replace(/-/g, '+').replace(/_/g, '/');
      var padLen = (4 - (normalized.length % 4)) % 4;
      if (padLen > 0) {
        normalized += padLen === 1 ? '=' : padLen === 2 ? '==' : '===';
      }

      try {
        var decoded = decodeBase64Ascii(normalized);
        if (!decoded) {
          return fallback;
        }
        var match = decoded.match(/^([\x21-\x7E]+) ([\x21-\x7E]+)$/);
        if (!match) {
          return fallback;
        }
        var decodedEventId = match[1];
        var decodedCalendarId = match[2];
        if (
          decodedCalendarId !== 'primary' &&
          decodedCalendarId.indexOf('@') === -1 &&
          !/^[A-Za-z0-9._#+-]{3,}$/.test(decodedCalendarId)
        ) {
          return fallback;
        }
        return {
          eventId: decodedEventId,
          calendarId: decodedCalendarId,
          rawDomEventId: raw,
        };
      } catch (_) {
        return fallback;
      }
    }

    return {
      EVENT_CHIP_SELECTORS: EVENT_CHIP_SELECTORS,
      EVENT_CHIP_SELECTOR: EVENT_CHIP_SELECTOR,
      isYearlyDataAttribute: isYearlyDataAttribute,
      isYearlyUiNode: isYearlyUiNode,
      isSelfMutationRecord: isSelfMutationRecord,
      isEventChip: isEventChip,
      findEventChips: findEventChips,
      extractTitleFromChip: extractTitleFromChip,
      findBadgeAnchor: findBadgeAnchor,
      findCalendarMain: findCalendarMain,
      resolveObserverTarget: resolveObserverTarget,
      isNodeConnected: isNodeConnected,
      decodeCalendarDomEventId: decodeCalendarDomEventId,
    };
  }
);
