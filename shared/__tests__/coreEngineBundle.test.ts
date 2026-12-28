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
    expect(AutoGifterCore.DEFAULT_AFFILIATE_ID).toBe('autogifter-20');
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
    expect(brand.name).toBe('Starbucks');

    const url = AutoGifterCore.buildGiftUrl('starbucks', 25, 'sub_123', 'Bob');
    expect(url).toContain('amount=25');
    expect(url).toContain('subId=sub_123');
    expect(url).toContain('recipient=Bob');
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
  });

  describe('Classifier (classifyEvent)', () => {
    describe('Acceptance Criteria Cases', () => {
      it("should classify 'Sarah\\'s Birthday 🎂' as birthday with recipient 'Sarah'", () => {
        const result = AutoGifterCore.classifyEvent("Sarah's Birthday 🎂");
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('birthday');
        expect(result.recipientName).toBe('Sarah');
        expect(result.confidenceScore).toBeGreaterThanOrEqual(0.9);
      });

      it("should classify 'Wedding Anniversary 💍' as anniversary with null recipient name", () => {
        const result = AutoGifterCore.classifyEvent('Wedding Anniversary 💍');
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('anniversary');
        expect(result.recipientName).toBeNull();
        expect(result.confidenceScore).toBeGreaterThanOrEqual(0.85);
      });

      it("should reject 'Team Standup' and 'Doctor Appointment' with isCelebration: false", () => {
        for (const title of ['Team Standup', 'Doctor Appointment']) {
          const result = AutoGifterCore.classifyEvent(title);
          expect(result.isCelebration).toBe(false);
          expect(result.celebrationType).toBeNull();
          expect(result.recipientName).toBeNull();
          expect(result.confidenceScore).toBe(0);
        }
      });
    });

    describe('Negative Filtering & Routine Events', () => {
      const routineEvents = [
        'Dentist Appointment',
        'Sprint Planning',
        '1:1 with Alex',
        'Weekly Sync',
        'Project Retrospective',
        'Flight to NYC',
        'Hotel Check-in',
        'Car Oil Change',
        'Vet Visit',
        'Morning Gym Workout',
        'Final Exam',
        'Company All-Hands',
      ];

      routineEvents.forEach((title) => {
        it(`should reject routine event: '${title}'`, () => {
          const result = AutoGifterCore.classifyEvent(title);
          expect(result.isCelebration).toBe(false);
          expect(result.celebrationType).toBeNull();
          expect(result.recipientName).toBeNull();
          expect(result.confidenceScore).toBe(0);
        });
      });

      it('should handle empty or whitespace-only inputs', () => {
        expect(AutoGifterCore.classifyEvent('').isCelebration).toBe(false);
        expect(AutoGifterCore.classifyEvent('   ').isCelebration).toBe(false);
        expect(AutoGifterCore.classifyEvent(undefined, undefined).isCelebration).toBe(false);
      });
    });

    describe('Name Extraction Heuristics', () => {
      it("Heuristic 1 (Possessive): extracts name from 'Dad\\'s 60th Bday'", () => {
        const result = AutoGifterCore.classifyEvent("Dad's 60th Bday");
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('birthday');
        expect(result.recipientName).toBe('Dad');
      });

      it("Heuristic 1 (Possessive Couple): extracts 'Sarah & David' from 'Sarah & David\\'s Wedding Anniversary 💍'", () => {
        const result = AutoGifterCore.classifyEvent("Sarah & David's Wedding Anniversary 💍");
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('anniversary');
        expect(result.recipientName).toBe('Sarah & David');
      });

      it("Heuristic 1 (Couple): extracts 'Mom & Dad' from 'Mom & Dad\\'s 50th Wedding Anniversary'", () => {
        const result = AutoGifterCore.classifyEvent("Mom & Dad's 50th Wedding Anniversary");
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('anniversary');
        expect(result.recipientName).toBe('Mom & Dad');
      });

      it("Heuristic 1 (Hyphenated): extracts name from 'Sarah\\'s B-Day'", () => {
        const result = AutoGifterCore.classifyEvent("Sarah's B-Day");
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('birthday');
        expect(result.recipientName).toBe('Sarah');
      });

      it("Heuristic 2 ('For' / 'Of' / 'With'): extracts name from 'Birthday for Sarah'", () => {
        const result = AutoGifterCore.classifyEvent('Birthday for Sarah');
        expect(result.isCelebration).toBe(true);
        expect(result.recipientName).toBe('Sarah');
      });

      it("Heuristic 2: extracts name from 'Surprise party for Emma 🎂 at 7pm'", () => {
        const result = AutoGifterCore.classifyEvent('Surprise party for Emma 🎂 at 7pm');
        expect(result.isCelebration).toBe(true);
        expect(result.recipientName).toBe('Emma');
      });

      it("Heuristic 3 (Delimiter suffix): extracts name from 'Birthday: Michael'", () => {
        const result = AutoGifterCore.classifyEvent('Birthday: Michael');
        expect(result.isCelebration).toBe(true);
        expect(result.recipientName).toBe('Michael');
      });

      it("Heuristic 3 (Delimiter prefix): extracts name from 'Sarah - Birthday 🎂'", () => {
        const result = AutoGifterCore.classifyEvent('Sarah - Birthday 🎂');
        expect(result.isCelebration).toBe(true);
        expect(result.recipientName).toBe('Sarah');
      });

      it("Heuristic 4 (Direct leading token): extracts name from 'Maya Birthday'", () => {
        const result = AutoGifterCore.classifyEvent('Maya Birthday');
        expect(result.isCelebration).toBe(true);
        expect(result.recipientName).toBe('Maya');
      });
    });

    describe('Stop-Word Guardrails', () => {
      it("should reject stop-words ('Our', 'Happy', 'Annual', 'My', 'Team') as recipient names", () => {
        expect(AutoGifterCore.classifyEvent('Our Anniversary ❤️').recipientName).toBeNull();
        expect(AutoGifterCore.classifyEvent('Happy Birthday!').recipientName).toBeNull();
        expect(AutoGifterCore.classifyEvent('Annual Anniversary Party').recipientName).toBeNull();
        expect(AutoGifterCore.classifyEvent('My Birthday 🎂').recipientName).toBeNull();
        expect(AutoGifterCore.classifyEvent('Team Birthday Celebration 🎉').recipientName).toBeNull();
      });
    });

    describe('Notes / Description Scanning & Milestones', () => {
      it('should detect celebration from notes when title is generic', () => {
        const result = AutoGifterCore.classifyEvent('Dinner reservation', "Sarah's 30th Birthday 🎂");
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('birthday');
        expect(result.recipientName).toBe('Sarah');
      });

      it('should detect graduation, baby shower, and retirement milestones with recipient names', () => {
        const grad = AutoGifterCore.classifyEvent("Emma's Graduation 🎓");
        expect(grad.isCelebration).toBe(true);
        expect(grad.celebrationType).toBe('milestone');
        expect(grad.recipientName).toBe('Emma');

        const baby = AutoGifterCore.classifyEvent('Baby shower for Jessica 👶');
        expect(baby.isCelebration).toBe(true);
        expect(baby.celebrationType).toBe('milestone');
        expect(baby.recipientName).toBe('Jessica');

        const retire = AutoGifterCore.classifyEvent("Tom's Retirement Party 🍾");
        expect(retire.isCelebration).toBe(true);
        expect(retire.celebrationType).toBe('milestone');
        expect(retire.recipientName).toBe('Tom');
      });
    });

    describe('Multilingual, Hebrew & Holiday Recognition', () => {
      it("should classify Hebrew birthdays 'יום הולדת לשי בוש' and 'יומולדת של דנה'", () => {
        const res1 = AutoGifterCore.classifyEvent('יום הולדת לשי בוש');
        expect(res1.isCelebration).toBe(true);
        expect(res1.celebrationType).toBe('birthday');
        expect(res1.recipientName).toBe('שי בוש');
        expect(res1.confidenceScore).toBeGreaterThanOrEqual(0.85);

        const res2 = AutoGifterCore.classifyEvent('יומולדת של דנה');
        expect(res2.isCelebration).toBe(true);
        expect(res2.celebrationType).toBe('birthday');
        expect(res2.recipientName).toBe('דנה');
      });

      it("should classify Spanish birthday 'Cumpleaños de Carlos' as birthday", () => {
        const result = AutoGifterCore.classifyEvent('Cumpleaños de Carlos');
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('birthday');
      });

      it('should classify holidays in English and Spanish', () => {
        expect(AutoGifterCore.classifyEvent("Mother's Day").celebrationType).toBe('mothers_day');
        expect(AutoGifterCore.classifyEvent("Mother's Day").occasionCategory).toBe('mothers_day');
        expect(AutoGifterCore.classifyEvent('Día de la Madre').celebrationType).toBe('mothers_day');

        expect(AutoGifterCore.classifyEvent("Father's Day").celebrationType).toBe('fathers_day');
        expect(AutoGifterCore.classifyEvent('Día del Padre').celebrationType).toBe('fathers_day');

        expect(AutoGifterCore.classifyEvent("Valentine's Day").celebrationType).toBe('valentines');
        expect(AutoGifterCore.classifyEvent("Valentine's Day").occasionCategory).toBe('love');
        expect(AutoGifterCore.classifyEvent('Día de San Valentín').celebrationType).toBe('valentines');

        expect(AutoGifterCore.classifyEvent("New Year's Eve").celebrationType).toBe('new_year');
        expect(AutoGifterCore.classifyEvent("New Year's Day").celebrationType).toBe('new_year');
        expect(AutoGifterCore.classifyEvent('Nochevieja').celebrationType).toBe('new_year');
        expect(AutoGifterCore.classifyEvent('Año Nuevo').celebrationType).toBe('new_year');

        expect(AutoGifterCore.classifyEvent("International Women's Day").celebrationType).toBe('womens_day');
        expect(AutoGifterCore.classifyEvent('Grandparents Day').celebrationType).toBe('grandparents_day');
        expect(AutoGifterCore.classifyEvent("Boss's Day").celebrationType).toBe('boss_day');
        expect(AutoGifterCore.classifyEvent('Hanukkah').celebrationType).toBe('hanukkah');
      });

      it('should stay idempotent when notes contain previous FloristOne enrichment HTML', () => {
        const notes = [
          '<!-- autogifter:start -->',
          '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
          '🌸 FloristOne Flower Delivery for Sarah 🌸',
          'Top 5 hand-delivered flower bouquets:\n',
          '1. <a href="https://www.floristone.com/cart.cfm?dcode=B07">💐 Order Best Day Bouquet ($94.95) at FloristOne</a>',
          '2. <a href="https://www.floristone.com/cart.cfm?dcode=B08">💐 Order Pink Posh Bouquet ($89.95) at FloristOne</a>',
          '<!-- autogifter:end -->',
        ].join('\n');

        const result = AutoGifterCore.classifyEvent("Sarah's Birthday", notes);
        expect(result.isCelebration).toBe(true);
        expect(result.celebrationType).toBe('birthday');
        expect(result.occasionCategory).toBe('birthday');
        expect(result.recipientName).toBe('Sarah');
      });
    });
  });

  describe('Catalog, Affiliate URLs & Description Enrichment', () => {
    it('should include Starbucks, DoorDash, Amazon, and Target with standard amounts and metadata', () => {
      const catalog = AutoGifterCore.getCatalog();
      const brandIds = catalog.map((b: { id: string }) => b.id);

      expect(brandIds).toContain('starbucks');
      expect(brandIds).toContain('doordash');
      expect(brandIds).toContain('amazon');
      expect(brandIds).toContain('target');

      catalog.forEach((brand: {
        supportedAmounts: number[];
        name: string;
        logoEmoji: string;
        primaryColor: string;
        affiliateUrlTemplate: string;
      }) => {
        expect(brand.supportedAmounts).toEqual(AutoGifterCore.STANDARD_AMOUNTS);
        expect(brand.name).toBeTruthy();
        expect(brand.logoEmoji).toBeTruthy();
        expect(brand.primaryColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(brand.affiliateUrlTemplate).toContain('{amount}');
        expect(brand.affiliateUrlTemplate).toContain('{subId}');
      });
    });

    it('should retrieve brands case-insensitively and return undefined for unknown IDs', () => {
      const starbucks = AutoGifterCore.getBrand('Starbucks');
      expect(starbucks).toBeDefined();
      expect(starbucks.name).toBe('Starbucks');
      expect(starbucks.id).toBe('starbucks');

      expect(AutoGifterCore.getBrand('nonexistent-brand')).toBeUndefined();
      expect(AutoGifterCore.getBrand('')).toBeUndefined();
    });

    it('should interpolate buildGiftUrl parameters, defaults, custom affiliateId, and invalid brand', () => {
      const url = AutoGifterCore.buildGiftUrl('starbucks', 25, 'cal_event_123', 'Sarah Connor');
      expect(url).toContain('amount=25');
      expect(url).toContain('subId=cal_event_123');
      expect(url).toContain(`tag=${AutoGifterCore.DEFAULT_AFFILIATE_ID}`);
      expect(url).toContain('recipient=Sarah%20Connor');

      const fallbackUrl = AutoGifterCore.buildGiftUrl('amazon', 50);
      expect(fallbackUrl).toContain('amount=50');
      expect(fallbackUrl).toContain('subId=direct');
      expect(fallbackUrl).toContain(`tag=${AutoGifterCore.DEFAULT_AFFILIATE_ID}`);
      expect(fallbackUrl).not.toContain('recipient=');

      const customAff = AutoGifterCore.buildGiftUrl('doordash', 15, 'promo_99', 'Alex', 'custom-aff-id');
      expect(customAff).toContain('tag=custom-aff-id');
      expect(customAff).toContain('subId=promo_99');
      expect(customAff).toContain('amount=15');
      expect(customAff).toContain('recipient=Alex');

      expect(AutoGifterCore.buildGiftUrl('fakebrand', 25)).toBe('');
    });

    it('should strip tagged and legacy Auto-Gifter blocks while preserving user notes', () => {
      const complexDesc = [
        'Note before Auto-Gifter block',
        '<!-- autogifter:start -->',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '🌸 FloristOne Flower Delivery for Maya 🌸',
        '1. <a href="https://floristone.com/cart.cfm">Flower</a>',
        '<!-- autogifter:end -->',
        'Note after Auto-Gifter block (e.g. user added later)',
      ].join('\n');

      const cleaned = AutoGifterCore.cleanExistingNotes(complexDesc);
      expect(cleaned).toContain('Note before Auto-Gifter block');
      expect(cleaned).toContain('Note after Auto-Gifter block (e.g. user added later)');
      expect(cleaned).not.toContain('FloristOne Flower Delivery');
      expect(cleaned).not.toContain('autogifter:start');

      const legacyDesc = [
        'User original reminder: Buy cake',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        '🌸 FloristOne Flower Delivery for Mom 🌸',
        'Top 5 hand-delivered flower bouquets:',
      ].join('\n');

      expect(AutoGifterCore.cleanExistingNotes(legacyDesc)).toBe('User original reminder: Buy cake');
    });

    it('should accurately inspect pure user, pure Auto-Gifter, and hybrid descriptions', () => {
      const pureUser = AutoGifterCore.inspectEventDescription('Meeting with Maya to discuss anniversary gift.');
      expect(pureUser.isPureUser).toBe(true);
      expect(pureUser.isPureAutoGifter).toBe(false);
      expect(pureUser.isHybrid).toBe(false);
      expect(pureUser.userNotes).toBe('Meeting with Maya to discuss anniversary gift.');

      const pureAutoGifter = AutoGifterCore.inspectEventDescription(
        '<!-- autogifter:start -->\n🌸 FloristOne Flower Delivery for Maya 🌸\n<!-- autogifter:end -->'
      );
      expect(pureAutoGifter.isPureAutoGifter).toBe(true);
      expect(pureAutoGifter.isPureUser).toBe(false);
      expect(pureAutoGifter.isHybrid).toBe(false);
      expect(pureAutoGifter.userNotes).toBe('');

      const hybrid = AutoGifterCore.inspectEventDescription(
        'User note: Allergic to lilies.\n\n<!-- autogifter:start -->\n🌸 FloristOne Flower Delivery for Maya 🌸\n<!-- autogifter:end -->'
      );
      expect(hybrid.isHybrid).toBe(true);
      expect(hybrid.hasUserNotes).toBe(true);
      expect(hybrid.hasAutoGifterSection).toBe(true);
      expect(hybrid.userNotes).toBe('User note: Allergic to lilies.');
    });

    it('should emit HTTPS FloristOne cart/browse links and deterministic affiliate sub-IDs', () => {
      const enriched = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Maya',
        celebrationType: 'anniversary',
        affiliateId: '99887766',
      });
      expect(enriched).not.toContain('http://www.floristone.com');
      expect(enriched).toContain('https://www.floristone.com/cart.cfm?');
      expect(enriched).toContain('affiliateid=99887766');
      expect(enriched).toContain('sub_id=cal_desc__anniversary__slot1');
      expect(enriched).toContain('sub_id=cal_desc__anniversary__slot5');
      expect(enriched).toContain(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=99887766&sub_id=cal_desc__anniversary__browse'
      );

      expect(AutoGifterCore.buildAffiliateSubId('ext_modal', 'birthday', 1)).toBe('ext_modal__birthday__slot1');
      expect(AutoGifterCore.buildAffiliateSubId('gas_addon', 'anniversary', 'browse')).toBe('gas_addon__anniversary__browse');

      const sanitized = AutoGifterCore.buildAffiliateSubId('ext modal!', "Mother's Day 🌸", 'slot 2');
      expect(sanitized).toMatch(/^[a-zA-Z0-9_-]+$/);
      expect(sanitized.length).toBeLessThanOrEqual(64);

      const cartUrl = AutoGifterCore.getFloristOneCartUrl('B08', {
        surface: 'ext_modal',
        occasion: 'birthday',
        slot: 3,
      });
      expect(cartUrl.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(cartUrl).toContain('dcode=B08');
      expect(cartUrl).toContain(`affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`);
      expect(cartUrl).toContain('sub_id=ext_modal__birthday__slot3');

      const byOptions = AutoGifterCore.getFloristOneBrowseUrl({
        surface: 'ext_popup',
        occasion: 'birthday',
        slot: 'browse',
      });
      expect(byOptions).toBe(
        `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}&sub_id=ext_popup__birthday__browse`
      );

      const bare = AutoGifterCore.getFloristOneBrowseUrl();
      expect(bare).toBe(
        `https://www.floristone.com/index.cfm?source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`
      );
    });
  });

  describe('Greetings, Emojis, WhatsApp & Email Share Links', () => {
    it('should generate greetings with recipient name, fallback, tones, and celebration types', () => {
      const warmBday = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
      });
      expect(warmBday).toContain('Sarah');
      expect(warmBday).toContain('Happy Birthday');
      expect(warmBday).toContain('🎂');

      const fallbackName = AutoGifterCore.generateGreeting({
        recipientName: null,
        celebrationType: 'birthday',
      });
      expect(fallbackName).toContain('Friend');
      expect(fallbackName).not.toContain('null');
      expect(fallbackName).not.toContain('undefined');

      const formalBday = AutoGifterCore.generateGreeting({
        recipientName: 'Jordan',
        celebrationType: 'birthday',
        tone: 'formal',
      });
      expect(formalBday).toContain('Jordan');
      expect(formalBday).toContain('continued success');

      const anniv = AutoGifterCore.generateGreeting({
        celebrationType: 'anniversary',
        tone: 'fun',
      });
      expect(anniv).toContain('Happy Anniversary');

      const milestone = AutoGifterCore.generateGreeting({
        recipientName: 'Elena',
        celebrationType: 'milestone',
        tone: 'fun',
      });
      expect(milestone).toContain('Elena');
      expect(milestone).toContain('congratulations');
    });

    it('should return celebration emojis via getCelebrationEmoji', () => {
      expect(AutoGifterCore.getCelebrationEmoji('birthday')).toBe('🎂');
      expect(AutoGifterCore.getCelebrationEmoji('anniversary')).toBe('💍');
      expect(AutoGifterCore.getCelebrationEmoji('mothers_day')).toBe('💐');
      expect(AutoGifterCore.getCelebrationEmoji('hanukkah')).toBe('🕎');
      expect(AutoGifterCore.getCelebrationEmoji('unknown')).toBe('🎂');
    });

    it('should sanitize phone numbers and format WhatsApp and email share URLs', () => {
      expect(AutoGifterCore.sanitizePhoneNumber('+1 (555) 234-5678')).toBe('15552345678');
      expect(AutoGifterCore.sanitizePhoneNumber('+44 20 7946 0958')).toBe('442079460958');
      expect(AutoGifterCore.sanitizePhoneNumber('')).toBe('');
      expect(AutoGifterCore.sanitizePhoneNumber(undefined)).toBe('');

      const msgWithCard = AutoGifterCore.buildWhatsAppTextMessage({
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.starbucks.com/gift?amount=25',
        brandName: 'Starbucks',
        amount: 25,
      });
      expect(msgWithCard).toContain('Happy Birthday, Sarah! 🎂');
      expect(msgWithCard).toContain('🎁 Starbucks Gift Card ($25): https://www.starbucks.com/gift?amount=25');

      const msgGreetingOnly = AutoGifterCore.buildWhatsAppTextMessage({
        greeting: 'Happy Birthday, Sarah! 🎂',
      });
      expect(msgGreetingOnly).toBe('Happy Birthday, Sarah! 🎂');
      expect(msgGreetingOnly).not.toContain('🎁');

      const msgFlowersOnly = AutoGifterCore.buildWhatsAppTextMessage({
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.floristone.com/cart.cfm?dcode=B07',
      });
      expect(msgFlowersOnly).toContain('🌸 Gift & Flowers Link: https://www.floristone.com/cart.cfm?dcode=B07');

      const shareUrlNoPhone = AutoGifterCore.buildWhatsAppShareUrl({
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.starbucks.com/gift?amount=25',
        brandName: 'Starbucks',
        amount: 25,
      });
      expect(shareUrlNoPhone.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
      expect(shareUrlNoPhone).not.toContain('phone=');
      expect(shareUrlNoPhone).toContain('%F0%9F%8E%82');
      expect(shareUrlNoPhone).toContain('%F0%9F%8E%81');
      expect(shareUrlNoPhone).toContain('%0A');

      const shareUrlWithPhone = AutoGifterCore.buildWhatsAppShareUrl({
        greeting: 'Happy Anniversary! 💍',
        giftLink: 'https://www.amazon.com/gift-cards?amount=50',
        phone: '+1 (555) 987-6543',
      });
      expect(shareUrlWithPhone).toContain('phone=15559876543&text=');

      const emailUrl = AutoGifterCore.buildEmailShareUrl({
        subject: 'Happy Birthday Sarah!',
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.floristone.com/cart.cfm?dcode=B07',
      });
      expect(emailUrl.startsWith('mailto:?subject=Happy%20Birthday%20Sarah!&body=')).toBe(true);
      expect(emailUrl).toContain(encodeURIComponent('https://www.floristone.com/cart.cfm?dcode=B07'));
    });
  });
});
