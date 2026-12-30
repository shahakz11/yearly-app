/**
 * Yearly Master E2E Integration Suite (Shipped Runtime Modules)
 * Executes real shipped extension/ and gas/ modules without synthetic simulators.
 */
import * as fs from 'fs';
import * as path from 'path';
import { setupMockEnvironment, MockEvent } from '../../extension/helpers/domMock';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
} from '../../../gas/__tests__/mocks/GasMocks';

setupGasGlobals();

const extCore = require('../../../extension/core/CoreEngine.js');
const gasCore = require('../../../gas/CoreEngine.js');
const AddOn = require('../../../gas/AddOn.js');
const shippedManifest = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../extension/manifest.json'), 'utf8')
);
const shippedGasManifest = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../gas/appsscript.json'), 'utf8')
);

describe('Yearly: Master E2E Acceptance Suite (Shipped Extension & GAS Code)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let content: any;
  let storage: any;
  let background: any;

  beforeEach(() => {
    jest.resetModules();
    resetGasGlobals();
    env = setupMockEnvironment();
    (global as any).AutoGifterCore = extCore;
    storage = require('../../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    content = require('../../../extension/content/content.js');
    background = require('../../../extension/background.js');
  });

  afterEach(() => {
    content.closeGiftModal();
    delete (global as any).fetch;
  });

  describe('Acceptance Criterion 1: Event Detection (Shipped CoreEngine)', () => {
    it('AC1.1: "Sarah\'s Birthday 🎂" is identified as birthday with recipient "Sarah"', () => {
      const res = extCore.classifyEvent("Sarah's Birthday 🎂");
      expect(res.isCelebration).toBe(true);
      expect(res.celebrationType).toBe('birthday');
      expect(res.recipientName).toBe('Sarah');
    });

    it('AC1.2: "Wedding Anniversary 💍" is identified as anniversary across extension and GAS CoreEngine', () => {
      const extRes = extCore.classifyEvent('Wedding Anniversary 💍');
      const gasRes = gasCore.classifyEvent('Wedding Anniversary 💍');
      expect(extRes.isCelebration).toBe(true);
      expect(extRes.celebrationType).toBe('anniversary');
      expect(gasRes.celebrationType).toBe('anniversary');
    });

    it('AC1.3: Non-celebration events ("Team Standup", "Doctor Appointment") are strictly not flagged', () => {
      const standup = extCore.classifyEvent('Team Standup');
      const doctor = extCore.classifyEvent('Doctor Appointment');

      expect(standup.isCelebration).toBe(false);
      expect(standup.recipientName).toBeNull();
      expect(doctor.isCelebration).toBe(false);
      expect(doctor.recipientName).toBeNull();
    });
  });

  describe('Acceptance Criterion 2: Workspace Add-on (Shipped GAS Modules)', () => {
    it('AC2.1: Opening detected birthday event renders FloristOne bouquets, greeting, and WhatsApp share URL', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_ac2_sarah',
        summary: "Sarah's Birthday 🎂",
        start: { date: '2026-10-15' },
        end: { date: '2026-10-16' },
      });

      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_ac2_sarah' },
      });
      expect(card.type).toBe('Card');
      expect(card.header.subtitle).toContain("Sarah's Celebration");

      const bestsellers = gasCore.getBestsellers('birthday', 4);
      expect(bestsellers.length).toBeGreaterThanOrEqual(4);
      expect(bestsellers[0].cartUrl).toContain('affiliateid=2026097209');

      const greeting = gasCore.generateGreeting({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
      });
      const whatsAppUrl = gasCore.buildWhatsAppShareUrl({
        greeting,
        giftLink: bestsellers[0].cartUrl,
      });
      expect(whatsAppUrl).toContain('https://api.whatsapp.com/send?text=');
      expect(decodeURIComponent(whatsAppUrl)).toContain('Sarah');
    });

    it('AC2.2: GAS manifest declares least-privilege OAuth scopes including calendarlist.readonly and omits unused external_request/urlFetchWhitelist', () => {
      expect(shippedGasManifest.runtimeVersion).toBe('V8');
      expect(shippedGasManifest.oauthScopes).toContain(
        'https://www.googleapis.com/auth/calendar.events'
      );
      expect(shippedGasManifest.oauthScopes).toContain(
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
      );
      expect(shippedGasManifest.oauthScopes).not.toContain(
        'https://www.googleapis.com/auth/script.external_request'
      );
      expect(shippedGasManifest.urlFetchWhitelist).toBeUndefined();
    });

    it('AC2.3: Weekly trigger enriches upcoming celebration events with FloristOne links and daytime reminders', () => {
      const future = new Date(Date.now() + 4 * 86400000);
      const dateStr = future.toISOString().split('T')[0];
      const nextStr = new Date(future.getTime() + 86400000).toISOString().split('T')[0];

      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_ac2_trigger',
        summary: "Daniel's Birthday 🎂",
        start: { date: dateStr },
        end: { date: nextStr },
      });

      AddOn.saveAutoEnrichOnSyncEnabled(true);
      AddOn.autoSyncWeeklyTrigger();
      expect(evt.description).toContain('FloristOne Flower Delivery');
      expect(evt.reminders?.overrides?.length).toBe(2);
    });
  });

  describe('Acceptance Criterion 3: Chrome Extension (Shipped Extension Modules)', () => {
    it('AC3.1: Shipped extension/manifest.json is MV3 with storage, identity, alarms, and Calendar host permissions', () => {
      expect(shippedManifest.manifest_version).toBe(3);
      expect(shippedManifest.permissions).toEqual(
        expect.arrayContaining(['storage', 'identity', 'alarms'])
      );
      expect(shippedManifest.host_permissions).toContain('https://calendar.google.com/*');
    });

    it('AC3.2: 🎁 badge is injected onto detected celebration event chip and opens dismissible modal', () => {
      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventid', 'chip-ac');
      chip.setAttribute('aria-label', "Sarah's Birthday 🎂, All day");
      const span = env.document.createElement('span');
      span.textContent = "Sarah's Birthday 🎂";
      chip.appendChild(span);
      env.document.body.appendChild(chip);

      const injected = content.scanAndInjectBadges(env.document.body);
      expect(injected).toBe(1);

      const badge = env.document.body.querySelector('button[data-autogifter-for="chip-ac"]');
      expect(badge).not.toBeNull();
      expect(badge?.textContent).toBe('🎁');

      badge?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const modalHost = env.document.getElementById('autogifter-modal-host');
      const modal = modalHost?.shadowRoot?.getElementById('autogifter-modal') || null;
      expect(modal).not.toBeNull();
      expect(modal?.textContent).toContain('Sarah');

      // Escape key closes modal cleanly
      env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape' }));
      expect(env.document.getElementById('autogifter-modal-host')).toBeNull();
    });

    it('AC3.3: Background service worker syncs Calendar API events and updates action badge', async () => {
      const soon = new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0];
      (global as any).fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
        if (opts?.method === 'PATCH')
          return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
        if (url.includes('/calendarList')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ items: [{ id: 'primary' }] }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ id: 'evt-bg-1', summary: "Sarah's Birthday 🎂", start: { date: soon } }],
          }),
        });
      });

      const res = await background.performBackgroundSync({ interactive: false });
      expect(res.ok).toBe(true);
      expect(env.chrome.action._badgeText).toBe('1');
    });
  });

  describe('Acceptance Criterion 4: End-to-End Flow (< 60 Seconds)', () => {
    it('AC4.1: Full Calendar -> Badge -> Modal -> FloristOne/WhatsApp -> GAS Add-on flow executes in < 1s', async () => {
      const t0 = Date.now();

      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventid', 'sarah-chip');
      chip.setAttribute('aria-label', "Sarah's Birthday 🎂");
      env.document.body.appendChild(chip);

      content.scanAndInjectBadges(env.document.body);
      const badge = env.document.body.querySelector('button[data-autogifter-for="sarah-chip"]');
      expect(badge).not.toBeNull();

      badge?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const modalHost = env.document.getElementById('autogifter-modal-host');
      const modal = modalHost?.shadowRoot?.getElementById('autogifter-modal');
      const waLink = modal?.querySelector('.autogifter-btn-whatsapp');
      const waHref = waLink?.getAttribute('href') || '';
      expect(waHref).toContain('https://api.whatsapp.com/send?text=');
      expect(decodeURIComponent(waHref)).toContain('Sarah');
      expect(decodeURIComponent(waHref)).not.toContain('floristone.com/cart.cfm');
      const bouquetCta = modal?.querySelector('.autogifter-btn-order');
      expect(bouquetCta?.getAttribute('href') || '').toContain('affiliateid=2026097209');

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt-e2e-sarah',
        summary: "Sarah's Birthday 🎂",
        start: { date: '2026-10-15' },
        end: { date: '2026-10-16' },
      });
      const card = AddOn.onCalendarEventOpen({ calendar: { id: 'evt-e2e-sarah' } });
      expect(card.type).toBe('Card');

      expect(Date.now() - t0).toBeLessThan(1000);
    });
  });
});
