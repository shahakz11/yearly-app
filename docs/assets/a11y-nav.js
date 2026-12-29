(function () {
  'use strict';

  var MENU_OPEN_ICON =
    '<svg aria-hidden="true" focusable="false" class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">' +
    '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>' +
    '</svg>';

  var MENU_CLOSED_ICON =
    '<svg aria-hidden="true" focusable="false" class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">' +
    '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"></path>' +
    '</svg>';

  function initMobileMenu() {
    var btn = document.getElementById('mobile-menu-btn');
    var menu = document.getElementById('mobile-menu');
    if (!btn || !menu) {
      return;
    }

    var closedLabel = btn.getAttribute('aria-label') || 'Toggle navigation';
    btn.setAttribute('aria-controls', 'mobile-menu');

    function setMenuOpen(isOpen, restoreFocus) {
      menu.classList.toggle('hidden', !isOpen);
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      btn.setAttribute('aria-label', isOpen ? 'Close navigation menu' : closedLabel);
      btn.innerHTML = isOpen ? MENU_OPEN_ICON : MENU_CLOSED_ICON;
      if (!isOpen && restoreFocus) {
        btn.focus();
      }
    }

    var initiallyOpen = !menu.classList.contains('hidden');
    btn.setAttribute('aria-expanded', initiallyOpen ? 'true' : 'false');
    if (initiallyOpen) {
      btn.setAttribute('aria-label', 'Close navigation menu');
      btn.innerHTML = MENU_OPEN_ICON;
    }

    btn.addEventListener('click', function () {
      var isCurrentlyOpen = !menu.classList.contains('hidden');
      setMenuOpen(!isCurrentlyOpen, false);
    });

    menu.addEventListener('click', function (event) {
      var target = event.target;
      if (target && typeof target.closest === 'function' && target.closest('a[href]')) {
        setMenuOpen(false, false);
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' || event.key === 'Esc') {
        if (!menu.classList.contains('hidden')) {
          event.preventDefault();
          setMenuOpen(false, true);
        }
      }
    });
  }

  function initSkipLinks() {
    var skipLinks = document.querySelectorAll('a.skip-link[href^="#"]');
    skipLinks.forEach(function (link) {
      link.addEventListener('click', function () {
        var targetId = link.getAttribute('href').slice(1);
        if (!targetId) return;
        var target = document.getElementById(targetId);
        if (target) {
          if (!target.hasAttribute('tabindex')) {
            target.setAttribute('tabindex', '-1');
          }
          target.focus();
        }
      });
    });
  }

  function init() {
    initMobileMenu();
    initSkipLinks();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
