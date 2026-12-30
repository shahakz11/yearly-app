/**
 * Tier 2: Boundary & Corner Cases (Shipped Extension & GAS Modules)
 */
import { setupMockEnvironment } from '../../extension/helpers/domMock';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
} from '../../../gas/__tests__/mocks/GasMocks';

setupGasGlobals();

const core = require('../../../extension/core/CoreEngine.js');
const AddOn = require('../../../gas/AddOn.js');

describe('Tier 2: Boundary & Corner Cases (Shipped Runtime Code)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let content: any;

  beforeEach(() => {
    jest.resetModules();
    resetGasGlobals();
    env = setupMockEnvironment();
    (global as any).AutoGifterCore = core;
    content = require('../../../extension/content/content.js');
  });

  afterEach(() => {
    content.closeGiftModal();
  });

  it('handles empty, whitespace, emoji-only, accented, hyphenated, and apostrophe titles cleanly', () => {
    expect(core.classifyEvent('')).toMatchObject({ isCelebration: false, confidenceScore: 0 });
    expect(core.classifyEvent('   \t\n ')).toMatchObject({
      isCelebration: false,
      recipientName: null,
    });
    expect(core.classifyEvent('🎂')).toMatchObject({
      isCelebration: true,
      celebrationType: 'birthday',
      recipientName: null,
    });
    expect(core.classifyEvent("Zoë's Birthday 🎂")).toMatchObject({
      isCelebration: true,
      recipientName: 'Zoë',
    });
    expect(core.classifyEvent("José's Bday 🎉")).toMatchObject({
      isCelebration: true,
      recipientName: 'José',
    });
    expect(core.classifyEvent("Mary-Jane's Birthday 🎂")).toMatchObject({
      isCelebration: true,
      recipientName: 'Mary-Jane',
    });
    expect(core.classifyEvent("D'Angelo's Birthday Party 🎂")).toMatchObject({
      isCelebration: true,
      recipientName: "D'Angelo",
    });
    expect(core.classifyEvent('Surprise Birthday Party')).toMatchObject({
      isCelebration: true,
      recipientName: null,
    });
  });

  it('handles names starting with month names (e.g. Maya, April) in Google Calendar chips without mistaking them for dates', () => {
    const mayaChip = env.document.createElement('div');
    mayaChip.setAttribute('data-eventid', 'evt-maya');
    mayaChip.setAttribute('aria-label', "Maya's Birthday 🎂, All day, October 15, 2026");
    env.document.body.appendChild(mayaChip);

    const aprilChip = env.document.createElement('div');
    aprilChip.setAttribute('data-eventid', 'evt-april');
    aprilChip.setAttribute('aria-label', "April's Birthday 🎂, All day, October 16, 2026");
    env.document.body.appendChild(aprilChip);

    const injected = content.scanAndInjectBadges(env.document.body);
    expect(injected).toBe(2);
    expect(
      env.document.body.querySelector('button[data-autogifter-for="evt-maya"]')?.dataset
        .recipientName
    ).toBe('Maya');
    expect(
      env.document.body.querySelector('button[data-autogifter-for="evt-april"]')?.dataset
        .recipientName
    ).toBe('April');
  });

  it('enforces single-badge idempotency and single-modal idempotency on rapid badge clicks', () => {
    const chip = env.document.createElement('div');
    chip.setAttribute('data-eventid', 'evt-rapid');
    chip.setAttribute('aria-label', "Sarah's Birthday 🎂");
    env.document.body.appendChild(chip);

    expect(content.scanAndInjectBadges(env.document.body)).toBe(1);
    expect(content.scanAndInjectBadges(env.document.body)).toBe(0);
    expect(
      env.document.body.querySelectorAll('button[data-autogifter-for="evt-rapid"]').length
    ).toBe(1);

    const badge = env.document.body.querySelector('button[data-autogifter-for="evt-rapid"]')!;
    badge.click();
    badge.click();
    badge.click();

    expect(env.document.querySelectorAll('#autogifter-modal-host').length).toBe(1);
  });

  it('GAS AddOn handles missing event IDs and non-existent calendar events gracefully', () => {
    expect(AddOn.onCalendarEventOpen(null).type).toBe('Card');
    expect(AddOn.onCalendarEventOpen({ calendar: { id: 'does-not-exist' } }).type).toBe('Card');

    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_no_desc',
      summary: 'Anniversary Dinner 💍',
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });
    expect(AddOn.onCalendarEventOpen({ calendar: { id: 'evt_no_desc' } }).type).toBe('Card');
  });
});
