// Test that the standalone universal bundle (shared/CoreEngine.js)
// works seamlessly in Node / CommonJS environments without external dependencies.
const AutoGifterCore = require('../CoreEngine.js');

describe('Universal Core Engine Bundle (shared/CoreEngine.js)', () => {
  it('should export all essential functions and constants', () => {
    expect(typeof AutoGifterCore.getCatalog).toBe('function');
    expect(typeof AutoGifterCore.getBrand).toBe('function');
    expect(typeof AutoGifterCore.buildGiftUrl).toBe('function');
    expect(typeof AutoGifterCore.classifyEvent).toBe('function');
    expect(typeof AutoGifterCore.generateGreeting).toBe('function');
    expect(typeof AutoGifterCore.buildWhatsAppShareUrl).toBe('function');
    expect(typeof AutoGifterCore.buildEmailShareUrl).toBe('function');
    expect(typeof AutoGifterCore.buildGmailComposeUrl).toBe('function');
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

  it('should provide catalog and build gift URLs in CoreEngine.js when real credentials are configured', () => {
    AutoGifterCore.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    try {
      const catalog = AutoGifterCore.getCatalog();
      expect(catalog.length).toBeGreaterThanOrEqual(2);

      const brand = AutoGifterCore.getBrand('giftcards_com');
      expect(brand).toBeDefined();
      expect(brand.name).toBe('Giftcards.com eGift');

      const url = AutoGifterCore.buildGiftUrl(
        'giftcards_com',
        25,
        'sub_123',
        'Bob',
        undefined,
        'chrome_modal'
      );
      expect(url.startsWith('https://')).toBe(true);
      expect(url).toContain('amount=25');
      expect(url).toContain('partnerId=prod_gc_123');
      expect(url).toContain('subId=sub_123');
      expect(url).toContain('utm_campaign=chrome_modal');
      expect(url).not.toContain('autogifter-20');
    } finally {
      AutoGifterCore.resetPartnerCredentials();
    }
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

    const attributedCartUrl = AutoGifterCore.buildGiftUrl(
      'B07',
      undefined,
      'ext_modal__birthday__slot1',
      undefined,
      '424242'
    );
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

    const rawCatalogJson = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../catalog.json'), 'utf-8')
    );
    expect(JSON.stringify(rawCatalogJson)).not.toMatch(/http:\/\//i);
    let totalItems = 0;
    for (const occasion of Object.keys(rawCatalogJson)) {
      for (const item of rawCatalogJson[occasion]) {
        totalItems += 1;
        expect(item.cartUrl.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
        expect(item.detailUrl.startsWith('https://www.floristone.com/detail.cfm?')).toBe(true);
        expect(item.cartUrl).toContain(`dcode=${item.id}`);
        expect(item.cartUrl).toContain('source_id=aff');
        expect(item.cartUrl).toContain(`affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`);
        expect(item.detailUrl).toContain(`dcode=${item.id}`);
        expect(item.detailUrl).toContain('source_id=aff');
        expect(item.detailUrl).toContain(`affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`);
      }
    }
    expect(totalItems).toBeGreaterThanOrEqual(55);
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

      it('should reject routine work and medical titles even when they contain milestone or thank-you words', () => {
        const falsePositives: Array<[string, string?]> = [
          ['Sprint Milestone Review'],
          ['Q3 Promotion Review Meeting'],
          ['Q4 Milestone Review Meeting'],
          ['Promotion Sync'],
          ['Sprint Planning Milestone'],
          ['Team Celebration Standup'],
          ['Milestone Check-in'],
          ['Promotion 1:1'],
          ['Quarterly Celebration All-Hands'],
          ['Team Standup', 'Thank you for the demo'],
          ['Team Sync', 'Celebrating Q4 milestone'],
          ['Doctor Appointment', 'Get well soon'],
          ['Quarterly Planning Celebration'],
        ];

        falsePositives.forEach(([title, notes]) => {
          const result = AutoGifterCore.classifyEvent(title, notes);
          expect(result.isCelebration).toBe(false);
          expect(result.celebrationType).toBeNull();
          expect(result.recipientName).toBeNull();
          expect(result.confidenceScore).toBe(0);
        });
      });

      it('should preserve true personal celebrations with a work word when strong birthday/anniversary signal and named recipient exist', () => {
        const cases: Array<[string, string, string]> = [
          ["Sarah's Birthday Lunch Meeting", 'birthday', 'Sarah'],
          ['Birthday Lunch Meeting for Sarah', 'birthday', 'Sarah'],
          ["David's Anniversary Dinner Sync", 'anniversary', 'David'],
        ];

        cases.forEach(([title, expectedType, expectedRecipient]) => {
          const result = AutoGifterCore.classifyEvent(title);
          expect(result.isCelebration).toBe(true);
          expect(result.celebrationType).toBe(expectedType);
          expect(result.recipientName).toBe(expectedRecipient);
        });
      });

      it('should allow explicit birthday or anniversary titles even when notes contain routine words', () => {
        const bday = AutoGifterCore.classifyEvent(
          "Sarah's Birthday",
          'Call restaurant or Hotel dinner'
        );
        expect(bday.isCelebration).toBe(true);
        expect(bday.celebrationType).toBe('birthday');
        expect(bday.occasionCategory).toBe('birthday');
        expect(bday.recipientName).toBe('Sarah');

        const anniv = AutoGifterCore.classifyEvent(
          "David's Anniversary",
          'Hotel check-in and flight details'
        );
        expect(anniv.isCelebration).toBe(true);
        expect(anniv.celebrationType).toBe('anniversary');
        expect(anniv.occasionCategory).toBe('anniversary');
        expect(anniv.recipientName).toBe('David');
      });

      describe('50-Case Multilingual Celebration & Adversarial Work Precision Benchmark', () => {
        const multilingualCelebrations: Array<{
          title: string;
          notes?: string;
          expectedType: string;
          expectedOccasion?: string;
        }> = [
          { title: "Sarah's Birthday 🎂", expectedType: 'birthday', expectedOccasion: 'birthday' },
          { title: "Mom's Birthday Call", expectedType: 'birthday', expectedOccasion: 'birthday' },
          {
            title: "Dad's 60th B-Day Check-in",
            expectedType: 'birthday',
            expectedOccasion: 'birthday',
          },
          { title: 'יום הולדת לשי בוש', expectedType: 'birthday', expectedOccasion: 'birthday' },
          { title: 'יומולדת של דנה', expectedType: 'birthday', expectedOccasion: 'birthday' },
          {
            title: 'Cumpleaños de Carlos',
            expectedType: 'birthday',
            expectedOccasion: 'birthday',
          },
          { title: 'Anniversaire de Luc', expectedType: 'birthday', expectedOccasion: 'birthday' },
          { title: 'Geburtstag von Anna', expectedType: 'birthday', expectedOccasion: 'birthday' },
          { title: 'Compleanno di Marco', expectedType: 'birthday', expectedOccasion: 'birthday' },
          {
            title: "Sarah & David's Wedding Anniversary 💍",
            expectedType: 'anniversary',
            expectedOccasion: 'anniversary',
          },
          {
            title: 'Wedding Anniversary Call',
            expectedType: 'anniversary',
            expectedOccasion: 'anniversary',
          },
          {
            title: 'יום נישואין לדנה ויוסי',
            expectedType: 'anniversary',
            expectedOccasion: 'anniversary',
          },
          {
            title: 'Jubiläum 10 Jahre',
            expectedType: 'anniversary',
            expectedOccasion: 'anniversary',
          },
          {
            title: 'Día de la Madre',
            expectedType: 'mothers_day',
            expectedOccasion: 'mothers_day',
          },
          { title: 'Día del Padre', expectedType: 'fathers_day', expectedOccasion: 'everyday' },
          { title: 'Día de San Valentín', expectedType: 'valentines', expectedOccasion: 'love' },
          {
            title: 'Christmas Eve Dinner 🎄',
            expectedType: 'christmas',
            expectedOccasion: 'christmas',
          },
          { title: 'חג ההודיה', expectedType: 'thanksgiving', expectedOccasion: 'thanksgiving' },
          {
            title: 'Hanukkah First Night 🕎',
            expectedType: 'hanukkah',
            expectedOccasion: 'hanukkah',
          },
          {
            title: 'Memorial Day BBQ',
            expectedType: 'memorial_day',
            expectedOccasion: 'patriotic',
          },
          {
            title: '4th of July Fireworks',
            expectedType: 'independence_day',
            expectedOccasion: 'patriotic',
          },
          {
            title: 'Memorial Service for David',
            expectedType: 'sympathy',
            expectedOccasion: 'sympathy',
          },
          {
            title: "Uncle Sam's Memorial Service",
            expectedType: 'sympathy',
            expectedOccasion: 'sympathy',
          },
          {
            title: "Emma's Graduation 🎓",
            expectedType: 'milestone',
            expectedOccasion: 'everyday',
          },
          {
            title: 'Baby Shower for Jessica 👶',
            expectedType: 'milestone',
            expectedOccasion: 'new_baby',
          },
        ];

        const adversarialWorkEvents: Array<{ title: string; notes?: string }> = [
          { title: 'Weekly Standup ✨' },
          { title: 'Executive Interview 💼' },
          { title: 'Flight to Berlin ❄️' },
          { title: 'Sprint Demo 🎉' },
          { title: 'Client Call 🥂' },
          { title: '1:1 with Manager ❤️' },
          { title: 'Quarterly Swag Drop 🎁' },
          { title: 'Design Polish ✨' },
          { title: 'Executive Briefing 💼' },
          { title: 'Winter Offsite ❄️' },
          { title: 'Team Lunch ❤️' },
          { title: 'Product Launch 🎉' },
          { title: 'Board Toast 🥂' },
          { title: 'Customer Gift Box 🎁' },
          { title: 'Sprint Milestone Review' },
          { title: 'Q3 Promotion Review Meeting' },
          { title: 'Quarterly Planning Celebration' },
          { title: 'Work Anniversary Sync' },
          { title: 'Company Anniversary Review' },
          { title: 'Birthday Planning Meeting' },
          { title: 'On-Call Support 💼' },
          { title: 'On-Call Celebration' },
          { title: '1:1 with Alex 🎉' },
          { title: 'Team Standup', notes: 'Thank you for the demo 🎉' },
          { title: 'Doctor Appointment', notes: 'Get well soon ❤️' },
        ];

        it('achieves 100% recall on 25 multilingual celebrations and 0% false positives on 25 adversarial work events (100% precision & F1)', () => {
          expect(multilingualCelebrations).toHaveLength(25);
          expect(adversarialWorkEvents).toHaveLength(25);

          let tp = 0;
          let fn = 0;
          for (const testCase of multilingualCelebrations) {
            const result = AutoGifterCore.classifyEvent(testCase.title, testCase.notes);
            if (result.isCelebration) {
              tp += 1;
            } else {
              fn += 1;
            }
            expect(result.isCelebration).toBe(true);
            expect(result.celebrationType).toBe(testCase.expectedType);
            if (testCase.expectedOccasion) {
              expect(result.occasionCategory).toBe(testCase.expectedOccasion);
            }
          }

          let fp = 0;
          let tn = 0;
          for (const testCase of adversarialWorkEvents) {
            const result = AutoGifterCore.classifyEvent(testCase.title, testCase.notes);
            if (result.isCelebration) {
              fp += 1;
            } else {
              tn += 1;
            }
            expect(result.isCelebration).toBe(false);
            expect(result.celebrationType).toBeNull();
            expect(result.recipientName).toBeNull();
            expect(result.confidenceScore).toBe(0);
          }

          const precision = tp / (tp + fp);
          const recall = tp / (tp + fn);
          const f1 = (2 * precision * recall) / (precision + recall);

          expect(tp).toBe(25);
          expect(fn).toBe(0);
          expect(fp).toBe(0);
          expect(tn).toBe(25);
          expect(precision).toBe(1);
          expect(recall).toBe(1);
          expect(f1).toBe(1);
        });
      });

      describe('Adversarial Engineering, Product & Corporate Work Events (N01-N25) & Standalone Balloon Guard', () => {
        const engineeringWorkEvents: Array<{ id: string; title: string; notes?: string }> = [
          { id: 'N01', title: 'Q4 Feature Kickoff Milestone' },
          { id: 'N02', title: 'Weekly Bug Triage Standup' },
          { id: 'N03', title: 'Sprint Retro & Demo 🎉' },
          { id: 'N04', title: 'Architecture Review Call' },
          { id: 'N05', title: '1:1 Career Check-in' },
          { id: 'N06', title: 'SEO Promotion & Landing Page Brainstorm' },
          { id: 'N07', title: 'Customer Onboarding Sync' },
          { id: 'N08', title: 'Quarterly Planning Review' },
          { id: 'N09', title: 'Backend Interview Loop' },
          { id: 'N10', title: 'QA Bug Triage Celebration' },
          { id: 'N11', title: 'Design Review Meeting' },
          { id: 'N12', title: 'Legacy API Retirement Milestone' },
          { id: 'N13', title: 'Product Roadmap Planning' },
          { id: 'N14', title: 'Feature Launch Milestone Prep' },
          { id: 'N15', title: '🎈 Release 1.0.25 Go/No-Go' },
          { id: 'N16', title: 'Company 5th Anniversary Town Hall' },
          { id: 'N17', title: 'Weekly Engineering All-Hands' },
          { id: 'N18', title: 'Vendor Contract Touchpoint' },
          { id: 'N19', title: 'Macro Templates Promotion Rollout' },
          { id: 'N20', title: 'Security Incident Postmortem Sync' },
          { id: 'N21', title: 'Cloud Cost Review Call' },
          { id: 'N22', title: 'Holiday Code Freeze Milestone' },
          { id: 'N23', title: 'Mobile Release Demo' },
          { id: 'N24', title: 'Dark Mode Accessibility Audit Celebration' },
          { id: 'N25', title: 'Release Go/No-Go Readiness', notes: 'Thank you team 🎉' },
        ];

        it('rejects all 25 adversarial engineering, product, and corporate work events (N01-N25) with 0 false positives', () => {
          expect(engineeringWorkEvents).toHaveLength(25);

          for (const testCase of engineeringWorkEvents) {
            const result = AutoGifterCore.classifyEvent(testCase.title, testCase.notes);
            expect({
              id: testCase.id,
              isCelebration: result.isCelebration,
              celebrationType: result.celebrationType,
              recipientName: result.recipientName,
              confidenceScore: result.confidenceScore,
            }).toEqual({
              id: testCase.id,
              isCelebration: false,
              celebrationType: null,
              recipientName: null,
              confidenceScore: 0,
            });
          }
        });

        it('rejects standalone balloon emojis without celebration context and accepts contextual balloons', () => {
          const standaloneBalloons = [
            '🎈 Release 1.0.25 Go/No-Go',
            '🎈 Q4 Launch Prep',
            '🎈 Design Handoff',
            '🎈 Hot Air Ride',
            'Company Celebration 🎈',
            'Release Party 🎈',
          ];

          for (const title of standaloneBalloons) {
            const result = AutoGifterCore.classifyEvent(title);
            expect(result.isCelebration).toBe(false);
            expect(result.celebrationType).toBeNull();
          }

          const contextualBalloons = [
            'Surprise evening 🎈',
            "~*~ Maya's Bday ~*~ 🎈",
            'Happy 30th 🎈',
            'Dinner 🎂 🎈',
            'Cake 🍰 🎈',
          ];

          for (const title of contextualBalloons) {
            const result = AutoGifterCore.classifyEvent(title);
            expect(result.isCelebration).toBe(true);
            expect(result.celebrationType).toBe('birthday');
          }
        });

        it('preserves possessive personal celebrations even when a work word appears in the title', () => {
          const featureDinner = AutoGifterCore.classifyEvent("Sarah's Birthday feature dinner");
          expect(featureDinner.isCelebration).toBe(true);
          expect(featureDinner.celebrationType).toBe('birthday');
          expect(featureDinner.recipientName).toBe('Sarah');

          const personalCases: Array<[string, string]> = [
            ["Sarah Johnson's 30th Birthday", 'Sarah Johnson'],
            ["Dad's 60th Bday", 'Dad'],
            ["Mom's Birthday", 'Mom'],
          ];

          for (const [title, expectedRecipient] of personalCases) {
            const result = AutoGifterCore.classifyEvent(title);
            expect(result.isCelebration).toBe(true);
            expect(result.celebrationType).toBe('birthday');
            expect(result.recipientName).toBe(expectedRecipient);
          }
        });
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
        expect(
          AutoGifterCore.classifyEvent('Team Birthday Celebration 🎉').recipientName
        ).toBeNull();
      });
    });

    describe('Notes / Description Scanning & Milestones', () => {
      it('should detect celebration from notes when title is generic', () => {
        const result = AutoGifterCore.classifyEvent(
          'Dinner reservation',
          "Sarah's 30th Birthday 🎂"
        );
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

      it('should classify sympathy, get_well, and thank_you as dedicated types with matching categories and names', () => {
        const symp = AutoGifterCore.classifyEvent('Sympathy visit for Sarah');
        expect(symp.isCelebration).toBe(true);
        expect(symp.celebrationType).toBe('sympathy');
        expect(symp.occasionCategory).toBe('sympathy');
        expect(symp.recipientName).toBe('Sarah');

        const getWell = AutoGifterCore.classifyEvent('Get well soon John');
        expect(getWell.isCelebration).toBe(true);
        expect(getWell.celebrationType).toBe('get_well');
        expect(getWell.occasionCategory).toBe('get_well');
        expect(getWell.recipientName).toBe('John');

        const thankYou = AutoGifterCore.classifyEvent('Thank you dinner for Alex');
        expect(thankYou.isCelebration).toBe(true);
        expect(thankYou.celebrationType).toBe('thank_you');
        expect(thankYou.occasionCategory).toBe('thank_you');
        expect(thankYou.recipientName).toBe('Alex');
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
        expect(AutoGifterCore.classifyEvent('Día de San Valentín').celebrationType).toBe(
          'valentines'
        );

        expect(AutoGifterCore.classifyEvent("New Year's Eve").celebrationType).toBe('new_year');
        expect(AutoGifterCore.classifyEvent("New Year's Day").celebrationType).toBe('new_year');
        expect(AutoGifterCore.classifyEvent('Nochevieja').celebrationType).toBe('new_year');
        expect(AutoGifterCore.classifyEvent('Año Nuevo').celebrationType).toBe('new_year');

        expect(AutoGifterCore.classifyEvent("International Women's Day").celebrationType).toBe(
          'womens_day'
        );
        expect(AutoGifterCore.classifyEvent('Grandparents Day').celebrationType).toBe(
          'grandparents_day'
        );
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

    describe('Lazy Name Extraction Memoization, Milestone Negative Checks & Regex Guards', () => {
      it('preserves negative-keyword override semantics for named personal vs corporate/unnamed titles', () => {
        const namedPersonalCases: Array<[string, string, string]> = [
          ['Birthday Lunch Meeting for Sarah', 'birthday', 'Sarah'],
          ['Anniversary Dinner Sync with David', 'anniversary', 'David'],
          ['Birthday Call for Rachel', 'birthday', 'Rachel'],
        ];

        for (const [title, expectedType, expectedName] of namedPersonalCases) {
          const res = AutoGifterCore.classifyEvent(title);
          expect(res.isCelebration).toBe(true);
          expect(res.celebrationType).toBe(expectedType);
          expect(res.recipientName).toBe(expectedName);
          expect(res.confidenceScore).toBeGreaterThanOrEqual(0.95);
        }

        const blockedNegativeTitles = [
          'Birthday Planning Meeting',
          'Company Birthday Lunch for Sarah',
          'Q4 Anniversary Review for Alex',
        ];

        for (const title of blockedNegativeTitles) {
          const res = AutoGifterCore.classifyEvent(title);
          expect(res.isCelebration).toBe(false);
          expect(res.celebrationType).toBeNull();
          expect(res.recipientName).toBeNull();
          expect(res.confidenceScore).toBe(0);
        }
      });

      it('enforces milestone negative checks on combined title and notes', () => {
        const blockedMilestone = AutoGifterCore.classifyEvent(
          'Dinner reservation',
          'Graduation party sync at 7pm'
        );
        expect(blockedMilestone.isCelebration).toBe(false);
        expect(blockedMilestone.celebrationType).toBeNull();
        expect(blockedMilestone.recipientName).toBeNull();
        expect(blockedMilestone.confidenceScore).toBe(0);

        const allowedMilestone = AutoGifterCore.classifyEvent(
          'Dinner reservation',
          'Graduation party for Emma'
        );
        expect(allowedMilestone.isCelebration).toBe(true);
        expect(allowedMilestone.celebrationType).toBe('milestone');
        expect(allowedMilestone.recipientName).toBe('Emma');
      });

      it('extracts names from delimiter and holiday-preposition titles', () => {
        const cases: Array<[string, string]> = [
          ['Birthday: Michael', 'Michael'],
          ['Birthday – Jordan', 'Jordan'],
          ['Birthday — Taylor', 'Taylor'],
          ['Sarah - Birthday 🎂', 'Sarah'],
          ['Name: Alex Rivera', 'Alex Rivera'],
          ['Recipient - Samira Patel', 'Samira Patel'],
          ["Mother's Day Brunch for Mom", 'Mom'],
        ];

        for (const [input, expectedName] of cases) {
          expect(AutoGifterCore.extractRecipientName(input)).toBe(expectedName);
        }
      });

      it('falls back cleanly to multi-line notes when title has no extractable name and ignores non-name lines', () => {
        const multiLineNotes = [
          '',
          '***',
          'Venue: https://maps.example.com/place/123',
          'Time: 7:00 PM - 10:00 PM',
          'Bring balloons, plates, and dessert for 12 guests.',
          'Name: Elena Rostova',
        ].join('\n');

        const withName = AutoGifterCore.classifyEvent('Birthday Party', multiLineNotes);
        expect(withName.isCelebration).toBe(true);
        expect(withName.celebrationType).toBe('birthday');
        expect(withName.recipientName).toBe('Elena Rostova');

        const standaloneNotes = [
          'https://example.com/rsvp/42',
          'Room 204, 7:30pm',
          'David Kim',
        ].join('\n');

        const withStandalone = AutoGifterCore.classifyEvent('Wedding Anniversary', standaloneNotes);
        expect(withStandalone.isCelebration).toBe(true);
        expect(withStandalone.celebrationType).toBe('anniversary');
        expect(withStandalone.recipientName).toBe('David Kim');

        const logisticsOnlyNotes = [
          'https://example.com/menu',
          'Confirm parking 15 minutes early.',
          'Table reserved at 8:00 PM.',
        ].join('\n');

        const withoutName = AutoGifterCore.classifyEvent('Birthday Party', logisticsOnlyNotes);
        expect(withoutName.isCelebration).toBe(true);
        expect(withoutName.celebrationType).toBe('birthday');
        expect(withoutName.recipientName).toBeNull();
      });
    });
  });

  describe('Catalog, Multi-Partner Registry, Affiliate URLs & Description Enrichment', () => {
    afterEach(() => {
      AutoGifterCore.resetPartnerCredentials();
    });

    it('should return zero placeholder affiliate IDs and default to FloristOne when no real gift card credentials are injected', () => {
      const placeholderIds = [
        'yearly_gc_partner',
        'yearlygifts-20',
        'yearly_impact_sbux',
        'yearly_cj_dd',
        'autogifter-20',
      ];

      const activeDefault = AutoGifterCore.getActivePartners();
      expect(activeDefault.length).toBe(1);
      expect(activeDefault[0].id).toBe('floristone');

      const digitalDefault = AutoGifterCore.getActivePartners({ category: 'digital_gift_card' });
      expect(digitalDefault).toEqual([]);

      // Verify zero placeholder IDs in PARTNER_REGISTRY defaults or buildPartnerUrl() output
      AutoGifterCore.PARTNER_REGISTRY.forEach(
        (partner: { id: string; defaultAffiliateId: string }) => {
          placeholderIds.forEach((ph) => {
            expect(partner.defaultAffiliateId).not.toBe(ph);
          });
          const url = AutoGifterCore.buildPartnerUrl(partner.id, {
            amount: 25,
            surface: 'chrome_modal',
            occasion: 'birthday',
          });
          placeholderIds.forEach((ph) => {
            expect(url).not.toContain(ph);
          });
          if (partner.id !== 'floristone') {
            expect(url).toBe('');
          }
        }
      );

      // Even if placeholder credentials are injected at runtime, partners remain disabled
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'yearly_gc_partner',
        AMAZON_ASSOCIATES_TAG: 'yearlygifts-20',
        IMPACT_PARTNER_ID: 'yearly_impact_sbux',
        CJ_PUBLISHER_ID: 'yearly_cj_dd',
      });
      expect(AutoGifterCore.getActivePartners({ category: 'digital_gift_card' })).toEqual([]);
      expect(AutoGifterCore.buildPartnerUrl('giftcards_com', { amount: 25 })).toBe('');
      expect(AutoGifterCore.buildPartnerUrl('amazon_egift', { amount: 25 })).toBe('');

      // starbucks_egift (impact) and doordash_egift (cj_affiliate) never route into giftcards.com
      AutoGifterCore.resetPartnerCredentials();
      AutoGifterCore.configurePartnerCredentials({
        IMPACT_PARTNER_ID: 'real_impact_id_999',
        CJ_PUBLISHER_ID: 'real_cj_id_888',
      });
      const sbuxPartner = AutoGifterCore.getPartnerById('starbucks_egift');
      const ddPartner = AutoGifterCore.getPartnerById('doordash_egift');
      expect(sbuxPartner.affiliateUrlTemplate).not.toContain('giftcards.com');
      expect(ddPartner.affiliateUrlTemplate).not.toContain('giftcards.com');
      expect(
        AutoGifterCore.buildPartnerUrl('starbucks_egift', {
          amount: 25,
          affiliateId: 'real_impact_id_999',
        })
      ).toBe('');
      expect(
        AutoGifterCore.buildPartnerUrl('doordash_egift', {
          amount: 25,
          affiliateId: 'real_cj_id_888',
        })
      ).toBe('');
    });

    it('should activate verified digital gift card partners alongside FloristOne when real credentials are configured and sort FloristOne first in North America', () => {
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });

      const digitalPartners = AutoGifterCore.getActivePartners({ category: 'digital_gift_card' });
      const floralPartners = AutoGifterCore.getActivePartners({ category: 'flowers' });

      expect(digitalPartners.length).toBe(2);
      expect(floralPartners.length).toBe(1);
      expect(floralPartners[0].id).toBe('floristone');

      // North America sorts FloristOne flowers first ahead of digital gift cards
      const naActive = AutoGifterCore.getActivePartners({ region: 'US' });
      expect(naActive[0].id).toBe('floristone');

      digitalPartners.forEach(
        (partner: {
          minPrice: number;
          supportedAmounts: number[];
          supportedRegions: string[];
          regionLabel: string;
          affiliateUrlTemplate: string;
        }) => {
          expect(partner.minPrice).toBeLessThan(60);
          expect(partner.supportedAmounts).toEqual(AutoGifterCore.STANDARD_AMOUNTS);
          expect(partner.supportedRegions.length).toBeGreaterThan(0);
          expect(partner.regionLabel).toBeTruthy();
          expect(partner.affiliateUrlTemplate.startsWith('https://')).toBe(true);
          expect(partner.affiliateUrlTemplate).not.toContain('autogifter-20');
        }
      );

      expect(Array.isArray(AutoGifterCore.PARTNER_REGISTRY)).toBe(true);
      expect(AutoGifterCore.PARTNER_REGISTRY.length).toBeGreaterThanOrEqual(5);
    });

    it('should contain zero active autogifter-20 placeholders and exclude disabled/unverified partners', () => {
      const active = AutoGifterCore.getActivePartners();
      active.forEach((partner: { defaultAffiliateId: string; affiliateUrlTemplate: string }) => {
        expect(partner.defaultAffiliateId).not.toBe('autogifter-20');
        expect(partner.affiliateUrlTemplate).not.toContain('autogifter-20');
        expect(partner.affiliateUrlTemplate.startsWith('https://')).toBe(true);
      });

      const unverified = AutoGifterCore.getPartnerById('target_egift');
      expect(unverified).toBeDefined();
      expect(unverified.verified).toBe(false);
      expect(AutoGifterCore.isPartnerEnabled(unverified)).toBe(false);

      const activeIds = active.map((p: { id: string }) => p.id);
      expect(activeIds).not.toContain('target_egift');
      expect(
        AutoGifterCore.buildPartnerUrl('target_egift', { amount: 25, surface: 'chrome_modal' })
      ).toBe('');
    });

    it('should support runtime credential configuration and reject placeholder overrides', () => {
      AutoGifterCore.configurePartnerCredentials({ GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_999' });
      const url = AutoGifterCore.buildPartnerUrl('giftcards_com', {
        amount: 25,
        surface: 'chrome_popup',
      });
      expect(url).toContain('partnerId=prod_gc_999');

      AutoGifterCore.resetPartnerCredentials();
      const rejectedOverride = AutoGifterCore.buildPartnerUrl('giftcards_com', {
        amount: 25,
        surface: 'chrome_popup',
        affiliateId: 'autogifter-20',
      });
      expect(rejectedOverride).toBe('');
    });

    it('should provide required visual metadata and standard amount chips across active catalog brands', () => {
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      const catalog = AutoGifterCore.getCatalog();
      expect(catalog.length).toBeGreaterThanOrEqual(2);

      catalog.forEach(
        (brand: {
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
        }
      );
    });

    it('should detect US/CA vs international locales, prioritize global digital cards when enabled, and filter by maxPrice', () => {
      expect(AutoGifterCore.detectUserRegion('en-US')).toBe('US');
      expect(AutoGifterCore.detectUserRegion('en-CA')).toBe('CA');
      expect(AutoGifterCore.detectUserRegion('en-GB')).toBe('GB');
      expect(AutoGifterCore.detectUserRegion('he-IL')).toBe('IL');
      expect(AutoGifterCore.detectUserRegion('fr-FR')).toBe('FR');
      expect(AutoGifterCore.detectUserRegion('GLOBAL')).toBe('GLOBAL');

      expect(AutoGifterCore.isNorthAmericaRegion('en-US')).toBe(true);
      expect(AutoGifterCore.isNorthAmericaRegion('en-CA')).toBe(true);
      expect(AutoGifterCore.isNorthAmericaRegion('en-GB')).toBe(false);
      expect(AutoGifterCore.isNorthAmericaRegion('he-IL')).toBe(false);

      // Without credentials, international surface does not prioritize empty gift cards
      const intlNoCreds = AutoGifterCore.getPartnersForSurface({ locale: 'en-GB' });
      expect(intlNoCreds.isNorthAmerica).toBe(false);
      expect(intlNoCreds.prioritizeDigitalGiftCards).toBe(false);
      expect(intlNoCreds.digitalGiftCards).toEqual([]);
      expect(intlNoCreds.floralNotice.toLowerCase()).toContain('us & canada delivery only');

      // With verified credentials, international surface prioritizes global digital gift cards
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      const intl = AutoGifterCore.getPartnersForSurface({ locale: 'en-GB' });
      expect(intl.isNorthAmerica).toBe(false);
      expect(intl.prioritizeDigitalGiftCards).toBe(true);
      expect(intl.floralAvailableInRegion).toBe(false);
      expect(intl.floralNotice.toLowerCase()).toContain('us & canada delivery only');
      expect(intl.digitalGiftCards.length).toBeGreaterThanOrEqual(2);
      intl.digitalGiftCards.forEach((p: { isGlobal: boolean }) => {
        expect(p.isGlobal).toBe(true);
      });
      expect(intl.digitalGiftCards.map((p: { id: string }) => p.id)).not.toContain(
        'doordash_egift'
      );

      const under60 = AutoGifterCore.getActivePartners({ maxPrice: 60 });
      expect(under60.length).toBeGreaterThanOrEqual(2);
      under60.forEach((p: { minPrice: number }) => {
        expect(p.minPrice).toBeLessThanOrEqual(60);
      });
      expect(under60.map((p: { id: string }) => p.id)).not.toContain('floristone');
    });

    it('should retrieve active partners case-insensitively and return undefined for unknown or disabled IDs', () => {
      // Disabled by default without credentials
      expect(AutoGifterCore.getBrand('giftcards_com')).toBeUndefined();
      expect(AutoGifterCore.getBrand('Starbucks')).toBeUndefined();

      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      const amazon = AutoGifterCore.getBrand('Amazon');
      expect(amazon).toBeDefined();
      expect(amazon.id).toBe('amazon_egift');
      expect(amazon.name).toBe('Amazon eGift Card');

      const gc = AutoGifterCore.getBrand('giftcards_com');
      expect(gc).toBeDefined();
      expect(gc.name).toBe('Giftcards.com eGift');

      expect(AutoGifterCore.getBrand('nonexistent-brand')).toBeUndefined();
      expect(AutoGifterCore.getBrand('target_egift')).toBeUndefined();
      expect(AutoGifterCore.getBrand('')).toBeUndefined();
    });

    it('should build HTTPS partner URLs, FloristOne cart URLs, and return empty string for invalid/unverified brands', () => {
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      });
      const partnerUrl = AutoGifterCore.buildPartnerUrl('giftcards_com', {
        amount: 25,
        surface: 'ext_modal',
        occasion: 'birthday',
      });
      expect(partnerUrl.startsWith('https://')).toBe(true);
      expect(partnerUrl).toContain('amount=25');
      expect(partnerUrl).toContain('partnerId=prod_gc_123');
      expect(partnerUrl).toContain('utm_campaign=ext_modal');
      expect(partnerUrl).toContain('subId=ext_modal__birthday');
      expect(partnerUrl).not.toContain('autogifter-20');

      const slottedPartnerUrl = AutoGifterCore.buildPartnerUrl('giftcards_com', {
        amount: 50,
        surface: 'ext_popup',
        occasion: 'anniversary',
        slot: 'slot2',
      });
      expect(slottedPartnerUrl).toContain('subId=ext_popup__anniversary__slot2');

      const gcUrl = AutoGifterCore.buildGiftUrl(
        'amazon',
        50,
        'cal_event_123',
        'Sarah Connor',
        'custom-tag-20',
        'ext_popup'
      );
      expect(gcUrl.startsWith('https://www.amazon.com/')).toBe(true);
      expect(gcUrl).toContain('amount=50');
      expect(gcUrl).toContain('tag=custom-tag-20');
      expect(gcUrl).toContain('ascsubtag=cal_event_123');
      expect(gcUrl).toContain('utm_campaign=ext_popup');

      const floristUrl = AutoGifterCore.buildGiftUrl(
        'B07',
        undefined,
        undefined,
        undefined,
        undefined,
        'gas_addon'
      );
      expect(floristUrl.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(floristUrl).toContain(`affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`);
      expect(floristUrl).toContain('sub_id=gas_addon__general');

      const normalizedCart = AutoGifterCore.buildFloristCartUrl(
        'http://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
        { surface: 'ext_popup', occasion: 'anniversary' }
      );
      expect(normalizedCart.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(normalizedCart).toContain('sub_id=ext_popup__anniversary');

      const overriddenCart = AutoGifterCore.buildFloristCartUrl(
        'http://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=STALE_ID',
        { affiliateId: '999888', surface: 'ext_modal', occasion: 'birthday', slot: 'slot1' }
      );
      expect(overriddenCart).toContain('affiliateid=999888');
      expect(overriddenCart).not.toContain('STALE_ID');
      expect(overriddenCart).toContain('sub_id=ext_modal__birthday__slot1');

      const defaultOverriddenCart = AutoGifterCore.buildFloristCartUrl(
        'https://www.floristone.com/cart.cfm?affiliateid=OLD_AFF&dcode=B08',
        { surface: 'ext_popup', occasion: 'general' }
      );
      expect(defaultOverriddenCart).toContain(
        `affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`
      );
      expect(defaultOverriddenCart).not.toContain('OLD_AFF');

      for (const code of ['T53-1A', 'E1-4821', 'FAA-101']) {
        const partnerCartUrl = AutoGifterCore.buildPartnerUrl(code, {
          surface: 'ext_modal',
          occasion: 'birthday',
          slot: 'slot1',
        });
        expect(partnerCartUrl).toBe(
          `https://www.floristone.com/cart.cfm?dcode=${encodeURIComponent(code)}&source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}&sub_id=ext_modal__birthday__slot1`
        );

        const giftCartUrl = AutoGifterCore.buildGiftUrl(
          code,
          undefined,
          'ext_popup__birthday__slot2',
          undefined,
          undefined,
          'ext_popup'
        );
        expect(giftCartUrl).toBe(
          `https://www.floristone.com/cart.cfm?dcode=${encodeURIComponent(code)}&source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}&sub_id=ext_popup__birthday__slot2`
        );
      }

      expect(AutoGifterCore.buildGiftUrl('fakebrand', 25)).toBe('');
      expect(AutoGifterCore.buildGiftUrl('target', 25)).toBe('');
      expect(AutoGifterCore.buildGiftUrl('starbucks', 25)).toBe('');
      expect(AutoGifterCore.buildPartnerUrl('target_egift', { amount: 25 })).toBe('');
    });

    it('should build enriched descriptions with digital gift cards when enabled, international prioritization, and safe note stripping', () => {
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      const enrichedUS = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Maya',
        celebrationType: 'birthday',
        region: 'US',
      });
      expect(enrichedUS).toContain('<!-- autogifter:start -->');
      expect(enrichedUS).toContain('<!-- autogifter:end -->');
      expect(enrichedUS).toContain('🌸 FloristOne Flower Delivery for Maya 🌸');
      expect(enrichedUS).toContain('Top 5 hand-delivered flower bouquets:');
      expect(enrichedUS).toContain('🎁 Instant Digital Gift Cards for Maya');
      expect(enrichedUS).toContain('https://www.giftcards.com/');
      expect(enrichedUS).toContain('https://www.amazon.com/');
      expect(enrichedUS).toContain('utm_campaign=cal_desc');
      expect(enrichedUS).toContain('sub_id=cal_desc__birthday__slot1');
      expect(enrichedUS).not.toContain('http://');
      expect(enrichedUS).not.toContain('autogifter-20');

      const enrichedIntl = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Liam',
        celebrationType: 'birthday',
        locale: 'en-GB',
      });
      const digitalIdx = enrichedIntl.indexOf('🌍 Global Digital Gift Cards');
      expect(digitalIdx).toBeGreaterThan(-1);
      expect(enrichedIntl).not.toContain('🌸 FloristOne Flower Delivery');
      expect(enrichedIntl).not.toContain('floristone.com');
      expect(enrichedIntl).toContain('https://www.giftcards.com/');
      expect(enrichedIntl).toContain('https://www.amazon.com/');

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

      expect(AutoGifterCore.cleanExistingNotes(legacyDesc)).toBe(
        'User original reminder: Buy cake'
      );
    });

    it('should accurately inspect pure user, pure Auto-Gifter, and hybrid descriptions', () => {
      const pureUser = AutoGifterCore.inspectEventDescription(
        'Meeting with Maya to discuss anniversary gift.'
      );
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

      expect(AutoGifterCore.buildAffiliateSubId('ext_modal', 'birthday', 1)).toBe(
        'ext_modal__birthday__slot1'
      );
      expect(AutoGifterCore.buildAffiliateSubId('gas_addon', 'anniversary', 'browse')).toBe(
        'gas_addon__anniversary__browse'
      );

      const sanitized = AutoGifterCore.buildAffiliateSubId(
        'ext modal!',
        "Mother's Day 🌸",
        'slot 2'
      );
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

      const sympathy = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'sympathy',
        tone: 'warm',
      });
      expect(sympathy).toContain('Sarah');
      expect(sympathy.toLowerCase()).toMatch(/condolences|sympathy|thinking of you/);
      expect(sympathy.toLowerCase()).not.toMatch(/congrat|happy|celebrat/);

      const getWell = AutoGifterCore.generateGreeting({
        recipientName: 'John',
        celebrationType: 'get_well',
        tone: 'warm',
      });
      expect(getWell).toContain('John');
      expect(getWell.toLowerCase()).toContain('recovery');

      const thankYou = AutoGifterCore.generateGreeting({
        recipientName: 'Alex',
        celebrationType: 'thank_you',
        tone: 'warm',
      });
      expect(thankYou).toContain('Alex');
      expect(thankYou.toLowerCase()).toContain('thank you');
    });

    it('should return celebration emojis via getCelebrationEmoji', () => {
      expect(AutoGifterCore.getCelebrationEmoji('birthday')).toBe('🎂');
      expect(AutoGifterCore.getCelebrationEmoji('anniversary')).toBe('💍');
      expect(AutoGifterCore.getCelebrationEmoji('mothers_day')).toBe('💐');
      expect(AutoGifterCore.getCelebrationEmoji('hanukkah')).toBe('🕎');
      expect(AutoGifterCore.getCelebrationEmoji('sympathy')).toBe('🤍');
      expect(AutoGifterCore.getCelebrationEmoji('get_well')).toBe('💐');
      expect(AutoGifterCore.getCelebrationEmoji('thank_you')).toBe('🙏');
      expect(AutoGifterCore.getCelebrationEmoji('memorial_day')).toBe('🇺🇸');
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
      expect(msgWithCard).toContain(
        '🎁 Starbucks Gift Card ($25): https://www.starbucks.com/gift?amount=25'
      );

      const msgGreetingOnly = AutoGifterCore.buildWhatsAppTextMessage({
        greeting: 'Happy Birthday, Sarah! 🎂',
      });
      expect(msgGreetingOnly).toBe('Happy Birthday, Sarah! 🎂');
      expect(msgGreetingOnly).not.toContain('🎁');

      const msgFloristOneOmitted = AutoGifterCore.buildWhatsAppTextMessage({
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.floristone.com/cart.cfm?dcode=B07',
      });
      expect(msgFloristOneOmitted).toBe('Happy Birthday, Sarah! 🎂');
      expect(msgFloristOneOmitted).not.toContain('floristone.com');

      const msgClaimLink = AutoGifterCore.buildWhatsAppTextMessage({
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.ongoody.com/claim/abc123',
      });
      expect(msgClaimLink).toContain('🎁 Claim your gift: https://www.ongoody.com/claim/abc123');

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

      const emailUrlOmitted = AutoGifterCore.buildEmailShareUrl({
        subject: 'Happy Birthday Sarah!',
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.floristone.com/cart.cfm?dcode=B07',
      });
      expect(emailUrlOmitted.startsWith('mailto:?subject=Happy%20Birthday%20Sarah!&body=')).toBe(
        true
      );
      expect(decodeURIComponent(emailUrlOmitted)).not.toContain('floristone.com');

      const emailUrlClaim = AutoGifterCore.buildEmailShareUrl({
        subject: 'Happy Birthday Sarah!',
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.ongoody.com/claim/abc123',
      });
      expect(emailUrlClaim).toContain(encodeURIComponent('https://www.ongoody.com/claim/abc123'));

      const gmailUrl = AutoGifterCore.buildGmailComposeUrl({
        subject: 'Happy Birthday Sarah!',
        greeting: 'Happy Birthday, Sarah! 🎂',
        giftLink: 'https://www.ongoody.com/claim/abc123',
      });
      expect(
        gmailUrl.startsWith(
          'https://mail.google.com/mail/?view=cm&fs=1&su=Happy%20Birthday%20Sarah!&body='
        )
      ).toBe(true);
      expect(gmailUrl).toContain(encodeURIComponent('https://www.ongoody.com/claim/abc123'));
      expect(decodeURIComponent(gmailUrl)).toContain('Happy Birthday, Sarah! 🎂');
    });

    it('supports address-less gift link partners, credential gating, HTTPS URL building, and claim URL sanitization', () => {
      try {
        AutoGifterCore.resetPartnerCredentials();

        // All PARTNER_REGISTRY entries declare address-less capability flags
        for (const partner of AutoGifterCore.PARTNER_REGISTRY as any[]) {
          expect(typeof partner.supportsAddresslessLink).toBe('boolean');
          expect(typeof partner.supportsRecipientChoice).toBe('boolean');
        }
        const goodyPartner = (AutoGifterCore.PARTNER_REGISTRY as any[]).find(
          (p: any) => p.id === 'goody'
        );
        expect(goodyPartner).toBeDefined();
        expect(goodyPartner.supportsAddresslessLink).toBe(true);
        expect(goodyPartner.supportsRecipientChoice).toBe(true);

        // Disabled by default and when placeholder credentials are supplied
        expect(AutoGifterCore.getAddresslessPartners({ region: 'US' })).toEqual([]);
        expect(AutoGifterCore.buildAddresslessGiftUrl('goody', { amount: 50 })).toBe('');

        AutoGifterCore.configurePartnerCredentials({ goody: 'yearly_goody_partner' });
        expect(AutoGifterCore.getAddresslessPartners({ region: 'US' })).toEqual([]);

        // Enabled when verified partner ID is configured
        AutoGifterCore.configurePartnerCredentials({ GOODY_PARTNER_ID: 'verified_goody_99' });
        const enabled = AutoGifterCore.getAddresslessPartners({ region: 'US' });
        expect(enabled.length).toBe(1);
        expect(enabled[0].id).toBe('goody');
        expect(enabled[0].supportsAddresslessLink).toBe(true);
        expect(enabled[0].supportsRecipientChoice).toBe(true);

        const giftUrl = AutoGifterCore.buildAddresslessGiftUrl('goody', {
          amount: 75,
          surface: 'chrome_popup',
          occasion: 'birthday',
          subId: 'custom_sub_1',
        });
        expect(giftUrl).toMatch(/^https:\/\/www\.ongoody\.com\/\?/);
        expect(giftUrl).toContain('amount=75');
        expect(giftUrl).toContain('occasion=birthday');
        expect(giftUrl).toContain('partner=verified_goody_99');
        expect(giftUrl).toContain('sub_id=custom_sub_1');
        expect(giftUrl).toContain('utm_campaign=chrome_popup');

        // Default amount fallback & non-addressless partner rejection
        const defaultAmtUrl = AutoGifterCore.buildAddresslessGiftUrl('goody', {
          surface: 'gas_addon',
          occasion: 'anniversary',
        });
        expect(defaultAmtUrl).toContain('amount=50');
        expect(AutoGifterCore.buildAddresslessGiftUrl('floristone', { amount: 50 })).toBe('');

        // Claim URL sanitization
        expect(
          AutoGifterCore.isFloristOneCartUrl('https://www.floristone.com/cart.cfm?dcode=B07')
        ).toBe(true);
        expect(AutoGifterCore.isFloristOneCartUrl('https://www.ongoody.com/claim/xyz')).toBe(false);
        expect(AutoGifterCore.sanitizeClaimUrl('https://www.ongoody.com/claim/xyz')).toBe(
          'https://www.ongoody.com/claim/xyz'
        );
        expect(AutoGifterCore.sanitizeClaimUrl('http://www.ongoody.com/claim/xyz')).toBe('');
        expect(AutoGifterCore.sanitizeClaimUrl('javascript:alert(1)')).toBe('');
        expect(
          AutoGifterCore.sanitizeClaimUrl('https://www.floristone.com/cart.cfm?dcode=B07')
        ).toBe('');
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });

    it('supports variantIndex templates per tone with occasion fallback and modulo wrap-around in generateGreeting', () => {
      const tones = ['warm', 'fun', 'formal'];
      const occasions = ['birthday', 'anniversary', 'milestone', 'christmas', 'everyday'];

      for (const occasion of occasions) {
        for (const tone of tones) {
          const v0 = AutoGifterCore.generateGreeting({
            recipientName: 'Sarah',
            celebrationType: occasion,
            tone,
            relationship: 'friend',
            variantIndex: 0,
          });
          const v1 = AutoGifterCore.generateGreeting({
            recipientName: 'Sarah',
            celebrationType: occasion,
            tone,
            relationship: 'friend',
            variantIndex: 1,
          });
          expect(v0).toContain('Sarah');
          expect(v1).toContain('Sarah');
          expect(v1).not.toBe(v0);

          // High variantIndex wraps cleanly via modulo and always returns a valid greeting
          const vHigh = AutoGifterCore.generateGreeting({
            recipientName: 'Sarah',
            celebrationType: occasion,
            tone,
            relationship: 'friend',
            variantIndex: 99,
          });
          expect(vHigh).toContain('Sarah');
          expect(vHigh.length).toBeGreaterThan(15);
        }
      }

      // Birthday warm has 3 variants (0, 1, 2) and wraps at 3 back to 0
      const b0 = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
        variantIndex: 0,
      });
      const b1 = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
        variantIndex: 1,
      });
      const b2 = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
        variantIndex: 2,
      });
      const b3 = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
        variantIndex: 3,
      });
      expect(new Set([b0, b1, b2]).size).toBe(3);
      expect(b3).toBe(b0);
    });

    it('supports all 5 relationship types, everyday templates, and recipient names on anniversaries in generateGreeting', () => {
      const relationships = ['friend', 'family', 'partner', 'colleague', 'client'];
      const tones = ['warm', 'fun', 'formal'];
      const occasions = ['birthday', 'anniversary', 'milestone', 'everyday'];

      expect(AutoGifterCore.RELATIONSHIP_TYPES).toEqual(relationships);
      expect(AutoGifterCore.GREETING_TONES).toEqual(tones);

      for (const occasion of occasions) {
        for (const tone of tones) {
          const outputs = new Set<string>();
          for (const relationship of relationships) {
            const msg = AutoGifterCore.generateGreeting({
              recipientName: 'Maya',
              celebrationType: occasion,
              tone,
              relationship,
            });
            expect(msg).toContain('Maya');
            expect(msg.length).toBeGreaterThan(15);
            outputs.add(msg);
          }
          // Every relationship should produce distinct copy for the same occasion + tone
          expect(outputs.size).toBe(relationships.length);
        }
      }
    });

    it('includes a Suggested Greeting line inside buildEnrichedEventDescription and stays idempotent', () => {
      const desc1 = AutoGifterCore.buildEnrichedEventDescription({
        existingNotes: 'Bring balloons!',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
      });
      expect(desc1).toContain('Bring balloons!');
      expect(desc1).toContain('💬 Suggested Greeting: "');
      expect(desc1).toContain('Sarah');
      expect(desc1).toContain('<!-- autogifter:start -->');
      expect(desc1).toContain('<!-- autogifter:end -->');

      // Re-enriching should replace cleanly without duplicating the greeting line
      const desc2 = AutoGifterCore.buildEnrichedEventDescription({
        existingNotes: desc1,
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
      });
      expect((desc2.match(/💬 Suggested Greeting:/g) || []).length).toBe(1);
      expect((desc2.match(/<!-- autogifter:start -->/g) || []).length).toBe(1);
    });

    it('should format accessible FloristOne order labels consistently and reuse them in enriched descriptions', () => {
      expect(typeof AutoGifterCore.formatFloristOneOrderLabel).toBe('function');

      // Standard accessible label (WCAG 2.2 SC 2.5.3 Label in Name + SC 2.4.4 Link Purpose)
      expect(
        AutoGifterCore.formatFloristOneOrderLabel({ name: 'Best Day Bouquet', price: 94.95 })
      ).toBe('Order on FloristOne: Best Day Bouquet ($94.95)');

      // Emoji prefix for visible button surfaces (GAS CardService)
      expect(
        AutoGifterCore.formatFloristOneOrderLabel(
          { name: 'Pink Posh Bouquet', price: 89.95 },
          { includeEmoji: true }
        )
      ).toBe('🛒 Order on FloristOne: Pink Posh Bouquet ($89.95)');

      // Compact mode guardrail for narrow sidebars
      expect(
        AutoGifterCore.formatFloristOneOrderLabel(
          { name: 'Pink Posh Bouquet', price: 89.95 },
          { includeEmoji: true, compact: true }
        )
      ).toBe('🛒 Order Pink Posh Bouquet ($89.95)');
      expect(
        AutoGifterCore.formatFloristOneOrderLabel({ name: 'Pink Posh Bouquet' }, { compact: true })
      ).toBe('Order Pink Posh Bouquet');

      // Safe fallbacks when name or price is missing/invalid
      expect(AutoGifterCore.formatFloristOneOrderLabel({ name: '  Sunny Blooms  ' })).toBe(
        'Order on FloristOne: Sunny Blooms'
      );
      expect(AutoGifterCore.formatFloristOneOrderLabel({ price: 89.95 })).toBe(
        'Order on FloristOne ($89.95)'
      );
      expect(AutoGifterCore.formatFloristOneOrderLabel({ name: '   ', price: '79.5' })).toBe(
        'Order on FloristOne ($79.50)'
      );
      expect(AutoGifterCore.formatFloristOneOrderLabel({ name: '', price: Number.NaN })).toBe(
        'Order on FloristOne'
      );
      expect(AutoGifterCore.formatFloristOneOrderLabel(null)).toBe('Order on FloristOne');
      expect(AutoGifterCore.formatFloristOneOrderLabel(undefined, { includeEmoji: true })).toBe(
        '🛒 Order on FloristOne'
      );

      // Verify buildEnrichedEventDescription reuses formatFloristOneOrderLabel
      const bestsellers = AutoGifterCore.getBestsellers('birthday', 5);
      const enriched = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
      });
      bestsellers.forEach((item: any) => {
        expect(enriched).toContain(`💐 ${AutoGifterCore.formatFloristOneOrderLabel(item)}</a>`);
      });
    });

    it('should rotate top_overall by reference date and build valid FloristOne cart URLs for F1- balloon SKUs', () => {
      const christmasRe = /\b(christmas|poinsettia|yuletide|holly|pinecone|santa|xmas)\b/i;

      const mayItems = AutoGifterCore.getBestsellers('top_overall', 10, new Date('2026-05-15'));
      expect(mayItems.length).toBeGreaterThan(0);
      mayItems.forEach((item: { name: string; description: string }) => {
        expect(christmasRe.test(`${item.name} ${item.description}`)).toBe(false);
      });

      const decItems = AutoGifterCore.getBestsellers('top_overall', 10, new Date('2026-12-10'));
      expect(decItems.length).toBeGreaterThan(0);
      expect(
        decItems.some((item: { name: string; description: string }) =>
          christmasRe.test(`${item.name} ${item.description}`)
        )
      ).toBe(true);

      const balloonUrl = AutoGifterCore.buildGiftUrl('F1-120');
      expect(balloonUrl).toBe(
        `https://www.floristone.com/cart.cfm?dcode=F1-120&source_id=aff&affiliateid=${AutoGifterCore.FLORIST_ONE_AFFILIATE_ID}`
      );
    });
  });

  describe('Hot-Path Performance & Allocation Guardrails', () => {
    it('cleanExistingNotes calls String.prototype.toLowerCase at most once per event and preserves earliest-match legacy stripping', () => {
      const toLowerSpy = jest.spyOn(String.prototype, 'toLowerCase');
      try {
        toLowerSpy.mockClear();
        const routineResult = AutoGifterCore.cleanExistingNotes(
          'Weekly sync agenda:\n1. Review roadmap\n2. Confirm release checklist\nZoom: https://zoom.us/j/123456'
        );
        expect(routineResult).toContain('Weekly sync agenda:');
        expect(toLowerSpy.mock.calls.length).toBeLessThanOrEqual(1);

        // Multiple legacy markers out of array order: earliest marker must win
        toLowerSpy.mockClear();
        const multiLegacy = [
          'Bring dessert!',
          '--------------------',
          'Some middle text',
          '🌸 FLORISTONE FLOWER DELIVERY FOR MOM 🌸',
          'Top 5 hand-delivered flower bouquets:',
        ].join('\n');
        expect(AutoGifterCore.cleanExistingNotes(multiLegacy)).toBe('Bring dessert!');
        expect(toLowerSpy.mock.calls.length).toBeLessThanOrEqual(1);

        // Structured delimiter block should strip cleanly without lowercasing the entire description
        toLowerSpy.mockClear();
        const structured = [
          'User note before',
          '<!-- autogifter:start -->',
          '🌸 FloristOne Flower Delivery',
          '<!-- autogifter:end -->',
          'User note after',
        ].join('\n');
        const cleanedStructured = AutoGifterCore.cleanExistingNotes(structured);
        expect(cleanedStructured).toContain('User note before');
        expect(cleanedStructured).toContain('User note after');
        expect(cleanedStructured).not.toContain('FloristOne');
        expect(toLowerSpy.mock.calls.length).toBe(0);
      } finally {
        toLowerSpy.mockRestore();
      }
    });

    it('cleanAndValidateName does not compile a new RegExp on each invocation', () => {
      const OrigRegExp = global.RegExp;
      let dynamicCompilations = 0;
      const TrackedRegExp = function (pattern: string | RegExp, flags?: string) {
        dynamicCompilations += 1;
        return new OrigRegExp(pattern, flags);
      };
      TrackedRegExp.prototype = OrigRegExp.prototype;
      global.RegExp = TrackedRegExp as unknown as RegExpConstructor;

      try {
        expect(AutoGifterCore.cleanAndValidateName('Sarah!')).toBe('Sarah');
        expect(AutoGifterCore.cleanAndValidateName('🎉 Dave & Alice ✨')).toBe('Dave & Alice');
        expect(AutoGifterCore.cleanAndValidateName('שי בוש')).toBe('שי בוש');
        expect(dynamicCompilations).toBe(0);
      } finally {
        global.RegExp = OrigRegExp;
      }
    });

    it('classifyEvent runs at most 2 RegExp.prototype.test calls on routine events', () => {
      const testSpy = jest.spyOn(RegExp.prototype, 'test');
      try {
        const routineCases: Array<{ title: string; notes?: string }> = [
          { title: 'Weekly Engineering Sync' },
          {
            title: 'Sprint Planning & Backlog Grooming',
            notes:
              'Agenda:\n1. Review sprint velocity\n2. Assign P1 tickets\nZoom link: https://zoom.us/j/987654',
          },
          { title: 'Doctor Appointment', notes: 'Bring insurance card and photo ID' },
        ];

        for (const evt of routineCases) {
          testSpy.mockClear();
          const res = AutoGifterCore.classifyEvent(evt.title, evt.notes);
          expect(res.isCelebration).toBe(false);
          expect(res.celebrationType).toBeNull();
          expect(testSpy.mock.calls.length).toBeLessThanOrEqual(2);
        }
      } finally {
        testSpy.mockRestore();
      }
    });

    it('preserves celebration precedence (birthday > anniversary > holidays > milestone) when prefilter matches', () => {
      const bdayVsAnniv = AutoGifterCore.classifyEvent(
        "Sarah's Birthday & Anniversary Celebration"
      );
      expect(bdayVsAnniv.isCelebration).toBe(true);
      expect(bdayVsAnniv.celebrationType).toBe('birthday');

      const annivVsHoliday = AutoGifterCore.classifyEvent(
        'Christmas Wedding Anniversary Celebration'
      );
      expect(annivVsHoliday.isCelebration).toBe(true);
      expect(annivVsHoliday.celebrationType).toBe('anniversary');

      const holidayVsMilestone = AutoGifterCore.classifyEvent('Hanukkah Celebration Party');
      expect(holidayVsMilestone.isCelebration).toBe(true);
      expect(holidayVsMilestone.celebrationType).toBe('hanukkah');
    });
  });

  describe('Normalized Embedded Catalog Payload & API Equivalence', () => {
    const fs = require('fs');
    const path = require('path');
    const coreEnginePath = path.resolve(__dirname, '../CoreEngine.js');
    const catalogJsonPath = path.resolve(__dirname, '../catalog.json');
    const coreEngineSrc: string = fs.readFileSync(coreEnginePath, 'utf8');
    const rawCatalog: Record<
      string,
      Array<{
        id: string;
        name: string;
        price: number;
        description: string;
        dimensions?: string;
        thumbnailImage: string;
        detailImage: string;
        extraLargeImage?: string;
        detailUrl: string;
        cartUrl: string;
        category: string;
      }>
    > = JSON.parse(fs.readFileSync(catalogJsonPath, 'utf8'));

    it('keeps CoreEngine.js compact with deduplicated products and zero unused fields in the embedded catalog payload', () => {
      const bundleBytes = Buffer.byteLength(coreEngineSrc, 'utf8');
      expect(bundleBytes).toBeLessThanOrEqual(260000);

      const productsMatch = coreEngineSrc.match(/var CATALOG_PRODUCTS = (\{[^\n]+\});/);
      const occasionsMatch = coreEngineSrc.match(/var CATALOG_OCCASIONS = (\{[^\n]+\});/);
      expect(productsMatch).not.toBeNull();
      expect(occasionsMatch).not.toBeNull();

      const embeddedPayload = `${productsMatch![1]}\n${occasionsMatch![1]}`;
      expect(Buffer.byteLength(embeddedPayload, 'utf8')).toBeLessThanOrEqual(76000);

      // Unused fields must never appear in the serialized embedded catalog payload
      expect(embeddedPayload).not.toContain('extraLargeImage');
      expect(embeddedPayload).not.toContain('dimensions');
      expect(embeddedPayload).not.toContain('detailUrl');

      const embeddedProducts = JSON.parse(productsMatch![1]) as Record<string, { id: string }>;
      const embeddedOccasions = JSON.parse(occasionsMatch![1]) as Record<string, string[]>;

      const uniqueCatalogIds = new Set<string>();
      for (const items of Object.values(rawCatalog)) {
        for (const item of items) {
          uniqueCatalogIds.add(item.id);
        }
      }

      // Every unique SKU is stored exactly once in CATALOG_PRODUCTS, and CATALOG_OCCASIONS stores ID strings only
      expect(Object.keys(embeddedProducts).length).toBe(uniqueCatalogIds.size);
      for (const [occ, ids] of Object.entries(embeddedOccasions)) {
        expect(Array.isArray(ids)).toBe(true);
        expect(ids.length).toBe(rawCatalog[occ].length);
        ids.forEach((id) => {
          expect(typeof id).toBe('string');
          expect(embeddedProducts[id]).toBeDefined();
        });
      }
    });

    it('preserves exact API equivalence across getFullCatalog, getBestsellers, getCatalog, and O(1) getBrand', () => {
      const fullCatalog = AutoGifterCore.getFullCatalog();
      // Subsequent call returns the cached catalog instance
      expect(AutoGifterCore.getFullCatalog()).toBe(fullCatalog);

      const occasionKeys = Object.keys(rawCatalog);
      expect(Object.keys(fullCatalog)).toEqual(occasionKeys);

      const activeFields = [
        'id',
        'name',
        'price',
        'description',
        'thumbnailImage',
        'detailImage',
        'cartUrl',
        'detailUrl',
        'category',
      ] as const;

      for (const occ of occasionKeys) {
        const expectedItems = rawCatalog[occ];
        const actualItems = fullCatalog[occ];
        expect(actualItems.length).toBe(expectedItems.length);

        expectedItems.forEach((expected, idx) => {
          const actual = actualItems[idx];
          for (const field of activeFields) {
            expect(actual[field]).toBe(expected[field]);
          }
          expect(actual.dimensions).toBeUndefined();
          expect(actual.extraLargeImage).toBeUndefined();
        });

        // For non-rotated occasions, getBestsellers returns the exact same ordered items
        if (occ !== 'top_overall') {
          const bestsellers = AutoGifterCore.getBestsellers(occ, expectedItems.length);
          expect(bestsellers.map((i: { id: string }) => i.id)).toEqual(
            expectedItems.map((i) => i.id)
          );

          const catalogBrands = AutoGifterCore.getCatalog(occ);
          const floristBrands = catalogBrands.filter(
            (b: { network: string }) => b.network === 'floristone'
          );
          expect(floristBrands.map((b: { id: string }) => b.id)).toEqual(
            expectedItems.slice(0, 5).map((i) => i.id)
          );
        }
      }

      // Case-insensitive O(1) getBrand lookup works for every unique SKU in catalog.json
      const seenIds = new Set<string>();
      for (const items of Object.values(rawCatalog)) {
        for (const item of items) {
          if (seenIds.has(item.id)) continue;
          seenIds.add(item.id);
          const brand = AutoGifterCore.getBrand(item.id.toLowerCase());
          expect(brand).toBeDefined();
          expect(brand.id).toBe(item.id);
          expect(brand.name).toBe(item.name);
          expect(brand.price).toBe(item.price);
          expect(brand.cartUrl).toBe(item.cartUrl);
        }
      }
    });

    it('cleanExistingNotes preserves user notes containing generic dividers when no Yearly markers exist', () => {
      const userNotesWithDashes = [
        'Dinner reservation at 7pm',
        '--------------------',
        'Bring chocolate cake and candles',
      ].join('\n');
      expect(AutoGifterCore.cleanExistingNotes(userNotesWithDashes)).toBe(userNotesWithDashes);

      const userNotesWithUnderscores = [
        'Agenda:',
        '____________________',
        'Surprise toast at 8pm',
      ].join('\n');
      expect(AutoGifterCore.cleanExistingNotes(userNotesWithUnderscores)).toBe(
        userNotesWithUnderscores
      );

      const userNotesWithHeavyLine = [
        'Gift ideas:',
        '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
        'Espresso machine',
      ].join('\n');
      expect(AutoGifterCore.cleanExistingNotes(userNotesWithHeavyLine)).toBe(
        userNotesWithHeavyLine
      );
    });

    it('revertEnrichedEventDescription restores exact snapshot when present and cleanly strips markers otherwise', () => {
      const original = 'Party notes\n--------------------\nCall florist';
      const enriched = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        existingNotes: original,
      });
      expect(enriched).toContain('<!-- autogifter:start -->');
      expect(enriched).toContain('Call florist');

      // Exact snapshot restore
      expect(
        AutoGifterCore.revertEnrichedEventDescription(enriched, {
          originalDescription: original,
        })
      ).toBe(original);

      // Marker-strip fallback when snapshot is null
      expect(AutoGifterCore.revertEnrichedEventDescription(enriched, null)).toBe(original);

      // Unenriched event with generic divider is untouched
      expect(AutoGifterCore.revertEnrichedEventDescription(original, null)).toBe(original);
    });
  });

  describe('Unified Gift Catalog & Budget Filtering (queryUnifiedCatalog)', () => {
    it('returns an empty array for gift cards and maxPrice: 30 when no verified gift card credentials are configured', () => {
      AutoGifterCore.resetPartnerCredentials();
      expect(AutoGifterCore.queryUnifiedCatalog({ category: 'gift_card' })).toEqual([]);
      expect(
        AutoGifterCore.queryUnifiedCatalog({
          occasion: 'birthday',
          maxPrice: 30,
        })
      ).toEqual([]);
    });

    it('returns verified affiliate gift card entries with tracked HTTPS URLs when credentials are provided', () => {
      AutoGifterCore.resetPartnerCredentials();
      const results = AutoGifterCore.queryUnifiedCatalog({
        category: 'gift_card',
        credentials: { GIFTCARDS_COM_AFFILIATE_ID: 'verified_id' },
      });

      expect(results.length).toBe(1);
      expect(results[0].type).toBe('gift_card');
      expect(results[0].partnerId).toBe('giftcards_com');
      expect(results[0].isVerifiedAffiliate).toBe(true);
      expect(results[0].checkoutUrl.startsWith('https://')).toBe(true);
      expect(results[0].checkoutUrl).toContain('partnerId=verified_id');
      expect(results[0].checkoutUrl).not.toContain('autogifter-20');
    });

    it('supports budget presets (under_30, under_60, 80_plus), category filtering, and price sorting with verified credentials', () => {
      const credentials = {
        GIFTCARDS_COM_AFFILIATE_ID: 'verified_gc_123',
        AMAZON_ASSOCIATES_TAG: 'verified_amz-20',
      };
      const allRecommended = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        category: 'all',
        budget: 'all',
        sort: 'recommended',
        credentials,
      });
      const flowerItems = allRecommended.filter(
        (item: { type: string }) => item.type === 'flowers'
      );
      const giftCardItems = allRecommended.filter(
        (item: { type: string }) => item.type === 'gift_card'
      );
      expect(flowerItems.length).toBeGreaterThan(0);
      expect(giftCardItems.length).toBe(2);
      // Recommended keeps FloristOne bouquets visible first in All Gifts view
      expect(allRecommended[0].type).toBe('flowers');

      const under60 = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        budget: 'under_60',
        credentials,
      });
      expect(under60.length).toBe(2);
      under60.forEach((item: { matchingAmounts: number[]; type: string; checkoutUrl: string }) => {
        expect(item.type).toBe('gift_card');
        expect(item.matchingAmounts).toEqual([15, 25, 50]);
        expect(item.checkoutUrl.startsWith('https://')).toBe(true);
      });

      const eightyPlus = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        budget: '80_plus',
        credentials,
      });
      expect(eightyPlus.some((item: { type: string }) => item.type === 'flowers')).toBe(true);
      expect(eightyPlus.some((item: { type: string }) => item.type === 'gift_card')).toBe(true);
      eightyPlus
        .filter((item: { type: string }) => item.type === 'gift_card')
        .forEach((item: { matchingAmounts: number[] }) => {
          expect(item.matchingAmounts).toEqual([100]);
        });
      eightyPlus
        .filter((item: { type: string }) => item.type === 'flowers')
        .forEach((item: { price: number }) => {
          expect(item.price).toBeGreaterThanOrEqual(75);
        });

      const asc = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        sort: 'price_asc',
        credentials,
      });
      for (let i = 1; i < asc.length; i++) {
        expect(asc[i].price).toBeGreaterThanOrEqual(asc[i - 1].price);
      }

      const desc = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        sort: 'price_desc',
        credentials,
      });
      for (let i = 1; i < desc.length; i++) {
        expect(desc[i].price).toBeLessThanOrEqual(desc[i - 1].price);
      }

      // Flowers-only category includes FloristOne bouquets with affiliate ID 2026097209
      const flowersOnly = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        category: 'flowers',
        flowerLimit: 10,
      });
      expect(flowersOnly.every((item: { type: string }) => item.type === 'flowers')).toBe(true);
      expect(flowersOnly[0].checkoutUrl).toContain('affiliateid=2026097209');
    });

    it('filters and sorts the full floral bucket before slicing, includes $79.95 under 80_plus/75_plus, and assigns slot tokens post-sort', () => {
      AutoGifterCore.resetPartnerCredentials();

      // 80_plus with flowerLimit: 3 returns 3 of 3 eligible bouquets across core occasions
      for (const occ of ['birthday', 'anniversary', 'love', 'get_well', 'new_baby']) {
        const top3 = AutoGifterCore.queryUnifiedCatalog({
          occasion: occ,
          category: 'flowers',
          budget: '80_plus',
          flowerLimit: 3,
          surface: 'ext_popup',
        });
        expect(top3).toHaveLength(3);
        expect(top3[0].checkoutUrl).toContain(`ext_popup__${occ}__slot1`);
        expect(top3[1].checkoutUrl).toContain(`ext_popup__${occ}__slot2`);
        expect(top3[2].checkoutUrl).toContain(`ext_popup__${occ}__slot3`);
      }

      // Inclusive $75+ boundary (both 80_plus and 75_plus) includes $79.95 SKUs instead of orphaning them
      for (const preset of ['80_plus', '75_plus']) {
        const fullBirthday = AutoGifterCore.queryUnifiedCatalog({
          occasion: 'birthday',
          category: 'flowers',
          budget: preset,
          flowerLimit: 9,
        });
        expect(fullBirthday.some((item: { price: number }) => item.price === 79.95)).toBe(true);

        const fullNewBaby = AutoGifterCore.queryUnifiedCatalog({
          occasion: 'new_baby',
          category: 'flowers',
          budget: preset,
          flowerLimit: 9,
        });
        expect(fullNewBaby.filter((item: { price: number }) => item.price === 79.95)).toHaveLength(
          2
        );
      }

      // price_desc sorts the full bucket before slicing to flowerLimit: 3
      const annivDesc = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'anniversary',
        category: 'flowers',
        sort: 'price_desc',
        flowerLimit: 3,
        surface: 'ext_popup',
      });
      expect(annivDesc).toHaveLength(3);
      expect(annivDesc[0].price).toBe(269.95);
      expect(annivDesc[0].checkoutUrl).toContain('ext_popup__anniversary__slot1');
      expect(annivDesc[1].checkoutUrl).toContain('ext_popup__anniversary__slot2');
      expect(annivDesc[2].checkoutUrl).toContain('ext_popup__anniversary__slot3');

      const bdayDesc = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        category: 'flowers',
        sort: 'price_desc',
        flowerLimit: 3,
        surface: 'ext_popup',
      });
      const bdayMaxPrice = Math.max(
        ...AutoGifterCore.getBestsellers('birthday', 20).map(
          (item: { price: number }) => item.price
        )
      );
      expect(bdayDesc).toHaveLength(3);
      expect(bdayDesc[0].price).toBe(bdayMaxPrice);
      expect(bdayDesc[0].price).toBeGreaterThanOrEqual(110);
      expect(bdayDesc[0].checkoutUrl).toContain('ext_popup__birthday__slot1');
    });

    it('omits unmonetized Quick Gift Cards in buildEnrichedEventDescription for US/CA and non-US/CA locales when no gift card partners are configured', () => {
      AutoGifterCore.resetPartnerCredentials();
      for (const region of ['US', 'GB']) {
        const desc = AutoGifterCore.buildEnrichedEventDescription({
          recipientName: 'Alex',
          celebrationType: 'birthday',
          region,
        });

        expect(desc).toContain('<!-- autogifter:start -->');
        expect(desc).toContain('<!-- autogifter:end -->');
        expect(desc).not.toContain('Quick Gift Cards');
        expect(desc).not.toContain('starbucks.com');
        expect(desc).not.toContain('doordash.com');
        expect(desc).not.toContain('amazon.com');
        expect(desc).not.toContain('target.com');
        expect(desc).not.toContain('Giftcards.com');
        if (region === 'US') {
          expect(desc).toContain('FloristOne');
        } else {
          expect(desc).not.toContain('floristone.com');
          expect(desc).toContain('International Gifting Note');
        }
        expect(desc).not.toContain('autogifter-20');
        expect(desc).not.toContain('http://');

        // Idempotent when re-applied to an already enriched description
        const reEnriched = AutoGifterCore.buildEnrichedEventDescription({
          existingNotes: desc,
          recipientName: 'Alex',
          celebrationType: 'birthday',
          region,
        });
        expect(reEnriched).toBe(desc);
      }
    });

    it('emits zero floristone.com URLs in GLOBAL buildEnrichedEventDescription with and without active global partners', () => {
      AutoGifterCore.resetPartnerCredentials();
      const emptyGlobal = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Sora',
        celebrationType: 'birthday',
        region: 'GLOBAL',
      });
      expect(emptyGlobal).toContain('<!-- autogifter:start -->');
      expect(emptyGlobal).toContain('<!-- autogifter:end -->');
      expect(emptyGlobal).not.toContain('floristone.com');
      expect(emptyGlobal).toContain('International Gifting Note for Sora');

      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'global_gc_1',
        AMAZON_ASSOCIATES_TAG: 'globalamz-20',
        GOODY_PARTNER_ID: 'global_goody_1',
      });
      try {
        const activeGlobal = AutoGifterCore.buildEnrichedEventDescription({
          recipientName: 'Sora',
          celebrationType: 'birthday',
          region: 'GLOBAL',
        });
        expect(activeGlobal).toContain('🌍 Global Digital Gift Cards for Sora');
        expect(activeGlobal).toContain('https://www.giftcards.com/');
        expect(activeGlobal).toContain('https://www.amazon.com/');
        expect(activeGlobal).toContain('https://www.ongoody.com/');
        expect(activeGlobal).not.toContain('floristone.com');
        expect(activeGlobal).not.toContain('FloristOne');
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });

    it('reports getAvailableBudgetTiers accurately for US and GLOBAL modes with and without active partners', () => {
      AutoGifterCore.resetPartnerCredentials();
      const usNoCards = AutoGifterCore.getAvailableBudgetTiers({ region: 'US' });
      expect(usNoCards.under_30).toBe(false);
      expect(usNoCards.under_60).toBe(false);
      expect(usNoCards['80_plus']).toBe(true);
      expect(usNoCards.hasAnyGift).toBe(true);

      const globalNoCards = AutoGifterCore.getAvailableBudgetTiers({ region: 'GLOBAL' });
      expect(globalNoCards.under_30).toBe(false);
      expect(globalNoCards.under_60).toBe(false);
      expect(globalNoCards['80_plus']).toBe(false);
      expect(globalNoCards.hasAnyGift).toBe(false);

      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'tier_gc_1',
        AMAZON_ASSOCIATES_TAG: 'tieramz-20',
        IMPACT_PARTNER_ID: 'unsupported_impact_1',
      });
      try {
        const globalWithCards = AutoGifterCore.getAvailableBudgetTiers({ region: 'GLOBAL' });
        expect(globalWithCards.under_30).toBe(true);
        expect(globalWithCards.under_60).toBe(true);
        expect(globalWithCards['80_plus']).toBe(true);
        expect(globalWithCards.hasAnyGift).toBe(true);
        expect(globalWithCards.activeDigitalCount).toBe(2);
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });

    it('partitions all catalog.json SKUs across under_90, 90_to_110, and 110_plus with 0 dropped items while preserving legacy budget presets', () => {
      const catalog = require('../catalog.json') as Record<string, any[]>;
      const occasions = Object.keys(catalog);
      expect(occasions).toHaveLength(21);

      const expectedCatalogIds = new Set<string>();
      const expectedU90Ids = new Set<string>();
      const expectedMidIds = new Set<string>();
      const expectedP110Ids = new Set<string>();
      for (const occ of occasions) {
        for (const item of catalog[occ] || []) {
          expectedCatalogIds.add(item.id);
          if (item.price < 90) expectedU90Ids.add(item.id);
          else if (item.price < 110) expectedMidIds.add(item.id);
          else expectedP110Ids.add(item.id);
        }
      }

      const allUniqueIds = new Set<string>();
      const u90Ids = new Set<string>();
      const midIds = new Set<string>();
      const p110Ids = new Set<string>();

      for (const occ of occasions) {
        const allItems = AutoGifterCore.queryUnifiedCatalog({
          occasion: occ,
          category: 'flowers',
          budget: 'all',
          flowerLimit: 100,
        });
        const u90Items = AutoGifterCore.queryUnifiedCatalog({
          occasion: occ,
          category: 'flowers',
          budget: 'under_90',
          flowerLimit: 100,
        });
        const midItems = AutoGifterCore.queryUnifiedCatalog({
          occasion: occ,
          category: 'flowers',
          budget: '90_to_110',
          flowerLimit: 100,
        });
        const p110Items = AutoGifterCore.queryUnifiedCatalog({
          occasion: occ,
          category: 'flowers',
          budget: '110_plus',
          flowerLimit: 100,
        });

        for (const it of allItems) allUniqueIds.add(it.id);
        for (const it of u90Items) {
          expect(it.price).toBeLessThan(90);
          u90Ids.add(it.id);
        }
        for (const it of midItems) {
          expect(it.price).toBeGreaterThanOrEqual(90);
          expect(it.price).toBeLessThan(110);
          midIds.add(it.id);
        }
        for (const it of p110Items) {
          expect(it.price).toBeGreaterThanOrEqual(110);
          p110Ids.add(it.id);
        }

        expect(
          AutoGifterCore.getCatalogFacetCounts({ occasion: occ, budget: 'under_90' }).total
        ).toBe(u90Items.length);
        expect(
          AutoGifterCore.getCatalogFacetCounts({ occasion: occ, budget: '90_to_110' }).total
        ).toBe(midItems.length);
        expect(
          AutoGifterCore.getCatalogFacetCounts({ occasion: occ, budget: '110_plus' }).total
        ).toBe(p110Items.length);
      }

      expect(allUniqueIds.size).toBe(expectedCatalogIds.size);
      expect(u90Ids.size).toBe(expectedU90Ids.size);
      expect(midIds.size).toBe(expectedMidIds.size);
      expect(p110Ids.size).toBe(expectedP110Ids.size);
      expect(u90Ids.size + midIds.size + p110Ids.size).toBe(expectedCatalogIds.size);

      for (const id of u90Ids) {
        expect(midIds.has(id)).toBe(false);
        expect(p110Ids.has(id)).toBe(false);
      }
      for (const id of midIds) {
        expect(p110Ids.has(id)).toBe(false);
      }

      expect(
        AutoGifterCore.queryUnifiedCatalog({
          occasion: 'birthday',
          category: 'flowers',
          budget: 'under_30',
        })
      ).toHaveLength(0);
      expect(
        AutoGifterCore.queryUnifiedCatalog({
          occasion: 'birthday',
          category: 'flowers',
          budget: 'under_60',
        })
      ).toHaveLength(0);
      expect(
        AutoGifterCore.queryUnifiedCatalog({
          occasion: 'birthday',
          category: 'flowers',
          budget: '75_plus',
          flowerLimit: 100,
        }).length
      ).toBeGreaterThan(0);
      expect(
        AutoGifterCore.queryUnifiedCatalog({
          occasion: 'birthday',
          category: 'flowers',
          budget: '80_plus',
          flowerLimit: 100,
        }).length
      ).toBeGreaterThan(0);
    });

    it('returns floral presets from getActiveBudgetPresets when only FloristOne is active and restores under_30/under_60 when digital partners activate', () => {
      AutoGifterCore.resetPartnerCredentials();
      const floralOnly = AutoGifterCore.getActiveBudgetPresets({ region: 'US' });
      expect(floralOnly.map((p: any) => p.value)).toEqual([
        'all',
        'under_90',
        '90_to_110',
        '110_plus',
      ]);
      expect(floralOnly.map((p: any) => p.label)).toEqual([
        'All',
        'Under $90',
        '$90-$110',
        '$110+',
      ]);

      const withSelectedLegacy = AutoGifterCore.getActiveBudgetPresets({
        region: 'US',
        activeBudget: 'under_30',
      });
      expect(withSelectedLegacy.map((p: any) => p.value)).toContain('under_30');

      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'preset_gc_1',
      });
      try {
        const withCards = AutoGifterCore.getActiveBudgetPresets({ region: 'US' });
        expect(withCards.map((p: any) => p.value)).toEqual([
          'all',
          'under_30',
          'under_60',
          'under_90',
          '90_to_110',
          '110_plus',
        ]);
        const gasWithCards = AutoGifterCore.getActiveBudgetPresets({
          region: 'US',
          surface: 'gas',
        });
        expect(gasWithCards[0].label).toBe('All Budgets');
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });

    it('orders floral facets by descending count with label tie-breaking and hides unselected zero-count facets across all 21 occasions', () => {
      const catalog = require('../catalog.json') as Record<string, any[]>;
      for (const occ of Object.keys(catalog)) {
        const counts = AutoGifterCore.getCatalogFacetCounts({ occasion: occ });
        const ordered = AutoGifterCore.getOrderedFloralFacetOptions({
          facetCounts: counts,
          activePrefs: null,
        });

        for (const group of [
          ordered.categories,
          ordered.colors,
          ordered.stemTypes,
          ordered.attributes,
        ]) {
          for (let i = 0; i < group.length; i++) {
            expect(group[i].count).toBeGreaterThan(0);
            if (i > 0) {
              const prev = group[i - 1];
              const curr = group[i];
              expect(prev.count).toBeGreaterThanOrEqual(curr.count);
              if (prev.count === curr.count) {
                expect(prev.label.toLowerCase() <= curr.label.toLowerCase()).toBe(true);
              }
            }
          }
        }

        if ((counts.colors.green || 0) > 0) {
          expect(ordered.colors.some((c: any) => c.value === 'green')).toBe(true);
        }
        if ((counts.stemTypes.chrysanthemums || 0) > 0) {
          expect(ordered.stemTypes.some((s: any) => s.value === 'chrysanthemums')).toBe(true);
        }
        if ((counts.stemTypes.plants || 0) > 0) {
          expect(ordered.stemTypes.some((s: any) => s.value === 'plants')).toBe(true);
        }
      }

      const xmasCounts = AutoGifterCore.getCatalogFacetCounts({ occasion: 'christmas' });
      const xmasWithSelected = AutoGifterCore.getOrderedFloralFacetOptions({
        facetCounts: xmasCounts,
        activePrefs: {
          floralCategory: 'balloon',
          colors: ['blue'],
          stemTypes: ['sunflowers'],
          vaseIncluded: true,
          petSafe: false,
        },
      });
      expect(
        xmasWithSelected.categories.some((c: any) => c.value === 'balloon' && c.selected)
      ).toBe(true);
      expect(xmasWithSelected.colors.some((c: any) => c.value === 'blue' && c.selected)).toBe(true);
      expect(
        xmasWithSelected.stemTypes.some((s: any) => s.value === 'sunflowers' && s.selected)
      ).toBe(true);
      expect(
        xmasWithSelected.attributes.some((a: any) => a.value === 'vaseIncluded' && a.selected)
      ).toBe(true);
      expect(xmasWithSelected.attributes.some((a: any) => a.value === 'petSafe')).toBe(false);
    });

    it('aligns buildAffiliateDisclosure across surfaces with active verified partners', () => {
      AutoGifterCore.resetPartnerCredentials();
      for (const variant of ['modal', 'popup', 'gas', 'calendar']) {
        const text = AutoGifterCore.buildAffiliateDisclosure({ variant });
        expect(text).toContain('FloristOne');
        expect(text).not.toContain('Giftcards.com');
        expect(text).not.toContain('Amazon');
        if (variant === 'gas') {
          expect(text).not.toContain('digital gift cards');
        }
      }

      const withCreds = AutoGifterCore.buildAffiliateDisclosure({
        variant: 'gas',
        credentials: {
          GIFTCARDS_COM_AFFILIATE_ID: 'verified_gc_123',
          AMAZON_ASSOCIATES_TAG: 'verified_amz-20',
        },
      });
      expect(withCreds).toContain('FloristOne');
      expect(withCreds).toContain('Giftcards.com');
      expect(withCreds).toContain('Amazon');
      expect(withCreds).toContain('digital gift cards');

      const withGoody = AutoGifterCore.buildAffiliateDisclosure({
        variant: 'gas',
        credentials: {
          GOODY_PARTNER_ID: 'verified_goody_123',
        },
      });
      expect(withGoody).toContain('bouquets or gift links');
      expect(withGoody).toContain('FloristOne');
      expect(withGoody).toContain('Goody');
      expect(withGoody).not.toContain('Goody Gift Link');
      expect(withGoody).not.toContain('digital gift cards');

      const withAllCategories = AutoGifterCore.buildAffiliateDisclosure({
        variant: 'gas',
        credentials: {
          GIFTCARDS_COM_AFFILIATE_ID: 'verified_gc_123',
          GOODY_PARTNER_ID: 'verified_goody_123',
        },
      });
      expect(withAllCategories).toContain('bouquets, gift links, or digital gift cards');
      expect(withAllCategories).toContain('Goody');
      expect(withAllCategories).toContain('Giftcards.com');
      expect(withAllCategories).toContain('FloristOne');
    });

    it('suppresses celebrations matching optional user ignore list in classifyEvent', () => {
      expect(AutoGifterCore.classifyEvent("Sarah's Birthday 🎂").isCelebration).toBe(true);

      // String title array ignore list (case & whitespace insensitive)
      const ignoredByString = AutoGifterCore.classifyEvent("Sarah's Birthday 🎂", '', [
        "  sarah's   birthday 🎂 ",
      ]);
      expect(ignoredByString.isCelebration).toBe(false);
      expect(ignoredByString.celebrationType).toBeNull();
      expect(ignoredByString.confidenceScore).toBe(0);

      // Object entry array matching by normalizedTitle
      const ignoredByObject = AutoGifterCore.classifyEvent("Sarah's Birthday 🎂", '', [
        { id: 'evt-99', title: "Sarah's Birthday 🎂", normalizedTitle: "sarah's birthday 🎂" },
      ]);
      expect(ignoredByObject.isCelebration).toBe(false);

      // Options object matching by recurring base eventId
      const ignoredByEventId = AutoGifterCore.classifyEvent("Mom's Birthday", '', {
        eventId: 'evt_rec_123_20260501',
        ignoreList: [{ id: 'evt_rec_123', title: 'Other Title' }],
      });
      expect(ignoredByEventId.isCelebration).toBe(false);

      // Non-matching ignore list preserves celebration classification
      const notIgnored = AutoGifterCore.classifyEvent("Sarah's Birthday 🎂", '', [
        { id: 'evt-other', title: "David's Anniversary" },
      ]);
      expect(notIgnored.isCelebration).toBe(true);
      expect(notIgnored.celebrationType).toBe('birthday');
    });

    it('handles string/object ignore entries, whitespace normalization, exact/base/prefix recurring eventId matching, mutated arrays, and linear fallback', () => {
      // Whitespace & case normalization for both string and object entries, ignoring falsy/blank entries
      const mixedList: Array<any> = [
        null,
        undefined,
        '',
        '   \t  ',
        42,
        "  SARAH'S\t\t  BIRTHDAY   🎂  ",
        { id: '  evt_obj_exact  ', title: '  Wedding\t Anniversary  💍 ' },
        { id: 'evt_rec_123', normalizedTitle: "  mom's   60th   birthday " },
        'evt_str_base',
      ];

      expect(AutoGifterCore.classifyEvent("Sarah's Birthday 🎂", '', mixedList).isCelebration).toBe(
        false
      );
      expect(
        AutoGifterCore.classifyEvent('Wedding Anniversary 💍', '', mixedList).isCelebration
      ).toBe(false);
      expect(AutoGifterCore.classifyEvent("Mom's 60th Birthday", '', mixedList).isCelebration).toBe(
        false
      );

      // Exact, base, and multi-underscore recurring eventId prefix matching (via both ignoreList and ignoredEvents)
      expect(
        AutoGifterCore.classifyEvent("Alex's Birthday", '', {
          eventId: 'evt_obj_exact',
          ignoreList: mixedList,
        }).isCelebration
      ).toBe(false);
      expect(
        AutoGifterCore.classifyEvent("Alex's Birthday", '', {
          eventId: 'evt_rec_123_20260501',
          ignoredEvents: mixedList,
        }).isCelebration
      ).toBe(false);
      expect(
        AutoGifterCore.classifyEvent("Alex's Birthday", '', {
          eventId: 'evt_str_base_20270101',
          ignoreList: mixedList,
        }).isCelebration
      ).toBe(false);

      // Non-boundary prefix must NOT falsely match (evt_rec_12 !== evt_rec_123)
      expect(
        AutoGifterCore.classifyEvent("Alex's Birthday", '', {
          eventId: 'evt_rec_1234_20260501',
          ignoreList: [{ id: 'evt_rec_123', title: 'Other' }],
        }).isCelebration
      ).toBe(true);

      // Celebration detected from notes with empty title still checks eventId safely
      expect(
        AutoGifterCore.classifyEvent('', "Sarah's Birthday 🎂", {
          eventId: 'evt_rec_123_20260501',
          ignoreList: mixedList,
        }).isCelebration
      ).toBe(false);
      expect(AutoGifterCore.classifyEvent('', "Sarah's Birthday 🎂", mixedList).isCelebration).toBe(
        true
      );

      // Mutated ignore-list array: length change (push/pop) invalidates cached index
      const mutableList: Array<any> = ['Unrelated Event'];
      expect(
        AutoGifterCore.classifyEvent("Sarah's Birthday 🎂", '', mutableList).isCelebration
      ).toBe(true);
      mutableList.push("Sarah's Birthday 🎂");
      expect(
        AutoGifterCore.classifyEvent("Sarah's Birthday 🎂", '', mutableList).isCelebration
      ).toBe(false);
      mutableList.pop();
      expect(
        AutoGifterCore.classifyEvent("Sarah's Birthday 🎂", '', mutableList).isCelebration
      ).toBe(true);

      // Mutated ignore-list array: same-length in-place element replacement invalidates cached index
      const fixedLenList: Array<any> = ['Alpha', 'Beta', 'Gamma'];
      expect(
        AutoGifterCore.classifyEvent("David's Anniversary", '', fixedLenList).isCelebration
      ).toBe(true);
      fixedLenList[0] = "David's Anniversary";
      expect(
        AutoGifterCore.classifyEvent("David's Anniversary", '', fixedLenList).isCelebration
      ).toBe(false);
      fixedLenList[0] = 'Alpha';
      fixedLenList[1] = "David's Anniversary";
      expect(
        AutoGifterCore.classifyEvent("David's Anniversary", '', fixedLenList).isCelebration
      ).toBe(false);
      fixedLenList[1] = 'Beta';
      fixedLenList[2] = "David's Anniversary";
      expect(
        AutoGifterCore.classifyEvent("David's Anniversary", '', fixedLenList).isCelebration
      ).toBe(false);

      // Mutated ignore-list array: same-length in-place object mutation invalidates cached index
      const objList = [{ id: 'id-1', title: 'Other Event' }];
      expect(AutoGifterCore.classifyEvent("Emma's Graduation 🎓", '', objList).isCelebration).toBe(
        true
      );
      objList[0].title = "Emma's Graduation 🎓";
      expect(AutoGifterCore.classifyEvent("Emma's Graduation 🎓", '', objList).isCelebration).toBe(
        false
      );

      // Linear-scan fallback when Set is unavailable produces identical results
      const origSet = global.Set;
      try {
        (global as any).Set = undefined;
        expect(
          AutoGifterCore.classifyEvent("Sarah's Birthday 🎂", '', mixedList).isCelebration
        ).toBe(false);
        expect(
          AutoGifterCore.classifyEvent('Wedding Anniversary 💍', '', mixedList).isCelebration
        ).toBe(false);
        expect(
          AutoGifterCore.classifyEvent("Alex's Birthday", '', {
            eventId: 'evt_rec_123_20260501',
            ignoreList: mixedList,
          }).isCelebration
        ).toBe(false);
        expect(
          AutoGifterCore.classifyEvent("Alex's Birthday", '', {
            eventId: 'evt_str_base_20270101',
            ignoreList: mixedList,
          }).isCelebration
        ).toBe(false);
        expect(AutoGifterCore.classifyEvent("Alex's Birthday", '', mixedList).isCelebration).toBe(
          true
        );
      } finally {
        global.Set = origSet;
      }
    });

    it('exports canonical strict calendar date validation, YYYY-MM-DD parsing, and DST-safe countdown helpers', () => {
      expect(AutoGifterCore.isValidCalendarDate(2026, 3, 8)).toBe(true);
      expect(AutoGifterCore.isValidCalendarDate(2024, 2, 29)).toBe(true);
      expect(AutoGifterCore.isValidCalendarDate(2026, 2, 29)).toBe(false);
      expect(AutoGifterCore.isValidCalendarDate(2026, 2, 30)).toBe(false);
      expect(AutoGifterCore.isValidCalendarDate(2026, 4, 31)).toBe(false);
      expect(AutoGifterCore.isValidCalendarDate(2026, 0, 10)).toBe(false);
      expect(AutoGifterCore.isValidCalendarDate(2026, 13, 1)).toBe(false);
      expect(AutoGifterCore.isValidCalendarDate(NaN, 3, 8)).toBe(false);
      expect(AutoGifterCore.isValidCalendarDate(2026.5, 3, 8)).toBe(false);
      expect(AutoGifterCore.isValidCalendarDate('2026' as any, 3, 8)).toBe(false);

      expect(AutoGifterCore.parseLocalDateString('2026-03-08')).toEqual({
        year: 2026,
        month: 3,
        day: 8,
      });
      expect(AutoGifterCore.parseLocalDateString(' 2024-02-29 ')).toEqual({
        year: 2024,
        month: 2,
        day: 29,
      });
      expect(AutoGifterCore.parseLocalDateString('2026-02-30')).toBeNull();
      expect(AutoGifterCore.parseLocalDateString('not-a-date')).toBeNull();
      expect(AutoGifterCore.parseLocalDateString(null as any)).toBeNull();
      expect(AutoGifterCore.parseLocalDateString(20260308 as any)).toBeNull();

      // Spring-forward DST boundary
      const lateBeforeDst = new Date(2026, 2, 7, 23, 30, 0);
      expect(AutoGifterCore.computeDaysUntilCalendarDate(2026, 3, 7, lateBeforeDst)).toBe(0);
      expect(AutoGifterCore.computeDaysUntilCalendarDate(2026, 3, 8, lateBeforeDst)).toBe(1);
      expect(AutoGifterCore.computeDaysUntilCalendarDate(2026, 3, 9, lateBeforeDst)).toBe(2);
      expect(AutoGifterCore.computeDaysUntilCalendarDate(2026, 2, 30, lateBeforeDst)).toBeNull();

      // Fall-back DST boundary and strict YYYY-MM-DD overflow rejection
      const earlyFallBack = new Date(2026, 10, 1, 0, 15, 0);
      expect(AutoGifterCore.computeDaysUntilLocalDate('2026-11-01', earlyFallBack)).toBe(0);
      expect(AutoGifterCore.computeDaysUntilLocalDate('2026-11-02', earlyFallBack)).toBe(1);
      expect(AutoGifterCore.computeDaysUntilLocalDate('2026-02-30', earlyFallBack)).toBeNull();
      expect(AutoGifterCore.computeDaysUntilLocalDate('not-a-date', earlyFallBack)).toBeNull();
      expect(AutoGifterCore.computeDaysUntilLocalDate('', earlyFallBack)).toBeNull();
    });
  });

  describe('Canonical Recipient Key Normalizer (normalizeRecipientKey)', () => {
    it('maps recipient names to stable lowercase lookup keys', () => {
      expect(typeof AutoGifterCore.normalizeRecipientKey).toBe('function');
      expect(AutoGifterCore.normalizeRecipientKey('  Sarah   Chen  ')).toBe('sarah chen');
      expect(AutoGifterCore.normalizeRecipientKey("Sarah Chen's")).toBe('sarah chen');
      expect(AutoGifterCore.normalizeRecipientKey('Sarah Chen’s')).toBe('sarah chen');
      expect(AutoGifterCore.normalizeRecipientKey('José García')).toBe('jose garcia');
      expect(AutoGifterCore.normalizeRecipientKey('SARAH & DAVID')).toBe('sarah & david');
      expect(AutoGifterCore.normalizeRecipientKey('יום הולדת')).toBe('יום הולדת');
      expect(AutoGifterCore.normalizeRecipientKey('  ...Maya!!  ')).toBe('maya');
      expect(AutoGifterCore.normalizeRecipientKey('')).toBe('');
      expect(AutoGifterCore.normalizeRecipientKey(null as any)).toBe('');
      expect(AutoGifterCore.normalizeRecipientKey(undefined as any)).toBe('');
    });
  });

  describe('Milestone Age Extraction & Ordinal Greetings', () => {
    it('formats ordinals accurately across standard suffixes and teens (1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 30th)', () => {
      expect(AutoGifterCore.formatOrdinal(1)).toBe('1st');
      expect(AutoGifterCore.formatOrdinal(2)).toBe('2nd');
      expect(AutoGifterCore.formatOrdinal(3)).toBe('3rd');
      expect(AutoGifterCore.formatOrdinal(4)).toBe('4th');
      expect(AutoGifterCore.formatOrdinal(11)).toBe('11th');
      expect(AutoGifterCore.formatOrdinal(12)).toBe('12th');
      expect(AutoGifterCore.formatOrdinal(13)).toBe('13th');
      expect(AutoGifterCore.formatOrdinal(21)).toBe('21st');
      expect(AutoGifterCore.formatOrdinal(30)).toBe('30th');
      expect(AutoGifterCore.formatOrdinal(0)).toBe('');
      expect(AutoGifterCore.formatOrdinal(-5)).toBe('');
    });

    it('extracts explicit ordinal ages and turning-age phrases for birthdays and anniversaries', () => {
      const b30 = AutoGifterCore.classifyEvent("Sarah's 30th Birthday 🎂", '', '2026-11-15');
      expect(b30.isCelebration).toBe(true);
      expect(b30.ordinalNumber).toBe(30);
      expect(b30.milestoneNumber).toBe(30);
      expect(b30.milestoneLabel).toBe('30th Birthday');
      expect(b30.isMilestone).toBe(true);

      const b21 = AutoGifterCore.classifyEvent("Liam's 21st Birthday", '', '2026-08-01');
      expect(b21.milestoneNumber).toBe(21);
      expect(b21.milestoneLabel).toBe('21st Birthday');
      expect(b21.isMilestone).toBe(true);

      const b18 = AutoGifterCore.classifyEvent('Maya turning 18 birthday', '', '2026-06-10');
      expect(b18.milestoneNumber).toBe(18);
      expect(b18.milestoneLabel).toBe('18th Birthday');
      expect(b18.isMilestone).toBe(true);

      const b27 = AutoGifterCore.classifyEvent("Alex's 27th Birthday", '', '2026-09-12');
      expect(b27.milestoneNumber).toBe(27);
      expect(b27.milestoneLabel).toBe('27th Birthday');
      expect(b27.isMilestone).toBe(false);

      const a25 = AutoGifterCore.classifyEvent(
        "Mark & Elena's 25th Wedding Anniversary 💍",
        '',
        '2026-11-18'
      );
      expect(a25.milestoneNumber).toBe(25);
      expect(a25.milestoneLabel).toBe('25th Anniversary');
      expect(a25.isMilestone).toBe(true);

      const a1 = AutoGifterCore.classifyEvent("Sam & Jo's 1st Anniversary", '', '2026-04-20');
      expect(a1.milestoneNumber).toBe(1);
      expect(a1.milestoneLabel).toBe('1st Anniversary');
      expect(a1.isMilestone).toBe(true);
    });

    it('computes turning age from bounded birth and start years using eventDate', () => {
      const parenYear = AutoGifterCore.classifyEvent("Sarah's Birthday (1996)", '', '2026-11-15');
      expect(parenYear.originYear).toBe(1996);
      expect(parenYear.milestoneNumber).toBe(30);
      expect(parenYear.milestoneLabel).toBe('30th Birthday');
      expect(parenYear.isMilestone).toBe(true);

      const bornNotes = AutoGifterCore.classifyEvent(
        "David's Birthday",
        'b. 1986 — loves dark chocolate',
        '2026-07-04'
      );
      expect(bornNotes.originYear).toBe(1986);
      expect(bornNotes.milestoneNumber).toBe(40);
      expect(bornNotes.milestoneLabel).toBe('40th Birthday');
      expect(bornNotes.isMilestone).toBe(true);

      const isoBirth = AutoGifterCore.classifyEvent(
        "Nora's Birthday",
        'DOB: 2005-05-10',
        new Date(2026, 4, 10)
      );
      expect(isoBirth.originYear).toBe(2005);
      expect(isoBirth.milestoneNumber).toBe(21);
      expect(isoBirth.milestoneLabel).toBe('21st Birthday');
      expect(isoBirth.isMilestone).toBe(true);

      const annivSince = AutoGifterCore.classifyEvent(
        "Chris & Taylor's Anniversary",
        'Married since 2016',
        { eventDate: '2026-09-10' }
      );
      expect(annivSince.originYear).toBe(2016);
      expect(annivSince.milestoneNumber).toBe(10);
      expect(annivSince.milestoneLabel).toBe('10th Anniversary');
      expect(annivSince.isMilestone).toBe(true);
    });

    it('prefers explicit ordinal over origin year and rejects false-positive dates, addresses, and out-of-bounds years', () => {
      const explicitWins = AutoGifterCore.classifyEvent(
        "Sarah's 30th Birthday (1995)",
        '',
        '2026-11-15'
      );
      expect(explicitWins.ordinalNumber).toBe(30);
      expect(explicitWins.originYear).toBe(1995);
      expect(explicitWins.milestoneNumber).toBe(30);

      const dateOrdinal = AutoGifterCore.classifyEvent(
        "Sarah's Birthday — May 15th",
        'Meet at 5th Ave, Room 2026',
        '2026-05-15'
      );
      expect(dateOrdinal.ordinalNumber).toBeNull();
      expect(dateOrdinal.originYear).toBeNull();
      expect(dateOrdinal.milestoneNumber).toBeNull();
      expect(dateOrdinal.milestoneLabel).toBeNull();
      expect(dateOrdinal.isMilestone).toBe(false);

      const ancientYear = AutoGifterCore.classifyEvent("Sarah's Birthday (1850)", '', '2026-05-15');
      expect(ancientYear.originYear).toBeNull();
      expect(ancientYear.milestoneNumber).toBeNull();

      const futureYear = AutoGifterCore.classifyEvent("Sarah's Birthday (2099)", '', '2026-05-15');
      expect(futureYear.originYear).toBeNull();
      expect(futureYear.milestoneNumber).toBeNull();

      const sameYear = AutoGifterCore.classifyEvent("Sarah's Birthday (2026)", '', '2026-05-15');
      expect(sameYear.milestoneNumber).toBeNull();
    });

    it('interpolates ordinal numbers into generateGreeting across warm, fun, and formal tones and falls back when omitted or invalid', () => {
      const warmBday = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
        milestoneNumber: 30,
      });
      expect(warmBday).toContain('Happy 30th Birthday, Sarah!');

      const funBday = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'fun',
        milestoneNumber: 30,
      });
      expect(funBday).toContain('30th Birthday');

      const formalBday = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'formal',
        milestoneNumber: 30,
      });
      expect(formalBday).toContain('30th Birthday');

      const altVariant = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
        variantIndex: 1,
        milestoneNumber: 30,
      });
      expect(altVariant).toContain('30th');

      const warmAnniv = AutoGifterCore.generateGreeting({
        recipientName: 'Mark & Elena',
        celebrationType: 'anniversary',
        tone: 'warm',
        milestoneNumber: 25,
      });
      expect(warmAnniv).toContain('Happy 25th Anniversary, Mark & Elena!');

      const noAge = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
      });
      const invalidAge = AutoGifterCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        tone: 'warm',
        milestoneNumber: 999,
      });
      expect(invalidAge).toBe(noAge);
      expect(noAge).toContain('Happy Birthday, Sarah!');

      const desc = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        milestoneNumber: 30,
      });
      expect(desc).toContain('Happy 30th Birthday, Sarah!');
    });
  });

  describe('Delivery Postal Code Validation, ZIP Forwarding & Floral Facet Filtering', () => {
    it('validates US 5-digit, US ZIP+4, and Canadian postal codes while flagging unsupported formats', () => {
      const us5 = AutoGifterCore.validateDeliveryPostalCode('10001');
      expect(us5.isSupported).toBe(true);
      expect(us5.country).toBe('US');
      expect(us5.normalized).toBe('10001');

      const us9 = AutoGifterCore.validateDeliveryPostalCode('94107-1234');
      expect(us9.isSupported).toBe(true);
      expect(us9.country).toBe('US');
      expect(us9.normalized).toBe('94107');

      const ca = AutoGifterCore.validateDeliveryPostalCode('m5v3l9');
      expect(ca.isSupported).toBe(true);
      expect(ca.country).toBe('CA');
      expect(ca.normalized).toBe('M5V 3L9');

      const uk = AutoGifterCore.validateDeliveryPostalCode('SW1A 1AA');
      expect(uk.isSupported).toBe(false);
      expect(uk.isEmpty).toBe(false);
      expect(uk.country).toBeNull();
      expect(uk.message).toContain('US & Canada');

      const empty = AutoGifterCore.validateDeliveryPostalCode('   ');
      expect(empty.isEmpty).toBe(true);
      expect(empty.isSupported).toBe(false);
    });

    it('forwards validated US/CA ZIP codes in FloristOne cart URLs while omitting invalid ZIPs and preserving affiliate params', () => {
      const usUrl = AutoGifterCore.getFloristOneCartUrl('B22-5150', {
        surface: 'ext_popup',
        occasion: 'birthday',
        slot: 'slot1',
        deliveryDate: '2026-10-15',
        now: new Date(2026, 9, 1, 10, 0, 0),
        deliveryZip: '10001',
      });
      expect(usUrl).toContain('dcode=B22-5150');
      expect(usUrl).toContain('source_id=aff');
      expect(usUrl).toContain('affiliateid=2026097209');
      expect(usUrl).toContain('sub_id=ext_popup__birthday__slot1');
      expect(usUrl).toContain('delivery_date=2026-10-15');
      expect(usUrl).toContain('zip=10001');

      const caUrl = AutoGifterCore.buildFloristCartUrl('B22-5150', {
        surface: 'ext_modal',
        occasion: 'birthday',
        deliveryZip: 'm5v3l9',
      });
      expect(caUrl).toContain('zip=M5V%203L9');
      expect(caUrl).toContain('affiliateid=2026097209');

      const unsupportedUrl = AutoGifterCore.getFloristOneCartUrl('B22-5150', {
        surface: 'gas_addon',
        occasion: 'birthday',
        deliveryZip: 'SW1A 1AA',
      });
      expect(unsupportedUrl).not.toContain('zip=');
      expect(unsupportedUrl).toContain('affiliateid=2026097209');
    });

    it('filters floral items by active facet selections in queryUnifiedCatalog and returns facetCounts', () => {
      const allBirthday = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        category: 'flowers',
        region: 'US',
        flowerLimit: 20,
      });
      expect(allBirthday.length).toBeGreaterThan(0);
      expect(allBirthday.facetCounts).toBeDefined();
      expect(allBirthday.facetCounts.total).toBeGreaterThan(0);
      expect(allBirthday.facetCounts.floralCategory.bouquet).toBeGreaterThan(0);

      const roseVase = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        category: 'flowers',
        region: 'US',
        stemTypes: ['roses'],
        vaseIncluded: true,
        deliveryZip: '10001',
        flowerLimit: 20,
      });
      expect(roseVase.length).toBeGreaterThan(0);
      roseVase.forEach((item: Record<string, unknown>) => {
        expect(Array.isArray(item.stemTypes)).toBe(true);
        expect((item.stemTypes as string[]).includes('roses')).toBe(true);
        expect(item.vaseIncluded).toBe(true);
        expect(String(item.checkoutUrl)).toContain('zip=10001');
      });

      // Impossible facet combination returns empty array while still exposing facetCounts
      const impossible = AutoGifterCore.queryUnifiedCatalog({
        occasion: 'birthday',
        category: 'flowers',
        region: 'US',
        floralCategory: 'balloon',
        stemTypes: ['sunflowers'],
        vaseIncluded: true,
        petSafe: true,
      });
      expect(impossible).toHaveLength(0);
      expect(impossible.facetCounts).toBeDefined();
    });
  });

  describe('Shared copy helpers (formatReminderSummary & AFFILIATE_DISCLOSURE_HEADING)', () => {
    it('exports canonical AFFILIATE_DISCLOSURE_HEADING constant', () => {
      expect(AutoGifterCore.AFFILIATE_DISCLOSURE_HEADING).toBe(
        'Yearly is free & affiliate-supported'
      );
    });

    it('formats empty, invalid, single, two-day, and multi-day reminder arrays consistently', () => {
      expect(AutoGifterCore.formatReminderSummary([])).toBe('');
      expect(AutoGifterCore.formatReminderSummary(null)).toBe('');
      expect(AutoGifterCore.formatReminderSummary(undefined)).toBe('');
      expect(AutoGifterCore.formatReminderSummary([-1, NaN, '', 'abc', false])).toBe('');
      expect(AutoGifterCore.formatReminderSummary([14])).toBe('14d');
      expect(AutoGifterCore.formatReminderSummary([0])).toBe('0d');
      expect(AutoGifterCore.formatReminderSummary([7, 3])).toBe('7d & 3d');
      expect(AutoGifterCore.formatReminderSummary([14, 3])).toBe('14d & 3d');
      expect(AutoGifterCore.formatReminderSummary([14, 7, 3])).toBe('14d, 7d, 3d');
      expect(AutoGifterCore.formatReminderSummary([14, 14, '3', 3])).toBe('14d & 3d');
    });
  });

  describe('CoreEngine URL builder hardening & FloristOne SKU coverage', () => {
    it('replaces stale sub_id, delivery_date, and zip on stored reorder URLs while preserving dcode and untouched params when omitted', () => {
      const storedUrl =
        'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209&sub_id=ext_popup__birthday__slot1&delivery_date=2026-05-10&zip=10001';

      const refreshed = AutoGifterCore.buildFloristCartUrl(storedUrl, {
        surface: 'ext_popup',
        occasion: 'birthday',
        slot: 'reorder',
        deliveryDate: '2027-05-10',
        deliveryZip: '90210',
        now: new Date('2027-01-15T12:00:00Z'),
      });
      const parsed = new URL(refreshed);
      expect(parsed.protocol).toBe('https:');
      expect(parsed.searchParams.get('dcode')).toBe('B07');
      expect(parsed.searchParams.get('sub_id')).toBe('ext_popup__birthday__reorder');
      expect(parsed.searchParams.get('delivery_date')).toBe('2027-05-10');
      expect(parsed.searchParams.get('zip')).toBe('90210');

      // When caller omits fresh deliveryDate and deliveryZip, stored values stay untouched
      const preserved = AutoGifterCore.buildFloristCartUrl(storedUrl, {
        surface: 'ext_popup',
        occasion: 'birthday',
        slot: 'reorder',
      });
      const parsedPreserved = new URL(preserved);
      expect(parsedPreserved.searchParams.get('dcode')).toBe('B07');
      expect(parsedPreserved.searchParams.get('sub_id')).toBe('ext_popup__birthday__reorder');
      expect(parsedPreserved.searchParams.get('delivery_date')).toBe('2026-05-10');
      expect(parsedPreserved.searchParams.get('zip')).toBe('10001');

      // Unsupported non-US/CA postal codes never overwrite or appear in zip
      const invalidZipUrl = AutoGifterCore.buildFloristCartUrl(
        'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209',
        {
          surface: 'ext_popup',
          occasion: 'birthday',
          slot: 'reorder',
          deliveryZip: 'SW1A 1AA',
        }
      );
      expect(new URL(invalidZipUrl).searchParams.get('zip')).toBeNull();
    });

    it('forwards deliveryDate and deliveryZip through buildGiftUrl, buildPartnerUrl, and buildEnrichedEventDescription', () => {
      const now = new Date('2027-01-15T12:00:00Z');
      const giftUrl = AutoGifterCore.buildGiftUrl(
        'S5253s',
        undefined,
        'ext_popup__birthday__slot1',
        undefined,
        '2026097209',
        'ext_popup',
        {
          deliveryDate: '2027-05-10',
          deliveryZip: '90210',
          now,
        }
      );
      const parsedGift = new URL(giftUrl);
      expect(parsedGift.protocol).toBe('https:');
      expect(parsedGift.searchParams.get('dcode')).toBe('S5253s');
      expect(parsedGift.searchParams.get('delivery_date')).toBe('2027-05-10');
      expect(parsedGift.searchParams.get('zip')).toBe('90210');

      const partnerUrl = AutoGifterCore.buildPartnerUrl('D7-4903', {
        surface: 'ext_popup',
        occasion: 'anniversary',
        slot: 'slot2',
        deliveryDate: '2027-06-15',
        deliveryZip: 'M5V 3L9',
        now,
      });
      const parsedPartner = new URL(partnerUrl);
      expect(parsedPartner.protocol).toBe('https:');
      expect(parsedPartner.searchParams.get('dcode')).toBe('D7-4903');
      expect(parsedPartner.searchParams.get('delivery_date')).toBe('2027-06-15');
      expect(parsedPartner.searchParams.get('zip')).toBe('M5V 3L9');

      const enriched = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Maya',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        surface: 'ext_cal_desc',
        deliveryDate: '2027-07-04',
        deliveryZip: '10001',
        now,
      });
      expect(enriched).toContain('sub_id=ext_cal_desc__birthday__slot1');
      expect(enriched).toContain('sub_id=ext_cal_desc__birthday__slot5');
      expect(enriched).toContain('delivery_date=2027-07-04');
      expect(enriched).toContain('zip=10001');
      // Verify all 5 bestseller cart links include delivery_date and zip
      const cartMatches = enriched.match(/https:\/\/www\.floristone\.com\/cart\.cfm\?[^"]+/g) || [];
      expect(cartMatches).toHaveLength(5);
      cartMatches.forEach((href: string) => {
        const u = new URL(href);
        expect(u.searchParams.get('delivery_date')).toBe('2027-07-04');
        expect(u.searchParams.get('zip')).toBe('10001');
      });
    });

    it('matches 100% of unique SKUs in FloristOneCatalog.csv and shared/catalog.json via isFloristCode, buildGiftUrl, and buildPartnerUrl', () => {
      const fs = require('fs');
      const path = require('path');

      const csvPath = path.resolve(__dirname, '../../FloristOneCatalog.csv');
      const lines = fs
        .readFileSync(csvPath, 'utf8')
        .split(/\r?\n/)
        .filter((l: string) => l.trim().length > 0);
      const parseCsvRow = (row: string): string[] => {
        const out: string[] = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < row.length; i++) {
          const ch = row[i];
          if (ch === '"') {
            if (inQuotes && row[i + 1] === '"') {
              cur += '"';
              i++;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (ch === ',' && !inQuotes) {
            out.push(cur);
            cur = '';
          } else {
            cur += ch;
          }
        }
        out.push(cur);
        return out;
      };
      const header = parseCsvRow(lines[0]);
      const codeIdx = header.findIndex((h) => /^code$/i.test(h.trim()));
      expect(codeIdx).toBeGreaterThanOrEqual(0);
      const csvSkus = Array.from(
        new Set(
          lines
            .slice(1)
            .map((line: string) => (parseCsvRow(line)[codeIdx] || '').trim())
            .filter(Boolean)
        )
      );
      expect(csvSkus.length).toBeGreaterThanOrEqual(242);

      const catalogJson = require('../catalog.json') as Record<string, Array<{ id?: string }>>;
      const jsonSkus = Array.from(
        new Set(
          Object.values(catalogJson)
            .reduce((acc: string[], list) => {
              if (Array.isArray(list)) {
                list.forEach((item) => {
                  if (item && item.id) acc.push(String(item.id).trim());
                });
              }
              return acc;
            }, [])
            .filter(Boolean)
        )
      );
      expect(jsonSkus.length).toBe(102);

      const allSkus = Array.from(new Set([...csvSkus, ...jsonSkus]));
      allSkus.forEach((sku) => {
        expect(AutoGifterCore.isFloristCode(sku)).toBe(true);
        const giftUrl = AutoGifterCore.buildGiftUrl(sku, undefined, 'ext_popup__birthday__slot1');
        expect(giftUrl).toMatch(/^https:\/\/www\.floristone\.com\/cart\.cfm\?/);
        const partnerUrl = AutoGifterCore.buildPartnerUrl(sku, {
          surface: 'ext_popup',
          occasion: 'birthday',
        });
        expect(partnerUrl).toMatch(/^https:\/\/www\.floristone\.com\/cart\.cfm\?/);
      });

      // Non-SKU strings remain rejected
      expect(AutoGifterCore.isFloristCode('amazon')).toBe(false);
      expect(AutoGifterCore.isFloristCode('unknown_brand')).toBe(false);
      expect(AutoGifterCore.isFloristCode('')).toBe(false);
    });
  });

  describe('Lazy Classification Regex Initialization', () => {
    const fs = require('fs');
    const path = require('path');
    const vm = require('vm');
    const coreEngineSrc = fs.readFileSync(path.resolve(__dirname, '../CoreEngine.js'), 'utf8');

    function loadInstrumentedCore() {
      let regExpCalls = 0;
      const OrigRegExp = RegExp;
      const TrackedRegExp = function (...args: any[]) {
        regExpCalls += 1;
        return new (OrigRegExp as any)(...args);
      };
      TrackedRegExp.prototype = OrigRegExp.prototype;

      const sandbox: Record<string, any> = {
        console,
        Date,
        Math,
        Object,
        Array,
        String,
        Number,
        Boolean,
        Error,
        TypeError,
        parseInt,
        parseFloat,
        isNaN,
        isFinite,
        encodeURIComponent,
        decodeURIComponent,
        RegExp: TrackedRegExp,
      };
      sandbox.globalThis = sandbox;
      vm.createContext(sandbox);
      vm.runInContext(coreEngineSrc, sandbox, { filename: 'CoreEngine.js' });

      return {
        core: sandbox.AutoGifterCore,
        getRegExpCalls: () => regExpCalls,
      };
    }

    it('records zero new RegExp() calls during module load and non-classification popup helper calls', () => {
      const { core, getRegExpCalls } = loadInstrumentedCore();
      expect(getRegExpCalls()).toBe(0);

      // Exercise popup / non-classification helpers
      expect(Array.isArray(core.getCatalog())).toBe(true);
      expect(
        core
          .buildPartnerUrl('B07', { surface: 'ext_popup', occasion: 'birthday' })
          .startsWith('https://')
      ).toBe(true);
      expect(core.parseLocalDateString('2026-11-15')).toEqual({ year: 2026, month: 11, day: 15 });
      expect(core.normalizeRecipientKey("Sarah's")).toBe('sarah');
      expect(typeof core.detectUserRegion('en-US')).toBe('string');
      expect(core.formatReminderSummary([7, 1])).toBeTruthy();
      expect(core.resolveOccasionCategory('birthday')).toBe('birthday');
      expect(core.resolveOccasionCategory('milestone', '')).toBe('everyday');

      expect(getRegExpCalls()).toBe(0);

      // First classification call lazily compiles regexes once
      const bday = core.classifyEvent("Sarah's Birthday 🎂");
      expect(bday.isCelebration).toBe(true);
      expect(bday.celebrationType).toBe('birthday');
      expect(bday.recipientName).toBe('Sarah');
      const compiledCount = getRegExpCalls();
      expect(compiledCount).toBeGreaterThan(0);

      // Subsequent calls reuse the cached regexes without recompiling
      const anniv = core.classifyEvent('Wedding Anniversary 💍');
      expect(anniv.isCelebration).toBe(true);
      expect(anniv.celebrationType).toBe('anniversary');
      expect(core.extractRecipientName("Dad's 60th Bday")).toBe('Dad');
      expect(getRegExpCalls()).toBe(compiledCount);
    });

    it('lazily initializes regexes on first direct call to extractRecipientName, extractRecipientNameFromLine, cleanAndValidateName, or milestone resolveOccasionCategory', () => {
      const env1 = loadInstrumentedCore();
      expect(env1.getRegExpCalls()).toBe(0);
      expect(env1.core.extractRecipientName("Sarah's Birthday 🎂")).toBe('Sarah');
      const count1 = env1.getRegExpCalls();
      expect(count1).toBeGreaterThan(0);
      expect(env1.core.extractRecipientName("Mom's Birthday")).toBe('Mom');
      expect(env1.getRegExpCalls()).toBe(count1);

      const env2 = loadInstrumentedCore();
      expect(env2.getRegExpCalls()).toBe(0);
      expect(env2.core.extractRecipientNameFromLine('Birthday for Emma')).toBe('Emma');
      expect(env2.getRegExpCalls()).toBe(count1);

      const env3 = loadInstrumentedCore();
      expect(env3.getRegExpCalls()).toBe(0);
      expect(env3.core.cleanAndValidateName('Sarah')).toBe('Sarah');
      expect(env3.core.cleanAndValidateName('Birthday')).toBeNull();
      expect(env3.getRegExpCalls()).toBe(count1);

      const env4 = loadInstrumentedCore();
      expect(env4.getRegExpCalls()).toBe(0);
      expect(env4.core.resolveOccasionCategory('milestone', 'Sympathy visit for Sarah')).toBe(
        'sympathy'
      );
      expect(env4.core.resolveOccasionCategory('milestone', 'Get well soon John')).toBe('get_well');
      expect(env4.getRegExpCalls()).toBe(count1);
    });
  });
});
