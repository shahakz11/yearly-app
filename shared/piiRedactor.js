/**
 * Auto-Gifter Shared PII Redaction Pipeline (GAS V8, Chrome Extension MV3 & Node.js compatible)
 *
 * Deterministically scrubs personal data from messages, metadata objects, URLs, and stack traces:
 * - Email addresses
 * - Phone numbers
 * - URLs containing query strings or hash fragments
 * - Celebrant names and calendar event titles
 * - Secret tokens and webhook URLs
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = mod;
  }
  if (root) {
    root.PiiRedactor = mod;
    root.AutoGifterPiiRedactor = mod;
  }
})(
  typeof globalThis !== 'undefined'
    ? globalThis
    : typeof window !== 'undefined'
      ? window
      : typeof self !== 'undefined'
        ? self
        : this,
  function () {
    'use strict';

    var MAX_DEPTH = 6;

    // Regex patterns (deterministic, linear-time, GAS V8 & MV3 safe)
    var EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
    var PHONE_RE =
      /(?:\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)|\d{1,4})[\s.-]?\d{2,4}[\s.-]?\d{3,4}|\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{3}[\s.-]\d{3}[\s.-]\d{4}\b)/g;
    var URL_WITH_PARAMS_RE = /https?:\/\/[^\s"'<>]+[?#][^\s"'<>]*/gi;

    // Secret token patterns in free-text strings (deterministic, linear-time)
    var TOKEN_KV_RE =
      /\b(access_token|refresh_token|id_token)(["']?\s*[=:]\s*)(?:"([^"]*)"|'([^']*)'|(?!\[REDACTED_)([^\s&'",;)}\][]+))/gi;
    var BEARER_TOKEN_RE =
      /\b(Bearer)[ \t]+(?=[A-Za-z0-9._~+/=-]*[0-9._~+/=-]|[A-Za-z0-9._~+/=-]{16,})[A-Za-z0-9._~+/=-]{6,}/gi;
    var GOOGLE_OAUTH_TOKEN_RE = /\bya29\.[A-Za-z0-9._~+/-]{5,}[A-Za-z0-9_~+/-]/g;
    var JWT_RE = /\beyJ[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}/g;

    // Celebration event title patterns in free-text strings (Unicode-aware, linear-time)
    var POSSESSIVE_CELEBRATION_RE =
      /(?<![\p{L}\p{M}0-9_])[\p{L}][\p{L}\p{M}0-9.'-]*(?:[ \t]+(?:&|and)[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*|[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*){0,3}['’]s[ \t]+(?:\d+(?:st|nd|rd|th)[ \t]+)?(?:birthday|b-?day|anniversary|wedding(?:[ \t]+anniversary)?|graduation|baby[ \t]+shower|retirement|milestone|celebration|party|memorial(?:[ \t]+service)?)(?![\p{L}\p{M}0-9_])/giu;
    var GERMAN_POSSESSIVE_CELEBRATION_RE =
      /(?<![\p{L}\p{M}0-9_])(?:[\p{L}][\p{L}\p{M}0-9.'-]*[ \t]+)?[\p{L}][\p{L}\p{M}0-9.'-]*(?:s|['’])[ \t]+(?:\d+\.[ \t]+)?(?:geburtstag|wiegenfest|hochzeitstag|ehejubiläum|jubiläum|jubilaeum|jahrestag|abschlussfeier|ruhestand|verlobung|babyparty|einweihungsfeier|einweihungsparty)(?![\p{L}\p{M}0-9_])/giu;
    var PREFIXED_CELEBRATION_RE =
      /(?<![\p{L}\p{M}0-9_])(?:happy[ \t]+)?(?:birthday|b-?day|anniversary|celebration|baby[ \t]+shower|graduation|retirement)[ \t]*(?::|-|(?:for|of)[ \t]+)[ \t]*[\p{L}][\p{L}\p{M}0-9.'-]*(?:[ \t]+(?:&|and)[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*|[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*){0,3}/giu;
    var MULTILINGUAL_CELEBRATION_RE =
      /(?<![\p{L}\p{M}0-9_])(?:(?:feliz|joyeux|bon|bonne|buon|buona|frohen|alles[ \t]+gute[ \t]+zum|herzlichen[ \t]+glückwunsch[ \t]+zum)[ \t]+)?(?:cumpleaños|cumpleanos|cumple|aniversario(?:[ \t]+de[ \t]+bodas)?|aniversário(?:[ \t]+de[ \t]+casamento)?|graduación|jubilación|anniversaire(?:[ \t]+de[ \t]+(?:mariage|rencontre))?|départ[ \t]+à[ \t]+la[ \t]+retraite|depart[ \t]+a[ \t]+la[ \t]+retraite|pot[ \t]+de[ \t]+départ|fiançailles|remise[ \t]+de[ \t]+diplôme|geburtstag|wiegenfest|hochzeitstag|ehejubiläum|jubiläum|jubilaeum|jahrestag|abschlussfeier|ruhestand|verlobung|babyparty|compleanno|anniversario(?:[ \t]+di[ \t]+matrimonio)?|festa[ \t]+di[ \t]+laurea|pensionamento|fidanzamento|casamento|formatura)(?:[ \t]+\d{1,3}\.?)?(?:[ \t]*(?::|-)[ \t]*|[ \t]+(?:de|del|da|do|dos|das|du|des|di|della|para|pour|per|von|für|fuer)[ \t]+|[ \t]+d['’])[\p{L}][\p{L}\p{M}0-9.'-]*(?:[ \t]+(?:&|et|und|y|e)[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*|[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*){0,2}/giu;
    var MULTILINGUAL_GREETING_RE =
      /(?<![\p{L}\p{M}0-9_])(?:feliz[ \t]+(?:cumpleaños|cumpleanos|cumple|aniversario|aniversário)|(?:joyeux|bon)[ \t]+anniversaire|buon[ \t]+(?:compleanno|anniversario))[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*(?:[ \t]+(?:&|et|y|e)[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*|[ \t]+[\p{L}][\p{L}\p{M}0-9.'-]*){0,2}/giu;
    var HEBREW_CELEBRATION_RE =
      /(?<![\p{L}\p{M}0-9_])(?:יום[\s-]הולדת|יומולדת|יום[ \t]+נישוא(?:ין|ים))(?:[ \t]+\d{1,3})?(?:[ \t]+(?:של[ \t]+|ל-?[ \t]*)|[ \t]*(?::|-)[ \t]*)[\p{L}][\p{L}\p{M}0-9.'"״׳-]*(?:[ \t]+[\p{L}][\p{L}\p{M}0-9.'"״׳-]*){0,2}/gu;
    var KV_NAME_RE =
      /\b(celebrant|recipient|recipientName|celebrantName)\s*([=:])\s*(?:"([^"]*)"|'([^']*)'|(?!\[REDACTED_)([^\s\r\n,;|}\])]+(?:[ \t]+[^\s\r\n,;|}\])]+)*))/gi;
    var KV_TITLE_RE =
      /\b(eventTitle|rawTitle|title|summary)\s*([=:])\s*(?:"([^"]*)"|'([^']*)'|(?!\[REDACTED_)([^\s\r\n,;|}\]]+(?:[ \t]+[^\s\r\n,;|}\]]+)*))/gi;

    // Sensitive metadata keys (lowercased)
    var NAME_KEYS = {
      recipient: true,
      recipientname: true,
      recipientkey: true,
      profilekey: true,
      celebrant: true,
      celebrantname: true,
      fullname: true,
      firstname: true,
      lastname: true,
      personname: true,
      contactname: true,
    };

    var TITLE_KEYS = {
      title: true,
      eventtitle: true,
      rawtitle: true,
      summary: true,
      eventsummary: true,
      description: true,
      eventdescription: true,
      notes: true,
      existingnotes: true,
    };

    var PROFILE_KEYS = {
      giftnotes: true,
      giftnote: true,
      recipientnotes: true,
      tags: true,
      interesttags: true,
      interests: true,
      recipientprofile: true,
      recipientprofiles: true,
      autogifter_recipient_profiles: true,
      deliveryzip: true,
      zip: true,
      zipcode: true,
      floralpreferences: true,
      thankyounote: true,
      giftname: true,
    };

    var EMAIL_KEYS = {
      email: true,
      useremail: true,
      recipientemail: true,
      contactemail: true,
    };

    var PHONE_KEYS = {
      phone: true,
      phonenumber: true,
      mobile: true,
      tel: true,
    };

    var SECRET_KEYS = {
      token: true,
      authtoken: true,
      accesstoken: true,
      access_token: true,
      refreshtoken: true,
      refresh_token: true,
      idtoken: true,
      id_token: true,
      telemetryauthtoken: true,
      secret: true,
      apikey: true,
      authorization: true,
      password: true,
      webhookurl: true,
      gchatwebhookurl: true,
      gchat_webhook: true,
    };

    var URL_KEYS = {
      url: true,
      href: true,
      pageurl: true,
      location: true,
    };

    var REDACTED_URL_KEYS = {
      trackingurl: true,
      reorderurl: true,
      htmllink: true,
    };

    function escapeRegExp(str) {
      return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    /**
     * Strips query parameters and hash fragments from a URL, returning origin + pathname.
     *
     * @param {string} rawUrl
     * @return {string}
     */
    function sanitizeUrl(rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string') {
        return 'unknown';
      }
      var trimmed = rawUrl.trim();
      if (!trimmed) {
        return 'unknown';
      }
      try {
        if (typeof URL === 'function') {
          var parsed = new URL(trimmed);
          if (
            parsed.protocol === 'http:' ||
            parsed.protocol === 'https:' ||
            parsed.protocol === 'chrome-extension:'
          ) {
            return parsed.origin + parsed.pathname;
          }
          return parsed.protocol + '//' + (parsed.pathname || '');
        }
      } catch (_) {
        // Fallback to string stripping below
      }
      var noHash = trimmed.split('#')[0];
      var noQuery = noHash.split('?')[0];
      return noQuery || 'unknown';
    }

    /**
     * Redacts emails, phone numbers, URLs with query/hash params, celebration titles,
     * and any explicit extra PII values from a string.
     *
     * @param {string} input
     * @param {string[]} [extraValues]
     * @return {string}
     */
    function redactString(input, extraValues) {
      if (input === null || input === undefined) {
        return '';
      }
      var str = String(input);
      if (!str) {
        return '';
      }

      // 1. Scrub URLs with query strings or hash fragments
      str = str.replace(URL_WITH_PARAMS_RE, '[REDACTED_URL]');

      // 2. Scrub free-text OAuth tokens, Bearer headers, JWTs, and raw token parameters
      str = str.replace(TOKEN_KV_RE, function (_m, key, sep) {
        return key + sep + '[REDACTED_SECRET]';
      });
      str = str.replace(BEARER_TOKEN_RE, '$1 [REDACTED_SECRET]');
      str = str.replace(GOOGLE_OAUTH_TOKEN_RE, '[REDACTED_SECRET]');
      str = str.replace(JWT_RE, '[REDACTED_SECRET]');

      // 3. Scrub email addresses
      str = str.replace(EMAIL_RE, '[REDACTED_EMAIL]');

      // 4. Scrub phone numbers
      str = str.replace(PHONE_RE, '[REDACTED_PHONE]');

      // 5. Scrub key=value celebrant/title patterns
      str = str.replace(KV_NAME_RE, function (_m, key, sep) {
        return key + sep + '[REDACTED_NAME]';
      });
      str = str.replace(KV_TITLE_RE, function (_m, key, sep) {
        return key + sep + '[REDACTED_TITLE]';
      });

      // 6. Scrub possessive, prefixed, and multilingual celebration event titles
      str = str.replace(POSSESSIVE_CELEBRATION_RE, '[REDACTED_EVENT_TITLE]');
      str = str.replace(GERMAN_POSSESSIVE_CELEBRATION_RE, '[REDACTED_EVENT_TITLE]');
      str = str.replace(PREFIXED_CELEBRATION_RE, '[REDACTED_EVENT_TITLE]');
      str = str.replace(MULTILINGUAL_CELEBRATION_RE, '[REDACTED_EVENT_TITLE]');
      str = str.replace(MULTILINGUAL_GREETING_RE, '[REDACTED_EVENT_TITLE]');
      str = str.replace(HEBREW_CELEBRATION_RE, '[REDACTED_EVENT_TITLE]');

      // 7. Scrub any explicit known PII values (e.g. celebrant names / event titles from metadata)
      if (Array.isArray(extraValues) && extraValues.length > 0) {
        for (var i = 0; i < extraValues.length; i++) {
          var val = extraValues[i];
          if (typeof val === 'string') {
            var trimmed = val.trim();
            if (trimmed.length >= 2) {
              var re = new RegExp(escapeRegExp(trimmed), 'gi');
              str = str.replace(re, '[REDACTED_PII]');
            }
          }
        }
      }

      return str;
    }

    /**
     * Collects raw string values from sensitive PII keys in an object for cross-field scrubbing.
     */
    function collectSensitiveValues(obj, depth, seen, acc) {
      if (!obj || typeof obj !== 'object' || depth > MAX_DEPTH) return;
      if (seen.indexOf(obj) !== -1) return;
      seen.push(obj);

      if (Array.isArray(obj)) {
        for (var i = 0; i < obj.length; i++) {
          collectSensitiveValues(obj[i], depth + 1, seen, acc);
        }
        return;
      }

      var keys = Object.keys(obj);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var lower = key.toLowerCase();
        var val = obj[key];
        if (typeof val === 'string' && val.trim().length >= 2) {
          if (
            NAME_KEYS[lower] ||
            TITLE_KEYS[lower] ||
            PROFILE_KEYS[lower] ||
            EMAIL_KEYS[lower] ||
            PHONE_KEYS[lower] ||
            SECRET_KEYS[lower] ||
            REDACTED_URL_KEYS[lower]
          ) {
            if (val.indexOf('[REDACTED_') !== 0) {
              acc.push(val.trim());
            }
          }
        } else if (Array.isArray(val)) {
          if (PROFILE_KEYS[lower]) {
            for (var ai = 0; ai < val.length; ai++) {
              if (typeof val[ai] === 'string' && val[ai].trim().length >= 2) {
                if (val[ai].indexOf('[REDACTED_') !== 0) {
                  acc.push(val[ai].trim());
                }
              } else if (val[ai] && typeof val[ai] === 'object') {
                collectSensitiveValues(val[ai], depth + 1, seen, acc);
              }
            }
          } else {
            collectSensitiveValues(val, depth + 1, seen, acc);
          }
        } else if (val && typeof val === 'object') {
          if (lower === 'recipientprofiles' || lower === 'autogifter_recipient_profiles') {
            var mapKeys = Object.keys(val);
            for (var mk = 0; mk < mapKeys.length; mk++) {
              var trimmedKey = mapKeys[mk].trim();
              if (trimmedKey.length >= 2 && trimmedKey.indexOf('[REDACTED_') !== 0) {
                acc.push(trimmedKey);
              }
            }
          }
          collectSensitiveValues(val, depth + 1, seen, acc);
        }
      }
    }

    function resolveRedactedKey(targetObj, rawKey, extraValues) {
      var baseKey = redactString(rawKey, extraValues);
      if (!Object.prototype.hasOwnProperty.call(targetObj, baseKey)) {
        return baseKey;
      }
      var suffix = 2;
      var candidate = baseKey + '#' + suffix;
      while (Object.prototype.hasOwnProperty.call(targetObj, candidate)) {
        suffix += 1;
        candidate = baseKey + '#' + suffix;
      }
      return candidate;
    }

    function redactValueInternal(value, keyLower, extraValues, depth, seen) {
      if (value === null || value === undefined) {
        return value;
      }

      if (keyLower) {
        if (SECRET_KEYS[keyLower]) {
          return '[REDACTED_SECRET]';
        }
        if (EMAIL_KEYS[keyLower]) {
          return '[REDACTED_EMAIL]';
        }
        if (PHONE_KEYS[keyLower]) {
          return '[REDACTED_PHONE]';
        }
        if (NAME_KEYS[keyLower]) {
          return '[REDACTED_NAME]';
        }
        if (TITLE_KEYS[keyLower]) {
          return '[REDACTED_TITLE]';
        }
        if (PROFILE_KEYS[keyLower]) {
          return '[REDACTED_PROFILE]';
        }
        if (REDACTED_URL_KEYS[keyLower]) {
          return '[REDACTED_URL]';
        }
        if (URL_KEYS[keyLower] && typeof value === 'string') {
          return sanitizeUrl(value);
        }
      }

      if (typeof value === 'string') {
        return redactString(value, extraValues);
      }

      if (typeof value === 'number' || typeof value === 'boolean') {
        return value;
      }

      if (depth >= MAX_DEPTH) {
        return '[REDACTED_TRUNCATED]';
      }

      if (typeof value === 'object') {
        if (seen.indexOf(value) !== -1) {
          return '[Circular]';
        }
        seen.push(value);

        if (Array.isArray(value)) {
          var arrOut = [];
          for (var i = 0; i < value.length; i++) {
            arrOut.push(redactValueInternal(value[i], '', extraValues, depth + 1, seen));
          }
          return arrOut;
        }

        if (value instanceof Date) {
          return value.toISOString();
        }

        var objOut = {};
        var keys = Object.keys(value);
        for (var k = 0; k < keys.length; k++) {
          var prop = keys[k];
          var redactedProp = resolveRedactedKey(objOut, prop, extraValues);
          objOut[redactedProp] = redactValueInternal(
            value[prop],
            prop.toLowerCase(),
            extraValues,
            depth + 1,
            seen
          );
        }
        return objOut;
      }

      return String(value);
    }

    /**
     * Recursively redacts an object or array.
     *
     * @param {*} obj
     * @param {string[]} [extraValues]
     * @return {*}
     */
    function redactObject(obj, extraValues) {
      if (obj === null || obj === undefined) return obj;
      if (typeof obj === 'string') return redactString(obj, extraValues);
      if (typeof obj !== 'object') return obj;
      return redactValueInternal(obj, '', extraValues || [], 0, []);
    }

    /**
     * Redacts a structured observability/telemetry log entry in full.
     *
     * @param {Object} entry
     * @return {Object} Redacted shallow/deep copy of entry
     */
    function redactEntry(entry) {
      if (!entry || typeof entry !== 'object') {
        return entry;
      }

      var extraValues = [];
      if (entry.meta && typeof entry.meta === 'object') {
        collectSensitiveValues(entry.meta, 0, [], extraValues);
      }

      var out = {};
      var keys = Object.keys(entry);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (
          k === 'traceId' ||
          k === 'timestamp' ||
          k === 'surface' ||
          k === 'severity' ||
          k === 'durationMs'
        ) {
          out[k] = entry[k];
        } else if (k === 'component') {
          out[k] = typeof entry[k] === 'string' ? redactString(entry[k], extraValues) : entry[k];
        } else if (k === 'message') {
          out[k] = typeof entry[k] === 'string' ? redactString(entry[k], extraValues) : '';
        } else if (k === 'meta') {
          out[k] =
            entry[k] && typeof entry[k] === 'object' ? redactObject(entry[k], extraValues) : {};
        } else if (k === 'error' && entry[k]) {
          out[k] = {
            name: entry[k].name ? redactString(String(entry[k].name), extraValues) : 'Error',
            message: entry[k].message ? redactString(String(entry[k].message), extraValues) : '',
            stack: entry[k].stack ? redactString(String(entry[k].stack), extraValues) : null,
          };
        } else {
          var redactedKey = resolveRedactedKey(out, k, extraValues);
          out[redactedKey] = redactValueInternal(entry[k], k.toLowerCase(), extraValues, 0, []);
        }
      }

      return out;
    }

    return {
      redactString: redactString,
      redactObject: redactObject,
      redactEntry: redactEntry,
      sanitizeUrl: sanitizeUrl,
    };
  }
);
