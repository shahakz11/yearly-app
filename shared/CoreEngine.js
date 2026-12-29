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
    var PLACEHOLDER_AFFILIATE_IDS = [
      'autogifter-20',
      'yearly_gc_partner',
      'yearlygifts-20',
      'yearly_impact_sbux',
      'yearly_cj_dd',
    ];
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
        defaultAffiliateId: '',
        verified: false,
        active: false,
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
        defaultAffiliateId: '',
        verified: false,
        active: false,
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
        defaultAffiliateId: '',
        verified: false,
        active: false,
        supportedAmounts: [15, 25, 50, 100],
        defaultAmount: 15,
        minPrice: 15,
        supportedRegions: ['GLOBAL', 'US', 'CA', 'GB', 'EU'],
        isGlobal: true,
        regionLabel: 'Global Digital Delivery',
        affiliateUrlTemplate: '',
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
        defaultAffiliateId: '',
        verified: false,
        active: false,
        supportedAmounts: [15, 25, 50, 100],
        defaultAmount: 25,
        minPrice: 15,
        supportedRegions: ['US', 'CA', 'AU'],
        isGlobal: false,
        regionLabel: 'US, CA & AU Digital',
        affiliateUrlTemplate: '',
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
        supportedAmounts: [79.95, 89.95, 99.95, 114.95],
        defaultAmount: 79.95,
        minPrice: 79.95,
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
          id: 'F1-120',
          name: 'Happy Birthday Balloon Bouquet',
          price: 79.95,
          description:
            'Festive balloon bouquet consisting of 6 latex balloons and 2 mylar Happy Birthday balloons. Balloon types may vary.',
          dimensions: '',
          thumbnailImage: 'https://cdn.floristone.com/small/fam120_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/fam120_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-120&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-120&source_id=aff&affiliateid=2026097209',
          category: 'Balloons',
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
          id: 'C28-4890',
          name: 'The Schefflera Arboricola',
          price: 124.95,
          description:
            'The Schefflera Arboricola, or more commonly known as a Dwarf Umbrella Tree, is a lush and vibrant way to bring nature into any space. This incredible plant displays its beautiful foliage presented in a round graphite container for a look of modern sophistication, making it an ideal plant suited to fit into any interior decor. 1 plant.',
          dimensions: 'w x 10" plant"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C28-4890_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C28-4890_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C28-4890_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C28-4890&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C28-4890&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
        {
          id: 'E8-4810',
          name: 'The Graceful Grandeur Rose Bouquet',
          price: 99.95,
          description:
            'The Graceful Grandeur Rose Bouquet offers your special recipient a bright assortment of roses to bring them joy with its exquisite beauty. Cream, orange, hot pink, coral and light pink roses are accented with lush greens and gorgeously arranged within a clear glass vase to create a lovely way to send your love, say thank you or even to extend your happy birthday wishes.',
          dimensions: '14"w x 19"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E8-4810_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E8-4810_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E8-4810_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E8-4810&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E8-4810&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'B23-4966',
          name: 'The Always True Bouquet',
          price: 89.95,
          description:
            "The Always True Bouquet is blooming with sunlit color and gorgeous grace to create a stunning gift for any of life's special moments. Brilliant orange roses, spray roses and tulips are simply stunning arranged amongst hot pink mini carnations, purple tulips, dark pink Asiatic lilies and lush greens. Presented in a designer rectangular clear glass vase, this fresh flower arrangement will make that perfect impression when sent in honor of a birthday, anniversary or as a way to express your thanks and gratitude.",
          dimensions: '13"w x 13"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B23-4966_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B23-4966_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B23-4966_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B23-4966&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B23-4966&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T65-1A',
          name: 'Never Let Go',
          price: 159.95,
          description:
            'Let someone special know how much their love means to you by sending them this truly original arrangement. A vision in red with lavender accents, this beautiful gift is a poignant way to celebrate love that endures. 24 pretty red roses with lavender waxflower and greens are delivered in a stunning ruby red cube vase.',
          dimensions: '11" h x 12" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T65-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T65-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T65-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T65-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T65-1A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'T212-2A',
          name: 'Medium Dish Garden',
          price: 109.95,
          description:
            'This planter filled with living plants will also carry comfort and compassion for many months to come. Perfect to send to the home or service. Variety of plants and container style will vary.',
          dimensions: '15" h x 14" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T212-2A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T212-2A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T212-2A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T212-2A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T212-2A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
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
      ],
      anniversary: [
        {
          id: 'F1-119',
          name: 'Happy Anniversary Balloon Bouquet',
          price: 79.95,
          description:
            'Festive balloon bouquet consisting of 6 latex balloons and 2 mylar Happy Anniversary balloons. Balloon types may vary.',
          dimensions: '',
          thumbnailImage: 'https://cdn.floristone.com/small/fam119_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/fam119_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-119&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-119&source_id=aff&affiliateid=2026097209',
          category: 'Balloons',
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
          id: 'T10-1A',
          name: 'Roman Holiday',
          price: 149.95,
          description:
            "Want to know the true meaning of a Roman Holiday? If you ask us, it's really a romance holiday where true love blossoms! In this case, it's presented gorgeously. Beautiful dark pink hydrangea, red and lavender roses, carnations in dark purple and lavender, hot pink freesia and lavender phlox are perfectly arranged in a simply lovely cylinder vase.",
          dimensions: '14" h x 12" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T10-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T10-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T10-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T10-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T10-1A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'T55-1A',
          name: 'Heavenly & Harmony',
          price: 94.95,
          description:
            "Heavenly hues and pretty petals are in perfect harmony in this gorgeous arrangement. Lovely for a birthday, anniversary or just because, it's simply stunning! Light pink roses, white asiatic lilies, Queen Anne's lace and salal are beautifully arranged in a glass vase. Heaven sent? Well, someone will think you're an angel for sending it!Style of vase may vary.",
          dimensions: '18" h x 10" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T55-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T55-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T55-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T55-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T55-1A&source_id=aff&affiliateid=2026097209',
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
          id: 'T8-1A',
          name: 'Always a Lady',
          price: 149.95,
          description:
            "A gift like this one is always appreciated. An eye-catching display of roses and lilies is perfectly arranged in a feminine vase which makes a beautiful and lasting impression. Elegant white roses and sweet pink asiatic lilies are hand-arranged with greens. It's the perfect way to show you love her always and forever.",
          dimensions: '18" h x 15 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T8-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T8-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T8-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T8-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T8-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'E7-4808',
          name: 'The Yellow Rose Bouquet',
          price: 99.95,
          description:
            'Sunny yellow roses are a cheery and wonderful gift. Celebrate a birthday, anniversary, graduation or any occasion with this lively bouquet arranged with seeded eucalyptus in a clear glass vase.',
          dimensions: '15"w x 19"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E7-4808_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E7-4808_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E7-4808_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E7-4808&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E7-4808&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'F1-600',
          name: 'Three Dozen Red Roses',
          price: 269.95,
          description:
            'Three dozen premium, long-stemmed red roses is more than a thoughtful gesture. This stunning bouquet creates a memory that lasts a lifetime! Leave them awestruck and ensure you are always remembered.',
          dimensions: '24” h x 24” w',
          thumbnailImage: 'https://cdn.floristone.com/small/F1-600_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/F1-600_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-600&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-600&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
      ],
      love: [
        {
          id: 'F1-121',
          name: 'I Love You Balloon Bouquet',
          price: 79.95,
          description:
            'Festive balloon bouquet consisting of 6 latex balloons and 2 mylar I Love You balloons. Balloon types may vary.',
          dimensions: '',
          thumbnailImage: 'https://cdn.floristone.com/small/fam121_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/fam121_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-121&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-121&source_id=aff&affiliateid=2026097209',
          category: 'Balloons',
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
          id: 'C13-5166',
          name: 'The Blushing Beauty Bouquet',
          price: 89.95,
          description:
            "Melt their heart with sun-crushed blooms blossoming with an array of color and light your recipient won't soon forget. Coral and hot pink gerbera daisies captivate the eye surrounded by pink Peruvian Lilies, pink and hot pink gilly flower, pale pink carnations and mini carnations, and lush greens situated beautifully in a modern clear glass vase. A simply wonderful way to send your warmest wishes in honor of their birthday, as a thank you or get well gift, or to shower them with your love and affection!",
          dimensions: '10"w x 13"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C13-5166_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C13-5166_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C13-5166_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C13-5166&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C13-5166&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T154-1A',
          name: 'Glorious Day',
          price: 119.95,
          description:
            'Some people like their lemonade yellow, while others prefer pink. Guess what? This glorious arrangement caters to both! Pretty pink and lemon yellow blossoms are served up gloriously in a vase. Yellow and light pink roses, pink spray roses and fresh greenery are delivered in a stylish vase.',
          dimensions: '14 1/2" h x 13" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T154-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T154-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T154-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T154-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T154-1A&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'E2-4305',
          name: 'The Red Rose Bouquet',
          price: 99.95,
          description:
            'Nothing speaks of love so much as a bouquet of beautiful red roses. Arranged with seeded eucalyptus in a classic glass vase, this bouquet is a gift to her heart from yours.',
          dimensions: '12"w x 18"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E2-4305_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E2-4305_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E2-4305_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E2-4305&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E2-4305&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'E4-4822',
          name: 'The Simply Enchanting Rose Bouquet',
          price: 89.95,
          description:
            'The Simply Enchanting Rose Bouquet brings together lush red roses to make a lasting impression. Gorgeous red roses are simply accented with a variety of fresh greens and perfectly situated in a classic clear glass vase to create a flower bouquet that conveys your hearts deepest desires for love and romance. Arrangement includes 6 stems. Approx. 15H x 12W.',
          dimensions: '12"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E4-4822_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E4-4822_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E4-4822_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E4-4822&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E4-4822&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'T61-1A',
          name: 'My Perfect Love',
          price: 199.95,
          description:
            'When it comes to romance, the red rose rules! And when it comes to delivering romance in a big way, two dozen gorgeous red roses are a brilliant choice. Twenty-four stunning red roses are arranged with greenery and delivered in a feminine vase.',
          dimensions: '26" h x 24" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T61-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T61-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T61-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T61-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T61-1A&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'E4-4819',
          name: 'The Blooming Masterpiece Rose Bouquet',
          price: 99.95,
          description:
            'The Blooming Masterpiece Rose Bouquet is a classic expression of love and sweet affection! A dozen red roses arrive accented with lush greens, all beautifully arranged in a clear glass vase. Approximately 17H x 14W.',
          dimensions: '14"w x 17"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E4-4819_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E4-4819_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E4-4819_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E4-4819&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E4-4819&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'T9-3A',
          name: 'Madly in Love',
          price: 209.95,
          description:
            "If you're crazy about someone and not afraid to show it, this bright jewel-toned arrangement is the perfect way to express your love. Lavender, red and hot pink roses along with coral and red spray roses arranged in a red-hot cube vase are an absolutely beautiful way to get your message across.",
          dimensions: '10" h x 11" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T9-3A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T9-3A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T9-3A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T9-3A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T9-3A&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
      ],
      christmas: [
        {
          id: 'T132-1A',
          name: 'Silver Elegance Centerpiece',
          price: 89.95,
          description:
            "This silvery centerpiece is so elegant it practically speaks for itself. Perfect for a Christmas, New Year's or any other winter gala, its shimmery sophistication will light up the room. Beautiful winter white hydrangea, asiatic lilies, carnations and greens surround three exquisite silver taper candles. It's as graceful as it is grand.",
          dimensions: '18 1/2" h x 21" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T132-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T132-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T132-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T132-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T132-1A&source_id=aff&affiliateid=2026097209',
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
      ],
      patriotic: [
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
          id: 'T167-1A',
          name: 'Fall Fantasia',
          price: 94.95,
          description:
            "Absolutely exquisite! This bouquet is a fall flower fantasy come true. All the richness of this colorful season is captured in a stylish glass vase. So pretty, you might have to order one for a friend and one for yourself! Beautiful orange and red roses, yellow asiatic lilies, autumn oak leaves and more are beautifully arranged in a vase. Isn't fall fantastic?",
          dimensions: '20" h x 17" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T167-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T167-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T167-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T167-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T167-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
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
          id: 'T171-1A',
          name: 'Pure Happiness',
          price: 94.95,
          description:
            "Pure happiness is what this pretty bouquet delivers – whether you're sending it for a fall birthday, Thanksgiving, thank you, or simply just because. Surely, no one can be in the presence of something so inherently happy and not smile. Sunny sunflowers, red roses and miniature carnations, bronze daisy spray chrysanthemums, large lavender monte cassino asters and autumn greens are beautifully arranged in a clear glass vase.",
          dimensions: '21 1/2" h x 19 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T171-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T171-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T171-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T171-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T171-1A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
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
      ],
      easter: [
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
          id: 'T37-1A',
          name: 'Cotton Candy',
          price: 94.95,
          description:
            "What a sweet way to celebrate the arrival of sugar and spice and everything nice! This pretty arrangement will delight any new mom or mom-to-be, that's for sure! Feminine flowers fill a charming ribbon-wrapped vase. It's a beautiful thing! Pretty pink roses, spray roses and miniature carnations, white button spray chrysanthemums, lavender limonium and green pittosporum fill a spring glass vase that's wrapped with a pink satin ribbon. It's confection perfection!",
          dimensions: '13" h x 11" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T37-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T37-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T37-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T37-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T37-1A&source_id=aff&affiliateid=2026097209',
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
          id: 'C14-4851',
          name: 'Garden Walk Bouquet',
          price: 114.95,
          description:
            "The Garden Walk Bouquet is an exquisite expression of natural beauty and grace. Assorted lavender roses, rich red roses, purple stock and lush greens have a fresh look of floral elegance presented in a modern clear glass vase to create a sweet sentiment ideal to celebrate any of life's special moments.",
          dimensions: '11"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C14-4851_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C14-4851_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C14-4851_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T64-1A',
          name: 'Always on My Mind',
          price: 99.95,
          description:
            "A dozen gorgeous red roses are the perfect romantic gift to send to the one who's always on your mind and in your heart. Say I love you by sending this lovely arrangement of twelve radiant red roses and fresh greens delivered in a beautiful spring garden vase. Love always.",
          dimensions: '24" h x 20" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T64-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T64-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T64-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T64-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T64-1A&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
      ],
      halloween: [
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
          id: 'T167-1A',
          name: 'Fall Fantasia',
          price: 94.95,
          description:
            "Absolutely exquisite! This bouquet is a fall flower fantasy come true. All the richness of this colorful season is captured in a stylish glass vase. So pretty, you might have to order one for a friend and one for yourself! Beautiful orange and red roses, yellow asiatic lilies, autumn oak leaves and more are beautifully arranged in a vase. Isn't fall fantastic?",
          dimensions: '20" h x 17" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T167-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T167-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T167-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T167-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T167-1A&source_id=aff&affiliateid=2026097209',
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
          id: 'E9-4817',
          name: 'Sundance Rose Bouquet',
          price: 114.95,
          description:
            'The Rose Bouquet employs a soft assortment of roses to create a sweet and stunning arrangement. Cream, white, orange and pink roses are simply brought together in a clear glass bubble bowl vase to make an exquisite flower bouquet set to warm their heart when extending your warmest wishes for their birthday or just to say thinking of you.',
          dimensions: '12"w x 10"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E9-4817_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E9-4817_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E9-4817_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E9-4817&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E9-4817&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'T171-1A',
          name: 'Pure Happiness',
          price: 94.95,
          description:
            "Pure happiness is what this pretty bouquet delivers – whether you're sending it for a fall birthday, Thanksgiving, thank you, or simply just because. Surely, no one can be in the presence of something so inherently happy and not smile. Sunny sunflowers, red roses and miniature carnations, bronze daisy spray chrysanthemums, large lavender monte cassino asters and autumn greens are beautifully arranged in a clear glass vase.",
          dimensions: '21 1/2" h x 19 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T171-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T171-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T171-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T171-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T171-1A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
      ],
      hanukkah: [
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
          id: 'C14-4851',
          name: 'Garden Walk Bouquet',
          price: 114.95,
          description:
            "The Garden Walk Bouquet is an exquisite expression of natural beauty and grace. Assorted lavender roses, rich red roses, purple stock and lush greens have a fresh look of floral elegance presented in a modern clear glass vase to create a sweet sentiment ideal to celebrate any of life's special moments.",
          dimensions: '11"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C14-4851_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C14-4851_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C14-4851_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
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
      ],
      new_year: [
        {
          id: 'FAA-103',
          name: 'Fresh',
          price: 84.95,
          description:
            'Fresh is a one-sided arrangement vase arrangement that is pure, alive and fresh. Fresh comes in a slender vase and includes hot pink spray roses, montecasino and white daisy pompons.',
          dimensions: '14&quot; H x 8&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-103.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-103.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-103&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-103&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'FAA-121',
          name: 'Petal Splendor',
          price: 94.95,
          description:
            'Petal Splendor is a centerpiece comes in a glass tropical vasefilled with lavender snapdragons, white alstroemeria, pink standard carnations, lavender daisy pompons.',
          dimensions: '21&quot; H x 13&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-121.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-121.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-121&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-121&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'FAA-129',
          name: 'Lively Flower Arrangement',
          price: 84.95,
          description:
            'Lively Flower Arrangements is a vibrant centerpiece arrangement in a clear glass cylinder vase that includes peach asiatic lilies and white alstroemeria.',
          dimensions: '12&quot; H x 11&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-129.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-129.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-129&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-129&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'E9-4817',
          name: 'Sundance Rose Bouquet',
          price: 114.95,
          description:
            'The Rose Bouquet employs a soft assortment of roses to create a sweet and stunning arrangement. Cream, white, orange and pink roses are simply brought together in a clear glass bubble bowl vase to make an exquisite flower bouquet set to warm their heart when extending your warmest wishes for their birthday or just to say thinking of you.',
          dimensions: '12"w x 10"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E9-4817_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E9-4817_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E9-4817_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E9-4817&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E9-4817&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'T105-1A',
          name: 'Simply Elegant Spathiphyllum',
          price: 94.95,
          description:
            "Also known as the peace lily, this dark leafy plant with its delicate white blossoms makes a simply elegant gift. There's nothing small about the sentiment delivered along with this pretty plant. A brilliant green spathiphyllum is delivered in a natural wicker basket. Long live elegance!",
          dimensions: '29 1/2" h x 22" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T105-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T105-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T105-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T105-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T105-1A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
      ],
      everyday: [
        {
          id: 'FAA-103',
          name: 'Fresh',
          price: 84.95,
          description:
            'Fresh is a one-sided arrangement vase arrangement that is pure, alive and fresh. Fresh comes in a slender vase and includes hot pink spray roses, montecasino and white daisy pompons.',
          dimensions: '14&quot; H x 8&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-103.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-103.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-103&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-103&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'FAA-123',
          name: 'Orange Splash Bouquet',
          price: 94.95,
          description:
            'Orange Splash Bouquet is a splash of color. This centerpiece is an all-around flower arrangement in a clear glass bubble bowl that includes orange asiatic lilies, red gerbera daisies, orange miniature carnations, and peach hypericum.',
          dimensions: '11&quot; H x 11&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-123.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-123.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-123&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-123&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'FAA-129',
          name: 'Lively Flower Arrangement',
          price: 84.95,
          description:
            'Lively Flower Arrangements is a vibrant centerpiece arrangement in a clear glass cylinder vase that includes peach asiatic lilies and white alstroemeria.',
          dimensions: '12&quot; H x 11&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-129.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-129.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-129&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-129&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'FAA-125',
          name: 'Gerbera and Rose Bouquet',
          price: 94.95,
          description:
            'The Gerbera and Rose Bouquet is a centerpiece in an clear glass bubble bowl that includes yellow gerbera daisies, red spray roses, yellow alstroemeria and solidago for filler.',
          dimensions: '13&quot; H x 11&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-125.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-125.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-125&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-125&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'FAA-311',
          name: 'Splendid',
          price: 84.95,
          description:
            'Splendid is centerpiece arrangement in whitewash handled basket to with yellow roses, pink spray roses, white daisy pompons, yellow cushion pompons, purple statice, lavender montecasino and lavender waxflower for filler.',
          dimensions: '10&quot; H x 10&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-311.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-311.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-311&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-311&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'T128-2A',
          name: 'Be My Love',
          price: 94.95,
          description:
            "Add some romance with this rich arrangement of luxurious flowers in classic Valentine's colors. Red roses, white lilies and playful daisies are gathered in a ruby red vase!",
          dimensions: '17" h x 11" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T128-2A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T128-2A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T128-2A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T128-2A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T128-2A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'FAA-317',
          name: 'The Happy Yellow Basket',
          price: 84.95,
          description:
            "The Happy Yellow Basket is a basket of yellow flowers contrasted against some striking but subtle purple. This centerpiece is made in a brown handled basket that has yellow gerbera daisies, yellow standard carnations, yellow alstroemeria, purple daisy pompons, and yellow solidago and baby's breath for filler.",
          dimensions: '13&quot; H x 11&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-317.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-317.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-317&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-317&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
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
          id: 'B25-4401',
          name: 'The Deep Emotions Rose Bouquet by Better Homes and Gardens',
          price: 89.95,
          description:
            'The Deep Emotions Rose Bouquet showers your special recipient with affection and admiration in sun-crushed hues. Deep fuchsia roses and spray roses share the spotlight with bright orange roses, green hypericum berries and lily grass blades gorgeously arranged in a clear glass vase. Fresh and eye-catching with extraordinary color, this bouquet will evoke warm feelings with its undeniable charm.',
          dimensions: '6"w x 8"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B25-4401_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B25-4401_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B25-4401_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B25-4401&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B25-4401&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      mothers_day: [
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
          id: 'C9-5162',
          name: 'The Light of My Life Bouquet',
          price: 94.95,
          description:
            "They always brighten your day and now it's time to return the favor. Send light and love with this gorgeous flower arrangement, bringing together orange Asiatic Lilies, fuchsia carnations, and red Peruvian Lilies, beautifully accented with lavender button poms and lush greens in a classic clear glass vase. A warm and sunny way to express your appreciation for your recipient's place in your life, this flower bouquet is that perfect birthday, anniversary, or thank you gift!",
          dimensions: '10"w x 12"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C9-5162_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C9-5162_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C9-5162_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C9-5162&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C9-5162&source_id=aff&affiliateid=2026097209',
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
          id: 'C14-4851',
          name: 'Garden Walk Bouquet',
          price: 114.95,
          description:
            "The Garden Walk Bouquet is an exquisite expression of natural beauty and grace. Assorted lavender roses, rich red roses, purple stock and lush greens have a fresh look of floral elegance presented in a modern clear glass vase to create a sweet sentiment ideal to celebrate any of life's special moments.",
          dimensions: '11"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C14-4851_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C14-4851_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C14-4851_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'FAA-121',
          name: 'Petal Splendor',
          price: 94.95,
          description:
            'Petal Splendor is a centerpiece comes in a glass tropical vasefilled with lavender snapdragons, white alstroemeria, pink standard carnations, lavender daisy pompons.',
          dimensions: '21&quot; H x 13&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-121.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-121.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-121&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-121&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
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
          id: 'T49-1A',
          name: 'Steal the Show',
          price: 114.95,
          description:
            "You won't have to worry about any other bouquet upstaging this gift! At over two feet tall, this is a fabulous way to show someone how much they mean to you. Lovely lavender roses, alstroemeria, larkspur, freesia, matsumoto asters and limonium are joined by light pink snapdragons, purple monte cassino asters and statice in an exclusive lavender vase. The bouquet will definitely steal the show. You might even steal someone's heart.Container and/ or color of container may vary.",
          dimensions: '27" h x 18" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T49-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T49-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T49-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T49-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T49-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T37-1A',
          name: 'Cotton Candy',
          price: 94.95,
          description:
            "What a sweet way to celebrate the arrival of sugar and spice and everything nice! This pretty arrangement will delight any new mom or mom-to-be, that's for sure! Feminine flowers fill a charming ribbon-wrapped vase. It's a beautiful thing! Pretty pink roses, spray roses and miniature carnations, white button spray chrysanthemums, lavender limonium and green pittosporum fill a spring glass vase that's wrapped with a pink satin ribbon. It's confection perfection!",
          dimensions: '13" h x 11" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T37-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T37-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T37-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T37-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T37-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T9-2A',
          name: 'Delicate Dozen',
          price: 114.95,
          description:
            'As soft and delicate as the first blush of love, this rose bouquet carries a lot of romance. Gorgeous sweet pink roses arranged in a clear glass vase sends such a beautiful message of love, it just might leave you and your love blushing.',
          dimensions: '16 1/2" h x 14" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T9-2A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T9-2A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T9-2A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T9-2A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T9-2A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      get_well: [
        {
          id: 'F1-118',
          name: 'Get Well Balloon Bouquet',
          price: 79.95,
          description:
            'Balloon bouquet consisting of 6 latex balloons and 2 mylar Get Well balloons. Balloon types may vary.',
          dimensions: '',
          thumbnailImage: 'https://cdn.floristone.com/small/fam118_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/fam118_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-118&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-118&source_id=aff&affiliateid=2026097209',
          category: 'Balloons',
        },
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
          id: 'FAA-105',
          name: 'Simply Rose',
          price: 114.95,
          description:
            'Nothing is more classic than a dozen red roses. One dozen red roses are presented as a one-sided arrangement with leather leaf and salal in a clear glass vase.',
          dimensions: '12&quot; W x 18&quot; H',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-105.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-105.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-105&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-105&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'T171-1A',
          name: 'Pure Happiness',
          price: 94.95,
          description:
            "Pure happiness is what this pretty bouquet delivers – whether you're sending it for a fall birthday, Thanksgiving, thank you, or simply just because. Surely, no one can be in the presence of something so inherently happy and not smile. Sunny sunflowers, red roses and miniature carnations, bronze daisy spray chrysanthemums, large lavender monte cassino asters and autumn greens are beautifully arranged in a clear glass vase.",
          dimensions: '21 1/2" h x 19 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T171-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T171-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T171-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T171-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T171-1A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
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
          id: 'T27-2A',
          name: 'Basket Full of Wishes',
          price: 94.95,
          description:
            "Wishes do come true, by the basketful, actually. This delightful arrangement is so full of sunny blossoms, it even includes a pretty yellow butterfly who obviously feels right at home, basking in the warmth. Brilliant yellow spray roses, asiatic lilies, miniature gerberas, carnations, alstroemeria, button spray chrysanthemums and delightful greenery are joined by a delicate butterfly in an oval basket. It's a basket of wonder and wishes!",
          dimensions: '11" h x 12" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T27-2A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T27-2A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T27-2A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T27-2A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T27-2A&source_id=aff&affiliateid=2026097209',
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
          id: 'T212-3A',
          name: 'Small Garden Dish',
          price: 89.95,
          description:
            "A lovely array of cheerful plants is just the right size for a mid-size desk or table. It's also just the right choice for that special someone. Variety of plants and container style will vary.",
          dimensions: '11" h x 12 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T212-3A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T212-3A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T212-3A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T212-3A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T212-3A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
      ],
      thank_you: [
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
          id: 'C30-4572',
          name: 'Fruit & Flowers Basket',
          price: 94.95,
          description:
            'The Fruit & Flowers Basket is a thoughtful gift that conveys your warmest sentiments. Pink roses, pink stock, orange spray roses, green gladiolus, variegated ivy, and lush greens are arranged amongst a collection of fruit, gorgeously seated in a large green basket to create a stunning gift.',
          dimensions: '16"w x 14"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C30-4572_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C30-4572_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C30-4572_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C30-4572&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C30-4572&source_id=aff&affiliateid=2026097209',
          category: 'Fruit Baskets',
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
          id: 'FAA-109',
          name: 'Lily Surprise',
          price: 94.95,
          description:
            'Lily Surprise is an centerpiece, all around arrangement, in a clear glass cylinder vase that includes orange Asiatic Lilies, yellow Roses, green Kermit Pompons, purple statice for filler. The orange Asiatic lilies make this arrangement pop!',
          dimensions: '10&quot; H x 10&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-109.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-109.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-109&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-109&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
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
          id: 'FAA-119',
          name: 'Lavish Surprise',
          price: 94.95,
          description:
            'Lavish Surprise is centerpiece clear glass cube vase filled with pink Asiatic lilies, yellow spray roses and limonium for filler.',
          dimensions: '10&quot; H x 10&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-119.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-119.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-119&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-119&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'B6-5126',
          name: 'The Autumn Treasures Bouquet',
          price: 89.95,
          description:
            'Mirroring the hue of a great cabernet, sipped on a cool autumn day, this elegant flower bouquet is sure to capture their heart. Rich red roses, burgundy daisies, burgundy carnations, and red Asiatic Lilies are accented with red hypericum berries, seeded eucalyptus, and glycerized oak leaf stems styled in a ruby glass vase. An impressive thank you, birthday, or Thanksgiving gift.',
          dimensions: '11"w x 13"h',
          thumbnailImage: 'https://cdn.floristone.com/small/B6-5126_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B6-5126_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B6-5126_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B6-5126&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B6-5126&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'C10-5180',
          name: 'The Thoughtful Expressions Bouquet',
          price: 89.95,
          description:
            'Brilliantly rosy in color, this fresh flower arrangement is out to have your recipient tickled pink with delight. Hot pink carnations and mini carnations start as the color base surrounded by the deeper red hues of roses, carnations, and Peruvian Lilies, accented with the lighter shade brought on by lavender button poms contrasting with assorted greens for a full and lush effect. Presented in a classic clear glass vase, this eye-catching flower bouquet is a standout thank you, thinking of you, or happy birthday gift',
          dimensions: '11"w x 14"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C10-5180_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C10-5180_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C10-5180_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C10-5180&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C10-5180&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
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
      ],
      new_baby: [
        {
          id: 'F1-116',
          name: 'Baby Boy Balloon Bouquet',
          price: 79.95,
          description:
            'Festive balloon bouquet consisting of 6 latex balloons and 2 mylar Baby Boy balloons. Balloon types may vary.',
          dimensions: '',
          thumbnailImage: 'https://cdn.floristone.com/small/fam116_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/fam116_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-116&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-116&source_id=aff&affiliateid=2026097209',
          category: 'Balloons',
        },
        {
          id: 'E8-4812',
          name: 'The White Rose Bouquet',
          price: 99.95,
          description:
            'The beauty of white roses is unchallenged. Representing innocence, their versatility makes them a favorite gift to offer congratulations for graduation, engagements, bridal showers, new baby, or even a gift of sympathy.',
          dimensions: '15"w x 19"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E8-4812_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E8-4812_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E8-4812_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E8-4812&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E8-4812&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'F1-117',
          name: 'Baby Girl Balloon Bouquet',
          price: 79.95,
          description:
            'Festive balloon bouquet consisting of 6 latex balloons and 2 mylar Baby Girl balloons. Balloon types may vary.',
          dimensions: '',
          thumbnailImage: 'https://cdn.floristone.com/small/fam117_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/fam117_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-117&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-117&source_id=aff&affiliateid=2026097209',
          category: 'Balloons',
        },
        {
          id: 'E9-4817',
          name: 'Sundance Rose Bouquet',
          price: 114.95,
          description:
            'The Rose Bouquet employs a soft assortment of roses to create a sweet and stunning arrangement. Cream, white, orange and pink roses are simply brought together in a clear glass bubble bowl vase to make an exquisite flower bouquet set to warm their heart when extending your warmest wishes for their birthday or just to say thinking of you.',
          dimensions: '12"w x 10"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E9-4817_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E9-4817_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E9-4817_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E9-4817&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E9-4817&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'F1-122',
          name: 'Precious Pink Roses',
          price: 99.95,
          description:
            'Offer your eternal love and adoration with one dozen soft pink roses arranged with baby’s breath and lush greens in a clear glass vase.',
          dimensions: '20" W x 25" H',
          thumbnailImage: 'https://cdn.floristone.com/small/F1-122_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/F1-122_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-122&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-122&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'FAA-313',
          name: 'Happiness Flower Basket',
          price: 84.95,
          description:
            "The Happiness Flower Basket brings brings happiness and joy to the lucky recipient. This centerpiece comes in a brown handled basket filled with hot pink matsumoto asters, white alstroemeria, purple standard carnations, lavender daisy pompons and baby's breath for filler.",
          dimensions: '11&quot; H x 11&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-313.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-313.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-313&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-313&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'T67-3A',
          name: 'Parisian Pinks',
          price: 114.95,
          description:
            "Named after the most romantic city in the world, this pretty rose arrangement delivers romance ever so beautifully. Light pink roses symbolize femininity, elegance and refinement, especially when they are perfectly arranged in a white French country pot. Enchanting light pink roses and spray roses arranged with delicate Queen Anne's lace and greens are delivered in an exclusive ceramic container. C'est magnifique!Color and style of container may vary.",
          dimensions: '12" h x 12 1/4" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T67-3A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T67-3A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T67-3A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T67-3A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T67-3A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'D7-4903',
          name: 'Boys Are Best! Bouquet',
          price: 109.95,
          description:
            "The Boys Are Best! Bouquet is blooming with sweet love to congratulate the new family on their darling baby boy! Lavender roses, blue iris, lavender carnations, lavender daisies, white Asiatic lilies and lush greens are beautifully arranged in a round whitewash woodchip basket. Presented with a Mylar balloon declaring, It's a Boy! this incredible flower arrangement is the perfect welcome for their new addition.",
          dimensions: '11"w x14"h',
          thumbnailImage: 'https://cdn.floristone.com/small/D7-4903_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/D7-4903_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/D7-4903_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=D7-4903&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=D7-4903&source_id=aff&affiliateid=2026097209',
          category: 'Balloons',
        },
        {
          id: 'T69-1A',
          name: 'Victorian Romance',
          price: 114.95,
          description:
            "Romance blossoms beautifully within this elegant bouquet. The serenity and innocence of cream-colored roses is in delightful juxtaposition with lavender waxflower and fresh ivy greens. It's as romantic as a stroll through the English countryside. A dozen crème roses, lavender waxflower and ivy are perfectly arranged in a glass vase.",
          dimensions: '15" h x 17" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T69-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T69-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T69-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T69-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T69-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      sympathy: [
        {
          id: 'C23-4886',
          name: 'French Garden',
          price: 89.95,
          description:
            "The French Garden employs lush, green plants to create a gift ideal for any of life's special occasions. Containing a varied assortment of green plants, this dish garden arrives presented in a basket to create a wonderful way to send your sentiments across the miles. Variety of plants and basket style will vary.",
          dimensions: '14"w x18"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C23-4886_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C23-4886_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C23-4886_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C23-4886&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C23-4886&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
        {
          id: 'T105-1A',
          name: 'Simply Elegant Spathiphyllum',
          price: 94.95,
          description:
            "Also known as the peace lily, this dark leafy plant with its delicate white blossoms makes a simply elegant gift. There's nothing small about the sentiment delivered along with this pretty plant. A brilliant green spathiphyllum is delivered in a natural wicker basket. Long live elegance!",
          dimensions: '29 1/2" h x 22" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T105-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T105-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T105-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T105-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T105-1A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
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
        {
          id: 'T152-1A',
          name: 'Here Comes The Sun',
          price: 114.95,
          description:
            "Here comes the sun and it's all bright, especially when it comes to this gorgeous bouquet. Anyone who receives this golden arrangement will definitely feel its warmth. As if green roses next to yellow sunflowers and snapdragons weren't brilliant enough, we've added white stock, green button spray chrysanthemums in a  vase.Vase may vary.",
          dimensions: '25" h x 18" h',
          thumbnailImage: 'https://cdn.floristone.com/small/T152-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T152-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T152-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T152-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T152-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T106-1A',
          name: 'Emerald Garden Basket',
          price: 94.95,
          description:
            "You don't have to follow the yellow brick road to find this emerald jewel. All kinds of gorgeous greens fill this basket that makes a perfect gift for men or women. Celebration or sympathy. Birthday or any day. So beautiful and bountiful it will deliver any message eloquently. Variety of plants and container style will vary.",
          dimensions: '17 1/4" h x 17 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T106-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T106-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T106-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T106-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T106-1A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
        {
          id: 'T106-2A',
          name: 'Stately Croton',
          price: 89.95,
          description:
            "The croton is dignified and delightful. Its glossy green leaves carry vibrant accents of red and orange, making it the perfect plant for a wide variety of locations. Easy to care for and easy to love, this is one plant that is sure to brighten everyone's day. An impressively graceful croton is delivered in an elegant burgundy footed planter. A grand gesture indeed! Container may vary",
          dimensions: '33 1/2" h x 32 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T106-2A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T106-2A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T106-2A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T106-2A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T106-2A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
        {
          id: 'T212-1A',
          name: 'Large Basket Garden',
          price: 114.95,
          description:
            "This impressive garden of indoor plants will be a warm welcome to any home or office. And you'll get glowing reviews for sending it. Variety of plants and container style will vary.",
          dimensions: '16" h x 19" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T212-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T212-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T212-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T212-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T212-1A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
        {
          id: 'T100-3A',
          name: 'Serene Retreat',
          price: 104.95,
          description:
            "A wondrous collection of assorted indoor green plants perfect for a home or office, it's a great gift for any occasion. Container and plants will vary.",
          dimensions: '15" h x 14 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T100-3A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T100-3A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T100-3A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T100-3A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T100-3A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
        {
          id: 'T104-3A',
          name: 'Amazing Arboricola',
          price: 129.95,
          description:
            'Also known as the umbrella plant due to its lovely arching leafy branches, this is an amazing gift. It can last for years and lend its graceful beauty to any home or office. Standing almost three feet tall in its olive green ceramic planter, this arboricola is a natural. Color and style of container may vary.',
          dimensions: '34 1/2" h x 27" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T104-3A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T104-3A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T104-3A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T104-3A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T104-3A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
      ],
      seasonal_spring: [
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
          id: 'T37-1A',
          name: 'Cotton Candy',
          price: 94.95,
          description:
            "What a sweet way to celebrate the arrival of sugar and spice and everything nice! This pretty arrangement will delight any new mom or mom-to-be, that's for sure! Feminine flowers fill a charming ribbon-wrapped vase. It's a beautiful thing! Pretty pink roses, spray roses and miniature carnations, white button spray chrysanthemums, lavender limonium and green pittosporum fill a spring glass vase that's wrapped with a pink satin ribbon. It's confection perfection!",
          dimensions: '13" h x 11" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T37-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T37-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T37-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T37-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T37-1A&source_id=aff&affiliateid=2026097209',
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
          id: 'C14-4851',
          name: 'Garden Walk Bouquet',
          price: 114.95,
          description:
            "The Garden Walk Bouquet is an exquisite expression of natural beauty and grace. Assorted lavender roses, rich red roses, purple stock and lush greens have a fresh look of floral elegance presented in a modern clear glass vase to create a sweet sentiment ideal to celebrate any of life's special moments.",
          dimensions: '11"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C14-4851_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C14-4851_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C14-4851_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T64-1A',
          name: 'Always on My Mind',
          price: 99.95,
          description:
            "A dozen gorgeous red roses are the perfect romantic gift to send to the one who's always on your mind and in your heart. Say I love you by sending this lovely arrangement of twelve radiant red roses and fresh greens delivered in a beautiful spring garden vase. Love always.",
          dimensions: '24" h x 20" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T64-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T64-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T64-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T64-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T64-1A&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'T49-1A',
          name: 'Steal the Show',
          price: 114.95,
          description:
            "You won't have to worry about any other bouquet upstaging this gift! At over two feet tall, this is a fabulous way to show someone how much they mean to you. Lovely lavender roses, alstroemeria, larkspur, freesia, matsumoto asters and limonium are joined by light pink snapdragons, purple monte cassino asters and statice in an exclusive lavender vase. The bouquet will definitely steal the show. You might even steal someone's heart.Container and/ or color of container may vary.",
          dimensions: '27" h x 18" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T49-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T49-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T49-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T49-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T49-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
      ],
      seasonal_summer: [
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
          id: 'FAA-121',
          name: 'Petal Splendor',
          price: 94.95,
          description:
            'Petal Splendor is a centerpiece comes in a glass tropical vasefilled with lavender snapdragons, white alstroemeria, pink standard carnations, lavender daisy pompons.',
          dimensions: '21&quot; H x 13&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-121.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-121.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-121&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-121&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'C15-5182',
          name: 'The Sweet Perfection Bouquet',
          price: 89.95,
          description:
            'As perfect as a summer day, this flower arrangement has a sweet look and style that is set to delight your recipient with each bold bloom. Bright red gerbera daisies, carnations, mini carnations, and roses catch the eye against a back drop of clean white daisies, gilly flower, and limonium, accented with lush greens. Presented in a red glass vase tied with a red and white gingham ribbon for that extra special touch, this beautiful flower bouquet is ready to celebrate a birthday, anniversary, or as a way to send your congratulations wishes.',
          dimensions: '13"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C15-5182_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C15-5182_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C15-5182_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C15-5182&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C15-5182&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T152-1A',
          name: 'Here Comes The Sun',
          price: 114.95,
          description:
            "Here comes the sun and it's all bright, especially when it comes to this gorgeous bouquet. Anyone who receives this golden arrangement will definitely feel its warmth. As if green roses next to yellow sunflowers and snapdragons weren't brilliant enough, we've added white stock, green button spray chrysanthemums in a  vase.Vase may vary.",
          dimensions: '25" h x 18" h',
          thumbnailImage: 'https://cdn.floristone.com/small/T152-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T152-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T152-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T152-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T152-1A&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T159-3A',
          name: 'Burst of Beauty Basket',
          price: 104.95,
          description:
            "A fantastic array of summer's brightest blossoms fill a charming wicker basket that can be used over and over again. It really is bursting with beauty and bounty. Light orange spray roses, hot pink dahlias, carnations and matsumoto asters, green button spray chrysanthemums are delivered in a rectangular basket.",
          dimensions: '13 1/4" h x 21" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T159-3A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T159-3A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T159-3A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T159-3A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T159-3A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
        {
          id: 'C28-4890',
          name: 'The Schefflera Arboricola',
          price: 124.95,
          description:
            'The Schefflera Arboricola, or more commonly known as a Dwarf Umbrella Tree, is a lush and vibrant way to bring nature into any space. This incredible plant displays its beautiful foliage presented in a round graphite container for a look of modern sophistication, making it an ideal plant suited to fit into any interior decor. 1 plant.',
          dimensions: 'w x 10" plant"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C28-4890_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C28-4890_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C28-4890_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C28-4890&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C28-4890&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
      ],
      seasonal_fall: [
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
          id: 'T167-1A',
          name: 'Fall Fantasia',
          price: 94.95,
          description:
            "Absolutely exquisite! This bouquet is a fall flower fantasy come true. All the richness of this colorful season is captured in a stylish glass vase. So pretty, you might have to order one for a friend and one for yourself! Beautiful orange and red roses, yellow asiatic lilies, autumn oak leaves and more are beautifully arranged in a vase. Isn't fall fantastic?",
          dimensions: '20" h x 17" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T167-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T167-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T167-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T167-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T167-1A&source_id=aff&affiliateid=2026097209',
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
          id: 'T171-1A',
          name: 'Pure Happiness',
          price: 94.95,
          description:
            "Pure happiness is what this pretty bouquet delivers – whether you're sending it for a fall birthday, Thanksgiving, thank you, or simply just because. Surely, no one can be in the presence of something so inherently happy and not smile. Sunny sunflowers, red roses and miniature carnations, bronze daisy spray chrysanthemums, large lavender monte cassino asters and autumn greens are beautifully arranged in a clear glass vase.",
          dimensions: '21 1/2" h x 19 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T171-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T171-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T171-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T171-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T171-1A&source_id=aff&affiliateid=2026097209',
          category: 'Centerpieces',
        },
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
      ],
      seasonal_winter: [
        {
          id: 'T132-1A',
          name: 'Silver Elegance Centerpiece',
          price: 89.95,
          description:
            "This silvery centerpiece is so elegant it practically speaks for itself. Perfect for a Christmas, New Year's or any other winter gala, its shimmery sophistication will light up the room. Beautiful winter white hydrangea, asiatic lilies, carnations and greens surround three exquisite silver taper candles. It's as graceful as it is grand.",
          dimensions: '18 1/2" h x 21" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T132-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T132-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T132-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T132-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T132-1A&source_id=aff&affiliateid=2026097209',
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
          id: 'B17-3603',
          name: 'WhitePoinsettia Basket (Large)',
          price: 119.95,
          description:
            'The elegant winter white poinsettia is a lovely variation to a classic holiday gift.',
          dimensions: '8" pot',
          thumbnailImage: 'https://cdn.floristone.com/small/B17-3603_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/B17-3603_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/B17-3603_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=B17-3603&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=B17-3603&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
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
      ],
      top_overall: [
        {
          id: 'F1-121',
          name: 'I Love You Balloon Bouquet',
          price: 79.95,
          description:
            'Festive balloon bouquet consisting of 6 latex balloons and 2 mylar I Love You balloons. Balloon types may vary.',
          dimensions: '',
          thumbnailImage: 'https://cdn.floristone.com/small/fam121_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/fam121_d1.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=F1-121&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=F1-121&source_id=aff&affiliateid=2026097209',
          category: 'Balloons',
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
          id: 'FAA-103',
          name: 'Fresh',
          price: 84.95,
          description:
            'Fresh is a one-sided arrangement vase arrangement that is pure, alive and fresh. Fresh comes in a slender vase and includes hot pink spray roses, montecasino and white daisy pompons.',
          dimensions: '14&quot; H x 8&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-103.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-103.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-103&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-103&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'C14-4851',
          name: 'Garden Walk Bouquet',
          price: 114.95,
          description:
            "The Garden Walk Bouquet is an exquisite expression of natural beauty and grace. Assorted lavender roses, rich red roses, purple stock and lush greens have a fresh look of floral elegance presented in a modern clear glass vase to create a sweet sentiment ideal to celebrate any of life's special moments.",
          dimensions: '11"w x 15"h',
          thumbnailImage: 'https://cdn.floristone.com/small/C14-4851_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/C14-4851_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/C14-4851_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=C14-4851&source_id=aff&affiliateid=2026097209',
          category: 'Vase Arrangements',
        },
        {
          id: 'T106-1A',
          name: 'Emerald Garden Basket',
          price: 94.95,
          description:
            "You don't have to follow the yellow brick road to find this emerald jewel. All kinds of gorgeous greens fill this basket that makes a perfect gift for men or women. Celebration or sympathy. Birthday or any day. So beautiful and bountiful it will deliver any message eloquently. Variety of plants and container style will vary.",
          dimensions: '17 1/4" h x 17 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T106-1A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T106-1A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T106-1A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T106-1A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T106-1A&source_id=aff&affiliateid=2026097209',
          category: 'Plants',
        },
        {
          id: 'FAA-129',
          name: 'Lively Flower Arrangement',
          price: 84.95,
          description:
            'Lively Flower Arrangements is a vibrant centerpiece arrangement in a clear glass cylinder vase that includes peach asiatic lilies and white alstroemeria.',
          dimensions: '12&quot; H x 11&quot; W',
          thumbnailImage: 'https://cdn.floristone.com/small/FAA-129.jpg',
          detailImage: 'https://cdn.floristone.com/large/FAA-129.jpg',
          extraLargeImage: '',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=FAA-129&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=FAA-129&source_id=aff&affiliateid=2026097209',
          category: 'Arrangements',
        },
        {
          id: 'E9-4817',
          name: 'Sundance Rose Bouquet',
          price: 114.95,
          description:
            'The Rose Bouquet employs a soft assortment of roses to create a sweet and stunning arrangement. Cream, white, orange and pink roses are simply brought together in a clear glass bubble bowl vase to make an exquisite flower bouquet set to warm their heart when extending your warmest wishes for their birthday or just to say thinking of you.',
          dimensions: '12"w x 10"h',
          thumbnailImage: 'https://cdn.floristone.com/small/E9-4817_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/E9-4817_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/E9-4817_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=E9-4817&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=E9-4817&source_id=aff&affiliateid=2026097209',
          category: 'Roses',
        },
        {
          id: 'T100-3A',
          name: 'Serene Retreat',
          price: 104.95,
          description:
            "A wondrous collection of assorted indoor green plants perfect for a home or office, it's a great gift for any occasion. Container and plants will vary.",
          dimensions: '15" h x 14 1/2" w',
          thumbnailImage: 'https://cdn.floristone.com/small/T100-3A_t1.jpg',
          detailImage: 'https://cdn.floristone.com/large/T100-3A_d1.jpg',
          extraLargeImage: 'https://cdn.floristone.com/hi-res/T100-3A_h1.jpg',
          detailUrl:
            'https://www.floristone.com/detail.cfm?dcode=T100-3A&source_id=aff&affiliateid=2026097209',
          cartUrl:
            'https://www.floristone.com/cart.cfm?dcode=T100-3A&source_id=aff&affiliateid=2026097209',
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

    var NEGATIVE_KEYWORD_RE = new RegExp(
      '\\b(' +
        NEGATIVE_KEYWORDS.map(function (kw) {
          return kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }).join('|') +
        ')\\b',
      'i'
    );

    function hasNegativeTitleKeyword(title) {
      if (!title) return false;
      var stripped = title.replace(/\b(?:memorial|funeral)\s+service\b/gi, '');
      return NEGATIVE_KEYWORD_RE.test(stripped);
    }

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
      /\b(4th of july|fourth of july|independence day|labor day|veterans day|fiesta\s+nacional|d[ií]a\s+de\s+la\s+independencia|d[ií]a\s+del\s+trabajo)\b/iu;
    var INDEPENDENCE_EMOJI_RE = /\u{1F1FA}\u{1F1F8}|[\u{1F386}\u{1F387}]/u;

    var MEMORIAL_DAY_KEYWORD_RE = /\b(memorial day)\b/i;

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

    var SYMPATHY_KEYWORD_RE = /\b(sympathy|funeral|memorial|bereavement|condolences?)\b/i;
    var GET_WELL_KEYWORD_RE = /\b(get well|speedy recovery|feel better)\b/i;
    var THANK_YOU_KEYWORD_RE = /\b(thank you)\b/i;

    var MILESTONE_KEYWORD_RE =
      /\b(graduation|baby shower|retirement|housewarming|promotion|new baby|engaged|engagement|milestone|celebration)\b/i;
    var MILESTONE_EMOJI_RE = /[\u{1F393}\u{1F476}\u{1F3E1}\u{1F37E}\u{2728}]/u;

    var ALL_KEYWORD_RES = [
      BIRTHDAY_KEYWORD_RE,
      ANNIVERSARY_KEYWORD_RE,
      VALENTINES_KEYWORD_RE,
      MOTHERS_DAY_KEYWORD_RE,
      FATHERS_DAY_KEYWORD_RE,
      THANKSGIVING_KEYWORD_RE,
      CHRISTMAS_KEYWORD_RE,
      EASTER_KEYWORD_RE,
      HALLOWEEN_KEYWORD_RE,
      INDEPENDENCE_KEYWORD_RE,
      MEMORIAL_DAY_KEYWORD_RE,
      NEW_YEAR_KEYWORD_RE,
      WOMENS_DAY_KEYWORD_RE,
      GRANDPARENTS_DAY_KEYWORD_RE,
      BOSS_DAY_KEYWORD_RE,
      HANUKKAH_KEYWORD_RE,
      SYMPATHY_KEYWORD_RE,
      GET_WELL_KEYWORD_RE,
      THANK_YOU_KEYWORD_RE,
      MILESTONE_KEYWORD_RE,
    ];

    var ALL_EMOJI_RES = [
      BIRTHDAY_EMOJI_RE,
      ANNIVERSARY_EMOJI_RE,
      VALENTINES_EMOJI_RE,
      MOTHERS_DAY_EMOJI_RE,
      FATHERS_DAY_EMOJI_RE,
      THANKSGIVING_EMOJI_RE,
      CHRISTMAS_EMOJI_RE,
      EASTER_EMOJI_RE,
      HALLOWEEN_EMOJI_RE,
      INDEPENDENCE_EMOJI_RE,
      WOMENS_DAY_EMOJI_RE,
      GRANDPARENTS_DAY_EMOJI_RE,
      BOSS_DAY_EMOJI_RE,
      HANUKKAH_EMOJI_RE,
      MILESTONE_EMOJI_RE,
    ];

    function buildCombinedPrefilterRegex(regexList, baseFlags) {
      var sources = [];
      var needsUnicode = false;
      for (var i = 0; i < regexList.length; i++) {
        var src = regexList[i].source;
        sources.push('(?:' + src + ')');
        if (/\\u\{|\\p\{|[\uD800-\uDFFF]/.test(src)) {
          needsUnicode = true;
        }
      }
      var flags = baseFlags || 'i';
      if (needsUnicode && flags.indexOf('u') === -1) {
        flags += 'u';
      }
      return new RegExp(sources.join('|'), flags);
    }

    function buildCombinedEmojiPrefilterRegex(regexList) {
      var charClassParts = [];
      var fallbackParts = [];
      for (var i = 0; i < regexList.length; i++) {
        var src = regexList[i].source;
        if (
          src.charAt(0) === '[' &&
          src.charAt(src.length - 1) === ']' &&
          src.indexOf(']') === src.length - 1
        ) {
          charClassParts.push(src.slice(1, -1));
        } else {
          fallbackParts.push('(?:' + src + ')');
        }
      }
      if (charClassParts.length > 0) {
        fallbackParts.unshift('[' + charClassParts.join('') + ']');
      }
      return new RegExp(fallbackParts.join('|'), 'u');
    }

    var CELEBRATION_KEYWORD_PREFILTER_RE = buildCombinedPrefilterRegex(ALL_KEYWORD_RES, 'i');
    var CELEBRATION_EMOJI_PREFILTER_RE = buildCombinedEmojiPrefilterRegex(ALL_EMOJI_RES);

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
      memorial_day: 'patriotic',
      new_year: 'new_year',
      womens_day: 'everyday',
      grandparents_day: 'everyday',
      boss_day: 'everyday',
      hanukkah: 'hanukkah',
      sympathy: 'sympathy',
      get_well: 'get_well',
      thank_you: 'thank_you',
      milestone: 'everyday',
      everyday: 'everyday',
    };

    var SYMPATHY_SUBTYPE_RE = SYMPATHY_KEYWORD_RE;
    var GET_WELL_SUBTYPE_RE = GET_WELL_KEYWORD_RE;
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
    var NON_NAME_CHARS_RE = new RegExp('[^' + NAME_CHARS + ']', 'g');

    function cleanAndValidateName(raw) {
      if (!raw) return null;
      var cleaned = raw
        .replace(ZERO_WIDTH_RE, '')
        .replace(EMOJI_STRIP_RE, ' ')
        .replace(/[’`]/g, "'")
        .replace(NON_NAME_CHARS_RE, '')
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
        /^(.*?)(?:'s)\s+(?:(?:\d+(?:st|nd|rd|th)?\s+)?(?:birthday|bday|b-day|anniversary|wedding|celebration|party|baby shower|baby|shower|graduation|retirement|promotion|housewarming|milestone|funeral|memorial|sympathy))/i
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

      var sensitiveForMatch = cleanLine.match(
        /(?:sympathy|funeral|memorial|bereavement|condolences?|get well|speedy recovery|feel better|thank you)(?:\s+(?:visit|service|dinner|lunch|note|card|gift|basket|flowers|support))?\s+(?:for|to|of)\s+([^\n]+)/i
      );
      if (sensitiveForMatch && sensitiveForMatch[1]) {
        var candSens = sensitiveForMatch[1].split(
          /\s+(?:organized|hosted|planned|at|in|on|from)\s+|\s*[(,;]/i
        )[0];
        var vSens = cleanAndValidateName(candSens);
        if (vSens) return vSens;
      }

      var sensitiveLeadingMatch = cleanLine.match(
        /^(?:get\s+well(?:\s+soon)?|feel\s+better(?:\s+soon)?|speedy\s+recovery|thank\s+you)\s*[,:–—-]?\s+([^!?.~*]+)/i
      );
      if (sensitiveLeadingMatch && sensitiveLeadingMatch[1]) {
        var candLead = sensitiveLeadingMatch[1].split(
          /\s+(?:organized|hosted|planned|at|in|on|from)\s+|\s*[(,;]/i
        )[0];
        var vLead = cleanAndValidateName(candLead);
        if (vLead) return vLead;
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
        !/(?:birthday|bday|b-day|anniversary|celebration|party|milestone|event|dinner|lunch|location|reserved|table|budget|cake|drinks|wear|quad|cumplea[nñ]os|anniversaire|anivers[aá]rio|compleanno|geburtstag|sympathy|funeral|memorial|bereavement|condolences?|get well|feel better|thank you|recovery)/i.test(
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

      if (
        !CELEBRATION_KEYWORD_PREFILTER_RE.test(combined) &&
        !CELEBRATION_EMOJI_PREFILTER_RE.test(combined)
      ) {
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

      var hasExplicitBirthdayTitle =
        BIRTHDAY_KEYWORD_RE.test(safeTitle) || BIRTHDAY_EMOJI_RE.test(safeTitle);
      var hasExplicitAnniversaryTitle =
        ANNIVERSARY_KEYWORD_RE.test(safeTitle) || ANNIVERSARY_EMOJI_RE.test(safeTitle);

      if (hasExplicitBirthdayTitle) {
        celebrationType = 'birthday';
        var kwBT = safeTitle.match(BIRTHDAY_KEYWORD_RE);
        var emBT = safeTitle.match(BIRTHDAY_EMOJI_RE);
        matchedKeyword = kwBT ? kwBT[0] : emBT ? emBT[0] : 'birthday';
      } else if (hasExplicitAnniversaryTitle) {
        celebrationType = 'anniversary';
        var kwAT = safeTitle.match(ANNIVERSARY_KEYWORD_RE);
        var emAT = safeTitle.match(ANNIVERSARY_EMOJI_RE);
        matchedKeyword = kwAT ? kwAT[0] : emAT ? emAT[0] : 'anniversary';
      } else if (hasNegativeTitleKeyword(safeTitle)) {
        return {
          isCelebration: false,
          celebrationType: null,
          recipientName: null,
          confidenceScore: 0,
        };
      } else if (BIRTHDAY_KEYWORD_RE.test(combined) || BIRTHDAY_EMOJI_RE.test(combined)) {
        celebrationType = 'birthday';
        var kwB = combined.match(BIRTHDAY_KEYWORD_RE);
        var emB = combined.match(BIRTHDAY_EMOJI_RE);
        matchedKeyword = kwB ? kwB[0] : emB ? emB[0] : 'birthday';
      } else if (ANNIVERSARY_KEYWORD_RE.test(combined) || ANNIVERSARY_EMOJI_RE.test(combined)) {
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
      } else if (MEMORIAL_DAY_KEYWORD_RE.test(combined)) {
        celebrationType = 'memorial_day';
        matchedKeyword = 'Memorial Day';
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
      } else if (SYMPATHY_KEYWORD_RE.test(combined)) {
        celebrationType = 'sympathy';
        var kwS = combined.match(SYMPATHY_KEYWORD_RE);
        matchedKeyword = kwS ? kwS[0] : 'sympathy';
        baseConfidence = 0.85;
      } else if (GET_WELL_KEYWORD_RE.test(combined)) {
        celebrationType = 'get_well';
        var kwGW = combined.match(GET_WELL_KEYWORD_RE);
        matchedKeyword = kwGW ? kwGW[0] : 'get well';
        baseConfidence = 0.85;
      } else if (THANK_YOU_KEYWORD_RE.test(combined)) {
        celebrationType = 'thank_you';
        var kwTY = combined.match(THANK_YOU_KEYWORD_RE);
        matchedKeyword = kwTY ? kwTY[0] : 'thank you';
        baseConfidence = 0.85;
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

    function getSeasonKeyForDate(referenceDate) {
      var date =
        referenceDate instanceof Date
          ? referenceDate
          : referenceDate !== undefined && referenceDate !== null
            ? new Date(referenceDate)
            : new Date();
      if (isNaN(date.getTime())) {
        date = new Date();
      }
      var month = date.getUTCMonth() + 1;
      if (month === 11 || month === 12) return 'seasonal_winter';
      if (month >= 3 && month <= 5) return 'seasonal_spring';
      if (month >= 6 && month <= 8) return 'seasonal_summer';
      if (month >= 9 && month <= 10) return 'seasonal_fall';
      return 'top_overall';
    }

    function getBestsellers(occasion, limit, referenceDate) {
      var occ = (occasion || 'everyday').toLowerCase().trim();
      var lim = typeof limit === 'number' && limit > 0 ? limit : 5;
      if (occ === 'top_overall' || occ === 'holiday') {
        var seasonKey = getSeasonKeyForDate(referenceDate);
        var seasonalList =
          CATALOG_BY_OCCASION[seasonKey] ||
          CATALOG_BY_OCCASION['top_overall'] ||
          CATALOG_BY_OCCASION['everyday'] ||
          [];
        return seasonalList.slice(0, lim).map(normalizeCatalogItem);
      }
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

    function isPlaceholderAffiliateId(value) {
      if (typeof value !== 'string') return true;
      var trimmed = value.trim();
      if (!trimmed) return true;
      return PLACEHOLDER_AFFILIATE_IDS.indexOf(trimmed.toLowerCase()) !== -1;
    }

    function resolveInjectedPartnerAffiliateId(partner, overrides, explicitAffiliateId) {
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
      ];
      for (var i = 0; i < candidates.length; i++) {
        if (typeof candidates[i] === 'string') {
          var trimmed = candidates[i].trim();
          if (trimmed && !isPlaceholderAffiliateId(trimmed)) {
            return trimmed;
          }
        }
      }
      return '';
    }

    function resolvePartnerAffiliateId(partner, overrides, explicitAffiliateId) {
      if (!partner) return '';
      var injected = resolveInjectedPartnerAffiliateId(partner, overrides, explicitAffiliateId);
      if (injected) return injected;
      if (typeof partner.defaultAffiliateId === 'string') {
        var defaultTrimmed = partner.defaultAffiliateId.trim();
        if (defaultTrimmed && !isPlaceholderAffiliateId(defaultTrimmed)) {
          return defaultTrimmed;
        }
      }
      return '';
    }

    function isPartnerEnabled(partner, overrides, explicitAffiliateId) {
      if (!partner) return false;
      if (
        !partner.affiliateUrlTemplate ||
        !/^https:\/\//i.test(String(partner.affiliateUrlTemplate).trim())
      ) {
        return false;
      }
      if (partner.active && partner.verified) {
        return Boolean(resolvePartnerAffiliateId(partner, overrides, explicitAffiliateId));
      }
      if (partner.category === 'digital_gift_card') {
        return Boolean(resolveInjectedPartnerAffiliateId(partner, overrides, explicitAffiliateId));
      }
      return false;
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
        if (isNA) {
          if (a.category !== b.category) {
            return a.category === 'flowers' ? -1 : 1;
          }
          return 0;
        }
        var aGlobalCard = a.category === 'digital_gift_card' && a.isGlobal ? 0 : 1;
        var bGlobalCard = b.category === 'digital_gift_card' && b.isGlobal ? 0 : 1;
        if (aGlobalCard !== bGlobalCard) return aGlobalCard - bGlobalCard;
        if (a.category !== b.category) {
          return a.category === 'flowers' ? -1 : 1;
        }
        return 0;
      });
    }

    var WEEKDAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var MONTH_NAMES_SHORT = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];

    function padTwoDigits(n) {
      return n < 10 ? '0' + n : String(n);
    }

    function parseLocalCalendarDate(value) {
      if (value === null || value === undefined || value === '') return null;
      if (value instanceof Date) {
        if (isNaN(value.getTime())) return null;
        return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 12, 0, 0);
      }
      var str = String(value).trim();
      if (!str) return null;
      var isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/);
      if (isoMatch) {
        var year = parseInt(isoMatch[1], 10);
        var month = parseInt(isoMatch[2], 10);
        var day = parseInt(isoMatch[3], 10);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
          var candidate = new Date(year, month - 1, day, 12, 0, 0);
          if (
            candidate.getFullYear() === year &&
            candidate.getMonth() === month - 1 &&
            candidate.getDate() === day
          ) {
            return candidate;
          }
        }
        return null;
      }
      var parsed = new Date(str);
      if (isNaN(parsed.getTime())) return null;
      return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 12, 0, 0);
    }

    function formatDeliveryDateIso(value) {
      var d = parseLocalCalendarDate(value);
      if (!d) return '';
      return (
        d.getFullYear() + '-' + padTwoDigits(d.getMonth() + 1) + '-' + padTwoDigits(d.getDate())
      );
    }

    function evaluateDeliveryPolicy(options) {
      options = options || {};
      var region = detectUserRegion(options.region || options.locale);
      var isNA = isNorthAmericaRegion(region);

      var nowInput = options.now;
      var nowDate =
        nowInput instanceof Date && !isNaN(nowInput.getTime())
          ? nowInput
          : nowInput !== undefined && nowInput !== null && nowInput !== ''
            ? new Date(nowInput)
            : new Date();
      if (isNaN(nowDate.getTime())) {
        nowDate = new Date();
      }

      var eventDateObj = parseLocalCalendarDate(options.eventDate);
      var eventDateIso = eventDateObj
        ? eventDateObj.getFullYear() +
          '-' +
          padTwoDigits(eventDateObj.getMonth() + 1) +
          '-' +
          padTwoDigits(eventDateObj.getDate())
        : '';
      var formattedDate = eventDateObj
        ? WEEKDAY_NAMES_SHORT[eventDateObj.getDay()] +
          ', ' +
          MONTH_NAMES_SHORT[eventDateObj.getMonth()] +
          ' ' +
          eventDateObj.getDate()
        : '';
      var dayOfWeek = eventDateObj ? eventDateObj.getDay() : null;

      var daysUntil = null;
      if (eventDateObj) {
        var eventUtc = Date.UTC(
          eventDateObj.getFullYear(),
          eventDateObj.getMonth(),
          eventDateObj.getDate()
        );
        var nowUtc = Date.UTC(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
        daysUntil = Math.round((eventUtc - nowUtc) / 86400000);
      }

      var cutoffHour = null;
      var cutoffTimeLabel = null;
      if (dayOfWeek !== null) {
        if (dayOfWeek >= 1 && dayOfWeek <= 5) {
          cutoffHour = 15;
          cutoffTimeLabel = '3:00 PM';
        } else if (dayOfWeek === 6) {
          cutoffHour = 14;
          cutoffTimeLabel = '2:00 PM';
        }
      }

      var cutoffStatus = 'unknown';
      var isSameDayAvailable = null;
      var isPastCutoff = false;
      var cutoffNotice =
        'Same-day delivery available Mon–Fri before 3:00 PM & Sat before 2:00 PM recipient time';

      if (eventDateObj && daysUntil !== null) {
        if (daysUntil < 0) {
          cutoffStatus = 'past';
          isSameDayAvailable = false;
          isPastCutoff = true;
          cutoffNotice =
            'Scheduled for ' +
            formattedDate +
            ' · Event date passed — next-day flower delivery or instant digital gift cards available';
        } else if (daysUntil === 0) {
          if (dayOfWeek === 0) {
            cutoffStatus = 'sunday_closed';
            isSameDayAvailable = false;
            isPastCutoff = true;
            cutoffNotice =
              'Scheduled for ' +
              formattedDate +
              ' (Today) · Most local florists are closed Sundays — next available delivery is Monday';
          } else {
            var nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
            var cutoffMinutes = cutoffHour * 60;
            if (nowMinutes < cutoffMinutes) {
              cutoffStatus = 'same_day_open';
              isSameDayAvailable = true;
              isPastCutoff = false;
              cutoffNotice =
                'Scheduled for ' +
                formattedDate +
                ' · Order before ' +
                cutoffTimeLabel +
                ' recipient time for same-day delivery';
            } else {
              cutoffStatus = 'same_day_missed';
              isSameDayAvailable = false;
              isPastCutoff = true;
              var nextDayGuidance =
                dayOfWeek === 6
                  ? 'next available delivery is Monday'
                  : 'order now for next-day delivery';
              cutoffNotice =
                'Scheduled for ' +
                formattedDate +
                ' · Past ' +
                cutoffTimeLabel +
                ' cutoff — ' +
                nextDayGuidance;
            }
          }
        } else {
          var daysLabel = daysUntil === 1 ? 'in 1 day' : 'in ' + daysUntil + ' days';
          if (dayOfWeek === 0) {
            cutoffStatus = 'scheduled_sunday';
            isSameDayAvailable = false;
            isPastCutoff = false;
            cutoffNotice =
              'Scheduled for ' +
              formattedDate +
              ' (' +
              daysLabel +
              ') · Sunday florist delivery is limited; schedule for Saturday or Monday';
          } else {
            cutoffStatus = 'scheduled_open';
            isSameDayAvailable = true;
            isPastCutoff = false;
            cutoffNotice =
              'Scheduled for ' +
              formattedDate +
              ' (' +
              daysLabel +
              ') · Scheduled delivery open (same-day cutoff ' +
              cutoffTimeLabel +
              ' recipient time)';
          }
        }
      }

      var scopeAndFeeNotice = isNA
        ? 'US & Canada local florist delivery · Service fee applies at checkout'
        : 'US & Canada local florist delivery only · Service fee applies at checkout';

      var recommendDigitalGiftCard = !isNA || isPastCutoff;
      var digitalFallbackCta = !isNA
        ? 'Delivering outside US or Canada? Switch to digital gift cards'
        : isPastCutoff
          ? 'Need a gift today? Switch to instant digital gift cards'
          : 'Delivering outside US or Canada? Switch to digital gift cards';

      return {
        region: region,
        isNorthAmerica: isNA,
        regionScope: 'US and Canada',
        regionScopeShort: 'US & Canada',
        serviceFeeDisclosure: 'Service fee applies at checkout',
        scopeAndFeeNotice: scopeAndFeeNotice,
        eventDate: eventDateIso,
        formattedDate: formattedDate,
        dayOfWeek: dayOfWeek,
        daysUntil: daysUntil,
        cutoffHour: cutoffHour,
        cutoffTimeLabel: cutoffTimeLabel,
        cutoffStatus: cutoffStatus,
        cutoffNotice: cutoffNotice,
        isSameDayAvailable: isSameDayAvailable,
        isPastCutoff: isPastCutoff,
        recommendDigitalGiftCard: recommendDigitalGiftCard,
        digitalFallbackCta: digitalFallbackCta,
      };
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
        prioritizeDigitalGiftCards: !isNA && digitalGiftCards.length > 0,
        digitalGiftCards: digitalGiftCards,
        floralPartners: floralPartners,
        floralAvailableInRegion: isNA,
        floralNotice: isNA
          ? 'Hand-delivered across the US & Canada • Starting at $79.95'
          : digitalGiftCards.length > 0
            ? 'US & Canada delivery only • Global digital gift cards recommended for your region'
            : 'US & Canada delivery only • Flowers are hand-delivered across the US & Canada',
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
      var deliveryDateIso = formatDeliveryDateIso(opts.deliveryDate);
      if (deliveryDateIso) {
        url += '&delivery_date=' + encodeURIComponent(deliveryDateIso);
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
        var deliveryDateIso = formatDeliveryDateIso(options.deliveryDate);
        if (deliveryDateIso && !/delivery_date=/i.test(baseUrl)) {
          baseUrl += '&delivery_date=' + encodeURIComponent(deliveryDateIso);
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
      var isFloristCode = /^(?:[BC]\d+|F1-[A-Z0-9]+)/i.test(code);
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

    function buildGiftUrl(
      brandIdOrCode,
      amount,
      subId,
      recipientName,
      affiliateId,
      surface,
      deliveryContext
    ) {
      if (!brandIdOrCode) return '';
      var deliveryDate =
        deliveryContext && typeof deliveryContext === 'object'
          ? deliveryContext.deliveryDate || deliveryContext.eventDate
          : deliveryContext;
      var partner = getPartnerById(brandIdOrCode);
      if (partner) {
        return normalizeHttpsUrl(
          buildPartnerUrl(brandIdOrCode, {
            amount: amount,
            subId: subId,
            recipientName: recipientName,
            affiliateId: affiliateId,
            surface: surface || 'direct',
            deliveryDate: deliveryDate,
          })
        );
      }

      var code = String(brandIdOrCode).trim();
      var isFloristCode = /^(?:[BC]\d+|F1-[A-Z0-9]+)/i.test(code);
      var isKnownItem = !!findFloristItemById(code);

      if (isFloristCode || isKnownItem) {
        return normalizeHttpsUrl(
          getFloristOneCartUrl(code, {
            affiliateId: affiliateId,
            subId: subId,
            surface: surface,
            deliveryDate: deliveryDate,
          })
        );
      }

      return '';
    }

    var TAG_BLOCK_DETECT_RE = /<!--\s*autogifter:start\s*-->[\s\S]*?<!--\s*autogifter:end\s*-->/i;
    var TAG_BLOCK_STRIP_RE = /<!--\s*autogifter:start\s*-->[\s\S]*?<!--\s*autogifter:end\s*-->/gi;
    var LEGACY_NOTE_PATTERNS_LOWER = [
      '<!-- autogifter:start -->',
      '💬 suggested greeting:',
      '🎁 instant digital gift cards',
      '🌍 global digital gift cards',
      '🌸 floristone flower delivery',
      'top 5 hand-delivered flower bouquets',
      'http://www.floristone.com',
      'https://www.floristone.com',
      'floristone.com/index.cfm',
      'floristone.com/cart.cfm',
      'floristone.com/detail.cfm',
      'or gift card brands:',
      '🔔 reminder',
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      '____________________',
      '--------------------',
    ];

    function cleanExistingNotes(existingNotes) {
      if (!existingNotes) return '';
      var notes = String(existingNotes);

      // 1. Check if structured HTML comment delimiters are present
      if (notes.indexOf('<!--') !== -1 && TAG_BLOCK_DETECT_RE.test(notes)) {
        notes = notes.replace(TAG_BLOCK_STRIP_RE, '');
        return notes.replace(/\n{3,}/g, '\n\n').trim();
      }

      // 2. Fallback legacy stripping for un-tagged previous versions
      var lowerNotes = notes.toLowerCase();
      var earliestIdx = -1;
      for (var i = 0; i < LEGACY_NOTE_PATTERNS_LOWER.length; i++) {
        var idx = lowerNotes.indexOf(LEGACY_NOTE_PATTERNS_LOWER[i]);
        if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
          earliestIdx = idx;
        }
      }
      if (earliestIdx !== -1) {
        notes = notes.slice(0, earliestIdx);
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
          ? '(US & Canada delivery • Starting at $79.95)\n'
          : '(US & Canada delivery only • Starting at $79.95)\n'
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
        memorial_day: {
          warm:
            'Thinking of you this Memorial Day, ' +
            name +
            '. Wishing you a peaceful day of remembrance and gratitude. 🇺🇸',
          fun: 'Wishing you a meaningful and peaceful Memorial Day weekend, ' + name + '. 🇺🇸',
          formal:
            'Wishing you a peaceful and reflective Memorial Day, ' +
            name +
            ', as we honor and remember those who served.',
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
        sympathy: {
          warm: {
            friend:
              'Thinking of you during this difficult time, ' +
              name +
              '. Sending my deepest condolences and warmest thoughts. 🤍',
            family:
              'Holding you close in my heart during this difficult time, ' +
              name +
              '. Sending love, strength, and deepest sympathy. 🤍',
            partner:
              'I am here for you every step of the way, ' +
              name +
              '. Sending you comfort, love, and gentle thoughts today. 🤍',
            colleague:
              'So sorry for your loss, ' +
              name +
              '. Keeping you and your family in my thoughts during this difficult time. 🤍',
            client:
              'Please accept my heartfelt sympathy during this difficult time, ' +
              name +
              '. Thinking of you and your loved ones. 🤍',
          },
          fun: {
            friend:
              'Sending you comfort, peace, and heartfelt sympathy, ' +
              name +
              '. Keeping you and your loved ones in my thoughts. 🤍',
            family:
              'Sending gentle thoughts and quiet comfort to you and the family, ' +
              name +
              '. You are in my heart. 🤍',
            partner:
              'Thinking of you with love and quiet comfort today, ' +
              name +
              '. I am always right here beside you. 🤍',
            colleague:
              'Sending warm thoughts and sincere condolences to you and your loved ones, ' +
              name +
              '. 🤍',
            client:
              'Wishing you peace, strength, and comfort in the days ahead, ' +
              name +
              '. Please accept my deepest sympathy. 🤍',
          },
          formal: {
            friend:
              'Please accept my sincerest condolences, ' +
              name +
              '. Wishing you strength, peace, and comfort during this difficult time.',
            family:
              'Please accept my deepest sympathy on your loss, ' +
              name +
              '. Wishing you and your family peace and solace.',
            partner:
              'My deepest condolences, ' +
              name +
              '. Wishing you quiet strength and comfort in the days ahead.',
            colleague:
              'Please accept my sincere condolences on your loss, ' +
              name +
              '. Wishing you and your family comfort and peace.',
            client:
              'Please accept our deepest condolences during this time of loss, ' +
              name +
              '. Our thoughts are with you and your family.',
          },
        },
        get_well: {
          warm: {
            friend:
              'Wishing you a smooth and speedy recovery, ' +
              name +
              '! 💐 Thinking of you and hoping you feel much better soon.',
            family:
              'Sending lots of love and healing thoughts your way, ' +
              name +
              '! 💐 Rest up and feel better soon.',
            partner:
              'Take all the rest you need, ' +
              name +
              '. 💐 Sending you love and wishing you a gentle, speedy recovery.',
            colleague:
              'Wishing you a speedy recovery, ' +
              name +
              '! 💐 Take good care of yourself and feel better soon.',
            client:
              'Wishing you a swift and comfortable recovery, ' +
              name +
              '. 💐 Sending warm thoughts your way.',
          },
          fun: {
            friend:
              'Sending sunshine and good healing vibes your way, ' +
              name +
              "! 💐 Hope you're back on your feet in no time.",
            family:
              'Rest up and let everyone pamper you, ' +
              name +
              '! 💐 Wishing you a quick and cozy recovery.',
            partner:
              "Doctor's orders: extra rest and zero chores, " +
              name +
              '! 💐 Hope you feel much better very soon.',
            colleague:
              "Hope you're feeling 100% again soon, " +
              name +
              '! 💐 Take it easy and get plenty of rest.',
            client:
              'Sending bright, encouraging thoughts for a quick recovery, ' +
              name +
              '! 💐 Wishing you better days ahead.',
          },
          formal: {
            friend:
              'Wishing you a swift and full recovery, ' +
              name +
              '. Please take good care of yourself.',
            family: 'Sending warm wishes for your health and a smooth recovery, ' + name + '.',
            partner: 'Wishing you comfort, rest, and a speedy return to good health, ' + name + '.',
            colleague:
              'Wishing you a smooth and speedy recovery, ' +
              name +
              '. Take all the time you need to rest.',
            client:
              'Wishing you a swift and complete recovery, ' +
              name +
              '. Sending our warmest regards for your health.',
          },
        },
        thank_you: {
          warm: {
            friend:
              'Thank you so much, ' +
              name +
              '! 🙏 I truly appreciate your kindness and everything you do.',
            family:
              'Thank you from the bottom of my heart, ' +
              name +
              '! 🙏 So grateful for your love and generosity.',
            partner:
              'Thank you for being so thoughtful and wonderful, ' +
              name +
              '! 🙏 I appreciate you more than words can say.',
            colleague:
              'Thank you so much for your help and support, ' +
              name +
              '! 🙏 Truly appreciate working with you.',
            client:
              'Thank you for your trust and continued partnership, ' +
              name +
              '! 🙏 We truly appreciate you.',
          },
          fun: {
            friend:
              "You're the best, " +
              name +
              '! 🙏 Huge thank you for coming through—I appreciate you!',
            family: 'Big thanks to you, ' + name + "! 🙏 Don't know what I'd do without you!",
            partner:
              'Huge thank you, ' +
              name +
              '! 🙏 You always make everything brighter—so grateful for you!',
            colleague:
              'Major shoutout and thank you, ' + name + '! 🙏 Really appreciate all your help!',
            client:
              'A big thank you from all of us, ' +
              name +
              '! 🙏 We truly appreciate working together!',
          },
          formal: {
            friend:
              'Please accept my sincere thanks, ' +
              name +
              '. Your thoughtfulness is deeply appreciated.',
            family: 'Thank you sincerely for your generosity and kindness, ' + name + '.',
            partner: 'Thank you deeply for your support and thoughtfulness, ' + name + '.',
            colleague:
              'Thank you very much for your assistance and collaboration, ' +
              name +
              '. It is sincerely appreciated.',
            client:
              'Thank you for your valued partnership and support, ' +
              name +
              '. We sincerely appreciate your trust.',
          },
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
        case 'memorial_day':
          return '🇺🇸';
        case 'sympathy':
          return '🤍';
        case 'get_well':
          return '💐';
        case 'thank_you':
          return '🙏';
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
      formatDeliveryDateIso: formatDeliveryDateIso,
      evaluateDeliveryPolicy: evaluateDeliveryPolicy,
      buildFloristCartUrl: buildFloristCartUrl,
      buildPartnerUrl: buildPartnerUrl,
      classifyEvent: classifyEvent,
      cleanAndValidateName: cleanAndValidateName,
      extractRecipientName: extractRecipientName,
      extractRecipientNameFromLine: extractRecipientNameFromLine,
      getSeasonKeyForDate: getSeasonKeyForDate,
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
