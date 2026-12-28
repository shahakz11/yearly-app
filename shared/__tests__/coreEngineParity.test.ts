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
        const title = "🎁 Happy Birthday, Carlos! 🎂🎉";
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
        const title = "Surprise Celebration 🎉";
        const notes = "Birthday for Alexander\nBring cake and drinks\nBudget $50";

        const coreRes = sharedCore.classifyEvent(title, notes);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Alexander');
      });

      it('extracts couple name from bulleted multi-line notes: "Celebration Dinner"', () => {
        const title = "Celebration Dinner";
        const notes = "Notes:\n- Celebrating Dave & Alice's 10th Anniversary 💍\n- Dinner starts at 7pm\n- Table reserved for 8";

        const coreRes = sharedCore.classifyEvent(title, notes);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('anniversary');
        expect(coreRes.recipientName).toBe('Dave & Alice');
      });

      it('extracts graduation milestone from multi-line notes', () => {
        const title = "Milestone Party";
        const notes = "Graduation for Sophia\nLocation: University Quad\nWear graduation cap!";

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
        const title = "Birthday for Lucas and Olivia 🎂";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Lucas and Olivia');
      });

      it('extracts celebrant while ignoring organizer parenthetical: "Birthday celebration for Maya (Organized by John)"', () => {
        const title = "Birthday celebration for Maya (Organized by John)";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('birthday');
        expect(coreRes.recipientName).toBe('Maya');
      });

      it('extracts joint recipients from delimiter syntax: "Graduation: Alex & Sam 🎓"', () => {
        const title = "Graduation: Alex & Sam 🎓";
        const coreRes = sharedCore.classifyEvent(title);
        expect(coreRes.isCelebration).toBe(true);
        expect(coreRes.celebrationType).toBe('milestone');
        expect(coreRes.recipientName).toBe('Alex & Sam');
      });
    });

    describe('1.5 Negative Rejection Under Adversarial Noise', () => {
      const noisyNegatives = [
        "*** Team Standup ***",
        "Doctor Appointment \u200B - Dr. Day",
        "Dental Checkup [URGENT] 9:00 AM",
        "1:1 with Alex\nNotes: Quarterly performance review",
        "All-Hands Strategy Meeting (Room 402)",
        "Sprint Planning & Retrospective",
        "Morning Gym Workout - Leg Day",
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

    it('2.2: all 3 engine instances produce bit-identical classification across a test matrix', () => {
      const testScenarios: Array<{ title: string; notes?: string }> = [
        { title: "Sarah's Birthday 🎂" },
        { title: "Wedding Anniversary 💍" },
        { title: "Team Standup" },
        { title: "Doctor Appointment" },
        { title: "Zoë's Birthday 🎂" },
        { title: "José's Bday 🎉" },
        { title: "🎉✨ [VIP] Sarah's 30th Birthday Party!!! 🎂🥂" },
        { title: "Dave & Alice's 10th Wedding Anniversary 💍" },
        { title: "Birthday for Lucas and Olivia 🎂" },
        { title: "Surprise Celebration 🎉", notes: "Birthday for Alexander\nBring cake" },
        { title: 'Cumpleaños de Valentina 🎂' },
        { title: 'Anniversaire de Luc 💍' },
        { title: "D'Angelo's Birthday Party 🎂" },
      ];

      testScenarios.forEach((scenario) => {
        const resShared = sharedCore.classifyEvent(scenario.title, scenario.notes);
        const resGas = gasCore.classifyEvent(scenario.title, scenario.notes);
        const resExt = extCore.classifyEvent(scenario.title, scenario.notes);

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

    it('Observability.isAllowedWebhookUrl rejects untrusted domains and allows manifest-whitelisted hosts', () => {
      expect(Observability.isAllowedWebhookUrl('https://chat.googleapis.com/v1/spaces/x/messages')).toBe(true);
      expect(Observability.isAllowedWebhookUrl('https://hooks.slack.com/services/T/B/X')).toBe(true);
      expect(Observability.isAllowedWebhookUrl('https://discord.com/api/webhooks/1/a')).toBe(true);
      expect(Observability.isAllowedWebhookUrl('https://ntfy.sh/yearly-alerts')).toBe(true);
      expect(Observability.isAllowedWebhookUrl('https://evil.example.com/steal')).toBe(false);
      expect(Observability.isAllowedWebhookUrl('javascript:alert(1)')).toBe(false);
    });
  });
});
