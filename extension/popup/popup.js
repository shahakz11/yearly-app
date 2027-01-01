/**
 * Yearly Popup Controller
 *
 * Manages the toolbar popup UI: fetches upcoming celebrations,
 * renders curated FloristOne flower and gift links, and configures reminder settings.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory(root);
  } else if (typeof define === 'function' && define.amd) {
    define([], function () {
      return factory(root);
    });
  } else {
    var popupModule = factory(root);
    root.AutoGifterPopup = popupModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterPopup = popupModule;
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
  function (root) {
    'use strict';

    function normalizeHttpsUrl(url) {
      if (!url) return '';
      return String(url)
        .trim()
        .replace(/^http:\/\//i, 'https://');
    }

    function createIconText(icon, text) {
      var fragment =
        typeof document.createDocumentFragment === 'function'
          ? document.createDocumentFragment()
          : document.createElement('span');
      if (icon) {
        var iconSpan = document.createElement('span');
        iconSpan.setAttribute('aria-hidden', 'true');
        iconSpan.textContent = icon;
        fragment.appendChild(iconSpan);
      }
      var textSpan = document.createElement('span');
      textSpan.textContent = icon ? ' ' + text : text;
      fragment.appendChild(textSpan);
      return fragment;
    }

    function setIconText(el, icon, text) {
      if (!el) return;
      el.innerHTML = '';
      el.appendChild(createIconText(icon, text));
    }

    function splitLeadingIcon(str, icons) {
      var text = String(str || '');
      for (var i = 0; i < icons.length; i++) {
        var prefix = icons[i] + ' ';
        if (text.indexOf(prefix) === 0) {
          return { icon: icons[i], text: text.slice(prefix.length) };
        }
      }
      return null;
    }

    function setLiveRegionRole(el, isError) {
      if (!el) return;
      if (isError) {
        el.setAttribute('role', 'alert');
        el.setAttribute('aria-live', 'assertive');
      } else {
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
      }
    }

    function getCoreEngine() {
      if (root && root.AutoGifterCore) return root.AutoGifterCore;
      try {
        return require('../core/CoreEngine.js');
      } catch (_e) {
        try {
          return require('../../shared/CoreEngine.js');
        } catch (_err) {
          throw new Error('AutoGifterCore not available');
        }
      }
    }

    function getPartnerConfig() {
      if (typeof AutoGifterPartnerConfig !== 'undefined' && AutoGifterPartnerConfig) {
        return AutoGifterPartnerConfig;
      }
      if (root && root.AutoGifterPartnerConfig) return root.AutoGifterPartnerConfig;
      if (typeof window !== 'undefined' && window.AutoGifterPartnerConfig) {
        return window.AutoGifterPartnerConfig;
      }
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterPartnerConfig) {
        return globalThis.AutoGifterPartnerConfig;
      }
      return null;
    }

    function waitForPartnerConfigReady() {
      var partnerConfig = getPartnerConfig();
      if (partnerConfig && partnerConfig.ready && typeof partnerConfig.ready.then === 'function') {
        return Promise.resolve(partnerConfig.ready).catch(function () {});
      }
      return null;
    }

    function getStorage() {
      if (typeof AutoGifterStorage !== 'undefined') return AutoGifterStorage;
      if (typeof window !== 'undefined' && window.AutoGifterStorage)
        return window.AutoGifterStorage;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterStorage)
        return globalThis.AutoGifterStorage;
      try {
        return require('../storage.js');
      } catch (_e) {
        throw new Error('AutoGifterStorage not available');
      }
    }

    function getA11yHelpers() {
      if (typeof AutoGifterA11yHelpers !== 'undefined') return AutoGifterA11yHelpers;
      if (root && root.AutoGifterA11yHelpers) return root.AutoGifterA11yHelpers;
      if (typeof window !== 'undefined' && window.AutoGifterA11yHelpers)
        return window.AutoGifterA11yHelpers;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterA11yHelpers)
        return globalThis.AutoGifterA11yHelpers;
      try {
        return require('../shared/a11yHelpers.js');
      } catch (_e) {
        return null;
      }
    }

    function formatLabelInName(visibleLabel, contextSuffix) {
      var a11y = getA11yHelpers();
      if (a11y && typeof a11y.buildLabelInName === 'function') {
        return a11y.buildLabelInName(visibleLabel, contextSuffix);
      }
      var cleanLabel = String(visibleLabel || '').trim();
      var cleanSuffix = String(contextSuffix || '').trim();
      if (!cleanLabel) return cleanSuffix;
      if (!cleanSuffix) return cleanLabel;
      return cleanLabel.replace(/:+$/, '').trim() + ': ' + cleanSuffix;
    }

    function escapeCssAttrValue(val) {
      return String(val || '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
    }

    function restorePopupFocus(candidates, fallback, rootNode) {
      var a11y = getA11yHelpers();
      var queryRoot = rootNode || (typeof document !== 'undefined' ? document : null);
      if (a11y && typeof a11y.restoreFocusAfterRender === 'function') {
        return a11y.restoreFocusAfterRender({
          rootNode: queryRoot,
          candidates: candidates,
          fallback: fallback,
        });
      }
      var list = Array.isArray(candidates) ? candidates : [candidates];
      for (var i = 0; i < list.length; i++) {
        var el =
          typeof list[i] === 'string' && queryRoot && typeof queryRoot.querySelector === 'function'
            ? queryRoot.querySelector(list[i])
            : list[i];
        if (el && typeof el.focus === 'function') {
          el.focus();
          return el;
        }
      }
      if (fallback) {
        var fb =
          typeof fallback === 'string' && queryRoot && typeof queryRoot.querySelector === 'function'
            ? queryRoot.querySelector(fallback)
            : fallback;
        if (fb && typeof fb.focus === 'function') {
          fb.focus();
          return fb;
        }
      }
      return null;
    }

    var pendingGiftTrackerFocus = null;

    function getAriaCompositeController() {
      if (typeof AutoGifterAriaCompositeController !== 'undefined')
        return AutoGifterAriaCompositeController;
      if (root && root.AutoGifterAriaCompositeController)
        return root.AutoGifterAriaCompositeController;
      if (typeof window !== 'undefined' && window.AutoGifterAriaCompositeController)
        return window.AutoGifterAriaCompositeController;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterAriaCompositeController)
        return globalThis.AutoGifterAriaCompositeController;
      try {
        return require('../shared/ariaCompositeController.js');
      } catch (_e) {
        return null;
      }
    }

    function getGreetingShareProfileUI() {
      if (typeof AutoGifterGreetingShareProfileUI !== 'undefined')
        return AutoGifterGreetingShareProfileUI;
      if (root && root.AutoGifterGreetingShareProfileUI)
        return root.AutoGifterGreetingShareProfileUI;
      if (typeof window !== 'undefined' && window.AutoGifterGreetingShareProfileUI)
        return window.AutoGifterGreetingShareProfileUI;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterGreetingShareProfileUI)
        return globalThis.AutoGifterGreetingShareProfileUI;
      try {
        return require('../shared/greetingShareProfileUI.js');
      } catch (_e) {
        return null;
      }
    }

    function getFloralControlsUI() {
      if (typeof AutoGifterFloralControlsUI !== 'undefined') return AutoGifterFloralControlsUI;
      if (root && root.AutoGifterFloralControlsUI) return root.AutoGifterFloralControlsUI;
      if (typeof window !== 'undefined' && window.AutoGifterFloralControlsUI)
        return window.AutoGifterFloralControlsUI;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterFloralControlsUI)
        return globalThis.AutoGifterFloralControlsUI;
      try {
        return require('../shared/floralControlsUI.js');
      } catch (_e) {
        return null;
      }
    }

    var popupFilterAnnouncer = null;

    function getPopupFilterAnnouncer() {
      if (popupFilterAnnouncer) return popupFilterAnnouncer;
      var a11y = getA11yHelpers();
      if (!a11y || typeof a11y.createDebouncedAnnouncer !== 'function') return null;
      popupFilterAnnouncer = a11y.createDebouncedAnnouncer({
        id: 'autogifter-a11y-live-region',
        className: 'sr-only',
        debounceMs: 300,
      });
      return popupFilterAnnouncer;
    }

    function announcePopupStatus(message) {
      var a11y = getA11yHelpers();
      if (!a11y || typeof a11y.announcePolite !== 'function') return false;
      return a11y.announcePolite(message, {
        id: 'autogifter-a11y-live-region',
        className: 'sr-only',
      });
    }

    function buildFilterStatusAnnouncement(filteredCount, emptyConfig) {
      if (filteredCount === 0) {
        if (emptyConfig && emptyConfig.title) {
          return emptyConfig.hint ? emptyConfig.title + '. ' + emptyConfig.hint : emptyConfig.title;
        }
        return 'No matching celebrations';
      }
      if (filteredCount === 1) {
        return 'Showing 1 matching celebration';
      }
      return 'Showing ' + filteredCount + ' matching celebrations';
    }

    function dispatchFilterAnnouncement(announcementMode, message) {
      if (!announcementMode || !message) return;
      var announcer = getPopupFilterAnnouncer();
      if (!announcer) return;
      if (announcementMode === 'debounced') {
        announcer.announce(message);
      } else if (announcementMode === 'immediate') {
        announcer.announceNow(message);
      }
    }

    function getTelemetry() {
      if (typeof AutoGifterTelemetry !== 'undefined') return AutoGifterTelemetry;
      if (typeof window !== 'undefined' && window.AutoGifterTelemetry)
        return window.AutoGifterTelemetry;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterTelemetry)
        return globalThis.AutoGifterTelemetry;
      try {
        return require('../core/telemetry.js');
      } catch (_e) {
        return null;
      }
    }

    function capturePopupError(action, errOrMessage, meta) {
      var telemetry = getTelemetry();
      if (!telemetry || typeof telemetry.captureError !== 'function') return;
      try {
        var err =
          errOrMessage instanceof Error
            ? errOrMessage
            : new Error(String(errOrMessage || 'Popup action failed'));
        var details = Object.assign({ action: action }, meta || {});
        telemetry.captureError('Popup', err, details, 'extension_popup');
      } catch (_) {}
    }

    async function runPopupWorkflow(action, fn, options) {
      var opts = options || {};
      var resolveMeta = function (resultOrErr) {
        if (typeof opts.meta === 'function') {
          try {
            return opts.meta(resultOrErr) || {};
          } catch (_) {
            return {};
          }
        }
        return opts.meta && typeof opts.meta === 'object' ? opts.meta : {};
      };
      try {
        var result = await fn();
        var failed =
          typeof opts.isFailure === 'function'
            ? Boolean(opts.isFailure(result))
            : Boolean(result && typeof result === 'object' && result.ok === false);
        if (failed) {
          var errMsg =
            typeof opts.getErrorMessage === 'function'
              ? opts.getErrorMessage(result)
              : (result && result.error) || action + ' failed';
          capturePopupError(action, errMsg, resolveMeta(result));
          if (typeof opts.onFailure === 'function') {
            opts.onFailure(result, errMsg);
          }
        }
        return result;
      } catch (err) {
        capturePopupError(action, err, resolveMeta(err));
        var caughtMsg = (err && err.message) || String(err || action + ' failed');
        if (typeof opts.onError === 'function') {
          var handled = opts.onError(err, caughtMsg);
          if (handled !== undefined) return handled;
        }
        if ('fallbackValue' in opts) {
          return opts.fallbackValue;
        }
        return { ok: false, error: caughtMsg };
      }
    }

    function getConfiguredAffiliateId(core) {
      if (
        currentSettings &&
        currentSettings.floristAffiliateId &&
        String(currentSettings.floristAffiliateId).trim()
      ) {
        return String(currentSettings.floristAffiliateId).trim();
      }
      return (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209';
    }

    var currentSettings = null;
    var activeRegion = null;
    var activeBudgetFilter = 'all';
    var lastAutoBudgetCardKey = null;
    var activeSortOrder = 'recommended';
    var expandedCelebrationId = null;
    var expandedCardSubTab = 'greeting';
    var isFilterDrawerOpen = false;
    var activeInlineEditController = null;
    var selectedSyncWindowDays = 365;
    var selectedCalendarIdSet = null;
    var loadedGiftHistory = [];
    var giftTrackerSearchQuery = '';
    var isActionPopupMode = false;
    var isFullTabMode = false;
    var activeFullTabView = null;

    function parsePopupViewParam(searchStr) {
      var raw =
        typeof searchStr === 'string'
          ? searchStr
          : typeof window !== 'undefined' &&
              window.location &&
              typeof window.location.search === 'string'
            ? window.location.search
            : '';
      if (!raw) return null;
      var view = '';
      if (typeof URLSearchParams === 'function') {
        try {
          view = String(new URLSearchParams(raw).get('view') || '')
            .trim()
            .toLowerCase();
        } catch (_) {
          view = '';
        }
      } else {
        var match = raw.match(/[?&]view=([^&]+)/i);
        view = match ? decodeURIComponent(match[1]).trim().toLowerCase() : '';
      }
      if (view === 'restore-backup' || view === 'import-csv') {
        return view;
      }
      return null;
    }

    function isFullTabModeQuery(searchStr) {
      var raw =
        typeof searchStr === 'string'
          ? searchStr
          : typeof window !== 'undefined' &&
              window.location &&
              typeof window.location.search === 'string'
            ? window.location.search
            : '';
      if (parsePopupViewParam(raw)) return true;
      return /[?&]mode=tab(?:&|$)/i.test(raw);
    }

    function applyPopupViewModeUI() {
      if (typeof document === 'undefined') return;
      if (document.body && document.body.classList) {
        if (isFullTabMode) {
          document.body.classList.add('full-tab-mode');
        } else {
          document.body.classList.remove('full-tab-mode');
        }
      }
      var noticeBar = document.getElementById('fullTabNoticeBar');
      if (noticeBar && noticeBar.classList) {
        if (isFullTabMode) {
          noticeBar.classList.remove('hidden');
        } else {
          noticeBar.classList.add('hidden');
        }
      }
      var restoreHint = document.getElementById('restoreBackupTabHint');
      if (restoreHint && restoreHint.classList) {
        if (isActionPopupMode) {
          restoreHint.classList.remove('hidden');
        } else {
          restoreHint.classList.add('hidden');
        }
      }
      var importHint = document.getElementById('importTabHandoffHint');
      if (importHint && importHint.classList) {
        if (isActionPopupMode) {
          importHint.classList.remove('hidden');
        } else {
          importHint.classList.add('hidden');
        }
      }
      var dropZoneSub = document.getElementById('importDropZoneSub');
      if (dropZoneSub) {
        dropZoneSub.textContent = isActionPopupMode
          ? 'Opens in a new tab to browse or drop files'
          : 'or click to browse from your computer';
      }
    }

    function detectPopupViewMode() {
      var search =
        typeof window !== 'undefined' &&
        window.location &&
        typeof window.location.search === 'string'
          ? window.location.search
          : '';
      activeFullTabView = parsePopupViewParam(search);
      isFullTabMode = isFullTabModeQuery(search);

      if (isFullTabMode) {
        isActionPopupMode = false;
        applyPopupViewModeUI();
        return Promise.resolve({
          isActionPopup: false,
          isFullTab: true,
          view: activeFullTabView,
        });
      }

      // Synchronous Chrome extension popup check when available
      if (
        typeof chrome !== 'undefined' &&
        chrome.extension &&
        typeof chrome.extension.getViews === 'function' &&
        typeof window !== 'undefined'
      ) {
        try {
          var popupViews = chrome.extension.getViews({ type: 'popup' });
          if (Array.isArray(popupViews) && popupViews.indexOf(window) !== -1) {
            isActionPopupMode = true;
            applyPopupViewModeUI();
          }
        } catch (err) {
          capturePopupError('detectPopupViewMode', err, { step: 'extension.getViews' });
        }
      }

      if (
        typeof chrome !== 'undefined' &&
        chrome.tabs &&
        typeof chrome.tabs.getCurrent === 'function'
      ) {
        return new Promise(function (resolve) {
          var settled = false;
          function finish(tab) {
            if (settled) return;
            settled = true;
            var inBrowserTab = Boolean(tab && typeof tab.id === 'number');
            isActionPopupMode = !inBrowserTab;
            applyPopupViewModeUI();
            resolve({
              isActionPopup: isActionPopupMode,
              isFullTab: isFullTabMode,
              view: activeFullTabView,
            });
          }
          try {
            var maybePromise = chrome.tabs.getCurrent(function (tab) {
              if (chrome.runtime && chrome.runtime.lastError) {
                capturePopupError(
                  'detectPopupViewMode',
                  chrome.runtime.lastError.message || 'tabs.getCurrent failed',
                  { step: 'tabs.getCurrent' }
                );
              }
              finish(tab);
            });
            if (maybePromise && typeof maybePromise.then === 'function') {
              maybePromise.then(finish, function (err) {
                capturePopupError('detectPopupViewMode', err, { step: 'tabs.getCurrent' });
                finish(null);
              });
            }
          } catch (err) {
            capturePopupError('detectPopupViewMode', err, { step: 'tabs.getCurrent' });
            finish(null);
          }
        });
      }

      isActionPopupMode = false;
      applyPopupViewModeUI();
      return Promise.resolve({
        isActionPopup: false,
        isFullTab: isFullTabMode,
        view: activeFullTabView,
      });
    }

    function isActionPopupContext() {
      return isActionPopupMode;
    }

    function isFullTabUploadMode() {
      return isFullTabMode;
    }

    function getExtensionPopupUrl(relativePath) {
      if (
        typeof chrome !== 'undefined' &&
        chrome.runtime &&
        typeof chrome.runtime.getURL === 'function'
      ) {
        return chrome.runtime.getURL(relativePath);
      }
      return relativePath;
    }

    function openUploadTab(viewName) {
      var normalizedView = viewName === 'restore-backup' ? 'restore-backup' : 'import-csv';
      var popupBaseUrl = getExtensionPopupUrl('popup/popup.html');
      var targetUrl = getExtensionPopupUrl(
        'popup/popup.html?view=' + encodeURIComponent(normalizedView)
      );

      if (typeof chrome === 'undefined' || !chrome.tabs) {
        return Promise.resolve({ ok: false, url: targetUrl });
      }

      function createNewUploadTab() {
        return new Promise(function (resolve) {
          if (typeof chrome.tabs.create !== 'function') {
            capturePopupError('openUploadTab', 'chrome.tabs.create unavailable', {
              step: 'tabs.create',
              view: normalizedView,
            });
            resolve({ ok: false, url: targetUrl });
            return;
          }
          var settled = false;
          function done(tab) {
            if (settled) return;
            settled = true;
            resolve({
              ok: true,
              reused: false,
              url: targetUrl,
              tabId: tab && typeof tab.id === 'number' ? tab.id : undefined,
            });
          }
          try {
            var res = chrome.tabs.create({ url: targetUrl, active: true }, function (tab) {
              if (chrome.runtime && chrome.runtime.lastError) {
                capturePopupError(
                  'openUploadTab',
                  chrome.runtime.lastError.message || 'tabs.create failed',
                  { step: 'tabs.create', view: normalizedView }
                );
              }
              done(tab);
            });
            if (res && typeof res.then === 'function') {
              res.then(done, function (err) {
                capturePopupError('openUploadTab', err, {
                  step: 'tabs.create',
                  view: normalizedView,
                });
                done(null);
              });
            }
          } catch (err) {
            capturePopupError('openUploadTab', err, {
              step: 'tabs.create',
              view: normalizedView,
            });
            done(null);
          }
        });
      }

      function focusExistingUploadTab(existingTab) {
        return new Promise(function (resolve) {
          var updateProps = { active: true };
          if (existingTab.url !== targetUrl) {
            updateProps.url = targetUrl;
          }
          var settled = false;
          function done() {
            if (settled) return;
            settled = true;
            if (
              existingTab.windowId != null &&
              chrome.windows &&
              typeof chrome.windows.update === 'function'
            ) {
              try {
                var winRes = chrome.windows.update(existingTab.windowId, { focused: true });
                if (winRes && typeof winRes.then === 'function') {
                  winRes.catch(function (err) {
                    capturePopupError('openUploadTab', err, {
                      step: 'windows.update',
                      view: normalizedView,
                    });
                  });
                }
              } catch (err) {
                capturePopupError('openUploadTab', err, {
                  step: 'windows.update',
                  view: normalizedView,
                });
              }
            }
            resolve({
              ok: true,
              reused: true,
              url: targetUrl,
              tabId: existingTab.id,
            });
          }
          if (typeof chrome.tabs.update !== 'function') {
            done();
            return;
          }
          try {
            var res = chrome.tabs.update(existingTab.id, updateProps, function () {
              if (chrome.runtime && chrome.runtime.lastError) {
                capturePopupError(
                  'openUploadTab',
                  chrome.runtime.lastError.message || 'tabs.update failed',
                  { step: 'tabs.update', view: normalizedView }
                );
              }
              done();
            });
            if (res && typeof res.then === 'function') {
              res.then(done, function (err) {
                capturePopupError('openUploadTab', err, {
                  step: 'tabs.update',
                  view: normalizedView,
                });
                done();
              });
            }
          } catch (err) {
            capturePopupError('openUploadTab', err, {
              step: 'tabs.update',
              view: normalizedView,
            });
            done();
          }
        });
      }

      if (typeof chrome.tabs.query !== 'function') {
        return createNewUploadTab();
      }

      return new Promise(function (resolve) {
        var settled = false;
        function handleTabs(tabs) {
          if (settled) return;
          settled = true;
          var list = Array.isArray(tabs) ? tabs : [];
          var existingUploadTab = null;
          for (var i = 0; i < list.length; i++) {
            var candidate = list[i];
            if (
              candidate &&
              typeof candidate.id === 'number' &&
              typeof candidate.url === 'string' &&
              candidate.url.indexOf(popupBaseUrl) === 0 &&
              /[?&]view=(restore-backup|import-csv)(?:&|$)/i.test(candidate.url)
            ) {
              existingUploadTab = candidate;
              break;
            }
          }
          if (existingUploadTab) {
            focusExistingUploadTab(existingUploadTab).then(resolve);
          } else {
            createNewUploadTab().then(resolve);
          }
        }
        try {
          var res = chrome.tabs.query({ url: popupBaseUrl + '*' }, function (tabs) {
            if (chrome.runtime && chrome.runtime.lastError) {
              capturePopupError(
                'openUploadTab',
                chrome.runtime.lastError.message || 'tabs.query failed',
                { step: 'tabs.query', view: normalizedView }
              );
            }
            handleTabs(tabs);
          });
          if (res && typeof res.then === 'function') {
            res.then(handleTabs, function (err) {
              capturePopupError('openUploadTab', err, {
                step: 'tabs.query',
                view: normalizedView,
              });
              handleTabs([]);
            });
          }
        } catch (err) {
          capturePopupError('openUploadTab', err, {
            step: 'tabs.query',
            view: normalizedView,
          });
          handleTabs([]);
        }
      });
    }

    function applyInitialViewRoute(viewName) {
      var targetView = viewName || activeFullTabView;
      if (targetView === 'restore-backup') {
        setDrawerOpen(true, { restoreFocus: false });
        var dataBackupSection = document.getElementById('dataBackupSection');
        if (dataBackupSection && typeof dataBackupSection.scrollIntoView === 'function') {
          try {
            dataBackupSection.scrollIntoView({ behavior: 'auto', block: 'center' });
          } catch (_) {}
        }
        var restoreBtn = document.getElementById('restoreBackupBtn');
        if (restoreBtn && typeof restoreBtn.focus === 'function') {
          restoreBtn.focus();
        }
        announcePopupStatus('Opened Data and Backup in full-tab upload mode.');
        return 'restore-backup';
      }
      if (targetView === 'import-csv') {
        setDrawerOpen(false, { restoreFocus: false });
        setActiveCreatorTab('import');
        var emptyStateEl = document.getElementById('emptyState');
        var creatorCardEl = document.getElementById('celebrationCreatorCard');
        var isCardAlreadyVisible =
          emptyStateEl &&
          !emptyStateEl.classList.contains('hidden') &&
          creatorCardEl &&
          !creatorCardEl.classList.contains('hidden');
        if (!isCardAlreadyVisible) {
          setQuickAddPanelOpen(true);
        }
        announcePopupStatus('Opened Import CSV and ICS in full-tab upload mode.');
        return 'import-csv';
      }
      return null;
    }
    var giftTrackerStatusFilter = 'all';
    var giftTrackerEditingNoteKey = null;
    var giftTrackerEditingTrackingKey = null;
    var giftTrackerFeedback = null;
    var SENT_HISTORY_PAGE_SIZE = 10;
    var sentHistoryVisibleLimit = SENT_HISTORY_PAGE_SIZE;
    var sentHistorySearchDebounceTimer = null;
    var sentHistoryCacheRef = null;
    var sentHistoryCache = null;
    var lastSentHistoryRenderSignature = null;
    var lastSentHistoryCardsEl = null;
    var lastSentHistoryListEl = null;
    var lastSentHistoryInputRef = null;
    var SENT_HISTORY_FILTER_DEFS = [
      { id: 'all', label: 'All' },
      { id: 'ordered', label: 'Ordered' },
      { id: 'shipped', label: 'Shipped' },
      { id: 'delivered', label: 'Delivered' },
      { id: 'thanked', label: 'Thanked' },
    ];
    var loadedRecipientProfiles = {};
    var renderedProfileControllers = [];
    var activeDeliveryCountdownTimers = [];

    function clearDeliveryCountdownTimers() {
      for (var i = 0; i < activeDeliveryCountdownTimers.length; i++) {
        clearInterval(activeDeliveryCountdownTimers[i]);
      }
      activeDeliveryCountdownTimers = [];
    }

    function registerDeliveryCountdownTimer(timerId) {
      if (timerId !== null && timerId !== undefined) {
        if (typeof timerId.unref === 'function') {
          timerId.unref();
        }
        activeDeliveryCountdownTimers.push(timerId);
      }
      return timerId;
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', function () {
        clearDeliveryCountdownTimers();
        clearSentHistorySearchDebounceTimer();
      });
      window.addEventListener('unload', function () {
        clearDeliveryCountdownTimers();
        clearSentHistorySearchDebounceTimer();
      });
    }
    var NOTES_SAVE_DEBOUNCE_MS = 400;
    var SEARCH_DEBOUNCE_MS = 120;
    var searchDebounceTimer = null;
    var celebrationSentCache = typeof WeakMap === 'function' ? new WeakMap() : null;
    var celebrationHaystackCache = typeof WeakMap === 'function' ? new WeakMap() : null;
    var dismissedHaystackCache = typeof WeakMap === 'function' ? new WeakMap() : null;
    var cachedCelebrationsRef = null;
    var cachedGiftHistoryRef = loadedGiftHistory;
    var cachedIgnoredEventsRef = null;
    var recipientProfilesVersion = 0;
    var cachedRecipientProfilesRef = loadedRecipientProfiles;
    var cachedRecipientProfilesVersion = -1;

    function clearSearchDebounceTimer() {
      if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
    }

    function clearSentHistorySearchDebounceTimer() {
      if (sentHistorySearchDebounceTimer) {
        clearTimeout(sentHistorySearchDebounceTimer);
        sentHistorySearchDebounceTimer = null;
      }
    }

    function invalidateCelebrationLookupCache() {
      celebrationSentCache = typeof WeakMap === 'function' ? new WeakMap() : null;
      celebrationHaystackCache = typeof WeakMap === 'function' ? new WeakMap() : null;
      dismissedHaystackCache = typeof WeakMap === 'function' ? new WeakMap() : null;
      cachedCelebrationsRef = loadedCelebrations;
      cachedGiftHistoryRef = loadedGiftHistory;
      cachedIgnoredEventsRef = ignoredEventsList;
      cachedRecipientProfilesRef = loadedRecipientProfiles;
      cachedRecipientProfilesVersion = recipientProfilesVersion;
    }

    function ensureCelebrationCacheFresh() {
      if (
        cachedCelebrationsRef !== loadedCelebrations ||
        cachedGiftHistoryRef !== loadedGiftHistory ||
        cachedIgnoredEventsRef !== ignoredEventsList ||
        cachedRecipientProfilesRef !== loadedRecipientProfiles ||
        cachedRecipientProfilesVersion !== recipientProfilesVersion
      ) {
        invalidateCelebrationLookupCache();
      }
    }

    function normalizeFilterTagValue(rawTag) {
      return String(rawTag || '')
        .trim()
        .replace(/^#+/, '')
        .toLowerCase();
    }

    function getCelebrationRecipientProfile(item) {
      if (!item || typeof item !== 'object') return null;
      var candidateName = item.recipientName || item.title || '';
      if (!candidateName) return null;
      return getLoadedRecipientProfile(candidateName);
    }

    function getCelebrationSearchHaystack(item) {
      if (!item || typeof item !== 'object') return '';
      ensureCelebrationCacheFresh();
      if (celebrationHaystackCache && celebrationHaystackCache.has(item)) {
        return celebrationHaystackCache.get(item);
      }
      var profile = getCelebrationRecipientProfile(item);
      var profileRelationship =
        profile && typeof profile.relationship === 'string' ? profile.relationship : '';
      var profileNotes = profile && typeof profile.notes === 'string' ? profile.notes : '';
      var profileTagsText = '';
      if (profile && Array.isArray(profile.tags) && profile.tags.length > 0) {
        var tagParts = [];
        for (var ti = 0; ti < profile.tags.length; ti++) {
          var normalizedTag = normalizeFilterTagValue(profile.tags[ti]);
          if (normalizedTag) {
            tagParts.push(normalizedTag);
            tagParts.push('#' + normalizedTag);
          }
        }
        profileTagsText = tagParts.join(' ');
      }
      var haystack = [
        item.recipientName || '',
        item.rawTitle || '',
        item.title || '',
        item.celebrationType || '',
        item.calendarName || '',
        profileRelationship,
        profileTagsText,
        profileNotes,
      ]
        .join(' ')
        .toLowerCase();
      if (celebrationHaystackCache) {
        celebrationHaystackCache.set(item, haystack);
      }
      return haystack;
    }

    function matchesCelebrationSearchQuery(item, rawQuery) {
      var query = String(rawQuery || '')
        .trim()
        .toLowerCase();
      if (!query) return true;
      if (!item || typeof item !== 'object') return false;

      if (query.indexOf('#') === -1) {
        return getCelebrationSearchHaystack(item).indexOf(query) !== -1;
      }

      var rawTokens = query.split(/\s+/);
      var hashTagTokens = [];
      var textTokens = [];
      for (var i = 0; i < rawTokens.length; i++) {
        var tok = rawTokens[i];
        if (!tok) continue;
        if (tok.charAt(0) === '#') {
          var cleanedTag = normalizeFilterTagValue(tok);
          if (cleanedTag) {
            hashTagTokens.push(cleanedTag);
          }
        } else {
          textTokens.push(tok);
        }
      }

      if (hashTagTokens.length > 0) {
        var profile = getCelebrationRecipientProfile(item);
        var savedTags =
          profile && Array.isArray(profile.tags)
            ? profile.tags.map(normalizeFilterTagValue).filter(Boolean)
            : [];
        if (savedTags.length === 0) {
          return false;
        }
        for (var h = 0; h < hashTagTokens.length; h++) {
          var wantedTag = hashTagTokens[h];
          var tagMatched = false;
          for (var s = 0; s < savedTags.length; s++) {
            if (savedTags[s] === wantedTag || savedTags[s].indexOf(wantedTag) !== -1) {
              tagMatched = true;
              break;
            }
          }
          if (!tagMatched) {
            return false;
          }
        }
      }

      if (textTokens.length > 0) {
        var remainingQuery = textTokens.join(' ');
        if (getCelebrationSearchHaystack(item).indexOf(remainingQuery) === -1) {
          return false;
        }
      }

      return true;
    }

    function getDismissedSearchHaystack(entry) {
      if (!entry || typeof entry !== 'object') return '';
      ensureCelebrationCacheFresh();
      if (dismissedHaystackCache && dismissedHaystackCache.has(entry)) {
        return dismissedHaystackCache.get(entry);
      }
      var haystack = [entry.title || '', entry.recipientName || '', entry.id || '']
        .join(' ')
        .toLowerCase();
      if (dismissedHaystackCache) {
        dismissedHaystackCache.set(entry, haystack);
      }
      return haystack;
    }
    var MAX_POPUP_PROFILE_TAGS = 10;
    var MAX_POPUP_NOTE_LENGTH = 300;
    var selectedReminderChannel = 'popup';
    var selectedDigestCadence = 'off';
    var testAlertFeedbackTimer = null;
    var connectedAccountEmail = null;
    var lastSyncTimestamp = null;

    var DEFAULT_FALLBACK_CALENDARS = [
      {
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        isReadOnly: false,
        selected: true,
      },
      {
        id: 'addressbook#contacts@group.v.calendar.google.com',
        summary: 'Contacts Birthdays',
        primary: false,
        accessRole: 'reader',
        isReadOnly: true,
        selected: true,
      },
    ];

    function normalizeWindowDays(days) {
      var num = Number(days);
      if (num === 30 || num === 90 || num === 365) {
        return num;
      }
      if (isFinite(num) && num > 0) {
        return Math.round(num);
      }
      return 365;
    }

    function updateSyncWindowButtons() {
      if (typeof document === 'undefined') return;
      var group = document.getElementById('syncWindowGroup');
      if (!group || typeof group.querySelectorAll !== 'function') return;
      var btns = group.querySelectorAll('.sync-window-btn');
      var matchedBtn = null;
      for (var i = 0; i < btns.length; i++) {
        var btnDays = Number(btns[i].dataset && btns[i].dataset.days);
        if (btnDays === selectedSyncWindowDays) {
          matchedBtn = btns[i];
          break;
        }
      }
      if (
        group._ariaCompositeController &&
        typeof group._ariaCompositeController.sync === 'function'
      ) {
        group._ariaCompositeController.sync(matchedBtn || btns[btns.length - 1]);
        return;
      }
      var fallbackIdx = btns.length > 0 ? btns.length - 1 : -1;
      for (var j = 0; j < btns.length; j++) {
        var isActive = btns[j] === matchedBtn;
        var isTabbable = matchedBtn ? isActive : j === fallbackIdx;
        if (isActive) {
          btns[j].classList.add('active');
          btns[j].setAttribute('aria-checked', 'true');
        } else {
          btns[j].classList.remove('active');
          btns[j].setAttribute('aria-checked', 'false');
        }
        btns[j].setAttribute('tabindex', isTabbable ? '0' : '-1');
        btns[j].tabIndex = isTabbable ? 0 : -1;
      }
    }

    function formatAlertHourLabel(hour) {
      var h = Number(hour);
      if (!isFinite(h) || h < 0 || h > 23) h = 11;
      h = Math.round(h);
      var suffix = h >= 12 ? 'PM' : 'AM';
      var displayHour = h % 12 === 0 ? 12 : h % 12;
      return displayHour + ':00 ' + suffix;
    }

    function getSelectedReminderDays() {
      if (typeof document === 'undefined') return [];
      var r14 = document.getElementById('remind14d');
      var r7 = document.getElementById('remind7d');
      var r3 = document.getElementById('remind3d');
      var r1 = document.getElementById('remind1d');
      var r0 = document.getElementById('remind0d');
      var days = [];
      if (r14 && r14.checked) days.push(14);
      if (r7 && r7.checked) days.push(7);
      if (r3 && r3.checked) days.push(3);
      if (r1 && r1.checked) days.push(1);
      if (r0 && r0.checked) days.push(0);
      return days;
    }

    function updateReminderChannelButtons() {
      if (typeof document === 'undefined') return;
      var group = document.getElementById('reminderChannelGroup');
      if (!group || typeof group.querySelectorAll !== 'function') return;
      var btns = group.querySelectorAll('.reminder-channel-btn');
      var matchedBtn = null;
      for (var i = 0; i < btns.length; i++) {
        var ch = btns[i].dataset && btns[i].dataset.channel;
        if (ch === selectedReminderChannel) {
          matchedBtn = btns[i];
          break;
        }
      }
      if (
        group._ariaCompositeController &&
        typeof group._ariaCompositeController.sync === 'function'
      ) {
        group._ariaCompositeController.sync(matchedBtn || btns[0]);
        return;
      }
      for (var j = 0; j < btns.length; j++) {
        var isActive = btns[j] === matchedBtn;
        var isTabbable = matchedBtn ? isActive : j === 0;
        if (isActive) {
          btns[j].classList.add('active');
          btns[j].setAttribute('aria-checked', 'true');
        } else {
          btns[j].classList.remove('active');
          btns[j].setAttribute('aria-checked', 'false');
        }
        btns[j].setAttribute('tabindex', isTabbable ? '0' : '-1');
        btns[j].tabIndex = isTabbable ? 0 : -1;
      }
    }

    var hasReminderLimitError = false;
    var hasCalendarSelectionError = false;

    function syncSaveSettingsButtonDisabledState() {
      if (typeof document === 'undefined') return;
      var saveBtn = document.getElementById('saveSettingsBtn');
      if (!saveBtn) return;
      var shouldDisable = Boolean(hasReminderLimitError || hasCalendarSelectionError);
      saveBtn.disabled = shouldDisable;
      if (shouldDisable) {
        saveBtn.setAttribute('aria-disabled', 'true');
      } else if (typeof saveBtn.removeAttribute === 'function') {
        saveBtn.removeAttribute('aria-disabled');
      }
    }

    function validateReminderOverrideLimit() {
      if (typeof document === 'undefined') return { valid: true, message: '' };
      var enableToggle = document.getElementById('enableRemindersToggle');
      var isMuted = enableToggle ? !enableToggle.checked : false;
      var days = getSelectedReminderDays();
      var warningEl = document.getElementById('reminderLimitWarning');
      var multiplier = selectedReminderChannel === 'both' ? 2 : 1;
      var totalOverrides = isMuted ? 0 : days.length * multiplier;

      if (!isMuted && selectedReminderChannel === 'both' && days.length > 2) {
        var msg =
          'Google Calendar allows at most 5 reminders per event. With Both (Popup + Email), select at most 2 lead days (currently ' +
          days.length +
          ' selected = ' +
          totalOverrides +
          ' alerts).';
        if (warningEl) {
          warningEl.textContent = msg;
          warningEl.classList.remove('hidden');
        }
        hasReminderLimitError = true;
        syncSaveSettingsButtonDisabledState();
        return { valid: false, message: msg };
      }

      if (warningEl) {
        warningEl.textContent = '';
        warningEl.classList.add('hidden');
      }
      hasReminderLimitError = false;
      syncSaveSettingsButtonDisabledState();
      return { valid: true, message: '' };
    }

    function updateReminderControlsMutedState() {
      if (typeof document === 'undefined') return;
      var enableToggle = document.getElementById('enableRemindersToggle');
      var controlsGroup = document.getElementById('reminderControlsGroup');
      if (controlsGroup) {
        var isMuted = enableToggle ? !enableToggle.checked : false;
        if (isMuted) {
          controlsGroup.classList.add('muted');
        } else {
          controlsGroup.classList.remove('muted');
        }
      }
      updateDesktopAlertsControlsState();
    }

    function checkNotificationsPermission() {
      if (typeof chrome === 'undefined') return Promise.resolve(false);
      if (chrome.permissions && typeof chrome.permissions.contains === 'function') {
        return new Promise(function (resolve) {
          try {
            var settled = false;
            var finish = function (granted) {
              if (settled) return;
              settled = true;
              resolve(Boolean(granted));
            };
            var maybePromise = chrome.permissions.contains(
              { permissions: ['notifications'] },
              function (granted) {
                if (chrome.runtime && chrome.runtime.lastError) {
                  finish(false);
                  return;
                }
                finish(granted);
              }
            );
            if (maybePromise && typeof maybePromise.then === 'function') {
              maybePromise.then(finish, function () {
                finish(false);
              });
            }
          } catch (_) {
            resolve(false);
          }
        });
      }
      return Promise.resolve(
        Boolean(chrome.notifications && typeof chrome.notifications.create === 'function')
      );
    }

    function requestNotificationsPermission() {
      if (typeof chrome === 'undefined') return Promise.resolve(false);
      if (chrome.permissions && typeof chrome.permissions.request === 'function') {
        return new Promise(function (resolve) {
          try {
            var settled = false;
            var finish = function (granted) {
              if (settled) return;
              settled = true;
              resolve(Boolean(granted));
            };
            var maybePromise = chrome.permissions.request(
              { permissions: ['notifications'] },
              function (granted) {
                if (chrome.runtime && chrome.runtime.lastError) {
                  finish(false);
                  return;
                }
                finish(granted);
              }
            );
            if (maybePromise && typeof maybePromise.then === 'function') {
              maybePromise.then(finish, function () {
                finish(false);
              });
            }
          } catch (_) {
            resolve(false);
          }
        });
      }
      return checkNotificationsPermission();
    }

    function showDesktopAlertsNotice(message) {
      if (typeof document === 'undefined') return;
      var noticeEl = document.getElementById('desktopNotificationsNotice');
      if (!noticeEl) return;
      noticeEl.textContent = String(message || '');
      noticeEl.classList.remove('hidden');
    }

    function clearDesktopAlertsNotice() {
      if (typeof document === 'undefined') return;
      var noticeEl = document.getElementById('desktopNotificationsNotice');
      if (!noticeEl) return;
      noticeEl.textContent = '';
      noticeEl.classList.add('hidden');
    }

    function updateDigestCadenceButtons() {
      if (typeof document === 'undefined') return;
      var group = document.getElementById('digestCadenceGroup');
      if (!group || typeof group.querySelectorAll !== 'function') return;
      var btns = group.querySelectorAll('.reminder-channel-btn');
      var matchedBtn = null;
      for (var i = 0; i < btns.length; i++) {
        var cad = btns[i].dataset && btns[i].dataset.cadence;
        if (cad === selectedDigestCadence) {
          matchedBtn = btns[i];
          break;
        }
      }
      if (
        group._ariaCompositeController &&
        typeof group._ariaCompositeController.sync === 'function'
      ) {
        group._ariaCompositeController.sync(matchedBtn || btns[0]);
      } else {
        for (var j = 0; j < btns.length; j++) {
          var isActive = btns[j] === matchedBtn;
          var isTabbable = matchedBtn ? isActive : j === 0;
          if (isActive) {
            btns[j].classList.add('active');
            btns[j].setAttribute('aria-checked', 'true');
          } else {
            btns[j].classList.remove('active');
            btns[j].setAttribute('aria-checked', 'false');
          }
          btns[j].setAttribute('tabindex', isTabbable ? '0' : '-1');
          btns[j].tabIndex = isTabbable ? 0 : -1;
        }
      }
      var digestHourSelect = document.getElementById('digestHourSelect');
      var desktopToggle = document.getElementById('desktopNotificationsToggle');
      var enableToggle = document.getElementById('enableRemindersToggle');
      var isAlertsActive = Boolean(
        desktopToggle && desktopToggle.checked && (!enableToggle || enableToggle.checked)
      );
      if (digestHourSelect) {
        digestHourSelect.disabled = !isAlertsActive || selectedDigestCadence === 'off';
      }
    }

    function updateQuietHoursHint() {
      if (typeof document === 'undefined') return;
      var hintEl = document.getElementById('quietHoursHint');
      var endSelect = document.getElementById('quietHoursEndSelect');
      if (!hintEl) return;
      var endHour = endSelect ? Number(endSelect.value) : 8;
      if (!isFinite(endHour) || endHour < 0 || endHour > 23) endHour = 8;
      hintEl.textContent =
        'Alerts during quiet hours wait until ' + formatAlertHourLabel(Math.round(endHour));
    }

    function updateDesktopAlertsControlsState() {
      if (typeof document === 'undefined') return;
      var enableToggle = document.getElementById('enableRemindersToggle');
      var desktopToggle = document.getElementById('desktopNotificationsToggle');
      var sendTestBtn = document.getElementById('sendTestAlertBtn');
      var subControls = document.getElementById('desktopAlertsSubControls');
      var quietToggle = document.getElementById('quietHoursToggle');
      var quietPickers = document.getElementById('quietHoursPickers');
      var quietStartSelect = document.getElementById('quietHoursStartSelect');
      var quietEndSelect = document.getElementById('quietHoursEndSelect');
      var digestHourSelect = document.getElementById('digestHourSelect');

      var remindersMuted = Boolean(enableToggle && !enableToggle.checked);
      var desktopEnabled = Boolean(desktopToggle && desktopToggle.checked);
      var isActive = desktopEnabled && !remindersMuted;

      if (sendTestBtn) {
        sendTestBtn.disabled = !desktopEnabled;
      }
      if (subControls) {
        if (isActive) {
          subControls.classList.remove('muted');
        } else {
          subControls.classList.add('muted');
        }
      }
      var digestGroup = document.getElementById('digestCadenceGroup');
      if (digestGroup && typeof digestGroup.querySelectorAll === 'function') {
        var cadenceButtons = digestGroup.querySelectorAll('.reminder-channel-btn');
        for (var d = 0; d < cadenceButtons.length; d++) {
          cadenceButtons[d].disabled = !isActive;
        }
      }
      if (digestHourSelect) {
        digestHourSelect.disabled = !isActive || selectedDigestCadence === 'off';
      }
      var quietOn = Boolean(quietToggle && quietToggle.checked);
      if (quietToggle) {
        quietToggle.disabled = !isActive;
      }
      if (quietPickers) {
        if (isActive && quietOn) {
          quietPickers.classList.remove('muted');
        } else {
          quietPickers.classList.add('muted');
        }
      }
      if (quietStartSelect) quietStartSelect.disabled = !isActive || !quietOn;
      if (quietEndSelect) quietEndSelect.disabled = !isActive || !quietOn;
      updateQuietHoursHint();
    }

    function notifyBackgroundSyncDigestAlarm(settingsPayload) {
      if (
        typeof chrome !== 'undefined' &&
        chrome.runtime &&
        typeof chrome.runtime.sendMessage === 'function'
      ) {
        try {
          chrome.runtime.sendMessage(
            { action: 'SYNC_DIGEST_ALARM', settings: settingsPayload || null },
            function () {}
          );
        } catch (_) {}
      }
    }

    async function handleDesktopNotificationsToggleChange() {
      var toggle = document.getElementById('desktopNotificationsToggle');
      if (!toggle) return { ok: false };
      var storage = getStorage();

      if (toggle.checked) {
        var granted = await requestNotificationsPermission();
        if (!granted) {
          toggle.checked = false;
          showDesktopAlertsNotice(
            'Chrome notifications permission was denied. Allow notifications to enable desktop alerts.'
          );
          updateDesktopAlertsControlsState();
          return { ok: false, permissionDenied: true };
        }
        clearDesktopAlertsNotice();
        if (storage && typeof storage.saveSettings === 'function') {
          await storage.saveSettings({ desktopNotificationsEnabled: true });
        }
        currentSettings = Object.assign({}, currentSettings || {}, {
          desktopNotificationsEnabled: true,
        });
        notifyBackgroundSyncDigestAlarm(currentSettings);
        updateDesktopAlertsControlsState();
        return { ok: true, enabled: true };
      }

      clearDesktopAlertsNotice();
      if (storage && typeof storage.saveSettings === 'function') {
        await storage.saveSettings({ desktopNotificationsEnabled: false });
      }
      currentSettings = Object.assign({}, currentSettings || {}, {
        desktopNotificationsEnabled: false,
      });
      notifyBackgroundSyncDigestAlarm(currentSettings);
      updateDesktopAlertsControlsState();
      return { ok: true, enabled: false };
    }

    async function handleSendTestAlertClick() {
      var sendBtn = document.getElementById('sendTestAlertBtn');
      var feedbackEl = document.getElementById('testAlertFeedback');
      var permitted = await checkNotificationsPermission();
      if (!permitted) {
        showDesktopAlertsNotice(
          'Notifications permission is required before sending a test alert.'
        );
        return { ok: false, reason: 'permission_denied' };
      }
      clearDesktopAlertsNotice();
      if (sendBtn) sendBtn.disabled = true;

      var result = await new Promise(function (resolve) {
        if (
          typeof chrome !== 'undefined' &&
          chrome.runtime &&
          typeof chrome.runtime.sendMessage === 'function'
        ) {
          try {
            chrome.runtime.sendMessage({ action: 'SEND_TEST_DESKTOP_ALERT' }, function (resp) {
              if (chrome.runtime && chrome.runtime.lastError) {
                resolve({ ok: false, error: chrome.runtime.lastError.message });
                return;
              }
              resolve(resp || { ok: false });
            });
            return;
          } catch (err) {
            resolve({ ok: false, error: err && err.message ? err.message : String(err) });
            return;
          }
        }
        resolve({ ok: false, error: 'Background service unavailable.' });
      });

      // Fallback directly to chrome.notifications.create if background handler did not respond
      if (
        (!result || !result.ok) &&
        typeof chrome !== 'undefined' &&
        chrome.notifications &&
        typeof chrome.notifications.create === 'function'
      ) {
        result = await new Promise(function (resolve) {
          try {
            chrome.notifications.create(
              'yearly_test_' + Date.now(),
              {
                type: 'basic',
                iconUrl:
                  chrome.runtime && typeof chrome.runtime.getURL === 'function'
                    ? chrome.runtime.getURL('icons/icon128.png')
                    : 'icons/icon128.png',
                title: 'Yearly Desktop Alerts Active',
                message: 'You will receive reminders for due & snoozed celebrations here.',
                priority: 1,
              },
              function (id) {
                if (chrome.runtime && chrome.runtime.lastError) {
                  resolve({ ok: false, error: chrome.runtime.lastError.message });
                  return;
                }
                resolve({ ok: true, notificationId: id });
              }
            );
          } catch (err) {
            resolve({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        });
      }

      updateDesktopAlertsControlsState();
      if (result && result.ok) {
        if (feedbackEl) {
          feedbackEl.textContent = 'Test alert sent!';
          feedbackEl.classList.remove('hidden');
          if (testAlertFeedbackTimer) clearTimeout(testAlertFeedbackTimer);
          testAlertFeedbackTimer = setTimeout(function () {
            testAlertFeedbackTimer = null;
            feedbackEl.classList.add('hidden');
          }, 2600);
          if (testAlertFeedbackTimer && typeof testAlertFeedbackTimer.unref === 'function') {
            testAlertFeedbackTimer.unref();
          }
        }
        return { ok: true };
      }

      showDesktopAlertsNotice(
        (result && result.error) || 'Could not display test desktop notification.'
      );
      return { ok: false, error: (result && result.error) || 'failed' };
    }

    function isCelebrationSent(item) {
      if (!item) return false;
      if (item.giftSent === true) return true;
      return Boolean(resolveItemGiftSentRecord(item));
    }

    function isCelebrationDismissed(item) {
      if (!item) return false;
      if (item.dismissed === true || item.ignored === true) return true;
      if (!Array.isArray(ignoredEventsList) || ignoredEventsList.length === 0) return false;
      var storage = null;
      try {
        storage = getStorage();
      } catch (_) {}
      if (storage && typeof storage.isEventIgnored === 'function') {
        return Boolean(storage.isEventIgnored(item, ignoredEventsList));
      }
      return false;
    }

    var OVERDUE_LOOKBACK_DAYS = 7;
    var snoozedEventsMap = {};
    var openSnoozePopoverKey = null;

    function getEffectiveDaysUntil(item) {
      if (!item) return null;
      if (typeof item.daysUntil === 'number' && isFinite(item.daysUntil)) {
        return item.daysUntil;
      }
      var rawDate = item.date || item.eventDate || '';
      if (!rawDate) return null;
      return computeDynamicDaysUntil(rawDate, item.now);
    }

    function getSnoozeKeyForCelebration(item) {
      if (!item) return '';
      var storage = null;
      try {
        storage = getStorage();
      } catch (_) {}
      if (storage && typeof storage.getSnoozeEventKey === 'function') {
        return storage.getSnoozeEventKey(item);
      }
      var directId = String(item.eventKey || item.id || item.eventId || '').trim();
      if (directId) return directId;
      var normName = normalizeProfileRecipientKey(
        item.recipientName || item.rawTitle || item.title
      );
      var dateStr = String(item.date || item.eventDate || '').trim();
      return normName && dateStr ? normName + '|' + dateStr : normName;
    }

    function getCelebrationSnoozeRecord(item) {
      if (!item || !snoozedEventsMap || typeof snoozedEventsMap !== 'object') return null;
      var key = getSnoozeKeyForCelebration(item);
      if (!key) return null;
      var rec = snoozedEventsMap[key];
      if (!rec || typeof rec.wakeAt !== 'number') return null;
      if (rec.wakeAt <= Date.now()) {
        delete snoozedEventsMap[key];
        return null;
      }
      return rec;
    }

    function isCelebrationSnoozed(item) {
      return Boolean(getCelebrationSnoozeRecord(item));
    }

    function isCelebrationOverdue(item) {
      if (!item) return false;
      if (isCelebrationSent(item) || isCelebrationDismissed(item) || isCelebrationSnoozed(item)) {
        return false;
      }
      var daysUntil = getEffectiveDaysUntil(item);
      return daysUntil !== null && daysUntil < 0 && daysUntil >= -OVERDUE_LOOKBACK_DAYS;
    }

    function getCelebrationOverdueDays(item) {
      if (!item) return 0;
      var daysUntil = getEffectiveDaysUntil(item);
      if (daysUntil !== null && daysUntil < 0) {
        return Math.abs(daysUntil);
      }
      return typeof item.overdueDays === 'number' && item.overdueDays > 0 ? item.overdueDays : 0;
    }

    function formatAlertHourShort(hour) {
      var h = typeof hour === 'number' && isFinite(hour) ? Math.round(hour) : 11;
      if (h < 0 || h > 23) h = 11;
      var suffix = h >= 12 ? 'PM' : 'AM';
      var display = h % 12;
      if (display === 0) display = 12;
      return display + ':00 ' + suffix;
    }

    function formatSnoozeWakeLabel(record) {
      if (!record || typeof record.wakeAt !== 'number') return 'Snoozed';
      var dt = new Date(record.wakeAt);
      if (isNaN(dt.getTime())) return 'Snoozed';
      var now = new Date();
      var timeStr = formatAlertHourShort(dt.getHours());
      if (
        dt.getFullYear() === now.getFullYear() &&
        dt.getMonth() === now.getMonth() &&
        dt.getDate() === now.getDate()
      ) {
        return 'Tonight, ' + timeStr;
      }
      var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      if (
        dt.getFullYear() === tomorrow.getFullYear() &&
        dt.getMonth() === tomorrow.getMonth() &&
        dt.getDate() === tomorrow.getDate()
      ) {
        return 'Tomorrow, ' + timeStr;
      }
      var months = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ];
      return months[dt.getMonth()] + ' ' + dt.getDate() + ', ' + timeStr;
    }

    async function loadSnoozedEvents() {
      try {
        var storage = getStorage();
        if (storage && typeof storage.clearExpiredSnoozes === 'function') {
          var pruned = await storage.clearExpiredSnoozes(Date.now());
          snoozedEventsMap = (pruned && pruned.remaining) || {};
        } else if (storage && typeof storage.getSnoozedEvents === 'function') {
          var map = await storage.getSnoozedEvents();
          snoozedEventsMap = map && typeof map === 'object' ? map : {};
        }
      } catch (_) {
        snoozedEventsMap = {};
      }
      return snoozedEventsMap;
    }

    async function handleSnoozeCelebration(item, preset, customDate) {
      if (!item) return null;
      var storage = null;
      try {
        storage = getStorage();
      } catch (_) {}
      var alertHour =
        currentSettings && typeof currentSettings.alertHour === 'number'
          ? currentSettings.alertHour
          : 11;
      var record = null;
      if (storage && typeof storage.snoozeEvent === 'function') {
        record = await storage.snoozeEvent(item, preset, {
          alertHour: alertHour,
          customDate: customDate,
        });
      } else {
        var key = getSnoozeKeyForCelebration(item);
        if (!key) return null;
        var now = new Date();
        var wakeAt =
          preset === 'tomorrow'
            ? new Date(
                now.getFullYear(),
                now.getMonth(),
                now.getDate() + 1,
                alertHour,
                0,
                0,
                0
              ).getTime()
            : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 19, 0, 0, 0).getTime();
        if (wakeAt <= now.getTime()) wakeAt += 24 * 60 * 60 * 1000;
        record = {
          eventKey: key,
          eventId: item.id || key,
          recipientName: item.recipientName || '',
          date: item.date || item.eventDate || '',
          preset: preset,
          snoozedAt: now.getTime(),
          wakeAt: wakeAt,
        };
      }
      if (!record) return null;
      snoozedEventsMap[record.eventKey] = record;
      openSnoozePopoverKey = null;
      if (expandedCelebrationId && expandedCelebrationId === getCelebrationItemKey(item)) {
        expandedCelebrationId = null;
      }
      syncToolbarBadge(currentSettings);
      renderCelebrationsPage();
      var recipientLabel = item.recipientName || item.rawTitle || 'Event';
      showUndoToast(
        "Snoozed '" + recipientLabel + "' until " + formatSnoozeWakeLabel(record),
        async function () {
          await handleUnsnoozeCelebration(item);
        }
      );
      return record;
    }

    async function handleUnsnoozeCelebration(item) {
      if (!item) return;
      var key = getSnoozeKeyForCelebration(item);
      if (key && snoozedEventsMap[key]) {
        delete snoozedEventsMap[key];
      }
      var storage = null;
      try {
        storage = getStorage();
      } catch (err) {
        capturePopupError('unsnoozeCelebration', err, { step: 'getStorage' });
      }
      if (storage && typeof storage.unsnoozeEvent === 'function') {
        await runPopupWorkflow(
          'unsnoozeCelebration',
          function () {
            return storage.unsnoozeEvent(item);
          },
          { fallbackValue: null }
        );
      }
      syncToolbarBadge(currentSettings);
      renderCelebrationsPage();
    }

    function syncToolbarBadge(settings) {
      if (typeof chrome === 'undefined' || !chrome.action || !chrome.action.setBadgeText) {
        return;
      }
      if (settings && (settings.showBadge === false || settings.remindersMuted === true)) {
        chrome.action.setBadgeText({ text: '' });
        return;
      }
      var list = Array.isArray(loadedCelebrations) ? loadedCelebrations : [];
      var upcomingCount = list.filter(function (e) {
        var daysUntil = getEffectiveDaysUntil(e);
        return (
          e &&
          typeof daysUntil === 'number' &&
          daysUntil >= -OVERDUE_LOOKBACK_DAYS &&
          daysUntil <= 7 &&
          !isCelebrationSent(e) &&
          !isCelebrationDismissed(e) &&
          !isCelebrationSnoozed(e)
        );
      }).length;
      chrome.action.setBadgeText({ text: upcomingCount > 0 ? String(upcomingCount) : '' });
      if (chrome.action.setBadgeBackgroundColor) {
        chrome.action.setBadgeBackgroundColor({ color: '#e11d48' });
      }
    }

    function formatReminderSummarySafe(days) {
      var core = getCoreEngine();
      if (core && typeof core.formatReminderSummary === 'function') {
        return core.formatReminderSummary(days);
      }
      if (!Array.isArray(days) || days.length === 0) return '';
      var formatted = [];
      for (var i = 0; i < days.length; i++) {
        var n = Number(days[i]);
        if (isFinite(n) && n >= 0) formatted.push(Math.round(n) + 'd');
      }
      if (formatted.length === 0) return '';
      if (formatted.length === 1) return formatted[0];
      if (formatted.length === 2) return formatted[0] + ' & ' + formatted[1];
      return formatted.join(', ');
    }

    function updateQuickAddRepeatLabel(overrideDays, overrideMuted) {
      if (typeof document === 'undefined') return;
      var labelEl = document.getElementById('quickAddRepeatLabel');
      if (!labelEl) return;
      var isMuted =
        typeof overrideMuted === 'boolean'
          ? overrideMuted
          : Boolean(currentSettings && currentSettings.remindersMuted === true);
      var days = isMuted
        ? []
        : Array.isArray(overrideDays)
          ? overrideDays
          : currentSettings && Array.isArray(currentSettings.reminders)
            ? currentSettings.reminders
            : [7, 3];
      var summary = formatReminderSummarySafe(days);
      if (!summary) {
        labelEl.textContent = 'Repeat yearly (reminders off)';
        return;
      }
      var noun = days.length === 1 ? 'reminder' : 'reminders';
      labelEl.textContent = 'Repeat yearly with ' + summary + ' ' + noun;
    }

    function updateRemindersSummaryText() {
      if (typeof document === 'undefined') return;
      var enableToggle = document.getElementById('enableRemindersToggle');
      var hasReminderControls = Boolean(
        enableToggle ||
        (typeof document.querySelectorAll === 'function' &&
          document.querySelectorAll('.reminder-checkbox').length > 0)
      );
      var days = hasReminderControls
        ? getSelectedReminderDays()
        : currentSettings && Array.isArray(currentSettings.reminders)
          ? currentSettings.reminders
          : [7, 3];
      var isMuted = hasReminderControls
        ? (enableToggle && !enableToggle.checked) || days.length === 0
        : Boolean(currentSettings && currentSettings.remindersMuted === true) || days.length === 0;
      updateQuickAddRepeatLabel(isMuted ? [] : days, isMuted);
      var summaryEl = document.getElementById('remindersSummaryText');
      if (!summaryEl) return;
      if (isMuted) {
        summaryEl.textContent = 'Celebration Reminders: Off';
        return;
      }
      var labels = days.map(function (d) {
        if (d === 0) return 'Same day';
        return d === 1 ? '1 day' : d + ' days';
      });
      var hourEl = document.getElementById('alertHourSelect');
      var hourVal = hourEl ? Number(hourEl.value) : 11;
      var channelLabel =
        selectedReminderChannel === 'both'
          ? 'Popup + Email'
          : selectedReminderChannel === 'email'
            ? 'Email'
            : 'Popup';
      summaryEl.textContent =
        'Celebration Reminders: ' +
        labels.join(', ') +
        ' · ' +
        formatAlertHourLabel(hourVal) +
        ' (' +
        channelLabel +
        ')';
    }

    function updateCalendarSelectionValidation(checkedCount, totalCount) {
      if (typeof document === 'undefined') return;
      var errorEl = document.getElementById('calendarSelectionError');
      var hasNoneSelected = totalCount > 0 && checkedCount === 0;
      hasCalendarSelectionError = hasNoneSelected;
      syncSaveSettingsButtonDisabledState();
      if (errorEl) {
        if (hasNoneSelected) {
          errorEl.textContent = 'Select at least one calendar to sync.';
          errorEl.classList.remove('hidden');
        } else {
          errorEl.classList.add('hidden');
        }
      }
    }

    function updateSaveSyncButtonLabel() {
      if (typeof document === 'undefined') return;
      var saveBtn = document.getElementById('saveSettingsBtn');
      var calList = document.getElementById('calendarsList');
      if (!saveBtn || !calList || typeof calList.querySelectorAll !== 'function') return;
      var checkboxes = calList.querySelectorAll('.calendar-checkbox');
      if (!checkboxes || checkboxes.length === 0) return;
      var checkedCount = 0;
      for (var i = 0; i < checkboxes.length; i++) {
        if (checkboxes[i].checked) checkedCount += 1;
      }
      setIconText(
        saveBtn,
        '↻',
        'Save & Sync ' + checkedCount + ' Calendar' + (checkedCount === 1 ? '' : 's')
      );
      updateCalendarSelectionValidation(checkedCount, checkboxes.length);
    }

    function isCalendarChecked(cal, selectedIds) {
      if (!cal || !cal.id) return false;
      if (Array.isArray(selectedIds)) {
        var idLower = String(cal.id).toLowerCase();
        for (var i = 0; i < selectedIds.length; i++) {
          var sel = String(selectedIds[i] || '').toLowerCase();
          if (sel === idLower || (cal.primary && sel === 'primary')) {
            return true;
          }
        }
        return false;
      }
      return cal.primary === true || cal.selected !== false;
    }

    function countCelebrationsForCalendar(calId) {
      if (!Array.isArray(loadedCelebrations) || !calId) return 0;
      var target = String(calId).toLowerCase();
      var count = 0;
      for (var i = 0; i < loadedCelebrations.length; i++) {
        var ev = loadedCelebrations[i];
        if (ev && ev.calendarId && String(ev.calendarId).toLowerCase() === target) {
          count += 1;
        }
      }
      return count;
    }

    function renderCalendarsList(calendars, selectedIds) {
      if (typeof document === 'undefined') return;
      var listEl = document.getElementById('calendarsList');
      if (!listEl) return;

      var usingFallback = !(Array.isArray(calendars) && calendars.length > 0);
      var sourceCals = usingFallback ? DEFAULT_FALLBACK_CALENDARS : calendars;
      var fallbackNotice = document.getElementById('calendarsFallbackNotice');
      if (fallbackNotice) {
        if (usingFallback) {
          fallbackNotice.classList.remove('hidden');
        } else {
          fallbackNotice.classList.add('hidden');
        }
      }
      listEl.innerHTML = '';

      sourceCals.forEach(function (cal) {
        var row = document.createElement('label');
        row.className = 'calendar-option-card';

        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'calendar-checkbox';
        cb.dataset.calendarId = cal.id;
        cb.value = cal.id;
        cb.checked = isCalendarChecked(cal, selectedIds);
        cb.addEventListener('change', function () {
          selectedCalendarIdSet = getCheckedCalendarIds();
          updateSaveSyncButtonLabel();
        });

        var body = document.createElement('div');
        body.className = 'calendar-option-body';

        var header = document.createElement('div');
        header.className = 'calendar-option-header';

        var nameSpan = document.createElement('span');
        nameSpan.className = 'calendar-option-name';
        nameSpan.textContent = cal.summary || (cal.primary ? 'Primary Calendar' : cal.id);
        header.appendChild(nameSpan);

        if (cal.isReadOnly) {
          var roBadge = document.createElement('span');
          roBadge.className = 'calendar-readonly-badge';
          roBadge.textContent = 'Read-only';
          header.appendChild(roBadge);
        }

        var subSpan = document.createElement('span');
        subSpan.className = 'calendar-option-sub';
        if (cal.isReadOnly) {
          subSpan.textContent = 'Synced to list • No calendar edits';
        } else if (cal.primary) {
          subSpan.textContent = 'Writable • Enriches descriptions & reminders';
        } else {
          var upcomingCount = countCelebrationsForCalendar(cal.id);
          subSpan.textContent =
            upcomingCount > 0
              ? 'Writable • ' +
                upcomingCount +
                ' upcoming celebration' +
                (upcomingCount === 1 ? '' : 's')
              : 'Writable • Enriches descriptions & reminders';
        }

        body.appendChild(header);
        body.appendChild(subSpan);
        row.appendChild(cb);
        row.appendChild(body);
        listEl.appendChild(row);
      });

      updateSaveSyncButtonLabel();
    }

    function getCheckedCalendarIds() {
      if (typeof document === 'undefined') return null;
      var listEl = document.getElementById('calendarsList');
      if (!listEl || typeof listEl.querySelectorAll !== 'function') return null;
      var checkboxes = listEl.querySelectorAll('.calendar-checkbox');
      if (!checkboxes || checkboxes.length === 0) return null;
      var ids = [];
      for (var i = 0; i < checkboxes.length; i++) {
        if (checkboxes[i].checked && checkboxes[i].value) {
          ids.push(checkboxes[i].value);
        }
      }
      return ids;
    }

    function normalizePopupRegion(region, core) {
      if (typeof region === 'string') {
        var upper = region.trim().toUpperCase();
        if (upper === 'US' || upper === 'CA') return 'US';
        if (upper === 'GLOBAL' || upper === 'INTL' || upper === 'INTERNATIONAL') return 'GLOBAL';
      }
      var detected =
        core && typeof core.detectUserRegion === 'function'
          ? core.detectUserRegion(region)
          : region || 'US';
      if (core && typeof core.isNorthAmericaRegion === 'function') {
        return core.isNorthAmericaRegion(detected) ? 'US' : 'GLOBAL';
      }
      return detected === 'US' || detected === 'CA' ? 'US' : 'GLOBAL';
    }

    function getActiveRegion() {
      if (activeRegion) return activeRegion;
      var core = getCoreEngine();
      if (currentSettings && currentSettings.recipientRegion) {
        activeRegion = normalizePopupRegion(currentSettings.recipientRegion, core);
        return activeRegion;
      }
      try {
        if (typeof localStorage !== 'undefined') {
          var rawSettings = localStorage.getItem('autogifter_settings');
          if (rawSettings) {
            var parsedSettings = JSON.parse(rawSettings);
            if (parsedSettings && parsedSettings.recipientRegion) {
              activeRegion = normalizePopupRegion(parsedSettings.recipientRegion, core);
              return activeRegion;
            }
          }
        }
      } catch (_) {}
      activeRegion =
        core && typeof core.detectUserRegion === 'function' ? core.detectUserRegion() : 'US';
      return activeRegion;
    }

    function setRegion(region, options) {
      var opts = options || {};
      var core = getCoreEngine();
      activeRegion = normalizePopupRegion(region, core);
      if (
        activeBudgetFilter &&
        activeBudgetFilter !== 'all' &&
        core &&
        typeof core.getAvailableBudgetTiers === 'function'
      ) {
        var nextTiers = core.getAvailableBudgetTiers({ region: activeRegion });
        if (nextTiers && !nextTiers[activeBudgetFilter]) {
          activeBudgetFilter = 'all';
        }
      }
      if (currentSettings && typeof currentSettings === 'object') {
        currentSettings.recipientRegion = activeRegion;
      }
      if (opts.persist !== false) {
        try {
          var storage = getStorage();
          if (storage && typeof storage.saveSettings === 'function') {
            Promise.resolve(storage.saveSettings({ recipientRegion: activeRegion })).catch(
              function () {}
            );
          }
        } catch (_) {}
      }
      updateRegionToggleButtons();
      renderCelebrationsPage();
      renderSentGiftsHistory(loadedGiftHistory);
    }

    function getActiveBudgetFilter() {
      return activeBudgetFilter || 'all';
    }

    function setBudgetFilter(budget) {
      activeBudgetFilter = budget || 'all';
      updateBudgetFilterButtons();
      renderCelebrationsPage();
    }

    function getActiveSortOrder() {
      return activeSortOrder || 'recommended';
    }

    function setSortOrder(sort) {
      activeSortOrder = sort || 'recommended';
      if (typeof document !== 'undefined') {
        var sortEl = document.getElementById('popupSortSelect');
        if (sortEl) sortEl.value = activeSortOrder;
      }
      renderCelebrationsPage();
    }

    function updateBudgetFilterButtons() {
      if (typeof document === 'undefined') return;
      var bar = document.getElementById('popupBudgetFilterBar');
      if (!bar) return;
      var chips = bar.querySelectorAll('.popup-budget-chip');
      for (var i = 0; i < chips.length; i++) {
        var isMatch = chips[i].dataset.budget === activeBudgetFilter;
        if (isMatch) {
          chips[i].classList.add('active');
          chips[i].setAttribute('aria-pressed', 'true');
        } else {
          chips[i].classList.remove('active');
          chips[i].setAttribute('aria-pressed', 'false');
        }
      }
    }

    function updateRegionToggleButtons() {
      if (typeof document === 'undefined') return;
      var core = getCoreEngine();
      var isNA =
        core && typeof core.isNorthAmericaRegion === 'function'
          ? core.isNorthAmericaRegion(getActiveRegion())
          : true;
      var usBtn = document.getElementById('regionUSBtn');
      var globalBtn = document.getElementById('regionGlobalBtn');
      if (usBtn && globalBtn) {
        if (isNA) {
          usBtn.classList.add('active');
          usBtn.setAttribute('aria-pressed', 'true');
          globalBtn.classList.remove('active');
          globalBtn.setAttribute('aria-pressed', 'false');
        } else {
          globalBtn.classList.add('active');
          globalBtn.setAttribute('aria-pressed', 'true');
          usBtn.classList.remove('active');
          usBtn.setAttribute('aria-pressed', 'false');
        }
      }
      var browseAllFlowersBtn = document.getElementById('browseAllFlowersBtn');
      if (browseAllFlowersBtn) {
        if (isNA) {
          var restoreBrowseUrl =
            (browseAllFlowersBtn.dataset && browseAllFlowersBtn.dataset.browseUrl) ||
            (core && typeof core.getFloristOneBrowseUrl === 'function'
              ? normalizeHttpsUrl(
                  core.getFloristOneBrowseUrl({
                    surface: 'ext_popup',
                    occasion: 'general',
                    slot: 'browse',
                    affiliateId: getConfiguredAffiliateId(core),
                  })
                )
              : '');
          if (restoreBrowseUrl) {
            browseAllFlowersBtn.href = restoreBrowseUrl;
            browseAllFlowersBtn.setAttribute('href', restoreBrowseUrl);
          }
          browseAllFlowersBtn.classList.remove('hidden');
          browseAllFlowersBtn.hidden = false;
        } else {
          if (
            browseAllFlowersBtn.getAttribute('href') &&
            browseAllFlowersBtn.dataset &&
            !browseAllFlowersBtn.dataset.browseUrl
          ) {
            browseAllFlowersBtn.dataset.browseUrl = browseAllFlowersBtn.getAttribute('href');
          }
          browseAllFlowersBtn.removeAttribute('href');
          browseAllFlowersBtn.classList.add('hidden');
          browseAllFlowersBtn.hidden = true;
        }
      }
      var footerDisclosure = document.querySelector('.footer-disclosure');
      if (footerDisclosure) {
        if (isNA) {
          footerDisclosure.classList.remove('hidden');
          footerDisclosure.hidden = false;
        } else {
          footerDisclosure.classList.add('hidden');
          footerDisclosure.hidden = true;
        }
      }
      updateActiveFilterBadge();
    }

    var SHORT_MONTH_NAMES = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];

    function parseLocalDate(dateStr) {
      if (typeof dateStr !== 'string') return null;
      var storage = null;
      try {
        storage = getStorage();
      } catch (_) {}
      if (storage && typeof storage.parseLocalDateString === 'function') {
        return storage.parseLocalDateString(dateStr);
      }
      var core = null;
      try {
        core = getCoreEngine();
      } catch (_) {}
      if (core && typeof core.parseLocalDateString === 'function') {
        return core.parseLocalDateString(dateStr);
      }
      return null;
    }

    function computeDynamicDaysUntil(dateStr, referenceNow) {
      if (!dateStr) return null;
      var storage = null;
      try {
        storage = getStorage();
      } catch (_) {}
      if (storage && typeof storage.computeDaysUntilLocalDate === 'function') {
        return storage.computeDaysUntilLocalDate(dateStr, referenceNow);
      }
      var core = null;
      try {
        core = getCoreEngine();
      } catch (_) {}
      if (core && typeof core.computeDaysUntilLocalDate === 'function') {
        return core.computeDaysUntilLocalDate(dateStr, referenceNow);
      }
      return null;
    }

    function formatShortLocalDate(dateStr) {
      var parsed = parseLocalDate(String(dateStr || ''));
      if (parsed) {
        return SHORT_MONTH_NAMES[parsed.month - 1] + ' ' + parsed.day;
      }
      var dt = new Date(dateStr);
      if (!isNaN(dt.getTime())) {
        return SHORT_MONTH_NAMES[dt.getMonth()] + ' ' + dt.getDate();
      }
      return String(dateStr || '');
    }

    function formatCelebrationDateLabel(item, referenceNow) {
      var rawDate =
        item && (item.date || item.eventDate) ? String(item.date || item.eventDate) : '';
      if (!rawDate) {
        if (item && (item.dateSource === 'dom_unknown' || item.source === 'dom')) {
          return 'Date unavailable · Scanned from open tab';
        }
        return 'Date unavailable';
      }

      var daysUntil = computeDynamicDaysUntil(rawDate, referenceNow);
      if (daysUntil === null) {
        if (item && (item.dateSource === 'dom_unknown' || item.source === 'dom')) {
          return 'Date unavailable · Scanned from open tab';
        }
        return 'Date unavailable';
      }

      var shortDate = formatShortLocalDate(rawDate);
      var countdownText = '';
      if (daysUntil === 0) {
        countdownText = 'Today';
      } else if (daysUntil === 1) {
        countdownText = 'Tomorrow';
      } else if (daysUntil > 1) {
        countdownText = 'In ' + daysUntil + ' days';
      } else if (daysUntil === -1) {
        countdownText = '1 day ago';
      } else {
        countdownText = Math.abs(daysUntil) + ' days ago';
      }
      return shortDate + ' · ' + countdownText;
    }

    function summarizeSyncError(rawError) {
      if (!rawError) {
        return 'Google Calendar could not be reached.';
      }
      var text = String(rawError).split(/\r?\n/)[0].trim();
      if (/401|expired|invalid credentials|token/i.test(text)) {
        return 'Google Calendar access expired. Click Retry Sync to reconnect.';
      }
      if (/403|insufficient permission|forbidden/i.test(text)) {
        return 'Google Calendar permission was denied.';
      }
      if (
        /cancel|denied|not granted|not completed|interaction required|user did not approve|authoriz|oauth/i.test(
          text
        )
      ) {
        return 'Google Calendar authorization was not completed. Click Retry Sync to try again.';
      }
      if (/429|rate limit|quota/i.test(text)) {
        return 'Google Calendar rate limit was reached. Please try again shortly.';
      }
      if (/network|failed to fetch|offline|timeout/i.test(text)) {
        return 'Could not reach Google Calendar. Check your internet connection.';
      }
      if (/5\d\d|unavailable|internal/i.test(text)) {
        return 'Google Calendar is temporarily unavailable.';
      }
      return 'Could not refresh from Google Calendar.';
    }

    function isAuthFailureError(rawError) {
      if (!rawError) return false;
      return /401|expired|invalid credentials|token|auth|consent|denied|not granted|interaction required|unauthorized/i.test(
        String(rawError)
      );
    }

    function formatRelativeSyncTime(ts) {
      if (typeof ts !== 'number' || !isFinite(ts) || ts <= 0) return '';
      var diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
      if (diffSec < 60) return 'Synced just now';
      var diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return 'Synced ' + diffMin + 'm ago';
      var diffHours = Math.floor(diffMin / 60);
      if (diffHours < 24) return 'Synced ' + diffHours + 'h ago';
      var diffDays = Math.floor(diffHours / 24);
      return 'Synced ' + diffDays + 'd ago';
    }

    function renderAccountSection() {
      if (typeof document === 'undefined') return;
      var labelEl = document.getElementById('accountSectionLabel');
      var avatarEl = document.getElementById('accountAvatar');
      var emailEl = document.getElementById('accountEmail');
      var subtextEl = document.getElementById('accountSubtext');
      var connectedActions = document.getElementById('accountConnectedActions');
      var disconnectedActions = document.getElementById('accountDisconnectedActions');
      var clearCacheRow = document.getElementById('clearCacheOnDisconnectRow');

      if (isGoogleAuthorized) {
        var displayEmail = connectedAccountEmail || 'Google Calendar Account';
        var initial =
          connectedAccountEmail && connectedAccountEmail.length > 0
            ? connectedAccountEmail.charAt(0).toUpperCase()
            : 'G';
        var relSync = formatRelativeSyncTime(lastSyncTimestamp);
        if (labelEl) labelEl.textContent = 'Connected Account';
        if (avatarEl) {
          avatarEl.textContent = initial;
          avatarEl.classList.remove('disconnected');
        }
        if (emailEl) {
          emailEl.textContent = displayEmail;
          emailEl.title = displayEmail;
        }
        if (subtextEl) {
          subtextEl.textContent = relSync
            ? 'Primary Google Calendar • ' + relSync
            : 'Primary Google Calendar';
        }
        if (connectedActions) connectedActions.classList.remove('hidden');
        if (disconnectedActions) disconnectedActions.classList.add('hidden');
        if (clearCacheRow) clearCacheRow.classList.remove('hidden');
      } else {
        if (labelEl) labelEl.textContent = 'Google Account';
        if (avatarEl) {
          avatarEl.textContent = '?';
          avatarEl.classList.add('disconnected');
        }
        if (emailEl) {
          emailEl.textContent = 'Not Connected';
          emailEl.title = '';
        }
        if (subtextEl) {
          subtextEl.textContent = 'Connect a Google account to sync celebrations';
        }
        if (connectedActions) connectedActions.classList.add('hidden');
        if (disconnectedActions) disconnectedActions.classList.remove('hidden');
        if (clearCacheRow) clearCacheRow.classList.add('hidden');
      }
    }

    function setStatusPill(state, customTitle) {
      if (typeof document === 'undefined') return;
      var statusPill = document.getElementById('statusPill');
      if (!statusPill) return;

      var connectedTitle = connectedAccountEmail
        ? 'Connected as ' + connectedAccountEmail
        : 'Google Calendar connected';

      var config = {
        checking: {
          icon: '●',
          label: 'Checking',
          className: 'status-pill checking',
          title: 'Checking Google Calendar connection...',
        },
        connected: {
          icon: '●',
          label: 'Connected',
          className: 'status-pill connected',
          title: connectedTitle,
        },
        cached: {
          icon: '⏱',
          label: 'Cached',
          className: 'status-pill cached',
          title: 'Showing cached celebrations',
        },
        idle: {
          icon: '○',
          label: 'Not Connected',
          className: 'status-pill idle not-connected',
          title: 'Not connected. Connect Google Calendar to sync celebrations.',
        },
        not_connected: {
          icon: '○',
          label: 'Not Connected',
          className: 'status-pill idle not-connected',
          title: 'Not connected. Connect Google Calendar to sync celebrations.',
        },
        sync_failed: {
          icon: '✕',
          label: 'Sync Error',
          className: 'status-pill error',
          title: 'Google Calendar sync error',
        },
        sync_error: {
          icon: '✕',
          label: 'Sync Error',
          className: 'status-pill error',
          title: 'Google Calendar sync error',
        },
      };

      var target = config[state] || config.idle;
      setIconText(statusPill, target.icon, target.label);
      statusPill.className = target.className;
      statusPill.title = customTitle || target.title;
      statusPill.dataset.status = state;
    }

    function syncStatusStripVisibility() {
      if (typeof document === 'undefined') return;
      var strip = document.getElementById('syncStatusStrip');
      if (!strip) return;
      var progress = document.getElementById('syncProgressContainer');
      var feedback = document.getElementById('syncFeedback');
      var hasVisibleProgress = Boolean(progress && !progress.classList.contains('hidden'));
      var hasVisibleFeedback = Boolean(feedback && !feedback.classList.contains('hidden'));
      if (hasVisibleProgress || hasVisibleFeedback) {
        strip.classList.remove('hidden');
      } else {
        strip.classList.add('hidden');
      }
    }

    function renderSyncFeedbackBanner(type, message, showRetry, options) {
      if (typeof document === 'undefined') return;
      var syncFeedback = document.getElementById('syncFeedback');
      if (!syncFeedback) return;

      var opts = options || {};
      syncFeedback.innerHTML = '';
      syncFeedback.className = 'sync-feedback ' + type;
      syncFeedback.classList.remove('hidden');
      setLiveRegionRole(syncFeedback, type === 'error');
      syncStatusStripVisibility();

      if (!showRetry) {
        var msgStr = String(message || '');
        var leadingIcon = splitLeadingIcon(msgStr, ['⏳', '✓', '✕', '⚠️', '✨']);
        if (leadingIcon) {
          setIconText(syncFeedback, leadingIcon.icon, leadingIcon.text);
        } else {
          syncFeedback.textContent = msgStr;
        }
        return;
      }

      var body = document.createElement('div');
      body.className = 'sync-feedback-body';

      var icon = document.createElement('span');
      icon.className = 'sync-feedback-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = type === 'warning' ? '⚠️' : '✕';

      var textEl = document.createElement('span');
      textEl.className = 'sync-feedback-text';
      textEl.textContent = message;

      body.appendChild(icon);
      body.appendChild(textEl);
      syncFeedback.appendChild(body);

      var actionsRow = document.createElement('div');
      actionsRow.className = 'sync-feedback-actions';

      var retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.id = opts.isReconnect ? 'reconnectSyncBtn' : 'retrySyncBtn';
      retryBtn.className = 'btn-retry-sync';
      retryBtn.textContent = opts.actionLabel || (opts.isReconnect ? 'Reconnect' : 'Retry Sync');
      retryBtn.addEventListener('click', function () {
        handleSyncAllEvents(true, true, { selectAccount: Boolean(opts.isReconnect) });
      });
      actionsRow.appendChild(retryBtn);

      var openCalLink = document.createElement('a');
      openCalLink.id = 'syncOpenCalendarLink';
      openCalLink.className = 'sync-feedback-link btn-open-calendar';
      openCalLink.href = 'https://calendar.google.com/';
      openCalLink.target = '_blank';
      openCalLink.rel = 'noopener noreferrer';
      openCalLink.textContent = 'Open Google Calendar';
      actionsRow.appendChild(openCalLink);

      var supportLink = document.createElement('a');
      supportLink.id = 'syncSupportLink';
      supportLink.className = 'sync-feedback-link btn-support-link';
      supportLink.href = 'https://yearly.click/support.html';
      supportLink.target = '_blank';
      supportLink.rel = 'noopener noreferrer';
      supportLink.textContent = 'Support & FAQ';
      actionsRow.appendChild(supportLink);

      syncFeedback.appendChild(actionsRow);
    }

    function formatCelebrationTypeBadge(type, occasionCategory, milestoneLabel) {
      var lower = String(type || 'birthday').toLowerCase();
      var occ = String(occasionCategory || '').toLowerCase();
      var mLabel = typeof milestoneLabel === 'string' ? milestoneLabel.trim() : '';
      if (lower === 'sympathy' || occ === 'sympathy') {
        return { label: '🤍 Sympathy', className: 'milestone' };
      }
      if (lower === 'get_well' || occ === 'get_well') {
        return { label: '💐 Get Well', className: 'milestone' };
      }
      if (lower === 'thank_you' || occ === 'thank_you') {
        return { label: '🙏 Thank You', className: 'milestone' };
      }
      if (occ === 'new_baby') {
        return { label: '👶 New Baby', className: 'milestone' };
      }
      if (lower.indexOf('anniv') !== -1) {
        return { label: '💍 ' + (mLabel || 'Anniversary'), className: 'anniversary' };
      }
      if (lower.indexOf('mile') !== -1) {
        return { label: '🎈 Milestone', className: 'milestone' };
      }
      var holidayBadges = {
        valentines: { label: "💖 Valentine's", className: 'anniversary' },
        mothers_day: { label: "💐 Mother's Day", className: 'milestone' },
        fathers_day: { label: "👔 Father's Day", className: 'milestone' },
        thanksgiving: { label: '🦃 Thanksgiving', className: 'milestone' },
        christmas: { label: '🎄 Christmas', className: 'milestone' },
        easter: { label: '🐰 Easter', className: 'milestone' },
        halloween: { label: '🎃 Halloween', className: 'milestone' },
        independence_day: { label: '🎆 Independence Day', className: 'milestone' },
        memorial_day: { label: '🇺🇸 Memorial Day', className: 'milestone' },
        new_year: { label: '🥂 New Year', className: 'milestone' },
        womens_day: { label: "🌸 Women's Day", className: 'milestone' },
        grandparents_day: { label: '💐 Grandparents Day', className: 'milestone' },
        boss_day: { label: "💼 Boss's Day", className: 'milestone' },
        hanukkah: { label: '🕎 Hanukkah', className: 'milestone' },
      };
      if (holidayBadges[lower]) {
        return holidayBadges[lower];
      }
      return { label: '🎂 ' + (mLabel || 'Birthday'), className: 'birthday' };
    }

    function getPausedRemindersLabel() {
      var isMuted = Boolean(currentSettings && currentSettings.remindersMuted === true);
      var reminders = isMuted
        ? []
        : currentSettings && Array.isArray(currentSettings.reminders)
          ? currentSettings.reminders
          : [7, 3];
      var summary = formatReminderSummarySafe(reminders);
      if (!summary) {
        return 'Reminders paused';
      }
      if (reminders.length === 1) {
        return summary + ' reminder paused';
      }
      return summary + ' reminders paused';
    }

    function resolveItemGiftSentRecord(item) {
      if (!item) return null;
      if (item.giftSentRecord && item.giftSentRecord.status !== 'undone') {
        return item.giftSentRecord;
      }
      ensureCelebrationCacheFresh();
      if (celebrationSentCache && typeof item === 'object' && celebrationSentCache.has(item)) {
        return celebrationSentCache.get(item);
      }
      var record = null;
      try {
        var storage = getStorage();
        if (storage && typeof storage.getGiftSentRecord === 'function') {
          record = storage.getGiftSentRecord(item, loadedGiftHistory) || null;
        }
      } catch (_) {}
      if (celebrationSentCache && typeof item === 'object') {
        celebrationSentCache.set(item, record);
      }
      return record;
    }

    async function refreshGiftHistory() {
      try {
        var storage = getStorage();
        if (storage && typeof storage.getCelebrationHistory === 'function') {
          var history = await storage.getCelebrationHistory();
          loadedGiftHistory = Array.isArray(history) ? history : [];
          invalidateCelebrationLookupCache();
        }
      } catch (_) {}
      renderSentGiftsHistory(loadedGiftHistory);
      if (loadedGiftHistory.length > 0 && loadedCelebrations.length > 0) {
        renderCelebrationsPageIfChanged();
      }
      return loadedGiftHistory;
    }

    function normalizeProfileRecipientKey(name) {
      var storage = getStorage();
      if (storage && typeof storage.normalizeRecipientKey === 'function') {
        return storage.normalizeRecipientKey(name);
      }
      var core = getCoreEngine();
      if (core && typeof core.normalizeRecipientKey === 'function') {
        return core.normalizeRecipientKey(name);
      }
      return String(name || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    }

    function getLoadedRecipientProfile(recipientName) {
      var key = normalizeProfileRecipientKey(recipientName);
      if (!key || !loadedRecipientProfiles || typeof loadedRecipientProfiles !== 'object') {
        return null;
      }
      return loadedRecipientProfiles[key] || null;
    }

    async function refreshRecipientProfiles() {
      try {
        var storage = getStorage();
        if (storage && typeof storage.listRecipientProfiles === 'function') {
          var profiles = await storage.listRecipientProfiles();
          loadedRecipientProfiles =
            profiles && typeof profiles === 'object' && !Array.isArray(profiles) ? profiles : {};
          markRecipientProfilesMutated(false);
        }
      } catch (_) {}
      refreshDataBackupSection();
      return loadedRecipientProfiles;
    }

    function syncRenderedRecipientProfiles(nextProfilesMap) {
      loadedRecipientProfiles =
        nextProfilesMap && typeof nextProfilesMap === 'object' && !Array.isArray(nextProfilesMap)
          ? nextProfilesMap
          : {};
      markRecipientProfilesMutated(true);
      for (var i = 0; i < renderedProfileControllers.length; i++) {
        var ctrl = renderedProfileControllers[i];
        if (!ctrl || !ctrl.recipientKey) continue;
        var nextProfile = loadedRecipientProfiles[ctrl.recipientKey] || null;
        try {
          ctrl.applyExternalProfile(nextProfile);
        } catch (_) {}
      }
      refreshDataBackupSection();
    }

    var GIFT_TRACKER_STATUS_ORDER = ['ordered', 'shipped', 'delivered', 'thanked'];
    var GIFT_TRACKER_STATUS_LABELS = {
      ordered: 'Ordered',
      shipped: 'Shipped',
      delivered: 'Delivered',
      thanked: 'Thanked',
    };

    function normalizePopupGiftStatus(status) {
      var storage = getStorage();
      if (storage && typeof storage.normalizeGiftStatus === 'function') {
        return storage.normalizeGiftStatus(status);
      }
      var raw = String(status || '')
        .trim()
        .toLowerCase();
      if (raw === 'sent' || !raw) return 'ordered';
      if (GIFT_TRACKER_STATUS_ORDER.indexOf(raw) !== -1) return raw;
      return 'ordered';
    }

    function getNextPopupGiftStatus(status) {
      var current = normalizePopupGiftStatus(status);
      var idx = GIFT_TRACKER_STATUS_ORDER.indexOf(current);
      if (idx === -1) return 'shipped';
      return GIFT_TRACKER_STATUS_ORDER[(idx + 1) % GIFT_TRACKER_STATUS_ORDER.length];
    }

    function sanitizePopupHttpsUrl(url, maxLen) {
      var storage = getStorage();
      if (storage && typeof storage.sanitizeHttpsGiftUrl === 'function') {
        return storage.sanitizeHttpsGiftUrl(url, maxLen || 200);
      }
      var trimmed = String(url || '').trim();
      if (!trimmed) return '';
      if (maxLen && trimmed.length > maxLen) {
        trimmed = trimmed.slice(0, maxLen);
      }
      if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(trimmed)) {
        return '';
      }
      return trimmed;
    }

    var DEFAULT_GOOGLE_CALENDAR_URL = 'https://calendar.google.com/';

    function sanitizePopupCalendarHtmlLink(url) {
      var storage = getStorage();
      if (storage && typeof storage.sanitizeCalendarHtmlLink === 'function') {
        return storage.sanitizeCalendarHtmlLink(url) || DEFAULT_GOOGLE_CALENDAR_URL;
      }
      if (typeof url !== 'string') return DEFAULT_GOOGLE_CALENDAR_URL;
      var trimmed = url.trim();
      if (!trimmed) return DEFAULT_GOOGLE_CALENDAR_URL;
      try {
        var parsed = new URL(trimmed);
        if (
          parsed.protocol === 'https:' &&
          parsed.hostname.toLowerCase() === 'calendar.google.com' &&
          !parsed.port &&
          !parsed.username &&
          !parsed.password
        ) {
          return parsed.href;
        }
      } catch (_) {
        // Fall through to default Google Calendar URL
      }
      return DEFAULT_GOOGLE_CALENDAR_URL;
    }

    function getGiftHistoryEntryKey(entry, fallbackIdx) {
      if (!entry) return 'gift-' + String(fallbackIdx || 0);
      if (entry.id) return String(entry.id);
      if (entry.eventId) return String(entry.eventId);
      if (entry.timestamp) return String(entry.timestamp);
      return (
        String(entry.recipientName || 'friend') +
        '::' +
        String(entry.eventDate || '') +
        '::' +
        String(fallbackIdx || 0)
      );
    }

    function formatGiftOccasionLabel(celebrationType) {
      var raw = String(celebrationType || 'birthday')
        .trim()
        .toLowerCase();
      if (!raw) return 'Celebration';
      return raw.charAt(0).toUpperCase() + raw.slice(1);
    }

    function isPopupNorthAmericaRegion(core) {
      var region = getActiveRegion();
      return core && typeof core.isNorthAmericaRegion === 'function'
        ? core.isNorthAmericaRegion(region)
        : region === 'US' || region === 'CA';
    }

    function isFloristOneUrl(url) {
      return /floristone\.com/i.test(String(url || ''));
    }

    function isUsFloralBrandLabel(value) {
      return /florist\s*one/i.test(String(value || ''));
    }

    function isFloristGiftCode(code) {
      return /^(?:[BCTE]\d+|(?:F1|FAA)-[A-Z0-9]+)/i.test(String(code || '').trim());
    }

    function isDigitalGiftHistoryEntry(entry, core) {
      if (!entry || typeof entry !== 'object') return false;
      var category = String(entry.category || entry.giftType || '')
        .trim()
        .toLowerCase();
      if (category === 'digital_gift_card' || category === 'gift_card') return true;
      if (category === 'flowers' || category === 'floral') return false;

      var giftCode = String(entry.giftCode || '').trim();
      if (giftCode && isFloristGiftCode(giftCode)) return false;

      var storedReorder = String(entry.reorderUrl || '').trim();
      if (storedReorder && isFloristOneUrl(storedReorder)) return false;

      var candidates = [entry.partnerId, entry.brand, entry.giftName, giftCode].filter(Boolean);
      if (core && typeof core.getPartnerById === 'function') {
        for (var i = 0; i < candidates.length; i += 1) {
          var matched = core.getPartnerById(candidates[i]);
          if (matched && matched.category === 'digital_gift_card') return true;
          if (matched && matched.category === 'flowers') return false;
        }
      }

      var combined = [entry.giftName || '', entry.brand || '', entry.partnerId || ''].join(' ');
      if (
        /\b(e-?gift|gift\s*card|digital\s*gift|giftcards\.com|starbucks|amazon|doordash|target)\b/i.test(
          combined
        )
      ) {
        return true;
      }

      if (isUsFloralBrandLabel(combined)) return false;
      if (
        /\b(bouquet|roses?|lilies|tulips?|orchids?|flowers?|floral|vase|arrangement|blossoms?|sunflowers?)\b/i.test(
          combined
        )
      ) {
        return false;
      }

      return false;
    }

    function resolveGlobalDigitalGiftPartnerUrl(entry, core, region, occasion, requireGlobal) {
      if (!core || typeof core.buildPartnerUrl !== 'function') return '';
      var activePartners =
        typeof core.getActivePartners === 'function'
          ? core.getActivePartners({ category: 'digital_gift_card', region: region })
          : [];
      if (!Array.isArray(activePartners) || activePartners.length === 0) return '';

      var eligiblePartners = requireGlobal
        ? activePartners.filter(function (p) {
            return Boolean(
              p &&
              (p.isGlobal ||
                (Array.isArray(p.supportedRegions) && p.supportedRegions.indexOf('GLOBAL') !== -1))
            );
          })
        : activePartners;
      if (eligiblePartners.length === 0) return '';

      var searchText = [
        entry && entry.partnerId,
        entry && entry.giftCode,
        entry && entry.brand,
        entry && entry.giftName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      var preferred = null;
      if (searchText) {
        for (var i = 0; i < eligiblePartners.length; i += 1) {
          var partner = eligiblePartners[i];
          var tokens = [partner.id, partner.name]
            .concat(Array.isArray(partner.aliases) ? partner.aliases : [])
            .filter(Boolean);
          for (var j = 0; j < tokens.length; j += 1) {
            var token = String(tokens[j]).toLowerCase();
            if (token && searchText.indexOf(token) !== -1) {
              preferred = partner;
              break;
            }
          }
          if (preferred) break;
        }
      }

      var orderedPartners = preferred
        ? [preferred].concat(
            eligiblePartners.filter(function (p) {
              return p.id !== preferred.id;
            })
          )
        : eligiblePartners;

      for (var k = 0; k < orderedPartners.length; k += 1) {
        var candidateUrl = sanitizePopupHttpsUrl(
          core.buildPartnerUrl(orderedPartners[k].id, {
            surface: 'ext_popup',
            occasion: occasion,
            slot: 'reorder',
          }),
          512
        );
        if (candidateUrl && !isFloristOneUrl(candidateUrl)) {
          return candidateUrl;
        }
      }

      return '';
    }

    function resolveUpcomingReorderDeliveryDate(entry, core) {
      var now = new Date();
      var todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      var entryNameKey = normalizeProfileRecipientKey(entry && entry.recipientName);
      var entryType = String((entry && entry.celebrationType) || '')
        .trim()
        .toLowerCase();
      var list = Array.isArray(loadedCelebrations) ? loadedCelebrations : [];
      var bestMatchDate = '';
      var bestMatchDiff = Infinity;
      for (var i = 0; i < list.length; i++) {
        var ev = list[i];
        if (!ev || !ev.date) continue;
        var evNameKey = normalizeProfileRecipientKey(ev.recipientName);
        if (!entryNameKey || evNameKey !== entryNameKey) continue;
        var evType = String(ev.celebrationType || '')
          .trim()
          .toLowerCase();
        if (entryType && evType && entryType !== evType) continue;
        var m = String(ev.date).match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!m) continue;
        var evUtc = Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
        var diff = evUtc - todayUtc;
        if (diff >= 0 && diff < bestMatchDiff) {
          bestMatchDiff = diff;
          bestMatchDate = m[1] + '-' + m[2] + '-' + m[3];
        }
      }
      if (bestMatchDate) {
        return bestMatchDate;
      }
      var rawDate = String((entry && (entry.eventDate || entry.date)) || '').trim();
      var dm = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (!dm) return '';
      var year = parseInt(dm[1], 10);
      var month = parseInt(dm[2], 10);
      var day = parseInt(dm[3], 10);
      var isLeap = function (y) {
        return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
      };
      var eventUtc = Date.UTC(year, month - 1, day);
      if (eventUtc < todayUtc) {
        year = now.getFullYear();
        if (month === 2 && day === 29) {
          if (!isLeap(year) || Date.UTC(year, 1, 29) < todayUtc) {
            year += 1;
            while (!isLeap(year)) year += 1;
          }
        } else if (Date.UTC(year, month - 1, day) < todayUtc) {
          year += 1;
        }
      }
      var pad2 = function (n) {
        return n < 10 ? '0' + n : String(n);
      };
      var candidateIso = String(year) + '-' + pad2(month) + '-' + pad2(day);
      if (core && typeof core.resolveSafeDeliveryDateIso === 'function') {
        return core.resolveSafeDeliveryDateIso(candidateIso, { now: now }) || candidateIso;
      }
      return candidateIso;
    }

    function buildGiftReorderUrl(entry) {
      var core = getCoreEngine();
      var region = getActiveRegion();
      var isNorthAmerica = isPopupNorthAmericaRegion(core);
      var isDigitalGift = isDigitalGiftHistoryEntry(entry, core);
      var occasion =
        String((entry && entry.celebrationType) || 'general')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '_') || 'general';
      var affiliateId =
        core && typeof core.FLORIST_ONE_AFFILIATE_ID === 'string'
          ? core.FLORIST_ONE_AFFILIATE_ID
          : '2026097209';
      var reorderDeliveryDate = resolveUpcomingReorderDeliveryDate(entry, core);
      var recipientProfile =
        entry && entry.recipientName ? getLoadedRecipientProfile(entry.recipientName) : null;
      var reorderDeliveryZip =
        (entry && typeof entry.deliveryZip === 'string' && entry.deliveryZip.trim()) ||
        (recipientProfile &&
          typeof recipientProfile.deliveryZip === 'string' &&
          recipientProfile.deliveryZip.trim()) ||
        '';

      var safeStoredReorder = sanitizePopupHttpsUrl(entry && entry.reorderUrl, 200);
      if (safeStoredReorder) {
        if (isFloristOneUrl(safeStoredReorder)) {
          if (!isNorthAmerica) {
            return '';
          }
          if (core && typeof core.buildFloristCartUrl === 'function') {
            var attributed = sanitizePopupHttpsUrl(
              core.buildFloristCartUrl(safeStoredReorder, {
                affiliateId: affiliateId,
                surface: 'ext_popup',
                occasion: occasion,
                slot: 'reorder',
                deliveryDate: reorderDeliveryDate || undefined,
                deliveryZip: reorderDeliveryZip || undefined,
                region: region,
              }),
              512
            );
            if (attributed) return attributed;
          }
          return safeStoredReorder;
        }
        return safeStoredReorder;
      }

      if (!isNorthAmerica) {
        if (!isDigitalGift) {
          return '';
        }
        return resolveGlobalDigitalGiftPartnerUrl(entry, core, region, occasion, true);
      }

      if (isDigitalGift) {
        var partnerReorderUrl = resolveGlobalDigitalGiftPartnerUrl(
          entry,
          core,
          region,
          occasion,
          false
        );
        if (partnerReorderUrl) return partnerReorderUrl;
        return '';
      }

      var giftCode = entry && entry.giftCode ? String(entry.giftCode).trim() : '';
      if (giftCode && core && typeof core.getFloristOneCartUrl === 'function') {
        var cartUrl = sanitizePopupHttpsUrl(
          core.getFloristOneCartUrl(giftCode, {
            affiliateId: affiliateId,
            surface: 'ext_popup',
            occasion: occasion,
            slot: 'reorder',
            deliveryDate: reorderDeliveryDate || undefined,
            deliveryZip: reorderDeliveryZip || undefined,
            region: region,
          }),
          512
        );
        if (cartUrl) return cartUrl;
      }

      if (core && typeof core.getFloristOneBrowseUrl === 'function') {
        var browseUrl = sanitizePopupHttpsUrl(
          core.getFloristOneBrowseUrl({
            affiliateId: affiliateId,
            surface: 'ext_popup',
            occasion: occasion,
            slot: 'reorder',
          }),
          512
        );
        if (browseUrl) return browseUrl;
      }

      return (
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=' +
        encodeURIComponent(affiliateId) +
        '&sub_id=' +
        encodeURIComponent('ext_popup__' + occasion + '__reorder')
      );
    }

    function getNormalizedSentHistoryCache(rawItems) {
      if (sentHistoryCacheRef === rawItems && sentHistoryCache !== null) {
        return sentHistoryCache;
      }
      var items = [];
      var haystacks = [];
      var counts = {
        all: rawItems.length,
        ordered: 0,
        shipped: 0,
        delivered: 0,
        thanked: 0,
      };
      for (var i = 0; i < rawItems.length; i++) {
        var rec = rawItems[i];
        var st = normalizePopupGiftStatus(rec && rec.status);
        var normalized = Object.assign({}, rec, { status: st });
        items.push(normalized);
        if (typeof counts[st] === 'number') {
          counts[st] += 1;
        }
        haystacks.push(
          [
            normalized.recipientName || '',
            normalized.giftName || '',
            normalized.brand || '',
            normalized.thankYouNote || '',
          ]
            .join(' ')
            .toLowerCase()
        );
      }
      sentHistoryCacheRef = rawItems;
      sentHistoryCache = {
        items: items,
        counts: counts,
        haystacks: haystacks,
      };
      return sentHistoryCache;
    }

    function ensureSentHistoryFilterChips(chipsEl) {
      if (!chipsEl) return [];
      var existing =
        typeof chipsEl.querySelectorAll === 'function'
          ? chipsEl.querySelectorAll('.gift-tracker-filter-chip')
          : [];
      if (existing.length === SENT_HISTORY_FILTER_DEFS.length) {
        return existing;
      }
      chipsEl.innerHTML = '';
      var chipNodes = [];
      SENT_HISTORY_FILTER_DEFS.forEach(function (def) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className =
          'gift-tracker-filter-chip' + (giftTrackerStatusFilter === def.id ? ' active' : '');
        chip.setAttribute('data-status-filter', def.id);
        chip.setAttribute('aria-pressed', giftTrackerStatusFilter === def.id ? 'true' : 'false');
        chip.textContent = def.label + ' (0)';
        chip.addEventListener('click', function () {
          clearSentHistorySearchDebounceTimer();
          if (giftTrackerStatusFilter !== def.id) {
            giftTrackerStatusFilter = def.id;
            sentHistoryVisibleLimit = SENT_HISTORY_PAGE_SIZE;
          }
          renderSentGiftsHistory(lastSentHistoryInputRef || loadedGiftHistory);
        });
        chipsEl.appendChild(chip);
        chipNodes.push(chip);
      });
      return chipNodes;
    }

    function updateSentHistoryFilterChips(chipsEl, counts) {
      if (!chipsEl) return;
      var chipNodes = ensureSentHistoryFilterChips(chipsEl);
      for (var i = 0; i < SENT_HISTORY_FILTER_DEFS.length; i++) {
        var def = SENT_HISTORY_FILTER_DEFS[i];
        var chip = chipNodes[i];
        if (!chip) continue;
        var nextText = def.label + ' (' + counts[def.id] + ')';
        if (chip.textContent !== nextText) {
          chip.textContent = nextText;
        }
        var isActive = giftTrackerStatusFilter === def.id;
        if (isActive && !chip.classList.contains('active')) {
          chip.classList.add('active');
        } else if (!isActive && chip.classList.contains('active')) {
          chip.classList.remove('active');
        }
        var nextPressed = isActive ? 'true' : 'false';
        if (chip.getAttribute('aria-pressed') !== nextPressed) {
          chip.setAttribute('aria-pressed', nextPressed);
        }
      }
    }

    function buildSentHistoryRenderSignature(
      visibleItems,
      filteredCount,
      counts,
      normalizedQuery,
      statusFilter,
      visibleLimit
    ) {
      var list = Array.isArray(visibleItems) ? visibleItems : [];
      var activeReg = String(getActiveRegion() || '');
      var core = getCoreEngine();
      var activePartnerIds = '';
      if (core && typeof core.getActivePartners === 'function') {
        try {
          var partners = core.getActivePartners({
            category: 'digital_gift_card',
            region: activeReg,
          });
          if (Array.isArray(partners) && partners.length > 0) {
            activePartnerIds = partners
              .map(function (p) {
                return p && p.id ? String(p.id) : '';
              })
              .join(',');
          }
        } catch (_) {}
      }
      var feedbackSig = giftTrackerFeedback
        ? [
            giftTrackerFeedback.key || '',
            giftTrackerFeedback.message || '',
            giftTrackerFeedback.isError ? '1' : '0',
          ].join('\u001f')
        : '';
      var parts = [
        String((counts && counts.all) || 0),
        String((counts && counts.ordered) || 0),
        String((counts && counts.shipped) || 0),
        String((counts && counts.delivered) || 0),
        String((counts && counts.thanked) || 0),
        String(statusFilter || 'all'),
        String(normalizedQuery || ''),
        String(visibleLimit || SENT_HISTORY_PAGE_SIZE),
        String(filteredCount || 0),
        String(giftTrackerEditingNoteKey || ''),
        String(giftTrackerEditingTrackingKey || ''),
        feedbackSig,
        activeReg,
        activePartnerIds,
      ];
      for (var i = 0; i < list.length; i++) {
        var entry = list[i] || {};
        var entryKey = getGiftHistoryEntryKey(entry, i);
        parts.push(
          [
            entryKey,
            normalizePopupGiftStatus(entry.status),
            entry.recipientName || '',
            entry.giftName || '',
            entry.brand || '',
            entry.celebrationType || '',
            entry.eventDate || '',
            entry.timestamp != null ? String(entry.timestamp) : '',
            entry.trackingUrl || '',
            entry.thankYouNote || '',
            entry.giftCode || '',
            entry.reorderUrl || '',
            entry.partnerId || '',
          ].join('\u001f')
        );
      }
      return parts.join('\u001e');
    }

    function ensureSentHistoryContainers(listEl) {
      var controlsEl = listEl.querySelector('#sentHistoryControls');
      var searchInput = listEl.querySelector('#sentHistorySearch');
      var chipsEl = listEl.querySelector('#sentHistoryFilterChips');
      var cardsEl = listEl.querySelector('#sentHistoryCards');
      var loadMoreContainer = listEl.querySelector('#sentHistoryLoadMoreContainer');
      var loadMoreBtn = listEl.querySelector('#sentHistoryLoadMoreBtn');

      if (!controlsEl) {
        controlsEl = document.createElement('div');
        controlsEl.id = 'sentHistoryControls';
        controlsEl.className = 'gift-tracker-controls';

        var searchWrap = document.createElement('div');
        searchWrap.className = 'gift-tracker-search-wrap';

        searchInput = document.createElement('input');
        searchInput.type = 'search';
        searchInput.id = 'sentHistorySearch';
        searchInput.className = 'gift-tracker-search-input';
        searchInput.placeholder = 'Search by recipient, gift, or note...';
        searchInput.setAttribute('aria-label', 'Search sent gifts by recipient, gift, or note');
        searchWrap.appendChild(searchInput);
        controlsEl.appendChild(searchWrap);

        chipsEl = document.createElement('div');
        chipsEl.id = 'sentHistoryFilterChips';
        chipsEl.className = 'gift-tracker-filter-chips';
        chipsEl.setAttribute('role', 'group');
        chipsEl.setAttribute('aria-label', 'Filter sent gifts by status');
        ensureSentHistoryFilterChips(chipsEl);
        controlsEl.appendChild(chipsEl);

        listEl.appendChild(controlsEl);
      } else if (chipsEl) {
        ensureSentHistoryFilterChips(chipsEl);
      }

      if (!cardsEl) {
        cardsEl = document.createElement('div');
        cardsEl.id = 'sentHistoryCards';
        cardsEl.className = 'gift-tracker-cards';
        listEl.appendChild(cardsEl);
      }

      if (!loadMoreContainer) {
        loadMoreContainer = document.createElement('div');
        loadMoreContainer.id = 'sentHistoryLoadMoreContainer';
        loadMoreContainer.className = 'load-more-container sent-history-load-more hidden';

        loadMoreBtn = document.createElement('button');
        loadMoreBtn.type = 'button';
        loadMoreBtn.id = 'sentHistoryLoadMoreBtn';
        loadMoreBtn.className = 'btn-load-more sent-history-load-more-btn';
        loadMoreBtn.textContent = 'Show more';
        loadMoreContainer.appendChild(loadMoreBtn);
        listEl.appendChild(loadMoreContainer);
      }

      if (searchInput && !searchInput.dataset.trackerSearchBound) {
        searchInput.dataset.trackerSearchBound = 'true';
        searchInput.addEventListener('input', function () {
          clearSentHistorySearchDebounceTimer();
          giftTrackerSearchQuery = String(searchInput.value || '');
          sentHistoryVisibleLimit = SENT_HISTORY_PAGE_SIZE;
          if (giftTrackerSearchQuery === '') {
            renderSentGiftsHistory(lastSentHistoryInputRef || loadedGiftHistory);
          } else {
            sentHistorySearchDebounceTimer = setTimeout(function () {
              sentHistorySearchDebounceTimer = null;
              renderSentGiftsHistory(lastSentHistoryInputRef || loadedGiftHistory);
            }, SEARCH_DEBOUNCE_MS);
          }
        });
      }

      if (loadMoreBtn && !loadMoreBtn.dataset.trackerLoadMoreBound) {
        loadMoreBtn.dataset.trackerLoadMoreBound = 'true';
        loadMoreBtn.addEventListener('click', function () {
          sentHistoryVisibleLimit += SENT_HISTORY_PAGE_SIZE;
          renderSentGiftsHistory(lastSentHistoryInputRef || loadedGiftHistory);
        });
      }

      return {
        controlsEl: controlsEl,
        searchInput: searchInput,
        chipsEl: chipsEl,
        cardsEl: cardsEl,
        loadMoreContainer: loadMoreContainer,
        loadMoreBtn: loadMoreBtn,
      };
    }

    function setGiftTrackerFeedback(entryKey, message, isError) {
      giftTrackerFeedback = {
        key: entryKey,
        message: message,
        isError: Boolean(isError),
      };
    }

    async function persistGiftTrackerUpdate(entry, entryKey, updates, confirmMsg) {
      return runPopupWorkflow(
        'updateGiftTracker',
        async function () {
          var storage = getStorage();
          if (!storage || typeof storage.updateGiftHistoryRecord !== 'function') {
            setGiftTrackerFeedback(entryKey, 'Unable to save right now.', true);
            renderSentGiftsHistory(loadedGiftHistory);
            return { ok: false, error: 'Unable to save right now.' };
          }
          var res = await storage.updateGiftHistoryRecord(
            {
              id: entry.id,
              eventId: entry.eventId,
              recipientName: entry.recipientName,
              eventDate: entry.eventDate,
              year: entry.year,
              timestamp: entry.timestamp,
            },
            updates
          );
          if (!res || !res.ok) {
            setGiftTrackerFeedback(entryKey, (res && res.error) || 'Could not save changes.', true);
            renderSentGiftsHistory(loadedGiftHistory);
            return res || { ok: false, error: 'Could not save changes.' };
          }
          setGiftTrackerFeedback(entryKey, confirmMsg || 'Saved', false);
          await refreshGiftHistory();
          return res;
        },
        {
          meta: {
            updateKeys: updates && typeof updates === 'object' ? Object.keys(updates).sort() : [],
          },
          onError: function (_err, caughtMsg) {
            setGiftTrackerFeedback(entryKey, caughtMsg || 'Could not save changes.', true);
            renderSentGiftsHistory(loadedGiftHistory);
            return { ok: false, error: caughtMsg || 'Could not save changes.' };
          },
        }
      );
    }

    function giftCardChildSelector(entryKey, childSelector) {
      return (
        '.gift-tracker-card[data-gift-key="' + escapeCssAttrValue(entryKey) + '"] ' + childSelector
      );
    }

    function consumePendingGiftTrackerFocus(listEl) {
      if (!pendingGiftTrackerFocus) return;
      var pending = pendingGiftTrackerFocus;
      pendingGiftTrackerFocus = null;
      restorePopupFocus(
        pending.candidates,
        pending.fallback || '#sentHistorySearch',
        pending.rootNode || listEl || (typeof document !== 'undefined' ? document : null)
      );
    }

    function renderSentGiftsHistory(historyList) {
      if (typeof document === 'undefined') return false;
      var section = document.getElementById('sentHistorySection');
      var titleEl = document.getElementById('sentHistoryTitle');
      var listEl = document.getElementById('sentHistoryList');
      if (!section || !titleEl || !listEl) return false;

      var rawItems = Array.isArray(historyList) ? historyList : loadedGiftHistory;
      lastSentHistoryInputRef = rawItems;
      var cached = getNormalizedSentHistoryCache(rawItems);
      var items = cached.items;
      var counts = cached.counts;
      var haystacks = cached.haystacks;

      var nextTitle = 'Sent Gifts History (' + items.length + ')';
      if (titleEl.textContent !== nextTitle) {
        titleEl.textContent = nextTitle;
      }

      if (items.length === 0) {
        section.classList.add('hidden');
        sentHistoryVisibleLimit = SENT_HISTORY_PAGE_SIZE;
        lastSentHistoryRenderSignature = null;
        lastSentHistoryCardsEl = null;
        lastSentHistoryListEl = null;
        var existingCards = listEl.querySelector('#sentHistoryCards');
        if (existingCards) {
          existingCards.innerHTML = '';
        } else {
          listEl.innerHTML = '';
        }
        var existingLoadMore = listEl.querySelector('#sentHistoryLoadMoreContainer');
        if (existingLoadMore) {
          existingLoadMore.classList.add('hidden');
        }
        return true;
      }

      section.classList.remove('hidden');
      var containers = ensureSentHistoryContainers(listEl);
      var searchInput = containers.searchInput;
      var chipsEl = containers.chipsEl;
      var cardsEl = containers.cardsEl;
      var loadMoreContainer = containers.loadMoreContainer;
      var loadMoreBtn = containers.loadMoreBtn;

      if (searchInput && searchInput.value !== giftTrackerSearchQuery) {
        searchInput.value = giftTrackerSearchQuery;
      }

      // Update persistent status filter chips in place
      updateSentHistoryFilterChips(chipsEl, counts);

      // Apply status and cached-haystack search filter
      var q = String(giftTrackerSearchQuery || '')
        .trim()
        .toLowerCase();
      var filteredItems = [];
      for (var i = 0; i < items.length; i++) {
        var candidate = items[i];
        if (giftTrackerStatusFilter !== 'all' && candidate.status !== giftTrackerStatusFilter) {
          continue;
        }
        if (q && haystacks[i].indexOf(q) === -1) {
          continue;
        }
        filteredItems.push(candidate);
      }

      var visibleItems = filteredItems.slice(0, sentHistoryVisibleLimit);
      var nextSignature = buildSentHistoryRenderSignature(
        visibleItems,
        filteredItems.length,
        counts,
        q,
        giftTrackerStatusFilter,
        sentHistoryVisibleLimit
      );

      if (
        lastSentHistoryRenderSignature !== null &&
        nextSignature === lastSentHistoryRenderSignature &&
        lastSentHistoryCardsEl === cardsEl &&
        lastSentHistoryListEl === listEl
      ) {
        consumePendingGiftTrackerFocus(listEl);
        return false;
      }

      var autoCapturedGiftFocus = null;
      if (
        !pendingGiftTrackerFocus &&
        typeof document !== 'undefined' &&
        document.activeElement &&
        typeof cardsEl.contains === 'function' &&
        cardsEl.contains(document.activeElement)
      ) {
        var activeNode = document.activeElement;
        var activeCard =
          typeof activeNode.closest === 'function'
            ? activeNode.closest('.gift-tracker-card[data-gift-key]')
            : null;
        var activeGiftKey = activeCard ? activeCard.getAttribute('data-gift-key') || '' : '';
        var controlSelectors = [
          '.gift-tracker-status-pill',
          '.gift-tracker-tracking-input',
          '.gift-tracker-note-input',
          '.gift-tracker-edit-tracking-btn',
          '.gift-tracker-add-tracking-btn',
          '.gift-tracker-edit-note-btn',
          '.gift-tracker-add-note-btn',
          '.gift-tracker-save-tracking-btn',
          '.gift-tracker-save-note-btn',
          '.gift-tracker-cancel-btn',
          '.gift-tracker-undo-btn',
        ];
        var matchedCtrlSel = '';
        for (var csi = 0; csi < controlSelectors.length; csi++) {
          if (
            typeof activeNode.matches === 'function' &&
            activeNode.matches(controlSelectors[csi])
          ) {
            matchedCtrlSel = controlSelectors[csi];
            break;
          }
        }
        if (activeGiftKey && matchedCtrlSel) {
          autoCapturedGiftFocus = {
            candidates: [
              giftCardChildSelector(activeGiftKey, matchedCtrlSel),
              giftCardChildSelector(activeGiftKey, '.gift-tracker-status-pill'),
              '.gift-tracker-status-pill',
            ],
            fallback: '#sentHistorySearch',
            rootNode: listEl,
          };
        }
      }

      cardsEl.innerHTML = '';
      if (filteredItems.length === 0) {
        var emptyEl = document.createElement('div');
        emptyEl.className = 'gift-tracker-empty';
        emptyEl.textContent = 'No sent gifts match your filter.';
        cardsEl.appendChild(emptyEl);
        if (loadMoreContainer) {
          loadMoreContainer.classList.add('hidden');
        }
        lastSentHistoryRenderSignature = nextSignature;
        lastSentHistoryCardsEl = cardsEl;
        lastSentHistoryListEl = listEl;
        consumePendingGiftTrackerFocus(listEl);
        return true;
      }

      var cardsFragment =
        typeof document.createDocumentFragment === 'function'
          ? document.createDocumentFragment()
          : cardsEl;

      visibleItems.forEach(function (entry, idx) {
        var entryKey = getGiftHistoryEntryKey(entry, idx);
        var status = normalizePopupGiftStatus(entry.status);
        var statusLabel = GIFT_TRACKER_STATUS_LABELS[status] || 'Ordered';
        var validTrackingUrl = sanitizePopupHttpsUrl(entry.trackingUrl, 200);
        var noteText = String(entry.thankYouNote || '').trim();
        var isEditingNote = giftTrackerEditingNoteKey === entryKey;
        var isEditingTracking = giftTrackerEditingTrackingKey === entryKey;

        var card = document.createElement('article');
        card.className = 'sent-history-item gift-tracker-card';
        card.setAttribute('data-gift-key', entryKey);
        card.setAttribute('data-gift-status', status);

        // Top row: recipient + gift subtitle on left, occasion + date on right
        var topRow = document.createElement('div');
        topRow.className = 'gift-tracker-card-header';

        var titleCol = document.createElement('div');
        titleCol.className = 'gift-tracker-card-title-col';

        var recipientEl = document.createElement('h4');
        recipientEl.className = 'gift-tracker-recipient';
        recipientEl.textContent = entry.recipientName || 'Friend';
        titleCol.appendChild(recipientEl);

        var giftSubtitle = document.createElement('p');
        giftSubtitle.className = 'gift-tracker-subtitle';
        var historyIsNorthAmerica = isPopupNorthAmericaRegion(getCoreEngine());
        var rawGiftLabel = String(entry.giftName || '').trim();
        var rawBrandLabel = String(entry.brand || '').trim();
        var safeGiftLabel =
          !historyIsNorthAmerica && isUsFloralBrandLabel(rawGiftLabel) ? '' : rawGiftLabel;
        var safeBrandLabel =
          !historyIsNorthAmerica && isUsFloralBrandLabel(rawBrandLabel) ? '' : rawBrandLabel;
        var giftLabel = safeGiftLabel || 'Gift';
        giftSubtitle.textContent =
          safeBrandLabel && giftLabel.toLowerCase().indexOf(safeBrandLabel.toLowerCase()) === -1
            ? giftLabel + ' · ' + safeBrandLabel
            : giftLabel;
        titleCol.appendChild(giftSubtitle);
        topRow.appendChild(titleCol);

        var metaParts = [];
        if (entry.celebrationType) {
          metaParts.push(formatGiftOccasionLabel(entry.celebrationType));
        }
        var dateLabel = entry.eventDate
          ? formatShortLocalDate(entry.eventDate)
          : entry.timestamp
            ? formatShortLocalDate(entry.timestamp)
            : '';
        if (dateLabel) {
          metaParts.push(dateLabel);
        }
        if (metaParts.length > 0) {
          var metaEl = document.createElement('span');
          metaEl.className = 'gift-tracker-meta';
          metaEl.textContent = metaParts.join(' · ');
          topRow.appendChild(metaEl);
        }
        card.appendChild(topRow);

        // Middle row: clickable status pill on left, tracking link / + Add tracking on right
        var statusRow = document.createElement('div');
        statusRow.className = 'gift-tracker-status-row';

        var statusPill = document.createElement('button');
        statusPill.type = 'button';
        statusPill.className = 'gift-tracker-status-pill gift-tracker-status-pill--' + status;
        statusPill.setAttribute('data-status', status);
        statusPill.title = 'Click to update status';
        var prefixIcon = status === 'delivered' || status === 'thanked' ? '✓ ' : '';
        statusPill.textContent = prefixIcon + statusLabel;
        statusPill.addEventListener('click', async function () {
          var nextStatus = getNextPopupGiftStatus(status);
          statusPill.disabled = true;
          pendingGiftTrackerFocus = {
            candidates: [
              giftCardChildSelector(entryKey, '.gift-tracker-status-pill'),
              '.gift-tracker-status-pill',
              '#sentHistoryFilterChips button.active',
            ],
            fallback: '#sentHistorySearch',
            rootNode: listEl,
          };
          await persistGiftTrackerUpdate(
            entry,
            entryKey,
            { status: nextStatus },
            'Status updated to ' + (GIFT_TRACKER_STATUS_LABELS[nextStatus] || nextStatus)
          );
        });
        statusRow.appendChild(statusPill);

        var trackingWrap = document.createElement('div');
        trackingWrap.className = 'gift-tracker-tracking-actions';
        if (validTrackingUrl) {
          var trackLink = document.createElement('a');
          trackLink.className = 'gift-tracker-track-link';
          trackLink.href = validTrackingUrl;
          trackLink.target = '_blank';
          trackLink.rel = 'noopener noreferrer';
          trackLink.textContent = 'Track Order ↗';
          trackingWrap.appendChild(trackLink);

          var editTrackBtn = document.createElement('button');
          editTrackBtn.type = 'button';
          editTrackBtn.className = 'gift-tracker-inline-link gift-tracker-edit-tracking-btn';
          editTrackBtn.textContent = 'Edit';
          editTrackBtn.setAttribute('aria-label', 'Edit tracking URL');
          editTrackBtn.addEventListener('click', function () {
            var opening = !isEditingTracking;
            giftTrackerEditingTrackingKey = opening ? entryKey : null;
            pendingGiftTrackerFocus = {
              candidates: opening
                ? [giftCardChildSelector(entryKey, '.gift-tracker-tracking-input')]
                : [
                    giftCardChildSelector(entryKey, '.gift-tracker-edit-tracking-btn'),
                    giftCardChildSelector(entryKey, '.gift-tracker-add-tracking-btn'),
                    giftCardChildSelector(entryKey, '.gift-tracker-status-pill'),
                  ],
              fallback: '#sentHistorySearch',
              rootNode: listEl,
            };
            renderSentGiftsHistory(loadedGiftHistory);
          });
          trackingWrap.appendChild(editTrackBtn);
        } else {
          var addTrackBtn = document.createElement('button');
          addTrackBtn.type = 'button';
          addTrackBtn.className = 'gift-tracker-inline-link gift-tracker-add-tracking-btn';
          addTrackBtn.textContent = '+ Add tracking';
          addTrackBtn.addEventListener('click', function () {
            var opening = !isEditingTracking;
            giftTrackerEditingTrackingKey = opening ? entryKey : null;
            pendingGiftTrackerFocus = {
              candidates: opening
                ? [giftCardChildSelector(entryKey, '.gift-tracker-tracking-input')]
                : [
                    giftCardChildSelector(entryKey, '.gift-tracker-add-tracking-btn'),
                    giftCardChildSelector(entryKey, '.gift-tracker-edit-tracking-btn'),
                    giftCardChildSelector(entryKey, '.gift-tracker-status-pill'),
                  ],
              fallback: '#sentHistorySearch',
              rootNode: listEl,
            };
            renderSentGiftsHistory(loadedGiftHistory);
          });
          trackingWrap.appendChild(addTrackBtn);
        }
        statusRow.appendChild(trackingWrap);
        card.appendChild(statusRow);

        var trackErrorId =
          'gift-tracker-error-' + String(entryKey || idx).replace(/[^a-zA-Z0-9_-]/g, '-');
        var cardFeedbackEl = null;
        function ensureCardFeedbackEl() {
          if (cardFeedbackEl && cardFeedbackEl.parentNode === card) {
            return cardFeedbackEl;
          }
          cardFeedbackEl = document.createElement('div');
          cardFeedbackEl.id = trackErrorId;
          cardFeedbackEl.className = 'gift-tracker-feedback hidden';
          cardFeedbackEl.setAttribute('role', 'status');
          if (footerRow && footerRow.parentNode === card) {
            card.insertBefore(cardFeedbackEl, footerRow);
          } else {
            card.appendChild(cardFeedbackEl);
          }
          return cardFeedbackEl;
        }

        // Inline tracking URL editor
        if (isEditingTracking) {
          var trackEditor = document.createElement('div');
          trackEditor.className = 'gift-tracker-inline-editor gift-tracker-tracking-editor';

          var trackInput = document.createElement('input');
          trackInput.type = 'url';
          trackInput.id = trackErrorId + '-input';
          trackInput.className = 'gift-tracker-inline-input gift-tracker-tracking-input';
          trackInput.placeholder = 'https://carrier.example/track/123';
          trackInput.maxLength = 200;
          trackInput.value = validTrackingUrl || '';
          trackInput.setAttribute('aria-label', 'Order tracking HTTPS URL');
          trackInput.addEventListener('input', function () {
            if (trackInput.getAttribute('aria-invalid') === 'true') {
              var a11y = getA11yHelpers();
              if (a11y && typeof a11y.clearFieldValidationError === 'function') {
                a11y.clearFieldValidationError(trackInput, cardFeedbackEl);
              } else {
                trackInput.removeAttribute('aria-invalid');
                trackInput.removeAttribute('aria-describedby');
                if (cardFeedbackEl) {
                  cardFeedbackEl.textContent = '';
                  cardFeedbackEl.classList.add('hidden');
                }
              }
              if (
                giftTrackerFeedback &&
                giftTrackerFeedback.key === entryKey &&
                giftTrackerFeedback.isError
              ) {
                giftTrackerFeedback = null;
              }
            }
          });
          trackEditor.appendChild(trackInput);

          var trackEditorBtns = document.createElement('div');
          trackEditorBtns.className = 'gift-tracker-inline-editor-actions';

          var saveTrackBtn = document.createElement('button');
          saveTrackBtn.type = 'button';
          saveTrackBtn.className = 'gift-tracker-save-btn gift-tracker-save-tracking-btn';
          saveTrackBtn.textContent = 'Save';
          saveTrackBtn.addEventListener('click', async function () {
            var val = String(trackInput.value || '').trim();
            if (val && !sanitizePopupHttpsUrl(val, 200)) {
              var errMsg = 'Tracking link must be a valid https:// URL.';
              setGiftTrackerFeedback(entryKey, errMsg, true);
              var fbNode = ensureCardFeedbackEl();
              fbNode.className = 'gift-tracker-feedback gift-tracker-feedback--error';
              fbNode.setAttribute('role', 'alert');
              var a11y = getA11yHelpers();
              if (a11y && typeof a11y.setFieldValidationError === 'function') {
                a11y.setFieldValidationError(trackInput, fbNode, errMsg, {
                  errorId: trackErrorId,
                  role: 'alert',
                });
              } else {
                fbNode.id = trackErrorId;
                fbNode.textContent = errMsg;
                fbNode.classList.remove('hidden');
                trackInput.setAttribute('aria-invalid', 'true');
                trackInput.setAttribute('aria-describedby', trackErrorId);
                if (typeof trackInput.focus === 'function') trackInput.focus();
              }
              return;
            }
            giftTrackerEditingTrackingKey = null;
            pendingGiftTrackerFocus = {
              candidates: [
                giftCardChildSelector(entryKey, '.gift-tracker-edit-tracking-btn'),
                giftCardChildSelector(entryKey, '.gift-tracker-add-tracking-btn'),
                giftCardChildSelector(entryKey, '.gift-tracker-status-pill'),
              ],
              fallback: '#sentHistorySearch',
              rootNode: listEl,
            };
            await persistGiftTrackerUpdate(
              entry,
              entryKey,
              { trackingUrl: val },
              val ? 'Tracking link saved' : 'Tracking link removed'
            );
          });

          var cancelTrackBtn = document.createElement('button');
          cancelTrackBtn.type = 'button';
          cancelTrackBtn.className = 'gift-tracker-cancel-btn';
          cancelTrackBtn.textContent = 'Cancel';
          cancelTrackBtn.addEventListener('click', function () {
            giftTrackerEditingTrackingKey = null;
            if (
              giftTrackerFeedback &&
              giftTrackerFeedback.key === entryKey &&
              giftTrackerFeedback.isError
            ) {
              giftTrackerFeedback = null;
            }
            pendingGiftTrackerFocus = {
              candidates: [
                giftCardChildSelector(entryKey, '.gift-tracker-edit-tracking-btn'),
                giftCardChildSelector(entryKey, '.gift-tracker-add-tracking-btn'),
                giftCardChildSelector(entryKey, '.gift-tracker-status-pill'),
              ],
              fallback: '#sentHistorySearch',
              rootNode: listEl,
            };
            renderSentGiftsHistory(loadedGiftHistory);
          });

          trackEditorBtns.appendChild(saveTrackBtn);
          trackEditorBtns.appendChild(cancelTrackBtn);
          trackEditor.appendChild(trackEditorBtns);
          card.appendChild(trackEditor);
        }

        // Thank-you note box or inline editor
        if (isEditingNote) {
          var noteEditor = document.createElement('div');
          noteEditor.className = 'gift-tracker-inline-editor gift-tracker-note-editor';

          var noteInput = document.createElement('input');
          noteInput.type = 'text';
          noteInput.className = 'gift-tracker-inline-input gift-tracker-note-input';
          noteInput.placeholder = 'Add thank-you note (max 140 chars)...';
          noteInput.maxLength = 140;
          noteInput.value = noteText;
          noteInput.setAttribute('aria-label', 'Thank-you note');
          noteEditor.appendChild(noteInput);

          var noteEditorBtns = document.createElement('div');
          noteEditorBtns.className = 'gift-tracker-inline-editor-actions';

          var saveNoteBtn = document.createElement('button');
          saveNoteBtn.type = 'button';
          saveNoteBtn.className = 'gift-tracker-save-btn gift-tracker-save-note-btn';
          saveNoteBtn.textContent = 'Save';
          saveNoteBtn.addEventListener('click', async function () {
            var val = String(noteInput.value || '')
              .trim()
              .slice(0, 140);
            giftTrackerEditingNoteKey = null;
            pendingGiftTrackerFocus = {
              candidates: [
                giftCardChildSelector(entryKey, '.gift-tracker-edit-note-btn'),
                giftCardChildSelector(entryKey, '.gift-tracker-add-note-btn'),
                giftCardChildSelector(entryKey, '.gift-tracker-status-pill'),
              ],
              fallback: '#sentHistorySearch',
              rootNode: listEl,
            };
            await persistGiftTrackerUpdate(
              entry,
              entryKey,
              { thankYouNote: val },
              val ? 'Note saved' : 'Note cleared'
            );
          });

          var cancelNoteBtn = document.createElement('button');
          cancelNoteBtn.type = 'button';
          cancelNoteBtn.className = 'gift-tracker-cancel-btn';
          cancelNoteBtn.textContent = 'Cancel';
          cancelNoteBtn.addEventListener('click', function () {
            giftTrackerEditingNoteKey = null;
            pendingGiftTrackerFocus = {
              candidates: [
                giftCardChildSelector(entryKey, '.gift-tracker-edit-note-btn'),
                giftCardChildSelector(entryKey, '.gift-tracker-add-note-btn'),
                giftCardChildSelector(entryKey, '.gift-tracker-status-pill'),
              ],
              fallback: '#sentHistorySearch',
              rootNode: listEl,
            };
            renderSentGiftsHistory(loadedGiftHistory);
          });

          noteEditorBtns.appendChild(saveNoteBtn);
          noteEditorBtns.appendChild(cancelNoteBtn);
          noteEditor.appendChild(noteEditorBtns);
          card.appendChild(noteEditor);
        } else if (noteText) {
          var noteBox = document.createElement('div');
          noteBox.className = 'gift-tracker-note-box';

          var noteP = document.createElement('p');
          noteP.className = 'gift-tracker-note-text';
          noteP.textContent = '“' + noteText + '”';
          noteBox.appendChild(noteP);

          var editNoteBtn = document.createElement('button');
          editNoteBtn.type = 'button';
          editNoteBtn.className = 'gift-tracker-edit-note-btn';
          editNoteBtn.textContent = 'Edit';
          editNoteBtn.addEventListener('click', function () {
            giftTrackerEditingNoteKey = entryKey;
            pendingGiftTrackerFocus = {
              candidates: [giftCardChildSelector(entryKey, '.gift-tracker-note-input')],
              fallback: '#sentHistorySearch',
              rootNode: listEl,
            };
            renderSentGiftsHistory(loadedGiftHistory);
          });
          noteBox.appendChild(editNoteBtn);
          card.appendChild(noteBox);
        }

        // Inline confirmation / validation feedback
        if (giftTrackerFeedback && giftTrackerFeedback.key === entryKey) {
          var fbEl = document.createElement('div');
          fbEl.id = trackErrorId;
          fbEl.className =
            'gift-tracker-feedback' +
            (giftTrackerFeedback.isError ? ' gift-tracker-feedback--error' : '');
          fbEl.setAttribute('role', giftTrackerFeedback.isError ? 'alert' : 'status');
          fbEl.textContent = giftTrackerFeedback.message;
          cardFeedbackEl = fbEl;
          card.appendChild(fbEl);
        }

        // Footer row: Send Again + optional "+ Add thank-you note" + Undo
        var footerRow = document.createElement('div');
        footerRow.className = 'gift-tracker-card-footer';

        var leftActions = document.createElement('div');
        leftActions.className = 'gift-tracker-footer-left';

        var reorderUrl = buildGiftReorderUrl(entry);
        if (reorderUrl) {
          var sendAgainLink = document.createElement('a');
          sendAgainLink.className = 'gift-tracker-send-again-btn';
          sendAgainLink.href = reorderUrl;
          sendAgainLink.target = '_blank';
          sendAgainLink.rel = 'noopener noreferrer';
          sendAgainLink.textContent = 'Send Again';
          leftActions.appendChild(sendAgainLink);
        }

        if (!noteText && !isEditingNote) {
          var addNoteBtn = document.createElement('button');
          addNoteBtn.type = 'button';
          addNoteBtn.className = 'gift-tracker-inline-link gift-tracker-add-note-btn';
          addNoteBtn.textContent = '+ Add thank-you note';
          addNoteBtn.addEventListener('click', function () {
            giftTrackerEditingNoteKey = entryKey;
            pendingGiftTrackerFocus = {
              candidates: [giftCardChildSelector(entryKey, '.gift-tracker-note-input')],
              fallback: '#sentHistorySearch',
              rootNode: listEl,
            };
            renderSentGiftsHistory(loadedGiftHistory);
          });
          leftActions.appendChild(addNoteBtn);
        }

        footerRow.appendChild(leftActions);

        var undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'gift-tracker-undo-btn';
        undoBtn.textContent = 'Undo';
        undoBtn.addEventListener('click', async function () {
          undoBtn.disabled = true;
          try {
            var storage = getStorage();
            if (storage && typeof storage.undoCelebrationSent === 'function') {
              await storage.undoCelebrationSent(entry, { interactive: false });
            } else if (storage && typeof storage.undoGiftSent === 'function') {
              await storage.undoGiftSent(entry);
            }
            await refreshGiftHistory();
            syncToolbarBadge(currentSettings);
            renderCelebrationsPage();
            restorePopupFocus(
              [
                '.gift-tracker-status-pill',
                '.celebration-card .card-accordion-trigger',
                '#sentHistorySearch',
              ],
              '#syncAllEventsBtn'
            );
          } catch (err) {
            capturePopupError('undoGiftSent', err);
            undoBtn.disabled = false;
          }
        });
        footerRow.appendChild(undoBtn);

        card.appendChild(footerRow);
        cardsFragment.appendChild(card);
      });

      if (cardsFragment !== cardsEl) {
        cardsEl.appendChild(cardsFragment);
      }

      if (loadMoreContainer && loadMoreBtn) {
        if (filteredItems.length > visibleItems.length) {
          var remaining = filteredItems.length - visibleItems.length;
          var nextCount = Math.min(SENT_HISTORY_PAGE_SIZE, remaining);
          loadMoreBtn.textContent = 'Show more (+' + nextCount + ' of ' + remaining + ')';
          loadMoreContainer.classList.remove('hidden');
        } else {
          loadMoreContainer.classList.add('hidden');
        }
      }

      lastSentHistoryRenderSignature = nextSignature;
      lastSentHistoryCardsEl = cardsEl;
      lastSentHistoryListEl = listEl;
      if (!pendingGiftTrackerFocus && autoCapturedGiftFocus) {
        pendingGiftTrackerFocus = autoCapturedGiftFocus;
      }
      consumePendingGiftTrackerFocus(listEl);
      return true;
    }

    function getCelebrationItemKey(item) {
      if (!item) return '';
      if (item.id) return String(item.id);
      return (
        String(item.recipientName || 'Friend') + '::' + String(item.date || item.eventDate || '')
      );
    }

    function setExpandedCelebrationId(id, subTab) {
      var nextId = id ? String(id) : null;
      if (nextId !== expandedCelebrationId) {
        lastAutoBudgetCardKey = null;
      }
      expandedCelebrationId = nextId;
      if (subTab === 'greeting' || subTab === 'gifts') {
        expandedCardSubTab = subTab;
      }
    }

    function resolvePopupBudgetFilterFromTargetBudget(targetBudget) {
      var storage = getStorage();
      if (storage && typeof storage.resolveBudgetFilterFromTargetBudget === 'function') {
        return storage.resolveBudgetFilterFromTargetBudget(targetBudget);
      }
      if (targetBudget === null || targetBudget === undefined || targetBudget === '') return 'all';
      if (typeof targetBudget === 'string') {
        var norm = targetBudget.trim().toLowerCase();
        if (
          norm === 'under_30' ||
          norm === 'under_60' ||
          norm === 'under_90' ||
          norm === '90_to_110' ||
          norm === '110_plus' ||
          norm === '75_plus' ||
          norm === '80_plus'
        ) {
          return norm;
        }
        var numStr = norm.replace(/[$,\s]/g, '');
        if (/^\d+(?:\.\d{1,2})?$/.test(numStr)) {
          targetBudget = Number(numStr);
        } else {
          return 'all';
        }
      }
      if (typeof targetBudget === 'number' && isFinite(targetBudget) && targetBudget > 0) {
        if (targetBudget <= 30) return 'under_30';
        if (targetBudget <= 60) return 'under_60';
        if (targetBudget >= 80) return '80_plus';
      }
      return 'all';
    }

    function applyRecipientTargetBudgetIfNeeded(cardKey, recipientName) {
      if (!cardKey || cardKey === lastAutoBudgetCardKey) return;
      lastAutoBudgetCardKey = cardKey;
      var profile = getLoadedRecipientProfile(recipientName);
      if (!profile || profile.targetBudget === undefined || profile.targetBudget === null) return;
      var mapped = resolvePopupBudgetFilterFromTargetBudget(profile.targetBudget);
      if (mapped && mapped !== 'all') {
        activeBudgetFilter = mapped;
      }
    }

    function getExpandedCelebrationId() {
      return expandedCelebrationId;
    }

    function clearBudgetBarIdsInCard(cardEl) {
      if (!cardEl || typeof cardEl.querySelector !== 'function') return;
      var oldBar = cardEl.querySelector('.popup-budget-bar');
      if (oldBar && oldBar.id === 'popupBudgetFilterBar') {
        oldBar.removeAttribute('id');
        oldBar.id = '';
      }
      var oldSort = cardEl.querySelector('.popup-sort-select');
      if (oldSort && oldSort.id === 'popupSortSelect') {
        oldSort.removeAttribute('id');
        oldSort.id = '';
      }
    }

    function buildInlineBudgetFilterBar(assignGlobalIds, options) {
      var opts = options || {};
      var core = getCoreEngine();
      var currentBudget = getActiveBudgetFilter();
      var budgetTiers =
        core && typeof core.getAvailableBudgetTiers === 'function'
          ? core.getAvailableBudgetTiers({ region: opts.region || activeRegion || 'US' })
          : null;

      if (
        budgetTiers &&
        !budgetTiers.isNorthAmerica &&
        !budgetTiers.hasAnyGift &&
        currentBudget === 'all'
      ) {
        return null;
      }

      var bar = document.createElement('div');
      bar.className = 'popup-budget-bar';
      if (assignGlobalIds) {
        bar.id = 'popupBudgetFilterBar';
      }
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Filter gifts by budget');

      var chipsWrap = document.createElement('div');
      chipsWrap.className = 'popup-budget-chips';

      var budgetOptions =
        core && typeof core.getActiveBudgetPresets === 'function'
          ? core.getActiveBudgetPresets({
              region: opts.region || activeRegion || 'US',
              activeBudget: currentBudget,
              surface: 'popup',
            })
          : [
              { value: 'all', label: 'All' },
              { value: 'under_90', label: 'Under $90' },
              { value: '90_to_110', label: '$90-$110' },
              { value: '110_plus', label: '$110+' },
            ];
      budgetOptions.forEach(function (opt) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'popup-budget-chip' + (opt.value === currentBudget ? ' active' : '');
        chip.dataset.budget = opt.value;
        chip.setAttribute('aria-pressed', opt.value === currentBudget ? 'true' : 'false');
        chip.textContent = opt.label;
        chip.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          setBudgetFilter(opt.value);
        });
        chipsWrap.appendChild(chip);
      });

      var sortSelect = document.createElement('select');
      sortSelect.className = 'popup-sort-select';
      if (assignGlobalIds) {
        sortSelect.id = 'popupSortSelect';
      }
      sortSelect.setAttribute('aria-label', 'Sort gifts');
      var sortOptions = [
        { value: 'recommended', label: 'Best Match' },
        { value: 'price_asc', label: 'Price: Low → High' },
        { value: 'price_desc', label: 'Price: High → Low' },
      ];
      var currentSort = getActiveSortOrder();
      sortOptions.forEach(function (opt) {
        var optionEl = document.createElement('option');
        optionEl.value = opt.value;
        optionEl.textContent = opt.label;
        if (opt.value === currentSort) optionEl.selected = true;
        sortSelect.appendChild(optionEl);
      });
      sortSelect.value = currentSort;
      sortSelect.addEventListener('change', function (e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        setSortOrder(sortSelect.value || 'recommended');
      });

      bar.appendChild(chipsWrap);
      bar.appendChild(sortSelect);
      return { bar: bar, sortSelect: sortSelect };
    }

    function renderCelebrationCard(item, container) {
      var core = getCoreEngine();
      var recipientName = item.recipientName || 'Friend';
      var celebrationType = item.celebrationType || 'birthday';
      var occasionCategory =
        item.occasionCategory ||
        (core.resolveOccasionCategory
          ? core.resolveOccasionCategory(celebrationType, item.rawTitle || item.title)
          : celebrationType);

      var eventDate = item.date || item.eventDate || '';
      var fallbackMilestoneMeta =
        item.milestoneNumber === undefined &&
        item.milestoneLabel === undefined &&
        core &&
        typeof core.extractMilestoneMetadata === 'function'
          ? core.extractMilestoneMetadata(
              item.rawTitle || item.title || '',
              item.description || '',
              celebrationType,
              eventDate
            )
          : null;
      var milestoneNumber =
        item.milestoneNumber !== undefined
          ? item.milestoneNumber
          : fallbackMilestoneMeta
            ? fallbackMilestoneMeta.milestoneNumber
            : null;
      var milestoneLabel =
        item.milestoneLabel !== undefined
          ? item.milestoneLabel
          : fallbackMilestoneMeta
            ? fallbackMilestoneMeta.milestoneLabel
            : null;
      var isMilestone =
        typeof item.isMilestone === 'boolean'
          ? item.isMilestone
          : Boolean(fallbackMilestoneMeta && fallbackMilestoneMeta.isMilestone);
      var sentRecord = resolveItemGiftSentRecord(item);
      var isGiftSent = Boolean(sentRecord);

      var region = getActiveRegion();
      var surfaceInfo =
        core && typeof core.getPartnersForSurface === 'function'
          ? core.getPartnersForSurface({ region: region })
          : { isNorthAmerica: true, digitalGiftCards: [], floralNotice: 'US & Canada delivery' };
      var digitalPartners = surfaceInfo.digitalGiftCards || [];
      var addresslessPartners =
        core && typeof core.getAddresslessPartners === 'function'
          ? core.getAddresslessPartners({ region: region })
          : [];
      var addresslessPartner = addresslessPartners.length > 0 ? addresslessPartners[0] : null;
      var policyEvaluatedAtMs = Date.now();
      var baseNowDate =
        item.now instanceof Date && !isNaN(item.now.getTime())
          ? item.now
          : item.now !== undefined && item.now !== null && item.now !== ''
            ? new Date(item.now)
            : null;
      if (baseNowDate && isNaN(baseNowDate.getTime())) {
        baseNowDate = null;
      }

      function getCurrentPolicyNow() {
        if (baseNowDate) {
          var elapsed = Math.max(0, Date.now() - policyEvaluatedAtMs);
          return new Date(baseNowDate.getTime() + elapsed);
        }
        return new Date();
      }

      function evaluateCardDeliveryPolicy(targetDate, nowOverride) {
        var effectiveNow = nowOverride || (baseNowDate ? baseNowDate : undefined);
        if (core && typeof core.evaluateDeliveryPolicy === 'function') {
          return core.evaluateDeliveryPolicy({
            eventDate: targetDate,
            region: region,
            now: effectiveNow,
          });
        }
        return {
          region: region,
          isNorthAmerica: surfaceInfo.isNorthAmerica,
          scopeAndFeeNotice: 'US & Canada local florist delivery · Service fee applies at checkout',
          eventDate: targetDate || '',
          holidayName: null,
          isBlockedDate: false,
          suggestedDeliveryDate: targetDate || '',
          alternativeDates: [],
          cutoffStatus: 'unknown',
          cutoffNotice:
            'Same-day delivery available Mon–Fri before 3:00 PM & Sat before 2:00 PM recipient time',
          minutesUntilCutoff: null,
          cutoffCountdownLabel: '',
          isPastCutoff: false,
          recommendDigitalGiftCard: !surfaceInfo.isNorthAmerica,
          digitalFallbackCta: 'Delivering outside US or Canada? Switch to digital gift cards',
        };
      }

      var baseDeliveryPolicy = evaluateCardDeliveryPolicy(eventDate);
      var selectedDeliveryDate =
        baseDeliveryPolicy &&
        baseDeliveryPolicy.isBlockedDate &&
        baseDeliveryPolicy.suggestedDeliveryDate
          ? baseDeliveryPolicy.suggestedDeliveryDate
          : baseDeliveryPolicy && baseDeliveryPolicy.eventDate
            ? baseDeliveryPolicy.eventDate
            : '';
      var deliveryPolicy =
        selectedDeliveryDate &&
        selectedDeliveryDate !== (baseDeliveryPolicy && baseDeliveryPolicy.eventDate)
          ? evaluateCardDeliveryPolicy(selectedDeliveryDate)
          : baseDeliveryPolicy;
      var deliveryDateForUrls = selectedDeliveryDate || undefined;

      // Connect suggestedBrandId and suggestedAmount from storage.js to pre-select partner & tier
      var resolvedSuggested =
        item.suggestedBrandId && core && typeof core.getPartnerById === 'function'
          ? core.getPartnerById(item.suggestedBrandId)
          : null;
      var isSuggestedEnabled =
        resolvedSuggested &&
        core &&
        typeof core.isPartnerEnabled === 'function' &&
        core.isPartnerEnabled(resolvedSuggested);
      var selectedBrandId = isSuggestedEnabled
        ? resolvedSuggested.id
        : digitalPartners.length > 0
          ? digitalPartners[0].id
          : 'floristone';
      var standardAmounts =
        core && Array.isArray(core.STANDARD_AMOUNTS) ? core.STANDARD_AMOUNTS : [15, 25, 50, 100];
      var selectedAmount =
        typeof item.suggestedAmount === 'number' &&
        standardAmounts.indexOf(item.suggestedAmount) !== -1
          ? item.suggestedAmount
          : (core && core.DEFAULT_GIFT_CARD_AMOUNT) || 25;

      var itemKey = getCelebrationItemKey(item);
      var snoozeRecord = !isGiftSent ? getCelebrationSnoozeRecord(item) : null;
      var isSnoozedCard = Boolean(snoozeRecord);
      var isOverdueCard = !isGiftSent && !isSnoozedCard && isCelebrationOverdue(item);
      var overdueDaysCount = isOverdueCard ? getCelebrationOverdueDays(item) : 0;
      var isExpanded =
        !isGiftSent && expandedCelebrationId !== null && expandedCelebrationId === itemKey;
      var panelId = 'celebration-panel-' + String(itemKey).replace(/[^a-zA-Z0-9_-]/g, '_');

      var card = document.createElement('article');
      card.className =
        'celebration-card' +
        (isGiftSent ? ' celebration-card--sent' : '') +
        (isOverdueCard ? ' celebration-card--overdue' : '') +
        (isSnoozedCard ? ' celebration-card--snoozed' : '') +
        (isExpanded ? ' celebration-card--expanded' : '');
      card.dataset.id = item.id || '';
      card.dataset.itemKey = itemKey;
      card.dataset.suggestedBrand = selectedBrandId;
      card.dataset.selectedAmount = String(selectedAmount);
      card.dataset.giftSent = isGiftSent ? 'true' : 'false';
      card.dataset.overdue = isOverdueCard ? 'true' : 'false';
      card.dataset.snoozed = isSnoozedCard ? 'true' : 'false';

      // Card Top / Header
      var recipientInfo = document.createElement(isGiftSent ? 'div' : 'span');
      recipientInfo.className = 'card-recipient-info';
      var nameEl = document.createElement(isGiftSent ? 'h3' : 'span');
      if (!isGiftSent) {
        nameEl.className = 'card-recipient-name';
      }
      nameEl.textContent = recipientName;
      var dateSpan = document.createElement('span');
      dateSpan.className = 'card-date' + (isOverdueCard ? ' card-date--overdue' : '');
      var dateText = formatCelebrationDateLabel(item, item.now);
      if (isOverdueCard && dateText.indexOf('day') === -1) {
        var overdueText = overdueDaysCount === 1 ? '1 day ago' : overdueDaysCount + ' days ago';
        dateText = dateText === 'Date unavailable' ? overdueText : dateText + ' · ' + overdueText;
      }
      if (isSnoozedCard && snoozeRecord) {
        dateText += ' · Snoozed until ' + formatSnoozeWakeLabel(snoozeRecord);
      } else if (item.calendarName) {
        dateText += ' · ' + item.calendarName;
      }
      dateSpan.textContent = dateText;
      recipientInfo.appendChild(nameEl);

      var cardInitialProfile = getLoadedRecipientProfile(recipientName);
      var cardHeaderCustomLeadPill = document.createElement('span');
      cardHeaderCustomLeadPill.className = 'card-custom-reminders-pill hidden';
      function syncCardHeaderCustomLeadPill(daysArr) {
        if (Array.isArray(daysArr) && daysArr.length > 0) {
          var labels = daysArr.map(function (d) {
            return d === 0 ? 'Same day' : d + 'd';
          });
          setIconText(cardHeaderCustomLeadPill, '🔔', labels.join(', '));
          cardHeaderCustomLeadPill.classList.remove('hidden');
        } else {
          cardHeaderCustomLeadPill.classList.add('hidden');
        }
      }
      syncCardHeaderCustomLeadPill(cardInitialProfile && cardInitialProfile.reminderDays);

      if (isGiftSent) {
        recipientInfo.appendChild(dateSpan);
        recipientInfo.appendChild(cardHeaderCustomLeadPill);
      }

      var typeBadge = document.createElement('span');
      if (isGiftSent) {
        typeBadge.className = 'badge-tag gift-sent-pill';
        setIconText(typeBadge, '✓', 'Gift Sent');
      } else {
        var badgeInfo = formatCelebrationTypeBadge(
          celebrationType,
          occasionCategory,
          milestoneLabel
        );
        typeBadge.className = 'badge-tag ' + badgeInfo.className;
        var badgeSpaceIdx = badgeInfo.label.indexOf(' ');
        if (badgeSpaceIdx !== -1) {
          setIconText(
            typeBadge,
            badgeInfo.label.slice(0, badgeSpaceIdx),
            badgeInfo.label.slice(badgeSpaceIdx + 1)
          );
        } else {
          typeBadge.textContent = badgeInfo.label;
        }
      }

      var dismissTitle = item.rawTitle || item.title || recipientName;
      var dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'card-dismiss-btn';
      dismissBtn.dataset.action = 'dismiss';
      dismissBtn.textContent = '×';
      dismissBtn.title = 'Hide in Yearly (not a celebration)';
      dismissBtn.setAttribute('aria-label', 'Dismiss ' + dismissTitle);
      dismissBtn.addEventListener('click', function (e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        handleDismissCelebration(item);
      });

      if (isGiftSent) {
        var topRow = document.createElement('div');
        topRow.className = 'card-top';
        var topActions = document.createElement('div');
        topActions.className = 'card-top-actions';
        topActions.appendChild(typeBadge);
        topActions.appendChild(dismissBtn);
        topRow.appendChild(recipientInfo);
        topRow.appendChild(topActions);
        card.appendChild(topRow);

        var sentBar = document.createElement('div');
        sentBar.className = 'gift-sent-bar';

        var sentBarText = document.createElement('p');
        sentBarText.className = 'gift-sent-bar-text';
        var pausedLabel = getPausedRemindersLabel();
        var giftDetail = (sentRecord && (sentRecord.giftName || sentRecord.brand)) || '';
        sentBarText.textContent = giftDetail ? pausedLabel + ' · ' + giftDetail : pausedLabel;

        var undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'btn-undo-sent';
        undoBtn.dataset.action = 'undo-sent';
        undoBtn.textContent = 'Undo Sent';
        undoBtn.setAttribute('aria-label', 'Undo sent for ' + recipientName);
        undoBtn.addEventListener('click', async function (e) {
          e.stopPropagation();
          undoBtn.disabled = true;
          undoBtn.textContent = 'Undoing...';
          try {
            var storage = getStorage();
            if (storage && typeof storage.undoCelebrationSent === 'function') {
              await storage.undoCelebrationSent(item, { interactive: false });
            } else if (storage && typeof storage.undoGiftSent === 'function') {
              await storage.undoGiftSent(item);
            }
            item.giftSent = false;
            item.giftSentRecord = null;
            invalidateCelebrationLookupCache();
            await refreshGiftHistory();
            syncToolbarBadge(currentSettings);
            renderCelebrationsPage();
          } catch (err) {
            capturePopupError('undoSentCard', err);
            undoBtn.disabled = false;
            undoBtn.textContent = 'Undo Sent';
          }
        });

        sentBar.appendChild(sentBarText);
        sentBar.appendChild(undoBtn);
        card.appendChild(sentBar);

        container.appendChild(card);
        return card;
      }

      // Upcoming celebration: Two-Row Stacked Accordion Header
      var accordionHeader = document.createElement('div');
      accordionHeader.className = 'card-accordion-header';

      var accordionHeading = document.createElement('h3');
      accordionHeading.className = 'card-accordion-heading';

      var accordionTrigger = document.createElement('button');
      accordionTrigger.type = 'button';
      accordionTrigger.className = 'card-accordion-trigger';
      accordionTrigger.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
      accordionTrigger.setAttribute('aria-controls', panelId);

      var topRight = document.createElement('span');
      topRight.className = 'card-top-right';

      var chevronSpan = document.createElement('span');
      chevronSpan.className = 'card-accordion-chevron';
      chevronSpan.setAttribute('aria-hidden', 'true');
      topRight.appendChild(chevronSpan);

      accordionTrigger.appendChild(recipientInfo);
      accordionTrigger.appendChild(topRight);

      accordionHeading.appendChild(accordionTrigger);
      accordionHeader.appendChild(accordionHeading);

      var headerActions = document.createElement('div');
      headerActions.className = 'card-header-actions';

      var snoozePopover = null;
      if (isSnoozedCard) {
        var unsnoozeBtn = document.createElement('button');
        unsnoozeBtn.type = 'button';
        unsnoozeBtn.className = 'btn-unsnooze-card';
        unsnoozeBtn.dataset.action = 'unsnooze';
        unsnoozeBtn.textContent = 'Unsnooze';
        unsnoozeBtn.setAttribute('aria-label', 'Unsnooze ' + recipientName);
        unsnoozeBtn.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          handleUnsnoozeCelebration(item);
        });
        headerActions.appendChild(unsnoozeBtn);
      } else {
        var snoozePopoverId = panelId + '-snooze-popover';
        var snoozeBtn = document.createElement('button');
        snoozeBtn.type = 'button';
        snoozeBtn.className = 'card-snooze-btn';
        snoozeBtn.dataset.action = 'snooze';
        snoozeBtn.textContent = '⏰';
        snoozeBtn.title = 'Snooze reminder';
        snoozeBtn.setAttribute('aria-label', 'Snooze ' + dismissTitle);
        snoozeBtn.setAttribute('aria-haspopup', 'dialog');
        snoozeBtn.setAttribute('aria-controls', snoozePopoverId);
        snoozeBtn.setAttribute(
          'aria-expanded',
          openSnoozePopoverKey === itemKey ? 'true' : 'false'
        );

        snoozePopover = document.createElement('div');
        snoozePopover.id = snoozePopoverId;
        snoozePopover.className =
          'card-snooze-popover' + (openSnoozePopoverKey === itemKey ? '' : ' hidden');
        snoozePopover.setAttribute('role', 'dialog');
        snoozePopover.setAttribute('aria-label', 'Snooze options for ' + recipientName);

        var popoverTitle = document.createElement('div');
        popoverTitle.className = 'snooze-popover-title';
        popoverTitle.textContent = 'Snooze reminder until...';
        snoozePopover.appendChild(popoverTitle);

        var alertHourForSnooze =
          currentSettings && typeof currentSettings.alertHour === 'number'
            ? currentSettings.alertHour
            : 11;

        var presetRow = document.createElement('div');
        presetRow.className = 'snooze-preset-row';

        var tonightBtn = document.createElement('button');
        tonightBtn.type = 'button';
        tonightBtn.className = 'snooze-option-btn';
        tonightBtn.dataset.snoozePreset = 'tonight';
        tonightBtn.setAttribute('data-snooze-preset', 'tonight');
        tonightBtn.textContent = 'Tonight · 7:00 PM';
        tonightBtn.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          handleSnoozeCelebration(item, 'tonight');
        });

        var tomorrowBtn = document.createElement('button');
        tomorrowBtn.type = 'button';
        tomorrowBtn.className = 'snooze-option-btn';
        tomorrowBtn.dataset.snoozePreset = 'tomorrow';
        tomorrowBtn.setAttribute('data-snooze-preset', 'tomorrow');
        tomorrowBtn.textContent = 'Tomorrow · ' + formatAlertHourShort(alertHourForSnooze);
        tomorrowBtn.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          handleSnoozeCelebration(item, 'tomorrow');
        });

        var customToggleBtn = document.createElement('button');
        customToggleBtn.type = 'button';
        customToggleBtn.className = 'snooze-option-btn snooze-option-btn--custom';
        customToggleBtn.dataset.snoozePreset = 'custom';
        customToggleBtn.setAttribute('data-snooze-preset', 'custom');
        customToggleBtn.textContent = 'Custom Date...';

        presetRow.appendChild(tonightBtn);
        presetRow.appendChild(tomorrowBtn);
        presetRow.appendChild(customToggleBtn);
        snoozePopover.appendChild(presetRow);

        var customRow = document.createElement('div');
        customRow.className = 'snooze-custom-date-row hidden';

        var customDateInput = document.createElement('input');
        customDateInput.type = 'date';
        customDateInput.className = 'snooze-custom-date-input';
        customDateInput.setAttribute('aria-label', 'Custom snooze date for ' + recipientName);
        var defaultCustomDate = new Date();
        defaultCustomDate.setDate(defaultCustomDate.getDate() + 2);
        var padCustom = function (n) {
          return n < 10 ? '0' + n : String(n);
        };
        customDateInput.value =
          defaultCustomDate.getFullYear() +
          '-' +
          padCustom(defaultCustomDate.getMonth() + 1) +
          '-' +
          padCustom(defaultCustomDate.getDate());

        var customApplyBtn = document.createElement('button');
        customApplyBtn.type = 'button';
        customApplyBtn.className = 'btn-snooze-custom-apply';
        customApplyBtn.dataset.action = 'snooze-custom-apply';
        customApplyBtn.textContent = 'Set';
        customApplyBtn.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          if (customDateInput.value) {
            handleSnoozeCelebration(item, 'custom', customDateInput.value);
          }
        });

        customToggleBtn.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          customRow.classList.remove('hidden');
          if (typeof customDateInput.focus === 'function') {
            customDateInput.focus();
          }
        });

        customRow.appendChild(customDateInput);
        customRow.appendChild(customApplyBtn);
        snoozePopover.appendChild(customRow);

        function closeAllSnoozePopovers(exceptPopover, exceptBtn) {
          if (typeof document === 'undefined') return;
          var allPopovers = document.querySelectorAll('.card-snooze-popover');
          for (var pi = 0; pi < allPopovers.length; pi++) {
            if (allPopovers[pi] !== exceptPopover) {
              allPopovers[pi].classList.add('hidden');
              var siblingCustomRow =
                typeof allPopovers[pi].querySelector === 'function'
                  ? allPopovers[pi].querySelector('.snooze-custom-date-row')
                  : null;
              if (siblingCustomRow) {
                siblingCustomRow.classList.add('hidden');
              }
            }
          }
          var allSnoozeBtns = document.querySelectorAll('.card-snooze-btn');
          for (var bi = 0; bi < allSnoozeBtns.length; bi++) {
            if (allSnoozeBtns[bi] !== exceptBtn) {
              allSnoozeBtns[bi].setAttribute('aria-expanded', 'false');
            }
          }
        }

        function closeSnoozePopover(restoreFocus) {
          openSnoozePopoverKey = null;
          snoozePopover.classList.add('hidden');
          customRow.classList.add('hidden');
          snoozeBtn.setAttribute('aria-expanded', 'false');
          if (restoreFocus && typeof snoozeBtn.focus === 'function') {
            snoozeBtn.focus();
          }
        }

        function focusFirstSnoozeControl() {
          var a11y = getA11yHelpers();
          var target = null;
          if (a11y && typeof a11y.isElementFocusable === 'function') {
            if (a11y.isElementFocusable(tonightBtn)) {
              target = tonightBtn;
            } else if (typeof snoozePopover.querySelectorAll === 'function') {
              var candidates = snoozePopover.querySelectorAll('button, input, [tabindex]');
              for (var fi = 0; fi < candidates.length; fi++) {
                if (a11y.isElementFocusable(candidates[fi])) {
                  target = candidates[fi];
                  break;
                }
              }
            }
          } else if (typeof tonightBtn.focus === 'function') {
            target = tonightBtn;
          }
          if (target && typeof target.focus === 'function') {
            target.focus();
          }
        }

        snoozePopover.addEventListener('keydown', function (e) {
          if (!e || (e.key !== 'Escape' && e.key !== 'Esc')) return;
          if (snoozePopover.classList.contains('hidden')) return;
          if (typeof e.preventDefault === 'function') e.preventDefault();
          if (typeof e.stopPropagation === 'function') e.stopPropagation();
          closeSnoozePopover(true);
        });

        snoozeBtn.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          var isOpening = snoozePopover.classList.contains('hidden');
          closeAllSnoozePopovers(snoozePopover, snoozeBtn);
          if (isOpening) {
            openSnoozePopoverKey = itemKey;
            customRow.classList.add('hidden');
            snoozePopover.classList.remove('hidden');
            snoozeBtn.setAttribute('aria-expanded', 'true');
            focusFirstSnoozeControl();
          } else {
            closeSnoozePopover(false);
          }
        });

        headerActions.appendChild(snoozeBtn);
      }

      var openInlineEditFromHeader = null;
      if (!item.isReadOnly) {
        var headerEditBtn = document.createElement('button');
        headerEditBtn.type = 'button';
        headerEditBtn.className = 'card-edit-btn';
        headerEditBtn.dataset.action = 'edit-event';
        headerEditBtn.textContent = '✎';
        headerEditBtn.title = 'Edit celebration';
        headerEditBtn.setAttribute('aria-label', 'Edit ' + dismissTitle);
        headerEditBtn.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          if (!card.classList.contains('celebration-card--expanded')) {
            toggleAccordion();
          }
          if (typeof openInlineEditFromHeader === 'function') {
            openInlineEditFromHeader(headerEditBtn);
          }
        });
        headerActions.appendChild(headerEditBtn);
      }

      headerActions.appendChild(dismissBtn);
      accordionHeader.appendChild(headerActions);

      // Row 2: Date subline, occasion/overdue pill, milestone pill, and custom reminders pill
      var headerMetaRow = document.createElement('div');
      headerMetaRow.className = 'card-header-meta-row';
      headerMetaRow.appendChild(dateSpan);

      if (isOverdueCard) {
        var overdueBadge = document.createElement('span');
        overdueBadge.className = 'badge-tag overdue-pill';
        overdueBadge.textContent =
          overdueDaysCount === 1 ? '1 day ago' : overdueDaysCount + ' days ago';
        headerMetaRow.appendChild(overdueBadge);
      } else {
        headerMetaRow.appendChild(typeBadge);
      }

      if (isMilestone && !isOverdueCard) {
        var milestonePill = document.createElement('span');
        milestonePill.className = 'badge-tag milestone milestone-pill';
        setIconText(milestonePill, '✨', 'Milestone');
        headerMetaRow.appendChild(milestonePill);
      }

      headerMetaRow.appendChild(cardHeaderCustomLeadPill);
      headerMetaRow.addEventListener('click', function () {
        toggleAccordion();
      });
      accordionHeader.appendChild(headerMetaRow);

      card.appendChild(accordionHeader);
      if (snoozePopover) {
        card.appendChild(snoozePopover);
      }

      var accordionPanel = document.createElement('div');
      accordionPanel.id = panelId;
      accordionPanel.className = 'card-accordion-panel' + (isExpanded ? '' : ' hidden');
      card.appendChild(accordionPanel);

      var panelMounted = false;
      var mountedBudgetFilter = null;
      var syncCardSubTabsFn = null;
      var inlineBudgetRefs = null;

      function ensurePanelMounted() {
        if (panelMounted) return;
        panelMounted = true;
        applyRecipientTargetBudgetIfNeeded(itemKey, recipientName);
        mountedBudgetFilter = getActiveBudgetFilter();

        var subtabsBar = document.createElement('div');
        subtabsBar.className = 'card-subtabs';
        subtabsBar.setAttribute('role', 'tablist');
        subtabsBar.setAttribute('aria-label', 'Celebration options');

        var greetingTabBtn = document.createElement('button');
        greetingTabBtn.id = panelId + '-tab-greeting';
        greetingTabBtn.type = 'button';
        greetingTabBtn.className = 'card-subtab-btn';
        greetingTabBtn.dataset.subtab = 'greeting';
        greetingTabBtn.setAttribute('role', 'tab');
        greetingTabBtn.setAttribute('aria-controls', panelId + '-greeting');
        greetingTabBtn.textContent = 'Greeting';

        var giftsTabBtn = document.createElement('button');
        giftsTabBtn.id = panelId + '-tab-gifts';
        giftsTabBtn.type = 'button';
        giftsTabBtn.className = 'card-subtab-btn';
        giftsTabBtn.dataset.subtab = 'gifts';
        giftsTabBtn.setAttribute('role', 'tab');
        giftsTabBtn.setAttribute('aria-controls', panelId + '-gifts');
        giftsTabBtn.textContent = 'Gifts';

        subtabsBar.appendChild(greetingTabBtn);
        subtabsBar.appendChild(giftsTabBtn);

        var greetingSubPanel = document.createElement('div');
        greetingSubPanel.id = panelId + '-greeting';
        greetingSubPanel.className = 'card-subtab-panel';
        greetingSubPanel.dataset.subtabPanel = 'greeting';
        greetingSubPanel.setAttribute('role', 'tabpanel');
        greetingSubPanel.setAttribute('aria-labelledby', greetingTabBtn.id);

        var giftsSubPanel = document.createElement('div');
        giftsSubPanel.id = panelId + '-gifts';
        giftsSubPanel.className = 'card-subtab-panel hidden';
        giftsSubPanel.dataset.subtabPanel = 'gifts';
        giftsSubPanel.setAttribute('role', 'tabpanel');
        giftsSubPanel.setAttribute('aria-labelledby', giftsTabBtn.id);

        var subtabsController = null;
        var compositeCtrlApi = getAriaCompositeController();

        function applyCardSubTabPanels(nextTab) {
          expandedCardSubTab = nextTab;
          if (nextTab === 'gifts') {
            if (mountedBudgetFilter !== getActiveBudgetFilter()) {
              renderCelebrationsPage();
              return;
            }
            giftsSubPanel.classList.remove('hidden');
            greetingSubPanel.classList.add('hidden');
          } else {
            greetingSubPanel.classList.remove('hidden');
            giftsSubPanel.classList.add('hidden');
          }
        }

        if (compositeCtrlApi && typeof compositeCtrlApi.createCompositeController === 'function') {
          subtabsController = compositeCtrlApi.createCompositeController({
            container: subtabsBar,
            mode: 'tablist',
            items: [greetingTabBtn, giftsTabBtn],
            panels: [greetingSubPanel, giftsSubPanel],
            idPrefix: panelId + '-subtab',
            stopPropagation: true,
            onSelect: function (selectedBtn) {
              var nextTab =
                selectedBtn && selectedBtn.dataset && selectedBtn.dataset.subtab === 'gifts'
                  ? 'gifts'
                  : 'greeting';
              applyCardSubTabPanels(nextTab);
            },
          });
        }

        syncCardSubTabsFn = function (tabName) {
          var nextTab = tabName === 'gifts' ? 'gifts' : 'greeting';
          var activeTabEl = nextTab === 'gifts' ? giftsTabBtn : greetingTabBtn;
          if (subtabsController) {
            subtabsController.sync(activeTabEl);
          } else {
            if (nextTab === 'gifts') {
              giftsTabBtn.classList.add('active');
              giftsTabBtn.setAttribute('aria-selected', 'true');
              giftsTabBtn.setAttribute('tabindex', '0');
              greetingTabBtn.classList.remove('active');
              greetingTabBtn.setAttribute('aria-selected', 'false');
              greetingTabBtn.setAttribute('tabindex', '-1');
            } else {
              greetingTabBtn.classList.add('active');
              greetingTabBtn.setAttribute('aria-selected', 'true');
              greetingTabBtn.setAttribute('tabindex', '0');
              giftsTabBtn.classList.remove('active');
              giftsTabBtn.setAttribute('aria-selected', 'false');
              giftsTabBtn.setAttribute('tabindex', '-1');
            }
          }
          applyCardSubTabPanels(nextTab);
        };

        inlineBudgetRefs = buildInlineBudgetFilterBar(true, { region: surfaceInfo.region });
        if (inlineBudgetRefs && inlineBudgetRefs.bar) {
          giftsSubPanel.appendChild(inlineBudgetRefs.bar);
        }

        // Compact Delivery Policy Banner (US & Canada scope, service fee disclosure, inline date picker & live countdown)
        var policyBanner = document.createElement('div');
        policyBanner.className = 'popup-delivery-policy-banner';
        policyBanner.dataset.cutoffStatus = deliveryPolicy.cutoffStatus || 'unknown';

        var scopeLine = document.createElement('div');
        scopeLine.className = 'popup-policy-line';
        var scopeDot = document.createElement('span');
        scopeDot.className =
          'popup-policy-dot ' + (deliveryPolicy.isNorthAmerica ? 'scope' : 'warning');
        scopeDot.setAttribute('aria-hidden', 'true');
        var scopeText = document.createElement('span');
        scopeText.textContent = deliveryPolicy.scopeAndFeeNotice;
        scopeLine.appendChild(scopeDot);
        scopeLine.appendChild(scopeText);

        var cutoffLine = document.createElement('div');
        cutoffLine.className = 'popup-policy-line';
        var cutoffDot = document.createElement('span');
        cutoffDot.className = 'popup-policy-dot cutoff';
        cutoffDot.setAttribute('aria-hidden', 'true');
        var cutoffText = document.createElement('span');
        cutoffText.className = 'popup-policy-cutoff-text';
        cutoffLine.appendChild(cutoffDot);
        cutoffLine.appendChild(cutoffText);

        policyBanner.appendChild(scopeLine);
        policyBanner.appendChild(cutoffLine);

        var deliveryControlsRow = null;
        var deliveryDateInput = null;
        var shiftChipsWrap = null;
        var countdownLine = document.createElement('div');
        countdownLine.className = 'popup-policy-countdown hidden';
        countdownLine.setAttribute('aria-live', 'polite');

        var refreshPopupFloralViewFn = null;
        var popupFallbackBtnRef = null;
        var cardCountdownTimerId = null;

        function stopCardCountdownTimer() {
          if (cardCountdownTimerId !== null) {
            clearInterval(cardCountdownTimerId);
            var idx = activeDeliveryCountdownTimers.indexOf(cardCountdownTimerId);
            if (idx !== -1) {
              activeDeliveryCountdownTimers.splice(idx, 1);
            }
            cardCountdownTimerId = null;
          }
        }

        function getActiveShiftAlternatives() {
          if (
            deliveryPolicy &&
            Array.isArray(deliveryPolicy.alternativeDates) &&
            deliveryPolicy.alternativeDates.length > 0
          ) {
            return deliveryPolicy.alternativeDates;
          }
          if (
            baseDeliveryPolicy &&
            Array.isArray(baseDeliveryPolicy.alternativeDates) &&
            baseDeliveryPolicy.alternativeDates.length > 0
          ) {
            return baseDeliveryPolicy.alternativeDates;
          }
          return [];
        }

        function renderPopupShiftChips() {
          if (!shiftChipsWrap) return;
          shiftChipsWrap.innerHTML = '';
          var alternatives = getActiveShiftAlternatives();
          if (alternatives.length === 0) {
            shiftChipsWrap.classList.add('hidden');
            return;
          }
          shiftChipsWrap.classList.remove('hidden');
          alternatives.forEach(function (alt) {
            if (!alt || !alt.date) return;
            var chipBtn = document.createElement('button');
            chipBtn.type = 'button';
            var isSelected = selectedDeliveryDate === alt.date;
            chipBtn.className = 'popup-delivery-shift-chip' + (isSelected ? ' active' : '');
            chipBtn.dataset.deliveryDate = alt.date;
            chipBtn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
            var visibleChipText =
              alt.kind === 'next_available'
                ? 'Next available'
                : alt.label || alt.shortLabel || alt.date;
            chipBtn.setAttribute(
              'aria-label',
              alt.kind === 'next_available'
                ? 'Next available (' + (alt.label || alt.date) + ')'
                : 'Shift delivery date to ' + visibleChipText
            );
            chipBtn.textContent = visibleChipText;
            chipBtn.addEventListener('click', function (e) {
              if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
              applySelectedDeliveryDate(alt.date);
            });
            shiftChipsWrap.appendChild(chipBtn);
          });
        }

        function syncDeliveryPolicyBanner(nowOverride) {
          var effectiveNow = nowOverride || (baseNowDate ? baseNowDate : undefined);
          baseDeliveryPolicy = evaluateCardDeliveryPolicy(eventDate, effectiveNow);
          deliveryPolicy = selectedDeliveryDate
            ? evaluateCardDeliveryPolicy(selectedDeliveryDate, effectiveNow)
            : baseDeliveryPolicy;

          var bannerPolicy =
            baseDeliveryPolicy &&
            baseDeliveryPolicy.isBlockedDate &&
            deliveryPolicy &&
            !deliveryPolicy.isBlockedDate
              ? baseDeliveryPolicy
              : deliveryPolicy;

          var isWarningState = Boolean(
            (deliveryPolicy && deliveryPolicy.recommendDigitalGiftCard) ||
            (deliveryPolicy && deliveryPolicy.isBlockedDate) ||
            (baseDeliveryPolicy && baseDeliveryPolicy.isBlockedDate)
          );
          policyBanner.className =
            'popup-delivery-policy-banner' + (isWarningState ? ' warning' : '');
          policyBanner.dataset.cutoffStatus =
            (bannerPolicy && bannerPolicy.cutoffStatus) ||
            (deliveryPolicy && deliveryPolicy.cutoffStatus) ||
            'unknown';
          policyBanner.dataset.deliveryDate = selectedDeliveryDate || '';

          scopeDot.className =
            'popup-policy-dot ' + (deliveryPolicy.isNorthAmerica ? 'scope' : 'warning');
          scopeText.textContent = deliveryPolicy.scopeAndFeeNotice;

          var isCutoffWarning = Boolean(
            (deliveryPolicy &&
              (deliveryPolicy.isPastCutoff ||
                deliveryPolicy.isBlockedDate ||
                deliveryPolicy.cutoffStatus === 'scheduled_sunday' ||
                deliveryPolicy.cutoffStatus === 'scheduled_holiday')) ||
            (bannerPolicy && bannerPolicy.isBlockedDate)
          );
          cutoffDot.className = 'popup-policy-dot ' + (isCutoffWarning ? 'warning' : 'cutoff');
          cutoffText.textContent =
            bannerPolicy && bannerPolicy.cutoffNotice
              ? bannerPolicy.cutoffNotice
              : deliveryPolicy.cutoffNotice;

          if (deliveryDateInput) {
            deliveryDateInput.value = selectedDeliveryDate || '';
            var minNow = effectiveNow || new Date();
            if (core && typeof core.formatDeliveryDateIso === 'function') {
              deliveryDateInput.min = core.formatDeliveryDateIso(minNow);
            }
          }

          renderPopupShiftChips();

          var countdownText =
            deliveryPolicy && deliveryPolicy.cutoffCountdownLabel
              ? deliveryPolicy.cutoffCountdownLabel
              : '';
          if (countdownText) {
            countdownLine.textContent = countdownText;
            countdownLine.classList.remove('hidden');
          } else {
            countdownLine.textContent = '';
            countdownLine.classList.add('hidden');
          }

          if (popupFallbackBtnRef && deliveryPolicy && deliveryPolicy.digitalFallbackCta) {
            popupFallbackBtnRef.textContent = deliveryPolicy.digitalFallbackCta;
          }

          if (deliveryPolicy && deliveryPolicy.cutoffStatus === 'same_day_open') {
            if (cardCountdownTimerId === null) {
              cardCountdownTimerId = registerDeliveryCountdownTimer(
                setInterval(function () {
                  var prevStatus = deliveryPolicy ? deliveryPolicy.cutoffStatus : '';
                  syncDeliveryPolicyBanner(getCurrentPolicyNow());
                  if (
                    prevStatus === 'same_day_open' &&
                    deliveryPolicy &&
                    deliveryPolicy.cutoffStatus !== 'same_day_open'
                  ) {
                    if (
                      deliveryPolicy.isBlockedDate &&
                      deliveryPolicy.suggestedDeliveryDate &&
                      deliveryPolicy.suggestedDeliveryDate !== selectedDeliveryDate
                    ) {
                      selectedDeliveryDate = deliveryPolicy.suggestedDeliveryDate;
                      deliveryDateForUrls = selectedDeliveryDate;
                      syncDeliveryPolicyBanner(getCurrentPolicyNow());
                    }
                    if (typeof refreshPopupFloralViewFn === 'function') {
                      refreshPopupFloralViewFn();
                    }
                  }
                }, 60000)
              );
            }
          } else {
            stopCardCountdownTimer();
          }
        }

        function applySelectedDeliveryDate(nextDateIso) {
          var normalized =
            core && typeof core.formatDeliveryDateIso === 'function'
              ? core.formatDeliveryDateIso(nextDateIso)
              : String(nextDateIso || '').trim();
          if (!normalized) return;
          selectedDeliveryDate = normalized;
          deliveryDateForUrls = normalized;
          syncDeliveryPolicyBanner();
          if (typeof refreshPopupFloralViewFn === 'function') {
            refreshPopupFloralViewFn();
          }
        }

        if (surfaceInfo.isNorthAmerica) {
          deliveryControlsRow = document.createElement('div');
          deliveryControlsRow.className = 'popup-delivery-controls';

          deliveryDateInput = document.createElement('input');
          deliveryDateInput.type = 'date';
          deliveryDateInput.className = 'popup-delivery-date-input';
          deliveryDateInput.setAttribute('aria-label', 'Delivery date');
          deliveryDateInput.value = selectedDeliveryDate || '';
          deliveryDateInput.addEventListener('click', function (e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          });
          deliveryDateInput.addEventListener('change', function (e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            if (deliveryDateInput.value) {
              applySelectedDeliveryDate(deliveryDateInput.value);
            }
          });
          deliveryControlsRow.appendChild(deliveryDateInput);

          shiftChipsWrap = document.createElement('div');
          shiftChipsWrap.className = 'popup-delivery-shift-chips';
          shiftChipsWrap.setAttribute('role', 'group');
          shiftChipsWrap.setAttribute('aria-label', 'Quick shift delivery date');
          deliveryControlsRow.appendChild(shiftChipsWrap);

          policyBanner.appendChild(deliveryControlsRow);
        }

        policyBanner.appendChild(countdownLine);
        syncDeliveryPolicyBanner();

        var affiliateId = getConfiguredAffiliateId(core);
        var budgetFilter = getActiveBudgetFilter();
        var sortOrder = getActiveSortOrder();
        var recipientProfileKey = normalizeProfileRecipientKey(recipientName);
        var initialProfile = getLoadedRecipientProfile(recipientName);
        var floralControlsUI = getFloralControlsUI();
        var activeDeliveryZip =
          initialProfile && typeof initialProfile.deliveryZip === 'string'
            ? initialProfile.deliveryZip
            : '';
        var activeFloralPrefs = floralControlsUI.sanitizeFloralPrefs(
          initialProfile && initialProfile.floralPreferences,
          core
        );
        var queryCardFlowers = function () {
          if (!surfaceInfo.isNorthAmerica) return [];
          var currentCardBudget = getActiveBudgetFilter();
          if (core && typeof core.queryUnifiedCatalog === 'function') {
            return core.queryUnifiedCatalog({
              occasion: occasionCategory,
              category: 'flowers',
              budget: currentCardBudget,
              sort: sortOrder,
              region: region,
              surface: 'ext_popup',
              affiliateId: affiliateId,
              deliveryDate: deliveryDateForUrls,
              now: baseNowDate || undefined,
              deliveryZip: activeDeliveryZip,
              floralCategory: activeFloralPrefs.floralCategory,
              colors: activeFloralPrefs.colors,
              stemTypes: activeFloralPrefs.stemTypes,
              vaseIncluded: activeFloralPrefs.vaseIncluded,
              petSafe: activeFloralPrefs.petSafe,
              flowerLimit: 3,
            });
          }
          return core && core.getBestsellers ? core.getBestsellers(occasionCategory, 3) : [];
        };
        var bestsellers = queryCardFlowers();
        var unifiedGiftCards =
          core && typeof core.queryUnifiedCatalog === 'function'
            ? core.queryUnifiedCatalog({
                occasion: occasionCategory,
                category: 'gift_card',
                budget: budgetFilter,
                sort: sortOrder,
                region: region,
                surface: 'ext_popup',
                recipientName: recipientName,
                amount: selectedAmount,
              })
            : digitalPartners.map(function (p) {
                return {
                  id: p.id,
                  partnerId: p.id,
                  name: p.name,
                  logoEmoji: p.logoEmoji || '🎁',
                  matchingAmounts: standardAmounts,
                  defaultAmount: selectedAmount,
                  isVerifiedAffiliate: true,
                };
              });

        var availableTierAmounts =
          unifiedGiftCards.length > 0 &&
          Array.isArray(unifiedGiftCards[0].matchingAmounts) &&
          unifiedGiftCards[0].matchingAmounts.length > 0
            ? unifiedGiftCards[0].matchingAmounts
            : standardAmounts;
        if (availableTierAmounts.indexOf(selectedAmount) === -1) {
          selectedAmount =
            unifiedGiftCards.length > 0 &&
            unifiedGiftCards[0].defaultAmount &&
            availableTierAmounts.indexOf(unifiedGiftCards[0].defaultAmount) !== -1
              ? unifiedGiftCards[0].defaultAmount
              : availableTierAmounts[0];
          card.dataset.selectedAmount = String(selectedAmount);
        }

        function buildPopupGiftCardUrl(gcItem, amt) {
          if (!gcItem) return '';
          var pId = gcItem.partnerId || gcItem.id;
          var url = '';
          if (gcItem.isVerifiedAffiliate && core && typeof core.buildPartnerUrl === 'function') {
            url = core.buildPartnerUrl(pId, {
              amount: amt,
              surface: 'ext_popup',
              occasion: occasionCategory || celebrationType,
              recipientName: recipientName,
            });
          }
          if (!url && core && typeof core.buildGiftUrl === 'function') {
            url = core.buildGiftUrl(
              gcItem.id,
              amt,
              'ext_popup__' + (occasionCategory || celebrationType),
              recipientName
            );
          }
          return normalizeHttpsUrl(url || gcItem.checkoutUrl || '');
        }

        // --- SECTION 0: PERSONALIZED GREETING & 1-TAP SHARE BAR ---
        var activeReminderDays =
          initialProfile &&
          Array.isArray(initialProfile.reminderDays) &&
          initialProfile.reminderDays.length > 0
            ? initialProfile.reminderDays.slice()
            : null;
        var activeGiftTab = !surfaceInfo.isNorthAmerica
          ? 'giftcards'
          : bestsellers.length > 0 && unifiedGiftCards.length > 0
            ? 'all'
            : bestsellers.length > 0
              ? 'flowers'
              : 'giftcards';

        var greetingProfileUi = null;
        var popupCheckoutCopyBar = null;

        function syncPopupCheckoutCopyBar() {
          if (popupCheckoutCopyBar) {
            popupCheckoutCopyBar.sync();
          }
        }

        function persistCardRecipientProfile(patch, onSaved) {
          if (!recipientProfileKey) return;
          var baseState = greetingProfileUi
            ? greetingProfileUi.getProfileState()
            : {
                tone: 'warm',
                relationship: 'friend',
                notes: '',
                tags: [],
                giftIdeas: [],
                targetBudget: null,
                shippingAddress: null,
                recipientPhone: '',
                deliveryZip: '',
              };
          var nextProfile = {
            tone: baseState.tone,
            relationship: baseState.relationship,
            notes: baseState.notes,
            tags: baseState.tags.slice(),
            giftIdeas: Array.isArray(baseState.giftIdeas) ? baseState.giftIdeas.slice() : [],
            targetBudget: baseState.targetBudget !== undefined ? baseState.targetBudget : null,
            deliveryZip: activeDeliveryZip,
            shippingAddress: baseState.shippingAddress,
            recipientPhone: baseState.recipientPhone,
            floralPreferences: floralControlsUI.sanitizeFloralPrefs(activeFloralPrefs, core),
            reminderDays: Array.isArray(activeReminderDays) ? activeReminderDays.slice() : null,
            updatedAt: Date.now(),
          };
          if (patch && typeof patch === 'object') {
            if (patch.tone !== undefined) nextProfile.tone = patch.tone;
            if (patch.relationship !== undefined) nextProfile.relationship = patch.relationship;
            if (patch.notes !== undefined) nextProfile.notes = patch.notes;
            if (patch.tags !== undefined) nextProfile.tags = patch.tags.slice();
            if (patch.giftIdeas !== undefined) {
              nextProfile.giftIdeas = Array.isArray(patch.giftIdeas) ? patch.giftIdeas.slice() : [];
            }
            if (patch.targetBudget !== undefined) {
              nextProfile.targetBudget = patch.targetBudget;
            }
            if (patch.shippingAddress !== undefined) {
              nextProfile.shippingAddress = patch.shippingAddress;
            }
            if (patch.recipientPhone !== undefined) {
              nextProfile.recipientPhone = patch.recipientPhone;
            }
            if (patch.deliveryZip !== undefined) {
              nextProfile.deliveryZip = String(patch.deliveryZip || '')
                .trim()
                .slice(0, 16);
              activeDeliveryZip = nextProfile.deliveryZip;
            }
            if (patch.floralPreferences !== undefined) {
              nextProfile.floralPreferences = floralControlsUI.sanitizeFloralPrefs(
                patch.floralPreferences,
                core
              );
            }
            if (patch.reminderDays !== undefined) {
              nextProfile.reminderDays = Array.isArray(patch.reminderDays)
                ? patch.reminderDays.slice()
                : null;
            }
          }
          loadedRecipientProfiles[recipientProfileKey] = nextProfile;
          markRecipientProfilesMutated(true);
          syncCardHeaderCustomLeadPill(nextProfile.reminderDays);
          var notifySaved =
            typeof onSaved === 'function'
              ? onSaved
              : function () {
                  if (greetingProfileUi) {
                    greetingProfileUi.showSavedBadge();
                    if (typeof greetingProfileUi.showDeliverySavedBadge === 'function') {
                      greetingProfileUi.showDeliverySavedBadge();
                    }
                  }
                };
          var storage = getStorage();
          if (storage && typeof storage.saveRecipientProfile === 'function') {
            runPopupWorkflow(
              'saveRecipientProfile',
              async function () {
                var saved = await storage.saveRecipientProfile(recipientName, nextProfile);
                if (saved) {
                  loadedRecipientProfiles[recipientProfileKey] = saved;
                  markRecipientProfilesMutated(true);
                  syncCardHeaderCustomLeadPill(saved.reminderDays);
                }
                notifySaved();
                return saved;
              },
              {
                meta: {
                  hasNotes: Boolean(nextProfile && nextProfile.notes),
                  tagCount: Array.isArray(nextProfile && nextProfile.tags)
                    ? nextProfile.tags.length
                    : 0,
                },
                fallbackValue: null,
              }
            );
          } else {
            notifySaved();
          }
        }

        var sharedUiFactory = getGreetingShareProfileUI();
        var storageForProfile = getStorage();
        greetingProfileUi = sharedUiFactory.createGreetingShareProfileUI({
          core: core,
          recipientName: recipientName,
          recipientKey: recipientProfileKey,
          celebrationType: celebrationType,
          milestoneNumber: milestoneNumber,
          initialProfile: initialProfile,
          greetingRows: 2,
          greetingAriaLabel: 'Personalized greeting for ' + recipientName,
          includeGiftAriaLabel:
            'Include gift link in Copy, WhatsApp, and Email share for ' + recipientName,
          maxNoteLength: MAX_POPUP_NOTE_LENGTH,
          maxProfileTags: MAX_POPUP_PROFILE_TAGS,
          maxTagLength: 40,
          notesDebounceMs: NOTES_SAVE_DEBOUNCE_MS,
          sanitizeHttpsUrl:
            storageForProfile && typeof storageForProfile.sanitizeHttpsGiftUrl === 'function'
              ? storageForProfile.sanitizeHttpsGiftUrl
              : undefined,
          renderIconText: setIconText,
          classes: {
            tonePillsGroup: 'popup-tone-pills',
            tonePill: 'popup-tone-pill',
            relationshipSelect: 'popup-relationship-select',
            regenerateBtn: 'popup-btn-regenerate',
            greetingTextarea: 'greeting-preview-box',
            claimLinkWrap: 'popup-claim-link-wrap',
            claimLinkLabel: 'popup-claim-link-label',
            claimLinkInput: 'popup-claim-link-input',
            shareToggleRow: 'popup-share-toggle-row',
            shareToggleLabel: 'popup-share-toggle-label',
            includeGiftCheckbox: 'popup-include-gift-checkbox',
            shareStatusBadge: 'popup-share-status-badge',
            shareHint: 'popup-share-hint',
            shareRow: 'popup-share-bar',
            copyBtn: 'btn-popup-copy',
            whatsappLink: 'btn-popup-whatsapp',
            emailLink: 'btn-popup-email',
            notesSection: 'popup-notes-section',
            notesHeader: 'popup-notes-header',
            notesTitle: 'popup-notes-title',
            notesSaved: 'popup-notes-saved-badge',
            tagsRow: 'popup-tags-row',
            tagChip: 'popup-tag-chip',
            tagChipAccent: 'popup-tag-chip--accent',
            tagRemove: 'popup-tag-remove',
            addTagBtn: 'popup-add-tag-btn',
            tagInput: 'popup-tag-input',
            budgetSection: 'popup-target-budget-section',
            budgetLabel: 'popup-target-budget-label',
            budgetChipsRow: 'popup-target-budget-row',
            budgetChip: 'popup-target-budget-chip',
            customBudgetInput: 'popup-custom-budget-input',
            giftIdeasList: 'popup-wishlist-list',
            giftIdeaRow: 'popup-wishlist-row',
            giftIdeaMain: 'popup-wishlist-main',
            giftIdeaTitleLine: 'popup-wishlist-title-line',
            giftIdeaName: 'popup-wishlist-name',
            giftIdeaPrice: 'popup-wishlist-price',
            giftIdeaMetaLine: 'popup-wishlist-meta-line',
            giftIdeaLink: 'popup-wishlist-link',
            giftIdeaStatusPill: 'popup-wishlist-status-pill',
            giftIdeaNote: 'popup-wishlist-note',
            giftIdeaActions: 'popup-wishlist-actions',
            markOrderedBtn: 'popup-wishlist-order-btn',
            giftIdeaIconBtn: 'popup-wishlist-icon-btn',
            addIdeaForm: 'popup-wishlist-form',
            addIdeaHeader: 'popup-wishlist-form-header',
            addIdeaTitle: 'popup-wishlist-form-title',
            ideaCancelBtn: 'popup-wishlist-cancel-btn',
            ideaInput: 'popup-wishlist-input',
            ideaMetaRow: 'popup-wishlist-meta-row',
            ideaUrlInput: 'popup-wishlist-url-input',
            ideaPriceInput: 'popup-wishlist-price-input',
            ideaNoteInput: 'popup-wishlist-note-input',
            ideaErrorHint: 'popup-wishlist-error',
            ideaFooterRow: 'popup-wishlist-form-footer',
            statusToggleGroup: 'popup-wishlist-status-toggle',
            statusToggleBtn: 'popup-wishlist-status-btn',
            ideaSaveBtn: 'popup-wishlist-save-btn',
            giftNotesInput: 'popup-gift-notes-input',
            deliverySection: 'popup-delivery-section',
            deliveryHeader: 'popup-delivery-header',
            deliveryToggleBtn: 'popup-delivery-toggle-btn',
            deliveryChevron: 'popup-delivery-chevron',
            deliveryTitle: 'popup-delivery-title',
            deliverySavedBadge: 'popup-delivery-saved-badge',
            deliveryBody: 'popup-delivery-body',
            deliveryGrid: 'popup-delivery-grid',
            deliveryField: 'popup-delivery-field',
            deliveryLabel: 'popup-delivery-label',
            deliveryInput: 'popup-delivery-input',
          },
          buildShareStateParams: function (ctx) {
            return {
              greeting: ctx.greeting,
              subject: ctx.subject,
              region: getActiveRegion(),
              activeTab: activeGiftTab,
              includeGiftLink: ctx.includeGiftLink,
              claimUrl: ctx.claimUrl,
              digitalPartners: digitalPartners,
              selectedBrandId: selectedBrandId,
              selectedAmount: selectedAmount,
              selectedItem: bestsellers && bestsellers.length > 0 ? bestsellers[0] : null,
              surface: 'ext_popup',
              partnerSurface: 'ext_popup',
              occasion:
                activeGiftTab === 'giftcards'
                  ? occasionCategory || celebrationType
                  : celebrationType,
              recipientName: recipientName,
              affiliateId: affiliateId,
              slot: 'slot1',
            };
          },
          onPersistProfile: persistCardRecipientProfile,
          onTargetBudgetChange: function (nextTargetBudget) {
            var mappedBudget = resolvePopupBudgetFilterFromTargetBudget(nextTargetBudget);
            activeBudgetFilter = mappedBudget;
            lastAutoBudgetCardKey = itemKey;
            updateBudgetFilterButtons();
          },
          onMarkGiftIdeaOrdered: function (idea) {
            if (!idea) return;
            var storage = getStorage();
            var brandName = 'Wishlist';
            if (idea.url) {
              try {
                brandName = new URL(idea.url).hostname.replace(/^www\./i, '') || 'Wishlist';
              } catch (_) {}
            }
            if (storage && typeof storage.logGiftSent === 'function') {
              Promise.resolve(
                storage.logGiftSent({
                  eventId: item.id || '',
                  calendarId: item.calendarId || 'primary',
                  recipientName: recipientName,
                  celebrationType: celebrationType,
                  eventDate: eventDate,
                  giftName: idea.name,
                  brand: brandName,
                  reorderUrl: idea.url || '',
                  status: 'ordered',
                })
              )
                .then(function () {
                  return refreshGiftHistory();
                })
                .then(function () {
                  announcePopupStatus("Logged '" + idea.name + "' in Gift Tracker");
                })
                .catch(function () {});
            }
          },
          onDeliveryZipChange: function (nextZip) {
            activeDeliveryZip = String(nextZip || '')
              .trim()
              .slice(0, 16);
            if (typeof syncPopupFloralControls === 'function') {
              syncPopupFloralControls();
            }
          },
          onCheckoutDetailsChange: function () {
            syncPopupCheckoutCopyBar();
          },
          getActiveElement: function () {
            return typeof document !== 'undefined' ? document.activeElement : null;
          },
          getA11yHelpers: getA11yHelpers,
          onCopyAnnounce: announcePopupStatus,
        });

        var updatePopupShareLinks = greetingProfileUi.updateShareLinks;
        var uiEls = greetingProfileUi.elements;

        var greetingBox = document.createElement('div');
        greetingBox.className = 'popup-greeting-section';

        var greetingTopBar = document.createElement('div');
        greetingTopBar.className = 'popup-greeting-controls';
        greetingTopBar.appendChild(uiEls.tonePillsGroup);
        greetingTopBar.appendChild(uiEls.relationshipSelect);
        greetingTopBar.appendChild(uiEls.regenerateBtn);

        var profileDivider = document.createElement('hr');
        profileDivider.className = 'popup-profile-divider';

        var syncPopupFloralControls = null;

        // Per-recipient custom lead-time overrides
        var customRemindersBox = document.createElement('div');
        customRemindersBox.className = 'popup-recipient-reminders';

        var customRemindersTopRow = document.createElement('div');
        customRemindersTopRow.className = 'popup-recipient-reminders-row';

        var customRemindersToggleLabel = document.createElement('label');
        customRemindersToggleLabel.className = 'popup-recipient-reminders-label';

        var customRemindersToggle = document.createElement('input');
        customRemindersToggle.type = 'checkbox';
        customRemindersToggle.className = 'popup-custom-reminders-toggle';
        customRemindersToggle.checked = Boolean(
          Array.isArray(activeReminderDays) && activeReminderDays.length > 0
        );
        customRemindersToggle.setAttribute(
          'aria-label',
          'Custom reminder lead times for ' + recipientName
        );

        var customRemindersLabelText = document.createElement('span');
        customRemindersLabelText.textContent = 'Custom reminder lead times';
        customRemindersToggleLabel.appendChild(customRemindersToggle);
        customRemindersToggleLabel.appendChild(customRemindersLabelText);

        var customRemindersHint = document.createElement('span');
        customRemindersHint.className = 'popup-recipient-reminders-hint';

        customRemindersTopRow.appendChild(customRemindersToggleLabel);
        customRemindersTopRow.appendChild(customRemindersHint);

        var leadDayOptions = [
          { day: 14, label: '14d' },
          { day: 7, label: '7d' },
          { day: 3, label: '3d' },
          { day: 1, label: '1d' },
          { day: 0, label: 'Same day' },
        ];
        var customLeadPillsRow = document.createElement('div');
        customLeadPillsRow.className = 'popup-recipient-lead-pills';
        customLeadPillsRow.setAttribute('role', 'group');
        customLeadPillsRow.setAttribute('aria-label', 'Custom lead days for ' + recipientName);
        var customLeadPillBtns = [];

        function syncRecipientLeadTimesUi() {
          var hasCustom = Array.isArray(activeReminderDays) && activeReminderDays.length > 0;
          customRemindersToggle.checked = hasCustom;
          var globalDefaults =
            currentSettings &&
            Array.isArray(currentSettings.reminders) &&
            currentSettings.reminders.length > 0
              ? currentSettings.reminders
              : [7, 3];
          if (hasCustom) {
            customLeadPillsRow.classList.remove('hidden');
            customRemindersHint.textContent = 'Overrides global';
          } else {
            customLeadPillsRow.classList.add('hidden');
            customRemindersHint.textContent =
              'Global (' +
              globalDefaults
                .map(function (d) {
                  return d === 0 ? 'Same day' : d + 'd';
                })
                .join(', ') +
              ')';
          }
          for (var li = 0; li < customLeadPillBtns.length; li++) {
            var btnDay = Number(customLeadPillBtns[li].dataset.leadDay);
            var isSelected = hasCustom && activeReminderDays.indexOf(btnDay) !== -1;
            if (isSelected) {
              customLeadPillBtns[li].classList.add('active');
              customLeadPillBtns[li].setAttribute('aria-pressed', 'true');
            } else {
              customLeadPillBtns[li].classList.remove('active');
              customLeadPillBtns[li].setAttribute('aria-pressed', 'false');
            }
          }
          syncCardHeaderCustomLeadPill(activeReminderDays);
        }

        leadDayOptions.forEach(function (opt) {
          var pillBtn = document.createElement('button');
          pillBtn.type = 'button';
          pillBtn.className = 'popup-recipient-lead-pill';
          pillBtn.dataset.leadDay = String(opt.day);
          pillBtn.setAttribute('data-lead-day', String(opt.day));
          pillBtn.setAttribute('aria-pressed', 'false');
          pillBtn.textContent = opt.label;
          pillBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            var current = Array.isArray(activeReminderDays) ? activeReminderDays.slice() : [];
            var idx = current.indexOf(opt.day);
            if (idx !== -1) {
              current.splice(idx, 1);
            } else {
              current.push(opt.day);
            }
            current.sort(function (a, b) {
              return b - a;
            });
            activeReminderDays = current.length > 0 ? current : null;
            syncRecipientLeadTimesUi();
            persistCardRecipientProfile({ reminderDays: activeReminderDays });
          });
          customLeadPillBtns.push(pillBtn);
          customLeadPillsRow.appendChild(pillBtn);
        });

        customRemindersToggle.addEventListener('change', function (e) {
          e.stopPropagation();
          if (customRemindersToggle.checked) {
            var globalDefaults =
              currentSettings &&
              Array.isArray(currentSettings.reminders) &&
              currentSettings.reminders.length > 0
                ? currentSettings.reminders.slice()
                : [7, 3];
            activeReminderDays = globalDefaults;
          } else {
            activeReminderDays = null;
          }
          syncRecipientLeadTimesUi();
          persistCardRecipientProfile({ reminderDays: activeReminderDays });
        });

        customRemindersBox.appendChild(customRemindersTopRow);
        customRemindersBox.appendChild(customLeadPillsRow);
        syncRecipientLeadTimesUi();

        function applyExternalProfile(profile) {
          greetingProfileUi.applyExternalProfile(profile);
          var nextZip =
            profile && typeof profile.deliveryZip === 'string' ? profile.deliveryZip : '';
          var nextFloralPrefs = floralControlsUI.sanitizeFloralPrefs(
            profile && profile.floralPreferences,
            core
          );
          var floralChanged =
            nextZip !== activeDeliveryZip ||
            JSON.stringify(nextFloralPrefs) !== JSON.stringify(activeFloralPrefs);
          activeDeliveryZip = nextZip;
          activeFloralPrefs = nextFloralPrefs;
          if (floralChanged && typeof syncPopupFloralControls === 'function') {
            syncPopupFloralControls();
          }
          activeReminderDays =
            profile && Array.isArray(profile.reminderDays) && profile.reminderDays.length > 0
              ? profile.reminderDays.slice()
              : null;
          syncRecipientLeadTimesUi();
          syncPopupCheckoutCopyBar();
        }

        if (recipientProfileKey) {
          renderedProfileControllers.push({
            recipientKey: recipientProfileKey,
            applyExternalProfile: applyExternalProfile,
          });
          if (!initialProfile) {
            var profileStorage = getStorage();
            if (profileStorage && typeof profileStorage.getRecipientProfile === 'function') {
              try {
                Promise.resolve(profileStorage.getRecipientProfile(recipientName))
                  .then(function (fetched) {
                    if (fetched) {
                      loadedRecipientProfiles[recipientProfileKey] = fetched;
                      markRecipientProfilesMutated(true);
                      applyExternalProfile(fetched);
                    }
                  })
                  .catch(function () {});
              } catch (_) {}
            }
          }
        }

        uiEls.notesSection.appendChild(customRemindersBox);

        var claimDisclosureBtn = document.createElement('button');
        claimDisclosureBtn.type = 'button';
        claimDisclosureBtn.className = 'btn-claim-link-disclosure';
        claimDisclosureBtn.setAttribute('aria-expanded', 'false');
        claimDisclosureBtn.textContent = 'Attach gift link +';

        var claimDisclosureBody = document.createElement('div');
        claimDisclosureBody.className = 'popup-claim-disclosure-body hidden';
        claimDisclosureBody.appendChild(uiEls.claimLinkWrap);
        claimDisclosureBody.appendChild(uiEls.shareToggleRow);
        claimDisclosureBody.appendChild(uiEls.shareHint);

        claimDisclosureBtn.addEventListener('click', function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          var isOpening = claimDisclosureBody.classList.contains('hidden');
          if (isOpening) {
            claimDisclosureBody.classList.remove('hidden');
            claimDisclosureBtn.setAttribute('aria-expanded', 'true');
            claimDisclosureBtn.textContent = 'Attach gift link −';
          } else {
            claimDisclosureBody.classList.add('hidden');
            claimDisclosureBtn.setAttribute('aria-expanded', 'false');
            claimDisclosureBtn.textContent = 'Attach gift link +';
          }
        });

        greetingBox.appendChild(greetingTopBar);
        greetingBox.appendChild(uiEls.greetingTextarea);
        greetingBox.appendChild(uiEls.shareRow);
        greetingBox.appendChild(claimDisclosureBtn);
        greetingBox.appendChild(claimDisclosureBody);
        greetingBox.appendChild(profileDivider);
        greetingBox.appendChild(uiEls.notesSection);
        if (uiEls.deliverySection) {
          greetingBox.appendChild(uiEls.deliverySection);
        }
        greetingSubPanel.appendChild(greetingBox);

        // --- DELIVERY MODE TOGGLE (DELIVER TO ADDRESS / NO ADDRESS NEEDED) ---
        var addresslessSection = null;
        var addressModeToggle = null;
        var activeDeliveryMode = 'address';
        var syncDeliveryMode = null;
        var popupTabsRow = null;

        if (addresslessPartner) {
          var addresslessAmounts =
            Array.isArray(addresslessPartner.supportedAmounts) &&
            addresslessPartner.supportedAmounts.length > 0
              ? addresslessPartner.supportedAmounts
              : [25, 50, 75, 100];
          var selectedAddresslessAmount =
            addresslessAmounts.indexOf(addresslessPartner.defaultAmount) !== -1
              ? addresslessPartner.defaultAmount
              : addresslessAmounts[0];

          var addressDeliveryPanel = document.createElement('div');
          addressDeliveryPanel.id = panelId + '-panel-address';
          addressDeliveryPanel.className = 'popup-address-delivery-panel';
          addressDeliveryPanel.dataset.panel = 'address';
          addressDeliveryPanel.setAttribute('role', 'tabpanel');

          addressModeToggle = document.createElement('div');
          addressModeToggle.className = 'popup-address-mode-toggle';
          addressModeToggle.setAttribute('role', 'tablist');
          addressModeToggle.setAttribute('aria-label', 'Gift delivery mode');

          var deliverAddressBtn = document.createElement('button');
          deliverAddressBtn.id = panelId + '-tab-address';
          deliverAddressBtn.type = 'button';
          deliverAddressBtn.className = 'popup-address-mode-btn active';
          deliverAddressBtn.dataset.mode = 'address';
          deliverAddressBtn.setAttribute('role', 'tab');
          deliverAddressBtn.setAttribute('aria-selected', 'true');
          deliverAddressBtn.setAttribute('aria-controls', addressDeliveryPanel.id);
          deliverAddressBtn.setAttribute('tabindex', '0');
          deliverAddressBtn.textContent = 'Deliver to Address';

          var noAddressBtn = document.createElement('button');
          noAddressBtn.id = panelId + '-tab-no-address';
          noAddressBtn.type = 'button';
          noAddressBtn.className = 'popup-address-mode-btn';
          noAddressBtn.dataset.mode = 'no_address';
          noAddressBtn.setAttribute('role', 'tab');
          noAddressBtn.setAttribute('aria-selected', 'false');
          noAddressBtn.setAttribute('aria-controls', panelId + '-panel-no-address');
          noAddressBtn.setAttribute('tabindex', '-1');
          noAddressBtn.textContent = 'No Address Needed';

          addressDeliveryPanel.setAttribute('aria-labelledby', deliverAddressBtn.id);

          addressModeToggle.appendChild(deliverAddressBtn);
          addressModeToggle.appendChild(noAddressBtn);
          giftsSubPanel.appendChild(addressModeToggle);

          addresslessSection = document.createElement('div');
          addresslessSection.id = panelId + '-panel-no-address';
          addresslessSection.className = 'popup-addressless-panel popup-panel-hidden';
          addresslessSection.dataset.panel = 'addressless';
          addresslessSection.setAttribute('role', 'tabpanel');
          addresslessSection.setAttribute('aria-labelledby', noAddressBtn.id);

          var addrHelper = document.createElement('p');
          addrHelper.className = 'popup-addressless-helper';
          addrHelper.textContent =
            addresslessPartner.tagline ||
            'Recipient enters their own address and can swap their gift';
          addresslessSection.appendChild(addrHelper);

          var addrBudgetRow = document.createElement('div');
          addrBudgetRow.className = 'popup-addressless-budget-row';
          addrBudgetRow.setAttribute('role', 'radiogroup');
          addrBudgetRow.setAttribute('aria-label', 'Gift budget');

          var addrCtaLink = document.createElement('a');
          addrCtaLink.className = 'btn-popup-addressless-cta';
          addrCtaLink.target = '_blank';
          addrCtaLink.rel = 'noopener noreferrer';
          addrCtaLink.textContent = 'Open Partner Gift Link ↗';

          var addrBudgetController = null;

          function syncAddresslessState() {
            var chips = addrBudgetRow.querySelectorAll('.popup-addressless-chip');
            var matchedChip = null;
            for (var ci = 0; ci < chips.length; ci++) {
              if (Number(chips[ci].dataset.amount) === selectedAddresslessAmount) {
                matchedChip = chips[ci];
                break;
              }
            }
            if (addrBudgetController) {
              addrBudgetController.sync(matchedChip || chips[0]);
            } else {
              for (var cj = 0; cj < chips.length; cj++) {
                var isSel = chips[cj] === matchedChip;
                if (isSel) {
                  chips[cj].classList.add('active');
                  chips[cj].setAttribute('aria-checked', 'true');
                  chips[cj].setAttribute('tabindex', '0');
                } else {
                  chips[cj].classList.remove('active');
                  chips[cj].setAttribute('aria-checked', 'false');
                  chips[cj].setAttribute('tabindex', '-1');
                }
              }
            }
            var partnerHref =
              core && typeof core.buildAddresslessGiftUrl === 'function'
                ? core.buildAddresslessGiftUrl(addresslessPartner.id, {
                    amount: selectedAddresslessAmount,
                    surface: 'ext_popup',
                    occasion: occasionCategory || celebrationType,
                    slot: 'addressless',
                  })
                : '';
            addrCtaLink.href = partnerHref;
            addrCtaLink.setAttribute('href', partnerHref);
          }

          addresslessAmounts.forEach(function (amt) {
            var chip = document.createElement('button');
            chip.type = 'button';
            chip.className =
              'popup-addressless-chip' + (amt === selectedAddresslessAmount ? ' active' : '');
            chip.dataset.amount = String(amt);
            chip.setAttribute('role', 'radio');
            chip.setAttribute('aria-checked', amt === selectedAddresslessAmount ? 'true' : 'false');
            chip.setAttribute('tabindex', amt === selectedAddresslessAmount ? '0' : '-1');
            chip.textContent = '$' + amt;
            addrBudgetRow.appendChild(chip);
          });

          if (
            compositeCtrlApi &&
            typeof compositeCtrlApi.createCompositeController === 'function'
          ) {
            addrBudgetController = compositeCtrlApi.createCompositeController({
              container: addrBudgetRow,
              mode: 'radiogroup',
              itemSelector: '.popup-addressless-chip',
              stopPropagation: true,
              onSelect: function (chipEl) {
                var chosenAmt = Number(chipEl && chipEl.dataset && chipEl.dataset.amount);
                if (isFinite(chosenAmt) && chosenAmt > 0) {
                  selectedAddresslessAmount = chosenAmt;
                  syncAddresslessState();
                }
              },
            });
          }

          addrCtaLink.addEventListener('click', function (e) {
            e.stopPropagation();
            var telemetry = getTelemetry();
            if (telemetry && typeof telemetry.logOutboundClick === 'function') {
              try {
                telemetry.logOutboundClick({
                  surface: 'ext_popup',
                  occasion: celebrationType,
                  slot: 'addressless',
                  actionType: 'addressless_gift',
                  sku: addresslessPartner.id,
                });
              } catch (_) {}
            }
          });

          syncAddresslessState();
          addresslessSection.appendChild(addrBudgetRow);
          addresslessSection.appendChild(addrCtaLink);

          var addressModeController = null;

          function applyDeliveryModePanels() {
            var isNoAddr = activeDeliveryMode === 'no_address';
            if (isNoAddr) {
              addresslessSection.classList.remove('popup-panel-hidden');
              addressDeliveryPanel.classList.add('popup-panel-hidden');
              if (popupTabsRow) popupTabsRow.classList.add('popup-panel-hidden');
              if (flowerSection) flowerSection.classList.add('popup-panel-hidden');
              if (giftCardSection) giftCardSection.classList.add('popup-panel-hidden');
              if (emptyGiftsSection) emptyGiftsSection.classList.add('popup-panel-hidden');
            } else {
              addresslessSection.classList.add('popup-panel-hidden');
              addressDeliveryPanel.classList.remove('popup-panel-hidden');
              if (popupTabsRow) popupTabsRow.classList.remove('popup-panel-hidden');
              if (typeof syncPopupGiftTabs === 'function') {
                syncPopupGiftTabs();
              } else {
                if (flowerSection) flowerSection.classList.remove('popup-panel-hidden');
                if (giftCardSection) giftCardSection.classList.remove('popup-panel-hidden');
                if (emptyGiftsSection) emptyGiftsSection.classList.remove('popup-panel-hidden');
              }
            }
          }

          if (
            compositeCtrlApi &&
            typeof compositeCtrlApi.createCompositeController === 'function'
          ) {
            addressModeController = compositeCtrlApi.createCompositeController({
              container: addressModeToggle,
              mode: 'tablist',
              items: [deliverAddressBtn, noAddressBtn],
              panels: [addressDeliveryPanel, addresslessSection],
              idPrefix: panelId + '-delivery-mode',
              stopPropagation: true,
              onSelect: function (btnEl) {
                activeDeliveryMode =
                  btnEl && btnEl.dataset && btnEl.dataset.mode === 'no_address'
                    ? 'no_address'
                    : 'address';
                applyDeliveryModePanels();
              },
            });
          }

          syncDeliveryMode = function () {
            var isNoAddr = activeDeliveryMode === 'no_address';
            var activeModeBtn = isNoAddr ? noAddressBtn : deliverAddressBtn;
            if (addressModeController) {
              addressModeController.sync(activeModeBtn);
            } else if (isNoAddr) {
              noAddressBtn.classList.add('active');
              noAddressBtn.setAttribute('aria-selected', 'true');
              noAddressBtn.setAttribute('tabindex', '0');
              deliverAddressBtn.classList.remove('active');
              deliverAddressBtn.setAttribute('aria-selected', 'false');
              deliverAddressBtn.setAttribute('tabindex', '-1');
            } else {
              deliverAddressBtn.classList.add('active');
              deliverAddressBtn.setAttribute('aria-selected', 'true');
              deliverAddressBtn.setAttribute('tabindex', '0');
              noAddressBtn.classList.remove('active');
              noAddressBtn.setAttribute('aria-selected', 'false');
              noAddressBtn.setAttribute('tabindex', '-1');
            }
            applyDeliveryModePanels();
          };
        }

        // --- UNIFIED GIFT TAB SWITCHER (ALL / GIFT CARDS / FLOWERS) ---
        var giftCardSection = null;
        var flowerSection = null;
        var emptyGiftsSection = null;
        var popupAllTab = null;
        var popupGcTab = null;
        var popupFlTab = null;
        var popupGiftTabsController = null;
        var popupGiftPanelsWrap = null;
        var applyPopupGiftTabPanels = null;
        var syncPopupGiftTabs = null;

        if (unifiedGiftCards.length > 0 && bestsellers && bestsellers.length > 0) {
          popupTabsRow = document.createElement('div');
          popupTabsRow.className = 'popup-gift-tabs';
          popupTabsRow.setAttribute('role', 'tablist');
          popupTabsRow.setAttribute('aria-label', 'Gift type');

          popupAllTab = document.createElement('button');
          popupAllTab.id = panelId + '-tab-all';
          popupAllTab.type = 'button';
          popupAllTab.className = 'popup-gift-tab' + (activeGiftTab === 'all' ? ' active' : '');
          popupAllTab.dataset.tab = 'all';
          popupAllTab.setAttribute('role', 'tab');
          popupAllTab.setAttribute('aria-selected', activeGiftTab === 'all' ? 'true' : 'false');
          popupAllTab.setAttribute('aria-controls', panelId + '-panel-all');
          popupAllTab.setAttribute('tabindex', activeGiftTab === 'all' ? '0' : '-1');
          setIconText(popupAllTab, '✨', 'All');

          popupGcTab = document.createElement('button');
          popupGcTab.id = panelId + '-tab-giftcards';
          popupGcTab.type = 'button';
          popupGcTab.className =
            'popup-gift-tab' + (activeGiftTab === 'giftcards' ? ' active' : '');
          popupGcTab.dataset.tab = 'giftcards';
          popupGcTab.setAttribute('role', 'tab');
          popupGcTab.setAttribute(
            'aria-selected',
            activeGiftTab === 'giftcards' ? 'true' : 'false'
          );
          popupGcTab.setAttribute('aria-controls', panelId + '-panel-giftcards');
          popupGcTab.setAttribute('tabindex', activeGiftTab === 'giftcards' ? '0' : '-1');
          setIconText(popupGcTab, '🎁', 'Gift Cards');

          popupFlTab = document.createElement('button');
          popupFlTab.id = panelId + '-tab-flowers';
          popupFlTab.type = 'button';
          popupFlTab.className = 'popup-gift-tab' + (activeGiftTab === 'flowers' ? ' active' : '');
          popupFlTab.dataset.tab = 'flowers';
          popupFlTab.setAttribute('role', 'tab');
          popupFlTab.setAttribute('aria-selected', activeGiftTab === 'flowers' ? 'true' : 'false');
          popupFlTab.setAttribute('aria-controls', panelId + '-panel-flowers');
          popupFlTab.setAttribute('tabindex', activeGiftTab === 'flowers' ? '0' : '-1');
          setIconText(popupFlTab, '💐', 'Flowers');

          popupGiftPanelsWrap = document.createElement('div');
          popupGiftPanelsWrap.id = panelId + '-panel-all';
          popupGiftPanelsWrap.className = 'popup-gift-panels-wrap';
          popupGiftPanelsWrap.dataset.panel = 'all';
          popupGiftPanelsWrap.setAttribute('role', 'tabpanel');
          popupGiftPanelsWrap.setAttribute('aria-labelledby', popupAllTab.id);

          applyPopupGiftTabPanels = function () {
            if (activeGiftTab === 'all') {
              if (giftCardSection) giftCardSection.classList.remove('popup-panel-hidden');
              if (flowerSection) flowerSection.classList.remove('popup-panel-hidden');
            } else if (activeGiftTab === 'giftcards') {
              if (giftCardSection) giftCardSection.classList.remove('popup-panel-hidden');
              if (flowerSection) flowerSection.classList.add('popup-panel-hidden');
            } else {
              if (flowerSection) flowerSection.classList.remove('popup-panel-hidden');
              if (giftCardSection) giftCardSection.classList.add('popup-panel-hidden');
            }
            updatePopupShareLinks();
          };

          syncPopupGiftTabs = function () {
            var activeBtn =
              activeGiftTab === 'giftcards'
                ? popupGcTab
                : activeGiftTab === 'flowers'
                  ? popupFlTab
                  : popupAllTab;
            if (popupGiftTabsController) {
              popupGiftTabsController.sync(activeBtn);
            } else {
              [
                { btn: popupAllTab, active: activeGiftTab === 'all' },
                { btn: popupGcTab, active: activeGiftTab === 'giftcards' },
                { btn: popupFlTab, active: activeGiftTab === 'flowers' },
              ].forEach(function (entry) {
                if (entry.active) {
                  entry.btn.classList.add('active');
                  entry.btn.setAttribute('aria-selected', 'true');
                  entry.btn.setAttribute('tabindex', '0');
                } else {
                  entry.btn.classList.remove('active');
                  entry.btn.setAttribute('aria-selected', 'false');
                  entry.btn.setAttribute('tabindex', '-1');
                }
              });
            }
            applyPopupGiftTabPanels();
          };

          popupTabsRow.appendChild(popupAllTab);
          popupTabsRow.appendChild(popupGcTab);
          popupTabsRow.appendChild(popupFlTab);
          if (typeof addressDeliveryPanel !== 'undefined' && addressDeliveryPanel) {
            addressDeliveryPanel.appendChild(popupTabsRow);
          } else {
            giftsSubPanel.appendChild(popupTabsRow);
          }
        }

        // --- SECTION 1: DIGITAL GIFT CARDS ($15-$100, budget-filtered) ---
        if (unifiedGiftCards.length > 0) {
          giftCardSection = document.createElement('div');
          giftCardSection.className =
            'giftcard-section' +
            (activeGiftTab !== 'giftcards' && activeGiftTab !== 'all' ? ' popup-panel-hidden' : '');
          giftCardSection.dataset.panel = 'giftcards';

          var gcHeaderRow = document.createElement('div');
          gcHeaderRow.className = 'giftcard-header-row';

          var gcLabel = document.createElement('p');
          gcLabel.className = 'section-label';
          if (surfaceInfo.isNorthAmerica) {
            gcLabel.textContent = 'Digital Gift Cards ($15–$100):';
          } else {
            setIconText(gcLabel, '🌍', 'Global Digital Gift Cards ($15–$100):');
          }
          gcHeaderRow.appendChild(gcLabel);

          var gcRegionBadge = document.createElement('span');
          gcRegionBadge.className = 'region-pill-badge';
          gcRegionBadge.textContent = 'Instant eGift';
          gcHeaderRow.appendChild(gcRegionBadge);
          giftCardSection.appendChild(gcHeaderRow);

          // Price Tier Selector ($15, $25, $50, $100 filtered by active budget)
          var tierRow = document.createElement('div');
          tierRow.className = 'tier-chips-row';
          tierRow.setAttribute('role', 'group');
          tierRow.setAttribute('aria-label', 'Gift card budget');

          var partnerChipsRow = document.createElement('div');
          partnerChipsRow.className = 'chips-row giftcard-chips-row';

          function renderPartnerChips() {
            card.dataset.selectedAmount = String(selectedAmount);
            var tierBtns = tierRow.querySelectorAll('.tier-chip');
            for (var t = 0; t < tierBtns.length; t++) {
              var isSelectedTier = Number(tierBtns[t].dataset.amount) === selectedAmount;
              if (isSelectedTier) {
                tierBtns[t].classList.add('active');
                tierBtns[t].setAttribute('aria-pressed', 'true');
              } else {
                tierBtns[t].classList.remove('active');
                tierBtns[t].setAttribute('aria-pressed', 'false');
              }
            }

            partnerChipsRow.innerHTML = '';
            unifiedGiftCards.forEach(function (gcItem, partnerIdx) {
              var url = buildPopupGiftCardUrl(gcItem, selectedAmount);
              if (!url) return;

              var partnerId = gcItem.partnerId || gcItem.id;
              var isRecommended = partnerId === selectedBrandId || gcItem.id === selectedBrandId;
              var pLink = document.createElement('a');
              pLink.href = url;
              pLink.setAttribute('href', url);
              pLink.target = '_blank';
              pLink.rel = 'noopener noreferrer';
              pLink.className = 'chip chip-giftcard' + (isRecommended ? ' chip-recommended' : '');
              pLink.dataset.partnerId = partnerId;
              pLink.dataset.amount = String(selectedAmount);
              pLink.style.textDecoration = 'none';
              setIconText(
                pLink,
                gcItem.logoEmoji || '🎁',
                gcItem.name + ' ($' + selectedAmount + ')'
              );
              if (isRecommended) {
                var starSpan = document.createElement('span');
                starSpan.setAttribute('aria-hidden', 'true');
                starSpan.textContent = ' ★';
                pLink.appendChild(starSpan);
              }
              pLink.addEventListener('click', function (e) {
                e.stopPropagation();
                selectedBrandId = partnerId;
                updatePopupShareLinks();
                var telemetry = getTelemetry();
                if (telemetry && typeof telemetry.logOutboundClick === 'function') {
                  try {
                    telemetry.logOutboundClick({
                      surface: 'ext_popup',
                      occasion: celebrationType,
                      slot: 'giftcard_' + (partnerIdx + 1),
                      actionType: 'giftcard',
                      sku: partnerId,
                    });
                  } catch (_) {}
                }
              });
              partnerChipsRow.appendChild(pLink);
            });
          }

          availableTierAmounts.forEach(function (amt) {
            var tierBtn = document.createElement('button');
            tierBtn.type = 'button';
            tierBtn.className = 'tier-chip' + (amt === selectedAmount ? ' active' : '');
            tierBtn.dataset.amount = String(amt);
            tierBtn.setAttribute('aria-pressed', amt === selectedAmount ? 'true' : 'false');
            tierBtn.textContent = '$' + amt;
            tierBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              selectedAmount = amt;
              renderPartnerChips();
              updatePopupShareLinks();
            });
            tierRow.appendChild(tierBtn);
          });

          renderPartnerChips();
          giftCardSection.appendChild(tierRow);
          giftCardSection.appendChild(partnerChipsRow);
        }

        // --- SECTION 2: FLORISTONE FLOWERS ($79.95+, US & Canada) ---
        var hasFloralControls =
          surfaceInfo.isNorthAmerica &&
          ((bestsellers && bestsellers.length > 0) ||
            floralControlsUI.countActiveFloralFacets(activeFloralPrefs, core) > 0 ||
            Boolean(activeDeliveryZip));
        if (hasFloralControls) {
          flowerSection = document.createElement('div');
          flowerSection.className =
            'flowers-section' +
            (activeGiftTab !== 'flowers' && activeGiftTab !== 'all' ? ' popup-panel-hidden' : '');
          flowerSection.dataset.panel = 'flowers';

          var flowerHeaderRow = document.createElement('div');
          flowerHeaderRow.className = 'giftcard-header-row';

          var flowerLabel = document.createElement('p');
          flowerLabel.className = 'section-label';
          flowerLabel.textContent = surfaceInfo.isNorthAmerica
            ? 'FloristOne Flowers ($79.95+):'
            : 'FloristOne Flowers (US & Canada only):';
          flowerHeaderRow.appendChild(flowerLabel);

          var floralRegionBadge = document.createElement('span');
          floralRegionBadge.className =
            'region-pill-badge' + (surfaceInfo.isNorthAmerica ? '' : ' regional-only');
          setIconText(
            floralRegionBadge,
            surfaceInfo.isNorthAmerica ? '🇺🇸🇨🇦' : '⚠️',
            surfaceInfo.isNorthAmerica ? 'US & CA' : 'US & CA only'
          );
          flowerHeaderRow.appendChild(floralRegionBadge);
          flowerSection.appendChild(flowerHeaderRow);
          flowerSection.appendChild(policyBanner);

          // Inline Destination ZIP & Floral Facet Controls
          var floralControls = floralControlsUI.createFloralControlsController({
            core: core,
            recipientName: recipientName,
            hiddenClass: 'hidden',
            classes: {
              zipStrip: 'popup-zip-bar',
              zipRow: 'popup-zip-input-row',
              zipLabel: 'popup-zip-label',
              zipInput: 'popup-zip-input',
              zipSaveBtn: 'popup-zip-save-btn',
              zipStatus: 'popup-zip-status',
              zipStatusText: 'popup-zip-status-text',
              zipFallbackBtn: 'popup-zip-fallback-btn',
              facetsWrap: 'popup-floral-facets',
              facetsToggle: 'popup-floral-facets-toggle',
              facetsBody: 'popup-floral-facets-body',
              facetGroup: 'popup-facet-group',
              facetGroupLabel: 'popup-facet-group-label',
              facetPills: 'popup-facet-pills',
              facetPill: 'popup-facet-pill',
              facetActions: 'popup-facet-actions',
              facetSaveBtn: 'popup-facet-save-btn',
              facetResetBtn: 'popup-facet-clear-btn',
            },
            zipPlaceholder: 'ZIP / Postal (e.g. 10001)',
            facetsBodyId: panelId + '-facets-body',
            zipSaveLabel: 'Save',
            showFacetSaveButton: true,
            facetSaveLabel: 'Save preferences',
            facetResetLabel: 'Reset',
            getDeliveryZip: function () {
              return activeDeliveryZip;
            },
            setDeliveryZip: function (nextZip) {
              activeDeliveryZip = nextZip;
              if (
                greetingProfileUi &&
                typeof greetingProfileUi.setDeliveryZipExternal === 'function'
              ) {
                greetingProfileUi.setDeliveryZipExternal(activeDeliveryZip);
              }
            },
            getFloralPrefs: function () {
              return activeFloralPrefs;
            },
            setFloralPrefs: function (nextPrefs) {
              activeFloralPrefs = nextPrefs;
            },
            canShowFallback: function () {
              return unifiedGiftCards.length > 0;
            },
            onFilterChange: function () {
              renderPopupFloralView();
            },
            onSave: function (payload) {
              persistCardRecipientProfile(payload);
            },
            onReset: function () {
              renderPopupFloralView();
            },
            onFallbackToGiftCards: function () {
              activeGiftTab = 'giftcards';
              if (typeof syncPopupGiftTabs === 'function') {
                syncPopupGiftTabs();
              } else {
                if (giftCardSection) giftCardSection.classList.remove('popup-panel-hidden');
                if (flowerSection) flowerSection.classList.add('popup-panel-hidden');
              }
            },
          });
          flowerSection.appendChild(floralControls.elements.zipStrip);
          flowerSection.appendChild(floralControls.elements.facetsWrap);

          if (typeof sharedUiFactory.createCheckoutCopyBar === 'function') {
            popupCheckoutCopyBar = sharedUiFactory.createCheckoutCopyBar({
              titleText: 'Ready for FloristOne Checkout',
              renderIconText: setIconText,
              classes: {
                container: 'popup-checkout-copy-bar',
                header: 'popup-checkout-copy-header',
                title: 'popup-checkout-copy-title',
                actions: 'popup-checkout-copy-actions',
                button: 'popup-checkout-copy-btn',
                error: 'popup-checkout-copy-error',
              },
              getShippingAddress: function () {
                return greetingProfileUi.getProfileState().shippingAddress;
              },
              getRecipientPhone: function () {
                return greetingProfileUi.getProfileState().recipientPhone;
              },
              getCardNote: function () {
                return uiEls.greetingTextarea ? uiEls.greetingTextarea.value || '' : '';
              },
              onCopyAnnounce: announcePopupStatus,
            });
            flowerSection.appendChild(popupCheckoutCopyBar.element);
          }

          var bouquetGrid = document.createElement('div');
          bouquetGrid.className = 'bouquet-grid';
          flowerSection.appendChild(bouquetGrid);

          var floralEmptyState = document.createElement('div');
          floralEmptyState.className = 'popup-floral-empty-state hidden';
          floralEmptyState.setAttribute('role', 'status');
          var floralEmptyText = document.createElement('p');
          floralEmptyText.className = 'popup-gift-empty-text';
          floralEmptyText.textContent = 'No bouquets match your active floral filters.';
          var floralClearBtn = document.createElement('button');
          floralClearBtn.type = 'button';
          floralClearBtn.className = 'popup-empty-reset-btn popup-clear-filters-btn';
          floralClearBtn.textContent = 'Clear all filters';
          floralClearBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            activeFloralPrefs = floralControlsUI.sanitizeFloralPrefs(null, core);
            budgetFilter = 'all';
            if (getActiveBudgetFilter() !== 'all') {
              activeBudgetFilter = 'all';
              updateBudgetFilterButtons();
            }
            renderPopupFloralView();
          });
          floralEmptyState.appendChild(floralEmptyText);
          floralEmptyState.appendChild(floralClearBtn);
          flowerSection.appendChild(floralEmptyState);

          function renderPopupFloralView() {
            var zipCheck = floralControls.updateZipStatus();
            var validZip = zipCheck.isSupported ? zipCheck.normalized : '';
            var items = queryCardFlowers();
            bestsellers = items;
            floralControls.updateFacetsToggleLabel();
            floralControls.renderFacetControls(
              items && items.facetCounts ? items.facetCounts : null
            );

            bouquetGrid.innerHTML = '';
            if (!items || items.length === 0) {
              bouquetGrid.classList.add('hidden');
              floralEmptyState.classList.remove('hidden');
              return;
            }
            bouquetGrid.classList.remove('hidden');
            floralEmptyState.classList.add('hidden');

            items.forEach(function (b, index) {
              var slot = 'slot' + (index + 1);
              var cartOccasion = occasionCategory || celebrationType;
              var rawCartUrl =
                core && typeof core.getFloristOneCartUrl === 'function'
                  ? core.getFloristOneCartUrl(b.id, {
                      affiliateId: affiliateId,
                      surface: 'ext_popup',
                      occasion: cartOccasion,
                      slot: slot,
                      deliveryDate: deliveryDateForUrls,
                      now: baseNowDate || undefined,
                      region: region,
                      deliveryZip: validZip || undefined,
                    })
                  : core && typeof core.buildGiftUrl === 'function'
                    ? core.buildGiftUrl(
                        b.id,
                        undefined,
                        'ext_popup__' + cartOccasion + '__' + slot,
                        undefined,
                        affiliateId,
                        undefined,
                        deliveryDateForUrls || validZip
                          ? {
                              deliveryDate: deliveryDateForUrls,
                              deliveryZip: validZip || undefined,
                              now: baseNowDate || undefined,
                              region: region,
                            }
                          : undefined
                      )
                    : b.cartUrl || '';
              var cartUrl = normalizeHttpsUrl(rawCartUrl || b.cartUrl || '');
              var thumbSrc = normalizeHttpsUrl(b.thumbnailImage || b.detailImage || '');
              var hasPrice = typeof b.price === 'number' && isFinite(b.price);
              var priceText = hasPrice ? '$' + b.price.toFixed(2) : '';
              var bouquetName = b.name || 'Bouquet';

              var bouquetCard = document.createElement('a');
              bouquetCard.href = cartUrl;
              bouquetCard.setAttribute('href', cartUrl);
              bouquetCard.target = '_blank';
              bouquetCard.rel = 'noopener noreferrer';
              bouquetCard.className = 'bouquet-card';
              bouquetCard.dataset.sku = b.id || '';

              var thumbWrap = document.createElement('div');
              thumbWrap.className = 'bouquet-thumb-wrap';

              var img = document.createElement('img');
              img.className = 'bouquet-thumb';
              img.src = thumbSrc;
              img.setAttribute('src', thumbSrc);
              img.alt = '';
              img.setAttribute('alt', '');
              img.loading = 'lazy';
              img.setAttribute('loading', 'lazy');
              img.decoding = 'async';
              img.width = 96;
              img.height = 96;
              img.setAttribute('width', '96');
              img.setAttribute('height', '96');

              var fallbackEl = document.createElement('span');
              fallbackEl.className = 'bouquet-thumb-fallback';
              fallbackEl.setAttribute('aria-hidden', 'true');
              fallbackEl.textContent = '💐';

              var activateFallback = function () {
                img.onerror = null;
                img.classList.add('hidden');
                thumbWrap.classList.add('is-fallback');
              };
              img.onerror = activateFallback;
              img.addEventListener('error', activateFallback);
              if (!thumbSrc) {
                activateFallback();
              }

              thumbWrap.appendChild(img);
              thumbWrap.appendChild(fallbackEl);

              var infoEl = document.createElement('div');
              infoEl.className = 'bouquet-info';

              var nameEl = document.createElement('span');
              nameEl.className = 'bouquet-name';
              nameEl.textContent = bouquetName;

              infoEl.appendChild(nameEl);
              if (priceText) {
                var priceEl = document.createElement('span');
                priceEl.className = 'bouquet-price';
                priceEl.textContent = priceText;
                infoEl.appendChild(priceEl);
              }

              var attrTags = [];
              if (b.vaseIncluded) attrTags.push('Vase');
              if (b.petSafe) attrTags.push('Pet-Safe');
              if (attrTags.length > 0) {
                var tagsWrap = document.createElement('div');
                tagsWrap.className = 'bouquet-attr-tags';
                attrTags.forEach(function (t) {
                  var tagSpan = document.createElement('span');
                  tagSpan.className = 'bouquet-attr-tag';
                  tagSpan.textContent = t;
                  tagsWrap.appendChild(tagSpan);
                });
                infoEl.appendChild(tagsWrap);
              }

              var ctaEl = document.createElement('span');
              ctaEl.className = 'bouquet-cta';
              var ctaLabelEl = document.createElement('span');
              ctaLabelEl.textContent = 'Order ';
              var ctaArrowEl = document.createElement('span');
              ctaArrowEl.setAttribute('aria-hidden', 'true');
              ctaArrowEl.textContent = '↗';
              ctaEl.appendChild(ctaLabelEl);
              ctaEl.appendChild(ctaArrowEl);
              infoEl.appendChild(ctaEl);

              bouquetCard.appendChild(thumbWrap);
              bouquetCard.appendChild(infoEl);

              bouquetCard.addEventListener('click', function (e) {
                e.stopPropagation();
                var telemetry = getTelemetry();
                if (telemetry && typeof telemetry.logOutboundClick === 'function') {
                  try {
                    telemetry.logOutboundClick({
                      surface: 'ext_popup',
                      occasion: occasionCategory || celebrationType,
                      slot: slot,
                      actionType: 'order',
                      sku: b.id,
                    });
                  } catch (_) {}
                }
              });
              bouquetGrid.appendChild(bouquetCard);
            });
          }

          syncPopupFloralControls = floralControls.syncControls;

          refreshPopupFloralViewFn = renderPopupFloralView;
          renderPopupFloralView();

          if (unifiedGiftCards.length > 0) {
            var popupFallbackBtn = document.createElement('button');
            popupFallbackBtn.type = 'button';
            popupFallbackBtn.className = 'popup-digital-fallback-link';
            popupFallbackBtn.textContent = deliveryPolicy.digitalFallbackCta;
            popupFallbackBtnRef = popupFallbackBtn;
            popupFallbackBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              activeGiftTab = 'giftcards';
              if (typeof syncPopupGiftTabs === 'function') {
                syncPopupGiftTabs();
              }
              if (popupGcTab && typeof popupGcTab.focus === 'function') {
                popupGcTab.focus();
              }
            });
            flowerSection.appendChild(popupFallbackBtn);
          }
        }

        // --- EMPTY STATE WHEN NO GIFTS MATCH ACTIVE BUDGET FILTER ---
        if (
          (!bestsellers || bestsellers.length === 0) &&
          unifiedGiftCards.length === 0 &&
          (surfaceInfo.isNorthAmerica || budgetFilter !== 'all')
        ) {
          emptyGiftsSection = document.createElement('div');
          emptyGiftsSection.className = 'popup-gift-empty-state';
          emptyGiftsSection.setAttribute('role', 'status');

          var emptyMsg = document.createElement('p');
          emptyMsg.className = 'popup-gift-empty-text';
          emptyMsg.textContent = 'No gifts match this budget filter (bouquets start at $79.95).';
          emptyGiftsSection.appendChild(emptyMsg);

          var emptyResetBtn = document.createElement('button');
          emptyResetBtn.type = 'button';
          emptyResetBtn.className = 'popup-empty-reset-btn';
          emptyResetBtn.textContent = 'Show All Budgets';
          emptyResetBtn.addEventListener('click', function (e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            setBudgetFilter('all');
          });
          emptyGiftsSection.appendChild(emptyResetBtn);
        }

        // Append gift sections in sort order (flowers first by default so bouquets remain prominent)
        if (addresslessSection) giftsSubPanel.appendChild(addresslessSection);
        var giftSectionsTarget =
          popupGiftPanelsWrap ||
          (typeof addressDeliveryPanel !== 'undefined' && addressDeliveryPanel) ||
          giftsSubPanel;
        if (sortOrder === 'price_asc') {
          if (giftCardSection) giftSectionsTarget.appendChild(giftCardSection);
          if (flowerSection) giftSectionsTarget.appendChild(flowerSection);
        } else {
          if (flowerSection) giftSectionsTarget.appendChild(flowerSection);
          if (giftCardSection) giftSectionsTarget.appendChild(giftCardSection);
        }
        if (popupGiftPanelsWrap) {
          if (typeof addressDeliveryPanel !== 'undefined' && addressDeliveryPanel) {
            addressDeliveryPanel.appendChild(popupGiftPanelsWrap);
          } else {
            giftsSubPanel.appendChild(popupGiftPanelsWrap);
          }
        }
        if (emptyGiftsSection) {
          if (typeof addressDeliveryPanel !== 'undefined' && addressDeliveryPanel) {
            addressDeliveryPanel.appendChild(emptyGiftsSection);
          } else {
            giftsSubPanel.appendChild(emptyGiftsSection);
          }
        }
        if (typeof addressDeliveryPanel !== 'undefined' && addressDeliveryPanel) {
          giftsSubPanel.appendChild(addressDeliveryPanel);
        }
        if (
          popupTabsRow &&
          compositeCtrlApi &&
          typeof compositeCtrlApi.createCompositeController === 'function'
        ) {
          if (giftCardSection && !giftCardSection.id) {
            giftCardSection.id = panelId + '-panel-giftcards';
          }
          if (flowerSection && !flowerSection.id) {
            flowerSection.id = panelId + '-panel-flowers';
          }
          popupGiftTabsController = compositeCtrlApi.createCompositeController({
            container: popupTabsRow,
            mode: 'tablist',
            items: [popupAllTab, popupGcTab, popupFlTab],
            panels: [popupGiftPanelsWrap, giftCardSection, flowerSection],
            idPrefix: panelId + '-gift-tab',
            stopPropagation: true,
            onSelect: function (btnEl) {
              var nextGiftTab = (btnEl && btnEl.dataset && btnEl.dataset.tab) || 'all';
              activeGiftTab =
                nextGiftTab === 'giftcards' || nextGiftTab === 'flowers' ? nextGiftTab : 'all';
              applyPopupGiftTabPanels();
            },
          });
        }

        if (!surfaceInfo.isNorthAmerica && unifiedGiftCards.length === 0) {
          if (addresslessSection && typeof syncDeliveryMode === 'function') {
            activeDeliveryMode = 'no_address';
            syncDeliveryMode();
          } else {
            var intlEmptyState = document.createElement('div');
            intlEmptyState.className = 'popup-intl-empty-state';
            intlEmptyState.setAttribute('role', 'status');

            var intlEmptyTitle = document.createElement('p');
            intlEmptyTitle.className = 'popup-intl-empty-title';
            setIconText(intlEmptyTitle, '🌍', 'Global Digital Gifts');

            var intlEmptyDesc = document.createElement('p');
            intlEmptyDesc.className = 'popup-intl-empty-desc';
            intlEmptyDesc.textContent =
              'Available worldwide · US & Canada floral delivery is hidden in International mode.';

            var switchUsBtn = document.createElement('button');
            switchUsBtn.type = 'button';
            switchUsBtn.className = 'popup-intl-switch-btn';
            switchUsBtn.textContent = 'Sending to US or Canada? Switch to US & Canada';
            switchUsBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              setRegion('US');
            });

            intlEmptyState.appendChild(intlEmptyTitle);
            intlEmptyState.appendChild(intlEmptyDesc);
            intlEmptyState.appendChild(switchUsBtn);
            giftsSubPanel.appendChild(intlEmptyState);
          }
        }

        // --- EXPLICIT OPT-IN CALENDAR EVENT ACTIONS ---
        var calendarActionsSection = document.createElement('div');
        calendarActionsSection.className = 'card-calendar-actions';

        var actionsRow = document.createElement('div');
        actionsRow.className = 'card-calendar-actions-row';

        var actionFeedback = document.createElement('div');
        actionFeedback.className = 'card-action-feedback hidden';
        actionFeedback.setAttribute('role', 'status');
        actionFeedback.setAttribute('aria-live', 'polite');

        function showCardFeedback(message, isError) {
          setLiveRegionRole(actionFeedback, Boolean(isError));
          actionFeedback.textContent = message;
          actionFeedback.className = 'card-action-feedback ' + (isError ? 'error' : 'success');
        }

        function buildEnrichButtonLabel() {
          var activeRem =
            currentSettings && Array.isArray(currentSettings.reminders)
              ? currentSettings.reminders
              : [7, 3];
          if (activeRem.length > 0) {
            var remLabel = activeRem
              .map(function (d) {
                return d + 'd';
              })
              .join('/');
            return '✨ Enrich Event (Add Links & ' + remLabel + ' Alerts)';
          }
          return '✨ Enrich Event (Add Gift Links)';
        }

        var inlineEditHost = document.createElement('div');
        inlineEditHost.className = 'inline-edit-host hidden';
        var activeInlineEditTrigger = null;

        var footerDeleteConfirmHost = document.createElement('div');
        footerDeleteConfirmHost.className = 'footer-delete-confirm-host hidden';
        var activeFooterDeleteTrigger = null;

        function scrollElementIntoViewNearest(el) {
          if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }
        }

        function closeInlineEditHost(options) {
          var opts = options || {};
          var trigger = activeInlineEditTrigger;
          inlineEditHost.classList.add('hidden');
          inlineEditHost.innerHTML = '';
          activeInlineEditTrigger = null;
          if (activeInlineEditController && activeInlineEditController.host === inlineEditHost) {
            activeInlineEditController = null;
          }
          if (opts.restoreFocus) {
            restorePopupFocus(
              [
                trigger,
                function () {
                  return card.querySelector('.card-edit-btn');
                },
                function () {
                  return card.querySelector('.card-accordion-trigger');
                },
              ],
              '#syncAllEventsBtn'
            );
          }
        }

        function closeFooterDeleteConfirm(options) {
          var opts = options || {};
          var trigger = activeFooterDeleteTrigger;
          footerDeleteConfirmHost.classList.add('hidden');
          footerDeleteConfirmHost.innerHTML = '';
          activeFooterDeleteTrigger = null;
          if (trigger && typeof trigger.setAttribute === 'function') {
            trigger.setAttribute('aria-expanded', 'false');
          }
          if (opts.restoreFocus) {
            restorePopupFocus(
              [
                trigger,
                function () {
                  return card.querySelector('.card-accordion-trigger');
                },
              ],
              '#syncAllEventsBtn'
            );
          }
        }

        function parseMonthDayFromCelebration(target) {
          var rawDate =
            (target &&
              (target.date || (target.start && (target.start.date || target.start.dateTime)))) ||
            '';
          var match = String(rawDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (match) {
            return { month: parseInt(match[2], 10), day: parseInt(match[3], 10) };
          }
          var fallback = new Date();
          return { month: fallback.getMonth() + 1, day: fallback.getDate() };
        }

        function mapCelebrationToEditOccasion(target) {
          var cType = String((target && target.celebrationType) || '').toLowerCase();
          var cat = String((target && target.occasionCategory) || '').toLowerCase();
          if (cType === 'anniversary' || cat === 'anniversary') return 'anniversary';
          if (cType === 'birthday' || cat === 'birthday') return 'birthday';
          return 'other';
        }

        function isItemRecurring(target) {
          var storage = getStorage();
          if (storage && typeof storage.isRecurringCelebration === 'function') {
            return storage.isRecurringCelebration(target);
          }
          return Boolean(
            target &&
            (target.recurringEventId ||
              (Array.isArray(target.recurrence) && target.recurrence.length > 0))
          );
        }

        function createInlineDeleteConfirmBox(opts) {
          var target = opts.target;
          var isCompanion = Boolean(opts.isCompanion);
          var recurringFlag = isItemRecurring(target);
          var displayLabel = target.rawTitle || target.recipientName || recipientName;

          var deleteConfirmBox = document.createElement('div');
          deleteConfirmBox.className =
            'inline-delete-confirm' + (opts.initiallyHidden ? ' hidden' : '');
          deleteConfirmBox.setAttribute('role', 'alertdialog');
          deleteConfirmBox.setAttribute('aria-label', 'Confirm delete celebration');

          var confirmText = document.createElement('p');
          confirmText.className = 'inline-delete-confirm-text';
          confirmText.textContent =
            'Permanently delete "' +
            displayLabel +
            '" from Google Calendar?' +
            (recurringFlag ? ' This will delete the entire recurring yearly series.' : '');

          var confirmActions = document.createElement('div');
          confirmActions.className = 'inline-delete-confirm-actions';

          var confirmDeleteBtn = document.createElement('button');
          confirmDeleteBtn.type = 'button';
          confirmDeleteBtn.className = 'btn-confirm-delete';
          confirmDeleteBtn.dataset.action = 'confirm-delete';
          var confirmDeleteLabel = recurringFlag ? 'Delete Series' : 'Confirm Delete';
          confirmDeleteBtn.textContent = confirmDeleteLabel;
          confirmDeleteBtn.setAttribute(
            'aria-label',
            formatLabelInName(confirmDeleteLabel, displayLabel)
          );

          var cancelDeleteBtn = document.createElement('button');
          cancelDeleteBtn.type = 'button';
          cancelDeleteBtn.className = 'btn-cancel-delete';
          cancelDeleteBtn.dataset.action = 'cancel-delete';
          cancelDeleteBtn.textContent = 'Keep Event';

          function dismissConfirm() {
            if (typeof opts.onDismiss === 'function') {
              opts.onDismiss();
            }
          }

          cancelDeleteBtn.addEventListener('click', function (e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            dismissConfirm();
          });

          deleteConfirmBox.addEventListener('keydown', function (e) {
            if (e && e.key === 'Escape') {
              if (typeof e.preventDefault === 'function') e.preventDefault();
              if (typeof e.stopPropagation === 'function') e.stopPropagation();
              dismissConfirm();
            }
          });

          confirmDeleteBtn.addEventListener('click', async function (e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            var storage = getStorage();
            if (!storage || typeof storage.deleteCelebrationEvent !== 'function') {
              capturePopupError('deleteCelebration', 'Delete action unavailable.', {
                isCompanion: isCompanion,
                isRecurring: recurringFlag,
              });
              if (typeof opts.onError === 'function') {
                opts.onError('Delete action unavailable.');
              }
              return;
            }
            confirmDeleteBtn.disabled = true;
            confirmDeleteBtn.textContent = 'Deleting...';
            var delRes = await runPopupWorkflow(
              'deleteCelebration',
              function () {
                return storage.deleteCelebrationEvent(target, { interactive: true });
              },
              {
                meta: {
                  isCompanion: isCompanion,
                  isRecurring: recurringFlag,
                },
                onError: function (_err, caughtMsg) {
                  return { ok: false, error: caughtMsg || 'Could not delete celebration.' };
                },
              }
            );
            if (delRes && delRes.ok) {
              if (isCompanion) {
                item.hasYearlyLinks = false;
                item.companionEventId = null;
                closeInlineEditHost();
                closeFooterDeleteConfirm();
                renderCardCalendarActions();
                showCardFeedback('✓ Yearly reminder copy deleted.', false);
                restorePopupFocus(
                  [
                    function () {
                      return actionsRow.querySelector('.btn-create-copy');
                    },
                    function () {
                      return card.querySelector('.card-accordion-trigger');
                    },
                  ],
                  '#syncAllEventsBtn'
                );
                return;
              }

              var deletedTargetId = delRes.targetEventId || target.id;
              if (Array.isArray(loadedCelebrations)) {
                loadedCelebrations = loadedCelebrations.filter(function (ev) {
                  if (!ev) return false;
                  if (ev.id === target.id || ev.id === deletedTargetId) return false;
                  if (
                    delRes.isRecurring &&
                    ev.recurringEventId &&
                    ev.recurringEventId === deletedTargetId
                  ) {
                    return false;
                  }
                  return true;
                });
              }
              if (expandedCelebrationId === itemKey) {
                expandedCelebrationId = null;
              }
              closeInlineEditHost();
              closeFooterDeleteConfirm();
              syncToolbarBadge(currentSettings);
              renderCelebrationsPage();

              var undoSnap = delRes.undoSnapshot;
              showUndoToast('Deleted ' + displayLabel, async function () {
                var undoStorage = getStorage();
                if (
                  !undoStorage ||
                  typeof undoStorage.restoreDeletedCelebrationEvent !== 'function'
                ) {
                  return {
                    ok: false,
                    action: 'undoDeleteCelebration',
                    error: 'Undo delete is unavailable right now.',
                  };
                }
                var restoreRes = await undoStorage.restoreDeletedCelebrationEvent(undoSnap, {
                  interactive: true,
                });
                if (restoreRes && restoreRes.ok && restoreRes.celebration) {
                  if (!Array.isArray(loadedCelebrations)) loadedCelebrations = [];
                  var restoredId = restoreRes.celebration.id;
                  loadedCelebrations = loadedCelebrations.filter(function (ev) {
                    return ev && (!restoredId || ev.id !== restoredId);
                  });
                  loadedCelebrations.push(restoreRes.celebration);
                  loadedCelebrations.sort(function (a, b) {
                    return (a.daysUntil || 0) - (b.daysUntil || 0);
                  });
                  syncToolbarBadge(currentSettings);
                  renderCelebrationsPage();
                  restorePopupFocus(
                    [
                      restoredId
                        ? '.celebration-card[data-event-id="' +
                          escapeCssAttrValue(restoredId) +
                          '"] .card-accordion-trigger'
                        : null,
                      '.celebration-card .card-accordion-trigger',
                    ],
                    '#syncAllEventsBtn'
                  );
                  return { ok: true, action: 'undoDeleteCelebration' };
                }
                return {
                  ok: false,
                  action: 'undoDeleteCelebration',
                  error:
                    (restoreRes && restoreRes.error) || 'Could not restore deleted celebration.',
                };
              });
              restorePopupFocus(
                [
                  '#undoDismissBtn',
                  '.celebration-card .card-accordion-trigger',
                  '#toggleQuickAddBtn',
                ],
                '#syncAllEventsBtn'
              );
            } else {
              if (typeof opts.onError === 'function') {
                opts.onError((delRes && delRes.error) || 'Could not delete celebration.');
              }
              confirmDeleteBtn.disabled = false;
              confirmDeleteBtn.textContent = recurringFlag ? 'Delete Series' : 'Confirm Delete';
            }
          });

          confirmActions.appendChild(confirmDeleteBtn);
          confirmActions.appendChild(cancelDeleteBtn);
          deleteConfirmBox.appendChild(confirmText);
          deleteConfirmBox.appendChild(confirmActions);

          return {
            box: deleteConfirmBox,
            confirmDeleteBtn: confirmDeleteBtn,
            cancelDeleteBtn: cancelDeleteBtn,
          };
        }

        function renderFooterDeleteConfirm(deleteTarget, triggerBtn) {
          closeInlineEditHost();
          closeFooterDeleteConfirm();
          activeFooterDeleteTrigger = triggerBtn || null;
          if (triggerBtn && typeof triggerBtn.setAttribute === 'function') {
            triggerBtn.setAttribute('aria-expanded', 'true');
          }
          var confirmDialog = createInlineDeleteConfirmBox({
            target: deleteTarget,
            isCompanion: false,
            initiallyHidden: false,
            onDismiss: function () {
              closeFooterDeleteConfirm({ restoreFocus: true });
            },
            onError: function (message) {
              showCardFeedback(message, true);
            },
          });
          footerDeleteConfirmHost.appendChild(confirmDialog.box);
          footerDeleteConfirmHost.classList.remove('hidden');
          scrollElementIntoViewNearest(confirmDialog.box);
          if (typeof confirmDialog.confirmDeleteBtn.focus === 'function') {
            confirmDialog.confirmDeleteBtn.focus();
          }
        }

        function renderInlineEditPanel(editTarget, options) {
          var editOpts = options || {};
          var isCompanionEdit = Boolean(editOpts.isCompanionCopy);
          var startInDeleteConfirm = Boolean(editOpts.openDeleteConfirm);
          closeFooterDeleteConfirm();
          activeInlineEditTrigger = editOpts.triggerBtn || null;
          inlineEditHost.innerHTML = '';
          inlineEditHost.classList.remove('hidden');
          activeInlineEditController = {
            host: inlineEditHost,
            close: closeInlineEditHost,
          };

          var form = document.createElement('form');
          form.className = 'inline-edit-form';
          form.setAttribute('novalidate', '');
          form.setAttribute(
            'aria-label',
            isCompanionEdit ? 'Edit Yearly reminder copy' : 'Edit celebration details'
          );

          var initialDate = parseMonthDayFromCelebration(editTarget);
          var selectedOccasion = mapCelebrationToEditOccasion(editTarget);
          var initialNotes =
            typeof editTarget.description === 'string'
              ? core && typeof core.cleanExistingNotes === 'function'
                ? core.cleanExistingNotes(editTarget.description)
                : editTarget.description.trim()
              : '';
          var recurringFlag = isItemRecurring(editTarget);
          var displayLabel = editTarget.rawTitle || editTarget.recipientName || recipientName;

          // Recipient Name
          var nameField = document.createElement('div');
          nameField.className = 'inline-edit-field';
          var nameId = panelId + '-edit-name';
          var nameLabel = document.createElement('label');
          nameLabel.className = 'inline-edit-label';
          nameLabel.setAttribute('for', nameId);
          nameLabel.textContent = 'Recipient Name';
          var nameInput = document.createElement('input');
          nameInput.type = 'text';
          nameInput.id = nameId;
          nameInput.className = 'inline-edit-input';
          nameInput.maxLength = 120;
          nameInput.value = editTarget.recipientName || recipientName || '';
          nameField.appendChild(nameLabel);
          nameField.appendChild(nameInput);
          form.appendChild(nameField);

          // Occasion segmented pills
          var occField = document.createElement('div');
          occField.className = 'inline-edit-field';
          var occLabel = document.createElement('span');
          occLabel.className = 'inline-edit-label';
          occLabel.textContent = 'Occasion';
          var occGroup = document.createElement('div');
          occGroup.className = 'occasion-pills-grid inline-edit-occasion-grid';
          occGroup.setAttribute('role', 'radiogroup');
          occGroup.setAttribute('aria-label', 'Occasion');

          var occChoices = [
            { value: 'birthday', label: 'Birthday' },
            { value: 'anniversary', label: 'Anniversary' },
            { value: 'other', label: 'Other' },
          ];
          var occButtons = [];
          var occController = null;
          function syncEditOccasionPills() {
            var matchedBtn = null;
            occButtons.forEach(function (btn) {
              var isActive = btn.dataset.occasion === selectedOccasion;
              if (isActive) matchedBtn = btn;
              btn.classList.toggle('active', isActive);
              btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
              btn.setAttribute('tabindex', isActive ? '0' : '-1');
            });
            if (occController) {
              occController.sync(matchedBtn || occButtons[0]);
            }
          }
          occChoices.forEach(function (choice) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'occasion-pill-btn';
            btn.dataset.occasion = choice.value;
            btn.setAttribute('role', 'radio');
            btn.textContent = choice.label;
            occButtons.push(btn);
            occGroup.appendChild(btn);
          });
          syncEditOccasionPills();
          if (
            compositeCtrlApi &&
            typeof compositeCtrlApi.createCompositeController === 'function'
          ) {
            occController = compositeCtrlApi.createCompositeController({
              container: occGroup,
              mode: 'radiogroup',
              items: occButtons,
              stopPropagation: true,
              onSelect: function (selectedBtn) {
                if (!selectedBtn || !selectedBtn.dataset) return;
                selectedOccasion = selectedBtn.dataset.occasion || 'other';
              },
            });
          } else {
            occButtons.forEach(function (btn) {
              btn.addEventListener('click', function (e) {
                if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
                selectedOccasion = btn.dataset.occasion || 'other';
                syncEditOccasionPills();
              });
            });
          }
          occField.appendChild(occLabel);
          occField.appendChild(occGroup);
          form.appendChild(occField);

          // Side-by-side Month & Day
          var dateGrid = document.createElement('div');
          dateGrid.className = 'creator-date-grid inline-edit-date-grid';

          var monthField = document.createElement('div');
          monthField.className = 'inline-edit-field';
          var monthId = panelId + '-edit-month';
          var monthLabel = document.createElement('label');
          monthLabel.className = 'inline-edit-label';
          monthLabel.setAttribute('for', monthId);
          monthLabel.textContent = 'Month';
          var monthSelect = document.createElement('select');
          monthSelect.id = monthId;
          monthSelect.className = 'creator-select inline-edit-select';
          var monthNames = [
            'January',
            'February',
            'March',
            'April',
            'May',
            'June',
            'July',
            'August',
            'September',
            'October',
            'November',
            'December',
          ];
          for (var mi = 1; mi <= 12; mi++) {
            var mOpt = document.createElement('option');
            mOpt.value = String(mi);
            mOpt.textContent = monthNames[mi - 1];
            if (mi === initialDate.month) mOpt.selected = true;
            monthSelect.appendChild(mOpt);
          }
          monthSelect.value = String(initialDate.month);
          monthField.appendChild(monthLabel);
          monthField.appendChild(monthSelect);

          var dayField = document.createElement('div');
          dayField.className = 'inline-edit-field';
          var dayId = panelId + '-edit-day';
          var dayLabel = document.createElement('label');
          dayLabel.className = 'inline-edit-label';
          dayLabel.setAttribute('for', dayId);
          dayLabel.textContent = 'Day';
          var daySelect = document.createElement('select');
          daySelect.id = dayId;
          daySelect.className = 'creator-select inline-edit-select';
          for (var di = 1; di <= 31; di++) {
            var dOpt = document.createElement('option');
            dOpt.value = String(di);
            dOpt.textContent = String(di);
            if (di === initialDate.day) dOpt.selected = true;
            daySelect.appendChild(dOpt);
          }
          daySelect.value = String(initialDate.day);
          dayField.appendChild(dayLabel);
          dayField.appendChild(daySelect);

          dateGrid.appendChild(monthField);
          dateGrid.appendChild(dayField);
          form.appendChild(dateGrid);

          // Repeat yearly toggle
          var repeatRow = document.createElement('label');
          repeatRow.className = 'inline-edit-checkbox-row';
          var repeatCheckbox = document.createElement('input');
          repeatCheckbox.type = 'checkbox';
          repeatCheckbox.className = 'inline-edit-repeat-checkbox';
          repeatCheckbox.checked = recurringFlag;
          var repeatSpan = document.createElement('span');
          repeatSpan.textContent = 'Repeat yearly';
          repeatRow.appendChild(repeatCheckbox);
          repeatRow.appendChild(repeatSpan);
          form.appendChild(repeatRow);

          // Personal Notes
          var notesField = document.createElement('div');
          notesField.className = 'inline-edit-field';
          var notesId = panelId + '-edit-notes';
          var notesLabel = document.createElement('label');
          notesLabel.className = 'inline-edit-label';
          notesLabel.setAttribute('for', notesId);
          notesLabel.textContent = 'Personal Notes';
          var notesInput = document.createElement('input');
          notesInput.type = 'text';
          notesInput.id = notesId;
          notesInput.className = 'inline-edit-input';
          notesInput.placeholder = 'Optional notes (gift links stay preserved)';
          notesInput.value = initialNotes;
          notesField.appendChild(notesLabel);
          notesField.appendChild(notesInput);
          form.appendChild(notesField);

          var editFeedback = document.createElement('div');
          var editFeedbackId = panelId + '-edit-error';
          editFeedback.id = editFeedbackId;
          editFeedback.className = 'inline-edit-feedback hidden';
          editFeedback.setAttribute('role', 'alert');
          form.appendChild(editFeedback);

          function clearInlineEditErrors() {
            var a11y = getA11yHelpers();
            if (a11y && typeof a11y.clearFieldValidationError === 'function') {
              a11y.clearFieldValidationError([nameInput, monthSelect, daySelect], editFeedback);
            } else {
              nameInput.removeAttribute('aria-invalid');
              nameInput.removeAttribute('aria-describedby');
              monthSelect.removeAttribute('aria-invalid');
              monthSelect.removeAttribute('aria-describedby');
              daySelect.removeAttribute('aria-invalid');
              daySelect.removeAttribute('aria-describedby');
              editFeedback.textContent = '';
              editFeedback.classList.add('hidden');
            }
          }

          function setInlineEditError(fieldEl, message) {
            var a11y = getA11yHelpers();
            if (a11y && typeof a11y.setFieldValidationError === 'function') {
              a11y.setFieldValidationError(fieldEl, editFeedback, message, {
                errorId: editFeedbackId,
              });
            } else {
              editFeedback.textContent = message;
              editFeedback.classList.remove('hidden');
              if (fieldEl && typeof fieldEl.setAttribute === 'function') {
                fieldEl.setAttribute('aria-invalid', 'true');
                fieldEl.setAttribute('aria-describedby', editFeedbackId);
              }
              if (fieldEl && typeof fieldEl.focus === 'function') {
                fieldEl.focus();
              }
            }
          }

          nameInput.addEventListener('input', function () {
            if (nameInput.getAttribute('aria-invalid') === 'true') {
              clearInlineEditErrors();
            }
          });
          monthSelect.addEventListener('change', function () {
            if (
              monthSelect.getAttribute('aria-invalid') === 'true' ||
              daySelect.getAttribute('aria-invalid') === 'true'
            ) {
              clearInlineEditErrors();
            }
          });
          daySelect.addEventListener('change', function () {
            if (
              monthSelect.getAttribute('aria-invalid') === 'true' ||
              daySelect.getAttribute('aria-invalid') === 'true'
            ) {
              clearInlineEditErrors();
            }
          });

          // Action Row
          var actionRow = document.createElement('div');
          actionRow.className = 'inline-edit-actions';

          var leftActions = document.createElement('div');
          leftActions.className = 'inline-edit-actions-left';

          var saveBtn = document.createElement('button');
          saveBtn.type = 'submit';
          saveBtn.className = 'btn-inline-save';
          saveBtn.dataset.action = 'save-edit';
          saveBtn.textContent = 'Save Changes';

          var cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'btn-inline-cancel';
          cancelBtn.dataset.action = 'cancel-edit';
          cancelBtn.textContent = 'Cancel';
          cancelBtn.addEventListener('click', function (e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            closeInlineEditHost({ restoreFocus: true });
          });

          leftActions.appendChild(saveBtn);
          leftActions.appendChild(cancelBtn);
          actionRow.appendChild(leftActions);

          var deleteBtn = document.createElement('button');
          deleteBtn.type = 'button';
          deleteBtn.className = 'btn-inline-delete';
          deleteBtn.dataset.action = 'delete-event';
          var deleteBtnLabel = isCompanionEdit ? 'Delete Copy' : 'Delete Event';
          deleteBtn.textContent = deleteBtnLabel;
          deleteBtn.setAttribute('aria-label', formatLabelInName(deleteBtnLabel, displayLabel));
          actionRow.appendChild(deleteBtn);
          form.appendChild(actionRow);

          // Two-step inline delete confirmation panel
          var editDeleteConfirm = createInlineDeleteConfirmBox({
            target: editTarget,
            isCompanion: isCompanionEdit,
            initiallyHidden: !startInDeleteConfirm,
            onDismiss: function () {
              editDeleteConfirm.box.classList.add('hidden');
              restorePopupFocus([deleteBtn, cancelBtn], '#syncAllEventsBtn');
            },
            onError: function (message) {
              editFeedback.textContent = message;
              editFeedback.classList.remove('hidden');
            },
          });
          var deleteConfirmBox = editDeleteConfirm.box;
          var confirmDeleteBtn = editDeleteConfirm.confirmDeleteBtn;
          form.appendChild(deleteConfirmBox);

          deleteBtn.addEventListener('click', function (e) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            deleteConfirmBox.classList.remove('hidden');
            scrollElementIntoViewNearest(deleteConfirmBox);
            restorePopupFocus([confirmDeleteBtn, editDeleteConfirm.cancelDeleteBtn], deleteBtn);
          });

          form.addEventListener('submit', async function (e) {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();

            clearInlineEditErrors();
            var storage = getStorage();
            if (!storage || typeof storage.updateCelebrationEvent !== 'function') {
              capturePopupError('editCelebration', 'Edit action unavailable.', {
                isCompanion: isCompanionEdit,
              });
              editFeedback.textContent = 'Edit action unavailable.';
              editFeedback.classList.remove('hidden');
              return;
            }

            var nextName = String(nameInput.value || '').trim();
            if (!nextName) {
              setInlineEditError(nameInput, 'Recipient name is required.');
              return;
            }
            var monthVal = parseInt(monthSelect.value, 10);
            var dayVal = parseInt(daySelect.value, 10);
            if (typeof storage.validateCelebrationDate === 'function') {
              var dateCheck = storage.validateCelebrationDate(monthVal, dayVal);
              if (!dateCheck.ok) {
                setInlineEditError(daySelect, dateCheck.error);
                return;
              }
            }

            var nextNotes = String(notesInput.value || '').trim();
            var notesModified = nextNotes !== initialNotes.trim();
            editFeedback.classList.add('hidden');
            saveBtn.disabled = true;
            saveBtn.textContent = 'Saving...';

            var updateRes = await runPopupWorkflow(
              'editCelebration',
              function () {
                return storage.updateCelebrationEvent(
                  editTarget,
                  {
                    recipientName: nextName,
                    occasion: selectedOccasion,
                    month: monthVal,
                    day: dayVal,
                    repeatYearly: Boolean(repeatCheckbox.checked),
                    notes: nextNotes,
                    notesModified: notesModified,
                  },
                  { interactive: true }
                );
              },
              {
                meta: {
                  isCompanion: isCompanionEdit,
                  repeatYearly: Boolean(repeatCheckbox.checked),
                  notesModified: notesModified,
                },
                onError: function (_err, caughtMsg) {
                  return { ok: false, error: caughtMsg || 'Could not update celebration.' };
                },
              }
            );

            if (updateRes && updateRes.ok) {
              if (isCompanionEdit) {
                closeInlineEditHost({ restoreFocus: true });
                showCardFeedback('✓ Yearly reminder copy updated.', false);
                return;
              }

              var updatedItem = updateRes.celebration;
              if (updatedItem && Array.isArray(loadedCelebrations)) {
                loadedCelebrations = loadedCelebrations.map(function (ev) {
                  if (ev && (ev.id === editTarget.id || ev.id === updateRes.targetEventId)) {
                    return Object.assign({}, ev, updatedItem, { id: ev.id });
                  }
                  return ev;
                });
                loadedCelebrations.sort(function (a, b) {
                  return (a.daysUntil || 0) - (b.daysUntil || 0);
                });
              }
              closeInlineEditHost();
              syncToolbarBadge(currentSettings);
              renderCelebrationsPage();

              var updatedTitle =
                (updatedItem && (updatedItem.rawTitle || updatedItem.recipientName)) || nextName;
              var editUndoSnap = updateRes.undoSnapshot;
              var editedEventId = editTarget.id || updateRes.targetEventId || '';
              showUndoToast('Updated ' + updatedTitle, async function () {
                var undoStorage = getStorage();
                if (!undoStorage || typeof undoStorage.undoCelebrationEdit !== 'function') {
                  return {
                    ok: false,
                    action: 'undoEditCelebration',
                    error: 'Undo edit is unavailable right now.',
                  };
                }
                var revertRes = await undoStorage.undoCelebrationEdit(editUndoSnap, {
                  interactive: true,
                });
                if (revertRes && revertRes.ok && revertRes.celebration) {
                  if (Array.isArray(loadedCelebrations)) {
                    loadedCelebrations = loadedCelebrations.map(function (ev) {
                      if (
                        ev &&
                        (ev.id === revertRes.eventId || ev.id === revertRes.targetEventId)
                      ) {
                        return Object.assign({}, ev, revertRes.celebration);
                      }
                      return ev;
                    });
                    loadedCelebrations.sort(function (a, b) {
                      return (a.daysUntil || 0) - (b.daysUntil || 0);
                    });
                  }
                  syncToolbarBadge(currentSettings);
                  renderCelebrationsPage();
                  var revertedId = revertRes.eventId || editedEventId;
                  restorePopupFocus(
                    [
                      revertedId
                        ? '.celebration-card[data-event-id="' +
                          escapeCssAttrValue(revertedId) +
                          '"] .card-edit-btn'
                        : null,
                      '.celebration-card .card-accordion-trigger',
                    ],
                    '#syncAllEventsBtn'
                  );
                  return { ok: true, action: 'undoEditCelebration' };
                }
                return {
                  ok: false,
                  action: 'undoEditCelebration',
                  error: (revertRes && revertRes.error) || 'Could not undo celebration edit.',
                };
              });
              restorePopupFocus(
                [
                  '#undoDismissBtn',
                  editedEventId
                    ? '.celebration-card[data-event-id="' +
                      escapeCssAttrValue(editedEventId) +
                      '"] .card-edit-btn'
                    : null,
                  '.celebration-card .card-accordion-trigger',
                ],
                '#syncAllEventsBtn'
              );
            } else {
              editFeedback.textContent =
                (updateRes && updateRes.error) || 'Could not update celebration.';
              editFeedback.classList.remove('hidden');
              saveBtn.disabled = false;
              saveBtn.textContent = 'Save Changes';
              restorePopupFocus([saveBtn, nameInput], cancelBtn);
            }
          });

          inlineEditHost.appendChild(form);
          if (startInDeleteConfirm) {
            scrollElementIntoViewNearest(deleteConfirmBox);
            restorePopupFocus([confirmDeleteBtn, editDeleteConfirm.cancelDeleteBtn], cancelBtn);
          } else {
            scrollElementIntoViewNearest(inlineEditHost);
            restorePopupFocus([nameInput, saveBtn], cancelBtn);
          }
        }

        function resolveLiveCelebrationItem() {
          if (item && item.id && Array.isArray(loadedCelebrations)) {
            for (var li = 0; li < loadedCelebrations.length; li++) {
              var candidate = loadedCelebrations[li];
              if (candidate && candidate.id === item.id) {
                return candidate;
              }
            }
          }
          return item;
        }

        openInlineEditFromHeader = function (triggerBtn) {
          var liveItem = resolveLiveCelebrationItem();
          if (!liveItem || liveItem.isReadOnly) return;
          renderInlineEditPanel(liveItem, {
            isCompanionCopy: false,
            openDeleteConfirm: false,
            triggerBtn: triggerBtn || null,
          });
        };

        function renderCardCalendarActions() {
          closeFooterDeleteConfirm();
          actionsRow.innerHTML = '';

          if (item.isReadOnly) {
            var roBadge = document.createElement('span');
            roBadge.className = 'card-readonly-badge';
            roBadge.textContent = '🔒 Read-only calendar';
            actionsRow.appendChild(roBadge);

            if (item.hasYearlyLinks || item.companionEventId) {
              var roBar = document.createElement('div');
              roBar.className = 'card-enriched-bar';

              var roStatus = document.createElement('span');
              roStatus.className = 'enriched-status-text';
              roStatus.textContent = '✓ Enriched · Reminder copy added';

              var roUndoBtn = document.createElement('button');
              roUndoBtn.type = 'button';
              roUndoBtn.className = 'btn-undo-enrichment';
              roUndoBtn.dataset.action = 'undo-enrichment';
              roUndoBtn.textContent = '↩ Undo Enrichment';
              roUndoBtn.addEventListener('click', async function (e) {
                e.stopPropagation();
                var storage = getStorage();
                if (!storage || typeof storage.undoEventEnrichment !== 'function') {
                  showCardFeedback('Undo action unavailable.', true);
                  return;
                }
                roUndoBtn.disabled = true;
                roUndoBtn.textContent = 'Undoing...';
                try {
                  var undoRes = await storage.undoEventEnrichment(item, { interactive: true });
                  if (undoRes && undoRes.ok) {
                    item.hasYearlyLinks = false;
                    item.companionEventId = null;
                    renderCardCalendarActions();
                    showCardFeedback(
                      '✓ Yearly reminder copy removed from primary calendar.',
                      false
                    );
                    updateUndoAllButtonCount();
                  } else {
                    showCardFeedback(
                      (undoRes && undoRes.error) || 'Could not undo reminder copy.',
                      true
                    );
                    roUndoBtn.disabled = false;
                    roUndoBtn.textContent = '↩ Undo Enrichment';
                  }
                } catch (err) {
                  capturePopupError('undoEnrichment', err);
                  showCardFeedback((err && err.message) || 'Could not undo reminder copy.', true);
                  roUndoBtn.disabled = false;
                  roUndoBtn.textContent = '↩ Undo Enrichment';
                }
              });

              roBar.appendChild(roStatus);
              roBar.appendChild(roUndoBtn);
              actionsRow.appendChild(roBar);

              if (item.companionEventId) {
                var roCopyActions = document.createElement('div');
                roCopyActions.className = 'card-readonly-actions';

                var editCopyBtn = document.createElement('button');
                editCopyBtn.type = 'button';
                editCopyBtn.className = 'btn-edit-copy';
                editCopyBtn.dataset.action = 'edit-companion-copy';
                editCopyBtn.textContent = '✎ Edit Reminder Copy';
                editCopyBtn.setAttribute('aria-label', 'Edit reminder copy for ' + dismissTitle);
                editCopyBtn.addEventListener('click', function (e) {
                  e.stopPropagation();
                  renderInlineEditPanel(
                    Object.assign({}, item, {
                      id: item.companionEventId,
                      calendarId: 'primary',
                      isReadOnly: false,
                      recurringEventId: null,
                    }),
                    { isCompanionCopy: true, openDeleteConfirm: false, triggerBtn: editCopyBtn }
                  );
                });
                roCopyActions.appendChild(editCopyBtn);

                var openCalLinkComp = document.createElement('a');
                openCalLinkComp.className = 'btn-open-calendar-link';
                openCalLinkComp.href = sanitizePopupCalendarHtmlLink(item.htmlLink);
                openCalLinkComp.target = '_blank';
                openCalLinkComp.rel = 'noopener noreferrer';
                openCalLinkComp.textContent = '↗ Open in Calendar';
                openCalLinkComp.setAttribute(
                  'aria-label',
                  formatLabelInName('Open in Calendar', dismissTitle + ' (Google Calendar)')
                );
                roCopyActions.appendChild(openCalLinkComp);
                actionsRow.appendChild(roCopyActions);
              }
            } else {
              var createCopyBtn = document.createElement('button');
              createCopyBtn.type = 'button';
              createCopyBtn.className = 'btn-create-copy';
              createCopyBtn.dataset.action = 'create-copy';
              createCopyBtn.textContent = '📅 Create Editable Reminder Copy';
              createCopyBtn.addEventListener('click', async function (e) {
                e.stopPropagation();
                var storage = getStorage();
                if (!storage || typeof storage.createEditableReminderCopy !== 'function') {
                  showCardFeedback('Calendar copy action unavailable.', true);
                  return;
                }
                createCopyBtn.disabled = true;
                createCopyBtn.textContent = '⏳ Creating Copy...';
                try {
                  var copyRes = await storage.createEditableReminderCopy(item, {
                    interactive: true,
                  });
                  if (copyRes && copyRes.ok) {
                    item.hasYearlyLinks = true;
                    if (copyRes.eventId) {
                      item.companionEventId = copyRes.eventId;
                    }
                    renderCardCalendarActions();
                    showCardFeedback(
                      '✓ Editable reminder copy added to your primary calendar.',
                      false
                    );
                    updateUndoAllButtonCount();
                  } else {
                    showCardFeedback(
                      (copyRes && copyRes.error) || 'Could not create editable copy.',
                      true
                    );
                    createCopyBtn.disabled = false;
                    createCopyBtn.textContent = '📅 Create Editable Reminder Copy';
                  }
                } catch (err) {
                  showCardFeedback((err && err.message) || 'Could not create editable copy.', true);
                  createCopyBtn.disabled = false;
                  createCopyBtn.textContent = '📅 Create Editable Reminder Copy';
                }
              });
              actionsRow.appendChild(createCopyBtn);

              var roLinksRow = document.createElement('div');
              roLinksRow.className = 'card-readonly-actions';
              var openCalLink = document.createElement('a');
              openCalLink.className = 'btn-open-calendar-link';
              openCalLink.href = sanitizePopupCalendarHtmlLink(item.htmlLink);
              openCalLink.target = '_blank';
              openCalLink.rel = 'noopener noreferrer';
              openCalLink.textContent = '↗ Open in Calendar';
              openCalLink.setAttribute(
                'aria-label',
                formatLabelInName('Open in Calendar', dismissTitle + ' (Google Calendar)')
              );

              var openContactsLink = document.createElement('a');
              openContactsLink.className = 'btn-open-calendar-link';
              openContactsLink.href = 'https://contacts.google.com/';
              openContactsLink.target = '_blank';
              openContactsLink.rel = 'noopener noreferrer';
              openContactsLink.textContent = '↗ Google Contacts';
              openContactsLink.setAttribute('aria-label', 'Open Google Contacts to edit source');

              roLinksRow.appendChild(openCalLink);
              roLinksRow.appendChild(openContactsLink);
              actionsRow.appendChild(roLinksRow);

              var roCaption = document.createElement('span');
              roCaption.className = 'card-enrich-caption';
              roCaption.textContent =
                'Read-only calendar · Direct edits are disabled. Create an editable copy or update the source.';
              actionsRow.appendChild(roCaption);
            }
            return;
          }

          if (item.hasYearlyLinks) {
            var enrichedBar = document.createElement('div');
            enrichedBar.className = 'card-enriched-bar';

            var enrichedStatus = document.createElement('span');
            enrichedStatus.className = 'enriched-status-text';
            enrichedStatus.textContent = '✓ Enriched · Original alarms kept';

            var undoBtn = document.createElement('button');
            undoBtn.type = 'button';
            undoBtn.className = 'btn-undo-enrichment';
            undoBtn.dataset.action = 'undo-enrichment';
            undoBtn.textContent = '↩ Undo Enrichment';
            undoBtn.addEventListener('click', async function (e) {
              e.stopPropagation();
              var storage = getStorage();
              var undoFn =
                storage && typeof storage.undoEventEnrichment === 'function'
                  ? storage.undoEventEnrichment
                  : storage && typeof storage.removeYearlyLinksFromEvent === 'function'
                    ? storage.removeYearlyLinksFromEvent
                    : null;
              if (!undoFn) {
                showCardFeedback('Undo action unavailable.', true);
                return;
              }
              undoBtn.disabled = true;
              undoBtn.textContent = 'Undoing...';
              try {
                var undoRes = await undoFn(item, { interactive: true });
                if (undoRes && undoRes.ok) {
                  item.hasYearlyLinks = false;
                  if (typeof undoRes.description === 'string') {
                    item.description = undoRes.description;
                  }
                  if (undoRes.reminders) {
                    item.reminders = undoRes.reminders;
                  }
                  renderCardCalendarActions();
                  showCardFeedback('✓ Enrichment undone. Original notes & alarms restored.', false);
                  updateUndoAllButtonCount();
                } else {
                  showCardFeedback(
                    (undoRes && undoRes.error) || 'Could not undo enrichment.',
                    true
                  );
                  undoBtn.disabled = false;
                  undoBtn.textContent = '↩ Undo Enrichment';
                }
              } catch (err) {
                showCardFeedback((err && err.message) || 'Could not undo enrichment.', true);
                undoBtn.disabled = false;
                undoBtn.textContent = '↩ Undo Enrichment';
              }
            });

            enrichedBar.appendChild(enrichedStatus);
            enrichedBar.appendChild(undoBtn);
            actionsRow.appendChild(enrichedBar);
          } else {
            var enrichBtn = document.createElement('button');
            enrichBtn.type = 'button';
            enrichBtn.className = 'btn-enrich-event';
            enrichBtn.dataset.action = 'enrich-event';
            enrichBtn.textContent = '✨ Enrich Event';
            enrichBtn.title = buildEnrichButtonLabel();
            enrichBtn.addEventListener('click', async function (e) {
              e.stopPropagation();
              var storage = getStorage();
              if (!storage || typeof storage.enrichCalendarEvent !== 'function') {
                showCardFeedback('Calendar enrich action unavailable.', true);
                return;
              }
              enrichBtn.disabled = true;
              enrichBtn.textContent = '⏳ Enriching...';
              try {
                var enrichRes = await storage.enrichCalendarEvent(item, { interactive: true });
                if (enrichRes && enrichRes.ok) {
                  item.hasYearlyLinks = true;
                  if (typeof enrichRes.description === 'string') {
                    item.description = enrichRes.description;
                  }
                  if (enrichRes.reminders) {
                    item.reminders = enrichRes.reminders;
                  }
                  renderCardCalendarActions();
                  showCardFeedback('✓ Event enriched · Original alarms kept.', false);
                  updateUndoAllButtonCount();
                } else {
                  showCardFeedback(
                    (enrichRes && enrichRes.error) || 'Could not update calendar event.',
                    true
                  );
                  enrichBtn.disabled = false;
                  enrichBtn.textContent = '✨ Enrich Event';
                }
              } catch (err) {
                showCardFeedback((err && err.message) || 'Could not update calendar event.', true);
                enrichBtn.disabled = false;
                enrichBtn.textContent = '✨ Enrich Event';
              }
            });

            actionsRow.appendChild(enrichBtn);
          }

          var lifecycleRow = document.createElement('div');
          lifecycleRow.className = 'card-lifecycle-actions';

          var footerEditBtn = document.createElement('button');
          footerEditBtn.type = 'button';
          footerEditBtn.className = 'btn-edit-event-inline';
          footerEditBtn.dataset.action = 'edit-event';
          footerEditBtn.textContent = '✎ Edit';
          footerEditBtn.setAttribute('aria-label', 'Edit ' + dismissTitle);
          footerEditBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            renderInlineEditPanel(item, {
              isCompanionCopy: false,
              openDeleteConfirm: false,
              triggerBtn: footerEditBtn,
            });
          });

          var footerDeleteBtn = document.createElement('button');
          footerDeleteBtn.type = 'button';
          footerDeleteBtn.className = 'btn-delete-event-inline';
          footerDeleteBtn.dataset.action = 'delete-event';
          footerDeleteBtn.textContent = '🗑 Delete';
          footerDeleteBtn.setAttribute('aria-label', 'Delete ' + dismissTitle);
          footerDeleteBtn.setAttribute('aria-expanded', 'false');
          footerDeleteBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            renderFooterDeleteConfirm(item, footerDeleteBtn);
          });

          lifecycleRow.appendChild(footerEditBtn);
          lifecycleRow.appendChild(footerDeleteBtn);
          actionsRow.appendChild(lifecycleRow);
        }

        renderCardCalendarActions();

        // Mark as Sent 1-click toggle control
        var markSentBtn = document.createElement('button');
        markSentBtn.type = 'button';
        markSentBtn.className = 'btn-mark-sent';
        markSentBtn.dataset.action = 'mark-sent';
        markSentBtn.textContent = '✓ Mark as Sent';
        markSentBtn.addEventListener('click', async function (e) {
          e.stopPropagation();
          markSentBtn.disabled = true;
          markSentBtn.textContent = 'Saving...';
          try {
            var storage = getStorage();
            var markIsNorthAmerica = isPopupNorthAmericaRegion(core);
            var defaultGiftItem =
              markIsNorthAmerica && bestsellers && bestsellers.length > 0 ? bestsellers[0] : null;
            var defaultDigitalCard =
              !markIsNorthAmerica && unifiedGiftCards && unifiedGiftCards.length > 0
                ? unifiedGiftCards[0]
                : null;
            var defaultGiftName = markIsNorthAmerica
              ? defaultGiftItem && defaultGiftItem.name
                ? defaultGiftItem.name
                : 'FloristOne Gift'
              : defaultDigitalCard && defaultDigitalCard.name
                ? defaultDigitalCard.name
                : 'Digital Gift';
            var defaultBrand = markIsNorthAmerica
              ? 'FloristOne'
              : defaultDigitalCard && defaultDigitalCard.name
                ? defaultDigitalCard.name
                : 'Digital Gift';
            var defaultGiftCode =
              markIsNorthAmerica && defaultGiftItem && defaultGiftItem.id
                ? String(defaultGiftItem.id)
                : '';
            var defaultReorderUrl = markIsNorthAmerica
              ? defaultGiftCode && core && typeof core.getFloristOneCartUrl === 'function'
                ? core.getFloristOneCartUrl(defaultGiftCode, {
                    affiliateId: affiliateId,
                    surface: 'ext_popup',
                    occasion: occasionCategory || celebrationType,
                    slot: 'reorder',
                  })
                : ''
              : defaultDigitalCard
                ? buildPopupGiftCardUrl(defaultDigitalCard, selectedAmount)
                : '';
            var markRes = null;
            if (storage && typeof storage.markCelebrationSent === 'function') {
              markRes = await storage.markCelebrationSent(item, {
                interactive: false,
                giftName: defaultGiftName,
                brand: defaultBrand,
                giftCode: defaultGiftCode,
                reorderUrl: defaultReorderUrl,
              });
            } else if (storage && typeof storage.logGiftSent === 'function') {
              var logged = await storage.logGiftSent({
                eventId: item.id || '',
                calendarId: item.calendarId || 'primary',
                recipientName: recipientName,
                celebrationType: celebrationType,
                eventDate: eventDate,
                giftName: defaultGiftName,
                brand: defaultBrand,
                giftCode: defaultGiftCode,
                reorderUrl: defaultReorderUrl,
              });
              markRes = { ok: true, record: logged };
            }
            item.giftSent = true;
            item.giftSentRecord = (markRes && markRes.record) || {
              eventId: item.id || '',
              recipientName: recipientName,
              eventDate: eventDate,
              giftName: defaultGiftName,
              brand: defaultBrand,
              status: 'sent',
            };
            invalidateCelebrationLookupCache();
            var sentSnoozeKey = getSnoozeKeyForCelebration(item);
            if (sentSnoozeKey && snoozedEventsMap[sentSnoozeKey]) {
              delete snoozedEventsMap[sentSnoozeKey];
            }
            if (expandedCelebrationId === itemKey) {
              expandedCelebrationId = null;
            }
            await refreshGiftHistory();
            syncToolbarBadge(currentSettings);
            renderCelebrationsPage();
            showUndoToast("Marked '" + recipientName + "' as sent", async function () {
              var undoStorage = getStorage();
              if (undoStorage && typeof undoStorage.undoCelebrationSent === 'function') {
                await undoStorage.undoCelebrationSent(item, { interactive: false });
              } else if (undoStorage && typeof undoStorage.undoGiftSent === 'function') {
                await undoStorage.undoGiftSent(item);
              }
              item.giftSent = false;
              item.giftSentRecord = null;
              invalidateCelebrationLookupCache();
              await refreshGiftHistory();
              syncToolbarBadge(currentSettings);
              renderCelebrationsPage();
            });
          } catch (_) {
            markSentBtn.disabled = false;
            markSentBtn.textContent = '✓ Mark as Sent';
          }
        });

        var footerActions = document.createElement('div');
        footerActions.className = 'card-footer-actions';
        var footerRow = document.createElement('div');
        footerRow.className = 'card-footer-actions-row';
        calendarActionsSection.appendChild(actionsRow);
        footerRow.appendChild(calendarActionsSection);
        footerRow.appendChild(markSentBtn);
        footerActions.appendChild(footerRow);
        footerActions.appendChild(footerDeleteConfirmHost);
        footerActions.appendChild(actionFeedback);

        accordionPanel.appendChild(inlineEditHost);
        accordionPanel.appendChild(subtabsBar);
        accordionPanel.appendChild(greetingSubPanel);
        accordionPanel.appendChild(giftsSubPanel);
        accordionPanel.appendChild(footerActions);

        syncCardSubTabsFn(expandedCardSubTab);
      }

      function collapseOtherExpandedCards() {
        var listRoot =
          (typeof document !== 'undefined' && document.getElementById('celebrationsList')) ||
          container;
        if (!listRoot || typeof listRoot.querySelectorAll !== 'function') return;
        var expandedCards = listRoot.querySelectorAll('.celebration-card--expanded');
        for (var ei = 0; ei < expandedCards.length; ei++) {
          var other = expandedCards[ei];
          if (other === card) continue;
          other.classList.remove('celebration-card--expanded');
          var otherTrigger = other.querySelector('.card-accordion-trigger');
          if (otherTrigger) {
            otherTrigger.setAttribute('aria-expanded', 'false');
          }
          var otherPanel = other.querySelector('.card-accordion-panel');
          if (otherPanel) {
            otherPanel.classList.add('hidden');
          }
          clearBudgetBarIdsInCard(other);
        }
      }

      function toggleAccordion() {
        var currentlyExpanded = card.classList.contains('celebration-card--expanded');
        if (currentlyExpanded) {
          expandedCelebrationId = null;
          lastAutoBudgetCardKey = null;
          card.classList.remove('celebration-card--expanded');
          accordionTrigger.setAttribute('aria-expanded', 'false');
          accordionPanel.classList.add('hidden');
          clearBudgetBarIdsInCard(card);
        } else {
          collapseOtherExpandedCards();
          expandedCelebrationId = itemKey;
          expandedCardSubTab = 'greeting';
          applyRecipientTargetBudgetIfNeeded(itemKey, recipientName);
          ensurePanelMounted();
          if (inlineBudgetRefs) {
            inlineBudgetRefs.bar.id = 'popupBudgetFilterBar';
            inlineBudgetRefs.sortSelect.id = 'popupSortSelect';
            inlineBudgetRefs.sortSelect.value = getActiveSortOrder();
            updateBudgetFilterButtons();
          }
          if (typeof syncCardSubTabsFn === 'function') {
            syncCardSubTabsFn('greeting');
          }
          card.classList.add('celebration-card--expanded');
          accordionTrigger.setAttribute('aria-expanded', 'true');
          accordionPanel.classList.remove('hidden');
        }
      }

      accordionTrigger.addEventListener('click', function () {
        toggleAccordion();
      });

      if (isExpanded) {
        ensurePanelMounted();
      }

      container.appendChild(card);
      return card;
    }

    var PAGE_SIZE = 8;
    var currentLimit = PAGE_SIZE;
    var loadedCelebrations = [];
    var renderedCount = 0;
    var renderedCelebrationsRef = null;
    var lastRenderedSignature = null;
    var lastRenderedListEl = null;
    var isSyncInFlight = false;
    var isGoogleAuthorized = false;
    var activeStatusFilter = 'upcoming';
    var activeOccasionFilter = 'all';
    var activeRelationshipFilter = 'all';
    var activeTagFilters = [];
    var searchQuery = '';
    var ignoredEventsList = [];
    var undoToastTimer = null;
    var lastDismissedRecord = null;
    var pendingUndoHandler = null;
    var UNDO_TOAST_DURATION_MS = 5000;

    var HOLIDAY_FILTER_TYPES = {
      valentines: true,
      mothers_day: true,
      fathers_day: true,
      thanksgiving: true,
      christmas: true,
      easter: true,
      halloween: true,
      independence_day: true,
      memorial_day: true,
      new_year: true,
      womens_day: true,
      grandparents_day: true,
      boss_day: true,
      hanukkah: true,
      holiday: true,
    };

    function getOccasionFilterBucket(item) {
      if (!item) return 'milestone';
      var type = String(item.celebrationType || '').toLowerCase();
      var occ = String(item.occasionCategory || '').toLowerCase();
      if (type === 'birthday' || type.indexOf('birth') !== -1 || occ === 'birthday') {
        return 'birthday';
      }
      if (type.indexOf('anniv') !== -1 || occ === 'anniversary') {
        return 'anniversary';
      }
      if (HOLIDAY_FILTER_TYPES[type] || HOLIDAY_FILTER_TYPES[occ] || occ === 'holiday') {
        return 'holiday';
      }
      return 'milestone';
    }

    function hasStatusFilterUi() {
      return Boolean(
        typeof document !== 'undefined' && document.getElementById('statusFilterChips')
      );
    }

    function getFilteredCelebrations(list) {
      var source = Array.isArray(list) ? list : [];
      var query = String(searchQuery || '')
        .trim()
        .toLowerCase();
      var status = String(activeStatusFilter || 'upcoming').toLowerCase();
      var occasion = String(activeOccasionFilter || 'all').toLowerCase();
      var relationship = String(activeRelationshipFilter || 'all').toLowerCase();
      var selectedTags = Array.isArray(activeTagFilters)
        ? activeTagFilters.map(normalizeFilterTagValue).filter(Boolean)
        : [];

      if (status === 'dismissed') {
        var dismissedEntries = Array.isArray(ignoredEventsList) ? ignoredEventsList : [];
        if (!query) return dismissedEntries.slice();
        return dismissedEntries.filter(function (entry) {
          if (!entry) return false;
          return getDismissedSearchHaystack(entry).indexOf(query) !== -1;
        });
      }

      var statusUiActive = hasStatusFilterUi();
      var candidates = source;

      if (status === 'sent') {
        var sentItems = source.filter(function (item) {
          return isCelebrationSent(item);
        });
        var existingSentIds = {};
        sentItems.forEach(function (item) {
          if (item && item.id) existingSentIds[item.id] = true;
        });
        if (Array.isArray(loadedGiftHistory)) {
          loadedGiftHistory.forEach(function (rec) {
            if (!rec || rec.status === 'undone') return;
            var recId = rec.eventId || rec.id || '';
            if (recId && existingSentIds[recId]) return;
            sentItems.push({
              id: recId,
              calendarId: rec.calendarId || 'primary',
              title: (rec.recipientName || 'Friend') + "'s Celebration",
              rawTitle: (rec.recipientName || 'Friend') + "'s Celebration",
              recipientName: rec.recipientName || 'Friend',
              celebrationType: rec.celebrationType || 'birthday',
              date: rec.eventDate || '',
              giftSent: true,
              giftSentRecord: rec,
            });
          });
        }
        candidates = sentItems;
      } else if (status === 'overdue') {
        candidates = source
          .filter(function (item) {
            return isCelebrationOverdue(item);
          })
          .sort(function (a, b) {
            return (getEffectiveDaysUntil(b) || 0) - (getEffectiveDaysUntil(a) || 0);
          });
      } else if (status === 'snoozed') {
        candidates = source.filter(function (item) {
          return (
            item &&
            !isCelebrationSent(item) &&
            !isCelebrationDismissed(item) &&
            isCelebrationSnoozed(item)
          );
        });
      } else if (status === 'this_week') {
        candidates = source.filter(function (item) {
          var daysUntil = getEffectiveDaysUntil(item);
          return (
            item &&
            !isCelebrationSent(item) &&
            !isCelebrationDismissed(item) &&
            !isCelebrationSnoozed(item) &&
            typeof daysUntil === 'number' &&
            daysUntil >= 0 &&
            daysUntil <= 7
          );
        });
      } else if (statusUiActive) {
        var activeUnsnoozed = source.filter(function (item) {
          if (
            !item ||
            isCelebrationSent(item) ||
            isCelebrationDismissed(item) ||
            isCelebrationSnoozed(item)
          ) {
            return false;
          }
          return true;
        });
        var overdueFirst = activeUnsnoozed
          .filter(function (item) {
            return isCelebrationOverdue(item);
          })
          .sort(function (a, b) {
            return (getEffectiveDaysUntil(b) || 0) - (getEffectiveDaysUntil(a) || 0);
          });
        var nonOverdueRest = activeUnsnoozed.filter(function (item) {
          return !isCelebrationOverdue(item);
        });
        candidates = overdueFirst.concat(nonOverdueRest);
      } else {
        candidates = source.filter(function (item) {
          return item && !isCelebrationSnoozed(item);
        });
      }

      if (!query && occasion === 'all' && relationship === 'all' && selectedTags.length === 0) {
        return candidates;
      }

      return candidates.filter(function (item) {
        if (!item) return false;
        if (occasion !== 'all' && getOccasionFilterBucket(item) !== occasion) {
          return false;
        }
        if (relationship !== 'all') {
          var relProfile = getCelebrationRecipientProfile(item);
          var itemRel =
            relProfile && typeof relProfile.relationship === 'string'
              ? relProfile.relationship.trim().toLowerCase()
              : '';
          if (itemRel !== relationship) {
            return false;
          }
        }
        if (selectedTags.length > 0) {
          var tagProfile = getCelebrationRecipientProfile(item);
          var itemTags =
            tagProfile && Array.isArray(tagProfile.tags)
              ? tagProfile.tags.map(normalizeFilterTagValue).filter(Boolean)
              : [];
          if (itemTags.length === 0) {
            return false;
          }
          for (var tIdx = 0; tIdx < selectedTags.length; tIdx++) {
            if (itemTags.indexOf(selectedTags[tIdx]) === -1) {
              return false;
            }
          }
        }
        if (query) {
          if (!matchesCelebrationSearchQuery(item, query)) {
            return false;
          }
        }
        return true;
      });
    }

    function collectAvailableProfileTags() {
      var seen = {};
      var tags = [];
      if (!loadedRecipientProfiles || typeof loadedRecipientProfiles !== 'object') {
        return tags;
      }
      var keys = Object.keys(loadedRecipientProfiles);
      for (var i = 0; i < keys.length; i++) {
        var profile = loadedRecipientProfiles[keys[i]];
        if (!profile || !Array.isArray(profile.tags)) continue;
        for (var j = 0; j < profile.tags.length; j++) {
          var normalized = normalizeFilterTagValue(profile.tags[j]);
          if (normalized && !seen[normalized]) {
            seen[normalized] = true;
            tags.push(normalized);
          }
        }
      }
      tags.sort();
      return tags;
    }

    function updateRelationshipFilterChips() {
      if (typeof document === 'undefined') return;
      var group = document.getElementById('relationshipFilterChips');
      if (!group || typeof group.querySelectorAll !== 'function') return;
      var chips = group.querySelectorAll('.relationship-filter-chip');
      for (var i = 0; i < chips.length; i++) {
        var chipRel = String((chips[i].dataset && chips[i].dataset.relationship) || 'all');
        var isActive = chipRel === activeRelationshipFilter;
        if (isActive) {
          chips[i].classList.add('active');
          chips[i].setAttribute('aria-pressed', 'true');
        } else {
          chips[i].classList.remove('active');
          chips[i].setAttribute('aria-pressed', 'false');
        }
      }
      updateActiveFilterBadge();
    }

    function updateTagFilterChips() {
      if (typeof document === 'undefined') return;
      var group = document.getElementById('tagFilterChips');
      if (!group || typeof group.querySelectorAll !== 'function') return;
      var chips = group.querySelectorAll('.tag-filter-chip');
      for (var i = 0; i < chips.length; i++) {
        var chipTag = normalizeFilterTagValue(chips[i].dataset && chips[i].dataset.tag);
        var isActive = chipTag && activeTagFilters.indexOf(chipTag) !== -1;
        if (isActive) {
          chips[i].classList.add('active');
          chips[i].setAttribute('aria-pressed', 'true');
        } else {
          chips[i].classList.remove('active');
          chips[i].setAttribute('aria-pressed', 'false');
        }
      }
      updateActiveFilterBadge();
    }

    function renderTagFilterChips() {
      var availableTags = collectAvailableProfileTags();
      if (activeTagFilters.length > 0) {
        activeTagFilters = activeTagFilters.filter(function (tag) {
          return availableTags.indexOf(tag) !== -1;
        });
      }
      if (typeof document === 'undefined') return availableTags;
      var groupWrap = document.getElementById('tagFilterGroup');
      var container = document.getElementById('tagFilterChips');
      var isDismissedView = String(activeStatusFilter || 'upcoming').toLowerCase() === 'dismissed';
      if (!container) {
        if (groupWrap) {
          if (availableTags.length === 0 || isDismissedView) {
            groupWrap.classList.add('hidden');
          } else {
            groupWrap.classList.remove('hidden');
          }
        }
        return availableTags;
      }
      if (groupWrap) {
        if (availableTags.length === 0 || isDismissedView) {
          groupWrap.classList.add('hidden');
        } else {
          groupWrap.classList.remove('hidden');
        }
      }
      container.innerHTML = '';
      for (var i = 0; i < availableTags.length; i++) {
        (function (tagValue) {
          var chip = document.createElement('button');
          chip.type = 'button';
          var isSelected = activeTagFilters.indexOf(tagValue) !== -1;
          chip.className = isSelected ? 'tag-filter-chip active' : 'tag-filter-chip';
          if (chip.dataset) chip.dataset.tag = tagValue;
          chip.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
          chip.textContent = '#' + tagValue;
          chip.addEventListener('click', function () {
            toggleTagFilter(tagValue);
          });
          container.appendChild(chip);
        })(availableTags[i]);
      }
      updateActiveFilterBadge();
      return availableTags;
    }

    function setRelationshipFilter(relationship) {
      var normalized = String(relationship || 'all')
        .trim()
        .toLowerCase();
      activeRelationshipFilter = normalized || 'all';
      currentLimit = PAGE_SIZE;
      updateRelationshipFilterChips();
      renderCelebrationsPage(false, 'immediate');
    }

    function toggleTagFilter(rawTag) {
      var normalized = normalizeFilterTagValue(rawTag);
      if (!normalized) return;
      var idx = activeTagFilters.indexOf(normalized);
      if (idx === -1) {
        activeTagFilters = activeTagFilters.concat([normalized]);
      } else {
        activeTagFilters = activeTagFilters.filter(function (t) {
          return t !== normalized;
        });
      }
      currentLimit = PAGE_SIZE;
      updateTagFilterChips();
      renderCelebrationsPage(false, 'immediate');
    }

    function getActiveRelationshipFilter() {
      return activeRelationshipFilter;
    }

    function getActiveTagFilters() {
      return activeTagFilters.slice();
    }

    function markRecipientProfilesMutated(shouldRerender) {
      recipientProfilesVersion += 1;
      invalidateCelebrationLookupCache();
      renderTagFilterChips();
      if (shouldRerender) {
        renderCelebrationsPageIfChanged();
      }
    }

    function updateStatusFilterChips() {
      if (typeof document === 'undefined') return;
      var group = document.getElementById('statusFilterChips');
      if (!group || typeof group.querySelectorAll !== 'function') return;
      var chips = group.querySelectorAll('.status-filter-chip');
      for (var i = 0; i < chips.length; i++) {
        var chipStatus = String((chips[i].dataset && chips[i].dataset.status) || 'upcoming');
        var isActive = chipStatus === activeStatusFilter;
        if (isActive) {
          chips[i].classList.add('active');
          chips[i].setAttribute('aria-pressed', 'true');
        } else {
          chips[i].classList.remove('active');
          chips[i].setAttribute('aria-pressed', 'false');
        }
      }
      updateActiveFilterBadge();
    }

    function updateOccasionFilterChips() {
      if (typeof document === 'undefined') return;
      var group = document.getElementById('occasionFilterChips');
      if (!group || typeof group.querySelectorAll !== 'function') return;
      var chips = group.querySelectorAll('.occasion-filter-chip');
      for (var i = 0; i < chips.length; i++) {
        var chipOccasion = String((chips[i].dataset && chips[i].dataset.occasion) || 'all');
        var isActive = chipOccasion === activeOccasionFilter;
        if (isActive) {
          chips[i].classList.add('active');
          chips[i].setAttribute('aria-pressed', 'true');
        } else {
          chips[i].classList.remove('active');
          chips[i].setAttribute('aria-pressed', 'false');
        }
      }
      updateActiveFilterBadge();
    }

    function setFilterDrawerOpen(open) {
      isFilterDrawerOpen = Boolean(open);
      if (typeof document === 'undefined') return;
      var panel = document.getElementById('filterDrawerPanel');
      var toggleBtn = document.getElementById('filterDrawerToggleBtn');
      if (panel) {
        if (isFilterDrawerOpen) {
          panel.classList.remove('hidden');
        } else {
          panel.classList.add('hidden');
        }
      }
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', isFilterDrawerOpen ? 'true' : 'false');
        if (isFilterDrawerOpen) {
          toggleBtn.classList.add('active');
        } else {
          toggleBtn.classList.remove('active');
        }
      }
    }

    function updateActiveFilterBadge() {
      if (typeof document === 'undefined') return;
      var badge = document.getElementById('activeFilterCountBadge');
      var toggleBtn = document.getElementById('filterDrawerToggleBtn');
      var drawerClearBtn = document.getElementById('drawerClearFiltersBtn');
      var facetFilterCount = 0;
      if (activeStatusFilter && activeStatusFilter !== 'upcoming') {
        facetFilterCount += 1;
      }
      if (activeOccasionFilter && activeOccasionFilter !== 'all') {
        facetFilterCount += 1;
      }
      if (activeRelationshipFilter && activeRelationshipFilter !== 'all') {
        facetFilterCount += 1;
      }
      if (Array.isArray(activeTagFilters) && activeTagFilters.length > 0) {
        facetFilterCount += activeTagFilters.length;
      }
      var count = facetFilterCount;
      var core = null;
      try {
        core = getCoreEngine();
      } catch (_) {}
      var isNA =
        core && typeof core.isNorthAmericaRegion === 'function'
          ? core.isNorthAmericaRegion(getActiveRegion())
          : true;
      if (!isNA) {
        count += 1;
      }
      if (badge) {
        badge.textContent = String(count);
        if (count > 0) {
          badge.classList.remove('hidden');
        } else {
          badge.classList.add('hidden');
        }
      }
      if (toggleBtn) {
        if (count > 0) {
          toggleBtn.classList.add('has-active-filters');
        } else {
          toggleBtn.classList.remove('has-active-filters');
        }
      }
      if (drawerClearBtn) {
        if (facetFilterCount > 0) {
          drawerClearBtn.classList.remove('hidden');
        } else {
          drawerClearBtn.classList.add('hidden');
        }
      }
    }

    function resetCelebrationFilters(shouldAnnounce) {
      clearSearchDebounceTimer();
      activeStatusFilter = 'upcoming';
      activeOccasionFilter = 'all';
      activeRelationshipFilter = 'all';
      activeTagFilters = [];
      searchQuery = '';
      currentLimit = PAGE_SIZE;
      if (typeof document !== 'undefined') {
        var searchInput = document.getElementById('celebrationSearchInput');
        if (searchInput) searchInput.value = '';
      }
      updateStatusFilterChips();
      updateOccasionFilterChips();
      updateRelationshipFilterChips();
      updateTagFilterChips();
      updateActiveFilterBadge();
      renderCelebrationsPage(false, shouldAnnounce ? 'immediate' : undefined);
    }

    function hideUndoToast() {
      if (undoToastTimer) {
        clearTimeout(undoToastTimer);
        undoToastTimer = null;
      }
      pendingUndoHandler = null;
      if (typeof document === 'undefined') return;
      var toast = document.getElementById('undoToast');
      if (toast) {
        toast.classList.add('hidden');
      }
    }

    function showUndoToast(displayMessageOrTitle, onUndo) {
      if (undoToastTimer) {
        clearTimeout(undoToastTimer);
        undoToastTimer = null;
      }
      pendingUndoHandler = typeof onUndo === 'function' ? onUndo : null;
      if (typeof document === 'undefined') return;
      var toast = document.getElementById('undoToast');
      var messageEl = document.getElementById('undoToastMessage');
      if (!toast) return;
      if (messageEl) {
        messageEl.textContent =
          typeof onUndo === 'function'
            ? String(displayMessageOrTitle || 'Updated')
            : "Dismissed '" + String(displayMessageOrTitle || 'Event') + "'";
      }
      toast.classList.remove('hidden');
      undoToastTimer = setTimeout(function () {
        undoToastTimer = null;
        lastDismissedRecord = null;
        pendingUndoHandler = null;
        if (toast) toast.classList.add('hidden');
      }, UNDO_TOAST_DURATION_MS);
    }

    function renderDismissedCard(entry, container) {
      var card = document.createElement('div');
      card.className = 'celebration-card celebration-card--dismissed';
      if (entry && entry.id) card.dataset.eventId = entry.id;

      var meta = document.createElement('div');
      meta.className = 'dismissed-card-meta';

      var titleEl = document.createElement('div');
      titleEl.className = 'dismissed-card-title';
      var label = (entry && (entry.title || entry.recipientName || entry.id)) || 'Dismissed event';
      titleEl.textContent = label;

      var subEl = document.createElement('div');
      subEl.className = 'dismissed-card-sub';
      subEl.textContent = 'Dismissed · Hidden from reminders & calendar badges';

      meta.appendChild(titleEl);
      meta.appendChild(subEl);

      var restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn-restore-event';
      restoreBtn.dataset.action = 'restore-event';
      restoreBtn.textContent = 'Restore';
      restoreBtn.setAttribute('aria-label', 'Restore ' + label);
      restoreBtn.addEventListener('click', async function (e) {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        await handleRestoreDismissedEvent(entry);
      });

      card.appendChild(meta);
      card.appendChild(restoreBtn);
      container.appendChild(card);
      return card;
    }

    function renderDismissedEventsList() {
      if (typeof document === 'undefined') return;
      var listEl = document.getElementById('dismissedEventsList');
      var countEl = document.getElementById('dismissedEventsCount');
      var entries = Array.isArray(ignoredEventsList) ? ignoredEventsList : [];

      if (countEl) {
        countEl.textContent = String(entries.length);
      }
      if (!listEl) return;

      listEl.innerHTML = '';
      if (entries.length === 0) {
        var emptyMsg = document.createElement('p');
        emptyMsg.className = 'dismissed-events-empty';
        emptyMsg.textContent = 'No dismissed events.';
        listEl.appendChild(emptyMsg);
        return;
      }

      entries.forEach(function (entry) {
        var row = document.createElement('div');
        row.className = 'dismissed-event-row';
        if (entry.id) row.dataset.eventId = entry.id;

        var titleSpan = document.createElement('span');
        titleSpan.className = 'dismissed-event-title';
        titleSpan.textContent = entry.title || entry.id || 'Dismissed event';

        var restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'btn-restore-event';
        restoreBtn.dataset.action = 'restore-event';
        restoreBtn.textContent = 'Restore';
        restoreBtn.setAttribute(
          'aria-label',
          'Restore ' + (entry.title || entry.id || 'dismissed event')
        );
        restoreBtn.addEventListener('click', async function (e) {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          await handleRestoreDismissedEvent(entry);
        });

        row.appendChild(titleSpan);
        row.appendChild(restoreBtn);
        listEl.appendChild(row);
      });
    }

    async function loadDismissedEvents() {
      try {
        var storage = getStorage();
        if (storage && typeof storage.getIgnoredEvents === 'function') {
          var list = await storage.getIgnoredEvents();
          ignoredEventsList = Array.isArray(list) ? list : [];
        }
      } catch (_) {
        ignoredEventsList = [];
      }
      renderDismissedEventsList();
      return ignoredEventsList;
    }

    async function handleDismissCelebration(item) {
      if (!item) return;
      var storage = null;
      try {
        storage = getStorage();
      } catch (_) {}

      var eventTitle = item.rawTitle || item.title || item.recipientName || 'Event';
      var eventId = item.id || '';
      var dismissedSnoozeKey = getSnoozeKeyForCelebration(item);
      if (dismissedSnoozeKey && snoozedEventsMap[dismissedSnoozeKey]) {
        delete snoozedEventsMap[dismissedSnoozeKey];
      }
      if (expandedCelebrationId && expandedCelebrationId === getCelebrationItemKey(item)) {
        expandedCelebrationId = null;
      }

      var removedIndex = -1;
      if (Array.isArray(loadedCelebrations)) {
        for (var i = 0; i < loadedCelebrations.length; i++) {
          var candidate = loadedCelebrations[i];
          if (candidate === item || (eventId && candidate && candidate.id === eventId)) {
            removedIndex = i;
            break;
          }
        }
        if (removedIndex !== -1) {
          loadedCelebrations.splice(removedIndex, 1);
          invalidateCelebrationLookupCache();
        }
      }

      lastDismissedRecord = {
        item: item,
        index: removedIndex >= 0 ? removedIndex : 0,
        title: eventTitle,
      };

      var optimisticEntry = { id: eventId, title: eventTitle };
      var alreadyTracked = ignoredEventsList.some(function (entry) {
        return entry && ((eventId && entry.id === eventId) || entry.title === eventTitle);
      });
      if (!alreadyTracked) {
        ignoredEventsList.push(optimisticEntry);
      }

      renderDismissedEventsList();
      syncToolbarBadge(currentSettings);
      renderCelebrationsPage();
      showUndoToast(eventTitle);

      if (storage && typeof storage.ignoreEvent === 'function') {
        try {
          var updated = await storage.ignoreEvent({ id: eventId, title: eventTitle });
          if (Array.isArray(updated)) {
            ignoredEventsList = updated;
            renderDismissedEventsList();
          }
        } catch (_) {}
      }
    }

    async function handleUndoDismiss() {
      var customUndo = pendingUndoHandler;
      if (typeof customUndo === 'function') {
        hideUndoToast();
        try {
          var undoRes = await customUndo();
          if (undoRes && undoRes.ok === false) {
            var undoErrMsg = undoRes.error || 'Could not undo the last change.';
            capturePopupError(undoRes.action || 'undoAction', undoErrMsg, { undoType: 'custom' });
            renderSyncFeedbackBanner('error', '✕ Undo failed: ' + undoErrMsg, false);
            return undoRes;
          }
          return undoRes || { ok: true };
        } catch (err) {
          var caughtUndoMsg =
            (err && err.message) || String(err || 'Could not undo the last change.');
          capturePopupError('undoAction', err, { undoType: 'custom' });
          renderSyncFeedbackBanner('error', '✕ Undo failed: ' + caughtUndoMsg, false);
          return { ok: false, error: caughtUndoMsg };
        }
      }

      var rec = lastDismissedRecord;
      lastDismissedRecord = null;
      hideUndoToast();
      if (!rec || !rec.item) return;

      var storage = null;
      try {
        storage = getStorage();
      } catch (err) {
        capturePopupError('undoDismissCelebration', err, { step: 'getStorage' });
      }

      var exists = loadedCelebrations.some(function (ev) {
        return ev === rec.item || (rec.item.id && ev && ev.id === rec.item.id);
      });
      if (!exists) {
        var insertAt = Math.min(Math.max(0, rec.index || 0), loadedCelebrations.length);
        loadedCelebrations.splice(insertAt, 0, rec.item);
        invalidateCelebrationLookupCache();
        if (storage && typeof storage.saveCachedCelebrations === 'function') {
          try {
            storage.saveCachedCelebrations(loadedCelebrations);
          } catch (err) {
            capturePopupError('undoDismissCelebration', err, { step: 'saveCachedCelebrations' });
          }
        }
      }

      ignoredEventsList = ignoredEventsList.filter(function (entry) {
        if (!entry) return false;
        if (rec.item.id && entry.id && entry.id === rec.item.id) return false;
        if (rec.title && entry.title === rec.title) return false;
        return true;
      });

      renderDismissedEventsList();
      syncToolbarBadge(currentSettings);
      renderCelebrationsPage();

      if (storage && typeof storage.restoreIgnoredEvent === 'function') {
        await runPopupWorkflow(
          'undoDismissCelebration',
          async function () {
            var updated = await storage.restoreIgnoredEvent({
              id: rec.item.id || '',
              title: rec.title,
            });
            if (Array.isArray(updated)) {
              ignoredEventsList = updated;
              renderDismissedEventsList();
            }
            return { ok: true };
          },
          { fallbackValue: null }
        );
      }
    }

    async function handleRestoreDismissedEvent(entry) {
      if (!entry) return;
      var storage = null;
      try {
        storage = getStorage();
      } catch (_) {}

      if (storage && typeof storage.restoreIgnoredEvent === 'function') {
        try {
          var updated = await storage.restoreIgnoredEvent(entry);
          if (Array.isArray(updated)) {
            ignoredEventsList = updated;
          }
        } catch (_) {}
      } else {
        ignoredEventsList = ignoredEventsList.filter(function (item) {
          return item !== entry;
        });
      }

      if (
        lastDismissedRecord &&
        lastDismissedRecord.item &&
        ((entry.id && lastDismissedRecord.item.id === entry.id) ||
          (entry.title && lastDismissedRecord.title === entry.title))
      ) {
        var restoredItem = lastDismissedRecord.item;
        var restoreIdx = lastDismissedRecord.index || 0;
        lastDismissedRecord = null;
        hideUndoToast();
        var alreadyInList = loadedCelebrations.some(function (ev) {
          return ev === restoredItem || (restoredItem.id && ev && ev.id === restoredItem.id);
        });
        if (!alreadyInList) {
          loadedCelebrations.splice(
            Math.min(Math.max(0, restoreIdx), loadedCelebrations.length),
            0,
            restoredItem
          );
          invalidateCelebrationLookupCache();
          if (storage && typeof storage.saveCachedCelebrations === 'function') {
            try {
              storage.saveCachedCelebrations(loadedCelebrations);
            } catch (_) {}
          }
        }
      }

      renderDismissedEventsList();
      syncToolbarBadge(currentSettings);
      renderCelebrationsPage();
    }

    function computeZeroCalendarsConfigured() {
      return Boolean(
        (currentSettings &&
          Array.isArray(currentSettings.selectedCalendarIds) &&
          currentSettings.selectedCalendarIds.length === 0) ||
        (Array.isArray(selectedCalendarIdSet) && selectedCalendarIdSet.length === 0)
      );
    }

    function computeHasAnyItemsAcrossViews(sourceList) {
      return (
        (Array.isArray(sourceList) && sourceList.length > 0) ||
        (hasStatusFilterUi() &&
          ((Array.isArray(ignoredEventsList) && ignoredEventsList.length > 0) ||
            (Array.isArray(loadedGiftHistory) && loadedGiftHistory.length > 0)))
      );
    }

    function buildCelebrationsRenderSignature(
      filteredCelebrations,
      hasAnyItemsAcrossViews,
      hasZeroCalendarsConfigured
    ) {
      var list = Array.isArray(filteredCelebrations) ? filteredCelebrations : [];
      var visible = list.slice(0, currentLimit);
      var hasSearchQueryFlag = list.length === 0 && Boolean(String(searchQuery || '').trim());
      var parts = [
        isGoogleAuthorized ? '1' : '0',
        String(currentLimit),
        String(activeStatusFilter || ''),
        String(activeOccasionFilter || ''),
        String(activeRelationshipFilter || ''),
        Array.isArray(activeTagFilters) ? activeTagFilters.join(',') : '',
        hasSearchQueryFlag ? '1' : '0',
        String(activeBudgetFilter || ''),
        String(activeSortOrder || ''),
        String(getActiveRegion() || ''),
        hasAnyItemsAcrossViews ? '1' : '0',
        hasZeroCalendarsConfigured ? '1' : '0',
        String(list.length),
      ];
      for (var i = 0; i < visible.length; i++) {
        var item = visible[i] || {};
        var snoozeRec = getCelebrationSnoozeRecord(item);
        var normalizedRecurrence = Array.isArray(item.recurrence)
          ? item.recurrence
              .map(function (rule) {
                return String(rule || '').trim();
              })
              .filter(Boolean)
              .join('\u001d')
          : '';
        parts.push(
          [
            item.id || '',
            item.calendarId || '',
            item.recipientName || item.title || '',
            item.rawTitle || '',
            item.celebrationType || '',
            item.occasionCategory || '',
            item.date || '',
            item.daysUntil !== undefined && item.daysUntil !== null ? String(item.daysUntil) : '',
            item.hasYearlyLinks ? '1' : '0',
            isCelebrationSent(item) ? '1' : '0',
            item.companionEventId || '',
            item.isReadOnly ? '1' : '0',
            typeof item.description === 'string' ? item.description : '',
            normalizedRecurrence,
            item.recurringEventId || '',
            snoozeRec ? String(snoozeRec.wakeAt) : '',
          ].join('\u001f')
        );
      }
      return parts.join('\u001e');
    }

    function getRenderedDomCardCount(celebrationsList) {
      if (!celebrationsList) return 0;
      if (typeof celebrationsList.querySelectorAll === 'function') {
        return celebrationsList.querySelectorAll('.celebration-card').length;
      }
      return celebrationsList.children ? celebrationsList.children.length : 0;
    }

    function renderCelebrationsPageIfChanged(announcementMode) {
      return renderCelebrationsPage(false, announcementMode);
    }

    var EMPTY_FILTER_ICONS = {
      search:
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.35-4.35"></path></svg>',
      dismissed:
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"></path></svg>',
      sent: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"></path><path d="M22 4L12 14.01l-3-3"></path></svg>',
      calendar:
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>',
    };

    function updateEmptyFilterState(status, hasActiveFilter) {
      if (typeof document === 'undefined') return;
      var iconEl = document.getElementById('emptyFilterIcon');
      var titleEl = document.getElementById('emptyFilterTitle');
      var hintEl = document.getElementById('emptyFilterHint');
      var actionBtn = document.getElementById('clearFiltersBtn');

      var normalizedStatus = String(status || 'upcoming').toLowerCase();
      var config;
      if (hasActiveFilter) {
        config = {
          icon: EMPTY_FILTER_ICONS.search,
          title: 'No matching celebrations',
          hint:
            normalizedStatus === 'dismissed'
              ? 'Try another name or clear your search.'
              : 'Try another name or clear your occasion filter.',
          actionLabel: 'Clear filters',
          showAction: true,
        };
      } else if (normalizedStatus === 'dismissed') {
        config = {
          icon: EMPTY_FILTER_ICONS.dismissed,
          title: 'No dismissed events',
          hint: 'Events you dismiss from your upcoming list appear here so you can restore them anytime.',
          actionLabel: 'View Upcoming',
          showAction: true,
        };
      } else if (normalizedStatus === 'sent') {
        config = {
          icon: EMPTY_FILTER_ICONS.sent,
          title: 'No sent gifts yet',
          hint: 'Celebrations you mark as sent will appear here so you can track your gifting history.',
          actionLabel: 'View Upcoming',
          showAction: true,
        };
      } else if (normalizedStatus === 'overdue') {
        config = {
          icon: EMPTY_FILTER_ICONS.calendar,
          title: 'No overdue celebrations',
          hint: 'You are all caught up! Any missed celebrations from the past 7 days will appear here.',
          actionLabel: 'View Upcoming',
          showAction: true,
        };
      } else if (normalizedStatus === 'snoozed') {
        config = {
          icon: EMPTY_FILTER_ICONS.calendar,
          title: 'No snoozed reminders',
          hint: 'Use the snooze button on any celebration card to defer it for tonight, tomorrow, or a custom date.',
          actionLabel: 'View Upcoming',
          showAction: true,
        };
      } else if (normalizedStatus === 'this_week') {
        config = {
          icon: EMPTY_FILTER_ICONS.calendar,
          title: 'Nothing coming up this week',
          hint: 'You have no celebrations in the next 7 days. Check Upcoming to plan ahead.',
          actionLabel: 'View Upcoming',
          showAction: true,
        };
      } else {
        config = {
          icon: EMPTY_FILTER_ICONS.calendar,
          title: 'No upcoming celebrations',
          hint: 'All discovered celebrations are currently in Sent or Dismissed.',
          actionLabel: '',
          showAction: false,
        };
      }

      if (iconEl) iconEl.innerHTML = config.icon;
      if (titleEl) titleEl.textContent = config.title;
      if (hintEl) hintEl.textContent = config.hint;
      if (actionBtn) {
        if (config.showAction) {
          actionBtn.textContent = config.actionLabel;
          actionBtn.classList.remove('hidden');
        } else {
          actionBtn.classList.add('hidden');
        }
      }
      return config;
    }

    function renderCelebrationsPage(appendOnly, announcementMode) {
      var celebrationsList = document.getElementById('celebrationsList');
      var emptyState = document.getElementById('emptyState');
      var emptyFilterState = document.getElementById('emptyFilterState');
      var celebrationsFilters = document.getElementById('celebrationsFilters');
      var occasionFilterChips = document.getElementById('occasionFilterChips');
      var relationshipFilterGroup = document.getElementById('relationshipFilterGroup');
      var welcomeCard = document.getElementById('welcomeCard');
      var syncAllEventsBtn = document.getElementById('syncAllEventsBtn');
      var toggleQuickAddBtn = document.getElementById('toggleQuickAddBtn');
      var celebrationCount = document.getElementById('celebrationCount');
      var loadMoreContainer = document.getElementById('loadMoreContainer');
      var loadMoreBtn = document.getElementById('loadMoreBtn');
      var budgetFilterBar = document.getElementById('popupBudgetFilterBar');
      var filterDrawerPanel = document.getElementById('filterDrawerPanel');

      var normalizedStatus = String(activeStatusFilter || 'upcoming').toLowerCase();
      var isDismissedView = normalizedStatus === 'dismissed';
      var filteredCelebrations = getFilteredCelebrations(loadedCelebrations);
      var hasAnyItemsAcrossViews = computeHasAnyItemsAcrossViews(loadedCelebrations);
      var hasZeroCalendarsConfigured = computeZeroCalendarsConfigured();
      var nextSignature = buildCelebrationsRenderSignature(
        filteredCelebrations,
        hasAnyItemsAcrossViews,
        hasZeroCalendarsConfigured
      );

      if (
        !appendOnly &&
        lastRenderedSignature !== null &&
        nextSignature === lastRenderedSignature &&
        celebrationsList &&
        lastRenderedListEl === celebrationsList &&
        getRenderedDomCardCount(celebrationsList) === renderedCount
      ) {
        return false;
      }

      if (celebrationCount) {
        celebrationCount.textContent = String(filteredCelebrations.length);
      }

      if (!hasAnyItemsAcrossViews) {
        clearDeliveryCountdownTimers();
        if (celebrationsList) celebrationsList.innerHTML = '';
        if (celebrationsFilters) celebrationsFilters.classList.add('hidden');
        if (filterDrawerPanel) filterDrawerPanel.classList.add('hidden');
        if (budgetFilterBar) budgetFilterBar.classList.add('hidden');
        if (emptyFilterState) emptyFilterState.classList.add('hidden');
        renderedCount = 0;
        renderedCelebrationsRef = loadedCelebrations || [];
        lastRenderedSignature = nextSignature;
        lastRenderedListEl = celebrationsList;
        if (toggleQuickAddBtn) toggleQuickAddBtn.classList.add('hidden');
        if (!isGoogleAuthorized) {
          if (welcomeCard) welcomeCard.classList.remove('hidden');
          if (emptyState) emptyState.classList.add('hidden');
          if (syncAllEventsBtn) syncAllEventsBtn.classList.add('hidden');
          setQuickAddPanelOpen(false);
        } else {
          if (welcomeCard) welcomeCard.classList.add('hidden');
          if (emptyState) {
            emptyState.classList.remove('hidden');
            var emptyZeroCalHeader = document.getElementById('emptyStateZeroCalHeader');
            var creatorCard = document.getElementById('celebrationCreatorCard');
            var emptyTitle = document.getElementById('emptyStateTitle');
            var emptyHint = document.getElementById('emptyStateHint');
            var emptyOpenSettingsBtn = document.getElementById('emptyStateOpenSettingsBtn');
            if (hasZeroCalendarsConfigured) {
              if (emptyZeroCalHeader) emptyZeroCalHeader.classList.remove('hidden');
              if (creatorCard) creatorCard.classList.add('hidden');
              if (emptyTitle) emptyTitle.textContent = 'No calendars are selected.';
              if (emptyHint) {
                emptyHint.textContent =
                  'Select at least one Google Calendar in Settings to discover upcoming celebrations.';
              }
              if (emptyOpenSettingsBtn) emptyOpenSettingsBtn.classList.remove('hidden');
            } else {
              if (emptyZeroCalHeader) emptyZeroCalHeader.classList.add('hidden');
              if (creatorCard) {
                if (creatorCard.parentNode !== emptyState && emptyState.insertBefore) {
                  var tipNode = emptyState.querySelector('.contacts-sync-tip');
                  if (tipNode) {
                    emptyState.insertBefore(creatorCard, tipNode);
                  } else {
                    emptyState.appendChild(creatorCard);
                  }
                }
                creatorCard.classList.remove('hidden');
              }
              if (emptyTitle) emptyTitle.textContent = 'No celebrations found in your calendar.';
              if (emptyHint) {
                emptyHint.innerHTML =
                  'Click <b>"<span aria-hidden="true">🔍</span> Scan Calendar (Read-Only)"</b> to scan your calendar.';
              }
              if (emptyOpenSettingsBtn) emptyOpenSettingsBtn.classList.add('hidden');
            }
          }
          var activeSlotEmpty = document.getElementById('quickAddActiveSlot');
          if (activeSlotEmpty) activeSlotEmpty.classList.add('hidden');
          if (syncAllEventsBtn) syncAllEventsBtn.classList.remove('hidden');
        }
        if (loadMoreContainer) loadMoreContainer.classList.add('hidden');
        return true;
      }

      if (toggleQuickAddBtn) {
        if (isGoogleAuthorized) {
          toggleQuickAddBtn.classList.remove('hidden');
        } else {
          toggleQuickAddBtn.classList.add('hidden');
        }
      }

      if (celebrationsFilters) celebrationsFilters.classList.remove('hidden');
      if (occasionFilterChips) {
        if (isDismissedView) {
          occasionFilterChips.classList.add('hidden');
        } else {
          occasionFilterChips.classList.remove('hidden');
        }
      }
      if (relationshipFilterGroup) {
        if (isDismissedView) {
          relationshipFilterGroup.classList.add('hidden');
        } else {
          relationshipFilterGroup.classList.remove('hidden');
        }
      }
      renderTagFilterChips();

      if (filteredCelebrations.length === 0) {
        clearDeliveryCountdownTimers();
        if (celebrationsList) celebrationsList.innerHTML = '';
        renderedCount = 0;
        renderedCelebrationsRef = loadedCelebrations;
        lastRenderedSignature = nextSignature;
        lastRenderedListEl = celebrationsList;
        var hasSearchQuery = Boolean(String(searchQuery || '').trim());
        var hasOccasionFilter =
          !isDismissedView && String(activeOccasionFilter || 'all').toLowerCase() !== 'all';
        var hasRelationshipFilter =
          !isDismissedView && String(activeRelationshipFilter || 'all').toLowerCase() !== 'all';
        var hasTagFilter = !isDismissedView && activeTagFilters.length > 0;
        var emptyConfig = updateEmptyFilterState(
          normalizedStatus,
          hasSearchQuery || hasOccasionFilter || hasRelationshipFilter || hasTagFilter
        );
        if (budgetFilterBar) budgetFilterBar.classList.add('hidden');
        if (welcomeCard) welcomeCard.classList.add('hidden');
        if (emptyState) emptyState.classList.add('hidden');
        if (emptyFilterState) emptyFilterState.classList.remove('hidden');
        if (syncAllEventsBtn) syncAllEventsBtn.classList.remove('hidden');
        if (loadMoreContainer) loadMoreContainer.classList.add('hidden');
        dispatchFilterAnnouncement(announcementMode, buildFilterStatusAnnouncement(0, emptyConfig));
        return true;
      }

      if (emptyFilterState) emptyFilterState.classList.add('hidden');
      dispatchFilterAnnouncement(
        announcementMode,
        buildFilterStatusAnnouncement(filteredCelebrations.length, null)
      );

      var shouldAppend = Boolean(
        appendOnly &&
        celebrationsList &&
        celebrationsList.children &&
        celebrationsList.children.length === renderedCount
      );

      if (!shouldAppend) {
        clearDeliveryCountdownTimers();
        if (celebrationsList) celebrationsList.innerHTML = '';
        renderedCount = 0;
        renderedProfileControllers = [];
      }

      if (budgetFilterBar) {
        if (isDismissedView) {
          budgetFilterBar.classList.add('hidden');
        } else {
          budgetFilterBar.classList.remove('hidden');
        }
      }
      if (welcomeCard) welcomeCard.classList.add('hidden');
      if (emptyState) emptyState.classList.add('hidden');
      if (syncAllEventsBtn) syncAllEventsBtn.classList.remove('hidden');

      var startIndex = shouldAppend ? renderedCount : 0;
      var toDisplay = filteredCelebrations.slice(startIndex, currentLimit);
      if (celebrationsList && toDisplay.length > 0) {
        var renderItem = isDismissedView ? renderDismissedCard : renderCelebrationCard;
        var shouldGroupOverdue =
          !isDismissedView && normalizedStatus === 'upcoming' && !shouldAppend;
        var overdueItemsToRender = shouldGroupOverdue
          ? toDisplay.filter(function (item) {
              return isCelebrationOverdue(item);
            })
          : [];
        var regularItemsToRender = shouldGroupOverdue
          ? toDisplay.filter(function (item) {
              return !isCelebrationOverdue(item);
            })
          : toDisplay;

        var targetRoot =
          typeof document.createDocumentFragment === 'function'
            ? document.createDocumentFragment()
            : celebrationsList;

        if (overdueItemsToRender.length > 0) {
          var overdueSection = document.createElement('section');
          overdueSection.className = 'overdue-queue-section';
          overdueSection.dataset.section = 'overdue';
          overdueSection.setAttribute('aria-label', 'Overdue celebrations');

          var overdueHeader = document.createElement('div');
          overdueHeader.className = 'overdue-queue-header';
          var overdueTitle = document.createElement('span');
          overdueTitle.className = 'overdue-queue-title';
          setIconText(overdueTitle, '⚠️', 'Overdue');
          var overdueCountBadge = document.createElement('span');
          overdueCountBadge.className = 'overdue-queue-count';
          overdueCountBadge.textContent = String(overdueItemsToRender.length);
          overdueHeader.appendChild(overdueTitle);
          overdueHeader.appendChild(overdueCountBadge);
          overdueSection.appendChild(overdueHeader);

          var overdueCardsWrap = document.createElement('div');
          overdueCardsWrap.className = 'overdue-queue-cards';
          overdueItemsToRender.forEach(function (item) {
            renderItem(item, overdueCardsWrap);
          });
          overdueSection.appendChild(overdueCardsWrap);
          targetRoot.appendChild(overdueSection);
        }

        regularItemsToRender.forEach(function (item) {
          renderItem(item, targetRoot);
        });

        if (targetRoot !== celebrationsList) {
          celebrationsList.appendChild(targetRoot);
        }
      }

      renderedCount = startIndex + toDisplay.length;
      renderedCelebrationsRef = loadedCelebrations;
      lastRenderedSignature = nextSignature;
      lastRenderedListEl = celebrationsList;

      if (loadMoreContainer && loadMoreBtn) {
        if (filteredCelebrations.length > currentLimit) {
          var remaining = filteredCelebrations.length - currentLimit;
          var nextCount = Math.min(PAGE_SIZE, remaining);
          setIconText(
            loadMoreBtn,
            '📅',
            'Load More Celebrations (+' + nextCount + ' of ' + remaining + ')'
          );
          loadMoreContainer.classList.remove('hidden');
        } else {
          loadMoreContainer.classList.add('hidden');
        }
      }
      return true;
    }

    async function refreshCelebrations(customFetcher, forceRefresh) {
      var storage = getStorage();
      var loadingIndicator = document.getElementById('loadingIndicator');

      // Only show loading indicator if we don't already have data displayed
      if (loadingIndicator && loadedCelebrations.length === 0) {
        loadingIndicator.classList.remove('hidden');
      }

      var result = await storage.loadCelebrations(customFetcher, forceRefresh);

      var nextCelebrations = result.celebrations || [];
      loadedCelebrations = nextCelebrations;
      syncToolbarBadge(currentSettings);

      if (
        result.source === 'gas' ||
        result.source === 'oauth' ||
        (isGoogleAuthorized && nextCelebrations.length > 0)
      ) {
        setStatusPill('connected');
      } else if (nextCelebrations.length > 0) {
        setStatusPill('cached', 'Showing cached celebrations');
      } else {
        setStatusPill('idle');
      }

      if (loadingIndicator) loadingIndicator.classList.add('hidden');

      var celebrationsList = document.getElementById('celebrationsList');
      var hasRenderedSameList = Boolean(
        !forceRefresh &&
        !customFetcher &&
        nextCelebrations.length > 0 &&
        nextCelebrations === renderedCelebrationsRef &&
        celebrationsList &&
        celebrationsList.children &&
        celebrationsList.children.length === renderedCount
      );

      if (forceRefresh) {
        lastRenderedSignature = null;
      }

      if (!hasRenderedSameList) {
        renderCelebrationsPage();
      }

      return result;
    }

    async function handleRefreshCalendars() {
      var storage = getStorage();
      var refreshBtn = document.getElementById('refreshCalendarsBtn');
      if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.textContent = 'Refreshing...';
      }
      try {
        if (!storage || typeof storage.fetchCalendarList !== 'function') {
          showConnectionFeedback('error', 'Calendar refresh is unavailable.');
          return { ok: false, calendars: [] };
        }
        var res = await storage.fetchCalendarList(true);
        if (res && res.ok && Array.isArray(res.calendars) && res.calendars.length > 0) {
          isGoogleAuthorized = true;
          renderCalendarsList(res.calendars, selectedCalendarIdSet);
          showConnectionFeedback(
            'success',
            '✓ Loaded ' +
              res.calendars.length +
              ' Google calendar' +
              (res.calendars.length === 1 ? '' : 's') +
              '.'
          );
          return res;
        }
        var refreshErrMsg =
          (res && res.error) || 'Could not load Google calendars. Connect Google Calendar first.';
        capturePopupError('refreshCalendars', refreshErrMsg);
        showConnectionFeedback('error', refreshErrMsg);
        return res || { ok: false, calendars: [] };
      } catch (err) {
        capturePopupError('refreshCalendars', err);
        showConnectionFeedback(
          'error',
          'Could not load Google calendars: ' + ((err && err.message) || String(err))
        );
        return { ok: false, calendars: [] };
      } finally {
        if (refreshBtn) {
          refreshBtn.disabled = false;
          setIconText(refreshBtn, '↻', 'Refresh calendars');
        }
      }
    }

    async function savePopupSettings() {
      var storage = getStorage();
      var feedbackBox = document.getElementById('connectionFeedback');

      var enableRemindersToggle = document.getElementById('enableRemindersToggle');
      var alertHourSelect = document.getElementById('alertHourSelect');
      var showBadgeToggle = document.getElementById('showBadgeToggle');
      var autoEnrichToggle = document.getElementById('autoEnrichToggle');

      var limitCheck = validateReminderOverrideLimit();
      if (!limitCheck.valid) {
        if (feedbackBox) {
          feedbackBox.className = 'feedback-box error';
          feedbackBox.style.display = 'block';
          feedbackBox.textContent = limitCheck.message;
        }
        return { ok: false, saved: false, error: 'limit_exceeded', reason: 'limit_exceeded' };
      }

      var rawReminders = getSelectedReminderDays();
      var masterOff = enableRemindersToggle ? !enableRemindersToggle.checked : false;
      var remindersMuted = masterOff || rawReminders.length === 0;
      var reminders = remindersMuted ? [] : rawReminders;

      if (remindersMuted && enableRemindersToggle) {
        enableRemindersToggle.checked = false;
      }

      var alertHour = alertHourSelect
        ? Number(alertHourSelect.value)
        : currentSettings && typeof currentSettings.alertHour === 'number'
          ? currentSettings.alertHour
          : 11;
      if (!isFinite(alertHour) || alertHour < 0 || alertHour > 23) {
        alertHour = 11;
      }

      var showBadge = showBadgeToggle
        ? Boolean(showBadgeToggle.checked)
        : currentSettings && typeof currentSettings.showBadge === 'boolean'
          ? currentSettings.showBadge
          : true;

      var checkedCalIds = getCheckedCalendarIds();
      if (Array.isArray(checkedCalIds) && checkedCalIds.length === 0) {
        updateCalendarSelectionValidation(0, 1);
        showConnectionFeedback('error', 'Select at least one calendar before saving.');
        return { saved: false, reason: 'no_calendars_selected' };
      }

      var autoEnrichVal = Boolean(autoEnrichToggle && autoEnrichToggle.checked);
      var desktopToggle = document.getElementById('desktopNotificationsToggle');
      var digestHourSelect = document.getElementById('digestHourSelect');
      var quietHoursToggle = document.getElementById('quietHoursToggle');
      var quietStartSelect = document.getElementById('quietHoursStartSelect');
      var quietEndSelect = document.getElementById('quietHoursEndSelect');

      var desktopNotificationsEnabled = desktopToggle
        ? Boolean(desktopToggle.checked)
        : Boolean(currentSettings && currentSettings.desktopNotificationsEnabled === true);
      var digestCadence =
        selectedDigestCadence === 'daily' || selectedDigestCadence === 'weekly'
          ? selectedDigestCadence
          : 'off';
      var digestHour = digestHourSelect
        ? Number(digestHourSelect.value)
        : currentSettings && typeof currentSettings.digestHour === 'number'
          ? currentSettings.digestHour
          : 9;
      if (!isFinite(digestHour) || digestHour < 0 || digestHour > 23) digestHour = 9;
      var quietHoursEnabled = quietHoursToggle
        ? Boolean(quietHoursToggle.checked)
        : Boolean(currentSettings && currentSettings.quietHoursEnabled === true);
      var quietHoursStart = quietStartSelect
        ? Number(quietStartSelect.value)
        : currentSettings && typeof currentSettings.quietHoursStart === 'number'
          ? currentSettings.quietHoursStart
          : 22;
      if (!isFinite(quietHoursStart) || quietHoursStart < 0 || quietHoursStart > 23) {
        quietHoursStart = 22;
      }
      var quietHoursEnd = quietEndSelect
        ? Number(quietEndSelect.value)
        : currentSettings && typeof currentSettings.quietHoursEnd === 'number'
          ? currentSettings.quietHoursEnd
          : 8;
      if (!isFinite(quietHoursEnd) || quietHoursEnd < 0 || quietHoursEnd > 23) {
        quietHoursEnd = 8;
      }

      var settingsUpdate = {
        reminders: reminders,
        remindersMuted: remindersMuted,
        alertHour: Math.round(alertHour),
        reminderChannel: selectedReminderChannel || 'popup',
        showBadge: showBadge,
        desktopNotificationsEnabled: desktopNotificationsEnabled,
        digestCadence: digestCadence,
        digestHour: Math.round(digestHour),
        quietHoursEnabled: quietHoursEnabled,
        quietHoursStart: Math.round(quietHoursStart),
        quietHoursEnd: Math.round(quietHoursEnd),
        autoEnrichOnSync: autoEnrichVal,
        autoEnrichBackground: autoEnrichVal,
        syncWindowDays: normalizeWindowDays(selectedSyncWindowDays),
      };
      if (Array.isArray(checkedCalIds)) {
        settingsUpdate.selectedCalendarIds = checkedCalIds;
        selectedCalendarIdSet = checkedCalIds;
      }

      await storage.saveSettings(settingsUpdate);
      currentSettings = Object.assign({}, currentSettings || {}, settingsUpdate);
      notifyBackgroundSyncDigestAlarm(currentSettings);
      syncToolbarBadge(settingsUpdate);
      updateReminderControlsMutedState();
      updateRemindersSummaryText();

      if (feedbackBox) {
        setLiveRegionRole(feedbackBox, false);
        feedbackBox.className = 'feedback-box success';
        feedbackBox.style.display = 'block';
        var summaryParts = [];
        if (Array.isArray(checkedCalIds) && checkedCalIds.length > 0) {
          summaryParts.push(
            checkedCalIds.length + ' calendar' + (checkedCalIds.length === 1 ? '' : 's')
          );
        }
        summaryParts.push(settingsUpdate.syncWindowDays + '-day window');
        if (reminders.length === 0) {
          summaryParts.push('Reminders turned off');
        } else {
          summaryParts.push(reminders.length + ' reminder' + (reminders.length === 1 ? '' : 's'));
        }
        var nextActionText = isGoogleAuthorized
          ? 'Syncing calendars...'
          : 'Connect Google Calendar to sync.';
        var savedPrefix =
          reminders.length === 0 ? 'Reminders paused · Settings saved' : 'Settings saved';
        setIconText(
          feedbackBox,
          '✓',
          savedPrefix + ' (' + summaryParts.join(', ') + '). ' + nextActionText
        );
        setTimeout(function () {
          if (feedbackBox) feedbackBox.style.display = 'none';
        }, 3000);
      }
      return { ok: true, saved: true, settings: settingsUpdate };
    }

    function showConnectionFeedback(type, message) {
      var feedbackBox = document.getElementById('connectionFeedback');
      if (!feedbackBox) return;
      setLiveRegionRole(feedbackBox, type === 'error');
      feedbackBox.className = 'feedback-box ' + type;
      feedbackBox.style.display = 'block';
      var msgStr = String(message || '');
      var leadingIcon = splitLeadingIcon(msgStr, ['✓', '✕', '⚠️']);
      if (leadingIcon) {
        setIconText(feedbackBox, leadingIcon.icon, leadingIcon.text);
      } else {
        feedbackBox.textContent = msgStr;
      }
    }

    async function updateUndoAllButtonCount() {
      if (typeof document === 'undefined') return 0;
      var btn = document.getElementById('undoAllRecentEditsBtn');
      if (!btn) return 0;
      var count = 0;
      try {
        var storage = getStorage();
        if (storage && typeof storage.getEnrichmentSnapshots === 'function') {
          var snaps = await storage.getEnrichmentSnapshots();
          count = Array.isArray(snaps) ? snaps.length : 0;
        }
      } catch (_) {
        count = 0;
      }
      btn.textContent = '↩ Undo All Recent Edits (' + count + ')';
      btn.disabled = count === 0;
      return count;
    }

    async function handleUndoAllRecentEdits() {
      var btn = document.getElementById('undoAllRecentEditsBtn');
      var storage = getStorage();
      if (!storage || typeof storage.undoAllRecentEdits !== 'function') {
        showConnectionFeedback('error', 'Undo all action is unavailable.');
        return;
      }
      if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Undoing Recent Edits...';
      }
      try {
        var res = await storage.undoAllRecentEdits({ interactive: true });
        if (res && res.undoneCount > 0) {
          if (typeof storage.getCachedCelebrationsAsync === 'function') {
            var refreshed = await storage.getCachedCelebrationsAsync();
            if (Array.isArray(refreshed)) {
              loadedCelebrations = refreshed;
              renderCelebrationsPage();
            }
          }
          var msg =
            res.failedCount > 0
              ? '✓ Restored ' +
                res.undoneCount +
                ' event' +
                (res.undoneCount === 1 ? '' : 's') +
                ' (' +
                res.failedCount +
                ' failed).'
              : '✓ Restored ' +
                res.undoneCount +
                ' recently enriched event' +
                (res.undoneCount === 1 ? '' : 's') +
                '.';
          showConnectionFeedback(res.failedCount > 0 ? 'warning' : 'success', msg);
        } else if (res && res.total === 0) {
          showConnectionFeedback('success', 'No recent Yearly calendar edits to undo.');
        } else {
          var undoAllErr = (res && res.error) || 'Could not undo recent calendar edits.';
          capturePopupError('undoAllRecentEdits', undoAllErr);
          showConnectionFeedback('error', undoAllErr);
        }
      } catch (err) {
        capturePopupError('undoAllRecentEdits', err);
        showConnectionFeedback('error', 'Undo failed: ' + ((err && err.message) || String(err)));
      } finally {
        await updateUndoAllButtonCount();
      }
    }

    async function handleExportDiagnostics() {
      var exportBtn = document.getElementById('exportDiagnosticsBtn');
      if (exportBtn) {
        exportBtn.disabled = true;
      }
      try {
        var telemetry = getTelemetry();
        if (!telemetry || typeof telemetry.exportDiagnosticsJson !== 'function') {
          showConnectionFeedback('error', 'Diagnostics export is unavailable.');
          return;
        }
        var jsonStr = await telemetry.exportDiagnosticsJson();
        var blob = new Blob([jsonStr], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'yearly-diagnostics-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () {
          try {
            URL.revokeObjectURL(url);
          } catch (_) {}
        }, 5);
        showConnectionFeedback('success', '✓ Diagnostics exported locally (PII-redacted JSON).');
      } catch (err) {
        console.warn('Diagnostics export error:', err);
        capturePopupError('exportDiagnostics', err);
        showConnectionFeedback(
          'error',
          'Failed to export diagnostics: ' + ((err && err.message) || String(err))
        );
      } finally {
        if (exportBtn) {
          exportBtn.disabled = false;
        }
      }
    }

    var pendingRestoreBackupRaw = null;

    function triggerLocalFileDownload(content, filename, mimeType) {
      var blob = new Blob([content], { type: mimeType });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    function setDataBackupFeedback(type, message) {
      var feedbackEl = document.getElementById('dataBackupFeedback');
      if (!feedbackEl) return;
      if (!message) {
        feedbackEl.textContent = '';
        feedbackEl.classList.add('hidden');
        feedbackEl.classList.remove('is-success', 'is-error');
        return;
      }
      setLiveRegionRole(feedbackEl, type === 'error');
      feedbackEl.textContent = message;
      feedbackEl.classList.remove('hidden', 'is-success', 'is-error');
      feedbackEl.classList.add(type === 'error' ? 'is-error' : 'is-success');
    }

    function refreshDataBackupSection() {
      var badge = document.getElementById('chromeSyncStatusBadge');
      var badgeText = document.getElementById('chromeSyncStatusText');
      var summaryEl = document.getElementById('dataBackupSummary');
      var quotaNotice = document.getElementById('syncQuotaNotice');
      if (!badge && !summaryEl && !quotaNotice) return;

      var profileCount =
        loadedRecipientProfiles && typeof loadedRecipientProfiles === 'object'
          ? Object.keys(loadedRecipientProfiles).length
          : 0;
      var syncStatus = null;
      try {
        var storage = getStorage();
        if (storage && typeof storage.getRecipientProfilesSyncStatus === 'function') {
          syncStatus = storage.getRecipientProfilesSyncStatus();
        }
      } catch (_) {}

      var syncAvailable = syncStatus ? Boolean(syncStatus.syncAvailable) : false;
      var quotaExceeded = syncStatus ? Boolean(syncStatus.quotaExceeded) : false;
      var syncedCount =
        syncStatus && typeof syncStatus.syncedCount === 'number'
          ? syncStatus.syncedCount
          : profileCount;
      var displayTotal =
        syncStatus &&
        typeof syncStatus.totalCount === 'number' &&
        syncStatus.totalCount > profileCount
          ? syncStatus.totalCount
          : profileCount;

      if (badge) {
        badge.classList.remove('sync-status-on', 'sync-status-warn', 'sync-status-local');
        if (quotaExceeded) {
          badge.classList.add('sync-status-warn');
          if (badgeText) badgeText.textContent = 'Sync Quota Limit';
        } else if (syncAvailable) {
          badge.classList.add('sync-status-on');
          if (badgeText) badgeText.textContent = 'Chrome Sync On';
        } else {
          badge.classList.add('sync-status-local');
          if (badgeText) badgeText.textContent = 'Local Only';
        }
      }

      if (summaryEl) {
        var noun = displayTotal === 1 ? 'recipient profile' : 'recipient profiles';
        if (quotaExceeded) {
          summaryEl.textContent =
            syncedCount +
            ' of ' +
            displayTotal +
            ' ' +
            noun +
            ' synced across Chrome. Export a full backup anytime.';
        } else if (syncAvailable) {
          summaryEl.textContent =
            displayTotal + ' ' + noun + ' synced across Chrome. Export a full backup anytime.';
        } else {
          summaryEl.textContent =
            displayTotal + ' ' + noun + ' saved locally. Export a full backup anytime.';
        }
      }

      if (quotaNotice) {
        if (quotaExceeded) {
          quotaNotice.textContent =
            (syncStatus && syncStatus.lastSyncError) ||
            'Chrome sync storage limit reached. All profiles remain saved locally—export a JSON backup to keep a full copy.';
          quotaNotice.classList.remove('hidden');
        } else {
          quotaNotice.classList.add('hidden');
        }
      }
    }

    async function handleExportBackupJson() {
      var btn = document.getElementById('exportBackupJsonBtn');
      if (btn) btn.disabled = true;
      setDataBackupFeedback('', '');
      try {
        await runPopupWorkflow(
          'exportBackupJson',
          async function () {
            var storage = getStorage();
            if (!storage || typeof storage.exportFullBackupJson !== 'function') {
              setDataBackupFeedback('error', 'Backup export is unavailable.');
              return { ok: false, error: 'Backup export is unavailable.' };
            }
            var backupObj = await storage.exportFullBackupJson({
              celebrations: loadedCelebrations,
            });
            var jsonStr = JSON.stringify(backupObj, null, 2);
            var filename = 'yearly-backup-' + new Date().toISOString().slice(0, 10) + '.json';
            triggerLocalFileDownload(jsonStr, filename, 'application/json');
            setDataBackupFeedback('success', '✓ Full backup exported to ' + filename + '.');
            return { ok: true };
          },
          {
            meta: { format: 'json' },
            onError: function (err, caughtMsg) {
              console.warn('JSON backup export error:', err);
              setDataBackupFeedback('error', 'Failed to export JSON backup: ' + caughtMsg);
              return { ok: false, error: caughtMsg };
            },
          }
        );
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    async function handleExportBackupCsv() {
      var btn = document.getElementById('exportBackupCsvBtn');
      if (btn) btn.disabled = true;
      setDataBackupFeedback('', '');
      try {
        await runPopupWorkflow(
          'exportBackupCsv',
          async function () {
            var storage = getStorage();
            if (!storage || typeof storage.exportCelebrationsCsv !== 'function') {
              setDataBackupFeedback('error', 'CSV export is unavailable.');
              return { ok: false, error: 'CSV export is unavailable.' };
            }
            var csvStr = await storage.exportCelebrationsCsv({
              celebrations: loadedCelebrations,
            });
            var filename = 'yearly-celebrations-' + new Date().toISOString().slice(0, 10) + '.csv';
            triggerLocalFileDownload(csvStr, filename, 'text/csv;charset=utf-8');
            setDataBackupFeedback('success', '✓ Celebrations sheet exported to ' + filename + '.');
            return { ok: true };
          },
          {
            meta: { format: 'csv' },
            onError: function (err, caughtMsg) {
              console.warn('CSV backup export error:', err);
              setDataBackupFeedback('error', 'Failed to export CSV: ' + caughtMsg);
              return { ok: false, error: caughtMsg };
            },
          }
        );
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    async function handleExportBackupIcs() {
      var btn = document.getElementById('exportBackupIcsBtn');
      if (btn) btn.disabled = true;
      setDataBackupFeedback('', '');
      try {
        await runPopupWorkflow(
          'exportBackupIcs',
          async function () {
            var storage = getStorage();
            if (!storage || typeof storage.exportCelebrationsIcs !== 'function') {
              setDataBackupFeedback('error', 'ICS export is unavailable.');
              return { ok: false, error: 'ICS export is unavailable.' };
            }
            var icsStr = await storage.exportCelebrationsIcs({
              celebrations: loadedCelebrations,
            });
            var filename = 'yearly-celebrations-' + new Date().toISOString().slice(0, 10) + '.ics';
            triggerLocalFileDownload(icsStr, filename, 'text/calendar;charset=utf-8');
            var eventCount = (String(icsStr || '').match(/BEGIN:VEVENT/g) || []).length;
            setDataBackupFeedback(
              'success',
              eventCount > 0
                ? '✓ Celebrations calendar exported to ' + filename + '.'
                : '✓ Celebrations calendar exported to ' + filename + ' (0 events).'
            );
            return { ok: true };
          },
          {
            meta: { format: 'ics' },
            onError: function (err, caughtMsg) {
              console.warn('ICS backup export error:', err);
              setDataBackupFeedback('error', 'Failed to export ICS: ' + caughtMsg);
              return { ok: false, error: caughtMsg };
            },
          }
        );
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    function handleCancelRestoreBackup() {
      pendingRestoreBackupRaw = null;
      var previewEl = document.getElementById('restoreBackupPreview');
      if (previewEl) previewEl.classList.add('hidden');
      var fileInput = document.getElementById('restoreBackupFileInput');
      if (fileInput) fileInput.value = '';
    }

    function handleRestoreBackupFileContent(rawText, fileName) {
      setDataBackupFeedback('', '');
      var storage = getStorage();
      if (!storage || typeof storage.parseAndValidateBackupJson !== 'function') {
        capturePopupError('validateBackupRestore', 'Backup restore is unavailable.');
        setDataBackupFeedback('error', 'Backup restore is unavailable.');
        return { ok: false, error: 'Backup restore is unavailable.' };
      }

      var result = storage.parseAndValidateBackupJson(rawText);
      if (!result || !result.ok) {
        handleCancelRestoreBackup();
        var errMsg = (result && result.error) || 'Invalid backup file.';
        capturePopupError('validateBackupRestore', errMsg);
        setDataBackupFeedback('error', errMsg);
        return { ok: false, error: errMsg };
      }

      pendingRestoreBackupRaw = rawText;
      var preview = result.preview;
      var previewEl = document.getElementById('restoreBackupPreview');
      var titleEl = document.getElementById('restoreBackupPreviewTitle');
      var countsEl = document.getElementById('restoreBackupPreviewCounts');

      if (titleEl) {
        titleEl.textContent = fileName ? 'Preview: ' + fileName : 'Ready to restore backup';
      }
      if (countsEl) {
        countsEl.innerHTML = '';
        var items = [
          preview.celebrationsCount + ' celebrations',
          preview.profilesCount + ' profiles',
          preview.giftHistoryCount + ' sent gifts',
        ];
        if (preview.ignoredEventsCount > 0) {
          items.push(preview.ignoredEventsCount + ' dismissed');
        }
        for (var i = 0; i < items.length; i++) {
          var pill = document.createElement('span');
          pill.className = 'restore-count-pill';
          pill.textContent = items[i];
          countsEl.appendChild(pill);
        }
      }
      if (previewEl) {
        previewEl.classList.remove('hidden');
      }
      return { ok: true, preview: preview };
    }

    async function handleConfirmRestoreBackup() {
      if (!pendingRestoreBackupRaw) return { ok: false, error: 'No backup selected.' };
      var confirmBtn = document.getElementById('confirmRestoreBackupBtn');
      if (confirmBtn) confirmBtn.disabled = true;
      try {
        return await runPopupWorkflow(
          'restoreBackup',
          async function () {
            var storage = getStorage();
            if (!storage || typeof storage.restoreBackupData !== 'function') {
              setDataBackupFeedback('error', 'Backup restore is unavailable.');
              return { ok: false, error: 'Backup restore is unavailable.' };
            }
            var res = await storage.restoreBackupData(pendingRestoreBackupRaw);
            if (!res || !res.ok) {
              setDataBackupFeedback('error', (res && res.error) || 'Failed to restore backup.');
              return res || { ok: false, error: 'Failed to restore backup.' };
            }

            handleCancelRestoreBackup();

            // Reload popup state from restored storage
            await refreshRecipientProfiles();
            await refreshGiftHistory();
            await loadDismissedEvents();
            if (typeof storage.getCachedCelebrationsAsync === 'function') {
              var cached = await storage.getCachedCelebrationsAsync();
              if (Array.isArray(cached) && cached.length > 0) {
                loadedCelebrations =
                  typeof storage.filterIgnoredCelebrations === 'function'
                    ? storage.filterIgnoredCelebrations(cached, ignoredEventsList)
                    : cached;
                renderCelebrationsPage();
              }
            }
            refreshDataBackupSection();

            var summaryMsg =
              '✓ Backup merged: ' +
              res.counts.celebrations +
              ' celebrations, ' +
              res.counts.profiles +
              ' profiles, ' +
              res.counts.giftHistory +
              ' sent gifts.';
            setDataBackupFeedback('success', summaryMsg);
            return res;
          },
          {
            onError: function (err, caughtMsg) {
              console.warn('Restore backup error:', err);
              var msg = 'Restore failed: ' + caughtMsg;
              setDataBackupFeedback('error', msg);
              return { ok: false, error: msg };
            },
          }
        );
      } finally {
        if (confirmBtn) confirmBtn.disabled = false;
      }
    }

    var boundKeydownDocument = null;

    function setDrawerOpen(isOpen, options) {
      var settingsToggleBtn = document.getElementById('settingsToggleBtn');
      var settingsDrawer = document.getElementById('settingsDrawer');
      var closeSettingsBtn = document.getElementById('closeSettingsBtn');
      var firstReminderCheckbox = document.getElementById('remind14d');
      var shouldRestoreFocus = !options || options.restoreFocus !== false;

      if (!settingsDrawer) return;

      if (isOpen) {
        settingsDrawer.classList.remove('hidden');
        updateUndoAllButtonCount();
        refreshDataBackupSection();
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
          window.scrollTo(0, 0);
        }
        if (settingsToggleBtn) {
          settingsToggleBtn.setAttribute('aria-expanded', 'true');
        }
        var focusTarget = closeSettingsBtn || firstReminderCheckbox;
        if (focusTarget && typeof focusTarget.focus === 'function') {
          focusTarget.focus();
        }
      } else {
        settingsDrawer.classList.add('hidden');
        if (settingsToggleBtn) {
          settingsToggleBtn.setAttribute('aria-expanded', 'false');
          if (shouldRestoreFocus && typeof settingsToggleBtn.focus === 'function') {
            settingsToggleBtn.focus();
          }
        }
      }
    }

    function setupDrawerEvents() {
      var settingsToggleBtn = document.getElementById('settingsToggleBtn');
      var closeSettingsBtn = document.getElementById('closeSettingsBtn');
      var settingsDrawer = document.getElementById('settingsDrawer');
      var saveSettingsBtn = document.getElementById('saveSettingsBtn');
      var exportDiagnosticsBtn = document.getElementById('exportDiagnosticsBtn');
      var loadMoreBtn = document.getElementById('loadMoreBtn');

      if (settingsToggleBtn && settingsDrawer && !settingsToggleBtn.dataset.drawerBound) {
        settingsToggleBtn.dataset.drawerBound = 'true';
        settingsToggleBtn.setAttribute(
          'aria-expanded',
          settingsDrawer.classList.contains('hidden') ? 'false' : 'true'
        );
        settingsToggleBtn.addEventListener('click', function () {
          var isCurrentlyHidden = settingsDrawer.classList.contains('hidden');
          setDrawerOpen(isCurrentlyHidden, { restoreFocus: false });
        });
      }

      if (typeof document !== 'undefined' && boundKeydownDocument !== document) {
        boundKeydownDocument = document;
        document.addEventListener('keydown', function (e) {
          if (e && e.key === 'Escape') {
            if (e.defaultPrevented) {
              return;
            }
            var activeDrawer = document.getElementById('settingsDrawer');
            if (activeDrawer && !activeDrawer.classList.contains('hidden')) {
              if (typeof e.preventDefault === 'function') e.preventDefault();
              setDrawerOpen(false, { restoreFocus: true });
              return;
            }
            if (isFilterDrawerOpen) {
              if (typeof e.preventDefault === 'function') e.preventDefault();
              setFilterDrawerOpen(false);
              var filterBtn = document.getElementById('filterDrawerToggleBtn');
              if (filterBtn && typeof filterBtn.focus === 'function') {
                filterBtn.focus();
              }
              return;
            }
            if (
              activeInlineEditController &&
              activeInlineEditController.host &&
              !activeInlineEditController.host.classList.contains('hidden') &&
              activeInlineEditController.host.isConnected !== false
            ) {
              var openDeleteConfirm =
                typeof activeInlineEditController.host.querySelector === 'function'
                  ? activeInlineEditController.host.querySelector('.inline-delete-confirm')
                  : null;
              if (openDeleteConfirm && !openDeleteConfirm.classList.contains('hidden')) {
                if (typeof e.preventDefault === 'function') e.preventDefault();
                openDeleteConfirm.classList.add('hidden');
                var inlineDeleteBtn =
                  activeInlineEditController.host.querySelector('.btn-inline-delete');
                if (inlineDeleteBtn && typeof inlineDeleteBtn.focus === 'function') {
                  inlineDeleteBtn.focus();
                }
                return;
              }
              if (typeof e.preventDefault === 'function') e.preventDefault();
              activeInlineEditController.close({ restoreFocus: true });
              return;
            }
            var quickAddSlot = document.getElementById('quickAddActiveSlot');
            if (
              isQuickAddPanelOpen ||
              (quickAddSlot && !quickAddSlot.classList.contains('hidden'))
            ) {
              if (typeof e.preventDefault === 'function') e.preventDefault();
              setQuickAddPanelOpen(false);
              var quickAddToggleBtn = document.getElementById('toggleQuickAddBtn');
              if (quickAddToggleBtn && typeof quickAddToggleBtn.focus === 'function') {
                quickAddToggleBtn.focus();
              }
            }
          }
        });
      }

      var filterDrawerToggleBtn = document.getElementById('filterDrawerToggleBtn');
      if (filterDrawerToggleBtn && !filterDrawerToggleBtn.dataset.filterDrawerBound) {
        filterDrawerToggleBtn.dataset.filterDrawerBound = 'true';
        filterDrawerToggleBtn.addEventListener('click', function () {
          setFilterDrawerOpen(!isFilterDrawerOpen);
        });
      }
      updateActiveFilterBadge();

      var regionUSBtn = document.getElementById('regionUSBtn');
      var regionGlobalBtn = document.getElementById('regionGlobalBtn');
      if (regionUSBtn && !regionUSBtn.dataset.regionBound) {
        regionUSBtn.dataset.regionBound = 'true';
        regionUSBtn.addEventListener('click', function () {
          setRegion('US');
        });
      }
      if (regionGlobalBtn && !regionGlobalBtn.dataset.regionBound) {
        regionGlobalBtn.dataset.regionBound = 'true';
        regionGlobalBtn.addEventListener('click', function () {
          setRegion('GLOBAL');
        });
      }

      var budgetFilterBar = document.getElementById('popupBudgetFilterBar');
      if (budgetFilterBar && !budgetFilterBar.dataset.budgetBound) {
        budgetFilterBar.dataset.budgetBound = 'true';
        var budgetChips = budgetFilterBar.querySelectorAll('.popup-budget-chip');
        for (var bi = 0; bi < budgetChips.length; bi++) {
          (function (chipBtn) {
            chipBtn.addEventListener('click', function () {
              setBudgetFilter(chipBtn.dataset.budget || 'all');
            });
          })(budgetChips[bi]);
        }
      }

      var popupSortSelect = document.getElementById('popupSortSelect');
      if (popupSortSelect && !popupSortSelect.dataset.sortBound) {
        popupSortSelect.dataset.sortBound = 'true';
        popupSortSelect.addEventListener('change', function () {
          setSortOrder(popupSortSelect.value || 'recommended');
        });
      }
      updateRegionToggleButtons();

      if (closeSettingsBtn && settingsDrawer && !closeSettingsBtn.dataset.drawerBound) {
        closeSettingsBtn.dataset.drawerBound = 'true';
        closeSettingsBtn.addEventListener('click', function () {
          setDrawerOpen(false, { restoreFocus: true });
        });
      }

      if (saveSettingsBtn && !saveSettingsBtn.dataset.saveBound) {
        saveSettingsBtn.dataset.saveBound = 'true';
        saveSettingsBtn.addEventListener('click', async function () {
          var saveResult = await savePopupSettings();
          if (!saveResult || saveResult.ok === false || saveResult.saved === false) {
            return;
          }
          if (isGoogleAuthorized) {
            setDrawerOpen(false, { restoreFocus: false });
            handleSyncAllEvents(false, false);
          }
        });
      }

      var refreshCalendarsBtn = document.getElementById('refreshCalendarsBtn');
      if (refreshCalendarsBtn && !refreshCalendarsBtn.dataset.refreshBound) {
        refreshCalendarsBtn.dataset.refreshBound = 'true';
        refreshCalendarsBtn.addEventListener('click', function () {
          handleRefreshCalendars();
        });
      }

      var emptyStateOpenSettingsBtn = document.getElementById('emptyStateOpenSettingsBtn');
      if (emptyStateOpenSettingsBtn && !emptyStateOpenSettingsBtn.dataset.openSettingsBound) {
        emptyStateOpenSettingsBtn.dataset.openSettingsBound = 'true';
        emptyStateOpenSettingsBtn.addEventListener('click', function () {
          setDrawerOpen(true, { restoreFocus: false });
        });
      }

      bindQuickAddAndImportControls();

      var syncWindowGroup = document.getElementById('syncWindowGroup');
      if (syncWindowGroup && !syncWindowGroup._ariaCompositeController) {
        var syncCompositeApi = getAriaCompositeController();
        if (syncCompositeApi && typeof syncCompositeApi.createCompositeController === 'function') {
          syncCompositeApi.createCompositeController({
            container: syncWindowGroup,
            mode: 'radiogroup',
            itemSelector: '.sync-window-btn',
            onSelect: function (btn) {
              var chosenDays = Number(btn && btn.dataset && btn.dataset.days);
              if (isFinite(chosenDays) && chosenDays > 0) {
                selectedSyncWindowDays = chosenDays;
                updateSyncWindowButtons();
              }
            },
          });
          updateSyncWindowButtons();
        }
      }

      var remindersToggle = document.getElementById('remindersToggle');
      var remindersPanel = document.getElementById('remindersPanel');
      var remindersChevron = document.getElementById('remindersChevron');
      if (remindersToggle && remindersPanel && !remindersToggle.dataset.toggleBound) {
        remindersToggle.dataset.toggleBound = 'true';
        remindersToggle.addEventListener('click', function () {
          var isHidden = remindersPanel.classList.toggle('hidden');
          remindersToggle.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
          if (remindersChevron) {
            if (isHidden) {
              remindersChevron.classList.remove('expanded');
            } else {
              remindersChevron.classList.add('expanded');
            }
          }
        });
      }

      var enableRemindersToggle = document.getElementById('enableRemindersToggle');
      if (enableRemindersToggle && !enableRemindersToggle.dataset.masterBound) {
        enableRemindersToggle.dataset.masterBound = 'true';
        enableRemindersToggle.addEventListener('change', function () {
          if (enableRemindersToggle.checked && getSelectedReminderDays().length === 0) {
            var r7El = document.getElementById('remind7d');
            var r3El = document.getElementById('remind3d');
            if (r7El) r7El.checked = true;
            if (r3El) r3El.checked = true;
          }
          updateReminderControlsMutedState();
          validateReminderOverrideLimit();
          updateRemindersSummaryText();
        });
      }

      ['remind14d', 'remind7d', 'remind3d', 'remind1d', 'remind0d'].forEach(function (remId) {
        var el = document.getElementById(remId);
        if (el && !el.dataset.summaryBound) {
          el.dataset.summaryBound = 'true';
          el.addEventListener('change', function () {
            var selectedDays = getSelectedReminderDays();
            var masterToggle = document.getElementById('enableRemindersToggle');
            if (masterToggle) {
              masterToggle.checked = selectedDays.length > 0;
            }
            updateReminderControlsMutedState();
            validateReminderOverrideLimit();
            updateRemindersSummaryText();
          });
        }
      });

      var undoAllRecentEditsBtn = document.getElementById('undoAllRecentEditsBtn');
      if (undoAllRecentEditsBtn && !undoAllRecentEditsBtn.dataset.undoAllBound) {
        undoAllRecentEditsBtn.dataset.undoAllBound = 'true';
        undoAllRecentEditsBtn.addEventListener('click', function () {
          handleUndoAllRecentEdits();
        });
      }

      var alertHourSelect = document.getElementById('alertHourSelect');
      if (alertHourSelect && !alertHourSelect.dataset.hourBound) {
        alertHourSelect.dataset.hourBound = 'true';
        alertHourSelect.addEventListener('change', updateRemindersSummaryText);
      }

      var reminderChannelGroup = document.getElementById('reminderChannelGroup');
      if (reminderChannelGroup && !reminderChannelGroup._ariaCompositeController) {
        var channelCompositeApi = getAriaCompositeController();
        if (
          channelCompositeApi &&
          typeof channelCompositeApi.createCompositeController === 'function'
        ) {
          channelCompositeApi.createCompositeController({
            container: reminderChannelGroup,
            mode: 'radiogroup',
            itemSelector: '.reminder-channel-btn',
            onSelect: function (btn) {
              var ch = btn && btn.dataset && btn.dataset.channel;
              if (ch === 'popup' || ch === 'email' || ch === 'both') {
                selectedReminderChannel = ch;
                updateReminderChannelButtons();
                validateReminderOverrideLimit();
                updateRemindersSummaryText();
              }
            },
          });
          updateReminderChannelButtons();
        }
      }

      var desktopNotificationsToggle = document.getElementById('desktopNotificationsToggle');
      if (desktopNotificationsToggle && !desktopNotificationsToggle.dataset.desktopAlertsBound) {
        desktopNotificationsToggle.dataset.desktopAlertsBound = 'true';
        desktopNotificationsToggle.addEventListener('change', function () {
          handleDesktopNotificationsToggleChange();
        });
      }

      var sendTestAlertBtn = document.getElementById('sendTestAlertBtn');
      if (sendTestAlertBtn && !sendTestAlertBtn.dataset.testAlertBound) {
        sendTestAlertBtn.dataset.testAlertBound = 'true';
        sendTestAlertBtn.addEventListener('click', function () {
          handleSendTestAlertClick();
        });
      }

      var digestCadenceGroup = document.getElementById('digestCadenceGroup');
      if (digestCadenceGroup && !digestCadenceGroup.dataset.digestCadenceBound) {
        digestCadenceGroup.dataset.digestCadenceBound = 'true';
        var digestCompositeApi = getAriaCompositeController();
        if (
          digestCompositeApi &&
          typeof digestCompositeApi.createCompositeController === 'function'
        ) {
          digestCompositeApi.createCompositeController({
            container: digestCadenceGroup,
            mode: 'radiogroup',
            itemSelector: '.reminder-channel-btn',
            onSelect: function (btn) {
              var cad = btn && btn.dataset && btn.dataset.cadence;
              if (cad === 'off' || cad === 'daily' || cad === 'weekly') {
                selectedDigestCadence = cad;
                updateDigestCadenceButtons();
              }
            },
          });
        } else if (typeof digestCadenceGroup.querySelectorAll === 'function') {
          var digestBtns = digestCadenceGroup.querySelectorAll('.reminder-channel-btn');
          for (var dIdx = 0; dIdx < digestBtns.length; dIdx++) {
            (function (btnEl) {
              btnEl.addEventListener('click', function () {
                var cad = btnEl.dataset && btnEl.dataset.cadence;
                if (cad === 'off' || cad === 'daily' || cad === 'weekly') {
                  selectedDigestCadence = cad;
                  updateDigestCadenceButtons();
                }
              });
            })(digestBtns[dIdx]);
          }
        }
        updateDigestCadenceButtons();
      }

      var quietHoursToggle = document.getElementById('quietHoursToggle');
      if (quietHoursToggle && !quietHoursToggle.dataset.quietHoursBound) {
        quietHoursToggle.dataset.quietHoursBound = 'true';
        quietHoursToggle.addEventListener('change', updateDesktopAlertsControlsState);
      }

      var quietHoursEndSelect = document.getElementById('quietHoursEndSelect');
      if (quietHoursEndSelect && !quietHoursEndSelect.dataset.quietHoursEndBound) {
        quietHoursEndSelect.dataset.quietHoursEndBound = 'true';
        quietHoursEndSelect.addEventListener('change', updateQuietHoursHint);
      }

      if (exportDiagnosticsBtn && !exportDiagnosticsBtn.dataset.diagnosticsBound) {
        exportDiagnosticsBtn.dataset.diagnosticsBound = 'true';
        exportDiagnosticsBtn.addEventListener('click', function () {
          handleExportDiagnostics();
        });
      }

      var exportBackupJsonBtn = document.getElementById('exportBackupJsonBtn');
      if (exportBackupJsonBtn && !exportBackupJsonBtn.dataset.backupJsonBound) {
        exportBackupJsonBtn.dataset.backupJsonBound = 'true';
        exportBackupJsonBtn.addEventListener('click', function () {
          handleExportBackupJson();
        });
      }

      var exportBackupCsvBtn = document.getElementById('exportBackupCsvBtn');
      if (exportBackupCsvBtn && !exportBackupCsvBtn.dataset.backupCsvBound) {
        exportBackupCsvBtn.dataset.backupCsvBound = 'true';
        exportBackupCsvBtn.addEventListener('click', function () {
          handleExportBackupCsv();
        });
      }

      var exportBackupIcsBtn = document.getElementById('exportBackupIcsBtn');
      if (exportBackupIcsBtn && !exportBackupIcsBtn.dataset.backupIcsBound) {
        exportBackupIcsBtn.dataset.backupIcsBound = 'true';
        exportBackupIcsBtn.addEventListener('click', function () {
          handleExportBackupIcs();
        });
      }

      var restoreBackupBtn = document.getElementById('restoreBackupBtn');
      var restoreBackupFileInput = document.getElementById('restoreBackupFileInput');
      if (restoreBackupBtn && !restoreBackupBtn.dataset.restoreBackupBound) {
        restoreBackupBtn.dataset.restoreBackupBound = 'true';
        restoreBackupBtn.addEventListener('click', function () {
          if (isActionPopupMode) {
            openUploadTab('restore-backup');
            return;
          }
          if (restoreBackupFileInput && typeof restoreBackupFileInput.click === 'function') {
            restoreBackupFileInput.click();
          }
        });
      }

      var fullTabBackBtn = document.getElementById('fullTabBackBtn');
      if (fullTabBackBtn && !fullTabBackBtn.dataset.fullTabBackBound) {
        fullTabBackBtn.dataset.fullTabBackBound = 'true';
        fullTabBackBtn.addEventListener('click', function () {
          setDrawerOpen(false, { restoreFocus: false });
          setQuickAddPanelOpen(false);
          activeFullTabView = null;
          if (
            typeof window !== 'undefined' &&
            window.history &&
            typeof window.history.replaceState === 'function' &&
            window.location &&
            window.location.pathname
          ) {
            try {
              window.history.replaceState(null, '', window.location.pathname);
            } catch (_) {}
          }
          announcePopupStatus('Returned to celebrations list.');
        });
      }

      if (restoreBackupFileInput && !restoreBackupFileInput.dataset.restoreInputBound) {
        restoreBackupFileInput.dataset.restoreInputBound = 'true';
        restoreBackupFileInput.addEventListener('change', function (e) {
          var files =
            e && e.target && e.target.files ? e.target.files : restoreBackupFileInput.files;
          var file = files && files[0];
          if (!file) return;
          if (typeof file.text === 'function') {
            file
              .text()
              .then(function (text) {
                handleRestoreBackupFileContent(text, file.name || '');
              })
              .catch(function () {
                setDataBackupFeedback('error', 'Failed to read selected backup file.');
              });
          } else if (typeof FileReader !== 'undefined') {
            var reader = new FileReader();
            reader.onload = function () {
              handleRestoreBackupFileContent(String(reader.result || ''), file.name || '');
            };
            reader.onerror = function () {
              setDataBackupFeedback('error', 'Failed to read selected backup file.');
            };
            reader.readAsText(file);
          }
        });
      }

      var confirmRestoreBackupBtn = document.getElementById('confirmRestoreBackupBtn');
      if (confirmRestoreBackupBtn && !confirmRestoreBackupBtn.dataset.confirmRestoreBound) {
        confirmRestoreBackupBtn.dataset.confirmRestoreBound = 'true';
        confirmRestoreBackupBtn.addEventListener('click', function () {
          handleConfirmRestoreBackup();
        });
      }

      var cancelRestoreBackupBtn = document.getElementById('cancelRestoreBackupBtn');
      if (cancelRestoreBackupBtn && !cancelRestoreBackupBtn.dataset.cancelRestoreBound) {
        cancelRestoreBackupBtn.dataset.cancelRestoreBound = 'true';
        cancelRestoreBackupBtn.addEventListener('click', function () {
          handleCancelRestoreBackup();
          setDataBackupFeedback('', '');
        });
      }

      if (loadMoreBtn && !loadMoreBtn.dataset.loadMoreBound) {
        loadMoreBtn.dataset.loadMoreBound = 'true';
        loadMoreBtn.addEventListener('click', function () {
          currentLimit += PAGE_SIZE;
          renderCelebrationsPage(true);
        });
      }

      var connectCalendarBtn = document.getElementById('connectCalendarBtn');
      if (connectCalendarBtn && !connectCalendarBtn.dataset.connectBound) {
        connectCalendarBtn.dataset.connectBound = 'true';
        connectCalendarBtn.addEventListener('click', function () {
          handleSyncAllEvents(true, true, { selectAccount: true });
        });
      }

      var connectAccountDrawerBtn = document.getElementById('connectAccountDrawerBtn');
      if (connectAccountDrawerBtn && !connectAccountDrawerBtn.dataset.connectBound) {
        connectAccountDrawerBtn.dataset.connectBound = 'true';
        connectAccountDrawerBtn.addEventListener('click', function () {
          handleSyncAllEvents(true, true, { selectAccount: true });
        });
      }

      var switchAccountBtn = document.getElementById('switchAccountBtn');
      if (switchAccountBtn && !switchAccountBtn.dataset.switchBound) {
        switchAccountBtn.dataset.switchBound = 'true';
        switchAccountBtn.addEventListener('click', function () {
          handleSwitchAccount();
        });
      }

      var disconnectAccountBtn = document.getElementById('disconnectAccountBtn');
      if (disconnectAccountBtn && !disconnectAccountBtn.dataset.disconnectBound) {
        disconnectAccountBtn.dataset.disconnectBound = 'true';
        disconnectAccountBtn.addEventListener('click', function () {
          handleDisconnectAccount();
        });
      }

      var syncAllEventsBtn = document.getElementById('syncAllEventsBtn');
      if (syncAllEventsBtn && !syncAllEventsBtn.dataset.syncBound) {
        syncAllEventsBtn.dataset.syncBound = 'true';
        syncAllEventsBtn.addEventListener('click', function () {
          handleSyncAllEvents(true, true);
        });
      }

      var searchInput = document.getElementById('celebrationSearchInput');
      if (searchInput && !searchInput.dataset.searchBound) {
        searchInput.dataset.searchBound = 'true';
        searchInput.addEventListener('input', function () {
          clearSearchDebounceTimer();
          searchQuery = String(searchInput.value || '');
          currentLimit = PAGE_SIZE;
          if (searchQuery === '') {
            renderCelebrationsPageIfChanged('debounced');
          } else {
            searchDebounceTimer = setTimeout(function () {
              searchDebounceTimer = null;
              renderCelebrationsPageIfChanged('debounced');
            }, SEARCH_DEBOUNCE_MS);
          }
        });
      }

      var statusFilterChips = document.getElementById('statusFilterChips');
      if (statusFilterChips && typeof statusFilterChips.querySelectorAll === 'function') {
        var statusChipBtns = statusFilterChips.querySelectorAll('.status-filter-chip');
        for (var statusChipIdx = 0; statusChipIdx < statusChipBtns.length; statusChipIdx++) {
          (function (chipBtn) {
            if (chipBtn.dataset && chipBtn.dataset.statusBound) return;
            if (chipBtn.dataset) chipBtn.dataset.statusBound = 'true';
            chipBtn.addEventListener('click', function () {
              activeStatusFilter = String(
                (chipBtn.dataset && chipBtn.dataset.status) || 'upcoming'
              );
              currentLimit = PAGE_SIZE;
              updateStatusFilterChips();
              renderCelebrationsPage(false, 'immediate');
            });
          })(statusChipBtns[statusChipIdx]);
        }
      }
      updateStatusFilterChips();

      var occasionFilterChips = document.getElementById('occasionFilterChips');
      if (occasionFilterChips && typeof occasionFilterChips.querySelectorAll === 'function') {
        var chipBtns = occasionFilterChips.querySelectorAll('.occasion-filter-chip');
        for (var occChipIdx = 0; occChipIdx < chipBtns.length; occChipIdx++) {
          (function (chipBtn) {
            if (chipBtn.dataset && chipBtn.dataset.filterBound) return;
            if (chipBtn.dataset) chipBtn.dataset.filterBound = 'true';
            chipBtn.addEventListener('click', function () {
              activeOccasionFilter = String((chipBtn.dataset && chipBtn.dataset.occasion) || 'all');
              currentLimit = PAGE_SIZE;
              updateOccasionFilterChips();
              renderCelebrationsPage(false, 'immediate');
            });
          })(chipBtns[occChipIdx]);
        }
      }
      updateOccasionFilterChips();

      var relationshipFilterChips = document.getElementById('relationshipFilterChips');
      if (
        relationshipFilterChips &&
        typeof relationshipFilterChips.querySelectorAll === 'function'
      ) {
        var relChipBtns = relationshipFilterChips.querySelectorAll('.relationship-filter-chip');
        for (var relChipIdx = 0; relChipIdx < relChipBtns.length; relChipIdx++) {
          (function (chipBtn) {
            if (chipBtn.dataset && chipBtn.dataset.relationshipBound) return;
            if (chipBtn.dataset) chipBtn.dataset.relationshipBound = 'true';
            chipBtn.addEventListener('click', function () {
              setRelationshipFilter((chipBtn.dataset && chipBtn.dataset.relationship) || 'all');
            });
          })(relChipBtns[relChipIdx]);
        }
      }
      updateRelationshipFilterChips();
      renderTagFilterChips();

      var clearFiltersBtn = document.getElementById('clearFiltersBtn');
      if (clearFiltersBtn && !clearFiltersBtn.dataset.clearBound) {
        clearFiltersBtn.dataset.clearBound = 'true';
        clearFiltersBtn.addEventListener('click', function () {
          resetCelebrationFilters(true);
        });
      }

      var drawerClearFiltersBtn = document.getElementById('drawerClearFiltersBtn');
      if (drawerClearFiltersBtn && !drawerClearFiltersBtn.dataset.clearBound) {
        drawerClearFiltersBtn.dataset.clearBound = 'true';
        drawerClearFiltersBtn.addEventListener('click', function () {
          resetCelebrationFilters(true);
        });
      }

      var undoDismissBtn = document.getElementById('undoDismissBtn');
      if (undoDismissBtn && !undoDismissBtn.dataset.undoBound) {
        undoDismissBtn.dataset.undoBound = 'true';
        undoDismissBtn.addEventListener('click', function () {
          handleUndoDismiss();
        });
      }

      var sentHistoryToggle = document.getElementById('sentHistoryToggle');
      var sentHistoryList = document.getElementById('sentHistoryList');
      var sentHistoryChevron = document.getElementById('sentHistoryChevron');
      if (sentHistoryToggle && sentHistoryList && !sentHistoryToggle.dataset.toggleBound) {
        sentHistoryToggle.dataset.toggleBound = 'true';
        sentHistoryToggle.addEventListener('click', function () {
          var isHidden = sentHistoryList.classList.toggle('hidden');
          sentHistoryToggle.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
          if (sentHistoryChevron) {
            if (isHidden) {
              sentHistoryChevron.classList.remove('expanded');
            } else {
              sentHistoryChevron.classList.add('expanded');
            }
          }
        });
      }
    }

    async function handleSwitchAccount() {
      var storage = getStorage();
      var switchBtn = document.getElementById('switchAccountBtn');
      var disconnectBtn = document.getElementById('disconnectAccountBtn');

      if (!storage || typeof storage.switchGoogleAccount !== 'function') {
        showConnectionFeedback('error', 'Account switching is unavailable.');
        return { ok: false, error: 'Account switching is unavailable.' };
      }

      if (switchBtn) switchBtn.disabled = true;
      if (disconnectBtn) disconnectBtn.disabled = true;
      hideSyncFeedback();
      updateSyncProgress({
        stage: 'auth',
        label: 'Selecting Google account...',
        indeterminate: true,
      });

      try {
        var res = await storage.switchGoogleAccount({
          days: selectedSyncWindowDays,
          onProgress: function (progress) {
            updateSyncProgress(progress);
          },
        });

        hideSyncProgress();

        if (res && res.ok) {
          isGoogleAuthorized = true;
          connectedAccountEmail = res.email || connectedAccountEmail;
          var syncData = (res.syncResult && res.syncResult.data && res.syncResult.data.sync) || {};
          lastSyncTimestamp =
            (res.syncResult && res.syncResult.lastSyncedAt) || syncData.lastSyncedAt || Date.now();
          selectedCalendarIdSet = null;
          if (currentSettings) {
            currentSettings.hasConnectedCalendar = true;
            currentSettings.selectedCalendarIds = null;
          }
          loadedCelebrations = Array.isArray(syncData.events) ? syncData.events : [];
          setStatusPill('connected');
          renderAccountSection();
          renderCelebrationsPage();

          if (
            Array.isArray(syncData.discoveredCalendars) &&
            syncData.discoveredCalendars.length > 0
          ) {
            renderCalendarsList(syncData.discoveredCalendars, null);
          }

          showConnectionFeedback(
            'success',
            connectedAccountEmail
              ? '✓ Switched to ' + connectedAccountEmail
              : '✓ Switched Google account.'
          );
          renderSyncFeedbackBanner(
            'success',
            formatSyncSummaryText(syncData, selectedSyncWindowDays),
            false
          );
          return res;
        }

        var switchErrSummary = summarizeSyncError(res && res.error);
        capturePopupError('switchAccount', (res && res.error) || switchErrSummary);
        showConnectionFeedback('error', switchErrSummary);
        return res || { ok: false, error: switchErrSummary };
      } catch (err) {
        hideSyncProgress();
        capturePopupError('switchAccount', err);
        var caughtMsg = summarizeSyncError(err && err.message ? err.message : String(err));
        showConnectionFeedback('error', caughtMsg);
        return { ok: false, error: caughtMsg };
      } finally {
        if (switchBtn) switchBtn.disabled = false;
        if (disconnectBtn) disconnectBtn.disabled = false;
      }
    }

    async function handleDisconnectAccount() {
      var storage = getStorage();
      var switchBtn = document.getElementById('switchAccountBtn');
      var disconnectBtn = document.getElementById('disconnectAccountBtn');
      var clearCacheCheckbox = document.getElementById('clearCacheOnDisconnectCheckbox');
      var clearCache = Boolean(clearCacheCheckbox && clearCacheCheckbox.checked);

      if (!storage || typeof storage.disconnectGoogleAccount !== 'function') {
        showConnectionFeedback('error', 'Disconnect is unavailable.');
        return { ok: false, error: 'Disconnect is unavailable.' };
      }

      if (switchBtn) switchBtn.disabled = true;
      if (disconnectBtn) disconnectBtn.disabled = true;

      try {
        var res = await storage.disconnectGoogleAccount({ clearCache: clearCache });
        isGoogleAuthorized = false;
        connectedAccountEmail = null;
        selectedCalendarIdSet = null;
        if (currentSettings) {
          currentSettings.hasConnectedCalendar = false;
          currentSettings.selectedCalendarIds = null;
        }

        if (clearCache) {
          loadedCelebrations = [];
          lastSyncTimestamp = null;
        }

        setStatusPill('not_connected');
        renderAccountSection();
        renderCalendarsList([], null);
        renderCelebrationsPage();
        hideSyncFeedback();

        showConnectionFeedback(
          'info',
          clearCache
            ? 'Disconnected from Google Calendar and cleared cached celebrations.'
            : 'Disconnected from Google Calendar. Cached celebrations were kept locally.'
        );
        return res;
      } catch (err) {
        capturePopupError('disconnectAccount', err);
        var errMsg = (err && err.message) || String(err);
        showConnectionFeedback('error', 'Could not disconnect: ' + errMsg);
        return { ok: false, error: errMsg };
      } finally {
        if (switchBtn) switchBtn.disabled = false;
        if (disconnectBtn) disconnectBtn.disabled = false;
      }
    }

    function updateSyncProgress(progressOrPct, statusText) {
      var container = document.getElementById('syncProgressContainer');
      var bar = document.getElementById('syncProgressBar');
      var pctElem = document.getElementById('syncProgressPercent');
      var statusElem = document.getElementById('syncProgressStatus');

      if (container && container.classList.contains('hidden')) {
        container.classList.remove('hidden');
      }
      syncStatusStripVisibility();

      var isObj = progressOrPct && typeof progressOrPct === 'object';
      var indeterminate = isObj ? progressOrPct.indeterminate === true : false;
      var label = isObj ? progressOrPct.label || '' : statusText || '';
      var hasCounts =
        isObj &&
        typeof progressOrPct.current === 'number' &&
        typeof progressOrPct.total === 'number';
      var pct = isObj
        ? typeof progressOrPct.percent === 'number'
          ? progressOrPct.percent
          : hasCounts && progressOrPct.total > 0
            ? (progressOrPct.current / progressOrPct.total) * 100
            : 0
        : Number(progressOrPct) || 0;
      var clampedPct = Math.round(Math.min(100, Math.max(0, pct)));

      if (bar) {
        if (indeterminate) {
          bar.classList.add('indeterminate');
          bar.style.width = '40%';
          bar.removeAttribute('aria-valuenow');
        } else {
          bar.classList.remove('indeterminate');
          bar.style.width = clampedPct + '%';
          bar.setAttribute('aria-valuenow', String(clampedPct));
        }
      }

      if (pctElem) {
        if (indeterminate) {
          pctElem.textContent = '';
        } else if (hasCounts) {
          pctElem.textContent = progressOrPct.current + '/' + progressOrPct.total;
        } else {
          pctElem.textContent = clampedPct + '%';
        }
      }

      if (statusElem && label) {
        var statusIcon = splitLeadingIcon(label, ['🔍', '✨', '⏳', '📅']);
        if (statusIcon) {
          setIconText(statusElem, statusIcon.icon, statusIcon.text);
        } else {
          statusElem.textContent = label;
        }
      }
    }

    function hideSyncProgress() {
      var container = document.getElementById('syncProgressContainer');
      var bar = document.getElementById('syncProgressBar');
      if (bar) {
        bar.classList.remove('indeterminate');
      }
      if (container) {
        container.classList.add('hidden');
      }
      syncStatusStripVisibility();
    }

    function hideSyncFeedback() {
      if (typeof document === 'undefined') return;
      var syncFeedback = document.getElementById('syncFeedback');
      if (!syncFeedback) return;
      syncFeedback.innerHTML = '';
      syncFeedback.className = 'sync-feedback hidden';
      syncStatusStripVisibility();
    }

    function formatSyncSummaryText(syncData, fallbackDays) {
      var sync = syncData || {};
      var events = Array.isArray(sync.events) ? sync.events : [];
      var totalCount = events.length;
      var windowDays = normalizeWindowDays(sync.syncWindowDays || fallbackDays);
      var calendarsScanned =
        typeof sync.calendarsScanned === 'number' && sync.calendarsScanned >= 0
          ? sync.calendarsScanned
          : 1;
      var readOnlyCount =
        typeof sync.readOnlyCount === 'number'
          ? sync.readOnlyCount
          : events.filter(function (ev) {
              return ev && ev.isReadOnly;
            }).length;
      var enrichedCount =
        typeof sync.enrichedCount === 'number'
          ? sync.enrichedCount
          : typeof sync.patched === 'number' && sync.patched > 0
            ? sync.patched + (sync.alreadyEnrichedCount || 0)
            : events.filter(function (ev) {
                return ev && !ev.isReadOnly && ev.hasYearlyLinks;
              }).length;

      if (totalCount === 0) {
        return (
          '✓ Synced ' +
          calendarsScanned +
          ' calendar' +
          (calendarsScanned === 1 ? '' : 's') +
          ' (' +
          windowDays +
          ' days) · No upcoming celebrations found.'
        );
      }

      return (
        '✓ Synced ' +
        calendarsScanned +
        ' calendar' +
        (calendarsScanned === 1 ? '' : 's') +
        ' (' +
        windowDays +
        ' days) · ' +
        totalCount +
        ' celebration' +
        (totalCount === 1 ? '' : 's') +
        ' found (' +
        enrichedCount +
        ' enriched, ' +
        readOnlyCount +
        ' read-only)'
      );
    }

    async function handleSyncAllEvents(isInteractive, shouldOpenCalendar, extraOptions) {
      var storage = getStorage();
      var syncBtn = document.getElementById('syncAllEventsBtn');
      var connectBtn = document.getElementById('connectCalendarBtn');
      var extraOpts = extraOptions || {};

      var interactive = isInteractive !== false;
      var openCal = shouldOpenCalendar !== false;

      var activeSettings = currentSettings;
      if (!activeSettings && storage && typeof storage.getSettings === 'function') {
        try {
          activeSettings = await storage.getSettings();
          currentSettings = activeSettings;
        } catch (_) {}
      }
      var syncDays = normalizeWindowDays(
        (activeSettings && activeSettings.syncWindowDays) || selectedSyncWindowDays
      );
      var selectedIds =
        activeSettings && Array.isArray(activeSettings.selectedCalendarIds)
          ? activeSettings.selectedCalendarIds
          : Array.isArray(selectedCalendarIdSet)
            ? selectedCalendarIdSet
            : null;

      hideSyncFeedback();
      if (syncBtn) syncBtn.disabled = true;
      if (connectBtn) connectBtn.disabled = true;

      updateSyncProgress({
        stage: 'auth',
        label: 'Connecting to Google Calendar...',
        indeterminate: true,
      });

      isSyncInFlight = true;
      try {
        var syncOptions = {
          interactive: interactive,
          force: interactive,
          openCalendar: openCal,
          onProgress: function (progress) {
            updateSyncProgress(progress);
          },
        };
        if (extraOpts.selectAccount === true) {
          syncOptions.selectAccount = true;
        }
        if (Array.isArray(selectedIds)) {
          syncOptions.selectedCalendarIds = selectedIds;
        }
        var res = await storage.syncAllCelebrations(syncDays, syncOptions);

        if (res && res.ok) {
          var syncData = (res.data && res.data.sync) || {};
          var syncEvents = syncData.events || [];
          var isFromCache = Boolean(res.fromCache || syncData.fromCache);
          var syncSource = res.source || syncData.source || (isFromCache ? 'cache' : 'oauth');
          var syncError = res.error || syncData.error || '';

          if (isFromCache) {
            hideSyncProgress();
            loadedCelebrations = syncEvents;
            if (isAuthFailureError(syncError)) {
              isGoogleAuthorized = false;
              renderAccountSection();
            }
            renderCelebrationsPageIfChanged();
            setStatusPill('cached', 'Showing cached celebrations');
            var reasonSummary = summarizeSyncError(syncError);
            var warningText = 'Showing cached celebrations. Live sync failed: ' + reasonSummary;
            renderSyncFeedbackBanner('warning', warningText, true);
          } else {
            if (syncSource !== 'dom_tab') {
              isGoogleAuthorized = true;
              lastSyncTimestamp = res.lastSyncedAt || syncData.lastSyncedAt || Date.now();
              var nextEmail =
                res.accountEmail ||
                syncData.accountEmail ||
                (storage && typeof storage.getConnectedAccountEmail === 'function'
                  ? storage.getConnectedAccountEmail()
                  : null);
              if (nextEmail) {
                connectedAccountEmail = nextEmail;
              } else if (storage && typeof storage.fetchActiveAccountEmail === 'function') {
                try {
                  var emailRes = await storage.fetchActiveAccountEmail(false);
                  if (emailRes && emailRes.ok && emailRes.email) {
                    connectedAccountEmail = emailRes.email;
                  }
                } catch (_) {}
              }
              var alreadyConnected = Boolean(
                currentSettings && currentSettings.hasConnectedCalendar
              );
              var handledByBackground = Boolean(res.handledByBackground);
              if (
                !alreadyConnected &&
                !handledByBackground &&
                storage &&
                typeof storage.saveSettings === 'function'
              ) {
                try {
                  await storage.saveSettings({ hasConnectedCalendar: true });
                } catch (_) {}
              }
              if (!currentSettings || typeof currentSettings !== 'object') {
                currentSettings = { hasConnectedCalendar: true };
              } else {
                currentSettings.hasConnectedCalendar = true;
              }
              setStatusPill('connected');
              renderAccountSection();
            } else {
              setStatusPill(
                isGoogleAuthorized ? 'connected' : 'cached',
                isGoogleAuthorized
                  ? connectedAccountEmail
                    ? 'Connected as ' + connectedAccountEmail
                    : 'Google Calendar connected'
                  : 'Scanned from open Google Calendar tab'
              );
            }

            updateSyncProgress({
              stage: 'complete',
              label: '✨ Sync complete!',
              indeterminate: false,
              percent: 100,
            });
            loadedCelebrations = syncEvents;
            renderCelebrationsPageIfChanged();

            if (
              Array.isArray(syncData.discoveredCalendars) &&
              syncData.discoveredCalendars.length > 0
            ) {
              renderCalendarsList(syncData.discoveredCalendars, selectedIds);
            } else if (storage && typeof storage.getCachedCalendarsAsync === 'function') {
              var refreshedCals = await storage.getCachedCalendarsAsync();
              if (Array.isArray(refreshedCals) && refreshedCals.length > 0) {
                renderCalendarsList(refreshedCals, selectedIds);
              }
            }

            hideSyncProgress();
            renderSyncFeedbackBanner('success', formatSyncSummaryText(syncData, syncDays), false);
          }
        } else {
          hideSyncProgress();
          var rawErr = (res && res.error) || '';
          var authFailed = isAuthFailureError(rawErr);
          if (authFailed) {
            isGoogleAuthorized = false;
            renderAccountSection();
          }
          setStatusPill(
            authFailed ? 'sync_error' : loadedCelebrations.length > 0 ? 'cached' : 'sync_error'
          );
          var syncErrSummary = summarizeSyncError(rawErr);
          renderSyncFeedbackBanner('error', 'Live sync failed: ' + syncErrSummary, true, {
            isReconnect: authFailed,
            actionLabel: authFailed ? 'Reconnect' : 'Retry Sync',
          });
        }
      } catch (err) {
        hideSyncProgress();
        var caughtRaw = err && err.message ? err.message : String(err);
        var caughtAuthFailed = isAuthFailureError(caughtRaw);
        if (caughtAuthFailed) {
          isGoogleAuthorized = false;
          renderAccountSection();
        }
        setStatusPill(
          caughtAuthFailed ? 'sync_error' : loadedCelebrations.length > 0 ? 'cached' : 'sync_error'
        );
        var caughtSummary = summarizeSyncError(caughtRaw);
        renderSyncFeedbackBanner('error', 'Live sync failed: ' + caughtSummary, true, {
          isReconnect: caughtAuthFailed,
          actionLabel: caughtAuthFailed ? 'Reconnect' : 'Retry Sync',
        });
      } finally {
        isSyncInFlight = false;
        if (syncBtn) syncBtn.disabled = false;
        if (connectBtn) connectBtn.disabled = false;
      }
    }

    var headerResizeObserver = null;
    var STICKY_HEADER_BUFFER_PX = 10;

    function updateStickyHeaderOffset(headerEl) {
      if (typeof document === 'undefined' || !document.documentElement) return null;
      var header =
        headerEl || (document.querySelector ? document.querySelector('.popup-header') : null);
      if (!header || typeof header.getBoundingClientRect !== 'function') return null;
      var rect = header.getBoundingClientRect();
      var height = rect && typeof rect.height === 'number' ? rect.height : 0;
      if (!height || height <= 0) return null;
      var offsetPx = Math.ceil(height + STICKY_HEADER_BUFFER_PX) + 'px';
      var headerHeightPx = Math.ceil(height) + 'px';
      if (
        document.documentElement.style &&
        typeof document.documentElement.style.setProperty === 'function'
      ) {
        document.documentElement.style.setProperty('--sticky-header-offset', offsetPx);
        document.documentElement.style.setProperty('--popup-header-height', headerHeightPx);
      }
      return offsetPx;
    }

    function setupStickyHeaderOffsetObserver() {
      if (typeof document === 'undefined' || !document.querySelector) return null;
      var header = document.querySelector('.popup-header');
      if (!header) return null;

      updateStickyHeaderOffset(header);

      if (headerResizeObserver && typeof headerResizeObserver.disconnect === 'function') {
        headerResizeObserver.disconnect();
        headerResizeObserver = null;
      }

      var ResizeObserverCtor =
        (typeof ResizeObserver === 'function' && ResizeObserver) ||
        (root && typeof root.ResizeObserver === 'function' && root.ResizeObserver) ||
        null;

      if (ResizeObserverCtor) {
        headerResizeObserver = new ResizeObserverCtor(function () {
          updateStickyHeaderOffset(header);
        });
        try {
          headerResizeObserver.observe(header, { box: 'border-box' });
        } catch (_err) {
          headerResizeObserver.observe(header);
        }
      }

      return headerResizeObserver;
    }

    async function init() {
      lastRenderedSignature = null;
      lastRenderedListEl = null;
      setupStickyHeaderOffsetObserver();
      var viewModePromise = detectPopupViewMode();
      var storage = getStorage();

      // Ensure build-time and chrome.storage.local partner credentials hydrate before first catalog query
      var partnerConfigReady = waitForPartnerConfigReady();
      if (partnerConfigReady) {
        await partnerConfigReady;
      }

      // 1. Instant 0ms synchronous render from cache (or empty state when unsynced)
      var fastCached = storage.getCachedCelebrations();
      if (Array.isArray(fastCached) && fastCached.length > 0) {
        setStatusPill('checking');
        loadedCelebrations = fastCached;
        renderCelebrationsPage();
      } else {
        setStatusPill('idle');
        loadedCelebrations = [];
        renderCelebrationsPage();
      }

      // 2. Run independent startup lookups in parallel
      var settingsPromise = storage.getSettings();
      var cachedCalendarsPromise = (function () {
        if (!storage || typeof storage.getCachedCalendarsAsync !== 'function') {
          return Promise.resolve([]);
        }
        try {
          return Promise.resolve(storage.getCachedCalendarsAsync()).catch(function () {
            return [];
          });
        } catch (_) {
          return Promise.resolve([]);
        }
      })();
      var authCheckPromise = (function () {
        if (!storage || typeof storage.getGoogleAuthToken !== 'function') {
          return Promise.resolve(null);
        }
        try {
          return Promise.resolve(storage.getGoogleAuthToken(false)).catch(function () {
            return null;
          });
        } catch (_) {
          return Promise.resolve(null);
        }
      })();
      var dismissedEventsPromise = loadDismissedEvents();
      var snoozedEventsPromise = loadSnoozedEvents();
      var giftHistoryPromise = refreshGiftHistory();
      var recipientProfilesPromise = refreshRecipientProfiles();
      var lastSyncAtPromise = (function () {
        if (!storage || typeof storage.getLastSyncAtAsync !== 'function') {
          return Promise.resolve(null);
        }
        try {
          return Promise.resolve(storage.getLastSyncAtAsync()).catch(function () {
            return null;
          });
        } catch (_) {
          return Promise.resolve(null);
        }
      })();

      // Bind interactive drawer and filter controls immediately so clicks work during async startup
      setupDrawerEvents();

      var localStartupResults = await Promise.all([settingsPromise, cachedCalendarsPromise]);
      var settings = localStartupResults[0];
      var cachedCalendars = Array.isArray(localStartupResults[1]) ? localStartupResults[1] : [];
      currentSettings = settings;

      var coreForDisclosure = getCoreEngine();
      if (settings && settings.recipientRegion) {
        activeRegion = normalizePopupRegion(settings.recipientRegion, coreForDisclosure);
      } else {
        activeRegion = null;
      }
      renderSentGiftsHistory(loadedGiftHistory);
      var disclosureEl = document.querySelector('.disclosure-text');
      if (
        disclosureEl &&
        coreForDisclosure &&
        typeof coreForDisclosure.buildAffiliateDisclosure === 'function'
      ) {
        disclosureEl.textContent = coreForDisclosure.buildAffiliateDisclosure({ variant: 'popup' });
      }

      var browseAllFlowersBtn = document.getElementById('browseAllFlowersBtn');
      if (browseAllFlowersBtn) {
        var core = getCoreEngine();
        var headerBrowseUrl = normalizeHttpsUrl(
          core.getFloristOneBrowseUrl({
            surface: 'ext_popup',
            occasion: 'general',
            slot: 'browse',
            affiliateId: getConfiguredAffiliateId(core),
          })
        );
        browseAllFlowersBtn.dataset.browseUrl = headerBrowseUrl;
        browseAllFlowersBtn.href = headerBrowseUrl;
        browseAllFlowersBtn.setAttribute('href', headerBrowseUrl);
        if (!browseAllFlowersBtn.dataset.telemetryBound) {
          browseAllFlowersBtn.dataset.telemetryBound = 'true';
          browseAllFlowersBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            var telemetry = getTelemetry();
            if (telemetry && typeof telemetry.logOutboundClick === 'function') {
              try {
                telemetry.logOutboundClick({
                  surface: 'ext_popup',
                  occasion: 'general',
                  slot: 'browse',
                  actionType: 'browse',
                  sku: null,
                });
              } catch (_) {}
            }
          });
        }
      }
      updateRegionToggleButtons();
      if (settings && settings.recipientRegion && loadedCelebrations.length > 0) {
        renderCelebrationsPage();
      }

      // Populate reminder preferences, badge toggle, & auto-enrich toggle
      var reminders = Array.isArray(settings.reminders) ? settings.reminders : [7, 3];
      var isMuted = settings.remindersMuted === true || reminders.length === 0;
      var enableRemindersToggle = document.getElementById('enableRemindersToggle');
      var r14 = document.getElementById('remind14d');
      var r7 = document.getElementById('remind7d');
      var r3 = document.getElementById('remind3d');
      var r1 = document.getElementById('remind1d');
      var r0 = document.getElementById('remind0d');
      var alertHourSelect = document.getElementById('alertHourSelect');
      var showBadgeToggle = document.getElementById('showBadgeToggle');
      var autoEnrichToggle = document.getElementById('autoEnrichToggle');

      if (enableRemindersToggle) enableRemindersToggle.checked = !isMuted;
      if (r14) r14.checked = !isMuted && reminders.indexOf(14) !== -1;
      if (r7) r7.checked = !isMuted && reminders.indexOf(7) !== -1;
      if (r3) r3.checked = !isMuted && reminders.indexOf(3) !== -1;
      if (r1) r1.checked = !isMuted && reminders.indexOf(1) !== -1;
      if (r0) r0.checked = !isMuted && reminders.indexOf(0) !== -1;
      if (alertHourSelect) {
        var configuredHour =
          typeof settings.alertHour === 'number' &&
          isFinite(settings.alertHour) &&
          settings.alertHour >= 0 &&
          settings.alertHour <= 23
            ? Math.round(settings.alertHour)
            : 11;
        alertHourSelect.value = String(configuredHour);
      }
      selectedReminderChannel =
        settings.reminderChannel === 'email' || settings.reminderChannel === 'both'
          ? settings.reminderChannel
          : 'popup';
      if (showBadgeToggle) showBadgeToggle.checked = settings.showBadge !== false;
      if (autoEnrichToggle) {
        autoEnrichToggle.checked =
          settings.autoEnrichOnSync === true || settings.autoEnrichBackground === true;
      }

      // Hydrate Desktop Alerts, Digest Schedule, and Quiet Hours controls
      var desktopToggleEl = document.getElementById('desktopNotificationsToggle');
      var digestHourSelectEl = document.getElementById('digestHourSelect');
      var quietHoursToggleEl = document.getElementById('quietHoursToggle');
      var quietStartSelectEl = document.getElementById('quietHoursStartSelect');
      var quietEndSelectEl = document.getElementById('quietHoursEndSelect');

      var desktopEnabledSetting = settings.desktopNotificationsEnabled === true;
      if (desktopEnabledSetting) {
        var hasPerm = await checkNotificationsPermission();
        if (!hasPerm) {
          desktopEnabledSetting = false;
        }
      }
      if (desktopToggleEl) desktopToggleEl.checked = desktopEnabledSetting;
      selectedDigestCadence =
        settings.digestCadence === 'daily' || settings.digestCadence === 'weekly'
          ? settings.digestCadence
          : 'off';
      if (digestHourSelectEl) {
        var cfgDigestHour =
          typeof settings.digestHour === 'number' &&
          isFinite(settings.digestHour) &&
          settings.digestHour >= 0 &&
          settings.digestHour <= 23
            ? Math.round(settings.digestHour)
            : 9;
        digestHourSelectEl.value = String(cfgDigestHour);
      }
      if (quietHoursToggleEl) quietHoursToggleEl.checked = settings.quietHoursEnabled === true;
      if (quietStartSelectEl) {
        var cfgQuietStart =
          typeof settings.quietHoursStart === 'number' &&
          isFinite(settings.quietHoursStart) &&
          settings.quietHoursStart >= 0 &&
          settings.quietHoursStart <= 23
            ? Math.round(settings.quietHoursStart)
            : 22;
        quietStartSelectEl.value = String(cfgQuietStart);
      }
      if (quietEndSelectEl) {
        var cfgQuietEnd =
          typeof settings.quietHoursEnd === 'number' &&
          isFinite(settings.quietHoursEnd) &&
          settings.quietHoursEnd >= 0 &&
          settings.quietHoursEnd <= 23
            ? Math.round(settings.quietHoursEnd)
            : 8;
        quietEndSelectEl.value = String(cfgQuietEnd);
      }

      selectedSyncWindowDays = normalizeWindowDays(settings.syncWindowDays);
      selectedCalendarIdSet = Array.isArray(settings.selectedCalendarIds)
        ? settings.selectedCalendarIds
        : null;
      updateSyncWindowButtons();
      updateReminderChannelButtons();
      updateDigestCadenceButtons();
      updateReminderControlsMutedState();
      validateReminderOverrideLimit();
      updateRemindersSummaryText();
      updateRegionToggleButtons();
      updateUndoAllButtonCount();

      renderCalendarsList(cachedCalendars, selectedCalendarIdSet);

      var asyncStartupResults = await Promise.all([
        authCheckPromise,
        dismissedEventsPromise,
        giftHistoryPromise,
        lastSyncAtPromise,
        recipientProfilesPromise,
        snoozedEventsPromise,
        viewModePromise,
      ]);
      var authCheck = asyncStartupResults[0];
      if (storage && typeof storage.getLastSyncAtAsync === 'function') {
        lastSyncTimestamp = asyncStartupResults[3];
      }

      // Determine real Google OAuth status via non-interactive token check
      var tokenAvailable = Boolean(authCheck && authCheck.ok && authCheck.token);
      var activeToken = tokenAvailable ? authCheck.token : null;
      isGoogleAuthorized = tokenAvailable;

      if (tokenAvailable) {
        if (storage && typeof storage.getConnectedAccountEmailAsync === 'function') {
          try {
            connectedAccountEmail = await storage.getConnectedAccountEmailAsync();
          } catch (_) {}
        }
        if (
          !connectedAccountEmail &&
          storage &&
          typeof storage.fetchActiveAccountEmail === 'function'
        ) {
          try {
            var fetchedEmailRes = await storage.fetchActiveAccountEmail(false, {
              token: activeToken,
            });
            if (fetchedEmailRes && fetchedEmailRes.ok && fetchedEmailRes.email) {
              connectedAccountEmail = fetchedEmailRes.email;
            }
          } catch (_) {}
        }
      } else {
        connectedAccountEmail = null;
      }

      renderAccountSection();
      await refreshCelebrations();
      await rehydrateBulkImportState();
      if (tokenAvailable && (!loadedCelebrations || loadedCelebrations.length === 0)) {
        setStatusPill('connected');
      }
      if (activeFullTabView) {
        applyInitialViewRoute(activeFullTabView);
      }

      // If authorized and empty, auto-sync silently without requiring another click
      var hasConnected = !!(settings && settings.hasConnectedCalendar);
      if (
        tokenAvailable &&
        hasConnected &&
        (!loadedCelebrations || loadedCelebrations.length === 0)
      ) {
        handleSyncAllEvents(false, false);
      }
    }

    // ==========================================
    // Quick Add Celebration & Local CSV/ICS Import
    // ==========================================
    var activeCreatorTab = 'quick-add';
    var selectedQuickAddOccasion = 'birthday';
    var isQuickAddPanelOpen = false;
    var parsedImportState = null;
    var BULK_IMPORT_JOB_KEY = 'yearly_bulk_import_job';
    var activeBulkImportJobId = null;
    var lastHandledCompletedBulkImportJobId = null;

    function sendBulkImportMessage(payload) {
      if (
        typeof chrome === 'undefined' ||
        !chrome.runtime ||
        typeof chrome.runtime.sendMessage !== 'function'
      ) {
        return Promise.resolve(null);
      }
      return new Promise(function (resolve) {
        try {
          chrome.runtime.sendMessage(payload, function (response) {
            if (chrome.runtime && chrome.runtime.lastError) {
              resolve(null);
              return;
            }
            if (response && typeof response === 'object') {
              resolve(response);
            } else {
              resolve(null);
            }
          });
        } catch (_) {
          resolve(null);
        }
      });
    }

    function getPopupChromeStorage() {
      if (typeof AutoGifterChromeStorage !== 'undefined') return AutoGifterChromeStorage;
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterChromeStorage) {
        return globalThis.AutoGifterChromeStorage;
      }
      return null;
    }

    function readPersistedBulkImportJobDirect() {
      var chromeStorage = getPopupChromeStorage();
      if (chromeStorage && chromeStorage.isAvailable('local', 'get')) {
        return chromeStorage.get('local', [BULK_IMPORT_JOB_KEY]).then(function (res) {
          if (!res || !res.ok || !res.data) return null;
          var job = res.data[BULK_IMPORT_JOB_KEY];
          return job && typeof job === 'object' ? job : null;
        });
      }
      if (
        typeof chrome !== 'undefined' &&
        chrome.storage &&
        chrome.storage.local &&
        typeof chrome.storage.local.get === 'function'
      ) {
        return new Promise(function (resolve) {
          try {
            chrome.storage.local.get([BULK_IMPORT_JOB_KEY], function (data) {
              if (chrome.runtime && chrome.runtime.lastError) {
                resolve(null);
                return;
              }
              var job = data && data[BULK_IMPORT_JOB_KEY];
              resolve(job && typeof job === 'object' ? job : null);
            });
          } catch (_) {
            resolve(null);
          }
        });
      }
      return Promise.resolve(null);
    }

    function clearPersistedBulkImportJob() {
      return sendBulkImportMessage({ action: 'clear_bulk_import_job' }).then(function (res) {
        if (res && typeof res === 'object') {
          return res;
        }
        var chromeStorage = getPopupChromeStorage();
        if (chromeStorage && chromeStorage.isAvailable('local', 'remove')) {
          return chromeStorage.remove('local', [BULK_IMPORT_JOB_KEY]);
        }
        if (
          typeof chrome !== 'undefined' &&
          chrome.storage &&
          chrome.storage.local &&
          typeof chrome.storage.local.remove === 'function'
        ) {
          return new Promise(function (resolve) {
            try {
              chrome.storage.local.remove([BULK_IMPORT_JOB_KEY], function () {
                resolve({ ok: true });
              });
            } catch (_) {
              resolve({ ok: false });
            }
          });
        }
        return { ok: false };
      });
    }

    function getImportParser() {
      if (typeof window !== 'undefined' && window.YearlyImportParser) {
        return window.YearlyImportParser;
      }
      if (typeof globalThis !== 'undefined' && globalThis.YearlyImportParser) {
        return globalThis.YearlyImportParser;
      }
      if (typeof require === 'function') {
        try {
          return require('./importParser');
        } catch (_) {}
      }
      return null;
    }

    function clearQuickAddFieldErrors(controls) {
      var list =
        Array.isArray(controls) && controls.length > 0
          ? controls
          : [
              document.getElementById('quickAddNameInput'),
              document.getElementById('quickAddMonthSelect'),
              document.getElementById('quickAddDaySelect'),
              document.getElementById('quickAddYearInput'),
            ];
      for (var i = 0; i < list.length; i++) {
        var ctrl = list[i];
        if (!ctrl || typeof ctrl.removeAttribute !== 'function') continue;
        ctrl.removeAttribute('aria-invalid');
        if (
          typeof ctrl.getAttribute !== 'function' ||
          ctrl.getAttribute('aria-describedby') === 'quickAddFeedback'
        ) {
          ctrl.removeAttribute('aria-describedby');
        }
      }
    }

    function setQuickAddFieldErrors(controls) {
      clearQuickAddFieldErrors();
      if (!Array.isArray(controls)) return;
      for (var i = 0; i < controls.length; i++) {
        var ctrl = controls[i];
        if (!ctrl || typeof ctrl.setAttribute !== 'function') continue;
        ctrl.setAttribute('aria-invalid', 'true');
        ctrl.setAttribute('aria-describedby', 'quickAddFeedback');
      }
    }

    function setCreatorFeedback(elId, message, variant, invalidControls) {
      var el = document.getElementById(elId);
      if (elId === 'quickAddFeedback') {
        if (message && (variant || 'error') === 'error' && Array.isArray(invalidControls)) {
          setQuickAddFieldErrors(invalidControls);
        } else {
          clearQuickAddFieldErrors();
        }
      }
      if (!el) return;
      if (!message) {
        el.textContent = '';
        el.className = 'creator-feedback hidden';
        return;
      }
      el.textContent = message;
      el.className = 'creator-feedback ' + (variant || 'error');
    }

    function setActiveCreatorTab(tabName) {
      activeCreatorTab = tabName === 'import' ? 'import' : 'quick-add';
      var creatorTabs =
        typeof document !== 'undefined' ? document.querySelector('.creator-tabs') : null;
      var quickBtn = document.getElementById('creatorTabQuickAdd');
      var importBtn = document.getElementById('creatorTabImport');
      var quickPanel = document.getElementById('quickAddTabPanel');
      var importPanel = document.getElementById('importTabPanel');

      if (
        creatorTabs &&
        creatorTabs._ariaCompositeController &&
        typeof creatorTabs._ariaCompositeController.sync === 'function'
      ) {
        creatorTabs._ariaCompositeController.sync(
          activeCreatorTab === 'import' ? importBtn : quickBtn
        );
      } else {
        if (quickBtn) {
          if (activeCreatorTab === 'quick-add') {
            quickBtn.classList.add('active');
            quickBtn.setAttribute('aria-selected', 'true');
            quickBtn.setAttribute('tabindex', '0');
          } else {
            quickBtn.classList.remove('active');
            quickBtn.setAttribute('aria-selected', 'false');
            quickBtn.setAttribute('tabindex', '-1');
          }
        }
        if (importBtn) {
          if (activeCreatorTab === 'import') {
            importBtn.classList.add('active');
            importBtn.setAttribute('aria-selected', 'true');
            importBtn.setAttribute('tabindex', '0');
          } else {
            importBtn.classList.remove('active');
            importBtn.setAttribute('aria-selected', 'false');
            importBtn.setAttribute('tabindex', '-1');
          }
        }
      }
      if (quickPanel) {
        if (activeCreatorTab === 'quick-add') {
          quickPanel.classList.remove('hidden');
        } else {
          quickPanel.classList.add('hidden');
        }
      }
      if (importPanel) {
        if (activeCreatorTab === 'import') {
          importPanel.classList.remove('hidden');
        } else {
          importPanel.classList.add('hidden');
        }
      }
    }

    function setSelectedQuickAddOccasion(occasion) {
      var normalized = occasion === 'anniversary' || occasion === 'other' ? occasion : 'birthday';
      selectedQuickAddOccasion = normalized;
      var group = document.getElementById('quickAddOccasionGroup');
      if (!group || typeof group.querySelectorAll !== 'function') return;
      var pills = group.querySelectorAll('.occasion-pill-btn');
      var matchedPill = null;
      for (var i = 0; i < pills.length; i++) {
        if (pills[i].dataset && pills[i].dataset.occasion === normalized) {
          matchedPill = pills[i];
          break;
        }
      }
      if (
        group._ariaCompositeController &&
        typeof group._ariaCompositeController.sync === 'function'
      ) {
        group._ariaCompositeController.sync(matchedPill || pills[0]);
        return;
      }
      for (var j = 0; j < pills.length; j++) {
        var pill = pills[j];
        var isMatch = pill === matchedPill;
        var isTabbable = matchedPill ? isMatch : j === 0;
        if (isMatch) {
          pill.classList.add('active');
          pill.setAttribute('aria-checked', 'true');
        } else {
          pill.classList.remove('active');
          pill.setAttribute('aria-checked', 'false');
        }
        pill.setAttribute('tabindex', isTabbable ? '0' : '-1');
        pill.tabIndex = isTabbable ? 0 : -1;
      }
      updateQuickAddYearPreview();
    }

    function formatQuickAddOrdinal(num) {
      var core = null;
      try {
        core = getCoreEngine();
      } catch (_) {}
      if (core && typeof core.formatOrdinal === 'function') {
        return core.formatOrdinal(num);
      }
      var n = parseInt(num, 10);
      if (!isFinite(n) || n < 1) return '';
      var m = n % 100;
      if (m >= 11 && m <= 13) return n + 'th';
      var d = n % 10;
      return n + (d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th');
    }

    function validateQuickAddOriginYearInput(rawYear, month, day) {
      var trimmed = String(rawYear === undefined || rawYear === null ? '' : rawYear).trim();
      if (!trimmed) {
        return { ok: true, originYear: null, eventYear: null };
      }
      var storage = null;
      try {
        storage = getStorage();
      } catch (_) {}
      var eventYear = new Date().getFullYear();
      if (storage && typeof storage.resolveNextCelebrationDate === 'function') {
        var resolved = storage.resolveNextCelebrationDate(month, day);
        if (resolved && resolved.ok && typeof resolved.year === 'number') {
          eventYear = resolved.year;
        }
      }
      if (storage && typeof storage.validateOriginYear === 'function') {
        var res = storage.validateOriginYear(trimmed, eventYear);
        return {
          ok: res.ok,
          originYear: res.ok ? res.originYear : null,
          eventYear: eventYear,
          error: res.error,
        };
      }
      if (!/^\d{4}$/.test(trimmed)) {
        return {
          ok: false,
          originYear: null,
          eventYear: eventYear,
          error: 'Please enter a valid 4-digit year (e.g., 1990).',
        };
      }
      var parsed = parseInt(trimmed, 10);
      var maxYear = eventYear - 1;
      if (parsed < 1900 || parsed > maxYear) {
        return {
          ok: false,
          originYear: null,
          eventYear: eventYear,
          error: 'Please enter a year between 1900 and ' + maxYear + '.',
        };
      }
      return { ok: true, originYear: parsed, eventYear: eventYear };
    }

    function updateQuickAddYearPreview() {
      var yearInput = document.getElementById('quickAddYearInput');
      var previewEl = document.getElementById('quickAddYearPreview');
      var previewTextEl = document.getElementById('quickAddYearPreviewText');
      var previewIconEl = document.getElementById('quickAddYearPreviewIcon');
      if (!yearInput || !previewEl || !previewTextEl) return;

      var rawYear = String(yearInput.value || '').trim();
      if (!rawYear) {
        previewEl.classList.add('hidden');
        previewTextEl.textContent = '';
        return;
      }

      var monthSelect = document.getElementById('quickAddMonthSelect');
      var daySelect = document.getElementById('quickAddDaySelect');
      var month = monthSelect ? Number(monthSelect.value) : 1;
      var day = daySelect ? Number(daySelect.value) : 1;
      var check = validateQuickAddOriginYearInput(rawYear, month, day);
      if (!check.ok || !check.originYear) {
        previewEl.classList.add('hidden');
        previewTextEl.textContent = '';
        return;
      }

      var originYear = check.originYear;
      var eventYear = check.eventYear || new Date().getFullYear();
      var age = eventYear - originYear;
      var noteText =
        selectedQuickAddOccasion === 'birthday' ? 'Born: ' + originYear : 'Since: ' + originYear;

      if (previewIconEl) {
        previewIconEl.textContent =
          selectedQuickAddOccasion === 'anniversary'
            ? '💐'
            : selectedQuickAddOccasion === 'other'
              ? '🎉'
              : '🎂';
      }

      if (
        (selectedQuickAddOccasion === 'birthday' || selectedQuickAddOccasion === 'anniversary') &&
        age >= 1 &&
        age <= 120
      ) {
        var ordinal = formatQuickAddOrdinal(age);
        var occLabel = selectedQuickAddOccasion === 'anniversary' ? 'Anniversary' : 'Birthday';
        previewTextEl.textContent =
          ordinal + ' ' + occLabel + ' badge enabled · Saved in calendar notes (' + noteText + ')';
      } else {
        previewTextEl.textContent = 'Saved in calendar notes (' + noteText + ')';
      }

      previewEl.classList.remove('hidden');
    }

    function syncQuickAddDayOptions() {
      var monthSelect = document.getElementById('quickAddMonthSelect');
      var daySelect = document.getElementById('quickAddDaySelect');
      if (!monthSelect || !daySelect) return;
      var month = Number(monthSelect.value || 1);
      var maxDaysByMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      var maxDay = maxDaysByMonth[month - 1] || 31;
      var currentDay = Number(daySelect.value || 1);
      if (daySelect.options && daySelect.options.length > 0) {
        for (var i = 0; i < daySelect.options.length; i++) {
          var opt = daySelect.options[i];
          var val = Number(opt.value);
          opt.disabled = val > maxDay;
        }
      }
      if (currentDay > maxDay) {
        daySelect.value = String(maxDay);
      }
    }

    function setQuickAddPanelOpen(open) {
      isQuickAddPanelOpen = Boolean(open);
      var slot = document.getElementById('quickAddActiveSlot');
      var creatorCard = document.getElementById('celebrationCreatorCard');
      var toggleBtn = document.getElementById('toggleQuickAddBtn');
      var emptyState = document.getElementById('emptyState');

      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', isQuickAddPanelOpen ? 'true' : 'false');
        if (isQuickAddPanelOpen) {
          toggleBtn.classList.add('active');
        } else {
          toggleBtn.classList.remove('active');
        }
      }

      if (!slot || !creatorCard) return;

      if (isQuickAddPanelOpen) {
        if (creatorCard.parentNode !== slot) {
          slot.appendChild(creatorCard);
        }
        creatorCard.classList.remove('hidden');
        slot.classList.remove('hidden');
      } else {
        slot.classList.add('hidden');
        if (emptyState && creatorCard.parentNode !== emptyState) {
          var tipNode =
            typeof emptyState.querySelector === 'function'
              ? emptyState.querySelector('.contacts-sync-tip')
              : null;
          if (tipNode && typeof emptyState.insertBefore === 'function') {
            emptyState.insertBefore(creatorCard, tipNode);
          } else {
            emptyState.appendChild(creatorCard);
          }
        }
      }
    }

    function mergeCreatedCelebrationsIntoState(newItems) {
      if (!Array.isArray(newItems) || newItems.length === 0) return;
      var byId = {};
      var merged = [];
      var existing = Array.isArray(loadedCelebrations) ? loadedCelebrations : [];
      for (var i = 0; i < existing.length; i++) {
        if (existing[i] && existing[i].id) {
          byId[existing[i].id] = existing[i];
        }
      }
      for (var j = 0; j < newItems.length; j++) {
        if (newItems[j] && newItems[j].id) {
          byId[newItems[j].id] = newItems[j];
        }
      }
      var keys = Object.keys(byId);
      for (var k = 0; k < keys.length; k++) {
        merged.push(byId[keys[k]]);
      }
      merged.sort(function (a, b) {
        return (a.daysUntil || 0) - (b.daysUntil || 0);
      });
      loadedCelebrations = merged;
    }

    async function handleQuickAddSubmit(e) {
      if (e && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      var nameInput = document.getElementById('quickAddNameInput');
      var monthSelect = document.getElementById('quickAddMonthSelect');
      var daySelect = document.getElementById('quickAddDaySelect');
      var yearInput = document.getElementById('quickAddYearInput');
      var repeatCheckbox = document.getElementById('quickAddRepeatCheckbox');
      var saveBtn = document.getElementById('quickAddSaveBtn');

      var recipientName = nameInput ? String(nameInput.value || '').trim() : '';
      var month = monthSelect ? Number(monthSelect.value) : 1;
      var day = daySelect ? Number(daySelect.value) : 1;
      var rawYear = yearInput ? String(yearInput.value || '').trim() : '';
      var repeatYearly = repeatCheckbox ? repeatCheckbox.checked !== false : true;

      if (!recipientName) {
        setCreatorFeedback('quickAddFeedback', 'Please enter a recipient name.', 'error', [
          nameInput,
        ]);
        if (nameInput && typeof nameInput.focus === 'function') nameInput.focus();
        return { ok: false, error: 'Recipient name is required.' };
      }

      var storage = getStorage();
      if (!storage || typeof storage.createCelebrationEvent !== 'function') {
        setCreatorFeedback('quickAddFeedback', 'Calendar storage unavailable.', 'error');
        return { ok: false, error: 'Calendar storage unavailable.' };
      }

      if (typeof storage.validateCelebrationDate === 'function') {
        var dateCheck = storage.validateCelebrationDate(month, day);
        if (!dateCheck.ok) {
          setCreatorFeedback('quickAddFeedback', dateCheck.error, 'error', [
            monthSelect,
            daySelect,
          ]);
          if (daySelect && typeof daySelect.focus === 'function') daySelect.focus();
          return { ok: false, error: dateCheck.error };
        }
      }

      var yearCheck = validateQuickAddOriginYearInput(rawYear, month, day);
      if (!yearCheck.ok) {
        setCreatorFeedback('quickAddFeedback', yearCheck.error, 'error', [yearInput]);
        if (yearInput && typeof yearInput.focus === 'function') yearInput.focus();
        return { ok: false, error: yearCheck.error };
      }

      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
      }
      setCreatorFeedback('quickAddFeedback', '', 'success');

      try {
        return await runPopupWorkflow(
          'quickAddCelebration',
          async function () {
            var eventInput = {
              recipientName: recipientName,
              occasion: selectedQuickAddOccasion,
              month: month,
              day: day,
              repeatYearly: repeatYearly,
              includeGiftLinks: true,
            };
            if (yearCheck.originYear !== null) {
              eventInput.originYear = yearCheck.originYear;
            }
            var res = await storage.createCelebrationEvent(eventInput, { interactive: true });

            if (!res || !res.ok) {
              var errMsg = (res && res.error) || 'Could not save celebration to Google Calendar.';
              setCreatorFeedback('quickAddFeedback', errMsg, 'error');
              return { ok: false, error: errMsg };
            }

            isGoogleAuthorized = true;
            if (res.celebration) {
              mergeCreatedCelebrationsIntoState([res.celebration]);
            }
            if (nameInput) nameInput.value = '';
            if (yearInput) yearInput.value = '';
            updateQuickAddYearPreview();
            setQuickAddPanelOpen(false);
            renderCelebrationsPage();
            renderSyncFeedbackBanner(
              'success',
              'Added "' +
                ((res.celebration && res.celebration.rawTitle) || recipientName) +
                '" to your primary calendar.',
              false
            );
            return res;
          },
          {
            meta: {
              occasion: selectedQuickAddOccasion,
              repeatYearly: repeatYearly,
            },
            onError: function (_err, caughtMsg) {
              var errMsg = caughtMsg || 'Could not save celebration to Google Calendar.';
              setCreatorFeedback('quickAddFeedback', errMsg, 'error');
              return { ok: false, error: errMsg };
            },
          }
        );
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save Celebration';
        }
      }
    }

    function updateImportConfirmButtonLabel() {
      var confirmBtn = document.getElementById('importConfirmBtn');
      var clearBtn = document.getElementById('importClearBtn');
      var isRunning = Boolean(parsedImportState && parsedImportState.isRunning);
      var isRetry = Boolean(parsedImportState && parsedImportState.isRetry);
      var isInterrupted = Boolean(parsedImportState && parsedImportState.isInterrupted);
      if (clearBtn) {
        clearBtn.textContent = isRetry || isInterrupted ? 'Dismiss' : 'Clear';
        clearBtn.disabled = isRunning;
      }
      if (!confirmBtn) return;
      if (isRunning) {
        confirmBtn.textContent = 'Importing...';
        confirmBtn.disabled = true;
        return;
      }
      var selectedCount = 0;
      if (parsedImportState && Array.isArray(parsedImportState.rows)) {
        for (var i = 0; i < parsedImportState.rows.length; i++) {
          if (parsedImportState.rows[i].valid && parsedImportState.rows[i].selected) {
            selectedCount += 1;
          }
        }
      }
      var prefix = isInterrupted
        ? 'Resume Import ('
        : isRetry
          ? 'Retry Failed ('
          : 'Import Selected (';
      confirmBtn.textContent = prefix + selectedCount + ')';
      confirmBtn.disabled = selectedCount === 0;
    }

    function renderImportPreview(parsed) {
      parsedImportState = parsed;
      var previewPanel = document.getElementById('importPreviewPanel');
      var summaryEl = document.getElementById('importPreviewSummary');
      var listEl = document.getElementById('importPreviewList');
      var progressEl = document.getElementById('importProgressText');
      var clearBtn = document.getElementById('importClearBtn');
      var isRunning = Boolean(parsed && parsed.isRunning);
      var isRetry = Boolean(parsed && parsed.isRetry);
      var isInterrupted = Boolean(parsed && parsed.isInterrupted);

      if (!previewPanel || !listEl) return;
      if (progressEl) {
        if (isRunning) {
          var completedRows =
            typeof parsed.completedCount === 'number'
              ? parsed.completedCount
              : (parsed.importedCount || 0) + (parsed.failedCount || 0);
          var totalRows =
            typeof parsed.totalRows === 'number' ? parsed.totalRows : parsed.rows.length;
          progressEl.textContent =
            'Importing ' +
            completedRows +
            ' of ' +
            totalRows +
            '... (' +
            (parsed.importedCount || 0) +
            ' imported)';
          progressEl.classList.remove('hidden');
        } else {
          progressEl.textContent = '';
          progressEl.classList.add('hidden');
        }
      }

      if (!parsed || !Array.isArray(parsed.rows) || parsed.rows.length === 0) {
        previewPanel.classList.add('hidden');
        listEl.innerHTML = '';
        if (clearBtn) clearBtn.textContent = 'Clear';
        var skippedOnlyCount =
          parsed && typeof parsed.skippedNoDateCount === 'number' && parsed.skippedNoDateCount > 0
            ? parsed.skippedNoDateCount
            : 0;
        setCreatorFeedback(
          'importFeedback',
          skippedOnlyCount > 0
            ? 'Found ' +
                skippedOnlyCount +
                ' contact' +
                (skippedOnlyCount === 1 ? '' : 's') +
                ', but none had a birthday or anniversary date.'
            : 'No celebration rows found in that file. Try a Google Contacts CSV, vCard (.vcf), or .ics calendar export.',
          'error'
        );
        return;
      }

      setCreatorFeedback('importFeedback', '', 'success');
      previewPanel.classList.remove('hidden');

      if (summaryEl) {
        summaryEl.innerHTML = '';
        if (isRunning) {
          var runCompleted =
            typeof parsed.completedCount === 'number'
              ? parsed.completedCount
              : (parsed.importedCount || 0) + (parsed.failedCount || 0);
          var runTotal =
            typeof parsed.totalRows === 'number' ? parsed.totalRows : parsed.rows.length;
          summaryEl.textContent =
            'Background import running: ' +
            runCompleted +
            ' of ' +
            runTotal +
            ' processed (' +
            (parsed.importedCount || 0) +
            ' imported' +
            (parsed.failedCount > 0 ? ', ' + parsed.failedCount + ' failed' : '') +
            ')';
        } else if (isInterrupted) {
          var interruptedImported =
            typeof parsed.importedCount === 'number' && parsed.importedCount > 0
              ? parsed.importedCount
              : 0;
          var remainingCount = parsed.rows.length;
          if (interruptedImported > 0) {
            var doneSpan = document.createElement('span');
            doneSpan.textContent = interruptedImported + ' imported · ';
            summaryEl.appendChild(doneSpan);
          }
          var remSpan = document.createElement('span');
          remSpan.className = 'import-summary-resumable';
          remSpan.textContent = remainingCount + ' remaining';
          summaryEl.appendChild(remSpan);
          var resumeSuffix = document.createElement('span');
          resumeSuffix.textContent = ' — resume import';
          summaryEl.appendChild(resumeSuffix);
        } else if (isRetry) {
          var importedCount =
            typeof parsed.importedCount === 'number' && parsed.importedCount > 0
              ? parsed.importedCount
              : 0;
          var failedCount =
            typeof parsed.failedCount === 'number' ? parsed.failedCount : parsed.rows.length;
          if (importedCount > 0) {
            var importedSpan = document.createElement('span');
            importedSpan.textContent = importedCount + ' imported · ';
            summaryEl.appendChild(importedSpan);
          }
          var failedSpan = document.createElement('span');
          failedSpan.className = 'import-summary-failed';
          failedSpan.textContent = failedCount + ' failed';
          summaryEl.appendChild(failedSpan);
          var suffixSpan = document.createElement('span');
          suffixSpan.textContent = ' — review and retry';
          summaryEl.appendChild(suffixSpan);
        } else {
          var skippedNoDateCount =
            typeof parsed.skippedNoDateCount === 'number' && parsed.skippedNoDateCount > 0
              ? parsed.skippedNoDateCount
              : 0;
          if (skippedNoDateCount > 0) {
            var summaryParts = [
              parsed.validCount + ' ready',
              parsed.duplicateCount + ' duplicate' + (parsed.duplicateCount === 1 ? '' : 's'),
            ];
            if (parsed.invalidCount > 0) {
              summaryParts.push(parsed.invalidCount + ' invalid');
            }
            summaryParts.push(skippedNoDateCount + ' skipped (no birthday)');
            summaryEl.textContent = summaryParts.join(' · ');
          } else {
            summaryEl.textContent =
              parsed.validCount +
              ' ready · ' +
              parsed.duplicateCount +
              ' duplicate' +
              (parsed.duplicateCount === 1 ? '' : 's') +
              ' · ' +
              parsed.invalidCount +
              ' invalid';
          }
        }
      }

      listEl.innerHTML = '';
      for (var i = 0; i < parsed.rows.length; i++) {
        (function (row) {
          var isFailedRow = Boolean(row.importError) || row.jobStatus === 'failed';
          var rowEl = document.createElement('label');
          rowEl.className = isFailedRow
            ? 'import-preview-row import-preview-row--failed'
            : 'import-preview-row';

          var checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.checked = Boolean(row.selected);
          checkbox.disabled = isRunning || !row.valid;
          checkbox.addEventListener('change', function () {
            row.selected = Boolean(checkbox.checked);
            updateImportConfirmButtonLabel();
          });

          var mainDiv = document.createElement('div');
          mainDiv.className = 'import-row-main';

          var nameSpan = document.createElement('span');
          nameSpan.className = 'import-row-name';
          nameSpan.textContent = row.recipientName || '(Missing name)';

          var badge = document.createElement('span');
          if (row.jobStatus === 'created') {
            badge.className = 'import-row-badge created';
            badge.textContent = 'Imported';
          } else if (row.jobStatus === 'pending' && (isRunning || isInterrupted)) {
            badge.className = 'import-row-badge pending';
            badge.textContent = 'Pending';
          } else if (isFailedRow) {
            badge.className = 'import-row-badge failed';
            badge.textContent = 'Failed';
          } else if (!row.valid) {
            badge.className = 'import-row-badge invalid';
            badge.textContent = 'Invalid';
          } else if (row.isDuplicate) {
            badge.className = 'import-row-badge duplicate';
            badge.textContent = 'Duplicate';
          } else {
            badge.className = 'import-row-badge ready';
            badge.textContent = 'Ready';
          }

          var metaSpan = document.createElement('span');
          metaSpan.className = 'import-row-meta';
          var occasionLabel =
            row.occasion === 'anniversary'
              ? 'Anniversary'
              : row.occasion === 'other'
                ? 'Other'
                : 'Birthday';
          var dateText = row.dateLabel || 'Invalid date';
          var parsedOriginYear = row.originYear || row.year || null;
          if (row.valid && parsedOriginYear) {
            dateText += ', ' + parsedOriginYear;
            if (
              typeof row.turningAge === 'number' &&
              row.turningAge >= 1 &&
              row.turningAge <= 120
            ) {
              if (row.occasion === 'anniversary') {
                dateText += ' · ' + formatQuickAddOrdinal(row.turningAge) + ' Anniversary';
              } else if (row.occasion === 'birthday') {
                dateText += ' · Turning ' + row.turningAge;
              }
            }
          }
          var rowPrefix = isFailedRow && row.rowNumber ? 'Row #' + row.rowNumber + ' · ' : '';
          metaSpan.textContent =
            rowPrefix + occasionLabel + ' · ' + dateText + (row.error ? ' — ' + row.error : '');

          if (isFailedRow) {
            var headerDiv = document.createElement('div');
            headerDiv.className = 'import-row-header';
            headerDiv.appendChild(nameSpan);
            headerDiv.appendChild(badge);
            mainDiv.appendChild(headerDiv);
            mainDiv.appendChild(metaSpan);

            var errorSpan = document.createElement('span');
            errorSpan.className = 'import-row-error';
            errorSpan.textContent = String(row.importError || 'Failed to create celebration.');
            mainDiv.appendChild(errorSpan);

            rowEl.appendChild(checkbox);
            rowEl.appendChild(mainDiv);
          } else {
            mainDiv.appendChild(nameSpan);
            mainDiv.appendChild(metaSpan);
            rowEl.appendChild(checkbox);
            rowEl.appendChild(mainDiv);
            rowEl.appendChild(badge);
          }

          listEl.appendChild(rowEl);
        })(parsed.rows[i]);
      }

      updateImportConfirmButtonLabel();
    }

    function clearImportPreview(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var hadBackgroundJob = Boolean(
        activeBulkImportJobId || (parsedImportState && parsedImportState.jobId)
      );
      parsedImportState = null;
      activeBulkImportJobId = null;
      var previewPanel = document.getElementById('importPreviewPanel');
      var listEl = document.getElementById('importPreviewList');
      var fileInput = document.getElementById('importFileInput');
      var progressEl = document.getElementById('importProgressText');
      var clearBtn = document.getElementById('importClearBtn');
      if (previewPanel) previewPanel.classList.add('hidden');
      if (listEl) listEl.innerHTML = '';
      if (fileInput) fileInput.value = '';
      if (clearBtn) {
        clearBtn.textContent = 'Clear';
        clearBtn.disabled = false;
      }
      if (progressEl) {
        progressEl.textContent = '';
        progressEl.classList.add('hidden');
      }
      setCreatorFeedback('importFeedback', '', 'success');
      if (hadBackgroundJob && opts.keepPersistedJob !== true) {
        clearPersistedBulkImportJob();
      }
    }

    function mapJobRowToPreviewRow(row) {
      return {
        rowId: row.rowId,
        index: row.index,
        rowNumber: row.rowNumber,
        idempotencyKey: row.idempotencyKey,
        recipientName: row.recipientName,
        occasion: row.occasion,
        month: row.month,
        day: row.day,
        year: row.year || row.originYear || null,
        originYear: row.originYear || row.year || null,
        turningAge: typeof row.turningAge === 'number' ? row.turningAge : null,
        dateLabel: row.dateLabel || '',
        repeatYearly: row.repeatYearly !== false,
        valid: true,
        isDuplicate: false,
        duplicateReason: null,
        error: null,
        selected: row.status !== 'created',
        jobStatus: row.status,
        importError: row.status === 'failed' ? row.error || 'Failed to create celebration.' : null,
      };
    }

    function applyBulkImportJobState(job) {
      if (!job || typeof job !== 'object') {
        return false;
      }

      var rows = Array.isArray(job.rows) ? job.rows : [];
      var importedCount = typeof job.importedCount === 'number' ? job.importedCount : 0;
      var failedCount = typeof job.failedCount === 'number' ? job.failedCount : 0;
      var totalRows = typeof job.totalRows === 'number' ? job.totalRows : rows.length;

      if (job.status === 'running') {
        activeBulkImportJobId = job.jobId || null;
        setQuickAddPanelOpen(true);
        setActiveCreatorTab('import');
        renderImportPreview({
          jobId: job.jobId,
          format: job.format || 'csv',
          rows: rows.map(mapJobRowToPreviewRow),
          validCount: rows.length,
          duplicateCount: 0,
          invalidCount: 0,
          isRunning: true,
          totalRows: totalRows,
          completedCount: importedCount + failedCount,
          importedCount: importedCount,
          failedCount: failedCount,
        });
        return true;
      }

      if (job.status === 'completed') {
        if (job.jobId && lastHandledCompletedBulkImportJobId === job.jobId) {
          return false;
        }
        lastHandledCompletedBulkImportJobId = job.jobId || '__completed__';
        if (importedCount > 0) {
          isGoogleAuthorized = true;
        }
        clearImportPreview({ keepPersistedJob: true });
        setQuickAddPanelOpen(false);
        if (importedCount > 0) {
          renderSyncFeedbackBanner(
            'success',
            'Imported ' +
              importedCount +
              ' celebration' +
              (importedCount === 1 ? '' : 's') +
              ' to Google Calendar.',
            false
          );
        }
        clearPersistedBulkImportJob();
        return true;
      }

      if (job.status === 'interrupted') {
        activeBulkImportJobId = job.jobId || null;
        var remainingRows = rows
          .filter(function (r) {
            return r && (r.status === 'pending' || r.status === 'failed');
          })
          .map(mapJobRowToPreviewRow);
        if (remainingRows.length === 0) {
          clearPersistedBulkImportJob();
          return false;
        }
        setQuickAddPanelOpen(true);
        setActiveCreatorTab('import');
        renderImportPreview({
          jobId: job.jobId,
          format: job.format || 'csv',
          rows: remainingRows,
          validCount: remainingRows.length,
          duplicateCount: 0,
          invalidCount: 0,
          isInterrupted: true,
          importedCount: importedCount,
          failedCount: failedCount,
        });
        if (job.lastError) {
          setCreatorFeedback('importFeedback', job.lastError, 'error');
        }
        return true;
      }

      if (job.status === 'completed_with_errors' || job.status === 'failed') {
        activeBulkImportJobId = job.jobId || null;
        var failedPreviewRows = rows
          .filter(function (r) {
            return r && r.status === 'failed';
          })
          .map(mapJobRowToPreviewRow);
        setQuickAddPanelOpen(true);
        setActiveCreatorTab('import');
        if (importedCount > 0) {
          isGoogleAuthorized = true;
          renderSyncFeedbackBanner(
            'success',
            'Imported ' +
              importedCount +
              ' celebration' +
              (importedCount === 1 ? '' : 's') +
              ' to Google Calendar (' +
              failedPreviewRows.length +
              ' failed).',
            false
          );
        }
        if (failedPreviewRows.length > 0) {
          renderImportPreview({
            jobId: job.jobId,
            format: job.format || 'csv',
            rows: failedPreviewRows,
            validCount: failedPreviewRows.length,
            duplicateCount: 0,
            invalidCount: 0,
            isRetry: true,
            importedCount: importedCount,
            failedCount: failedPreviewRows.length,
          });
        }
        if (importedCount === 0) {
          setCreatorFeedback(
            'importFeedback',
            job.lastError ||
              'Could not import selected celebrations. Please check your Google Calendar connection.',
            'error'
          );
        }
        return true;
      }

      return false;
    }

    async function rehydrateBulkImportState() {
      var persistedJob = await readPersistedBulkImportJobDirect();
      if (!persistedJob) {
        return false;
      }
      var job = persistedJob;
      if (persistedJob.status === 'running') {
        var statusRes = await sendBulkImportMessage({ action: 'get_bulk_import_status' });
        if (statusRes && statusRes.ok && statusRes.job) {
          job = statusRes.job;
        }
      }
      if (job) {
        return applyBulkImportJobState(job);
      }
      return false;
    }

    function handleImportFileContent(fileName, content) {
      var parser = getImportParser();
      if (!parser || typeof parser.parseImportFileContent !== 'function') {
        setCreatorFeedback('importFeedback', 'Import parser unavailable.', 'error');
        return null;
      }
      var parsed = parser.parseImportFileContent(fileName, content, loadedCelebrations || []);
      renderImportPreview(parsed);
      return parsed;
    }

    function handleImportFileObject(file) {
      if (!file) return;
      if (typeof file.text === 'function') {
        file.text().then(function (text) {
          handleImportFileContent(file.name || 'import.csv', text);
        });
        return;
      }
      if (typeof FileReader !== 'undefined') {
        var reader = new FileReader();
        reader.onload = function () {
          handleImportFileContent(file.name || 'import.csv', String(reader.result || ''));
        };
        reader.readAsText(file);
      }
    }

    function buildFailedImportRow(row, errorMessage) {
      return {
        index: row.index,
        rowNumber: row.rowNumber,
        recipientName: row.recipientName,
        occasion: row.occasion,
        month: row.month,
        day: row.day,
        year: row.year || null,
        originYear: row.originYear || row.year || null,
        turningAge: typeof row.turningAge === 'number' ? row.turningAge : null,
        dateLabel: row.dateLabel,
        repeatYearly: row.repeatYearly,
        valid: true,
        isDuplicate: false,
        duplicateReason: null,
        error: null,
        selected: true,
        importError:
          errorMessage && String(errorMessage).trim()
            ? String(errorMessage).trim()
            : 'Failed to create celebration.',
      };
    }

    async function handleImportConfirm() {
      if (!parsedImportState || !Array.isArray(parsedImportState.rows)) {
        return { ok: false, importedCount: 0, failedCount: 0 };
      }
      var selectedRows = parsedImportState.rows.filter(function (r) {
        return r.valid && r.selected;
      });
      if (selectedRows.length === 0) {
        setCreatorFeedback('importFeedback', 'Select at least one valid row to import.', 'error');
        return { ok: false, importedCount: 0, failedCount: 0 };
      }

      var currentFormat = parsedImportState.format || 'csv';
      var isBackgroundResume = Boolean(
        parsedImportState.jobId && (parsedImportState.isRetry || parsedImportState.isInterrupted)
      );

      // Primary: Delegate bulk import to MV3 background service worker with persisted checkpoints
      var bgPayload;
      if (isBackgroundResume) {
        bgPayload = {
          action: 'resume_bulk_import',
          interactive: true,
          retryFailed: Boolean(parsedImportState.isRetry),
          rowIds: selectedRows
            .map(function (r) {
              return r.rowId;
            })
            .filter(Boolean),
          recipientProfiles: loadedRecipientProfiles,
        };
      } else {
        bgPayload = {
          action: 'start_bulk_import',
          format: currentFormat,
          interactive: true,
          recipientProfiles: loadedRecipientProfiles,
          rows: selectedRows.map(function (row) {
            return {
              index: row.index,
              rowNumber: row.rowNumber,
              recipientName: row.recipientName,
              occasion: row.occasion,
              month: row.month,
              day: row.day,
              year: row.year || null,
              originYear: row.originYear || row.year || null,
              turningAge: typeof row.turningAge === 'number' ? row.turningAge : null,
              dateLabel: row.dateLabel || '',
              repeatYearly: row.repeatYearly !== false,
              includeGiftLinks: true,
            };
          }),
        };
      }

      var bgRes = await sendBulkImportMessage(bgPayload);
      if (bgRes && typeof bgRes === 'object') {
        if (bgRes.job) {
          applyBulkImportJobState(bgRes.job);
        }
        if (bgRes.ok) {
          return {
            ok: true,
            startedInBackground: true,
            jobId: bgRes.job ? bgRes.job.jobId : null,
            importedCount: bgRes.job ? bgRes.job.importedCount || 0 : 0,
            failedCount: bgRes.job ? bgRes.job.failedCount || 0 : 0,
          };
        }
        setCreatorFeedback(
          'importFeedback',
          bgRes.error || 'Could not start background import.',
          'error'
        );
        return {
          ok: false,
          startedInBackground: false,
          importedCount: bgRes.job ? bgRes.job.importedCount || 0 : 0,
          failedCount: bgRes.job ? bgRes.job.failedCount || 0 : selectedRows.length,
        };
      }

      var storage = getStorage();
      if (!storage || typeof storage.createCelebrationEvent !== 'function') {
        setCreatorFeedback('importFeedback', 'Calendar storage unavailable.', 'error');
        return { ok: false, importedCount: 0, failedCount: selectedRows.length };
      }

      var confirmBtn = document.getElementById('importConfirmBtn');
      var clearBtn = document.getElementById('importClearBtn');
      var progressEl = document.getElementById('importProgressText');
      if (confirmBtn) confirmBtn.disabled = true;
      if (clearBtn) clearBtn.disabled = true;
      if (progressEl) progressEl.classList.remove('hidden');

      var createdCelebrations = [];
      var failedRows = [];
      var failedCount = 0;
      var batchAuthFailed = false;
      var batchFailureSummaryError = '';

      try {
        return await runPopupWorkflow(
          'bulkImportCelebrations',
          async function () {
            if (progressEl) {
              progressEl.textContent = 'Importing 0 of ' + selectedRows.length + '...';
            }

            var rowInputs = selectedRows.map(function (row) {
              var itemInput = {
                recipientName: row.recipientName,
                occasion: row.occasion,
                month: row.month,
                day: row.day,
                repeatYearly: row.repeatYearly,
                includeGiftLinks: true,
              };
              var rowOriginYear = row.originYear || row.year || null;
              if (rowOriginYear) {
                itemInput.originYear = rowOriginYear;
              }
              return itemInput;
            });

            if (typeof storage.createCelebrationEventsBatch === 'function') {
              var batchRes = await storage.createCelebrationEventsBatch(rowInputs, {
                interactive: true,
                recipientProfiles: loadedRecipientProfiles,
                skipCacheUpdate: true,
                onProgress: function (progress) {
                  if (progressEl && progress) {
                    progressEl.textContent =
                      'Importing ' + progress.completed + ' of ' + progress.total + '...';
                  }
                },
              });
              batchAuthFailed = Boolean(batchRes && batchRes.authFailed);
              batchFailureSummaryError = (batchRes && batchRes.error) || '';
              createdCelebrations =
                batchRes && Array.isArray(batchRes.createdCelebrations)
                  ? batchRes.createdCelebrations
                  : [];
              if (
                batchRes &&
                Array.isArray(batchRes.results) &&
                batchRes.results.length === selectedRows.length
              ) {
                for (var rIdx = 0; rIdx < selectedRows.length; rIdx++) {
                  var rowRes = batchRes.results[rIdx];
                  if (!(rowRes && rowRes.ok)) {
                    failedRows.push(
                      buildFailedImportRow(
                        selectedRows[rIdx],
                        (rowRes && rowRes.error) || (batchRes && batchRes.error)
                      )
                    );
                  }
                }
              } else {
                var batchReportedFailed =
                  batchRes && typeof batchRes.failedCount === 'number'
                    ? batchRes.failedCount
                    : selectedRows.length - createdCelebrations.length;
                if (batchReportedFailed > 0 || (batchRes && batchRes.authFailed)) {
                  var batchError =
                    (batchRes && batchRes.error) ||
                    (batchRes && batchRes.authFailed
                      ? 'Google authorization was not completed.'
                      : 'Failed to create celebration.');
                  for (var fIdx = 0; fIdx < selectedRows.length; fIdx++) {
                    if (createdCelebrations.length === 0 || (batchRes && batchRes.authFailed)) {
                      failedRows.push(buildFailedImportRow(selectedRows[fIdx], batchError));
                    }
                  }
                }
              }
              failedCount =
                failedRows.length > 0
                  ? failedRows.length
                  : batchRes && typeof batchRes.failedCount === 'number'
                    ? batchRes.failedCount
                    : selectedRows.length - createdCelebrations.length;
            } else {
              var sharedAuthState = null;
              var preloadedSettings =
                typeof storage.getSettings === 'function' ? await storage.getSettings() : undefined;
              for (var i = 0; i < rowInputs.length; i++) {
                var res;
                try {
                  res = await storage.createCelebrationEvent(rowInputs[i], {
                    interactive: i === 0,
                    authState: sharedAuthState,
                    settings: preloadedSettings,
                    recipientProfiles: loadedRecipientProfiles,
                    skipCacheUpdate: true,
                    suppressTelemetry: true,
                  });
                } catch (err) {
                  res = {
                    ok: false,
                    error: err && err.message ? err.message : String(err),
                  };
                }
                if (res && res.ok) {
                  if (res.authState) sharedAuthState = res.authState;
                  if (res.celebration) createdCelebrations.push(res.celebration);
                } else {
                  failedRows.push(buildFailedImportRow(selectedRows[i], res && res.error));
                }
                if (progressEl) {
                  progressEl.textContent =
                    'Importing ' + (i + 1) + ' of ' + rowInputs.length + '...';
                }
              }
              failedCount = failedRows.length;
            }

            if (createdCelebrations.length > 0) {
              isGoogleAuthorized = true;
              mergeCreatedCelebrationsIntoState(createdCelebrations);
              if (typeof storage.saveCachedCelebrations === 'function') {
                await storage.saveCachedCelebrations(loadedCelebrations);
              }
              renderCelebrationsPage();
            }

            if (failedRows.length === 0) {
              if (createdCelebrations.length > 0) {
                clearImportPreview();
                setQuickAddPanelOpen(false);
                renderSyncFeedbackBanner(
                  'success',
                  'Imported ' +
                    createdCelebrations.length +
                    ' celebration' +
                    (createdCelebrations.length === 1 ? '' : 's') +
                    ' to Google Calendar.',
                  false
                );
              } else {
                setCreatorFeedback(
                  'importFeedback',
                  'Could not import selected celebrations. Please check your Google Calendar connection.',
                  'error'
                );
              }
            } else {
              if (createdCelebrations.length > 0) {
                setQuickAddPanelOpen(true);
                renderSyncFeedbackBanner(
                  'success',
                  'Imported ' +
                    createdCelebrations.length +
                    ' celebration' +
                    (createdCelebrations.length === 1 ? '' : 's') +
                    ' to Google Calendar (' +
                    failedRows.length +
                    ' failed).',
                  false
                );
              }
              renderImportPreview({
                format: currentFormat,
                rows: failedRows,
                validCount: failedRows.length,
                duplicateCount: 0,
                invalidCount: 0,
                isRetry: true,
                importedCount: createdCelebrations.length,
                failedCount: failedRows.length,
              });
              if (createdCelebrations.length === 0) {
                setCreatorFeedback(
                  'importFeedback',
                  'Could not import selected celebrations. Please check your Google Calendar connection.',
                  'error'
                );
              }
            }

            return {
              ok: createdCelebrations.length > 0,
              importedCount: createdCelebrations.length,
              failedCount: failedCount,
            };
          },
          {
            isFailure: function (summary) {
              return Boolean(!summary || !summary.ok || summary.failedCount > 0);
            },
            getErrorMessage: function (summary) {
              if (batchFailureSummaryError) return batchFailureSummaryError;
              var failedTotal =
                summary && typeof summary.failedCount === 'number' ? summary.failedCount : 0;
              return (
                'Bulk import completed with failures (' +
                failedTotal +
                ' of ' +
                selectedRows.length +
                ' failed)'
              );
            },
            meta: function (summary) {
              return {
                format: currentFormat,
                totalRows: selectedRows.length,
                importedCount:
                  summary && typeof summary.importedCount === 'number'
                    ? summary.importedCount
                    : createdCelebrations.length,
                failedCount:
                  summary && typeof summary.failedCount === 'number'
                    ? summary.failedCount
                    : failedCount,
                authFailed: batchAuthFailed,
              };
            },
            onError: function (_err, caughtMsg) {
              setCreatorFeedback(
                'importFeedback',
                caughtMsg ||
                  'Could not import selected celebrations. Please check your Google Calendar connection.',
                'error'
              );
              return {
                ok: false,
                importedCount: createdCelebrations.length,
                failedCount: selectedRows.length - createdCelebrations.length,
                error: caughtMsg,
              };
            },
          }
        );
      } finally {
        if (clearBtn) clearBtn.disabled = false;
        if (progressEl) progressEl.classList.add('hidden');
        if (parsedImportState) {
          updateImportConfirmButtonLabel();
        } else if (confirmBtn) {
          confirmBtn.disabled = false;
        }
      }
    }

    function bindQuickAddAndImportControls() {
      var now = new Date();
      var monthSelect = document.getElementById('quickAddMonthSelect');
      var daySelect = document.getElementById('quickAddDaySelect');
      if (monthSelect && !monthSelect.dataset.quickAddInit) {
        monthSelect.dataset.quickAddInit = 'true';
        monthSelect.value = String(now.getMonth() + 1);
        monthSelect.addEventListener('change', syncQuickAddDayOptions);
      }
      if (daySelect && !daySelect.dataset.quickAddInit) {
        daySelect.dataset.quickAddInit = 'true';
        daySelect.value = String(now.getDate());
      }
      syncQuickAddDayOptions();

      var toggleBtn = document.getElementById('toggleQuickAddBtn');
      if (toggleBtn && !toggleBtn.dataset.quickAddBound) {
        toggleBtn.dataset.quickAddBound = 'true';
        toggleBtn.addEventListener('click', function () {
          setQuickAddPanelOpen(!isQuickAddPanelOpen);
        });
      }

      var creatorTabs = document.querySelector('.creator-tabs');
      var quickTabBtn = document.getElementById('creatorTabQuickAdd');
      var importTabBtn = document.getElementById('creatorTabImport');
      var quickPanelEl = document.getElementById('quickAddTabPanel');
      var importPanelEl = document.getElementById('importTabPanel');
      var creatorCompositeApi = getAriaCompositeController();
      if (
        creatorTabs &&
        !creatorTabs._ariaCompositeController &&
        creatorCompositeApi &&
        typeof creatorCompositeApi.createCompositeController === 'function'
      ) {
        creatorCompositeApi.createCompositeController({
          container: creatorTabs,
          mode: 'tablist',
          itemSelector: '.creator-tab-btn',
          panels: [quickPanelEl, importPanelEl],
          onSelect: function (tabBtn) {
            var nextTab =
              tabBtn && tabBtn.dataset && tabBtn.dataset.tab === 'import' ? 'import' : 'quick-add';
            setActiveCreatorTab(nextTab);
          },
        });
      } else {
        if (quickTabBtn && !quickTabBtn.dataset.tabBound) {
          quickTabBtn.dataset.tabBound = 'true';
          quickTabBtn.addEventListener('click', function () {
            setActiveCreatorTab('quick-add');
          });
        }
        if (importTabBtn && !importTabBtn.dataset.tabBound) {
          importTabBtn.dataset.tabBound = 'true';
          importTabBtn.addEventListener('click', function () {
            setActiveCreatorTab('import');
          });
        }
      }

      var occasionGroup = document.getElementById('quickAddOccasionGroup');
      if (occasionGroup && !occasionGroup._ariaCompositeController) {
        if (
          creatorCompositeApi &&
          typeof creatorCompositeApi.createCompositeController === 'function'
        ) {
          creatorCompositeApi.createCompositeController({
            container: occasionGroup,
            mode: 'radiogroup',
            itemSelector: '.occasion-pill-btn',
            onSelect: function (pillBtn) {
              setSelectedQuickAddOccasion(
                (pillBtn && pillBtn.dataset && pillBtn.dataset.occasion) || 'birthday'
              );
            },
          });
        }
      }

      var quickAddForm = document.getElementById('quickAddTabPanel');
      if (quickAddForm && !quickAddForm.dataset.submitBound) {
        quickAddForm.dataset.submitBound = 'true';
        quickAddForm.addEventListener('submit', handleQuickAddSubmit);
      }

      var quickAddNameInput = document.getElementById('quickAddNameInput');
      if (quickAddNameInput && !quickAddNameInput.dataset.errorClearBound) {
        quickAddNameInput.dataset.errorClearBound = 'true';
        quickAddNameInput.addEventListener('input', function () {
          if (
            typeof quickAddNameInput.getAttribute === 'function' &&
            quickAddNameInput.getAttribute('aria-invalid') === 'true'
          ) {
            setCreatorFeedback('quickAddFeedback', '', 'success');
          }
        });
      }

      var quickAddMonthSelect = document.getElementById('quickAddMonthSelect');
      var quickAddDaySelect = document.getElementById('quickAddDaySelect');
      [quickAddMonthSelect, quickAddDaySelect].forEach(function (dateCtrl) {
        if (dateCtrl && !dateCtrl.dataset.errorClearBound) {
          dateCtrl.dataset.errorClearBound = 'true';
          dateCtrl.addEventListener('change', function () {
            if (
              (quickAddMonthSelect &&
                typeof quickAddMonthSelect.getAttribute === 'function' &&
                quickAddMonthSelect.getAttribute('aria-invalid') === 'true') ||
              (quickAddDaySelect &&
                typeof quickAddDaySelect.getAttribute === 'function' &&
                quickAddDaySelect.getAttribute('aria-invalid') === 'true')
            ) {
              setCreatorFeedback('quickAddFeedback', '', 'success');
            }
            updateQuickAddYearPreview();
          });
        }
      });

      var quickAddYearInput = document.getElementById('quickAddYearInput');
      if (quickAddYearInput && !quickAddYearInput.dataset.yearBound) {
        quickAddYearInput.dataset.yearBound = 'true';
        quickAddYearInput.addEventListener('input', function () {
          if (
            typeof quickAddYearInput.getAttribute === 'function' &&
            quickAddYearInput.getAttribute('aria-invalid') === 'true'
          ) {
            setCreatorFeedback('quickAddFeedback', '', 'success');
          }
          updateQuickAddYearPreview();
        });
        quickAddYearInput.addEventListener('change', updateQuickAddYearPreview);
      }
      updateQuickAddYearPreview();

      var fileInput = document.getElementById('importFileInput');
      var selectFileBtn = document.getElementById('importSelectFileBtn');
      var dropZone = document.getElementById('importDropZone');

      if (selectFileBtn && fileInput && !selectFileBtn.dataset.importBound) {
        selectFileBtn.dataset.importBound = 'true';
        selectFileBtn.addEventListener('click', function () {
          if (isActionPopupMode) {
            openUploadTab('import-csv');
            return;
          }
          if (typeof fileInput.click === 'function') fileInput.click();
        });
      }

      var emptyImportContactsBtn = document.getElementById('emptyImportContactsBtn');
      if (emptyImportContactsBtn && !emptyImportContactsBtn.dataset.importSwitchBound) {
        emptyImportContactsBtn.dataset.importSwitchBound = 'true';
        emptyImportContactsBtn.addEventListener('click', function () {
          setActiveCreatorTab('import');
          var targetFocus =
            document.getElementById('importDropZone') ||
            document.getElementById('importSelectFileBtn');
          if (targetFocus && typeof targetFocus.focus === 'function') {
            targetFocus.focus();
          }
        });
      }

      if (fileInput && !fileInput.dataset.importBound) {
        fileInput.dataset.importBound = 'true';
        fileInput.addEventListener('change', function () {
          var files = fileInput.files;
          if (files && files.length > 0) {
            handleImportFileObject(files[0]);
          }
        });
      }

      if (dropZone && fileInput && !dropZone.dataset.importBound) {
        dropZone.dataset.importBound = 'true';
        dropZone.addEventListener('click', function () {
          if (isActionPopupMode) {
            openUploadTab('import-csv');
            return;
          }
          if (typeof fileInput.click === 'function') fileInput.click();
        });
        dropZone.addEventListener('keydown', function (e) {
          if (e && (e.key === 'Enter' || e.key === ' ')) {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            if (isActionPopupMode) {
              openUploadTab('import-csv');
              return;
            }
            if (typeof fileInput.click === 'function') fileInput.click();
          }
        });
        dropZone.addEventListener('dragover', function (e) {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          dropZone.classList.add('drag-over');
        });
        dropZone.addEventListener('dragleave', function () {
          dropZone.classList.remove('drag-over');
        });
        dropZone.addEventListener('drop', function (e) {
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          dropZone.classList.remove('drag-over');
          var dt = e && e.dataTransfer;
          if (dt && dt.files && dt.files.length > 0) {
            handleImportFileObject(dt.files[0]);
          }
        });
      }

      var importConfirmBtn = document.getElementById('importConfirmBtn');
      if (importConfirmBtn && !importConfirmBtn.dataset.importBound) {
        importConfirmBtn.dataset.importBound = 'true';
        importConfirmBtn.addEventListener('click', handleImportConfirm);
      }

      var importClearBtn = document.getElementById('importClearBtn');
      if (importClearBtn && !importClearBtn.dataset.importBound) {
        importClearBtn.dataset.importBound = 'true';
        importClearBtn.addEventListener('click', clearImportPreview);
      }
    }

    // Real-time synchronization when background service worker completes a sync
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (changes, areaName) {
        if (areaName === 'local') {
          var changeEntry = changes.autogifter_cached_celebrations || changes.cachedCelebrations;
          if (changeEntry && Array.isArray(changeEntry.newValue)) {
            if (!isSyncInFlight) {
              loadedCelebrations = changeEntry.newValue;
              invalidateCelebrationLookupCache();
              renderCelebrationsPageIfChanged();
            }
          }
          if (
            changes.autogifter_gift_history &&
            Array.isArray(changes.autogifter_gift_history.newValue)
          ) {
            loadedGiftHistory = changes.autogifter_gift_history.newValue;
            invalidateCelebrationLookupCache();
            renderSentGiftsHistory(loadedGiftHistory);
            renderCelebrationsPage();
          }
          if (changes.autogifter_recipient_profiles) {
            syncRenderedRecipientProfiles(changes.autogifter_recipient_profiles.newValue || {});
          }
          if (changes.autogifter_snoozed_events) {
            var updatedSnoozed = changes.autogifter_snoozed_events.newValue;
            snoozedEventsMap =
              updatedSnoozed && typeof updatedSnoozed === 'object' ? updatedSnoozed : {};
            syncToolbarBadge(currentSettings);
            renderCelebrationsPage();
          }
          if (changes[BULK_IMPORT_JOB_KEY]) {
            var nextImportJob = changes[BULK_IMPORT_JOB_KEY].newValue;
            if (nextImportJob && typeof nextImportJob === 'object') {
              applyBulkImportJobState(nextImportJob);
            } else if (activeBulkImportJobId) {
              clearImportPreview({ keepPersistedJob: true });
            }
          }
          if (changes.recipientRegion && changes.recipientRegion.newValue) {
            var nextLocalRegion = normalizePopupRegion(
              changes.recipientRegion.newValue,
              getCoreEngine()
            );
            if (nextLocalRegion !== activeRegion) {
              setRegion(nextLocalRegion, { persist: false });
            }
          }
        } else if (areaName === 'sync') {
          if (changes.recipientRegion && changes.recipientRegion.newValue) {
            var nextSyncRegion = normalizePopupRegion(
              changes.recipientRegion.newValue,
              getCoreEngine()
            );
            if (nextSyncRegion !== activeRegion) {
              setRegion(nextSyncRegion, { persist: false });
            }
          }
          if (changes.autogifter_ignored_events) {
            var updatedIgnored = changes.autogifter_ignored_events.newValue;
            ignoredEventsList = Array.isArray(updatedIgnored) ? updatedIgnored : [];
            renderDismissedEventsList();
            try {
              var storage = getStorage();
              if (storage && typeof storage.filterIgnoredCelebrations === 'function') {
                loadedCelebrations = storage.filterIgnoredCelebrations(
                  loadedCelebrations,
                  ignoredEventsList
                );
              }
            } catch (_) {}
            renderCelebrationsPage();
          }
          var syncChangeKeys = Object.keys(changes);
          var hasProfileSyncChange = syncChangeKeys.some(function (k) {
            return (
              k === 'autogifter_recipient_profiles' ||
              k.indexOf('autogifter_recipient_profiles_sync_') === 0
            );
          });
          if (hasProfileSyncChange) {
            refreshRecipientProfiles().then(function (updatedProfiles) {
              syncRenderedRecipientProfiles(updatedProfiles);
            });
          }
        }
      });
    }

    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
      } else {
        init();
      }
    }

    return {
      init: init,
      setRegion: setRegion,
      getActiveRegion: getActiveRegion,
      setBudgetFilter: setBudgetFilter,
      getActiveBudgetFilter: getActiveBudgetFilter,
      setSortOrder: setSortOrder,
      getActiveSortOrder: getActiveSortOrder,
      refreshCelebrations: refreshCelebrations,
      handleSyncAllEvents: handleSyncAllEvents,
      handleSwitchAccount: handleSwitchAccount,
      handleDisconnectAccount: handleDisconnectAccount,
      renderAccountSection: renderAccountSection,
      savePopupSettings: savePopupSettings,
      syncToolbarBadge: syncToolbarBadge,
      validateReminderOverrideLimit: validateReminderOverrideLimit,
      handleDesktopNotificationsToggleChange: handleDesktopNotificationsToggleChange,
      handleSendTestAlertClick: handleSendTestAlertClick,
      updateDesktopAlertsControlsState: updateDesktopAlertsControlsState,
      updateDigestCadenceButtons: updateDigestCadenceButtons,
      handleRefreshCalendars: handleRefreshCalendars,
      renderCalendarsList: renderCalendarsList,
      formatSyncSummaryText: formatSyncSummaryText,
      handleExportDiagnostics: handleExportDiagnostics,
      refreshDataBackupSection: refreshDataBackupSection,
      handleExportBackupJson: handleExportBackupJson,
      handleExportBackupCsv: handleExportBackupCsv,
      handleExportBackupIcs: handleExportBackupIcs,
      handleRestoreBackupFileContent: handleRestoreBackupFileContent,
      handleConfirmRestoreBackup: handleConfirmRestoreBackup,
      handleCancelRestoreBackup: handleCancelRestoreBackup,
      updateUndoAllButtonCount: updateUndoAllButtonCount,
      handleUndoAllRecentEdits: handleUndoAllRecentEdits,
      renderCelebrationCard: renderCelebrationCard,
      buildCelebrationsRenderSignature: buildCelebrationsRenderSignature,
      buildSentHistoryRenderSignature: buildSentHistoryRenderSignature,
      renderCelebrationsPage: renderCelebrationsPage,
      renderSentGiftsHistory: renderSentGiftsHistory,
      refreshGiftHistory: refreshGiftHistory,
      refreshRecipientProfiles: refreshRecipientProfiles,
      formatCelebrationTypeBadge: formatCelebrationTypeBadge,
      updateStickyHeaderOffset: updateStickyHeaderOffset,
      setupStickyHeaderOffsetObserver: setupStickyHeaderOffsetObserver,
      formatCelebrationDateLabel: formatCelebrationDateLabel,
      setStatusPill: setStatusPill,
      summarizeSyncError: summarizeSyncError,
      getOccasionFilterBucket: getOccasionFilterBucket,
      getCelebrationSearchHaystack: getCelebrationSearchHaystack,
      matchesCelebrationSearchQuery: matchesCelebrationSearchQuery,
      collectAvailableProfileTags: collectAvailableProfileTags,
      setRelationshipFilter: setRelationshipFilter,
      toggleTagFilter: toggleTagFilter,
      getActiveRelationshipFilter: getActiveRelationshipFilter,
      getActiveTagFilters: getActiveTagFilters,
      getFilteredCelebrations: getFilteredCelebrations,
      resetCelebrationFilters: resetCelebrationFilters,
      handleDismissCelebration: handleDismissCelebration,
      handleUndoDismiss: handleUndoDismiss,
      loadDismissedEvents: loadDismissedEvents,
      loadSnoozedEvents: loadSnoozedEvents,
      handleSnoozeCelebration: handleSnoozeCelebration,
      handleUnsnoozeCelebration: handleUnsnoozeCelebration,
      isCelebrationOverdue: isCelebrationOverdue,
      isCelebrationSnoozed: isCelebrationSnoozed,
      renderDismissedEventsList: renderDismissedEventsList,
      setDrawerOpen: setDrawerOpen,
      setFilterDrawerOpen: setFilterDrawerOpen,
      setExpandedCelebrationId: setExpandedCelebrationId,
      getExpandedCelebrationId: getExpandedCelebrationId,
      setActiveCreatorTab: setActiveCreatorTab,
      setSelectedQuickAddOccasion: setSelectedQuickAddOccasion,
      setQuickAddPanelOpen: setQuickAddPanelOpen,
      handleQuickAddSubmit: handleQuickAddSubmit,
      handleImportFileContent: handleImportFileContent,
      handleImportConfirm: handleImportConfirm,
      clearImportPreview: clearImportPreview,
      rehydrateBulkImportState: rehydrateBulkImportState,
      applyBulkImportJobState: applyBulkImportJobState,
      updateSyncProgress: updateSyncProgress,
      createIconText: createIconText,
      parsePopupViewParam: parsePopupViewParam,
      detectPopupViewMode: detectPopupViewMode,
      isActionPopupContext: isActionPopupContext,
      isFullTabUploadMode: isFullTabUploadMode,
      openUploadTab: openUploadTab,
      applyInitialViewRoute: applyInitialViewRoute,
    };
  }
);
