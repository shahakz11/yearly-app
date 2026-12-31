/**
 * Deterministic generator for extension/core/partnerConfig.js.
 *
 * Reads non-secret affiliate partner identifiers from build environment
 * variables (defaulting cleanly to empty strings when unset) and emits a
 * browser/service-worker compatible script that hydrates AutoGifterCore on load
 * and supports optional chrome.storage.local overrides for local testing.
 */

export const PARTNER_CREDENTIAL_ENV_KEYS = [
  'GIFTCARDS_COM_AFFILIATE_ID',
  'AMAZON_ASSOCIATES_TAG',
  'IMPACT_PARTNER_ID',
  'CJ_PUBLISHER_ID',
  'TARGET_IMPACT_PARTNER_ID',
  'GOODY_PARTNER_ID',
  'FLORISTONE_AFFILIATE_ID',
];

export const PARTNER_CREDENTIALS_STORAGE_KEY = 'autogifter_partner_credentials';

export function readPartnerCredentialsFromEnv(env = process.env) {
  const credentials = {};
  for (const key of PARTNER_CREDENTIAL_ENV_KEYS) {
    const raw = env && typeof env[key] === 'string' ? env[key].trim() : '';
    credentials[key] = raw;
  }
  return credentials;
}

export function renderPartnerConfigScript(credentials = {}) {
  const normalized = {};
  for (const key of PARTNER_CREDENTIAL_ENV_KEYS) {
    const raw = credentials && typeof credentials[key] === 'string' ? credentials[key].trim() : '';
    normalized[key] = raw;
  }

  const entries = PARTNER_CREDENTIAL_ENV_KEYS.map(
    (key) => `    ${key}: ${JSON.stringify(normalized[key])},`
  ).join('\n');

  return `/**
 * Yearly Chrome Extension Partner Credential Configuration & Runtime Hydrator.
 *
 * Populated deterministically from build environment variables during
 * \`scripts/package-extension.mjs\`. Checked-in source defaults to empty strings
 * (zero committed secrets) and supports optional \`chrome.storage.local\`
 * overrides under \`${PARTNER_CREDENTIALS_STORAGE_KEY}\` for local testing.
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = '${PARTNER_CREDENTIALS_STORAGE_KEY}';
  var BUILD_PARTNER_CREDENTIALS = {
${entries}
  };

  function collectNonEmptyCredentials(source) {
    var result = {};
    if (!source || typeof source !== 'object') {
      return result;
    }
    var keys = Object.keys(source);
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      var val = source[key];
      if (typeof val === 'string') {
        var trimmed = val.trim();
        if (trimmed) {
          result[key] = trimmed;
        }
      }
    }
    return result;
  }

  function resolveCore(coreArg) {
    if (coreArg && typeof coreArg.configurePartnerCredentials === 'function') {
      return coreArg;
    }
    if (
      root &&
      root.AutoGifterCore &&
      typeof root.AutoGifterCore.configurePartnerCredentials === 'function'
    ) {
      return root.AutoGifterCore;
    }
    return null;
  }

  function applyCredentials(core, creds) {
    var clean = collectNonEmptyCredentials(creds);
    if (core && Object.keys(clean).length > 0) {
      core.configurePartnerCredentials(clean);
    }
    return clean;
  }

  function hydratePartnerCredentials(coreArg, storageOverride) {
    var core = resolveCore(coreArg);
    var applied = applyCredentials(core, BUILD_PARTNER_CREDENTIALS);

    var storageArea =
      storageOverride ||
      (typeof chrome !== 'undefined' && chrome && chrome.storage && chrome.storage.local
        ? chrome.storage.local
        : null);

    if (!storageArea || typeof storageArea.get !== 'function') {
      return Promise.resolve(applied);
    }

    return new Promise(function (resolve) {
      try {
        storageArea.get([STORAGE_KEY], function (res) {
          try {
            if (
              typeof chrome !== 'undefined' &&
              chrome &&
              chrome.runtime &&
              chrome.runtime.lastError
            ) {
              resolve(applied);
              return;
            }
            var stored = res && res[STORAGE_KEY];
            var overrideCreds = applyCredentials(core, stored);
            var merged = Object.assign({}, applied, overrideCreds);
            resolve(merged);
          } catch (_) {
            resolve(applied);
          }
        });
      } catch (_) {
        resolve(applied);
      }
    });
  }

  var readyPromise = hydratePartnerCredentials();

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    BUILD_PARTNER_CREDENTIALS: Object.assign({}, BUILD_PARTNER_CREDENTIALS),
    hydratePartnerCredentials: hydratePartnerCredentials,
    ready: readyPromise,
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AutoGifterPartnerConfig = api;
  }
})(
  typeof globalThis !== 'undefined'
    ? globalThis
    : typeof self !== 'undefined'
      ? self
      : typeof window !== 'undefined'
        ? window
        : this
);
`;
}
