/**
 * Tier 5: Adversarial Coverage Hardening & Cross-Surface Parity (Shipped Modules)
 */
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { setupMockEnvironment } from '../../tests/extension/helpers/domMock';
import { setupGasGlobals, resetGasGlobals } from '../../gas/__tests__/mocks/GasMocks';

setupGasGlobals();

// Load universal engine bundles across all three surfaces
const sharedPath = path.resolve(__dirname, '../CoreEngine.js');
const gasPath = path.resolve(__dirname, '../../gas/CoreEngine.js');
const extPath = path.resolve(__dirname, '../../extension/core/CoreEngine.js');

const sharedCore = require(sharedPath);
const gasCore = require(gasPath);
const extCore = require(extPath);
const Observability = require(path.resolve(__dirname, '../../gas/Observability.js'));

describe('CoreEngine Adversarial Classification & Cross-Surface Parity', () => {
  // ==========================================================================
  // Section 1: Complex Calendar Titles & Adversarial Inputs
  // ==========================================================================
  describe('1. Complex Calendar Titles & Adversarial Inputs', () => {
    describe('1.1 Zero-Width & Invisible Characters', () => {
      it('handles zero-width space (\\u200B) between recipient name and apostrophe', () => {
        const title = "Sarah\u200B's Birthday 🎂";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Sarah');
      });

      it('handles Byte Order Mark / zero-width no-break space (\\uFEFF) at start of title', () => {
        const title = "\uFEFFSarah's Birthday 🎂";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Sarah');
      });

      it('handles zero-width joiner (\\u200D) and non-joiner (\\u200C)', () => {
        const titleZwj = "Sarah\u200D's Birthday 🎂";
        const titleZwnj = "Sarah\u200C's Birthday 🎂";

        expect(sharedCore.classifyEvent(titleZwj).recipientName).toBe('Sarah');
        expect(sharedCore.classifyEvent(titleZwnj).recipientName).toBe('Sarah');
      });

      it('handles zero-width characters embedded in couple names', () => {
        const title = "Dave\u200B & \u200BAlice's Wedding Anniversary 💍";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('anniversary');
        expect(coreRes.recipientName).toBe('Dave & Alice');
      });
    });

    describe('1.2 Emojis Mixed with Punctuation & Bracketed Tags', () => {
      it('extracts name from bracketed tag with multiple emojis: "🎉✨ [VIP] Sarah\'s 30th Birthday Party!!! 🎂🥂"', () => {
        const title = "🎉✨ [VIP] Sarah's 30th Birthday Party!!! 🎂🥂";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Sarah');
      });

      it('extracts couple name from asterisk-wrapped title: "*** Dave & Alice\'s 10th Wedding Anniversary 💍 ***"', () => {
        const title = "*** Dave & Alice's 10th Wedding Anniversary 💍 ***";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('anniversary');
        expect(coreRes.recipientName).toBe('Dave & Alice');
      });

      it('extracts name from tilde/star decorated title: "~*~ Maya\'s Bday ~*~ 🎈"', () => {
        const title = "~*~ Maya's Bday ~*~ 🎈";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Maya');
      });

      it('extracts name from "Happy Birthday, Carlos! 🎂🎉" pattern', () => {
        const title = '🎁 Happy Birthday, Carlos! 🎂🎉';
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Carlos');
      });

      it('extracts name from baby shower milestone: "✨ Special: Emma\'s Baby Shower! 👶🍼"', () => {
        const title = "✨ Special: Emma's Baby Shower! 👶🍼";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.recipientName).toBe('Emma');
      });
    });

    describe('1.3 Multi-Line Notes & Secondary Descriptions', () => {
      it('extracts name from multi-line notes when title is generic: "Surprise Celebration 🎉"', () => {
        const title = 'Surprise Celebration 🎉';
        const notes = 'Birthday for Alexander\nBring cake and drinks\nBudget $50';

        const coreRes = sharedCore.classifyEvent(title, notes);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Alexander');
      });

      it('extracts couple name from bulleted multi-line notes: "Celebration Dinner"', () => {
        const title = 'Celebration Dinner';
        const notes =
          "Notes:\n- Celebrating Dave & Alice's 10th Anniversary 💍\n- Dinner starts at 7pm\n- Table reserved for 8";

        const coreRes = sharedCore.classifyEvent(title, notes);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('anniversary');
        expect(coreRes.recipientName).toBe('Dave & Alice');
      });

      it('extracts graduation milestone from multi-line notes', () => {
        const title = 'Milestone Party';
        const notes = 'Graduation for Sophia\nLocation: University Quad\nWear graduation cap!';

        const coreRes = sharedCore.classifyEvent(title, notes);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('milestone');
        expect(coreRes.recipientName).toBe('Sophia');
      });
    });

    describe('1.4 Multiple Recipient Candidates & Complex Phrasing', () => {
      it('extracts couple names with "and": "Sarah and Michael\'s Wedding Anniversary 💍"', () => {
        const title = "Sarah and Michael's Wedding Anniversary 💍";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('anniversary');
        expect(coreRes.recipientName).toBe('Sarah and Michael');
      });

      it('extracts joint celebration names: "Birthday for Lucas and Olivia 🎂"', () => {
        const title = 'Birthday for Lucas and Olivia 🎂';
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Lucas and Olivia');
      });

      it('extracts celebrant while ignoring organizer parenthetical: "Birthday celebration for Maya (Organized by John)"', () => {
        const title = 'Birthday celebration for Maya (Organized by John)';
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Maya');
      });

      it('extracts joint recipients from delimiter syntax: "Graduation: Alex & Sam 🎓"', () => {
        const title = 'Graduation: Alex & Sam 🎓';
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('milestone');
        expect(coreRes.recipientName).toBe('Alex & Sam');
      });
    });

    describe('1.5 Negative Rejection Under Adversarial Noise', () => {
      const noisyNegatives = [
        '*** Team Standup ***',
        'Doctor Appointment \u200B - Dr. Day',
        'Dental Checkup [URGENT] 9:00 AM',
        '1:1 with Alex\nNotes: Quarterly performance review',
        'All-Hands Strategy Meeting (Room 402)',
        'Sprint Planning & Retrospective',
        'Morning Gym Workout - Leg Day',
      ];

      noisyNegatives.forEach((title) => {
        it(`strictly rejects noisy negative event: "${title.replace(/\n.*/, '...')}"`, () => {
          const coreRes = sharedCore.classifyEvent(title);
          expect(coreRes.isCelebration).toBe(false);
          expect(coreRes.recipientName).toBeNull();
        });
      });
    });
  });

  // ==========================================================================
  // Section 2: Cross-Surface Parity Verification
  // ==========================================================================
  describe('2. Cross-Surface Parity Verification (shared vs gas vs extension)', () => {
    it('2.1: shared/CoreEngine.js, gas/CoreEngine.js, and extension/core/CoreEngine.js are byte-identical', () => {
      const sharedContent = fs.readFileSync(sharedPath, 'utf8');
      const gasContent = fs.readFileSync(gasPath, 'utf8');
      const extContent = fs.readFileSync(extPath, 'utf8');

      // Byte-for-byte exact comparison
      expect(gasContent).toBe(sharedContent);
      expect(extContent).toBe(sharedContent);

      // SHA-256 hash comparison
      const hashShared = crypto.createHash('sha256').update(sharedContent).digest('hex');
      const hashGas = crypto.createHash('sha256').update(gasContent).digest('hex');
      const hashExt = crypto.createHash('sha256').update(extContent).digest('hex');

      expect(hashGas).toBe(hashShared);
      expect(hashExt).toBe(hashShared);
    });

    it('2.2: all 3 engine instances produce bit-identical classification across all 16 categories, multilingual keywords, emojis, and routine meetings', () => {
      const testScenarios: Array<{ title: string; notes?: string; expectedType?: string | null }> =
        [
          // All 16 celebration categories
          { title: "Sarah's Birthday 🎂", expectedType: 'birthday' },
          { title: 'Wedding Anniversary 💍', expectedType: 'anniversary' },
          { title: "Valentine's Day Dinner", expectedType: 'valentines' },
          { title: "Mother's Day Brunch", expectedType: 'mothers_day' },
          { title: "Father's Day BBQ", expectedType: 'fathers_day' },
          { title: 'Christmas Eve Family Dinner', expectedType: 'christmas' },
          { title: 'Thanksgiving Dinner', expectedType: 'thanksgiving' },
          { title: 'Easter Sunday Brunch', expectedType: 'easter' },
          { title: 'Halloween Costume Party', expectedType: 'halloween' },
          { title: '4th of July Fireworks', expectedType: 'independence_day' },
          { title: "New Year's Eve Toast", expectedType: 'new_year' },
          { title: "International Women's Day", expectedType: 'womens_day' },
          { title: 'Grandparents Day Visit', expectedType: 'grandparents_day' },
          { title: "Boss's Day Appreciation Lunch", expectedType: 'boss_day' },
          { title: 'Hanukkah First Night', expectedType: 'hanukkah' },
          { title: "Emma's Graduation Party 🎓", expectedType: 'milestone' },
          // Multilingual keywords (Hebrew, Spanish, French, German, Italian)
          { title: 'יום הולדת לשי בוש', expectedType: 'birthday' },
          { title: 'יום נישואין לדנה ויוסי', expectedType: 'anniversary' },
          { title: 'חג ההודיה', expectedType: 'thanksgiving' },
          { title: 'ראש השנה', expectedType: 'new_year' },
          { title: 'Cumpleaños de Valentina 🎂', expectedType: 'birthday' },
          { title: 'Día de San Valentín', expectedType: 'valentines' },
          { title: 'Día de la Madre', expectedType: 'mothers_day' },
          { title: 'Día del Padre', expectedType: 'fathers_day' },
          { title: 'Año Nuevo', expectedType: 'new_year' },
          { title: 'Anniversaire de Luc', expectedType: 'birthday' },
          { title: 'Geburtstag von Anna', expectedType: 'birthday' },
          { title: 'Jubiläum 10 Jahre', expectedType: 'anniversary' },
          { title: 'Compleanno di Marco', expectedType: 'birthday' },
          // Emoji-only triggers
          { title: 'Surprise evening 🎈', expectedType: 'birthday' },
          { title: 'Date night 💖', expectedType: 'valentines' },
          { title: 'Winter gathering 🎄', expectedType: 'christmas' },
          { title: 'Light candles 🕎', expectedType: 'hanukkah' },
          // Complex titles & notes
          { title: "Zoë's Birthday 🎂", expectedType: 'birthday' },
          { title: "José's Bday 🎉", expectedType: 'birthday' },
          { title: "🎉✨ [VIP] Sarah's 30th Birthday Party!!! 🎂🥂", expectedType: 'birthday' },
          { title: "Dave & Alice's 10th Wedding Anniversary 💍", expectedType: 'anniversary' },
          { title: 'Birthday for Lucas and Olivia 🎂', expectedType: 'birthday' },
          {
            title: 'Surprise Celebration 🎉',
            notes: 'Birthday for Alexander\nBring cake',
            expectedType: 'birthday',
          },
          { title: "D'Angelo's Birthday Party 🎂", expectedType: 'birthday' },
          // Routine meetings
          { title: 'Team Standup', notes: 'Review sprint tasks', expectedType: null },
          { title: 'Doctor Appointment', notes: 'Annual checkup at 10am', expectedType: null },
          {
            title: 'Q4 Architecture Review',
            notes: 'Zoom link: https://zoom.us/j/123456',
            expectedType: null,
          },
        ];

      testScenarios.forEach((scenario) => {
        const resShared = sharedCore.classifyEvent(scenario.title, scenario.notes);
        const resGas = gasCore.classifyEvent(scenario.title, scenario.notes);
        const resExt = extCore.classifyEvent(scenario.title, scenario.notes);

        expect(resShared.celebrationType).toBe(scenario.expectedType);
        expect(resGas).toEqual(resShared);
        expect(resExt).toEqual(resShared);
      });
    });

    it('2.3: all 3 engine instances return identical catalogs and build identical affiliate URLs', () => {
      const catShared = sharedCore.getCatalog();
      const catGas = gasCore.getCatalog();
      const catExt = extCore.getCatalog();

      expect(catGas).toEqual(catShared);
      expect(catExt).toEqual(catShared);

      // Check URL generation for each brand and standard amount
      const amounts = [15, 25, 50, 100];
      const brands = ['starbucks', 'doordash', 'amazon', 'target'];

      for (const brandId of brands) {
        for (const amt of amounts) {
          const urlShared = sharedCore.buildGiftUrl(brandId, amt, 'test_sub', 'Sarah');
          const urlGas = gasCore.buildGiftUrl(brandId, amt, 'test_sub', 'Sarah');
          const urlExt = extCore.buildGiftUrl(brandId, amt, 'test_sub', 'Sarah');

          expect(urlGas).toBe(urlShared);
          expect(urlExt).toBe(urlShared);
        }
      }
    });

    it('2.4: all 3 engine instances produce bit-identical greetings and WhatsApp share links', () => {
      const options = {
        recipientName: 'Sarah',
        celebrationType: 'birthday' as const,
        tone: 'warm' as const,
      };

      const greetShared = sharedCore.generateGreeting(options);
      const greetGas = gasCore.generateGreeting(options);
      const greetExt = extCore.generateGreeting(options);

      expect(greetGas).toBe(greetShared);
      expect(greetExt).toBe(greetShared);

      const giftLink = sharedCore.buildGiftUrl('starbucks', 25, 'demo', 'Sarah');
      const waShared = sharedCore.buildWhatsAppShareUrl({ greeting: greetShared, giftLink });
      const waGas = sharedCore.buildWhatsAppShareUrl({ greeting: greetGas, giftLink });
      const waExt = sharedCore.buildWhatsAppShareUrl({ greeting: greetExt, giftLink });

      expect(waGas).toBe(waShared);
      expect(waExt).toBe(waShared);
    });

    it('2.5: milestone age extraction and ordinal greeting interpolation match identically across shared, gas, and extension', () => {
      const cases = [
        { title: "Sarah's 30th Birthday 🎂", notes: '', eventDate: '2026-11-15' },
        { title: "David's Birthday (1986)", notes: '', eventDate: '2026-07-04' },
        { title: "Mark & Elena's Anniversary", notes: 'since 2001', eventDate: '2026-11-18' },
        { title: "Sarah's Birthday — May 15th", notes: '5th Ave', eventDate: '2026-05-15' },
      ];

      for (const tc of cases) {
        const resShared = sharedCore.classifyEvent(tc.title, tc.notes, tc.eventDate);
        const resGas = gasCore.classifyEvent(tc.title, tc.notes, tc.eventDate);
        const resExt = extCore.classifyEvent(tc.title, tc.notes, tc.eventDate);

        expect(resGas).toEqual(resShared);
        expect(resExt).toEqual(resShared);

        const greetOpts = {
          recipientName: resShared.recipientName || 'Friend',
          celebrationType: resShared.celebrationType || 'birthday',
          tone: 'warm',
          milestoneNumber: resShared.milestoneNumber || undefined,
        };
        expect(gasCore.generateGreeting(greetOpts)).toBe(sharedCore.generateGreeting(greetOpts));
        expect(extCore.generateGreeting(greetOpts)).toBe(sharedCore.generateGreeting(greetOpts));
      }
    });
  });
  // ==========================================================================
  // Section 3: Cross-Surface Encoding & Webhook Hardening (Shipped Code)
  // ==========================================================================
  describe('3. Cross-Surface Encoding & Webhook Hardening (Shipped Code)', () => {
    beforeEach(() => {
      jest.resetModules();
      resetGasGlobals();
      setupMockEnvironment();
      (global as any).AutoGifterCore = extCore;
    });

    it('safely encodes special characters and apostrophes in WhatsApp URLs without corrupting query parameters', () => {
      const content = require('../../extension/content/content.js');
      const modal = content.openGiftModal({
        recipientName: "D'Angelo",
        celebrationType: 'birthday',
        rawTitle: "D'Angelo's Birthday Party 🎂",
      });

      const waHref = modal.querySelector('.autogifter-btn-whatsapp')?.getAttribute('href') || '';
      expect(waHref.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
      expect(decodeURIComponent(waHref)).toContain("D'Angelo");
      content.closeGiftModal();
    });

    it('Observability does not expose external webhook dispatchers or allowlists (Cloud Logging only)', () => {
      expect(Observability.isAllowedWebhookUrl).toBeUndefined();
      expect(Observability.validateWebhookUrl).toBeUndefined();
      expect(Observability.sendWebhookAlert).toBeUndefined();
      expect(Observability.sendTestAlert).toBeUndefined();
      expect(typeof Observability.log).toBe('function');
      expect(typeof Observability.measure).toBe('function');
    });
  });
});
