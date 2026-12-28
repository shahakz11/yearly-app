/**
 * Auto-Gifter Popup Controller
 *
 * Manages the toolbar popup UI: fetches upcoming celebrations,
 * renders curated FloristOne flower and gift links, and configures reminder settings.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var popupModule = factory();
    root.AutoGifterPopup = popupModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterPopup = popupModule;
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  function normalizeHttpsUrl(url) {
    if (!url) return '';
    return String(url).trim().replace(/^http:\/\//i, 'https://');
  }

  function getCoreEngine() {
    if (typeof AutoGifterCore !== 'undefined') return AutoGifterCore;
    if (typeof window !== 'undefined' && window.AutoGifterCore) return window.AutoGifterCore;
    if (typeof globalThis !== 'undefined' && globalThis.AutoGifterCore) return globalThis.AutoGifterCore;
    try {
      return require('../core/CoreEngine.js');
    } catch (e) {
      try {
        return require('../../shared/CoreEngine.js');
      } catch (err) {
        throw new Error('AutoGifterCore not available');
      }
    }
  }

  function getStorage() {
    if (typeof AutoGifterStorage !== 'undefined') return AutoGifterStorage;
    if (typeof window !== 'undefined' && window.AutoGifterStorage) return window.AutoGifterStorage;
    if (typeof globalThis !== 'undefined' && globalThis.AutoGifterStorage) return globalThis.AutoGifterStorage;
    try {
      return require('../storage.js');
    } catch (e) {
      throw new Error('AutoGifterStorage not available');
    }
  }

  function getTelemetry() {
    if (typeof AutoGifterTelemetry !== 'undefined') return AutoGifterTelemetry;
    if (typeof window !== 'undefined' && window.AutoGifterTelemetry) return window.AutoGifterTelemetry;
    if (typeof globalThis !== 'undefined' && globalThis.AutoGifterTelemetry) return globalThis.AutoGifterTelemetry;
    try {
      return require('../core/telemetry.js');
    } catch (e) {
      return null;
    }
  }

  function getConfiguredAffiliateId(core) {
    if (currentSettings && currentSettings.floristAffiliateId && String(currentSettings.floristAffiliateId).trim()) {
      return String(currentSettings.floristAffiliateId).trim();
    }
    return (core && core.FLORIST_ONE_AFFILIATE_ID) || '2026097209';
  }

  var currentSettings = null;
  var activeRegion = null;

  function getActiveRegion() {
    if (activeRegion) return activeRegion;
    var core = getCoreEngine();
    activeRegion = (core && typeof core.detectUserRegion === 'function')
      ? core.detectUserRegion()
      : 'US';
    return activeRegion;
  }

  function setRegion(region) {
    var core = getCoreEngine();
    activeRegion = (core && typeof core.detectUserRegion === 'function')
      ? core.detectUserRegion(region)
      : (region || 'US');
    updateRegionToggleButtons();
    renderCelebrationsPage();
  }

  function updateRegionToggleButtons() {
    if (typeof document === 'undefined') return;
    var core = getCoreEngine();
    var isNA = (core && typeof core.isNorthAmericaRegion === 'function')
      ? core.isNorthAmericaRegion(getActiveRegion())
      : true;
    var usBtn = document.getElementById('regionUSBtn');
    var globalBtn = document.getElementById('regionGlobalBtn');
    if (usBtn && globalBtn) {
      if (isNA) {
        usBtn.classList.add('active');
        globalBtn.classList.remove('active');
      } else {
        globalBtn.classList.add('active');
        usBtn.classList.remove('active');
      }
    }
  }

  function formatCelebrationTypeBadge(type, occasionCategory) {
    var lower = String(type || 'birthday').toLowerCase();
    var occ = String(occasionCategory || '').toLowerCase();
    if (occ === 'sympathy') {
      return { label: '🤍 Sympathy', className: 'milestone' };
    }
    if (occ === 'get_well') {
      return { label: '💐 Get Well', className: 'milestone' };
    }
    if (occ === 'thank_you') {
      return { label: '🙏 Thank You', className: 'milestone' };
    }
    if (occ === 'new_baby') {
      return { label: '👶 New Baby', className: 'milestone' };
    }
    if (lower.indexOf('anniv') !== -1) {
      return { label: '💍 Anniversary', className: 'anniversary' };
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
      new_year: { label: '🥂 New Year', className: 'milestone' },
      womens_day: { label: "🌸 Women's Day", className: 'milestone' },
      grandparents_day: { label: '💐 Grandparents Day', className: 'milestone' },
      boss_day: { label: "💼 Boss's Day", className: 'milestone' },
      hanukkah: { label: '🕎 Hanukkah', className: 'milestone' }
    };
    if (holidayBadges[lower]) {
      return holidayBadges[lower];
    }
    return { label: '🎂 Birthday', className: 'birthday' };
  }

  function openExternalUrl(url) {
    if (typeof window !== 'undefined' && window.__testEnv && window.__testEnv.openedUrls) {
      window.__testEnv.openedUrls.push(url);
    }
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: url });
      return;
    }
    if (typeof window !== 'undefined' && window.open) {
      window.open(url, '_blank');
    }
  }

  function renderCelebrationCard(item, container) {
    var core = getCoreEngine();
    var recipientName = item.recipientName || 'Friend';
    var celebrationType = item.celebrationType || 'birthday';
    var occasionCategory = item.occasionCategory || (core.resolveOccasionCategory ? core.resolveOccasionCategory(celebrationType, item.rawTitle || item.title) : celebrationType);
    var eventDate = item.date || item.eventDate || '';
    var daysUntil = item.daysUntil !== undefined ? item.daysUntil : null;

    var region = getActiveRegion();
    var surfaceInfo = (core && typeof core.getPartnersForSurface === 'function')
      ? core.getPartnersForSurface({ region: region })
      : { isNorthAmerica: true, digitalGiftCards: [], floralNotice: 'US & Canada delivery' };
    var digitalPartners = surfaceInfo.digitalGiftCards || [];

    // Connect suggestedBrandId and suggestedAmount from storage.js to pre-select partner & tier
    var resolvedSuggested = (item.suggestedBrandId && core && typeof core.getPartnerById === 'function')
      ? core.getPartnerById(item.suggestedBrandId)
      : null;
    var selectedBrandId = (resolvedSuggested && resolvedSuggested.active && resolvedSuggested.verified)
      ? resolvedSuggested.id
      : (digitalPartners.length > 0 ? digitalPartners[0].id : 'giftcards_com');
    var standardAmounts = (core && Array.isArray(core.STANDARD_AMOUNTS)) ? core.STANDARD_AMOUNTS : [15, 25, 50, 100];
    var selectedAmount = (typeof item.suggestedAmount === 'number' && standardAmounts.indexOf(item.suggestedAmount) !== -1)
      ? item.suggestedAmount
      : ((core && core.DEFAULT_GIFT_CARD_AMOUNT) || 25);

    var card = document.createElement('article');
    card.className = 'celebration-card';
    card.dataset.id = item.id || '';
    card.dataset.suggestedBrand = selectedBrandId;
    card.dataset.selectedAmount = String(selectedAmount);

    // Card Top / Header
    var topRow = document.createElement('div');
    topRow.className = 'card-top';

    var recipientInfo = document.createElement('div');
    recipientInfo.className = 'card-recipient-info';
    var nameHeading = document.createElement('h3');
    nameHeading.textContent = recipientName;
    var dateSpan = document.createElement('span');
    dateSpan.className = 'card-date';
    dateSpan.textContent = eventDate + (daysUntil !== null ? ' (in ' + daysUntil + 'd)' : '');
    recipientInfo.appendChild(nameHeading);
    recipientInfo.appendChild(dateSpan);

    var badgeInfo = formatCelebrationTypeBadge(celebrationType, occasionCategory);
    var typeBadge = document.createElement('span');
    typeBadge.className = 'badge-tag ' + badgeInfo.className;
    typeBadge.textContent = badgeInfo.label;

    topRow.appendChild(recipientInfo);
    topRow.appendChild(typeBadge);
    card.appendChild(topRow);

    // --- SECTION 1: DIGITAL GIFT CARDS ($15-$50 default, global-first) ---
    if (digitalPartners.length > 0) {
      var giftCardSection = document.createElement('div');
      giftCardSection.className = 'giftcard-section';

      var gcHeaderRow = document.createElement('div');
      gcHeaderRow.className = 'giftcard-header-row';

      var gcLabel = document.createElement('p');
      gcLabel.className = 'section-label';
      gcLabel.textContent = surfaceInfo.isNorthAmerica
        ? 'Digital Gift Cards ($15–$100):'
        : '🌍 Global Digital Gift Cards ($15–$100):';
      gcHeaderRow.appendChild(gcLabel);

      var gcRegionBadge = document.createElement('span');
      gcRegionBadge.className = 'region-pill-badge';
      gcRegionBadge.textContent = 'Instant eGift';
      gcHeaderRow.appendChild(gcRegionBadge);
      giftCardSection.appendChild(gcHeaderRow);

      // Price Tier Selector ($15, $25, $50, $100)
      var tierRow = document.createElement('div');
      tierRow.className = 'tier-chips-row';

      var partnerChipsRow = document.createElement('div');
      partnerChipsRow.className = 'chips-row giftcard-chips-row';

      function renderPartnerChips() {
        card.dataset.selectedAmount = String(selectedAmount);
        var tierBtns = tierRow.querySelectorAll('.tier-chip');
        for (var t = 0; t < tierBtns.length; t++) {
          if (Number(tierBtns[t].dataset.amount) === selectedAmount) {
            tierBtns[t].classList.add('active');
          } else {
            tierBtns[t].classList.remove('active');
          }
        }

        partnerChipsRow.innerHTML = '';
        digitalPartners.forEach(function (partner) {
          var url = (core && typeof core.buildPartnerUrl === 'function')
            ? core.buildPartnerUrl(partner.id, {
                amount: selectedAmount,
                surface: 'chrome_popup',
                occasion: occasionCategory || celebrationType,
                recipientName: recipientName
              })
            : '';
          if (!url) return;

          var isRecommended = partner.id === selectedBrandId;
          var pLink = document.createElement('a');
          pLink.href = url;
          pLink.setAttribute('href', url);
          pLink.target = '_blank';
          pLink.rel = 'noopener noreferrer';
          pLink.className = 'chip chip-giftcard' + (isRecommended ? ' chip-recommended' : '');
          pLink.dataset.partnerId = partner.id;
          pLink.dataset.amount = String(selectedAmount);
          pLink.style.textDecoration = 'none';
          pLink.textContent = partner.logoEmoji + ' ' + partner.name + ' ($' + selectedAmount + ')' + (isRecommended ? ' ★' : '');
          pLink.addEventListener('click', function (e) {
            e.stopPropagation();
          });
          partnerChipsRow.appendChild(pLink);
        });
      }

      standardAmounts.forEach(function (amt) {
        var tierBtn = document.createElement('button');
        tierBtn.type = 'button';
        tierBtn.className = 'tier-chip' + (amt === selectedAmount ? ' active' : '');
        tierBtn.dataset.amount = String(amt);
        tierBtn.textContent = '$' + amt;
        tierBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          selectedAmount = amt;
          renderPartnerChips();
        });
        tierRow.appendChild(tierBtn);
      });

      renderPartnerChips();
      giftCardSection.appendChild(tierRow);
      giftCardSection.appendChild(partnerChipsRow);
      card.appendChild(giftCardSection);
    }

    // --- SECTION 2: FLORISTONE FLOWERS ($89.95+, US & Canada) ---
    var bestsellers = core.getBestsellers ? core.getBestsellers(occasionCategory, 3) : [];
    if (bestsellers && bestsellers.length > 0) {
      var flowerSection = document.createElement('div');
      flowerSection.className = 'flowers-section';

      var flowerHeaderRow = document.createElement('div');
      flowerHeaderRow.className = 'giftcard-header-row';

      var flowerLabel = document.createElement('p');
      flowerLabel.className = 'section-label';
      flowerLabel.textContent = surfaceInfo.isNorthAmerica
        ? 'FloristOne Flowers ($89.95+):'
        : 'FloristOne Flowers (US & Canada only):';
      flowerHeaderRow.appendChild(flowerLabel);

      var floralRegionBadge = document.createElement('span');
      floralRegionBadge.className = 'region-pill-badge' + (surfaceInfo.isNorthAmerica ? '' : ' regional-only');
      floralRegionBadge.textContent = surfaceInfo.isNorthAmerica ? '🇺🇸🇨🇦 US & CA' : '⚠️ US & CA only';
      flowerHeaderRow.appendChild(floralRegionBadge);
      flowerSection.appendChild(flowerHeaderRow);

      var affiliateId = getConfiguredAffiliateId(core);
      var flowerRow = document.createElement('div');
      flowerRow.className = 'chips-row';
      bestsellers.forEach(function (b, index) {
        var slot = 'slot' + (index + 1);
        var rawCartUrl = (core && typeof core.getFloristOneCartUrl === 'function')
          ? core.getFloristOneCartUrl(b.id, {
              affiliateId: affiliateId,
              surface: 'ext_popup',
              occasion: celebrationType,
              slot: slot
            })
          : (core && typeof core.buildGiftUrl === 'function'
              ? core.buildGiftUrl(
                  b.id,
                  undefined,
                  'ext_popup__' + celebrationType + '__' + slot,
                  undefined,
                  affiliateId
                )
              : (b.cartUrl || ''));
        var cartUrl = normalizeHttpsUrl(rawCartUrl || b.cartUrl || '');
        var flowerBtn = document.createElement('a');
        flowerBtn.href = cartUrl;
        flowerBtn.setAttribute('href', cartUrl);
        flowerBtn.target = '_blank';
        flowerBtn.rel = 'noopener noreferrer';
        flowerBtn.className = 'chip';
        flowerBtn.style.textDecoration = 'none';
        flowerBtn.textContent = '💐 ' + b.name + ' ($' + b.price.toFixed(2) + ')';
        flowerBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var telemetry = getTelemetry();
          if (telemetry && typeof telemetry.logOutboundClick === 'function') {
            try {
              telemetry.logOutboundClick({
                surface: 'ext_popup',
                occasion: celebrationType,
                slot: slot,
                actionType: 'order',
                sku: b.id
              });
            } catch (_) {}
          }
        });
        flowerRow.appendChild(flowerBtn);
      });

      var browseUrl = normalizeHttpsUrl(core.getFloristOneBrowseUrl({
        surface: 'ext_popup',
        occasion: celebrationType,
        slot: 'browse',
        affiliateId: affiliateId
      }));
      var moreFlowerBtn = document.createElement('a');
      moreFlowerBtn.href = browseUrl;
      moreFlowerBtn.setAttribute('href', browseUrl);
      moreFlowerBtn.target = '_blank';
      moreFlowerBtn.rel = 'noopener noreferrer';
      moreFlowerBtn.className = 'chip chip-more';
      moreFlowerBtn.style.textDecoration = 'none';
      moreFlowerBtn.textContent = '🎁 Browse All Flowers (US & CA)';
      moreFlowerBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var telemetry = getTelemetry();
        if (telemetry && typeof telemetry.logOutboundClick === 'function') {
          try {
            telemetry.logOutboundClick({
              surface: 'ext_popup',
              occasion: celebrationType,
              slot: 'browse',
              actionType: 'browse',
              sku: null
            });
          } catch (_) {}
        }
      });
      flowerRow.appendChild(moreFlowerBtn);

      flowerSection.appendChild(flowerRow);
      card.appendChild(flowerSection);
    }

    container.appendChild(card);
    return card;
  }

  var PAGE_SIZE = 8;
  var currentLimit = PAGE_SIZE;
  var loadedCelebrations = [];
  var renderedCount = 0;
  var renderedCelebrationsRef = null;
  var isGoogleAuthorized = false;

  function renderCelebrationsPage(appendOnly) {
    var celebrationsList = document.getElementById('celebrationsList');
    var emptyState = document.getElementById('emptyState');
    var welcomeCard = document.getElementById('welcomeCard');
    var celebrationCount = document.getElementById('celebrationCount');
    var loadMoreContainer = document.getElementById('loadMoreContainer');
    var loadMoreBtn = document.getElementById('loadMoreBtn');

    if (celebrationCount) {
      celebrationCount.textContent = String((loadedCelebrations && loadedCelebrations.length) || 0);
    }

    if (!loadedCelebrations || loadedCelebrations.length === 0) {
      if (celebrationsList) celebrationsList.innerHTML = '';
      renderedCount = 0;
      renderedCelebrationsRef = loadedCelebrations || [];
      if (welcomeCard) {
        if (!isGoogleAuthorized) {
          welcomeCard.classList.remove('hidden');
        } else {
          welcomeCard.classList.add('hidden');
        }
      }
      if (emptyState) emptyState.classList.remove('hidden');
      if (loadMoreContainer) loadMoreContainer.classList.add('hidden');
      return;
    }

    var shouldAppend = Boolean(
      appendOnly &&
      celebrationsList &&
      celebrationsList.children &&
      celebrationsList.children.length === renderedCount
    );

    if (!shouldAppend) {
      if (celebrationsList) celebrationsList.innerHTML = '';
      renderedCount = 0;
    }

    if (welcomeCard) welcomeCard.classList.add('hidden');
    if (emptyState) emptyState.classList.add('hidden');

    var startIndex = shouldAppend ? renderedCount : 0;
    var toDisplay = loadedCelebrations.slice(startIndex, currentLimit);
    if (celebrationsList && toDisplay.length > 0) {
      if (typeof document.createDocumentFragment === 'function') {
        var fragment = document.createDocumentFragment();
        toDisplay.forEach(function (item) {
          renderCelebrationCard(item, fragment);
        });
        celebrationsList.appendChild(fragment);
      } else {
        toDisplay.forEach(function (item) {
          renderCelebrationCard(item, celebrationsList);
        });
      }
    }

    renderedCount = startIndex + toDisplay.length;
    renderedCelebrationsRef = loadedCelebrations;

    if (loadMoreContainer && loadMoreBtn) {
      if (loadedCelebrations.length > currentLimit) {
        var remaining = loadedCelebrations.length - currentLimit;
        var nextCount = Math.min(PAGE_SIZE, remaining);
        loadMoreBtn.textContent = '📅 Load More Celebrations (+' + nextCount + ' of ' + remaining + ')';
        loadMoreContainer.classList.remove('hidden');
      } else {
        loadMoreContainer.classList.add('hidden');
      }
    }
  }

  async function refreshCelebrations(customFetcher, forceRefresh) {
    var storage = getStorage();
    var statusPill = document.getElementById('statusPill');
    var loadingIndicator = document.getElementById('loadingIndicator');

    // Only show loading indicator if we don't already have data displayed
    if (loadingIndicator && loadedCelebrations.length === 0) {
      loadingIndicator.classList.remove('hidden');
    }

    var result = await storage.loadCelebrations(customFetcher, forceRefresh);

    if (statusPill) {
      if (result.celebrations && result.celebrations.length > 0) {
        statusPill.textContent = '● Calendar Ready';
        statusPill.className = 'status-pill connected';
        statusPill.title = 'Active calendar events loaded';
      } else {
        statusPill.textContent = '● Ready to Sync';
        statusPill.className = 'status-pill connected';
        statusPill.title = 'Click Sync to scan your Google Calendar';
      }
    }

    if (loadingIndicator) loadingIndicator.classList.add('hidden');

    var nextCelebrations = result.celebrations || [];
    loadedCelebrations = nextCelebrations;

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

    if (!hasRenderedSameList) {
      renderCelebrationsPage();
    }

    return result;
  }

  async function savePopupSettings() {
    var storage = getStorage();
    var feedbackBox = document.getElementById('connectionFeedback');

    var r14 = document.getElementById('remind14d');
    var r7 = document.getElementById('remind7d');
    var r3 = document.getElementById('remind3d');
    var r1 = document.getElementById('remind1d');

    var reminders = [];
    if (r14 && r14.checked) reminders.push(14);
    if (r7 && r7.checked) reminders.push(7);
    if (r3 && r3.checked) reminders.push(3);
    if (r1 && r1.checked) reminders.push(1);

    if (reminders.length === 0) {
      reminders = [7, 3]; // fallback to defaults if none checked
    }

    var settingsUpdate = {
      reminders: reminders
    };

    var gchatInput = document.getElementById('gchatWebhookInput');
    if (gchatInput) {
      settingsUpdate.gchatWebhookUrl = gchatInput.value.trim();
    }

    var gasUrlInput = document.getElementById('gasWebAppUrlInput');
    if (gasUrlInput) {
      settingsUpdate.gasWebAppUrl = gasUrlInput.value.trim();
    }

    var gasTokenInput = document.getElementById('gasApiTokenInput');
    if (gasTokenInput) {
      settingsUpdate.gasApiToken = gasTokenInput.value.trim();
    }

    var tokenInput = document.getElementById('telemetryAuthTokenInput');
    if (tokenInput) {
      settingsUpdate.telemetryAuthToken = tokenInput.value.trim();
    }

    await storage.saveSettings(settingsUpdate);

    if (feedbackBox) {
      feedbackBox.className = 'feedback-box success';
      feedbackBox.style.display = 'block';
      feedbackBox.textContent = '✓ Reminder settings saved successfully.';
      setTimeout(function () {
        if (feedbackBox) feedbackBox.style.display = 'none';
      }, 3000);
    }
  }

  function setupDrawerEvents() {
    var settingsToggleBtn = document.getElementById('settingsToggleBtn');
    var closeSettingsBtn = document.getElementById('closeSettingsBtn');
    var settingsDrawer = document.getElementById('settingsDrawer');
    var saveSettingsBtn = document.getElementById('saveSettingsBtn');
    var loadMoreBtn = document.getElementById('loadMoreBtn');
    var exportDiagnosticsBtn = document.getElementById('exportDiagnosticsBtn');
    var testAlertBtn = document.getElementById('testAlertBtn');

    if (settingsToggleBtn && settingsDrawer) {
      settingsToggleBtn.addEventListener('click', function () {
        settingsDrawer.classList.toggle('hidden');
      });
    }

    var regionUSBtn = document.getElementById('regionUSBtn');
    var regionGlobalBtn = document.getElementById('regionGlobalBtn');
    if (regionUSBtn) {
      regionUSBtn.addEventListener('click', function () {
        setRegion('US');
      });
    }
    if (regionGlobalBtn) {
      regionGlobalBtn.addEventListener('click', function () {
        setRegion('GLOBAL');
      });
    }
    updateRegionToggleButtons();

    if (closeSettingsBtn && settingsDrawer) {
      closeSettingsBtn.addEventListener('click', function () {
        settingsDrawer.classList.add('hidden');
      });
    }

    if (saveSettingsBtn) {
      saveSettingsBtn.addEventListener('click', function () {
        savePopupSettings();
      });
    }

    if (exportDiagnosticsBtn) {
      exportDiagnosticsBtn.addEventListener('click', async function () {
        try {
          var telemetry = (typeof AutoGifterTelemetry !== 'undefined') ? AutoGifterTelemetry : null;
          if (!telemetry && typeof require !== 'undefined') {
            try { telemetry = require('../core/telemetry.js'); } catch (_) {}
          }
          if (telemetry && telemetry.exportDiagnosticsJson) {
            var jsonStr = await telemetry.exportDiagnosticsJson();
            var blob = new Blob([jsonStr], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'autogifter-diagnostics-' + new Date().toISOString().slice(0, 10) + '.json';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
          }
        } catch (e) {
          console.warn('Diagnostics export error:', e);
        }
      });
    }

    if (testAlertBtn) {
      testAlertBtn.addEventListener('click', async function () {
        var gchatInput = document.getElementById('gchatWebhookInput');
        var webhookUrl = gchatInput ? gchatInput.value.trim() : '';
        var feedbackBox = document.getElementById('connectionFeedback');

        if (!webhookUrl) {
          if (feedbackBox) {
            feedbackBox.className = 'feedback-box error';
            feedbackBox.style.display = 'block';
            feedbackBox.textContent = 'Please enter a Google Chat Webhook URL first.';
          }
          return;
        }

        testAlertBtn.disabled = true;
        testAlertBtn.textContent = '⏳ Sending...';

        try {
          var storage = getStorage();
          var settings = await storage.getSettings();
          var gasUrl = settings.gasWebAppUrl;
          var gasApiToken = settings.gasApiToken;

          if (gasUrl) {
            var gasTokenInput = document.getElementById('gasApiTokenInput');
            var tokenInput = document.getElementById('telemetryAuthTokenInput');
            var authToken = (gasTokenInput && gasTokenInput.value.trim())
              || gasApiToken
              || (tokenInput && tokenInput.value.trim())
              || settings.telemetryAuthToken
              || '';
            if (!authToken) {
              if (feedbackBox) {
                feedbackBox.className = 'feedback-box error';
                feedbackBox.style.display = 'block';
                feedbackBox.textContent = 'Please configure your Apps Script API token before sending a test alert.';
              }
              return;
            }
            var res = await fetch(gasUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'test_alert', url: webhookUrl, token: authToken })
            });
            var data = await res.json();
            if (feedbackBox) {
              feedbackBox.className = data.status === 'ok' ? 'feedback-box success' : 'feedback-box error';
              feedbackBox.style.display = 'block';
              feedbackBox.textContent = data.status === 'ok'
                ? (data.message || 'Alert sent to Google Chat!')
                : (data.message || data.error || 'Failed to send test alert.');
            }
          } else {
            if (!/^https:\/\//i.test(webhookUrl)) {
              if (feedbackBox) {
                feedbackBox.className = 'feedback-box error';
                feedbackBox.style.display = 'block';
                feedbackBox.textContent = 'Webhook URL must use HTTPS.';
              }
              return;
            }
            var directRes = await fetch(webhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json; charset=UTF-8' },
              body: JSON.stringify({
                text: '🚨 Auto-Gifter Extension Test Alert delivered directly to Google Chat!'
              })
            });
            if (feedbackBox) {
              var ok = Boolean(directRes && (directRes.ok || (typeof directRes.status === 'number' && directRes.status >= 200 && directRes.status < 300)));
              feedbackBox.className = ok ? 'feedback-box success' : 'feedback-box error';
              feedbackBox.style.display = 'block';
              feedbackBox.textContent = ok
                ? '✓ Direct test alert sent to Google Chat!'
                : 'Failed to deliver direct test alert (HTTP ' + (directRes && directRes.status ? directRes.status : 'error') + ').';
            }
          }
        } catch (err) {
          if (feedbackBox) {
            feedbackBox.className = 'feedback-box error';
            feedbackBox.style.display = 'block';
            feedbackBox.textContent = 'Failed to send alert: ' + (err.message || err);
          }
        } finally {
          testAlertBtn.disabled = false;
          testAlertBtn.textContent = '🚨 Test Alert';
        }
      });
    }

    if (loadMoreBtn) {
      loadMoreBtn.addEventListener('click', function () {
        currentLimit += PAGE_SIZE;
        renderCelebrationsPage(true);
      });
    }

    var connectCalendarBtn = document.getElementById('connectCalendarBtn');
    if (connectCalendarBtn) {
      connectCalendarBtn.addEventListener('click', function () {
        handleSyncAllEvents(true, true);
      });
    }

    var syncAllEventsBtn = document.getElementById('syncAllEventsBtn');
    if (syncAllEventsBtn && !syncAllEventsBtn.dataset.syncBound) {
      syncAllEventsBtn.dataset.syncBound = 'true';
      syncAllEventsBtn.addEventListener('click', function () {
        handleSyncAllEvents(true, true);
      });
    }
  }

  function updateSyncProgress(pct, statusText) {
    var container = document.getElementById('syncProgressContainer');
    var bar = document.getElementById('syncProgressBar');
    var pctElem = document.getElementById('syncProgressPercent');
    var statusElem = document.getElementById('syncProgressStatus');

    if (container && container.classList.contains('hidden')) {
      container.classList.remove('hidden');
    }
    if (bar) bar.style.width = Math.min(100, Math.max(0, pct)) + '%';
    if (pctElem) pctElem.textContent = Math.round(pct) + '%';
    if (statusElem && statusText) statusElem.textContent = statusText;
  }

  function hideSyncProgress() {
    var container = document.getElementById('syncProgressContainer');
    if (container) {
      container.classList.add('hidden');
    }
  }

  async function handleSyncAllEvents(isInteractive, shouldOpenCalendar) {
    var storage = getStorage();
    var syncBtn = document.getElementById('syncAllEventsBtn');
    var connectBtn = document.getElementById('connectCalendarBtn');
    var syncFeedback = document.getElementById('syncFeedback');

    var interactive = isInteractive !== false;
    var openCal = shouldOpenCalendar !== false;

    if (syncFeedback) {
      syncFeedback.className = 'sync-feedback info';
      syncFeedback.textContent = '⏳ Calendar sync in progress...';
      syncFeedback.classList.remove('hidden');
    }
    if (syncBtn) syncBtn.disabled = true;
    if (connectBtn) connectBtn.disabled = true;

    // Start animated progress
    var currentPct = 5;
    updateSyncProgress(currentPct, '🔍 Scanning Google Calendar (30 days)...');

    var progressInterval = setInterval(function () {
      if (currentPct < 30) {
        currentPct += 4;
        updateSyncProgress(currentPct, '🔍 Scanning Google Calendar (30 days)...');
      } else if (currentPct < 65) {
        currentPct += 3;
        updateSyncProgress(currentPct, '🌸 Matching celebrations & birthdays...');
      } else if (currentPct < 92) {
        currentPct += 1.5;
        updateSyncProgress(currentPct, '⏰ Applying reminder alerts & gift links...');
      }
    }, 400);

    try {
      var res = await storage.syncAllCelebrations(30, {
        interactive: interactive,
        force: interactive,
        openCalendar: openCal
      });

      clearInterval(progressInterval);

      if (res && res.ok) {
        isGoogleAuthorized = true;
        try {
          await storage.saveSettings({ hasConnectedCalendar: true });
        } catch (_) {}
        updateSyncProgress(100, '✨ Sync complete!');
        var syncEvents = (res.data && res.data.sync && res.data.sync.events) || [];
        var enrichedCount = (res.data && res.data.sync && res.data.sync.enriched) || syncEvents.length;
        loadedCelebrations = syncEvents;
        renderCelebrationsPage();

        var statusPill = document.getElementById('statusPill');
        if (statusPill) {
          if (syncEvents.length > 0) {
            statusPill.textContent = '● Calendar Ready';
            statusPill.className = 'status-pill connected';
            statusPill.title = 'Active calendar events loaded';
          } else {
            statusPill.textContent = '● Ready to Sync';
            statusPill.className = 'status-pill connected';
            statusPill.title = 'Click Sync to scan your Google Calendar';
          }
        }

        if (syncFeedback) {
          syncFeedback.className = 'sync-feedback success';
          if (enrichedCount > 0) {
            syncFeedback.textContent = '✓ Synced! ' + enrichedCount + ' celebration(s) found in Google Calendar.';
          } else {
            syncFeedback.textContent = '✓ Scan complete: No upcoming celebration events found in open Google Calendar tabs.';
          }
        }
        setTimeout(hideSyncProgress, 2500);
      } else {
        clearInterval(progressInterval);
        hideSyncProgress();
        var syncErrText = (res && res.error) || 'Make sure Google Calendar is open in a tab.';
        if (syncFeedback) {
          syncFeedback.className = 'sync-feedback error';
          syncFeedback.textContent = 'Sync issue: ' + syncErrText;
        }
      }
    } catch (err) {
      clearInterval(progressInterval);
      hideSyncProgress();
      var caughtErrText = err.message || String(err);
      if (syncFeedback) {
        syncFeedback.className = 'sync-feedback error';
        syncFeedback.textContent = 'Error: ' + caughtErrText;
      }
    } finally {
      clearInterval(progressInterval);
      if (syncBtn) syncBtn.disabled = false;
      if (connectBtn) connectBtn.disabled = false;
    }
  }

  async function init() {
    var storage = getStorage();

    // 1. Instant 0ms synchronous render from cache
    var fastCached = storage.getCachedCelebrations();
    if (Array.isArray(fastCached) && fastCached.length > 0) {
      loadedCelebrations = fastCached;
      renderCelebrationsPage();
    }

    var settings = await storage.getSettings();
    currentSettings = settings;

    var browseAllFlowersBtn = document.getElementById('browseAllFlowersBtn');
    if (browseAllFlowersBtn) {
      var core = getCoreEngine();
      var headerBrowseUrl = normalizeHttpsUrl(core.getFloristOneBrowseUrl({
        surface: 'ext_popup',
        occasion: 'all',
        slot: 'browse',
        affiliateId: getConfiguredAffiliateId(core)
      }));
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
                occasion: 'all',
                slot: 'browse',
                actionType: 'browse',
                sku: null
              });
            } catch (_) {}
          }
        });
      }
    }

    // Populate reminder checkboxes
    var reminders = Array.isArray(settings.reminders) ? settings.reminders : [7, 3];
    var r14 = document.getElementById('remind14d');
    var r7 = document.getElementById('remind7d');
    var r3 = document.getElementById('remind3d');
    var r1 = document.getElementById('remind1d');

    if (r14) r14.checked = reminders.indexOf(14) !== -1;
    if (r7) r7.checked = reminders.indexOf(7) !== -1;
    if (r3) r3.checked = reminders.indexOf(3) !== -1;
    if (r1) r1.checked = reminders.indexOf(1) !== -1;

    var gchatInput = document.getElementById('gchatWebhookInput');
    if (gchatInput && settings.gchatWebhookUrl) {
      gchatInput.value = settings.gchatWebhookUrl;
    }

    var gasUrlInput = document.getElementById('gasWebAppUrlInput');
    if (gasUrlInput && settings.gasWebAppUrl) {
      gasUrlInput.value = settings.gasWebAppUrl;
    }

    var gasTokenInput = document.getElementById('gasApiTokenInput');
    if (gasTokenInput && settings.gasApiToken) {
      gasTokenInput.value = settings.gasApiToken;
    }

    var tokenInput = document.getElementById('telemetryAuthTokenInput');
    if (tokenInput && settings.telemetryAuthToken) {
      tokenInput.value = settings.telemetryAuthToken;
    }

    setupDrawerEvents();

    // Check if user previously connected calendar
    var hasConnected = !!(settings && settings.hasConnectedCalendar);
    isGoogleAuthorized = hasConnected;

    await refreshCelebrations();

    // If previously connected and empty, auto-sync silently without requiring another click
    if (hasConnected && (!loadedCelebrations || loadedCelebrations.length === 0)) {
      handleSyncAllEvents(false, false);
    }
  }

  // Real-time synchronization when background service worker completes a sync
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, areaName) {
      if (areaName === 'local') {
        var changeEntry = changes.autogifter_cached_celebrations || changes.cachedCelebrations;
        if (changeEntry && Array.isArray(changeEntry.newValue)) {
          loadedCelebrations = changeEntry.newValue;
          renderCelebrationsPage();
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
    refreshCelebrations: refreshCelebrations,
    handleSyncAllEvents: handleSyncAllEvents,
    savePopupSettings: savePopupSettings,
    renderCelebrationCard: renderCelebrationCard,
    renderCelebrationsPage: renderCelebrationsPage,
    formatCelebrationTypeBadge: formatCelebrationTypeBadge
  };
});
