import * as fs from 'fs';
import * as path from 'path';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
} from './mocks/GasMocks';

setupGasGlobals();

const AutoGifterCore = require('../CoreEngine');
const AddOn = require('../AddOn');

const GAS_ADDON_PATH = path.resolve(__dirname, '../AddOn.js');

describe('GAS Partner Credential Hydration Parity (all 8 entry points)', () => {
  beforeEach(() => {
    resetGasGlobals();
    AutoGifterCore.resetPartnerCredentials();
    (global as any).AutoGifterCore = AutoGifterCore;
  });

  afterEach(() => {
    AutoGifterCore.resetPartnerCredentials();
  });

  function seedScriptProperties() {
    const scriptProps = MockPropertiesService.getScriptProperties();
    scriptProps.setProperty('GIFTCARDS_COM_AFFILIATE_ID', 'gas_gc_parity_1');
    scriptProps.setProperty('AMAZON_ASSOCIATES_TAG', 'gasamz-20');
    scriptProps.setProperty('GOODY_PARTNER_ID', 'gas_goody_parity_1');
  }

  function expectHydratedNonFloralPartners() {
    const gcUrl = AutoGifterCore.buildPartnerUrl('giftcards_com', {
      amount: 25,
      surface: 'gas_addon',
      occasion: 'birthday',
    });
    const amzUrl = AutoGifterCore.buildPartnerUrl('amazon_egift', {
      amount: 25,
      surface: 'gas_addon',
      occasion: 'birthday',
    });
    const goodyUrl = AutoGifterCore.buildPartnerUrl('goody', {
      amount: 50,
      surface: 'gas_addon',
      occasion: 'birthday',
    });
    expect(gcUrl).toContain('partnerId=gas_gc_parity_1');
    expect(amzUrl).toContain('tag=gasamz-20');
    expect(goodyUrl).toMatch(/^https:\/\/www\.ongoody\.com\/\?/);
    expect(goodyUrl).toContain('partner=gas_goody_parity_1');
  }

  it('calls hydratePartnerCredentialsFromScriptProperties in all eight GAS entry points in gas/AddOn.js', () => {
    const src = fs.readFileSync(GAS_ADDON_PATH, 'utf8');
    const entryPoints = [
      'onCalendarEventOpen',
      'onCalendarHomepage',
      'buildCelebrationCard',
      'resolveCalendarActionContext',
      'onQuickAddCelebration',
      'onTreatAsCelebration',
      'onSyncAllCelebrations',
      'autoSyncWeeklyTrigger',
    ];

    for (const fnName of entryPoints) {
      const fnIdx = src.indexOf(`function ${fnName}(`);
      expect(fnIdx).toBeGreaterThan(-1);
      const nextFnIdx = src.indexOf('\nfunction ', fnIdx + 1);
      const fnBody = nextFnIdx === -1 ? src.slice(fnIdx) : src.slice(fnIdx, nextFnIdx);
      expect(fnBody).toContain('hydratePartnerCredentialsFromScriptProperties(');
    }
  });

  it('hydrates ScriptProperties in onQuickAddCelebration before building the event description', () => {
    seedScriptProperties();

    AddOn.onQuickAddCelebration({
      commonEventObject: {
        formInputs: {
          quickAddName: { stringInputs: { value: ['Maya Lin'] } },
          quickAddOccasion: { stringInputs: { value: ['birthday'] } },
          quickAddMonth: { stringInputs: { value: ['10'] } },
          quickAddDay: { stringInputs: { value: ['20'] } },
          quickAddRepeatYearly: { stringInputs: { value: ['true'] } },
        },
      },
    });

    expectHydratedNonFloralPartners();
    const events = MockCalendarAdvancedService.Events.list('primary').items || [];
    expect(events.length).toBeGreaterThan(0);
    const created = events[events.length - 1];
    expect(created.description).toContain('https://www.giftcards.com/?');
    expect(created.description).toContain('partnerId=gas_gc_parity_1');
    expect(created.description).toContain('https://www.amazon.com/dp/B07PCMWTSG?');
    expect(created.description).toContain('tag=gasamz-20');
  });

  it('hydrates ScriptProperties in onTreatAsCelebration before enriching the event', () => {
    seedScriptProperties();
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt-treat-hydrate',
      summary: 'Coffee with Jordan',
      description: '',
      start: { date: '2026-11-18' },
      end: { date: '2026-11-19' },
    });

    AddOn.onTreatAsCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'evt-treat-hydrate',
        userLocale: 'en-US',
      },
    });

    expectHydratedNonFloralPartners();
    const updated = MockCalendarAdvancedService.Events.get('primary', 'evt-treat-hydrate');
    expect(updated.description).toContain('partnerId=gas_gc_parity_1');
    expect(updated.description).toContain('tag=gasamz-20');
  });

  it('hydrates ScriptProperties in onSyncAllCelebrations before enriching events', () => {
    seedScriptProperties();
    MockPropertiesService.getUserProperties().setProperty('autogifter_auto_enrich_on_sync', 'true');
    const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    const nextDate = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt-sync-all-hydrate',
      summary: "Taylor's Birthday",
      description: '',
      start: { date: futureDate },
      end: { date: nextDate },
    });

    AddOn.onSyncAllCelebrations({
      parameters: { windowDays: '30' },
    });

    expectHydratedNonFloralPartners();
    const updated = MockCalendarAdvancedService.Events.get('primary', 'evt-sync-all-hydrate');
    expect(updated.description).toContain('partnerId=gas_gc_parity_1');
    expect(updated.description).toContain('tag=gasamz-20');
  });

  it('hydrates ScriptProperties in autoSyncWeeklyTrigger before enriching events', () => {
    seedScriptProperties();
    MockPropertiesService.getUserProperties().setProperty('autogifter_auto_enrich_on_sync', 'true');
    const futureDate = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
    const nextDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt-weekly-hydrate',
      summary: "Morgan's Birthday",
      description: '',
      start: { date: futureDate },
      end: { date: nextDate },
    });

    AddOn.autoSyncWeeklyTrigger();

    expectHydratedNonFloralPartners();
    const updated = MockCalendarAdvancedService.Events.get('primary', 'evt-weekly-hydrate');
    expect(updated.description).toContain('partnerId=gas_gc_parity_1');
    expect(updated.description).toContain('tag=gasamz-20');
  });

  it('provisions ScriptProperties via provisionPartnerScriptProperties and gates sub-$60 budget dropdown items accordingly', () => {
    const sampleEvent = {
      id: 'evt-budget-gate',
      summary: "Maya's Birthday",
      description: '',
      start: { date: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) },
      end: { date: new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10) },
    };
    const sampleClassification = {
      isCelebration: true,
      recipientName: 'Maya',
      celebrationType: 'birthday',
      occasionCategory: 'birthday',
    };
    // With zero non-floral partners configured, Budget Filter dropdown omits Under $30 and Under $60
    const cardNoPartners = AddOn.buildCelebrationCard(
      sampleEvent,
      sampleClassification,
      AutoGifterCore,
      'primary',
      'evt-budget-gate',
      'en-US'
    );
    const findBudgetDropdown = (card: any) => {
      for (const sec of card.sections || []) {
        for (const w of sec.widgets || []) {
          if (w.type === 'SelectionInput' && w.fieldName === 'budgetFilter') return w;
        }
      }
      return null;
    };
    const dropdownBefore = findBudgetDropdown(cardNoPartners);
    expect(dropdownBefore).not.toBeNull();
    expect(dropdownBefore.items.map((it: any) => it.value)).toEqual([
      'all',
      'under_90',
      '90_to_110',
      '110_plus',
    ]);

    // Provisioning partner keys writes to ScriptProperties, hydrates CoreEngine, and unlocks sub-$60 tiers
    const result = AddOn.provisionPartnerScriptProperties({
      GIFTCARDS_COM_AFFILIATE_ID: 'prov_gc_1',
      AMAZON_ASSOCIATES_TAG: 'provamz-20',
      GOODY_PARTNER_ID: 'prov_goody_1',
      UNKNOWN_KEY: 'ignored',
      IMPACT_PARTNER_ID: '   ',
    });
    expect(result.configuredKeys).toEqual([
      'GIFTCARDS_COM_AFFILIATE_ID',
      'AMAZON_ASSOCIATES_TAG',
      'GOODY_PARTNER_ID',
    ]);
    expect(result.activeNonFloralPartners).toEqual(['giftcards_com', 'amazon_egift', 'goody']);

    const cardWithPartners = AddOn.buildCelebrationCard(
      sampleEvent,
      sampleClassification,
      AutoGifterCore,
      'primary',
      'evt-budget-gate',
      'en-US'
    );
    const dropdownAfter = findBudgetDropdown(cardWithPartners);
    expect(dropdownAfter).not.toBeNull();
    expect(dropdownAfter.items.map((it: any) => it.value)).toEqual([
      'all',
      'under_30',
      'under_60',
      'under_90',
      '90_to_110',
      '110_plus',
    ]);
  });

  it('omits zero-count unselected floral facet dropdown/checkbox options across all 21 occasions and surfaces green, chrysanthemums, and plants', () => {
    const catalog = require('../../shared/catalog.json') as Record<string, any[]>;
    for (const occ of Object.keys(catalog)) {
      const card = AddOn.buildCelebrationCard(
        {
          id: `evt-gas-facet-${occ}`,
          summary: `${occ} Celebration`,
          start: { date: '2026-07-04' },
          description: '',
        },
        {
          isCelebration: true,
          recipientName: 'Alex',
          type: occ,
          occasionCategory: occ,
        },
        AutoGifterCore,
        'primary',
        `evt-gas-facet-${occ}`,
        'en-US'
      );
      const counts = AutoGifterCore.getCatalogFacetCounts({ occasion: occ });
      const getWidget = (fieldName: string) => {
        for (const sec of card.sections || []) {
          for (const w of sec.widgets || []) {
            if (w.type === 'SelectionInput' && w.fieldName === fieldName) return w;
          }
        }
        return null;
      };

      const catW = getWidget('floralCategory');
      const colW = getWidget('floralColor');
      const stemW = getWidget('floralStemType');
      const attrW = getWidget('floralAttributes');

      for (const w of [catW, colW, stemW]) {
        if (!w) continue;
        const nonEmpty = w.items.filter((it: any) => it.value !== '');
        for (const it of nonEmpty) {
          expect(it.text).toMatch(/\(\d+\)$/);
        }
      }
      if (attrW) {
        for (const it of attrW.items) {
          expect(it.text).toMatch(/\(\d+\)$/);
        }
      }
      if ((counts.colors.green || 0) > 0) {
        expect(colW.items.some((it: any) => it.value === 'green')).toBe(true);
      }
      if ((counts.stemTypes.chrysanthemums || 0) > 0) {
        expect(stemW.items.some((it: any) => it.value === 'chrysanthemums')).toBe(true);
      }
      if ((counts.stemTypes.plants || 0) > 0) {
        expect(stemW.items.some((it: any) => it.value === 'plants')).toBe(true);
      }
    }

    // Verify onSelectBudgetFilter accepts new floral budget tiers
    for (const [tier, label] of [
      ['under_90', 'Under $90'],
      ['90_to_110', '$90-$110'],
      ['110_plus', '$110+'],
    ]) {
      const resp = AddOn.onSelectBudgetFilter({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt-gas-tier',
          recipientName: 'Alex',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          budgetFilter: tier,
        },
      });
      expect(resp.notification.text).toContain(label);
    }
  });
});
