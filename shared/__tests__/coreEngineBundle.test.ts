// Test that the standalone universal bundle (shared/CoreEngine.js)
// works seamlessly in Node / CommonJS environments without external dependencies.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const AutoGifterCore = require('../CoreEngine.js');

describe('Universal Core Engine Bundle (shared/CoreEngine.js)', () => {
  it('should export all essential functions and constants', () => {
    expect(typeof AutoGifterCore.getCatalog).toBe('function');
    expect(typeof AutoGifterCore.getBrand).toBe('function');
    expect(typeof AutoGifterCore.buildGiftUrl).toBe('function');
    expect(typeof AutoGifterCore.classifyEvent).toBe('function');
    expect(typeof AutoGifterCore.generateGreeting).toBe('function');
    expect(typeof AutoGifterCore.buildWhatsAppShareUrl).toBe('function');
    expect(typeof AutoGifterCore.sanitizePhoneNumber).toBe('function');
    expect(typeof AutoGifterCore.getActivePartners).toBe('function');
    expect(typeof AutoGifterCore.getPartnersForSurface).toBe('function');
    expect(typeof AutoGifterCore.buildPartnerUrl).toBe('function');
    expect(typeof AutoGifterCore.buildFloristCartUrl).toBe('function');
    expect(typeof AutoGifterCore.getFloristOneBrowseUrl).toBe('function');
    expect(typeof AutoGifterCore.detectUserRegion).toBe('function');
    expect(AutoGifterCore.DEFAULT_AFFILIATE_ID).toBeUndefined();
    expect(AutoGifterCore.STANDARD_AMOUNTS).toEqual([15, 25, 50, 100]);
  });

  it('should correctly classify celebrations and extract names in CoreEngine.js', () => {
    const bday = AutoGifterCore.classifyEvent("Sarah's Birthday 🎂");
    expect(bday.isCelebration).toBe(true);
    expect(bday.celebrationType).toBe('birthday');
    expect(bday.recipientName).toBe('Sarah');

    const anniv = AutoGifterCore.classifyEvent('Wedding Anniversary 💍');
    expect(anniv.isCelebration).toBe(true);
    expect(anniv.celebrationType).toBe('anniversary');
    expect(anniv.recipientName).toBeNull();

    const standup = AutoGifterCore.classifyEvent('Team Standup');
    expect(standup.isCelebration).toBe(false);

    const doc = AutoGifterCore.classifyEvent('Doctor Appointment');
    expect(doc.isCelebration).toBe(false);
  });

  it('should provide catalog and build gift URLs in CoreEngine.js', () => {
    const catalog = AutoGifterCore.getCatalog();
    expect(catalog.length).toBeGreaterThanOrEqual(4);

    const brand = AutoGifterCore.getBrand('starbucks');
    expect(brand).toBeDefined();
    expect(brand.name).toBe('Starbucks eGift');

    const url = AutoGifterCore.buildGiftUrl('starbucks', 25, 'sub_123', 'Bob', undefined, 'chrome_modal');
    expect(url.startsWith('https://')).toBe(true);
    expect(url).toContain('amount=25');
    expect(url).toContain('subId=sub_123');
    expect(url).toContain('utm_campaign=chrome_modal');
    expect(url).not.toContain('autogifter-20');
  });

  it('should generate greetings and WhatsApp URLs in CoreEngine.js', () => {
    const greeting = AutoGifterCore.generateGreeting({
      recipientName: 'Alice',
      celebrationType: 'birthday',
      relationshipType: 'friend',
      tone: 'warm',
    });
    expect(greeting).toContain('Alice');
    expect(greeting).toContain('Happy Birthday');

    const shareUrl = AutoGifterCore.buildWhatsAppShareUrl({
      greeting,
      giftLink: 'https://example.com/gift',
      brandName: 'Amazon',
      amount: 50,
      phone: '+1 555-1234',
    });
    expect(shareUrl.startsWith('https://api.whatsapp.com/send?phone=15551234&text=')).toBe(true);
  });

  it('should support safe note preservation and description inspection in CoreEngine.js', () => {
    const enriched = AutoGifterCore.buildEnrichedEventDescription({
      recipientName: 'David',
      existingNotes: 'User note: Prefers red roses',
    });
    expect(enriched).toContain('<!-- autogifter:start -->');
    expect(enriched).toContain('<!-- autogifter:end -->');
    expect(enriched.startsWith('User note: Prefers red roses')).toBe(true);

    const inspection = AutoGifterCore.inspectEventDescription(enriched);
    expect(inspection.isHybrid).toBe(true);
    expect(inspection.userNotes).toBe('User note: Prefers red roses');
  });

  it('should use HTTPS for all FloristOne catalog detailUrl, cartUrl, and buildGiftUrl links', () => {
    const fs = require('fs');
    const path = require('path');
    const extCoreSrc = fs.readFileSync(
      path.resolve(__dirname, '../../extension/core/CoreEngine.js'),
      'utf-8'
    );
    expect(extCoreSrc).not.toContain('http://www.floristone.com/');

    const fullCatalog = AutoGifterCore.getFullCatalog();
    const occasions = Object.keys(fullCatalog);
    expect(occasions.length).toBeGreaterThan(0);

    for (const occasion of occasions) {
      for (const item of fullCatalog[occasion]) {
        expect(item.detailUrl.startsWith('https://www.floristone.com/detail.cfm?')).toBe(true);
        expect(item.cartUrl.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
        expect(item.detailUrl).toContain('affiliateid=2026097209');
        expect(item.cartUrl).toContain('affiliateid=2026097209');
      }
    }

    const cartUrl = AutoGifterCore.buildGiftUrl('B07');
    expect(cartUrl).toBe(
      'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209'
    );
    expect(extCoreSrc).not.toContain('DEFAULT_AFFILIATE_ID');

    const attributedCartUrl = AutoGifterCore.buildGiftUrl('B07', undefined, 'ext_modal__birthday__slot1', undefined, '424242');
    expect(attributedCartUrl).toBe(
      'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=424242&sub_id=ext_modal__birthday__slot1'
    );

    expect(typeof AutoGifterCore.getFloristOneCartUrl).toBe('function');
    expect(typeof AutoGifterCore.getFloristOneBrowseUrl).toBe('function');
    expect(typeof AutoGifterCore.buildAffiliateSubId).toBe('function');

    const browseUrl = AutoGifterCore.getFloristOneBrowseUrl('gas_addon', 'anniversary', '424242');
    expect(browseUrl).toBe(
      'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=424242&sub_id=gas_addon__anniversary__browse'
    );

    expect(typeof AutoGifterCore.normalizeHttpsUrl).toBe('function');
    expect(AutoGifterCore.normalizeHttpsUrl('http://www.floristone.com/cart.cfm?dcode=B07')).toBe(
      'https://www.floristone.com/cart.cfm?dcode=B07'
    );
    expect(AutoGifterCore.normalizeHttpsUrl('HTTP://www.floristone.com/detail.cfm?dcode=B07')).toBe(
      'https://www.floristone.com/detail.cfm?dcode=B07'
    );
    expect(AutoGifterCore.normalizeHttpsUrl('')).toBe('');

    for (const item of AutoGifterCore.getBestsellers('birthday', 5)) {
      expect(item.cartUrl.startsWith('https://')).toBe(true);
      expect(item.detailUrl.startsWith('https://')).toBe(true);
    }

    for (const brand of AutoGifterCore.getCatalog('birthday')) {
      expect(brand.affiliateUrlTemplate.startsWith('https://')).toBe(true);
      if (brand.cartUrl) {
        expect(brand.cartUrl.startsWith('https://')).toBe(true);
      }
    }
  });
});
