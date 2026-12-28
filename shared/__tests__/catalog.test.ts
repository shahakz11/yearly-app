import {
  getCatalog,
  getFullCatalog,
  getBestsellers,
  getBrand,
  buildGiftUrl,
  buildAffiliateSubId,
  getFloristOneCartUrl,
  getFloristOneBrowseUrl,
  normalizeHttpsUrl,
  FLORIST_ONE_AFFILIATE_ID,
  DEFAULT_AFFILIATE_ID,
  STANDARD_AMOUNTS
} from '../catalog';
import rawCatalogJson from '../catalog.json';

describe('Catalog Service (shared/catalog.ts)', () => {
  describe('Brand Inventory & Denomination Chips', () => {
    it('should include at least Starbucks, DoorDash, Amazon, and Target', () => {
      const catalog = getCatalog();
      const brandIds = catalog.map((b) => b.id);

      expect(brandIds).toContain('starbucks');
      expect(brandIds).toContain('doordash');
      expect(brandIds).toContain('amazon');
      expect(brandIds).toContain('target');
    });

    it('should support standard amount chips [15, 25, 50, 100] across all brands', () => {
      const catalog = getCatalog();

      catalog.forEach((brand) => {
        expect(brand.supportedAmounts).toEqual(STANDARD_AMOUNTS);
        expect(brand.supportedAmounts).toContain(15);
        expect(brand.supportedAmounts).toContain(25);
        expect(brand.supportedAmounts).toContain(50);
        expect(brand.supportedAmounts).toContain(100);
      });
    });

    it('should provide required visual metadata for each brand', () => {
      const catalog = getCatalog();

      catalog.forEach((brand) => {
        expect(brand.name).toBeTruthy();
        expect(brand.logoEmoji).toBeTruthy();
        expect(brand.primaryColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(brand.affiliateUrlTemplate).toContain('{amount}');
        expect(brand.affiliateUrlTemplate).toContain('{subId}');
      });
    });
  });

  describe('getBrand Lookup', () => {
    it('should retrieve a brand by ID case-insensitively', () => {
      const starbucks = getBrand('Starbucks');
      expect(starbucks).toBeDefined();
      expect(starbucks?.name).toBe('Starbucks');
      expect(starbucks?.id).toBe('starbucks');
    });

    it('should return undefined for unknown brand ID', () => {
      expect(getBrand('nonexistent-brand')).toBeUndefined();
      expect(getBrand('')).toBeUndefined();
    });
  });

  describe('buildGiftUrl Affiliate Tracking', () => {
    it('should interpolate amount, subId, recipientName, and default affiliateId', () => {
      const url = buildGiftUrl('starbucks', 25, 'cal_event_123', 'Sarah Connor');

      expect(url).toContain('amount=25');
      expect(url).toContain('subId=cal_event_123');
      expect(url).toContain(`tag=${DEFAULT_AFFILIATE_ID}`);
      expect(url).toContain('recipient=Sarah%20Connor');
    });

    it('should fallback subId to "direct" when omitted', () => {
      const url = buildGiftUrl('amazon', 50);

      expect(url).toContain('amount=50');
      expect(url).toContain('subId=direct');
      expect(url).toContain(`tag=${DEFAULT_AFFILIATE_ID}`);
      expect(url).not.toContain('recipient=');
    });

    it('should allow custom affiliateId override', () => {
      const url = buildGiftUrl('doordash', 15, 'promo_99', 'Alex', 'custom-aff-id');

      expect(url).toContain('tag=custom-aff-id');
      expect(url).toContain('subId=promo_99');
      expect(url).toContain('amount=15');
      expect(url).toContain('recipient=Alex');
    });

    it('should return an empty string for invalid brand', () => {
      const url = buildGiftUrl('fakebrand', 25);
      expect(url).toBe('');
    });
  });

  describe('Event Description Enrichment & Safe Note Preservation', () => {
    const { cleanExistingNotes, buildEnrichedEventDescription, inspectEventDescription } = require('../catalog');

    it('should build enriched description with HTML comment boundary tags', () => {
      const enriched = buildEnrichedEventDescription({
        recipientName: 'Maya',
        celebrationType: 'birthday',
      });

      expect(enriched).toContain('<!-- autogifter:start -->');
      expect(enriched).toContain('<!-- autogifter:end -->');
      expect(enriched).toContain('🌸 FloristOne Flower Delivery for Maya 🌸');
      expect(enriched).toContain('Top 5 hand-delivered flower bouquets:');
    });

    it('should preserve user notes at the top when generating enriched description', () => {
      const enriched = buildEnrichedEventDescription({
        recipientName: 'Alex',
        existingNotes: 'User note: Loves sushi & coffee',
      });

      expect(enriched.startsWith('User note: Loves sushi & coffee\n\n<!-- autogifter:start -->')).toBe(true);
      expect(enriched).toContain('<!-- autogifter:end -->');
    });

    it('should cleanly strip tagged Auto-Gifter block and preserve notes placed after the block', () => {
      const complexDesc = [
        'Note before Auto-Gifter block',
        '<!-- autogifter:start -->',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '🌸 FloristOne Flower Delivery for Maya 🌸',
        '1. <a href="https://floristone.com/cart.cfm">Flower</a>',
        '<!-- autogifter:end -->',
        'Note after Auto-Gifter block (e.g. user added later)',
      ].join('\n');

      const cleaned = cleanExistingNotes(complexDesc);
      expect(cleaned).toContain('Note before Auto-Gifter block');
      expect(cleaned).toContain('Note after Auto-Gifter block (e.g. user added later)');
      expect(cleaned).not.toContain('FloristOne Flower Delivery');
      expect(cleaned).not.toContain('autogifter:start');
    });

    it('should handle legacy un-tagged Auto-Gifter descriptions gracefully', () => {
      const legacyDesc = [
        'User original reminder: Buy cake',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '🌸 FloristOne Flower Delivery for Mom 🌸',
        'Top 5 hand-delivered flower bouquets:',
      ].join('\n');

      const cleaned = cleanExistingNotes(legacyDesc);
      expect(cleaned).toBe('User original reminder: Buy cake');
    });

    it('should accurately inspect authorship (pure Auto-Gifter, pure user, hybrid)', () => {
      const pureUser = inspectEventDescription('Meeting with Maya to discuss anniversary gift.');
      expect(pureUser.isPureUser).toBe(true);
      expect(pureUser.isPureAutoGifter).toBe(false);
      expect(pureUser.isHybrid).toBe(false);
      expect(pureUser.userNotes).toBe('Meeting with Maya to discuss anniversary gift.');

      const pureAutoGifter = inspectEventDescription(
        '<!-- autogifter:start -->\n🌸 FloristOne Flower Delivery for Maya 🌸\n<!-- autogifter:end -->'
      );
      expect(pureAutoGifter.isPureAutoGifter).toBe(true);
      expect(pureAutoGifter.isPureUser).toBe(false);
      expect(pureAutoGifter.isHybrid).toBe(false);
      expect(pureAutoGifter.userNotes).toBe('');

      const hybrid = inspectEventDescription(
        'User note: Allergic to lilies.\n\n<!-- autogifter:start -->\n🌸 FloristOne Flower Delivery for Maya 🌸\n<!-- autogifter:end -->'
      );
      expect(hybrid.isHybrid).toBe(true);
      expect(hybrid.hasUserNotes).toBe(true);
      expect(hybrid.hasAutoGifterSection).toBe(true);
      expect(hybrid.userNotes).toBe('User note: Allergic to lilies.');
    });

    it('should emit HTTPS FloristOne cart and browse links tagged with cal_desc surface, slot index, and configured affiliateId', () => {
      const enriched = buildEnrichedEventDescription({
        recipientName: 'Maya',
        celebrationType: 'anniversary',
        affiliateId: '99887766'
      });

      expect(enriched).not.toContain('http://www.floristone.com');
      expect(enriched).toContain('https://www.floristone.com/cart.cfm?');
      expect(enriched).toContain('affiliateid=99887766');
      expect(enriched).toContain('sub_id=cal_desc__anniversary__slot1');
      expect(enriched).toContain('sub_id=cal_desc__anniversary__slot5');
      expect(enriched).toContain('https://www.floristone.com/index.cfm?source_id=aff&affiliateid=99887766&sub_id=cal_desc__anniversary__browse');
    });
  });

  describe('FloristOne Shared URL Builders & Sub-Tracking', () => {
    it('builds deterministic URL-safe ASCII sub-tracking tokens within query limits', () => {
      expect(buildAffiliateSubId('ext_modal', 'birthday', 1)).toBe('ext_modal__birthday__slot1');
      expect(buildAffiliateSubId('gas_addon', 'anniversary', 'browse')).toBe('gas_addon__anniversary__browse');

      const sanitized = buildAffiliateSubId('ext modal!', "Mother's Day 🌸", 'slot 2');
      expect(sanitized).toMatch(/^[a-zA-Z0-9_-]+$/);
      expect(sanitized.length).toBeLessThanOrEqual(64);
    });

    it('passes subId and custom affiliateId through buildGiftUrl for FloristOne SKUs over HTTPS', () => {
      const url = buildGiftUrl('B07', undefined, 'ext_modal__birthday__slot1', undefined, '5551234');
      expect(url).toBe(
        'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=5551234&sub_id=ext_modal__birthday__slot1'
      );

      const defaultAffUrl = buildGiftUrl('B07', undefined, 'ext_popup__anniversary__slot2');
      expect(defaultAffUrl).toBe(
        `https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=${FLORIST_ONE_AFFILIATE_ID}&sub_id=ext_popup__anniversary__slot2`
      );
    });

    it('builds HTTPS FloristOne cart URLs via getFloristOneCartUrl with fallback affiliateId', () => {
      const url = getFloristOneCartUrl('B08', {
        surface: 'ext_modal',
        occasion: 'birthday',
        slot: 3
      });
      expect(url.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(url).toContain('dcode=B08');
      expect(url).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
      expect(url).toContain('sub_id=ext_modal__birthday__slot3');
    });

    it('builds HTTPS FloristOne browse URLs via getFloristOneBrowseUrl (positional and options)', () => {
      const positional = getFloristOneBrowseUrl('gas_addon', 'anniversary', '11223344');
      expect(positional).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=11223344&sub_id=gas_addon__anniversary__browse'
      );

      const byOptions = getFloristOneBrowseUrl({
        surface: 'ext_popup',
        occasion: 'birthday',
        slot: 'browse'
      });
      expect(byOptions).toBe(
        `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${FLORIST_ONE_AFFILIATE_ID}&sub_id=ext_popup__birthday__browse`
      );

      const bare = getFloristOneBrowseUrl();
      expect(bare).toBe(
        `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${FLORIST_ONE_AFFILIATE_ID}`
      );
    });
  });

  describe('HTTPS Catalog & Checkout URL Enforcement', () => {
    it('normalizes cleartext http:// URLs case-insensitively and handles empty inputs safely', () => {
      expect(normalizeHttpsUrl('http://www.floristone.com/cart.cfm?dcode=B07')).toBe(
        'https://www.floristone.com/cart.cfm?dcode=B07'
      );
      expect(normalizeHttpsUrl('HTTP://www.floristone.com/detail.cfm?dcode=B07')).toBe(
        'https://www.floristone.com/detail.cfm?dcode=B07'
      );
      expect(normalizeHttpsUrl('https://www.floristone.com/cart.cfm?dcode=B07')).toBe(
        'https://www.floristone.com/cart.cfm?dcode=B07'
      );
      expect(normalizeHttpsUrl('')).toBe('');
      expect(normalizeHttpsUrl(undefined)).toBe('');
    });

    it('contains zero cleartext http:// merchant URLs in shared/catalog.json and preserves affiliate params', () => {
      const serialized = JSON.stringify(rawCatalogJson);
      expect(serialized).not.toMatch(/http:\/\//i);

      const occasions = Object.keys(rawCatalogJson as Record<string, any[]>);
      expect(occasions.length).toBeGreaterThan(0);

      let totalItems = 0;
      for (const occasion of occasions) {
        const items = (rawCatalogJson as Record<string, any[]>)[occasion];
        for (const item of items) {
          totalItems += 1;
          expect(item.cartUrl.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
          expect(item.detailUrl.startsWith('https://www.floristone.com/detail.cfm?')).toBe(true);
          expect(item.cartUrl).toContain(`dcode=${item.id}`);
          expect(item.cartUrl).toContain('source_id=aff');
          expect(item.cartUrl).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
          expect(item.detailUrl).toContain(`dcode=${item.id}`);
          expect(item.detailUrl).toContain('source_id=aff');
          expect(item.detailUrl).toContain(`affiliateid=${FLORIST_ONE_AFFILIATE_ID}`);
        }
      }
      expect(totalItems).toBe(55);
    });

    it('enforces https:// across getFullCatalog(), getBestsellers(), getCatalog(), and buildGiftUrl()', () => {
      const fullCatalog = getFullCatalog();
      for (const occasion of Object.keys(fullCatalog)) {
        for (const item of fullCatalog[occasion]) {
          expect(item.cartUrl.startsWith('https://')).toBe(true);
          expect(item.detailUrl.startsWith('https://')).toBe(true);
          expect(item.cartUrl).not.toMatch(/^http:\/\//i);
          expect(item.detailUrl).not.toMatch(/^http:\/\//i);
        }
      }

      for (const item of getBestsellers('birthday', 5)) {
        expect(item.cartUrl.startsWith('https://')).toBe(true);
        expect(item.detailUrl.startsWith('https://')).toBe(true);
      }

      for (const brand of getCatalog()) {
        expect(brand.affiliateUrlTemplate.startsWith('https://')).toBe(true);
      }

      for (const brand of getCatalog('birthday')) {
        expect(brand.affiliateUrlTemplate.startsWith('https://')).toBe(true);
        if (brand.cartUrl) {
          expect(brand.cartUrl.startsWith('https://')).toBe(true);
        }
      }

      expect(buildGiftUrl('B07').startsWith('https://')).toBe(true);
      expect(buildGiftUrl('starbucks', 25).startsWith('https://')).toBe(true);
    });
  });
});
