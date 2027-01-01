/**
 * Shared floral preference sanitization, delivery ZIP validation, ZIP input strip,
 * and collapsible floral facet filter UI controller for Chrome Extension MV3
 * content script modal and popup surfaces.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var uiModule = factory();
    root.AutoGifterFloralControlsUI = uiModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterFloralControlsUI = uiModule;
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

    var facetsBodyIdCounter = 0;

    function escapeAttrValue(val) {
      return String(val || '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
    }

    function isNodeInside(container, node) {
      if (!container || !node) return false;
      if (typeof container.contains === 'function') {
        try {
          return container.contains(node);
        } catch (_) {}
      }
      var cur = node;
      while (cur) {
        if (cur === container) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    function getActiveElementForNode(node, shadowRoot) {
      if (shadowRoot && shadowRoot.activeElement) {
        return shadowRoot.activeElement;
      }
      if (node && typeof node.getRootNode === 'function') {
        try {
          var root = node.getRootNode();
          if (root && root.activeElement) {
            return root.activeElement;
          }
        } catch (_) {}
      }
      if (typeof document !== 'undefined' && document.activeElement) {
        return document.activeElement;
      }
      return null;
    }

    var FALLBACK_FLORAL_FACET_OPTIONS = {
      categories: [
        { value: 'bouquet', label: 'Bouquets' },
        { value: 'plant', label: 'Plants' },
        { value: 'balloon', label: 'Balloons' },
        { value: 'basket', label: 'Baskets' },
      ],
      colors: [
        { value: 'pink', label: 'Pink' },
        { value: 'red', label: 'Red' },
        { value: 'white', label: 'White' },
        { value: 'yellow', label: 'Yellow' },
        { value: 'orange', label: 'Orange' },
        { value: 'purple', label: 'Purple' },
        { value: 'blue', label: 'Blue' },
      ],
      stemTypes: [
        { value: 'roses', label: 'Roses' },
        { value: 'lilies', label: 'Lilies' },
        { value: 'daisies', label: 'Daisies' },
        { value: 'carnations', label: 'Carnations' },
        { value: 'hydrangea', label: 'Hydrangea' },
        { value: 'tulips', label: 'Tulips' },
        { value: 'sunflowers', label: 'Sunflowers' },
      ],
    };

    function sanitizeFloralPrefs(rawPrefs, core) {
      if (core && typeof core.sanitizeFloralPreferences === 'function') {
        return core.sanitizeFloralPreferences(rawPrefs);
      }
      var src = rawPrefs && typeof rawPrefs === 'object' ? rawPrefs : {};
      return {
        floralCategory: typeof src.floralCategory === 'string' ? src.floralCategory : '',
        colors: Array.isArray(src.colors) ? src.colors.slice() : [],
        stemTypes: Array.isArray(src.stemTypes) ? src.stemTypes.slice() : [],
        vaseIncluded: Boolean(src.vaseIncluded),
        petSafe: Boolean(src.petSafe),
      };
    }

    function countActiveFloralFacets(prefs, core) {
      var p = sanitizeFloralPrefs(prefs, core);
      return (
        (p.floralCategory ? 1 : 0) +
        p.colors.length +
        p.stemTypes.length +
        (p.vaseIncluded ? 1 : 0) +
        (p.petSafe ? 1 : 0)
      );
    }

    function validateDeliveryZip(zipValue, core) {
      if (core && typeof core.validateDeliveryPostalCode === 'function') {
        return core.validateDeliveryPostalCode(zipValue);
      }
      var trimmed = String(zipValue || '').trim();
      if (!trimmed) {
        return {
          isValid: false,
          isEmpty: true,
          isSupported: false,
          normalized: '',
          status: 'empty',
          message: '',
        };
      }
      var usMatch = trimmed.match(/^(\d{5})(?:[-\s]?\d{4})?$/);
      if (usMatch) {
        return {
          isValid: true,
          isEmpty: false,
          isSupported: true,
          country: 'US',
          normalized: usMatch[1],
          status: 'supported',
          message: 'US delivery ready (FloristOne US & Canada)',
        };
      }
      return {
        isValid: false,
        isEmpty: false,
        isSupported: false,
        normalized: trimmed,
        status: 'unsupported',
        message:
          'FloristOne delivers to US & Canada postal codes only. Try a global digital gift card instead.',
      };
    }

    function getA11yHelpers() {
      if (typeof window !== 'undefined' && window.AutoGifterA11yHelpers) {
        return window.AutoGifterA11yHelpers;
      }
      if (typeof globalThis !== 'undefined' && globalThis.AutoGifterA11yHelpers) {
        return globalThis.AutoGifterA11yHelpers;
      }
      try {
        return require('./a11yHelpers.js');
      } catch (_e) {
        return null;
      }
    }

    function formatLabelInName(visibleLabel, contextSuffix) {
      var a11y = getA11yHelpers();
      if (a11y && typeof a11y.buildLabelInName === 'function') {
        return a11y.buildLabelInName(visibleLabel, contextSuffix);
      }
      var cleanLabel = String(visibleLabel || '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/:+$/, '')
        .trim();
      var cleanSuffix = String(contextSuffix || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleanLabel) return cleanSuffix;
      if (!cleanSuffix) return cleanLabel;
      return cleanLabel + ': ' + cleanSuffix;
    }

    function createFloralControlsController(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var core = opts.core || null;
      var recipientName = typeof opts.recipientName === 'string' ? opts.recipientName : '';
      var shadowRoot = opts.shadowRoot || null;
      var hiddenClass =
        typeof opts.hiddenClass === 'string' && opts.hiddenClass ? opts.hiddenClass : 'hidden';
      var classes = opts.classes && typeof opts.classes === 'object' ? opts.classes : {};

      var clsZipStrip = classes.zipStrip || 'popup-zip-bar';
      var clsZipRow = classes.zipRow || 'popup-zip-input-row';
      var clsZipLabel = classes.zipLabel || 'popup-zip-label';
      var clsZipInput = classes.zipInput || 'popup-zip-input';
      var clsZipSaveBtn = classes.zipSaveBtn || 'popup-zip-save-btn';
      var clsZipStatus = classes.zipStatus || 'popup-zip-status';
      var clsZipStatusText = classes.zipStatusText || 'popup-zip-status-text';
      var clsZipFallbackBtn = classes.zipFallbackBtn || 'popup-zip-fallback-btn';
      var clsFacetsWrap = classes.facetsWrap || 'popup-floral-facets';
      var clsFacetsToggle = classes.facetsToggle || 'popup-floral-facets-toggle';
      var clsFacetsBody = classes.facetsBody || 'popup-floral-facets-body';
      var clsFacetGroup = classes.facetGroup || 'popup-facet-group';
      var clsFacetGroupLabel = classes.facetGroupLabel || 'popup-facet-group-label';
      var clsFacetPills = classes.facetPills || 'popup-facet-pills';
      var clsFacetPill = classes.facetPill || 'popup-facet-pill';
      var clsFacetActions = classes.facetActions || 'popup-facet-actions';
      var clsFacetSaveBtn = classes.facetSaveBtn || 'popup-facet-save-btn';
      var clsFacetResetBtn = classes.facetResetBtn || 'popup-facet-clear-btn';

      var zipInputId = typeof opts.zipInputId === 'string' ? opts.zipInputId : '';
      var zipLabelText = typeof opts.zipLabelText === 'string' ? opts.zipLabelText : 'Sending to:';
      var zipPlaceholder =
        typeof opts.zipPlaceholder === 'string' ? opts.zipPlaceholder : 'ZIP / Postal (e.g. 10001)';
      var zipSaveLabel = typeof opts.zipSaveLabel === 'string' ? opts.zipSaveLabel : 'Save';
      var zipFallbackLabel =
        typeof opts.zipFallbackLabel === 'string'
          ? opts.zipFallbackLabel
          : 'Switch to digital gift cards';
      var showFacetSaveButton = Boolean(opts.showFacetSaveButton);
      var facetSaveLabel =
        typeof opts.facetSaveLabel === 'string' ? opts.facetSaveLabel : 'Save preferences';
      var facetResetLabel =
        typeof opts.facetResetLabel === 'string' ? opts.facetResetLabel : 'Reset';

      var onFilterChange = typeof opts.onFilterChange === 'function' ? opts.onFilterChange : null;
      var onSave = typeof opts.onSave === 'function' ? opts.onSave : null;
      var onReset = typeof opts.onReset === 'function' ? opts.onReset : null;
      var onFallbackToGiftCards =
        typeof opts.onFallbackToGiftCards === 'function' ? opts.onFallbackToGiftCards : null;
      var canShowFallback =
        typeof opts.canShowFallback === 'function'
          ? opts.canShowFallback
          : function () {
              return true;
            };

      var internalDeliveryZip =
        typeof opts.initialDeliveryZip === 'string' ? opts.initialDeliveryZip : '';
      var internalFloralPrefs = sanitizeFloralPrefs(opts.initialFloralPrefs, core);

      function getDeliveryZip() {
        if (typeof opts.getDeliveryZip === 'function') {
          var v = opts.getDeliveryZip();
          return typeof v === 'string' ? v : '';
        }
        return internalDeliveryZip;
      }

      function setDeliveryZip(nextZip) {
        var normalized = typeof nextZip === 'string' ? nextZip : '';
        if (typeof opts.setDeliveryZip === 'function') {
          opts.setDeliveryZip(normalized);
        } else {
          internalDeliveryZip = normalized;
        }
      }

      function getFloralPrefs() {
        if (typeof opts.getFloralPrefs === 'function') {
          return opts.getFloralPrefs() || sanitizeFloralPrefs(null, core);
        }
        return internalFloralPrefs;
      }

      function setFloralPrefs(nextPrefs) {
        var sanitized = sanitizeFloralPrefs(nextPrefs, core);
        if (typeof opts.setFloralPrefs === 'function') {
          opts.setFloralPrefs(sanitized);
        } else {
          internalFloralPrefs = sanitized;
        }
      }

      // Delivery ZIP strip
      var zipStrip = document.createElement('div');
      zipStrip.className = clsZipStrip;

      var zipRow = document.createElement('div');
      zipRow.className = clsZipRow;

      var zipLabel = document.createElement('label');
      zipLabel.className = clsZipLabel;
      if (zipInputId) {
        zipLabel.htmlFor = zipInputId;
        zipLabel.setAttribute('for', zipInputId);
      }
      zipLabel.textContent = zipLabelText;

      var zipInput = document.createElement('input');
      if (zipInputId) {
        zipInput.id = zipInputId;
        zipLabel.htmlFor = zipInputId;
      }
      zipInput.type = 'text';
      zipInput.className = clsZipInput;
      zipInput.maxLength = 16;
      zipInput.placeholder = zipPlaceholder;
      zipInput.value = getDeliveryZip();
      zipInput.setAttribute(
        'aria-label',
        formatLabelInName(
          zipLabelText,
          'recipient delivery ZIP or postal code for ' + recipientName
        )
      );

      var zipSaveBtn = document.createElement('button');
      zipSaveBtn.type = 'button';
      zipSaveBtn.className = clsZipSaveBtn;
      zipSaveBtn.textContent = zipSaveLabel;

      zipRow.appendChild(zipLabel);
      zipRow.appendChild(zipInput);
      zipRow.appendChild(zipSaveBtn);
      zipStrip.appendChild(zipRow);

      var zipStatus = document.createElement('div');
      zipStatus.className = clsZipStatus + ' ' + hiddenClass;
      zipStatus.setAttribute('role', 'status');
      zipStatus.setAttribute('aria-live', 'polite');

      var zipStatusText = document.createElement('span');
      zipStatusText.className = clsZipStatusText;
      zipStatus.appendChild(zipStatusText);

      var zipFallbackBtn = document.createElement('button');
      zipFallbackBtn.type = 'button';
      zipFallbackBtn.className = clsZipFallbackBtn + ' ' + hiddenClass;
      zipFallbackBtn.textContent = zipFallbackLabel;
      zipFallbackBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (onFallbackToGiftCards) {
          onFallbackToGiftCards();
        }
      });
      zipStatus.appendChild(zipFallbackBtn);
      zipStrip.appendChild(zipStatus);

      // Collapsible floral facet controls
      var facetsWrap = document.createElement('div');
      facetsWrap.className = clsFacetsWrap;

      var facetsBodyId =
        typeof opts.facetsBodyId === 'string' && opts.facetsBodyId.trim()
          ? opts.facetsBodyId.trim()
          : 'autogifter-facets-body-' + ++facetsBodyIdCounter;

      var facetsToggle = document.createElement('button');
      facetsToggle.type = 'button';
      facetsToggle.className = clsFacetsToggle;
      facetsToggle.setAttribute('aria-expanded', 'false');
      facetsToggle.setAttribute('aria-controls', facetsBodyId);
      facetsWrap.appendChild(facetsToggle);

      var facetsBody = document.createElement('div');
      facetsBody.id = facetsBodyId;
      facetsBody.className = clsFacetsBody + ' ' + hiddenClass;
      facetsWrap.appendChild(facetsBody);

      function updateFacetsToggleLabel() {
        var count = countActiveFloralFacets(getFloralPrefs(), core);
        var isOpen = !facetsBody.classList.contains(hiddenClass);
        facetsToggle.textContent =
          'Floral Filters' + (count > 0 ? ' (' + count + ')' : '') + (isOpen ? ' ▴' : ' ▾');
      }

      facetsToggle.addEventListener('click', function (e) {
        e.stopPropagation();
        var opening = facetsBody.classList.contains(hiddenClass);
        if (opening) {
          facetsBody.classList.remove(hiddenClass);
          facetsToggle.setAttribute('aria-expanded', 'true');
        } else {
          facetsBody.classList.add(hiddenClass);
          facetsToggle.setAttribute('aria-expanded', 'false');
        }
        updateFacetsToggleLabel();
      });

      function updateZipStatus() {
        var check = validateDeliveryZip(getDeliveryZip(), core);
        zipStatus.classList.remove('is-supported', 'is-warning');
        if (check.isEmpty) {
          zipStatus.classList.add(hiddenClass);
          zipFallbackBtn.classList.add(hiddenClass);
          zipStatusText.textContent = '';
          return check;
        }
        zipStatus.classList.remove(hiddenClass);
        if (check.isSupported) {
          zipStatus.classList.add('is-supported');
          zipStatusText.textContent = '✓ ' + check.message;
          zipFallbackBtn.classList.add(hiddenClass);
        } else {
          zipStatus.classList.add('is-warning');
          zipStatusText.textContent = '⚠️ ' + check.message;
          if (canShowFallback()) {
            zipFallbackBtn.classList.remove(hiddenClass);
          } else {
            zipFallbackBtn.classList.add(hiddenClass);
          }
        }
        return check;
      }

      function orderFacetOptionsFallback(facetOptions, facetCounts, currentPrefs) {
        var hasCounts = Boolean(facetCounts && typeof facetCounts === 'object');
        var buildList = function (rawList, countMap, isSelectedFn) {
          var out = [];
          for (var i = 0; i < rawList.length; i++) {
            var opt = rawList[i];
            var cnt = countMap && countMap[opt.value] ? countMap[opt.value] : 0;
            var selected = Boolean(isSelectedFn(opt.value));
            if (hasCounts && cnt <= 0 && !selected) continue;
            out.push({ value: opt.value, label: opt.label, count: cnt, selected: selected });
          }
          if (hasCounts) {
            out.sort(function (a, b) {
              return b.count !== a.count
                ? b.count - a.count
                : a.label.toLowerCase().localeCompare(b.label.toLowerCase());
            });
          }
          return out;
        };
        var attrDefs = [
          { value: 'vaseIncluded', label: 'Vase Included' },
          { value: 'petSafe', label: 'Pet-Safe' },
        ];
        var attrMap = hasCounts
          ? {
              vaseIncluded: facetCounts.vaseIncluded || 0,
              petSafe: facetCounts.petSafe || 0,
            }
          : null;
        return {
          categories: buildList(
            facetOptions.categories,
            hasCounts ? facetCounts.floralCategory : null,
            function (v) {
              return currentPrefs.floralCategory === v;
            }
          ),
          colors: buildList(
            facetOptions.colors,
            hasCounts ? facetCounts.colors : null,
            function (v) {
              return currentPrefs.colors.indexOf(v) !== -1;
            }
          ),
          stemTypes: buildList(
            facetOptions.stemTypes,
            hasCounts ? facetCounts.stemTypes : null,
            function (v) {
              return currentPrefs.stemTypes.indexOf(v) !== -1;
            }
          ),
          attributes: buildList(attrDefs, attrMap, function (v) {
            return v === 'vaseIncluded' ? currentPrefs.vaseIncluded : currentPrefs.petSafe;
          }),
        };
      }

      function renderFacetControls(facetCounts) {
        var activeElBeforeRender = getActiveElementForNode(facetsBody, shadowRoot);
        var hadFocusInsideFacets = isNodeInside(facetsBody, activeElBeforeRender);
        var restoreSelector = '';
        if (hadFocusInsideFacets && activeElBeforeRender) {
          var activeFacetKey =
            (activeElBeforeRender.dataset && activeElBeforeRender.dataset.facetKey) ||
            (typeof activeElBeforeRender.getAttribute === 'function'
              ? activeElBeforeRender.getAttribute('data-facet-key')
              : '');
          var activeFacetVal =
            (activeElBeforeRender.dataset && activeElBeforeRender.dataset.facetValue) ||
            (typeof activeElBeforeRender.getAttribute === 'function'
              ? activeElBeforeRender.getAttribute('data-facet-value')
              : '');
          if (activeFacetKey && activeFacetVal) {
            restoreSelector =
              'button[data-facet-key="' +
              escapeAttrValue(activeFacetKey) +
              '"][data-facet-value="' +
              escapeAttrValue(activeFacetVal) +
              '"]';
          } else if (
            activeElBeforeRender.classList &&
            activeElBeforeRender.classList.contains(clsFacetResetBtn)
          ) {
            restoreSelector = '.' + clsFacetResetBtn;
          } else if (
            activeElBeforeRender.classList &&
            activeElBeforeRender.classList.contains(clsFacetSaveBtn)
          ) {
            restoreSelector = '.' + clsFacetSaveBtn;
          }
        }

        facetsBody.innerHTML = '';
        var currentPrefs = getFloralPrefs();
        var facetOptions = (core && core.FLORAL_FACET_OPTIONS) || FALLBACK_FLORAL_FACET_OPTIONS;
        var ordered =
          core && typeof core.getOrderedFloralFacetOptions === 'function'
            ? core.getOrderedFloralFacetOptions({
                facetCounts: facetCounts,
                activePrefs: currentPrefs,
                facetOptions: facetOptions,
              })
            : orderFacetOptionsFallback(facetOptions, facetCounts, currentPrefs);

        var buildGroup = function (label, list, onToggleFn) {
          if (!Array.isArray(list) || list.length === 0) return;
          var groupSlug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          var groupLabelId = facetsBodyId + '-group-' + groupSlug;
          var group = document.createElement('div');
          group.className = clsFacetGroup;
          group.setAttribute('role', 'group');
          group.setAttribute('aria-labelledby', groupLabelId);
          var lbl = document.createElement('span');
          lbl.id = groupLabelId;
          lbl.className = clsFacetGroupLabel;
          lbl.textContent = label;
          group.appendChild(lbl);
          var row = document.createElement('div');
          row.className = clsFacetPills;
          list.forEach(function (opt) {
            var active = Boolean(opt.selected);
            var cnt = typeof opt.count === 'number' ? opt.count : 0;
            var pill = document.createElement('button');
            pill.type = 'button';
            pill.className = clsFacetPill + (active ? ' active' : '');
            pill.dataset.facetKey = label.toLowerCase();
            pill.dataset.facetValue = opt.value;
            pill.setAttribute('data-facet-key', label.toLowerCase());
            pill.setAttribute('data-facet-value', opt.value);
            pill.setAttribute('aria-pressed', active ? 'true' : 'false');
            pill.textContent = cnt > 0 ? opt.label + ' (' + cnt + ')' : opt.label;
            pill.addEventListener('click', function (e) {
              e.stopPropagation();
              onToggleFn(opt.value);
              if (onFilterChange) {
                onFilterChange();
              }
            });
            row.appendChild(pill);
          });
          group.appendChild(row);
          facetsBody.appendChild(group);
        };

        buildGroup('Category', ordered.categories, function (v) {
          var prefs = getFloralPrefs();
          prefs.floralCategory = prefs.floralCategory === v ? '' : v;
          setFloralPrefs(prefs);
        });

        buildGroup('Color', ordered.colors, function (v) {
          var prefs = getFloralPrefs();
          var idx = prefs.colors.indexOf(v);
          if (idx !== -1) prefs.colors.splice(idx, 1);
          else prefs.colors.push(v);
          setFloralPrefs(prefs);
        });

        buildGroup('Stem Type', ordered.stemTypes, function (v) {
          var prefs = getFloralPrefs();
          var idx = prefs.stemTypes.indexOf(v);
          if (idx !== -1) prefs.stemTypes.splice(idx, 1);
          else prefs.stemTypes.push(v);
          setFloralPrefs(prefs);
        });

        if (Array.isArray(ordered.attributes) && ordered.attributes.length > 0) {
          var attrGroupLabelId = facetsBodyId + '-group-attributes';
          var attrGroup = document.createElement('div');
          attrGroup.className = clsFacetGroup;
          attrGroup.setAttribute('role', 'group');
          attrGroup.setAttribute('aria-labelledby', attrGroupLabelId);
          var attrLbl = document.createElement('span');
          attrLbl.id = attrGroupLabelId;
          attrLbl.className = clsFacetGroupLabel;
          attrLbl.textContent = 'Attributes';
          attrGroup.appendChild(attrLbl);
          var attrRow = document.createElement('div');
          attrRow.className = clsFacetPills;
          ordered.attributes.forEach(function (attr) {
            var active = Boolean(attr.selected);
            var cnt = typeof attr.count === 'number' ? attr.count : 0;
            var pill = document.createElement('button');
            pill.type = 'button';
            pill.className = clsFacetPill + (active ? ' active' : '');
            pill.dataset.facetKey = attr.value;
            pill.dataset.facetValue = 'true';
            pill.setAttribute('data-facet-key', attr.value);
            pill.setAttribute('data-facet-value', 'true');
            pill.setAttribute('aria-pressed', active ? 'true' : 'false');
            pill.textContent = cnt > 0 ? attr.label + ' (' + cnt + ')' : attr.label;
            pill.addEventListener('click', function (e) {
              e.stopPropagation();
              var prefs = getFloralPrefs();
              if (attr.value === 'vaseIncluded') {
                prefs.vaseIncluded = !prefs.vaseIncluded;
              } else if (attr.value === 'petSafe') {
                prefs.petSafe = !prefs.petSafe;
              }
              setFloralPrefs(prefs);
              if (onFilterChange) {
                onFilterChange();
              }
            });
            attrRow.appendChild(pill);
          });
          attrGroup.appendChild(attrRow);
          facetsBody.appendChild(attrGroup);
        }

        var actionsRow = document.createElement('div');
        actionsRow.className = clsFacetActions;

        if (showFacetSaveButton) {
          var savePrefsBtn = document.createElement('button');
          savePrefsBtn.type = 'button';
          savePrefsBtn.className = clsFacetSaveBtn;
          savePrefsBtn.textContent = facetSaveLabel;
          savePrefsBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            if (onSave) {
              onSave({
                deliveryZip: getDeliveryZip(),
                floralPreferences: getFloralPrefs(),
              });
            }
          });
          actionsRow.appendChild(savePrefsBtn);
        }

        var resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = clsFacetResetBtn;
        resetBtn.textContent = facetResetLabel;
        resetBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          setFloralPrefs(sanitizeFloralPrefs(null, core));
          if (onReset) {
            onReset();
          } else if (onFilterChange) {
            onFilterChange();
          }
        });
        actionsRow.appendChild(resetBtn);
        facetsBody.appendChild(actionsRow);

        if (hadFocusInsideFacets) {
          var a11y = getA11yHelpers();
          var restoreCandidates = [];
          if (restoreSelector) restoreCandidates.push(restoreSelector);
          restoreCandidates.push('.' + clsFacetPill);
          restoreCandidates.push('.' + clsFacetResetBtn);
          if (a11y && typeof a11y.restoreFocusAfterRender === 'function') {
            a11y.restoreFocusAfterRender({
              rootNode: facetsBody,
              candidates: restoreCandidates,
              fallback: facetsToggle,
            });
          } else if (restoreSelector && typeof facetsBody.querySelector === 'function') {
            var rebuilt = facetsBody.querySelector(restoreSelector);
            if (rebuilt && typeof rebuilt.focus === 'function') {
              rebuilt.focus();
            } else if (typeof facetsToggle.focus === 'function') {
              facetsToggle.focus();
            }
          }
        }
      }

      zipInput.addEventListener('click', function (e) {
        e.stopPropagation();
      });

      zipInput.addEventListener('input', function () {
        var nextZip = String(zipInput.value || '')
          .trim()
          .slice(0, 16);
        setDeliveryZip(nextZip);
        if (onFilterChange) {
          onFilterChange();
        }
      });

      zipSaveBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var check = validateDeliveryZip(zipInput.value, core);
        var nextZip =
          check.isSupported && check.normalized
            ? check.normalized
            : String(zipInput.value || '')
                .trim()
                .slice(0, 16);
        setDeliveryZip(nextZip);
        zipInput.value = nextZip;
        if (onSave) {
          onSave({
            deliveryZip: nextZip,
            floralPreferences: getFloralPrefs(),
          });
        }
        if (onFilterChange) {
          onFilterChange();
        }
      });

      function syncControls(syncOpts) {
        var nextShadowRoot =
          syncOpts && syncOpts.shadowRoot !== undefined ? syncOpts.shadowRoot : shadowRoot;
        var zipFocused =
          (nextShadowRoot && nextShadowRoot.activeElement === zipInput) ||
          (typeof document !== 'undefined' && document.activeElement === zipInput);
        if (!zipFocused) {
          zipInput.value = getDeliveryZip();
        }
        if (onFilterChange) {
          onFilterChange();
        }
      }

      return {
        elements: {
          zipStrip: zipStrip,
          zipRow: zipRow,
          zipLabel: zipLabel,
          zipInput: zipInput,
          zipSaveBtn: zipSaveBtn,
          zipStatus: zipStatus,
          zipStatusText: zipStatusText,
          zipFallbackBtn: zipFallbackBtn,
          facetsWrap: facetsWrap,
          facetsToggle: facetsToggle,
          facetsBody: facetsBody,
        },
        updateZipStatus: updateZipStatus,
        renderFacetControls: renderFacetControls,
        updateFacetsToggleLabel: updateFacetsToggleLabel,
        syncControls: syncControls,
        getDeliveryZip: getDeliveryZip,
        setDeliveryZip: setDeliveryZip,
        getFloralPrefs: getFloralPrefs,
        setFloralPrefs: setFloralPrefs,
      };
    }

    return {
      FALLBACK_FLORAL_FACET_OPTIONS: FALLBACK_FLORAL_FACET_OPTIONS,
      sanitizeFloralPrefs: sanitizeFloralPrefs,
      countActiveFloralFacets: countActiveFloralFacets,
      validateDeliveryZip: validateDeliveryZip,
      createFloralControlsController: createFloralControlsController,
    };
  }
);
