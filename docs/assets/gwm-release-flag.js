(function () {
  'use strict';

  var GWM_MARKETPLACE_URL = 'https://workspace.google.com/marketplace/app/yearly/729862306327';

  // Single Release Flag: enabled because Google Workspace Marketplace listing 729862306327 is live.
  if (typeof window.YEARLY_GWM_MARKETPLACE_APPROVED === 'undefined') {
    window.YEARLY_GWM_MARKETPLACE_APPROVED = true;
  }

  function applyGwmReleaseFlag(isApproved) {
    var approved = Boolean(isApproved);

    document.querySelectorAll('[data-gwm-cta]').forEach(function (el) {
      var showClass = el.getAttribute('data-gwm-show-class');
      var responsiveShow = el.getAttribute('data-gwm-responsive-show');
      if (approved) {
        el.setAttribute('href', GWM_MARKETPLACE_URL);
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
        if (responsiveShow) {
          el.classList.add('hidden');
          responsiveShow.split(' ').forEach(function (cls) {
            if (cls) el.classList.add(cls);
          });
        } else {
          el.classList.remove('hidden');
          if (showClass) {
            showClass.split(' ').forEach(function (cls) {
              if (cls) el.classList.add(cls);
            });
          }
        }
      } else {
        el.removeAttribute('href');
        el.removeAttribute('target');
        el.removeAttribute('rel');
        el.classList.add('hidden');
        if (responsiveShow) {
          responsiveShow.split(' ').forEach(function (cls) {
            if (cls) el.classList.remove(cls);
          });
        }
        if (showClass) {
          showClass.split(' ').forEach(function (cls) {
            if (cls) el.classList.remove(cls);
          });
        }
      }
    });

    document.querySelectorAll('[data-gwm-cta-container]').forEach(function (el) {
      el.classList.toggle('hidden', !approved);
    });

    document.querySelectorAll('[data-gwm-prerelease]').forEach(function (el) {
      el.classList.toggle('hidden', approved);
    });

    document.querySelectorAll('[data-gwm-approved]').forEach(function (el) {
      el.classList.toggle('hidden', !approved);
    });

    var jsonLdEl = document.getElementById('yearly-jsonld');
    if (jsonLdEl) {
      try {
        var data = JSON.parse(jsonLdEl.textContent);
        var appNode = Array.isArray(data['@graph'])
          ? data['@graph'].find(function (item) {
              return item && item['@type'] === 'SoftwareApplication';
            })
          : null;
        if (appNode && Array.isArray(appNode.installUrl)) {
          var filtered = appNode.installUrl.filter(function (url) {
            return url !== GWM_MARKETPLACE_URL;
          });
          if (approved) {
            filtered.push(GWM_MARKETPLACE_URL);
          }
          appNode.installUrl = filtered;
          jsonLdEl.textContent = JSON.stringify(data, null, 2);
        }
      } catch (_err) {
        // Ignore malformed JSON-LD
      }
    }
  }

  window.applyGwmReleaseFlag = applyGwmReleaseFlag;

  function init() {
    applyGwmReleaseFlag(Boolean(window.YEARLY_GWM_MARKETPLACE_APPROVED));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
