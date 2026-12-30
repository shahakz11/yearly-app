/**
 * Reusable accessible dialog controller for Chrome Extension MV3 content scripts.
 *
 * Manages native HTML <dialog> showModal()/close() lifecycle with a fallback
 * focus-trap path when HTMLDialogElement.prototype.showModal is unavailable,
 * keyboard isolation (Escape/Tab) from host pages like Google Calendar,
 * backdrop click dismissal, and focus restoration to the triggering element.
 */
(function (root, factory) {
  if (typeof exports === 'object' && typeof module !== 'undefined') {
    module.exports = factory();
  } else if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else {
    var controllerModule = factory();
    root.AutoGifterDialogController = controllerModule;
    if (typeof globalThis !== 'undefined') {
      globalThis.AutoGifterDialogController = controllerModule;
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

    var FOCUSABLE_SELECTOR = 'button, a[href], input, select, textarea, [tabindex]';
    var activeController = null;

    function isNodeHidden(node) {
      if (!node) return false;
      if (node.hidden === true) return true;
      if (typeof node.getAttribute === 'function') {
        if (node.getAttribute('hidden') !== null) return true;
        if (node.getAttribute('aria-hidden') === 'true') return true;
      }
      if (node.classList && typeof node.classList.contains === 'function') {
        if (node.classList.contains('autogifter-panel-hidden')) return true;
      }
      if (node.style) {
        if (node.style.display === 'none' || node.style.visibility === 'hidden') return true;
      }
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          var computed = window.getComputedStyle(node);
          if (computed && (computed.display === 'none' || computed.visibility === 'hidden')) {
            return true;
          }
        } catch (_) {}
      }
      return false;
    }

    function isElementFocusable(el, container) {
      if (!el) return false;
      if (el.disabled) return false;
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('disabled') !== null) return false;
        var tabindex = el.getAttribute('tabindex');
        if (tabindex !== null && parseInt(tabindex, 10) < 0) return false;
      }
      var current = el;
      while (current && current !== container) {
        if (isNodeHidden(current)) return false;
        current = current.parentNode;
      }
      return true;
    }

    function getFocusableElements(container) {
      if (!container || typeof container.querySelectorAll !== 'function') {
        return [];
      }
      var candidates = container.querySelectorAll(FOCUSABLE_SELECTOR);
      var focusables = [];
      for (var i = 0; i < candidates.length; i++) {
        if (isElementFocusable(candidates[i], container)) {
          focusables.push(candidates[i]);
        }
      }
      return focusables;
    }

    function focusElement(el) {
      if (el && typeof el.focus === 'function') {
        try {
          el.focus();
          return true;
        } catch (_) {}
      }
      return false;
    }

    function getActiveElement(container) {
      if (container && typeof container.getRootNode === 'function') {
        try {
          var rootNode = container.getRootNode();
          if (rootNode && rootNode.activeElement) {
            return rootNode.activeElement;
          }
        } catch (_) {}
      }
      if (typeof document !== 'undefined') {
        var active = document.activeElement;
        while (active && active.shadowRoot && active.shadowRoot.activeElement) {
          active = active.shadowRoot.activeElement;
        }
        return active;
      }
      return null;
    }

    function isContainedIn(container, node) {
      if (!container || !node) return false;
      if (typeof container.contains === 'function') {
        return container.contains(node);
      }
      var current = node;
      while (current) {
        if (current === container) return true;
        current = current.parentNode;
      }
      return false;
    }

    function createDialogController(dialog, options) {
      var opts = options || {};
      var triggerElement =
        opts.triggerElement || (typeof document !== 'undefined' ? document.activeElement : null);
      var onClose = typeof opts.onClose === 'function' ? opts.onClose : null;
      var isOpen = false;
      var isClosed = false;
      var usingFallback = false;

      function applyFallbackOpen() {
        usingFallback = true;
        dialog.open = true;
        if (typeof dialog.setAttribute === 'function') {
          dialog.setAttribute('open', '');
          dialog.setAttribute('role', 'dialog');
          dialog.setAttribute('aria-modal', 'true');
          dialog.setAttribute('data-autogifter-fallback', 'true');
        }
      }

      function moveInitialFocus() {
        if (opts.initialFocus) {
          var target =
            typeof opts.initialFocus === 'string' && typeof dialog.querySelector === 'function'
              ? dialog.querySelector(opts.initialFocus)
              : opts.initialFocus;
          if (target && focusElement(target)) {
            return;
          }
        }
        var focusables = getFocusableElements(dialog);
        if (focusables.length > 0 && focusElement(focusables[0])) {
          return;
        }
        if (typeof dialog.setAttribute === 'function' && dialog.getAttribute('tabindex') === null) {
          dialog.setAttribute('tabindex', '-1');
        }
        focusElement(dialog);
      }

      function handleTabNavigation(e) {
        var focusables = getFocusableElements(dialog);
        if (focusables.length === 0) {
          e.preventDefault();
          focusElement(dialog);
          return;
        }

        var active = getActiveElement(dialog);
        var currentIndex = focusables.indexOf(active);
        var nextIndex;

        if (e.shiftKey) {
          if (currentIndex <= 0) {
            nextIndex = focusables.length - 1;
          } else {
            nextIndex = currentIndex - 1;
          }
        } else {
          if (currentIndex === -1 || currentIndex >= focusables.length - 1) {
            nextIndex = 0;
          } else {
            nextIndex = currentIndex + 1;
          }
        }

        e.preventDefault();
        focusElement(focusables[nextIndex]);
      }

      function handleDialogKeydown(e) {
        if (!isOpen) return;
        if (e.key === 'Escape' || e.key === 'Esc') {
          e.preventDefault();
          e.stopPropagation();
          close();
          return;
        }
        if (e.key === 'Tab') {
          e.stopPropagation();
          handleTabNavigation(e);
        }
      }

      function handleDocumentKeydown(e) {
        if (!isOpen) return;
        if (e.key === 'Escape' || e.key === 'Esc') {
          e.preventDefault();
          e.stopPropagation();
          close();
          return;
        }
        if (e.key === 'Tab') {
          var active = getActiveElement(dialog);
          if (!isContainedIn(dialog, active)) {
            e.stopPropagation();
            handleTabNavigation(e);
          }
        }
      }

      function handleCancel(e) {
        if (!isOpen) return;
        e.preventDefault();
        close();
      }

      function handleBackdropClick(e) {
        if (!isOpen) return;
        if (e.target === dialog) {
          e.stopPropagation();
          close();
        }
      }

      function handleNativeClose() {
        if (!isClosed) {
          close();
        }
      }

      function attachListeners() {
        dialog.addEventListener('keydown', handleDialogKeydown);
        dialog.addEventListener('cancel', handleCancel);
        dialog.addEventListener('click', handleBackdropClick);
        dialog.addEventListener('close', handleNativeClose);
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('keydown', handleDocumentKeydown);
        }
      }

      function detachListeners() {
        dialog.removeEventListener('keydown', handleDialogKeydown);
        dialog.removeEventListener('cancel', handleCancel);
        dialog.removeEventListener('click', handleBackdropClick);
        dialog.removeEventListener('close', handleNativeClose);
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('keydown', handleDocumentKeydown);
        }
      }

      function open() {
        if (isOpen) return controller;
        isOpen = true;
        isClosed = false;

        if (typeof dialog.showModal === 'function') {
          try {
            if (!dialog.open) {
              dialog.showModal();
            }
            usingFallback = false;
          } catch (_) {
            applyFallbackOpen();
          }
        } else {
          applyFallbackOpen();
        }

        attachListeners();
        activeController = controller;
        moveInitialFocus();
        return controller;
      }

      function close() {
        if (isClosed) return;
        isClosed = true;
        isOpen = false;

        detachListeners();

        if (activeController === controller) {
          activeController = null;
        }

        if (!usingFallback && typeof dialog.close === 'function' && dialog.open) {
          try {
            dialog.close();
          } catch (_) {
            dialog.open = false;
            if (typeof dialog.removeAttribute === 'function') {
              dialog.removeAttribute('open');
            }
          }
        } else {
          dialog.open = false;
          if (typeof dialog.removeAttribute === 'function') {
            dialog.removeAttribute('open');
            dialog.removeAttribute('data-autogifter-fallback');
          }
        }

        if (onClose) {
          onClose(dialog);
        }

        if (triggerElement && triggerElement.isConnected !== false) {
          focusElement(triggerElement);
        }
      }

      var controller = {
        dialog: dialog,
        open: open,
        close: close,
        isOpen: function () {
          return isOpen;
        },
        isUsingFallback: function () {
          return usingFallback;
        },
      };

      return controller;
    }

    function closeActiveDialog() {
      if (activeController) {
        activeController.close();
        return true;
      }
      return false;
    }

    function getActiveController() {
      return activeController;
    }

    return {
      createDialogController: createDialogController,
      getFocusableElements: getFocusableElements,
      closeActiveDialog: closeActiveDialog,
      getActiveController: getActiveController,
    };
  }
);
