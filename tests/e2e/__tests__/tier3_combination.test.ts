/**
 * Tier 3: Cross-Feature Combinations & Pipelines (Shipped Extension & GAS Modules)
 */
import { setupMockEnvironment } from '../../extension/helpers/domMock';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
} from '../../../gas/__tests__/mocks/GasMocks';

setupGasGlobals();

const extCore = require('../../../extension/core/CoreEngine.js');
const gasCore = require('../../../gas/CoreEngine.js');
const WebApp = require('../../../gas/WebApp.js');
const AddOn = require('../../../gas/AddOn.js');

describe('Tier 3: Cross-Feature Combinations & Pipelines (Shipped Runtime Code)', () => {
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

  it('C1: Detection -> Recipient -> Greeting -> WhatsApp Share URL pipeline', () => {
    const classification = extCore.classifyEvent("Sarah's Birthday 🎂");
    expect(classification.isCelebration).toBe(true);
    expect(classification.recipientName).toBe('Sarah');

    const greeting = extCore.generateGreeting({
      recipientName: classification.recipientName,
      celebrationType: classification.celebrationType,
      tone: 'warm',
    });
    const bestsellers = extCore.getBestsellers('birthday', 1);
    const shareUrl = extCore.buildWhatsAppShareUrl({
      greeting,
      giftLink: bestsellers[0].cartUrl,
    });

    expect(shareUrl.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    const decoded = decodeURIComponent(shareUrl);
    expect(decoded).toContain('Sarah');
    expect(decoded).toContain('affiliateid=2026097209');
  });

  it('C2: Calendar API OAuth Sync -> Background Badge -> Storage Cache -> Popup Load', async () => {
    const soon = new Date(Date.now() + 3 * 86400000).toISOString().split('T')[0];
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
          items: [
            { id: 'c2-1', summary: "Sarah's Birthday 🎂", start: { date: soon } },
            { id: 'c2-2', summary: 'Anniversaire de Luc 💍', start: { date: soon } },
          ],
        }),
      });
    });

    const syncRes = await background.performBackgroundSync({ interactive: false });
    expect(syncRes.ok).toBe(true);
    expect(env.chrome.action._badgeText).toBe('2');

    const loaded = await storage.loadCelebrations();
    expect(loaded.celebrations.length).toBe(2);
    expect(loaded.celebrations.map((c: any) => c.recipientName)).toEqual(
      expect.arrayContaining(['Sarah', 'Luc'])
    );
  });

  it('C3: GAS WebApp events -> Extension Modal Selection -> Local Gift Log -> GAS AddOn Enrichment', async () => {
    const future = new Date(Date.now() + 4 * 86400000);
    const dateStr = future.toISOString().split('T')[0];
    const nextStr = new Date(future.getTime() + 86400000).toISOString().split('T')[0];

    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_c3_sarah',
      summary: "Sarah's Birthday 🎂",
      start: { date: dateStr },
      end: { date: nextStr },
    });

    MockPropertiesService.getScriptProperties().setProperty(
      'AUTOGIFTER_API_TOKEN',
      'tier3-test-api-token'
    );
    const getResp = WebApp.doGet({
      parameter: { action: 'events', days: '14', token: 'tier3-test-api-token' },
    });
    const getData = JSON.parse(getResp.getContent());
    expect(getData.status).toBe('ok');
    expect(getData.events.some((e: any) => e.recipientName === 'Sarah')).toBe(true);

    const card = AddOn.onCalendarEventOpen({ calendar: { id: 'evt_c3_sarah' } });
    expect(card.type).toBe('Card');

    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂",
    });
    const orderLinks = modal.querySelectorAll('.autogifter-btn-order');
    expect(orderLinks.length).toBeGreaterThanOrEqual(4);

    const logRes = await storage.logGiftSent({
      eventId: 'evt_c3_sarah',
      recipientName: 'Sarah',
      brandChosen: 'FloristOne',
      amount: 59.99,
    });
    expect(logRes.ok).toBe(true);

    // Cross-surface note preservation parity
    const enriched = gasCore.buildEnrichedEventDescription({
      recipientName: 'Sarah',
      existingNotes: 'User custom note',
    });
    expect(extCore.inspectEventDescription(enriched).userNotes).toBe('User custom note');
  });
});
