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
        { deliveryDate: '2026-12-12', now: new Date(2026, 11, 1, 10, 0, 0) }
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
        { deliveryDate: new Date(2026, 11, 12, 12, 0, 0), now: new Date(2026, 11, 1, 10, 0, 0) }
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

  describe('US & Canada floral holiday blackouts, shift suggestions, countdown & past-date guards', () => {
    it('detects all 7 US and Canada floral holiday blackouts with region scoping', () => {
      expect(AutoGifterCore.getFloralHolidayName('2026-01-01', 'US')).toBe("New Year's Day");
      expect(AutoGifterCore.getFloralHolidayName('2026-01-01', 'CA')).toBe("New Year's Day");
      expect(AutoGifterCore.getFloralHolidayName('2026-05-25', 'US')).toBe('Memorial Day');
      expect(AutoGifterCore.getFloralHolidayName('2026-05-25', 'CA')).toBeNull();
      expect(AutoGifterCore.getFloralHolidayName('2026-07-01', 'CA')).toBe('Canada Day');
      expect(AutoGifterCore.getFloralHolidayName('2026-07-01', 'US')).toBeNull();
      expect(AutoGifterCore.getFloralHolidayName('2026-07-04', 'US')).toBe('Independence Day');
      expect(AutoGifterCore.getFloralHolidayName('2026-07-04', 'CA')).toBeNull();
      expect(AutoGifterCore.getFloralHolidayName('2026-09-07', 'US')).toBe('Labor Day');
      expect(AutoGifterCore.getFloralHolidayName('2026-09-07', 'CA')).toBe('Labor Day');
      expect(AutoGifterCore.getFloralHolidayName('2026-11-26', 'US')).toBe('Thanksgiving');
      expect(AutoGifterCore.getFloralHolidayName('2026-12-25', 'US')).toBe('Christmas Day');
      expect(AutoGifterCore.getFloralHolidayName('2026-12-25', 'CA')).toBe('Christmas Day');
    });

    it('flags future Sunday events with Saturday and Monday shift alternatives', () => {
      // Thu, May 14, 2026 -> Sun, May 17, 2026
      const now = new Date(2026, 4, 14, 10, 0, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-05-17',
        region: 'US',
        now,
      });

      expect(policy.isBlockedDate).toBe(true);
      expect(policy.holidayName).toBeNull();
      expect(policy.suggestedDeliveryDate).toBe('2026-05-16');
      expect(policy.alternativeDates.map((d: any) => d.date)).toEqual(['2026-05-16', '2026-05-18']);
    });

    it('skips Memorial Day Monday when shifting a Sunday right before Memorial Day', () => {
      // Thu, May 21, 2026 -> Sun, May 24, 2026 (Mon May 25 is Memorial Day in US)
      const now = new Date(2026, 4, 21, 10, 0, 0);
      const policy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-05-24',
        region: 'US',
        now,
      });

      expect(policy.isBlockedDate).toBe(true);
      expect(policy.suggestedDeliveryDate).toBe('2026-05-23');
      expect(policy.alternativeDates.map((d: any) => d.date)).toEqual(['2026-05-23', '2026-05-26']);
    });

    it('flags holiday events as holiday_closed (today) and scheduled_holiday (future)', () => {
      const todayHoliday = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-07-01',
        region: 'CA',
        now: new Date(2026, 6, 1, 9, 30, 0),
      });
      expect(todayHoliday.cutoffStatus).toBe('holiday_closed');
      expect(todayHoliday.holidayName).toBe('Canada Day');
      expect(todayHoliday.isBlockedDate).toBe(true);
      expect(todayHoliday.suggestedDeliveryDate).toBe('2026-07-02');
      expect(todayHoliday.alternativeDates[0].date).toBe('2026-07-02');

      const futureHoliday = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-25',
        region: 'US',
        now: new Date(2026, 11, 20, 10, 0, 0),
      });
      expect(futureHoliday.cutoffStatus).toBe('scheduled_holiday');
      expect(futureHoliday.holidayName).toBe('Christmas Day');
      expect(futureHoliday.isBlockedDate).toBe(true);
      expect(futureHoliday.suggestedDeliveryDate).toBe('2026-12-24');
      expect(futureHoliday.alternativeDates.map((d: any) => d.date)).toEqual([
        '2026-12-24',
        '2026-12-26',
      ]);
    });

    it('computes minutesUntilCutoff and cutoffCountdownLabel for same-day open and missed', () => {
      // Wednesday at 12:46 PM -> 2h 14m before 3:00 PM cutoff
      const openPolicy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-09',
        region: 'US',
        now: new Date(2026, 11, 9, 12, 46, 0),
      });
      expect(openPolicy.cutoffStatus).toBe('same_day_open');
      expect(openPolicy.minutesUntilCutoff).toBe(134);
      expect(openPolicy.cutoffCountdownLabel).toBe('Order within 2h 14m for same-day delivery');
      expect(openPolicy.isBlockedDate).toBe(false);

      // Wednesday at 3:15 PM -> cutoff passed, suggests Thursday
      const missedPolicy = AutoGifterCore.evaluateDeliveryPolicy({
        eventDate: '2026-12-09',
        region: 'US',
        now: new Date(2026, 11, 9, 15, 15, 0),
      });
      expect(missedPolicy.cutoffStatus).toBe('same_day_missed');
      expect(missedPolicy.minutesUntilCutoff).toBe(0);
      expect(missedPolicy.cutoffCountdownLabel).toContain('Same-day cutoff passed');
      expect(missedPolicy.isBlockedDate).toBe(true);
      expect(missedPolicy.suggestedDeliveryDate).toBe('2026-12-10');
    });

    it('guards getFloristOneCartUrl and buildFloristCartUrl so past dates are never emitted verbatim', () => {
      // Today is Wed, Dec 9, 2026 at 10:00 AM; event was yesterday (Dec 8)
      const now = new Date(2026, 11, 9, 10, 0, 0);
      const cartUrl = AutoGifterCore.getFloristOneCartUrl('B07', {
        surface: 'ext_popup',
        occasion: 'birthday',
        deliveryDate: '2026-12-08',
        now,
      });
      expect(cartUrl).not.toContain('delivery_date=2026-12-08');
      expect(cartUrl).toContain('delivery_date=2026-12-09');

      // After cutoff on Sat Dec 12 at 3:00 PM; past date shifts to Monday Dec 14 (skipping Sunday Dec 13)
      const satLate = new Date(2026, 11, 12, 15, 0, 0);
      const builtUrl = AutoGifterCore.buildFloristCartUrl(
        'https://www.floristone.com/cart.cfm?dcode=B07',
        {
          surface: 'ext_modal',
          occasion: 'birthday',
          deliveryDate: '2026-12-10',
          now: satLate,
        }
      );
      expect(builtUrl).not.toContain('delivery_date=2026-12-10');
      expect(builtUrl).toContain('delivery_date=2026-12-14');
    });
  });
});
