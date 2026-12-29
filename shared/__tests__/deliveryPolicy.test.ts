export {};

const AutoGifterCore = require('../CoreEngine.js');

describe('Delivery Policy Evaluator & Date-Aware buildGiftUrl (shared/CoreEngine.js)', () => {
  describe('evaluateDeliveryPolicy', () => {
    it('evaluates same-day weekday before 3:00 PM as same_day_open with US & Canada and service fee notice', () => {
      // Wednesday, Dec 9, 2026 at 10:30 AM local time
      const now = new Date(2026, 11, 9, 10, 30, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-09',
        region: 'US',
        now,
      });

      expect(policy.isNorthAmerica).toBe(true);
      expect(policy.regionScope).toBe('US and Canada');
      expect(policy.serviceFeeDisclosure).toContain('Service fee applies at checkout');
      expect(policy.scopeAndFeeNotice).toContain('US & Canada');
      expect(policy.scopeAndFeeNotice).toContain('Service fee applies at checkout');
      expect(policy.eventDate).toBe('2026-12-09');
      expect(policy.daysUntil).toBe(0);
      expect(policy.cutoffHour).toBe(15);
      expect(policy.cutoffTimeLabel).toBe('3:00 PM');
      expect(policy.cutoffStatus).toBe('same_day_open');
      expect(policy.isSameDayAvailable).toBe(true);
      expect(policy.isPastCutoff).toBe(false);
      expect(policy.recommendDigitalGiftCard).toBe(false);
      expect(policy.cutoffNotice).toContain('Wed, Dec 9');
      expect(policy.cutoffNotice).toContain('3:00 PM');
    });

    it('flags same-day weekday at or after 3:00 PM as same_day_missed with next-day guidance', () => {
      // Wednesday, Dec 9, 2026 at 3:15 PM local time
      const now = new Date(2026, 11, 9, 15, 15, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-09',
        region: 'US',
        now,
      });

      expect(policy.cutoffStatus).toBe('same_day_missed');
      expect(policy.isSameDayAvailable).toBe(false);
      expect(policy.isPastCutoff).toBe(true);
      expect(policy.recommendDigitalGiftCard).toBe(true);
      expect(policy.cutoffNotice).toContain('Past 3:00 PM cutoff');
      expect(policy.cutoffNotice).toContain('next-day delivery');
      expect(policy.digitalFallbackCta).toContain('digital gift cards');
    });

    it('evaluates same-day Saturday before 2:00 PM with 2:00 PM cutoff', () => {
      // Saturday, Dec 12, 2026 at 11:00 AM local time
      const now = new Date(2026, 11, 12, 11, 0, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-12',
        region: 'CA',
        now,
      });

      expect(policy.isNorthAmerica).toBe(true);
      expect(policy.cutoffHour).toBe(14);
      expect(policy.cutoffTimeLabel).toBe('2:00 PM');
      expect(policy.cutoffStatus).toBe('same_day_open');
      expect(policy.isSameDayAvailable).toBe(true);
      expect(policy.isPastCutoff).toBe(false);
      expect(policy.cutoffNotice).toBe(
        'Scheduled for Sat, Dec 12 · Order before 2:00 PM recipient time for same-day delivery'
      );
    });

    it('flags same-day Saturday past 2:00 PM with Monday delivery guidance', () => {
      // Saturday, Dec 12, 2026 at 2:05 PM local time
      const now = new Date(2026, 11, 12, 14, 5, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-12',
        region: 'US',
        now,
      });

      expect(policy.cutoffStatus).toBe('same_day_missed');
      expect(policy.isPastCutoff).toBe(true);
      expect(policy.recommendDigitalGiftCard).toBe(true);
      expect(policy.cutoffNotice).toContain('Past 2:00 PM cutoff');
      expect(policy.cutoffNotice).toContain('Monday');
    });

    it('flags same-day Sunday as sunday_closed with Monday delivery guidance', () => {
      // Sunday, Dec 13, 2026 at 9:00 AM local time
      const now = new Date(2026, 11, 13, 9, 0, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-13',
        region: 'US',
        now,
      });

      expect(policy.cutoffHour).toBeNull();
      expect(policy.cutoffStatus).toBe('sunday_closed');
      expect(policy.isSameDayAvailable).toBe(false);
      expect(policy.isPastCutoff).toBe(true);
      expect(policy.recommendDigitalGiftCard).toBe(true);
      expect(policy.cutoffNotice).toContain('closed Sundays');
      expect(policy.cutoffNotice).toContain('Monday');
    });

    it('evaluates future weekday/Saturday events as scheduled_open with exact days remaining', () => {
      const now = new Date(2026, 11, 8, 10, 0, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-12',
        region: 'US',
        now,
      });

      expect(policy.daysUntil).toBe(4);
      expect(policy.cutoffStatus).toBe('scheduled_open');
      expect(policy.isSameDayAvailable).toBe(true);
      expect(policy.isPastCutoff).toBe(false);
      expect(policy.cutoffNotice).toContain('Sat, Dec 12 (in 4 days)');
      expect(policy.cutoffNotice).toContain('Scheduled delivery open');
    });

    it('evaluates future Sunday events as scheduled_sunday', () => {
      const now = new Date(2026, 11, 8, 10, 0, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-13',
        region: 'US',
        now,
      });

      expect(policy.daysUntil).toBe(5);
      expect(policy.cutoffStatus).toBe('scheduled_sunday');
      expect(policy.isPastCutoff).toBe(false);
      expect(policy.cutoffNotice).toContain('Sunday florist delivery is limited');
    });

    it('recommends digital gift cards for international locales', () => {
      const now = new Date(2026, 11, 9, 10, 0, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-12',
        locale: 'he-IL',
        now,
      });

      expect(policy.isNorthAmerica).toBe(false);
      expect(policy.recommendDigitalGiftCard).toBe(true);
      expect(policy.scopeAndFeeNotice).toContain('US & Canada local florist delivery only');
      expect(policy.scopeAndFeeNotice).toContain('Service fee applies at checkout');
      expect(policy.digitalFallbackCta).toContain('Delivering outside US or Canada?');
    });

    it('falls back safely when eventDate is missing or invalid', () => {
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: 'not-a-date',
        region: 'US',
      });

      expect(policy.eventDate).toBe('');
      expect(policy.daysUntil).toBeNull();
      expect(policy.cutoffStatus).toBe('unknown');
      expect(policy.cutoffNotice).toContain('Mon–Fri before 3:00 PM');
    });
  });

  describe('buildGiftUrl deliveryContext support', () => {
    it('preserves backward compatibility when deliveryContext is omitted', () => {
      const url = AutoGifterCore.buildGiftUrl('B07', undefined, 'ext_modal__birthday__slot1');
      expect(url).toContain('https://www.floristone.com/cart.cfm?dcode=B07');
      expect(url).not.toContain('delivery_date=');
    });

    it('appends delivery_date when deliveryContext object is provided', () => {
      const url = AutoGifterCore.buildGiftUrl(
        'B07',
        undefined,
        'ext_modal__birthday__slot1',
        'Maya',
        '2026097209',
        'ext_modal',
        { deliveryDate: '2026-12-12' }
      );
      expect(url).toContain('https://www.floristone.com/cart.cfm?dcode=B07');
      expect(url).toContain('delivery_date=2026-12-12');
    });

    it('accepts a Date object in deliveryContext and formats as YYYY-MM-DD', () => {
      const url = AutoGifterCore.buildGiftUrl(
        'B07',
        undefined,
        'gas_addon__birthday__slot1',
        'Maya',
        '2026097209',
        'gas_addon',
        { deliveryDate: new Date(2026, 11, 12, 12, 0, 0) }
      );
      expect(url).toContain('delivery_date=2026-12-12');
    });

    it('ignores invalid deliveryDate values without corrupting FloristOne cart URLs', () => {
      const url = AutoGifterCore.buildGiftUrl(
        'B07',
        undefined,
        'ext_modal__birthday__slot1',
        'Maya',
        '2026097209',
        'ext_modal',
        { deliveryDate: 'invalid-date' }
      );
      expect(url).toContain('https://www.floristone.com/cart.cfm?dcode=B07');
      expect(url).not.toContain('delivery_date=');
    });
  });
});
