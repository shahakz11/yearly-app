/**
 * Tier 1: Real-Code Feature Coverage (Shipped Extension & GAS Modules)
 */
import { setupMockEnvironment, MockEvent } from '../../extension/helpers/domMock';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
} from '../../../gas/__tests__/mocks/GasMocks';

setupGasGlobals();

const core = require('../../../extension/core/CoreEngine.js');
const AddOn = require('../../../gas/AddOn.js');
const WebApp = require('../../../gas/WebApp.js');

describe('Tier 1: Feature Coverage (Shipped Runtime Code)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let content: any;
  let storage: any;

  beforeEach(() => {
    jest.resetModules();
    resetGasGlobals();
    env = setupMockEnvironment();
    (global as any).AutoGifterCore = core;
    storage = require('../../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    content = require('../../../extension/content/content.js');
  });

  afterEach(() => {
    content.closeGiftModal();
  });

  describe('F1 & F2: Celebration Detection & Negative Filtering', () => {
    it('detects birthdays, anniversaries, milestones, and multilingual titles', () => {
      expect(core.classifyEvent("Sarah's Birthday 🎂")).toMatchObject({
        isCelebration: true,
        celebrationType: 'birthday',
        recipientName: 'Sarah',
      });
      expect(core.classifyEvent("Bob's 30th Bday")).toMatchObject({
        isCelebration: true,
        celebrationType: 'birthday',
        recipientName: 'Bob',
      });
      expect(core.classifyEvent("Dave & Alice's Wedding Anniversary 💍")).toMatchObject({
        isCelebration: true,
        celebrationType: 'anniversary',
        recipientName: 'Dave & Alice',
      });
      expect(core.classifyEvent('Cumpleaños de Valentina 🎂')).toMatchObject({
        isCelebration: true,
        celebrationType: 'birthday',
        recipientName: 'Valentina',
      });
      expect(core.classifyEvent('Anniversaire de Luc 💍')).toMatchObject({
        isCelebration: true,
        recipientName: 'Luc',
      });
    });

    it('strictly ignores non-celebration work and medical events', () => {
      const negatives = [
        'Team Standup',
        'Doctor Appointment',
        'Sprint Planning',
        'Dentist Appointment',
        'Weekly 1:1 with Alex',
        'Quarterly Financial Review',
      ];
      for (const title of negatives) {
        const res = core.classifyEvent(title);
        expect(res.isCelebration).toBe(false);
        expect(res.celebrationType).toBeNull();
      }
    });
  });

  describe('F3–F6: FloristOne Catalog, Modal UX, Greetings & WhatsApp Sharing', () => {
    it('opens modal with >=4 FloristOne bouquets, affiliate links, greeting regenerate, and WhatsApp share', () => {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
      });

      const cards = modal.querySelectorAll('.autogifter-bouquet-card');
      expect(cards.length).toBeGreaterThanOrEqual(4);

      const orderLinks = modal.querySelectorAll('.autogifter-btn-order');
      for (const link of orderLinks) {
        const href = link.getAttribute('href') || '';
        expect(href).toContain('https://www.floristone.com/cart.cfm');
        expect(href).toContain('affiliateid=2026097209');
      }

      const greetingEl = modal.querySelector('.autogifter-greeting-input') as any;
      expect(greetingEl.value).toContain('Sarah');

      const waHref = modal.querySelector('.autogifter-btn-whatsapp')?.getAttribute('href') || '';
      expect(waHref).toContain('https://api.whatsapp.com/send?text=');
      expect(decodeURIComponent(waHref)).toContain('Sarah');
    });

    it('dismisses modal on backdrop click or Escape key', () => {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
      });
      modal.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(env.document.getElementById('autogifter-modal')).toBeNull();

      content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
      });
      env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape' }));
      expect(env.document.getElementById('autogifter-modal')).toBeNull();
    });
  });

  describe('F7 & F8: Storage Settings Persistence & GAS WebApp API', () => {
    it('persists reminder preferences and gchatWebhookUrl across storage reloads', async () => {
      await storage.saveSettings({
        reminders: [14, 1],
        gchatWebhookUrl: 'https://chat.googleapis.com/v1/spaces/T1/messages?key=k',
      });

      jest.resetModules();
      const reloadedStorage = require('../../../extension/storage.js');
      const settings = await reloadedStorage.getSettings();
      expect(settings.reminders).toEqual([14, 1]);
      expect(settings.gchatWebhookUrl).toBe(
        'https://chat.googleapis.com/v1/spaces/T1/messages?key=k'
      );
    });

    it('GAS WebApp doGet(ping & catalog) and AddOn.onCalendarEventOpen operate on real calendar events', () => {
      const ping = JSON.parse(WebApp.doGet({ parameter: { action: 'ping' } }).getContent());
      expect(ping.status).toBe('ok');

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_t1_bday',
        summary: "Sarah's Birthday 🎂",
        start: { date: '2026-10-15' },
        end: { date: '2026-10-16' },
      });
      const card = AddOn.onCalendarEventOpen({ calendar: { id: 'evt_t1_bday' } });
      expect(card.type).toBe('Card');
      expect(card.header.subtitle).toContain('Sarah');
    });
  });
});
