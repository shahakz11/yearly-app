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
    // prettier-ignore
    var PLACEHOLDER_AFFILIATE_IDS = ['autogifter-20','yearly_gc_partner','yearlygifts-20','yearly_impact_sbux','yearly_cj_dd','yearly_goody_partner'];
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

    // prettier-ignore
    var PARTNER_REGISTRY = [
      {id:'giftcards_com',aliases:['giftcards','universal_egift'],name:'Giftcards.com eGift',category:'digital_gift_card',subcategory:'Multi-Brand eGift',tagline:'Instant digital gift cards for 200+ top brands worldwide',logoEmoji:'🎁',primaryColor:'#0F766E',network:'giftcards_com',affiliateIdEnvKey:'GIFTCARDS_COM_AFFILIATE_ID',defaultAffiliateId:'',verified:false,active:false,supportsAddresslessLink:false,supportsRecipientChoice:false,supportedAmounts:[15,25,50,100],defaultAmount:25,minPrice:15,supportedRegions:['GLOBAL','US','CA','GB','EU','AU'],isGlobal:true,regionLabel:'Global Digital Delivery',unsupported:false,affiliateUrlTemplate:'https://www.giftcards.com/?amount={amount}&partnerId={affiliateId}&subId={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}'},
      {id:'amazon_egift',aliases:['amazon'],name:'Amazon eGift Card',category:'digital_gift_card',subcategory:'Everything & Global',tagline:'Instant email delivery for millions of items',logoEmoji:'📦',primaryColor:'#FF9900',network:'amazon_associates',affiliateIdEnvKey:'AMAZON_ASSOCIATES_TAG',defaultAffiliateId:'',verified:false,active:false,supportsAddresslessLink:false,supportsRecipientChoice:false,supportedAmounts:[15,25,50,100],defaultAmount:25,minPrice:15,supportedRegions:['GLOBAL','US','CA','GB','DE','FR','JP','AU'],isGlobal:true,regionLabel:'Global Digital Delivery',unsupported:false,directUrlTemplate:'https://www.amazon.com/dp/B07PCMWTSG?amount={amount}',affiliateUrlTemplate:'https://www.amazon.com/dp/B07PCMWTSG?amount={amount}&tag={affiliateId}&ascsubtag={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}'},
      {id:'starbucks_egift',aliases:['starbucks'],name:'Starbucks eGift',category:'digital_gift_card',subcategory:'Coffee & Treats',tagline:'Treat them to their favorite coffee or pastry instantly',logoEmoji:'☕',primaryColor:'#006241',network:'impact',affiliateIdEnvKey:'IMPACT_PARTNER_ID',defaultAffiliateId:'',verified:false,active:false,supportsAddresslessLink:false,supportsRecipientChoice:false,supportedAmounts:[15,25,50,100],defaultAmount:15,minPrice:15,supportedRegions:['GLOBAL','US','CA','GB','EU'],isGlobal:true,regionLabel:'Global Digital Delivery',unsupported:true,unsupportedReason:'Pending verified affiliate network deep-link template',directUrlTemplate:'https://www.starbucks.com/gift?amount={amount}',affiliateUrlTemplate:''},
      {id:'doordash_egift',aliases:['doordash'],name:'DoorDash eGift',category:'digital_gift_card',subcategory:'Food Delivery',tagline:'Dinner on you from thousands of local restaurants',logoEmoji:'🍔',primaryColor:'#FF3008',network:'cj_affiliate',affiliateIdEnvKey:'CJ_PUBLISHER_ID',defaultAffiliateId:'',verified:false,active:false,supportsAddresslessLink:false,supportsRecipientChoice:false,supportedAmounts:[15,25,50,100],defaultAmount:25,minPrice:15,supportedRegions:['US','CA','AU'],isGlobal:false,regionLabel:'US, CA & AU Digital',unsupported:true,unsupportedReason:'Pending verified affiliate network deep-link template',directUrlTemplate:'https://www.doordash.com/gift-cards/?amount={amount}',affiliateUrlTemplate:''},
      {id:'target_egift',aliases:['target'],name:'Target eGift',category:'digital_gift_card',subcategory:'Retail & Home',tagline:'Pending verified affiliate network onboarding',logoEmoji:'🎯',primaryColor:'#CC0000',network:'impact',affiliateIdEnvKey:'TARGET_IMPACT_PARTNER_ID',defaultAffiliateId:'',verified:false,active:false,supportsAddresslessLink:false,supportsRecipientChoice:false,supportedAmounts:[15,25,50,100],defaultAmount:25,minPrice:15,supportedRegions:['US'],isGlobal:false,regionLabel:'US Only',unsupported:true,unsupportedReason:'Pending verified affiliate network deep-link template',directUrlTemplate:'https://www.target.com/c/gift-cards/-/N-5xsxu?amount={amount}',affiliateUrlTemplate:''},
      {id:'goody',aliases:['addressless','gift_link','goody_gift'],name:'Goody Gift Link',category:'addressless_gift',subcategory:'No Address Needed',tagline:'Recipient enters their own address and can swap their gift',logoEmoji:'🎁',primaryColor:'#E11D48',network:'goody',affiliateIdEnvKey:'GOODY_PARTNER_ID',defaultAffiliateId:'',verified:false,active:false,supportsAddresslessLink:true,supportsRecipientChoice:true,supportedAmounts:[25,50,75,100],defaultAmount:50,minPrice:25,supportedRegions:['GLOBAL','US','CA'],isGlobal:true,regionLabel:'No Address Needed',unsupported:false,affiliateUrlTemplate:'https://www.ongoody.com/?amount={amount}&occasion={occasion}&partner={affiliateId}&sub_id={subId}&utm_source=yearly&utm_medium=affiliate&utm_campaign={surface}'},
      {id:'floristone',aliases:['flowers','florist'],name:'FloristOne Flowers',category:'flowers',subcategory:'Hand-Delivered Bouquets',tagline:'Same-day local florist delivery across the US & Canada',logoEmoji:'💐',primaryColor:'#E11D48',network:'floristone',affiliateIdEnvKey:'FLORISTONE_AFFILIATE_ID',defaultAffiliateId:FLORIST_ONE_AFFILIATE_ID,verified:true,active:true,supportsAddresslessLink:false,supportsRecipientChoice:false,supportedAmounts:[79.95,89.95,99.95,114.95],defaultAmount:79.95,minPrice:79.95,supportedRegions:['US','CA'],isGlobal:false,regionLabel:'US & Canada Delivery',unsupported:false,affiliateUrlTemplate:'https://www.floristone.com/cart.cfm?dcode={code}&source_id=aff&affiliateid={affiliateId}&sub_id={subId}',browseUrlTemplate:'https://www.floristone.com/index.cfm?source_id=aff&affiliateid={affiliateId}&sub_id={subId}'},
    ];

    // prettier-ignore
    var CATALOG_PRODUCTS = {"B23-4966":{"id":"B23-4966","name":"The Always True Bouquet","price":89.95,"description":"The Always True Bouquet is blooming with sunlit color and gorgeous grace to create a stunning gift for any of life's special moments. Brilliant orange roses, spray roses and tulips are simply stunning arranged amongst hot pink mini carnations, purple tulips, dark pink Asiatic lilies and lush greens. Presented in a designer rectangular clear glass vase, this fresh flower arrangement will make that perfect impression when sent in honor of a birthday, anniversary or as a way to express your thanks and gratitude.","thumbnailImage":"https://cdn.floristone.com/small/B23-4966_t1.jpg","detailImage":"https://cdn.floristone.com/large/B23-4966_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","yellow","orange","purple"],"stemTypes":["roses","lilies","carnations","tulips"],"vaseIncluded":true,"petSafe":false},"E8-4810":{"id":"E8-4810","name":"The Graceful Grandeur Rose Bouquet","price":99.95,"description":"The Graceful Grandeur Rose Bouquet offers your special recipient a bright assortment of roses to bring them joy with its exquisite beauty. Cream, orange, hot pink, coral and light pink roses are accented with lush greens and gorgeously arranged within a clear glass vase to create a lovely way to send your love, say thank you or even to extend your happy birthday wishes.","thumbnailImage":"https://cdn.floristone.com/small/E8-4810_t1.jpg","detailImage":"https://cdn.floristone.com/large/E8-4810_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["pink","white","orange"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"T10-1A":{"id":"T10-1A","name":"Roman Holiday","price":149.95,"description":"Want to know the true meaning of a Roman Holiday? If you ask us, it's really a romance holiday where true love blossoms! In this case, it's presented gorgeously. Beautiful dark pink hydrangea, red and lavender roses, carnations in dark purple and lavender, hot pink freesia and lavender phlox are perfectly arranged in a simply lovely cylinder vase.","thumbnailImage":"https://cdn.floristone.com/small/T10-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T10-1A_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["pink","red","purple"],"stemTypes":["roses","carnations","hydrangea"],"vaseIncluded":true,"petSafe":false},"C10-5180":{"id":"C10-5180","name":"The Thoughtful Expressions Bouquet","price":89.95,"description":"Brilliantly rosy in color, this fresh flower arrangement is out to have your recipient tickled pink with delight. Hot pink carnations and mini carnations start as the color base surrounded by the deeper red hues of roses, carnations, and Peruvian Lilies, accented with the lighter shade brought on by lavender button poms contrasting with assorted greens for a full and lush effect. Presented in a classic clear glass vase, this eye-catching flower bouquet is a standout thank you, thinking of you, or happy birthday gift","thumbnailImage":"https://cdn.floristone.com/small/C10-5180_t1.jpg","detailImage":"https://cdn.floristone.com/large/C10-5180_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","red","purple"],"stemTypes":["roses","lilies","carnations","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"T21-1A":{"id":"T21-1A","name":"Dazzling Day Bouquet","price":104.95,"description":"Dazzle someone on their special day with a balloon-festooned bouquet. Delightful blossoms and a shiny birthday balloon are sure to make their day! Pink roses, yellow gerberas and daisy spray chrysanthemums, dark pink alstroemeria, light yellow carnations, light pink matsumoto asters and miniature carnations are a mere sampling of what's included in this dazzling gift. When you add the stylish vase and super happy balloon, this gift will surely rise above all expectations!","thumbnailImage":"https://cdn.floristone.com/small/T21-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T21-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","yellow"],"stemTypes":["roses","lilies","daisies","carnations","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"F1-120":{"id":"F1-120","name":"Happy Birthday Balloon Bouquet","price":79.95,"description":"Festive balloon bouquet consisting of 6 latex balloons and 2 mylar Happy Birthday balloons. Balloon types may vary.","thumbnailImage":"https://cdn.floristone.com/small/fam120_t1.jpg","detailImage":"https://cdn.floristone.com/large/fam120_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["mixed"],"stemTypes":["balloons"],"vaseIncluded":false,"petSafe":true},"T8-1A":{"id":"T8-1A","name":"Always a Lady","price":149.95,"description":"A gift like this one is always appreciated. An eye-catching display of roses and lilies is perfectly arranged in a feminine vase which makes a beautiful and lasting impression. Elegant white roses and sweet pink asiatic lilies are hand-arranged with greens. It's the perfect way to show you love her always and forever.","thumbnailImage":"https://cdn.floristone.com/small/T8-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T8-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","white"],"stemTypes":["roses","lilies"],"vaseIncluded":true,"petSafe":false},"T100-3A":{"id":"T100-3A","name":"Serene Retreat","price":104.95,"description":"A wondrous collection of assorted indoor green plants perfect for a home or office, it's a great gift for any occasion. Container and plants will vary.","thumbnailImage":"https://cdn.floristone.com/small/T100-3A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T100-3A_d1.jpg","category":"Plants","floralCategory":"plant","colors":["green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"T65-1A":{"id":"T65-1A","name":"Never Let Go","price":159.95,"description":"Let someone special know how much their love means to you by sending them this truly original arrangement. A vision in red with lavender accents, this beautiful gift is a poignant way to celebrate love that endures. 24 pretty red roses with lavender waxflower and greens are delivered in a stunning ruby red cube vase.","thumbnailImage":"https://cdn.floristone.com/small/T65-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T65-1A_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["red","purple"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"B08":{"id":"B08","name":"Pink Posh Bouquet","price":89.95,"description":"The Pink Posh Bouquet is chic and pink to help you celebrate life's most treasured moments in style! Hot pink roses are bright and beautiful arranged amongst pink Asiatic Lilies, pink stock, green button poms, bupleurum and lush greens to create that perfect gift of flowers. Presented in a clear glass vase, this blushing fresh flower arrangement is ready to send your sweetest wishes in honor of a birthday, an anniversary, or as a way to express your thanks and gratitude.","thumbnailImage":"https://cdn.floristone.com/small/B08_t1.jpg","detailImage":"https://cdn.floristone.com/large/B08_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","green"],"stemTypes":["roses","lilies","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"E7-4808":{"id":"E7-4808","name":"The Yellow Rose Bouquet","price":99.95,"description":"Sunny yellow roses are a cheery and wonderful gift. Celebrate a birthday, anniversary, graduation or any occasion with this lively bouquet arranged with seeded eucalyptus in a clear glass vase.","thumbnailImage":"https://cdn.floristone.com/small/E7-4808_t1.jpg","detailImage":"https://cdn.floristone.com/large/E7-4808_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["yellow"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":false},"E9-4817":{"id":"E9-4817","name":"Sundance Rose Bouquet","price":114.95,"description":"The Rose Bouquet employs a soft assortment of roses to create a sweet and stunning arrangement. Cream, white, orange and pink roses are simply brought together in a clear glass bubble bowl vase to make an exquisite flower bouquet set to warm their heart when extending your warmest wishes for their birthday or just to say thinking of you.","thumbnailImage":"https://cdn.floristone.com/small/E9-4817_t1.jpg","detailImage":"https://cdn.floristone.com/large/E9-4817_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["pink","white","orange"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"B20-4970":{"id":"B20-4970","name":"The Tranquil Bouquet","price":89.95,"description":"This bouquet blooms with a sweet sophistication and style to bring a calming grace to any event or occasion. Hot pink and pink roses are brought together with purple, lavender and fuchsia stock stems accented with pink Peruvian lilies and lush greens to create a simply stunning flower arrangement. Presented in a clear glass bubble bowl vase, this exquisite fresh flower bouquet will make an excellent birthday, anniversary or sympathy gift.","thumbnailImage":"https://cdn.floristone.com/small/B20-4970_t1.jpg","detailImage":"https://cdn.floristone.com/large/B20-4970_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["pink","purple"],"stemTypes":["roses","lilies"],"vaseIncluded":true,"petSafe":false},"B21-4969":{"id":"B21-4969","name":"Pure Perfection Bouquet","price":94.95,"description":"The Pure Perfection Bouquet exudes a bright beauty and bold sophistication to send your sweetest wishes to friends and family near and far. Hot pink roses, carnations, mini carnations and gerbera daisies are accented with brilliant blue iris and lush greens to create a fascinating flower arrangement. Presented in a clear glass cylinder vase lined with a ti leaf green material to give it an elegant and finished look, this gorgeous bouquet is set to make that perfect impression in honor of a birthday, anniversary, or as a way to express your congratulations or thank you sentiments.","thumbnailImage":"https://cdn.floristone.com/small/B21-4969_t1.jpg","detailImage":"https://cdn.floristone.com/large/B21-4969_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["pink","blue","green"],"stemTypes":["roses","daisies","carnations","iris"],"vaseIncluded":true,"petSafe":false},"F1-119":{"id":"F1-119","name":"Happy Anniversary Balloon Bouquet","price":79.95,"description":"Festive balloon bouquet consisting of 6 latex balloons and 2 mylar Happy Anniversary balloons. Balloon types may vary.","thumbnailImage":"https://cdn.floristone.com/small/fam119_t1.jpg","detailImage":"https://cdn.floristone.com/large/fam119_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["mixed"],"stemTypes":["balloons"],"vaseIncluded":false,"petSafe":true},"F1-600":{"id":"F1-600","name":"Three Dozen Red Roses","price":269.95,"description":"Three dozen premium, long-stemmed red roses is more than a thoughtful gesture. This stunning bouquet creates a memory that lasts a lifetime! Leave them awestruck and ensure you are always remembered.","thumbnailImage":"https://cdn.floristone.com/small/F1-600_t1.jpg","detailImage":"https://cdn.floristone.com/large/F1-600_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["red"],"stemTypes":["roses"],"vaseIncluded":false,"petSafe":true},"B11":{"id":"B11","name":"High Style Bouquet","price":99.95,"description":"The High Style Bouquet is on-trend and ready to wow your special recipient with it's mix of bold and beautiful blooms! Rich red roses, Stargazer Lilies, pink Peruvian Lilies, burgundy mini carnations, pink statice, and lush greens are arranged to perfection by our floral professionals to create a gift of flowers that is set to impress. Presented in a clear glass vase, this fresh flower bouquet is a wonderful way to express your happy anniversary, happy birthday, or thinking of you wishes.","thumbnailImage":"https://cdn.floristone.com/small/B11_t1.jpg","detailImage":"https://cdn.floristone.com/large/B11_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","red"],"stemTypes":["roses","lilies","carnations"],"vaseIncluded":true,"petSafe":false},"T9-2A":{"id":"T9-2A","name":"Delicate Dozen","price":114.95,"description":"As soft and delicate as the first blush of love, this rose bouquet carries a lot of romance. Gorgeous sweet pink roses arranged in a clear glass vase sends such a beautiful message of love, it just might leave you and your love blushing.","thumbnailImage":"https://cdn.floristone.com/small/T9-2A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T9-2A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"E4-4822":{"id":"E4-4822","name":"The Simply Enchanting Rose Bouquet","price":89.95,"description":"The Simply Enchanting Rose Bouquet brings together lush red roses to make a lasting impression. Gorgeous red roses are simply accented with a variety of fresh greens and perfectly situated in a classic clear glass vase to create a flower bouquet that conveys your hearts deepest desires for love and romance. Arrangement includes 6 stems. Approx. 15H x 12W.","thumbnailImage":"https://cdn.floristone.com/small/E4-4822_t1.jpg","detailImage":"https://cdn.floristone.com/large/E4-4822_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["red"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"B19-4387":{"id":"B19-4387","name":"The True Romance Rose Bouquet","price":99.95,"description":"The True Romance Rose Bouquet is the perfect expression of love and passion. A bright burst of color, this bouquet combines red, pink and fuchsia roses, accented with beautiful greens and seated in a clear glass vase, to create a truly romantic representation of your love.","thumbnailImage":"https://cdn.floristone.com/small/B19-4387_t1.jpg","detailImage":"https://cdn.floristone.com/large/B19-4387_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["pink","red"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"T61-1A":{"id":"T61-1A","name":"My Perfect Love","price":199.95,"description":"When it comes to romance, the red rose rules! And when it comes to delivering romance in a big way, two dozen gorgeous red roses are a brilliant choice. Twenty-four stunning red roses are arranged with greenery and delivered in a feminine vase.","thumbnailImage":"https://cdn.floristone.com/small/T61-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T61-1A_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["red"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"C13-5166":{"id":"C13-5166","name":"The Blushing Beauty Bouquet","price":89.95,"description":"Melt their heart with sun-crushed blooms blossoming with an array of color and light your recipient won't soon forget. Coral and hot pink gerbera daisies captivate the eye surrounded by pink Peruvian Lilies, pink and hot pink gilly flower, pale pink carnations and mini carnations, and lush greens situated beautifully in a modern clear glass vase. A simply wonderful way to send your warmest wishes in honor of their birthday, as a thank you or get well gift, or to shower them with your love and affection!","thumbnailImage":"https://cdn.floristone.com/small/C13-5166_t1.jpg","detailImage":"https://cdn.floristone.com/large/C13-5166_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink"],"stemTypes":["lilies","daisies","carnations"],"vaseIncluded":true,"petSafe":false},"E2-4305":{"id":"E2-4305","name":"The Red Rose Bouquet","price":99.95,"description":"Nothing speaks of love so much as a bouquet of beautiful red roses. Arranged with seeded eucalyptus in a classic glass vase, this bouquet is a gift to her heart from yours.","thumbnailImage":"https://cdn.floristone.com/small/E2-4305_t1.jpg","detailImage":"https://cdn.floristone.com/large/E2-4305_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["red"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":false},"F1-121":{"id":"F1-121","name":"I Love You Balloon Bouquet","price":79.95,"description":"Festive balloon bouquet consisting of 6 latex balloons and 2 mylar I Love You balloons. Balloon types may vary.","thumbnailImage":"https://cdn.floristone.com/small/fam121_t1.jpg","detailImage":"https://cdn.floristone.com/large/fam121_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["mixed"],"stemTypes":["balloons"],"vaseIncluded":false,"petSafe":true},"T9-3A":{"id":"T9-3A","name":"Madly in Love","price":209.95,"description":"If you're crazy about someone and not afraid to show it, this bright jewel-toned arrangement is the perfect way to express your love. Lavender, red and hot pink roses along with coral and red spray roses arranged in a red-hot cube vase are an absolutely beautiful way to get your message across.","thumbnailImage":"https://cdn.floristone.com/small/T9-3A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T9-3A_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["pink","red","purple"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"E4-4819":{"id":"E4-4819","name":"The Blooming Masterpiece Rose Bouquet","price":99.95,"description":"The Blooming Masterpiece Rose Bouquet is a classic expression of love and sweet affection! A dozen red roses arrive accented with lush greens, all beautifully arranged in a clear glass vase. Approximately 17H x 14W.","thumbnailImage":"https://cdn.floristone.com/small/E4-4819_t1.jpg","detailImage":"https://cdn.floristone.com/large/E4-4819_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["red"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"T154-1A":{"id":"T154-1A","name":"Glorious Day","price":119.95,"description":"Some people like their lemonade yellow, while others prefer pink. Guess what? This glorious arrangement caters to both! Pretty pink and lemon yellow blossoms are served up gloriously in a vase. Yellow and light pink roses, pink spray roses and fresh greenery are delivered in a stylish vase.","thumbnailImage":"https://cdn.floristone.com/small/T154-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T154-1A_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["pink","yellow"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"T132-1A":{"id":"T132-1A","name":"Silver Elegance Centerpiece","price":89.95,"description":"This silvery centerpiece is so elegant it practically speaks for itself. Perfect for a Christmas, New Year's or any other winter gala, its shimmery sophistication will light up the room. Beautiful winter white hydrangea, asiatic lilies, carnations and greens surround three exquisite silver taper candles. It's as graceful as it is grand.","thumbnailImage":"https://cdn.floristone.com/small/T132-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T132-1A_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["white"],"stemTypes":["lilies","carnations","hydrangea"],"vaseIncluded":false,"petSafe":false},"B10-5139":{"id":"B10-5139","name":"The Christmas Coziness  Basket","price":94.95,"description":"Adding warmth and a homespun look to your Christmas décor, this fresh and fragrant floral arrangement is a wonderful way to bring color and life to any corner of the home. An assortment of Christmas greens and variegated holly are arranged to perfection in a rectangular stained woodchip basket, accented with clusters of red berries, natural pinecones, and a festive red plaid ribbon. A wonderful holiday gift for your relatives, neighbors, or friends throughout the yuletide season ahead","thumbnailImage":"https://cdn.floristone.com/small/B10-5139_t1.jpg","detailImage":"https://cdn.floristone.com/large/B10-5139_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["red"],"stemTypes":["mixed"],"vaseIncluded":false,"petSafe":false},"B13-3602":{"id":"B13-3602","name":"Red Poinsettia Basket (Large)","price":119.95,"description":"The traditional holiday blooming plant, a Christmas Poinsettia, with its dark leaves and deep red flowers is the perfect gift for family and friends.","thumbnailImage":"https://cdn.floristone.com/small/B11-3602_t1.jpg","detailImage":"https://cdn.floristone.com/large/B11-3602_d1.jpg","category":"Plants","floralCategory":"plant","colors":["red","green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"B12-5135":{"id":"B12-5135","name":"The Winter Wishes Basket","price":94.95,"description":"Taking traditional Christmas colors and turning up the volume to create a bright and brilliant arrangement, this fresh flower bouquet is ready to bring holiday joy to even the darkest corner of your recipient's home. Rich red roses and red carnations are accented with green hypericum berries, green button poms, clusters of shining red glass holiday balls, and an assortment of fragrant Christmas greens. Arranged to perfection in a white wash woodchip basket, this gift of flowers is ready to make a splash as a centerpiece, or when placed on the buffet table or side counter for their holiday gathering.","thumbnailImage":"https://cdn.floristone.com/small/B12-5135_t1.jpg","detailImage":"https://cdn.floristone.com/large/B12-5135_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["red","white","green"],"stemTypes":["roses","carnations","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"B13-3601":{"id":"B13-3601","name":"Red Poinsettia Basket (Small)","price":94.95,"description":"The traditional holiday blooming plant, a Christmas Poinsettia, with its dark leaves and deep red flowers is the perfect gift for family and friends.","thumbnailImage":"https://cdn.floristone.com/small/B11-3601_t1.jpg","detailImage":"https://cdn.floristone.com/large/B11-3601_d1.jpg","category":"Plants","floralCategory":"plant","colors":["red","green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"B30-4340":{"id":"B30-4340","name":"The Justice Basket","price":89.95,"description":"The Justice Basket is a perfect display of patriotic beauty. Red spray roses, carnations and miniature carnations are accented with a spray of white standard daisies presented in a whitewash basket gorgeously accented with a blue designer ribbon to create a floral arrangement that will do your heartfelt sentiment justice.","thumbnailImage":"https://cdn.floristone.com/small/B30-4340_t1.jpg","detailImage":"https://cdn.floristone.com/large/B30-4340_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["red","white","blue"],"stemTypes":["roses","daisies","carnations"],"vaseIncluded":false,"petSafe":false},"B30-4341":{"id":"B30-4341","name":"The Independence Bouquet","price":89.95,"description":"The Independence Bouquet will dazzle your recipient this Summer just in time for the exciting celebration that the Fourth of July brings. Brilliant red roses and white Asiatic lilies are subtly accented with Queen Anne's Lace and a sheer blue ribbon all perfectly presented in a clear glass bubble bowl creating a gorgeous gift that will make their holiday complete.","thumbnailImage":"https://cdn.floristone.com/small/B30-4341_t1.jpg","detailImage":"https://cdn.floristone.com/large/B30-4341_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["red","white","blue"],"stemTypes":["roses","lilies"],"vaseIncluded":true,"petSafe":false},"B30-4433":{"id":"B30-4433","name":"The American Glory Bouquet","price":89.95,"description":"The American Glory Bouquet bursts with patriotic pride and heartfelt beauty. Blue delphinium, bright red carnations and mini carnations and brilliant white Asiatic lilies create a spectacular display arranged amongst American Flags in a round whitewash basket, creating a lovely way to celebrate this coming July 4th holiday.","thumbnailImage":"https://cdn.floristone.com/small/B30-4433_t1.jpg","detailImage":"https://cdn.floristone.com/large/B30-4433_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["red","white","blue"],"stemTypes":["lilies","carnations"],"vaseIncluded":false,"petSafe":false},"B30-4434":{"id":"B30-4434","name":"The Unity Bouquet","price":89.95,"description":"The Unity Bouquet sparks the hearts of all Americans with its patriotic beauty and dazzling color. Bright red roses mingle with blue iris arranged amongst white Peruvian lilies and assorted greens. Accented with two American Flags and a red, white and blue ribbon, this stunning bouquet arrives arranged in a clear glass vase to create a gorgeous way to celebrate our Independence Day.","thumbnailImage":"https://cdn.floristone.com/small/B30-4434_t1.jpg","detailImage":"https://cdn.floristone.com/large/B30-4434_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["red","white","blue"],"stemTypes":["roses","lilies","iris"],"vaseIncluded":true,"petSafe":false},"T163-2A":{"id":"T163-2A","name":"America the Beautiful","price":89.95,"description":"This patriotic arrangement is such a stunning way to honor the courage, the character, the people and the places in this country we call home. Red roses and carnations, white asiatic lilies and alstroemeria, blue statice and an American flag fill an exclusive blue glass cube. It's certain to be appreciated from sea to shining sea.","thumbnailImage":"https://cdn.floristone.com/small/T163-2A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T163-2A_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["red","white","blue"],"stemTypes":["roses","lilies","carnations"],"vaseIncluded":true,"petSafe":false},"B2-4957":{"id":"B2-4957","name":"The Harvest Heartstrings Bouquet","price":89.95,"description":"The Harvest Heartstrings Bouquet brings sunlit autumn beauty straight to their door. Unforgettable mini sunflowers catch the eye at every turn surrounded by yellow Asiatic lilies, red dianthus, orange spray roses and lush greens to create a stunning fresh flower arrangement. Presented in a clear glass gathered square vase and accented throughout with red glycerized oak leaves, this flower bouquet is set to make an excellent birthday, thank you, get well or Thanksgiving gift.","thumbnailImage":"https://cdn.floristone.com/small/B2-4957_t1.jpg","detailImage":"https://cdn.floristone.com/large/B2-4957_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["red","yellow","orange"],"stemTypes":["roses","lilies","carnations","sunflowers"],"vaseIncluded":true,"petSafe":false},"T171-1A":{"id":"T171-1A","name":"Pure Happiness","price":94.95,"description":"Pure happiness is what this pretty bouquet delivers – whether you're sending it for a fall birthday, Thanksgiving, thank you, or simply just because. Surely, no one can be in the presence of something so inherently happy and not smile. Sunny sunflowers, red roses and miniature carnations, bronze daisy spray chrysanthemums, large lavender monte cassino asters and autumn greens are beautifully arranged in a clear glass vase.","thumbnailImage":"https://cdn.floristone.com/small/T171-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T171-1A_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["red","yellow","orange","purple"],"stemTypes":["roses","daisies","carnations","sunflowers","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"B4-5128":{"id":"B4-5128","name":"The Autumn Roads Bouquet","price":89.95,"description":"Leading to a journey full of crisp fresh air and harvest sunlight, this stunning fall bouquet weaves together the fabric of this festive season. Bronze chrysanthemums, orange Peruvian Lilies, and butterscotch daisies blend together to create a warm and inviting bouquet accented with lush greens and dried wheat stems to give it a homespun, natural look. Presented in classic clear glass vase tied with a copper satin ribbon at the neck, this autumn flower arrangement is set to create a memorable thank you, thinking of you, or Thanksgiving gift.","thumbnailImage":"https://cdn.floristone.com/small/B4-5128_t1.jpg","detailImage":"https://cdn.floristone.com/large/B4-5128_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["yellow","orange"],"stemTypes":["lilies","daisies","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"T167-1A":{"id":"T167-1A","name":"Fall Fantasia","price":94.95,"description":"Absolutely exquisite! This bouquet is a fall flower fantasy come true. All the richness of this colorful season is captured in a stylish glass vase. So pretty, you might have to order one for a friend and one for yourself! Beautiful orange and red roses, yellow asiatic lilies, autumn oak leaves and more are beautifully arranged in a vase. Isn't fall fantastic?","thumbnailImage":"https://cdn.floristone.com/small/T167-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T167-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["red","yellow","orange"],"stemTypes":["roses","lilies"],"vaseIncluded":true,"petSafe":false},"B6-5126":{"id":"B6-5126","name":"The Autumn Treasures Bouquet","price":89.95,"description":"Mirroring the hue of a great cabernet, sipped on a cool autumn day, this elegant flower bouquet is sure to capture their heart. Rich red roses, burgundy daisies, burgundy carnations, and red Asiatic Lilies are accented with red hypericum berries, seeded eucalyptus, and glycerized oak leaf stems styled in a ruby glass vase. An impressive thank you, birthday, or Thanksgiving gift.","thumbnailImage":"https://cdn.floristone.com/small/B6-5126_t1.jpg","detailImage":"https://cdn.floristone.com/large/B6-5126_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["red","orange"],"stemTypes":["roses","lilies","daisies","carnations"],"vaseIncluded":true,"petSafe":false},"B21-5145":{"id":"B21-5145","name":"The Blushing Invitations Bouquet","price":89.95,"description":"Exuding a special charm, with a casual fresh-from-the-garden look, this gorgeous spring bouquet is the perfect way to delight your recipient in honor of any of life's most treasured moments. Peach gerbera daisies are soft and sophisticated surrounded by pink roses, pink snapdragons, pink mini carnations, purple liatris, and lush greens arranged with an artist's eye in a gathered square clear glass vase. A wonderful way to celebrate a spring birthday, Mother's Day, or to express your thanks and gratitude.","thumbnailImage":"https://cdn.floristone.com/small/B21-5145_t1.jpg","detailImage":"https://cdn.floristone.com/large/B21-5145_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","orange","purple"],"stemTypes":["roses","daisies","carnations","snapdragons"],"vaseIncluded":true,"petSafe":false},"C9-5162":{"id":"C9-5162","name":"The Light of My Life Bouquet","price":94.95,"description":"They always brighten your day and now it's time to return the favor. Send light and love with this gorgeous flower arrangement, bringing together orange Asiatic Lilies, fuchsia carnations, and red Peruvian Lilies, beautifully accented with lavender button poms and lush greens in a classic clear glass vase. A warm and sunny way to express your appreciation for your recipient's place in your life, this flower bouquet is that perfect birthday, anniversary, or thank you gift!","thumbnailImage":"https://cdn.floristone.com/small/C9-5162_t1.jpg","detailImage":"https://cdn.floristone.com/large/C9-5162_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","red","yellow","orange","purple"],"stemTypes":["lilies","carnations","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"T49-1A":{"id":"T49-1A","name":"Steal the Show","price":114.95,"description":"You won't have to worry about any other bouquet upstaging this gift! At over two feet tall, this is a fabulous way to show someone how much they mean to you. Lovely lavender roses, alstroemeria, larkspur, freesia, matsumoto asters and limonium are joined by light pink snapdragons, purple monte cassino asters and statice in an exclusive lavender vase. The bouquet will definitely steal the show. You might even steal someone's heart.Container and/ or color of container may vary.","thumbnailImage":"https://cdn.floristone.com/small/T49-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T49-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","purple"],"stemTypes":["roses","lilies","snapdragons"],"vaseIncluded":true,"petSafe":false},"B21-5205":{"id":"B21-5205","name":"The Spring Sunshine Bouquet","price":89.95,"description":"Ready to wake your recipient up to the arrival of the spring season with a bright array of sun crushed blooms, this vibrant flower bouquet exudes fun and beauty to their day. A bold rush of yellow, this flower arrangement brings together roses, daisies, gerbera daisies, and solidago accented with red and yellow tulips, lush greens, and tropical leaves. Arranged beautifully in a clear glass cubed vase to give it a modern trend forward look they will adore, this spring flower bouquet is ready to celebrate a birthday, Mother's Day, or Easter in blooming style.","thumbnailImage":"https://cdn.floristone.com/small/B21-5205_t1.jpg","detailImage":"https://cdn.floristone.com/large/B21-5205_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["red","yellow"],"stemTypes":["roses","daisies","tulips"],"vaseIncluded":true,"petSafe":false},"FAA-121":{"id":"FAA-121","name":"Petal Splendor","price":94.95,"description":"Petal Splendor is a centerpiece comes in a glass tropical vasefilled with lavender snapdragons, white alstroemeria, pink standard carnations, lavender daisy pompons.","thumbnailImage":"https://cdn.floristone.com/small/FAA-121.jpg","detailImage":"https://cdn.floristone.com/large/FAA-121.jpg","category":"Arrangements","floralCategory":"bouquet","colors":["pink","white","purple"],"stemTypes":["lilies","daisies","carnations","chrysanthemums","snapdragons"],"vaseIncluded":false,"petSafe":false},"B2-5123":{"id":"B2-5123","name":"The Vibrant Views Bouquet","price":89.95,"description":"Blooming with a vibrant light that can't be denied, this brilliant fall flower bouquet is ready to lift any mood and raise any spirit throughout the autumn months ahead. Swirling orange roses, orange spray roses, and star-shaped peach Asiatic Lilies are surrounded with the eye-catching textures of yellow solidago, bittersweet stems, aralia leaves and lush greens with brilliant yellow gourd accents tucked in a just the right spot, all beautifully arranged in an orange ceramic cylinder vase. A wonderful fall birthday, get well, thank you, or happy harvest gift!","thumbnailImage":"https://cdn.floristone.com/small/B2-5123_t1.jpg","detailImage":"https://cdn.floristone.com/large/B2-5123_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["yellow","orange"],"stemTypes":["roses","lilies"],"vaseIncluded":true,"petSafe":false},"B19-5143":{"id":"B19-5143","name":"Peace & Light Hanukkah Bouquet","price":104.95,"description":"A soft, charming, and stylish flower bouquet, this arrangement exudes warmth and light in celebration of Hanukkah helping you celebrate with those recipient's close to your heart. Clouds of blue hydrangea standout amongst the clean white of roses, carnations, and Peruvian Lilies accented with lush greens while seated in a modern blue glass cubed vase. A memorable way to spread peace, light, and love throughout the this festive holiday season!","thumbnailImage":"https://cdn.floristone.com/small/B19-5143_t1.jpg","detailImage":"https://cdn.floristone.com/large/B19-5143_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["white","blue"],"stemTypes":["roses","lilies","carnations","hydrangea"],"vaseIncluded":true,"petSafe":false},"FAA-107":{"id":"FAA-107","name":"Calming Breeze","price":89.95,"description":"Calm, soothing serenity is what this Calming Breeze blows in. This centerpiece is an all around arrangement made in a 5&quot;x5&quot;x5&quot; glass cube vase filled with white hydrangea, stems white Roses, stems blue Delphinium, stems green Hypericum.","thumbnailImage":"https://cdn.floristone.com/small/FAA-107.jpg","detailImage":"https://cdn.floristone.com/large/FAA-107.jpg","category":"Arrangements","floralCategory":"bouquet","colors":["white","blue","green"],"stemTypes":["roses","hydrangea"],"vaseIncluded":true,"petSafe":false},"T132-2A":{"id":"T132-2A","name":"Elegant Evening","price":89.95,"description":"When the occasion requires elegance, you need look no further than this fabulous bouquet that's all dressed up in winter whites and silver. Stunning white roses, carnations and chrysanthemums are exquisitely arranged with silver painted salal stems in a silvery, satiny cylinder vase. The evening and the arrangement will be ones to remember!","thumbnailImage":"https://cdn.floristone.com/small/T132-2A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T132-2A_d1.jpg","category":"One Sided Arrangements","floralCategory":"bouquet","colors":["white"],"stemTypes":["roses","carnations","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"C4-5157":{"id":"C4-5157","name":"The Uplifting Moments Basket","price":89.95,"description":"Arranged just for you to send to your recipient to boost their mood, celebrate a moment, or to simply say hello, this sunlit flower bouquet is an unforgettable gift. Carnations, button poms, and solidago shed light on any situation mingling with white Asiatic Lilies and lush greens arranged beautifully in a rectangular woodchip basket to give it a natural backdrop in which to truly shine. A wonderful thank you, get well, or thinking of you gift!","thumbnailImage":"https://cdn.floristone.com/small/C4-5157_t1.jpg","detailImage":"https://cdn.floristone.com/large/C4-5157_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["white","yellow"],"stemTypes":["lilies","carnations","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"T55-3A":{"id":"T55-3A","name":"Isle of White","price":89.95,"description":"Like a vacation for the senses, this lovely bouquet delivers an oasis of beauty and elegance. Soothing, serene and very special. Crème roses, white asiatic lilies and stock stem are incredibly arranged in a bubble vase. When it comes to bouquets, this is definitely the right way to do white.","thumbnailImage":"https://cdn.floristone.com/small/T55-3A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T55-3A_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["white"],"stemTypes":["roses","lilies"],"vaseIncluded":true,"petSafe":false},"FAA-103":{"id":"FAA-103","name":"Fresh","price":84.95,"description":"Fresh is a one-sided arrangement vase arrangement that is pure, alive and fresh. Fresh comes in a slender vase and includes hot pink spray roses, montecasino and white daisy pompons.","thumbnailImage":"https://cdn.floristone.com/small/FAA-103.jpg","detailImage":"https://cdn.floristone.com/large/FAA-103.jpg","category":"Arrangements","floralCategory":"bouquet","colors":["pink","white"],"stemTypes":["roses","daisies","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"T37-1A":{"id":"T37-1A","name":"Cotton Candy","price":94.95,"description":"What a sweet way to celebrate the arrival of sugar and spice and everything nice! This pretty arrangement will delight any new mom or mom-to-be, that's for sure! Feminine flowers fill a charming ribbon-wrapped vase. It's a beautiful thing! Pretty pink roses, spray roses and miniature carnations, white button spray chrysanthemums, lavender limonium and green pittosporum fill a spring glass vase that's wrapped with a pink satin ribbon. It's confection perfection!","thumbnailImage":"https://cdn.floristone.com/small/T37-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T37-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","white","purple","green"],"stemTypes":["roses","carnations","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"T106-1A":{"id":"T106-1A","name":"Emerald Garden Basket","price":94.95,"description":"You don't have to follow the yellow brick road to find this emerald jewel. All kinds of gorgeous greens fill this basket that makes a perfect gift for men or women. Celebration or sympathy. Birthday or any day. So beautiful and bountiful it will deliver any message eloquently. Variety of plants and container style will vary.","thumbnailImage":"https://cdn.floristone.com/small/T106-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T106-1A_d1.jpg","category":"Plants","floralCategory":"plant","colors":["yellow","green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"T212-1A":{"id":"T212-1A","name":"Large Basket Garden","price":114.95,"description":"This impressive garden of indoor plants will be a warm welcome to any home or office. And you'll get glowing reviews for sending it. Variety of plants and container style will vary.","thumbnailImage":"https://cdn.floristone.com/small/T212-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T212-1A_d1.jpg","category":"Plants","floralCategory":"plant","colors":["green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"FAA-129":{"id":"FAA-129","name":"Lively Flower Arrangement","price":84.95,"description":"Lively Flower Arrangements is a vibrant centerpiece arrangement in a clear glass cylinder vase that includes peach asiatic lilies and white alstroemeria.","thumbnailImage":"https://cdn.floristone.com/small/FAA-129.jpg","detailImage":"https://cdn.floristone.com/large/FAA-129.jpg","category":"Arrangements","floralCategory":"bouquet","colors":["white","orange"],"stemTypes":["lilies"],"vaseIncluded":true,"petSafe":false},"FAA-109":{"id":"FAA-109","name":"Lily Surprise","price":94.95,"description":"Lily Surprise is an centerpiece, all around arrangement, in a clear glass cylinder vase that includes orange Asiatic Lilies, yellow Roses, green Kermit Pompons, purple statice for filler. The orange Asiatic lilies make this arrangement pop!","thumbnailImage":"https://cdn.floristone.com/small/FAA-109.jpg","detailImage":"https://cdn.floristone.com/large/FAA-109.jpg","category":"Arrangements","floralCategory":"bouquet","colors":["yellow","orange","purple","green"],"stemTypes":["roses","lilies","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"FAA-311":{"id":"FAA-311","name":"Splendid","price":84.95,"description":"Splendid is centerpiece arrangement in whitewash handled basket to with yellow roses, pink spray roses, white daisy pompons, yellow cushion pompons, purple statice, lavender montecasino and lavender waxflower for filler.","thumbnailImage":"https://cdn.floristone.com/small/FAA-311.jpg","detailImage":"https://cdn.floristone.com/large/FAA-311.jpg","category":"Arrangements","floralCategory":"basket","colors":["pink","white","yellow","purple"],"stemTypes":["roses","daisies","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"T104-3A":{"id":"T104-3A","name":"Amazing Arboricola","price":129.95,"description":"Also known as the umbrella plant due to its lovely arching leafy branches, this is an amazing gift. It can last for years and lend its graceful beauty to any home or office. Standing almost three feet tall in its olive green ceramic planter, this arboricola is a natural. Color and style of container may vary.","thumbnailImage":"https://cdn.floristone.com/small/T104-3A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T104-3A_d1.jpg","category":"Plants","floralCategory":"plant","colors":["green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"FAA-119":{"id":"FAA-119","name":"Lavish Surprise","price":94.95,"description":"Lavish Surprise is centerpiece clear glass cube vase filled with pink Asiatic lilies, yellow spray roses and limonium for filler.","thumbnailImage":"https://cdn.floristone.com/small/FAA-119.jpg","detailImage":"https://cdn.floristone.com/large/FAA-119.jpg","category":"Arrangements","floralCategory":"bouquet","colors":["pink","yellow"],"stemTypes":["roses","lilies"],"vaseIncluded":true,"petSafe":false},"B25-4126":{"id":"B25-4126","name":"Spirit of Spring","price":89.95,"description":"Capture the Spirit of Spring with this traditional bouquet. A handled bamboo basket holds bold purple iris and statice that defer to lemon yellow Asiatic lilies, soft yellow carnations and bright yellow daisy poms. It's the perfect petite basket to celebrate any occasion.","thumbnailImage":"https://cdn.floristone.com/small/B25-4126_t1.jpg","detailImage":"https://cdn.floristone.com/large/B25-4126_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["yellow","purple"],"stemTypes":["lilies","daisies","carnations","iris","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"C14-4851":{"id":"C14-4851","name":"Garden Walk Bouquet","price":114.95,"description":"The Garden Walk Bouquet is an exquisite expression of natural beauty and grace. Assorted lavender roses, rich red roses, purple stock and lush greens have a fresh look of floral elegance presented in a modern clear glass vase to create a sweet sentiment ideal to celebrate any of life's special moments.","thumbnailImage":"https://cdn.floristone.com/small/C14-4851_t1.jpg","detailImage":"https://cdn.floristone.com/large/C14-4851_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["red","purple"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"B23-5148":{"id":"B23-5148","name":"The Blooming Visions Bouquet","price":89.95,"description":"Elegant and chic, this flower bouquet is laced in lavender to send your love, kindness, and gratitude to your recipient this spring season. Lavender roses and purple double lisianthus flaunt their twilight inspired beauty, mingling amongst purple button poms, purple larkspur, pink limonium, and lush greens, presented in a purple swirled glass vase. The perfect thank you, birthday, or Mother's Day gift.","thumbnailImage":"https://cdn.floristone.com/small/B23-5148_t1.jpg","detailImage":"https://cdn.floristone.com/large/B23-5148_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","purple"],"stemTypes":["roses","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"T69-1A":{"id":"T69-1A","name":"Victorian Romance","price":114.95,"description":"Romance blossoms beautifully within this elegant bouquet. The serenity and innocence of cream-colored roses is in delightful juxtaposition with lavender waxflower and fresh ivy greens. It's as romantic as a stroll through the English countryside. A dozen crème roses, lavender waxflower and ivy are perfectly arranged in a glass vase.","thumbnailImage":"https://cdn.floristone.com/small/T69-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T69-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["white","purple"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":false},"B21-4968":{"id":"B21-4968","name":"The Bright Lights Bouquet","price":89.95,"description":"The Bright Lights Bouquet brings color and beauty straight to your special recipient's door! Yellow Asiatic lilies, pink roses, purple stock, lavender monte casino asters, pink carnations, pink mini carnations and lush greens are brought together to create a sweetly fascinating flower arrangement. Presented in a square lavender pastel washed basket, this fresh flower bouquet is set to make an excellent birthday, thank you or get well gift.","thumbnailImage":"https://cdn.floristone.com/small/B21-4968_t1.jpg","detailImage":"https://cdn.floristone.com/large/B21-4968_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["pink","yellow","purple"],"stemTypes":["roses","lilies","carnations"],"vaseIncluded":false,"petSafe":false},"B07":{"id":"B07","name":"Best Day Bouquet","price":94.95,"description":"The Best Day Bouquet is ready to create a moment your recipient will always remember! An instant mood booster with it's mix of bright bold colors, this gorgeous fresh flower arrangement brings together sunflowers, hot pink roses, purple double lisianthus, orange LA Hybrid Lilies, yellow snapdragons, green button poms, and lush greens to make this day, their best day. Presented in a clear glass vase, this fresh flower arrangement is made just for you to help you send your warmest birthday, congratulations, or get well wishes to your favorite friends and family.","thumbnailImage":"https://cdn.floristone.com/small/B07_t1.jpg","detailImage":"https://cdn.floristone.com/large/B07_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","yellow","orange","purple","green"],"stemTypes":["roses","lilies","sunflowers","chrysanthemums","snapdragons"],"vaseIncluded":true,"petSafe":false},"T152-1A":{"id":"T152-1A","name":"Here Comes The Sun","price":114.95,"description":"Here comes the sun and it's all bright, especially when it comes to this gorgeous bouquet. Anyone who receives this golden arrangement will definitely feel its warmth. As if green roses next to yellow sunflowers and snapdragons weren't brilliant enough, we've added white stock, green button spray chrysanthemums in a  vase.Vase may vary.","thumbnailImage":"https://cdn.floristone.com/small/T152-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T152-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["white","yellow","green"],"stemTypes":["roses","sunflowers","chrysanthemums","snapdragons"],"vaseIncluded":true,"petSafe":false},"T212-3A":{"id":"T212-3A","name":"Small Garden Dish","price":89.95,"description":"A lovely array of cheerful plants is just the right size for a mid-size desk or table. It's also just the right choice for that special someone. Variety of plants and container style will vary.","thumbnailImage":"https://cdn.floristone.com/small/T212-3A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T212-3A_d1.jpg","category":"Plants","floralCategory":"plant","colors":["green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"T27-2A":{"id":"T27-2A","name":"Basket Full of Wishes","price":94.95,"description":"Wishes do come true, by the basketful, actually. This delightful arrangement is so full of sunny blossoms, it even includes a pretty yellow butterfly who obviously feels right at home, basking in the warmth. Brilliant yellow spray roses, asiatic lilies, miniature gerberas, carnations, alstroemeria, button spray chrysanthemums and delightful greenery are joined by a delicate butterfly in an oval basket. It's a basket of wonder and wishes!","thumbnailImage":"https://cdn.floristone.com/small/T27-2A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T27-2A_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["yellow"],"stemTypes":["roses","lilies","carnations","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"F1-118":{"id":"F1-118","name":"Get Well Balloon Bouquet","price":79.95,"description":"Balloon bouquet consisting of 6 latex balloons and 2 mylar Get Well balloons. Balloon types may vary.","thumbnailImage":"https://cdn.floristone.com/small/fam118_t1.jpg","detailImage":"https://cdn.floristone.com/large/fam118_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["mixed"],"stemTypes":["balloons"],"vaseIncluded":false,"petSafe":true},"FAA-105":{"id":"FAA-105","name":"Simply Rose","price":114.95,"description":"Nothing is more classic than a dozen red roses. One dozen red roses are presented as a one-sided arrangement with leather leaf and salal in a clear glass vase.","thumbnailImage":"https://cdn.floristone.com/small/FAA-105.jpg","detailImage":"https://cdn.floristone.com/large/FAA-105.jpg","category":"Arrangements","floralCategory":"bouquet","colors":["red"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":true},"E4-4809":{"id":"E4-4809","name":"The Bright Spark Rose Bouquet","price":99.95,"description":"This spirited bouquet holds roses in bold hues - hot pink, orange, red and bright yellow. Certain to be an attention-getter! These vivacious roses are arranged with seeded eucalyptus in a clear glass vase.","thumbnailImage":"https://cdn.floristone.com/small/E4-4809_t1.jpg","detailImage":"https://cdn.floristone.com/large/E4-4809_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["pink","red","yellow","orange"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":false},"T67-3A":{"id":"T67-3A","name":"Parisian Pinks","price":114.95,"description":"Named after the most romantic city in the world, this pretty rose arrangement delivers romance ever so beautifully. Light pink roses symbolize femininity, elegance and refinement, especially when they are perfectly arranged in a white French country pot. Enchanting light pink roses and spray roses arranged with delicate Queen Anne's lace and greens are delivered in an exclusive ceramic container. C'est magnifique!Color and style of container may vary.","thumbnailImage":"https://cdn.floristone.com/small/T67-3A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T67-3A_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["pink","white"],"stemTypes":["roses"],"vaseIncluded":false,"petSafe":true},"B14":{"id":"B14","name":"Free Spirit Bouquet","price":89.95,"description":"The Free Spirit Bouquet celebrates life's most treasured moments in alluring blues and purples to create a fantastic gift of flowers. Inviting blue iris blooms add depth and texture to this fresh flower arrangement when set against lavender daisies, lavender statice, green button poms, and lush greens. Presented in a clear glass vase, this beautiful flower bouquet creates an impressive congratulations, thinking of you, or thank you gift.","thumbnailImage":"https://cdn.floristone.com/small/B14_t1.jpg","detailImage":"https://cdn.floristone.com/large/B14_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["purple","blue","green"],"stemTypes":["daisies","iris","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"C28-4890":{"id":"C28-4890","name":"The Schefflera Arboricola","price":124.95,"description":"The Schefflera Arboricola, or more commonly known as a Dwarf Umbrella Tree, is a lush and vibrant way to bring nature into any space. This incredible plant displays its beautiful foliage presented in a round graphite container for a look of modern sophistication, making it an ideal plant suited to fit into any interior decor. 1 plant.","thumbnailImage":"https://cdn.floristone.com/small/C28-4890_t1.jpg","detailImage":"https://cdn.floristone.com/large/C28-4890_d1.jpg","category":"Plants","floralCategory":"plant","colors":["green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"C30-4572":{"id":"C30-4572","name":"Fruit & Flowers Basket","price":94.95,"description":"The Fruit & Flowers Basket is a thoughtful gift that conveys your warmest sentiments. Pink roses, pink stock, orange spray roses, green gladiolus, variegated ivy, and lush greens are arranged amongst a collection of fruit, gorgeously seated in a large green basket to create a stunning gift.","thumbnailImage":"https://cdn.floristone.com/small/C30-4572_t1.jpg","detailImage":"https://cdn.floristone.com/large/C30-4572_d1.jpg","category":"Fruit Baskets","floralCategory":"basket","colors":["pink","orange","green"],"stemTypes":["roses"],"vaseIncluded":false,"petSafe":false},"T105-1A":{"id":"T105-1A","name":"Simply Elegant Spathiphyllum","price":94.95,"description":"Also known as the peace lily, this dark leafy plant with its delicate white blossoms makes a simply elegant gift. There's nothing small about the sentiment delivered along with this pretty plant. A brilliant green spathiphyllum is delivered in a natural wicker basket. Long live elegance!","thumbnailImage":"https://cdn.floristone.com/small/T105-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T105-1A_d1.jpg","category":"Plants","floralCategory":"plant","colors":["white","green"],"stemTypes":["plants","lilies"],"vaseIncluded":false,"petSafe":false},"B5-5122":{"id":"B5-5122","name":"The Abundant Harvest Basket","price":89.95,"description":"Doting on fall color and harvest beauty, this fresh flower arrangement exhibits deep burgundy hues against alluring oranges to create a unique moment for your recipient. Orange roses have a truly charming look surrounded by orange carnations, orange Peruvian Lilies, and peach hypericum berries, offset by burgundy mini carnations and lush greens for an enchanting affect. Presented in a rectangular stained woodchip basket, this harvest flower arrangement is a sensational way to express your love and gratitude throughout the fall months ahead.","thumbnailImage":"https://cdn.floristone.com/small/B5-5122_t1.jpg","detailImage":"https://cdn.floristone.com/large/B5-5122_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["red","orange"],"stemTypes":["roses","lilies","carnations"],"vaseIncluded":false,"petSafe":false},"T34-1A":{"id":"T34-1A","name":"Once Upon a Daisy","price":89.95,"description":"This bright and sunny bouquet is as sweet as a fairy tale ending. Perfect for baby showers, birthdays and beyond. Beautiful light blue hydrangea, cheerful yellow gerberas and white daisy spray chrysanthemums are delivered in a light blue Satin Cylinder that comes complete with a pretty light blue ribbon. Blue skies ahead!","thumbnailImage":"https://cdn.floristone.com/small/T34-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T34-1A_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["white","yellow","blue"],"stemTypes":["daisies","hydrangea","chrysanthemums"],"vaseIncluded":true,"petSafe":false},"F1-229":{"id":"F1-229","name":"Best Wishes Basket And Balloons","price":109.95,"description":"Send your best wishes, warmest sentiment, and an abundance of hope with colorful balloons and a lively round basket arrangement of white gerbera daisies, pink carnations, hot pink spray roses, lavender daisy pompons, purple statice and baby’s breath. Appropriate for any occasion including Birthday, Get Well and New Baby.","thumbnailImage":"https://cdn.floristone.com/small/F1-229_t1.jpg","detailImage":"https://cdn.floristone.com/large/F1-229_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["pink","white","purple"],"stemTypes":["balloons","roses","daisies","carnations","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"FAA-313":{"id":"FAA-313","name":"Happiness Flower Basket","price":84.95,"description":"The Happiness Flower Basket brings brings happiness and joy to the lucky recipient. This centerpiece comes in a brown handled basket filled with hot pink matsumoto asters, white alstroemeria, purple standard carnations, lavender daisy pompons and baby's breath for filler.","thumbnailImage":"https://cdn.floristone.com/small/FAA-313.jpg","detailImage":"https://cdn.floristone.com/large/FAA-313.jpg","category":"Arrangements","floralCategory":"basket","colors":["pink","white","purple"],"stemTypes":["lilies","daisies","carnations","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"D7-4903":{"id":"D7-4903","name":"Boys Are Best! Bouquet","price":109.95,"description":"The Boys Are Best! Bouquet is blooming with sweet love to congratulate the new family on their darling baby boy! Lavender roses, blue iris, lavender carnations, lavender daisies, white Asiatic lilies and lush greens are beautifully arranged in a round whitewash woodchip basket. Presented with a Mylar balloon declaring, It's a Boy! this incredible flower arrangement is the perfect welcome for their new addition.","thumbnailImage":"https://cdn.floristone.com/small/D7-4903_t1.jpg","detailImage":"https://cdn.floristone.com/large/D7-4903_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["white","purple","blue"],"stemTypes":["balloons","roses","lilies","daisies","carnations","iris"],"vaseIncluded":false,"petSafe":false},"FAA-317":{"id":"FAA-317","name":"The Happy Yellow Basket","price":84.95,"description":"The Happy Yellow Basket is a basket of yellow flowers contrasted against some striking but subtle purple. This centerpiece is made in a brown handled basket that has yellow gerbera daisies, yellow standard carnations, yellow alstroemeria, purple daisy pompons, and yellow solidago and baby's breath for filler.","thumbnailImage":"https://cdn.floristone.com/small/FAA-317.jpg","detailImage":"https://cdn.floristone.com/large/FAA-317.jpg","category":"Arrangements","floralCategory":"basket","colors":["yellow","purple"],"stemTypes":["lilies","daisies","carnations","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"D7-4904":{"id":"D7-4904","name":"Girls Are Great!","price":109.95,"description":"The Girls Are Great! Bouquet is blooming with sweet love to congratulate the new family on their darling baby girl! White roses, white Peruvian lilies, pink carnations, pink matsumoto asters, pink Asiatic lilies and lush greens are beautifully arranged in a round whitewash woodchip basket. Presented with a Mylar balloon declaring, It's a Girl! this incredible flower arrangement is the perfect welcome for their new addition.","thumbnailImage":"https://cdn.floristone.com/small/D7-4904_t1.jpg","detailImage":"https://cdn.floristone.com/large/D7-4904_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["pink","white"],"stemTypes":["balloons","roses","lilies","carnations"],"vaseIncluded":false,"petSafe":false},"B22-5150":{"id":"B22-5150","name":"The Sweet Beginnings Bouquet","price":89.95,"description":"Bringing a blush to their cheeks with each soft, sweet bloom, this stunning spring flower bouquet is ready to surprise and delight your recipient. Clouds of white hydrangea blooms are the base of this arrangement, making the colors of the hot pink roses, pink gerbera daisies, and pink Peruvian Lilies pop against their clean, textured background. Accented with seeded eucalyptus and presented in a hot pink cylinder ceramic vase, this gorgeous flower bouquet is the perfect way to celebrate a birthday, the birth of a new baby girl, or a special anniversary.","thumbnailImage":"https://cdn.floristone.com/small/B22-5150_t1.jpg","detailImage":"https://cdn.floristone.com/large/B22-5150_d1.jpg","category":"Centerpieces","floralCategory":"bouquet","colors":["pink","white"],"stemTypes":["roses","lilies","daisies","hydrangea"],"vaseIncluded":true,"petSafe":false},"F1-116":{"id":"F1-116","name":"Baby Boy Balloon Bouquet","price":79.95,"description":"Festive balloon bouquet consisting of 6 latex balloons and 2 mylar Baby Boy balloons. Balloon types may vary.","thumbnailImage":"https://cdn.floristone.com/small/fam116_t1.jpg","detailImage":"https://cdn.floristone.com/large/fam116_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["mixed"],"stemTypes":["balloons"],"vaseIncluded":false,"petSafe":true},"F1-117":{"id":"F1-117","name":"Baby Girl Balloon Bouquet","price":79.95,"description":"Festive balloon bouquet consisting of 6 latex balloons and 2 mylar Baby Girl balloons. Balloon types may vary.","thumbnailImage":"https://cdn.floristone.com/small/fam117_t1.jpg","detailImage":"https://cdn.floristone.com/large/fam117_d1.jpg","category":"Balloons","floralCategory":"balloon","colors":["mixed"],"stemTypes":["balloons"],"vaseIncluded":false,"petSafe":true},"C23-4886":{"id":"C23-4886","name":"French Garden","price":89.95,"description":"The French Garden employs lush, green plants to create a gift ideal for any of life's special occasions. Containing a varied assortment of green plants, this dish garden arrives presented in a basket to create a wonderful way to send your sentiments across the miles. Variety of plants and basket style will vary.","thumbnailImage":"https://cdn.floristone.com/small/C23-4886_t1.jpg","detailImage":"https://cdn.floristone.com/large/C23-4886_d1.jpg","category":"Plants","floralCategory":"plant","colors":["green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"T55-1A":{"id":"T55-1A","name":"Heavenly & Harmony","price":94.95,"description":"Heavenly hues and pretty petals are in perfect harmony in this gorgeous arrangement. Lovely for a birthday, anniversary or just because, it's simply stunning! Light pink roses, white asiatic lilies, Queen Anne's lace and salal are beautifully arranged in a glass vase. Heaven sent? Well, someone will think you're an angel for sending it!Style of vase may vary.","thumbnailImage":"https://cdn.floristone.com/small/T55-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T55-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","white"],"stemTypes":["roses","lilies"],"vaseIncluded":true,"petSafe":false},"F1-228":{"id":"F1-228","name":"Serene Lily Basket","price":114.95,"description":"Peaceful white lillies are set against vibrant greens to create a truly serene basket. Grace and dignity flow from this arrangement of white lillies, carnations, minature carnations and lush greens. An elegant choice for a funeral service or the the family's home.","thumbnailImage":"https://cdn.floristone.com/small/F1-228_t1.jpg","detailImage":"https://cdn.floristone.com/large/F1-228_d1.jpg","category":"Funeral - Baskets","floralCategory":"basket","colors":["white"],"stemTypes":["lilies","carnations"],"vaseIncluded":false,"petSafe":false},"C27-4527":{"id":"C27-4527","name":"The Loving Light Dishgarden","price":89.95,"description":"The Loving Light Dishgarden is a ray of hope and a beautiful symbol of eternal life offered through our finest collection of plants. Adorned with a yellow fresh cut chrusanthemums, this gorgeous dishgarden will bring comfort and extend sympathy throughout the months ahead. Variety of plants and basket style will vary.","thumbnailImage":"https://cdn.floristone.com/small/C27-4527_t1.jpg","detailImage":"https://cdn.floristone.com/large/C27-4527_d1.jpg","category":"Plants","floralCategory":"plant","colors":["yellow"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"T74-1A":{"id":"T74-1A","name":"Blossoms in Vogue","price":94.95,"description":"Blow someone away with a bouquet that has so much style… all it needs is its own runway. Brilliant green hydrangea, hot pink and bi-color roses, hot pink and yellow spray roses and greens are hand-delivered in stunning style: a wide cylinder vase that's been elegantly lined with leaves. This bouquet is a singular sensation!","thumbnailImage":"https://cdn.floristone.com/small/T74-1A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T74-1A_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["pink","yellow","green"],"stemTypes":["roses","hydrangea"],"vaseIncluded":true,"petSafe":false},"T106-2A":{"id":"T106-2A","name":"Stately Croton","price":89.95,"description":"The croton is dignified and delightful. Its glossy green leaves carry vibrant accents of red and orange, making it the perfect plant for a wide variety of locations. Easy to care for and easy to love, this is one plant that is sure to brighten everyone's day. An impressively graceful croton is delivered in an elegant burgundy footed planter. A grand gesture indeed! Container may vary","thumbnailImage":"https://cdn.floristone.com/small/T106-2A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T106-2A_d1.jpg","category":"Plants","floralCategory":"plant","colors":["red","orange","green"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false},"F1-359":{"id":"F1-359","name":"Pink and White Vase Arrangement","price":114.95,"description":"Delicate pink vase of snapdragons, roses, stargazer lilies and alstroemeria elegantly combined in a clear glass vase.","thumbnailImage":"https://cdn.floristone.com/small/F1-359_t1.jpg","detailImage":"https://cdn.floristone.com/large/F1-359_d1.jpg","category":"Funeral - Table Arrangements","floralCategory":"bouquet","colors":["pink","white"],"stemTypes":["roses","lilies","snapdragons"],"vaseIncluded":true,"petSafe":false},"F1-122":{"id":"F1-122","name":"Precious Pink Roses","price":99.95,"description":"Offer your eternal love and adoration with one dozen soft pink roses arranged with baby’s breath and lush greens in a clear glass vase.","thumbnailImage":"https://cdn.floristone.com/small/F1-122_t1.jpg","detailImage":"https://cdn.floristone.com/large/F1-122_d1.jpg","category":"Roses","floralCategory":"bouquet","colors":["pink"],"stemTypes":["roses"],"vaseIncluded":true,"petSafe":false},"FAA-111":{"id":"FAA-111","name":"Joyous Flower Arrangement","price":114.95,"description":"The Joyous funeral flower arrangement finds hope in the loss of a loved one by joyously celebrating a life well lived. This one sided arrangement made comes in a white plastic hoop basket and includes orange snapdragons, yellow fugi mums, red carnations, solidago for filler and a yellow stain bow. This is a large arrangement approximately 3 feet high and 2 and 1/2 feet wide.","thumbnailImage":"https://cdn.floristone.com/small/FAA-111.jpg","detailImage":"https://cdn.floristone.com/large/FAA-111.jpg","category":"Funeral - Baskets","floralCategory":"basket","colors":["red","white","yellow","orange"],"stemTypes":["carnations","chrysanthemums","snapdragons"],"vaseIncluded":false,"petSafe":false},"C15-5182":{"id":"C15-5182","name":"The Sweet Perfection Bouquet","price":89.95,"description":"As perfect as a summer day, this flower arrangement has a sweet look and style that is set to delight your recipient with each bold bloom. Bright red gerbera daisies, carnations, mini carnations, and roses catch the eye against a back drop of clean white daisies, gilly flower, and limonium, accented with lush greens. Presented in a red glass vase tied with a red and white gingham ribbon for that extra special touch, this beautiful flower bouquet is ready to celebrate a birthday, anniversary, or as a way to send your congratulations wishes.","thumbnailImage":"https://cdn.floristone.com/small/C15-5182_t1.jpg","detailImage":"https://cdn.floristone.com/large/C15-5182_d1.jpg","category":"Vase Arrangements","floralCategory":"bouquet","colors":["red","white"],"stemTypes":["roses","daisies","carnations"],"vaseIncluded":true,"petSafe":false},"C3-5153":{"id":"C3-5153","name":"Nature's Bounty Bouquet","price":89.95,"description":"Bright, vibrant, and ready to inspire with each sun-kissed bloom, this simply stunning flower bouquet is a gift your recipient will always remember. Rich red roses, orange roses, orange spray roses, orange gerbera daisies, orange Asiatic Lilies, flame mini calla lilies, red hypericum berries, and an assortment of lush greens are perfectly arranged in a oval stained woodchip basket to give this flower bouquet a natural, rustic appeal that makes it easily fit into any home or office decor. Ready to add a touch of sunshine and color to their dining table, side table, or counter space, this flower arrangement is set to create a gorgeous and unforgettable birthday, thank you, or thinking of you gift!","thumbnailImage":"https://cdn.floristone.com/small/C3-5153_t1.jpg","detailImage":"https://cdn.floristone.com/large/C3-5153_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["red","orange"],"stemTypes":["roses","lilies","daisies"],"vaseIncluded":false,"petSafe":false},"T159-3A":{"id":"T159-3A","name":"Burst of Beauty Basket","price":104.95,"description":"A fantastic array of summer's brightest blossoms fill a charming wicker basket that can be used over and over again. It really is bursting with beauty and bounty. Light orange spray roses, hot pink dahlias, carnations and matsumoto asters, green button spray chrysanthemums are delivered in a rectangular basket.","thumbnailImage":"https://cdn.floristone.com/small/T159-3A_t1.jpg","detailImage":"https://cdn.floristone.com/large/T159-3A_d1.jpg","category":"Centerpieces","floralCategory":"basket","colors":["pink","orange","green"],"stemTypes":["roses","carnations","chrysanthemums"],"vaseIncluded":false,"petSafe":false},"B17-3603":{"id":"B17-3603","name":"WhitePoinsettia Basket (Large)","price":119.95,"description":"The elegant winter white poinsettia is a lovely variation to a classic holiday gift.","thumbnailImage":"https://cdn.floristone.com/small/B17-3603_t1.jpg","detailImage":"https://cdn.floristone.com/large/B17-3603_d1.jpg","category":"Plants","floralCategory":"plant","colors":["white"],"stemTypes":["plants"],"vaseIncluded":false,"petSafe":false}};
    // prettier-ignore
    var CATALOG_OCCASIONS = {"birthday":["B23-4966","E8-4810","T10-1A","C10-5180","T21-1A","F1-120","T8-1A","T100-3A","T65-1A"],"anniversary":["B08","E7-4808","E9-4817","B20-4970","B21-4969","F1-119","F1-600","B11","T9-2A"],"love":["E4-4822","B19-4387","T61-1A","C13-5166","E2-4305","F1-121","T9-3A","E4-4819","T154-1A"],"christmas":["T132-1A","B10-5139","B13-3602","B12-5135","B13-3601"],"patriotic":["B30-4340","B30-4341","B30-4433","B30-4434","T163-2A"],"thanksgiving":["B2-4957","T171-1A","B4-5128","T167-1A","B6-5126"],"easter":["B21-5145","C9-5162","T49-1A","B21-5205","FAA-121"],"halloween":["B2-5123","T171-1A","E9-4817","B2-4957","T167-1A"],"hanukkah":["B19-5143","FAA-107","T132-2A","C4-5157","T55-3A"],"new_year":["T132-1A","FAA-121","T8-1A","FAA-103","T37-1A"],"everyday":["FAA-103","T106-1A","T212-1A","FAA-129","FAA-109","FAA-311","T104-3A","FAA-119","B25-4126"],"mothers_day":["B21-5145","T37-1A","C14-4851","B21-5205","C9-5162","B23-5148","T49-1A","FAA-121","T69-1A"],"get_well":["B21-4968","B07","T152-1A","T212-3A","T27-2A","F1-118","FAA-105","E4-4809","T67-3A"],"thank_you":["B14","T171-1A","C28-4890","B2-4957","C30-4572","B4-5128","T105-1A","B5-5122","B6-5126"],"new_baby":["T34-1A","F1-229","FAA-313","D7-4903","FAA-317","D7-4904","B22-5150","F1-116","F1-117"],"sympathy":["C23-4886","T55-1A","F1-228","C27-4527","T74-1A","T106-2A","F1-359","F1-122","FAA-111"],"seasonal_spring":["B21-5145","C9-5162","T49-1A","B21-5205","FAA-121","B22-5150"],"seasonal_summer":["C15-5182","FAA-121","T152-1A","C3-5153","T159-3A","C28-4890"],"seasonal_fall":["B2-4957","T171-1A","B4-5128","T167-1A","B5-5122","B6-5126"],"seasonal_winter":["T132-1A","B10-5139","B13-3602","B12-5135","B17-3603","B13-3601"],"top_overall":["FAA-103","T106-1A","T152-1A","FAA-129","T100-3A","FAA-311","T212-1A","B21-4969"]};

    // prettier-ignore
    var RAW_LOCALE_RULES = {
      en: {b:'birthday|b-day|bday|born',a:'wedding anniversary|anniversary|anniv|wedding day|wedding|years together',h:{valentines:"valentine's day|valentines day|valentine day|val day|valentine's|valentines|valentine",mothers_day:"mother's day|mothers day|mother day|mom's day|moms day|mom day",fathers_day:"father's day|fathers day|father day|dad's day|dads day|dad day",thanksgiving:'thanksgiving day|thanksgiving|turkey day|friendsgiving',christmas:'christmas eve|christmas day|christmas|xmas|yuletide|holiday season|winter holiday',easter:'easter sunday|easter monday|easter|good friday|pascha',halloween:'halloween|trick or treat|all hallows',independence_day:'4th of july|fourth of july|independence day|labor day|veterans day',memorial_day:'memorial day',new_year:"new year's eve|new year's day|new year's|new years eve|new years day|new years|new year eve|new year day|new year|happy new year|rosh hashanah",womens_day:"international women's day|international womens day|women's day|womens day|women day",grandparents_day:"grandparent's day|grandparents day|grandparent day|grandma's day|grandmas day|grandpa's day|grandpas day",boss_day:"boss's day|bosses day|boss day|administrative professionals day|administrative professional day|secretary's day|secretaries day|secretary day",hanukkah:'hanukkah|chanukah|chanuka|hanuka|passover|pesach|purim|sukkot',sympathy:'sympathy|funeral|memorial|bereavement|condolences|condolence',get_well:'get well|speedy recovery|feel better',thank_you:'thank you'},m:'graduation|baby shower|retirement|housewarming|promotion|new baby|engaged|engagement|milestone|celebration',s:'wedding|annual|happy|our|my|the|a|an|first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|tenth|10th|25th|50th|surprise|special|reminder|notice|alert|birthday|bday|b-day|anniversary|office|company|work|virtual|friend|family|team|celebration|party|milestone|event|dinner|lunch|breakfast|drinks|gathering|notes|note|memorial|service|funeral|sympathy|holiday|day|eve',g:'happy birthday|happy bday|happy b-day|happy anniversary',p:'for|of|with|celebrating'},
      es: {b:'cumpleaños|cumple',a:'aniversario de bodas|aniversario',h:{valentines:'día de san valentín|san valentín|día de los enamorados',mothers_day:'día de la madre|día de las madres',fathers_day:'día del padre|día de los padres',thanksgiving:'día de acción de gracias|acción de gracias',christmas:'día de navidad|nochebuena|navidad',easter:'domingo de resurrección|viernes santo|pascua',halloween:'noche de brujas|día de muertos|todos los santos',independence_day:'fiesta nacional|día de la independencia|día del trabajo',new_year:'víspera de año nuevo|nochevieja|año nuevo',womens_day:'día internacional de la mujer|día de la mujer',grandparents_day:'día de los abuelos',boss_day:'día del jefe|día de la secretaria',sympathy:'condolencias|pésame',get_well:'que te mejores|pronta recuperación',thank_you:'muchas gracias'},m:'graduación|jubilación|compromiso',s:'cumpleaños|cumple|aniversario|feliz|día|de|del|la|las|los|el|para|madre|madres|padre|padres|san|valentín|navidad|nochebuena|nochevieja|año|nuevo|pascua|fiesta|bodas|años',g:'feliz cumpleaños|feliz cumple|feliz aniversario',p:'de|del|para'},
      pt: {b:'aniversário|niver',a:'aniversário de casamento|bodas de ouro|bodas de prata|casamento',h:{valentines:'dia dos namorados',mothers_day:'dia das mães',fathers_day:'dia dos pais',christmas:'véspera de natal|natal',easter:'páscoa',new_year:'ano novo|réveillon',womens_day:'dia da mulher',grandparents_day:'dia dos avós',sympathy:'condolências|pêsames',get_well:'melhoras',thank_you:'muito obrigado|muito obrigada'},m:'formatura|aposentadoria|chá de bebê|noivado',s:'aniversário|niver|casamento|feliz|dia|da|do|das|dos|de|para|parabéns|natal|páscoa|ano|novo|anos',g:'feliz aniversário|parabéns',p:'da|do|das|dos|de|para'},
      fr: {b:'anniversaire',a:"anniversaire de mariage|anniversaire de rencontre|noces d'or|noces d'argent|noces de diamant|mariage",h:{valentines:'saint-valentin|saint valentin|fête des amoureux',mothers_day:'fête des mères|fête des mère',fathers_day:'fête des pères|fête des père',christmas:'réveillon de noël|noël',easter:'dimanche de pâques|pâques',independence_day:'fête nationale|14 juillet',new_year:"réveillon du nouvel an|nouvel an|jour de l'an|bonne année",womens_day:'journée internationale des femmes|journée des femmes',grandparents_day:'fête des grands-mères|fête des grands-pères',sympathy:'condoléances|funérailles|obsèques',get_well:'bon rétablissement',thank_you:'merci beaucoup'},m:'départ à la retraite|pot de départ|remise de diplôme|pendaison de crémaillère|fiançailles|retraite',s:'anniversaire|mariage|joyeux|bon|bonne|fête|de|du|des|la|le|les|pour|mères|mère|pères|père|départ|retraite|noël|pâques|nouvel|an|année|ans|noces',g:'joyeux anniversaire|bon anniversaire|bonne fête',p:"de|du|d'|pour"},
      de: {b:'geburtstag|wiegenfest',a:'hochzeitstag|ehejubiläum|jubiläum|jubilaeum|jahrestag',h:{valentines:'valentinstag',mothers_day:'muttertag',fathers_day:'vatertag|herrentag',thanksgiving:'erntedankfest|erntedank',christmas:'weihnachten|heiligabend',easter:'ostersonntag|ostermontag|ostern',new_year:'frohes neues jahr|silvester|neujahr',womens_day:'weltfrauentag|frauentag',sympathy:'beileid|beerdigung|trauerfeier',get_well:'gute besserung',thank_you:'vielen dank|dankeschön'},m:'abschlussfeier|abschluss|ruhestand|renteneintritt|abschiedsfeier|einweihungsparty|einweihungsfeier|verlobung|babyparty|beförderung',s:'geburtstag|hochzeitstag|jubiläum|jubilaeum|jahrestag|muttertag|vatertag|valentinstag|weihnachten|heiligabend|ostern|silvester|neujahr|ruhestand|abschluss|abschlussfeier|verlobung|alles|gute|zum|herzlichen|glückwunsch|von|für|jahre|jahr',g:'herzlichen glückwunsch zum geburtstag|alles gute zum geburtstag|frohen geburtstag|alles gute zum hochzeitstag',p:'von|für',pk:'geburtstag|hochzeitstag|jubiläum|jubilaeum|jahrestag|abschlussfeier|abschluss|ruhestand|verlobung|babyparty|einweihungsfeier|einweihungsparty'},
      it: {b:'compleanno',a:"anniversario di matrimonio|anniversario|matrimonio|nozze d'oro|nozze d'argento",h:{valentines:'san valentino',mothers_day:'festa della mamma',fathers_day:'festa del papà',christmas:'vigilia di natale|buon natale|natale',easter:'pasquetta|pasqua',new_year:'capodanno|buon anno',womens_day:'festa della donna',grandparents_day:'festa dei nonni',sympathy:'condoglianze|funerale',get_well:'pronta guarigione',thank_you:'grazie mille'},m:'festa di laurea|laurea|festa di pensionamento|pensionamento|fidanzamento|inaugurazione casa|promozione',s:'compleanno|anniversario|matrimonio|buon|buona|festa|di|del|della|dei|per|natale|pasqua|capodanno|laurea|pensionamento|fidanzamento|anni|anno|nozze',g:'buon compleanno|buon anniversario|tanti auguri|auguri',p:"di|del|della|d'|per"},
      he: {b:'יום הולדת|יומולדת|יום-הולדת|מזל טוב',a:'יום נישואין|יום נישואים|חתונה',h:{valentines:'יום האהבה|ולנטיין',mothers_day:'יום האם|יום המשפחה',fathers_day:'יום האב',thanksgiving:'חג ההודיה',christmas:'חג המולד|כריסמס',easter:'פסחא',halloween:'ליל כל הקדושים',new_year:'שנה אזרחית חדשה|נובי גוד|ראש השנה',womens_day:'יום האישה',grandparents_day:'יום הסבא|יום הסבתא',hanukkah:'חנוכה|פסח|פורים|סוכות'},m:'',s:'יום|הולדת|יומולדת|מזל|טוב|נישואין|נישואים|חתונה|של|ל|שמח|חג|גיל',g:'יום הולדת שמח|מזל טוב ליום הולדת',p:'של|ל'},
      ar: {b:'عيد ميلاد|يوم ميلاد',a:'عيد زواج|ذكرى زواج|زفاف',h:{mothers_day:'عيد الأم',fathers_day:'عيد الأب',new_year:'رأس السنة'},m:'تخرج|تقاعد|خطوبة',s:'عيد|ميلاد|يوم|زواج|ذكرى|زفاف|سعيد|مبارك|تخرج|تقاعد|خطوبة',g:'عيد ميلاد سعيد',p:''},
      zh: {b:'生日',a:'结婚纪念日|結婚紀念日|周年纪念|週年紀念|纪念日|紀念日',h:{valentines:'情人节|情人節',mothers_day:'母亲节|母親節',fathers_day:'父亲节|父親節',christmas:'圣诞节|聖誕節',new_year:'新年|春节|春節'},m:'毕业|畢業|退休|订婚|訂婚|乔迁|喬遷',s:'生日|快乐|快樂|结婚|結婚|纪念日|紀念日|周年|週年|派对|派對|的',g:'生日快乐|生日快樂',p:''},
      ja: {b:'お誕生日|誕生日',a:'結婚記念日|記念日',h:{valentines:'バレンタイン',mothers_day:'母の日',fathers_day:'父の日',christmas:'クリスマス',new_year:'お正月|新年'},m:'卒業|退職|定年|婚約',s:'お誕生日|誕生日|記念日|結婚記念日|おめでとう|パーティー|さん|の',g:'お誕生日おめでとう|誕生日おめでとう',p:''},
      ko: {b:'생일|생신',a:'결혼기념일|결혼 기념일|기념일',h:{valentines:'발렌타인',mothers_day:'어버이날',christmas:'크리스마스',new_year:'설날|새해'},m:'졸업|은퇴|약혼|집들이',s:'생일|생신|축하|기념일|결혼기념일|결혼|파티|님|의',g:'생일 축하|생일축하',p:''},
      ru: {b:'день рождения|др',a:'годовщина свадьбы|годовщина|свадьба',h:{valentines:'день святого валентина',mothers_day:'день матери',fathers_day:'день отца',christmas:'рождество',new_year:'новый год',womens_day:'8 марта|международный женский день'},m:'выпускной|выход на пенсию|помолвка|новоселье',s:'день|рождения|др|годовщина|свадьбы|свадьба|с|днем|днём|поздравляю|праздник',g:'с днем рождения|с днём рождения',p:''},
      nl: {b:'verjaardag',a:'trouwdag|huwelijksdag|jubileum',h:{valentines:'valentijnsdag',mothers_day:'moederdag',fathers_day:'vaderdag',christmas:'kerstmis|kerst',easter:'pasen',new_year:'nieuwjaar|oud en nieuw'},m:'afstuderen|pensioen|verloving',s:'verjaardag|trouwdag|huwelijksdag|jubileum|van|voor|gefeliciteerd|met|feest|jaar',g:'gefeliciteerd met je verjaardag|fijne verjaardag|gefeliciteerd',p:'van|voor'},
      pl: {b:'urodziny|urodzin',a:'rocznica ślubu|rocznica|ślub',h:{valentines:'walentynki',mothers_day:'dzień matki',fathers_day:'dzień ojca',christmas:'boże narodzenie|wigilia',easter:'wielkanoc',new_year:'nowy rok|sylwester'},m:'emerytura|zaręczyny|parapetówka',s:'urodziny|urodzin|rocznica|ślubu|ślub|wszystkiego|najlepszego|sto|lat|dla|od',g:'wszystkiego najlepszego z okazji urodzin|sto lat|szczęśliwych urodzin',p:'dla'},
      sv: {b:'födelsedag',a:'bröllopsdag|årsdag|jubileum',h:{valentines:'alla hjärtans dag',mothers_day:'mors dag',fathers_day:'fars dag',christmas:'julafton|jul',easter:'påsk',new_year:'nyårsafton|nyår'},m:'studenten|examen|pension|förlovning',s:'födelsedag|bröllopsdag|årsdag|jubileum|grattis|på|födelsedagen|för|till|år',g:'grattis på födelsedagen|grattis',p:'för|till'},
    };

    var LOCALE_KEYS = Object.keys(RAW_LOCALE_RULES);
    // prettier-ignore
    var LOCALE_RULES = (function () {
      var out = {};
      for (var i = 0; i < LOCALE_KEYS.length; i++) {
        var k = LOCALE_KEYS[i], r = RAW_LOCALE_RULES[k], holidays = {}, hKeys = Object.keys(r.h || {});
        for (var j = 0; j < hKeys.length; j++) holidays[hKeys[j]] = r.h[hKeys[j]].split('|');
        out[k] = { birthdayKeywords: r.b ? r.b.split('|') : [], anniversaryKeywords: r.a ? r.a.split('|') : [], holidayKeywords: holidays, milestoneKeywords: r.m ? r.m.split('|') : [], stopWords: r.s ? r.s.split('|') : [], greetingPrefixes: r.g ? r.g.split('|') : [], prepositions: r.p ? r.p.split('|') : [], possessiveKeywords: r.pk ? r.pk.split('|') : [] };
      }
      return out;
    })();

    // prettier-ignore
    var LATIN_BOUNDARY_LEFT = '(?<![A-Za-z0-9_\\u00C0-\\u024F\\u1E00-\\u1EFF])', LATIN_BOUNDARY_RIGHT = '(?![A-Za-z0-9_\\u00C0-\\u024F\\u1E00-\\u1EFF])';
    // prettier-ignore
    var CYRILLIC_BOUNDARY_LEFT = '(?<![\\u0400-\\u04FF])', CYRILLIC_BOUNDARY_RIGHT = '(?![\\u0400-\\u04FF])', ARABIC_BOUNDARY_LEFT = '(?<![\\u0600-\\u06FF])', ARABIC_BOUNDARY_RIGHT = '(?![\\u0600-\\u06FF])';
    // prettier-ignore
    var DIACRITIC_CLASSES = {á:'[aá]',à:'[aà]',â:'[aâ]',ä:'[aä]',ã:'[aã]',å:'[aå]',ą:'[aą]',ć:'[cć]',ç:'[cç]',é:'[eé]',è:'[eè]',ê:'[eê]',ë:'[eë]',ę:'[eę]',í:'[ií]',î:'[iî]',ł:'[lł]',ñ:'[nñ]',ń:'[nń]',ó:'[oó]',ô:'[oô]',ö:'[oö]',õ:'[oõ]',ś:'[sś]',ú:'[uú]',ü:'[uü]',ź:'[zź]',ż:'[zż]',ё:'[её]'};
    var DIACRITIC_CHARS_RE = /[áàâäãåąćçéèêëęíîłñńóôöõśúüźżё]/gi;
    var NON_DELIMITED_SCRIPT_RE =
      /[\u0590-\u05FF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/;
    var CYRILLIC_SCRIPT_RE = /[\u0400-\u04FF]/;
    var ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;
    var HEBREW_SCRIPT_RE = /[\u0590-\u05FF]/;
    var CJK_SCRIPT_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF]/;
    var HANGUL_SCRIPT_RE = /[\uAC00-\uD7AF]/;
    var DELIM_CHAR_RE = /[:–—-]/;
    var TAIL_SPLIT_RE = /\s+(?:organized|hosted|planned|at|in|on|from)\s+|\s*[(,;]/i;
    var HOLIDAY_PREP_GUARD_RE =
      /\s(?:for|with|celebrating|mit|f[uü]r|von|pour|avec|para|con|per)\s/iu;

    function stripDiacritics(str) {
      return String(str)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    }

    function keywordToPattern(phrase) {
      var escaped = String(phrase)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/'/g, "['\\u2019]");
      if (NON_DELIMITED_SCRIPT_RE.test(phrase)) {
        return escaped.replace(/\s+/g, '\\s*');
      }
      return escaped
        .replace(DIACRITIC_CHARS_RE, function (ch) {
          return DIACRITIC_CLASSES[ch.toLowerCase()] || ch;
        })
        .replace(/\s+/g, '\\s+');
    }

    function uniqueSortedByLengthDesc(list) {
      var seen = {};
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        if (!item) continue;
        var key = item.toLowerCase();
        if (!seen[key]) {
          seen[key] = true;
          out.push(item);
        }
      }
      out.sort(function (a, b) {
        return b.length - a.length;
      });
      return out;
    }

    function collectLocaleKeywords(category, holidayKey) {
      var collected = [];
      for (var i = 0; i < LOCALE_KEYS.length; i++) {
        var locale = LOCALE_RULES[LOCALE_KEYS[i]];
        var list = holidayKey
          ? locale.holidayKeywords && locale.holidayKeywords[holidayKey]
          : locale[category];
        if (list && list.length) {
          for (var j = 0; j < list.length; j++) {
            collected.push(list[j]);
          }
        }
      }
      return uniqueSortedByLengthDesc(collected);
    }

    // prettier-ignore
    function compileKeywordRegex(keywords) {
      var sorted = uniqueSortedByLengthDesc(keywords), latin = [], cyrillic = [], arabic = [], nonDelim = [];
      for (var i = 0; i < sorted.length; i++) { var kw = sorted[i], pat = keywordToPattern(kw); if (NON_DELIMITED_SCRIPT_RE.test(kw)) nonDelim.push(pat); else if (CYRILLIC_SCRIPT_RE.test(kw)) cyrillic.push(pat); else if (ARABIC_SCRIPT_RE.test(kw)) arabic.push(pat); else latin.push(pat); }
      var branches = [];
      if (latin.length) branches.push(LATIN_BOUNDARY_LEFT + '(?:' + latin.join('|') + ')' + LATIN_BOUNDARY_RIGHT);
      if (cyrillic.length) branches.push(CYRILLIC_BOUNDARY_LEFT + '(?:' + cyrillic.join('|') + ')' + CYRILLIC_BOUNDARY_RIGHT);
      if (arabic.length) branches.push(ARABIC_BOUNDARY_LEFT + '(?:' + arabic.join('|') + ')' + ARABIC_BOUNDARY_RIGHT);
      if (nonDelim.length) branches.push('(?:' + nonDelim.join('|') + ')');
      return new RegExp(branches.join('|'), 'iu');
    }

    var PERSONAL_CELEBRATION_OVERRIDE_RE =
      /(?:(?:'|\u2019)s|(?<=s)(?:'|\u2019))\s+(?:\d+(?:st|nd|rd|th)?\s+)?(?:birthday|b-?day|anniversary|wedding(?:\s+anniversary)?|memorial(?:\s+service)?|funeral(?:\s+service)?)\b|\bwedding\s+anniversary\b|\b(?:memorial|funeral)\s+service\b/i;
    var BORN_CONTEXT_RE =
      /\bborn\s*[:-]?\s*(?:in\s+)?(?:19|20)\d{2}\b|\b(?:baby|son|daughter|child)\s+(?:was\s+)?born\b/i;
    var BIRTHDAY_EMOJI_RE = /[\u{1F382}\u{1F370}]/u;
    var BALLOON_EMOJI_RE = /\u{1F388}/u;
    var BALLOON_CELEBRATION_CONTEXT_RE =
      /\b(?:surprise|party|celebrat(?:e|ing|ion)|happy|turning\s+\d+|bash|fiesta|congrats|congratulations|cheers|wish(?:es)?)\b/i;
    var ANNIVERSARY_EMOJI_RE = /[\u{1F48D}\u{1F491}\u{1F492}]/u;

    // prettier-ignore
    var HOLIDAY_SPECS = [
      ['valentines', "Valentine's Day", /[\u{1F496}\u{1F498}\u{1F49D}\u{1F48B}\u{1F339}]/u],
      ['mothers_day', "Mother's Day", /[\u{1F931}]/u],
      ['fathers_day', "Father's Day", null, /[\u{1F454}]/u, /\b(?:dad|father|papa|pop|pops|vater|pap[áa]|p[èe]re)\b/i],
      ['christmas', 'Christmas', /[\u{1F384}\u{1F385}]/u],
      ['thanksgiving', 'Thanksgiving', /[\u{1F983}]/u, /[\u{1F342}\u{1F37D}]/u, /\b(?:thanksgiving|turkey|harvest|feast|grateful|gratitude|friendsgiving)\b/i],
      ['easter', 'Easter', /[\u{1F430}\u{1F423}]/u, /[\u{1F95A}]/u, /\b(?:easter|bunny|pascha|pascua|p[âa]ques|ostern|pasqua)\b/i],
      ['halloween', 'Halloween', /[\u{1F383}\u{1F47B}\u{1F578}]/u],
      ['memorial_day', 'Memorial Day', null],
      ['independence_day', 'Independence Day', /\u{1F1FA}\u{1F1F8}|[\u{1F386}\u{1F387}]/u],
      ['new_year', "New Year's", null],
      ['womens_day', "Women's Day", null, /[\u{1F338}\u{1F469}]/u, /\b(?:women|woman|iwd|femme|frau|donna|mujer)\b/i],
      ['grandparents_day', 'Grandparents Day', /[\u{1F474}\u{1F475}]/u, /[\u{1F490}]/u, /\b(?:grandma|grandpa|grandmother|grandfather|grandparent|nana|oma|opa|abuel|nonn)\b/i],
      ['boss_day', "Boss's Day", null, /[\u{1F454}]/u, /\b(?:boss|manager|supervisor|chief|leader|chef|jefe)\b/i],
      ['hanukkah', 'Hanukkah', /[\u{1F54E}\u{2721}]/u, /[\u{1F369}]/u, /\b(?:hanukkah|chanukah|hanuka|chanuka|sufganiyot|menorah|dreidel)\b|חנוכה|סופגני/i],
    ];
    // prettier-ignore
    var BOILERPLATE_THANK_YOU_RE = /\bthank\s+you\s+for\s+(?:booking|reserving|scheduling|confirming|registering|signing\s+up|choosing|contacting|using|visiting|shopping|submitting|attending|joining|your\s+(?:booking|reservation|order|purchase|appointment|payment|registration|submission|business|patience|interest|inquiry|time))\b/gi, BOOKING_BOILERPLATE_NOTES_RE = /\b(?:booking|reservation|confirmation\s*(?:#|number|code|id)?|receipt|invoice|order\s*(?:#|number|id)|itinerary|check-?in|cancel(?:lation)?\s+policy|reschedule)\b/i;
    // prettier-ignore
    var MILESTONE_EMOJI_RE = /[\u{1F393}\u{1F476}\u{1F3E1}\u{1F37E}]/u, MILESTONE_UNAMBIGUOUS_EMOJI_RE = /[\u{1F393}]/u, MILESTONE_CONTEXTUAL_EMOJI_RE = /[\u{1F476}\u{1F3E1}\u{1F37E}]/u, MILESTONE_EMOJI_CONTEXT_RE = /\b(?:congrats|congratulations|celebrat(?:e|ing|ion)|party|shower|housewarming|new\s+home|new\s+house|moving\s+in|moved\s+in|retir(?:e|ing|ement)|promot(?:ed|ion)|engag(?:ed|ement)|graduat(?:e|ing|ion)|new\s+baby|welcome\s+baby|toast|cheers|milestone)\b/i;
    // prettier-ignore
    var NON_POSSESSIVE_S_NAMES_RE = /^(?:lukas|lucas|jonas|thomas|tobias|niklas|markus|marcus|andreas|matthias|mathias|johannes|hannes|julius|marius|elias|silas|linus|titus|justus|magnus|clemens|rasmus|luis|nils|klaus|klaas|hans|lars|jens|dennis|chris|carlos|nicolas|nicholas|james|charles|miles|jules|boris|doris|iris|ines|agnes|alexis|francis|matias|mats|yves|thies)$/i;
    // prettier-ignore
    var CJK_POSSESSIVE_NAME_RE = /^([^\s,;:!?()[\]\-–—]+?)(?:(?:さん|ちゃん|くん)?の|的)\s*(?:お?誕生日|生日|結婚紀念日|结婚纪念日|記念日|紀念日|纪念日)/;
    // prettier-ignore
    var KOREAN_LEADING_NAME_RE = /^([^\n]+?)\s*(?:님(?:의)?\s*)?(?:생일|생신|결혼\s*기념일|기념일)(?:\s|$|!)/;
    // prettier-ignore
    var INTL_TRAILING_NAME_RE = /^(?:hochzeitstag|geburtstag|jubil[äa]um|jubilaeum|jahrestag|ehejubil[äa]um|urodziny|urodzin|rocznica\s+[śs]lubu|rocznica|f[öo]delsedag|br[öo]llopsdag|[åa]rsdag|verjaardag|день\s+рождения|годовщина\s+свадьбы|годовщина|عيد\s+ميلاد|يوم\s+ميلاد|عيد\s+زواج|ذكرى\s+زواج)\s+([^\n]+)/iu;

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

    // Lazily initialized on first classification or name-extraction call so non-classification
    // surfaces (extension popup, non-classification GAS card actions) skip NFD normalization
    // and compilation of all 38 multilingual RegExps during module load.
    var classificationRegexesInitialized = false;
    var STOP_WORDS;
    var NEGATIVE_KEYWORDS;
    var CORPORATE_CONTEXT_RE;
    var HARD_NON_PERSONAL_CONTEXT_RE;
    var NEGATIVE_KEYWORD_RE;
    var BIRTHDAY_KEYWORD_RE;
    var UNAMBIGUOUS_BIRTHDAY_KEYWORD_RE;
    var ANNIVERSARY_KEYWORD_RE;
    var HOLIDAY_COMPILED;
    var SYMPATHY_KEYWORD_RE;
    var GET_WELL_KEYWORD_RE;
    var THANK_YOU_KEYWORD_RE;
    var MILESTONE_KEYWORD_RE;
    var HEBREW_NAME_RE;
    var INTL_PREP_NAME_RE;
    var GREETING_PREFIX_RE;
    var GERMAN_POSSESSIVE_RE;
    var HOLIDAY_PREP_NAME_RE;
    var SUFFIX_DELIM_RE;
    var PREFIX_DELIM_RE;
    var STANDALONE_FALLBACK_GUARD_RE;
    var CELEBRATION_KEYWORD_PREFILTER_RE;
    var CELEBRATION_EMOJI_PREFILTER_RE;
    var SYMPATHY_SUBTYPE_RE;
    var GET_WELL_SUBTYPE_RE;
    var NON_NAME_CHARS_RE;
    var NAME_KEY_VALUE_RE;
    var STANDALONE_NAME_CHARS_RE;
    var NON_NAME_ERRAND_OR_BIZ_RE;

    function ensureClassificationRegexes() {
      if (classificationRegexesInitialized) return;

      var stopWordMap = {};
      for (var swIdx = 0; swIdx < LOCALE_KEYS.length; swIdx++) {
        var swList = LOCALE_RULES[LOCALE_KEYS[swIdx]].stopWords || [];
        for (var swJ = 0; swJ < swList.length; swJ++) {
          var w = swList[swJ].toLowerCase();
          stopWordMap[w] = true;
          stopWordMap[stripDiacritics(w)] = true;
        }
      }
      STOP_WORDS = stopWordMap;

      // prettier-ignore
      var CORP_KWS = 'q1|q2|q3|q4|roadmap|product|sales|strategy|quarterly|marketing|campaign|corporate|enterprise|pipeline|forecast|okr|kpi|revenue|renewal|auto-renew|billing|subscription|lease|contract|webinar|401k|benefits|breakroom|kitchen|slack bot|logistics|banner|newsletter|footer|receipt|template|hr|department|employee|new hire|saas|license|insurance|policy|membership|invoice|promo|promotional|discount|coupon|onboarding|offboarding|payroll|compliance';
      // prettier-ignore
      NEGATIVE_KEYWORDS = ('standup|sync|meeting|appointment|doctor|dentist|1:1|one-on-one|retro|retrospective|planning|sprint|interview|review|call|demo|flight|hotel|check-in|checkout|service|vet|oil change|workout|gym|exam|all-hands|touchpoint|kickoff|feature|bug|triage|seo|brainstorm|landing page|qa|legacy|api|release|go/no-go|town hall|company|macro|templates|code freeze|dark mode|audit|' + CORP_KWS).split('|');
      CORPORATE_CONTEXT_RE = new RegExp('\\b(?:' + CORP_KWS + '|company)\\b', 'i');
      // prettier-ignore
      var ERRAND_VERB_SRC = 'order|buy|purchase|shop(?:\\s+for)?|send|pick\\s*up|pickup|wrap|book|reserve|mail|ship|return|exchange|draft|write|update|edit|review|approve|finalize|design|print|create|build|setup|set\\s+up|configure|cancel|renew|pay|submit|file|upload|download|export|import|sync|clean(?:\\s*up)?|check|confirm|schedule|reschedule|deliver|drop\\s*off';
      // prettier-ignore
      var BIZ_GUARD_SRC = 'workiversary|retirement\\s+plan|401\\s*\\(?k\\)?|info\\s+session|webinar|benefits|subscription|lease|contract|domain|saas|license|insurance|policy|membership|billing|auto-?renew(?:al)?|renewal|templates?|newsletter|banner|footer|receipt|invoice|logistics|slack\\s+bot|breakroom|kitchen|hr|human\\s+resources|people\\s+ops|promo(?:tional)?|discount|coupon|flash\\s+sale|marketing|campaign|onboarding|offboarding|payroll|compliance';
      // prettier-ignore
      HARD_NON_PERSONAL_CONTEXT_RE = new RegExp('^(?:' + ERRAND_VERB_SRC + ')\\b|\\b(?:work|office|company|employment|tenure|service|corporate|job|staff|employee|team|org|department|hr|new\\s+hire|client|customer|partner|vendor)\\s+(?:\\d+(?:st|nd|rd|th|-year)?\\s+)?(?:anniversary|anniv|milestone|birthday|celebration|recognition|appreciation)\\b|\\b\\d+(?:\\s*|-)?(?:yr|yrs|year|years)\\s+(?:work|tenure|service|company|office)\\b|\\b(?:' + BIZ_GUARD_SRC + ')\\b', 'i');

      NEGATIVE_KEYWORD_RE = new RegExp(
        '\\b(' +
          NEGATIVE_KEYWORDS.map(function (kw) {
            return kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          }).join('|') +
          ')\\b',
        'i'
      );

      // prettier-ignore
      BIRTHDAY_KEYWORD_RE = compileKeywordRegex(collectLocaleKeywords('birthdayKeywords').filter(function (kw) { return kw.toLowerCase() !== 'born'; }));
      // prettier-ignore
      UNAMBIGUOUS_BIRTHDAY_KEYWORD_RE = compileKeywordRegex(collectLocaleKeywords('birthdayKeywords').filter(function (kw) { var l = kw.toLowerCase(); return l !== 'anniversaire' && l !== 'aniversário' && l !== 'born'; }));
      ANNIVERSARY_KEYWORD_RE = compileKeywordRegex(collectLocaleKeywords('anniversaryKeywords'));

      // prettier-ignore
      HOLIDAY_COMPILED = HOLIDAY_SPECS.map(function (s) { return { type: s[0], label: s[1], keywordRe: compileKeywordRegex(collectLocaleKeywords('holidayKeywords', s[0])), emojiRe: s[2] || null, contextualEmojiRe: s[3] || null, emojiContextRe: s[4] || null }; });

      SYMPATHY_KEYWORD_RE = compileKeywordRegex(
        collectLocaleKeywords('holidayKeywords', 'sympathy')
      );
      GET_WELL_KEYWORD_RE = compileKeywordRegex(
        collectLocaleKeywords('holidayKeywords', 'get_well')
      );
      THANK_YOU_KEYWORD_RE = compileKeywordRegex(
        collectLocaleKeywords('holidayKeywords', 'thank_you')
      );
      MILESTONE_KEYWORD_RE = compileKeywordRegex(collectLocaleKeywords('milestoneKeywords'));

      var allHolidayKeywords = [];
      for (var hkI = 0; hkI < LOCALE_KEYS.length; hkI++) {
        var holidays = LOCALE_RULES[LOCALE_KEYS[hkI]].holidayKeywords || {};
        var hKeys = Object.keys(holidays);
        for (var hkJ = 0; hkJ < hKeys.length; hkJ++) {
          allHolidayKeywords = allHolidayKeywords.concat(holidays[hKeys[hkJ]]);
        }
      }
      var ALL_HOLIDAY_KEYWORDS = uniqueSortedByLengthDesc(allHolidayKeywords);

      var ALL_CELEBRATION_KEYWORDS = uniqueSortedByLengthDesc(
        collectLocaleKeywords('birthdayKeywords')
          .concat(collectLocaleKeywords('anniversaryKeywords'))
          .concat(collectLocaleKeywords('milestoneKeywords'))
          .concat(ALL_HOLIDAY_KEYWORDS)
      );

      HEBREW_NAME_RE = new RegExp(
        '(?:' +
          uniqueSortedByLengthDesc(
            LOCALE_RULES.he.birthdayKeywords.concat(LOCALE_RULES.he.anniversaryKeywords)
          )
            .map(keywordToPattern)
            .join('|') +
          ')[,:–—-]?\\s+(?:(?:גיל\\s+)?\\d+\\s+)?(?:ל|של\\s*)?([^([,;]+)',
        'i'
      );

      // prettier-ignore
      var intlLocales = ['es','pt','fr','de','it','nl','pl','sv'], intlKws = ['fête'], intlSpaced = [], intlApos = [];
      for (var ilI = 0; ilI < intlLocales.length; ilI++) {
        var loc = LOCALE_RULES[intlLocales[ilI]];
        intlKws = intlKws.concat(
          loc.anniversaryKeywords,
          loc.birthdayKeywords,
          loc.milestoneKeywords
        );
        for (var ilJ = 0; ilJ < loc.prepositions.length; ilJ++) {
          (loc.prepositions[ilJ].indexOf("'") !== -1 ? intlApos : intlSpaced).push(
            loc.prepositions[ilJ]
          );
        }
      }
      // prettier-ignore
      INTL_PREP_NAME_RE = new RegExp(LATIN_BOUNDARY_LEFT + '(?:' + uniqueSortedByLengthDesc(intlKws).map(keywordToPattern).join('|') + ')\\s+(?:(?:' + uniqueSortedByLengthDesc(intlSpaced).map(keywordToPattern).join('|') + ')\\s+|(?:' + uniqueSortedByLengthDesc(intlApos).map(keywordToPattern).join('|') + ')\\s*)([^\\n]+)', 'iu');

      GREETING_PREFIX_RE = new RegExp(
        '^(?:' +
          collectLocaleKeywords('greetingPrefixes').map(keywordToPattern).join('|') +
          '|happy\\s+(?:\\d+(?:st|nd|rd|th)?\\s+)?(?:birthday|bday|b-day|anniversary))' +
          '\\s*[,:–—-]?\\s*(?:(?:[aà]|de|da|do|das|dos|para|for|f[uü]r)\\s+)?([^!?.~*]+)',
        'iu'
      );

      // prettier-ignore
      GERMAN_POSSESSIVE_RE = new RegExp("^([A-Za-z\\u00C0-\\u024F\\u1E00-\\u1EFF][A-Za-z\\u00C0-\\u024F\\u1E00-\\u1EFF\\s&\\-]*?[A-Za-z\\u00C0-\\u024F\\u1E00-\\u1EFF])(['\\u2019]s|s|['\\u2019])\\s+(?:\\d+\\.?\\s+)?(?:" + uniqueSortedByLengthDesc(LOCALE_RULES.de.possessiveKeywords).map(keywordToPattern).join('|') + ')' + LATIN_BOUNDARY_RIGHT, 'iu');

      // prettier-ignore
      HOLIDAY_PREP_NAME_RE = new RegExp(LATIN_BOUNDARY_LEFT + '(?:' + uniqueSortedByLengthDesc(ALL_HOLIDAY_KEYWORDS).map(keywordToPattern).join('|') + ')(?:\\s+(?:lunch|dinner|brunch|breakfast|drinks|coffee|cake|outing|gathering|party|celebration|visit|bbq|gift|flowers|essen|fr[uü]hst[uü]ck|feier|treffen|d[eé]jeuner|d[iî]ner|repas|almuerzo|cena|pranzo)){0,2}\\s+(?:for|with|celebrating|mit|f[uü]r|von|pour|avec|para|con|per)\\s+([^\\n]+)', 'iu');

      var DELIM_EVENT_PATTERN = uniqueSortedByLengthDesc(
        ALL_CELEBRATION_KEYWORDS.concat(['baby', 'shower'])
      )
        .map(keywordToPattern)
        .join('|');
      SUFFIX_DELIM_RE = new RegExp('(?:' + DELIM_EVENT_PATTERN + ')\\s*[:–—-]\\s*([^\\n]+)', 'iu');
      PREFIX_DELIM_RE = new RegExp(
        '^([^\\n:]+?)\\s*[:–—-]\\s*(?:(?:\\d+(?:st|nd|rd|th)?\\s+)?(?:' +
          DELIM_EVENT_PATTERN +
          '))',
        'iu'
      );

      STANDALONE_FALLBACK_GUARD_RE = compileKeywordRegex(
        ALL_CELEBRATION_KEYWORDS.concat(
          'party|event|dinner|lunch|location|reserved|table|budget|cake|drinks|wear|quad|recovery|mariage|jahre'.split(
            '|'
          )
        )
      );

      // prettier-ignore
      var ALL_KEYWORD_RES = [BIRTHDAY_KEYWORD_RE, BORN_CONTEXT_RE, ANNIVERSARY_KEYWORD_RE].concat(HOLIDAY_COMPILED.map(function (h) { return h.keywordRe; })).concat([SYMPATHY_KEYWORD_RE, GET_WELL_KEYWORD_RE, THANK_YOU_KEYWORD_RE, MILESTONE_KEYWORD_RE]);
      // prettier-ignore
      var ALL_EMOJI_RES = [BIRTHDAY_EMOJI_RE, BALLOON_EMOJI_RE, ANNIVERSARY_EMOJI_RE].concat(HOLIDAY_COMPILED.map(function (h) { return h.emojiRe; }).filter(Boolean)).concat(HOLIDAY_COMPILED.map(function (h) { return h.contextualEmojiRe; }).filter(Boolean)).concat([MILESTONE_EMOJI_RE]);

      CELEBRATION_KEYWORD_PREFILTER_RE = buildCombinedPrefilterRegex(ALL_KEYWORD_RES, 'i');
      CELEBRATION_EMOJI_PREFILTER_RE = buildCombinedEmojiPrefilterRegex(ALL_EMOJI_RES);

      SYMPATHY_SUBTYPE_RE = SYMPATHY_KEYWORD_RE;
      GET_WELL_SUBTYPE_RE = GET_WELL_KEYWORD_RE;

      // prettier-ignore
      var NAME_CHARS = "A-Za-z0-9\\u00C0-\\u024F\\u1E00-\\u1EFF\\u0590-\\u05FF\\u0400-\\u04FF\\u0600-\\u06FF\\u3040-\\u30FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uAC00-\\uD7AF\\s&'\\-";
      NON_NAME_CHARS_RE = new RegExp('[^' + NAME_CHARS + ']', 'g');
      NAME_KEY_VALUE_RE = new RegExp(
        '^(?:name|recipient|guest of honor|honoree|for)\\s*[:–—-]\\s*([' + NAME_CHARS + ']+)',
        'i'
      );
      STANDALONE_NAME_CHARS_RE = new RegExp('^[' + NAME_CHARS.replace('0-9', '') + ']+$');
      // prettier-ignore
      NON_NAME_ERRAND_OR_BIZ_RE = new RegExp('^(?:' + ERRAND_VERB_SRC + ')\\b|^\\d+(?:\\s*|-)?(?:yr|yrs|year|years|mo|mos|month|months|day|days)\\b|\\b(?:' + BIZ_GUARD_SRC + '|customer|client|vendor|department|employee|staff|new\\s+hire|email|work|office|company|corporate|enterprise|sales|product|roadmap|quarterly|annual|monthly|weekly|daily)\\b', 'i');

      classificationRegexesInitialized = true;
    }

    function hasNegativeTitleKeyword(title) {
      if (!title) return false;
      var stripped = title.replace(/\b(?:memorial|funeral)\s+service\b/gi, '');
      return NEGATIVE_KEYWORD_RE.test(stripped);
    }

    // prettier-ignore
    function hasContextualBornBirthday(text) { return Boolean(text && BORN_CONTEXT_RE.test(text) && !CORPORATE_CONTEXT_RE.test(text)); }

    function hasContextualBalloonBirthday(text) {
      if (!text || !BALLOON_EMOJI_RE.test(text)) return false;
      return (
        BIRTHDAY_KEYWORD_RE.test(text) ||
        BIRTHDAY_EMOJI_RE.test(text) ||
        BALLOON_CELEBRATION_CONTEXT_RE.test(text)
      );
    }

    // prettier-ignore
    function hasHolidayEmojiMatch(r, t) { return Boolean(t && ((r.emojiRe && r.emojiRe.test(t)) || (r.contextualEmojiRe && r.emojiContextRe && r.contextualEmojiRe.test(t) && r.emojiContextRe.test(t)))); }

    // prettier-ignore
    function hasNonBoilerplateThankYou(t, n) { return THANK_YOU_KEYWORD_RE.test((t || '').replace(BOILERPLATE_THANK_YOU_RE, ' ')) || Boolean(n && !BOOKING_BOILERPLATE_NOTES_RE.test(n) && THANK_YOU_KEYWORD_RE.test(n.replace(BOILERPLATE_THANK_YOU_RE, ' '))); }

    // prettier-ignore
    function hasContextualMilestoneEmoji(t) { return Boolean(t && (MILESTONE_UNAMBIGUOUS_EMOJI_RE.test(t) || (MILESTONE_CONTEXTUAL_EMOJI_RE.test(t) && MILESTONE_EMOJI_CONTEXT_RE.test(t)))); }

    // prettier-ignore
    var OCCASION_CATEGORY_MAP = { birthday: 'birthday', anniversary: 'anniversary', valentines: 'love', valentines_day: 'love', love_romance: 'love', mothers_day: 'mothers_day', fathers_day: 'everyday', thanksgiving: 'thanksgiving', christmas: 'christmas', easter: 'easter', halloween: 'halloween', independence_day: 'patriotic', memorial_day: 'patriotic', new_year: 'new_year', womens_day: 'everyday', grandparents_day: 'everyday', boss_day: 'everyday', hanukkah: 'hanukkah', sympathy: 'sympathy', get_well: 'get_well', thank_you: 'thank_you', milestone: 'everyday', everyday: 'everyday' };

    var THANK_YOU_SUBTYPE_RE = /\b(thank you|thanks|appreciation)\b/i;
    var NEW_BABY_SUBTYPE_RE = /\b(new baby|baby shower|babyparty)\b/i;

    function resolveOccasionCategory(celebrationType, contextText) {
      if (!celebrationType) return 'everyday';
      var normalized = String(celebrationType).toLowerCase().trim();

      if (normalized === 'milestone') {
        var text = String(contextText || '').trim();
        if (text) {
          ensureClassificationRegexes();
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

      if (normalized === 'holiday') {
        return 'holiday';
      }

      if (OCCASION_CATEGORY_MAP[normalized]) {
        return OCCASION_CATEGORY_MAP[normalized];
      }

      if (CATALOG_OCCASIONS[normalized] && normalized !== 'top_overall') {
        return normalized;
      }

      return 'everyday';
    }

    var EMOJI_STRIP_RE =
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{27BF}\u{1F600}-\u{1F64F}\u{1FA00}-\u{1FAFF}]/gu;
    var ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;

    function normalizeRecipientKey(raw) {
      if (raw === null || raw === undefined) return '';
      var str = String(raw).replace(ZERO_WIDTH_RE, '').replace(/[’`]/g, "'");
      if (typeof str.normalize === 'function') {
        str = str.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      }
      return str
        .replace(/'s\b/gi, '')
        .replace(/^[\s.,;:!?~*#_"'()[\]{}<>-]+|[\s.,;:!?~*#_"'()[\]{}<>-]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    }

    function stripLeadingTimePrefixes(text) {
      return text
        .replace(
          /^(?:de|from|von|das|du|בין|מ)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s+(?:a|to|bis|às|à|au|ל|עד|–|-)\s+\d{1,2}(?::\d{2})?\s*(?:[a-z]{0,2})?\s*[,:–—-]?\s*/i,
          ''
        )
        .replace(
          /^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*(?:[-–—]|to|a)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)?\s*[,:–—-]?\s*/i,
          ''
        )
        .replace(/^\d{1,2}(?::\d{2})?\s*(?:am|pm|AM|PM)\s*[,:–—-]?\s*/i, '')
        .replace(/^\d{1,2}:\d{2}\s*[,:–—-]?\s*/i, '');
    }

    function cleanAndValidateName(raw) {
      if (!raw) return null;
      ensureClassificationRegexes();
      var cleaned = raw
        .replace(ZERO_WIDTH_RE, '')
        .replace(EMOJI_STRIP_RE, ' ')
        .replace(/[’`]/g, "'")
        .replace(NON_NAME_CHARS_RE, '')
        .trim();

      cleaned = stripLeadingTimePrefixes(cleaned).trim();

      cleaned = cleaned
        .replace(/^(and|with|for|celebrating|celebrate|honoring|honor|של|ל)\s+/i, '')
        .replace(/\s+(and|with|for|של|ל)$/i, '')
        .replace(/^[~*#_!@$%^+=|:;,.?\-\s]+/, '')
        .replace(/[~*#_!@$%^+=|:;,.?\-\s]+$/, '')
        .trim();

      if (!cleaned || cleaned.length < 2) return null;
      if (/^\d+$/.test(cleaned)) return null;

      var lower = cleaned.toLowerCase();
      if (STOP_WORDS[lower]) return null;

      var tokens = lower.split(/\s+/);
      var allStopWords = true;
      for (var i = 0; i < tokens.length; i++) {
        if (!STOP_WORDS[tokens[i]] && !/^\d+(?:st|nd|rd|th|\.)?$/.test(tokens[i])) {
          allStopWords = false;
          break;
        }
      }
      if (allStopWords) return null;

      if (NON_NAME_ERRAND_OR_BIZ_RE.test(cleaned)) return null;

      for (var j = 0; j < tokens.length; j++) {
        if (NEGATIVE_KEYWORDS.indexOf(tokens[j]) !== -1) return null;
      }

      return cleaned;
    }

    function extractRecipientNameFromLine(line) {
      if (!line) return null;
      ensureClassificationRegexes();
      var cleanLine = line
        .replace(ZERO_WIDTH_RE, '')
        .replace(EMOJI_STRIP_RE, ' ')
        .replace(/[’`]/g, "'")
        .trim();

      cleanLine = stripLeadingTimePrefixes(
        cleanLine.replace(/^[~*#_!@$%^+=|:;,.?\-\s]+/, '').replace(/^\[[^\]]*\]\s*/, '')
      )
        .replace(/^(?:special|reminder|notice|alert|event|note|notes|calendar)\s*[:–—-]\s*/i, '')
        .replace(/^[~*#_!@$%^+=|:;,.?\-\s]+/, '')
        .trim();
      if (!cleanLine) return null;

      // prettier-ignore
      var m, v;
      // prettier-ignore
      if ((m = cleanLine.match(GREETING_PREFIX_RE)) && m[1] && (v = cleanAndValidateName(m[1]))) return v;
      // prettier-ignore
      if (HEBREW_SCRIPT_RE.test(cleanLine) && (m = cleanLine.match(HEBREW_NAME_RE)) && m[1] && (v = cleanAndValidateName(m[1].split(/\s*[(,;]/)[0]))) return v;
      // prettier-ignore
      if ((m = cleanLine.match(INTL_PREP_NAME_RE)) && m[1] && (v = cleanAndValidateName(m[1].split(/\s+(?:organized|hosted|planned|at|in|on|en|à|a)\s+|\s*[(,;]/i)[0]))) return v;
      // prettier-ignore
      if (CJK_SCRIPT_RE.test(cleanLine) && (m = cleanLine.match(CJK_POSSESSIVE_NAME_RE)) && m[1] && (v = cleanAndValidateName(m[1]))) return v;
      // prettier-ignore
      if (HANGUL_SCRIPT_RE.test(cleanLine) && (m = cleanLine.match(KOREAN_LEADING_NAME_RE)) && m[1] && (v = cleanAndValidateName(m[1]))) return v;
      // prettier-ignore
      if ((m = cleanLine.match(GERMAN_POSSESSIVE_RE)) && m[1]) { var deS = m[2] || '', deC = m[1]; if (deS === 's' || deS === 'S') { var fullDe = deC + deS, ws = fullDe.trim().split(/\s+/); if (NON_POSSESSIVE_S_NAMES_RE.test(ws[ws.length - 1])) deC = fullDe; } if ((v = cleanAndValidateName(deC))) return v; }

      // prettier-ignore
      if ((m = cleanLine.match(/^(.*?)(?:'s|(?<=s)')\s+(?:(?:\d+(?:st|nd|rd|th)?\s+)?(?:birthday|bday|b-day|anniversary|wedding|celebration|party|baby shower|baby|shower|graduation|retirement|promotion|housewarming|milestone|funeral|memorial(?:\s+service)?|sympathy))/i)) && m[1] && (v = cleanAndValidateName(m[1]))) return v;
      // prettier-ignore
      if ((m = cleanLine.match(/(?:sympathy|funeral|memorial|bereavement|condolences?|get well|speedy recovery|feel better|thank you)(?:\s+(?:visit|service|dinner|lunch|note|card|gift|basket|flowers|support))?\s+(?:for|to|of)\s+([^\n]+)/i)) && m[1] && (v = cleanAndValidateName(m[1].split(TAIL_SPLIT_RE)[0]))) return v;
      // prettier-ignore
      if ((m = cleanLine.match(/^(?:get\s+well(?:\s+soon)?|feel\s+better(?:\s+soon)?|speedy\s+recovery|thank\s+you)\s*[,:–—-]?\s+([^!?.~*]+)/i)) && m[1] && (v = cleanAndValidateName(m[1].split(TAIL_SPLIT_RE)[0]))) return v;
      // prettier-ignore
      if ((m = cleanLine.match(/(?:birthday|bday|b-day|anniversary|wedding|party|celebration|baby shower|baby|shower|graduation|retirement|promotion|housewarming|milestone)(?:\s+(?:lunch|dinner|brunch|breakfast|drinks|coffee|cake|outing|gathering|party|celebration|meeting|call|sync|check-?in)){0,2}\s+(?:for|of|with|celebrating)\s+([^\n]+)/i)) && m[1] && (v = cleanAndValidateName(m[1].split(TAIL_SPLIT_RE)[0]))) return v;
      // prettier-ignore
      if (HOLIDAY_PREP_GUARD_RE.test(cleanLine) && (m = cleanLine.match(HOLIDAY_PREP_NAME_RE)) && m[1] && (v = cleanAndValidateName(m[1].split(TAIL_SPLIT_RE)[0]))) return v;
      var hasDelim = DELIM_CHAR_RE.test(cleanLine);
      // prettier-ignore
      if (hasDelim && (m = cleanLine.match(SUFFIX_DELIM_RE)) && m[1] && (v = cleanAndValidateName(m[1].split(TAIL_SPLIT_RE)[0]))) return v;
      // prettier-ignore
      if (hasDelim && (m = cleanLine.match(PREFIX_DELIM_RE)) && m[1] && (v = cleanAndValidateName(m[1]))) return v;
      // prettier-ignore
      if ((m = cleanLine.match(/^([^\n]+?)\s+(?:birthday|bday|b-day|anniversary|celebration|graduation|retirement|baby\s+shower|geburtstag)/i)) && m[1] && (v = cleanAndValidateName(m[1]))) return v;
      // prettier-ignore
      if ((m = cleanLine.match(INTL_TRAILING_NAME_RE)) && m[1] && (v = cleanAndValidateName(m[1].split(/\s*[(,;]/)[0]))) return v;
      // prettier-ignore
      if (hasDelim && (m = cleanLine.match(NAME_KEY_VALUE_RE)) && m[1] && (v = cleanAndValidateName(m[1]))) return v;

      if (
        STANDALONE_NAME_CHARS_RE.test(cleanLine) &&
        !STANDALONE_FALLBACK_GUARD_RE.test(cleanLine)
      ) {
        var vDirect = cleanAndValidateName(cleanLine);
        if (vDirect) return vDirect;
      }

      return null;
    }

    function extractRecipientName(text) {
      if (!text) return null;
      ensureClassificationRegexes();
      var clean = text.replace(ZERO_WIDTH_RE, '');
      var lines = clean.split(/\r?\n+/);
      for (var i = 0; i < lines.length; i++) {
        var name = extractRecipientNameFromLine(lines[i]);
        if (name) return name;
      }
      return null;
    }

    var ignoreListIndexCache =
      typeof WeakMap === 'function' && typeof Set === 'function' ? new WeakMap() : null;

    function getIgnoreEntryToken(entry) {
      if (!entry) return '';
      if (typeof entry === 'string') return entry;
      if (typeof entry === 'object') {
        return (
          '\x01' +
          (entry.id ? String(entry.id) : '') +
          '\x00' +
          (entry.normalizedTitle || '') +
          '\x00' +
          (entry.title || '')
        );
      }
      return '';
    }

    function getOrBuildIgnoreListIndex(list) {
      var len = list.length;
      var first = getIgnoreEntryToken(list[0]);
      var mid = len > 2 ? getIgnoreEntryToken(list[len >> 1]) : '';
      var last = len > 1 ? getIgnoreEntryToken(list[len - 1]) : '';
      var cached = ignoreListIndexCache.get(list);
      if (
        cached &&
        cached.length === len &&
        cached.first === first &&
        cached.mid === mid &&
        cached.last === last
      ) {
        return cached;
      }

      var titles = new Set();
      var ids = new Set();
      for (var i = 0; i < len; i++) {
        var entry = list[i];
        if (!entry) continue;
        if (typeof entry === 'string') {
          var s = entry.trim();
          if (!s) continue;
          ids.add(s);
          titles.add(s.toLowerCase().replace(/\s+/g, ' '));
        } else if (typeof entry === 'object') {
          var eid = entry.id ? String(entry.id).trim() : '';
          if (eid) ids.add(eid);
          var et = String(entry.normalizedTitle || entry.title || '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ');
          if (et) titles.add(et);
        }
      }

      var index = {
        length: len,
        first: first,
        mid: mid,
        last: last,
        titles: titles,
        ids: ids,
      };
      ignoreListIndexCache.set(list, index);
      return index;
    }

    function isIgnoredByUserList(safeTitle, ignoreListOrOptions) {
      if (!ignoreListOrOptions) return false;
      var list = Array.isArray(ignoreListOrOptions)
        ? ignoreListOrOptions
        : ignoreListOrOptions.ignoreList || ignoreListOrOptions.ignoredEvents;
      if (!Array.isArray(list) || list.length === 0) return false;
      var evId =
        !Array.isArray(ignoreListOrOptions) && ignoreListOrOptions.eventId
          ? String(ignoreListOrOptions.eventId).trim()
          : '';
      var normTitle = safeTitle ? safeTitle.toLowerCase().replace(/\s+/g, ' ') : '';
      if (!evId && !normTitle) return false;

      if (ignoreListIndexCache && typeof Set === 'function') {
        var index = getOrBuildIgnoreListIndex(list);
        if (evId) {
          if (index.ids.has(evId)) return true;
          var pos = 1;
          var idx;
          while ((idx = evId.indexOf('_', pos)) !== -1) {
            if (index.ids.has(evId.slice(0, idx))) return true;
            pos = idx + 1;
          }
        }
        return Boolean(normTitle && index.titles.has(normTitle));
      }

      var baseId = evId && evId.indexOf('_') !== -1 ? evId.split('_')[0] : '';
      for (var i = 0; i < list.length; i++) {
        var entry = list[i];
        if (!entry) continue;
        if (typeof entry === 'string') {
          var s = entry.trim();
          if (!s) continue;
          if (evId && (s === evId || (baseId && s === baseId) || evId.indexOf(s + '_') === 0)) {
            return true;
          }
          if (normTitle && s.toLowerCase().replace(/\s+/g, ' ') === normTitle) return true;
        } else if (typeof entry === 'object') {
          var eid = entry.id ? String(entry.id).trim() : '';
          if (
            evId &&
            eid &&
            (eid === evId || (baseId && eid === baseId) || evId.indexOf(eid + '_') === 0)
          ) {
            return true;
          }
          var et = String(entry.normalizedTitle || entry.title || '')
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ');
          if (normTitle && et && et === normTitle) return true;
        }
      }
      return false;
    }

    // prettier-ignore
    function formatOrdinal(num) { var n = parseInt(num, 10); if (!isFinite(n) || n < 1) return ''; var m = n % 100; if (m >= 11 && m <= 13) return n + 'th'; var d = n % 10; return n + (d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th'); }

    // prettier-ignore
    function extractMilestoneMetadata(title, notes, cType, eventDate) {
      if (cType !== 'birthday' && cType !== 'anniversary') return { ordinalNumber: null, originYear: null, milestoneNumber: null, milestoneLabel: null, isMilestone: false };
      var ey = new Date().getFullYear(), d = eventDate, s, p, ym, dt;
      if (typeof d === 'number' && isFinite(d) && d >= 1900 && d <= 2200) ey = Math.floor(d);
      else if (d instanceof Date && !isNaN(d.getTime())) ey = d.getFullYear();
      else if (typeof d === 'string' && (s = d.trim())) { if ((p = parseLocalDateString(s)) && p.year) ey = p.year; else if ((ym = s.match(/^(\d{4})\b/)) && +ym[1] >= 1900 && +ym[1] <= 2200) ey = +ym[1]; else if (!isNaN((dt = new Date(s)).getTime())) ey = dt.getFullYear(); }
      var preRe = /(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+$/i;
      var postRe = /^\s+(?:of\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|ave|street|st|rd|road|blvd|ln|lane|dr|drive|fl|floor|ste|suite|apt|pl|ct|way)\b/i;
      var yRes = [/[([]\s*((?:19|20)\d{2})\s*[)\]]/g, /\b(?:b\.?|born|dob|since|est\.?|married|m\.?|started|together\s+since)\s*[:-]?\s*((?:19|20)\d{2})\b/gi, /\b((?:19|20)\d{2})-\d{2}-\d{2}\b/g, /\b\d{1,2}[/-]\d{1,2}[/-]((?:19|20)\d{2})\b/g];
      function getOrd(t) { if (!t) return null; var re = /\b(\d{1,3})(?:st|nd|rd|th)\b/gi, m, n; while ((m = re.exec(t)) !== null) { n = +m[1]; if (n >= 1 && n <= 120 && !preRe.test(t.slice(Math.max(0, m.index - 14), m.index)) && !postRe.test(t.slice(m.index + m[0].length, m.index + m[0].length + 18))) return n; } var tm = t.match(/\b(?:turning|turns)\s+(\d{1,3})\b/i); return tm && +tm[1] >= 1 && +tm[1] <= 120 ? +tm[1] : null; }
      function getYr(t) { if (!t) return null; for (var i = 0; i < yRes.length; i++) { var r = yRes[i], m, y, a; r.lastIndex = 0; while ((m = r.exec(t)) !== null) { y = +m[1]; a = ey - y; if (y >= 1900 && y < ey && a >= 1 && a <= 120) return y; } } return null; }
      var ord = getOrd(title); if (ord === null && notes) ord = getOrd(notes);
      var oy = getYr(title); if (oy === null && notes) oy = getYr(notes);
      var num = ord !== null ? ord : oy !== null ? ey - oy : null;
      var isM = Boolean(num && num >= 1 && num <= 120 && (cType === 'anniversary' ? num === 1 || (num >= 5 && num % 5 === 0) : { 1: 1, 13: 1, 16: 1, 18: 1, 21: 1, 25: 1, 65: 1, 75: 1, 85: 1, 95: 1 }[num] || (num >= 30 && num % 10 === 0)));
      return { ordinalNumber: ord, originYear: oy, milestoneNumber: num, milestoneLabel: num !== null ? formatOrdinal(num) + (cType === 'anniversary' ? ' Anniversary' : ' Birthday') : null, isMilestone: isM };
    }

    function classifyEvent(title, notes, ignoreListOrOptions, eventDate) {
      function noMatch() {
        return {
          isCelebration: false,
          celebrationType: null,
          recipientName: null,
          confidenceScore: 0,
        };
      }
      // prettier-ignore
      var evDate = eventDate, ignOpts = ignoreListOrOptions;
      // prettier-ignore
      if (ignOpts instanceof Date || typeof ignOpts === 'string' || typeof ignOpts === 'number') { evDate = ignOpts; ignOpts = null; } else if (evDate === undefined && ignOpts && typeof ignOpts === 'object' && !Array.isArray(ignOpts) && ignOpts.eventDate !== undefined) { evDate = ignOpts.eventDate; }
      var safeTitle = (title || '').replace(ZERO_WIDTH_RE, '').trim();
      var cleanedNotes = cleanExistingNotes(notes || '');
      var safeNotes = cleanedNotes.replace(ZERO_WIDTH_RE, '').trim();
      var combined = (safeTitle + ' ' + safeNotes).trim();

      if (!combined) return noMatch();

      ensureClassificationRegexes();

      if (
        !CELEBRATION_KEYWORD_PREFILTER_RE.test(combined) &&
        !CELEBRATION_EMOJI_PREFILTER_RE.test(combined)
      ) {
        return noMatch();
      }

      if (isIgnoredByUserList(safeTitle, ignOpts)) return noMatch();

      if (HARD_NON_PERSONAL_CONTEXT_RE.test(safeTitle)) {
        return noMatch();
      }

      var extractedTitleName;
      function getExtractedTitleName() {
        if (extractedTitleName === undefined) {
          extractedTitleName = extractRecipientName(safeTitle);
        }
        return extractedTitleName;
      }

      var personalCelebrationSignal;
      function hasPersonalCelebrationSignal() {
        if (personalCelebrationSignal === undefined) {
          personalCelebrationSignal =
            !CORPORATE_CONTEXT_RE.test(safeTitle) &&
            (PERSONAL_CELEBRATION_OVERRIDE_RE.test(safeTitle) ||
              ((BIRTHDAY_KEYWORD_RE.test(safeTitle) ||
                BIRTHDAY_EMOJI_RE.test(safeTitle) ||
                ANNIVERSARY_KEYWORD_RE.test(safeTitle) ||
                ANNIVERSARY_EMOJI_RE.test(safeTitle)) &&
                Boolean(getExtractedTitleName())));
        }
        return personalCelebrationSignal;
      }

      if (hasNegativeTitleKeyword(safeTitle) && !hasPersonalCelebrationSignal()) {
        return noMatch();
      }

      var celebrationType = null;
      var matchedKeyword = '';
      var baseConfidence = 0.9;
      var occasionCategory = 'everyday';

      function pickMatch(text, kwRe, emRe, fallback) {
        var kw = text.match(kwRe);
        var em = emRe ? text.match(emRe) : null;
        return kw ? kw[0] : em ? em[0] : fallback;
      }

      // prettier-ignore
      if (UNAMBIGUOUS_BIRTHDAY_KEYWORD_RE.test(safeTitle) || BIRTHDAY_EMOJI_RE.test(safeTitle) || hasContextualBalloonBirthday(safeTitle) || hasContextualBornBirthday(safeTitle)) {
        celebrationType = 'birthday';
        matchedKeyword = pickMatch(safeTitle, UNAMBIGUOUS_BIRTHDAY_KEYWORD_RE, BIRTHDAY_EMOJI_RE, BALLOON_EMOJI_RE.test(safeTitle) ? '🎈' : BORN_CONTEXT_RE.test(safeTitle) ? 'born' : 'birthday');
      } else if (ANNIVERSARY_KEYWORD_RE.test(safeTitle) || ANNIVERSARY_EMOJI_RE.test(safeTitle)) {
        celebrationType = 'anniversary';
        matchedKeyword = pickMatch(safeTitle, ANNIVERSARY_KEYWORD_RE, ANNIVERSARY_EMOJI_RE, 'anniversary');
      } else if (BIRTHDAY_KEYWORD_RE.test(safeTitle)) {
        celebrationType = 'birthday';
        matchedKeyword = pickMatch(safeTitle, BIRTHDAY_KEYWORD_RE, null, 'birthday');
      } else if (UNAMBIGUOUS_BIRTHDAY_KEYWORD_RE.test(combined) || BIRTHDAY_EMOJI_RE.test(combined) || hasContextualBalloonBirthday(combined) || hasContextualBornBirthday(combined)) {
        celebrationType = 'birthday';
        matchedKeyword = pickMatch(combined, UNAMBIGUOUS_BIRTHDAY_KEYWORD_RE, BIRTHDAY_EMOJI_RE, BALLOON_EMOJI_RE.test(combined) ? '🎈' : BORN_CONTEXT_RE.test(combined) ? 'born' : 'birthday');
      } else if (ANNIVERSARY_KEYWORD_RE.test(combined) || ANNIVERSARY_EMOJI_RE.test(combined)) {
        celebrationType = 'anniversary';
        matchedKeyword = pickMatch(combined, ANNIVERSARY_KEYWORD_RE, ANNIVERSARY_EMOJI_RE, 'anniversary');
      } else if (BIRTHDAY_KEYWORD_RE.test(combined)) {
        celebrationType = 'birthday';
        matchedKeyword = pickMatch(combined, BIRTHDAY_KEYWORD_RE, null, 'birthday');
      } else {
        // prettier-ignore
        for (var hIdx = 0; hIdx < HOLIDAY_COMPILED.length; hIdx++) { if (HOLIDAY_COMPILED[hIdx].keywordRe.test(combined)) { celebrationType = HOLIDAY_COMPILED[hIdx].type; matchedKeyword = HOLIDAY_COMPILED[hIdx].label; break; } }
        // prettier-ignore
        if (!celebrationType) { for (var eIdx = 0; eIdx < HOLIDAY_COMPILED.length; eIdx++) { if (hasHolidayEmojiMatch(HOLIDAY_COMPILED[eIdx], combined)) { celebrationType = HOLIDAY_COMPILED[eIdx].type; matchedKeyword = HOLIDAY_COMPILED[eIdx].label; break; } } }
        if (!celebrationType && SYMPATHY_KEYWORD_RE.test(combined)) {
          celebrationType = 'sympathy';
          matchedKeyword = pickMatch(combined, SYMPATHY_KEYWORD_RE, null, 'sympathy');
          baseConfidence = 0.85;
        } else if (!celebrationType && GET_WELL_KEYWORD_RE.test(combined)) {
          celebrationType = 'get_well';
          matchedKeyword = pickMatch(combined, GET_WELL_KEYWORD_RE, null, 'get well');
          baseConfidence = 0.85;
        } else if (!celebrationType && hasNonBoilerplateThankYou(safeTitle, safeNotes)) {
          celebrationType = 'thank_you';
          matchedKeyword = pickMatch(combined, THANK_YOU_KEYWORD_RE, null, 'thank you');
          baseConfidence = 0.85;
        } else if (
          !celebrationType &&
          (MILESTONE_KEYWORD_RE.test(combined) || hasContextualMilestoneEmoji(combined))
        ) {
          if (hasNegativeTitleKeyword(combined) && !hasPersonalCelebrationSignal()) {
            return noMatch();
          }
          celebrationType = 'milestone';
          matchedKeyword = pickMatch(
            combined,
            MILESTONE_KEYWORD_RE,
            MILESTONE_EMOJI_RE,
            'milestone'
          );
          baseConfidence = 0.85;
        }
      }

      if (!celebrationType) return noMatch();

      occasionCategory = resolveOccasionCategory(celebrationType, matchedKeyword + ' ' + combined);

      var recipientName = getExtractedTitleName();
      if (!recipientName && safeNotes) {
        recipientName = extractRecipientName(safeNotes);
      }

      var confidenceScore = recipientName ? Math.min(1.0, baseConfidence + 0.05) : baseConfidence;
      var ageMeta = extractMilestoneMetadata(safeTitle, safeNotes, celebrationType, evDate);

      return {
        isCelebration: true,
        celebrationType: celebrationType,
        recipientName: recipientName,
        confidenceScore: confidenceScore,
        matchedKeyword: matchedKeyword,
        occasionCategory: occasionCategory,
        ordinalNumber: ageMeta.ordinalNumber,
        originYear: ageMeta.originYear,
        milestoneNumber: ageMeta.milestoneNumber,
        milestoneLabel: ageMeta.milestoneLabel,
        isMilestone: ageMeta.isMilestone,
      };
    }

    function normalizeHttpsUrl(url) {
      if (!url) return '';
      return String(url)
        .trim()
        .replace(/^http:\/\//i, 'https://');
    }

    var FULL_CATALOG_CACHE = null;

    function normalizeCatalogItem(item) {
      if (!item || typeof item !== 'object') return item;
      var copy = {};
      for (var key in item) {
        if (Object.prototype.hasOwnProperty.call(item, key)) {
          copy[key] = item[key];
        }
      }
      var encodedId = encodeURIComponent(String(item.id || ''));
      copy.detailUrl = normalizeHttpsUrl(
        item.detailUrl ||
          'https://www.floristone.com/detail.cfm?dcode=' +
            encodedId +
            '&source_id=aff&affiliateid=' +
            FLORIST_ONE_AFFILIATE_ID
      );
      copy.cartUrl = normalizeHttpsUrl(
        item.cartUrl ||
          'https://www.floristone.com/cart.cfm?dcode=' +
            encodedId +
            '&source_id=aff&affiliateid=' +
            FLORIST_ONE_AFFILIATE_ID
      );
      return copy;
    }

    function resolveProductIds(ids, limit) {
      if (!ids || !ids.length) return [];
      var count = typeof limit === 'number' && limit > 0 ? Math.min(limit, ids.length) : ids.length;
      var result = [];
      for (var i = 0; i < count; i++) {
        var product = CATALOG_PRODUCTS[ids[i]];
        if (product) {
          result.push(normalizeCatalogItem(product));
        }
      }
      return result;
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
      var day = date.getUTCDate();
      var md = month * 100 + day;
      if ((md >= 1226 && md <= 1231) || (md >= 101 && md <= 105)) return 'new_year';
      if (md >= 201 && md <= 214) return 'love';
      if (md >= 501 && md <= 514) return 'mothers_day';
      if (md >= 301 && md <= 531) return 'seasonal_spring';
      if (md >= 628 && md <= 705) return 'patriotic';
      if (md >= 601 && md <= 831) return 'seasonal_summer';
      if (md >= 901 && md <= 1130) return 'seasonal_fall';
      if (md >= 1201 && md <= 1225) return 'seasonal_winter';
      return 'top_overall';
    }

    function getBestsellers(occasion, limit, referenceDate) {
      var occ = (occasion || 'everyday').toLowerCase().trim();
      var lim = typeof limit === 'number' && limit > 0 ? limit : 5;
      if (occ === 'top_overall' || occ === 'holiday') {
        var seasonKey = getSeasonKeyForDate(referenceDate);
        var seasonalIds =
          CATALOG_OCCASIONS[seasonKey] ||
          CATALOG_OCCASIONS['top_overall'] ||
          CATALOG_OCCASIONS['everyday'] ||
          [];
        return resolveProductIds(seasonalIds, lim);
      }
      var resolved = CATALOG_OCCASIONS[occ] ? occ : OCCASION_CATEGORY_MAP[occ] || 'everyday';
      var ids = CATALOG_OCCASIONS[resolved] || CATALOG_OCCASIONS['everyday'] || [];
      return resolveProductIds(ids, lim);
    }

    function getFullCatalog() {
      if (!FULL_CATALOG_CACHE) {
        var normalized = {};
        for (var occ in CATALOG_OCCASIONS) {
          if (Object.prototype.hasOwnProperty.call(CATALOG_OCCASIONS, occ)) {
            normalized[occ] = resolveProductIds(CATALOG_OCCASIONS[occ]);
          }
        }
        FULL_CATALOG_CACHE = normalized;
      }
      return FULL_CATALOG_CACHE;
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
      if (partner.unsupported === true) {
        return false;
      }
      if (
        !partner.affiliateUrlTemplate ||
        !/^https:\/\//i.test(String(partner.affiliateUrlTemplate).trim())
      ) {
        return false;
      }
      if (partner.active && partner.verified) {
        return Boolean(resolvePartnerAffiliateId(partner, overrides, explicitAffiliateId));
      }
      if (partner.category === 'digital_gift_card' || partner.supportsAddresslessLink) {
        return Boolean(resolveInjectedPartnerAffiliateId(partner, overrides, explicitAffiliateId));
      }
      return false;
    }

    function getAddresslessPartners(options) {
      options = options || {};
      var region =
        options.region || options.locale
          ? detectUserRegion(options.region || options.locale)
          : undefined;
      return PARTNER_REGISTRY.filter(function (partner) {
        if (!partner.supportsAddresslessLink) return false;
        if (
          !options.includeInactive &&
          !isPartnerEnabled(partner, options.credentials, options.affiliateId)
        ) {
          return false;
        }
        if (region) {
          return (
            partner.isGlobal ||
            partner.supportedRegions.indexOf('GLOBAL') !== -1 ||
            partner.supportedRegions.indexOf(region) !== -1
          );
        }
        return true;
      });
    }

    function buildAddresslessGiftUrl(partnerIdOrOptions, maybeOptions) {
      var opts =
        typeof partnerIdOrOptions === 'string' ? maybeOptions || {} : partnerIdOrOptions || {};
      var partnerId = typeof partnerIdOrOptions === 'string' ? partnerIdOrOptions : opts.partnerId;
      var partner = partnerId
        ? getPartnerById(partnerId)
        : getAddresslessPartners({
            region: opts.region || opts.locale,
            credentials: opts.credentials,
            affiliateId: opts.affiliateId,
          })[0];
      if (
        !partner ||
        !partner.supportsAddresslessLink ||
        !isPartnerEnabled(partner, opts.credentials, opts.affiliateId)
      ) {
        return '';
      }
      var aff = resolvePartnerAffiliateId(partner, opts.credentials, opts.affiliateId);
      if (!aff) return '';
      var surface = sanitizeTrackingToken(opts.surface, 'direct');
      var occasion = sanitizeTrackingToken(opts.occasion, 'general');
      var subId = opts.subId
        ? sanitizeSubId(opts.subId)
        : buildAffiliateSubId(surface, occasion, opts.slot || 'addressless');
      var amt =
        typeof opts.amount === 'number' && isFinite(opts.amount) && opts.amount > 0
          ? opts.amount
          : partner.defaultAmount || 50;
      var rendered = partner.affiliateUrlTemplate
        .replace(/\{amount\}/g, encodeURIComponent(String(amt)))
        .replace(/\{occasion\}/g, encodeURIComponent(occasion))
        .replace(/\{subId\}/g, encodeURIComponent(subId))
        .replace(/\{affiliateId\}/g, encodeURIComponent(aff))
        .replace(/\{surface\}/g, encodeURIComponent(surface));
      return enforceHttps(normalizeHttpsUrl(rendered));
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
    // prettier-ignore
    var MONTH_NAMES_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

    var MS_PER_DAY = 24 * 60 * 60 * 1000;

    function padTwoDigits(n) {
      return n < 10 ? '0' + n : String(n);
    }

    function isValidCalendarDate(year, month, day) {
      if (
        typeof year !== 'number' ||
        typeof month !== 'number' ||
        typeof day !== 'number' ||
        !isFinite(year) ||
        !isFinite(month) ||
        !isFinite(day) ||
        Math.floor(year) !== year ||
        Math.floor(month) !== month ||
        Math.floor(day) !== day
      ) {
        return false;
      }
      if (month < 1 || month > 12 || day < 1 || day > 31) return false;
      var check = new Date(Date.UTC(year, month - 1, day));
      return (
        check.getUTCFullYear() === year &&
        check.getUTCMonth() === month - 1 &&
        check.getUTCDate() === day
      );
    }

    function parseLocalDateString(dateStr) {
      if (typeof dateStr !== 'string') return null;
      var match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) return null;
      var year = parseInt(match[1], 10);
      var month = parseInt(match[2], 10);
      var day = parseInt(match[3], 10);
      if (!isValidCalendarDate(year, month, day)) return null;
      return { year: year, month: month, day: day };
    }

    function computeDaysUntilCalendarDate(year, month, day, referenceNow) {
      if (!isValidCalendarDate(year, month, day)) return null;
      var now =
        referenceNow instanceof Date && !isNaN(referenceNow.getTime()) ? referenceNow : new Date();
      var targetDayUtc = Date.UTC(year, month - 1, day);
      var todayDayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      return Math.round((targetDayUtc - todayDayUtc) / MS_PER_DAY);
    }

    function computeDaysUntilLocalDate(dateStr, referenceNow) {
      if (!dateStr) return null;
      var rawStr = String(dateStr).trim();
      var parsed = parseLocalDateString(rawStr);
      if (!parsed) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(rawStr)) return null;
        var dt = new Date(dateStr);
        if (isNaN(dt.getTime())) return null;
        parsed = {
          year: dt.getFullYear(),
          month: dt.getMonth() + 1,
          day: dt.getDate(),
        };
      }
      return computeDaysUntilCalendarDate(parsed.year, parsed.month, parsed.day, referenceNow);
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
        if (isValidCalendarDate(year, month, day)) {
          return new Date(year, month - 1, day, 12, 0, 0);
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

    function formatShortCalendarDate(d) {
      if (!d || !(d instanceof Date) || isNaN(d.getTime())) return '';
      return (
        WEEKDAY_NAMES_SHORT[d.getDay()] + ', ' + MONTH_NAMES_SHORT[d.getMonth()] + ' ' + d.getDate()
      );
    }

    function addCalendarDays(d, deltaDays) {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays, 12, 0, 0);
    }

    function getNthWeekdayOfMonth(year, monthIndex, weekday, nth) {
      var firstOfMonth = new Date(year, monthIndex, 1, 12, 0, 0);
      var offset = (weekday - firstOfMonth.getDay() + 7) % 7;
      var day = 1 + offset + (nth - 1) * 7;
      return new Date(year, monthIndex, day, 12, 0, 0);
    }

    function getLastWeekdayOfMonth(year, monthIndex, weekday) {
      var lastOfMonth = new Date(year, monthIndex + 1, 0, 12, 0, 0);
      var offset = (lastOfMonth.getDay() - weekday + 7) % 7;
      return new Date(year, monthIndex, lastOfMonth.getDate() - offset, 12, 0, 0);
    }

    var FLORAL_HOLIDAY_BLACKOUTS = [
      {
        id: 'new_years_day',
        name: "New Year's Day",
        regions: ['US', 'CA'],
        resolveDate: function (year) {
          return new Date(year, 0, 1, 12, 0, 0);
        },
      },
      {
        id: 'memorial_day',
        name: 'Memorial Day',
        regions: ['US'],
        resolveDate: function (year) {
          return getLastWeekdayOfMonth(year, 4, 1);
        },
      },
      {
        id: 'canada_day',
        name: 'Canada Day',
        regions: ['CA'],
        resolveDate: function (year) {
          return new Date(year, 6, 1, 12, 0, 0);
        },
      },
      {
        id: 'independence_day',
        name: 'Independence Day',
        regions: ['US'],
        resolveDate: function (year) {
          return new Date(year, 6, 4, 12, 0, 0);
        },
      },
      {
        id: 'labor_day',
        name: 'Labor Day',
        regions: ['US', 'CA'],
        resolveDate: function (year) {
          return getNthWeekdayOfMonth(year, 8, 1, 1);
        },
      },
      {
        id: 'thanksgiving',
        name: 'Thanksgiving',
        regions: ['US'],
        resolveDate: function (year) {
          return getNthWeekdayOfMonth(year, 10, 4, 4);
        },
      },
      {
        id: 'christmas_day',
        name: 'Christmas Day',
        regions: ['US', 'CA'],
        resolveDate: function (year) {
          return new Date(year, 11, 25, 12, 0, 0);
        },
      },
    ];

    function getFloralHolidayBlackouts(year, region) {
      var numericYear =
        typeof year === 'number' && isFinite(year) ? Math.floor(year) : new Date().getFullYear();
      var normalizedRegion = region ? detectUserRegion(region) : null;
      var holidays = [];
      for (var i = 0; i < FLORAL_HOLIDAY_BLACKOUTS.length; i++) {
        var entry = FLORAL_HOLIDAY_BLACKOUTS[i];
        if (
          normalizedRegion &&
          isNorthAmericaRegion(normalizedRegion) &&
          entry.regions.indexOf(normalizedRegion) === -1
        ) {
          continue;
        }
        var dt = entry.resolveDate(numericYear);
        holidays.push({
          id: entry.id,
          name: entry.name,
          date: formatDeliveryDateIso(dt),
          regions: entry.regions.slice(),
        });
      }
      return holidays;
    }

    function getFloralHolidayName(value, region) {
      var d = parseLocalCalendarDate(value);
      if (!d) return null;
      var targetIso = formatDeliveryDateIso(d);
      var holidays = getFloralHolidayBlackouts(d.getFullYear(), region);
      for (var i = 0; i < holidays.length; i++) {
        if (holidays[i].date === targetIso) {
          return holidays[i].name;
        }
      }
      return null;
    }

    function getCutoffHourForDayOfWeek(dayOfWeek) {
      if (dayOfWeek >= 1 && dayOfWeek <= 5) return 15;
      if (dayOfWeek === 6) return 14;
      return null;
    }

    function isBlockedDeliveryDate(dateObj, region, nowDate) {
      if (!dateObj || !(dateObj instanceof Date) || isNaN(dateObj.getTime())) return true;
      var refNow = nowDate instanceof Date && !isNaN(nowDate.getTime()) ? nowDate : new Date();
      var days = computeDaysUntilCalendarDate(
        dateObj.getFullYear(),
        dateObj.getMonth() + 1,
        dateObj.getDate(),
        refNow
      );
      if (days === null || days < 0) return true;
      var dow = dateObj.getDay();
      if (dow === 0) return true;
      if (getFloralHolidayName(dateObj, region)) return true;
      if (days === 0) {
        var cutoffHr = getCutoffHourForDayOfWeek(dow);
        if (cutoffHr === null) return true;
        var nowMins = refNow.getHours() * 60 + refNow.getMinutes();
        if (nowMins >= cutoffHr * 60) return true;
      }
      return false;
    }

    function findNextValidDeliveryDate(fromDateObj, region, nowDate, includeStart) {
      var refNow = nowDate instanceof Date && !isNaN(nowDate.getTime()) ? nowDate : new Date();
      var base = parseLocalCalendarDate(fromDateObj) || parseLocalCalendarDate(refNow);
      if (!base) return null;
      var startOffset = includeStart ? 0 : 1;
      for (var offset = startOffset; offset <= 14; offset++) {
        var candidate = addCalendarDays(base, offset);
        if (!isBlockedDeliveryDate(candidate, region, refNow)) {
          return candidate;
        }
      }
      return null;
    }

    function findPreviousValidDeliveryDate(fromDateObj, region, nowDate) {
      var refNow = nowDate instanceof Date && !isNaN(nowDate.getTime()) ? nowDate : new Date();
      var base = parseLocalCalendarDate(fromDateObj);
      if (!base) return null;
      for (var offset = 1; offset <= 7; offset++) {
        var candidate = addCalendarDays(base, -offset);
        if (!isBlockedDeliveryDate(candidate, region, refNow)) {
          return candidate;
        }
      }
      return null;
    }

    function formatCutoffCountdown(minutes) {
      if (typeof minutes !== 'number' || !isFinite(minutes) || minutes <= 0) return '';
      var rounded = Math.max(1, Math.floor(minutes));
      var hrs = Math.floor(rounded / 60);
      var mins = rounded % 60;
      if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
      if (hrs > 0) return hrs + 'h';
      return mins + 'm';
    }

    function resolveSafeDeliveryDateIso(value, options) {
      options = options || {};
      var d = parseLocalCalendarDate(value);
      if (!d) return '';
      var iso = formatDeliveryDateIso(d);
      if (options.allowPastDate) return iso;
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
      var days = computeDaysUntilCalendarDate(
        d.getFullYear(),
        d.getMonth() + 1,
        d.getDate(),
        nowDate
      );
      if (days !== null && days < 0) {
        var region = detectUserRegion(options.region || options.locale);
        var nextValid = findNextValidDeliveryDate(nowDate, region, nowDate, true);
        return nextValid ? formatDeliveryDateIso(nextValid) : '';
      }
      return iso;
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
      var eventDateIso = eventDateObj ? formatDeliveryDateIso(eventDateObj) : '';
      var formattedDate = eventDateObj ? formatShortCalendarDate(eventDateObj) : '';
      var dayOfWeek = eventDateObj ? eventDateObj.getDay() : null;
      var holidayName = eventDateObj ? getFloralHolidayName(eventDateObj, region) : null;

      var daysUntil = null;
      if (eventDateObj) {
        daysUntil = computeDaysUntilCalendarDate(
          eventDateObj.getFullYear(),
          eventDateObj.getMonth() + 1,
          eventDateObj.getDate(),
          nowDate
        );
      }

      var cutoffHour = null;
      var cutoffTimeLabel = null;
      if (dayOfWeek !== null && !holidayName) {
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
      var isBlockedDate = false;
      var minutesUntilCutoff = null;
      var cutoffCountdownLabel = '';
      var cutoffNotice =
        'Same-day delivery available Mon–Fri before 3:00 PM & Sat before 2:00 PM recipient time';

      if (eventDateObj && daysUntil !== null) {
        if (daysUntil < 0) {
          cutoffStatus = 'past';
          isSameDayAvailable = false;
          isPastCutoff = true;
          isBlockedDate = true;
          cutoffNotice =
            'Scheduled for ' +
            formattedDate +
            ' · Event date passed — next-day flower delivery or instant digital gift cards available';
        } else if (daysUntil === 0) {
          if (holidayName) {
            cutoffStatus = 'holiday_closed';
            isSameDayAvailable = false;
            isPastCutoff = true;
            isBlockedDate = true;
            var nextAfterTodayHoliday = findNextValidDeliveryDate(
              eventDateObj,
              region,
              nowDate,
              false
            );
            var nextHolidayLabel = nextAfterTodayHoliday
              ? formatShortCalendarDate(nextAfterTodayHoliday)
              : 'the next business day';
            cutoffNotice =
              'Scheduled for ' +
              formattedDate +
              ' (Today) · Florists are closed for ' +
              holidayName +
              ' — next available delivery is ' +
              nextHolidayLabel;
          } else if (dayOfWeek === 0) {
            cutoffStatus = 'sunday_closed';
            isSameDayAvailable = false;
            isPastCutoff = true;
            isBlockedDate = true;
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
              isBlockedDate = false;
              minutesUntilCutoff = cutoffMinutes - nowMinutes;
              cutoffCountdownLabel =
                'Order within ' +
                formatCutoffCountdown(minutesUntilCutoff) +
                ' for same-day delivery';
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
              isBlockedDate = true;
              minutesUntilCutoff = 0;
              var nextDayGuidance =
                dayOfWeek === 6
                  ? 'next available delivery is Monday'
                  : 'order now for next-day delivery';
              cutoffCountdownLabel = 'Same-day cutoff passed — ' + nextDayGuidance;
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
          if (holidayName) {
            cutoffStatus = 'scheduled_holiday';
            isSameDayAvailable = false;
            isPastCutoff = false;
            isBlockedDate = true;
            cutoffNotice =
              'Scheduled for ' +
              formattedDate +
              ' (' +
              daysLabel +
              ') · Florists are closed for ' +
              holidayName +
              '; pick an open delivery date';
          } else if (dayOfWeek === 0) {
            cutoffStatus = 'scheduled_sunday';
            isSameDayAvailable = false;
            isPastCutoff = false;
            isBlockedDate = true;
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
            isBlockedDate = false;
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

      var suggestedDeliveryDate = eventDateIso;
      var alternativeDates = [];

      if (eventDateObj && isBlockedDate) {
        if (daysUntil < 0) {
          var nextFromNow = findNextValidDeliveryDate(nowDate, region, nowDate, true);
          if (nextFromNow) {
            var nextFromNowIso = formatDeliveryDateIso(nextFromNow);
            suggestedDeliveryDate = nextFromNowIso;
            alternativeDates.push({
              date: nextFromNowIso,
              label: formatShortCalendarDate(nextFromNow),
              shortLabel: 'Next available',
              kind: 'next_available',
            });
          }
        } else if (daysUntil === 0) {
          var nextAfterToday = findNextValidDeliveryDate(eventDateObj, region, nowDate, false);
          if (nextAfterToday) {
            var nextAfterTodayIso = formatDeliveryDateIso(nextAfterToday);
            suggestedDeliveryDate = nextAfterTodayIso;
            alternativeDates.push({
              date: nextAfterTodayIso,
              label: formatShortCalendarDate(nextAfterToday),
              shortLabel: 'Next available',
              kind: 'next_available',
            });
          }
        } else {
          var prevValid = findPreviousValidDeliveryDate(eventDateObj, region, nowDate);
          var nextValid = findNextValidDeliveryDate(eventDateObj, region, nowDate, false);
          if (prevValid) {
            var prevIso = formatDeliveryDateIso(prevValid);
            alternativeDates.push({
              date: prevIso,
              label: formatShortCalendarDate(prevValid),
              shortLabel: WEEKDAY_NAMES_SHORT[prevValid.getDay()],
              kind: 'previous',
            });
          }
          if (nextValid) {
            var nextIso = formatDeliveryDateIso(nextValid);
            alternativeDates.push({
              date: nextIso,
              label: formatShortCalendarDate(nextValid),
              shortLabel: WEEKDAY_NAMES_SHORT[nextValid.getDay()],
              kind: 'next',
            });
          }
          if (prevValid) {
            suggestedDeliveryDate = formatDeliveryDateIso(prevValid);
          } else if (nextValid) {
            suggestedDeliveryDate = formatDeliveryDateIso(nextValid);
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
        holidayName: holidayName,
        isBlockedDate: isBlockedDate,
        suggestedDeliveryDate: suggestedDeliveryDate,
        alternativeDates: alternativeDates,
        cutoffHour: cutoffHour,
        cutoffTimeLabel: cutoffTimeLabel,
        cutoffStatus: cutoffStatus,
        cutoffNotice: cutoffNotice,
        minutesUntilCutoff: minutesUntilCutoff,
        cutoffCountdownLabel: cutoffCountdownLabel,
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

    // prettier-ignore
    var FLORAL_FACET_OPTIONS = {
      categories:[{value:'bouquet',label:'Bouquets'},{value:'plant',label:'Plants'},{value:'balloon',label:'Balloons'},{value:'basket',label:'Baskets'}],
      colors:[{value:'pink',label:'Pink'},{value:'red',label:'Red'},{value:'white',label:'White'},{value:'yellow',label:'Yellow'},{value:'orange',label:'Orange'},{value:'purple',label:'Purple'},{value:'blue',label:'Blue'},{value:'green',label:'Green'},{value:'mixed',label:'Mixed'}],
      stemTypes:[{value:'roses',label:'Roses'},{value:'lilies',label:'Lilies'},{value:'daisies',label:'Daisies'},{value:'carnations',label:'Carnations'},{value:'hydrangea',label:'Hydrangea'},{value:'tulips',label:'Tulips'},{value:'sunflowers',label:'Sunflowers'},{value:'orchids',label:'Orchids'},{value:'iris',label:'Iris'},{value:'chrysanthemums',label:'Mums'},{value:'snapdragons',label:'Snapdragons'},{value:'plants',label:'Plants'},{value:'balloons',label:'Balloons'},{value:'mixed',label:'Mixed'}],
    };

    var VALID_FLORAL_CATEGORIES = FLORAL_FACET_OPTIONS.categories.map(function (c) {
      return c.value;
    });
    var VALID_FLORAL_COLORS = FLORAL_FACET_OPTIONS.colors.map(function (c) {
      return c.value;
    });
    var VALID_FLORAL_STEMS = FLORAL_FACET_OPTIONS.stemTypes.map(function (s) {
      return s.value;
    });

    function normalizeStringTokenList(rawList, allowedList) {
      var arr = [];
      if (typeof rawList === 'string') {
        arr = rawList.split(',');
      } else if (Array.isArray(rawList)) {
        arr = rawList;
      }
      var out = [];
      var seen = {};
      for (var i = 0; i < arr.length; i++) {
        var token = String(arr[i] || '')
          .trim()
          .toLowerCase();
        if (!token || seen[token]) continue;
        if (allowedList && allowedList.indexOf(token) === -1) continue;
        seen[token] = true;
        out.push(token);
      }
      return out;
    }

    function sanitizeFloralPreferences(raw) {
      var src = raw && typeof raw === 'object' ? raw : {};
      var rawCat =
        typeof src.floralCategory === 'string' ? src.floralCategory.trim().toLowerCase() : '';
      var floralCategory = VALID_FLORAL_CATEGORIES.indexOf(rawCat) !== -1 ? rawCat : '';
      var colors = normalizeStringTokenList(src.colors, VALID_FLORAL_COLORS);
      var stemTypes = normalizeStringTokenList(src.stemTypes, VALID_FLORAL_STEMS);
      return {
        floralCategory: floralCategory,
        colors: colors,
        stemTypes: stemTypes,
        vaseIncluded: Boolean(src.vaseIncluded),
        petSafe: Boolean(src.petSafe),
      };
    }

    function validateDeliveryPostalCode(rawInput) {
      var raw = rawInput === null || rawInput === undefined ? '' : String(rawInput).trim();
      if (!raw) {
        return {
          isValid: false,
          isEmpty: true,
          isSupported: false,
          country: null,
          region: null,
          normalized: '',
          status: 'empty',
          message: '',
        };
      }

      // US 5-digit ZIP or ZIP+4 (forward 5-digit ZIP for FloristOne checkout)
      var usMatch = raw.match(/^(\d{5})(?:[-\s]?\d{4})?$/);
      if (usMatch) {
        return {
          isValid: true,
          isEmpty: false,
          isSupported: true,
          country: 'US',
          region: 'US',
          normalized: usMatch[1],
          status: 'supported',
          message: 'US delivery ready (FloristOne US & Canada)',
        };
      }

      // Canadian postal code (A1A 1A1 or A1A1A1; excludes D, F, I, O, Q, U, W, Z as first letter)
      var upperCompact = raw.toUpperCase().replace(/\s+/g, '');
      var caMatch = upperCompact.match(
        /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])(\d[ABCEGHJ-NPRSTV-Z]\d)$/
      );
      if (caMatch) {
        var formattedCa = caMatch[1] + ' ' + caMatch[2];
        return {
          isValid: true,
          isEmpty: false,
          isSupported: true,
          country: 'CA',
          region: 'CA',
          normalized: formattedCa,
          status: 'supported',
          message: 'Canada delivery ready (FloristOne US & Canada)',
        };
      }

      return {
        isValid: false,
        isEmpty: false,
        isSupported: false,
        country: null,
        region: 'GLOBAL',
        normalized: raw.slice(0, 16),
        status: 'unsupported',
        message:
          'FloristOne delivers to US & Canada postal codes only. Try a global digital gift card instead.',
      };
    }

    function resolveFloristOneAttribution(opts, defaultSlot) {
      var o = opts || {};
      var floristPartner = getPartnerById('floristone');
      var affiliateId =
        (o.affiliateId && String(o.affiliateId).trim()) ||
        (floristPartner ? resolvePartnerAffiliateId(floristPartner) : FLORIST_ONE_AFFILIATE_ID) ||
        FLORIST_ONE_AFFILIATE_ID;

      var subId = '';
      if (o.subId && String(o.subId).trim()) {
        subId = sanitizeSubId(o.subId);
      } else if (o.surface || o.occasion || o.slot !== undefined) {
        var slot = o.slot !== undefined ? o.slot : defaultSlot;
        subId = buildAffiliateSubId(o.surface, o.occasion, slot);
      }

      return {
        affiliateId: affiliateId,
        subId: subId,
      };
    }

    function getFloristOneCartUrl(code, options) {
      if (!code || !String(code).trim()) return '';
      var cleanCode = String(code).trim();
      var opts = options || {};
      var attribution = resolveFloristOneAttribution(opts);
      var aff = attribution.affiliateId;
      var sub = attribution.subId;

      var url =
        'https://www.floristone.com/cart.cfm?dcode=' +
        encodeURIComponent(cleanCode) +
        '&source_id=aff&affiliateid=' +
        encodeURIComponent(aff);
      if (sub) {
        url += '&sub_id=' + encodeURIComponent(sub);
      }
      var deliveryDateIso = resolveSafeDeliveryDateIso(opts.deliveryDate, {
        now: opts.now,
        region: opts.region || opts.locale,
        allowPastDate: Boolean(opts.allowPastDate),
      });
      if (deliveryDateIso) {
        url += '&delivery_date=' + encodeURIComponent(deliveryDateIso);
      }
      var zipValidation = validateDeliveryPostalCode(opts.deliveryZip || opts.zip);
      if (zipValidation.isSupported && zipValidation.normalized) {
        url += '&zip=' + encodeURIComponent(zipValidation.normalized);
      }
      return url;
    }

    function buildFloristCartUrl(codeOrUrl, options) {
      options = options || {};
      if (!codeOrUrl) return '';
      var baseUrl = String(codeOrUrl).trim();
      if (/^https?:\/\//i.test(baseUrl)) {
        var attribution = resolveFloristOneAttribution(options);
        var aff = attribution.affiliateId;
        var sub = attribution.subId;

        baseUrl = enforceHttps(baseUrl);
        if (!/source_id=aff/i.test(baseUrl)) {
          baseUrl += (baseUrl.indexOf('?') !== -1 ? '&' : '?') + 'source_id=aff';
        }
        if (/affiliateid=/i.test(baseUrl)) {
          baseUrl = baseUrl.replace(/([?&]affiliateid=)[^&]*/i, '$1' + encodeURIComponent(aff));
        } else {
          baseUrl += '&affiliateid=' + encodeURIComponent(aff);
        }
        if (sub) {
          if (/[?&]sub_id=/i.test(baseUrl)) {
            baseUrl = baseUrl.replace(/([?&]sub_id=)[^&]*/i, '$1' + encodeURIComponent(sub));
          } else {
            baseUrl += '&sub_id=' + encodeURIComponent(sub);
          }
        }
        var deliveryDateIso = resolveSafeDeliveryDateIso(options.deliveryDate, {
          now: options.now,
          region: options.region || options.locale,
          allowPastDate: Boolean(options.allowPastDate),
        });
        if (deliveryDateIso) {
          if (/[?&]delivery_date=/i.test(baseUrl)) {
            baseUrl = baseUrl.replace(
              /([?&]delivery_date=)[^&]*/i,
              '$1' + encodeURIComponent(deliveryDateIso)
            );
          } else {
            baseUrl += '&delivery_date=' + encodeURIComponent(deliveryDateIso);
          }
        }
        var zipCheck = validateDeliveryPostalCode(options.deliveryZip || options.zip);
        if (zipCheck.isSupported && zipCheck.normalized) {
          if (/[?&]zip=/i.test(baseUrl)) {
            baseUrl = baseUrl.replace(
              /([?&]zip=)[^&]*/i,
              '$1' + encodeURIComponent(zipCheck.normalized)
            );
          } else {
            baseUrl += '&zip=' + encodeURIComponent(zipCheck.normalized);
          }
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

      var attribution = resolveFloristOneAttribution(opts, 'browse');
      var aff = attribution.affiliateId;
      var sub = attribution.subId;

      var url =
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=' + encodeURIComponent(aff);
      if (sub) {
        url += '&sub_id=' + encodeURIComponent(sub);
      }
      return url;
    }

    var CATALOG_PRODUCTS_BY_LOWER_ID = null;

    function getCatalogProductsByLowerId() {
      if (!CATALOG_PRODUCTS_BY_LOWER_ID) {
        CATALOG_PRODUCTS_BY_LOWER_ID = {};
        for (var id in CATALOG_PRODUCTS) {
          if (Object.prototype.hasOwnProperty.call(CATALOG_PRODUCTS, id)) {
            CATALOG_PRODUCTS_BY_LOWER_ID[id.toLowerCase()] = CATALOG_PRODUCTS[id];
          }
        }
      }
      return CATALOG_PRODUCTS_BY_LOWER_ID;
    }

    var FLORIST_ONE_SKU_RE = /^(?:[BCTES]\d+|D\d+-|FA\d+|(?:F1|FAA)-[A-Z0-9]+)/i;

    function isFloristCode(code) {
      if (!code) return false;
      return FLORIST_ONE_SKU_RE.test(String(code).trim());
    }

    function findFloristItemById(id) {
      var lower = String(id || '')
        .toLowerCase()
        .trim();
      if (!lower) return undefined;
      var found = getCatalogProductsByLowerId()[lower];
      return found ? normalizeCatalogItem(found) : undefined;
    }

    function buildPartnerUrl(partnerIdOrCode, options) {
      options = options || {};
      if (!partnerIdOrCode) return '';
      var surface = sanitizeTrackingToken(options.surface, 'direct');
      var occasion = options.occasion ? sanitizeTrackingToken(options.occasion, '') : '';
      var subId = options.subId
        ? sanitizeTrackingToken(options.subId, 'direct')
        : buildAffiliateSubId(surface, occasion, options.slot);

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
          .replace(/\{occasion\}/g, encodeURIComponent(occasion || 'general'))
          .replace(/\{subId\}/g, encodeURIComponent(subId))
          .replace(/\{affiliateId\}/g, encodeURIComponent(aff))
          .replace(/\{surface\}/g, encodeURIComponent(surface));

        return enforceHttps(normalizeHttpsUrl(rendered));
      }

      var code = String(partnerIdOrCode).trim();
      var isKnownItem = !!findFloristItemById(code);
      if (isFloristCode(code) || isKnownItem) {
        return buildFloristCartUrl(code, {
          surface: surface,
          occasion: occasion,
          subId: subId,
          affiliateId: options.affiliateId,
          deliveryDate: options.deliveryDate,
          deliveryZip: options.deliveryZip || options.zip,
          now: options.now,
          region: options.region || options.locale,
          allowPastDate: options.allowPastDate,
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

    function getActivePartnerDisplayNames(options) {
      var opts = options || {};
      var active = getActivePartners({ credentials: opts.credentials });
      var names = [];
      var seen = {};
      for (var i = 0; i < active.length; i++) {
        var p = active[i];
        var label =
          p.id === 'floristone'
            ? 'FloristOne'
            : p.id === 'giftcards_com'
              ? 'Giftcards.com'
              : p.id === 'goody'
                ? 'Goody'
                : String(p.name || p.id).replace(
                    /\s+(?:eGift(?:\s+Card)?|Gift\s+Link|Flowers)$/i,
                    ''
                  );
        if (label && !seen[label]) {
          seen[label] = true;
          names.push(label);
        }
      }
      return names;
    }

    function formatPartnerList(names) {
      if (!names || names.length === 0) return 'our affiliate partners';
      if (names.length === 1) return names[0];
      if (names.length === 2) return names[0] + ' and ' + names[1];
      return names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1];
    }

    var AFFILIATE_DISCLOSURE_HEADING = 'Yearly is free & affiliate-supported';

    function formatReminderSummary(days) {
      if (!Array.isArray(days) || days.length === 0) return '';
      var formatted = [];
      var seen = {};
      for (var i = 0; i < days.length; i++) {
        var raw = days[i];
        if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') continue;
        var num = Number(raw);
        if (!isFinite(num) || num < 0) continue;
        var rounded = Math.round(num);
        var key = String(rounded);
        if (Object.prototype.hasOwnProperty.call(seen, key)) continue;
        seen[key] = true;
        formatted.push(rounded + 'd');
      }
      if (formatted.length === 0) return '';
      if (formatted.length === 1) return formatted[0];
      if (formatted.length === 2) return formatted[0] + ' & ' + formatted[1];
      return formatted.join(', ');
    }

    function buildAffiliateDisclosure(options) {
      var opts = options || {};
      var variant = opts.variant || 'modal';
      var active = getActivePartners({ credentials: opts.credentials });
      var names = getActivePartnerDisplayNames(opts);
      var hasFlowers = active.some(function (p) {
        return p.category === 'flowers';
      });
      var hasGiftCards = active.some(function (p) {
        return p.category === 'digital_gift_card';
      });
      var hasAddressless = active.some(function (p) {
        return p.category === 'addressless_gift';
      });
      var partnerList = formatPartnerList(names);

      if (variant === 'calendar') {
        return (
          'Yearly may earn a commission from qualifying ' +
          (names.length > 0 ? partnerList : 'partner') +
          ' purchases at no extra cost to you.'
        );
      }
      if (variant === 'gas') {
        if (hasGiftCards || hasAddressless) {
          var itemTypes = [];
          if (hasFlowers) itemTypes.push('bouquets');
          if (hasAddressless) itemTypes.push('gift links');
          if (hasGiftCards) itemTypes.push('digital gift cards');
          var itemPhrase =
            itemTypes.length === 1
              ? itemTypes[0]
              : itemTypes.length === 2
                ? itemTypes[0] + ' or ' + itemTypes[1]
                : itemTypes.slice(0, -1).join(', ') + ', or ' + itemTypes[itemTypes.length - 1];
          return (
            'When you order ' +
            itemPhrase +
            ' through our curated links (' +
            partnerList +
            '), we may receive an affiliate commission at no additional cost to you.'
          );
        }
        return (
          'When you order bouquets through our curated ' +
          (names.length > 0 ? partnerList + ' ' : '') +
          'links, we may receive an affiliate commission at no additional cost to you.'
        );
      }
      if (names.length === 1) {
        return (
          'Yearly is free & supported by our ' +
          names[0] +
          ' affiliate partnership. We may earn a commission on qualifying purchases at no extra cost to you.'
        );
      }
      return (
        'Yearly is free & supported by affiliate partnerships (' +
        partnerList +
        '). We may earn a commission on qualifying purchases at no extra cost to you.'
      );
    }

    function matchesFloralFacets(item, facets) {
      if (!item) return false;
      if (facets.floralCategory && item.floralCategory !== facets.floralCategory) {
        return false;
      }
      if (facets.colors.length > 0) {
        var itemColors = Array.isArray(item.colors) ? item.colors : [];
        var hasColor = false;
        for (var ci = 0; ci < facets.colors.length; ci++) {
          if (itemColors.indexOf(facets.colors[ci]) !== -1) {
            hasColor = true;
            break;
          }
        }
        if (!hasColor) return false;
      }
      if (facets.stemTypes.length > 0) {
        var itemStems = Array.isArray(item.stemTypes) ? item.stemTypes : [];
        var hasStem = false;
        for (var si = 0; si < facets.stemTypes.length; si++) {
          if (itemStems.indexOf(facets.stemTypes[si]) !== -1) {
            hasStem = true;
            break;
          }
        }
        if (!hasStem) return false;
      }
      if (facets.vaseIncluded && !item.vaseIncluded) {
        return false;
      }
      if (facets.petSafe && !item.petSafe) {
        return false;
      }
      return true;
    }

    function computeFloralFacetCounts(items) {
      var counts = {
        total: items.length,
        floralCategory: {},
        colors: {},
        stemTypes: {},
        vaseIncluded: 0,
        petSafe: 0,
      };
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it) continue;
        if (it.floralCategory) {
          counts.floralCategory[it.floralCategory] =
            (counts.floralCategory[it.floralCategory] || 0) + 1;
        }
        if (Array.isArray(it.colors)) {
          for (var c = 0; c < it.colors.length; c++) {
            var col = it.colors[c];
            counts.colors[col] = (counts.colors[col] || 0) + 1;
          }
        }
        if (Array.isArray(it.stemTypes)) {
          for (var s = 0; s < it.stemTypes.length; s++) {
            var st = it.stemTypes[s];
            counts.stemTypes[st] = (counts.stemTypes[st] || 0) + 1;
          }
        }
        if (it.vaseIncluded) counts.vaseIncluded += 1;
        if (it.petSafe) counts.petSafe += 1;
      }
      return counts;
    }

    function resolveBudgetPriceBounds(budget, explicitMinPrice, explicitMaxPrice) {
      var bgt = String(budget || 'all')
        .toLowerCase()
        .trim();
      var hasExplicitMin = typeof explicitMinPrice === 'number' && isFinite(explicitMinPrice);
      var hasExplicitMax = typeof explicitMaxPrice === 'number' && isFinite(explicitMaxPrice);
      var minP = null;
      var maxP = null;
      var maxExclusive = false;

      if (bgt === 'under_30') {
        maxP = 30;
      } else if (bgt === 'under_60') {
        maxP = 60;
      } else if (bgt === 'under_90') {
        maxP = 90;
        maxExclusive = true;
      } else if (bgt === '90_to_110') {
        minP = 90;
        maxP = 110;
        maxExclusive = true;
      } else if (bgt === '110_plus') {
        minP = 110;
      } else if (bgt === '80_plus' || bgt === '75_plus') {
        minP = 75;
      }

      if (hasExplicitMin) {
        minP = explicitMinPrice;
      }
      if (hasExplicitMax) {
        maxP = explicitMaxPrice;
        maxExclusive = false;
      }

      return {
        minPrice: minP,
        maxPrice: maxP,
        maxExclusive: maxExclusive,
      };
    }

    function matchesPriceBounds(price, bounds) {
      if (bounds.minPrice !== null && price < bounds.minPrice) return false;
      if (bounds.maxPrice !== null) {
        if (bounds.maxExclusive ? price >= bounds.maxPrice : price > bounds.maxPrice) {
          return false;
        }
      }
      return true;
    }

    function getBudgetFilteredBestsellers(occasion, bounds, referenceDate) {
      var bs = getBestsellers(occasion, Infinity, referenceDate);
      var budgetFiltered = [];
      for (var i = 0; i < bs.length; i++) {
        var cand = bs[i];
        var cp = typeof cand.price === 'number' ? cand.price : 0;
        if (!matchesPriceBounds(cp, bounds)) continue;
        budgetFiltered.push(cand);
      }
      return budgetFiltered;
    }

    function getCatalogFacetCounts(options) {
      var o = options || {};
      var occ = o.occasion || 'birthday';
      var bounds = resolveBudgetPriceBounds(o.budget, o.minPrice, o.maxPrice);
      var budgetFiltered = getBudgetFilteredBestsellers(occ, bounds, o.referenceDate);
      return computeFloralFacetCounts(budgetFiltered);
    }

    var BUDGET_PRESET_CATALOG = {
      all: { value: 'all', label: 'All', shortLabel: 'All', gasLabel: 'All Budgets' },
      under_30: {
        value: 'under_30',
        label: 'Under $30',
        shortLabel: '<$30',
        gasLabel: 'Under $30',
      },
      under_60: {
        value: 'under_60',
        label: 'Under $60',
        shortLabel: '<$60',
        gasLabel: 'Under $60',
      },
      under_90: {
        value: 'under_90',
        label: 'Under $90',
        shortLabel: 'Under $90',
        gasLabel: 'Under $90',
      },
      '90_to_110': {
        value: '90_to_110',
        label: '$90-$110',
        shortLabel: '$90-$110',
        gasLabel: '$90-$110',
      },
      '110_plus': {
        value: '110_plus',
        label: '$110+',
        shortLabel: '$110+',
        gasLabel: '$110+',
      },
      '75_plus': { value: '75_plus', label: '$75+', shortLabel: '$75+', gasLabel: '$75+' },
      '80_plus': { value: '80_plus', label: '$80+', shortLabel: '$80+', gasLabel: '$80+' },
    };

    function getAvailableBudgetTiers(o) {
      o = o || {};
      var reg = o.region || o.locale ? detectUserRegion(o.region || o.locale) : 'US';
      var isNA = isNorthAmericaRegion(reg);
      var gc = getActivePartners({
        category: 'digital_gift_card',
        region: reg,
        credentials: o.credentials,
      });
      var flowers = isNA
        ? getActivePartners({ category: 'flowers', region: reg, credentials: o.credentials })
        : [];
      var hasFlowers = flowers.length > 0;
      var u30 = false;
      var u60 = false;
      var p80 = hasFlowers;
      for (var i = 0; i < gc.length; i++) {
        var amts = Array.isArray(gc[i].supportedAmounts)
          ? gc[i].supportedAmounts
          : STANDARD_AMOUNTS;
        for (var j = 0; j < amts.length; j++) {
          if (amts[j] <= 30) u30 = true;
          if (amts[j] <= 60) u60 = true;
          if (amts[j] >= 75) p80 = true;
        }
      }
      return {
        region: reg,
        isNorthAmerica: isNA,
        all: true,
        under_30: u30,
        under_60: u60,
        under_90: hasFlowers,
        '90_to_110': hasFlowers,
        '110_plus': hasFlowers,
        '80_plus': p80,
        hasFlowers: hasFlowers,
        hasAnyGift: hasFlowers || gc.length > 0,
        activeDigitalCount: gc.length,
      };
    }

    function getActiveBudgetPresets(options) {
      var o = options || {};
      var tiers = getAvailableBudgetTiers(o);
      var surface = String(o.surface || '')
        .toLowerCase()
        .trim();
      var compact = Boolean(o.compact || surface === 'popup');
      var activeBudget = String(o.activeBudget || o.selectedBudget || '')
        .toLowerCase()
        .trim();

      var values = ['all'];
      if (tiers.under_30) values.push('under_30');
      if (tiers.under_60) values.push('under_60');
      if (tiers.hasFlowers) {
        values.push('under_90', '90_to_110', '110_plus');
      } else if (tiers['80_plus']) {
        values.push('80_plus');
      }

      if (
        activeBudget &&
        activeBudget !== 'all' &&
        Object.prototype.hasOwnProperty.call(BUDGET_PRESET_CATALOG, activeBudget) &&
        values.indexOf(activeBudget) === -1
      ) {
        values.push(activeBudget);
      }

      var presets = [];
      for (var i = 0; i < values.length; i++) {
        var def = BUDGET_PRESET_CATALOG[values[i]];
        if (!def) continue;
        var label = surface === 'gas' ? def.gasLabel : compact ? def.shortLabel : def.label;
        presets.push({
          value: def.value,
          label: label,
          shortLabel: def.shortLabel,
          fullLabel: def.label,
        });
      }
      return presets;
    }

    function getOrderedFloralFacetOptions(options) {
      var o = options || {};
      var hasCounts = Boolean(o.facetCounts && typeof o.facetCounts === 'object');
      var counts = hasCounts ? o.facetCounts : null;
      var activePrefs = sanitizeFloralPreferences(
        o.activePrefs || o.selected || o.floralPreferences
      );
      var sourceOptions =
        o.facetOptions && typeof o.facetOptions === 'object'
          ? o.facetOptions
          : FLORAL_FACET_OPTIONS;

      function buildOrderedList(rawList, countMap, isSelectedFn) {
        var list = Array.isArray(rawList) ? rawList : [];
        var mapped = [];
        for (var i = 0; i < list.length; i++) {
          var opt = list[i];
          if (!opt || !opt.value) continue;
          var cnt =
            countMap && typeof countMap[opt.value] === 'number' && isFinite(countMap[opt.value])
              ? countMap[opt.value]
              : 0;
          var selected = Boolean(isSelectedFn(opt.value));
          if (hasCounts && cnt <= 0 && !selected) continue;
          mapped.push({
            value: opt.value,
            label: opt.label || opt.value,
            count: cnt,
            selected: selected,
          });
        }
        if (hasCounts) {
          mapped.sort(function (a, b) {
            if (b.count !== a.count) return b.count - a.count;
            var la = String(a.label || a.value).toLowerCase();
            var lb = String(b.label || b.value).toLowerCase();
            if (la < lb) return -1;
            if (la > lb) return 1;
            return 0;
          });
        }
        return mapped;
      }

      var attributeDefs = [
        { value: 'vaseIncluded', label: 'Vase Included' },
        { value: 'petSafe', label: 'Pet-Safe' },
      ];
      var attrCountMap = counts
        ? {
            vaseIncluded: typeof counts.vaseIncluded === 'number' ? counts.vaseIncluded : 0,
            petSafe: typeof counts.petSafe === 'number' ? counts.petSafe : 0,
          }
        : null;

      return {
        categories: buildOrderedList(
          sourceOptions.categories,
          counts ? counts.floralCategory : null,
          function (v) {
            return activePrefs.floralCategory === v;
          }
        ),
        colors: buildOrderedList(sourceOptions.colors, counts ? counts.colors : null, function (v) {
          return activePrefs.colors.indexOf(v) !== -1;
        }),
        stemTypes: buildOrderedList(
          sourceOptions.stemTypes,
          counts ? counts.stemTypes : null,
          function (v) {
            return activePrefs.stemTypes.indexOf(v) !== -1;
          }
        ),
        attributes: buildOrderedList(attributeDefs, attrCountMap, function (v) {
          return v === 'vaseIncluded'
            ? Boolean(activePrefs.vaseIncluded)
            : Boolean(activePrefs.petSafe);
        }),
      };
    }

    function queryUnifiedCatalog(options) {
      var o = options || {};
      var occ = o.occasion || 'birthday';
      var rc = String(o.category || 'all')
        .toLowerCase()
        .trim();
      var cat = /^(gift_?cards?|digital_gift_card)$/.test(rc)
        ? 'gift_card'
        : /^(flowers?|floral|bouquets)$/.test(rc)
          ? 'flowers'
          : 'all';
      var bounds = resolveBudgetPriceBounds(o.budget, o.minPrice, o.maxPrice);
      var sort = String(o.sort || 'recommended')
        .toLowerCase()
        .trim();
      var region = o.region || o.locale ? detectUserRegion(o.region || o.locale) : undefined;
      var surface = o.surface || 'ext_modal';
      var flLimit = typeof o.flowerLimit === 'number' && o.flowerLimit > 0 ? o.flowerLimit : 5;
      var activeFacets = sanitizeFloralPreferences({
        floralCategory: o.floralCategory,
        colors: o.colors,
        stemTypes: o.stemTypes,
        vaseIncluded: o.vaseIncluded,
        petSafe: o.petSafe,
      });
      var results = [];
      var rank = 0;
      var floralFacetCounts = computeFloralFacetCounts([]);

      if (cat === 'all' || cat === 'flowers') {
        var budgetFloralPool = getBudgetFilteredBestsellers(occ, bounds, o.referenceDate);
        var floralCandidates = [];
        for (var f = 0; f < budgetFloralPool.length; f++) {
          var cand = budgetFloralPool[f];
          var cp = typeof cand.price === 'number' ? cand.price : 0;
          if (!matchesFloralFacets(cand, activeFacets)) continue;
          floralCandidates.push({ item: cand, price: cp, _origIdx: f });
        }
        floralFacetCounts = computeFloralFacetCounts(budgetFloralPool);
        floralFacetCounts.matching = floralCandidates.length;

        if (sort === 'price_asc' || sort === 'price_desc') {
          floralCandidates.sort(function (a, b) {
            var d = sort === 'price_asc' ? a.price - b.price : b.price - a.price;
            return d !== 0 ? d : a._origIdx - b._origIdx;
          });
        }
        if (floralCandidates.length > flLimit) {
          floralCandidates = floralCandidates.slice(0, flLimit);
        }
        for (var fi = 0; fi < floralCandidates.length; fi++) {
          var b = floralCandidates[fi].item;
          var bp = floralCandidates[fi].price;
          var cartUrl = getFloristOneCartUrl(b.id, {
            affiliateId: o.affiliateId,
            surface: surface,
            occasion: occ,
            slot: 'slot' + (fi + 1),
            deliveryDate: o.deliveryDate,
            deliveryZip: o.deliveryZip || o.zip,
            region: region,
            now: o.now,
          });
          results.push({
            id: b.id,
            type: 'flowers',
            category: 'flowers',
            name: b.name,
            subtitle: b.category || 'Hand-Delivered Bouquet',
            description: b.description || '',
            logoEmoji: '💐',
            primaryColor: '#E11D48',
            price: bp,
            minPrice: bp,
            maxPrice: bp,
            supportedAmounts: [bp],
            matchingAmounts: [bp],
            defaultAmount: bp,
            thumbnailImage: b.thumbnailImage || '',
            detailImage: b.detailImage || '',
            floralCategory: b.floralCategory || 'bouquet',
            colors: Array.isArray(b.colors) ? b.colors.slice() : ['mixed'],
            stemTypes: Array.isArray(b.stemTypes) ? b.stemTypes.slice() : ['mixed'],
            vaseIncluded: Boolean(b.vaseIncluded),
            petSafe: Boolean(b.petSafe),
            cartUrl: cartUrl,
            checkoutUrl: cartUrl,
            isGlobal: false,
            regionLabel: 'US & Canada Delivery',
            _rank: rank++,
          });
        }
      }

      if (cat === 'all' || cat === 'gift_card') {
        var seen = {};
        var gcList = getActivePartners({
          category: 'digital_gift_card',
          region: region,
          credentials: o.credentials,
        });
        var subid = buildAffiliateSubId(surface, occ);
        for (var g = 0; g < gcList.length; g++) {
          var p = gcList[g];
          if (!p || seen[p.id]) continue;
          if (
            region &&
            !isNorthAmericaRegion(region) &&
            !p.isGlobal &&
            p.supportedRegions.indexOf('GLOBAL') === -1 &&
            p.supportedRegions.indexOf(region) === -1
          )
            continue;
          seen[p.id] = true;
          var amts = Array.isArray(p.supportedAmounts) ? p.supportedAmounts : STANDARD_AMOUNTS;
          var match = amts.filter(function (a) {
            return matchesPriceBounds(a, bounds);
          });
          if (!match.length) continue;
          var defAmt =
            match.indexOf(DEFAULT_GIFT_CARD_AMOUNT) !== -1
              ? DEFAULT_GIFT_CARD_AMOUNT
              : match[match.length - 1];
          var url = buildPartnerUrl(p.id, {
            amount: defAmt,
            subId: subid,
            recipientName: o.recipientName,
            credentials: o.credentials,
            surface: surface,
            occasion: occ,
          });
          if (!url) continue;
          results.push({
            id: Array.isArray(p.aliases) && p.aliases[0] ? p.aliases[0] : p.id,
            partnerId: p.id,
            type: 'gift_card',
            category: 'gift_card',
            name: p.name.replace(/\s+eGift(?:\s+Card)?$/i, ''),
            subtitle: p.subcategory || 'Digital Gift Card',
            description: p.tagline || '',
            logoEmoji: p.logoEmoji || '🎁',
            primaryColor: p.primaryColor || '#0F766E',
            price: defAmt,
            minPrice: match[0],
            maxPrice: match[match.length - 1],
            supportedAmounts: amts.slice(),
            matchingAmounts: match,
            defaultAmount: defAmt,
            checkoutUrl: url,
            isVerifiedAffiliate: isPartnerEnabled(p, o.credentials),
            isGlobal: Boolean(p.isGlobal),
            regionLabel: p.regionLabel || 'Digital Delivery',
            _rank: rank++,
          });
        }
      }

      if (sort === 'price_asc' || sort === 'price_desc') {
        results.sort(function (a, b) {
          var d =
            sort === 'price_asc'
              ? (a.type === 'gift_card' ? a.minPrice : a.price) -
                (b.type === 'gift_card' ? b.minPrice : b.price)
              : b.price - a.price;
          return d !== 0 ? d : a._rank - b._rank;
        });
      }

      for (var i = 0; i < results.length; i++) delete results[i]._rank;
      var output = typeof o.limit === 'number' && o.limit > 0 ? results.slice(0, o.limit) : results;
      try {
        Object.defineProperty(output, 'facetCounts', {
          value: floralFacetCounts,
          enumerable: false,
          configurable: true,
        });
      } catch (_) {
        output.facetCounts = floralFacetCounts;
      }
      return output;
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
      var deliveryNow =
        deliveryContext && typeof deliveryContext === 'object' ? deliveryContext.now : undefined;
      var deliveryRegion =
        deliveryContext && typeof deliveryContext === 'object'
          ? deliveryContext.region || deliveryContext.locale
          : undefined;
      var deliveryZip =
        deliveryContext && typeof deliveryContext === 'object'
          ? deliveryContext.deliveryZip || deliveryContext.zip
          : undefined;
      var partner = getPartnerById(brandIdOrCode);
      if (partner) {
        var partnerUrl = normalizeHttpsUrl(
          buildPartnerUrl(brandIdOrCode, {
            amount: amount,
            subId: subId,
            recipientName: recipientName,
            affiliateId: affiliateId,
            surface: surface || 'direct',
            deliveryDate: deliveryDate,
            deliveryZip: deliveryZip,
            now: deliveryNow,
            region: deliveryRegion,
          })
        );
        if (partnerUrl) {
          return partnerUrl;
        }
        return '';
      }

      var code = String(brandIdOrCode).trim();
      var isKnownItem = !!findFloristItemById(code);

      if (isFloristCode(code) || isKnownItem) {
        return normalizeHttpsUrl(
          getFloristOneCartUrl(code, {
            affiliateId: affiliateId,
            subId: subId,
            surface: surface,
            deliveryDate: deliveryDate,
            deliveryZip: deliveryZip,
            now: deliveryNow,
            region: deliveryRegion,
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
      '🎁 quick gift cards',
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
    ];
    var LEGACY_GENERIC_DIVIDERS_LOWER = [
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      '____________________',
      '--------------------',
    ];

    function cleanExistingNotes(existingNotes) {
      if (!existingNotes) return '';
      var notes = String(existingNotes);

      if (notes.indexOf('<!--') !== -1 && TAG_BLOCK_DETECT_RE.test(notes)) {
        notes = notes.replace(TAG_BLOCK_STRIP_RE, '');
        return notes.replace(/\n{3,}/g, '\n\n').trim();
      }

      var lowerNotes = notes.toLowerCase();
      var earliestMarkerIdx = -1;
      for (var i = 0; i < LEGACY_NOTE_PATTERNS_LOWER.length; i++) {
        var idx = lowerNotes.indexOf(LEGACY_NOTE_PATTERNS_LOWER[i]);
        if (idx !== -1 && (earliestMarkerIdx === -1 || idx < earliestMarkerIdx)) {
          earliestMarkerIdx = idx;
        }
      }
      if (earliestMarkerIdx === -1) {
        return notes.trim();
      }
      var stripIdx = earliestMarkerIdx;
      for (var d = 0; d < LEGACY_GENERIC_DIVIDERS_LOWER.length; d++) {
        var divIdx = lowerNotes.indexOf(LEGACY_GENERIC_DIVIDERS_LOWER[d]);
        if (divIdx !== -1 && divIdx < stripIdx) {
          stripIdx = divIdx;
        }
      }
      notes = notes.slice(0, stripIdx);
      return notes.replace(/[-_━─\s]+$/, '').trim();
    }

    function revertEnrichedEventDescription(description, snapshot) {
      if (snapshot && typeof snapshot.originalDescription === 'string') {
        return snapshot.originalDescription;
      }
      return cleanExistingNotes(description);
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

      // prettier-ignore
      var digitalPartners = getActivePartners({ category: 'digital_gift_card', region: region, credentials: options.credentials }).slice(0, 3);
      // prettier-ignore
      if (!isNA && digitalPartners.length < 3) { getAddresslessPartners({ region: region, credentials: options.credentials }).forEach(function (gp) { if (gp && digitalPartners.length < 3 && !digitalPartners.some(function (dp) { return dp.id === gp.id; })) digitalPartners.push(gp); }); }

      var cleanedNotes = cleanExistingNotes(options.existingNotes);

      var digitalLines = [],
        dgNames = [];
      // prettier-ignore
      if (digitalPartners.length > 0) {
        digitalLines.push(isNA ? '🎁 Instant Digital Gift Cards for ' + recipient + ' ($15–$50 • Global Delivery):' : '🌍 Global Digital Gift Cards for ' + recipient + ' ($15–$50 • Available Worldwide):');
        digitalPartners.forEach(function (p, idx) {
          var amt = p.supportedAmounts.indexOf(giftCardAmt) !== -1 ? giftCardAmt : p.defaultAmount;
          var u = buildPartnerUrl(p.id, { amount: amt, surface: surface, occasion: occasion, credentials: options.credentials });
          if (u) {
            var sn = p.name.replace(/\s+(?:eGift(?:\s+Card)?|Gift\s+Link)$/i, '');
            if (dgNames.indexOf(sn) === -1) dgNames.push(sn);
            digitalLines.push(idx + 1 + '. <a href="' + u + '">' + p.logoEmoji + ' Send ' + p.name + ' ($' + amt + ' • ' + p.regionLabel + ')</a>');
          }
        });
        if (digitalLines.length <= 1) digitalLines = [];
      }

      var floralLines = [];
      // prettier-ignore
      if (isNA) {
        floralLines.push('🌸 FloristOne Flower Delivery for ' + recipient + ' 🌸', 'Top 5 hand-delivered flower bouquets:', '(US & Canada delivery • Starting at $79.95)\n');
        getBestsellers(occasion, 5).forEach(function (item, idx) {
          var u = getFloristOneCartUrl(item.id, {
            affiliateId: aff,
            surface: surface,
            occasion: occasion,
            slot: idx + 1,
            deliveryDate: options.deliveryDate,
            deliveryZip: options.deliveryZip || options.zip,
            now: options.now,
            region: region,
            allowPastDate: options.allowPastDate,
          });
          floralLines.push(idx + 1 + '. <a href="' + u + '">💐 ' + formatFloristOneOrderLabel(item) + '</a>');
        });
        floralLines.push('\n🎁 <a href="' + getFloristOneBrowseUrl({ affiliateId: aff, surface: surface, occasion: occasion, slot: 'browse' }) + '">Browse all other flowers, bouquets & gifts on FloristOne</a>');
      }

      var suggestedGreeting =
        options.suggestedGreeting ||
        generateGreeting({
          recipientName: recipient,
          celebrationType: celebrationType,
          tone: options.tone || 'warm',
          relationship: options.relationship || 'friend',
          milestoneNumber: options.milestoneNumber,
        });

      var giftLines = [
        '<!-- autogifter:start -->',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '💬 Suggested Greeting: "' + suggestedGreeting + '"',
        '',
      ];

      if (!isNA) {
        if (digitalLines.length > 0) {
          giftLines = giftLines.concat(digitalLines, [
            '\nℹ️ Affiliate disclosure: Yearly may earn a commission from qualifying ' +
              formatPartnerList(dgNames) +
              ' purchases at no extra cost to you.',
          ]);
        } else {
          giftLines.push(
            '🌍 International Gifting Note for ' + recipient + ':',
            'US & Canada local floral delivery is hidden in International mode. Send a digital gift card or greeting from Yearly.'
          );
        }
      } else {
        giftLines = giftLines.concat(
          floralLines,
          digitalLines.length > 0 ? [''].concat(digitalLines) : [],
          [
            '\nℹ️ Affiliate disclosure: ' +
              buildAffiliateDisclosure({ variant: 'calendar', credentials: options.credentials }),
          ]
        );
      }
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
      var parsedVariant =
        options.variantIndex !== undefined && options.variantIndex !== null
          ? parseInt(options.variantIndex, 10)
          : 0;
      var variantIdx = isNaN(parsedVariant) || parsedVariant < 0 ? 0 : parsedVariant;

      if (GREETING_TONES.indexOf(tone) === -1) {
        tone = 'warm';
      }
      if (RELATIONSHIP_TYPES.indexOf(relationship) === -1) {
        relationship = 'friend';
      }

      // prettier-ignore
      var greetings = {
        birthday:{warm:{friend:'Happy Birthday, {n}! 🎂 Wishing you a day filled with love, laughter, and wonderful memories!',family:'Happy Birthday, {n}! 🎂 So grateful to have you in the family—wishing you a joyful year ahead!',partner:"Happy Birthday, {n}! 🎂💖 Every year with you is my favorite—here's to celebrating you today!",colleague:'Happy Birthday, {n}! 🎂 Wishing you a wonderful day and a fantastic year ahead—great working with you!',client:'Happy Birthday, {n}! 🎂 Wishing you a wonderful celebration and a bright, successful year ahead!'},fun:{friend:'Happy Birthday, {n}! 🎉 Another year cooler—time to celebrate big and treat yourself today!',family:"Happy Birthday, {n}! 🎉 Here's to cake, laughs, and making today all about you!",partner:"Happy Birthday, {n}! 🎉💖 Ready to spoil you today—let's make this your best birthday yet!",colleague:'Happy Birthday, {n}! 🎉 Hope your inbox stays quiet and your day is packed with cake and good vibes!',client:'Happy Birthday, {n}! 🎉 Hope you get to step away, celebrate, and enjoy a well-deserved treat today!'},formal:{friend:'Wishing you a very Happy Birthday, {n}. May the upcoming year bring you continued success and joy.',family:'Wishing you a wonderful Happy Birthday, {n}. May the year ahead bring health, peace, and joy.',partner:'Wishing you the happiest of birthdays, {n}. May this year bring us many more cherished moments together.',colleague:'Wishing you a very Happy Birthday, {n}. May the coming year bring you continued success and rewarding milestones.',client:'Warmest wishes on your birthday, {n}. Wishing you continued success, health, and prosperity in the year ahead.'}},
        anniversary:{warm:{friend:'Happy Anniversary, {n}! 💍 Wishing you a wonderful day celebrating your special journey together!',family:'Happy Anniversary, {n}! 💍 Sending love and warmest wishes as you celebrate another beautiful year!',partner:"Happy Anniversary, {n}! 💍💖 So thankful for every memory we've shared—here's to many more years together!",colleague:'Happy Anniversary, {n}! 🎉 Congratulations on another fantastic year—thank you for all you bring to the team!',client:'Happy Anniversary, {n}! 🌟 Wishing you a wonderful celebration and continued success in the years ahead!'},fun:{friend:'Happy Anniversary, {n}! 🥂 Cheers to another year of love, laughs, and great adventures!',family:'Happy Anniversary, {n}! 🥂 Time to pop the bubbly and celebrate another amazing year!',partner:"Happy Anniversary, {n}! 🥂💖 Still my favorite adventure partner—let's celebrate big tonight!",colleague:'Happy Anniversary, {n}! 🥂 Another awesome year in the books—cheers to many more wins ahead!',client:'Happy Anniversary, {n}! 🥂 Cheers to a wonderful milestone and many more exciting years ahead!'},formal:{friend:'Warmest congratulations on your Anniversary, {n}. Wishing you continued happiness and companionship.',family:'Warmest congratulations on your Anniversary, {n}. Wishing you many more years of love and joy.',partner:'Happy Anniversary, {n}. I am deeply grateful for the life and memories we continue to build together.',colleague:'Congratulations on your Anniversary, {n}. Thank you for your dedication and wishing you continued success.',client:'Warmest congratulations on your Anniversary, {n}. We appreciate our partnership and wish you continued excellence.'}},
        everyday:{warm:{friend:'Thinking of you, {n}! ✨ Hope your week is going wonderfully—sending warm wishes your way!',family:'Thinking of you, {n}! 💐 Sending love and a little something to brighten your day!',partner:'Just wanted to say I appreciate you, {n}! 💖 Hope today brings you a big smile!',colleague:'Thank you for all your great work, {n}! 🌟 Wishing you a wonderful rest of the week!',client:'Thank you for your continued partnership, {n}! ✨ Wishing you a wonderful week ahead!'},fun:{friend:'Hey {n}! 🎉 Just a quick excuse to send good vibes and a little treat your way!',family:'Hey {n}! 🎈 Sending a surprise smile and some good energy your way today!',partner:'Hey {n}! 💖 No special occasion needed—just felt like spoiling you a little today!',colleague:'Shoutout to you, {n}! ☕ Thanks for being awesome—treat yourself today!',client:"Hello {n}! 🌟 Hope your week is off to a fantastic start—here's a small treat to brighten your day!"},formal:{friend:'Sending my warmest regards, {n}. Wishing you all the best in the days ahead.',family:'Sending warm thoughts and best wishes to you, {n}. Hope all is well.',partner:'Thinking of you fondly, {n}. Wishing you a peaceful and rewarding day.',colleague:'Thank you for your thoughtful collaboration, {n}. Wishing you a productive and rewarding week.',client:'Thank you for your valued partnership, {n}. Wishing you continued success in the season ahead.'}},
        valentines:{warm:"Happy Valentine's Day, {n}! 💖 Sending you love and sweetest thoughts today!",fun:"Happy Valentine's Day, {n}! 🌹 Enjoy every single bit of today!",formal:"Wishing you a wonderful Valentine's Day, {n}, filled with joy and appreciation."},
        mothers_day:{warm:"Happy Mother's Day, {n}! 💐 Thank you for everything you do and the endless love you give!",fun:"Happy Mother's Day, {n}! 🌸 Sit back, relax, and get spoiled today!",formal:"Wishing you a very Happy Mother's Day, {n}, filled with joy, peace, and appreciation."},
        fathers_day:{warm:"Happy Father's Day, {n}! 👑 Thanks for being amazing and always having our back!",fun:"Happy Father's Day, {n}! 👔 Hope your day is filled with great relaxation and good vibes!",formal:"Wishing you a very Happy Father's Day, {n}, and a wonderful year ahead."},
        thanksgiving:{warm:'Happy Thanksgiving, {n}! 🦃 Grateful for you and wishing you a warm holiday season!',fun:'Happy Turkey Day, {n}! 🍂 Hope your day is packed with good food and lots of laughs!',formal:'Wishing you and your family a restful and joyous Thanksgiving holiday, {n}.'},
        christmas:{warm:'Merry Christmas, {n}! 🎄 May your holidays be bright, cozy, and filled with joy!',fun:'Merry Christmas & Happy Holidays, {n}! 🎅 Wishing you endless treats and great festive vibes!',formal:'Wishing you a joyous Christmas season and a peaceful, prosperous New Year, {n}.'},
        easter:{warm:'Happy Easter, {n}! 🐰 Wishing you and your family a peaceful, blessed spring!',fun:'Happy Easter, {n}! 🐣 Hope you find plenty of chocolate and spring sunshine today!',formal:'Wishing you a joyous and uplifting Easter celebration, {n}.'},
        halloween:{warm:'Happy Halloween, {n}! 🎃 Hope your night is full of treats and festive fun!',fun:'Spooky season is here! 👻 Happy Halloween, {n}!',formal:'Wishing you a fun and safe Halloween celebration, {n}.'},
        independence_day:{warm:'Happy 4th of July, {n}! 🎆 Wishing you a fantastic celebration and fireworks!',fun:'Happy 4th of July, {n}! 🇺🇸 Burgers, fireworks, and good times ahead!',formal:'Wishing you a proud and celebratory Independence Day, {n}.'},
        memorial_day:{warm:'Thinking of you this Memorial Day, {n}. Wishing you a peaceful day of remembrance and gratitude. 🇺🇸',fun:'Wishing you a meaningful and peaceful Memorial Day weekend, {n}. 🇺🇸',formal:'Wishing you a peaceful and reflective Memorial Day, {n}, as we honor and remember those who served.'},
        new_year:{warm:'Happy New Year, {n}! 🥂 Wishing you health, happiness, and prosperity in the new year!',fun:"Happy New Year, {n}! 🎉 Let's make this upcoming year the most epic one yet!",formal:'Wishing you a successful and rewarding New Year, {n}.'},
        womens_day:{warm:"Happy International Women's Day, {n}! 🌸 Celebrating you and all the incredible things you do!",fun:"Happy Women's Day, {n}! ✨ Keep shining bright and inspiring everyone around you!",formal:"Wishing you a wonderful and uplifting International Women's Day, {n}."},
        grandparents_day:{warm:'Happy Grandparents Day, {n}! 💐 Thank you for your love, wisdom, and warm hugs!',fun:'Happy Grandparents Day, {n}! 💖 Hope your day is filled with lots of joy and treats!',formal:'Wishing you a peaceful and blessed Grandparents Day, {n}.'},
        boss_day:{warm:"Happy Boss's Day, {n}! 🌟 Thank you for your leadership, encouragement, and support!",fun:"Happy Boss's Day, {n}! ☕ Hope you get to relax and enjoy a great day!",formal:"Wishing you a very Happy Boss's Day, {n}, and continued success."},
        hanukkah:{warm:'Happy Hanukkah, {n}! 🕎 Wishing you and your family peace, light, and joy this holiday season!',fun:'Chag Sameach & Happy Hanukkah, {n}! 🍩 May your week be filled with light, latkes, and laughter!',formal:'Wishing you a joyous and bright Hanukkah celebration, {n}.'},
        sympathy:{warm:{friend:'Thinking of you during this difficult time, {n}. Sending my deepest condolences and warmest thoughts. 🤍',family:'Holding you close in my heart during this difficult time, {n}. Sending love, strength, and deepest sympathy. 🤍',partner:'I am here for you every step of the way, {n}. Sending you comfort, love, and gentle thoughts today. 🤍',colleague:'So sorry for your loss, {n}. Keeping you and your family in my thoughts during this difficult time. 🤍',client:'Please accept my heartfelt sympathy during this difficult time, {n}. Thinking of you and your loved ones. 🤍'},fun:{friend:'Sending you comfort, peace, and heartfelt sympathy, {n}. Keeping you and your loved ones in my thoughts. 🤍',family:'Sending gentle thoughts and quiet comfort to you and the family, {n}. You are in my heart. 🤍',partner:'Thinking of you with love and quiet comfort today, {n}. I am always right here beside you. 🤍',colleague:'Sending warm thoughts and sincere condolences to you and your loved ones, {n}. 🤍',client:'Wishing you peace, strength, and comfort in the days ahead, {n}. Please accept my deepest sympathy. 🤍'},formal:{friend:'Please accept my sincerest condolences, {n}. Wishing you strength, peace, and comfort during this difficult time.',family:'Please accept my deepest sympathy on your loss, {n}. Wishing you and your family peace and solace.',partner:'My deepest condolences, {n}. Wishing you quiet strength and comfort in the days ahead.',colleague:'Please accept my sincere condolences on your loss, {n}. Wishing you and your family comfort and peace.',client:'Please accept our deepest condolences during this time of loss, {n}. Our thoughts are with you and your family.'}},
        get_well:{warm:{friend:'Wishing you a smooth and speedy recovery, {n}! 💐 Thinking of you and hoping you feel much better soon.',family:'Sending lots of love and healing thoughts your way, {n}! 💐 Rest up and feel better soon.',partner:'Take all the rest you need, {n}. 💐 Sending you love and wishing you a gentle, speedy recovery.',colleague:'Wishing you a speedy recovery, {n}! 💐 Take good care of yourself and feel better soon.',client:'Wishing you a swift and comfortable recovery, {n}. 💐 Sending warm thoughts your way.'},fun:{friend:"Sending sunshine and good healing vibes your way, {n}! 💐 Hope you're back on your feet in no time.",family:'Rest up and let everyone pamper you, {n}! 💐 Wishing you a quick and cozy recovery.',partner:"Doctor's orders: extra rest and zero chores, {n}! 💐 Hope you feel much better very soon.",colleague:"Hope you're feeling 100% again soon, {n}! 💐 Take it easy and get plenty of rest.",client:'Sending bright, encouraging thoughts for a quick recovery, {n}! 💐 Wishing you better days ahead.'},formal:{friend:'Wishing you a swift and full recovery, {n}. Please take good care of yourself.',family:'Sending warm wishes for your health and a smooth recovery, {n}.',partner:'Wishing you comfort, rest, and a speedy return to good health, {n}.',colleague:'Wishing you a smooth and speedy recovery, {n}. Take all the time you need to rest.',client:'Wishing you a swift and complete recovery, {n}. Sending our warmest regards for your health.'}},
        thank_you:{warm:{friend:'Thank you so much, {n}! 🙏 I truly appreciate your kindness and everything you do.',family:'Thank you from the bottom of my heart, {n}! 🙏 So grateful for your love and generosity.',partner:'Thank you for being so thoughtful and wonderful, {n}! 🙏 I appreciate you more than words can say.',colleague:'Thank you so much for your help and support, {n}! 🙏 Truly appreciate working with you.',client:'Thank you for your trust and continued partnership, {n}! 🙏 We truly appreciate you.'},fun:{friend:"You're the best, {n}! 🙏 Huge thank you for coming through—I appreciate you!",family:"Big thanks to you, {n}! 🙏 Don't know what I'd do without you!",partner:'Huge thank you, {n}! 🙏 You always make everything brighter—so grateful for you!',colleague:'Major shoutout and thank you, {n}! 🙏 Really appreciate all your help!',client:'A big thank you from all of us, {n}! 🙏 We truly appreciate working together!'},formal:{friend:'Please accept my sincere thanks, {n}. Your thoughtfulness is deeply appreciated.',family:'Thank you sincerely for your generosity and kindness, {n}.',partner:'Thank you deeply for your support and thoughtfulness, {n}.',colleague:'Thank you very much for your assistance and collaboration, {n}. It is sincerely appreciated.',client:'Thank you for your valued partnership and support, {n}. We sincerely appreciate your trust.'}},
        milestone:{warm:{friend:'Congratulations, {n}! ✨ So proud of you and excited for your next chapter!',family:'Congratulations, {n}! ✨ Our whole family is so proud of this amazing milestone!',partner:'Congratulations, {n}! ✨💖 Watching you achieve this fills me with so much pride!',colleague:'Congratulations on this milestone, {n}! ✨ So glad to celebrate your hard-earned success!',client:'Congratulations on this impressive milestone, {n}! ✨ Wishing you continued growth and success!'},fun:{friend:'Huge congratulations, {n}! 🎓🍾 Time to celebrate this incredible milestone!',family:'Way to go, {n}! 🎉🍾 Pop the confetti—we are celebrating you big time!',partner:'You did it, {n}! 🎉💖 Time to celebrate this huge win together!',colleague:"Huge congrats, {n}! 🎉👏 Well deserved—let's celebrate this win!",client:"Big congratulations, {n}! 🎉 Here's to this exciting milestone and what's next!"},formal:{friend:'Warmest congratulations on this noteworthy milestone, {n}. Wishing you continued excellence.',family:'Warmest congratulations on this wonderful achievement, {n}. Wishing you continued happiness and success.',partner:'Congratulations on this remarkable milestone, {n}. Wishing you continued fulfillment in this new chapter.',colleague:'Congratulations on this noteworthy milestone, {n}. Wishing you continued professional excellence.',client:'Warmest congratulations on your recent milestone, {n}. Wishing you and your team continued success.'}},
      };

      var categoryGreetings = greetings[type] || greetings.everyday;
      var toneEntry = categoryGreetings[tone] || categoryGreetings.warm;
      var primaryGreeting =
        typeof toneEntry === 'string' ? toneEntry : toneEntry[relationship] || toneEntry.friend;

      // prettier-ignore
      var altGreetings = {
        birthday:{warm:['Wishing you the happiest of birthdays, {n}! 🎂 Hope your day is as bright and wonderful as you are.','Warmest birthday wishes, {n}! 🎂 May the year ahead bring you joy, health, and great moments.'],fun:['Cheers to another trip around the sun, {n}! 🎉 Have an awesome birthday full of laughs and cake!','Happy Birthday, {n}! 🥳 Wishing you zero stress, extra frosting, and an unforgettable celebration!'],formal:['Warmest birthday wishes, {n}. Wishing you a pleasant celebration and a prosperous year ahead.','Please accept my best wishes on your birthday, {n}. May the coming year be rewarding and fulfilling.']},
        anniversary:{warm:['Happy Anniversary, {n}! 💍 Wishing you many more years of love, laughter, and shared happiness.','Warmest anniversary wishes, {n}! 💍 Celebrating the wonderful memories you have built together.'],fun:['Happy Anniversary, {n}! 🥂 Still an unbeatable duo—hope you celebrate in style today!','Cheers to another amazing year together, {n}! 🎊 Here is to even more adventures ahead!'],formal:['Congratulations on your anniversary, {n}. Wishing you continued happiness and many memorable years ahead.','Warmest regards on your anniversary, {n}. May the coming year bring you lasting joy.']},
        milestone:{warm:['Congratulations on this wonderful milestone, {n}! ✨ So proud of all you have accomplished.'],fun:['Way to go, {n}! 🎉 Huge congratulations on crushing this milestone—time to celebrate!'],formal:['Please accept my sincere congratulations on this milestone, {n}. Wishing you continued success.']},
        sympathy:{warm:['Sending heartfelt condolences and gentle thoughts to you, {n}. 🤍 Wishing you comfort and peace.'],fun:['Holding you close in my thoughts today, {n}. 🤍 Wishing you strength and comfort.'],formal:['Please accept my sincere condolences, {n}. Wishing you and your family peace during this difficult time.']},
        get_well:{warm:['Thinking of you and wishing you a smooth, speedy recovery, {n}. 💐 Take good care of yourself!'],fun:['Sending good vibes and a speedy recovery your way, {n}! 💐 Hope you are back on your feet soon!'],formal:['Wishing you a swift and comfortable recovery, {n}. Please take all the time you need to rest.']},
        thank_you:{warm:['Thank you so much, {n}! 🙏 Your kindness and support truly mean a great deal.'],fun:['You are the best, {n}! 🙌 Thanks a million for everything—you really made my day!'],formal:['Please accept my sincere thanks, {n}. Your generosity and assistance are greatly appreciated.']},
        everyday:{warm:['Thinking of you today, {n}! 💛 Wishing you a bright, peaceful, and joyful day ahead.','Sending warm wishes your way, {n}! 💛 Hope today brings plenty of reasons to smile.'],fun:['Hey {n}! 🎉 Sending awesome vibes your way—hope you have a fantastic day!','Cheers to a great day, {n}! ✨ Hope something fun makes you smile today!'],formal:['Warmest regards, {n}. Wishing you a pleasant day and continued success in the weeks ahead.','Best wishes to you, {n}. Hoping this note finds you well and thriving.']},
      };

      var altCategory = altGreetings[type] || altGreetings.everyday;
      var altList = altCategory[tone] || altCategory.warm || [];
      var variants = [primaryGreeting].concat(altList);
      var out = variants[variantIdx % variants.length].replace(/\{n\}/g, name);
      // prettier-ignore
      var mNum = options.milestoneNumber !== undefined && options.milestoneNumber !== null ? parseInt(options.milestoneNumber, 10) : NaN;
      // prettier-ignore
      if (isFinite(mNum) && mNum >= 1 && mNum <= 120) {
        var ord = formatOrdinal(mNum);
        if (type === 'birthday') out = out.replace(/Happy Birthday/g, 'Happy ' + ord + ' Birthday').replace(/happiest of birthdays/g, 'happiest ' + ord + ' birthday').replace(/(\b(?:on your|Warmest|awesome)\s+)birthday\b/g, '$1' + ord + ' birthday');
        else if (type === 'anniversary') out = out.replace(/Happy Anniversary/g, 'Happy ' + ord + ' Anniversary').replace(/on your Anniversary/g, 'on your ' + ord + ' Anniversary').replace(/(\b(?:on your|Warmest)\s+)anniversary\b/g, '$1' + ord + ' anniversary').replace(/another amazing year together/g, 'your ' + ord + ' anniversary');
      }
      return out;
    }

    // prettier-ignore
    var CELEBRATION_EMOJIS = {birthday:'🎂',anniversary:'💍',valentines:'💖',mothers_day:'💐',fathers_day:'👑',christmas:'🎄',thanksgiving:'🦃',easter:'🐰',halloween:'🎃',new_year:'🥂',womens_day:'🌸',grandparents_day:'💐',boss_day:'👔',hanukkah:'🕎',independence_day:'🎆',memorial_day:'🇺🇸',sympathy:'🤍',get_well:'💐',thank_you:'🙏',milestone:'✨'};
    function getCelebrationEmoji(type) {
      return CELEBRATION_EMOJIS[type] || '🎂';
    }

    function sanitizePhoneNumber(phone) {
      if (!phone) return '';
      return String(phone).replace(/\D/g, '');
    }

    function isFloristOneCartUrl(url) {
      return (
        Boolean(url) && /^https?:\/\/(?:www\.)?floristone\.com\/cart\.cfm/i.test(String(url).trim())
      );
    }

    function sanitizeClaimUrl(url) {
      var s = typeof url === 'string' ? url.trim() : '';
      return s && /^https:\/\/[^\s]+$/i.test(s) && !isFloristOneCartUrl(s) ? s : '';
    }

    function buildWhatsAppTextMessage(options) {
      options = options || {};
      var greeting = (options.greeting || '').trim();
      var giftLink = sanitizeClaimUrl(options.giftLink || '');

      if (!giftLink) {
        return greeting;
      }

      var giftLine = '';
      if (options.brandName && options.amount) {
        giftLine = '🎁 ' + options.brandName + ' Gift Card ($' + options.amount + '): ' + giftLink;
      } else if (options.brandName) {
        giftLine = '🎁 ' + options.brandName + ': ' + giftLink;
      } else {
        giftLine = '🎁 Claim your gift: ' + giftLink;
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

    function resolveShareGiftContext(options) {
      options = options || {};
      var hasExplicitRegion = Boolean(options.region || options.locale);
      var region = hasExplicitRegion
        ? detectUserRegion(options.region || options.locale)
        : typeof options.isNorthAmerica === 'boolean'
          ? options.isNorthAmerica
            ? 'US'
            : 'GLOBAL'
          : detectUserRegion();
      var isNA = isNorthAmericaRegion(region);
      var includeGiftLink = options.includeGiftLink !== false;
      // prettier-ignore
      function emptyShare() { return { giftLink: '', brandName: undefined, amount: undefined, source: 'none', isNorthAmerica: isNA }; }

      if (!includeGiftLink) {
        return emptyShare();
      }

      var pastedClaim = sanitizeClaimUrl(options.claimUrl || options.pastedClaimUrl || '');
      if (pastedClaim) {
        return {
          giftLink: pastedClaim,
          brandName: options.claimBrandName || undefined,
          amount: undefined,
          source: 'claim_link',
          isNorthAmerica: isNA,
        };
      }

      var activeTab = String(options.activeTab || 'flowers')
        .trim()
        .toLowerCase();

      if (activeTab === 'all') {
        if (options.selectedPartner) {
          activeTab = 'giftcards';
        } else if (isNA && (options.selectedItem || options.bouquet)) {
          activeTab = 'flowers';
        } else {
          activeTab = 'giftcards';
        }
      }

      if (activeTab === 'giftcards') {
        var resolvedPartner = null;
        if (options.selectedPartner) {
          var candidate =
            typeof options.selectedPartner === 'string'
              ? getPartnerById(options.selectedPartner)
              : options.selectedPartner;
          if (candidate && isPartnerEnabled(candidate, options.credentials)) {
            resolvedPartner = candidate;
          }
        } else if (Array.isArray(options.digitalPartners)) {
          var partners = options.digitalPartners;
          if (options.selectedBrandId) {
            for (var pi = 0; pi < partners.length; pi++) {
              if (
                partners[pi] &&
                partners[pi].id === options.selectedBrandId &&
                isPartnerEnabled(partners[pi], options.credentials)
              ) {
                resolvedPartner = partners[pi];
                break;
              }
            }
          }
          if (!resolvedPartner) {
            for (var pj = 0; pj < partners.length; pj++) {
              if (partners[pj] && isPartnerEnabled(partners[pj], options.credentials)) {
                resolvedPartner = partners[pj];
                break;
              }
            }
          }
        } else {
          var activeDigitalPartners = getActivePartners({
            category: 'digital_gift_card',
            region: region,
            credentials: options.credentials,
          });
          if (activeDigitalPartners.length > 0) {
            resolvedPartner = activeDigitalPartners[0];
          }
        }

        if (resolvedPartner && resolvedPartner.id) {
          var resolvedAmount =
            typeof options.selectedAmount === 'number' && isFinite(options.selectedAmount)
              ? options.selectedAmount
              : typeof options.amount === 'number' && isFinite(options.amount)
                ? options.amount
                : DEFAULT_GIFT_CARD_AMOUNT;
          var rawPartnerUrl = buildPartnerUrl(resolvedPartner.id, {
            amount: resolvedAmount,
            surface: options.partnerSurface || options.surface || 'direct',
            occasion: options.occasion || options.celebrationType || 'general',
            recipientName: options.recipientName || '',
            credentials: options.credentials,
          });
          var safePartnerUrl = rawPartnerUrl ? normalizeHttpsUrl(rawPartnerUrl) : '';
          if (safePartnerUrl) {
            return {
              giftLink: safePartnerUrl,
              brandName: resolvedPartner.name,
              amount: resolvedAmount,
              source: 'giftcard',
              isNorthAmerica: isNA,
            };
          }
        }

        return emptyShare();
      }

      return emptyShare();
    }

    function resolveShareState(options) {
      options = options || {};
      var greeting = typeof options.greeting === 'string' ? options.greeting : '';
      var rawClaimTrimmed = String(options.claimUrl || options.pastedClaimUrl || '').trim();
      var sanitizedClaim = sanitizeClaimUrl(rawClaimTrimmed);
      var isInvalidClaim = Boolean(rawClaimTrimmed && !sanitizedClaim);
      var wantGiftLink = options.includeGiftLink !== false;

      var emptyCtx = resolveShareGiftContext(
        Object.assign({}, options, { includeGiftLink: false })
      );
      var availableCtx = emptyCtx;
      if (!isInvalidClaim) {
        var resolvedAvail = resolveShareGiftContext(
          Object.assign({}, options, { includeGiftLink: true })
        );
        if (resolvedAvail && resolvedAvail.giftLink) {
          availableCtx = resolvedAvail;
        } else if (
          options.fallbackGiftContext &&
          sanitizeClaimUrl(options.fallbackGiftContext.giftLink || '')
        ) {
          availableCtx = {
            giftLink: sanitizeClaimUrl(options.fallbackGiftContext.giftLink),
            brandName: options.fallbackGiftContext.brandName,
            amount: options.fallbackGiftContext.amount,
            source: options.fallbackGiftContext.source || 'giftcard',
            isNorthAmerica:
              typeof options.fallbackGiftContext.isNorthAmerica === 'boolean'
                ? options.fallbackGiftContext.isNorthAmerica
                : emptyCtx.isNorthAmerica,
          };
        } else if (resolvedAvail) {
          availableCtx = resolvedAvail;
        }
      }

      var hasAvailableLink = Boolean(!isInvalidClaim && availableCtx && availableCtx.giftLink);
      var state = 'empty';
      var checked = false;
      var disabled = true;
      var badgeText = 'Greeting only';
      var isGreetingOnly = true;
      var hintText = 'Copy, WhatsApp & Email share the greeting until you paste a gift link';
      var isError = false;
      var activeCtx = emptyCtx;

      if (isInvalidClaim) {
        state = 'invalid';
        hintText = 'Enter a valid https:// gift claim link';
        isError = true;
      } else if (hasAvailableLink && wantGiftLink) {
        state = 'included';
        checked = true;
        disabled = false;
        badgeText = 'Gift link included';
        isGreetingOnly = false;
        hintText =
          availableCtx.source === 'claim_link'
            ? 'Gift claim link attached to Copy, WhatsApp & Email'
            : 'Gift link included in Copy, WhatsApp & Email';
        activeCtx = availableCtx;
      } else if (hasAvailableLink) {
        state = 'paused';
        checked = false;
        disabled = false;
        badgeText = 'Greeting only';
        isGreetingOnly = true;
        hintText = 'Gift link paused — Copy, WhatsApp & Email share the greeting only';
      }

      var shareOptions = {
        greeting: greeting,
        giftLink: activeCtx.giftLink,
        brandName: activeCtx.brandName,
        amount: activeCtx.amount,
        phone: options.phone,
        subject: options.subject,
      };

      return {
        state: state,
        checked: checked,
        disabled: disabled,
        badgeText: badgeText,
        isGreetingOnly: isGreetingOnly,
        hintText: hintText,
        isError: isError,
        giftContext: activeCtx,
        copyText: buildWhatsAppTextMessage(shareOptions),
        whatsappUrl: buildWhatsAppShareUrl(shareOptions),
        emailUrl: buildEmailShareUrl(shareOptions),
      };
    }

    function buildGmailComposeUrl(options) {
      options = options || {};
      var message = buildWhatsAppTextMessage(options);
      var subject = options.subject || 'A gift for you!';
      return (
        'https://mail.google.com/mail/?view=cm&fs=1&su=' +
        encodeURIComponent(subject) +
        '&body=' +
        encodeURIComponent(message)
      );
    }

    return {
      FLORIST_ONE_AFFILIATE_ID: FLORIST_ONE_AFFILIATE_ID,
      STANDARD_AMOUNTS: STANDARD_AMOUNTS,
      LOCALE_RULES: LOCALE_RULES,
      OCCASION_CATEGORY_MAP: OCCASION_CATEGORY_MAP,
      resolveOccasionCategory: resolveOccasionCategory,
      DEFAULT_GIFT_CARD_AMOUNT: DEFAULT_GIFT_CARD_AMOUNT,
      NORTH_AMERICA_REGIONS: NORTH_AMERICA_REGIONS,
      PARTNER_REGISTRY: PARTNER_REGISTRY,
      configurePartnerCredentials: configurePartnerCredentials,
      resetPartnerCredentials: resetPartnerCredentials,
      resolvePartnerAffiliateId: resolvePartnerAffiliateId,
      isPartnerEnabled: isPartnerEnabled,
      getAddresslessPartners: getAddresslessPartners,
      buildAddresslessGiftUrl: buildAddresslessGiftUrl,
      isFloristOneCartUrl: isFloristOneCartUrl,
      sanitizeClaimUrl: sanitizeClaimUrl,
      detectUserRegion: detectUserRegion,
      isNorthAmericaRegion: isNorthAmericaRegion,
      getPartnerById: getPartnerById,
      getActivePartners: getActivePartners,
      AFFILIATE_DISCLOSURE_HEADING: AFFILIATE_DISCLOSURE_HEADING,
      formatReminderSummary: formatReminderSummary,
      buildAffiliateDisclosure: buildAffiliateDisclosure,
      getPartnersForSurface: getPartnersForSurface,
      isValidCalendarDate: isValidCalendarDate,
      parseLocalDateString: parseLocalDateString,
      computeDaysUntilCalendarDate: computeDaysUntilCalendarDate,
      computeDaysUntilLocalDate: computeDaysUntilLocalDate,
      formatDeliveryDateIso: formatDeliveryDateIso,
      FLORAL_HOLIDAY_BLACKOUTS: FLORAL_HOLIDAY_BLACKOUTS,
      getFloralHolidayBlackouts: getFloralHolidayBlackouts,
      getFloralHolidayName: getFloralHolidayName,
      findNextValidDeliveryDate: findNextValidDeliveryDate,
      formatCutoffCountdown: formatCutoffCountdown,
      resolveSafeDeliveryDateIso: resolveSafeDeliveryDateIso,
      evaluateDeliveryPolicy: evaluateDeliveryPolicy,
      buildFloristCartUrl: buildFloristCartUrl,
      isFloristCode: isFloristCode,
      buildPartnerUrl: buildPartnerUrl,
      classifyEvent: classifyEvent,
      normalizeRecipientKey: normalizeRecipientKey,
      formatOrdinal: formatOrdinal,
      extractMilestoneMetadata: extractMilestoneMetadata,
      cleanAndValidateName: cleanAndValidateName,
      extractRecipientName: extractRecipientName,
      extractRecipientNameFromLine: extractRecipientNameFromLine,
      getSeasonKeyForDate: getSeasonKeyForDate,
      getBestsellers: getBestsellers,
      getFullCatalog: getFullCatalog,
      getCatalog: getCatalog,
      FLORAL_FACET_OPTIONS: FLORAL_FACET_OPTIONS,
      sanitizeFloralPreferences: sanitizeFloralPreferences,
      validateDeliveryPostalCode: validateDeliveryPostalCode,
      getCatalogFacetCounts: getCatalogFacetCounts,
      getAvailableBudgetTiers: getAvailableBudgetTiers,
      getActiveBudgetPresets: getActiveBudgetPresets,
      getOrderedFloralFacetOptions: getOrderedFloralFacetOptions,
      queryUnifiedCatalog: queryUnifiedCatalog,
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
      revertEnrichedEventDescription: revertEnrichedEventDescription,
      buildEnrichedEventDescription: buildEnrichedEventDescription,
      inspectEventDescription: inspectEventDescription,
      GREETING_TONES: GREETING_TONES,
      RELATIONSHIP_TYPES: RELATIONSHIP_TYPES,
      generateGreeting: generateGreeting,
      sanitizePhoneNumber: sanitizePhoneNumber,
      buildWhatsAppTextMessage: buildWhatsAppTextMessage,
      buildWhatsAppShareUrl: buildWhatsAppShareUrl,
      buildEmailShareUrl: buildEmailShareUrl,
      resolveShareGiftContext: resolveShareGiftContext,
      resolveShareState: resolveShareState,
      buildGmailComposeUrl: buildGmailComposeUrl,
    };
  }
);
