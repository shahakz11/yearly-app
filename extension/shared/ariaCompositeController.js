/**
 * Shared WAI-ARIA composite widget controller for Chrome Extension MV3
 * popup and content scripts (including Shadow DOM modals).
 *
 * Supports:
 * - `radiogroup` mode (WCAG 2.2 SC 2.1.1 / 4.1.2 / 1.3.1, Techniques G202, G108, ARIA17):
 *   roving tabindex, aria-checked, click selection, and ArrowRight/ArrowDown/
 *   ArrowLeft/ArrowUp/Home/End navigation with wraparound and disabled-item skipping.
 * - `tablist` mode (WCAG 2.2 SC 2.1.1 / 4.1.2 / 1.3.1, Techniques ARIA14, ARIA16):
 *   roving tabindex, aria-selected, ArrowLeft/ArrowRight/Home/End navigation with
 *   wraparound and disabled-item skipping, plus automatic id, aria-controls,
 *   role="tabpanel", and aria-labelledby wiring.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var controllerModule = factory();
    root.AutoGifterAriaCompositeController = controllerModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterAriaCompositeController = controllerModule;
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

    var autoIdCounter = 0;

    function nextAutoId(prefix) {
      autoIdCounter += 1;
      return (prefix || 'ag-composite') + '-' + autoIdCounter;
    }

    function toArray(list) {
      if (!list) return [];
      if (Array.isArray(list)) {
        var copy = [];
        for (var i = 0; i < list.length; i++) {
          if (list[i]) copy.push(list[i]);
        }
        return copy;
      }
      var result = [];
      for (var j = 0; j < list.length; j++) {
        if (list[j]) result.push(list[j]);
      }
      return result;
    }

    function defaultIsDisabled(item) {
      if (!item) return true;
      if (item.disabled === true) return true;
      if (item.hidden === true) return true;
      if (typeof item.getAttribute === 'function') {
        if (item.getAttribute('disabled') !== null) return true;
        if (item.getAttribute('aria-disabled') === 'true') return true;
        if (item.getAttribute('hidden') !== null) return true;
      }
      if (item.classList && typeof item.classList.contains === 'function') {
        if (
          item.classList.contains('hidden') ||
          item.classList.contains('autogifter-panel-hidden') ||
          item.classList.contains('popup-panel-hidden')
        ) {
          return true;
        }
      }
      return false;
    }

    function setRovingTabIndex(el, value) {
      if (!el) return;
      var strVal = String(value);
      if (typeof el.setAttribute === 'function') {
        el.setAttribute('tabindex', strVal);
      }
      try {
        el.tabIndex = value;
      } catch (_) {}
    }

    function resolveItemFromTarget(target, items, container) {
      var current = target;
      while (current && current !== container) {
        if (items.indexOf(current) !== -1) {
          return current;
        }
        current = current.parentNode;
      }
      return null;
    }

    function createCompositeController(options) {
      var opts = options && typeof options === 'object' ? options : {};
      var container = opts.container || null;
      if (!container) {
        return null;
      }

      if (
        container._ariaCompositeController &&
        typeof container._ariaCompositeController.destroy === 'function'
      ) {
        container._ariaCompositeController.destroy();
      }

      var mode = opts.mode === 'tablist' ? 'tablist' : 'radiogroup';
      var containerRole = mode === 'tablist' ? 'tablist' : 'radiogroup';
      var itemRole = mode === 'tablist' ? 'tab' : 'radio';
      var stateAttr = mode === 'tablist' ? 'aria-selected' : 'aria-checked';
      var activeClass =
        opts.activeClass === null || opts.activeClass === ''
          ? ''
          : typeof opts.activeClass === 'string'
            ? opts.activeClass
            : 'active';
      var stopPropagation = Boolean(opts.stopPropagation);
      var onSelect = typeof opts.onSelect === 'function' ? opts.onSelect : null;
      var customIsDisabled = typeof opts.isDisabled === 'function' ? opts.isDisabled : null;
      var idPrefix = typeof opts.idPrefix === 'string' && opts.idPrefix ? opts.idPrefix : '';
      var panelsRef = opts.panels || null;
      var getPanelFn = typeof opts.getPanel === 'function' ? opts.getPanel : null;

      if (typeof container.setAttribute === 'function') {
        if (!container.getAttribute || !container.getAttribute('role')) {
          container.setAttribute('role', containerRole);
        }
        if (
          typeof opts.ariaLabel === 'string' &&
          opts.ariaLabel &&
          (!container.getAttribute || !container.getAttribute('aria-label'))
        ) {
          container.setAttribute('aria-label', opts.ariaLabel);
        }
      }

      function getItems() {
        if (typeof opts.items === 'function') {
          return toArray(opts.items());
        }
        if (opts.items) {
          return toArray(opts.items);
        }
        if (
          typeof opts.itemSelector === 'string' &&
          opts.itemSelector &&
          typeof container.querySelectorAll === 'function'
        ) {
          return toArray(container.querySelectorAll(opts.itemSelector));
        }
        if (typeof container.querySelectorAll === 'function') {
          return toArray(container.querySelectorAll('[role="' + itemRole + '"]'));
        }
        return [];
      }

      function isItemDisabled(item) {
        if (customIsDisabled) {
          return Boolean(customIsDisabled(item));
        }
        return defaultIsDisabled(item);
      }

      function getEnabledItems() {
        var all = getItems();
        var enabled = [];
        for (var i = 0; i < all.length; i++) {
          if (!isItemDisabled(all[i])) {
            enabled.push(all[i]);
          }
        }
        return enabled;
      }

      function ensureItemRoles(items) {
        for (var i = 0; i < items.length; i++) {
          var el = items[i];
          if (typeof el.setAttribute === 'function') {
            if (!el.getAttribute || !el.getAttribute('role')) {
              el.setAttribute('role', itemRole);
            }
          }
        }
      }

      function resolvePanelForTab(tab, index) {
        if (getPanelFn) {
          return getPanelFn(tab, index) || null;
        }
        if (Array.isArray(panelsRef)) {
          return panelsRef[index] || null;
        }
        if (panelsRef && typeof panelsRef === 'object' && tab.dataset) {
          var key = tab.dataset.tab || tab.dataset.subtab || tab.dataset.mode || '';
          if (key && panelsRef[key]) {
            return panelsRef[key];
          }
        }
        if (typeof tab.getAttribute === 'function') {
          var controlsId = tab.getAttribute('aria-controls');
          if (controlsId) {
            var rootNode = typeof tab.getRootNode === 'function' ? tab.getRootNode() : null;
            if (rootNode && typeof rootNode.getElementById === 'function') {
              var foundInRoot = rootNode.getElementById(controlsId);
              if (foundInRoot) return foundInRoot;
            }
            if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
              return document.getElementById(controlsId);
            }
          }
        }
        return null;
      }

      function wirePanels(nextPanels) {
        if (mode !== 'tablist') return;
        if (nextPanels !== undefined) {
          panelsRef = nextPanels;
        }
        var items = getItems();
        ensureItemRoles(items);
        for (var i = 0; i < items.length; i++) {
          var tab = items[i];
          if (!tab.id) {
            tab.id = idPrefix ? idPrefix + '-tab-' + i : nextAutoId('ag-tab');
          }
          var panel = resolvePanelForTab(tab, i);
          if (panel) {
            if (!panel.id) {
              var existingControls =
                typeof tab.getAttribute === 'function' ? tab.getAttribute('aria-controls') : null;
              panel.id =
                existingControls ||
                (idPrefix ? idPrefix + '-panel-' + i : nextAutoId('ag-tabpanel'));
            }
            if (typeof tab.setAttribute === 'function') {
              tab.setAttribute('aria-controls', panel.id);
            }
            if (typeof panel.setAttribute === 'function') {
              panel.setAttribute('role', 'tabpanel');
              panel.setAttribute('aria-labelledby', tab.id);
            }
          }
        }
      }

      function findActiveItem(items) {
        if (typeof opts.getActiveItem === 'function') {
          var fromGetter = opts.getActiveItem(items);
          if (fromGetter && items.indexOf(fromGetter) !== -1) {
            return fromGetter;
          }
        }
        for (var i = 0; i < items.length; i++) {
          if (
            typeof items[i].getAttribute === 'function' &&
            items[i].getAttribute(stateAttr) === 'true'
          ) {
            return items[i];
          }
        }
        if (activeClass) {
          for (var j = 0; j < items.length; j++) {
            if (
              items[j].classList &&
              typeof items[j].classList.contains === 'function' &&
              items[j].classList.contains(activeClass)
            ) {
              return items[j];
            }
          }
        }
        var enabled = getEnabledItems();
        return enabled.length > 0 ? enabled[0] : items[0] || null;
      }

      function resolveTargetItem(itemOrIndex, items) {
        if (typeof itemOrIndex === 'number') {
          return items[itemOrIndex] || null;
        }
        if (itemOrIndex && items.indexOf(itemOrIndex) !== -1) {
          return itemOrIndex;
        }
        return null;
      }

      function sync(activeItemOrIndex) {
        var items = getItems();
        ensureItemRoles(items);
        if (items.length === 0) return null;

        var target =
          activeItemOrIndex !== undefined
            ? resolveTargetItem(activeItemOrIndex, items)
            : findActiveItem(items);

        var enabledItems = getEnabledItems();
        var focusableTarget = target;
        if (!focusableTarget || isItemDisabled(focusableTarget)) {
          focusableTarget = enabledItems.length > 0 ? enabledItems[0] : null;
        }

        for (var i = 0; i < items.length; i++) {
          var el = items[i];
          var isSelected = el === target;
          var isTabbable = el === focusableTarget;

          if (typeof el.setAttribute === 'function') {
            el.setAttribute(stateAttr, isSelected ? 'true' : 'false');
          }
          if (activeClass && el.classList) {
            if (isSelected) {
              el.classList.add(activeClass);
            } else {
              el.classList.remove(activeClass);
            }
          }
          setRovingTabIndex(el, isTabbable ? 0 : -1);
        }

        return target;
      }

      function select(itemOrIndex, selectOpts) {
        var items = getItems();
        var target = resolveTargetItem(itemOrIndex, items);
        if (!target || isItemDisabled(target)) {
          return null;
        }
        var sOpts = selectOpts && typeof selectOpts === 'object' ? selectOpts : {};
        sync(target);
        if (sOpts.focus && typeof target.focus === 'function') {
          try {
            target.focus();
          } catch (_) {}
        }
        if (onSelect) {
          onSelect(target, items.indexOf(target), {
            trigger: sOpts.trigger || 'programmatic',
            key: sOpts.key || null,
          });
        }
        return target;
      }

      function isHandledKey(key) {
        if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End') {
          return true;
        }
        if (mode === 'radiogroup' && (key === 'ArrowUp' || key === 'ArrowDown')) {
          return true;
        }
        return false;
      }

      function handleKeydown(e) {
        if (!e || !isHandledKey(e.key)) return;

        var items = getItems();
        var targetItem = resolveItemFromTarget(e.target, items, container);
        if (!targetItem && e.target !== container) return;

        if (typeof e.preventDefault === 'function') {
          e.preventDefault();
        }
        if (stopPropagation && typeof e.stopPropagation === 'function') {
          e.stopPropagation();
        }

        var enabled = getEnabledItems();
        if (enabled.length === 0) return;

        var currentIndex = targetItem ? enabled.indexOf(targetItem) : -1;
        if (currentIndex === -1) {
          var activeItem = findActiveItem(items);
          currentIndex = activeItem ? enabled.indexOf(activeItem) : -1;
        }
        if (currentIndex === -1) {
          currentIndex = 0;
        }

        var nextIndex = currentIndex;
        if (e.key === 'ArrowRight' || (mode === 'radiogroup' && e.key === 'ArrowDown')) {
          nextIndex = (currentIndex + 1) % enabled.length;
        } else if (e.key === 'ArrowLeft' || (mode === 'radiogroup' && e.key === 'ArrowUp')) {
          nextIndex = (currentIndex - 1 + enabled.length) % enabled.length;
        } else if (e.key === 'Home') {
          nextIndex = 0;
        } else if (e.key === 'End') {
          nextIndex = enabled.length - 1;
        }

        var nextItem = enabled[nextIndex];
        if (nextItem) {
          select(nextItem, { focus: true, trigger: 'keyboard', key: e.key });
        }
      }

      function handleClick(e) {
        if (!e) return;
        var items = getItems();
        var clickedItem = resolveItemFromTarget(e.target, items, container);
        if (!clickedItem) return;
        if (stopPropagation && typeof e.stopPropagation === 'function') {
          e.stopPropagation();
        }
        if (isItemDisabled(clickedItem)) return;
        select(clickedItem, { focus: false, trigger: 'click' });
      }

      container.addEventListener('keydown', handleKeydown);
      container.addEventListener('click', handleClick);

      if (mode === 'tablist') {
        wirePanels();
      }
      sync(opts.initialIndex !== undefined ? opts.initialIndex : undefined);

      function destroy() {
        container.removeEventListener('keydown', handleKeydown);
        container.removeEventListener('click', handleClick);
        if (container._ariaCompositeController === controller) {
          container._ariaCompositeController = null;
        }
      }

      var controller = {
        container: container,
        mode: mode,
        sync: sync,
        select: select,
        wirePanels: wirePanels,
        getItems: getItems,
        getEnabledItems: getEnabledItems,
        destroy: destroy,
      };

      container._ariaCompositeController = controller;
      return controller;
    }

    return {
      createCompositeController: createCompositeController,
    };
  }
);
