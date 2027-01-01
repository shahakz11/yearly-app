/**
 * Shared greeting composer, 1-tap share bar, clipboard handler, and inline
 * recipient profile (interest tags + debounced notes + external sync) UI
 * factory for Chrome Extension MV3 content and popup surfaces.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var uiModule = factory();
    root.AutoGifterGreetingShareProfileUI = uiModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterGreetingShareProfileUI = uiModule;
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

    var GREETING_TONES = ['warm', 'fun', 'formal'];
    var TONE_LABELS = { warm: 'Warm', fun: 'Fun', formal: 'Formal' };
    var RELATIONSHIP_OPTIONS = [
      { value: 'friend', label: 'Friend' },
      { value: 'family', label: 'Family' },
      { value: 'partner', label: 'Partner' },
      { value: 'colleague', label: 'Colleague' },
      { value: 'client', label: 'Client' },
    ];
    var VALID_RELATIONSHIPS = RELATIONSHIP_OPTIONS.map(function (o) {
      return o.value;
    });

    var DEFAULT_MAX_NOTE_LENGTH = 300;
    var DEFAULT_MAX_PROFILE_TAGS = 10;
    var DEFAULT_MAX_TAG_LENGTH = 40;
    var DEFAULT_MAX_GIFT_IDEAS = 10;
    var DEFAULT_MAX_GIFT_IDEA_NAME_LENGTH = 100;
    var DEFAULT_MAX_GIFT_IDEA_NOTE_LENGTH = 120;
    var DEFAULT_MAX_GIFT_URL_LENGTH = 200;
    var VALID_GIFT_IDEA_STATUSES = ['idea', 'planned', 'ordered'];
    var TARGET_BUDGET_PRESETS = [
      { value: 'under_30', label: 'Under $30' },
      { value: 'under_60', label: 'Under $60' },
      { value: '80_plus', label: '$80+' },
    ];
    var VALID_TARGET_BUDGET_TIERS = ['under_30', 'under_60', '80_plus'];
    var MAX_SHIPPING_STREET_LENGTH = 100;
    var MAX_SHIPPING_UNIT_LENGTH = 30;
    var MAX_SHIPPING_CITY_LENGTH = 60;
    var MAX_SHIPPING_STATE_LENGTH = 30;
    var MAX_SHIPPING_POSTAL_LENGTH = 16;
    var MAX_RECIPIENT_PHONE_LENGTH = 30;
    var DEFAULT_NOTES_DEBOUNCE_MS = 400;
    var claimLinkInputIdCounter = 0;
    var deliveryInputIdCounter = 0;
    var DEFAULT_COPY_RESET_MS = 1500;
    var DEFAULT_SHARE_HINT =
      'Copy, WhatsApp & Email share the greeting until you paste a gift link';
    var COPY_ERROR_HINT = 'Could not copy — copy manually from the box above';
    var CHECKOUT_COPY_ERROR_HINT =
      'Could not copy — copy manually from Delivery Details or Greeting';

    function cleanShippingText(val, maxLen) {
      if (val === null || val === undefined) return '';
      var str = String(val);
      var out = '';
      for (var i = 0; i < str.length; i++) {
        var c = str.charCodeAt(i);
        out += c < 32 || c === 127 ? ' ' : str.charAt(i);
      }
      return out.replace(/\s+/g, ' ').trim().slice(0, maxLen).trim();
    }

    function normalizeShippingAddressState(rawAddr, fallbackZip) {
      var src = rawAddr && typeof rawAddr === 'object' ? rawAddr : {};
      var street = cleanShippingText(src.street, MAX_SHIPPING_STREET_LENGTH);
      var unit = cleanShippingText(src.unit, MAX_SHIPPING_UNIT_LENGTH);
      var city = cleanShippingText(src.city, MAX_SHIPPING_CITY_LENGTH);
      var state = cleanShippingText(src.state, MAX_SHIPPING_STATE_LENGTH);
      var postalCode = cleanShippingText(
        src.postalCode !== undefined && src.postalCode !== '' ? src.postalCode : fallbackZip,
        MAX_SHIPPING_POSTAL_LENGTH
      );
      return {
        street: street,
        unit: unit,
        city: city,
        state: state,
        postalCode: postalCode,
      };
    }

    function toPersistedShippingAddress(addr) {
      if (!addr || typeof addr !== 'object') return null;
      var street = cleanShippingText(addr.street, MAX_SHIPPING_STREET_LENGTH);
      var unit = cleanShippingText(addr.unit, MAX_SHIPPING_UNIT_LENGTH);
      var city = cleanShippingText(addr.city, MAX_SHIPPING_CITY_LENGTH);
      var state = cleanShippingText(addr.state, MAX_SHIPPING_STATE_LENGTH);
      var postalCode = cleanShippingText(addr.postalCode, MAX_SHIPPING_POSTAL_LENGTH);
      if (!street && !unit && !city && !state && !postalCode) return null;
      return {
        street: street,
        unit: unit,
        city: city,
        state: state,
        postalCode: postalCode,
      };
    }

    function hasShippingDetails(rawAddr, rawPhone) {
      var phone = cleanShippingText(rawPhone, MAX_RECIPIENT_PHONE_LENGTH);
      if (phone) return true;
      return Boolean(toPersistedShippingAddress(rawAddr));
    }

    function formatShippingAddressForCopy(rawAddr) {
      if (!rawAddr || typeof rawAddr !== 'object') return '';
      var street = cleanShippingText(rawAddr.street, MAX_SHIPPING_STREET_LENGTH);
      var unit = cleanShippingText(rawAddr.unit, MAX_SHIPPING_UNIT_LENGTH);
      var city = cleanShippingText(rawAddr.city, MAX_SHIPPING_CITY_LENGTH);
      var state = cleanShippingText(rawAddr.state, MAX_SHIPPING_STATE_LENGTH);
      var postalCode = cleanShippingText(rawAddr.postalCode, MAX_SHIPPING_POSTAL_LENGTH);
      var line1 = street && unit ? street + ', ' + unit : street || unit;
      var cityState = city && state ? city + ', ' + state : city || state;
      var line2 = cityState && postalCode ? cityState + ' ' + postalCode : cityState || postalCode;
      if (line1 && line2) return line1 + '\n' + line2;
      return line1 || line2 || '';
    }

    function createCheckoutCopyBar(options) {
      var opts = options || {};
      var classes = opts.classes || {};
      var renderIconText = typeof opts.renderIconText === 'function' ? opts.renderIconText : null;
      var copyResetMs =
        typeof opts.copyResetMs === 'number' ? opts.copyResetMs : DEFAULT_COPY_RESET_MS;
      var onCopyAnnounce = typeof opts.onCopyAnnounce === 'function' ? opts.onCopyAnnounce : null;
      var getShippingAddress =
        typeof opts.getShippingAddress === 'function' ? opts.getShippingAddress : null;
      var getRecipientPhone =
        typeof opts.getRecipientPhone === 'function' ? opts.getRecipientPhone : null;
      var getCardNote = typeof opts.getCardNote === 'function' ? opts.getCardNote : null;
      var titleText = opts.titleText || 'Ready for FloristOne Checkout';

      function setBtnLabel(el, icon, text) {
        if (renderIconText) {
          renderIconText(el, icon, text);
        } else {
          el.textContent = icon ? icon + ' ' + text : text;
        }
      }

      var container = document.createElement('div');
      container.className = classes.container || 'autogifter-checkout-copy-bar';
      container.setAttribute('role', 'region');
      container.setAttribute('aria-label', titleText);

      var header = document.createElement('div');
      header.className = classes.header || 'autogifter-checkout-copy-header';
      var titleEl = document.createElement('span');
      titleEl.className = classes.title || 'autogifter-checkout-copy-title';
      titleEl.textContent = titleText;
      header.appendChild(titleEl);

      var actionsRow = document.createElement('div');
      actionsRow.className = classes.actions || 'autogifter-checkout-copy-actions';

      var errorHint = document.createElement('p');
      errorHint.className = (classes.error || 'autogifter-checkout-copy-error') + ' hidden';
      errorHint.setAttribute('role', 'status');
      errorHint.setAttribute('aria-live', 'polite');

      var currentData = {
        addressText: '',
        phoneText: '',
        cardNoteText: '',
      };
      var resetTimers = {
        address: null,
        phone: null,
        cardNote: null,
      };

      function showBarCopyError(btn, fieldKey, defaultLabel) {
        if (resetTimers[fieldKey]) {
          clearTimeout(resetTimers[fieldKey]);
          resetTimers[fieldKey] = null;
        }
        setBtnLabel(btn, '📋', defaultLabel);
        btn.classList.remove('copied');
        errorHint.textContent = CHECKOUT_COPY_ERROR_HINT;
        errorHint.classList.remove('hidden');
        if (onCopyAnnounce) {
          onCopyAnnounce(CHECKOUT_COPY_ERROR_HINT);
        }
      }

      function buildCopyButton(fieldKey, defaultLabel, announcement, missingHint) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = classes.button || 'autogifter-checkout-copy-btn';
        btn.dataset.copyField = fieldKey;
        setBtnLabel(btn, '📋', defaultLabel);
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          sync();
          var textToCopy =
            fieldKey === 'address'
              ? currentData.addressText
              : fieldKey === 'phone'
                ? currentData.phoneText
                : currentData.cardNoteText;
          if (!textToCopy) {
            errorHint.textContent = missingHint;
            errorHint.classList.remove('hidden');
            return;
          }
          if (
            typeof navigator === 'undefined' ||
            !navigator.clipboard ||
            typeof navigator.clipboard.writeText !== 'function'
          ) {
            showBarCopyError(btn, fieldKey, defaultLabel);
            return;
          }
          try {
            Promise.resolve(navigator.clipboard.writeText(textToCopy)).then(
              function () {
                errorHint.textContent = '';
                errorHint.classList.add('hidden');
                if (resetTimers[fieldKey]) {
                  clearTimeout(resetTimers[fieldKey]);
                }
                setBtnLabel(btn, '✓', 'Copied!');
                btn.classList.add('copied');
                if (onCopyAnnounce) {
                  onCopyAnnounce(announcement);
                }
                resetTimers[fieldKey] = setTimeout(function () {
                  setBtnLabel(btn, '📋', defaultLabel);
                  btn.classList.remove('copied');
                  resetTimers[fieldKey] = null;
                }, copyResetMs);
              },
              function () {
                showBarCopyError(btn, fieldKey, defaultLabel);
              }
            );
          } catch (_) {
            showBarCopyError(btn, fieldKey, defaultLabel);
          }
        });
        return btn;
      }

      var copyAddressBtn = buildCopyButton(
        'address',
        'Copy Address',
        'Shipping address copied to clipboard',
        'Add a street address in Delivery Details to copy'
      );
      var copyPhoneBtn = buildCopyButton(
        'phone',
        'Copy Phone',
        'Recipient phone copied to clipboard',
        'Add a phone number in Delivery Details to copy'
      );
      var copyCardNoteBtn = buildCopyButton(
        'cardNote',
        'Copy Card Note',
        'Card note copied to clipboard',
        'Write a greeting message to copy as your card note'
      );

      actionsRow.appendChild(copyAddressBtn);
      actionsRow.appendChild(copyPhoneBtn);
      actionsRow.appendChild(copyCardNoteBtn);

      container.appendChild(header);
      container.appendChild(actionsRow);
      container.appendChild(errorHint);

      function sync(overrideData) {
        var addrSource =
          overrideData && overrideData.shippingAddress !== undefined
            ? overrideData.shippingAddress
            : getShippingAddress
              ? getShippingAddress()
              : null;
        var phoneSource =
          overrideData && overrideData.recipientPhone !== undefined
            ? overrideData.recipientPhone
            : getRecipientPhone
              ? getRecipientPhone()
              : '';
        var noteSource =
          overrideData && overrideData.cardNote !== undefined
            ? overrideData.cardNote
            : getCardNote
              ? getCardNote()
              : '';

        currentData.addressText = formatShippingAddressForCopy(addrSource);
        currentData.phoneText = cleanShippingText(phoneSource, MAX_RECIPIENT_PHONE_LENGTH);
        currentData.cardNoteText = String(noteSource || '').trim();

        copyAddressBtn.disabled = !currentData.addressText;
        copyAddressBtn.title = currentData.addressText
          ? 'Copy shipping address'
          : 'Add a street address in Delivery Details to copy';
        copyPhoneBtn.disabled = !currentData.phoneText;
        copyPhoneBtn.title = currentData.phoneText
          ? 'Copy recipient phone'
          : 'Add a phone number in Delivery Details to copy';
        copyCardNoteBtn.disabled = !currentData.cardNoteText;
        copyCardNoteBtn.title = currentData.cardNoteText
          ? 'Copy greeting as FloristOne card note'
          : 'Write a greeting message to copy';
      }

      sync();

      return {
        element: container,
        elements: {
          container: container,
          header: header,
          title: titleEl,
          actionsRow: actionsRow,
          copyAddressBtn: copyAddressBtn,
          copyPhoneBtn: copyPhoneBtn,
          copyCardNoteBtn: copyCardNoteBtn,
          errorHint: errorHint,
        },
        sync: sync,
      };
    }

    function buildEmailSubject(celebrationType, recipientName) {
      return celebrationType === 'sympathy'
        ? 'Thinking of you, ' + recipientName
        : celebrationType === 'get_well'
          ? 'Get Well Soon, ' + recipientName
          : celebrationType === 'thank_you'
            ? 'Thank You, ' + recipientName + '!'
            : celebrationType === 'memorial_day'
              ? 'Memorial Day Wishes, ' + recipientName
              : celebrationType === 'birthday'
                ? 'Happy Birthday, ' + recipientName + '!'
                : 'Happy ' +
                  (celebrationType === 'anniversary' ? 'Anniversary' : 'Celebration') +
                  ', ' +
                  recipientName +
                  '!';
    }

    function buildFallbackShareState(greeting, emailSubject) {
      var trimmed = String(greeting || '').trim();
      return {
        state: 'empty',
        checked: false,
        disabled: true,
        badgeText: 'Greeting only',
        isGreetingOnly: true,
        hintText: DEFAULT_SHARE_HINT,
        isError: false,
        giftContext: {
          giftLink: '',
          brandName: undefined,
          amount: undefined,
          source: 'none',
        },
        copyText: trimmed,
        whatsappUrl: 'https://api.whatsapp.com/send?text=' + encodeURIComponent(trimmed),
        emailUrl:
          'mailto:?subject=' +
          encodeURIComponent(emailSubject) +
          '&body=' +
          encodeURIComponent(trimmed),
      };
    }

    function resolveDefaultA11yHelpers() {
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterA11yHelpers) {
        return globalThis.AutoGifterA11yHelpers;
      }
      if (typeof window !== 'undefined' && window.AutoGifterA11yHelpers) {
        return window.AutoGifterA11yHelpers;
      }
      return null;
    }

    function fallbackSanitizeHttpsUrl(url, maxLen) {
      if (url === null || url === undefined) return '';
      var trimmed = String(url).trim();
      if (!trimmed) return '';
      var limit = typeof maxLen === 'number' && maxLen > 0 ? maxLen : DEFAULT_MAX_GIFT_URL_LENGTH;
      if (trimmed.length > limit) {
        trimmed = trimmed.slice(0, limit);
      }
      if (!/^https:\/\//i.test(trimmed)) return '';
      try {
        var parsed = new URL(trimmed);
        if (
          parsed.protocol !== 'https:' ||
          !parsed.hostname ||
          parsed.hostname.indexOf('.') === -1
        ) {
          return '';
        }
        return trimmed;
      } catch (_) {
        if (/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(trimmed)) {
          return trimmed;
        }
        return '';
      }
    }

    function extractDisplayDomain(httpsUrl) {
      if (!httpsUrl) return '';
      try {
        return new URL(httpsUrl).hostname.replace(/^www\./i, '');
      } catch (_) {
        return String(httpsUrl)
          .replace(/^https?:\/\//i, '')
          .split('/')[0]
          .replace(/^www\./i, '');
      }
    }

    function formatIdeaPrice(price) {
      if (typeof price !== 'number' || !isFinite(price) || price <= 0) return '';
      return '$' + (Math.floor(price) === price ? String(price) : price.toFixed(2));
    }

    function sanitizeLocalTargetBudget(raw) {
      if (raw === null || raw === undefined || raw === '') return null;
      if (typeof raw === 'number') {
        if (!isFinite(raw) || raw <= 0 || raw > 100000) return null;
        return Math.round(raw * 100) / 100;
      }
      if (typeof raw === 'string') {
        var trimmed = raw.trim().toLowerCase();
        if (!trimmed || trimmed === 'all' || trimmed === 'none') return null;
        if (VALID_TARGET_BUDGET_TIERS.indexOf(trimmed) !== -1) return trimmed;
        if (trimmed === 'under $30' || trimmed === '<$30') return 'under_30';
        if (trimmed === 'under $60' || trimmed === '<$60') return 'under_60';
        if (trimmed === '$80+' || trimmed === '80+') return '80_plus';
        var numericStr = trimmed.replace(/[$,\s]/g, '');
        if (/^\d+(?:\.\d{1,2})?$/.test(numericStr)) {
          var num = Number(numericStr);
          if (isFinite(num) && num > 0 && num <= 100000) {
            return Math.round(num * 100) / 100;
          }
        }
      }
      return null;
    }

    function createGreetingShareProfileUI(options) {
      var opts = options || {};
      var core = opts.core || null;
      var recipientName = opts.recipientName || 'Friend';
      var recipientKey = opts.recipientKey || '';
      var celebrationType = opts.celebrationType || 'birthday';
      var milestoneNumber = opts.milestoneNumber;
      var initialProfile = opts.initialProfile || null;
      var classes = opts.classes || {};

      var maxNoteLength =
        typeof opts.maxNoteLength === 'number' ? opts.maxNoteLength : DEFAULT_MAX_NOTE_LENGTH;
      var maxProfileTags =
        typeof opts.maxProfileTags === 'number' ? opts.maxProfileTags : DEFAULT_MAX_PROFILE_TAGS;
      var maxTagLength =
        typeof opts.maxTagLength === 'number' ? opts.maxTagLength : DEFAULT_MAX_TAG_LENGTH;
      var maxGiftIdeas =
        typeof opts.maxGiftIdeas === 'number' ? opts.maxGiftIdeas : DEFAULT_MAX_GIFT_IDEAS;
      var maxGiftIdeaNameLength =
        typeof opts.maxGiftIdeaNameLength === 'number'
          ? opts.maxGiftIdeaNameLength
          : DEFAULT_MAX_GIFT_IDEA_NAME_LENGTH;
      var maxGiftIdeaNoteLength =
        typeof opts.maxGiftIdeaNoteLength === 'number'
          ? opts.maxGiftIdeaNoteLength
          : DEFAULT_MAX_GIFT_IDEA_NOTE_LENGTH;
      var notesDebounceMs =
        typeof opts.notesDebounceMs === 'number' ? opts.notesDebounceMs : DEFAULT_NOTES_DEBOUNCE_MS;
      var copyResetMs =
        typeof opts.copyResetMs === 'number' ? opts.copyResetMs : DEFAULT_COPY_RESET_MS;

      var sanitizeHttpsUrl =
        typeof opts.sanitizeHttpsUrl === 'function'
          ? opts.sanitizeHttpsUrl
          : fallbackSanitizeHttpsUrl;
      var renderIconText = typeof opts.renderIconText === 'function' ? opts.renderIconText : null;
      var buildShareStateParams =
        typeof opts.buildShareStateParams === 'function' ? opts.buildShareStateParams : null;
      var onPersistProfile =
        typeof opts.onPersistProfile === 'function' ? opts.onPersistProfile : null;
      var onMarkGiftIdeaOrdered =
        typeof opts.onMarkGiftIdeaOrdered === 'function' ? opts.onMarkGiftIdeaOrdered : null;
      var onTargetBudgetChange =
        typeof opts.onTargetBudgetChange === 'function' ? opts.onTargetBudgetChange : null;
      var onDeliveryZipChange =
        typeof opts.onDeliveryZipChange === 'function' ? opts.onDeliveryZipChange : null;
      var onCheckoutDetailsChange =
        typeof opts.onCheckoutDetailsChange === 'function' ? opts.onCheckoutDetailsChange : null;
      var onCopyAnnounce = typeof opts.onCopyAnnounce === 'function' ? opts.onCopyAnnounce : null;
      var getActiveElement =
        typeof opts.getActiveElement === 'function'
          ? opts.getActiveElement
          : function () {
              return typeof document !== 'undefined' ? document.activeElement : null;
            };
      var getA11yHelpers =
        typeof opts.getA11yHelpers === 'function' ? opts.getA11yHelpers : resolveDefaultA11yHelpers;

      function setLabel(el, icon, text) {
        if (renderIconText) {
          renderIconText(el, icon, text);
        } else {
          el.textContent = icon ? icon + ' ' + text : text;
        }
      }

      var activeTone =
        initialProfile && GREETING_TONES.indexOf(initialProfile.tone) !== -1
          ? initialProfile.tone
          : GREETING_TONES[0];
      var toneIndex = GREETING_TONES.indexOf(activeTone);
      if (toneIndex === -1) toneIndex = 0;

      var activeRelationship =
        initialProfile && VALID_RELATIONSHIPS.indexOf(initialProfile.relationship) !== -1
          ? initialProfile.relationship
          : 'friend';

      var activeNotes =
        initialProfile && typeof initialProfile.notes === 'string'
          ? initialProfile.notes.slice(0, maxNoteLength)
          : '';

      function sanitizeLocalGiftIdea(raw, fallbackIdx) {
        if (!raw || typeof raw !== 'object') return null;
        var name =
          typeof raw.name === 'string'
            ? raw.name
                .replace(/[\r\n]+/g, ' ')
                .trim()
                .slice(0, maxGiftIdeaNameLength)
                .trim()
            : '';
        if (!name) return null;
        var rawId =
          typeof raw.id === 'string' || typeof raw.id === 'number'
            ? String(raw.id)
                .trim()
                .replace(/[^a-zA-Z0-9_-]/g, '')
                .slice(0, 48)
            : '';
        var id =
          rawId ||
          'idea-' +
            Date.now().toString(36) +
            '-' +
            (typeof fallbackIdx === 'number'
              ? fallbackIdx
              : Math.random().toString(36).slice(2, 6));
        var rawStatus = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';
        var status = VALID_GIFT_IDEA_STATUSES.indexOf(rawStatus) !== -1 ? rawStatus : 'idea';
        var item = {
          id: id,
          name: name,
          status: status,
          updatedAt:
            typeof raw.updatedAt === 'number' && isFinite(raw.updatedAt)
              ? raw.updatedAt
              : Date.now(),
        };
        var cleanUrl = sanitizeHttpsUrl(raw.url, DEFAULT_MAX_GIFT_URL_LENGTH);
        if (cleanUrl) item.url = cleanUrl;
        if (
          raw.estimatedPrice !== undefined &&
          raw.estimatedPrice !== null &&
          raw.estimatedPrice !== ''
        ) {
          var parsedPrice =
            typeof raw.estimatedPrice === 'number'
              ? raw.estimatedPrice
              : Number(String(raw.estimatedPrice).replace(/[$,\s]/g, ''));
          if (isFinite(parsedPrice) && parsedPrice > 0 && parsedPrice <= 100000) {
            item.estimatedPrice = Math.round(parsedPrice * 100) / 100;
          }
        }
        if (typeof raw.note === 'string') {
          var cleanNote = raw.note
            .replace(/[\r\n]+/g, ' ')
            .trim()
            .slice(0, maxGiftIdeaNoteLength)
            .trim();
          if (cleanNote) item.note = cleanNote;
        }
        return item;
      }

      function sanitizeLocalGiftIdeas(rawList) {
        if (!Array.isArray(rawList)) return [];
        var out = [];
        var seen = {};
        for (var i = 0; i < rawList.length && out.length < maxGiftIdeas; i++) {
          var item = sanitizeLocalGiftIdea(rawList[i], i);
          if (!item) continue;
          if (Object.prototype.hasOwnProperty.call(seen, item.id)) continue;
          seen[item.id] = true;
          out.push(item);
        }
        return out;
      }

      function cloneLocalGiftIdeas(list) {
        return list.map(function (item) {
          var copy = {
            id: item.id,
            name: item.name,
            status: item.status,
            updatedAt: item.updatedAt,
          };
          if (item.url) copy.url = item.url;
          if (typeof item.estimatedPrice === 'number' && isFinite(item.estimatedPrice)) {
            copy.estimatedPrice = item.estimatedPrice;
          }
          if (item.note) copy.note = item.note;
          return copy;
        });
      }

      var activeTags =
        initialProfile && Array.isArray(initialProfile.tags)
          ? initialProfile.tags.slice(0, maxProfileTags)
          : [];

      var activeGiftIdeas =
        initialProfile && Array.isArray(initialProfile.giftIdeas)
          ? sanitizeLocalGiftIdeas(initialProfile.giftIdeas)
          : [];

      var activeTargetBudget = initialProfile
        ? sanitizeLocalTargetBudget(initialProfile.targetBudget)
        : null;

      var editingIdeaId = null;
      var formSelectedStatus = 'planned';
      var activeShippingAddress = normalizeShippingAddressState(
        initialProfile && initialProfile.shippingAddress,
        initialProfile && initialProfile.deliveryZip
      );
      var activeRecipientPhone = cleanShippingText(
        initialProfile && initialProfile.recipientPhone,
        MAX_RECIPIENT_PHONE_LENGTH
      );
      var hasInitialShipping = hasShippingDetails(
        initialProfile && initialProfile.shippingAddress,
        initialProfile && initialProfile.recipientPhone
      );

      var includeGiftLink = true;
      var pastedClaimUrl = '';
      var hadValidClaimUrl = false;
      var copyResetTimer = null;
      var notesSaveTimer = null;
      var deliverySaveTimer = null;

      function generateCurrentGreeting() {
        if (core && typeof core.generateGreeting === 'function') {
          return core.generateGreeting({
            recipientName: recipientName,
            celebrationType: celebrationType,
            tone: activeTone,
            relationship: activeRelationship,
            milestoneNumber: milestoneNumber,
          });
        }
        return 'Happy ' + celebrationType + ', ' + recipientName + '! 🎉';
      }

      function getProfileState() {
        var persistedAddr = toPersistedShippingAddress(activeShippingAddress);
        return {
          tone: activeTone,
          relationship: activeRelationship,
          notes: activeNotes,
          tags: activeTags.slice(),
          giftIdeas: cloneLocalGiftIdeas(activeGiftIdeas),
          targetBudget: activeTargetBudget,
          shippingAddress: persistedAddr,
          recipientPhone: activeRecipientPhone,
          deliveryZip: activeShippingAddress.postalCode,
        };
      }

      function notifyCheckoutDetailsChanged() {
        if (onCheckoutDetailsChange) {
          onCheckoutDetailsChange({
            shippingAddress: toPersistedShippingAddress(activeShippingAddress),
            recipientPhone: activeRecipientPhone,
            cardNote: greetingTextarea ? greetingTextarea.value || '' : '',
          });
        }
      }

      // --- TONE PILLS ---
      var tonePillsGroup = document.createElement('div');
      tonePillsGroup.className = classes.tonePillsGroup || 'autogifter-tone-pills';
      tonePillsGroup.setAttribute('role', 'group');
      tonePillsGroup.setAttribute('aria-label', 'Message tone');

      var toneButtons = [];
      GREETING_TONES.forEach(function (tone, idx) {
        var tBtn = document.createElement('button');
        tBtn.type = 'button';
        tBtn.className =
          (classes.tonePill || 'autogifter-tone-pill') + (tone === activeTone ? ' active' : '');
        tBtn.dataset.tone = tone;
        tBtn.setAttribute('aria-pressed', tone === activeTone ? 'true' : 'false');
        tBtn.textContent = TONE_LABELS[tone];
        tBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          toneIndex = idx;
          activeTone = tone;
          updateTonePills();
          greetingTextarea.value = generateCurrentGreeting();
          updateShareLinks();
          notifyCheckoutDetailsChanged();
          persistProfileNow({ tone: activeTone });
        });
        toneButtons.push(tBtn);
        tonePillsGroup.appendChild(tBtn);
      });

      function updateTonePills() {
        for (var i = 0; i < toneButtons.length; i++) {
          var isCurrent = toneButtons[i].dataset.tone === activeTone;
          if (isCurrent) {
            toneButtons[i].classList.add('active');
            toneButtons[i].setAttribute('aria-pressed', 'true');
          } else {
            toneButtons[i].classList.remove('active');
            toneButtons[i].setAttribute('aria-pressed', 'false');
          }
        }
      }

      // --- RELATIONSHIP SELECTOR ---
      var relationshipSelect = document.createElement('select');
      relationshipSelect.className = classes.relationshipSelect || 'autogifter-relationship-select';
      relationshipSelect.setAttribute('aria-label', 'Relationship');
      RELATIONSHIP_OPTIONS.forEach(function (opt) {
        var optionEl = document.createElement('option');
        optionEl.value = opt.value;
        optionEl.textContent = opt.label;
        if (opt.value === activeRelationship) {
          optionEl.selected = true;
        }
        relationshipSelect.appendChild(optionEl);
      });
      relationshipSelect.value = activeRelationship;
      relationshipSelect.addEventListener('change', function (e) {
        e.stopPropagation();
        activeRelationship = relationshipSelect.value || 'friend';
        greetingTextarea.value = generateCurrentGreeting();
        updateShareLinks();
        notifyCheckoutDetailsChanged();
        persistProfileNow({ relationship: activeRelationship });
      });

      // --- REGENERATE BUTTON ---
      var regenerateBtn = document.createElement('button');
      regenerateBtn.type = 'button';
      regenerateBtn.className = classes.regenerateBtn || 'autogifter-btn-regenerate';
      setLabel(regenerateBtn, '🔄', 'Regenerate');
      regenerateBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        toneIndex = (toneIndex + 1) % GREETING_TONES.length;
        activeTone = GREETING_TONES[toneIndex];
        updateTonePills();
        greetingTextarea.value = generateCurrentGreeting();
        updateShareLinks();
        notifyCheckoutDetailsChanged();
        persistProfileNow({ tone: activeTone });
      });

      // --- GREETING TEXTAREA ---
      var greetingTextarea = document.createElement('textarea');
      greetingTextarea.className = classes.greetingTextarea || 'autogifter-greeting-input';
      greetingTextarea.rows = typeof opts.greetingRows === 'number' ? opts.greetingRows : 4;
      greetingTextarea.setAttribute(
        'aria-label',
        opts.greetingAriaLabel || 'Personalized greeting'
      );
      greetingTextarea.value = generateCurrentGreeting();
      greetingTextarea.addEventListener('input', function () {
        updateShareLinks();
        notifyCheckoutDetailsChanged();
      });

      // --- CLAIM LINK INPUT ---
      var claimLinkWrap = document.createElement('div');
      claimLinkWrap.className = classes.claimLinkWrap || 'autogifter-claim-link-wrap';

      var claimLinkInputId =
        (classes.claimLinkInput || 'autogifter-claim-link-input') + '-' + ++claimLinkInputIdCounter;
      var claimLinkLabel = document.createElement('label');
      claimLinkLabel.className = classes.claimLinkLabel || 'autogifter-claim-link-label';
      claimLinkLabel.htmlFor = claimLinkInputId;
      claimLinkLabel.setAttribute('for', claimLinkInputId);
      claimLinkLabel.textContent = 'Paste claim link to share (optional)';

      var claimLinkInput = document.createElement('input');
      claimLinkInput.type = 'url';
      claimLinkInput.id = claimLinkInputId;
      claimLinkInput.className = classes.claimLinkInput || 'autogifter-claim-link-input';
      claimLinkInput.placeholder = 'https://...';
      claimLinkInput.setAttribute(
        'aria-label',
        'Paste claim link to share (optional) for ' + recipientName
      );
      claimLinkInput.addEventListener('input', function () {
        pastedClaimUrl = claimLinkInput.value || '';
        var hasValidClaimNow = Boolean(
          core &&
          typeof core.sanitizeClaimUrl === 'function' &&
          core.sanitizeClaimUrl(pastedClaimUrl)
        );
        if (!hadValidClaimUrl && hasValidClaimNow) {
          includeGiftLink = true;
        }
        hadValidClaimUrl = hasValidClaimNow;
        updateShareLinks();
      });

      claimLinkWrap.appendChild(claimLinkLabel);
      claimLinkWrap.appendChild(claimLinkInput);

      // --- INCLUDE GIFT LINK TOGGLE & STATUS BADGE ---
      var shareToggleRow = document.createElement('div');
      shareToggleRow.className = classes.shareToggleRow || 'autogifter-share-toggle-row';

      var includeGiftLabel = document.createElement('label');
      includeGiftLabel.className = classes.shareToggleLabel || 'autogifter-share-toggle-label';

      var includeGiftCheckbox = document.createElement('input');
      includeGiftCheckbox.type = 'checkbox';
      includeGiftCheckbox.className =
        classes.includeGiftCheckbox || 'autogifter-include-gift-checkbox';
      includeGiftCheckbox.checked = false;
      includeGiftCheckbox.disabled = true;
      includeGiftCheckbox.setAttribute(
        'aria-label',
        opts.includeGiftAriaLabel || 'Include gift link in Copy, WhatsApp, and Email share'
      );

      var includeGiftText = document.createElement('span');
      includeGiftText.textContent = 'Include gift link';

      includeGiftLabel.appendChild(includeGiftCheckbox);
      includeGiftLabel.appendChild(includeGiftText);

      var shareStatusBadge = document.createElement('span');
      shareStatusBadge.className = classes.shareStatusBadge || 'autogifter-share-status-badge';
      shareStatusBadge.setAttribute('aria-live', 'polite');

      shareToggleRow.appendChild(includeGiftLabel);
      shareToggleRow.appendChild(shareStatusBadge);

      var shareHint = document.createElement('p');
      shareHint.className = classes.shareHint || 'autogifter-share-hint';
      shareHint.setAttribute('aria-live', 'polite');
      shareHint.textContent = DEFAULT_SHARE_HINT;

      // --- 1-TAP SHARE ACTION BAR ---
      var shareRow = document.createElement('div');
      shareRow.className = classes.shareRow || 'autogifter-share-row';

      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = classes.copyBtn || 'autogifter-btn-copy';
      setLabel(copyBtn, '📋', 'Copy');

      var whatsappLink = document.createElement('a');
      whatsappLink.className = classes.whatsappLink || 'autogifter-btn-whatsapp';
      whatsappLink.target = '_blank';
      whatsappLink.rel = 'noopener noreferrer';
      setLabel(whatsappLink, '💬', 'WhatsApp');
      whatsappLink.addEventListener('click', function (e) {
        e.stopPropagation();
      });

      var emailLink = document.createElement('a');
      emailLink.className = classes.emailLink || 'autogifter-btn-email';
      setLabel(emailLink, '✉️', 'Email');
      emailLink.addEventListener('click', function (e) {
        e.stopPropagation();
      });

      function getActiveShareState() {
        var msg = greetingTextarea.value || '';
        var emailSubject = buildEmailSubject(celebrationType, recipientName);
        if (core && typeof core.resolveShareState === 'function') {
          var params = buildShareStateParams
            ? buildShareStateParams({
                greeting: msg,
                subject: emailSubject,
                includeGiftLink: includeGiftLink,
                claimUrl: pastedClaimUrl,
              })
            : {
                greeting: msg,
                subject: emailSubject,
                includeGiftLink: includeGiftLink,
                claimUrl: pastedClaimUrl,
                occasion: celebrationType,
                recipientName: recipientName,
              };
          return core.resolveShareState(params);
        }
        return buildFallbackShareState(msg, emailSubject);
      }

      function updateShareLinks() {
        var shareState = getActiveShareState();
        includeGiftCheckbox.checked = shareState.checked;
        includeGiftCheckbox.disabled = shareState.disabled;
        if (shareState.disabled) {
          includeGiftLabel.classList.add('is-disabled');
        } else {
          includeGiftLabel.classList.remove('is-disabled');
        }
        shareStatusBadge.textContent = shareState.badgeText;
        if (shareState.isGreetingOnly) {
          shareStatusBadge.classList.add('greeting-only');
        } else {
          shareStatusBadge.classList.remove('greeting-only');
        }
        shareHint.textContent = shareState.hintText;
        if (shareState.isError) {
          shareHint.classList.add('error');
        } else {
          shareHint.classList.remove('error');
        }
        whatsappLink.href = shareState.whatsappUrl;
        whatsappLink.setAttribute('href', shareState.whatsappUrl);
        emailLink.href = shareState.emailUrl;
        emailLink.setAttribute('href', shareState.emailUrl);
      }

      includeGiftCheckbox.addEventListener('change', function (e) {
        e.stopPropagation();
        includeGiftLink = Boolean(includeGiftCheckbox.checked);
        updateShareLinks();
      });

      function showCopyError() {
        if (copyResetTimer) {
          clearTimeout(copyResetTimer);
          copyResetTimer = null;
        }
        setLabel(copyBtn, '📋', 'Copy');
        copyBtn.classList.remove('copied');
        shareHint.textContent = COPY_ERROR_HINT;
        shareHint.classList.add('error');
      }

      copyBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var shareState = getActiveShareState();
        var textToCopy = shareState.copyText;
        if (
          typeof navigator === 'undefined' ||
          !navigator.clipboard ||
          typeof navigator.clipboard.writeText !== 'function'
        ) {
          showCopyError();
          return;
        }
        try {
          Promise.resolve(navigator.clipboard.writeText(textToCopy)).then(
            function () {
              shareHint.textContent = shareState.hintText;
              if (shareState.isError) {
                shareHint.classList.add('error');
              } else {
                shareHint.classList.remove('error');
              }
              if (copyResetTimer) {
                clearTimeout(copyResetTimer);
              }
              setLabel(copyBtn, '✓', 'Copied!');
              copyBtn.classList.add('copied');
              if (onCopyAnnounce) {
                onCopyAnnounce('Greeting copied to clipboard');
              }
              copyResetTimer = setTimeout(function () {
                setLabel(copyBtn, '📋', 'Copy');
                copyBtn.classList.remove('copied');
                copyResetTimer = null;
              }, copyResetMs);
            },
            function () {
              showCopyError();
            }
          );
        } catch (_) {
          showCopyError();
        }
      });

      shareRow.appendChild(copyBtn);
      shareRow.appendChild(whatsappLink);
      shareRow.appendChild(emailLink);
      updateShareLinks();

      // --- RECIPIENT NOTES & GIFT IDEAS (INLINE PROFILE) ---
      var notesSection = document.createElement('div');
      notesSection.className = classes.notesSection || 'autogifter-notes-section';
      notesSection.dataset.recipientKey = recipientKey;

      var notesHeader = document.createElement('div');
      notesHeader.className = classes.notesHeader || 'autogifter-notes-header';

      var notesTitle = document.createElement('span');
      notesTitle.className = classes.notesTitle || 'autogifter-notes-title';
      notesTitle.textContent = 'Recipient Notes & Gift Ideas';

      var notesSavedBadge = document.createElement('span');
      notesSavedBadge.className =
        (classes.notesSaved || 'autogifter-notes-saved') + (initialProfile ? '' : ' hidden');
      notesSavedBadge.setAttribute('aria-live', 'polite');
      if (initialProfile) {
        setLabel(notesSavedBadge, '✓', 'Saved');
      } else {
        notesSavedBadge.textContent = '';
      }

      notesHeader.appendChild(notesTitle);
      notesHeader.appendChild(notesSavedBadge);

      var tagsRow = document.createElement('div');
      tagsRow.className = classes.tagsRow || 'autogifter-tags-row';

      var addTagBtn = document.createElement('button');
      addTagBtn.type = 'button';
      addTagBtn.className = classes.addTagBtn || 'autogifter-add-tag-btn';
      addTagBtn.setAttribute('aria-label', 'Add tag for ' + recipientName);
      setLabel(addTagBtn, '+', 'Add tag');

      var tagInput = document.createElement('input');
      tagInput.type = 'text';
      tagInput.className = (classes.tagInput || 'autogifter-tag-input') + ' hidden';
      tagInput.maxLength = maxTagLength;
      tagInput.placeholder = 'e.g. Peonies';
      tagInput.setAttribute('aria-label', 'New interest tag for ' + recipientName);

      var giftNotesInput = document.createElement('textarea');
      giftNotesInput.className = classes.giftNotesInput || 'autogifter-gift-notes-input';
      giftNotesInput.rows = 2;
      giftNotesInput.maxLength = maxNoteLength;
      giftNotesInput.placeholder = 'Add gift ideas, favorite flowers, or personal notes...';
      giftNotesInput.setAttribute('aria-label', 'Gift notes for ' + recipientName);
      giftNotesInput.value = activeNotes;

      var tagRemoveClass = classes.tagRemove || 'autogifter-tag-remove';
      var tagRemoveSelector = '.' + tagRemoveClass;
      var tagChipClass = classes.tagChip || 'autogifter-tag-chip';
      var tagChipAccentClass = classes.tagChipAccent || 'autogifter-tag-chip--accent';

      function showSavedBadge() {
        notesSavedBadge.classList.remove('hidden');
        setLabel(notesSavedBadge, '✓', 'Saved');
      }

      // --- COLLAPSIBLE DELIVERY DETAILS EDITOR ---
      var deliverySection = document.createElement('div');
      deliverySection.className = classes.deliverySection || 'autogifter-delivery-section';
      deliverySection.dataset.recipientKey = recipientKey;

      var deliveryHeader = document.createElement('div');
      deliveryHeader.className = classes.deliveryHeader || 'autogifter-delivery-header';

      var deliveryBodyId =
        (classes.deliveryBody || 'autogifter-delivery-body') + '-' + ++deliveryInputIdCounter;
      var deliveryToggleBtn = document.createElement('button');
      deliveryToggleBtn.type = 'button';
      deliveryToggleBtn.className = classes.deliveryToggleBtn || 'autogifter-delivery-toggle-btn';
      deliveryToggleBtn.setAttribute('aria-expanded', hasInitialShipping ? 'true' : 'false');
      deliveryToggleBtn.setAttribute('aria-controls', deliveryBodyId);

      var deliveryChevron = document.createElement('span');
      deliveryChevron.className = classes.deliveryChevron || 'autogifter-delivery-chevron';
      deliveryChevron.setAttribute('aria-hidden', 'true');
      deliveryChevron.textContent = hasInitialShipping ? '▾' : '▸';

      var deliveryTitle = document.createElement('span');
      deliveryTitle.className = classes.deliveryTitle || 'autogifter-delivery-title';
      deliveryTitle.textContent = 'Delivery Details';

      deliveryToggleBtn.appendChild(deliveryChevron);
      deliveryToggleBtn.appendChild(deliveryTitle);

      var deliverySavedBadge = document.createElement('span');
      deliverySavedBadge.className =
        (classes.deliverySavedBadge || 'autogifter-delivery-saved-badge') +
        (hasInitialShipping ? '' : ' hidden');
      deliverySavedBadge.setAttribute('aria-live', 'polite');
      if (hasInitialShipping) {
        setLabel(deliverySavedBadge, '✓', 'Saved');
      } else {
        deliverySavedBadge.textContent = '';
      }

      deliveryHeader.appendChild(deliveryToggleBtn);
      deliveryHeader.appendChild(deliverySavedBadge);

      var deliveryBody = document.createElement('div');
      deliveryBody.id = deliveryBodyId;
      deliveryBody.className =
        (classes.deliveryBody || 'autogifter-delivery-body') +
        (hasInitialShipping ? '' : ' hidden');

      var deliveryGrid = document.createElement('div');
      deliveryGrid.className = classes.deliveryGrid || 'autogifter-delivery-grid';

      function createDeliveryField(optsField) {
        var wrap = document.createElement('div');
        wrap.className =
          (classes.deliveryField || 'autogifter-delivery-field') +
          (optsField.spanClass ? ' ' + optsField.spanClass : '');
        var inputId = deliveryBodyId + '-' + optsField.key;
        var label = document.createElement('label');
        label.className = classes.deliveryLabel || 'autogifter-delivery-label';
        label.htmlFor = inputId;
        label.setAttribute('for', inputId);
        label.textContent = optsField.label;

        var input = document.createElement('input');
        input.type = optsField.type || 'text';
        input.id = inputId;
        input.className = classes.deliveryInput || 'autogifter-delivery-input';
        input.maxLength = optsField.maxLength;
        input.placeholder = optsField.placeholder || '';
        input.value = optsField.initialValue || '';
        input.dataset.deliveryField = optsField.key;
        input.setAttribute('aria-label', optsField.label + ' for ' + recipientName);

        wrap.appendChild(label);
        wrap.appendChild(input);
        deliveryGrid.appendChild(wrap);
        return input;
      }

      var deliveryStreetInput = createDeliveryField({
        key: 'street',
        label: 'Street',
        maxLength: MAX_SHIPPING_STREET_LENGTH,
        placeholder: '742 Evergreen Terrace',
        initialValue: activeShippingAddress.street,
        spanClass: classes.deliverySpanStreet || 'is-span-street',
      });
      var deliveryUnitInput = createDeliveryField({
        key: 'unit',
        label: 'Unit',
        maxLength: MAX_SHIPPING_UNIT_LENGTH,
        placeholder: 'Apt 4B',
        initialValue: activeShippingAddress.unit,
        spanClass: classes.deliverySpanUnit || 'is-span-unit',
      });
      var deliveryCityInput = createDeliveryField({
        key: 'city',
        label: 'City',
        maxLength: MAX_SHIPPING_CITY_LENGTH,
        placeholder: 'Austin',
        initialValue: activeShippingAddress.city,
        spanClass: classes.deliverySpanCity || 'is-span-city',
      });
      var deliveryStateInput = createDeliveryField({
        key: 'state',
        label: 'State',
        maxLength: MAX_SHIPPING_STATE_LENGTH,
        placeholder: 'TX',
        initialValue: activeShippingAddress.state,
        spanClass: classes.deliverySpanState || 'is-span-state',
      });
      var deliveryPostalInput = createDeliveryField({
        key: 'postalCode',
        label: 'ZIP',
        maxLength: MAX_SHIPPING_POSTAL_LENGTH,
        placeholder: '78701',
        initialValue: activeShippingAddress.postalCode,
        spanClass: classes.deliverySpanPostal || 'is-span-postal',
      });
      var deliveryPhoneInput = createDeliveryField({
        key: 'phone',
        label: 'Phone',
        type: 'tel',
        maxLength: MAX_RECIPIENT_PHONE_LENGTH,
        placeholder: '(512) 555-0194',
        initialValue: activeRecipientPhone,
        spanClass: classes.deliverySpanPhone || 'is-span-phone',
      });

      deliveryBody.appendChild(deliveryGrid);
      deliverySection.appendChild(deliveryHeader);
      deliverySection.appendChild(deliveryBody);

      deliveryToggleBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var isHidden = deliveryBody.classList.contains('hidden');
        if (isHidden) {
          deliveryBody.classList.remove('hidden');
          deliveryToggleBtn.setAttribute('aria-expanded', 'true');
          deliveryChevron.textContent = '▾';
        } else {
          deliveryBody.classList.add('hidden');
          deliveryToggleBtn.setAttribute('aria-expanded', 'false');
          deliveryChevron.textContent = '▸';
        }
      });

      function showDeliverySavedBadge() {
        if (hasShippingDetails(activeShippingAddress, activeRecipientPhone)) {
          deliverySavedBadge.classList.remove('hidden');
          setLabel(deliverySavedBadge, '✓', 'Saved');
        } else {
          deliverySavedBadge.classList.add('hidden');
          deliverySavedBadge.textContent = '';
        }
      }

      function scheduleDeliverySave(postalChanged) {
        if (postalChanged && onDeliveryZipChange) {
          onDeliveryZipChange(activeShippingAddress.postalCode);
        }
        notifyCheckoutDetailsChanged();
        if (deliverySaveTimer !== null) {
          clearTimeout(deliverySaveTimer);
        }
        deliverySaveTimer = setTimeout(function () {
          deliverySaveTimer = null;
          var persistedAddr = toPersistedShippingAddress(activeShippingAddress);
          persistProfileNow(
            {
              shippingAddress: persistedAddr,
              recipientPhone: activeRecipientPhone,
              deliveryZip: activeShippingAddress.postalCode,
            },
            function () {
              showSavedBadge();
              showDeliverySavedBadge();
            }
          );
        }, notesDebounceMs);
      }

      function bindDeliveryInput(inputEl, maxLen, onValue) {
        inputEl.addEventListener('click', function (e) {
          e.stopPropagation();
        });
        inputEl.addEventListener('input', function () {
          var nextVal = String(inputEl.value || '').slice(0, maxLen);
          if (inputEl.value !== nextVal) {
            inputEl.value = nextVal;
          }
          onValue(nextVal);
        });
      }

      bindDeliveryInput(deliveryStreetInput, MAX_SHIPPING_STREET_LENGTH, function (v) {
        activeShippingAddress.street = v.trim();
        scheduleDeliverySave(false);
      });
      bindDeliveryInput(deliveryUnitInput, MAX_SHIPPING_UNIT_LENGTH, function (v) {
        activeShippingAddress.unit = v.trim();
        scheduleDeliverySave(false);
      });
      bindDeliveryInput(deliveryCityInput, MAX_SHIPPING_CITY_LENGTH, function (v) {
        activeShippingAddress.city = v.trim();
        scheduleDeliverySave(false);
      });
      bindDeliveryInput(deliveryStateInput, MAX_SHIPPING_STATE_LENGTH, function (v) {
        activeShippingAddress.state = v.trim();
        scheduleDeliverySave(false);
      });
      bindDeliveryInput(deliveryPostalInput, MAX_SHIPPING_POSTAL_LENGTH, function (v) {
        activeShippingAddress.postalCode = v.trim();
        scheduleDeliverySave(true);
      });
      bindDeliveryInput(deliveryPhoneInput, MAX_RECIPIENT_PHONE_LENGTH, function (v) {
        activeRecipientPhone = v.trim();
        scheduleDeliverySave(false);
      });

      function setDeliveryZipExternal(nextZip) {
        var cleaned = cleanShippingText(nextZip, MAX_SHIPPING_POSTAL_LENGTH);
        activeShippingAddress.postalCode = cleaned;
        var currentActiveEl = getActiveElement();
        if (currentActiveEl !== deliveryPostalInput && deliveryPostalInput.value !== cleaned) {
          deliveryPostalInput.value = cleaned;
        }
        notifyCheckoutDetailsChanged();
      }

      function persistProfileNow(patch, customOnSaved) {
        if (!recipientKey || !onPersistProfile) return;
        var payload = {
          tone: activeTone,
          relationship: activeRelationship,
          notes: activeNotes,
          tags: activeTags.slice(),
          giftIdeas: cloneLocalGiftIdeas(activeGiftIdeas),
          targetBudget: activeTargetBudget,
          shippingAddress: toPersistedShippingAddress(activeShippingAddress),
          recipientPhone: activeRecipientPhone,
          deliveryZip: activeShippingAddress.postalCode,
        };
        if (patch && typeof patch === 'object') {
          if (patch.tone !== undefined) payload.tone = patch.tone;
          if (patch.relationship !== undefined) payload.relationship = patch.relationship;
          if (patch.notes !== undefined) payload.notes = patch.notes;
          if (patch.tags !== undefined) payload.tags = patch.tags.slice();
          if (patch.giftIdeas !== undefined) {
            payload.giftIdeas = cloneLocalGiftIdeas(patch.giftIdeas);
          }
          if (patch.targetBudget !== undefined) payload.targetBudget = patch.targetBudget;
          if (patch.shippingAddress !== undefined) payload.shippingAddress = patch.shippingAddress;
          if (patch.recipientPhone !== undefined) payload.recipientPhone = patch.recipientPhone;
          if (patch.deliveryZip !== undefined) payload.deliveryZip = patch.deliveryZip;
        }
        onPersistProfile(
          payload,
          typeof customOnSaved === 'function' ? customOnSaved : showSavedBadge
        );
      }

      // --- TARGET BUDGET CONTROLS ---
      var budgetSection = document.createElement('div');
      budgetSection.className = classes.budgetSection || 'autogifter-target-budget-section';

      var budgetLabel = document.createElement('label');
      budgetLabel.className = classes.budgetLabel || 'autogifter-target-budget-label';
      budgetLabel.textContent = 'Target Budget';

      var budgetChipsRow = document.createElement('div');
      budgetChipsRow.className = classes.budgetChipsRow || 'autogifter-target-budget-row';
      budgetChipsRow.setAttribute('role', 'group');
      budgetChipsRow.setAttribute('aria-label', 'Target budget for ' + recipientName);

      var budgetChipClass = classes.budgetChip || 'autogifter-target-budget-chip';
      var budgetPresetButtons = [];

      var customBudgetInput = document.createElement('input');
      customBudgetInput.type = 'text';
      customBudgetInput.className = classes.customBudgetInput || 'autogifter-custom-budget-input';
      customBudgetInput.placeholder = '$';
      customBudgetInput.maxLength = 10;
      customBudgetInput.setAttribute('inputmode', 'decimal');
      customBudgetInput.setAttribute('aria-label', 'Custom target budget for ' + recipientName);

      function syncBudgetControlsUI() {
        for (var bi = 0; bi < budgetPresetButtons.length; bi++) {
          var btn = budgetPresetButtons[bi];
          var isSelected = activeTargetBudget === btn.dataset.budget;
          if (isSelected) {
            btn.classList.add('active');
            btn.setAttribute('aria-pressed', 'true');
          } else {
            btn.classList.remove('active');
            btn.setAttribute('aria-pressed', 'false');
          }
        }
        if (typeof activeTargetBudget === 'number' && isFinite(activeTargetBudget)) {
          customBudgetInput.value = formatIdeaPrice(activeTargetBudget);
          customBudgetInput.classList.add('active');
        } else {
          if (getActiveElement() !== customBudgetInput) {
            customBudgetInput.value = '';
          }
          customBudgetInput.classList.remove('active');
        }
      }

      TARGET_BUDGET_PRESETS.forEach(function (preset) {
        var bBtn = document.createElement('button');
        bBtn.type = 'button';
        bBtn.className = budgetChipClass;
        bBtn.dataset.budget = preset.value;
        bBtn.textContent = preset.label;
        bBtn.setAttribute('aria-pressed', 'false');
        bBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          activeTargetBudget = activeTargetBudget === preset.value ? null : preset.value;
          customBudgetInput.value = '';
          syncBudgetControlsUI();
          persistProfileNow({ targetBudget: activeTargetBudget });
          if (onTargetBudgetChange) {
            onTargetBudgetChange(activeTargetBudget);
          }
        });
        budgetPresetButtons.push(bBtn);
        budgetChipsRow.appendChild(bBtn);
      });

      function commitCustomBudgetInput() {
        var raw = String(customBudgetInput.value || '').trim();
        if (!raw) {
          if (typeof activeTargetBudget === 'number') {
            activeTargetBudget = null;
            syncBudgetControlsUI();
            persistProfileNow({ targetBudget: activeTargetBudget });
            if (onTargetBudgetChange) {
              onTargetBudgetChange(activeTargetBudget);
            }
          }
          return;
        }
        var parsed = sanitizeLocalTargetBudget(raw);
        if (parsed === null) {
          syncBudgetControlsUI();
          return;
        }
        if (parsed !== activeTargetBudget) {
          activeTargetBudget = parsed;
          syncBudgetControlsUI();
          persistProfileNow({ targetBudget: activeTargetBudget });
          if (onTargetBudgetChange) {
            onTargetBudgetChange(activeTargetBudget);
          }
        } else {
          syncBudgetControlsUI();
        }
      }

      customBudgetInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commitCustomBudgetInput();
        }
      });
      customBudgetInput.addEventListener('blur', function () {
        commitCustomBudgetInput();
      });

      budgetChipsRow.appendChild(customBudgetInput);
      budgetSection.appendChild(budgetLabel);
      budgetSection.appendChild(budgetChipsRow);

      // --- STRUCTURED GIFT WISHLIST LIST & INLINE FORM ---
      var giftIdeasList = document.createElement('div');
      giftIdeasList.className = classes.giftIdeasList || 'autogifter-wishlist-list';
      giftIdeasList.setAttribute('aria-label', 'Saved gift ideas for ' + recipientName);

      var addIdeaForm = document.createElement('form');
      addIdeaForm.className = classes.addIdeaForm || 'autogifter-wishlist-form';

      var addIdeaHeader = document.createElement('div');
      addIdeaHeader.className = classes.addIdeaHeader || 'autogifter-wishlist-form-header';

      var addIdeaTitle = document.createElement('span');
      addIdeaTitle.className = classes.addIdeaTitle || 'autogifter-wishlist-form-title';
      addIdeaTitle.textContent = '+ Add gift idea';

      var ideaCancelBtn = document.createElement('button');
      ideaCancelBtn.type = 'button';
      ideaCancelBtn.className =
        (classes.ideaCancelBtn || 'autogifter-wishlist-cancel-btn') + ' hidden';
      ideaCancelBtn.textContent = 'Cancel';

      addIdeaHeader.appendChild(addIdeaTitle);
      addIdeaHeader.appendChild(ideaCancelBtn);

      var ideaNameInput = document.createElement('input');
      ideaNameInput.type = 'text';
      ideaNameInput.className = classes.ideaInput || 'autogifter-wishlist-input';
      ideaNameInput.maxLength = maxGiftIdeaNameLength;
      ideaNameInput.placeholder = 'Item name';
      ideaNameInput.setAttribute('aria-label', 'Gift idea name for ' + recipientName);

      var ideaMetaRow = document.createElement('div');
      ideaMetaRow.className = classes.ideaMetaRow || 'autogifter-wishlist-meta-row';

      var ideaUrlInput = document.createElement('input');
      ideaUrlInput.type = 'url';
      ideaUrlInput.className =
        (classes.ideaInput || 'autogifter-wishlist-input') +
        ' ' +
        (classes.ideaUrlInput || 'autogifter-wishlist-url-input');
      ideaUrlInput.maxLength = DEFAULT_MAX_GIFT_URL_LENGTH;
      ideaUrlInput.placeholder = 'https://...';
      ideaUrlInput.setAttribute('aria-label', 'Gift idea product link for ' + recipientName);

      var ideaPriceInput = document.createElement('input');
      ideaPriceInput.type = 'text';
      ideaPriceInput.className =
        (classes.ideaInput || 'autogifter-wishlist-input') +
        ' ' +
        (classes.ideaPriceInput || 'autogifter-wishlist-price-input');
      ideaPriceInput.maxLength = 10;
      ideaPriceInput.placeholder = '$';
      ideaPriceInput.setAttribute('inputmode', 'decimal');
      ideaPriceInput.setAttribute('aria-label', 'Estimated price for ' + recipientName);

      ideaMetaRow.appendChild(ideaUrlInput);
      ideaMetaRow.appendChild(ideaPriceInput);

      var ideaNoteInput = document.createElement('input');
      ideaNoteInput.type = 'text';
      ideaNoteInput.className =
        (classes.ideaInput || 'autogifter-wishlist-input') +
        ' ' +
        (classes.ideaNoteInput || 'autogifter-wishlist-note-input');
      ideaNoteInput.maxLength = maxGiftIdeaNoteLength;
      ideaNoteInput.placeholder = 'Short note (optional)';
      ideaNoteInput.setAttribute('aria-label', 'Short note for gift idea');

      var ideaErrorHint = document.createElement('p');
      ideaErrorHint.className = (classes.ideaErrorHint || 'autogifter-wishlist-error') + ' hidden';
      ideaErrorHint.setAttribute('role', 'alert');
      ideaErrorHint.textContent = '';

      var ideaFooterRow = document.createElement('div');
      ideaFooterRow.className = classes.ideaFooterRow || 'autogifter-wishlist-form-footer';

      var statusToggleGroup = document.createElement('div');
      statusToggleGroup.className =
        classes.statusToggleGroup || 'autogifter-wishlist-status-toggle';
      statusToggleGroup.setAttribute('role', 'group');
      statusToggleGroup.setAttribute('aria-label', 'Gift idea status');

      var statusToggleBtnClass = classes.statusToggleBtn || 'autogifter-wishlist-status-btn';
      var statusToggleButtons = [];

      function syncFormStatusToggle() {
        for (var si = 0; si < statusToggleButtons.length; si++) {
          var sBtn = statusToggleButtons[si];
          var isMatch = sBtn.dataset.status === formSelectedStatus;
          if (isMatch) {
            sBtn.classList.add('active');
            sBtn.setAttribute('aria-pressed', 'true');
          } else {
            sBtn.classList.remove('active');
            sBtn.setAttribute('aria-pressed', 'false');
          }
        }
      }

      [
        { value: 'idea', label: 'Idea' },
        { value: 'planned', label: 'Planned' },
      ].forEach(function (stOpt) {
        var stBtn = document.createElement('button');
        stBtn.type = 'button';
        stBtn.className = statusToggleBtnClass;
        stBtn.dataset.status = stOpt.value;
        stBtn.textContent = stOpt.label;
        stBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          formSelectedStatus = stOpt.value;
          syncFormStatusToggle();
        });
        statusToggleButtons.push(stBtn);
        statusToggleGroup.appendChild(stBtn);
      });

      var ideaSaveBtn = document.createElement('button');
      ideaSaveBtn.type = 'submit';
      ideaSaveBtn.className = classes.ideaSaveBtn || 'autogifter-wishlist-save-btn';
      ideaSaveBtn.textContent = 'Save Idea';

      ideaFooterRow.appendChild(statusToggleGroup);
      ideaFooterRow.appendChild(ideaSaveBtn);

      addIdeaForm.appendChild(addIdeaHeader);
      addIdeaForm.appendChild(ideaNameInput);
      addIdeaForm.appendChild(ideaMetaRow);
      addIdeaForm.appendChild(ideaNoteInput);
      addIdeaForm.appendChild(ideaErrorHint);
      addIdeaForm.appendChild(ideaFooterRow);

      function showIdeaError(msg) {
        if (!msg) {
          ideaErrorHint.textContent = '';
          ideaErrorHint.classList.add('hidden');
          return;
        }
        ideaErrorHint.textContent = msg;
        ideaErrorHint.classList.remove('hidden');
      }

      function resetIdeaForm() {
        editingIdeaId = null;
        formSelectedStatus = 'planned';
        ideaNameInput.value = '';
        ideaUrlInput.value = '';
        ideaPriceInput.value = '';
        ideaNoteInput.value = '';
        addIdeaTitle.textContent = '+ Add gift idea';
        ideaSaveBtn.textContent = 'Save Idea';
        ideaCancelBtn.classList.add('hidden');
        showIdeaError('');
        syncFormStatusToggle();
      }

      function startEditGiftIdea(idea) {
        if (!idea) return;
        editingIdeaId = idea.id;
        formSelectedStatus = idea.status === 'idea' ? 'idea' : 'planned';
        ideaNameInput.value = idea.name || '';
        ideaUrlInput.value = idea.url || '';
        ideaPriceInput.value =
          typeof idea.estimatedPrice === 'number' && isFinite(idea.estimatedPrice)
            ? String(idea.estimatedPrice)
            : '';
        ideaNoteInput.value = idea.note || '';
        addIdeaTitle.textContent = 'Edit gift idea';
        ideaSaveBtn.textContent = 'Update Idea';
        ideaCancelBtn.classList.remove('hidden');
        showIdeaError('');
        syncFormStatusToggle();
        addIdeaForm.classList.remove('hidden');
        if (typeof ideaNameInput.focus === 'function') {
          ideaNameInput.focus();
        }
      }

      ideaCancelBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        resetIdeaForm();
        renderGiftIdeas();
      });

      function renderGiftIdeas() {
        giftIdeasList.innerHTML = '';
        if (activeGiftIdeas.length === 0) {
          giftIdeasList.classList.add('hidden');
        } else {
          giftIdeasList.classList.remove('hidden');
        }

        for (var gi = 0; gi < activeGiftIdeas.length; gi++) {
          (function (idea) {
            var row = document.createElement('div');
            row.className = classes.giftIdeaRow || 'autogifter-wishlist-row';
            row.dataset.ideaId = idea.id;

            var mainCol = document.createElement('div');
            mainCol.className = classes.giftIdeaMain || 'autogifter-wishlist-main';

            var titleLine = document.createElement('div');
            titleLine.className = classes.giftIdeaTitleLine || 'autogifter-wishlist-title-line';

            var nameSpan = document.createElement('span');
            nameSpan.className = classes.giftIdeaName || 'autogifter-wishlist-name';
            nameSpan.textContent = idea.name;
            titleLine.appendChild(nameSpan);

            if (typeof idea.estimatedPrice === 'number' && isFinite(idea.estimatedPrice)) {
              var priceSpan = document.createElement('span');
              priceSpan.className = classes.giftIdeaPrice || 'autogifter-wishlist-price';
              priceSpan.textContent = '· ' + formatIdeaPrice(idea.estimatedPrice);
              titleLine.appendChild(priceSpan);
            }

            var metaLine = document.createElement('div');
            metaLine.className = classes.giftIdeaMetaLine || 'autogifter-wishlist-meta-line';

            if (idea.url) {
              var domainLink = document.createElement('a');
              domainLink.className = classes.giftIdeaLink || 'autogifter-wishlist-link';
              domainLink.href = idea.url;
              domainLink.target = '_blank';
              domainLink.rel = 'noopener noreferrer';
              domainLink.textContent = extractDisplayDomain(idea.url);
              domainLink.addEventListener('click', function (e) {
                e.stopPropagation();
              });
              metaLine.appendChild(domainLink);
            }

            var statusPill = document.createElement('button');
            statusPill.type = 'button';
            var isOrdered = idea.status === 'ordered';
            var isPlanned = idea.status === 'planned';
            statusPill.className =
              (classes.giftIdeaStatusPill || 'autogifter-wishlist-status-pill') +
              (isOrdered ? ' is-ordered' : isPlanned ? ' is-planned' : ' is-idea');
            statusPill.dataset.status = idea.status;
            statusPill.textContent = isOrdered ? 'Ordered' : isPlanned ? 'Planned' : 'Idea';
            statusPill.setAttribute(
              'aria-label',
              isOrdered
                ? idea.name + ' is ordered'
                : 'Toggle status for ' + idea.name + ' (currently ' + statusPill.textContent + ')'
            );
            statusPill.addEventListener('click', function (e) {
              e.stopPropagation();
              if (idea.status === 'ordered') return;
              var nextStatus = idea.status === 'planned' ? 'idea' : 'planned';
              activeGiftIdeas = activeGiftIdeas.map(function (entry) {
                if (entry.id !== idea.id) return entry;
                return Object.assign({}, entry, {
                  status: nextStatus,
                  updatedAt: Date.now(),
                });
              });
              renderGiftIdeas();
              persistProfileNow({ giftIdeas: activeGiftIdeas });
            });
            metaLine.appendChild(statusPill);

            mainCol.appendChild(titleLine);
            mainCol.appendChild(metaLine);

            if (idea.note) {
              var noteEl = document.createElement('div');
              noteEl.className = classes.giftIdeaNote || 'autogifter-wishlist-note';
              noteEl.textContent = idea.note;
              mainCol.appendChild(noteEl);
            }

            var actionsCol = document.createElement('div');
            actionsCol.className = classes.giftIdeaActions || 'autogifter-wishlist-actions';

            var markOrderedBtn = document.createElement('button');
            markOrderedBtn.type = 'button';
            markOrderedBtn.className =
              (classes.markOrderedBtn || 'autogifter-wishlist-order-btn') +
              (isOrdered ? ' is-ordered' : '');
            markOrderedBtn.textContent = isOrdered ? 'Ordered' : 'Mark Ordered';
            markOrderedBtn.disabled = isOrdered;
            markOrderedBtn.setAttribute(
              'aria-label',
              isOrdered
                ? idea.name + ' already ordered'
                : 'Mark ' + idea.name + ' as ordered in Gift Tracker'
            );
            markOrderedBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              if (idea.status === 'ordered') return;
              var orderedItem = null;
              activeGiftIdeas = activeGiftIdeas.map(function (entry) {
                if (entry.id !== idea.id) return entry;
                orderedItem = Object.assign({}, entry, {
                  status: 'ordered',
                  updatedAt: Date.now(),
                });
                return orderedItem;
              });
              renderGiftIdeas();
              persistProfileNow({ giftIdeas: activeGiftIdeas });
              if (onMarkGiftIdeaOrdered && orderedItem) {
                onMarkGiftIdeaOrdered(orderedItem);
              }
            });

            var editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = classes.giftIdeaIconBtn || 'autogifter-wishlist-icon-btn';
            editBtn.textContent = '✎';
            editBtn.title = 'Edit gift idea';
            editBtn.setAttribute('aria-label', 'Edit gift idea ' + idea.name);
            editBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              startEditGiftIdea(idea);
            });

            var deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className =
              (classes.giftIdeaIconBtn || 'autogifter-wishlist-icon-btn') + ' is-danger';
            deleteBtn.textContent = '×';
            deleteBtn.title = 'Delete gift idea';
            deleteBtn.setAttribute('aria-label', 'Delete gift idea ' + idea.name);
            deleteBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              activeGiftIdeas = activeGiftIdeas.filter(function (entry) {
                return entry.id !== idea.id;
              });
              if (editingIdeaId === idea.id) {
                resetIdeaForm();
              }
              renderGiftIdeas();
              persistProfileNow({ giftIdeas: activeGiftIdeas });
            });

            actionsCol.appendChild(markOrderedBtn);
            actionsCol.appendChild(editBtn);
            actionsCol.appendChild(deleteBtn);

            row.appendChild(mainCol);
            row.appendChild(actionsCol);
            giftIdeasList.appendChild(row);
          })(activeGiftIdeas[gi]);
        }

        if (!editingIdeaId && activeGiftIdeas.length >= maxGiftIdeas) {
          addIdeaForm.classList.add('hidden');
        } else {
          addIdeaForm.classList.remove('hidden');
        }
      }

      addIdeaForm.addEventListener('submit', function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        var name = String(ideaNameInput.value || '')
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, maxGiftIdeaNameLength)
          .trim();
        if (!name) {
          showIdeaError('Enter an item name to save this gift idea.');
          return;
        }
        var rawUrl = String(ideaUrlInput.value || '').trim();
        var cleanUrl = '';
        if (rawUrl) {
          cleanUrl = sanitizeHttpsUrl(rawUrl, DEFAULT_MAX_GIFT_URL_LENGTH);
          if (!cleanUrl) {
            showIdeaError('Product link must be a valid https:// URL.');
            return;
          }
        }
        var rawPrice = String(ideaPriceInput.value || '').trim();
        var parsedPrice = undefined;
        if (rawPrice) {
          var numPrice = Number(rawPrice.replace(/[$,\s]/g, ''));
          if (!isFinite(numPrice) || numPrice <= 0 || numPrice > 100000) {
            showIdeaError('Enter a valid positive dollar amount.');
            return;
          }
          parsedPrice = Math.round(numPrice * 100) / 100;
        }
        var cleanNote = String(ideaNoteInput.value || '')
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, maxGiftIdeaNoteLength)
          .trim();

        showIdeaError('');
        if (editingIdeaId) {
          activeGiftIdeas = activeGiftIdeas.map(function (entry) {
            if (entry.id !== editingIdeaId) return entry;
            var updated = {
              id: entry.id,
              name: name,
              status: entry.status === 'ordered' ? 'ordered' : formSelectedStatus,
              updatedAt: Date.now(),
            };
            if (cleanUrl) updated.url = cleanUrl;
            if (parsedPrice !== undefined) updated.estimatedPrice = parsedPrice;
            if (cleanNote) updated.note = cleanNote;
            return updated;
          });
        } else {
          if (activeGiftIdeas.length >= maxGiftIdeas) {
            showIdeaError('You can save up to ' + maxGiftIdeas + ' gift ideas per recipient.');
            return;
          }
          var newIdea = {
            id: 'idea-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
            name: name,
            status: formSelectedStatus,
            updatedAt: Date.now(),
          };
          if (cleanUrl) newIdea.url = cleanUrl;
          if (parsedPrice !== undefined) newIdea.estimatedPrice = parsedPrice;
          if (cleanNote) newIdea.note = cleanNote;
          activeGiftIdeas = activeGiftIdeas.concat([newIdea]);
        }

        resetIdeaForm();
        renderGiftIdeas();
        persistProfileNow({ giftIdeas: activeGiftIdeas });
      });

      function renderTagChips(focusOptions) {
        tagsRow.innerHTML = '';
        for (var ti = 0; ti < activeTags.length; ti++) {
          (function (tagVal, tagIdx) {
            var chip = document.createElement('span');
            chip.className = tagChipClass + (tagIdx === 0 ? ' ' + tagChipAccentClass : '');
            var labelSpan = document.createElement('span');
            labelSpan.textContent = tagVal;
            var removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = tagRemoveClass;
            removeBtn.setAttribute('aria-label', 'Remove tag ' + tagVal);
            removeBtn.textContent = '×';
            removeBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              activeTags = activeTags.filter(function (_, idx) {
                return idx !== tagIdx;
              });
              renderTagChips({ action: 'remove', removedIndex: tagIdx });
              persistProfileNow({ tags: activeTags });
            });
            chip.appendChild(labelSpan);
            chip.appendChild(removeBtn);
            tagsRow.appendChild(chip);
          })(activeTags[ti], ti);
        }
        if (activeTags.length >= maxProfileTags) {
          addTagBtn.classList.add('hidden');
        } else {
          addTagBtn.classList.remove('hidden');
        }
        tagsRow.appendChild(addTagBtn);
        tagsRow.appendChild(tagInput);

        if (focusOptions && focusOptions.action) {
          var a11y = getA11yHelpers();
          if (a11y && typeof a11y.restoreTagFocus === 'function') {
            a11y.restoreTagFocus({
              action: focusOptions.action,
              container: tagsRow,
              removeButtonSelector: tagRemoveSelector,
              removedIndex: focusOptions.removedIndex,
              addButton: addTagBtn,
            });
          }
        }
      }

      function commitTagInput(commitOpts) {
        var shouldRestoreFocus = Boolean(commitOpts && commitOpts.restoreFocus);
        var raw = String(tagInput.value || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, maxTagLength)
          .trim();
        tagInput.value = '';
        tagInput.classList.add('hidden');
        var didAdd = false;
        if (raw && activeTags.length < maxProfileTags) {
          var lower = raw.toLowerCase();
          var exists = activeTags.some(function (t) {
            return String(t).toLowerCase() === lower;
          });
          if (!exists) {
            activeTags = activeTags.concat([raw]);
            renderTagChips();
            persistProfileNow({ tags: activeTags });
            didAdd = true;
          }
        }
        if (shouldRestoreFocus) {
          var a11y = getA11yHelpers();
          if (a11y && typeof a11y.restoreTagFocus === 'function') {
            a11y.restoreTagFocus({
              action: 'dismiss',
              container: tagsRow,
              removeButtonSelector: tagRemoveSelector,
              addButton: addTagBtn,
            });
          }
        }
        return didAdd;
      }

      addTagBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        tagInput.classList.remove('hidden');
        if (typeof tagInput.focus === 'function') {
          tagInput.focus();
        }
      });

      tagInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commitTagInput({ restoreFocus: true });
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          tagInput.value = '';
          tagInput.classList.add('hidden');
          var a11yEsc = getA11yHelpers();
          if (a11yEsc && typeof a11yEsc.restoreTagFocus === 'function') {
            a11yEsc.restoreTagFocus({
              action: 'dismiss',
              container: tagsRow,
              removeButtonSelector: tagRemoveSelector,
              addButton: addTagBtn,
            });
          }
        }
      });

      tagInput.addEventListener('blur', function () {
        if (!tagInput.classList.contains('hidden')) {
          commitTagInput();
        }
      });

      giftNotesInput.addEventListener('input', function () {
        var nextNotes = String(giftNotesInput.value || '').slice(0, maxNoteLength);
        if (giftNotesInput.value !== nextNotes) {
          giftNotesInput.value = nextNotes;
        }
        activeNotes = nextNotes;
        if (notesSaveTimer !== null) {
          clearTimeout(notesSaveTimer);
        }
        notesSaveTimer = setTimeout(function () {
          notesSaveTimer = null;
          persistProfileNow({ notes: activeNotes });
        }, notesDebounceMs);
      });

      function applyExternalProfile(profile) {
        var nextTone =
          profile && GREETING_TONES.indexOf(profile.tone) !== -1 ? profile.tone : GREETING_TONES[0];
        var nextRel =
          profile && VALID_RELATIONSHIPS.indexOf(profile.relationship) !== -1
            ? profile.relationship
            : 'friend';
        var nextNotes =
          profile && typeof profile.notes === 'string' ? profile.notes.slice(0, maxNoteLength) : '';
        var nextTags =
          profile && Array.isArray(profile.tags) ? profile.tags.slice(0, maxProfileTags) : [];
        var nextGiftIdeas =
          profile && Array.isArray(profile.giftIdeas)
            ? sanitizeLocalGiftIdeas(profile.giftIdeas)
            : [];
        var nextTargetBudget = profile ? sanitizeLocalTargetBudget(profile.targetBudget) : null;
        var greetingChanged = nextTone !== activeTone || nextRel !== activeRelationship;
        activeTone = nextTone;
        toneIndex = GREETING_TONES.indexOf(activeTone);
        if (toneIndex === -1) toneIndex = 0;
        activeRelationship = nextRel;
        updateTonePills();
        relationshipSelect.value = activeRelationship;
        if (greetingChanged) {
          greetingTextarea.value = generateCurrentGreeting();
          updateShareLinks();
        }
        var currentActiveEl = getActiveElement();
        var isFocused = currentActiveEl === giftNotesInput;
        if (!isFocused && giftNotesInput.value !== nextNotes) {
          activeNotes = nextNotes;
          giftNotesInput.value = nextNotes;
        }
        var isTagInputOpen = !tagInput.classList.contains('hidden');
        var tagsChanged =
          nextTags.length !== activeTags.length ||
          nextTags.some(function (t, idx) {
            return t !== activeTags[idx];
          });
        if (!isTagInputOpen && tagsChanged) {
          var wasAddTagFocused = currentActiveEl === addTagBtn;
          activeTags = nextTags;
          renderTagChips();
          if (wasAddTagFocused && typeof addTagBtn.focus === 'function') {
            addTagBtn.focus();
          }
        }
        if (nextTargetBudget !== activeTargetBudget && currentActiveEl !== customBudgetInput) {
          activeTargetBudget = nextTargetBudget;
          syncBudgetControlsUI();
        }
        if (!editingIdeaId && JSON.stringify(nextGiftIdeas) !== JSON.stringify(activeGiftIdeas)) {
          activeGiftIdeas = nextGiftIdeas;
          renderGiftIdeas();
        }
        var nextShipping = normalizeShippingAddressState(
          profile && profile.shippingAddress,
          profile && profile.deliveryZip
        );
        var nextPhone = cleanShippingText(
          profile && profile.recipientPhone,
          MAX_RECIPIENT_PHONE_LENGTH
        );
        var syncDeliveryInput = function (el, val, assignFn) {
          if (currentActiveEl !== el && el.value !== val) {
            assignFn(val);
            el.value = val;
          }
        };
        syncDeliveryInput(deliveryStreetInput, nextShipping.street, function (v) {
          activeShippingAddress.street = v;
        });
        syncDeliveryInput(deliveryUnitInput, nextShipping.unit, function (v) {
          activeShippingAddress.unit = v;
        });
        syncDeliveryInput(deliveryCityInput, nextShipping.city, function (v) {
          activeShippingAddress.city = v;
        });
        syncDeliveryInput(deliveryStateInput, nextShipping.state, function (v) {
          activeShippingAddress.state = v;
        });
        syncDeliveryInput(deliveryPostalInput, nextShipping.postalCode, function (v) {
          activeShippingAddress.postalCode = v;
        });
        syncDeliveryInput(deliveryPhoneInput, nextPhone, function (v) {
          activeRecipientPhone = v;
        });
        showDeliverySavedBadge();
        notifyCheckoutDetailsChanged();
        if (profile) {
          showSavedBadge();
        } else {
          notesSavedBadge.classList.add('hidden');
          notesSavedBadge.textContent = '';
        }
      }

      renderTagChips();
      syncBudgetControlsUI();
      syncFormStatusToggle();
      renderGiftIdeas();
      notesSection.appendChild(notesHeader);
      notesSection.appendChild(tagsRow);
      notesSection.appendChild(budgetSection);
      notesSection.appendChild(giftIdeasList);
      notesSection.appendChild(addIdeaForm);
      notesSection.appendChild(giftNotesInput);

      return {
        elements: {
          tonePillsGroup: tonePillsGroup,
          relationshipSelect: relationshipSelect,
          regenerateBtn: regenerateBtn,
          greetingTextarea: greetingTextarea,
          claimLinkWrap: claimLinkWrap,
          claimLinkInput: claimLinkInput,
          shareToggleRow: shareToggleRow,
          includeGiftCheckbox: includeGiftCheckbox,
          shareStatusBadge: shareStatusBadge,
          shareHint: shareHint,
          shareRow: shareRow,
          copyBtn: copyBtn,
          whatsappLink: whatsappLink,
          emailLink: emailLink,
          notesSection: notesSection,
          notesHeader: notesHeader,
          notesSavedBadge: notesSavedBadge,
          tagsRow: tagsRow,
          addTagBtn: addTagBtn,
          tagInput: tagInput,
          budgetSection: budgetSection,
          budgetChipsRow: budgetChipsRow,
          customBudgetInput: customBudgetInput,
          giftIdeasList: giftIdeasList,
          addIdeaForm: addIdeaForm,
          ideaNameInput: ideaNameInput,
          ideaUrlInput: ideaUrlInput,
          ideaPriceInput: ideaPriceInput,
          ideaNoteInput: ideaNoteInput,
          ideaErrorHint: ideaErrorHint,
          ideaSaveBtn: ideaSaveBtn,
          ideaCancelBtn: ideaCancelBtn,
          giftNotesInput: giftNotesInput,
          deliverySection: deliverySection,
          deliveryHeader: deliveryHeader,
          deliveryToggleBtn: deliveryToggleBtn,
          deliverySavedBadge: deliverySavedBadge,
          deliveryBody: deliveryBody,
          deliveryStreetInput: deliveryStreetInput,
          deliveryUnitInput: deliveryUnitInput,
          deliveryCityInput: deliveryCityInput,
          deliveryStateInput: deliveryStateInput,
          deliveryPostalInput: deliveryPostalInput,
          deliveryPhoneInput: deliveryPhoneInput,
        },
        updateShareLinks: updateShareLinks,
        applyExternalProfile: applyExternalProfile,
        getProfileState: getProfileState,
        setDeliveryZipExternal: setDeliveryZipExternal,
        showSavedBadge: showSavedBadge,
        showDeliverySavedBadge: showDeliverySavedBadge,
        getActiveShareState: getActiveShareState,
      };
    }

    return {
      GREETING_TONES: GREETING_TONES,
      TONE_LABELS: TONE_LABELS,
      RELATIONSHIP_OPTIONS: RELATIONSHIP_OPTIONS,
      MAX_SHIPPING_STREET_LENGTH: MAX_SHIPPING_STREET_LENGTH,
      MAX_SHIPPING_UNIT_LENGTH: MAX_SHIPPING_UNIT_LENGTH,
      MAX_SHIPPING_CITY_LENGTH: MAX_SHIPPING_CITY_LENGTH,
      MAX_SHIPPING_STATE_LENGTH: MAX_SHIPPING_STATE_LENGTH,
      MAX_SHIPPING_POSTAL_LENGTH: MAX_SHIPPING_POSTAL_LENGTH,
      MAX_RECIPIENT_PHONE_LENGTH: MAX_RECIPIENT_PHONE_LENGTH,
      formatShippingAddressForCopy: formatShippingAddressForCopy,
      hasShippingDetails: hasShippingDetails,
      buildEmailSubject: buildEmailSubject,
      buildFallbackShareState: buildFallbackShareState,
      createCheckoutCopyBar: createCheckoutCopyBar,
      createGreetingShareProfileUI: createGreetingShareProfileUI,
    };
  }
);
