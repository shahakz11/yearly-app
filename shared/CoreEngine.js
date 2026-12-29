/**
 * Auto-Gifter Universal Core Engine Bundle
 * Dual-surface bundle for Google Apps Script, Chrome Extension, and Node.js.
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AutoGifterCore = factory();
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

    var FLORIST_ONE_AFFILIATE_ID = '2026097209';
    var STANDARD_AMOUNTS = [15, 25, 50, 100];
    var DEFAULT_GIFT_CARD_AMOUNT = 25;
    var NORTH_AMERICA_REGIONS = ['US', 'CA'];
    var runtimePartnerCredentials = {};

    function configurePartnerCredentials(credentials) {
      if (!credentials || typeof credentials !== 'object') return;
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
        id: 'giftcards_com',
        aliases: ['giftcards', 'universal_egift'],
        name: 'Giftcards.com eGift',
        category: 'digital_gift_card',
        subcategory: 'Multi-Brand eGift',
        tagline: 'Instant digital gift cards for 200+ top brands worldwide',
        logoEmoji: '🎁',
        primaryColor: '#0F766E',
        network: 'giftcards_com',
        affiliateIdEnvKey: 'GIFTCARDS_COM_AFFILIATE_ID',
        defaultAffiliateId: 'yearly_gc_partner',
        verified: true,
        active: true,
        supportedAmounts: [15, 25, 50, 100],
        defaultAmount: 25,
        minPrice: 15,
        supportedRegions: ['GLOBAL', 'US', 'CA', 'GB', 'EU', 'AU'],
        isGlobal: true,
        regionLabel: 'Global Digital Delivery',
        affiliateUrlTemplate:
          'https://www.giftcards.com/us/en/catalog/product-listing/digital-gift-cards?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}',
      },
      {
        id: 'amazon_egift',
        aliases: ['amazon'],
        name: 'Amazon eGift Card',
        category: 'digital_gift_card',
        subcategory: 'Everything & Global',
        tagline: 'Instant email delivery for millions of items',
        logoEmoji: '📦',
        primaryColor: '#FF9900',
        network: 'amazon_associates',
        affiliateIdEnvKey: 'AMAZON_ASSOCIATES_TAG',
        defaultAffiliateId: 'yearlygifts-20',
        verified: true,
        active: true,
        supportedAmounts: [15, 25, 50, 100],
        defaultAmount: 25,
        minPrice: 15,
        supportedRegions: ['GLOBAL', 'US', 'CA', 'GB', 'DE', 'FR', 'JP', 'AU'],
        isGlobal: true,
        regionLabel: 'Global Digital Delivery',
        affiliateUrlTemplate:
          'https://www.amazon.com/dp/B07PCMWTSG?amount={amount}&tag={affiliateId}&ascsubtag={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}',
      },
      {
        id: 'starbucks_egift',
        aliases: ['starbucks'],
        name: 'Starbucks eGift',
        category: 'digital_gift_card',
        subcategory: 'Coffee & Treats',
        tagline: 'Treat them to their favorite coffee or pastry instantly',
        logoEmoji: '☕',
        primaryColor: '#006241',
        network: 'impact',
        affiliateIdEnvKey: 'IMPACT_PARTNER_ID',
        defaultAffiliateId: 'yearly_impact_sbux',
        verified: true,
        active: true,
        supportedAmounts: [15, 25, 50, 100],
        defaultAmount: 15,
        minPrice: 15,
        supportedRegions: ['GLOBAL', 'US', 'CA', 'GB', 'EU'],
        isGlobal: true,
        regionLabel: 'Global Digital Delivery',
        affiliateUrlTemplate:
          'https://www.giftcards.com/starbucks-gift-card?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}',
      },
      {
        id: 'doordash_egift',
        aliases: ['doordash'],
        name: 'DoorDash eGift',
        category: 'digital_gift_card',
        subcategory: 'Food Delivery',
        tagline: 'Dinner on you from thousands of local restaurants',
        logoEmoji: '🍔',
        primaryColor: '#FF3008',
        network: 'cj_affiliate',
        affiliateIdEnvKey: 'CJ_PUBLISHER_ID',
        defaultAffiliateId: 'yearly_cj_dd',
        verified: true,
        active: true,
        supportedAmounts: [15, 25, 50, 100],
        defaultAmount: 25,
        minPrice: 15,
        supportedRegions: ['US', 'CA', 'AU'],
        isGlobal: false,
        regionLabel: 'US, CA & AU Digital',
        affiliateUrlTemplate:
          'https://www.giftcards.com/doordash-gift-card?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}',
      },
      {
        id: 'target_egift',
        aliases: ['target'],
        name: 'Target eGift',
        category: 'digital_gift_card',
        subcategory: 'Retail & Home',
        tagline: 'Pending verified affiliate network onboarding',
        logoEmoji: '🎯',
        primaryColor: '#CC0000',
        network: 'impact',
        affiliateIdEnvKey: 'TARGET_IMPACT_PARTNER_ID',
        defaultAffiliateId: '',
        verified: false,
        active: false,
        supportedAmounts: [15, 25, 50, 100],
        defaultAmount: 25,
        minPrice: 15,
        supportedRegions: ['US'],
        isGlobal: false,
        regionLabel: 'US Only',
        affiliateUrlTemplate: '',
      },
      {
        id: 'floristone',
        aliases: ['flowers', 'florist'],
        name: 'FloristOne Flowers',
        category: 'flowers',
        subcategory: 'Hand-Delivered Bouquets',
        tagline: 'Same-day local florist delivery across the US & Canada',
        logoEmoji: '💐',
        primaryColor: '#E11D48',
        network: 'floristone',
        affiliateIdEnvKey: 'FLORISTONE_AFFILIATE_ID',
        defaultAffiliateId: FLORIST_ONE_AFFILIATE_ID,
        verified: true,
        active: true,
        supportedAmounts: [89.95, 94.95, 99.95, 109.95],
        defaultAmount: 89.95,
        minPrice: 89.95,
        supportedRegions: ['US', 'CA'],
        isGlobal: false,
        regionLabel: 'US & Canada Delivery',
        affiliateUrlTemplate:
          'https://www.floristone.com/cart.cfm?dcode={code}&source_id=aff&affiliateid={affiliateId}&subid={subId}',
        browseUrlTemplate:
          'https://www.floristone.com/index.cfm?source_id=aff&affiliateid={affiliateId}&subid={subId}',
      },
    ];

    var CATALOG_BY_OCCASION = {
      birthday: [
        {
          id: 'B07',
          name: 'Best Day Bouquet',
          price: 94.95,
          description:
            "The Best Day Bouquet is ready to create a moment your recipient will always remember! An instant mood booster with it's mix of bright bold colors, this gorgeous fresh flower arrangement brings together sunflowers, hot pink roses, purple double lisianthus, orange LA Hybrid Lilies, yellow snapdragons, green button poms, and lush greens to make this day, their best day. Presented in a clear glass vase, this fresh flower arrangement is made just for you to help you send your warmest birthday, congratulations, or get well wishes to your favorite friends and family.",
          dimensions: '15"h x 12"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B07_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B07_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B07_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B08',
          name: 'Pink Posh Bouquet',
          price: 89.95,
          description:
            "The Pink Posh Bouquet is chic and pink to help you celebrate life's most treasured moments in style! Hot pink roses are bright and beautiful arranged amongst pink Asiatic Lilies, pink stock, green button poms, bupleurum and lush greens to create that perfect gift of flowers. Presented in a clear glass vase, this blushing fresh flower arrangement is ready to send your sweetest wishes in honor of a birthday, an anniversary, or as a way to express your thanks and gratitude.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B08_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B08_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B08_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B11',
          name: 'High Style Bouquet',
          price: 99.95,
          description:
            "The High Style Bouquet is on-trend and ready to wow your special recipient with it's mix of bold and beautiful blooms! Rich red roses, Stargazer Lilies, pink Peruvian Lilies, burgundy mini carnations, pink statice, and lush greens are arranged to perfection by our floral professionals to create a gift of flowers that is set to impress. Presented in a clear glass vase, this fresh flower bouquet is a wonderful way to express your happy anniversary, happy birthday, or thinking of you wishes.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B11_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B11_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B11_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B11&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B11&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B19-4387',
          name: 'The True Romance Rose Bouquet',
          price: 99.95,
          description:
            'The True Romance Rose Bouquet is the perfect expression of love and passion. A bright burst of color, this bouquet combines red, pink and fuchsia roses, accented with beautiful greens and seated in a clear glass vase, to create a truly romantic representation of your love.',
          dimensions: '15"w x 22"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B19-4387_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B19-4387_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B19-4387_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B19-4387&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B19-4387&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'B2-4957',
          name: 'The Harvest Heartstrings Bouquet',
          price: 89.95,
          description:
            'The Harvest Heartstrings Bouquet brings sunlit autumn beauty straight to their door. Unforgettable mini sunflowers catch the eye at every turn surrounded by yellow Asiatic lilies, red dianthus, orange spray roses and lush greens to create a stunning fresh flower arrangement. Presented in a clear glass gathered square vase and accented throughout with red glycerized oak leaves, this flower bouquet is set to make an excellent birthday, thank you, get well or Thanksgiving gift.',
          dimensions: '12"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B2-4957_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B2-4957_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B2-4957_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      anniversary: [
        {
          id: 'B08',
          name: 'Pink Posh Bouquet',
          price: 89.95,
          description:
            "The Pink Posh Bouquet is chic and pink to help you celebrate life's most treasured moments in style! Hot pink roses are bright and beautiful arranged amongst pink Asiatic Lilies, pink stock, green button poms, bupleurum and lush greens to create that perfect gift of flowers. Presented in a clear glass vase, this blushing fresh flower arrangement is ready to send your sweetest wishes in honor of a birthday, an anniversary, or as a way to express your thanks and gratitude.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B08_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B08_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B08_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B11',
          name: 'High Style Bouquet',
          price: 99.95,
          description:
            "The High Style Bouquet is on-trend and ready to wow your special recipient with it's mix of bold and beautiful blooms! Rich red roses, Stargazer Lilies, pink Peruvian Lilies, burgundy mini carnations, pink statice, and lush greens are arranged to perfection by our floral professionals to create a gift of flowers that is set to impress. Presented in a clear glass vase, this fresh flower bouquet is a wonderful way to express your happy anniversary, happy birthday, or thinking of you wishes.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B11_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B11_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B11_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B11&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B11&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B19-4387',
          name: 'The True Romance Rose Bouquet',
          price: 99.95,
          description:
            'The True Romance Rose Bouquet is the perfect expression of love and passion. A bright burst of color, this bouquet combines red, pink and fuchsia roses, accented with beautiful greens and seated in a clear glass vase, to create a truly romantic representation of your love.',
          dimensions: '15"w x 22"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B19-4387_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B19-4387_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B19-4387_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B19-4387&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B19-4387&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'B2-4957',
          name: 'The Harvest Heartstrings Bouquet',
          price: 89.95,
          description:
            'The Harvest Heartstrings Bouquet brings sunlit autumn beauty straight to their door. Unforgettable mini sunflowers catch the eye at every turn surrounded by yellow Asiatic lilies, red dianthus, orange spray roses and lush greens to create a stunning fresh flower arrangement. Presented in a clear glass gathered square vase and accented throughout with red glycerized oak leaves, this flower bouquet is set to make an excellent birthday, thank you, get well or Thanksgiving gift.',
          dimensions: '12"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B2-4957_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B2-4957_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B2-4957_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B2-5123',
          name: 'The Vibrant Views Bouquet',
          price: 89.95,
          description:
            "Blooming with a vibrant light that can't be denied, this brilliant fall flower bouquet is ready to lift any mood and raise any spirit throughout the autumn months ahead. Swirling orange roses, orange spray roses, and star-shaped peach Asiatic Lilies are surrounded with the eye-catching textures of yellow solidago, bittersweet stems, aralia leaves and lush greens with brilliant yellow gourd accents tucked in a just the right spot, all beautifully arranged in an orange ceramic cylinder vase. A wonderful fall birthday, get well, thank you, or happy harvest gift!",
          dimensions: '11"w x 11"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B2-5123_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B2-5123_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B2-5123_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B2-5123&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B2-5123&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      love: [
        {
          id: 'B19-4387',
          name: 'The True Romance Rose Bouquet',
          price: 99.95,
          description:
            'The True Romance Rose Bouquet is the perfect expression of love and passion. A bright burst of color, this bouquet combines red, pink and fuchsia roses, accented with beautiful greens and seated in a clear glass vase, to create a truly romantic representation of your love.',
          dimensions: '15"w x 22"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B19-4387_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B19-4387_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B19-4387_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B19-4387&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B19-4387&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'B20-4970',
          name: 'The Tranquil Bouquet',
          price: 89.95,
          description:
            'This bouquet blooms with a sweet sophistication and style to bring a calming grace to any event or occasion. Hot pink and pink roses are brought together with purple, lavender and fuchsia stock stems accented with pink Peruvian lilies and lush greens to create a simply stunning flower arrangement. Presented in a clear glass bubble bowl vase, this exquisite fresh flower bouquet will make an excellent birthday, anniversary or sympathy gift.',
          dimensions: '12"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B20-4970_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B20-4970_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B20-4970_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B20-4970&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B20-4970&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B21-4968',
          name: 'The Bright Lights Bouquet',
          price: 89.95,
          description:
            "The Bright Lights Bouquet brings color and beauty straight to your special recipient's door! Yellow Asiatic lilies, pink roses, purple stock, lavender monte casino asters, pink carnations, pink mini carnations and lush greens are brought together to create a sweetly fascinating flower arrangement. Presented in a square lavender pastel washed basket, this fresh flower bouquet is set to make an excellent birthday, thank you or get well gift.",
          dimensions: '14"w x 13"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-4968_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-4968_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-4968_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-4968&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-4968&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B21-5145',
          name: 'The Blushing Invitations Bouquet',
          price: 89.95,
          description:
            "Exuding a special charm, with a casual fresh-from-the-garden look, this gorgeous spring bouquet is the perfect way to delight your recipient in honor of any of life's most treasured moments. Peach gerbera daisies are soft and sophisticated surrounded by pink roses, pink snapdragons, pink mini carnations, purple liatris, and lush greens arranged with an artist's eye in a gathered square clear glass vase. A wonderful way to celebrate a spring birthday, Mother's Day, or to express your thanks and gratitude.",
          dimensions: '7"w x 16"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-5145_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-5145_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-5145_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-5145&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-5145&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B22-5150',
          name: 'The Sweet Beginnings Bouquet',
          price: 89.95,
          description:
            'Bringing a blush to their cheeks with each soft, sweet bloom, this stunning spring flower bouquet is ready to surprise and delight your recipient. Clouds of white hydrangea blooms are the base of this arrangement, making the colors of the hot pink roses, pink gerbera daisies, and pink Peruvian Lilies pop against their clean, textured background. Accented with seeded eucalyptus and presented in a hot pink cylinder ceramic vase, this gorgeous flower bouquet is the perfect way to celebrate a birthday, the birth of a new baby girl, or a special anniversary.',
          dimensions: '12"w x 12"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B22-5150_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B22-5150_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B22-5150_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B22-5150&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B22-5150&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
      ],
      christmas: [
        {
          id: 'B10-4368',
          name: 'Celebration of the Season Centerpiece',
          price: 109.95,
          description:
            'The Celebration of the Season Centerpiece is a grand display of holiday elegance. Red roses and spray roses pop against a backdrop of assorted holiday greens and variegated holly that beautifully encircle three red taper candles. Accented with gold pinecones and gold metallic brocade ribbon this centerpiece creates a warm and enchanting glow to benefit their holiday festivities.',
          dimensions: '7"H x 14"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B10-4368_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B10-4368_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B10-4368_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B10-4368&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B10-4368&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B10-4962',
          name: 'The Christmas Peace Bouquet',
          price: 109.95,
          description:
            'The Christmas Peace Bouquet brings beauty and grace to their home or holiday table with each elegant bloom. Rich red roses are a standout arranged amongst red carnations and mini carnations, red hypericum berries and an assortment of lush holiday greens. Accented with white pinecone pics and a red, white, and green plaid designer ribbon, this fresh flower bouquet is presented in a clear glass bubble bowl vase to create a wonderful Christmas gift for any of the special people in your life.',
          dimensions: '11"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B10-4962_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B10-4962_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B10-4962_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B10-4962&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B10-4962&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B10-5139',
          name: 'The Christmas Coziness  Basket',
          price: 94.95,
          description:
            'Adding warmth and a homespun look to your Christmas décor, this fresh and fragrant floral arrangement is a wonderful way to bring color and life to any corner of the home. An assortment of Christmas greens and variegated holly are arranged to perfection in a rectangular stained woodchip basket, accented with clusters of red berries, natural pinecones, and a festive red plaid ribbon. A wonderful holiday gift for your relatives, neighbors, or friends throughout the yuletide season ahead',
          dimensions: '10"H x 15"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B10-5139_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B10-5139_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B10-5139_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B10-5139&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B10-5139&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B11-5132',
          name: 'The Spirit of the Season Bouquet',
          price: 104.95,
          description:
            "A sensational splash of red to celebrate the Christmas season in style, this impressive flower bouquet is ready to get you noticed. Red roses, gerbera daisies, Peruvian Lilies, mini carnations, and hypericum berries are accented with an assortment of fresh Christmas greens to create a joyful holiday look. Presented in a ruby red glass vase, this holiday flower arrangement is a heartfelt way for you to send your warmest season's greetings.",
          dimensions: '14"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B11-5132_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B11-5132_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B11-5132_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B11-5132&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B11-5132&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B12-5135',
          name: 'The Winter Wishes Basket',
          price: 94.95,
          description:
            "Taking traditional Christmas colors and turning up the volume to create a bright and brilliant arrangement, this fresh flower bouquet is ready to bring holiday joy to even the darkest corner of your recipient's home. Rich red roses and red carnations are accented with green hypericum berries, green button poms, clusters of shining red glass holiday balls, and an assortment of fragrant Christmas greens. Arranged to perfection in a white wash woodchip basket, this gift of flowers is ready to make a splash as a centerpiece, or when placed on the buffet table or side counter for their holiday gathering.",
          dimensions: '9"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B12-5135_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B12-5135_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B12-5135_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B12-5135&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B12-5135&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
      ],
      patriotic: [
        {
          id: 'B30-4341',
          name: 'The Independence Bouquet',
          price: 89.95,
          description:
            "The Independence Bouquet will dazzle your recipient this Summer just in time for the exciting celebration that the Fourth of July brings. Brilliant red roses and white Asiatic lilies are subtly accented with Queen Anne's Lace and a sheer blue ribbon all perfectly presented in a clear glass bubble bowl creating a gorgeous gift that will make their holiday complete.",
          dimensions: '8"w x 9"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B30-4341_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B30-4341_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B30-4341_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B30-4341&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B30-4341&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B30-4433',
          name: 'The American Glory Bouquet',
          price: 89.95,
          description:
            'The American Glory Bouquet bursts with patriotic pride and heartfelt beauty. Blue delphinium, bright red carnations and mini carnations and brilliant white Asiatic lilies create a spectacular display arranged amongst American Flags in a round whitewash basket, creating a lovely way to celebrate this coming July 4th holiday.',
          dimensions: '12"w x 18"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B30-4433_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B30-4433_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B30-4433_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B30-4433&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B30-4433&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B30-4434',
          name: 'The Unity Bouquet',
          price: 89.95,
          description:
            'The Unity Bouquet sparks the hearts of all Americans with its patriotic beauty and dazzling color. Bright red roses mingle with blue iris arranged amongst white Peruvian lilies and assorted greens. Accented with two American Flags and a red, white and blue ribbon, this stunning bouquet arrives arranged in a clear glass vase to create a gorgeous way to celebrate our Independence Day.',
          dimensions: '14"w x 18"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B30-4434_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B30-4434_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B30-4434_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B30-4434&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B30-4434&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B30-4340',
          name: 'The Justice Basket',
          price: 89.95,
          description:
            'The Justice Basket is a perfect display of patriotic beauty. Red spray roses, carnations and miniature carnations are accented with a spray of white standard daisies presented in a whitewash basket gorgeously accented with a blue designer ribbon to create a floral arrangement that will do your heartfelt sentiment justice.',
          dimensions: '9"w x 9"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B30-4340_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B30-4340_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B30-4340_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B30-4340&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B30-4340&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'T163-2A',
          name: 'America the Beautiful',
          price: 89.95,
          description:
            "This patriotic arrangement is such a stunning way to honor the courage, the character, the people and the places in this country we call home. Red roses and carnations, white asiatic lilies and alstroemeria, blue statice and an American flag fill an exclusive blue glass cube. It's certain to be appreciated from sea to shining sea.",
          dimensions: '13 1/2" h x 14" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T163-2A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T163-2A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T163-2A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T163-2A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T163-2A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
      ],
      thanksgiving: [
        {
          id: 'B3-4413',
          name: 'The Harvest Home Cornucopia',
          price: 89.95,
          description:
            "Offer happy wishes and abundant beauty this harvest season with our traditional cornucopia bursting with Fall's richest hues. The royal combination of orange roses, peach lilies, burgundy mini carnations, eucalyptus and lush greens, arranged in a natural cornucopia basket, create a dazzling display of Autumn elegance your special recipient will treasure.",
          dimensions: '18"w x 9"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B3-4413_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B3-4413_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B3-4413_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B3-4413&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B3-4413&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'B6-4955',
          name: 'The Heart of the Harvest Centerpiece',
          price: 89.95,
          description:
            "The Heart of the Harvest Centerpiece exudes warmth and autumn elegance to create the perfect addition to their fall table. Orange roses, burgundy carnations, rust Asiatic lilies, burgundy mini carnations, bronze traditional daisies, yellow solidago and lush greens are beautifully arranged to surround a clear glass hurricane holding a single burgundy taper candle to create an eye-catching centerpiece. Set to bring color, life and light to your special recipient's gathering, this fresh floral centerpiece will create an excellent Thanksgiving gift.",
          dimensions: '15"w x 6"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B6-4955_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B6-4955_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B6-4955_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B6-4955&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B6-4955&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B5-5122',
          name: 'The Abundant Harvest Basket',
          price: 89.95,
          description:
            'Doting on fall color and harvest beauty, this fresh flower arrangement exhibits deep burgundy hues against alluring oranges to create a unique moment for your recipient. Orange roses have a truly charming look surrounded by orange carnations, orange Peruvian Lilies, and peach hypericum berries, offset by burgundy mini carnations and lush greens for an enchanting affect. Presented in a rectangular stained woodchip basket, this harvest flower arrangement is a sensational way to express your love and gratitude throughout the fall months ahead.',
          dimensions: '13"w x 13"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B5-5122_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B5-5122_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B5-5122_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B5-5122&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B5-5122&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B4-4112',
          name: 'The Bright Autumn Centerpiece',
          price: 89.95,
          description:
            'The Bright Autumn Centerpiece spins the magic of the Fall season with each sun-kissed petal to set your gathering space aglow with blooming beauty. Two taper candles are surrounded by a gorgeous arrangement consisting of orange Asiatic Lilies, gerbera daisies, and roses with golden Peruvian Lilies, burgundy cushion poms and assorted greens to create the perfect addition to your Autumn celebration.',
          dimensions: '15"w x 8"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B4-4112_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B4-4112_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B4-4112_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B4-4112&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B4-4112&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B2-4957',
          name: 'The Harvest Heartstrings Bouquet',
          price: 89.95,
          description:
            'The Harvest Heartstrings Bouquet brings sunlit autumn beauty straight to their door. Unforgettable mini sunflowers catch the eye at every turn surrounded by yellow Asiatic lilies, red dianthus, orange spray roses and lush greens to create a stunning fresh flower arrangement. Presented in a clear glass gathered square vase and accented throughout with red glycerized oak leaves, this flower bouquet is set to make an excellent birthday, thank you, get well or Thanksgiving gift.',
          dimensions: '12"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B2-4957_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B2-4957_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B2-4957_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      easter: [
        {
          id: 'B21-5205',
          name: 'The Spring Sunshine Bouquet',
          price: 89.95,
          description:
            "Ready to wake your recipient up to the arrival of the spring season with a bright array of sun crushed blooms, this vibrant flower bouquet exudes fun and beauty to their day. A bold rush of yellow, this flower arrangement brings together roses, daisies, gerbera daisies, and solidago accented with red and yellow tulips, lush greens, and tropical leaves. Arranged beautifully in a clear glass cubed vase to give it a modern trend forward look they will adore, this spring flower bouquet is ready to celebrate a birthday, Mother's Day, or Easter in blooming style.",
          dimensions: '9"w x 8"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-5205_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-5205_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-5205_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-5205&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-5205&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B25-4126',
          name: 'Spirit of Spring',
          price: 89.95,
          description:
            "Capture the Spirit of Spring with this traditional bouquet. A handled bamboo basket holds bold purple iris and statice that defer to lemon yellow Asiatic lilies, soft yellow carnations and bright yellow daisy poms. It's the perfect petite basket to celebrate any occasion.",
          dimensions: '9"w x 9"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B25-4126_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B25-4126_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B25-4126_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B25-4126&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B25-4126&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B21-5145',
          name: 'The Blushing Invitations Bouquet',
          price: 89.95,
          description:
            "Exuding a special charm, with a casual fresh-from-the-garden look, this gorgeous spring bouquet is the perfect way to delight your recipient in honor of any of life's most treasured moments. Peach gerbera daisies are soft and sophisticated surrounded by pink roses, pink snapdragons, pink mini carnations, purple liatris, and lush greens arranged with an artist's eye in a gathered square clear glass vase. A wonderful way to celebrate a spring birthday, Mother's Day, or to express your thanks and gratitude.",
          dimensions: '7"w x 16"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-5145_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-5145_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-5145_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-5145&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-5145&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B23-5148',
          name: 'The Blooming Visions Bouquet',
          price: 89.95,
          description:
            "Elegant and chic, this flower bouquet is laced in lavender to send your love, kindness, and gratitude to your recipient this spring season. Lavender roses and purple double lisianthus flaunt their twilight inspired beauty, mingling amongst purple button poms, purple larkspur, pink limonium, and lush greens, presented in a purple swirled glass vase. The perfect thank you, birthday, or Mother's Day gift.",
          dimensions: '11"w x 16"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B23-5148_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B23-5148_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B23-5148_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B23-5148&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B23-5148&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T145-3A',
          name: 'Peaches and Dreams',
          price: 89.95,
          description:
            'The only thing sweeter than peaches and cream just might be this dreamy bouquet of delicious roses and tulips. Be a peach and send one today! Pretty in peach roses, tulips, miniature carnations and stock along with white waxflower and fresh spring greens are beautifully arranged in a ceramic French country container.',
          dimensions: '13" h x 12 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T145-3A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T145-3A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T145-3A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T145-3A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T145-3A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
      ],
      halloween: [
        {
          id: 'B2-5123',
          name: 'The Vibrant Views Bouquet',
          price: 89.95,
          description:
            "Blooming with a vibrant light that can't be denied, this brilliant fall flower bouquet is ready to lift any mood and raise any spirit throughout the autumn months ahead. Swirling orange roses, orange spray roses, and star-shaped peach Asiatic Lilies are surrounded with the eye-catching textures of yellow solidago, bittersweet stems, aralia leaves and lush greens with brilliant yellow gourd accents tucked in a just the right spot, all beautifully arranged in an orange ceramic cylinder vase. A wonderful fall birthday, get well, thank you, or happy harvest gift!",
          dimensions: '11"w x 11"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B2-5123_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B2-5123_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B2-5123_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B2-5123&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B2-5123&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B3-4921',
          name: 'The Happy Thoughts Bouquet',
          price: 89.95,
          description:
            'The Happy Thoughts Bouquet pops with brilliant color to celebrate the coming of the harvest months. Yellow, deep orange, rich red and bright orange Asiatic lilies create an incredible display of beauty perfectly arranged in a designer ruby square glass vase to bring your special recipient a warm wish for autumn days full of happiness.',
          dimensions: '14"w x 16"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B3-4921_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B3-4921_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B3-4921_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B3-4921&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B3-4921&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B4-4953',
          name: 'The Natural Elegance Bouquet',
          price: 89.95,
          description:
            "The Natural Elegance Bouquet exudes the warm comforts and essence of the autumn months with its rich and vibrant colors. Rust Asiatic lilies, orange roses, bronze traditional daisies, yellow chrysanthemums, burgundy mini carnations and lush greens are perfectly arranged to create a simply stunning fresh flower bouquet. Presented in a clear glass cylinder vase lined with red ti leaves to create an elegant finished effect, this flower arrangement makes an excellent way to share in the fun of your special recipient's Thanksgiving get-together, fall birthday, or can be sent to express your thanks or get well wishes.",
          dimensions: '11"w x 12"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B4-4953_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B4-4953_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B4-4953_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B4-4953&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B4-4953&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B4-5128',
          name: 'The Autumn Roads Bouquet',
          price: 89.95,
          description:
            'Leading to a journey full of crisp fresh air and harvest sunlight, this stunning fall bouquet weaves together the fabric of this festive season. Bronze chrysanthemums, orange Peruvian Lilies, and butterscotch daisies blend together to create a warm and inviting bouquet accented with lush greens and dried wheat stems to give it a homespun, natural look. Presented in classic clear glass vase tied with a copper satin ribbon at the neck, this autumn flower arrangement is set to create a memorable thank you, thinking of you, or Thanksgiving gift.',
          dimensions: '12"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B4-5128_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B4-5128_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B4-5128_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B4-5128&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B4-5128&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B7-5127',
          name: 'The Autumn Beauty Bouquet',
          price: 89.95,
          description:
            "Expressing the very essence of the autumn season with each wonderfully colorful bloom, this fresh flower bouquet has been designed with an artist's eye to help you send a warm and inviting gift. Starting with deep plum chrysanthemums as the base, this arrangement is highlighted by purple gilly flower, purple double lisianthus, hot pink mini carnations, lush green accents, and sunny glycerized oak leaf stems. Presented in a classic clear glass vase this gift of flowers has been designed just for you to help you celebrate Thanksgiving, a fall birthday, or a special anniversary.",
          dimensions: '12"w x 17"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B7-5127_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B7-5127_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B7-5127_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B7-5127&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B7-5127&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      hanukkah: [
        {
          id: 'B19-5143',
          name: 'Peace & Light Hanukkah Bouquet',
          price: 104.95,
          description:
            "A soft, charming, and stylish flower bouquet, this arrangement exudes warmth and light in celebration of Hanukkah helping you celebrate with those recipient's close to your heart. Clouds of blue hydrangea standout amongst the clean white of roses, carnations, and Peruvian Lilies accented with lush greens while seated in a modern blue glass cubed vase. A memorable way to spread peace, light, and love throughout the this festive holiday season!",
          dimensions: '8"h x 8"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B19-5143_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B19-5143_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B19-5143_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B19-5143&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B19-5143&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'T132-2A',
          name: 'Elegant Evening',
          price: 89.95,
          description:
            "When the occasion requires elegance, you need look no further than this fabulous bouquet that's all dressed up in winter whites and silver. Stunning white roses, carnations and chrysanthemums are exquisitely arranged with silver painted salal stems in a silvery, satiny cylinder vase. The evening and the arrangement will be ones to remember!",
          dimensions: '13" h x 12" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T132-2A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T132-2A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T132-2A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T132-2A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T132-2A&source_id=aff&affiliateid=2026097209',
          category: 'One Sided Arrangements',
        },
        {
          id: 'B14',
          name: 'Free Spirit Bouquet',
          price: 89.95,
          description:
            "The Free Spirit Bouquet celebrates life's most treasured moments in alluring blues and purples to create a fantastic gift of flowers. Inviting blue iris blooms add depth and texture to this fresh flower arrangement when set against lavender daisies, lavender statice, green button poms, and lush greens. Presented in a clear glass vase, this beautiful flower bouquet creates an impressive congratulations, thinking of you, or thank you gift.",
          dimensions: '17"h x 12"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B14_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B14_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B14_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B14&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B14&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T11-1A',
          name: 'Wondrous Wishes',
          price: 104.95,
          description:
            "Awe and wonder. That's what's included in this magical bouquet. It's a beautiful mix of radiant blossoms in a stunning glass vase. Brilliant blue hydrangea, orange roses, light pink asiatic lilies, hot pink gerberas, pink alstroemeria, purple chrysanthemums and more fill a fabulously feminine vase. Send wonder with your lovely wishes! Vase may vary.",
          dimensions: '17" h x 14 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T11-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T11-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T11-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T11-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T11-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'C17-5151',
          name: 'The Share My World Bouquet',
          price: 89.95,
          description:
            'Share a world blooming in brilliant color and undeniable texture with this frilly and fun fresh flower bouquet . Blue iris, burgundy mini carnations, green button poms, lavender carnations, purple matsumoto asters, lavender roses, and lush greens mingle together to create a fascinating display. Presented in a modern clear glass vase tied with a lime green satin ribbon at the neck, this gift of flowers is a special surprise your recipient will love.',
          dimensions: '12"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C17-5151_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C17-5151_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C17-5151_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C17-5151&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C17-5151&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      new_year: [
        {
          id: 'T132-2A',
          name: 'Elegant Evening',
          price: 89.95,
          description:
            "When the occasion requires elegance, you need look no further than this fabulous bouquet that's all dressed up in winter whites and silver. Stunning white roses, carnations and chrysanthemums are exquisitely arranged with silver painted salal stems in a silvery, satiny cylinder vase. The evening and the arrangement will be ones to remember!",
          dimensions: '13" h x 12" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T132-2A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T132-2A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T132-2A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T132-2A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T132-2A&source_id=aff&affiliateid=2026097209',
          category: 'One Sided Arrangements',
        },
        {
          id: 'T29-1A',
          name: "Here's to You",
          price: 89.95,
          description:
            "Whether you are raising a vase to celebrate a birthday, a new job or any other occasion, here's the one to send. So bright, so beautiful, so colorful – men and women alike will appreciate your thoughtfulness. Brilliant blue hydrangea, yellow roses, red gerberas and miniature carnations, yellow button spray chrysanthemums are delivered in a vase. Here's to celebrating!Style of vase may vary.",
          dimensions: '19 1/2" h x 16 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T29-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T29-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T29-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T29-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T29-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'C15D-4949',
          name: 'Be Bold Bouquet',
          price: 89.95,
          description:
            'Blooming with bright colors to boldly express your every emotion, this exquisite flower bouquet is set to celebrate. Hot pink roses, purple Peruvian lilies, lavender mini carnations, green hypericum berries, lily grass blades and lush greens are brought together to create an incredible flower arrangement. Presented in a clear glass cube vase, this mixed flower bouquet will make that perfect impression on a birthday, anniversary, or as a way to extend your congratulations or thank you wishes.',
          dimensions: '9"h x 9"w',
          thumbnailImage: 'https://cdn.floristone.com/small/C15D-4949_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C15D-4949_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C15D-4949_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C15D-4949&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C15D-4949&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B21-4969',
          name: 'Pure Perfection Bouquet',
          price: 94.95,
          description:
            'The Pure Perfection Bouquet exudes a bright beauty and bold sophistication to send your sweetest wishes to friends and family near and far. Hot pink roses, carnations, mini carnations and gerbera daisies are accented with brilliant blue iris and lush greens to create a fascinating flower arrangement. Presented in a clear glass cylinder vase lined with a ti leaf green material to give it an elegant and finished look, this gorgeous bouquet is set to make that perfect impression in honor of a birthday, anniversary, or as a way to express your congratulations or thank you sentiments.',
          dimensions: '12"h x 12"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-4969_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-4969_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-4969_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-4969&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-4969&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'FAA-102',
          name: 'Striking Elegance',
          price: 89.95,
          description:
            'White hydrangea and white roses set against hot pink spray roses create contrast, beauty and grace in this glass cube vase centerpiece flower arrangement accented with hypericum. Prominent colors are contrasting colors of white and pink.',
          dimensions: '11&quot; H x 9&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-102.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-102.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-102&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-102&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
      ],
      everyday: [
        {
          id: 'B07',
          name: 'Best Day Bouquet',
          price: 94.95,
          description:
            "The Best Day Bouquet is ready to create a moment your recipient will always remember! An instant mood booster with it's mix of bright bold colors, this gorgeous fresh flower arrangement brings together sunflowers, hot pink roses, purple double lisianthus, orange LA Hybrid Lilies, yellow snapdragons, green button poms, and lush greens to make this day, their best day. Presented in a clear glass vase, this fresh flower arrangement is made just for you to help you send your warmest birthday, congratulations, or get well wishes to your favorite friends and family.",
          dimensions: '15"h x 12"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B07_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B07_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B07_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B08',
          name: 'Pink Posh Bouquet',
          price: 89.95,
          description:
            "The Pink Posh Bouquet is chic and pink to help you celebrate life's most treasured moments in style! Hot pink roses are bright and beautiful arranged amongst pink Asiatic Lilies, pink stock, green button poms, bupleurum and lush greens to create that perfect gift of flowers. Presented in a clear glass vase, this blushing fresh flower arrangement is ready to send your sweetest wishes in honor of a birthday, an anniversary, or as a way to express your thanks and gratitude.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B08_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B08_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B08_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B11',
          name: 'High Style Bouquet',
          price: 99.95,
          description:
            "The High Style Bouquet is on-trend and ready to wow your special recipient with it's mix of bold and beautiful blooms! Rich red roses, Stargazer Lilies, pink Peruvian Lilies, burgundy mini carnations, pink statice, and lush greens are arranged to perfection by our floral professionals to create a gift of flowers that is set to impress. Presented in a clear glass vase, this fresh flower bouquet is a wonderful way to express your happy anniversary, happy birthday, or thinking of you wishes.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B11_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B11_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B11_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B11&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B11&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B14',
          name: 'Free Spirit Bouquet',
          price: 89.95,
          description:
            "The Free Spirit Bouquet celebrates life's most treasured moments in alluring blues and purples to create a fantastic gift of flowers. Inviting blue iris blooms add depth and texture to this fresh flower arrangement when set against lavender daisies, lavender statice, green button poms, and lush greens. Presented in a clear glass vase, this beautiful flower bouquet creates an impressive congratulations, thinking of you, or thank you gift.",
          dimensions: '17"h x 12"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B14_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B14_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B14_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B14&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B14&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B19-4387',
          name: 'The True Romance Rose Bouquet',
          price: 99.95,
          description:
            'The True Romance Rose Bouquet is the perfect expression of love and passion. A bright burst of color, this bouquet combines red, pink and fuchsia roses, accented with beautiful greens and seated in a clear glass vase, to create a truly romantic representation of your love.',
          dimensions: '15"w x 22"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B19-4387_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B19-4387_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B19-4387_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B19-4387&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B19-4387&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
      ],
      mothers_day: [
        {
          id: 'B08',
          name: 'Pink Posh Bouquet',
          price: 89.95,
          description:
            "The Pink Posh Bouquet is chic and pink to help you celebrate life's most treasured moments in style! Hot pink roses are bright and beautiful arranged amongst pink Asiatic Lilies, pink stock, green button poms, bupleurum and lush greens to create that perfect gift of flowers. Presented in a clear glass vase, this blushing fresh flower arrangement is ready to send your sweetest wishes in honor of a birthday, an anniversary, or as a way to express your thanks and gratitude.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B08_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B08_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B08_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B21-5205',
          name: 'The Spring Sunshine Bouquet',
          price: 89.95,
          description:
            "Ready to wake your recipient up to the arrival of the spring season with a bright array of sun crushed blooms, this vibrant flower bouquet exudes fun and beauty to their day. A bold rush of yellow, this flower arrangement brings together roses, daisies, gerbera daisies, and solidago accented with red and yellow tulips, lush greens, and tropical leaves. Arranged beautifully in a clear glass cubed vase to give it a modern trend forward look they will adore, this spring flower bouquet is ready to celebrate a birthday, Mother's Day, or Easter in blooming style.",
          dimensions: '9"w x 8"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-5205_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-5205_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-5205_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-5205&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-5205&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B25-4126',
          name: 'Spirit of Spring',
          price: 89.95,
          description:
            "Capture the Spirit of Spring with this traditional bouquet. A handled bamboo basket holds bold purple iris and statice that defer to lemon yellow Asiatic lilies, soft yellow carnations and bright yellow daisy poms. It's the perfect petite basket to celebrate any occasion.",
          dimensions: '9"w x 9"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B25-4126_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B25-4126_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B25-4126_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B25-4126&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B25-4126&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'C13-5036',
          name: 'The Pink Dream Bouquet',
          price: 89.95,
          description:
            "Classically elegant in a way that will never go out of style, this fresh flower arrangement is truly a dream. Pink roses and pink mini carnations are soft and sophisticated amongst a bed of white Asiatic Lilies, Peruvian Lilies, chrysanthemums, and statice, perfectly accented with lush greens while situated in a classic clear glass vase. A gorgeous birthday, thank you, or Mother's Day gift!",
          dimensions: '12"w x 13"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C13-5036_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C13-5036_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C13-5036_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C13-5036&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C13-5036&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'C15C-4972',
          name: 'Pink Pursuits Bouquet',
          price: 89.95,
          description:
            'The Pink Pursuits Bouquet is perfectly sweet and truly charming, casting its spell with each blushing bloom. Hot pink roses, carnations and matsumoto asters are brought together with pink carnations, waxflower and lush greens to create a fun and spirited flower arrangement. Presented in a clear glass cylinder vase lined with a ti leaf material to give it a sophisticated styling, this fresh flower bouquet is set to send your sweetest wishes to friends, family and loved ones in honor of a birthday, to express your thanks or to send your congratulations wishes on the birth of their new baby girl.',
          dimensions: '10"h x 11"w',
          thumbnailImage: 'https://cdn.floristone.com/small/C15C-4972_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C15C-4972_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C15C-4972_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C15C-4972&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C15C-4972&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      get_well: [
        {
          id: 'B07',
          name: 'Best Day Bouquet',
          price: 94.95,
          description:
            "The Best Day Bouquet is ready to create a moment your recipient will always remember! An instant mood booster with it's mix of bright bold colors, this gorgeous fresh flower arrangement brings together sunflowers, hot pink roses, purple double lisianthus, orange LA Hybrid Lilies, yellow snapdragons, green button poms, and lush greens to make this day, their best day. Presented in a clear glass vase, this fresh flower arrangement is made just for you to help you send your warmest birthday, congratulations, or get well wishes to your favorite friends and family.",
          dimensions: '15"h x 12"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B07_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B07_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B07_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B2-4957',
          name: 'The Harvest Heartstrings Bouquet',
          price: 89.95,
          description:
            'The Harvest Heartstrings Bouquet brings sunlit autumn beauty straight to their door. Unforgettable mini sunflowers catch the eye at every turn surrounded by yellow Asiatic lilies, red dianthus, orange spray roses and lush greens to create a stunning fresh flower arrangement. Presented in a clear glass gathered square vase and accented throughout with red glycerized oak leaves, this flower bouquet is set to make an excellent birthday, thank you, get well or Thanksgiving gift.',
          dimensions: '12"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B2-4957_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B2-4957_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B2-4957_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B2-5123',
          name: 'The Vibrant Views Bouquet',
          price: 89.95,
          description:
            "Blooming with a vibrant light that can't be denied, this brilliant fall flower bouquet is ready to lift any mood and raise any spirit throughout the autumn months ahead. Swirling orange roses, orange spray roses, and star-shaped peach Asiatic Lilies are surrounded with the eye-catching textures of yellow solidago, bittersweet stems, aralia leaves and lush greens with brilliant yellow gourd accents tucked in a just the right spot, all beautifully arranged in an orange ceramic cylinder vase. A wonderful fall birthday, get well, thank you, or happy harvest gift!",
          dimensions: '11"w x 11"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B2-5123_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B2-5123_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B2-5123_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B2-5123&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B2-5123&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B20-4970',
          name: 'The Tranquil Bouquet',
          price: 89.95,
          description:
            'This bouquet blooms with a sweet sophistication and style to bring a calming grace to any event or occasion. Hot pink and pink roses are brought together with purple, lavender and fuchsia stock stems accented with pink Peruvian lilies and lush greens to create a simply stunning flower arrangement. Presented in a clear glass bubble bowl vase, this exquisite fresh flower bouquet will make an excellent birthday, anniversary or sympathy gift.',
          dimensions: '12"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B20-4970_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B20-4970_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B20-4970_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B20-4970&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B20-4970&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B21-4968',
          name: 'The Bright Lights Bouquet',
          price: 89.95,
          description:
            "The Bright Lights Bouquet brings color and beauty straight to your special recipient's door! Yellow Asiatic lilies, pink roses, purple stock, lavender monte casino asters, pink carnations, pink mini carnations and lush greens are brought together to create a sweetly fascinating flower arrangement. Presented in a square lavender pastel washed basket, this fresh flower bouquet is set to make an excellent birthday, thank you or get well gift.",
          dimensions: '14"w x 13"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-4968_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-4968_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-4968_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-4968&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-4968&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
      ],
      thank_you: [
        {
          id: 'B08',
          name: 'Pink Posh Bouquet',
          price: 89.95,
          description:
            "The Pink Posh Bouquet is chic and pink to help you celebrate life's most treasured moments in style! Hot pink roses are bright and beautiful arranged amongst pink Asiatic Lilies, pink stock, green button poms, bupleurum and lush greens to create that perfect gift of flowers. Presented in a clear glass vase, this blushing fresh flower arrangement is ready to send your sweetest wishes in honor of a birthday, an anniversary, or as a way to express your thanks and gratitude.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B08_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B08_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B08_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B14',
          name: 'Free Spirit Bouquet',
          price: 89.95,
          description:
            "The Free Spirit Bouquet celebrates life's most treasured moments in alluring blues and purples to create a fantastic gift of flowers. Inviting blue iris blooms add depth and texture to this fresh flower arrangement when set against lavender daisies, lavender statice, green button poms, and lush greens. Presented in a clear glass vase, this beautiful flower bouquet creates an impressive congratulations, thinking of you, or thank you gift.",
          dimensions: '17"h x 12"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B14_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B14_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B14_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B14&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B14&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B2-4957',
          name: 'The Harvest Heartstrings Bouquet',
          price: 89.95,
          description:
            'The Harvest Heartstrings Bouquet brings sunlit autumn beauty straight to their door. Unforgettable mini sunflowers catch the eye at every turn surrounded by yellow Asiatic lilies, red dianthus, orange spray roses and lush greens to create a stunning fresh flower arrangement. Presented in a clear glass gathered square vase and accented throughout with red glycerized oak leaves, this flower bouquet is set to make an excellent birthday, thank you, get well or Thanksgiving gift.',
          dimensions: '12"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B2-4957_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B2-4957_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B2-4957_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B2-4957&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B20-4970',
          name: 'The Tranquil Bouquet',
          price: 89.95,
          description:
            'This bouquet blooms with a sweet sophistication and style to bring a calming grace to any event or occasion. Hot pink and pink roses are brought together with purple, lavender and fuchsia stock stems accented with pink Peruvian lilies and lush greens to create a simply stunning flower arrangement. Presented in a clear glass bubble bowl vase, this exquisite fresh flower bouquet will make an excellent birthday, anniversary or sympathy gift.',
          dimensions: '12"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B20-4970_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B20-4970_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B20-4970_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B20-4970&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B20-4970&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B21-4968',
          name: 'The Bright Lights Bouquet',
          price: 89.95,
          description:
            "The Bright Lights Bouquet brings color and beauty straight to your special recipient's door! Yellow Asiatic lilies, pink roses, purple stock, lavender monte casino asters, pink carnations, pink mini carnations and lush greens are brought together to create a sweetly fascinating flower arrangement. Presented in a square lavender pastel washed basket, this fresh flower bouquet is set to make an excellent birthday, thank you or get well gift.",
          dimensions: '14"w x 13"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-4968_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-4968_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-4968_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-4968&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-4968&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
      ],
      new_baby: [
        {
          id: 'B22-5150',
          name: 'The Sweet Beginnings Bouquet',
          price: 89.95,
          description:
            'Bringing a blush to their cheeks with each soft, sweet bloom, this stunning spring flower bouquet is ready to surprise and delight your recipient. Clouds of white hydrangea blooms are the base of this arrangement, making the colors of the hot pink roses, pink gerbera daisies, and pink Peruvian Lilies pop against their clean, textured background. Accented with seeded eucalyptus and presented in a hot pink cylinder ceramic vase, this gorgeous flower bouquet is the perfect way to celebrate a birthday, the birth of a new baby girl, or a special anniversary.',
          dimensions: '12"w x 12"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B22-5150_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B22-5150_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B22-5150_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B22-5150&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B22-5150&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'D6-5210',
          name: 'The Little Boy Blue Bouquet',
          price: 89.95,
          description:
            'A brand new baby boy is ready to explore all that life has to offer and it is time to celebrate his adventure with mom and dad, sending a fresh flower arrangement to extend your congratulations wishes to the whole family. Yellow roses, Asiatic Lilies, daisies, carnations, and solidago are accented with bright pops of blue iris, lush greens, and a blue satin ribbon in an oval woodchip basket to create a warm and sunny display. That perfect way to share in this special moment with your favorite friends and family!',
          dimensions: '10"w x 10"h',
          thumbnailImage: 'https://cdn.floristone.com/small/D6-5210_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/D6-5210_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/D6-5210_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=D6-5210&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=D6-5210&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B21-5205',
          name: 'The Spring Sunshine Bouquet',
          price: 89.95,
          description:
            "Ready to wake your recipient up to the arrival of the spring season with a bright array of sun crushed blooms, this vibrant flower bouquet exudes fun and beauty to their day. A bold rush of yellow, this flower arrangement brings together roses, daisies, gerbera daisies, and solidago accented with red and yellow tulips, lush greens, and tropical leaves. Arranged beautifully in a clear glass cubed vase to give it a modern trend forward look they will adore, this spring flower bouquet is ready to celebrate a birthday, Mother's Day, or Easter in blooming style.",
          dimensions: '9"w x 8"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B21-5205_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B21-5205_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B21-5205_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B21-5205&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B21-5205&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'C11-5171',
          name: 'The Soft Persuasion Bouquet',
          price: 89.95,
          description:
            'Blossoming with a blushing grace and casual appeal your recipient will adore, this fresh flower arrangement will persuade them to see the beauty of all that surrounds them. Pink Asiatic Lilies are the star of this bouquet surrounded by hot pink carnations, hot pink roses, yellow solidago, green button poms, and lush greens, arranged to perfection in an oval woodchip basket to give it a chic country garden styling. A lovely way to say thank you, get well, or congratulations!',
          dimensions: '12"w x 9"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C11-5171_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C11-5171_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C11-5171_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C11-5171&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C11-5171&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'C5-5158',
          name: 'The Your Day Bouquet',
          price: 89.95,
          description:
            'Make today their special day, lit with sun-kissed blooms and happy surprises. White Asiatic Lilies stretch their clean star-shaped petals across a bed of yellow Peruvian Lilies, chrysanthemums, button poms, and solidago accented with lush greens presented in a clear glass bubble bowl vase to create a flower bouquet blooming with warm wishes at every turn. A memorable thank you, birthday, or get well gift!',
          dimensions: '10"w x 9"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C5-5158_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C5-5158_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C5-5158_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C5-5158&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C5-5158&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
      ],
      sympathy: [
        {
          id: 'F1-228',
          name: 'Serene Lily Basket',
          price: 114.95,
          description:
            "Peaceful white lillies are set against vibrant greens to create a truly serene basket. Grace and dignity flow from this arrangement of white lillies, carnations, minature carnations and lush greens. An elegant choice for a funeral service or the the family's home.",
          dimensions: '25" h x 26" w',
          thumbnailImage: 'https://cdn.floristone.com/small/F1-228_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/F1-228_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-228&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-228&source_id=aff&affiliateid=2026097209',
          category: 'Funeral - Baskets',
        },
        {
          id: 'F1-2111',
          name: 'Life Celebration Basket',
          price: 104.95,
          description:
            'Celebrate a life well lived and honor their passing with this serene basket arrangement of purple hydrangea, lavender and white roses and baby’s breath.',
          dimensions: '12" h x 16 " w',
          thumbnailImage: 'https://cdn.floristone.com/small/F1-2111_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/F1-2111_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-2111&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-2111&source_id=aff&affiliateid=2026097209',
          category: 'Funeral - Baskets',
        },
        {
          id: 'S5345s',
          name: 'Calming Comfort Bouquet',
          price: 104.95,
          description:
            'Accented by a deep blue vase, our Calming Comfort Bouquet is crafted with iris, lilies, stock and delphinium. This unique mix of blue and white flowers makes a well-suited tribute to send to those memorializing the loss of a male or someone who had a soothing presence. While this arrangement is perfectly sweet in size, it is best suited for a small table or in a home.',
          dimensions: '17"h x 15"w',
          thumbnailImage: 'https://cdn.floristone.com/small/S5345s_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/S5345s_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/S5345s_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=S5345s&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=S5345s&source_id=aff&affiliateid=2026097209',
          category: 'Funeral - Table Arrangements',
        },
        {
          id: 'S5335s',
          name: 'Sincerely Heartfelt Basket',
          price: 104.95,
          description:
            'Fresh blue and white flowers are designed to share your heartfelt thoughts for the loss of a loved one. We beautifully craft roses, lisianthus and delphinium to create the loving sentiment that is sent with our Sincerely Heartfelt Basket.',
          dimensions: '12"h x 16"w',
          thumbnailImage: 'https://cdn.floristone.com/small/S5335s_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/S5335s_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/S5335s_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=S5335s&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=S5335s&source_id=aff&affiliateid=2026097209',
          category: 'Funeral - Table Arrangements',
        },
        {
          id: 'C27-4527',
          name: 'The Loving Light Dishgarden',
          price: 89.95,
          description:
            'The Loving Light Dishgarden is a ray of hope and a beautiful symbol of eternal life offered through our finest collection of plants. Adorned with a yellow fresh cut chrusanthemums, this gorgeous dishgarden will bring comfort and extend sympathy throughout the months ahead. Variety of plants and basket style will vary.',
          dimensions: '13"w x 18"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C27-4527_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C27-4527_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C27-4527_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C27-4527&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C27-4527&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
      ],
      top_overall: [
        {
          id: 'B07',
          name: 'Best Day Bouquet',
          price: 94.95,
          description:
            "The Best Day Bouquet is ready to create a moment your recipient will always remember! An instant mood booster with it's mix of bright bold colors, this gorgeous fresh flower arrangement brings together sunflowers, hot pink roses, purple double lisianthus, orange LA Hybrid Lilies, yellow snapdragons, green button poms, and lush greens to make this day, their best day. Presented in a clear glass vase, this fresh flower arrangement is made just for you to help you send your warmest birthday, congratulations, or get well wishes to your favorite friends and family.",
          dimensions: '15"h x 12"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B07_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B07_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B07_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B08',
          name: 'Pink Posh Bouquet',
          price: 89.95,
          description:
            "The Pink Posh Bouquet is chic and pink to help you celebrate life's most treasured moments in style! Hot pink roses are bright and beautiful arranged amongst pink Asiatic Lilies, pink stock, green button poms, bupleurum and lush greens to create that perfect gift of flowers. Presented in a clear glass vase, this blushing fresh flower arrangement is ready to send your sweetest wishes in honor of a birthday, an anniversary, or as a way to express your thanks and gratitude.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B08_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B08_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B08_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B08&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B10-4368',
          name: 'Celebration of the Season Centerpiece',
          price: 109.95,
          description:
            'The Celebration of the Season Centerpiece is a grand display of holiday elegance. Red roses and spray roses pop against a backdrop of assorted holiday greens and variegated holly that beautifully encircle three red taper candles. Accented with gold pinecones and gold metallic brocade ribbon this centerpiece creates a warm and enchanting glow to benefit their holiday festivities.',
          dimensions: '7"H x 14"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B10-4368_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B10-4368_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B10-4368_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B10-4368&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B10-4368&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B10-4962',
          name: 'The Christmas Peace Bouquet',
          price: 109.95,
          description:
            'The Christmas Peace Bouquet brings beauty and grace to their home or holiday table with each elegant bloom. Rich red roses are a standout arranged amongst red carnations and mini carnations, red hypericum berries and an assortment of lush holiday greens. Accented with white pinecone pics and a red, white, and green plaid designer ribbon, this fresh flower bouquet is presented in a clear glass bubble bowl vase to create a wonderful Christmas gift for any of the special people in your life.',
          dimensions: '11"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B10-4962_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B10-4962_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B10-4962_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B10-4962&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B10-4962&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B10-5139',
          name: 'The Christmas Coziness  Basket',
          price: 94.95,
          description:
            'Adding warmth and a homespun look to your Christmas décor, this fresh and fragrant floral arrangement is a wonderful way to bring color and life to any corner of the home. An assortment of Christmas greens and variegated holly are arranged to perfection in a rectangular stained woodchip basket, accented with clusters of red berries, natural pinecones, and a festive red plaid ribbon. A wonderful holiday gift for your relatives, neighbors, or friends throughout the yuletide season ahead',
          dimensions: '10"H x 15"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B10-5139_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B10-5139_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B10-5139_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B10-5139&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B10-5139&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B11',
          name: 'High Style Bouquet',
          price: 99.95,
          description:
            "The High Style Bouquet is on-trend and ready to wow your special recipient with it's mix of bold and beautiful blooms! Rich red roses, Stargazer Lilies, pink Peruvian Lilies, burgundy mini carnations, pink statice, and lush greens are arranged to perfection by our floral professionals to create a gift of flowers that is set to impress. Presented in a clear glass vase, this fresh flower bouquet is a wonderful way to express your happy anniversary, happy birthday, or thinking of you wishes.",
          dimensions: '16"h x 13"w',
          thumbnailImage: 'https://cdn.floristone.com/small/B11_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B11_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B11_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B11&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B11&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B11-5132',
          name: 'The Spirit of the Season Bouquet',
          price: 104.95,
          description:
            "A sensational splash of red to celebrate the Christmas season in style, this impressive flower bouquet is ready to get you noticed. Red roses, gerbera daisies, Peruvian Lilies, mini carnations, and hypericum berries are accented with an assortment of fresh Christmas greens to create a joyful holiday look. Presented in a ruby red glass vase, this holiday flower arrangement is a heartfelt way for you to send your warmest season's greetings.",
          dimensions: '14"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B11-5132_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B11-5132_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B11-5132_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B11-5132&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B11-5132&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'B12-5135',
          name: 'The Winter Wishes Basket',
          price: 94.95,
          description:
            "Taking traditional Christmas colors and turning up the volume to create a bright and brilliant arrangement, this fresh flower bouquet is ready to bring holiday joy to even the darkest corner of your recipient's home. Rich red roses and red carnations are accented with green hypericum berries, green button poms, clusters of shining red glass holiday balls, and an assortment of fragrant Christmas greens. Arranged to perfection in a white wash woodchip basket, this gift of flowers is ready to make a splash as a centerpiece, or when placed on the buffet table or side counter for their holiday gathering.",
          dimensions: '9"H x 12"W',
          thumbnailImage: 'https://cdn.floristone.com/small/B12-5135_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B12-5135_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B12-5135_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B12-5135&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B12-5135&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'B13-3601',
          name: 'Red Poinsettia Basket (Small)',
          price: 94.95,
          description:
            'The traditional holiday blooming plant, a Christmas Poinsettia, with its dark leaves and deep red flowers is the perfect gift for family and friends.',
          dimensions: '6" pot',
          thumbnailImage: 'https://cdn.floristone.com/small/B11-3601_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B11-3601_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B13-3601_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B13-3601&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B13-3601&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
        {
          id: 'B13-3602',
          name: 'Red Poinsettia Basket (Large)',
          price: 119.95,
          description:
            'The traditional holiday blooming plant, a Christmas Poinsettia, with its dark leaves and deep red flowers is the perfect gift for family and friends.',
          dimensions: '8" pot',
          thumbnailImage: 'https://cdn.floristone.com/small/B11-3602_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B11-3602_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B13-3602_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B13-3602&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B13-3602&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
      ],
    };

    var STOP_WORDS = {
      wedding: true,
      annual: true,
      happy: true,
      our: true,
      my: true,
      the: true,
      a: true,
      an: true,
      first: true,
      '1st': true,
      second: true,
      '2nd': true,
      third: true,
      '3rd': true,
      fourth: true,
      '4th': true,
      fifth: true,
      '5th': true,
      tenth: true,
      '10th': true,
      '25th': true,
      '50th': true,
      surprise: true,
      special: true,
      reminder: true,
      notice: true,
      alert: true,
      birthday: true,
      bday: true,
      'b-day': true,
      anniversary: true,
      office: true,
      company: true,
      work: true,
      virtual: true,
      friend: true,
      family: true,
      team: true,
      celebration: true,
      party: true,
      milestone: true,
      event: true,
      dinner: true,
      lunch: true,
      breakfast: true,
      drinks: true,
      gathering: true,
      notes: true,
      note: true,
      יום: true,
      הולדת: true,
      יומולדת: true,
      נישואין: true,
      נישואים: true,
      של: true,
      ל: true,
    };

    var NEGATIVE_KEYWORDS = [
      'standup',
      'sync',
      'meeting',
      'appointment',
      'doctor',
      'dentist',
      '1:1',
      'one-on-one',
      'retro',
      'retrospective',
      'planning',
      'sprint',
      'interview',
      'review',
      'call',
      'demo',
      'flight',
      'hotel',
      'check-in',
      'checkout',
      'service',
      'vet',
      'oil change',
      'workout',
      'gym',
      'exam',
      'all-hands',
      'touchpoint',
    ];

    var BIRTHDAY_KEYWORD_RE =
      /\b(b(irth)?day|b-day|bday|born|cumpleaños|cumple|anniversaire|geburtstag|compleanno)\b|יום\s*הולדת|יומולדת|יום-הולדת/i;
    var BIRTHDAY_EMOJI_RE = /[\u{1F382}\u{1F388}\u{1F370}\u{1F389}]/u;

    var ANNIVERSARY_KEYWORD_RE =
      /\b(anniversary|anniv|wedding|years together|wedding day|aniversario|jubiläum)\b|יום\s*נישואין|יום\s*נישואים/i;
    var ANNIVERSARY_EMOJI_RE = /[\u{1F48D}\u{1F942}\u{1F491}\u{1F492}\u{2764}]/u;

    var VALENTINES_KEYWORD_RE =
      /\b(valentine'?s?\s*day|valentines\s*day|val\s*day|valentine'?s?|d[ií]a\s+de\s+san\s+valent[ií]n|san\s+valent[ií]n|d[ií]a\s+de\s+los\s+enamorados)\b|יום\s*האהבה|ולנטיין/iu;
    var VALENTINES_EMOJI_RE = /[\u{1F496}\u{1F498}\u{1F49D}\u{1F48B}\u{1F339}]/u;

    var MOTHERS_DAY_KEYWORD_RE =
      /\b(mother'?s?\s*day|mom'?s?\s*day|mothers\s*day|d[ií]a\s+de\s+la\s+madre|d[ií]a\s+de\s+las\s+madres)\b|יום\s*האם|יום\s*המשפחה/iu;
    var MOTHERS_DAY_EMOJI_RE = /[\u{1F931}]/u;

    var FATHERS_DAY_KEYWORD_RE =
      /\b(father'?s?\s*day|dad'?s?\s*day|fathers\s*day|d[ií]a\s+del\s+padre|d[ií]a\s+de\s+los\s+padres)\b|יום\s*האב/iu;
    var FATHERS_DAY_EMOJI_RE = /[\u{1F454}]/u;

    var THANKSGIVING_KEYWORD_RE =
      /\b(thanksgiving(?: day)?|turkey day|friendsgiving|d[ií]a\s+de\s+acci[oó]n\s+de\s+gracias|acci[oó]n\s+de\s+gracias)\b|חג\s*ההודיה/iu;
    var THANKSGIVING_EMOJI_RE = /[\u{1F983}\u{1F342}\u{1F37D}]/u;

    var CHRISTMAS_KEYWORD_RE =
      /\b(christmas(?: eve| day)?|xmas|yuletide|holiday season|winter holiday|nochebuena|navidad|d[ií]a\s+de\s+navidad)\b|חג\s*המולד|כריסמס/iu;
    var CHRISTMAS_EMOJI_RE = /[\u{1F384}\u{2744}\u{1F385}\u{1F381}]/u;

    var EASTER_KEYWORD_RE =
      /\b(easter(?: sunday| monday)?|good friday|pascha|pascua|domingo\s+de\s+resurrecci[oó]n|viernes\s+santo)\b|פסחא/iu;
    var EASTER_EMOJI_RE = /[\u{1F430}\u{1F95A}\u{1F423}]/u;

    var HALLOWEEN_KEYWORD_RE =
      /\b(halloween|trick or treat|all hallows|noche\s+de\s+brujas|d[ií]a\s+de\s+muertos|todos\s+los\s+santos)\b|ליל\s*כל\s*הקדושים/iu;
    var HALLOWEEN_EMOJI_RE = /[\u{1F383}\u{1F47B}\u{1F578}]/u;

    var INDEPENDENCE_KEYWORD_RE =
      /\b(4th of july|fourth of july|independence day|memorial day|labor day|veterans day|fiesta\s+nacional|d[ií]a\s+de\s+la\s+independencia|d[ií]a\s+del\s+trabajo)\b/iu;
    var INDEPENDENCE_EMOJI_RE = /(?:\u{1F1FA}\u{1F1F8}|[\u{1F386}\u{1F387}])/u;

    var NEW_YEAR_KEYWORD_RE =
      /\b(new year'?s?(?: eve| day)?|happy new year|rosh hashanah|nochevieja|a[ñn]o\s+nuevo|v[ií]spera\s+de\s+a[ñn]o\s+nuevo)\b|שנה\s*אזרחית\s*חדשה|נובי\s*גוד|ראש\s*השנה/iu;

    var WOMENS_DAY_KEYWORD_RE =
      /\b(women'?s?\s*day|international\s+women'?s?\s*day|d[ií]a\s+(?:internacional\s+)?de\s+la\s+mujer)\b|יום\s*האישה/iu;
    var WOMENS_DAY_EMOJI_RE = /[\u{1F338}\u{1F469}\u{2728}]/u;

    var GRANDPARENTS_DAY_KEYWORD_RE =
      /\b(grandparent'?s?\s*day|grandparents\s*day|grandma'?s?\s*day|grandpa'?s?\s*day|d[ií]a\s+de\s+los\s+abuelos)\b|יום\s*הסבא|יום\s*הסבתא/iu;
    var GRANDPARENTS_DAY_EMOJI_RE = /[\u{1F474}\u{1F475}\u{1F490}]/u;

    var BOSS_DAY_KEYWORD_RE =
      /\b(boss'?s?\s*day|bosses\s*day|administrative\s+professionals?\s*day|secretar(?:y|ies)'?\s*day|d[ií]a\s+del\s+jefe|d[ií]a\s+de\s+la\s+secretaria)\b/iu;
    var BOSS_DAY_EMOJI_RE = /[\u{1F454}\u{1F4BC}]/u;

    var HANUKKAH_KEYWORD_RE =
      /\b(hanukkah|chanukah|chanuka|hanuka|passover|pesach|purim|sukkot)\b|חנוכה|פסח|פורים|סוכות/iu;
    var HANUKKAH_EMOJI_RE = /[\u{1F54E}\u{2721}\u{1F369}]/u;

    var MILESTONE_KEYWORD_RE =
      /\b(graduation|baby shower|retirement|housewarming|promotion|new baby|engaged|engagement|milestone|get well|speedy recovery|feel better|thank you|sympathy|funeral|memorial|bereavement|condolences?|celebration)\b/i;
    var MILESTONE_EMOJI_RE = /[\u{1F393}\u{1F476}\u{1F3E1}\u{1F37E}\u{2728}]/u;

    var OCCASION_CATEGORY_MAP = {
      birthday: 'birthday',
      anniversary: 'anniversary',
      valentines: 'love',
      mothers_day: 'mothers_day',
      fathers_day: 'everyday',
      thanksgiving: 'thanksgiving',
      christmas: 'christmas',
      easter: 'easter',
      halloween: 'halloween',
      independence_day: 'patriotic',
      new_year: 'new_year',
      womens_day: 'everyday',
      grandparents_day: 'everyday',
      boss_day: 'everyday',
      hanukkah: 'hanukkah',
      milestone: 'everyday',
      everyday: 'everyday',
    };

    var SYMPATHY_SUBTYPE_RE = /\b(sympathy|funeral|memorial|bereavement|condolences?)\b/i;
    var GET_WELL_SUBTYPE_RE = /\b(get well|speedy recovery|feel better)\b/i;
    var THANK_YOU_SUBTYPE_RE = /\b(thank you|thanks|appreciation)\b/i;
    var NEW_BABY_SUBTYPE_RE = /\b(new baby|baby shower)\b/i;

    function resolveOccasionCategory(celebrationType, contextText) {
      if (!celebrationType) return 'everyday';
      var normalized = String(celebrationType).toLowerCase().trim();

      if (normalized === 'milestone') {
        var text = String(contextText || '').trim();
        if (text) {
          if (SYMPATHY_SUBTYPE_RE.test(text) && !/\bmemorial day\b/i.test(text)) {
            return 'sympathy';
          }
          if (GET_WELL_SUBTYPE_RE.test(text)) {
            return 'get_well';
          }
          if (THANK_YOU_SUBTYPE_RE.test(text)) {
            return 'thank_you';
          }
          if (NEW_BABY_SUBTYPE_RE.test(text)) {
            return 'new_baby';
          }
        }
        return 'everyday';
      }

      if (OCCASION_CATEGORY_MAP[normalized]) {
        return OCCASION_CATEGORY_MAP[normalized];
      }

      if (CATALOG_BY_OCCASION[normalized] && normalized !== 'top_overall') {
        return normalized;
      }

      return 'everyday';
    }

    var EMOJI_STRIP_RE =
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{27BF}\u{1F600}-\u{1F64F}\u{1FA00}-\u{1FAFF}]/gu;
    var ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
    var NAME_CHARS =
      "A-Za-z0-9\\u00C0-\\u024F\\u1E00-\\u1EFF\\u0590-\\u05FF\\u0400-\\u04FF\\u0600-\\u06FF\\s&'\\-";

    function cleanAndValidateName(raw) {
      if (!raw) return null;
      var cleaned = raw
        .replace(ZERO_WIDTH_RE, '')
        .replace(EMOJI_STRIP_RE, ' ')
        .replace(/[’`]/g, "'")
        .replace(new RegExp('[^' + NAME_CHARS + ']', 'g'), '')
        .trim();

      cleaned = cleaned
        .replace(
          /^(?:de|from|von|das|du|בין|מ)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s+(?:a|to|bis|às|à|au|ל|עד|–|-)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s*[,:–—-]?\s*/i,
          ''
        )
        .replace(
          /^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*(?:[-–—]|to|a)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*[,:–—-]?\s*/i,
          ''
        )
        .replace(/^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)\s*[,:–—-]?\s*/i, '')
        .replace(/^\d{1,2}:\d{2}\s*[,:–—-]?\s*/i, '')
        .trim();

      cleaned = cleaned
        .replace(/^(and|with|for|celebrating|celebrate|honoring|honor|של|ל)\s+/i, '')
        .replace(/\s+(and|with|for|של|ל)$/i, '')
        .replace(/^[~*#_!@$%^+=|:;,.?\-\s]+/, '')
        .replace(/[~*#_!@$%^+=|:;,.?\-\s]+$/, '')
        .trim();

      if (!cleaned || cleaned.length < 2) return null;

      var lower = cleaned.toLowerCase();
      if (STOP_WORDS[lower]) return null;

      var tokens = lower.split(/\s+/);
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
        .replace(ZERO_WIDTH_RE, '')
        .replace(EMOJI_STRIP_RE, ' ')
        .replace(/[’`]/g, "'")
        .trim();

      cleanLine = cleanLine
        .replace(/^[~*#_!@$%^+=|:;,.?\-\s]+/, '')
        .replace(/^\[[^\]]*\]\s*/, '')
        .replace(
          /^(?:de|from|von|das|du|בין|מ)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s+(?:a|to|bis|às|à|au|ל|עד|–|-)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s*[,:–—-]?\s*/i,
          ''
        )
        .replace(
          /^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*(?:[-–—]|to|a)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*[,:–—-]?\s*/i,
          ''
        )
        .replace(/^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)\s*[,:–—-]?\s*/i, '')
        .replace(/^\d{1,2}:\d{2}\s*[,:–—-]?\s*/i, '')
        .replace(/^(?:special|reminder|notice|alert|event|note|notes|calendar)\s*[:–—-]\s*/i, '')
        .replace(/^[~*#_!@$%^+=|:;,.?\-\s]+/, '')
        .trim();

      var hebrewMatch = cleanLine.match(
        /(?:יום\s*הולדת|יומולדת|יום-הולדת|יום\s*נישואין|יום\s*נישואים)\s+(?:ל|של)?\s*([^([,;]+)/i
      );
      if (hebrewMatch && hebrewMatch[1]) {
        var candHeb = hebrewMatch[1].split(/\s*[(,;]/)[0];
        var vHeb = cleanAndValidateName(candHeb);
        if (vHeb) return vHeb;
      }

      var intlMatch = cleanLine.match(
        /(?:cumplea[nñ]os|anivers[aá]rio|anniversaire|compleanno|geburtstag|f[eê]te)\s+(?:de|del|da|do|di|von|d['’])\s*([^\n]+)/i
      );
      if (intlMatch && intlMatch[1]) {
        var candIntl = intlMatch[1].split(
          /\s+(?:organized|hosted|planned|at|in|on|en|à|a)\s+|\s*[(,;]/i
        )[0];
        var vIntl = cleanAndValidateName(candIntl);
        if (vIntl) return vIntl;
      }

      var possessiveMatch = cleanLine.match(
        /^(.*?)(?:'s)\s+(?:(?:\d+(?:st|nd|rd|th)?\s+)?(?:birthday|bday|b-day|anniversary|wedding|celebration|party|baby shower|baby|shower|graduation|retirement|promotion|housewarming|milestone))/i
      );
      if (possessiveMatch && possessiveMatch[1]) {
        var v1 = cleanAndValidateName(possessiveMatch[1]);
        if (v1) return v1;
      }

      var happyMatch = cleanLine.match(
        /^happy\s+(?:(?:\d+(?:st|nd|rd|th)?\s+)?(?:birthday|bday|anniversary))\s*[,:–—-]?\s*([^!?.~*]+)/i
      );
      if (happyMatch && happyMatch[1]) {
        var vHappy = cleanAndValidateName(happyMatch[1]);
        if (vHappy) return vHappy;
      }

      var markerMatch = cleanLine.match(
        /(?:birthday|bday|b-day|anniversary|wedding|party|celebration|baby shower|baby|shower|graduation|retirement|promotion|housewarming|milestone)\s+(?:for|of|with|celebrating)\s+([^\n]+)/i
      );
      if (markerMatch && markerMatch[1]) {
        var cand2 = markerMatch[1].split(
          /\s+(?:organized|hosted|planned|at|in|on|from)\s+|\s*[(,;]/i
        )[0];
        var v2 = cleanAndValidateName(cand2);
        if (v2) return v2;
      }

      var suffixDelimMatch = cleanLine.match(
        /(?:birthday|bday|b-day|anniversary|celebration|baby shower|baby|shower|graduation|retirement|milestone|יום\s*הולדת|יומולדת)\s*[:–—-]\s*([^\n]+)/i
      );
      if (suffixDelimMatch && suffixDelimMatch[1]) {
        var cand3a = suffixDelimMatch[1].split(
          /\s+(?:organized|hosted|planned|at|in|on|from)\s+|\s*[(,;]/i
        )[0];
        var v3a = cleanAndValidateName(cand3a);
        if (v3a) return v3a;
      }

      var prefixDelimMatch = cleanLine.match(
        /^([^\n:]+?)\s*[:–—-]\s*(?:(?:\d+(?:st|nd|rd|th)?\s+)?(?:birthday|bday|b-day|anniversary|celebration|baby shower|baby|shower|graduation|retirement|milestone|יום\s*הולדת|יומולדת))/i
      );
      if (prefixDelimMatch && prefixDelimMatch[1]) {
        var v3b = cleanAndValidateName(prefixDelimMatch[1]);
        if (v3b) return v3b;
      }

      var leadingMatch = cleanLine.match(
        /^([^\n]+?)\s+(?:birthday|bday|anniversary|celebration|graduation)/i
      );
      if (leadingMatch && leadingMatch[1]) {
        var v4 = cleanAndValidateName(leadingMatch[1]);
        if (v4) return v4;
      }

      var nameKeyValueMatch = cleanLine.match(
        /^(?:name|recipient|guest of honor|honoree|for)\s*[:–—-]\s*([A-Za-z0-9\s&'-]+)/i
      );
      if (nameKeyValueMatch && nameKeyValueMatch[1]) {
        var vKv = cleanAndValidateName(nameKeyValueMatch[1]);
        if (vKv) return vKv;
      }

      if (
        !/(?:birthday|bday|b-day|anniversary|celebration|party|milestone|event|dinner|lunch|location|reserved|table|budget|cake|drinks|wear|quad|cumplea[nñ]os|anniversaire|anivers[aá]rio|compleanno|geburtstag)/i.test(
          cleanLine
        )
      ) {
        if (/^[A-Za-z\u00C0-\u024F\u1E00-\u1EFF\u0590-\u05FF\s&'-]+$/.test(cleanLine)) {
          var vDirect = cleanAndValidateName(cleanLine);
          if (vDirect) return vDirect;
        }
      }

      return null;
    }

    function extractRecipientName(text) {
      if (!text) return null;
      var clean = text.replace(ZERO_WIDTH_RE, '');
      var lines = clean.split(/\r?\n+/);
      for (var i = 0; i < lines.length; i++) {
        var name = extractRecipientNameFromLine(lines[i]);
        if (name) return name;
      }
      return null;
    }

    function classifyEvent(title, notes) {
      var safeTitle = (title || '').replace(ZERO_WIDTH_RE, '').trim();
      var cleanedNotes = cleanExistingNotes(notes || '');
      var safeNotes = cleanedNotes.replace(ZERO_WIDTH_RE, '').trim();
      var combined = (safeTitle + ' ' + safeNotes).trim();

      if (!combined) {
        return {
          isCelebration: false,
          celebrationType: null,
          recipientName: null,
          confidenceScore: 0,
        };
      }

      var celebrationType = null;
      var matchedKeyword = '';
      var baseConfidence = 0.9;
      var occasionCategory = 'everyday';

      if (
        BIRTHDAY_KEYWORD_RE.test(safeTitle) ||
        BIRTHDAY_EMOJI_RE.test(safeTitle) ||
        BIRTHDAY_KEYWORD_RE.test(combined) ||
        BIRTHDAY_EMOJI_RE.test(combined)
      ) {
        celebrationType = 'birthday';
        var kwB = combined.match(BIRTHDAY_KEYWORD_RE);
        var emB = combined.match(BIRTHDAY_EMOJI_RE);
        matchedKeyword = kwB ? kwB[0] : emB ? emB[0] : 'birthday';
      } else if (
        ANNIVERSARY_KEYWORD_RE.test(safeTitle) ||
        ANNIVERSARY_EMOJI_RE.test(safeTitle) ||
        ANNIVERSARY_KEYWORD_RE.test(combined) ||
        ANNIVERSARY_EMOJI_RE.test(combined)
      ) {
        celebrationType = 'anniversary';
        var kwA = combined.match(ANNIVERSARY_KEYWORD_RE);
        var emA = combined.match(ANNIVERSARY_EMOJI_RE);
        matchedKeyword = kwA ? kwA[0] : emA ? emA[0] : 'anniversary';
      } else if (VALENTINES_KEYWORD_RE.test(combined) || VALENTINES_EMOJI_RE.test(combined)) {
        celebrationType = 'valentines';
        matchedKeyword = "Valentine's Day";
      } else if (MOTHERS_DAY_KEYWORD_RE.test(combined) || MOTHERS_DAY_EMOJI_RE.test(combined)) {
        celebrationType = 'mothers_day';
        matchedKeyword = "Mother's Day";
      } else if (FATHERS_DAY_KEYWORD_RE.test(combined) || FATHERS_DAY_EMOJI_RE.test(combined)) {
        celebrationType = 'fathers_day';
        matchedKeyword = "Father's Day";
      } else if (CHRISTMAS_KEYWORD_RE.test(combined) || CHRISTMAS_EMOJI_RE.test(combined)) {
        celebrationType = 'christmas';
        matchedKeyword = 'Christmas';
      } else if (THANKSGIVING_KEYWORD_RE.test(combined) || THANKSGIVING_EMOJI_RE.test(combined)) {
        celebrationType = 'thanksgiving';
        matchedKeyword = 'Thanksgiving';
      } else if (EASTER_KEYWORD_RE.test(combined) || EASTER_EMOJI_RE.test(combined)) {
        celebrationType = 'easter';
        matchedKeyword = 'Easter';
      } else if (HALLOWEEN_KEYWORD_RE.test(combined) || HALLOWEEN_EMOJI_RE.test(combined)) {
        celebrationType = 'halloween';
        matchedKeyword = 'Halloween';
      } else if (INDEPENDENCE_KEYWORD_RE.test(combined) || INDEPENDENCE_EMOJI_RE.test(combined)) {
        celebrationType = 'independence_day';
        matchedKeyword = 'Independence Day';
      } else if (NEW_YEAR_KEYWORD_RE.test(combined)) {
        celebrationType = 'new_year';
        matchedKeyword = "New Year's";
      } else if (WOMENS_DAY_KEYWORD_RE.test(combined) || WOMENS_DAY_EMOJI_RE.test(combined)) {
        celebrationType = 'womens_day';
        matchedKeyword = "Women's Day";
      } else if (
        GRANDPARENTS_DAY_KEYWORD_RE.test(combined) ||
        GRANDPARENTS_DAY_EMOJI_RE.test(combined)
      ) {
        celebrationType = 'grandparents_day';
        matchedKeyword = 'Grandparents Day';
      } else if (BOSS_DAY_KEYWORD_RE.test(combined) || BOSS_DAY_EMOJI_RE.test(combined)) {
        celebrationType = 'boss_day';
        matchedKeyword = "Boss's Day";
      } else if (HANUKKAH_KEYWORD_RE.test(combined) || HANUKKAH_EMOJI_RE.test(combined)) {
        celebrationType = 'hanukkah';
        matchedKeyword = 'Hanukkah';
      } else if (MILESTONE_KEYWORD_RE.test(combined) || MILESTONE_EMOJI_RE.test(combined)) {
        celebrationType = 'milestone';
        var kwM = combined.match(MILESTONE_KEYWORD_RE);
        var emM = combined.match(MILESTONE_EMOJI_RE);
        matchedKeyword = kwM ? kwM[0] : emM ? emM[0] : 'milestone';
        baseConfidence = 0.85;
      }

      if (!celebrationType) {
        return {
          isCelebration: false,
          celebrationType: null,
          recipientName: null,
          confidenceScore: 0,
        };
      }

      occasionCategory = resolveOccasionCategory(celebrationType, matchedKeyword + ' ' + combined);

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
        occasionCategory: occasionCategory,
      };
    }

    function normalizeHttpsUrl(url) {
      if (!url) return '';
      return String(url)
        .trim()
        .replace(/^http:\/\//i, 'https://');
    }

    function normalizeCatalogItem(item) {
      if (!item || typeof item !== 'object') return item;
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
      var occ = (occasion || 'everyday').toLowerCase().trim();
      var lim = typeof limit === 'number' && limit > 0 ? limit : 5;
      var resolved = CATALOG_BY_OCCASION[occ] ? occ : OCCASION_CATEGORY_MAP[occ] || 'everyday';
      var list = CATALOG_BY_OCCASION[resolved] || CATALOG_BY_OCCASION['everyday'] || [];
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
      if (!url) return '';
      var trimmed = String(url).trim();
      var normalized = trimmed.replace(/^http:\/\//i, 'https://');
      return /^https:\/\//i.test(normalized) ? normalized : '';
    }

    function sanitizeTrackingToken(value, fallback) {
      var fb = fallback || 'direct';
      var raw = String(value || fb)
        .trim()
        .toLowerCase();
      var clean = raw
        .replace(/[^a-z0-9_-]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '');
      return clean || fb;
    }

    function resolvePartnerAffiliateId(partner, overrides, explicitAffiliateId) {
      if (!partner) return '';
      var envVal;
      if (typeof process !== 'undefined' && process.env && partner.affiliateIdEnvKey) {
        envVal = process.env[partner.affiliateIdEnvKey];
      }
      var candidates = [
        explicitAffiliateId,
        overrides && partner.affiliateIdEnvKey ? overrides[partner.affiliateIdEnvKey] : undefined,
        overrides ? overrides[partner.id] : undefined,
        partner.affiliateIdEnvKey
          ? runtimePartnerCredentials[partner.affiliateIdEnvKey]
          : undefined,
        runtimePartnerCredentials[partner.id],
        envVal,
        partner.defaultAffiliateId,
      ];
      for (var i = 0; i < candidates.length; i++) {
        if (typeof candidates[i] === 'string') {
          var trimmed = candidates[i].trim();
          if (trimmed && trimmed.toLowerCase() !== 'autogifter-20') {
            return trimmed;
          }
        }
      }
      return '';
    }

    function isPartnerEnabled(partner, overrides, explicitAffiliateId) {
      if (!partner || !partner.active || !partner.verified) return false;
      if (
        !partner.affiliateUrlTemplate ||
        !/^https:\/\//i.test(String(partner.affiliateUrlTemplate).trim())
      ) {
        return false;
      }
      return Boolean(resolvePartnerAffiliateId(partner, overrides, explicitAffiliateId));
    }

    function detectUserRegion(localeOrRegion) {
      var raw = String(localeOrRegion || '').trim();
      if (!raw) {
        if (typeof navigator !== 'undefined' && navigator.language) {
          raw = navigator.language;
        } else {
          try {
            raw = Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
          } catch (_e) {
            raw = 'en-US';
          }
        }
      }
      var upper = raw.toUpperCase().replace(/_/g, '-');
      if (upper === 'GLOBAL' || upper === 'INTL' || upper === 'INTERNATIONAL') {
        return 'GLOBAL';
      }
      if (/^[A-Z]{2}$/.test(upper)) {
        return upper;
      }
      var parts = upper.split('-');
      for (var i = parts.length - 1; i >= 1; i--) {
        if (/^[A-Z]{2}$/.test(parts[i])) {
          return parts[i];
        }
      }
      var lang = parts[0];
      if (lang === 'HE' || lang === 'IW') return 'IL';
      if (lang === 'FR') return 'FR';
      if (lang === 'DE') return 'DE';
      if (lang === 'JA') return 'JP';
      if (lang === 'ES') return 'ES';
      return 'US';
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
      var region =
        options.region || options.locale
          ? detectUserRegion(options.region || options.locale)
          : undefined;
      var isNA = region ? isNorthAmericaRegion(region) : true;

      var filtered = PARTNER_REGISTRY.filter(function (partner) {
        if (!options.includeInactive && !isPartnerEnabled(partner, options.credentials)) {
          return false;
        }
        if (options.category && partner.category !== options.category) {
          return false;
        }
        if (typeof options.maxPrice === 'number' && options.maxPrice > 0) {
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
        if (region && partner.category === 'digital_gift_card') {
          var supportsRegion =
            partner.isGlobal ||
            partner.supportedRegions.indexOf('GLOBAL') !== -1 ||
            partner.supportedRegions.indexOf(region) !== -1;
          if (!supportsRegion) return false;
        }
        return true;
      });

      return filtered.sort(function (a, b) {
        if (!isNA) {
          var aGlobalCard = a.category === 'digital_gift_card' && a.isGlobal ? 0 : 1;
          var bGlobalCard = b.category === 'digital_gift_card' && b.isGlobal ? 0 : 1;
          if (aGlobalCard !== bGlobalCard) return aGlobalCard - bGlobalCard;
        }
        if (a.category !== b.category) {
          return a.category === 'digital_gift_card' ? -1 : 1;
        }
        return 0;
      });
    }

    function getPartnersForSurface(options) {
      options = options || {};
      var region = detectUserRegion(options.region || options.locale);
      var isNA = isNorthAmericaRegion(region);
      var digitalGiftCards = getActivePartners({
        category: 'digital_gift_card',
        region: region,
        maxPrice: options.maxPrice,
        credentials: options.credentials,
      });
      var floralPartners = getActivePartners({
        category: 'flowers',
        credentials: options.credentials,
      });
      return {
        region: region,
        isNorthAmerica: isNA,
        prioritizeDigitalGiftCards: !isNA,
        digitalGiftCards: digitalGiftCards,
        floralPartners: floralPartners,
        floralAvailableInRegion: isNA,
        floralNotice: isNA
          ? 'Hand-delivered across the US & Canada • Starting at $89.95'
          : 'US & Canada delivery only • Global digital gift cards recommended for your region',
      };
    }

    var MAX_SUB_ID_LENGTH = 64;

    function sanitizeSubId(value) {
      if (!value) return '';
      return String(value)
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, MAX_SUB_ID_LENGTH);
    }

    function buildAffiliateSubId(surface, occasion, slot) {
      var cleanSurface = sanitizeSubId(String(surface || 'direct').toLowerCase()) || 'direct';
      var cleanOccasion = sanitizeSubId(String(occasion || 'general').toLowerCase()) || 'general';
      var rawSlot = '';
      if (typeof slot === 'number' && isFinite(slot)) {
        rawSlot = 'slot' + Math.max(1, Math.floor(slot));
      } else if (slot !== undefined && slot !== null && String(slot).trim() !== '') {
        rawSlot = String(slot).toLowerCase();
      }
      var cleanSlot = rawSlot ? sanitizeSubId(rawSlot) : '';
      var parts = cleanSlot
        ? [cleanSurface, cleanOccasion, cleanSlot]
        : [cleanSurface, cleanOccasion];
      return parts.join('__').slice(0, MAX_SUB_ID_LENGTH);
    }

    function getFloristOneCartUrl(code, options) {
      if (!code || !String(code).trim()) return '';
      var cleanCode = String(code).trim();
      var opts = options || {};
      var floristPartner = getPartnerById('floristone');
      var aff =
        (opts.affiliateId && String(opts.affiliateId).trim()) ||
        (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
        FLORIST_ONE_AFFILIATE_ID;

      var sub = '';
      if (opts.subId && String(opts.subId).trim()) {
        sub = sanitizeSubId(opts.subId);
      } else if (opts.surface || opts.occasion || opts.slot !== undefined) {
        sub = buildAffiliateSubId(opts.surface, opts.occasion, opts.slot);
      }

      var url =
        'https://www.floristone.com/cart.cfm?dcode=' +
        encodeURIComponent(cleanCode) +
        '&source_id=aff&affiliateid=' +
        encodeURIComponent(aff);
      if (sub) {
        url += '&sub_id=' + encodeURIComponent(sub);
      }
      return url;
    }

    function buildFloristCartUrl(codeOrUrl, options) {
      options = options || {};
      if (!codeOrUrl) return '';
      var baseUrl = String(codeOrUrl).trim();
      if (/^https?:\/\//i.test(baseUrl)) {
        var floristPartner = getPartnerById('floristone');
        var aff =
          (options.affiliateId && String(options.affiliateId).trim()) ||
          (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
          FLORIST_ONE_AFFILIATE_ID;

        var sub = '';
        if (options.subId && String(options.subId).trim()) {
          sub = sanitizeSubId(options.subId);
        } else if (options.surface || options.occasion || options.slot !== undefined) {
          sub = buildAffiliateSubId(options.surface, options.occasion, options.slot);
        }

        baseUrl = enforceHttps(baseUrl);
        if (!/source_id=aff/i.test(baseUrl)) {
          baseUrl += (baseUrl.indexOf('?') !== -1 ? '&' : '?') + 'source_id=aff';
        }
        if (!/affiliateid=/i.test(baseUrl)) {
          baseUrl += '&affiliateid=' + encodeURIComponent(aff);
        }
        if (sub && !/sub_id=/i.test(baseUrl)) {
          baseUrl += '&sub_id=' + encodeURIComponent(sub);
        }
        return baseUrl;
      }

      return getFloristOneCartUrl(baseUrl, options);
    }

    function getFloristOneBrowseUrl(optionsOrSurface, occasion, affiliateId) {
      var opts = {};
      if (typeof optionsOrSurface === 'string') {
        opts = {
          surface: optionsOrSurface,
          occasion: occasion,
          slot: 'browse',
          affiliateId: affiliateId,
        };
      } else if (optionsOrSurface && typeof optionsOrSurface === 'object') {
        opts = optionsOrSurface;
      }

      var floristPartner = getPartnerById('floristone');
      var aff =
        (opts.affiliateId && String(opts.affiliateId).trim()) ||
        (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
        FLORIST_ONE_AFFILIATE_ID;

      var sub = '';
      if (opts.subId && String(opts.subId).trim()) {
        sub = sanitizeSubId(opts.subId);
      } else if (opts.surface || opts.occasion || opts.slot !== undefined) {
        sub = buildAffiliateSubId(
          opts.surface,
          opts.occasion,
          opts.slot !== undefined ? opts.slot : 'browse'
        );
      }

      var url =
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=' + encodeURIComponent(aff);
      if (sub) {
        url += '&sub_id=' + encodeURIComponent(sub);
      }
      return url;
    }

    function findFloristItemById(id) {
      var lower = String(id || '')
        .toLowerCase()
        .trim();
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
      if (!partnerIdOrCode) return '';
      var surface = sanitizeTrackingToken(options.surface, 'direct');
      var occasion = options.occasion ? sanitizeTrackingToken(options.occasion, '') : '';
      var subId = options.subId
        ? sanitizeTrackingToken(options.subId, 'direct')
        : 'yearly_' + surface + (occasion ? '_' + occasion : '');

      var partner = getPartnerById(partnerIdOrCode);
      if (partner) {
        if (!isPartnerEnabled(partner, options.credentials, options.affiliateId)) {
          return '';
        }
        if (partner.category === 'flowers') {
          return getFloristOneBrowseUrl({
            surface: surface,
            occasion: occasion,
            subId: subId,
            affiliateId: options.affiliateId,
          });
        }
        var amt = options.amount || partner.defaultAmount || DEFAULT_GIFT_CARD_AMOUNT;
        var aff = resolvePartnerAffiliateId(partner, options.credentials, options.affiliateId);
        if (!aff) return '';

        var rendered = partner.affiliateUrlTemplate
          .replace(/\{amount\}/g, encodeURIComponent(String(amt)))
          .replace(/\{subId\}/g, encodeURIComponent(subId))
          .replace(/\{affiliateId\}/g, encodeURIComponent(aff))
          .replace(/\{surface\}/g, encodeURIComponent(surface));

        return enforceHttps(normalizeHttpsUrl(rendered));
      }

      var code = String(partnerIdOrCode).trim();
      var isFloristCode = /^[BC]\d+/i.test(code);
      var isKnownItem = !!findFloristItemById(code);
      if (isFloristCode || isKnownItem) {
        return buildFloristCartUrl(code, {
          surface: surface,
          occasion: occasion,
          subId: subId,
          affiliateId: options.affiliateId,
        });
      }

      return '';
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
        active: p.active,
      };
    }

    function getCatalog(occasion, region) {
      var activeGiftCards = getActivePartners({
        category: 'digital_gift_card',
        region: region,
      }).map(partnerToGiftBrand);
      if (!occasion) {
        return activeGiftCards;
      }
      var bestsellers = getBestsellers(occasion, 5);
      var floristBrands = bestsellers.map(function (item) {
        var safeCart = enforceHttps(normalizeHttpsUrl(item.cartUrl));
        return {
          id: item.id,
          name: item.name,
          category: item.category || 'Flowers',
          tagline: item.description.slice(0, 50) + '...',
          logoEmoji: '💐',
          primaryColor: '#E11D48',
          supportedAmounts: [item.price],
          defaultAmount: item.price,
          affiliateUrlTemplate: safeCart,
          network: 'floristone',
          supportedRegions: ['US', 'CA'],
          isGlobal: false,
          regionLabel: 'US & Canada Delivery',
          minPrice: item.price,
          verified: true,
          active: true,
          cartUrl: safeCart,
          thumbnailImage: item.thumbnailImage,
          detailImage: item.detailImage,
          description: item.description,
          price: item.price,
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
          category: found.category || 'Flowers',
          tagline: found.description.slice(0, 50) + '...',
          logoEmoji: '💐',
          primaryColor: '#E11D48',
          supportedAmounts: [found.price],
          defaultAmount: found.price,
          affiliateUrlTemplate: safeCart,
          network: 'floristone',
          supportedRegions: ['US', 'CA'],
          isGlobal: false,
          regionLabel: 'US & Canada Delivery',
          minPrice: found.price,
          verified: true,
          active: true,
          cartUrl: safeCart,
          thumbnailImage: found.thumbnailImage,
          detailImage: found.detailImage,
          description: found.description,
          price: found.price,
        };
      }
      return undefined;
    }

    function buildGiftUrl(brandIdOrCode, amount, subId, recipientName, affiliateId, surface) {
      if (!brandIdOrCode) return '';
      var partner = getPartnerById(brandIdOrCode);
      if (partner) {
        return normalizeHttpsUrl(
          buildPartnerUrl(brandIdOrCode, {
            amount: amount,
            subId: subId,
            recipientName: recipientName,
            affiliateId: affiliateId,
            surface: surface || 'direct',
          })
        );
      }

      var code = String(brandIdOrCode).trim();
      var isFloristCode = /^[BC]\d+/i.test(code);
      var isKnownItem = !!findFloristItemById(code);

      if (isFloristCode || isKnownItem) {
        return normalizeHttpsUrl(
          getFloristOneCartUrl(code, {
            affiliateId: affiliateId,
            subId: subId,
            surface: surface,
          })
        );
      }

      return '';
    }

    function cleanExistingNotes(existingNotes) {
      if (!existingNotes) return '';
      var notes = String(existingNotes);

      // 1. Check if structured HTML comment delimiters are present
      var tagBlockRegex = /<!--\s*autogifter:start\s*-->[\s\S]*?<!--\s*autogifter:end\s*-->/gi;
      if (tagBlockRegex.test(notes)) {
        notes = notes.replace(tagBlockRegex, '');
        return notes.replace(/\n{3,}/g, '\n\n').trim();
      }

      // 2. Fallback legacy stripping for un-tagged previous versions
      var patterns = [
        '<!-- autogifter:start -->',
        '💬 Suggested Greeting:',
        '🎁 Instant Digital Gift Cards',
        '🌍 Global Digital Gift Cards',
        '🌸 FloristOne Flower Delivery',
        'Top 5 hand-delivered flower bouquets',
        'http://www.floristone.com',
        'https://www.floristone.com',
        'floristone.com/index.cfm',
        'floristone.com/cart.cfm',
        'floristone.com/detail.cfm',
        'Or Gift Card Brands:',
        '🔔 Reminder',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '____________________',
        '--------------------',
      ];

      for (var i = 0; i < patterns.length; i++) {
        var idx = notes.toLowerCase().indexOf(patterns[i].toLowerCase());
        if (idx !== -1) {
          notes = notes.slice(0, idx);
        }
      }

      return notes.replace(/[-_━─\s]+$/, '').trim();
    }

    function formatFloristOneOrderLabel(item, options) {
      options = options || {};
      var name = item && typeof item.name === 'string' ? item.name.trim() : '';
      var rawPrice = item ? item.price : undefined;
      var priceNum =
        typeof rawPrice === 'number'
          ? rawPrice
          : typeof rawPrice === 'string' && rawPrice.trim() !== ''
            ? Number(rawPrice)
            : NaN;
      var priceText = isFinite(priceNum) && priceNum >= 0 ? '$' + priceNum.toFixed(2) : '';

      var label;
      if (options.compact && name) {
        label = priceText ? 'Order ' + name + ' (' + priceText + ')' : 'Order ' + name;
      } else if (name && priceText) {
        label = 'Order on FloristOne: ' + name + ' (' + priceText + ')';
      } else if (name) {
        label = 'Order on FloristOne: ' + name;
      } else if (priceText) {
        label = 'Order on FloristOne (' + priceText + ')';
      } else {
        label = 'Order on FloristOne';
      }

      return options.includeEmoji ? '🛒 ' + label : label;
    }

    function buildEnrichedEventDescription(options) {
      options = options || {};
      var recipient = options.recipientName || 'Friend';
      var celebrationType = options.celebrationType || 'birthday';
      var occasion = options.occasionCategory || celebrationType;
      var surface = sanitizeTrackingToken(options.surface, 'cal_desc');
      var region = detectUserRegion(options.region || options.locale);
      var isNA = isNorthAmericaRegion(region);
      var giftCardAmt = options.giftCardAmount || DEFAULT_GIFT_CARD_AMOUNT;
      var aff = options.affiliateId || FLORIST_ONE_AFFILIATE_ID;

      var bestsellers = getBestsellers(occasion, 5);
      var digitalPartners = getActivePartners({
        category: 'digital_gift_card',
        region: region,
      }).slice(0, 3);

      var cleanedNotes = cleanExistingNotes(options.existingNotes);

      var digitalLines = [];
      if (digitalPartners.length > 0) {
        digitalLines.push(
          isNA
            ? '🎁 Instant Digital Gift Cards for ' + recipient + ' ($15–$50 • Global Delivery):'
            : '🌍 Global Digital Gift Cards for ' + recipient + ' ($15–$50 • Available Worldwide):'
        );
        digitalPartners.forEach(function (partner, idx) {
          var amt =
            partner.supportedAmounts.indexOf(giftCardAmt) !== -1
              ? giftCardAmt
              : partner.defaultAmount;
          var partnerUrl = buildPartnerUrl(partner.id, {
            amount: amt,
            surface: surface,
            occasion: occasion,
          });
          if (partnerUrl) {
            digitalLines.push(
              idx +
                1 +
                '. <a href="' +
                partnerUrl +
                '">' +
                partner.logoEmoji +
                ' Send ' +
                partner.name +
                ' ($' +
                amt +
                ' • ' +
                partner.regionLabel +
                ')</a>'
            );
          }
        });
      }

      var floralLines = [];
      floralLines.push('🌸 FloristOne Flower Delivery for ' + recipient + ' 🌸');
      floralLines.push('Top 5 hand-delivered flower bouquets:');
      floralLines.push(
        isNA
          ? '(US & Canada delivery • Starting at $89.95)\n'
          : '(US & Canada delivery only • Starting at $89.95)\n'
      );

      bestsellers.forEach(function (item, index) {
        var httpsCartUrl = getFloristOneCartUrl(item.id, {
          affiliateId: aff,
          surface: surface,
          occasion: occasion,
          slot: index + 1,
        });
        var orderText = formatFloristOneOrderLabel(item);
        floralLines.push(index + 1 + '. <a href="' + httpsCartUrl + '">💐 ' + orderText + '</a>');
      });

      var browseUrl = getFloristOneBrowseUrl({
        affiliateId: aff,
        surface: surface,
        occasion: occasion,
        slot: 'browse',
      });
      floralLines.push(
        '\n🎁 <a href="' +
          browseUrl +
          '">Browse all other flowers, bouquets & gifts on FloristOne</a>'
      );

      var suggestedGreeting =
        options.suggestedGreeting ||
        generateGreeting({
          recipientName: recipient,
          celebrationType: celebrationType,
          tone: options.tone || 'warm',
          relationship: options.relationship || 'friend',
        });

      var giftLines = [];
      giftLines.push('<!-- autogifter:start -->');
      giftLines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
      giftLines.push('💬 Suggested Greeting: "' + suggestedGreeting + '"');
      giftLines.push('');

      if (!isNA && digitalLines.length > 0) {
        giftLines = giftLines.concat(digitalLines, [''], floralLines);
      } else {
        giftLines = giftLines.concat(floralLines);
        if (digitalLines.length > 0) {
          giftLines = giftLines.concat([''], digitalLines);
        }
      }

      giftLines.push(
        '\nℹ️ Affiliate disclosure: Yearly may earn a commission from qualifying partner purchases at no extra cost to you.'
      );
      giftLines.push('<!-- autogifter:end -->');

      var giftBlock = giftLines.join('\n');

      if (cleanedNotes.length > 0) {
        return cleanedNotes + '\n\n' + giftBlock;
      }

      return giftBlock;
    }

    function inspectEventDescription(description) {
      if (!description || !String(description).trim()) {
        return {
          hasUserNotes: false,
          hasAutoGifterSection: false,
          userNotes: '',
          isPureAutoGifter: false,
          isPureUser: false,
          isHybrid: false,
        };
      }

      var userNotes = cleanExistingNotes(description);
      var hasUserNotes = userNotes.length > 0;
      var hasAutoGifterSection =
        /<!--\s*autogifter:start\s*-->/i.test(description) ||
        /🌸\s*FloristOne\s*Flower\s*Delivery/i.test(description) ||
        /🎁\s*Instant\s*Digital\s*Gift\s*Cards/i.test(description) ||
        /floristone\.com/i.test(description);

      return {
        hasUserNotes: hasUserNotes,
        hasAutoGifterSection: hasAutoGifterSection,
        userNotes: userNotes,
        isPureAutoGifter: hasAutoGifterSection && !hasUserNotes,
        isPureUser: hasUserNotes && !hasAutoGifterSection,
        isHybrid: hasUserNotes && hasAutoGifterSection,
      };
    }

    var GREETING_TONES = ['warm', 'fun', 'formal'];
    var RELATIONSHIP_TYPES = ['friend', 'family', 'partner', 'colleague', 'client'];

    function generateGreeting(options) {
      options = options || {};
      var name = options.recipientName || 'Friend';
      var type = String(options.celebrationType || 'birthday')
        .toLowerCase()
        .trim();
      var tone = String(options.tone || 'warm')
        .toLowerCase()
        .trim();
      var relationship = String(options.relationship || 'friend')
        .toLowerCase()
        .trim();

      if (GREETING_TONES.indexOf(tone) === -1) {
        tone = 'warm';
      }
      if (RELATIONSHIP_TYPES.indexOf(relationship) === -1) {
        relationship = 'friend';
      }

      var greetings = {
        birthday: {
          warm: {
            friend:
              'Happy Birthday, ' +
              name +
              '! 🎂 Wishing you a day filled with love, laughter, and wonderful memories!',
            family:
              'Happy Birthday, ' +
              name +
              '! 🎂 So grateful to have you in the family—wishing you a joyful year ahead!',
            partner:
              'Happy Birthday, ' +
              name +
              "! 🎂💖 Every year with you is my favorite—here's to celebrating you today!",
            colleague:
              'Happy Birthday, ' +
              name +
              '! 🎂 Wishing you a wonderful day and a fantastic year ahead—great working with you!',
            client:
              'Happy Birthday, ' +
              name +
              '! 🎂 Wishing you a wonderful celebration and a bright, successful year ahead!',
          },
          fun: {
            friend:
              'Happy Birthday, ' +
              name +
              '! 🎉 Another year cooler—time to celebrate big and treat yourself today!',
            family:
              'Happy Birthday, ' +
              name +
              "! 🎉 Here's to cake, laughs, and making today all about you!",
            partner:
              'Happy Birthday, ' +
              name +
              "! 🎉💖 Ready to spoil you today—let's make this your best birthday yet!",
            colleague:
              'Happy Birthday, ' +
              name +
              '! 🎉 Hope your inbox stays quiet and your day is packed with cake and good vibes!',
            client:
              'Happy Birthday, ' +
              name +
              '! 🎉 Hope you get to step away, celebrate, and enjoy a well-deserved treat today!',
          },
          formal: {
            friend:
              'Wishing you a very Happy Birthday, ' +
              name +
              '. May the upcoming year bring you continued success and joy.',
            family:
              'Wishing you a wonderful Happy Birthday, ' +
              name +
              '. May the year ahead bring health, peace, and joy.',
            partner:
              'Wishing you the happiest of birthdays, ' +
              name +
              '. May this year bring us many more cherished moments together.',
            colleague:
              'Wishing you a very Happy Birthday, ' +
              name +
              '. May the coming year bring you continued success and rewarding milestones.',
            client:
              'Warmest wishes on your birthday, ' +
              name +
              '. Wishing you continued success, health, and prosperity in the year ahead.',
          },
        },
        anniversary: {
          warm: {
            friend:
              'Happy Anniversary, ' +
              name +
              '! 💍 Wishing you a wonderful day celebrating your special journey together!',
            family:
              'Happy Anniversary, ' +
              name +
              '! 💍 Sending love and warmest wishes as you celebrate another beautiful year!',
            partner:
              'Happy Anniversary, ' +
              name +
              "! 💍💖 So thankful for every memory we've shared—here's to many more years together!",
            colleague:
              'Happy Anniversary, ' +
              name +
              '! 🎉 Congratulations on another fantastic year—thank you for all you bring to the team!',
            client:
              'Happy Anniversary, ' +
              name +
              '! 🌟 Wishing you a wonderful celebration and continued success in the years ahead!',
          },
          fun: {
            friend:
              'Happy Anniversary, ' +
              name +
              '! 🥂 Cheers to another year of love, laughs, and great adventures!',
            family:
              'Happy Anniversary, ' +
              name +
              '! 🥂 Time to pop the bubbly and celebrate another amazing year!',
            partner:
              'Happy Anniversary, ' +
              name +
              "! 🥂💖 Still my favorite adventure partner—let's celebrate big tonight!",
            colleague:
              'Happy Anniversary, ' +
              name +
              '! 🥂 Another awesome year in the books—cheers to many more wins ahead!',
            client:
              'Happy Anniversary, ' +
              name +
              '! 🥂 Cheers to a wonderful milestone and many more exciting years ahead!',
          },
          formal: {
            friend:
              'Warmest congratulations on your Anniversary, ' +
              name +
              '. Wishing you continued happiness and companionship.',
            family:
              'Warmest congratulations on your Anniversary, ' +
              name +
              '. Wishing you many more years of love and joy.',
            partner:
              'Happy Anniversary, ' +
              name +
              '. I am deeply grateful for the life and memories we continue to build together.',
            colleague:
              'Congratulations on your Anniversary, ' +
              name +
              '. Thank you for your dedication and wishing you continued success.',
            client:
              'Warmest congratulations on your Anniversary, ' +
              name +
              '. We appreciate our partnership and wish you continued excellence.',
          },
        },
        everyday: {
          warm: {
            friend:
              'Thinking of you, ' +
              name +
              '! ✨ Hope your week is going wonderfully—sending warm wishes your way!',
            family:
              'Thinking of you, ' +
              name +
              '! 💐 Sending love and a little something to brighten your day!',
            partner:
              'Just wanted to say I appreciate you, ' +
              name +
              '! 💖 Hope today brings you a big smile!',
            colleague:
              'Thank you for all your great work, ' +
              name +
              '! 🌟 Wishing you a wonderful rest of the week!',
            client:
              'Thank you for your continued partnership, ' +
              name +
              '! ✨ Wishing you a wonderful week ahead!',
          },
          fun: {
            friend:
              'Hey ' +
              name +
              '! 🎉 Just a quick excuse to send good vibes and a little treat your way!',
            family:
              'Hey ' + name + '! 🎈 Sending a surprise smile and some good energy your way today!',
            partner:
              'Hey ' +
              name +
              '! 💖 No special occasion needed—just felt like spoiling you a little today!',
            colleague:
              'Shoutout to you, ' + name + '! ☕ Thanks for being awesome—treat yourself today!',
            client:
              'Hello ' +
              name +
              "! 🌟 Hope your week is off to a fantastic start—here's a small treat to brighten your day!",
          },
          formal: {
            friend:
              'Sending my warmest regards, ' +
              name +
              '. Wishing you all the best in the days ahead.',
            family: 'Sending warm thoughts and best wishes to you, ' + name + '. Hope all is well.',
            partner:
              'Thinking of you fondly, ' + name + '. Wishing you a peaceful and rewarding day.',
            colleague:
              'Thank you for your thoughtful collaboration, ' +
              name +
              '. Wishing you a productive and rewarding week.',
            client:
              'Thank you for your valued partnership, ' +
              name +
              '. Wishing you continued success in the season ahead.',
          },
        },
        valentines: {
          warm:
            "Happy Valentine's Day, " + name + '! 💖 Sending you love and sweetest thoughts today!',
          fun: "Happy Valentine's Day, " + name + '! 🌹 Enjoy every single bit of today!',
          formal:
            "Wishing you a wonderful Valentine's Day, " +
            name +
            ', filled with joy and appreciation.',
        },
        mothers_day: {
          warm:
            "Happy Mother's Day, " +
            name +
            '! 💐 Thank you for everything you do and the endless love you give!',
          fun: "Happy Mother's Day, " + name + '! 🌸 Sit back, relax, and get spoiled today!',
          formal:
            "Wishing you a very Happy Mother's Day, " +
            name +
            ', filled with joy, peace, and appreciation.',
        },
        fathers_day: {
          warm:
            "Happy Father's Day, " +
            name +
            '! 👑 Thanks for being amazing and always having our back!',
          fun:
            "Happy Father's Day, " +
            name +
            '! 👔 Hope your day is filled with great relaxation and good vibes!',
          formal:
            "Wishing you a very Happy Father's Day, " + name + ', and a wonderful year ahead.',
        },
        thanksgiving: {
          warm:
            'Happy Thanksgiving, ' +
            name +
            '! 🦃 Grateful for you and wishing you a warm holiday season!',
          fun:
            'Happy Turkey Day, ' +
            name +
            '! 🍂 Hope your day is packed with good food and lots of laughs!',
          formal:
            'Wishing you and your family a restful and joyous Thanksgiving holiday, ' + name + '.',
        },
        christmas: {
          warm:
            'Merry Christmas, ' +
            name +
            '! 🎄 May your holidays be bright, cozy, and filled with joy!',
          fun:
            'Merry Christmas & Happy Holidays, ' +
            name +
            '! 🎅 Wishing you endless treats and great festive vibes!',
          formal:
            'Wishing you a joyous Christmas season and a peaceful, prosperous New Year, ' +
            name +
            '.',
        },
        easter: {
          warm:
            'Happy Easter, ' +
            name +
            '! 🐰 Wishing you and your family a peaceful, blessed spring!',
          fun:
            'Happy Easter, ' +
            name +
            '! 🐣 Hope you find plenty of chocolate and spring sunshine today!',
          formal: 'Wishing you a joyous and uplifting Easter celebration, ' + name + '.',
        },
        halloween: {
          warm:
            'Happy Halloween, ' + name + '! 🎃 Hope your night is full of treats and festive fun!',
          fun: 'Spooky season is here! 👻 Happy Halloween, ' + name + '!',
          formal: 'Wishing you a fun and safe Halloween celebration, ' + name + '.',
        },
        independence_day: {
          warm:
            'Happy 4th of July, ' +
            name +
            '! 🎆 Wishing you a fantastic celebration and fireworks!',
          fun: 'Happy 4th of July, ' + name + '! 🇺🇸 Burgers, fireworks, and good times ahead!',
          formal: 'Wishing you a proud and celebratory Independence Day, ' + name + '.',
        },
        new_year: {
          warm:
            'Happy New Year, ' +
            name +
            '! 🥂 Wishing you health, happiness, and prosperity in the new year!',
          fun:
            'Happy New Year, ' + name + "! 🎉 Let's make this upcoming year the most epic one yet!",
          formal: 'Wishing you a successful and rewarding New Year, ' + name + '.',
        },
        womens_day: {
          warm:
            "Happy International Women's Day, " +
            name +
            '! 🌸 Celebrating you and all the incredible things you do!',
          fun:
            "Happy Women's Day, " +
            name +
            '! ✨ Keep shining bright and inspiring everyone around you!',
          formal: "Wishing you a wonderful and uplifting International Women's Day, " + name + '.',
        },
        grandparents_day: {
          warm:
            'Happy Grandparents Day, ' +
            name +
            '! 💐 Thank you for your love, wisdom, and warm hugs!',
          fun:
            'Happy Grandparents Day, ' +
            name +
            '! 💖 Hope your day is filled with lots of joy and treats!',
          formal: 'Wishing you a peaceful and blessed Grandparents Day, ' + name + '.',
        },
        boss_day: {
          warm:
            "Happy Boss's Day, " +
            name +
            '! 🌟 Thank you for your leadership, encouragement, and support!',
          fun: "Happy Boss's Day, " + name + '! ☕ Hope you get to relax and enjoy a great day!',
          formal: "Wishing you a very Happy Boss's Day, " + name + ', and continued success.',
        },
        hanukkah: {
          warm:
            'Happy Hanukkah, ' +
            name +
            '! 🕎 Wishing you and your family peace, light, and joy this holiday season!',
          fun:
            'Chag Sameach & Happy Hanukkah, ' +
            name +
            '! 🍩 May your week be filled with light, latkes, and laughter!',
          formal: 'Wishing you a joyous and bright Hanukkah celebration, ' + name + '.',
        },
        milestone: {
          warm: {
            friend:
              'Congratulations, ' +
              name +
              '! ✨ So proud of you and excited for your next chapter!',
            family:
              'Congratulations, ' +
              name +
              '! ✨ Our whole family is so proud of this amazing milestone!',
            partner:
              'Congratulations, ' +
              name +
              '! ✨💖 Watching you achieve this fills me with so much pride!',
            colleague:
              'Congratulations on this milestone, ' +
              name +
              '! ✨ So glad to celebrate your hard-earned success!',
            client:
              'Congratulations on this impressive milestone, ' +
              name +
              '! ✨ Wishing you continued growth and success!',
          },
          fun: {
            friend:
              'Huge congratulations, ' +
              name +
              '! 🎓🍾 Time to celebrate this incredible milestone!',
            family:
              'Way to go, ' + name + '! 🎉🍾 Pop the confetti—we are celebrating you big time!',
            partner: 'You did it, ' + name + '! 🎉💖 Time to celebrate this huge win together!',
            colleague: 'Huge congrats, ' + name + "! 🎉👏 Well deserved—let's celebrate this win!",
            client:
              'Big congratulations, ' +
              name +
              "! 🎉 Here's to this exciting milestone and what's next!",
          },
          formal: {
            friend:
              'Warmest congratulations on this noteworthy milestone, ' +
              name +
              '. Wishing you continued excellence.',
            family:
              'Warmest congratulations on this wonderful achievement, ' +
              name +
              '. Wishing you continued happiness and success.',
            partner:
              'Congratulations on this remarkable milestone, ' +
              name +
              '. Wishing you continued fulfillment in this new chapter.',
            colleague:
              'Congratulations on this noteworthy milestone, ' +
              name +
              '. Wishing you continued professional excellence.',
            client:
              'Warmest congratulations on your recent milestone, ' +
              name +
              '. Wishing you and your team continued success.',
          },
        },
      };

      var categoryGreetings = greetings[type] || greetings.everyday;
      var toneEntry = categoryGreetings[tone] || categoryGreetings.warm;
      if (typeof toneEntry === 'string') {
        return toneEntry;
      }
      return toneEntry[relationship] || toneEntry.friend;
    }

    function getCelebrationEmoji(type) {
      switch (type) {
        case 'birthday':
          return '🎂';
        case 'anniversary':
          return '💍';
        case 'valentines':
          return '💖';
        case 'mothers_day':
          return '💐';
        case 'fathers_day':
          return '👑';
        case 'christmas':
          return '🎄';
        case 'thanksgiving':
          return '🦃';
        case 'easter':
          return '🐰';
        case 'halloween':
          return '🎃';
        case 'new_year':
          return '🥂';
        case 'womens_day':
          return '🌸';
        case 'grandparents_day':
          return '💐';
        case 'boss_day':
          return '👔';
        case 'hanukkah':
          return '🕎';
        case 'independence_day':
          return '🎆';
        case 'milestone':
          return '✨';
        default:
          return '🎂';
      }
    }

    function sanitizePhoneNumber(phone) {
      if (!phone) return '';
      return String(phone).replace(/\D/g, '');
    }

    function buildWhatsAppTextMessage(options) {
      options = options || {};
      var greeting = (options.greeting || '').trim();
      var giftLink = (options.giftLink || '').trim();

      if (!giftLink) {
        return greeting;
      }

      var giftLine = '';
      if (options.brandName && options.amount) {
        giftLine = '🎁 ' + options.brandName + ' Gift Card ($' + options.amount + '): ' + giftLink;
      } else if (options.brandName) {
        giftLine = '🎁 ' + options.brandName + ': ' + giftLink;
      } else {
        giftLine = '🌸 Gift & Flowers Link: ' + giftLink;
      }

      return greeting ? greeting + '\n\n' + giftLine : giftLine;
    }

    function buildWhatsAppShareUrl(options) {
      options = options || {};
      var message = buildWhatsAppTextMessage(options);
      var encodedText = encodeURIComponent(message);
      var cleanPhone = sanitizePhoneNumber(options.phone);

      var baseUrl = 'https://api.whatsapp.com/send';
      if (cleanPhone) {
        return baseUrl + '?phone=' + cleanPhone + '&text=' + encodedText;
      }
      return baseUrl + '?text=' + encodedText;
    }

    function buildEmailShareUrl(options) {
      options = options || {};
      var message = buildWhatsAppTextMessage(options);
      var subject = options.subject || 'A gift for you!';
      return (
        'mailto:?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(message)
      );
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
      formatFloristOneOrderLabel: formatFloristOneOrderLabel,
      buildGiftUrl: buildGiftUrl,
      cleanExistingNotes: cleanExistingNotes,
      buildEnrichedEventDescription: buildEnrichedEventDescription,
      inspectEventDescription: inspectEventDescription,
      GREETING_TONES: GREETING_TONES,
      RELATIONSHIP_TYPES: RELATIONSHIP_TYPES,
      generateGreeting: generateGreeting,
      sanitizePhoneNumber: sanitizePhoneNumber,
      buildWhatsAppTextMessage: buildWhatsAppTextMessage,
      buildWhatsAppShareUrl: buildWhatsAppShareUrl,
      buildEmailShareUrl: buildEmailShareUrl,
    };
  }
);
