/**
 * Tier 4: Real-World Calendar Workflows (Shipped Extension & GAS Modules)
 */
import { setupMockEnvironment, MockEvent } from '../../extension/helpers/domMock';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
} from '../../../gas/__tests__/mocks/GasMocks';

setupGasGlobals();

const core = require('../../../extension/core/CoreEngine.js');
const AddOn = require('../../../gas/AddOn.js');
const WebApp = require('../../../gas/WebApp.js');

describe('Tier 4: Real-World Scenarios (Shipped Runtime Workflows)', () => {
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

  it('R1: Complete "Sarah\'s Birthday 🎂" workflow across Calendar DOM, Modal, WhatsApp, and GAS enrichment', async () => {
    const startTime = Date.now();

    const chip = env.document.createElement('div');
    chip.setAttribute('data-eventid', 'evt-sarah-2026');
    chip.setAttribute('aria-label', "Sarah's Birthday 🎂, All day, October 15, 2026");
    const span = env.document.createElement('span');
    span.textContent = "Sarah's Birthday 🎂";
    chip.appendChild(span);
    env.document.body.appendChild(chip);

    // 1. Badge injection
    expect(content.scanAndInjectBadges(env.document.body)).toBe(1);
    const badge = chip.querySelector('.autogifter-badge')!;
    expect(badge.textContent).toBe('🎁');

    // 2. Click badge -> open modal
    badge.dispatchEvent(new MockEvent('click', { bubbles: true }));
    const modal = env.document.getElementById('autogifter-modal')!;
    expect(modal).not.toBeNull();
    expect(modal.textContent).toContain('Sarah');

    // 3. Regenerate greeting & inspect WhatsApp link
    const regenBtn = modal.querySelector('.autogifter-btn-regenerate')!;
    regenBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    const waHref = modal.querySelector('.autogifter-btn-whatsapp')!.getAttribute('href') || '';
    expect(waHref.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    expect(decodeURIComponent(waHref)).toContain('affiliateid=2026097209');

    // 4. Close modal via backdrop click
    modal.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(env.document.getElementById('autogifter-modal')).toBeNull();

    // 5. Log gift locally and verify GAS enrichment coexistence
    await storage.logGiftSent({
      eventId: 'evt-sarah-2026',
      recipientName: 'Sarah',
      brandChosen: 'FloristOne',
      amount: 49.99,
    });
    const history = await storage.getCelebrationHistory();
    expect(history[0].recipientName).toBe('Sarah');

    const gasEvt = MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt-sarah-2026',
      summary: "Sarah's Birthday 🎂",
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });
    AddOn.onCalendarEventOpen({ calendar: { id: 'evt-sarah-2026' } });
    expect(gasEvt.description).toBeUndefined();
    AddOn.onEnrichCalendarEvent({
      parameters: { calendarId: 'primary', eventId: 'evt-sarah-2026' },
    });
    expect(gasEvt.description).toContain('FloristOne Flower Delivery');

    expect(Date.now() - startTime).toBeLessThan(1000);
  });

  it('R2: Busy mixed calendar grid injects badges only on celebrations and ignores work meetings', () => {
    const events = [
      { id: 'm1', title: 'Team Standup & Sprint Sync', celebrate: false },
      { id: 'm2', title: "Sarah's Birthday 🎂", celebrate: true },
      { id: 'm3', title: 'Quarterly Budget Review', celebrate: false },
      { id: 'm4', title: 'Cumpleaños de Valentina 🎂', celebrate: true },
      { id: 'm5', title: 'Anniversaire de Luc 💍', celebrate: true },
      { id: 'm6', title: 'Dentist Appointment', celebrate: false },
    ];

    const chips: Record<string, any> = {};
    for (const ev of events) {
      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventid', ev.id);
      chip.setAttribute('aria-label', ev.title);
      env.document.body.appendChild(chip);
      chips[ev.id] = chip;
    }

    const injected = content.scanAndInjectBadges(env.document.body);
    expect(injected).toBe(3);

    for (const ev of events) {
      const hasBadge = !!chips[ev.id].querySelector('.autogifter-badge');
      expect(hasBadge).toBe(ev.celebrate);
    }

    MockPropertiesService.getScriptProperties().setProperty(
      'AUTOGIFTER_API_TOKEN',
      'tier4-test-api-token'
    );
    const syncResp = WebApp.doPost({
      postData: {
        contents: JSON.stringify({
          action: 'sync_all',
          days: 30,
          token: 'tier4-test-api-token',
        }),
      },
    });
    expect(JSON.parse(syncResp.getContent()).status).toBe('ok');
  });
});
