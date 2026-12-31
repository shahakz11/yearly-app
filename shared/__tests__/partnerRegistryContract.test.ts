import * as fs from 'fs';
import * as path from 'path';

const AutoGifterCore = require('../CoreEngine');

const ROOT_DIR = path.resolve(__dirname, '../..');
const ENV_EXAMPLE_PATH = path.join(ROOT_DIR, '.env.example');

describe('Partner Registry & URL Template Contracts (shared/CoreEngine.js)', () => {
  afterEach(() => {
    AutoGifterCore.resetPartnerCredentials();
  });

  it('requires every activatable (non-unsupported) partner to define a non-empty HTTPS affiliateUrlTemplate without known 404 routes', () => {
    const registry = AutoGifterCore.PARTNER_REGISTRY as any[];
    expect(Array.isArray(registry)).toBe(true);
    expect(registry.length).toBeGreaterThanOrEqual(7);

    const activatable = registry.filter((p) => p.unsupported !== true);
    expect(activatable.map((p) => p.id)).toEqual(
      expect.arrayContaining(['giftcards_com', 'amazon_egift', 'goody', 'floristone'])
    );

    for (const partner of activatable) {
      expect(typeof partner.affiliateUrlTemplate).toBe('string');
      expect(partner.affiliateUrlTemplate.trim().length).toBeGreaterThan(0);
      expect(partner.affiliateUrlTemplate).toMatch(/^https:\/\//i);
      expect(partner.affiliateUrlTemplate).not.toContain('ongoody.com/send-gift');
      expect(partner.affiliateUrlTemplate).not.toContain(
        'giftcards.com/us/en/catalog/product-listing/digital-gift-cards'
      );
    }
  });

  it('explicitly flags partners lacking verified affiliate deep-link templates as unsupported and disables them even when credentials are supplied', () => {
    const expectedUnsupported = ['starbucks_egift', 'doordash_egift', 'target_egift'];
    const registry = AutoGifterCore.PARTNER_REGISTRY as any[];

    AutoGifterCore.configurePartnerCredentials({
      IMPACT_PARTNER_ID: 'verified_impact_123',
      CJ_PUBLISHER_ID: 'verified_cj_456',
      TARGET_IMPACT_PARTNER_ID: 'verified_target_789',
    });

    for (const id of expectedUnsupported) {
      const partner = registry.find((p) => p.id === id);
      expect(partner).toBeDefined();
      expect(partner.unsupported).toBe(true);
      expect(typeof partner.unsupportedReason).toBe('string');
      expect(partner.unsupportedReason.trim().length).toBeGreaterThan(0);
      expect(AutoGifterCore.isPartnerEnabled(partner)).toBe(false);
      expect(AutoGifterCore.buildPartnerUrl(id, { amount: 25, surface: 'chrome_popup' })).toBe('');
    }
  });

  it('builds verified HTTPS URLs with affiliate and sub-tracking parameters for every activatable non-floral partner', () => {
    AutoGifterCore.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'live_gc_partner_1',
      AMAZON_ASSOCIATES_TAG: 'liveamz-20',
      GOODY_PARTNER_ID: 'live_goody_partner_1',
    });

    const giftcardsUrl = AutoGifterCore.buildPartnerUrl('giftcards_com', {
      amount: 25,
      surface: 'chrome_popup',
      occasion: 'birthday',
    });
    expect(giftcardsUrl).toMatch(/^https:\/\/www\.giftcards\.com\/\?/);
    expect(giftcardsUrl).toContain('amount=25');
    expect(giftcardsUrl).toContain('partnerId=live_gc_partner_1');
    expect(giftcardsUrl).toContain('subId=yearly_chrome_popup_birthday');
    expect(giftcardsUrl).toContain('utm_campaign=chrome_popup');

    const amazonUrl = AutoGifterCore.buildPartnerUrl('amazon_egift', {
      amount: 50,
      surface: 'chrome_modal',
      occasion: 'anniversary',
    });
    expect(amazonUrl).toMatch(/^https:\/\/www\.amazon\.com\/dp\/B07PCMWTSG\?/);
    expect(amazonUrl).toContain('amount=50');
    expect(amazonUrl).toContain('tag=liveamz-20');
    expect(amazonUrl).toContain('ascsubtag=yearly_chrome_modal_anniversary');
    expect(amazonUrl).toContain('utm_campaign=chrome_modal');

    const goodyUrl = AutoGifterCore.buildPartnerUrl('goody', {
      amount: 50,
      surface: 'gas_addon',
      occasion: 'birthday',
    });
    expect(goodyUrl).toMatch(/^https:\/\/www\.ongoody\.com\/\?/);
    expect(goodyUrl).toContain('amount=50');
    expect(goodyUrl).toContain('occasion=birthday');
    expect(goodyUrl).toContain('partner=live_goody_partner_1');
    expect(goodyUrl).toContain('sub_id=yearly_gas_addon_birthday');
    expect(goodyUrl).toContain('utm_campaign=gas_addon');
  });

  it('rejects placeholder affiliate IDs across all activatable non-floral partners', () => {
    AutoGifterCore.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'yearly_gc_partner',
      AMAZON_ASSOCIATES_TAG: 'autogifter-20',
      GOODY_PARTNER_ID: 'yearly_goody_partner',
    });

    expect(AutoGifterCore.buildPartnerUrl('giftcards_com', { amount: 25 })).toBe('');
    expect(AutoGifterCore.buildPartnerUrl('amazon_egift', { amount: 25 })).toBe('');
    expect(AutoGifterCore.buildPartnerUrl('goody', { amount: 50 })).toBe('');
    expect(AutoGifterCore.getAddresslessPartners({ region: 'US' })).toEqual([]);
  });

  it('keeps floristone active and verified by default with zero runtime credentials', () => {
    const florist = (AutoGifterCore.PARTNER_REGISTRY as any[]).find((p) => p.id === 'floristone');
    expect(florist).toBeDefined();
    expect(florist.active).toBe(true);
    expect(florist.verified).toBe(true);
    expect(florist.unsupported).toBe(false);
    expect(AutoGifterCore.isPartnerEnabled(florist)).toBe(true);
    const browseUrl = AutoGifterCore.buildPartnerUrl('floristone', {
      surface: 'chrome_popup',
      occasion: 'birthday',
    });
    expect(browseUrl).toMatch(/^https:\/\/www\.floristone\.com\/index\.cfm\?/);
    expect(browseUrl).toContain(`affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`);
  });

  it('documents all six non-floral partner credential keys including GOODY_PARTNER_ID in .env.example', () => {
    const envExample = fs.readFileSync(ENV_EXAMPLE_PATH, 'utf8');
    const requiredKeys = [
      'GIFTCARDS_COM_AFFILIATE_ID',
      'AMAZON_ASSOCIATES_TAG',
      'IMPACT_PARTNER_ID',
      'CJ_PUBLISHER_ID',
      'TARGET_IMPACT_PARTNER_ID',
      'GOODY_PARTNER_ID',
    ];
    for (const key of requiredKeys) {
      expect(envExample).toContain(key);
    }
  });
});
