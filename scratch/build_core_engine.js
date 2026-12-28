const fs = require('fs');
const path = require('path');

const catalogJson = fs.readFileSync(path.join(__dirname, '../shared/catalog.json'), 'utf8');

const engineCode = `/**
 * Auto-Gifter Universal Core Engine Bundle
 * Dual-surface bundle for Google Apps Script, Chrome Extension, and Node.js.
 */
(function (root, factory) {
  if (typeof define === "function" && define.amd) {
    define([], factory);
  } else if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.AutoGifterCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : typeof window !== "undefined" ? window : this, function () {
  "use strict";

  var FLORIST_ONE_AFFILIATE_ID = "2026097209";
  var STANDARD_AMOUNTS = [15, 25, 50, 100];
  var DEFAULT_GIFT_CARD_AMOUNT = 25;
  var NORTH_AMERICA_REGIONS = ["US", "CA"];
  var runtimePartnerCredentials = {};

  function configurePartnerCredentials(credentials) {
    if (!credentials || typeof credentials !== "object") return;
    for (var k in credentials) {
      if (Object.prototype.hasOwnProperty.call(credentials, k)) {
        runtimePartnerCredentials[k] = credentials[k];
      }
    }
  }

  function resetPartnerCredentials() {
    runtimePartnerCredentials = {};
  }

  var PARTNER_REGISTRY = [
    {
      id: "giftcards_com",
      aliases: ["giftcards", "universal_egift"],
      name: "Giftcards.com eGift",
      category: "digital_gift_card",
      subcategory: "Multi-Brand eGift",
      tagline: "Instant digital gift cards for 200+ top brands worldwide",
      logoEmoji: "🎁",
      primaryColor: "#0F766E",
      network: "giftcards_com",
      affiliateIdEnvKey: "GIFTCARDS_COM_AFFILIATE_ID",
      defaultAffiliateId: "yearly_gc_partner",
      verified: true,
      active: true,
      supportedAmounts: [15, 25, 50, 100],
      defaultAmount: 25,
      minPrice: 15,
      supportedRegions: ["GLOBAL", "US", "CA", "GB", "EU", "AU"],
      isGlobal: true,
      regionLabel: "Global Digital Delivery",
      affiliateUrlTemplate: "https://www.giftcards.com/us/en/catalog/product-listing/digital-gift-cards?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}"
    },
    {
      id: "amazon_egift",
      aliases: ["amazon"],
      name: "Amazon eGift Card",
      category: "digital_gift_card",
      subcategory: "Everything & Global",
      tagline: "Instant email delivery for millions of items",
      logoEmoji: "📦",
      primaryColor: "#FF9900",
      network: "amazon_associates",
      affiliateIdEnvKey: "AMAZON_ASSOCIATES_TAG",
      defaultAffiliateId: "yearlygifts-20",
      verified: true,
      active: true,
      supportedAmounts: [15, 25, 50, 100],
      defaultAmount: 25,
      minPrice: 15,
      supportedRegions: ["GLOBAL", "US", "CA", "GB", "DE", "FR", "JP", "AU"],
      isGlobal: true,
      regionLabel: "Global Digital Delivery",
      affiliateUrlTemplate: "https://www.amazon.com/dp/B07PCMWTSG?amount={amount}&tag={affiliateId}&ascsubtag={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}"
    },
    {
      id: "starbucks_egift",
      aliases: ["starbucks"],
      name: "Starbucks eGift",
      category: "digital_gift_card",
      subcategory: "Coffee & Treats",
      tagline: "Treat them to their favorite coffee or pastry instantly",
      logoEmoji: "☕",
      primaryColor: "#006241",
      network: "impact",
      affiliateIdEnvKey: "IMPACT_PARTNER_ID",
      defaultAffiliateId: "yearly_impact_sbux",
      verified: true,
      active: true,
      supportedAmounts: [15, 25, 50, 100],
      defaultAmount: 15,
      minPrice: 15,
      supportedRegions: ["GLOBAL", "US", "CA", "GB", "EU"],
      isGlobal: true,
      regionLabel: "Global Digital Delivery",
      affiliateUrlTemplate: "https://www.giftcards.com/starbucks-gift-card?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}"
    },
    {
      id: "doordash_egift",
      aliases: ["doordash"],
      name: "DoorDash eGift",
      category: "digital_gift_card",
      subcategory: "Food Delivery",
      tagline: "Dinner on you from thousands of local restaurants",
      logoEmoji: "🍔",
      primaryColor: "#FF3008",
      network: "cj_affiliate",
      affiliateIdEnvKey: "CJ_PUBLISHER_ID",
      defaultAffiliateId: "yearly_cj_dd",
      verified: true,
      active: true,
      supportedAmounts: [15, 25, 50, 100],
      defaultAmount: 25,
      minPrice: 15,
      supportedRegions: ["US", "CA", "AU"],
      isGlobal: false,
      regionLabel: "US, CA & AU Digital",
      affiliateUrlTemplate: "https://www.giftcards.com/doordash-gift-card?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}"
    },
    {
      id: "target_egift",
      aliases: ["target"],
      name: "Target eGift",
      category: "digital_gift_card",
      subcategory: "Retail & Home",
      tagline: "Pending verified affiliate network onboarding",
      logoEmoji: "🎯",
      primaryColor: "#CC0000",
      network: "impact",
      affiliateIdEnvKey: "TARGET_IMPACT_PARTNER_ID",
      defaultAffiliateId: "",
      verified: false,
      active: false,
      supportedAmounts: [15, 25, 50, 100],
      defaultAmount: 25,
      minPrice: 15,
      supportedRegions: ["US"],
      isGlobal: false,
      regionLabel: "US Only",
      affiliateUrlTemplate: ""
    },
    {
      id: "floristone",
      aliases: ["flowers", "florist"],
      name: "FloristOne Flowers",
      category: "flowers",
      subcategory: "Hand-Delivered Bouquets",
      tagline: "Same-day local florist delivery across the US & Canada",
      logoEmoji: "💐",
      primaryColor: "#E11D48",
      network: "floristone",
      affiliateIdEnvKey: "FLORISTONE_AFFILIATE_ID",
      defaultAffiliateId: FLORIST_ONE_AFFILIATE_ID,
      verified: true,
      active: true,
      supportedAmounts: [89.95, 94.95, 99.95, 109.95],
      defaultAmount: 89.95,
      minPrice: 89.95,
      supportedRegions: ["US", "CA"],
      isGlobal: false,
      regionLabel: "US & Canada Delivery",
      affiliateUrlTemplate: "https://www.floristone.com/cart.cfm?dcode={code}&source_id=aff&affiliateid={affiliateId}&subid={subId}",
      browseUrlTemplate: "https://www.floristone.com/index.cfm?source_id=aff&affiliateid={affiliateId}&subid={subId}"
    }
  ];

  var CATALOG_BY_OCCASION = ` + catalogJson + `;

  var STOP_WORDS = {
    "wedding": true, "annual": true, "happy": true, "our": true, "my": true,
    "the": true, "a": true, "an": true, "first": true, "1st": true, "second": true,
    "2nd": true, "third": true, "3rd": true, "fourth": true, "4th": true,
    "fifth": true, "5th": true, "tenth": true, "10th": true, "25th": true,
    "50th": true, "surprise": true, "special": true, "reminder": true,
    "notice": true, "alert": true, "birthday": true, "bday": true, "b-day": true,
    "anniversary": true, "office": true, "company": true, "work": true,
    "virtual": true, "friend": true, "family": true, "team": true,
    "celebration": true, "party": true, "milestone": true, "event": true,
    "dinner": true, "lunch": true, "breakfast": true, "drinks": true, "gathering": true,
    "notes": true, "note": true, "יום": true, "הולדת": true, "יומולדת": true,
    "נישואין": true, "נישואים": true, "של": true, "ל": true
  };

  var NEGATIVE_KEYWORDS = [
    "standup", "sync", "meeting", "appointment", "doctor", "dentist",
    "1:1", "one-on-one", "retro", "retrospective", "planning", "sprint",
    "interview", "review", "call", "demo", "flight", "hotel", "check-in",
    "checkout", "service", "vet", "oil change", "workout", "gym", "exam",
    "all-hands", "touchpoint"
  ];

  var BIRTHDAY_KEYWORD_RE = /\\b(b(irth)?day|b-day|bday|born|cumpleaños|cumple|anniversaire|geburtstag|compleanno)\\b|יום\\s*הולדת|יומולדת|יום-הולדת/i;
  var BIRTHDAY_EMOJI_RE = /[\\u{1F382}\\u{1F388}\\u{1F370}\\u{1F389}]/u;

  var ANNIVERSARY_KEYWORD_RE = /\\b(anniversary|anniv|wedding|years together|wedding day|aniversario|jubiläum)\\b|יום\\s*נישואין|יום\\s*נישואים/i;
  var ANNIVERSARY_EMOJI_RE = /[\\u{1F48D}\\u{1F942}\\u{1F491}\\u{1F492}\\u{2764}]/u;

  var VALENTINES_KEYWORD_RE = /\\b(valentine'?s?\\s*day|valentines\\s*day|val\\s*day|valentine'?s?|d[ií]a\\s+de\\s+san\\s+valent[ií]n|san\\s+valent[ií]n|d[ií]a\\s+de\\s+los\\s+enamorados)\\b|יום\\s*האהבה|ולנטיין/iu;
  var VALENTINES_EMOJI_RE = /[\\u{1F496}\\u{1F498}\\u{1F49D}\\u{1F48B}\\u{1F339}]/u;

  var MOTHERS_DAY_KEYWORD_RE = /\\b(mother'?s?\\s*day|mom'?s?\\s*day|mothers\\s*day|d[ií]a\\s+de\\s+la\\s+madre|d[ií]a\\s+de\\s+las\\s+madres)\\b|יום\\s*האם|יום\\s*המשפחה/iu;
  var MOTHERS_DAY_EMOJI_RE = /[\\u{1F931}]/u;

  var FATHERS_DAY_KEYWORD_RE = /\\b(father'?s?\\s*day|dad'?s?\\s*day|fathers\\s*day|d[ií]a\\s+del\\s+padre|d[ií]a\\s+de\\s+los\\s+padres)\\b|יום\\s*האב/iu;
  var FATHERS_DAY_EMOJI_RE = /[\\u{1F454}]/u;

  var THANKSGIVING_KEYWORD_RE = /\\b(thanksgiving(?: day)?|turkey day|friendsgiving|d[ií]a\\s+de\\s+acci[oó]n\\s+de\\s+gracias|acci[oó]n\\s+de\\s+gracias)\\b|חג\\s*ההודיה/iu;
  var THANKSGIVING_EMOJI_RE = /[\\u{1F983}\\u{1F342}\\u{1F37D}]/u;

  var CHRISTMAS_KEYWORD_RE = /\\b(christmas(?: eve| day)?|xmas|yuletide|holiday season|winter holiday|nochebuena|navidad|d[ií]a\\s+de\\s+navidad)\\b|חג\\s*המולד|כריסמס/iu;
  var CHRISTMAS_EMOJI_RE = /[\\u{1F384}\\u{2744}\\u{1F385}\\u{1F381}]/u;

  var EASTER_KEYWORD_RE = /\\b(easter(?: sunday| monday)?|good friday|pascha|pascua|domingo\\s+de\\s+resurrecci[oó]n|viernes\\s+santo)\\b|פסחא/iu;
  var EASTER_EMOJI_RE = /[\\u{1F430}\\u{1F95A}\\u{1F423}]/u;

  var HALLOWEEN_KEYWORD_RE = /\\b(halloween|trick or treat|all hallows|noche\\s+de\\s+brujas|d[ií]a\\s+de\\s+muertos|todos\\s+los\\s+santos)\\b|ליל\\s*כל\\s*הקדושים/iu;
  var HALLOWEEN_EMOJI_RE = /[\\u{1F383}\\u{1F47B}\\u{1F578}]/u;

  var INDEPENDENCE_KEYWORD_RE = /\\b(4th of july|fourth of july|independence day|memorial day|labor day|veterans day|fiesta\\s+nacional|d[ií]a\\s+de\\s+la\\s+independencia|d[ií]a\\s+del\\s+trabajo)\\b/iu;
  var INDEPENDENCE_EMOJI_RE = /[\\u{1F1FA}\\u{1F1F8}\\u{1F386}\\u{1F387}]/u;

  var NEW_YEAR_KEYWORD_RE = /\\b(new year'?s?(?: eve| day)?|happy new year|rosh hashanah|nochevieja|a[ñn]o\\s+nuevo|v[ií]spera\\s+de\\s+a[ñn]o\\s+nuevo)\\b|שנה\\s*אזרחית\\s*חדשה|נובי\\s*גוד|ראש\\s*השנה/iu;

  var WOMENS_DAY_KEYWORD_RE = /\\b(women'?s?\\s*day|international\\s+women'?s?\\s*day|d[ií]a\\s+(?:internacional\\s+)?de\\s+la\\s+mujer)\\b|יום\\s*האישה/iu;
  var WOMENS_DAY_EMOJI_RE = /[\\u{1F338}\\u{1F469}\\u{2728}]/u;

  var GRANDPARENTS_DAY_KEYWORD_RE = /\\b(grandparent'?s?\\s*day|grandparents\\s*day|grandma'?s?\\s*day|grandpa'?s?\\s*day|d[ií]a\\s+de\\s+los\\s+abuelos)\\b|יום\\s*הסבא|יום\\s*הסבתא/iu;
  var GRANDPARENTS_DAY_EMOJI_RE = /[\\u{1F474}\\u{1F475}\\u{1F490}]/u;

  var BOSS_DAY_KEYWORD_RE = /\\b(boss'?s?\\s*day|bosses\\s*day|administrative\\s+professionals?\\s*day|secretar(?:y|ies)'?\\s*day|d[ií]a\\s+del\\s+jefe|d[ií]a\\s+de\\s+la\\s+secretaria)\\b/iu;
  var BOSS_DAY_EMOJI_RE = /[\\u{1F454}\\u{1F4BC}]/u;

  var HANUKKAH_KEYWORD_RE = /\\b(hanukkah|chanukah|chanuka|hanuka|passover|pesach|purim|sukkot)\\b|חנוכה|פסח|פורים|סוכות/iu;
  var HANUKKAH_EMOJI_RE = /[\\u{1F54E}\\u{2721}\\u{1F369}]/u;

  var MILESTONE_KEYWORD_RE = /\\b(graduation|baby shower|retirement|housewarming|promotion|new baby|engaged|engagement|milestone|get well|speedy recovery|feel better|thank you|sympathy|funeral|memorial|bereavement|condolences?|celebration)\\b/i;
  var MILESTONE_EMOJI_RE = /[\\u{1F393}\\u{1F476}\\u{1F3E1}\\u{1F37E}\\u{2728}]/u;

  var OCCASION_CATEGORY_MAP = {
    birthday: "birthday",
    anniversary: "anniversary",
    valentines: "love",
    mothers_day: "mothers_day",
    fathers_day: "everyday",
    thanksgiving: "thanksgiving",
    christmas: "christmas",
    easter: "easter",
    halloween: "halloween",
    independence_day: "patriotic",
    new_year: "new_year",
    womens_day: "everyday",
    grandparents_day: "everyday",
    boss_day: "everyday",
    hanukkah: "hanukkah",
    milestone: "everyday",
    everyday: "everyday"
  };

  var SYMPATHY_SUBTYPE_RE = /\\b(sympathy|funeral|memorial|bereavement|condolences?)\\b/i;
  var GET_WELL_SUBTYPE_RE = /\\b(get well|speedy recovery|feel better)\\b/i;
  var THANK_YOU_SUBTYPE_RE = /\\b(thank you|thanks|appreciation)\\b/i;
  var NEW_BABY_SUBTYPE_RE = /\\b(new baby|baby shower)\\b/i;

  function resolveOccasionCategory(celebrationType, contextText) {
    if (!celebrationType) return "everyday";
    var normalized = String(celebrationType).toLowerCase().trim();

    if (normalized === "milestone") {
      var text = String(contextText || "").trim();
      if (text) {
        if (SYMPATHY_SUBTYPE_RE.test(text) && !/\\bmemorial day\\b/i.test(text)) {
          return "sympathy";
        }
        if (GET_WELL_SUBTYPE_RE.test(text)) {
          return "get_well";
        }
        if (THANK_YOU_SUBTYPE_RE.test(text)) {
          return "thank_you";
        }
        if (NEW_BABY_SUBTYPE_RE.test(text)) {
          return "new_baby";
        }
      }
      return "everyday";
    }

    if (OCCASION_CATEGORY_MAP[normalized]) {
      return OCCASION_CATEGORY_MAP[normalized];
    }

    if (CATALOG_BY_OCCASION[normalized] && normalized !== "top_overall") {
      return normalized;
    }

    return "everyday";
  }

  var EMOJI_STRIP_RE = /[\\u{1F300}-\\u{1F9FF}\\u{2600}-\\u{27BF}\\u{1F600}-\\u{1F64F}\\u{1FA00}-\\u{1FAFF}]/gu;
  var ZERO_WIDTH_RE = /[\\u200B-\\u200D\\uFEFF]/g;
  var NAME_CHARS = "A-Za-z0-9\\\\u00C0-\\\\u024F\\\\u1E00-\\\\u1EFF\\\\u0590-\\\\u05FF\\\\u0400-\\\\u04FF\\\\u0600-\\\\u06FF\\\\s&'\\\\-";

  function cleanAndValidateName(raw) {
    if (!raw) return null;
    var cleaned = raw
      .replace(ZERO_WIDTH_RE, "")
      .replace(EMOJI_STRIP_RE, " ")
      .replace(/[’\`]/g, "'")
      .replace(new RegExp("[^" + NAME_CHARS + "]", "g"), "")
      .trim();

    cleaned = cleaned
      .replace(/^(?:de|from|von|das|du|בין|מ)\\s+\\d{1,2}(?::\\d{2})?\\s*(?:[a-z]{0,2})?\\s+(?:a|to|bis|às|à|au|ל|עד|–|-)\\s+\\d{1,2}(?::\\d{2})?\\s*(?:[a-z]{0,2})?\\s*[,:–—\\-]?\\s*/i, "")
      .replace(/^\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|AM|PM)?\\s*(?:[-–—]|to|a)\\s*\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|AM|PM)?\\s*[,:–—\\-]?\\s*/i, "")
      .replace(/^\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|AM|PM)\\s*[,:–—\\-]?\\s*/i, "")
      .replace(/^\\d{1,2}:\\d{2}\\s*[,:–—\\-]?\\s*/i, "")
      .trim();

    cleaned = cleaned
      .replace(/^(and|with|for|celebrating|celebrate|honoring|honor|של|ל)\\s+/i, "")
      .replace(/\\s+(and|with|for|של|ל)$/i, "")
      .replace(/^[~*#_!@$%^+=|:;,.?\\-\\s]+/, "")
      .replace(/[~*#_!@$%^+=|:;,.?\\-\\s]+$/, "")
      .trim();

    if (!cleaned || cleaned.length < 2) return null;

    var lower = cleaned.toLowerCase();
    if (STOP_WORDS[lower]) return null;

    var tokens = lower.split(/\\s+/);
    var allStopWords = true;
    for (var i = 0; i < tokens.length; i++) {
      if (!STOP_WORDS[tokens[i]]) {
        allStopWords = false;
        break;
      }
    }
    if (allStopWords) return null;

    for (var j = 0; j < tokens.length; j++) {
      if (NEGATIVE_KEYWORDS.indexOf(tokens[j]) !== -1) return null;
    }

    return cleaned;
  }

  function extractRecipientNameFromLine(line) {
    if (!line) return null;
    var cleanLine = line
      .replace(ZERO_WIDTH_RE, "")
      .replace(EMOJI_STRIP_RE, " ")
      .replace(/[’\`]/g, "'")
      .trim();

    cleanLine = cleanLine
      .replace(/^[~*#_!@$%^+=|:;,.?\\-\\s]+/, "")
      .replace(/^\\[[^\\]]*\\]\\s*/, "")
      .replace(/^(?:de|from|von|das|du|בין|מ)\\s+\\d{1,2}(?::\\d{2})?\\s*(?:[a-z]{0,2})?\\s+(?:a|to|bis|às|à|au|ל|עד|–|-)\\s+\\d{1,2}(?::\\d{2})?\\s*(?:[a-z]{0,2})?\\s*[,:–—\\-]?\\s*/i, "")
      .replace(/^\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|AM|PM)?\\s*(?:[-–—]|to|a)\\s*\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|AM|PM)?\\s*[,:–—\\-]?\\s*/i, "")
      .replace(/^\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|AM|PM)\\s*[,:–—\\-]?\\s*/i, "")
      .replace(/^\\d{1,2}:\\d{2}\\s*[,:–—\\-]?\\s*/i, "")
      .replace(/^(?:special|reminder|notice|alert|event|note|notes|calendar)\\s*[:–—\\-]\\s*/i, "")
      .replace(/^[~*#_!@$%^+=|:;,.?\\-\\s]+/, "")
      .trim();

    var hebrewMatch = cleanLine.match(/(?:יום\\s*הולדת|יומולדת|יום-הולדת|יום\\s*נישואין|יום\\s*נישואים)\\s+(?:ל|של)?\\s*([^(\\[,;]+)/i);
    if (hebrewMatch && hebrewMatch[1]) {
      var candHeb = hebrewMatch[1].split(/\\s*[(,;]/)[0];
      var vHeb = cleanAndValidateName(candHeb);
      if (vHeb) return vHeb;
    }

    var intlMatch = cleanLine.match(/(?:cumplea[nñ]os|anivers[aá]rio|anniversaire|compleanno|geburtstag|f[eê]te)\\s+(?:de|del|da|do|di|von|d['’])\\s*([^\\n]+)/i);
    if (intlMatch && intlMatch[1]) {
      var candIntl = intlMatch[1].split(/\\s+(?:organized|hosted|planned|at|in|on|en|à|a)\\s+|\\s*[(,;]/i)[0];
      var vIntl = cleanAndValidateName(candIntl);
      if (vIntl) return vIntl;
    }

    var possessiveMatch = cleanLine.match(/^(.*?)(?:'s)\\s+(?:(?:\\d+(?:st|nd|rd|th)?\\s+)?(?:birthday|bday|b-day|anniversary|wedding|celebration|party|baby shower|baby|shower|graduation|retirement|promotion|housewarming|milestone))/i);
    if (possessiveMatch && possessiveMatch[1]) {
      var v1 = cleanAndValidateName(possessiveMatch[1]);
      if (v1) return v1;
    }

    var happyMatch = cleanLine.match(/^happy\\s+(?:(?:\\d+(?:st|nd|rd|th)?\\s+)?(?:birthday|bday|anniversary))\\s*[,:–—\\-]?\\s*([^!?.~*]+)/i);
    if (happyMatch && happyMatch[1]) {
      var vHappy = cleanAndValidateName(happyMatch[1]);
      if (vHappy) return vHappy;
    }

    var markerMatch = cleanLine.match(/(?:birthday|bday|b-day|anniversary|wedding|party|celebration|baby shower|baby|shower|graduation|retirement|promotion|housewarming|milestone)\\s+(?:for|of|with|celebrating)\\s+([^\\n]+)/i);
    if (markerMatch && markerMatch[1]) {
      var cand2 = markerMatch[1].split(/\\s+(?:organized|hosted|planned|at|in|on|from)\\s+|\\s*[(,;]/i)[0];
      var v2 = cleanAndValidateName(cand2);
      if (v2) return v2;
    }

    var suffixDelimMatch = cleanLine.match(/(?:birthday|bday|b-day|anniversary|celebration|baby shower|baby|shower|graduation|retirement|milestone|יום\\s*הולדת|יומולדת)\\s*[:–—\\-]\\s*([^\\n]+)/i);
    if (suffixDelimMatch && suffixDelimMatch[1]) {
      var cand3a = suffixDelimMatch[1].split(/\\s+(?:organized|hosted|planned|at|in|on|from)\\s+|\\s*[(,;]/i)[0];
      var v3a = cleanAndValidateName(cand3a);
      if (v3a) return v3a;
    }

    var prefixDelimMatch = cleanLine.match(/^([^\\n:]+?)\\s*[:–—\\-]\\s*(?:(?:\\d+(?:st|nd|rd|th)?\\s+)?(?:birthday|bday|b-day|anniversary|celebration|baby shower|baby|shower|graduation|retirement|milestone|יום\\s*הולדת|יומולדת))/i);
    if (prefixDelimMatch && prefixDelimMatch[1]) {
      var v3b = cleanAndValidateName(prefixDelimMatch[1]);
      if (v3b) return v3b;
    }

    var leadingMatch = cleanLine.match(/^([^\\n]+?)\\s+(?:birthday|bday|anniversary|celebration|graduation)/i);
    if (leadingMatch && leadingMatch[1]) {
      var v4 = cleanAndValidateName(leadingMatch[1]);
      if (v4) return v4;
    }

    var nameKeyValueMatch = cleanLine.match(/^(?:name|recipient|guest of honor|honoree|for)\\s*[:–—\\-]\\s*([A-Za-z0-9\\s&'-]+)/i);
    if (nameKeyValueMatch && nameKeyValueMatch[1]) {
      var vKv = cleanAndValidateName(nameKeyValueMatch[1]);
      if (vKv) return vKv;
    }

    if (!/(?:birthday|bday|b-day|anniversary|celebration|party|milestone|event|dinner|lunch|location|reserved|table|budget|cake|drinks|wear|quad|cumplea[nñ]os|anniversaire|anivers[aá]rio|compleanno|geburtstag)/i.test(cleanLine)) {
      if (/^[A-Za-z\\u00C0-\\u024F\\u1E00-\\u1EFF\\u0590-\\u05FF\\s&'-]+$/.test(cleanLine)) {
        var vDirect = cleanAndValidateName(cleanLine);
        if (vDirect) return vDirect;
      }
    }

    return null;
  }

  function extractRecipientName(text) {
    if (!text) return null;
    var clean = text.replace(ZERO_WIDTH_RE, "");
    var lines = clean.split(/\\r?\\n+/);
    for (var i = 0; i < lines.length; i++) {
      var name = extractRecipientNameFromLine(lines[i]);
      if (name) return name;
    }
    return null;
  }

  function classifyEvent(title, notes) {
    var safeTitle = (title || "").replace(ZERO_WIDTH_RE, "").trim();
    var cleanedNotes = cleanExistingNotes(notes || "");
    var safeNotes = cleanedNotes.replace(ZERO_WIDTH_RE, "").trim();
    var combined = (safeTitle + " " + safeNotes).trim();

    if (!combined) {
      return {
        isCelebration: false,
        celebrationType: null,
        recipientName: null,
        confidenceScore: 0
      };
    }

    var celebrationType = null;
    var matchedKeyword = "";
    var baseConfidence = 0.90;
    var occasionCategory = "everyday";

    if (BIRTHDAY_KEYWORD_RE.test(safeTitle) || BIRTHDAY_EMOJI_RE.test(safeTitle) || BIRTHDAY_KEYWORD_RE.test(combined) || BIRTHDAY_EMOJI_RE.test(combined)) {
      celebrationType = "birthday";
      var kwB = combined.match(BIRTHDAY_KEYWORD_RE);
      var emB = combined.match(BIRTHDAY_EMOJI_RE);
      matchedKeyword = kwB ? kwB[0] : (emB ? emB[0] : "birthday");
    } else if (ANNIVERSARY_KEYWORD_RE.test(safeTitle) || ANNIVERSARY_EMOJI_RE.test(safeTitle) || ANNIVERSARY_KEYWORD_RE.test(combined) || ANNIVERSARY_EMOJI_RE.test(combined)) {
      celebrationType = "anniversary";
      var kwA = combined.match(ANNIVERSARY_KEYWORD_RE);
      var emA = combined.match(ANNIVERSARY_EMOJI_RE);
      matchedKeyword = kwA ? kwA[0] : (emA ? emA[0] : "anniversary");
    } else if (VALENTINES_KEYWORD_RE.test(combined) || VALENTINES_EMOJI_RE.test(combined)) {
      celebrationType = "valentines";
      matchedKeyword = "Valentine's Day";
    } else if (MOTHERS_DAY_KEYWORD_RE.test(combined) || MOTHERS_DAY_EMOJI_RE.test(combined)) {
      celebrationType = "mothers_day";
      matchedKeyword = "Mother's Day";
    } else if (FATHERS_DAY_KEYWORD_RE.test(combined) || FATHERS_DAY_EMOJI_RE.test(combined)) {
      celebrationType = "fathers_day";
      matchedKeyword = "Father's Day";
    } else if (CHRISTMAS_KEYWORD_RE.test(combined) || CHRISTMAS_EMOJI_RE.test(combined)) {
      celebrationType = "christmas";
      matchedKeyword = "Christmas";
    } else if (THANKSGIVING_KEYWORD_RE.test(combined) || THANKSGIVING_EMOJI_RE.test(combined)) {
      celebrationType = "thanksgiving";
      matchedKeyword = "Thanksgiving";
    } else if (EASTER_KEYWORD_RE.test(combined) || EASTER_EMOJI_RE.test(combined)) {
      celebrationType = "easter";
      matchedKeyword = "Easter";
    } else if (HALLOWEEN_KEYWORD_RE.test(combined) || HALLOWEEN_EMOJI_RE.test(combined)) {
      celebrationType = "halloween";
      matchedKeyword = "Halloween";
    } else if (INDEPENDENCE_KEYWORD_RE.test(combined) || INDEPENDENCE_EMOJI_RE.test(combined)) {
      celebrationType = "independence_day";
      matchedKeyword = "Independence Day";
    } else if (NEW_YEAR_KEYWORD_RE.test(combined)) {
      celebrationType = "new_year";
      matchedKeyword = "New Year's";
    } else if (WOMENS_DAY_KEYWORD_RE.test(combined) || WOMENS_DAY_EMOJI_RE.test(combined)) {
      celebrationType = "womens_day";
      matchedKeyword = "Women's Day";
    } else if (GRANDPARENTS_DAY_KEYWORD_RE.test(combined) || GRANDPARENTS_DAY_EMOJI_RE.test(combined)) {
      celebrationType = "grandparents_day";
      matchedKeyword = "Grandparents Day";
    } else if (BOSS_DAY_KEYWORD_RE.test(combined) || BOSS_DAY_EMOJI_RE.test(combined)) {
      celebrationType = "boss_day";
      matchedKeyword = "Boss's Day";
    } else if (HANUKKAH_KEYWORD_RE.test(combined) || HANUKKAH_EMOJI_RE.test(combined)) {
      celebrationType = "hanukkah";
      matchedKeyword = "Hanukkah";
    } else if (MILESTONE_KEYWORD_RE.test(combined) || MILESTONE_EMOJI_RE.test(combined)) {
      celebrationType = "milestone";
      var kwM = combined.match(MILESTONE_KEYWORD_RE);
      var emM = combined.match(MILESTONE_EMOJI_RE);
      matchedKeyword = kwM ? kwM[0] : (emM ? emM[0] : "milestone");
      baseConfidence = 0.85;
    }

    if (!celebrationType) {
      return {
        isCelebration: false,
        celebrationType: null,
        recipientName: null,
        confidenceScore: 0
      };
    }

    occasionCategory = resolveOccasionCategory(celebrationType, matchedKeyword + " " + combined);

    var recipientName = extractRecipientName(safeTitle);
    if (!recipientName && safeNotes) {
      recipientName = extractRecipientName(safeNotes);
    }

    var confidenceScore = recipientName ? Math.min(1.0, baseConfidence + 0.05) : baseConfidence;

    return {
      isCelebration: true,
      celebrationType: celebrationType,
      recipientName: recipientName,
      confidenceScore: confidenceScore,
      matchedKeyword: matchedKeyword,
      occasionCategory: occasionCategory
    };
  }

  function normalizeHttpsUrl(url) {
    if (!url) return "";
    return String(url).trim().replace(/^http:\\/\\//i, "https://");
  }

  function normalizeCatalogItem(item) {
    if (!item || typeof item !== "object") return item;
    var copy = {};
    for (var key in item) {
      if (Object.prototype.hasOwnProperty.call(item, key)) {
        copy[key] = item[key];
      }
    }
    copy.detailUrl = normalizeHttpsUrl(item.detailUrl);
    copy.cartUrl = normalizeHttpsUrl(item.cartUrl);
    return copy;
  }

  function getBestsellers(occasion, limit) {
    var occ = (occasion || "everyday").toLowerCase().trim();
    var lim = (typeof limit === "number" && limit > 0) ? limit : 5;
    var resolved = CATALOG_BY_OCCASION[occ]
      ? occ
      : (OCCASION_CATEGORY_MAP[occ] || "everyday");
    var list = CATALOG_BY_OCCASION[resolved] || CATALOG_BY_OCCASION["everyday"] || [];
    return list.slice(0, lim).map(normalizeCatalogItem);
  }

  function getFullCatalog() {
    var normalized = {};
    for (var occ in CATALOG_BY_OCCASION) {
      if (Object.prototype.hasOwnProperty.call(CATALOG_BY_OCCASION, occ)) {
        normalized[occ] = CATALOG_BY_OCCASION[occ].map(normalizeCatalogItem);
      }
    }
    return normalized;
  }

  function enforceHttps(url) {
    if (!url) return "";
    var trimmed = String(url).trim();
    var normalized = trimmed.replace(/^http:\\/\\//i, "https://");
    return /^https:\\/\\//i.test(normalized) ? normalized : "";
  }

  function sanitizeTrackingToken(value, fallback) {
    var fb = fallback || "direct";
    var raw = String(value || fb).trim().toLowerCase();
    var clean = raw.replace(/[^a-z0-9_-]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
    return clean || fb;
  }

  function resolvePartnerAffiliateId(partner, overrides, explicitAffiliateId) {
    if (!partner) return "";
    var envVal;
    if (typeof process !== "undefined" && process.env && partner.affiliateIdEnvKey) {
      envVal = process.env[partner.affiliateIdEnvKey];
    }
    var candidates = [
      explicitAffiliateId,
      overrides && partner.affiliateIdEnvKey ? overrides[partner.affiliateIdEnvKey] : undefined,
      overrides ? overrides[partner.id] : undefined,
      partner.affiliateIdEnvKey ? runtimePartnerCredentials[partner.affiliateIdEnvKey] : undefined,
      runtimePartnerCredentials[partner.id],
      envVal,
      partner.defaultAffiliateId
    ];
    for (var i = 0; i < candidates.length; i++) {
      if (typeof candidates[i] === "string") {
        var trimmed = candidates[i].trim();
        if (trimmed && trimmed.toLowerCase() !== "autogifter-20") {
          return trimmed;
        }
      }
    }
    return "";
  }

  function isPartnerEnabled(partner, overrides, explicitAffiliateId) {
    if (!partner || !partner.active || !partner.verified) return false;
    if (!partner.affiliateUrlTemplate || !/^https:\\/\\//i.test(String(partner.affiliateUrlTemplate).trim())) {
      return false;
    }
    return Boolean(resolvePartnerAffiliateId(partner, overrides, explicitAffiliateId));
  }

  function detectUserRegion(localeOrRegion) {
    var raw = String(localeOrRegion || "").trim();
    if (!raw) {
      if (typeof navigator !== "undefined" && navigator.language) {
        raw = navigator.language;
      } else {
        try {
          raw = Intl.DateTimeFormat().resolvedOptions().locale || "en-US";
        } catch (e) {
          raw = "en-US";
        }
      }
    }
    var upper = raw.toUpperCase().replace(/_/g, "-");
    if (upper === "GLOBAL" || upper === "INTL" || upper === "INTERNATIONAL") {
      return "GLOBAL";
    }
    if (/^[A-Z]{2}$/.test(upper)) {
      return upper;
    }
    var parts = upper.split("-");
    for (var i = parts.length - 1; i >= 1; i--) {
      if (/^[A-Z]{2}$/.test(parts[i])) {
        return parts[i];
      }
    }
    var lang = parts[0];
    if (lang === "HE" || lang === "IW") return "IL";
    if (lang === "FR") return "FR";
    if (lang === "DE") return "DE";
    if (lang === "JA") return "JP";
    if (lang === "ES") return "ES";
    return "US";
  }

  function isNorthAmericaRegion(regionOrLocale) {
    var region = detectUserRegion(regionOrLocale);
    return NORTH_AMERICA_REGIONS.indexOf(region) !== -1;
  }

  function getPartnerById(idOrAlias) {
    if (!idOrAlias) return undefined;
    var lower = String(idOrAlias).toLowerCase().trim();
    for (var i = 0; i < PARTNER_REGISTRY.length; i++) {
      var p = PARTNER_REGISTRY[i];
      if (p.id.toLowerCase() === lower || p.name.toLowerCase() === lower) {
        return p;
      }
      if (Array.isArray(p.aliases)) {
        for (var j = 0; j < p.aliases.length; j++) {
          if (p.aliases[j].toLowerCase() === lower) {
            return p;
          }
        }
      }
    }
    return undefined;
  }

  function getActivePartners(options) {
    options = options || {};
    var region = (options.region || options.locale) ? detectUserRegion(options.region || options.locale) : undefined;
    var isNA = region ? isNorthAmericaRegion(region) : true;

    var filtered = PARTNER_REGISTRY.filter(function (partner) {
      if (!options.includeInactive && !isPartnerEnabled(partner, options.credentials)) {
        return false;
      }
      if (options.category && partner.category !== options.category) {
        return false;
      }
      if (typeof options.maxPrice === "number" && options.maxPrice > 0) {
        var hasWithinBudget = partner.minPrice <= options.maxPrice;
        if (!hasWithinBudget && Array.isArray(partner.supportedAmounts)) {
          for (var a = 0; a < partner.supportedAmounts.length; a++) {
            if (partner.supportedAmounts[a] <= options.maxPrice) {
              hasWithinBudget = true;
              break;
            }
          }
        }
        if (!hasWithinBudget) return false;
      }
      if (region && partner.category === "digital_gift_card") {
        var supportsRegion = partner.isGlobal ||
          partner.supportedRegions.indexOf("GLOBAL") !== -1 ||
          partner.supportedRegions.indexOf(region) !== -1;
        if (!supportsRegion) return false;
      }
      return true;
    });

    return filtered.sort(function (a, b) {
      if (!isNA) {
        var aGlobalCard = (a.category === "digital_gift_card" && a.isGlobal) ? 0 : 1;
        var bGlobalCard = (b.category === "digital_gift_card" && b.isGlobal) ? 0 : 1;
        if (aGlobalCard !== bGlobalCard) return aGlobalCard - bGlobalCard;
      }
      if (a.category !== b.category) {
        return a.category === "digital_gift_card" ? -1 : 1;
      }
      return 0;
    });
  }

  function getPartnersForSurface(options) {
    options = options || {};
    var region = detectUserRegion(options.region || options.locale);
    var isNA = isNorthAmericaRegion(region);
    var digitalGiftCards = getActivePartners({
      category: "digital_gift_card",
      region: region,
      maxPrice: options.maxPrice,
      credentials: options.credentials
    });
    var floralPartners = getActivePartners({
      category: "flowers",
      credentials: options.credentials
    });
    return {
      region: region,
      isNorthAmerica: isNA,
      prioritizeDigitalGiftCards: !isNA,
      digitalGiftCards: digitalGiftCards,
      floralPartners: floralPartners,
      floralAvailableInRegion: isNA,
      floralNotice: isNA
        ? "Hand-delivered across the US & Canada • Starting at $89.95"
        : "US & Canada delivery only • Global digital gift cards recommended for your region"
    };
  }

  var MAX_SUB_ID_LENGTH = 64;

  function sanitizeSubId(value) {
    if (!value) return "";
    return String(value)
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, MAX_SUB_ID_LENGTH);
  }

  function buildAffiliateSubId(surface, occasion, slot) {
    var cleanSurface = sanitizeSubId(String(surface || "direct").toLowerCase()) || "direct";
    var cleanOccasion = sanitizeSubId(String(occasion || "general").toLowerCase()) || "general";
    var rawSlot = "";
    if (typeof slot === "number" && isFinite(slot)) {
      rawSlot = "slot" + Math.max(1, Math.floor(slot));
    } else if (slot !== undefined && slot !== null && String(slot).trim() !== "") {
      rawSlot = String(slot).toLowerCase();
    }
    var cleanSlot = rawSlot ? sanitizeSubId(rawSlot) : "";
    var parts = cleanSlot ? [cleanSurface, cleanOccasion, cleanSlot] : [cleanSurface, cleanOccasion];
    return parts.join("__").slice(0, MAX_SUB_ID_LENGTH);
  }

  function getFloristOneCartUrl(code, options) {
    if (!code || !String(code).trim()) return "";
    var cleanCode = String(code).trim();
    var opts = options || {};
    var floristPartner = getPartnerById("floristone");
    var aff = (opts.affiliateId && String(opts.affiliateId).trim()) ||
      (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
      FLORIST_ONE_AFFILIATE_ID;

    var sub = "";
    if (opts.subId && String(opts.subId).trim()) {
      sub = sanitizeSubId(opts.subId);
    } else if (opts.surface || opts.occasion || opts.slot !== undefined) {
      sub = buildAffiliateSubId(opts.surface, opts.occasion, opts.slot);
    }

    var url = "https://www.floristone.com/cart.cfm?dcode=" + encodeURIComponent(cleanCode) + "&source_id=aff&affiliateid=" + encodeURIComponent(aff);
    if (sub) {
      url += "&sub_id=" + encodeURIComponent(sub);
    }
    return url;
  }

  function buildFloristCartUrl(codeOrUrl, options) {
    options = options || {};
    if (!codeOrUrl) return "";
    var baseUrl = String(codeOrUrl).trim();
    if (/^https?:\\/\\//i.test(baseUrl)) {
      var floristPartner = getPartnerById("floristone");
      var aff = (options.affiliateId && String(options.affiliateId).trim()) ||
        (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
        FLORIST_ONE_AFFILIATE_ID;

      var sub = "";
      if (options.subId && String(options.subId).trim()) {
        sub = sanitizeSubId(options.subId);
      } else if (options.surface || options.occasion || options.slot !== undefined) {
        sub = buildAffiliateSubId(options.surface, options.occasion, options.slot);
      }

      baseUrl = enforceHttps(baseUrl);
      if (!/source_id=aff/i.test(baseUrl)) {
        baseUrl += (baseUrl.indexOf("?") !== -1 ? "&" : "?") + "source_id=aff";
      }
      if (!/affiliateid=/i.test(baseUrl)) {
        baseUrl += "&affiliateid=" + encodeURIComponent(aff);
      }
      if (sub && !/sub_id=/i.test(baseUrl)) {
        baseUrl += "&sub_id=" + encodeURIComponent(sub);
      }
      return baseUrl;
    }

    return getFloristOneCartUrl(baseUrl, options);
  }

  function getFloristOneBrowseUrl(optionsOrSurface, occasion, affiliateId) {
    var opts = {};
    if (typeof optionsOrSurface === "string") {
      opts = {
        surface: optionsOrSurface,
        occasion: occasion,
        slot: "browse",
        affiliateId: affiliateId
      };
    } else if (optionsOrSurface && typeof optionsOrSurface === "object") {
      opts = optionsOrSurface;
    }

    var floristPartner = getPartnerById("floristone");
    var aff = (opts.affiliateId && String(opts.affiliateId).trim()) ||
      (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
      FLORIST_ONE_AFFILIATE_ID;

    var sub = "";
    if (opts.subId && String(opts.subId).trim()) {
      sub = sanitizeSubId(opts.subId);
    } else if (opts.surface || opts.occasion || opts.slot !== undefined) {
      sub = buildAffiliateSubId(opts.surface, opts.occasion, opts.slot !== undefined ? opts.slot : "browse");
    }

    var url = "https://www.floristone.com/index.cfm?source_id=aff&affiliateid=" + encodeURIComponent(aff);
    if (sub) {
      url += "&sub_id=" + encodeURIComponent(sub);
    }
    return url;
  }

  function findFloristItemById(id) {
    var lower = String(id || "").toLowerCase().trim();
    for (var occ in CATALOG_BY_OCCASION) {
      var items = CATALOG_BY_OCCASION[occ];
      for (var j = 0; j < items.length; j++) {
        if (items[j].id.toLowerCase() === lower) {
          return items[j];
        }
      }
    }
    return undefined;
  }

  function buildPartnerUrl(partnerIdOrCode, options) {
    options = options || {};
    if (!partnerIdOrCode) return "";
    var surface = sanitizeTrackingToken(options.surface, "direct");
    var occasion = options.occasion ? sanitizeTrackingToken(options.occasion, "") : "";
    var subId = options.subId
      ? sanitizeTrackingToken(options.subId, "direct")
      : ("yearly_" + surface + (occasion ? "_" + occasion : ""));

    var partner = getPartnerById(partnerIdOrCode);
    if (partner) {
      if (!isPartnerEnabled(partner, options.credentials, options.affiliateId)) {
        return "";
      }
      if (partner.category === "flowers") {
        return getFloristOneBrowseUrl({
          surface: surface,
          occasion: occasion,
          subId: subId,
          affiliateId: options.affiliateId
        });
      }
      var amt = options.amount || partner.defaultAmount || DEFAULT_GIFT_CARD_AMOUNT;
      var aff = resolvePartnerAffiliateId(partner, options.credentials, options.affiliateId);
      if (!aff) return "";

      var rendered = partner.affiliateUrlTemplate
        .replace(/\\{amount\\}/g, encodeURIComponent(String(amt)))
        .replace(/\\{subId\\}/g, encodeURIComponent(subId))
        .replace(/\\{affiliateId\\}/g, encodeURIComponent(aff))
        .replace(/\\{surface\\}/g, encodeURIComponent(surface));

      return enforceHttps(normalizeHttpsUrl(rendered));
    }

    var code = String(partnerIdOrCode).trim();
    var isFloristCode = /^[BC]\\d+/i.test(code);
    var isKnownItem = !!findFloristItemById(code);
    if (isFloristCode || isKnownItem) {
      return buildFloristCartUrl(code, {
        surface: surface,
        occasion: occasion,
        subId: subId,
        affiliateId: options.affiliateId
      });
    }

    return "";
  }

  function partnerToGiftBrand(p) {
    return {
      id: p.id,
      name: p.name,
      category: p.subcategory || p.category,
      tagline: p.tagline,
      logoEmoji: p.logoEmoji,
      primaryColor: p.primaryColor,
      supportedAmounts: p.supportedAmounts,
      defaultAmount: p.defaultAmount,
      affiliateUrlTemplate: p.affiliateUrlTemplate,
      network: p.network,
      supportedRegions: p.supportedRegions,
      isGlobal: p.isGlobal,
      regionLabel: p.regionLabel,
      minPrice: p.minPrice,
      verified: p.verified,
      active: p.active
    };
  }

  function getCatalog(occasion, region) {
    var activeGiftCards = getActivePartners({ category: "digital_gift_card", region: region }).map(partnerToGiftBrand);
    if (!occasion) {
      return activeGiftCards;
    }
    var bestsellers = getBestsellers(occasion, 5);
    var floristBrands = bestsellers.map(function (item) {
      var safeCart = enforceHttps(normalizeHttpsUrl(item.cartUrl));
      return {
        id: item.id,
        name: item.name,
        category: item.category || "Flowers",
        tagline: item.description.slice(0, 50) + "...",
        logoEmoji: "💐",
        primaryColor: "#E11D48",
        supportedAmounts: [item.price],
        defaultAmount: item.price,
        affiliateUrlTemplate: safeCart,
        network: "floristone",
        supportedRegions: ["US", "CA"],
        isGlobal: false,
        regionLabel: "US & Canada Delivery",
        minPrice: item.price,
        verified: true,
        active: true,
        cartUrl: safeCart,
        thumbnailImage: item.thumbnailImage,
        detailImage: item.detailImage,
        description: item.description,
        price: item.price
      };
    });
    return activeGiftCards.concat(floristBrands);
  }

  function getBrand(brandId) {
    if (!brandId) return undefined;
    var partner = getPartnerById(brandId);
    if (partner && isPartnerEnabled(partner)) {
      return partnerToGiftBrand(partner);
    }
    var found = findFloristItemById(brandId);
    if (found) {
      var safeCart = enforceHttps(normalizeHttpsUrl(found.cartUrl));
      return {
        id: found.id,
        name: found.name,
        category: found.category || "Flowers",
        tagline: found.description.slice(0, 50) + "...",
        logoEmoji: "💐",
        primaryColor: "#E11D48",
        supportedAmounts: [found.price],
        defaultAmount: found.price,
        affiliateUrlTemplate: safeCart,
        network: "floristone",
        supportedRegions: ["US", "CA"],
        isGlobal: false,
        regionLabel: "US & Canada Delivery",
        minPrice: found.price,
        verified: true,
        active: true,
        cartUrl: safeCart,
        thumbnailImage: found.thumbnailImage,
        detailImage: found.detailImage,
        description: found.description,
        price: found.price
      };
    }
    return undefined;
  }

  function buildGiftUrl(brandIdOrCode, amount, subId, recipientName, affiliateId, surface) {
    if (!brandIdOrCode) return "";
    var partner = getPartnerById(brandIdOrCode);
    if (partner) {
      return normalizeHttpsUrl(buildPartnerUrl(brandIdOrCode, {
        amount: amount,
        subId: subId,
        recipientName: recipientName,
        affiliateId: affiliateId,
        surface: surface || "direct"
      }));
    }

    var code = String(brandIdOrCode).trim();
    var isFloristCode = /^[BC]\\d+/i.test(code);
    var isKnownItem = !!findFloristItemById(code);

    if (isFloristCode || isKnownItem) {
      return normalizeHttpsUrl(getFloristOneCartUrl(code, {
        affiliateId: affiliateId,
        subId: subId,
        surface: surface
      }));
    }

    return "";
  }

  function cleanExistingNotes(existingNotes) {
    if (!existingNotes) return "";
    var notes = String(existingNotes);

    // 1. Check if structured HTML comment delimiters are present
    var tagBlockRegex = /<!--\\s*autogifter:start\\s*-->[\\s\\S]*?<!--\\s*autogifter:end\\s*-->/gi;
    if (tagBlockRegex.test(notes)) {
      notes = notes.replace(tagBlockRegex, "");
      return notes.replace(/\\n{3,}/g, "\\n\\n").trim();
    }

    // 2. Fallback legacy stripping for un-tagged previous versions
    var patterns = [
      "<!-- autogifter:start -->",
      "🎁 Instant Digital Gift Cards",
      "🌍 Global Digital Gift Cards",
      "🌸 FloristOne Flower Delivery",
      "Top 5 hand-delivered flower bouquets",
      "http://www.floristone.com",
      "https://www.floristone.com",
      "floristone.com/index.cfm",
      "floristone.com/cart.cfm",
      "floristone.com/detail.cfm",
      "Or Gift Card Brands:",
      "🔔 Reminder",
      "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
      "____________________",
      "--------------------"
    ];

    for (var i = 0; i < patterns.length; i++) {
      var idx = notes.toLowerCase().indexOf(patterns[i].toLowerCase());
      if (idx !== -1) {
        notes = notes.slice(0, idx);
      }
    }

    return notes.replace(/[-_━─\\s]+$/, "").trim();
  }

  function buildEnrichedEventDescription(options) {
    options = options || {};
    var recipient = options.recipientName || "Friend";
    var celebrationType = options.celebrationType || "birthday";
    var occasion = options.occasionCategory || celebrationType;
    var surface = sanitizeTrackingToken(options.surface, "cal_desc");
    var region = detectUserRegion(options.region || options.locale);
    var isNA = isNorthAmericaRegion(region);
    var giftCardAmt = options.giftCardAmount || DEFAULT_GIFT_CARD_AMOUNT;
    var aff = options.affiliateId || FLORIST_ONE_AFFILIATE_ID;

    var bestsellers = getBestsellers(occasion, 5);
    var digitalPartners = getActivePartners({
      category: "digital_gift_card",
      region: region
    }).slice(0, 3);

    var cleanedNotes = cleanExistingNotes(options.existingNotes);

    var digitalLines = [];
    if (digitalPartners.length > 0) {
      digitalLines.push(
        isNA
          ? ("🎁 Instant Digital Gift Cards for " + recipient + " ($15–$50 • Global Delivery):")
          : ("🌍 Global Digital Gift Cards for " + recipient + " ($15–$50 • Available Worldwide):")
      );
      digitalPartners.forEach(function (partner, idx) {
        var amt = partner.supportedAmounts.indexOf(giftCardAmt) !== -1 ? giftCardAmt : partner.defaultAmount;
        var partnerUrl = buildPartnerUrl(partner.id, {
          amount: amt,
          surface: surface,
          occasion: occasion
        });
        if (partnerUrl) {
          digitalLines.push(
            (idx + 1) + '. <a href="' + partnerUrl + '">' + partner.logoEmoji + " Send " + partner.name + " ($" + amt + " • " + partner.regionLabel + ")</a>"
          );
        }
      });
    }

    var floralLines = [];
    floralLines.push("🌸 FloristOne Flower Delivery for " + recipient + " 🌸");
    floralLines.push("Top 5 hand-delivered flower bouquets:");
    floralLines.push(isNA ? "(US & Canada delivery • Starting at $89.95)\\n" : "(US & Canada delivery only • Starting at $89.95)\\n");

    bestsellers.forEach(function (item, index) {
      var httpsCartUrl = getFloristOneCartUrl(item.id, {
        affiliateId: aff,
        surface: surface,
        occasion: occasion,
        slot: index + 1
      });
      var orderText = "Order " + item.name + " ($" + item.price.toFixed(2) + ") at FloristOne";
      floralLines.push((index + 1) + '. <a href="' + httpsCartUrl + '">💐 ' + orderText + '</a>');
    });

    var browseUrl = getFloristOneBrowseUrl({
      affiliateId: aff,
      surface: surface,
      occasion: occasion,
      slot: "browse"
    });
    floralLines.push('\\n🎁 <a href="' + browseUrl + '">Browse all other flowers, bouquets & gifts on FloristOne</a>');

    var giftLines = [];
    giftLines.push("<!-- autogifter:start -->");
    giftLines.push("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

    if (!isNA && digitalLines.length > 0) {
      giftLines = giftLines.concat(digitalLines, [""], floralLines);
    } else {
      giftLines = giftLines.concat(floralLines);
      if (digitalLines.length > 0) {
        giftLines = giftLines.concat([""], digitalLines);
      }
    }

    giftLines.push("\\nℹ️ Affiliate disclosure: Yearly may earn a commission from qualifying partner purchases at no extra cost to you.");
    giftLines.push("<!-- autogifter:end -->");

    var giftBlock = giftLines.join("\\n");

    if (cleanedNotes.length > 0) {
      return cleanedNotes + "\\n\\n" + giftBlock;
    }

    return giftBlock;
  }

  function inspectEventDescription(description) {
    if (!description || !String(description).trim()) {
      return {
        hasUserNotes: false,
        hasAutoGifterSection: false,
        userNotes: "",
        isPureAutoGifter: false,
        isPureUser: false,
        isHybrid: false
      };
    }

    var userNotes = cleanExistingNotes(description);
    var hasUserNotes = userNotes.length > 0;
    var hasAutoGifterSection = /<!--\\s*autogifter:start\\s*-->/i.test(description) ||
      /🌸\\s*FloristOne\\s*Flower\\s*Delivery/i.test(description) ||
      /🎁\\s*Instant\\s*Digital\\s*Gift\\s*Cards/i.test(description) ||
      /floristone\\.com/i.test(description);

    return {
      hasUserNotes: hasUserNotes,
      hasAutoGifterSection: hasAutoGifterSection,
      userNotes: userNotes,
      isPureAutoGifter: hasAutoGifterSection && !hasUserNotes,
      isPureUser: hasUserNotes && !hasAutoGifterSection,
      isHybrid: hasUserNotes && hasAutoGifterSection
    };
  }

  function generateGreeting(options) {
    options = options || {};
    var name = options.recipientName || "Friend";
    var type = options.celebrationType || "birthday";
    var tone = options.tone || "warm";

    var greetings = {
      birthday: {
        warm: "Happy Birthday, " + name + "! 🎂 Wishing you a day filled with love, laughter, and happiness!",
        fun: "Happy Birthday, " + name + "! 🎉 Another year cooler. Here's a little something to celebrate you!",
        formal: "Wishing you a very Happy Birthday, " + name + ". May the upcoming year bring you continued success and joy."
      },
      anniversary: {
        warm: "Happy Anniversary! 💍 Wishing you both a wonderful day celebrating your journey together!",
        fun: "Happy Anniversary! 🥂 Cheers to another year of love and fun adventures together!",
        formal: "Warmest congratulations on your Anniversary. Wishing you continued happiness and companionship."
      },
      valentines: {
        warm: "Happy Valentine's Day, " + name + "! 💖 Sending you love and sweetest thoughts today!",
        fun: "Happy Valentine's Day! 🌹 Enjoy every single bit of today!",
        formal: "Wishing you a wonderful Valentine's Day filled with joy and appreciation."
      },
      mothers_day: {
        warm: "Happy Mother's Day, " + name + "! 💐 Thank you for everything you do and the endless love you give!",
        fun: "Happy Mother's Day! 🌸 Sit back, relax, and get spoiled today!",
        formal: "Wishing you a very Happy Mother's Day filled with joy, peace, and appreciation."
      },
      fathers_day: {
        warm: "Happy Father's Day, " + name + "! 👑 Thanks for being amazing and always having our back!",
        fun: "Happy Father's Day! 👔 Hope your day is filled with great relaxation and good vibes!",
        formal: "Wishing you a very Happy Father's Day and a wonderful year ahead."
      },
      thanksgiving: {
        warm: "Happy Thanksgiving, " + name + "! 🦃 Grateful for you and wishing you a warm holiday season!",
        fun: "Happy Turkey Day, " + name + "! 🍂 Hope your day is packed with good food and lots of laughs!",
        formal: "Wishing you and your family a restful and joyous Thanksgiving holiday."
      },
      christmas: {
        warm: "Merry Christmas, " + name + "! 🎄 May your holidays be bright, cozy, and filled with joy!",
        fun: "Merry Christmas & Happy Holidays! 🎅 Wishing you endless treats and great festive vibes!",
        formal: "Wishing you a joyous Christmas season and a peaceful, prosperous New Year."
      },
      easter: {
        warm: "Happy Easter, " + name + "! 🐰 Wishing you and your family a peaceful, blessed spring!",
        fun: "Happy Easter! 🐣 Hope you find plenty of chocolate and spring sunshine today!",
        formal: "Wishing you a joyous and uplifting Easter celebration."
      },
      halloween: {
        warm: "Happy Halloween, " + name + "! 🎃 Hope your night is full of treats and festive fun!",
        fun: "Spooky season is here! 👻 Happy Halloween, " + name + "!",
        formal: "Wishing you a fun and safe Halloween celebration."
      },
      independence_day: {
        warm: "Happy 4th of July, " + name + "! 🎆 Wishing you a fantastic celebration and fireworks!",
        fun: "Happy 4th of July! 🇺🇸 Burgers, fireworks, and good times ahead!",
        formal: "Wishing you a proud and celebratory Independence Day."
      },
      new_year: {
        warm: "Happy New Year, " + name + "! 🥂 Wishing you health, happiness, and prosperity in the new year!",
        fun: "Happy New Year! 🎉 Let's make this upcoming year the most epic one yet!",
        formal: "Wishing you a successful and rewarding New Year."
      },
      womens_day: {
        warm: "Happy International Women's Day, " + name + "! 🌸 Celebrating you and all the incredible things you do!",
        fun: "Happy Women's Day! ✨ Keep shining bright and inspiring everyone around you!",
        formal: "Wishing you a wonderful and uplifting International Women's Day."
      },
      grandparents_day: {
        warm: "Happy Grandparents Day, " + name + "! 💐 Thank you for your love, wisdom, and warm hugs!",
        fun: "Happy Grandparents Day! 💖 Hope your day is filled with lots of joy and treats!",
        formal: "Wishing you a peaceful and blessed Grandparents Day."
      },
      boss_day: {
        warm: "Happy Boss's Day, " + name + "! 🌟 Thank you for your leadership, encouragement, and support!",
        fun: "Happy Boss's Day! ☕ Hope you get to relax and enjoy a great day!",
        formal: "Wishing you a very Happy Boss's Day and continued success."
      },
      hanukkah: {
        warm: "Happy Hanukkah, " + name + "! 🕎 Wishing you and your family peace, light, and joy this holiday season!",
        fun: "Chag Sameach & Happy Hanukkah! 🍩 May your week be filled with light, latkes, and laughter!",
        formal: "Wishing you a joyous and bright Hanukkah celebration."
      },
      milestone: {
        warm: "Congratulations, " + name + "! ✨ So proud of you and excited for your next chapter!",
        fun: "Huge congratulations, " + name + "! 🎓🍾 Time to celebrate this incredible milestone!",
        formal: "Warmest congratulations on this noteworthy milestone. Wishing you continued excellence."
      }
    };

    var categoryGreetings = greetings[type] || greetings.birthday;
    return categoryGreetings[tone] || categoryGreetings.warm;
  }

  function getCelebrationEmoji(type) {
    switch (type) {
      case "birthday": return "🎂";
      case "anniversary": return "💍";
      case "valentines": return "💖";
      case "mothers_day": return "💐";
      case "fathers_day": return "👑";
      case "christmas": return "🎄";
      case "thanksgiving": return "🦃";
      case "easter": return "🐰";
      case "halloween": return "🎃";
      case "new_year": return "🥂";
      case "womens_day": return "🌸";
      case "grandparents_day": return "💐";
      case "boss_day": return "👔";
      case "hanukkah": return "🕎";
      case "independence_day": return "🎆";
      case "milestone": return "✨";
      default: return "🎂";
    }
  }

  function sanitizePhoneNumber(phone) {
    if (!phone) return "";
    return String(phone).replace(/\\D/g, "");
  }

  function buildWhatsAppTextMessage(options) {
    options = options || {};
    var greeting = (options.greeting || "").trim();
    var giftLink = (options.giftLink || "").trim();

    if (!giftLink) {
      return greeting;
    }

    var giftLine = "";
    if (options.brandName && options.amount) {
      giftLine = "🎁 " + options.brandName + " Gift Card ($" + options.amount + "): " + giftLink;
    } else if (options.brandName) {
      giftLine = "🎁 " + options.brandName + ": " + giftLink;
    } else {
      giftLine = "🌸 Gift & Flowers Link: " + giftLink;
    }

    return greeting ? (greeting + "\\n\\n" + giftLine) : giftLine;
  }

  function buildWhatsAppShareUrl(options) {
    options = options || {};
    var message = buildWhatsAppTextMessage(options);
    var encodedText = encodeURIComponent(message);
    var cleanPhone = sanitizePhoneNumber(options.phone);

    var baseUrl = "https://api.whatsapp.com/send";
    if (cleanPhone) {
      return baseUrl + "?phone=" + cleanPhone + "&text=" + encodedText;
    }
    return baseUrl + "?text=" + encodedText;
  }

  function buildEmailShareUrl(options) {
    options = options || {};
    var message = buildWhatsAppTextMessage(options);
    var subject = options.subject || "A gift for you!";
    return "mailto:?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(message);
  }

  return {
    FLORIST_ONE_AFFILIATE_ID: FLORIST_ONE_AFFILIATE_ID,
    STANDARD_AMOUNTS: STANDARD_AMOUNTS,
    OCCASION_CATEGORY_MAP: OCCASION_CATEGORY_MAP,
    resolveOccasionCategory: resolveOccasionCategory,
    DEFAULT_GIFT_CARD_AMOUNT: DEFAULT_GIFT_CARD_AMOUNT,
    NORTH_AMERICA_REGIONS: NORTH_AMERICA_REGIONS,
    PARTNER_REGISTRY: PARTNER_REGISTRY,
    configurePartnerCredentials: configurePartnerCredentials,
    resetPartnerCredentials: resetPartnerCredentials,
    resolvePartnerAffiliateId: resolvePartnerAffiliateId,
    isPartnerEnabled: isPartnerEnabled,
    detectUserRegion: detectUserRegion,
    isNorthAmericaRegion: isNorthAmericaRegion,
    getPartnerById: getPartnerById,
    getActivePartners: getActivePartners,
    getPartnersForSurface: getPartnersForSurface,
    buildFloristCartUrl: buildFloristCartUrl,
    buildPartnerUrl: buildPartnerUrl,
    classifyEvent: classifyEvent,
    cleanAndValidateName: cleanAndValidateName,
    extractRecipientName: extractRecipientName,
    extractRecipientNameFromLine: extractRecipientNameFromLine,
    getBestsellers: getBestsellers,
    getFullCatalog: getFullCatalog,
    getCatalog: getCatalog,
    getBrand: getBrand,
    getCelebrationEmoji: getCelebrationEmoji,
    normalizeHttpsUrl: normalizeHttpsUrl,
    MAX_SUB_ID_LENGTH: MAX_SUB_ID_LENGTH,
    sanitizeSubId: sanitizeSubId,
    buildAffiliateSubId: buildAffiliateSubId,
    getFloristOneCartUrl: getFloristOneCartUrl,
    getFloristOneBrowseUrl: getFloristOneBrowseUrl,
    buildGiftUrl: buildGiftUrl,
    cleanExistingNotes: cleanExistingNotes,
    buildEnrichedEventDescription: buildEnrichedEventDescription,
    inspectEventDescription: inspectEventDescription,
    generateGreeting: generateGreeting,
    sanitizePhoneNumber: sanitizePhoneNumber,
    buildWhatsAppTextMessage: buildWhatsAppTextMessage,
    buildWhatsAppShareUrl: buildWhatsAppShareUrl,
    buildEmailShareUrl: buildEmailShareUrl
  };
});
`;

fs.writeFileSync(path.join(__dirname, '../shared/CoreEngine.js'), engineCode);
fs.writeFileSync(path.join(__dirname, '../gas/CoreEngine.js'), engineCode);
fs.writeFileSync(path.join(__dirname, '../extension/core/CoreEngine.js'), engineCode);
console.log('Successfully synced CoreEngine.js across all surfaces.');
