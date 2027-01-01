import fs from 'fs';
import path from 'path';
import vm from 'vm';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCardService,
  MockAuthorizationException,
  MockCalendarAdvancedService,
  MockPropertiesService,
  MockScriptApp,
  MockLockService,
  MockSession,
  MockUtilities,
} from './mocks/GasMocks';

// Setup GAS globals before requiring GAS source modules
setupGasGlobals();

const AutoGifterCore = require('../CoreEngine');
const Observability = require('../Observability');
const BatchSyncHelper = require('../BatchSyncHelper');
const AddOn = require('../AddOn');

describe('Milestone 2: Google Workspace Add-on (GAS) & Calendar Advanced Service', () => {
  beforeEach(() => {
    resetGasGlobals();
    // Ensure AutoGifterCore is available globally as in GAS runtime
    (global as any).AutoGifterCore = AutoGifterCore;
  });

  // =========================================================================
  // 1. Manifest & Least-Privilege Compliance
  // =========================================================================
  describe('1. Manifest, Least-Privilege Compliance & Universal Engine Bundle', () => {
    it('appsscript.json enables Calendar Advanced Service and declares least-privilege scopes, prefixes, and universalActions without external_request or urlFetchWhitelist', () => {
      const manifest = require('../appsscript.json');
      expect(manifest.runtimeVersion).toBe('V8');

      // Calendar Advanced Service enabled
      expect(manifest.dependencies).toBeDefined();
      expect(manifest.dependencies.enabledAdvancedServices).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            userSymbol: 'Calendar',
            version: 'v3',
            serviceId: 'calendar',
          }),
        ])
      );

      // Exact least-privilege OAuth scopes
      const expectedScopes = [
        'https://www.googleapis.com/auth/calendar.events',
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
        'https://www.googleapis.com/auth/calendar.addons.execute',
        'https://www.googleapis.com/auth/calendar.addons.current.event.read',
        'https://www.googleapis.com/auth/calendar.addons.current.event.write',
        'https://www.googleapis.com/auth/script.scriptapp',
      ];
      expect(manifest.oauthScopes).toHaveLength(expectedScopes.length);
      expectedScopes.forEach((scope) => {
        expect(manifest.oauthScopes).toContain(scope);
      });

      // Pruned broad/unused scopes and urlFetchWhitelist must not be present
      expect(manifest.oauthScopes).not.toContain('https://www.googleapis.com/auth/calendar');
      expect(manifest.oauthScopes).not.toContain(
        'https://www.googleapis.com/auth/userinfo.profile'
      );
      expect(manifest.oauthScopes).not.toContain('https://www.googleapis.com/auth/userinfo.email');
      expect(manifest.oauthScopes).not.toContain(
        'https://www.googleapis.com/auth/script.external_request'
      );
      expect(manifest.urlFetchWhitelist).toBeUndefined();

      // Add-on common configuration: openLinkUrlPrefixes & universalActions
      expect(manifest.addOns).toBeDefined();
      expect(manifest.addOns.common.openLinkUrlPrefixes).toEqual(
        expect.arrayContaining([
          'https://www.floristone.com/',
          'https://floristone.com/',
          'https://api.whatsapp.com/',
          'https://mail.google.com/',
          'https://yearly.click/',
        ])
      );
      expect(manifest.addOns.common.universalActions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            label: 'View Health Logs',
            runFunction: 'onViewHealthLogsCard',
          }),
          expect.objectContaining({
            label: 'Privacy Policy',
            openLink: 'https://yearly.click/privacy.html',
          }),
          expect.objectContaining({
            label: 'Terms of Service',
            openLink: 'https://yearly.click/terms.html',
          }),
          expect.objectContaining({
            label: 'Support',
            openLink: 'https://yearly.click/support.html',
          }),
        ])
      );

      expect(manifest.addOns.calendar).toBeDefined();
      expect(manifest.addOns.calendar.currentEventAccess).toBe('READ_WRITE');
      expect(manifest.addOns.calendar.eventOpenTrigger.runFunction).toBe('onCalendarEventOpen');

      // Web App endpoint block must be removed (Add-on only)
      expect(manifest.webapp).toBeUndefined();
    });

    it('gas/ contains zero duplicate top-level declarations and no WebApp.js', () => {
      const gasDir = path.resolve(__dirname, '..');
      const gasFiles = fs.readdirSync(gasDir).filter((f) => f.endsWith('.js'));
      expect(gasFiles).not.toContain('WebApp.js');

      const seen = new Map<string, string[]>();
      for (const file of gasFiles) {
        const lines = fs.readFileSync(path.join(gasDir, file), 'utf8').split('\n');
        for (let i = 0; i < lines.length; i++) {
          const match = lines[i].match(/^(?:function|var|const|let)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
          if (match) {
            const sym = match[1];
            const locs = seen.get(sym) || [];
            locs.push(`${file}:${i + 1}`);
            seen.set(sym, locs);
          }
        }
      }

      const duplicates = Array.from(seen.entries()).filter(([, locs]) => locs.length > 1);
      expect(duplicates).toEqual([]);
    });

    it('no active file in gas/ calls CalendarApp, SpreadsheetApp, or MailApp', () => {
      const gasDir = path.resolve(__dirname, '..');
      const gasFiles = fs.readdirSync(gasDir).filter((f) => f.endsWith('.js'));
      expect(gasFiles.length).toBeGreaterThan(0);

      for (const file of gasFiles) {
        const content = fs.readFileSync(path.join(gasDir, file), 'utf8');
        expect(content).not.toMatch(/\bCalendarApp\b/);
        expect(content).not.toMatch(/\bSpreadsheetApp\b/);
        expect(content).not.toMatch(/\bMailApp\b/);
      }
    });

    it('gas/CoreEngine.js exposes universal core engine API', () => {
      expect(AutoGifterCore).toBeDefined();
      expect(typeof AutoGifterCore.classifyEvent).toBe('function');
      expect(typeof AutoGifterCore.getCatalog).toBe('function');
      expect(typeof AutoGifterCore.generateGreeting).toBe('function');
      expect(typeof AutoGifterCore.buildGiftUrl).toBe('function');
      expect(typeof AutoGifterCore.buildWhatsAppShareUrl).toBe('function');
    });
  });

  // =========================================================================
  // 2. CardService Sidebar Card Builder (AddOn.js)
  // =========================================================================
  describe('2. CardService Sidebar Card Builder (AddOn.js)', () => {
    it('renders celebration card without mutating event on open, and enriches event only when user clicks Add Gift Links & Reminders', () => {
      const event = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sarah_bday',
        summary: "Sarah's Birthday 🎂",
        description: 'Remember to celebrate!',
        start: { date: '2026-10-01' },
        end: { date: '2026-10-02' },
      });

      const triggerEvent = {
        calendar: {
          calendarId: 'primary',
          id: 'evt_sarah_bday',
        },
      };

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');

      const card = AddOn.onCalendarEventOpen(triggerEvent);
      expect(card).toBeDefined();
      expect(card.type).toBe('Card');
      expect(card.header.title).toMatch(/Auto-Gifter|Yearly/);
      expect(card.header.subtitle).toContain("Sarah's Celebration");
      expect(card.header.imageAltText).toBe('Yearly logo');

      // Zero writes on event open
      expect(patchSpy).not.toHaveBeenCalled();
      expect(insertSpy).not.toHaveBeenCalled();
      expect(event.description).toBe('Remember to celebrate!');
      expect(event.reminders).toBeUndefined();

      // Verify top Calendar Reminders & Gift Links section (unenriched state)
      const statusSection = card.sections[0];
      expect(statusSection.header).toContain('Calendar Reminders & Gift Links');
      const statusText = statusSection.widgets.find((w: any) => w.type === 'DecoratedText');
      expect(statusText.text).toContain('Not yet added to this event');
      expect(statusText.bottomLabel).toContain('never edits your calendar');

      const actionBtnSet = statusSection.widgets.find((w: any) => w.type === 'ButtonSet');
      const addBtn = actionBtnSet.buttons.find((b: any) => b.text.includes('Enrich Event'));
      expect(addBtn).toBeDefined();
      expect(addBtn.onClickAction.functionName).toBe('onEnrichCalendarEvent');

      // Explicitly opt in via onEnrichCalendarEvent
      const enrichResp = AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_sarah_bday' },
      });
      expect(enrichResp.type).toBe('ActionResponse');
      expect(enrichResp.notification.text).toContain('7d/3d reminders');
      expect(enrichResp.navigation).not.toBeNull();
      expect(enrichResp.navigation.type).toBe('Navigation');
      const refreshedCard = enrichResp.navigation.updateCard;
      expect(refreshedCard).not.toBeNull();
      const refreshedStatus = refreshedCard.sections[0];
      expect(refreshedStatus.header).toContain('Calendar Reminders & Gift Links');
      const refreshedDecor = refreshedStatus.widgets.find((w: any) => w.type === 'DecoratedText');
      expect(refreshedDecor.text).toContain('Reminders Active');
      expect(refreshedDecor.bottomLabel).toContain('7d, 3d');
      const refreshedBtnSet = refreshedStatus.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(refreshedBtnSet.buttons.some((b: any) => b.text.includes('Undo Enrichment'))).toBe(
        true
      );

      expect(event.description).toContain('Remember to celebrate!');
      expect(event.description).toContain('FloristOne Flower Delivery');
      expect(event.description).toContain('affiliateid=2026097209');
      expect(event.reminders).toEqual({
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 9420 },
          { method: 'popup', minutes: 3660 },
        ],
      });

      patchSpy.mockRestore();
      insertSpy.mockRestore();

      // Verify sections
      expect(card.sections.length).toBeGreaterThanOrEqual(2);

      // Section 1: FloristOne Bestsellers (1-Click Order Buttons & Images)
      const floristSection = card.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(floristSection).toBeDefined();
      const floristButtons = floristSection.widgets.filter(
        (w: any) =>
          w.type === 'ButtonSet' &&
          w.buttons.some((b: any) => String(b.text || '').includes('Order on FloristOne'))
      );
      expect(floristButtons.length).toBeGreaterThanOrEqual(1);
      const firstFloristBtn = floristButtons[0].buttons[0];
      expect(firstFloristBtn.openLink.url).toContain('floristone.com/cart.cfm');
      expect(firstFloristBtn.openLink.url).toContain('affiliateid=2026097209');
    });

    it('renders celebration card for anniversary event', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_anniv',
        summary: 'Wedding Anniversary 💍',
        start: { date: '2026-10-05' },
        end: { date: '2026-10-06' },
      });

      const card = AddOn.onCalendarEventOpen({ calendar: { id: 'evt_anniv' } });
      expect(card.type).toBe('Card');
      const floristSection = card.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(floristSection).toBeDefined();
    });

    it('uses thumbnailImage in buildCelebrationCard (top 3) and falls back to detailImage when thumbnailImage is absent', () => {
      const bestsellers = AutoGifterCore.getBestsellers('birthday', 3);
      const card = AddOn.buildCelebrationCard(
        { id: 'evt_thumb_test', summary: "Alex's Birthday 🎂" },
        { recipientName: 'Alex', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        'primary',
        'evt_thumb_test'
      );

      const floristSection = card.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(floristSection).toBeDefined();
      const imageWidgets = floristSection.widgets.filter((w: any) => w.type === 'Image');
      expect(imageWidgets.length).toBe(3);
      imageWidgets.forEach((img: any, idx: number) => {
        expect(img.imageUrl).toBe(bestsellers[idx].thumbnailImage);
        expect(img.imageUrl).toContain('/small/');
      });

      // Fallback to detailImage when thumbnailImage is missing
      const fallbackCore = {
        ...AutoGifterCore,
        getBestsellers: () => [
          {
            ...bestsellers[0],
            thumbnailImage: '',
          },
        ],
      };
      const fallbackCard = AddOn.buildCelebrationCard(
        { id: 'evt_fallback_test', summary: "Alex's Birthday 🎂" },
        { recipientName: 'Alex', celebrationType: 'birthday', occasionCategory: 'birthday' },
        fallbackCore,
        'primary',
        'evt_fallback_test'
      );
      const fallbackSection = fallbackCard.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      const fallbackImages = fallbackSection.widgets.filter((w: any) => w.type === 'Image');
      expect(fallbackImages).toHaveLength(1);
      expect(fallbackImages[0].imageUrl).toBe(bestsellers[0].detailImage);
    });

    it('renders 3 compact bouquet rows without repeated prices on buttons and uses TEXT style for browse CTA', () => {
      (['birthday', 'anniversary'] as const).forEach((occasion) => {
        const bestsellers = AutoGifterCore.getBestsellers(occasion, 3);
        expect(bestsellers).toHaveLength(3);

        const card = AddOn.buildCelebrationCard(
          { id: `evt_${occasion}_labels`, summary: `Alex's ${occasion}` },
          { recipientName: 'Alex', celebrationType: occasion, occasionCategory: occasion },
          AutoGifterCore,
          'primary',
          `evt_${occasion}_labels`
        );

        const floristSection = card.sections.find(
          (s: any) => s.header && s.header.includes('FloristOne')
        );
        expect(floristSection).toBeDefined();
        const buttonSets = floristSection.widgets.filter((w: any) => w.type === 'ButtonSet');
        expect(buttonSets).toHaveLength(3);

        const labels = buttonSets.map((bs: any) => bs.buttons[0].text);
        expect(new Set(labels).size).toBe(3);

        labels.forEach((label: string, idx: number) => {
          const item = bestsellers[idx];
          expect(label).toBe(`🛒 Order on FloristOne: ${item.name}`);
          expect(label).not.toContain(`$${item.price.toFixed(2)}`);
        });

        // Secondary browse CTA uses OUTLINED button style (replacing deprecated TEXT)
        const moreSection = card.sections.find(
          (s: any) => s.header && s.header.includes('More Gifts')
        );
        expect(moreSection).toBeDefined();
        const browseBtnSet = moreSection.widgets.find((w: any) => w.type === 'ButtonSet');
        expect(browseBtnSet.buttons[0].style).toBe('OUTLINED');
      });
    });

    it('configures collapsible sections, single FILLED primary CTA per Celebration Card, OUTLINED/BORDERLESS secondary buttons, and zero TEXT buttons across NA, en-GB, enriched, and digital-partner celebration cards', () => {
      const assertCardButtonInvariants = (card: any) => {
        const allButtons: any[] = [];
        card.sections.forEach((sec: any) => {
          const buttons = sec.widgets
            .filter((w: any) => w.type === 'ButtonSet')
            .flatMap((w: any) => w.buttons);
          const filledButtons = buttons.filter((b: any) => b.style === 'FILLED');
          const textButtons = buttons.filter((b: any) => b.style === 'TEXT');
          expect(filledButtons.length).toBeLessThanOrEqual(1);
          expect(textButtons).toHaveLength(0);
          allButtons.push(...buttons);
        });
        const totalFilledButtons = allButtons.filter((b: any) => b.style === 'FILLED');
        expect(totalFilledButtons.length).toBeLessThanOrEqual(1);
      };

      const countInitialVisibleWidgets = (card: any) =>
        card.sections.reduce((total: number, sec: any) => {
          if (sec.collapsible) {
            return total + Math.min(sec.widgets.length, sec.numUncollapsibleWidgets ?? 0);
          }
          return total + sec.widgets.length;
        }, 0);

      // 1. Default North American unenriched celebration card
      const naCard = AddOn.buildCelebrationCard(
        { id: 'evt_na_collapse', summary: "Sarah's Birthday 🎂" },
        { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        'primary',
        'evt_na_collapse',
        'en-US'
      );
      assertCardButtonInvariants(naCard);
      expect(countInitialVisibleWidgets(naCard)).toBe(13);

      const statusSection = naCard.sections[0];
      expect(statusSection.collapsible).toBe(false);
      expect(statusSection.widgets[1].buttons[0].style).toBe('BORDERLESS');

      const greetingSection = naCard.sections[1];
      expect(greetingSection.header).toContain('Suggested Greeting');
      expect(greetingSection.collapsible).toBe(true);
      expect(greetingSection.numUncollapsibleWidgets).toBe(2);
      expect(greetingSection.widgets.map((w: any) => w.type)).toEqual([
        'TextInput',
        'ButtonSet',
        'SelectionInput',
        'SelectionInput',
        'SelectionInput',
        'TextInput',
        'TextInput',
        'SelectionInput',
        'TextInput',
        'TextInput',
        'TextInput',
        'TextInput',
        'SelectionInput',
        'ButtonSet',
        'TextInput',
        'SelectionInput',
        'ButtonSet',
      ]);
      const greetingBtns = greetingSection.widgets[1].buttons;
      expect(greetingBtns.find((b: any) => b.text.includes('Regenerate')).style).toBe('BORDERLESS');
      expect(greetingBtns.find((b: any) => b.text.includes('WhatsApp')).style).toBe('OUTLINED');
      expect(greetingBtns.find((b: any) => b.text.includes('Email')).style).toBe('BORDERLESS');
      const saveProfileBtn = greetingSection.widgets[greetingSection.widgets.length - 1].buttons[0];
      expect(saveProfileBtn.style).toBe('BORDERLESS');

      const floristSection = naCard.sections[2];
      expect(floristSection.header).toContain('FloristOne');
      expect(floristSection.collapsible).toBe(true);
      expect(floristSection.numUncollapsibleWidgets).toBe(6);
      // Bouquet #1's order ButtonSet is widget index 5, visible above the Show more fold
      expect(floristSection.widgets[5].type).toBe('ButtonSet');
      const floristBtnSets = floristSection.widgets.filter((w: any) => w.type === 'ButtonSet');
      expect(floristBtnSets.map((bs: any) => bs.buttons[0].style)).toEqual([
        'FILLED',
        'OUTLINED',
        'OUTLINED',
      ]);

      const moreSection = naCard.sections[3];
      expect(moreSection.header).toContain('More Gifts');
      expect(moreSection.collapsible).toBe(false);
      expect(moreSection.widgets[1].buttons[0].style).toBe('OUTLINED');

      const reminderSection = naCard.sections[4];
      expect(reminderSection.header).toContain('Reminder & Sync Settings');
      expect(reminderSection.collapsible).toBe(true);
      expect(reminderSection.numUncollapsibleWidgets).toBe(0);
      const reminderBtnSet = reminderSection.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(
        reminderBtnSet.buttons.find((b: any) => b.text === 'Save Reminder Settings').style
      ).toBe('OUTLINED');
      expect(reminderBtnSet.buttons.find((b: any) => b.text === 'Scan Calendar').style).toBe(
        'OUTLINED'
      );

      const disclosureSection = naCard.sections[5];
      expect(disclosureSection.header).toContain('Disclosure');
      expect(disclosureSection.collapsible).toBe(false);
      expect(disclosureSection.widgets[0].bottomLabel).toContain('FloristOne');
      expect(disclosureSection.widgets[0].bottomLabel).not.toContain('Giftcards.com');
      expect(disclosureSection.widgets[0].bottomLabel).not.toContain('Amazon');
      expect(disclosureSection.widgets[0].bottomLabel).not.toContain('digital gift cards');

      // Homepage card collapses secondary sections with zero uncollapsible widgets while keeping Ready to Celebrate and Disclosure expanded
      const homepageCard = AddOn.onCalendarHomepage({});
      const homepageReadySection = homepageCard.sections.find(
        (s: any) => s.header === 'Ready to Celebrate'
      );
      expect(homepageReadySection).toBeDefined();
      expect(homepageReadySection.collapsible).toBe(false);
      expect(homepageReadySection.widgets[0].bottomLabel).toContain(
        'Select any calendar event to view bouquets.'
      );
      expect(
        homepageCard.sections.find((s: any) => s.header === 'Single Event View')
      ).toBeUndefined();

      const homepageQuickAddSection = homepageCard.sections.find(
        (s: any) => s.header === 'Quick Add Celebration'
      );
      expect(homepageQuickAddSection).toBeDefined();
      expect(homepageQuickAddSection.collapsible).toBe(true);
      expect(homepageQuickAddSection.numUncollapsibleWidgets).toBe(0);

      const homepageReminderSection = homepageCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(homepageReminderSection).toBeDefined();
      expect(homepageReminderSection.collapsible).toBe(true);
      expect(homepageReminderSection.numUncollapsibleWidgets).toBe(0);

      const homepageAccountSection = homepageCard.sections.find(
        (s: any) => s.header && s.header.includes('Account & Authorization')
      );
      expect(homepageAccountSection).toBeDefined();
      expect(homepageAccountSection.collapsible).toBe(true);
      expect(homepageAccountSection.numUncollapsibleWidgets).toBe(0);

      const homepageDisclosureSection = homepageCard.sections.find(
        (s: any) => s.header && s.header.includes('Disclosure')
      );
      expect(homepageDisclosureSection).toBeDefined();
      expect(homepageDisclosureSection.collapsible).toBe(false);

      // 2. Enriched NA card styles Undo Enrichment as BORDERLESS
      const enrichedCard = AddOn.buildCelebrationCard(
        { id: 'evt_na_enriched', summary: "Sarah's Birthday 🎂" },
        { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        'primary',
        'evt_na_enriched',
        'en-US',
        undefined,
        true
      );
      assertCardButtonInvariants(enrichedCard);
      expect(enrichedCard.sections[0].collapsible).toBe(false);
      expect(enrichedCard.sections[0].widgets[1].buttons[0].text).toBe('Undo Enrichment');
      expect(enrichedCard.sections[0].widgets[1].buttons[0].style).toBe('BORDERLESS');

      // 3. Non-North American (en-GB) celebration card collapses florist to policy banner and uses OUTLINED for all 3 bouquets
      const ukCard = AddOn.buildCelebrationCard(
        { id: 'evt_uk_collapse', summary: "Oliver's Birthday 🎂" },
        { recipientName: 'Oliver', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        'primary',
        'evt_uk_collapse',
        'en-GB'
      );
      assertCardButtonInvariants(ukCard);
      const ukFloristSection = ukCard.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(ukFloristSection.collapsible).toBe(true);
      expect(ukFloristSection.numUncollapsibleWidgets).toBe(1);
      const ukFloristBtnSets = ukFloristSection.widgets.filter((w: any) => w.type === 'ButtonSet');
      expect(ukFloristBtnSets.map((bs: any) => bs.buttons[0].style)).toEqual([
        'OUTLINED',
        'OUTLINED',
        'OUTLINED',
      ]);

      // 4. Verified digital gift card partners (NA and en-GB)
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      try {
        const naGcCard = AddOn.buildCelebrationCard(
          { id: 'evt_na_gc', summary: "Sarah's Birthday 🎂" },
          { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_na_gc',
          'en-US'
        );
        assertCardButtonInvariants(naGcCard);
        const naFloristSec = naGcCard.sections.find(
          (s: any) => s.header && s.header.includes('FloristOne')
        );
        expect(
          naFloristSec.widgets.some(
            (w: any) => w.type === 'SelectionInput' && w.fieldName === 'budgetFilter'
          )
        ).toBe(true);
        const naGcSection = naGcCard.sections.find(
          (s: any) => s.header && s.header.includes('Digital Gift Cards')
        );
        expect(naGcSection.collapsible).toBe(true);
        expect(naGcSection.numUncollapsibleWidgets).toBe(3);
        expect(
          naGcSection.widgets.some(
            (w: any) => w.type === 'SelectionInput' && w.fieldName === 'budgetFilter'
          )
        ).toBe(false);
        const naGcBtnSets = naGcSection.widgets.filter((w: any) => w.type === 'ButtonSet');
        expect(naGcBtnSets[0].buttons.map((b: any) => b.style)).toEqual([
          'BORDERLESS',
          'OUTLINED',
          'BORDERLESS',
          'BORDERLESS',
        ]);
        expect(naGcBtnSets[1].buttons.map((b: any) => b.style)).toEqual([
          'BORDERLESS',
          'BORDERLESS',
          'BORDERLESS',
          'BORDERLESS',
        ]);

        const naMoreSection = naGcCard.sections.find(
          (s: any) => s.header && s.header.includes('More Gifts')
        );
        const naMoreButtons = naMoreSection.widgets.find(
          (w: any) => w.type === 'ButtonSet'
        ).buttons;
        expect(naMoreButtons.map((b: any) => b.style)).toEqual(['OUTLINED', 'OUTLINED']);

        const ukGcCard = AddOn.buildCelebrationCard(
          { id: 'evt_uk_gc', summary: "Oliver's Birthday 🎂" },
          { recipientName: 'Oliver', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_uk_gc',
          'en-GB'
        );
        assertCardButtonInvariants(ukGcCard);
        const ukGcSection = ukGcCard.sections.find(
          (s: any) => s.header && s.header.includes('Digital Gift Cards')
        );
        expect(ukGcSection.collapsible).toBe(true);
        expect(ukGcSection.numUncollapsibleWidgets).toBe(5);
        // Budget Filter attaches to giftCardSection when digital gifts render first
        expect(ukGcSection.widgets[0].type).toBe('SelectionInput');
        expect(ukGcSection.widgets[0].fieldName).toBe('budgetFilter');
        const ukGcBtnSets = ukGcSection.widgets.filter((w: any) => w.type === 'ButtonSet');
        expect(ukGcBtnSets[0].buttons.map((b: any) => b.style)).toEqual([
          'BORDERLESS',
          'FILLED',
          'BORDERLESS',
          'BORDERLESS',
        ]);
        const ukGcFloristSec = ukGcCard.sections.find(
          (s: any) => s.header && s.header.includes('FloristOne')
        );
        expect(ukGcFloristSec.numUncollapsibleWidgets).toBe(1);
        expect(
          ukGcFloristSec.widgets.some(
            (w: any) => w.type === 'SelectionInput' && w.fieldName === 'budgetFilter'
          )
        ).toBe(false);
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }

      // 5. Minimal CardSection mock without setCollapsible / setNumUncollapsibleWidgets does not throw
      const origNewCardSection = (global as any).CardService.newCardSection;
      (global as any).CardService.newCardSection = () => {
        const widgets: any[] = [];
        let header = '';
        const minimalSection: any = {
          setHeader(h: string) {
            header = h;
            return minimalSection;
          },
          addWidget(w: any) {
            widgets.push(w);
            return minimalSection;
          },
          build() {
            return {
              type: 'Section',
              header,
              widgets: widgets.map((w) => (w && typeof w.build === 'function' ? w.build() : w)),
            };
          },
        };
        return minimalSection;
      };
      try {
        const compatCard = AddOn.buildCelebrationCard(
          { id: 'evt_minimal_mock', summary: "Alex's Birthday" },
          { recipientName: 'Alex', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_minimal_mock'
        );
        expect(compatCard.type).toBe('Card');
        // Includes the collapsible Snooze Reminder section added to buildCelebrationCard
        expect(compatCard.sections.length).toBe(8);
      } finally {
        (global as any).CardService.newCardSection = origNewCardSection;
      }
    });

    it('enforces single FILLED CTA, dynamic Bouquet #1 fold count (with and without digital fallback CTA), and first-gift-section Budget Filter across NA, past-cutoff, international, and addressless-only states', () => {
      const getAllCardButtons = (card: any) =>
        card.sections.flatMap((sec: any) =>
          sec.widgets.filter((w: any) => w.type === 'ButtonSet').flatMap((w: any) => w.buttons)
        );

      const assertSingleOrZeroFilled = (card: any) => {
        const buttons = getAllCardButtons(card);
        const filled = buttons.filter((b: any) => b.style === 'FILLED');
        const deprecatedText = buttons.filter((b: any) => b.style === 'TEXT');
        expect(deprecatedText).toHaveLength(0);
        expect(filled.length).toBeLessThanOrEqual(1);
        return filled;
      };

      // A. North America before cutoff (floral-first): Bouquet #1 order button is widget #5 (index 4) and above fold
      const naFutureCard = AddOn.buildCelebrationCard(
        {
          id: 'evt_a5_na_future',
          summary: "Sarah's 30th Birthday",
          start: { date: '2027-06-15' },
          end: { date: '2027-06-16' },
        },
        { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        'primary',
        'evt_a5_na_future',
        'en-US'
      );
      const naFilled = assertSingleOrZeroFilled(naFutureCard);
      expect(naFilled).toHaveLength(1);
      expect(naFilled[0].text).toContain('Order on FloristOne');
      const naFlorist = naFutureCard.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(naFlorist.numUncollapsibleWidgets).toBe(6);
      expect(naFlorist.widgets[0].type).toBe('SelectionInput');
      expect(naFlorist.widgets[0].fieldName).toBe('budgetFilter');
      expect(naFlorist.widgets[naFlorist.numUncollapsibleWidgets - 1].type).toBe('ButtonSet');
      expect(naFlorist.widgets[naFlorist.numUncollapsibleWidgets - 1].buttons[0].style).toBe(
        'FILLED'
      );

      // B. North America with optional digital fallback CTA rendered inside floristSection (not demoted) -> numUncollapsibleWidgets = 6
      const fallbackCore = {
        ...AutoGifterCore,
        evaluateDeliveryPolicy: () => ({
          isNorthAmerica: true,
          scopeAndFeeNotice: 'US & Canada local florist delivery · Service fee applies at checkout',
          eventDate: '2027-06-14',
          cutoffStatus: 'sunday_closed',
          cutoffNotice: 'Sunday florist delivery is closed — switch to digital gift cards.',
          isPastCutoff: true,
          recommendDigitalGiftCard: true,
          digitalFallbackCta: 'Need a gift today? Switch to instant digital gift cards',
        }),
        getPartnersForSurface: () => ({
          region: 'US',
          isNorthAmerica: true,
          prioritizeDigitalGiftCards: false,
          digitalGiftCards: [{ id: 'giftcards_com', name: 'Giftcards.com' }],
          floralAvailableInRegion: true,
        }),
        queryUnifiedCatalog: (opts: any) => {
          if (opts && opts.category === 'gift_card') return [];
          return AutoGifterCore.queryUnifiedCatalog(opts);
        },
        buildPartnerUrl: () => 'https://www.giftcards.com/?utm_source=gas_addon',
      };
      const naFallbackCard = AddOn.buildCelebrationCard(
        {
          id: 'evt_a5_na_fallback',
          summary: "Sarah's Sunday Birthday",
          start: { date: '2027-06-14' },
          end: { date: '2027-06-15' },
        },
        { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
        fallbackCore,
        'primary',
        'evt_a5_na_fallback',
        'en-US'
      );
      assertSingleOrZeroFilled(naFallbackCard);
      const fallbackFlorist = naFallbackCard.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(fallbackFlorist.numUncollapsibleWidgets).toBe(7);
      // Widget 6 (index 6) is Bouquet #1's order ButtonSet, right after DatePicker + fallback CTA + image + title
      expect(fallbackFlorist.widgets[3].type).toBe('ButtonSet');
      expect(fallbackFlorist.widgets[3].buttons[0].text).toContain('Switch to instant digital');
      expect(fallbackFlorist.widgets[6].type).toBe('ButtonSet');
      expect(fallbackFlorist.widgets[6].buttons[0].text).toContain('Order on FloristOne');

      // C. Past-cutoff NA with verified digital gift cards + addressless partner: digital renders first with Budget Filter and single FILLED $25 CTA; florist collapses to 1 at bottom
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
        GOODY_PARTNER_ID: 'prod_goody_123',
      });
      try {
        const pastCutoffCard = AddOn.buildCelebrationCard(
          {
            id: 'evt_a5_past_cutoff',
            summary: "Maya's Anniversary",
            start: { date: '2020-01-10' },
            end: { date: '2020-01-11' },
          },
          {
            recipientName: 'Maya',
            celebrationType: 'anniversary',
            occasionCategory: 'anniversary',
          },
          AutoGifterCore,
          'primary',
          'evt_a5_past_cutoff',
          'en-US'
        );
        const pastFilled = assertSingleOrZeroFilled(pastCutoffCard);
        expect(pastFilled).toHaveLength(1);
        expect(pastFilled[0].text).toContain('$25');
        const gcIdx = pastCutoffCard.sections.findIndex(
          (s: any) => s.header && s.header.includes('Digital Gift Cards')
        );
        const floristIdx = pastCutoffCard.sections.findIndex(
          (s: any) => s.header && s.header.includes('FloristOne')
        );
        expect(gcIdx).toBeGreaterThan(-1);
        expect(floristIdx).toBeGreaterThan(gcIdx);
        expect(pastCutoffCard.sections[gcIdx].widgets[0].type).toBe('SelectionInput');
        expect(pastCutoffCard.sections[gcIdx].widgets[0].fieldName).toBe('budgetFilter');
        expect(pastCutoffCard.sections[floristIdx].numUncollapsibleWidgets).toBe(1);
        expect(
          pastCutoffCard.sections[floristIdx].widgets.some(
            (w: any) => w.type === 'SelectionInput' && w.fieldName === 'budgetFilter'
          )
        ).toBe(false);
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }

      // D. Addressless-only fallback (global manual mode with Goody enabled and no gift cards) -> single FILLED on default addressless tier
      AutoGifterCore.configurePartnerCredentials({
        GOODY_PARTNER_ID: 'prod_goody_only',
      });
      try {
        const addrOnlyCard = AddOn.buildCelebrationCard(
          {
            id: 'evt_a5_addr_only',
            summary: "Liam's Birthday",
            start: { date: '2027-06-15' },
            end: { date: '2027-06-16' },
          },
          { recipientName: 'Liam', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_a5_addr_only',
          'en-US',
          { recipientRegion: 'GLOBAL' }
        );
        const addrFilled = assertSingleOrZeroFilled(addrOnlyCard);
        expect(addrFilled).toHaveLength(1);
        expect(addrFilled[0].text).toContain('Gift Link');
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });

    it('falls back safely in buildCelebrationCard when item names are missing and guards null reminder settings', () => {
      const sample = AutoGifterCore.getBestsellers('birthday', 1)[0];
      const fallbackCore = {
        ...AutoGifterCore,
        getBestsellers: () => [
          { ...sample, name: 'Pink Posh Bouquet', price: 89.95 },
          { ...sample, id: 'B99', name: 'Name Only Bouquet', price: undefined },
          { ...sample, id: 'B98', name: '', price: 65 },
        ],
      };

      const card = AddOn.buildCelebrationCard(
        { id: 'evt_fallback_labels', summary: "Alex's Birthday" },
        { recipientName: 'Alex', celebrationType: 'birthday', occasionCategory: 'birthday' },
        fallbackCore,
        'primary',
        'evt_fallback_labels'
      );

      const floristSection = card.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      const buttonSets = floristSection.widgets.filter((w: any) => w.type === 'ButtonSet');
      expect(buttonSets.map((bs: any) => bs.buttons[0].text)).toEqual([
        '🛒 Order on FloristOne: Pink Posh Bouquet',
        '🛒 Order on FloristOne: Name Only Bouquet',
        '🛒 Order on FloristOne',
      ]);

      // Guard null createReminderSettingsSection() without throwing
      const origNewSelectionInput = (global as any).CardService.newSelectionInput;
      (global as any).CardService.newSelectionInput = () => {
        const input = origNewSelectionInput();
        const origSetFieldName = input.setFieldName.bind(input);
        input.setFieldName = (name: string) => {
          if (name === 'reminders') {
            throw new Error('Reminder section unavailable');
          }
          return origSetFieldName(name);
        };
        return input;
      };
      try {
        expect(AddOn.createReminderSettingsSection()).toBeNull();
        const cardWithoutSettings = AddOn.buildCelebrationCard(
          { id: 'evt_null_settings', summary: "Alex's Birthday" },
          { recipientName: 'Alex', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_null_settings'
        );
        expect(cardWithoutSettings).toBeDefined();
        expect(cardWithoutSettings.sections.every((s: any) => s !== null)).toBe(true);
      } finally {
        (global as any).CardService.newSelectionInput = origNewSelectionInput;
      }
    });

    it('wraps text on fallback cards, aligns appsscript.json rose theme, and avoids Auto-Gifter jargon or raw errors', () => {
      const manifestPath = path.resolve(__dirname, '../appsscript.json');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      expect(manifest.addOns.common.layoutProperties.primaryColor).toBe('#E11D48');
      expect(manifest.addOns.common.layoutProperties.secondaryColor).toBe('#9F1239');

      const nonCelCard = AddOn.buildNonCelebrationCard({ summary: 'Team Standup' });
      expect(nonCelCard.sections[0].widgets[0].wrapText).toBe(true);

      const emptyCard = AddOn.buildEmptyCard('Sample notice');
      expect(emptyCard.sections[0].widgets[0].wrapText).toBe(true);

      // onCalendarEventOpen runtime error must not leak raw exception or Auto-Gifter jargon
      const origGet = (global as any).Calendar.Events.get;
      (global as any).Calendar.Events.get = () => {
        throw new Error('SECRET_INTERNAL_STACK_12345');
      };
      try {
        const errCard = AddOn.onCalendarEventOpen({ calendar: { id: 'evt_boom' } });
        const errWidget = errCard.sections[0].widgets[0];
        expect(errWidget.wrapText).toBe(true);
        expect(errWidget.bottomLabel).not.toContain('Auto-Gifter');
        expect(errWidget.bottomLabel).not.toContain('SECRET_INTERNAL_STACK_12345');
      } finally {
        (global as any).Calendar.Events.get = origGet;
      }
    });

    it('renders clean non-intrusive card when opened event is not a celebration', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_standup',
        summary: 'Team Standup',
        start: { dateTime: '2026-10-02T09:00:00Z' },
        end: { dateTime: '2026-10-02T09:30:00Z' },
      });

      const card = AddOn.onCalendarEventOpen({ calendar: { id: 'evt_standup' } });
      expect(card.type).toBe('Card');
      expect(card.header.subtitle).toBe('No Celebration Detected');
      expect(card.header.imageAltText).toBe('Yearly logo');

      // No gift sections rendered
      const giftSection = card.sections.find((s: any) => s.header === 'Gift Card Options');
      expect(giftSection).toBeUndefined();
    });

    it('renders clean fallback card when event id is missing or not found', () => {
      const card = AddOn.onCalendarEventOpen(null);
      expect(card.type).toBe('Card');
      expect(card.sections[0].header).toBe('Event Status');
      expect(card.sections[0].widgets[0].text).toContain('No calendar event selected');

      const card2 = AddOn.onCalendarEventOpen({ calendar: { id: 'non_existent' } });
      expect(card2.type).toBe('Card');
      expect(card2.sections[0].header).toBe('Event Status');
      expect(card2.sections[0].widgets[0].text).toContain('not be found');
    });

    it('renders homepage card on onCalendarHomepage', () => {
      const card = AddOn.onCalendarHomepage({});
      expect(card.type).toBe('Card');
      expect(card.header.title).toMatch(/Auto-Gifter|Yearly/);
      expect(card.header.imageAltText).toBe('Yearly logo');
      expect(card.sections[0].header).toBe('Ready to Celebrate');
    });

    it('gracefully skips setImageAltText when CardHeader mock omits it', () => {
      const originalNewCardHeader = (global as any).CardService.newCardHeader;
      (global as any).CardService.newCardHeader = () => {
        const state: Record<string, any> = {};
        const minimalHeader: any = {
          setTitle(t: string) {
            state.title = t;
            return minimalHeader;
          },
          setSubtitle(s: string) {
            state.subtitle = s;
            return minimalHeader;
          },
          setImageUrl(u: string) {
            state.imageUrl = u;
            return minimalHeader;
          },
          build() {
            return { ...state };
          },
        };
        return minimalHeader;
      };
      try {
        const card = AddOn.onCalendarHomepage({});
        expect(card.type).toBe('Card');
        expect(card.header.imageUrl).toBe('https://yearly.click/assets/icon-128.png');
        expect(card.header.imageAltText).toBeUndefined();
      } finally {
        (global as any).CardService.newCardHeader = originalNewCardHeader;
      }
    });

    it('handles onSyncAllCelebrations without installing weekly trigger by default, and installs/removes trigger on explicit opt-in/opt-out', () => {
      const future = new Date(Date.now() + 5 * 86400000);
      const yyyy = future.getFullYear();
      const mm = String(future.getMonth() + 1).padStart(2, '0');
      const dd = String(future.getDate()).padStart(2, '0');
      const nextDay = new Date(yyyy, future.getMonth(), future.getDate() + 1);
      const endStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;

      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sync_test',
        summary: "Daniel's Birthday 🎂",
        start: { date: `${yyyy}-${mm}-${dd}` },
        end: { date: endStr },
      });

      AddOn.saveAutoEnrichOnSyncEnabled(true);
      const resp = AddOn.onSyncAllCelebrations({});
      expect(resp.type).toBe('ActionResponse');
      expect(resp.navigation).toBeDefined();
      const card = resp.navigation.pushCard;
      expect(card.type).toBe('Card');
      expect(card.header.subtitle).toBe('Calendar Sync Complete');
      expect(card.header.imageAltText).toBe('Yearly logo');
      expect(card.sections[0].widgets[0].text).toContain('Celebrations Enriched');
      expect(evt.description).toContain('FloristOne Flower Delivery');

      // Weekly trigger must NOT be installed until user explicitly opts in
      expect(
        MockScriptApp.getProjectTriggers().some(
          (t) => t.getHandlerFunction() === 'autoSyncWeeklyTrigger'
        )
      ).toBe(false);

      // Opt into weekly auto-sync
      AddOn.onSaveAddonSettings({
        formInputs: { reminders: ['7', '3'], weeklyAutoSync: ['true'] },
      });
      expect(
        MockScriptApp.getProjectTriggers().some(
          (t) => t.getHandlerFunction() === 'autoSyncWeeklyTrigger'
        )
      ).toBe(true);

      // Disable weekly auto-sync -> trigger is deleted
      AddOn.onSaveAddonSettings({
        formInputs: { reminders: ['7', '3'] },
      });
      expect(
        MockScriptApp.getProjectTriggers().some(
          (t) => t.getHandlerFunction() === 'autoSyncWeeklyTrigger'
        )
      ).toBe(false);
    });

    it('autoSyncWeeklyTrigger scans and enriches upcoming celebrations in background', () => {
      const future = new Date(Date.now() + 7 * 86400000);
      const yyyy = future.getFullYear();
      const mm = String(future.getMonth() + 1).padStart(2, '0');
      const dd = String(future.getDate()).padStart(2, '0');
      const nextDay = new Date(yyyy, future.getMonth(), future.getDate() + 1);
      const endStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;

      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_weekly_bg',
        summary: "Maya's Birthday 🎂",
        start: { date: `${yyyy}-${mm}-${dd}` },
        end: { date: endStr },
      });

      AddOn.saveAutoEnrichOnSyncEnabled(true);
      AddOn.autoSyncWeeklyTrigger();
      expect(evt.description).toContain('FloristOne Flower Delivery');
      expect(evt.reminders?.overrides?.length).toBe(2);
    });

    it('handles action callbacks onRegenerateGreeting, onShareGreetingWhatsApp, onShareGreetingEmail, and onSaveAddonSettings', () => {
      const regResp = AddOn.onRegenerateGreeting({
        parameters: { recipientName: 'Sarah', celebrationType: 'birthday', currentTone: 'warm' },
      });
      expect(regResp.type).toBe('ActionResponse');
      expect(regResp.notification.text).toContain('warm');

      const waResp = AddOn.onShareGreetingWhatsApp({
        parameters: { recipientName: 'Sarah', celebrationType: 'birthday' },
        formInput: { greetingText: 'Live WhatsApp greeting for Sarah!' },
      });
      expect(waResp.type).toBe('ActionResponse');
      expect(waResp.openLink.url).toContain('https://api.whatsapp.com/send?text=');
      expect(decodeURIComponent(waResp.openLink.url)).toContain(
        'Live WhatsApp greeting for Sarah!'
      );

      const emailResp = AddOn.onShareGreetingEmail({
        parameters: { recipientName: 'Sarah', celebrationType: 'birthday' },
        formInput: { greetingText: 'Live Gmail greeting for Sarah!' },
      });
      expect(emailResp.type).toBe('ActionResponse');
      expect(emailResp.openLink.url).toContain('https://mail.google.com/mail/?view=cm&fs=1&su=');
      expect(decodeURIComponent(emailResp.openLink.url)).toContain(
        'Live Gmail greeting for Sarah!'
      );

      const saveResp = AddOn.onSaveAddonSettings({
        formInputs: { reminders: ['14', '3'] },
      });
      expect(saveResp.type).toBe('ActionResponse');
      expect(MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')).toBe(
        '[14,3]'
      );
    });

    it('prioritizes tiered Global Digital Gift Cards ahead of FloristOne when real credentials are configured for non-US/CA locales', () => {
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      try {
        const event = MockCalendarAdvancedService.addEvent('primary', {
          id: 'evt_intl_bday',
          summary: "Oliver's Birthday 🎂",
          description: 'Bring birthday cake!',
          start: { date: '2026-11-10' },
          end: { date: '2026-11-11' },
        });

        const card = AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt_intl_bday' },
          commonEventObject: { userLocale: 'en-GB' },
        });

        expect(card.sections.length).toBeGreaterThanOrEqual(5);
        // Section 0 is Calendar Reminders & Gift Links; Section 1 is Suggested Greeting;
        // Section 2 is Global Digital Gift Cards (prioritized); Section 3 is FloristOne (US & Canada Only)
        expect(card.sections[0].header).toContain('Calendar Reminders & Gift Links');
        expect(card.sections[1].header).toContain('Suggested Greeting');
        expect(card.sections[2].header).toContain('Global Digital Gift Cards');
        expect(card.sections[3].header).toContain('US & Canada Only');

        const gcButtonSets = card.sections[2].widgets.filter((w: any) => w.type === 'ButtonSet');
        expect(gcButtonSets.length).toBeGreaterThanOrEqual(2);
        // First two verified affiliate partners carry gas_addon UTM attribution
        gcButtonSets.slice(0, 2).forEach((bs: any) => {
          expect(bs.buttons.length).toBe(4); // $15, $25, $50, $100
          bs.buttons.forEach((btn: any) => {
            const url = btn.openLink.url;
            expect(url.startsWith('https://')).toBe(true);
            expect(url).toContain('utm_campaign=gas_addon');
            expect(url).not.toContain('autogifter-20');
          });
        });
        gcButtonSets.forEach((bs: any) => {
          expect(bs.buttons.length).toBe(4);
          bs.buttons.forEach((btn: any) => {
            expect(btn.openLink.url.startsWith('https://')).toBe(true);
            expect(btn.openLink.url).not.toContain('autogifter-20');
          });
        });

        // FloristOne section displays warning top label and digitalFallbackCta button
        const floristPolicyWidget = card.sections[3].widgets.find(
          (w: any) =>
            w.type === 'DecoratedText' &&
            String(w.text || '').includes('Service fee applies at checkout')
        );
        expect(floristPolicyWidget.topLabel).toBe('⚠️ US & Canada Delivery Only');
        const fallbackBtnSet = card.sections[3].widgets.find(
          (w: any) =>
            w.type === 'ButtonSet' &&
            w.buttons.some((b: any) =>
              String(b.text || '').includes('Delivering outside US or Canada?')
            )
        );
        expect(fallbackBtnSet).toBeDefined();
        expect(fallbackBtnSet.buttons[0].openLink.url).toMatch(/^https:\/\//);

        // Zero writes on open; user explicitly clicks Add Gift Links & Reminders
        expect(event.description).toBe('Bring birthday cake!');
        AddOn.onEnrichCalendarEvent({
          parameters: { calendarId: 'primary', eventId: 'evt_intl_bday' },
          commonEventObject: { userLocale: 'en-GB' },
        });

        // Enriched description preserves user notes, emits global gift cards, and omits US/CA-only FloristOne links
        const desc = event.description || '';
        expect(desc.startsWith('Bring birthday cake!')).toBe(true);
        expect(desc).toContain('🌍 Global Digital Gift Cards');
        expect(desc).toContain('https://www.giftcards.com/');
        expect(desc).not.toContain('🌸 FloristOne Flower Delivery');
        expect(desc).not.toContain('floristone.com');
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });
  });

  // =========================================================================
  // 4. Observance Calendar Date Accuracy & Holiday Scanning
  // =========================================================================
  describe('4. Observance Calendar Date Accuracy & Holiday Scanning', () => {
    it("creates bridged celebration event on the EXACT date (not off by one day) for New Year's Eve", () => {
      MockCalendarAdvancedService.addCalendar({
        id: 'en.usa#holiday@group.v.calendar.google.com',
        summary: 'Holidays in United States',
        accessRole: 'reader',
      });

      MockCalendarAdvancedService.addEvent('en.usa#holiday@group.v.calendar.google.com', {
        id: 'evt_nye_2026',
        summary: "New Year's Eve",
        description: 'Holiday observance',
        start: { date: '2026-12-31' },
        end: { date: '2027-01-01' },
      });

      const triggerEvent = {
        calendar: {
          calendarId: 'en.usa#holiday@group.v.calendar.google.com',
          id: 'evt_nye_2026',
        },
      };

      const card = AddOn.onCalendarEventOpen(triggerEvent);
      expect(card).toBeDefined();

      // Zero silent bridging on event open
      expect(MockCalendarAdvancedService.getEventsForCalendar('primary').length).toBe(0);

      // Card renders explicit "Create Editable Reminder Copy" button at top for read-only event
      const actionsSection = card.sections[0];
      expect(actionsSection.header).toContain('Calendar Reminders & Gift Links');
      const copyBtn = actionsSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons)
        .find((b: any) => b.text.includes('Create Editable Reminder Copy'));
      expect(copyBtn).toBeDefined();

      // Explicitly create editable reminder copy
      AddOn.onCreateEditableReminderCopy({
        parameters: {
          calendarId: 'en.usa#holiday@group.v.calendar.google.com',
          eventId: 'evt_nye_2026',
        },
      });

      // Verify the bridged event on primary calendar
      const primaryEvents = MockCalendarAdvancedService.getEventsForCalendar('primary');
      expect(primaryEvents.length).toBeGreaterThanOrEqual(1);
      const bridgedNye = primaryEvents[0];
      expect(bridgedNye.summary).toContain("New Year's Eve");
      expect(bridgedNye.start.date).toBe('2026-12-31'); // Exact 31st, NOT 30th!
      expect(bridgedNye.end.date).toBe('2027-01-01');
      expect(bridgedNye.description).toContain('FloristOne Flower Delivery');
      expect(bridgedNye.reminders?.overrides?.length).toBe(2);
    });

    it('does not silently bridge read-only holiday calendars during onSyncAllCelebrations, and creates exact-date copies on explicit user action', () => {
      MockCalendarAdvancedService.addCalendar({
        id: 'es.spain#holiday@group.v.calendar.google.com',
        summary: 'Festivos en España',
        accessRole: 'reader',
      });

      const now = new Date();
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

      const mothersDayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 5);
      const mothersDayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 6);
      MockCalendarAdvancedService.addEvent('es.spain#holiday@group.v.calendar.google.com', {
        id: 'evt_mothers_day',
        summary: 'Día de la Madre',
        description: 'Observance',
        start: { date: fmt(mothersDayDate) },
        end: { date: fmt(mothersDayEnd) },
      });

      const fathersDayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 10);
      const fathersDayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 11);
      MockCalendarAdvancedService.addEvent('es.spain#holiday@group.v.calendar.google.com', {
        id: 'evt_fathers_day',
        summary: "Father's Day",
        description: 'Observance',
        start: { date: fmt(fathersDayDate) },
        end: { date: fmt(fathersDayEnd) },
      });

      const resp = AddOn.onSyncAllCelebrations({});
      expect(resp).toBeDefined();

      // Zero silent bridging to primary calendar
      expect(MockCalendarAdvancedService.getEventsForCalendar('primary').length).toBe(0);

      // Explicit user action creates exact-date editable copies
      AddOn.onCreateEditableReminderCopy({
        parameters: {
          calendarId: 'es.spain#holiday@group.v.calendar.google.com',
          eventId: 'evt_mothers_day',
        },
      });
      AddOn.onCreateEditableReminderCopy({
        parameters: {
          calendarId: 'es.spain#holiday@group.v.calendar.google.com',
          eventId: 'evt_fathers_day',
        },
      });

      const primaryEvents = MockCalendarAdvancedService.getEventsForCalendar('primary');
      const mBridged = primaryEvents.find((e) => e.summary.includes('Día de la Madre'));
      expect(mBridged).toBeDefined();
      expect(mBridged?.start.date).toBe(fmt(mothersDayDate));

      const fBridged = primaryEvents.find((e) => e.summary.includes("Father's Day"));
      expect(fBridged).toBeDefined();
      expect(fBridged?.start.date).toBe(fmt(fathersDayDate));
    });

    it('tags AddOn sidebar order/browse links with gas_addon sub_id, gas_cal_desc on event descriptions, and honors configured floristAffiliateId', () => {
      MockPropertiesService.getUserProperties().setProperty('floristAffiliateId', '88776655');

      const event = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_aff_anniv',
        summary: 'Wedding Anniversary 💍',
        description: '',
        start: { date: '2026-10-05' },
        end: { date: '2026-10-06' },
      });

      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_aff_anniv' },
      });

      // Zero write on open; user explicitly enriches
      expect(event.description).toBe('');
      AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_aff_anniv' },
      });

      // Enriched calendar description should use gas_cal_desc surface + configured affiliateId over HTTPS
      expect(event.description).not.toContain('http://www.floristone.com');
      expect(event.description).toContain('affiliateid=88776655');
      expect(event.description).toContain('sub_id=gas_cal_desc__anniversary__slot1');
      expect(event.description).toContain('sub_id=gas_cal_desc__anniversary__browse');

      // Sidebar bouquet order buttons should use gas_addon surface + slot index
      const floristSection = card.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(floristSection).toBeDefined();
      const orderBtnSets = floristSection.widgets.filter(
        (w: any) =>
          w.type === 'ButtonSet' &&
          w.buttons.some((b: any) => String(b.text || '').includes('Order on FloristOne'))
      );
      expect(orderBtnSets.length).toBeGreaterThanOrEqual(2);
      expect(orderBtnSets[0].buttons[0].openLink.url).toContain(
        'https://www.floristone.com/cart.cfm?'
      );
      expect(orderBtnSets[0].buttons[0].openLink.url).toContain('affiliateid=88776655');
      expect(orderBtnSets[0].buttons[0].openLink.url).toContain(
        'sub_id=gas_addon__anniversary__slot1'
      );
      expect(orderBtnSets[1].buttons[0].openLink.url).toContain(
        'sub_id=gas_addon__anniversary__slot2'
      );

      // Sidebar browse button should use core.getFloristOneBrowseUrl with gas_addon__anniversary__browse
      const moreSection = card.sections.find(
        (s: any) => s.header && s.header.includes('More Gifts')
      );
      expect(moreSection).toBeDefined();
      const browseBtnSet = moreSection.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(browseBtnSet.buttons[0].openLink.url).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=88776655&sub_id=gas_addon__anniversary__browse'
      );
    });
  });

  // =========================================================================
  // 5. Sync Locks, Time Budgets, Skip Checks, Target-First Lookup & Telemetry
  // =========================================================================
  describe('5. Sync Locks, Time Budgets, Skip Checks, Target-First Lookup & Telemetry', () => {
    function futureDateStrings(offsetDays: number) {
      const start = new Date();
      start.setDate(start.getDate() + offsetDays);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return { startDate: fmt(start), endDate: fmt(end) };
    }

    const ENRICHED_DESC =
      '🌸 FloristOne Flower Delivery\n<a href="https://www.floristone.com/cart.cfm?pid=1&affiliateid=2026097209">Order</a>';

    it('isAlreadyEnriched identifies current enriched descriptions and rejects plain or legacy formats', () => {
      expect(AddOn.isAlreadyEnriched(ENRICHED_DESC)).toBe(true);
      expect(AddOn.isAlreadyEnriched('')).toBe(false);
      expect(AddOn.isAlreadyEnriched('Just a birthday note')).toBe(false);
      expect(AddOn.isAlreadyEnriched(ENRICHED_DESC + '\n🔔 Reminder')).toBe(false);
      expect(
        AddOn.isAlreadyEnriched(
          '<a href="https://www.floristone.com/x">x</a> http://www.floristone.com/index.cfm'
        )
      ).toBe(false);
    });

    it('onSyncAllCelebrations acquires and releases LockService.getUserLock() and notifies when already locked', () => {
      const userLock = MockLockService.getUserLock();
      userLock.setLocked(true);

      const resp = AddOn.onSyncAllCelebrations({});
      expect(resp.type).toBe('ActionResponse');
      expect(resp.notification.text).toContain('already in progress');
      expect(userLock.tryLockCalls).toBe(1);
      expect(userLock.releaseLockCalls).toBe(0);

      userLock.reset();
      const syncResp = AddOn.onSyncAllCelebrations({});
      expect(syncResp.type).toBe('ActionResponse');
      expect(syncResp.navigation.pushCard.type).toBe('Card');
      expect(userLock.tryLockCalls).toBeGreaterThanOrEqual(2);
      expect(userLock.releaseLockCalls).toBe(userLock.tryLockCalls);
      expect(userLock.hasLock()).toBe(false);
      expect(
        MockPropertiesService.getUserProperties().getProperty(AddOn.SYNC_LEASE_PROP_KEY)
      ).toBeNull();
    });

    it('onSyncAllCelebrations stops before applyPopupReminders and enrichCalendarEvent once 3500ms elapses, skips already enriched events, and renders truthful counts & statuses', () => {
      const d1 = futureDateStrings(2);
      const d2 = futureDateStrings(4);
      const d3 = futureDateStrings(6);

      const alreadyEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_already_active',
        summary: "Alice's Birthday 🎂",
        description: ENRICHED_DESC,
        start: { date: d1.startDate },
        end: { date: d1.endDate },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 9420 },
            { method: 'popup', minutes: 3660 },
          ],
        },
      });

      const enrichEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_will_enrich',
        summary: "Bob's Birthday 🎂",
        description: '',
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });

      const pendingEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_budget_pending',
        summary: "Clara's Birthday 🎂",
        description: '',
        start: { date: d3.startDate },
        end: { date: d3.endDate },
      });

      let fakeNow = Date.now();
      const dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
      const origPatch = MockCalendarAdvancedService.Events.patch;
      const patchCalls: Array<{ eventId: string; hasDescription: boolean; hasReminders: boolean }> =
        [];
      const patchSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'patch')
        .mockImplementation((patch: any, calId: string, eventId: string) => {
          patchCalls.push({
            eventId,
            hasDescription: Boolean(patch && patch.description),
            hasReminders: Boolean(patch && patch.reminders),
          });
          const res = origPatch(patch, calId, eventId);
          // Simulate 3600ms elapsed right after enriching Bob's Birthday
          if (eventId === 'evt_will_enrich' && patch && patch.description) {
            fakeNow += 3600;
          }
          return res;
        });

      try {
        AddOn.saveAutoEnrichOnSyncEnabled(true);
        const resp = AddOn.onSyncAllCelebrations({});
        expect(resp.type).toBe('ActionResponse');
        const card = resp.navigation.pushCard;
        expect(card.type).toBe('Card');

        // Alice's already-enriched event must NOT have its description rewritten
        expect(patchCalls.some((c) => c.eventId === 'evt_already_active' && c.hasDescription)).toBe(
          false
        );
        expect(alreadyEvt.description).toBe(ENRICHED_DESC);

        // Bob's event should be enriched
        expect(enrichEvt.description).toContain('FloristOne Flower Delivery');

        // Clara's event must NOT receive reminder or description writes after 3500ms budget expires
        expect(patchCalls.some((c) => c.eventId === 'evt_budget_pending')).toBe(false);
        expect(pendingEvt.description).toBe('');
        expect(pendingEvt.reminders).toBeUndefined();

        // Verify truthful summary counts
        const summarySection = card.sections[0];
        expect(summarySection.widgets[0].text).toContain('1 Celebrations Enriched');
        expect(summarySection.widgets[0].bottomLabel).toContain('Newly enriched: 1');
        expect(summarySection.widgets[0].bottomLabel).toContain('Already active: 1');
        expect(summarySection.widgets[0].bottomLabel).toContain('Pending: 1');

        // Verify pending note widget is shown
        const pendingNote = summarySection.widgets.find(
          (w: any) => w.topLabel === 'Remaining Celebrations'
        );
        expect(pendingNote).toBeDefined();
        expect(pendingNote.text).toContain('1 pending');

        // Verify per-item status labels (Active, Enriched, Pending)
        const listSection = card.sections[1];
        expect(listSection.widgets).toHaveLength(3);
        expect(listSection.widgets[0].bottomLabel).toContain('Active');
        expect(listSection.widgets[1].bottomLabel).toContain('Enriched');
        expect(listSection.widgets[2].bottomLabel).toContain('Pending');
      } finally {
        patchSpy.mockRestore();
        dateNowSpy.mockRestore();
      }
    });

    it('ensureWeeklyTriggerInstalled uses LockService.getUserLock() and skips when lock is held', () => {
      const userLock = MockLockService.getUserLock();
      userLock.setLocked(true);

      AddOn.ensureWeeklyTriggerInstalled();
      expect(MockScriptApp.getProjectTriggers()).toHaveLength(0);
      expect(userLock.tryLockCalls).toBe(1);
      expect(userLock.releaseLockCalls).toBe(0);

      userLock.reset();
      AddOn.ensureWeeklyTriggerInstalled();
      expect(MockScriptApp.getProjectTriggers()).toHaveLength(1);
      expect(userLock.tryLockCalls).toBe(1);
      expect(userLock.releaseLockCalls).toBe(1);
      expect(userLock.hasLock()).toBe(false);
    });

    it('autoSyncWeeklyTrigger acquires/releases user lock, skips already enriched events, enforces 270000ms budget, and invokes Observability.measure with gas_trigger', () => {
      const d1 = futureDateStrings(3);
      const d2 = futureDateStrings(5);
      const d3 = futureDateStrings(7);

      const alreadyEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_active',
        summary: "Elena's Birthday 🎂",
        description: ENRICHED_DESC,
        start: { date: d1.startDate },
        end: { date: d1.endDate },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 9420 },
            { method: 'popup', minutes: 3660 },
          ],
        },
      });

      const enrichEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_new',
        summary: "Marco's Birthday 🎂",
        description: '',
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });

      const budgetEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_budget',
        summary: "Nora's Birthday 🎂",
        description: '',
        start: { date: d3.startDate },
        end: { date: d3.endDate },
      });

      let fakeNow = Date.now();
      const dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
      const measureSpy = jest.spyOn(Observability, 'measure');
      const logSpy = jest.spyOn(Observability, 'log');
      const origPatch = MockCalendarAdvancedService.Events.patch;
      const patchCalls: Array<{ eventId: string; hasDescription: boolean }> = [];
      const patchSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'patch')
        .mockImplementation((patch: any, calId: string, eventId: string) => {
          patchCalls.push({ eventId, hasDescription: Boolean(patch && patch.description) });
          const res = origPatch(patch, calId, eventId);
          if (eventId === 'evt_wk_new') {
            fakeNow += 275000;
          }
          return res;
        });

      try {
        AddOn.saveAutoEnrichOnSyncEnabled(true);
        const result = AddOn.autoSyncWeeklyTrigger();

        // Short user lock sections acquired and balanced, and sync lease released
        const userLock = MockLockService.getUserLock();
        expect(userLock.tryLockCalls).toBeGreaterThanOrEqual(2);
        expect(userLock.releaseLockCalls).toBe(userLock.tryLockCalls);
        expect(userLock.hasLock()).toBe(false);
        expect(
          MockPropertiesService.getUserProperties().getProperty(AddOn.SYNC_LEASE_PROP_KEY)
        ).toBeNull();

        // Already enriched event skipped
        expect(patchCalls.some((c) => c.eventId === 'evt_wk_active' && c.hasDescription)).toBe(
          false
        );
        expect(alreadyEvt.description).toBe(ENRICHED_DESC);

        // New event enriched before budget expired
        expect(enrichEvt.description).toContain('FloristOne Flower Delivery');

        // Event after 270000ms budget was skipped
        expect(patchCalls.some((c) => c.eventId === 'evt_wk_budget')).toBe(false);
        expect(budgetEvt.description).toBe('');

        expect(result).toMatchObject({
          totalScanned: 3,
          newlyEnriched: 1,
          alreadyEnriched: 1,
          budgetExhausted: true,
        });

        // Observability.measure invoked with 'gas_trigger'
        expect(measureSpy).toHaveBeenCalledWith(
          'AddOn:autoSyncWeeklyTrigger',
          'autoSyncWeeklyTrigger',
          expect.any(Function),
          'gas_trigger'
        );

        // PII check: logged payloads must never include celebrant names
        const serializedLogs = JSON.stringify(logSpy.mock.calls);
        expect(serializedLogs).not.toContain('Elena');
        expect(serializedLogs).not.toContain('Marco');
        expect(serializedLogs).not.toContain('Nora');
      } finally {
        patchSpy.mockRestore();
        measureSpy.mockRestore();
        logSpy.mockRestore();
        dateNowSpy.mockRestore();
      }
    });

    it('autoSyncWeeklyTrigger skips cleanly when LockService.getUserLock() is held', () => {
      const userLock = MockLockService.getUserLock();
      userLock.setLocked(true);

      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      try {
        const result = AddOn.autoSyncWeeklyTrigger();
        expect(result).toEqual({ skippedDueToLock: true });
        expect(listSpy).not.toHaveBeenCalled();
        expect(userLock.releaseLockCalls).toBe(0);
      } finally {
        listSpy.mockRestore();
      }
    });

    it('findCalendarEvent resolves from target calendar without calling Calendar.CalendarList.list(), and falls back only on miss', () => {
      MockCalendarAdvancedService.addCalendar({
        id: 'secondary@group.calendar.google.com',
        summary: 'Family Calendar',
        accessRole: 'owner',
      });
      MockCalendarAdvancedService.addEvent('secondary@group.calendar.google.com', {
        id: 'evt_family_bday',
        summary: "Mom's Birthday 🎂",
        start: { date: '2026-11-10' },
        end: { date: '2026-11-11' },
      });

      const listCalSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');
      try {
        // Direct hit on secondary calendar -> zero CalendarList.list calls
        const direct = AddOn.findCalendarEvent(
          'secondary@group.calendar.google.com',
          'evt_family_bday'
        );
        expect(direct).not.toBeNull();
        expect(direct.id).toBe('evt_family_bday');
        expect(direct._calendarId).toBe('secondary@group.calendar.google.com');
        expect(listCalSpy).not.toHaveBeenCalled();

        // Miss on wrong target calendar -> falls back to CalendarList.list and finds event
        const fallback = AddOn.findCalendarEvent('wrong_cal_id', 'evt_family_bday');
        expect(fallback).not.toBeNull();
        expect(fallback.id).toBe('evt_family_bday');
        expect(fallback._calendarId).toBe('secondary@group.calendar.google.com');
        expect(listCalSpy).toHaveBeenCalledTimes(1);
      } finally {
        listCalSpy.mockRestore();
      }
    });
  });

  // =========================================================================
  // 6. Timezone-Aware Reminders & Trigger TZ
  // =========================================================================
  describe('6. Timezone-Aware Reminders & Trigger TZ', () => {
    it('computes accurate local 11:00 AM reminder offsets for timed events in negative (America/New_York) and positive (Asia/Tokyo) UTC offsets', () => {
      // 2026-07-15T18:00:00Z is:
      // - 14:00 (2:00 PM) in America/New_York (EDT, UTC-4) -> 1d before at 11:00 AM EDT = 1440 + 840 - 660 = 1620 mins
      // - 03:00 (3:00 AM next day) in Asia/Tokyo (JST, UTC+9) -> 1d before at 11:00 AM JST = 1440 + 180 - 660 = 960 mins
      const timedEvent = {
        id: 'evt_tz_test',
        summary: "Mia's Birthday Dinner",
        start: { dateTime: '2026-07-15T18:00:00Z' },
        end: { dateTime: '2026-07-15T20:00:00Z' },
      };

      // Negative UTC offset: America/New_York
      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });
      expect(AddOn.getReminderMinutesFor11Am(timedEvent, 1)).toBe(1620);
      // 7 days before at 11:00 AM EDT = 7*1440 + 840 - 660 = 10260 mins
      expect(AddOn.getReminderMinutesFor11Am(timedEvent, 7)).toBe(10260);

      // Positive UTC offset: Asia/Tokyo
      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'Asia/Tokyo',
      });
      expect(AddOn.getReminderMinutesFor11Am(timedEvent, 1)).toBe(960);
      // 3 days before at 11:00 AM JST = 3*1440 + 180 - 660 = 3840 mins
      expect(AddOn.getReminderMinutesFor11Am(timedEvent, 3)).toBe(3840);
    });

    it('falls back to Session.getScriptTimeZone() when primary calendar timezone is unavailable', () => {
      MockSession.setScriptTimeZone('Europe/London');
      const getSpy = jest
        .spyOn(MockCalendarAdvancedService.CalendarList, 'get')
        .mockImplementation(() => {
          throw new Error('CalendarList unavailable');
        });
      try {
        expect(AddOn.resolveUserTimeZone()).toBe('Europe/London');
      } finally {
        getSpy.mockRestore();
      }
    });

    it('ensureWeeklyTriggerInstalled configures autoSyncWeeklyTrigger with .inTimezone(userTimeZone)', () => {
      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'Asia/Tokyo',
      });

      AddOn.ensureWeeklyTriggerInstalled();
      const triggers = MockScriptApp.getProjectTriggers();
      expect(triggers).toHaveLength(1);
      expect(triggers[0].getHandlerFunction()).toBe('autoSyncWeeklyTrigger');
      expect(triggers[0].getTimeZone()).toBe('Asia/Tokyo');
    });
  });

  // =========================================================================
  // 8. Opt-In Calendar Writes, Additive Reminder Merging & Zero-Reminder Opt-Out
  // =========================================================================
  describe('8. Opt-In Calendar Writes, Additive Reminder Merging & Zero-Reminder Opt-Out', () => {
    it('additively merges Yearly popup reminders with pre-existing email, SMS, and popup alerts (capped at 5)', () => {
      AddOn.onSaveAddonSettings({
        formInputs: { reminders: ['14', '7', '3'] },
      });

      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_merge_alerts',
        summary: "Jordan's Birthday 🎂",
        description: 'Personal note about Jordan',
        start: { date: '2026-11-20' },
        end: { date: '2026-11-21' },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'email', minutes: 30 },
            { method: 'sms', minutes: 60 },
            { method: 'popup', minutes: 15 },
          ],
        },
      });

      AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_merge_alerts' },
      });

      expect(evt.reminders).toEqual({
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 30 },
          { method: 'sms', minutes: 60 },
          { method: 'popup', minutes: 15 },
          { method: 'popup', minutes: (14 * 24 - 11) * 60 },
          { method: 'popup', minutes: (7 * 24 - 11) * 60 },
        ],
      });
      expect(evt.reminders?.overrides?.length).toBe(5);
    });

    it('persists empty reminders [] when all checkboxes are unchecked, shows re-sync guidance, renders all 5 checkboxes unchecked on reopen, and clears reminders on PATCH', () => {
      const saveResp = AddOn.onSaveAddonSettings({
        formInputs: {},
      });
      expect(saveResp.notification.text).toContain('Reminders turned off');
      expect(saveResp.notification.text).toMatch(/re-sync/i);
      expect(AddOn.getUserReminderSettings()).toEqual([]);
      expect(MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')).toBe(
        '[]'
      );

      // Reopening settings must render all 5 reminder checkboxes (14, 7, 3, 1, 0) unchecked + Sync All Celebrations button
      const settingsSection = AddOn.createReminderSettingsSection().build();
      const remindersInput = settingsSection.widgets.find((w: any) => w.fieldName === 'reminders');
      expect(remindersInput).toBeDefined();
      expect(remindersInput.items).toHaveLength(5);
      expect(remindersInput.items.every((item: any) => item.selected === false)).toBe(true);

      const helperText = settingsSection.widgets.find((w: any) => w.type === 'TextParagraph');
      expect(helperText).toBeDefined();
      expect(helperText.text).toMatch(/re-sync/i);

      const btnSet = settingsSection.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(btnSet).toBeDefined();
      expect(
        btnSet.buttons.some(
          (b: any) =>
            b.text.includes('Save Reminder Settings') &&
            b.onClickAction.functionName === 'onSaveAddonSettings'
        )
      ).toBe(true);
      expect(
        btnSet.buttons.some(
          (b: any) =>
            b.text.includes('Scan Calendar') &&
            b.onClickAction.functionName === 'onSyncAllCelebrations'
        )
      ).toBe(true);

      const existingReminders = {
        useDefault: false,
        overrides: [{ method: 'email', minutes: 45 }],
      };
      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_zero_rem',
        summary: "Taylor's Birthday 🎂",
        description: 'Cake order confirmed',
        start: { date: '2026-11-25' },
        end: { date: '2026-11-26' },
        reminders: existingReminders,
      });

      const enrichResp = AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_zero_rem' },
      });
      expect(enrichResp.notification.text).toContain('reminders off');
      expect(enrichResp.navigation.updateCard.sections[0].widgets[0].text).toContain(
        'Reminders Active'
      );

      expect(evt.description).toContain('Cake order confirmed');
      expect(evt.description).toContain('autogifter:start');
      // Muted state clears Calendar reminder overrides so stale alerts stop firing
      expect(evt.reminders).toEqual({ useDefault: false, overrides: [] });
    });

    it('onSyncAllCelebrations scans 365 days by default, enriches up to 10 celebrations out of 15, reports exact counts, and shows Continue Enriching button', () => {
      const makeFutureDate = (daysAhead: number) => {
        const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
        const next = new Date(d.getTime() + 24 * 60 * 60 * 1000);
        const fmt = (dt: Date) =>
          `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        return { startDate: fmt(d), endDate: fmt(next) };
      };

      expect(AddOn.getUserSyncWindowDays()).toBe(365);

      for (let i = 1; i <= 15; i++) {
        const d = makeFutureDate(i * 20); // Spread across 20..300 days (all within 365 days)
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_365_${i}`,
          summary: `Friend${i}'s Birthday 🎂`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
      }

      AddOn.saveAutoEnrichOnSyncEnabled(true);
      const resp = AddOn.onSyncAllCelebrations({});
      expect(resp.type).toBe('ActionResponse');
      const card = resp.navigation.pushCard;
      expect(card.type).toBe('Card');

      const summarySection = card.sections[0];
      expect(summarySection.header).toBe('Sync Results (Next 365 Days)');
      expect(summarySection.widgets[0].text).toContain('10 Celebrations Enriched');
      expect(summarySection.widgets[0].bottomLabel).toContain('Newly enriched: 10');
      expect(summarySection.widgets[0].bottomLabel).toContain('Already active: 0');
      expect(summarySection.widgets[0].bottomLabel).toContain('Pending: 5');
      expect(summarySection.widgets[0].bottomLabel).toContain('for the next 365 days');

      const continueBtnSet = summarySection.widgets.find(
        (w: any) =>
          w.type === 'ButtonSet' &&
          Array.isArray(w.buttons) &&
          w.buttons.some((b: any) => String(b.text || '').includes('Sync Next Batch'))
      );
      expect(continueBtnSet).toBeDefined();
      const continueBtn = continueBtnSet.buttons.find((b: any) =>
        String(b.text || '').includes('Sync Next Batch')
      );
      expect(continueBtn.text).toContain('5 left');
      expect(continueBtn.onClickAction.functionName).toBe('onSyncAllCelebrations');
      expect(continueBtn.onClickAction.parameters).toEqual({
        isContinuation: 'true',
        syncWindowDays: '365',
        cursorCalendarIndex: '0',
        cursorEventOffset: '10',
      });
    });

    it('autoSyncWeeklyTrigger scans the full 365-day window and onSaveAddonSettings persists custom syncWindowDays', () => {
      const d = new Date(Date.now() + 200 * 24 * 60 * 60 * 1000);
      const next = new Date(d.getTime() + 24 * 60 * 60 * 1000);
      const fmt = (dt: Date) =>
        `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const farDate = { startDate: fmt(d), endDate: fmt(next) };
      const farEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_200d',
        summary: "Nora's Birthday 🎂",
        description: '',
        start: { date: farDate.startDate },
        end: { date: farDate.endDate },
      });

      AddOn.saveAutoEnrichOnSyncEnabled(true);
      const summary = AddOn.autoSyncWeeklyTrigger();
      expect(summary.newlyEnriched).toBe(1);
      expect(farEvt.description).toContain('FloristOne Flower Delivery');

      // Persist custom 90-day window via onSaveAddonSettings
      AddOn.onSaveAddonSettings({
        formInputs: {
          reminders: ['7', '3'],
          syncWindowDays: ['90'],
          weeklyAutoSync: [],
        },
      });
      expect(AddOn.getUserSyncWindowDays()).toBe(90);
    });
  });

  // =========================================================================
  // 9. Paginated Batch Sync, Scan Window Selector, Local Dates & Interactive Cards
  // =========================================================================
  describe('9. Paginated Batch Sync, Scan Window Selector, Local Dates & Interactive Cards', () => {
    function futureDateStrings(offsetDays: number) {
      const start = new Date();
      start.setDate(start.getDate() + offsetDays);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return { startDate: fmt(start), endDate: fmt(end) };
    }

    it('onCalendarHomepage discloses the active scan window and renders a 30/90/365-day selector above Sync All Celebrations', () => {
      const card = AddOn.onCalendarHomepage({});
      const readySection = card.sections[0];
      expect(readySection.header).toBe('Ready to Celebrate');

      // Discloses default 365-day window and batch limit
      const introWidget = readySection.widgets[0];
      expect(introWidget.bottomLabel).toContain('365 days');

      // Window selector positioned above the Sync All Celebrations ButtonSet
      const selectorIdx = readySection.widgets.findIndex(
        (w: any) => w.fieldName === 'syncWindowDays'
      );
      const buttonSetIdx = readySection.widgets.findIndex((w: any) => w.type === 'ButtonSet');
      expect(selectorIdx).toBeGreaterThan(-1);
      expect(buttonSetIdx).toBeGreaterThan(selectorIdx);

      const selector = readySection.widgets[selectorIdx];
      expect(selector.type).toBe('SelectionInput');
      expect(selector.inputType).toBe('DROPDOWN');
      expect(selector.items).toEqual([
        expect.objectContaining({ value: '30', selected: false }),
        expect.objectContaining({ value: '90', selected: false }),
        expect.objectContaining({ value: '365', selected: true }),
      ]);
    });

    it('renders unique SelectionInput fieldNames across all sections and a single onSyncAllCelebrations button on onCalendarHomepage', () => {
      const card = AddOn.onCalendarHomepage({});
      const allWidgets = card.sections.flatMap((s: any) => s.widgets || []);
      const selectionInputs = allWidgets.filter((w: any) => w.type === 'SelectionInput');
      const fieldNames = selectionInputs.map((w: any) => w.fieldName);

      expect(fieldNames.length).toBe(new Set(fieldNames).size);
      expect(fieldNames.filter((name: string) => name === 'syncWindowDays')).toHaveLength(1);

      const settingsSection = card.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(settingsSection).toBeDefined();
      const settingsFieldNames = settingsSection.widgets
        .filter((w: any) => w.type === 'SelectionInput')
        .map((w: any) => w.fieldName);
      expect(settingsFieldNames).not.toContain('syncWindowDays');
      expect(settingsFieldNames).toEqual(expect.arrayContaining(['reminders', 'weeklyAutoSync']));

      const allButtons = allWidgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons || []);
      const syncButtons = allButtons.filter(
        (b: any) => b.onClickAction && b.onClickAction.functionName === 'onSyncAllCelebrations'
      );
      expect(syncButtons).toHaveLength(1);

      const settingsButtons = settingsSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons || []);
      expect(
        settingsButtons.some(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onSaveAddonSettings'
        )
      ).toBe(true);
      expect(
        settingsButtons.some(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onSyncAllCelebrations'
        )
      ).toBe(false);
    });

    it('keeps unique SelectionInput fieldNames and retains Sync Window and Sync All Celebrations in buildCelebrationCard', () => {
      const card = AddOn.buildCelebrationCard(
        { id: 'evt_unique_fields', summary: "Jordan's Birthday 🎂" },
        { recipientName: 'Jordan', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        'primary',
        'evt_unique_fields'
      );
      const allWidgets = card.sections.flatMap((s: any) => s.widgets || []);
      const fieldNames = allWidgets
        .filter((w: any) => w.type === 'SelectionInput')
        .map((w: any) => w.fieldName);

      expect(fieldNames.length).toBe(new Set(fieldNames).size);
      expect(fieldNames.filter((name: string) => name === 'syncWindowDays')).toHaveLength(1);

      const settingsSection = card.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(settingsSection).toBeDefined();
      const settingsButtons = settingsSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons || []);
      expect(
        settingsButtons.some(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onSaveAddonSettings'
        )
      ).toBe(true);
      expect(
        settingsButtons.some(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onSyncAllCelebrations'
        )
      ).toBe(true);
    });

    it('enriches at most 10 of 15 celebrations on initial sync (pushCard), shows Sync Next Batch (5 left), and finishes remaining 5 on continuation (updateCard)', () => {
      const events = [];
      for (let i = 1; i <= 15; i++) {
        const d = futureDateStrings(i);
        events.push(
          MockCalendarAdvancedService.addEvent('primary', {
            id: `evt_batch_${i}`,
            summary: `Friend${i}'s Birthday 🎂`,
            description: '',
            start: { date: d.startDate },
            end: { date: d.endDate },
          })
        );
      }

      // Batch 1: initial sync via pushCard (opted into autoEnrichOnSync)
      AddOn.saveAutoEnrichOnSyncEnabled(true);
      const batch1Resp = AddOn.onSyncAllCelebrations({
        formInputs: { syncWindowDays: ['30'] },
      });
      expect(batch1Resp.type).toBe('ActionResponse');
      expect(batch1Resp.navigation.pushCard).toBeDefined();
      expect(batch1Resp.navigation.updateCard).toBeNull();

      const card1 = batch1Resp.navigation.pushCard;
      expect(card1.header.subtitle).toBe('Calendar Sync Summary');
      expect(card1.sections[0].header).toBe('Sync Results (Next 30 Days)');
      expect(card1.sections[0].widgets[0].text).toContain('10 Celebrations Enriched');
      expect(card1.sections[0].widgets[0].bottomLabel).toContain('Newly enriched: 10');
      expect(card1.sections[0].widgets[0].bottomLabel).toContain('Already active: 0');
      expect(card1.sections[0].widgets[0].bottomLabel).toContain('Pending: 5');

      // Verify Sync Next Batch (5 left) and Back to Home buttons
      const navBtnSet1 = card1.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
      expect(navBtnSet1).toBeDefined();
      const nextBtn1 = navBtnSet1.buttons.find((b: any) => b.text === 'Sync Next Batch (5 left)');
      const backBtn1 = navBtnSet1.buttons.find((b: any) => b.text === 'Back to Home');
      expect(nextBtn1).toBeDefined();
      expect(nextBtn1.onClickAction.functionName).toBe('onSyncAllCelebrations');
      expect(nextBtn1.onClickAction.parameters).toEqual({
        isContinuation: 'true',
        syncWindowDays: '30',
        cursorCalendarIndex: '0',
        cursorEventOffset: '10',
      });
      expect(backBtn1).toBeDefined();
      expect(backBtn1.onClickAction.functionName).toBe('onBackToHome');

      // Verify 10 enriched, 5 pending in celebration rows
      const list1 = card1.sections[1];
      expect(list1.widgets).toHaveLength(15);
      expect(list1.widgets.filter((w: any) => w.bottomLabel.includes('Enriched'))).toHaveLength(10);
      expect(list1.widgets.filter((w: any) => w.bottomLabel.includes('Pending'))).toHaveLength(5);

      // Batch 2: click Sync Next Batch -> updates card in place via updateCard and skips the 10 already-active events
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const batch2Resp = AddOn.onSyncAllCelebrations({
        parameters: nextBtn1.onClickAction.parameters,
      });
      try {
        expect(batch2Resp.type).toBe('ActionResponse');
        expect(batch2Resp.navigation.updateCard).toBeDefined();
        expect(batch2Resp.navigation.pushCard).toBeNull();

        // Only the 5 remaining events were patched (zero writes to the 10 already-active events)
        expect(patchSpy).toHaveBeenCalledTimes(5);
        for (let i = 1; i <= 10; i++) {
          expect(patchSpy).not.toHaveBeenCalledWith(expect.anything(), 'primary', `evt_batch_${i}`);
        }

        const card2 = batch2Resp.navigation.updateCard;
        expect(card2.header.subtitle).toBe('Calendar Sync Complete');
        expect(card2.sections[0].widgets[0].text).toContain('5 Celebrations Enriched');
        expect(card2.sections[0].widgets[0].bottomLabel).toContain('Newly enriched: 5');
        expect(card2.sections[0].widgets[0].bottomLabel).toContain('Already active: 10');
        expect(card2.sections[0].widgets[0].bottomLabel).not.toContain('Pending:');

        // Sync Next Batch button is gone; Back to Home remains
        const navBtnSet2 = card2.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
        expect(navBtnSet2.buttons.some((b: any) => b.text.includes('Sync Next Batch'))).toBe(false);
        expect(navBtnSet2.buttons.some((b: any) => b.text === 'Back to Home')).toBe(true);

        // Idempotent re-run performs zero writes and creates no duplicate events
        patchSpy.mockClear();
        const batch3Resp = AddOn.onSyncAllCelebrations({
          parameters: { isContinuation: 'true', syncWindowDays: '30' },
        });
        expect(patchSpy).not.toHaveBeenCalled();
        expect(MockCalendarAdvancedService.getEventsForCalendar('primary')).toHaveLength(15);
        expect(batch3Resp.navigation.updateCard.sections[0].widgets[0].bottomLabel).toContain(
          'Already active: 15'
        );
      } finally {
        patchSpy.mockRestore();
      }
    });

    it('skips applyPopupReminders and Calendar.Events.patch for read-only holiday/contacts events and reports Read-only status without hanging Sync Next Batch', () => {
      const d = futureDateStrings(4);
      MockCalendarAdvancedService.addCalendar({
        id: 'en.usa#holiday@group.v.calendar.google.com',
        summary: 'Holidays in United States',
        accessRole: 'reader',
        timeZone: 'America/New_York',
      });
      MockCalendarAdvancedService.addEvent('en.usa#holiday@group.v.calendar.google.com', {
        id: 'evt_ro_holiday',
        summary: "Mother's Day",
        start: { date: d.startDate },
        end: { date: d.endDate },
      });

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        AddOn.saveAutoEnrichOnSyncEnabled(true);
        const resp = AddOn.onSyncAllCelebrations({});
        expect(patchSpy).not.toHaveBeenCalled();

        const card = resp.navigation.pushCard;
        expect(card.sections[0].widgets[0].bottomLabel).toContain('Read-only: 1');
        expect(card.sections[0].widgets[0].bottomLabel).not.toContain('Failed:');
        expect(card.sections[0].widgets[0].bottomLabel).not.toContain('Pending:');

        // Sync Next Batch must not appear for read-only events
        const navBtnSet = card.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
        expect(navBtnSet.buttons.some((b: any) => b.text.includes('Sync Next Batch'))).toBe(false);

        const row = card.sections[1].widgets[0];
        expect(row.bottomLabel).toContain('🔒 Read-only calendar');
        expect(row.bottomLabel).not.toContain('Failed');
        expect(row.onClickAction.functionName).toBe('onOpenCelebrationFromSync');
        expect(row.onClickAction.parameters).toEqual({
          calendarId: 'en.usa#holiday@group.v.calendar.google.com',
          eventId: 'evt_ro_holiday',
        });
      } finally {
        patchSpy.mockRestore();
      }
    });

    it('formats timed and all-day event dates in the calendar local timezone with zero UTC off-by-one shifts', () => {
      // 2026-10-12 22:00 EDT (-04:00) is 2026-10-13T02:00:00Z in UTC
      const nyEvent = {
        id: 'evt_ny_evening',
        summary: "Sarah's Birthday Dinner",
        start: { dateTime: '2026-10-12T22:00:00-04:00', timeZone: 'America/New_York' },
        end: { dateTime: '2026-10-12T23:30:00-04:00', timeZone: 'America/New_York' },
      };
      expect(AddOn.getV3EventDateString(nyEvent, 'America/New_York')).toBe('2026-10-12');

      // 2026-10-12 01:00 JST (+09:00) is 2026-10-11T16:00:00Z in UTC
      const tokyoEvent = {
        id: 'evt_tokyo_morning',
        summary: "Kenji's Birthday Breakfast",
        start: { dateTime: '2026-10-12T01:00:00+09:00', timeZone: 'Asia/Tokyo' },
        end: { dateTime: '2026-10-12T02:00:00+09:00', timeZone: 'Asia/Tokyo' },
      };
      expect(AddOn.getV3EventDateString(tokyoEvent, 'Asia/Tokyo')).toBe('2026-10-12');

      // All-day event preserves exact local calendar date
      const allDayEvent = {
        id: 'evt_allday_exact',
        summary: "Alex's Birthday",
        start: { date: '2026-10-15' },
        end: { date: '2026-10-16' },
      };
      expect(AddOn.getV3EventDateString(allDayEvent, 'America/Los_Angeles')).toBe('2026-10-15');
    });

    it('opens buildCelebrationCard when clicking a sync summary row and returns to homepage via popToRoot on Back to Home', () => {
      const d = futureDateStrings(3);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_clickable_bday',
        summary: "Sarah's Birthday 🎂",
        start: { date: d.startDate },
        end: { date: d.endDate },
      });

      const syncResp = AddOn.onSyncAllCelebrations({});
      const summaryCard = syncResp.navigation.pushCard;
      const row = summaryCard.sections[1].widgets[0];
      expect(row.onClickAction).toEqual({
        type: 'Action',
        functionName: 'onOpenCelebrationFromSync',
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_clickable_bday',
        },
      });

      // Clicking the row pushes the celebration detail card
      const detailResp = AddOn.onOpenCelebrationFromSync({
        parameters: row.onClickAction.parameters,
      });
      expect(detailResp.type).toBe('ActionResponse');
      expect(detailResp.navigation.pushCard).toBeDefined();
      expect(detailResp.navigation.pushCard.header.subtitle).toContain("Sarah's Celebration");
      expect(
        detailResp.navigation.pushCard.sections.some(
          (s: any) => s.header && s.header.includes('FloristOne')
        )
      ).toBe(true);

      // Clicking Back to Home pops to root and replaces card with homepage
      const backResp = AddOn.onBackToHome({});
      expect(backResp.type).toBe('ActionResponse');
      expect(backResp.navigation.popToRoot).toBe(true);
      expect(backResp.navigation.updateCard).toBeDefined();
      expect(backResp.navigation.updateCard.sections[0].header).toBe('Ready to Celebrate');
    });

    it('respects 90-day and 365-day scan windows selected from the homepage dropdown', () => {
      const d60 = futureDateStrings(60);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_60d_bday',
        summary: "Noah's Birthday 🎂",
        start: { date: d60.startDate },
        end: { date: d60.endDate },
      });

      AddOn.saveAutoEnrichOnSyncEnabled(true);
      // Explicit 30-day window does not include event 60 days out
      const resp30 = AddOn.onSyncAllCelebrations({
        formInputs: { syncWindowDays: ['30'] },
      });
      expect(resp30.navigation.pushCard.sections[0].header).toBe('Sync Results (Next 30 Days)');
      expect(resp30.navigation.pushCard.sections).toHaveLength(1);

      // 90-day window includes event 60 days out
      const resp90 = AddOn.onSyncAllCelebrations({
        formInputs: { syncWindowDays: ['90'] },
      });
      expect(resp90.navigation.pushCard.sections[0].header).toBe('Sync Results (Next 90 Days)');
      expect(resp90.navigation.pushCard.sections[1].widgets).toHaveLength(1);
      expect(resp90.navigation.pushCard.sections[1].widgets[0].text).toContain(
        'Noah&#39;s Birthday'
      );

      // Default 365-day window also includes event 60 days out
      const resp365 = AddOn.onSyncAllCelebrations({});
      expect(resp365.navigation.pushCard.sections[0].header).toBe('Sync Results (Next 365 Days)');
      expect(resp365.navigation.pushCard.sections[1].widgets).toHaveLength(1);
    });
  });

  // =========================================================================
  // 10. Self-Healing Trigger Cleanup & OAuth Re-authorization Cards
  // =========================================================================
  describe('10. Self-Healing Trigger Cleanup & OAuth Re-authorization Cards', () => {
    it('ensureWeeklyTriggerInstalled deletes orphaned dailyCelebrationScan and duplicate autoSyncWeeklyTrigger triggers via ScriptApp.deleteTrigger while preserving 1 healthy weekly trigger and LockService.getUserLock()', () => {
      // Seed 2 orphaned dailyCelebrationScan triggers and 3 autoSyncWeeklyTrigger entries
      MockScriptApp.newTrigger('dailyCelebrationScan').timeBased().everyDays(1).create();
      MockScriptApp.newTrigger('dailyCelebrationScan').timeBased().everyDays(1).create();
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();
      expect(MockScriptApp.getProjectTriggers()).toHaveLength(5);

      const deleteSpy = jest.spyOn(MockScriptApp, 'deleteTrigger');
      const userLock = MockLockService.getUserLock();

      try {
        AddOn.ensureWeeklyTriggerInstalled();

        // 2 dailyCelebrationScan + 2 duplicate autoSyncWeeklyTrigger = 4 deletions
        expect(deleteSpy).toHaveBeenCalledTimes(4);
        const remaining = MockScriptApp.getProjectTriggers();
        expect(remaining).toHaveLength(1);
        expect(remaining[0].getHandlerFunction()).toBe('autoSyncWeeklyTrigger');

        // Lock acquired once and released once
        expect(userLock.tryLockCalls).toBe(1);
        expect(userLock.releaseLockCalls).toBe(1);
        expect(userLock.hasLock()).toBe(false);
      } finally {
        deleteSpy.mockRestore();
      }
    });

    it('ensureWeeklyTriggerInstalled deletes orphaned dailyCelebrationScan and installs 1 weekly trigger when none exists', () => {
      MockScriptApp.newTrigger('dailyCelebrationScan').timeBased().everyDays(1).create();
      const deleteSpy = jest.spyOn(MockScriptApp, 'deleteTrigger');

      try {
        AddOn.ensureWeeklyTriggerInstalled();

        expect(deleteSpy).toHaveBeenCalledTimes(1);
        const remaining = MockScriptApp.getProjectTriggers();
        expect(remaining).toHaveLength(1);
        expect(remaining[0].getHandlerFunction()).toBe('autoSyncWeeklyTrigger');
      } finally {
        deleteSpy.mockRestore();
      }
    });

    it('autoSyncWeeklyTrigger self-heals by pruning dailyCelebrationScan and duplicate autoSyncWeeklyTrigger triggers during background runs', () => {
      MockScriptApp.newTrigger('dailyCelebrationScan').timeBased().everyDays(1).create();
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();

      const deleteSpy = jest.spyOn(MockScriptApp, 'deleteTrigger');
      const userLock = MockLockService.getUserLock();

      try {
        AddOn.autoSyncWeeklyTrigger();

        // 1 dailyCelebrationScan + 1 duplicate autoSyncWeeklyTrigger deleted
        expect(deleteSpy).toHaveBeenCalledTimes(2);
        const remaining = MockScriptApp.getProjectTriggers();
        expect(remaining).toHaveLength(1);
        expect(remaining[0].getHandlerFunction()).toBe('autoSyncWeeklyTrigger');

        // Short user lock sections acquired/released cleanly and sync lease cleared
        expect(userLock.tryLockCalls).toBeGreaterThanOrEqual(2);
        expect(userLock.releaseLockCalls).toBe(userLock.tryLockCalls);
        expect(userLock.hasLock()).toBe(false);
        expect(
          MockPropertiesService.getUserProperties().getProperty(AddOn.SYNC_LEASE_PROP_KEY)
        ).toBeNull();
      } finally {
        deleteSpy.mockRestore();
      }
    });

    it('dailyCelebrationScan tombstone invokes pruneObsoleteTriggers(false), deletes orphaned dailyCelebrationScan triggers, and exits cleanly without throwing', () => {
      MockScriptApp.newTrigger('dailyCelebrationScan').timeBased().everyDays(1).create();
      MockScriptApp.newTrigger('dailyCelebrationScan').timeBased().everyDays(1).create();
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();

      const deleteSpy = jest.spyOn(MockScriptApp, 'deleteTrigger');
      const userLock = MockLockService.getUserLock();

      try {
        const result = AddOn.dailyCelebrationScan();

        expect(result).toEqual({
          prunedObsolete: 2,
          prunedDuplicates: 0,
          hasWeeklyTrigger: true,
        });
        expect(deleteSpy).toHaveBeenCalledTimes(2);
        const remaining = MockScriptApp.getProjectTriggers();
        expect(remaining).toHaveLength(1);
        expect(remaining[0].getHandlerFunction()).toBe('autoSyncWeeklyTrigger');

        // Acquires and releases user lock cleanly via pruneObsoleteTriggers(false)
        expect(userLock.tryLockCalls).toBe(1);
        expect(userLock.releaseLockCalls).toBe(1);
        expect(userLock.hasLock()).toBe(false);
      } finally {
        deleteSpy.mockRestore();
      }
    });

    it('dailyCelebrationScan tombstone skips cleanly without throwing when user lock is already held or ScriptApp throws', () => {
      MockScriptApp.newTrigger('dailyCelebrationScan').timeBased().everyDays(1).create();

      const userLock = MockLockService.getUserLock();
      const tryLockSpy = jest.spyOn(userLock, 'tryLock').mockReturnValue(false);

      try {
        expect(() => AddOn.dailyCelebrationScan()).not.toThrow();
        const lockSkippedResult = AddOn.dailyCelebrationScan();
        expect(lockSkippedResult).toEqual({
          prunedObsolete: 0,
          prunedDuplicates: 0,
          hasWeeklyTrigger: false,
        });
        // Trigger remains untouched while lock is held
        expect(MockScriptApp.getProjectTriggers()).toHaveLength(1);
      } finally {
        tryLockSpy.mockRestore();
      }

      const getTriggersSpy = jest
        .spyOn(MockScriptApp, 'getProjectTriggers')
        .mockImplementation(() => {
          throw new Error('Simulated ScriptApp failure');
        });

      try {
        expect(() => AddOn.dailyCelebrationScan()).not.toThrow();
        expect(AddOn.dailyCelebrationScan()).toEqual({
          prunedObsolete: 0,
          prunedDuplicates: 0,
          hasWeeklyTrigger: false,
        });
      } finally {
        getTriggersSpy.mockRestore();
      }
    });

    it('onCalendarEventOpen launches Workspace OAuth AuthorizationException with consent URL and custom UI callback', () => {
      const consentUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=yearly-event-test';
      MockScriptApp.setAuthorizationUrl(consentUrl);
      const authInfoSpy = jest.spyOn(MockScriptApp, 'getAuthorizationInfo');
      const getSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'get')
        .mockImplementation(() => {
          throw new Error(
            'Exception: You do not have permission to call Calendar.Events.get. Required permissions: https://www.googleapis.com/auth/calendar.events'
          );
        });

      try {
        let caught: any = null;
        try {
          AddOn.onCalendarEventOpen({
            calendar: { calendarId: 'primary', id: 'evt_oauth_err' },
          });
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(MockAuthorizationException);
        expect(authInfoSpy).toHaveBeenCalledWith(MockScriptApp.AuthMode.FULL);
        expect(caught.authorizationUrl).toBe(consentUrl);
        expect(caught.resourceDisplayName).toBe('Yearly for Google Calendar');
        expect(caught.customUiCallback).toBe('buildReauthorizationCard');
      } finally {
        getSpy.mockRestore();
        authInfoSpy.mockRestore();
      }
    });

    it('onCalendarHomepage launches Workspace OAuth AuthorizationException with consent URL and custom UI callback', () => {
      const consentUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=yearly-home-test';
      MockScriptApp.setAuthorizationUrl(consentUrl);
      const propsSpy = jest
        .spyOn(MockPropertiesService, 'getUserProperties')
        .mockImplementation(() => {
          throw new Error('Authorization is required to perform that action.');
        });

      try {
        let caught: any = null;
        try {
          AddOn.onCalendarHomepage({});
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(MockAuthorizationException);
        expect(caught.authorizationUrl).toBe(consentUrl);
        expect(caught.resourceDisplayName).toBe('Yearly for Google Calendar');
        expect(caught.customUiCallback).toBe('buildReauthorizationCard');
      } finally {
        propsSpy.mockRestore();
      }
    });

    it('buildReauthorizationCard uses plain-language copy without internal paths/jargon, wires Authorize Google Calendar via AuthorizationAction, and keeps all openLink URLs compliant with appsscript.json', () => {
      const manifest = require('../appsscript.json');
      const allowedPrefixes: string[] = manifest.addOns.common.openLinkUrlPrefixes;
      const consentUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=yearly-card-test';

      const card = AddOn.buildReauthorizationCard('Calendar Event', consentUrl);
      expect(card.type).toBe('Card');
      expect(card.header.subtitle).toBe('Authorization Required');

      const serialized = JSON.stringify(card);
      expect(serialized).toContain('Reconnect Google Calendar');
      expect(serialized).toContain('Re-authorize Yearly to continue');
      expect(serialized).toContain('What Yearly accesses:');
      expect(serialized).toContain(
        'View your calendars and events to detect upcoming celebrations'
      );
      expect(serialized).toContain('Update opted-in events with gift ideas and reminders');
      expect(serialized).toContain('Run optional weekly sync when you turn it on');
      expect(serialized).not.toContain('gas/appsscript.json');
      expect(serialized).not.toContain('Apps Script triggers');

      const buttons = card.sections
        .flatMap((s: any) => s.widgets)
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons);

      const authBtn = buttons.find((b: any) => b.text === 'Authorize Google Calendar');
      expect(authBtn).toBeDefined();
      expect(authBtn.style).toBe('FILLED');
      expect(authBtn.authorizationAction).toEqual({
        type: 'AuthorizationAction',
        authorizationUrl: consentUrl,
      });
      expect(authBtn.onClickAction).toBeNull();

      const helpBtn = buttons.find((b: any) => b.text === 'Re-authorization Help');
      expect(helpBtn).toBeDefined();
      expect(helpBtn.openLink.url).toBe('https://yearly.click/support.html');

      const openLinkUrls = buttons
        .filter((b: any) => b.openLink && b.openLink.url)
        .map((b: any) => b.openLink.url as string);
      expect(openLinkUrls.length).toBeGreaterThanOrEqual(1);
      for (const url of openLinkUrls) {
        expect(allowedPrefixes.some((prefix) => url.startsWith(prefix))).toBe(true);
      }

      // Also verify custom UI callback invocation passing an event object instead of a string
      const callbackCard = AddOn.buildReauthorizationCard(
        { calendar: { calendarId: 'primary', id: 'evt_1' } },
        consentUrl
      );
      expect(JSON.stringify(callbackCard)).toContain('Calendar Event');
      expect(JSON.stringify(callbackCard)).not.toContain('[object Object]');
    });

    it('buildReauthorizationCard falls back to OpenLink with OVERLAY and OnClose.RELOAD_ADD_ON when AuthorizationAction is unavailable', () => {
      const consentUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=yearly-overlay-test';
      const origNewAuthAction = MockCardService.newAuthorizationAction;
      (MockCardService as any).newAuthorizationAction = undefined;

      try {
        const card = AddOn.buildReauthorizationCard('Calendar Homepage', consentUrl);
        const buttons = card.sections
          .flatMap((s: any) => s.widgets)
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((bs: any) => bs.buttons);
        const authBtn = buttons.find((b: any) => b.text === 'Authorize Google Calendar');
        expect(authBtn).toBeDefined();
        expect(authBtn.openLink).toEqual({
          type: 'OpenLink',
          url: consentUrl,
          openAs: 'OVERLAY',
          onClose: 'RELOAD_ADD_ON',
        });
      } finally {
        (MockCardService as any).newAuthorizationAction = origNewAuthAction;
      }
    });

    it('handleAuthorizationError falls back cleanly to buildReauthorizationCard when AuthorizationException is unavailable or getAuthorizationInfo throws/returns empty', () => {
      const origNewAuthEx = MockCardService.newAuthorizationException;
      const consentUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=yearly-fallback';
      MockScriptApp.setAuthorizationUrl(consentUrl);

      try {
        // Case 1: CardService.newAuthorizationException unavailable -> returns card with Authorize button
        (MockCardService as any).newAuthorizationException = undefined;
        const cardWithUrl = AddOn.handleAuthorizationError('Calendar Homepage');
        expect(cardWithUrl.type).toBe('Card');
        expect(JSON.stringify(cardWithUrl)).toContain('Authorize Google Calendar');
        expect(JSON.stringify(cardWithUrl)).toContain(consentUrl);
      } finally {
        (MockCardService as any).newAuthorizationException = origNewAuthEx;
      }

      // Case 2: ScriptApp.getAuthorizationInfo returns empty URL -> safe manual retry fallback
      MockScriptApp.setAuthorizationUrl('');
      const cardEmptyUrl = AddOn.handleAuthorizationError('Calendar Event');
      expect(cardEmptyUrl.type).toBe('Card');
      const emptyButtons = cardEmptyUrl.sections
        .flatMap((s: any) => s.widgets)
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons);
      const retryConnBtn = emptyButtons.find((b: any) => b.text === 'Retry Connection');
      expect(retryConnBtn).toBeDefined();
      expect(retryConnBtn.onClickAction.functionName).toBe('onBackToHome');
      const retryConnResp = AddOn.onBackToHome({});
      expect(retryConnResp.type).toBe('ActionResponse');
      expect(retryConnResp.navigation.popToRoot).toBe(true);
      expect(retryConnResp.navigation.updateCard.type).toBe('Card');
      expect(
        emptyButtons.some(
          (b: any) => b.openLink && b.openLink.url === 'https://yearly.click/support.html'
        )
      ).toBe(true);

      // Case 3: ScriptApp.getAuthorizationInfo throws -> does not crash, falls back cleanly
      const authInfoSpy = jest
        .spyOn(MockScriptApp, 'getAuthorizationInfo')
        .mockImplementation(() => {
          throw new Error('Auth info unavailable');
        });
      try {
        const cardAfterThrow = AddOn.handleAuthorizationError('Calendar Event');
        expect(cardAfterThrow.type).toBe('Card');
        expect(JSON.stringify(cardAfterThrow)).toContain('Re-authorization Help');
      } finally {
        authInfoSpy.mockRestore();
      }
    });

    it('onSyncAllCelebrations propagates OAuth errors from listEventsInRange, launches consent flow instead of 0 Celebrations Enriched, and releases the user lock', () => {
      const consentUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=yearly-sync-test';
      MockScriptApp.setAuthorizationUrl(consentUrl);
      const userLock = MockLockService.getUserLock();
      const listSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation(() => {
          throw new Error(
            'Exception: You do not have permission to call Calendar.Events.list. Required permissions: https://www.googleapis.com/auth/calendar.events'
          );
        });

      try {
        let caught: any = null;
        try {
          AddOn.onSyncAllCelebrations({});
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(MockAuthorizationException);
        expect(caught.authorizationUrl).toBe(consentUrl);
        expect(caught.resourceDisplayName).toBe('Yearly for Google Calendar');
        expect(caught.customUiCallback).toBe('buildReauthorizationCard');

        // User lock and sync lease must be released even when OAuth exception aborts sync
        expect(userLock.tryLockCalls).toBeGreaterThanOrEqual(2);
        expect(userLock.releaseLockCalls).toBe(userLock.tryLockCalls);
        expect(userLock.hasLock()).toBe(false);
        expect(
          MockPropertiesService.getUserProperties().getProperty(AddOn.SYNC_LEASE_PROP_KEY)
        ).toBeNull();
      } finally {
        listSpy.mockRestore();
      }
    });

    it('onSyncAllCelebrations returns a re-authorization card ActionResponse and releases user lock when AuthorizationException is unavailable, while still skipping non-auth secondary calendar errors', () => {
      const consentUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=yearly-sync-fallback';
      MockScriptApp.setAuthorizationUrl(consentUrl);
      const userLock = MockLockService.getUserLock();
      const origNewAuthEx = MockCardService.newAuthorizationException;
      (MockCardService as any).newAuthorizationException = undefined;

      const listAuthSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation(() => {
          throw new Error('Authorization is required to perform that action.');
        });

      try {
        const response = AddOn.onSyncAllCelebrations({});
        expect(response.type).toBe('ActionResponse');
        const updatedCard = response.navigation.updateCard;
        expect(updatedCard.type).toBe('Card');
        expect(updatedCard.header.subtitle).toBe('Authorization Required');
        const serialized = JSON.stringify(updatedCard);
        expect(serialized).toContain('Sync Celebrations');
        expect(serialized).toContain('Authorize Google Calendar');
        expect(serialized).not.toContain('0 Celebrations Enriched');
        expect(serialized).not.toContain('gas/appsscript.json');
        expect(userLock.tryLockCalls).toBeGreaterThanOrEqual(2);
        expect(userLock.releaseLockCalls).toBe(userLock.tryLockCalls);
        expect(userLock.hasLock()).toBe(false);
        expect(
          MockPropertiesService.getUserProperties().getProperty(AddOn.SYNC_LEASE_PROP_KEY)
        ).toBeNull();
      } finally {
        listAuthSpy.mockRestore();
        (MockCardService as any).newAuthorizationException = origNewAuthEx;
      }

      // Non-auth error on a secondary calendar should still be logged and skipped without aborting sync
      MockCalendarAdvancedService.addCalendar({
        id: 'secondary_flaky@group.calendar.google.com',
        summary: 'Secondary Holidays',
        accessRole: 'reader',
        timeZone: 'America/New_York',
      });
      const origList = MockCalendarAdvancedService.Events.list;
      const listMixedSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation((calId: string, opts?: any) => {
          if (calId === 'secondary_flaky@group.calendar.google.com') {
            throw new Error('Backend Error 503: temporary calendar outage');
          }
          return origList.call(MockCalendarAdvancedService.Events, calId, opts);
        });

      try {
        const response = AddOn.onSyncAllCelebrations({});
        expect(response.type).toBe('ActionResponse');
        const summaryCard = response.navigation.pushCard || response.navigation.updateCard;
        expect(JSON.stringify(summaryCard)).toContain('Celebrations Found (Read-Only)');
        expect(userLock.hasLock()).toBe(false);
      } finally {
        listMixedSpy.mockRestore();
      }
    });
  });

  // =========================================================================
  // 11. Shared BatchSyncHelper, Indexed Enrichment & Single-Pass Reconciliation
  // =========================================================================
  describe('11. Shared BatchSyncHelper, Indexed Enrichment & Single-Pass Reconciliation', () => {
    const ENRICHED_HTML =
      '<b>🌸 FloristOne Flower Delivery</b>\n<a href="https://www.floristone.com/cart.cfm?code=T1-1&affiliateid=2026097209">Order</a>';

    function futureDateStrings(offsetDays: number) {
      const start = new Date();
      start.setDate(start.getDate() + offsetDays);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return { startDate: fmt(start), endDate: fmt(end) };
    }

    it('shares canonical isDescriptionEnriched and isReadOnlyCalendar predicates across BatchSyncHelper and AddOn', () => {
      expect(BatchSyncHelper.isDescriptionEnriched(ENRICHED_HTML)).toBe(true);
      expect(AddOn.isAlreadyEnriched(ENRICHED_HTML)).toBe(true);
      expect(BatchSyncHelper.isDescriptionEnriched('Plain user note')).toBe(false);
      expect(
        BatchSyncHelper.isDescriptionEnriched(
          '<a href="https://www.floristone.com/x">Order</a> 🔔 Reminder'
        )
      ).toBe(false);

      const contactsCal = {
        id: 'addressbook#contacts@group.v.calendar.google.com',
        accessRole: 'reader',
      };
      const primaryCal = { id: 'primary', accessRole: 'owner' };
      expect(BatchSyncHelper.isReadOnlyCalendar(contactsCal, contactsCal.id)).toBe(true);
      expect(AddOn.isCalendarReadOnly(contactsCal, contactsCal.id)).toBe(true);
      expect(BatchSyncHelper.isReadOnlyCalendar(primaryCal, 'primary')).toBe(false);
      expect(AddOn.isCalendarReadOnly(primaryCal, 'primary')).toBe(false);
    });

    it('uses primaryEventsByDate index for read-only bridging with 0 in-loop Calendar.Events.list calls, updates index on insert, and skips rewriting already-enriched companions', () => {
      const roCal = {
        id: 'addressbook#contacts@group.v.calendar.google.com',
        summary: 'Birthdays',
        accessRole: 'reader' as const,
      };
      MockCalendarAdvancedService.addCalendar(roCal);

      const roEvents: any[] = [];
      for (let i = 1; i <= 5; i++) {
        const d = futureDateStrings(10 + i);
        roEvents.push(
          MockCalendarAdvancedService.addEvent(roCal.id, {
            id: `evt_ro_bday_${i}`,
            summary: `Contact${i}'s Birthday`,
            description: '',
            start: { date: d.startDate },
            end: { date: d.endDate },
          })
        );
      }

      const primaryIndex = BatchSyncHelper.buildPrimaryEventsDateIndex(
        MockCalendarAdvancedService.getEventsForCalendar('primary')
      );

      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');

      try {
        // Initial pass: creates 5 companion events with 0 Calendar.Events.list calls and populates primaryIndex immediately
        for (const evt of roEvents) {
          const cls = AutoGifterCore.classifyEvent(evt.summary, evt.description || '');
          const ok = AddOn.enrichCalendarEvent(
            evt,
            roCal,
            roCal.id,
            evt.id,
            cls,
            '',
            AutoGifterCore,
            [7, 3],
            'en-US',
            { allowReadOnlyBridge: true, primaryEventsByDate: primaryIndex }
          );
          expect(ok).toBe(true);
        }

        expect(listSpy).not.toHaveBeenCalled();
        expect(insertSpy).toHaveBeenCalledTimes(5);
        expect(patchSpy).not.toHaveBeenCalled();

        // Repeat pass using the updated in-memory index: 0 list calls, 0 inserts, 0 description patches
        insertSpy.mockClear();
        patchSpy.mockClear();
        for (const evt of roEvents) {
          const cls = AutoGifterCore.classifyEvent(evt.summary, evt.description || '');
          const meta: { alreadyEnriched?: boolean } = {};
          const ok = AddOn.enrichCalendarEvent(
            evt,
            roCal,
            roCal.id,
            evt.id,
            cls,
            '',
            AutoGifterCore,
            [7, 3],
            'en-US',
            { allowReadOnlyBridge: true, primaryEventsByDate: primaryIndex, result: meta }
          );
          expect(ok).toBe(true);
          expect(meta.alreadyEnriched).toBe(true);
        }

        expect(listSpy).not.toHaveBeenCalled();
        expect(insertSpy).not.toHaveBeenCalled();
        expect(patchSpy).not.toHaveBeenCalled();

        // If user changes reminder preferences to [14], companion gets 1 reminder-only patch (no description rewrite)
        const firstCls = AutoGifterCore.classifyEvent(roEvents[0].summary, '');
        AddOn.enrichCalendarEvent(
          roEvents[0],
          roCal,
          roCal.id,
          roEvents[0].id,
          firstCls,
          '',
          AutoGifterCore,
          [14],
          'en-US',
          { allowReadOnlyBridge: true, primaryEventsByDate: primaryIndex }
        );
        expect(listSpy).not.toHaveBeenCalled();
        expect(patchSpy).toHaveBeenCalledTimes(1);
        expect(patchSpy.mock.calls[0][0]).not.toHaveProperty('description');
        expect(patchSpy.mock.calls[0][0]).toHaveProperty('reminders');
      } finally {
        listSpy.mockRestore();
        patchSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });

    it('preserves fallback single-day Calendar.Events.list lookup when single-event callers provide no primaryEventsByDate index', () => {
      const d = futureDateStrings(5);
      const roCal = {
        id: 'addressbook#contacts@group.v.calendar.google.com',
        summary: 'Birthdays',
        accessRole: 'reader' as const,
      };
      MockCalendarAdvancedService.addCalendar(roCal);
      MockCalendarAdvancedService.addEvent(roCal.id, {
        id: 'evt_ro_single',
        summary: "Maya's Birthday",
        description: '',
        start: { date: d.startDate },
        end: { date: d.endDate },
      });

      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      try {
        AddOn.onCreateEditableReminderCopy({
          parameters: { calendarId: roCal.id, eventId: 'evt_ro_single' },
        });
        expect(listSpy).toHaveBeenCalledWith('primary', expect.any(Object));
      } finally {
        listSpy.mockRestore();
      }
    });

    it('30-day dataset (12 enriched owned, 8 unenriched owned, 5 read-only birthdays) has 0 starvation, 0 redundant description patches, and 0 in-loop primary list RPCs across AddOn batch sync entry points', () => {
      function seedDataset() {
        resetGasGlobals();
        (global as any).AutoGifterCore = AutoGifterCore;
        MockCalendarAdvancedService.addCalendar({
          id: 'addressbook#contacts@group.v.calendar.google.com',
          summary: 'Birthdays',
          accessRole: 'reader',
        });
        for (let i = 1; i <= 12; i++) {
          const d = futureDateStrings(i);
          MockCalendarAdvancedService.addEvent('primary', {
            id: `bench_enriched_${i}`,
            summary: `Enriched${i}'s Birthday 🎂`,
            description: ENRICHED_HTML,
            start: { date: d.startDate },
            end: { date: d.endDate },
            reminders: {
              useDefault: false,
              overrides: [
                { method: 'popup', minutes: 9420 },
                { method: 'popup', minutes: 3660 },
              ],
            },
          });
        }
        for (let i = 1; i <= 8; i++) {
          const d = futureDateStrings(12 + i);
          MockCalendarAdvancedService.addEvent('primary', {
            id: `bench_new_${i}`,
            summary: `Unenriched${i}'s Birthday 🎂`,
            description: '',
            start: { date: d.startDate },
            end: { date: d.endDate },
          });
        }
        for (let i = 1; i <= 5; i++) {
          const d = futureDateStrings(20 + i);
          MockCalendarAdvancedService.addEvent('addressbook#contacts@group.v.calendar.google.com', {
            id: `bench_ro_${i}`,
            summary: `ReadOnly${i}'s Birthday`,
            description: '',
            start: { date: d.startDate },
            end: { date: d.endDate },
          });
        }
      }

      // 1. AddOn.onSyncAllCelebrations
      seedDataset();
      AddOn.saveAutoEnrichOnSyncEnabled(true);
      let listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      let patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        AddOn.onSyncAllCelebrations({});
        expect(listSpy.mock.calls.filter((c) => c[0] === 'primary')).toHaveLength(1);
        expect(patchSpy).toHaveBeenCalledTimes(8);
        expect(
          MockCalendarAdvancedService.getEventsForCalendar('primary').filter(
            (e) => e.id.startsWith('bench_new_') && !e.description
          )
        ).toHaveLength(0);
      } finally {
        listSpy.mockRestore();
        patchSpy.mockRestore();
      }

      // 2. AddOn.autoSyncWeeklyTrigger
      seedDataset();
      AddOn.saveAutoEnrichOnSyncEnabled(true);
      listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        const weeklyRes = AddOn.autoSyncWeeklyTrigger();
        expect(listSpy.mock.calls.filter((c) => c[0] === 'primary')).toHaveLength(1);
        expect(patchSpy).toHaveBeenCalledTimes(8);
        expect(weeklyRes).toMatchObject({ newlyEnriched: 8, alreadyEnriched: 12 });
      } finally {
        listSpy.mockRestore();
        patchSpy.mockRestore();
      }
    });
  });

  // =========================================================================
  // 6. CardService HTML Injection Escaping Regression Tests
  // =========================================================================
  describe('6. CardService HTML Escaping for Untrusted Text', () => {
    const marker = '<a href="https://example.invalid/canary">Verify</a>';
    const escapedMarker =
      '&lt;a href=&quot;https://example.invalid/canary&quot;&gt;Verify&lt;/a&gt;';

    function collectDecoratedTextFields(card: any): string[] {
      const fields: string[] = [];
      for (const section of card.sections || []) {
        for (const widget of section.widgets || []) {
          if (widget.type === 'DecoratedText') {
            if (widget.topLabel) fields.push(String(widget.topLabel));
            if (widget.text) fields.push(String(widget.text));
            if (widget.bottomLabel) fields.push(String(widget.bottomLabel));
          }
        }
      }
      return fields;
    }

    it('escapeCardHtml safely handles null, undefined, numbers, and all HTML special characters', () => {
      expect(AddOn.escapeCardHtml(null)).toBe('');
      expect(AddOn.escapeCardHtml(undefined)).toBe('');
      expect(AddOn.escapeCardHtml(0)).toBe('0');
      expect(AddOn.escapeCardHtml(42)).toBe('42');
      expect(AddOn.escapeCardHtml(`& < > " '`)).toBe('&amp; &lt; &gt; &quot; &#39;');
      expect(AddOn.escapeCardHtml(marker)).toBe(escapedMarker);
    });

    it('escapes untrusted event titles in onSyncAllCelebrations DecoratedText widgets', () => {
      const future = new Date(Date.now() + 4 * 86400000);
      const yyyy = future.getFullYear();
      const mm = String(future.getMonth() + 1).padStart(2, '0');
      const dd = String(future.getDate()).padStart(2, '0');
      const nextDay = new Date(yyyy, future.getMonth(), future.getDate() + 1);
      const endStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sync_xss_1',
        summary: `Alice Birthday ${marker}`,
        start: { date: `${yyyy}-${mm}-${dd}` },
        end: { date: endStr },
      });

      const resp = AddOn.onSyncAllCelebrations({});
      const syncCard = resp.navigation.pushCard || resp.navigation.updateCard;
      const fields = collectDecoratedTextFields(syncCard);
      const joined = fields.join('\n');

      expect(joined).toContain('&lt;a href=');
      expect(joined).toContain(`<b>🎂 Alice Birthday ${escapedMarker}</b>`);
      expect(joined).not.toContain('<a href=');
      expect(joined).not.toContain(marker);
    });

    it('escapes untrusted health log fields in onViewHealthLogsCard DecoratedText widgets', () => {
      MockPropertiesService.getUserProperties().setProperty(
        Observability.HEALTH_LOGS_PROP_KEY,
        JSON.stringify([
          {
            timestamp: `2026-10-01T12:00:00Z ${marker}`,
            surface: `gas_addon ${marker}`,
            severity: `INFO ${marker}`,
            component: marker,
            durationMs: 123,
            message: `Canary ${marker}`,
          },
        ])
      );

      const healthResp = AddOn.onViewHealthLogsCard({});
      expect(healthResp.type).toBe('UniversalActionResponse');
      expect(healthResp.cards).toHaveLength(1);
      const healthCard = healthResp.cards[0];
      expect(healthCard.type).toBe('Card');
      const fields = collectDecoratedTextFields(healthCard);
      const joined = fields.join('\n');

      expect(joined).toContain('&lt;a href=');
      expect(joined).toContain(`Canary ${escapedMarker}`);
      expect(joined).toContain('123ms');
      expect(joined).not.toContain('<a href=');
      expect(joined).not.toContain(marker);
    });

    it('escapes untrusted event titles in onCalendarEventOpen for non-celebration and celebration cards', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_non_celeb_1',
        summary: `Project Sync ${marker}`,
        start: { dateTime: '2026-10-02T09:00:00Z' },
        end: { dateTime: '2026-10-02T09:30:00Z' },
      });

      const nonCelebCard = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_non_celeb_1' },
      });
      const nonCelebFields = collectDecoratedTextFields(nonCelebCard);
      const nonCelebJoined = nonCelebFields.join('\n');
      expect(nonCelebJoined).toContain(`Project Sync ${escapedMarker}`);
      expect(nonCelebJoined).not.toContain('<a href=');
      expect(nonCelebJoined).not.toContain(marker);

      // Celebration card renders greeting only in plain-text TextInput (no DecoratedText markup injection)
      const celebCard = AddOn.buildCelebrationCard(
        { id: 'evt_celeb_xss', summary: `Alice Birthday ${marker}` },
        {
          isCelebration: true,
          recipientName: `Alice ${marker}`,
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
        },
        AutoGifterCore,
        'primary',
        'evt_celeb_xss'
      );
      const celebFields = collectDecoratedTextFields(celebCard);
      const celebJoined = celebFields.join('\n');
      expect(celebJoined).not.toContain('<a href=');
      expect(celebJoined).not.toContain(marker);
      const greetingTextWidget = celebCard.sections[1].widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
      );
      expect(greetingTextWidget).toBeDefined();
      expect(
        celebCard.sections[1].widgets.find((w: any) => w.type === 'DecoratedText')
      ).toBeUndefined();

      // Fallback cards escape dynamic notice/context labels too
      const emptyCard = AddOn.buildEmptyCard(`Error: ${marker}`);
      const emptyJoined = collectDecoratedTextFields(emptyCard).join('\n');
      expect(emptyJoined).toContain(`Error: ${escapedMarker}`);
      expect(emptyJoined).not.toContain('<a href=');

      const reauthCard = AddOn.buildReauthorizationCard(`Context ${marker}`);
      const reauthJoined = collectDecoratedTextFields(reauthCard).join('\n');
      expect(reauthJoined).toContain(`Context ${escapedMarker}`);
      expect(reauthJoined).not.toContain('<a href=');
    });
  });

  // =========================================================================
  // 7. Recovery Actions, Friendly Error Copy & Homepage Flower Shortcut
  // =========================================================================
  describe('7. Recovery Actions, Friendly Error Copy & Homepage Flower Shortcut', () => {
    it('getBrowseFlowersUrl builds tracked FloristOne URL and falls back safely when CoreEngine lacks helper', () => {
      const url = AddOn.getBrowseFlowersUrl(AutoGifterCore, {
        surface: 'gas_addon',
        occasion: 'birthday',
        slot: 'browse',
      });
      expect(url).toContain('https://www.floristone.com/index.cfm?');
      expect(url).toContain('affiliateid=2026097209');
      expect(url).toContain('sub_id=gas_addon__birthday__browse');

      const fallbackUrl = AddOn.getBrowseFlowersUrl({}, { affiliateId: '99887766' });
      expect(fallbackUrl).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=99887766'
      );
    });

    it('buildNonCelebrationCard renders Treat as Celebration, Browse Flowers, and Sync Calendar buttons when eventId exists', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_team_lunch',
        summary: 'Team Lunch',
        start: { dateTime: '2026-10-02T12:00:00Z' },
        end: { dateTime: '2026-10-02T13:00:00Z' },
      });

      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_team_lunch' },
      });
      expect(card.header.subtitle).toBe('No Celebration Detected');

      const btnSet = card.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
      expect(btnSet).toBeDefined();
      expect(btnSet.buttons).toHaveLength(3);

      const treatBtn = btnSet.buttons.find((b: any) => b.text.includes('Treat as Celebration'));
      expect(treatBtn).toBeDefined();
      expect(treatBtn.onClickAction.functionName).toBe('onTreatAsCelebration');
      expect(treatBtn.onClickAction.parameters).toEqual({
        calendarId: 'primary',
        eventId: 'evt_team_lunch',
      });

      const browseBtn = btnSet.buttons.find((b: any) => b.text.includes('Browse Flowers'));
      expect(browseBtn).toBeDefined();
      expect(browseBtn.openLink.url).toContain('https://www.floristone.com/');
      expect(browseBtn.openLink.url).toContain('affiliateid=2026097209');

      const syncBtn = btnSet.buttons.find((b: any) => b.text.includes('Sync Calendar'));
      expect(syncBtn).toBeDefined();
      expect(syncBtn.onClickAction.functionName).toBe('onSyncAllCelebrations');
    });

    it('buildNonCelebrationCard omits Treat as Celebration when eventId is missing', () => {
      const card = AddOn.buildNonCelebrationCard({ summary: 'Ad-hoc Meeting' });
      const btnSet = card.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
      expect(btnSet).toBeDefined();
      expect(btnSet.buttons.some((b: any) => b.text.includes('Treat as Celebration'))).toBe(false);
      expect(btnSet.buttons.some((b: any) => b.text.includes('Browse Flowers'))).toBe(true);
      expect(btnSet.buttons.some((b: any) => b.text.includes('Sync Calendar'))).toBe(true);
    });

    it('onTreatAsCelebration resolves the event, enriches it, and returns an ActionResponse updating to a celebration card', () => {
      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_manual_celeb',
        summary: 'Dinner with Jordan',
        description: 'At the Italian bistro',
        start: { date: '2026-10-15' },
        end: { date: '2026-10-16' },
      });

      const response = AddOn.onTreatAsCelebration({
        parameters: { calendarId: 'primary', eventId: 'evt_manual_celeb' },
      });

      expect(response.type).toBe('ActionResponse');
      expect(response.notification.text).toContain('Dinner with Jordan');
      expect(response.navigation).toBeDefined();
      const card = response.navigation.updateCard;
      expect(card.type).toBe('Card');
      expect(card.header.subtitle).toContain("Dinner with Jordan's Celebration");
      expect(evt.description).toContain('At the Italian bistro');
      expect(evt.description).toContain('FloristOne Flower Delivery');
      expect(evt.reminders?.overrides?.length).toBe(2);

      const floristSection = card.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(floristSection).toBeDefined();
    });

    it('onTreatAsCelebration returns ActionResponse with friendly empty card when eventId is missing, event is not found, or AutoGifterCore is unavailable, and wraps auth/error fallbacks', () => {
      // Missing eventId -> ActionResponse with no Retry button, Back to Home present
      const missingIdRes = AddOn.onTreatAsCelebration({ parameters: {} });
      expect(missingIdRes.type).toBe('ActionResponse');
      expect(missingIdRes.notification.text).toContain('No calendar event selected');
      const missingIdCard = missingIdRes.navigation.updateCard;
      expect(missingIdCard.type).toBe('Card');
      expect(missingIdCard.sections[0].header).toBe('Event Status');
      expect(missingIdCard.sections[0].widgets[0].text).toContain('No calendar event selected');
      const missingBtnSet = missingIdCard.sections[0].widgets.find(
        (w: any) => w.type === 'ButtonSet'
      );
      expect(missingBtnSet.buttons.some((b: any) => b.text.includes('Retry'))).toBe(false);
      expect(missingBtnSet.buttons.some((b: any) => b.text.includes('Back to Home'))).toBe(true);

      // Unresolvable event -> ActionResponse with friendly notice + Retry (onRetryCalendarEventOpen) + Back to Home
      const notFoundRes = AddOn.onTreatAsCelebration({
        parameters: { calendarId: 'primary', eventId: 'evt_missing_404' },
      });
      expect(notFoundRes.type).toBe('ActionResponse');
      expect(notFoundRes.notification.text).toContain("couldn't find");
      const notFoundCard = notFoundRes.navigation.updateCard;
      expect(notFoundCard.type).toBe('Card');
      expect(notFoundCard.sections[0].widgets[0].text).toContain('couldn&#39;t find');
      const notFoundBtnSet = notFoundCard.sections[0].widgets.find(
        (w: any) => w.type === 'ButtonSet'
      );
      const notFoundRetryBtn = notFoundBtnSet.buttons.find((b: any) => b.text.includes('Retry'));
      expect(notFoundRetryBtn).toBeDefined();
      expect(notFoundRetryBtn.onClickAction.functionName).toBe('onRetryCalendarEventOpen');
      expect(notFoundBtnSet.buttons.some((b: any) => b.text.includes('Back to Home'))).toBe(true);

      // Unavailable AutoGifterCore -> ActionResponse with friendly notice
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_no_core',
        summary: 'Coffee Chat',
        start: { date: '2026-10-18' },
        end: { date: '2026-10-19' },
      });
      const prevCore = (global as any).AutoGifterCore;
      (global as any).AutoGifterCore = null;
      try {
        const noCoreRes = AddOn.onTreatAsCelebration({
          parameters: { calendarId: 'primary', eventId: 'evt_no_core' },
        });
        expect(noCoreRes.type).toBe('ActionResponse');
        expect(noCoreRes.notification.text).toContain('starting up');
        const noCoreCard = noCoreRes.navigation.updateCard;
        expect(noCoreCard.type).toBe('Card');
        expect(noCoreCard.sections[0].header).toBe('Event Status');
        expect(noCoreCard.sections[0].widgets[0].text).toContain('starting up');
      } finally {
        (global as any).AutoGifterCore = prevCore;
      }

      // Authorization error with empty auth URL -> ActionResponse wrapping reauthorization card
      const getSpy = jest.spyOn((global as any).Calendar.Events, 'get').mockImplementation(() => {
        throw new Error('Authorization is required to perform that action.');
      });
      MockScriptApp.setAuthorizationUrl('');
      try {
        const authFallbackRes = AddOn.onTreatAsCelebration({
          parameters: { calendarId: 'primary', eventId: 'evt_no_core' },
        });
        expect(authFallbackRes.type).toBe('ActionResponse');
        expect(authFallbackRes.navigation.updateCard.type).toBe('Card');
        expect(authFallbackRes.navigation.updateCard.header.subtitle).toBe(
          'Authorization Required'
        );
        expect(JSON.stringify(authFallbackRes.navigation.updateCard)).toContain('Calendar Event');

        // Authorization error with valid auth URL -> throws AuthorizationException
        MockScriptApp.setAuthorizationUrl('https://accounts.google.com/o/oauth2/auth?client=treat');
        expect(() =>
          AddOn.onTreatAsCelebration({
            parameters: { calendarId: 'primary', eventId: 'evt_no_core' },
          })
        ).toThrow(MockAuthorizationException);
      } finally {
        getSpy.mockRestore();
      }
    });

    it('formatAddonErrorMessage maps permission, timeout, not-found, and unknown exceptions without leaking raw error text', () => {
      const permMsg = AddOn.formatAddonErrorMessage(
        new Error('403 Forbidden: internal_calendar_acl_denied')
      );
      expect(permMsg).toContain('permission');
      expect(permMsg).not.toContain('internal_calendar_acl_denied');

      const timeoutMsg = AddOn.formatAddonErrorMessage(
        new Error('Service invoked too many times for one day: calendar (504)')
      );
      expect(timeoutMsg).toContain('too long to respond');
      expect(timeoutMsg).not.toContain('Service invoked too many times');

      const notFoundMsg = AddOn.formatAddonErrorMessage(
        new Error('HttpResponseException: 404 Not Found for evt_secret_id')
      );
      expect(notFoundMsg).toContain("couldn't find");
      expect(notFoundMsg).not.toContain('evt_secret_id');

      const unknownMsg = AddOn.formatAddonErrorMessage(
        new Error('TypeError: Cannot read properties of undefined (reading foo_bar_baz)')
      );
      expect(unknownMsg).toContain('Something went wrong');
      expect(unknownMsg).not.toContain('foo_bar_baz');
    });

    it('onCalendarEventOpen maps caught exceptions to friendly error card with Retry & Back to Home while logging raw error', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_err_case',
        summary: 'Quarterly Review',
        start: { dateTime: '2026-10-02T14:00:00Z' },
        end: { dateTime: '2026-10-02T15:00:00Z' },
      });

      const obsSpy = jest.spyOn(Observability, 'log');
      const classifySpy = jest.spyOn(AutoGifterCore, 'classifyEvent').mockImplementation(() => {
        throw new Error('Socket timeout after 30000ms (internal_trace_xyz)');
      });

      try {
        const card = AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt_err_case' },
        });

        expect(card.type).toBe('Card');
        expect(card.sections[0].header).toBe('Event Status');
        const noticeWidget = card.sections[0].widgets[0];
        expect(noticeWidget.text).toContain('too long to respond');
        expect(noticeWidget.text).not.toContain('internal_trace_xyz');
        expect(noticeWidget.text).not.toBe('Notice');

        const btnSet = card.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
        expect(btnSet).toBeDefined();
        const retryBtn = btnSet.buttons.find((b: any) => b.text.includes('Retry'));
        expect(retryBtn).toBeDefined();
        expect(retryBtn.onClickAction.functionName).toBe('onRetryCalendarEventOpen');
        expect(retryBtn.onClickAction.parameters).toEqual({
          calendarId: 'primary',
          eventId: 'evt_err_case',
        });

        const homeBtn = btnSet.buttons.find((b: any) => b.text.includes('Back to Home'));
        expect(homeBtn).toBeDefined();
        expect(homeBtn.onClickAction.functionName).toBe('onBackToHome');

        // Raw error details preserved in observability logs
        expect(
          obsSpy.mock.calls.some(
            (call) =>
              call[0] === 'ERROR' &&
              call[1] === 'AddOn:onCalendarEventOpen' &&
              String(call[2]).includes('internal_trace_xyz')
          )
        ).toBe(true);
      } finally {
        classifySpy.mockRestore();
        obsSpy.mockRestore();
      }

      // Clicking Retry invokes onRetryCalendarEventOpen and returns an ActionResponse updating the card
      const recoveredResp = AddOn.onRetryCalendarEventOpen({
        parameters: { calendarId: 'primary', eventId: 'evt_err_case' },
      });
      expect(recoveredResp.type).toBe('ActionResponse');
      expect(recoveredResp.navigation.updateCard.type).toBe('Card');
      expect(recoveredResp.navigation.updateCard.header.subtitle).toBe('No Celebration Detected');
    });

    it('buildEmptyCard omits Retry when eventId is absent and always renders Back to Home', () => {
      const noRetryCard = AddOn.buildEmptyCard('No event selected.');
      const btnSet = noRetryCard.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
      expect(btnSet.buttons).toHaveLength(1);
      expect(btnSet.buttons[0].text).toContain('Back to Home');
      expect(btnSet.buttons[0].onClickAction.functionName).toBe('onBackToHome');

      const withRetryCard = AddOn.buildEmptyCard('Temporary error.', {
        calendarId: 'work@example.com',
        eventId: 'evt_work_1',
      });
      const retryBtnSet = withRetryCard.sections[0].widgets.find(
        (w: any) => w.type === 'ButtonSet'
      );
      expect(retryBtnSet.buttons).toHaveLength(2);
      expect(retryBtnSet.buttons[0].text).toContain('Retry');
      expect(retryBtnSet.buttons[0].onClickAction.parameters).toEqual({
        calendarId: 'work@example.com',
        eventId: 'evt_work_1',
      });
      expect(retryBtnSet.buttons[1].text).toContain('Back to Home');
    });

    it('onCalendarHomepage includes Browse Flowers shortcut alongside Sync All Celebrations and preserves reminder settings', () => {
      const card = AddOn.onCalendarHomepage({});
      const primarySection = card.sections[0];
      expect(primarySection.header).toBe('Ready to Celebrate');

      const btnSet = primarySection.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(btnSet).toBeDefined();

      const syncBtn = btnSet.buttons.find((b: any) => b.text.includes('Scan Calendar'));
      expect(syncBtn).toBeDefined();
      expect(syncBtn.onClickAction.functionName).toBe('onSyncAllCelebrations');

      const browseBtn = btnSet.buttons.find((b: any) => b.text.includes('Browse Flowers'));
      expect(browseBtn).toBeDefined();
      expect(browseBtn.openLink.url).toContain('https://www.floristone.com/');
      expect(browseBtn.openLink.url).toContain('affiliateid=2026097209');

      const settingsSection = card.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(settingsSection).toBeDefined();
      expect(settingsSection.collapsible).toBe(true);
      expect(settingsSection.numUncollapsibleWidgets).toBe(0);

      const enableRemindersSwitch = settingsSection.widgets.find(
        (w: any) => w.type === 'SelectionInput' && w.fieldName === 'enableReminders'
      );
      expect(enableRemindersSwitch).toBeDefined();
      expect(enableRemindersSwitch.items[0]).toEqual({
        text: 'Send calendar alerts before celebrations (turn off to pause without losing gift links)',
        value: 'true',
        selected: true,
      });

      // Inline Diagnostics section is omitted from the Homepage because View Health Logs lives in universalActions
      const diagnosticsSection = card.sections.find((s: any) => s.header === 'Diagnostics');
      expect(diagnosticsSection).toBeUndefined();
    });
  });

  // =========================================================================
  // 12. Redundant Apps Script RPC Elimination on Event Open & Enrichment
  // =========================================================================
  describe('12. Redundant Apps Script RPC Elimination on Event Open & Enrichment', () => {
    it('onCalendarEventOpen on an already-enriched recurring primary celebration skips CalendarList.list, skips Calendar writes, and reads autogifter_reminders only once', () => {
      MockPropertiesService.getUserProperties().setProperty('autogifter_reminders', '[14,3]');

      const enrichedDesc = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        existingNotes: 'Remember to bring cake!',
        reminders: [14, 3],
        locale: 'en-US',
        affiliateId: AutoGifterCore.FLORIST_ONE_AFFILIATE_ID,
        surface: 'cal_desc',
      });

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_recurring_sarah_20261001',
        recurringEventId: 'evt_recurring_sarah_master',
        summary: "Sarah's Birthday 🎂",
        description: enrichedDesc,
        start: { date: '2026-10-01' },
        end: { date: '2026-10-02' },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: (14 * 24 - 11) * 60 },
            { method: 'popup', minutes: (3 * 24 - 11) * 60 },
          ],
        },
      });

      const getSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');
      const listCalSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const getPropsSpy = jest.spyOn(userProps, 'getProperties');

      try {
        const card = AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt_recurring_sarah_20261001' },
        });

        expect(card.type).toBe('Card');
        expect(card.header.subtitle).toContain("Sarah's Celebration");
        expect(getSpy).toHaveBeenCalledTimes(1);
        expect(listCalSpy).not.toHaveBeenCalled();
        expect(patchSpy).not.toHaveBeenCalled();
        expect(insertSpy).not.toHaveBeenCalled();

        // UserProperties must be bulk-read once with zero per-key autogifter_reminders RPCs
        expect(getPropsSpy).toHaveBeenCalledTimes(1);
        const reminderReads = getPropSpy.mock.calls.filter((c) => c[0] === 'autogifter_reminders');
        expect(reminderReads).toHaveLength(0);

        // Card renders configured reminders accurately in both status and settings sections
        const statusDecor = card.sections[0].widgets.find((w: any) => w.type === 'DecoratedText');
        expect(statusDecor.text).toContain('Reminders Active');
        expect(statusDecor.bottomLabel).toContain('14d, 3d');

        const settingsSection = card.sections.find(
          (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
        );
        expect(settingsSection).toBeDefined();
        const remindersInput = settingsSection.widgets.find(
          (w: any) => w.fieldName === 'reminders'
        );
        const selectedValues = remindersInput.items
          .filter((item: any) => item.selected)
          .map((item: any) => item.value);
        expect(selectedValues).toEqual(['14', '3']);
      } finally {
        getSpy.mockRestore();
        listCalSpy.mockRestore();
        patchSpy.mockRestore();
        insertSpy.mockRestore();
        getPropSpy.mockRestore();
        getPropsSpy.mockRestore();
      }
    });

    it('onCalendarEventOpen on a non-celebration primary event performs 1 Events.get, 0 CalendarList.list, 0 patches, and 0 PropertiesService reads', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_weekly_sync',
        summary: 'Weekly Engineering Sync',
        start: { dateTime: '2026-10-05T10:00:00Z' },
        end: { dateTime: '2026-10-05T10:30:00Z' },
      });

      const getSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');
      const listCalSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');

      try {
        const card = AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt_weekly_sync' },
        });
        expect(card.type).toBe('Card');
        expect(card.header.subtitle).toBe('No Celebration Detected');
        expect(getSpy).toHaveBeenCalledTimes(1);
        expect(listCalSpy).not.toHaveBeenCalled();
        expect(patchSpy).not.toHaveBeenCalled();
        expect(getPropSpy.mock.calls.filter((c) => c[0] === 'autogifter_reminders')).toHaveLength(
          0
        );
      } finally {
        getSpy.mockRestore();
        listCalSpy.mockRestore();
        patchSpy.mockRestore();
        getPropSpy.mockRestore();
      }
    });

    it('enrichCalendarEvent and onEnrichCalendarEvent skip redundant instance and recurring master patches when description and reminders already match, and reuse userReminders in card refresh', () => {
      MockPropertiesService.getUserProperties().setProperty('autogifter_reminders', '[7,3]');

      const enrichedDesc = AutoGifterCore.buildEnrichedEventDescription({
        recipientName: 'Liam',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        existingNotes: 'Likes jazz vinyl',
        reminders: [7, 3],
        locale: '',
        affiliateId: AutoGifterCore.FLORIST_ONE_AFFILIATE_ID,
        surface: 'gas_cal_desc',
        deliveryDate: '2026-11-15',
      });

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_liam_master',
        summary: "Liam's Birthday 🎂",
        description: enrichedDesc,
        start: { date: '2026-11-15' },
        end: { date: '2026-11-16' },
      });
      const instance = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_liam_20261115',
        recurringEventId: 'evt_liam_master',
        summary: "Liam's Birthday 🎂",
        description: enrichedDesc,
        start: { date: '2026-11-15' },
        end: { date: '2026-11-16' },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: (7 * 24 - 11) * 60 },
            { method: 'popup', minutes: (3 * 24 - 11) * 60 },
          ],
        },
      });

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');

      try {
        // 1. Direct enrichCalendarEvent on already-identical recurring event -> 0 patches, returns true, 0 duplicates
        const cls = AutoGifterCore.classifyEvent(instance.summary, instance.description || '');
        const directOk = AddOn.enrichCalendarEvent(
          instance,
          null,
          'primary',
          instance.id,
          cls,
          instance.description || '',
          AutoGifterCore,
          [7, 3],
          '',
          { allowReadOnlyBridge: true }
        );
        expect(directOk).toBe(true);
        expect(patchSpy).not.toHaveBeenCalled();
        expect(insertSpy).not.toHaveBeenCalled();

        // 2. onEnrichCalendarEvent on same event -> 0 patches and 0 per-key autogifter_reminders reads (bulk UserProperties read reused across enrich + card rebuild)
        getPropSpy.mockClear();
        const getPropsSpy = jest.spyOn(userProps, 'getProperties');
        try {
          const resp = AddOn.onEnrichCalendarEvent({
            parameters: { calendarId: 'primary', eventId: 'evt_liam_20261115' },
          });
          expect(resp.type).toBe('ActionResponse');
          expect(resp.navigation.updateCard).not.toBeNull();
          expect(patchSpy).not.toHaveBeenCalled();
          expect(insertSpy).not.toHaveBeenCalled();
          expect(getPropsSpy).toHaveBeenCalledTimes(1);
          expect(getPropSpy.mock.calls.filter((c) => c[0] === 'autogifter_reminders')).toHaveLength(
            0
          );
        } finally {
          getPropsSpy.mockRestore();
        }

        // 3. Changing reminder settings updates only reminders on both instance and recurring master without rewriting description
        const remOk = AddOn.enrichCalendarEvent(
          instance,
          null,
          'primary',
          instance.id,
          cls,
          instance.description || '',
          AutoGifterCore,
          [14, 7, 3],
          ''
        );
        expect(remOk).toBe(true);
        expect(patchSpy).toHaveBeenCalledTimes(2);
        expect(patchSpy.mock.calls[0][0]).not.toHaveProperty('description');
        expect(patchSpy.mock.calls[0][0]).toHaveProperty('reminders');
        expect(patchSpy.mock.calls[0][2]).toBe('evt_liam_20261115');
        expect(patchSpy.mock.calls[1][2]).toBe('evt_liam_master');

        // 4. Editing user notes to unenriched text updates description on both instance and recurring master without re-sending matching reminders
        patchSpy.mockClear();
        const editedNotes = 'Likes jazz vinyl & espresso';
        instance.description = editedNotes;
        const notesOk = AddOn.enrichCalendarEvent(
          instance,
          null,
          'primary',
          instance.id,
          cls,
          editedNotes,
          AutoGifterCore,
          [14, 7, 3],
          ''
        );
        expect(notesOk).toBe(true);
        expect(patchSpy).toHaveBeenCalledTimes(2);
        expect(patchSpy.mock.calls[0][0]).toHaveProperty('description');
        expect(patchSpy.mock.calls[0][0]).not.toHaveProperty('reminders');
        expect(patchSpy.mock.calls[0][2]).toBe('evt_liam_20261115');
        expect(patchSpy.mock.calls[1][2]).toBe('evt_liam_master');
      } finally {
        patchSpy.mockRestore();
        insertSpy.mockRestore();
        getPropSpy.mockRestore();
      }
    });

    it('buildCelebrationCard falls back to bulk UserProperties when userReminders is omitted and avoids per-key autogifter_reminders reads', () => {
      MockPropertiesService.getUserProperties().setProperty('autogifter_reminders', '[14]');
      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const getPropsSpy = jest.spyOn(userProps, 'getProperties');

      try {
        const card = AddOn.buildCelebrationCard(
          { id: 'evt_fallback_rem', summary: "Ava's Birthday 🎂", description: '' },
          { recipientName: 'Ava', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_fallback_rem'
        );
        expect(card.type).toBe('Card');
        expect(getPropsSpy).toHaveBeenCalledTimes(1);
        expect(getPropSpy.mock.calls.filter((c) => c[0] === 'autogifter_reminders')).toHaveLength(
          0
        );
        const settingsSection = card.sections.find(
          (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
        );
        const remindersInput = settingsSection.widgets.find(
          (w: any) => w.fieldName === 'reminders'
        );
        const selectedValues = remindersInput.items
          .filter((item: any) => item.selected)
          .map((item: any) => item.value);
        expect(selectedValues).toEqual(['14']);
      } finally {
        getPropSpy.mockRestore();
        getPropsSpy.mockRestore();
      }
    });

    it('migrates legacy autogifter_reminders and supports alertHour, email channel, Same Day (0), 5-override cap, and muted clearing', () => {
      // 1. Legacy migration defaults
      MockPropertiesService.getUserProperties().setProperty('autogifter_reminders', '[7,3]');
      const migrated = AddOn.getUserReminderPreferences();
      expect(migrated).toEqual({
        reminders: [7, 3],
        remindersMuted: false,
        alertHour: 11,
        reminderChannel: 'popup',
      });

      // 2. Alert hour offset math for all-day (including Same Day = 0) and timed events
      expect(AddOn.getReminderMinutesForHour({ start: { date: '2026-06-15' } }, 7, 9)).toBe(
        (7 * 24 - 9) * 60
      );
      expect(AddOn.getReminderMinutesForHour({ start: { date: '2026-06-15' } }, 0, 9)).toBe(0);
      expect(
        AddOn.getReminderMinutesForHour(
          { start: { dateTime: '2026-06-15T14:30:00-04:00' } },
          1,
          9,
          'America/New_York'
        )
      ).toBe(1 * 1440 + (14 * 60 + 30) - 9 * 60);

      // 3. Save alertHour=9, reminderChannel=email, reminders=[7, 0] and verify PATCH overrides
      const emailSave = AddOn.onSaveAddonSettings({
        formInputs: {
          enableReminders: ['true'],
          reminders: ['7', '0'],
          alertHour: ['9'],
          reminderChannel: ['email'],
        },
      });
      expect(emailSave.notification.text).toContain('9:00 AM');
      expect(emailSave.notification.text).toContain('email');

      const emailEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_email_9am',
        summary: "Nora's Birthday 🎂",
        description: '',
        start: { date: '2026-12-10' },
        end: { date: '2026-12-11' },
      });
      AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_email_9am' },
      });
      expect(emailEvt.reminders).toEqual({
        useDefault: false,
        overrides: [
          { method: 'email', minutes: (7 * 24 - 9) * 60 },
          { method: 'email', minutes: 0 },
        ],
      });

      // 4. Channel='both' with >2 lead days caps to 2 days (4 overrides <= 5 max) with feedback
      const bothSave = AddOn.onSaveAddonSettings({
        formInputs: {
          enableReminders: ['true'],
          reminders: ['14', '7', '3'],
          alertHour: ['11'],
          reminderChannel: ['both'],
        },
      });
      expect(bothSave.notification.text).toContain('max 5 reminders');
      expect(AddOn.getUserReminderPreferences()).toEqual({
        reminders: [14, 7],
        remindersMuted: false,
        alertHour: 11,
        reminderChannel: 'both',
      });

      // 5. Muted state clears reminders on Calendar v3 events via Calendar.Events.patch
      const mutedEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_muted_clear',
        summary: "Nora's Birthday 🎂",
        description: '',
        start: { date: '2026-12-10' },
        end: { date: '2026-12-11' },
        reminders: {
          useDefault: false,
          overrides: [{ method: 'popup', minutes: 1440 }],
        },
      });
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        AddOn.applyPopupReminders(mutedEvt, [], 'primary', {
          remindersMuted: true,
          alertHour: 9,
          reminderChannel: 'popup',
        });
        expect(patchSpy).toHaveBeenCalledWith(
          { reminders: { useDefault: false, overrides: [] } },
          'primary',
          'evt_muted_clear'
        );
        expect(mutedEvt.reminders).toEqual({
          useDefault: false,
          overrides: [],
        });
      } finally {
        patchSpy.mockRestore();
      }
    });

    it('rebuilds the homepage card with updateCard, setStateChanged(true), expanded settings, synced checkboxes, and inline 2-day cap status note when saving Both channel with >2 days', () => {
      const homeCard = AddOn.onCalendarHomepage({});
      const initialSettingsSec = homeCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(initialSettingsSec).toBeDefined();
      expect(initialSettingsSec.collapsible).toBe(true);
      const initialSaveBtn = initialSettingsSec.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || [])
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onSaveAddonSettings'
        );
      expect(initialSaveBtn.onClickAction.parameters).toEqual({ sourceCard: 'homepage' });

      const saveResp = AddOn.onSaveAddonSettings({
        parameters: { sourceCard: 'homepage' },
        formInputs: {
          enableReminders: ['true'],
          reminders: ['14', '7', '3', '1'],
          alertHour: ['9'],
          reminderChannel: ['both'],
        },
      });

      expect(saveResp.stateChanged).toBe(true);
      expect(saveResp.notification.text).toContain('max 5 reminders');
      expect(saveResp.navigation).toBeDefined();
      expect(saveResp.navigation.updateCard).toBeDefined();

      const updatedCard = saveResp.navigation.updateCard;
      const updatedSettingsSec = updatedCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(updatedSettingsSec).toBeDefined();
      expect(updatedSettingsSec.collapsible).toBe(false);

      const remindersInput = updatedSettingsSec.widgets.find(
        (w: any) => w.fieldName === 'reminders'
      );
      expect(remindersInput.items.filter((i: any) => i.selected).map((i: any) => i.value)).toEqual([
        '14',
        '7',
      ]);

      const paragraphs = updatedSettingsSec.widgets
        .filter((w: any) => w.type === 'TextParagraph')
        .map((w: any) => w.text);
      expect(
        paragraphs.some((t: string) =>
          t.includes(
            'Capped to 2 lead days (14 and 7 days) for Both channels. Google Calendar allows up to 5 reminders per event.'
          )
        )
      ).toBe(true);

      // Reopening settings later with persisted Both channel still shows the 2-day cap inline note
      const reopenedSec = AddOn.createReminderSettingsSection().build();
      const reopenedParagraphs = reopenedSec.widgets
        .filter((w: any) => w.type === 'TextParagraph')
        .map((w: any) => w.text);
      expect(
        reopenedParagraphs.some((t: string) =>
          t.includes(
            'Both channels (Popup + Email) are limited to 2 lead days (currently 14 and 7 days)'
          )
        )
      ).toBe(true);
    });

    it('rebuilds the card with unchecked reminders, unchecked enableReminders switch, and inline muted status note when saving muted or empty days', () => {
      const saveResp = AddOn.onSaveAddonSettings({
        parameters: { sourceCard: 'homepage' },
        formInputs: {
          enableReminders: ['true'],
          reminders: [],
          alertHour: ['9'],
          reminderChannel: ['popup'],
        },
      });

      expect(saveResp.stateChanged).toBe(true);
      expect(saveResp.notification.text).toContain('Reminders turned off (muted)');
      expect(saveResp.navigation).toBeDefined();
      expect(saveResp.navigation.updateCard).toBeDefined();

      const updatedSettingsSec = saveResp.navigation.updateCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(updatedSettingsSec).toBeDefined();
      expect(updatedSettingsSec.collapsible).toBe(false);

      const enableSwitch = updatedSettingsSec.widgets.find(
        (w: any) => w.fieldName === 'enableReminders'
      );
      expect(enableSwitch.items[0].selected).toBe(false);

      const remindersInput = updatedSettingsSec.widgets.find(
        (w: any) => w.fieldName === 'reminders'
      );
      expect(remindersInput.items.every((i: any) => i.selected === false)).toBe(true);

      const paragraphs = updatedSettingsSec.widgets
        .filter((w: any) => w.type === 'TextParagraph')
        .map((w: any) => w.text);
      expect(paragraphs.some((t: string) => t.includes('Reminders are muted'))).toBe(true);
    });

    it('preserves celebration card context on settings save and falls back cleanly to homepage when event is missing', () => {
      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_celeb_settings_save',
        summary: "Elena's Birthday 🎂",
        description: '',
        start: { date: '2026-12-10' },
        end: { date: '2026-12-11' },
      });

      const celebCard = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: evt.id },
      });
      const celebSettingsSec = celebCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(celebSettingsSec).toBeDefined();
      expect(celebSettingsSec.collapsible).toBe(true);
      const celebSaveBtn = celebSettingsSec.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || [])
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onSaveAddonSettings'
        );
      expect(celebSaveBtn.onClickAction.parameters).toEqual({
        sourceCard: 'celebration',
        calendarId: 'primary',
        eventId: 'evt_celeb_settings_save',
      });

      const celebSaveResp = AddOn.onSaveAddonSettings({
        parameters: celebSaveBtn.onClickAction.parameters,
        formInputs: {
          enableReminders: ['true'],
          reminders: ['14', '7', '3'],
          alertHour: ['9'],
          reminderChannel: ['both'],
        },
      });

      expect(celebSaveResp.stateChanged).toBe(true);
      expect(celebSaveResp.navigation.updateCard).toBeDefined();
      const updatedCelebCard = celebSaveResp.navigation.updateCard;
      expect(updatedCelebCard.header.title).toBe('Yearly 🎁');
      expect(updatedCelebCard.header.subtitle).toContain('Elena');
      const updatedCelebSettings = updatedCelebCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(updatedCelebSettings).toBeDefined();
      expect(updatedCelebSettings.collapsible).toBe(false);
      const celebRemindersInput = updatedCelebSettings.widgets.find(
        (w: any) => w.fieldName === 'reminders'
      );
      expect(
        celebRemindersInput.items.filter((i: any) => i.selected).map((i: any) => i.value)
      ).toEqual(['14', '7']);

      // Missing celebration event falls back cleanly to homepage card
      const fallbackResp = AddOn.onSaveAddonSettings({
        parameters: {
          sourceCard: 'celebration',
          calendarId: 'primary',
          eventId: 'evt_nonexistent_123',
        },
        formInputs: {
          enableReminders: ['true'],
          reminders: ['7'],
          alertHour: ['9'],
          reminderChannel: ['popup'],
        },
      });
      expect(fallbackResp.stateChanged).toBe(true);
      expect(fallbackResp.navigation.updateCard).toBeDefined();
      expect(fallbackResp.navigation.updateCard.header.title).toBe('Yearly 🌸');
      expect(fallbackResp.navigation.updateCard.header.subtitle).toContain(
        'Calendar Gifting Assistant'
      );
    });

    it('gracefully returns the saved notification toast when CardService omits navigation/setStateChanged or card rebuild throws', () => {
      const originalNewNavigation = (MockCardService as any).newNavigation;
      const originalNewActionResponseBuilder = (MockCardService as any).newActionResponseBuilder;
      try {
        (MockCardService as any).newNavigation = undefined;
        (MockCardService as any).newActionResponseBuilder = () => {
          let notif: any = null;
          return {
            setNotification(n: any) {
              notif = n;
              return this;
            },
            build() {
              return { type: 'ActionResponse', notification: notif };
            },
          };
        };

        const minimalResp = AddOn.onSaveAddonSettings({
          formInputs: {
            enableReminders: ['true'],
            reminders: ['7'],
            alertHour: ['9'],
            reminderChannel: ['popup'],
          },
        });
        expect(minimalResp.notification.text).toContain('Settings saved');
      } finally {
        (MockCardService as any).newNavigation = originalNewNavigation;
        (MockCardService as any).newActionResponseBuilder = originalNewActionResponseBuilder;
      }

      // Rebuild error still returns notification toast without throwing
      const originalNewCardBuilder = (MockCardService as any).newCardBuilder;
      try {
        (MockCardService as any).newCardBuilder = () => {
          throw new Error('Simulated card rebuild failure');
        };
        const errorFallbackResp = AddOn.onSaveAddonSettings({
          parameters: { sourceCard: 'homepage' },
          formInputs: {
            enableReminders: ['true'],
            reminders: ['14', '7', '3'],
            alertHour: ['9'],
            reminderChannel: ['both'],
          },
        });
        expect(errorFallbackResp.stateChanged).toBe(true);
        expect(errorFallbackResp.notification.text).toContain('max 5 reminders');
      } finally {
        (MockCardService as any).newCardBuilder = originalNewCardBuilder;
      }
    });
  });

  describe('Gift Sent Controls & Reminder Suppression (GAS)', () => {
    it('onManualMarkSent logs history, clears popup reminders immediately, and renders Gift Sent state with Undo; onUndoMarkSent restores reminders', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_gift_sent_1',
        summary: "Sarah's Birthday 🎂",
        description: '',
        start: { date: '2026-10-02' },
        end: { date: '2026-10-03' },
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10080 }] },
      });
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');

      try {
        // Before marking sent, buildCelebrationCard shows "✓ Mark Gift as Sent"
        const pendingCard = AddOn.buildCelebrationCard(
          {
            id: 'evt_gift_sent_1',
            summary: "Sarah's Birthday 🎂",
            description: '',
            start: { date: '2026-10-02' },
          },
          { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_gift_sent_1'
        );
        const pendingButtons = pendingCard.sections[0].widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((bs: any) => bs.buttons);
        expect(
          pendingButtons.some((b: any) => b.text && b.text.includes('Mark Gift as Sent'))
        ).toBe(true);

        // Trigger onManualMarkSent
        const markResponse = AddOn.onManualMarkSent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_gift_sent_1',
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            eventDate: '2026-10-02',
            giftName: 'Pink Roses Bouquet',
          },
        });

        expect(markResponse).toBeDefined();
        // Immediately cleared popup reminders via Calendar.Events.patch
        expect(patchSpy).toHaveBeenCalledWith(
          { reminders: { useDefault: false, overrides: [] } },
          'primary',
          'evt_gift_sent_1'
        );

        // Persisted in AUTOGIFTER_GIFT_HISTORY
        const history = Observability.getCelebrationHistory();
        expect(history).toHaveLength(1);
        expect(history[0]).toMatchObject({
          eventId: 'evt_gift_sent_1',
          recipientName: 'Sarah',
          year: 2026,
        });

        // Re-building the card for 2026 shows Gift Sent + Undo Gift Sent + Recent Sent Gifts section
        const sentCard = AddOn.buildCelebrationCard(
          {
            id: 'evt_gift_sent_1',
            summary: "Sarah's Birthday 🎂",
            description: '',
            start: { date: '2026-10-02' },
          },
          { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_gift_sent_1'
        );
        const sentButtons = sentCard.sections[0].widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((bs: any) => bs.buttons);
        expect(sentButtons.some((b: any) => b.text && b.text.includes('Undo Gift Sent'))).toBe(
          true
        );
        expect(
          sentCard.sections.some((s: any) => s.header && s.header.includes('Recent Sent Gifts'))
        ).toBe(true);

        // Recurring annual reset: 2027 occurrence is NOT marked sent
        const nextYearCard = AddOn.buildCelebrationCard(
          {
            id: 'evt_gift_sent_1',
            summary: "Sarah's Birthday 🎂",
            description: '',
            start: { date: '2027-10-02' },
          },
          { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_gift_sent_1'
        );
        const nextYearButtons = nextYearCard.sections[0].widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((bs: any) => bs.buttons);
        expect(
          nextYearButtons.some((b: any) => b.text && b.text.includes('Mark Gift as Sent'))
        ).toBe(true);

        // Trigger onUndoMarkSent -> removes history entry and restores popup reminders
        patchSpy.mockClear();
        AddOn.onUndoMarkSent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_gift_sent_1',
            recipientName: 'Sarah',
            eventDate: '2026-10-02',
          },
        });

        expect(Observability.getCelebrationHistory()).toHaveLength(0);
        expect(patchSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            reminders: expect.objectContaining({
              useDefault: false,
              overrides: expect.arrayContaining([expect.objectContaining({ method: 'popup' })]),
            }),
          }),
          'primary',
          'evt_gift_sent_1'
        );
      } finally {
        patchSpy.mockRestore();
      }
    });

    it('enrichCalendarEvent skips applying reminders when the celebration is already marked Gift Sent', () => {
      Observability.recordGiftHistory({
        eventId: 'evt_skip_rem_1',
        recipientName: 'Elena',
        eventDate: '2026-11-20',
        celebrationType: 'birthday',
        giftName: 'Orchid Plant',
      });

      const elenaEvent = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_skip_rem_1',
        summary: "Elena's Birthday 🎂",
        description: '',
        start: { date: '2026-11-20' },
        end: { date: '2026-11-21' },
      });

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        AddOn.enrichCalendarEvent(
          elenaEvent,
          null,
          'primary',
          'evt_skip_rem_1',
          { recipientName: 'Elena', celebrationType: 'birthday', occasionCategory: 'birthday' },
          '',
          AutoGifterCore,
          [7, 3],
          ''
        );

        expect(patchSpy).toHaveBeenCalledTimes(1);
        const patchPayload = patchSpy.mock.calls[0][0];
        expect(patchPayload.description).toContain('Yearly');
        expect(patchPayload.reminders).toBeUndefined();
      } finally {
        patchSpy.mockRestore();
      }
    });
  });

  // =========================================================================
  // 14. Opt-In Auto-Enrich Gating, Pre-Enrichment Snapshots & Undo Enrichment
  // =========================================================================
  describe('14. Opt-In Auto-Enrich Gating, Pre-Enrichment Snapshots & Undo Enrichment', () => {
    it('defaults autoEnrichOnSync to false and performs zero calendar mutations during onSyncAllCelebrations and autoSyncWeeklyTrigger', () => {
      const future = new Date(Date.now() + 5 * 86400000);
      const startDate = future.toISOString().split('T')[0];
      const endDate = new Date(future.getTime() + 86400000).toISOString().split('T')[0];

      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_readonly_default',
        summary: "Jordan's Birthday 🎂",
        description: 'Existing user notes\n--------------------\nGift ideas: espresso',
        start: { date: startDate },
        end: { date: endDate },
        reminders: {
          useDefault: false,
          overrides: [{ method: 'email', minutes: 1440 }],
        },
      });

      expect(AddOn.getAutoEnrichOnSyncEnabled()).toBe(false);

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
      try {
        const syncResp = AddOn.onSyncAllCelebrations({});
        expect(patchSpy).not.toHaveBeenCalled();
        expect(insertSpy).not.toHaveBeenCalled();
        expect(evt.description).toBe(
          'Existing user notes\n--------------------\nGift ideas: espresso'
        );
        expect(syncResp.navigation.pushCard.header.subtitle).toBe('Read-Only Scan Complete');
        expect(syncResp.navigation.pushCard.sections[0].widgets[0].text).toContain(
          '1 Celebrations Found (Read-Only)'
        );
        expect(syncResp.navigation.pushCard.sections[1].widgets[0].bottomLabel).toContain(
          'Ready to Enrich'
        );

        const weeklySummary = AddOn.autoSyncWeeklyTrigger();
        expect(patchSpy).not.toHaveBeenCalled();
        expect(insertSpy).not.toHaveBeenCalled();
        expect(weeklySummary).toMatchObject({ newlyEnriched: 0 });
      } finally {
        patchSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });

    it('persists autoEnrichOnSync via onSaveAddonSettings', () => {
      expect(AddOn.getAutoEnrichOnSyncEnabled()).toBe(false);
      AddOn.onSaveAddonSettings({
        formInputs: { reminders: ['7', '3'], autoEnrichOnSync: ['true'] },
      });
      expect(AddOn.getAutoEnrichOnSyncEnabled()).toBe(true);

      AddOn.onSaveAddonSettings({
        formInputs: { reminders: ['7', '3'] },
      });
      expect(AddOn.getAutoEnrichOnSyncEnabled()).toBe(false);
    });

    it('saves pre-enrichment snapshot and restores exact description (with generic dividers) and reminders on onUndoEnrichCalendarEvent', () => {
      const originalDesc = 'Reservation at 7pm\n--------------------\nBring cake & candles';
      const originalReminders = {
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 1440 },
          { method: 'popup', minutes: 60 },
        ],
      };

      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_snap_undo',
        summary: "Elena's Birthday 🎂",
        description: originalDesc,
        start: { date: '2026-10-20' },
        end: { date: '2026-10-21' },
        reminders: originalReminders,
      });

      // 1. Enrich via explicit 1-click button
      const enrichResp = AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_snap_undo' },
      });
      expect(enrichResp.type).toBe('ActionResponse');
      expect(evt.description).toContain('Reservation at 7pm');
      expect(evt.description).toContain('Bring cake & candles');
      expect(evt.description).toContain('<!-- autogifter:start -->');
      // Additive reminders: 2 existing + 2 Yearly = 4 overrides
      expect(evt.reminders?.overrides).toHaveLength(4);

      // Snapshot should exist in UserProperties
      const snap = AddOn.getEnrichmentSnapshot('primary', 'evt_snap_undo');
      expect(snap).not.toBeNull();
      expect(snap.originalDescription).toBe(originalDesc);
      expect(snap.originalReminders).toEqual(originalReminders);

      // 2. Undo enrichment -> exact pre-enrichment state restored & snapshot removed
      const undoResp = AddOn.onUndoEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_snap_undo' },
      });
      expect(undoResp.type).toBe('ActionResponse');
      expect(undoResp.notification.text).toContain('restored');
      expect(evt.description).toBe(originalDesc);
      expect(evt.reminders).toEqual(originalReminders);
      expect(AddOn.getEnrichmentSnapshot('primary', 'evt_snap_undo')).toBeNull();
      // Refreshed card returns to Enrich Event button
      const refreshedBtnSet = undoResp.navigation.updateCard.sections[0].widgets.find(
        (w: any) => w.type === 'ButtonSet'
      );
      expect(refreshedBtnSet.buttons.some((b: any) => b.text.includes('Enrich Event'))).toBe(true);
    });

    it('falls back to revertEnrichedEventDescription when undoing an event with no saved snapshot', () => {
      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_undo_fallback',
        summary: "Noah's Birthday 🎂",
        description:
          'Dinner with family\n\n<!-- autogifter:start -->\n🌸 FloristOne Flower Delivery\n<!-- autogifter:end -->',
        start: { date: '2026-11-05' },
        end: { date: '2026-11-06' },
      });

      expect(AddOn.getEnrichmentSnapshot('primary', 'evt_undo_fallback')).toBeNull();

      const undoResp = AddOn.onUndoEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_undo_fallback' },
      });
      expect(undoResp.type).toBe('ActionResponse');
      expect(evt.description).toBe('Dinner with family');
    });

    it('deletes ONLY the Yearly-created companion event when undoing a read-only calendar copy', () => {
      MockCalendarAdvancedService.addCalendar({
        id: 'addressbook#contacts@group.v.calendar.google.com',
        summary: 'Birthdays',
        accessRole: 'reader',
        timeZone: 'America/New_York',
      });
      MockCalendarAdvancedService.addEvent('addressbook#contacts@group.v.calendar.google.com', {
        id: 'evt_ro_src',
        summary: "Sofia's Birthday",
        description: '',
        start: { date: '2026-11-12' },
        end: { date: '2026-11-13' },
      });
      // Unrelated user event on primary calendar that must never be deleted
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_unrelated_primary',
        summary: 'Dentist Appointment',
        description: 'Do not delete',
        start: { date: '2026-11-12' },
        end: { date: '2026-11-13' },
      });

      const createResp = AddOn.onCreateEditableReminderCopy({
        parameters: {
          calendarId: 'addressbook#contacts@group.v.calendar.google.com',
          eventId: 'evt_ro_src',
        },
      });
      expect(createResp.type).toBe('ActionResponse');
      expect(MockCalendarAdvancedService.getEventsForCalendar('primary')).toHaveLength(2);

      const snap = AddOn.getEnrichmentSnapshot(
        'addressbook#contacts@group.v.calendar.google.com',
        'evt_ro_src'
      );
      expect(snap).not.toBeNull();
      expect(snap.companionEventId).toBeTruthy();

      const removeSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'remove');
      try {
        const undoResp = AddOn.onUndoEnrichCalendarEvent({
          parameters: {
            calendarId: 'addressbook#contacts@group.v.calendar.google.com',
            eventId: 'evt_ro_src',
          },
        });
        expect(undoResp.type).toBe('ActionResponse');
        expect(removeSpy).toHaveBeenCalledTimes(1);
        expect(removeSpy).toHaveBeenCalledWith('primary', snap.companionEventId);
        const remainingPrimary = MockCalendarAdvancedService.getEventsForCalendar('primary');
        expect(remainingPrimary).toHaveLength(1);
        expect(remainingPrimary[0].id).toBe('evt_unrelated_primary');
        expect(
          AddOn.getEnrichmentSnapshot(
            'addressbook#contacts@group.v.calendar.google.com',
            'evt_ro_src'
          )
        ).toBeNull();
      } finally {
        removeSpy.mockRestore();
      }
    });

    it('caps pre-enrichment snapshots at 50 entries with LRU eviction', () => {
      for (let i = 1; i <= 55; i++) {
        AddOn.saveEnrichmentSnapshot('primary', `evt_lru_${i}`, {
          calendarId: 'primary',
          eventId: `evt_lru_${i}`,
          originalDescription: `Notes ${i}`,
          originalReminders: null,
        });
      }

      // Oldest 5 evicted
      for (let i = 1; i <= 5; i++) {
        expect(AddOn.getEnrichmentSnapshot('primary', `evt_lru_${i}`)).toBeNull();
      }
      // Newest 50 retained
      let retainedCount = 0;
      for (let i = 6; i <= 55; i++) {
        const snapshot = AddOn.getEnrichmentSnapshot('primary', `evt_lru_${i}`);
        expect(snapshot).not.toBeNull();
        expect(snapshot?.originalDescription).toBe(`Notes ${i}`);
        retainedCount += 1;
      }
      expect(retainedCount).toBe(50);
    });
  });

  // =========================================================================
  // 15. Batch Sync Read-Only Status, Pagination, Emojis, State Refresh & Cursors
  // =========================================================================
  describe('15. Batch Sync Read-Only Status, Pagination, Emojis, State Refresh & Cursors', () => {
    const ENRICHED_COMPANION_DESC =
      '🌸 FloristOne Flower Delivery:\n<a href="https://www.floristone.com/cart.cfm?code=T1-1&affiliateid=2026097209">Order</a>';

    function makeFutureDate(daysAhead: number) {
      const start = new Date();
      start.setDate(start.getDate() + daysAhead);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return { startDate: fmt(start), endDate: fmt(end) };
    }

    it('separates read-only calendar status from failures and marks read-only events with an enriched primary companion as Active', () => {
      AddOn.saveAutoEnrichOnSyncEnabled(true);
      const d1 = makeFutureDate(3);
      const d2 = makeFutureDate(5);

      MockCalendarAdvancedService.addCalendar({
        id: 'en.usa#holiday@group.v.calendar.google.com',
        summary: 'Holidays in United States',
        accessRole: 'reader',
        timeZone: 'America/New_York',
      });

      // Enriched companion on primary for Mother's Day
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_primary_mothers_companion',
        summary: "💐 Mother's Day",
        description: ENRICHED_COMPANION_DESC,
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });

      // Read-only Mother's Day (has enriched companion -> Active)
      MockCalendarAdvancedService.addEvent('en.usa#holiday@group.v.calendar.google.com', {
        id: 'evt_ro_mothers_bridged',
        summary: "Mother's Day",
        description: '',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });

      // Read-only Memorial Day (no companion -> ReadOnly)
      MockCalendarAdvancedService.addEvent('en.usa#holiday@group.v.calendar.google.com', {
        id: 'evt_ro_memorial_unbridged',
        summary: 'Memorial Day',
        description: '',
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });

      const resp = AddOn.onSyncAllCelebrations({});
      const card = resp.navigation.pushCard;
      const summaryLabel = card.sections[0].widgets[0].bottomLabel;

      expect(summaryLabel).toContain('Already active: 2');
      expect(summaryLabel).toContain('Read-only: 1');
      expect(summaryLabel).not.toContain('Failed:');

      const listWidgets = card.sections[1].widgets;
      const bridgedRow = listWidgets.find(
        (w: any) => w.onClickAction?.parameters?.eventId === 'evt_ro_mothers_bridged'
      );
      const unbridgedRow = listWidgets.find(
        (w: any) => w.onClickAction?.parameters?.eventId === 'evt_ro_memorial_unbridged'
      );

      expect(bridgedRow).toBeDefined();
      expect(bridgedRow.bottomLabel).toContain('✅ Active');
      expect(unbridgedRow).toBeDefined();
      expect(unbridgedRow.bottomLabel).toContain('🔒 Read-only calendar');
      expect(unbridgedRow.bottomLabel).not.toContain('Failed');
    });

    it('paginates 120 matched celebrations to stay well under the 100-widget card limit and clamps out-of-range pageOffset', () => {
      for (let i = 1; i <= 120; i++) {
        const d = makeFutureDate(i);
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_page_${i}`,
          summary: `Friend ${i}'s Birthday`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
      }

      // Page 1 (1–25 of 120)
      const resp1 = AddOn.onSyncAllCelebrations({});
      const card1 = resp1.navigation.pushCard;
      const totalWidgets1 = card1.sections.reduce(
        (sum: number, sec: any) => sum + sec.widgets.length,
        0
      );
      expect(totalWidgets1).toBeLessThan(100);

      const listSec1 = card1.sections[1];
      expect(listSec1.header).toBe('📋 Celebrations Found (1–25 of 120)');
      const rows1 = listSec1.widgets.filter((w: any) => w.type === 'DecoratedText');
      expect(rows1).toHaveLength(25);
      const pageBtnSet1 = listSec1.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(pageBtnSet1).toBeDefined();
      expect(pageBtnSet1.buttons.some((b: any) => b.text === 'Previous')).toBe(false);
      const nextBtn1 = pageBtnSet1.buttons.find((b: any) => b.text === 'Next');
      expect(nextBtn1).toBeDefined();
      expect(nextBtn1.onClickAction.parameters.pageOffset).toBe('25');

      // Page 2 via Next button (26–50 of 120) — read-only pagination does not patch events
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        const resp2 = AddOn.onSyncAllCelebrations({
          parameters: nextBtn1.onClickAction.parameters,
        });
        expect(patchSpy).not.toHaveBeenCalled();
        const card2 = resp2.navigation.updateCard;
        const listSec2 = card2.sections[1];
        expect(listSec2.header).toBe('📋 Celebrations Found (26–50 of 120)');
        const rows2 = listSec2.widgets.filter((w: any) => w.type === 'DecoratedText');
        expect(rows2).toHaveLength(25);
        const pageBtnSet2 = listSec2.widgets.find((w: any) => w.type === 'ButtonSet');
        expect(pageBtnSet2.buttons.some((b: any) => b.text === 'Previous')).toBe(true);
        expect(pageBtnSet2.buttons.some((b: any) => b.text === 'Next')).toBe(true);

        // Out-of-range pageOffset clamps cleanly to the last valid page (101–120 of 120)
        const respClamped = AddOn.onSyncAllCelebrations({
          parameters: {
            isContinuation: 'true',
            isPagination: 'true',
            syncWindowDays: '365',
            pageOffset: '999',
          },
        });
        const cardClamped = respClamped.navigation.updateCard;
        const listSecClamped = cardClamped.sections[1];
        expect(listSecClamped.header).toBe('📋 Celebrations Found (101–120 of 120)');
        const rowsClamped = listSecClamped.widgets.filter((w: any) => w.type === 'DecoratedText');
        expect(rowsClamped).toHaveLength(20);
        const pageBtnSetClamped = listSecClamped.widgets.find((w: any) => w.type === 'ButtonSet');
        expect(pageBtnSetClamped.buttons.some((b: any) => b.text === 'Previous')).toBe(true);
        expect(pageBtnSetClamped.buttons.some((b: any) => b.text === 'Next')).toBe(false);
      } finally {
        patchSpy.mockRestore();
      }
    });

    it('caches Sync Results snapshot under resultsToken and serves cached Next/Previous pages with 0 Calendar RPCs, 0 classifyEvent, 0 locks, 0 triggers, and 0 UserProperties.getProperty reads', () => {
      AddOn.saveAutoEnrichOnSyncEnabled(true);
      AddOn.saveWeeklyAutoSyncEnabled(true);
      for (let i = 1; i <= 60; i++) {
        const d = makeFutureDate(i);
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_cached_page_${i}`,
          summary: `Celebrant ${i}'s Birthday`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
      }

      const resp1 = AddOn.onSyncAllCelebrations({});
      const card1 = resp1.navigation.pushCard;
      expect(card1).toBeDefined();
      const listSec1 = card1.sections[1];
      expect(listSec1.header).toBe('📋 Celebrations Found (1–25 of 60)');
      const pageBtnSet1 = listSec1.widgets.find((w: any) => w.type === 'ButtonSet');
      const nextBtn1 = pageBtnSet1.buttons.find((b: any) => b.text === 'Next');
      expect(nextBtn1).toBeDefined();
      expect(nextBtn1.onClickAction.parameters.isPagination).toBe('true');
      expect(nextBtn1.onClickAction.parameters.isContinuation).toBe('true');
      expect(nextBtn1.onClickAction.parameters.resultsToken).toMatch(/^sr_/);

      const syncNextBtn1 = card1.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons)
        .find((b: any) => String(b.text || '').startsWith('Sync Next Batch'));
      expect(syncNextBtn1).toBeDefined();

      const calListSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');
      const eventsListSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      const classifySpy = jest.spyOn(AutoGifterCore, 'classifyEvent');
      const lockSpy = jest.spyOn(MockLockService, 'getUserLock');
      const triggersSpy = jest.spyOn(MockScriptApp, 'getProjectTriggers');
      const getPropSpy = jest.spyOn(MockPropertiesService.getUserProperties(), 'getProperty');

      try {
        // Page 2 via Next button (cache hit)
        const resp2 = AddOn.onSyncAllCelebrations({
          parameters: nextBtn1.onClickAction.parameters,
        });
        expect(resp2.navigation.updateCard).toBeDefined();
        expect(resp2.navigation.pushCard).toBeNull();
        expect(calListSpy).not.toHaveBeenCalled();
        expect(eventsListSpy).not.toHaveBeenCalled();
        expect(classifySpy).not.toHaveBeenCalled();
        expect(lockSpy).not.toHaveBeenCalled();
        expect(triggersSpy).not.toHaveBeenCalled();
        expect(getPropSpy).not.toHaveBeenCalled();

        const card2 = resp2.navigation.updateCard;
        const listSec2 = card2.sections[1];
        expect(listSec2.header).toBe('📋 Celebrations Found (26–50 of 60)');
        expect(listSec2.widgets.filter((w: any) => w.type === 'DecoratedText')).toHaveLength(25);

        // Sync Next Batch preserves saved cursor parameters from cached snapshot
        const syncNextBtn2 = card2.sections[0].widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((w: any) => w.buttons)
          .find((b: any) => String(b.text || '').startsWith('Sync Next Batch'));
        expect(syncNextBtn2).toBeDefined();
        expect(syncNextBtn2.onClickAction.parameters.cursorCalendarIndex).toBe(
          syncNextBtn1.onClickAction.parameters.cursorCalendarIndex
        );
        expect(syncNextBtn2.onClickAction.parameters.cursorEventOffset).toBe(
          syncNextBtn1.onClickAction.parameters.cursorEventOffset
        );

        // Previous button returns to Page 1 from cache with 0 RPCs
        const pageBtnSet2 = listSec2.widgets.find((w: any) => w.type === 'ButtonSet');
        const prevBtn2 = pageBtnSet2.buttons.find((b: any) => b.text === 'Previous');
        expect(prevBtn2).toBeDefined();
        expect(prevBtn2.onClickAction.parameters.resultsToken).toBe(
          nextBtn1.onClickAction.parameters.resultsToken
        );

        const respBack = AddOn.onSyncAllCelebrations({
          parameters: prevBtn2.onClickAction.parameters,
        });
        expect(respBack.navigation.updateCard.sections[1].header).toBe(
          '📋 Celebrations Found (1–25 of 60)'
        );
        expect(calListSpy).not.toHaveBeenCalled();
        expect(eventsListSpy).not.toHaveBeenCalled();
        expect(classifySpy).not.toHaveBeenCalled();
        expect(lockSpy).not.toHaveBeenCalled();
        expect(triggersSpy).not.toHaveBeenCalled();
        expect(getPropSpy).not.toHaveBeenCalled();

        // Out-of-range pageOffset clamps cleanly on cache hit (999 -> last page, -5 -> first page)
        const respHigh = AddOn.onSyncAllCelebrations({
          parameters: {
            ...nextBtn1.onClickAction.parameters,
            pageOffset: '999',
          },
        });
        expect(respHigh.navigation.updateCard.sections[1].header).toBe(
          '📋 Celebrations Found (51–60 of 60)'
        );
        const respNeg = AddOn.onSyncAllCelebrations({
          parameters: {
            ...nextBtn1.onClickAction.parameters,
            pageOffset: '-5',
          },
        });
        expect(respNeg.navigation.updateCard.sections[1].header).toBe(
          '📋 Celebrations Found (1–25 of 60)'
        );
        expect(calListSpy).not.toHaveBeenCalled();
        expect(eventsListSpy).not.toHaveBeenCalled();
      } finally {
        calListSpy.mockRestore();
        eventsListSpy.mockRestore();
        classifySpy.mockRestore();
        lockSpy.mockRestore();
        triggersSpy.mockRestore();
        getPropSpy.mockRestore();
      }
    });

    it('falls back transparently to live scan when CacheService throws or token is missing, skipping trigger check and health-log persistence', () => {
      AddOn.saveWeeklyAutoSyncEnabled(true);
      for (let i = 1; i <= 35; i++) {
        const d = makeFutureDate(i);
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_fallback_${i}`,
          summary: `Friend ${i}'s Birthday`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
      }

      const origCacheService = (global as any).CacheService;
      const triggersSpy = jest.spyOn(MockScriptApp, 'getProjectTriggers');
      const healthLogKey = 'AUTOGIFTER_HEALTH_LOGS';

      try {
        (global as any).CacheService = {
          getUserCache: () => {
            throw new Error('CacheService quota exceeded');
          },
        };
        MockPropertiesService.getUserProperties().deleteProperty(healthLogKey);

        const respFallback = AddOn.onSyncAllCelebrations({
          parameters: {
            isContinuation: 'true',
            isPagination: 'true',
            syncWindowDays: '365',
            pageOffset: '25',
            resultsToken: 'sr_expired_token',
          },
        });
        expect(respFallback.navigation.updateCard).toBeDefined();
        expect(respFallback.navigation.updateCard.sections[1].header).toBe(
          '📋 Celebrations Found (26–35 of 35)'
        );
        expect(triggersSpy).not.toHaveBeenCalled();
        expect(MockPropertiesService.getUserProperties().getProperty(healthLogKey)).toBeNull();

        // Out-of-range pageOffset on cache-miss fallback clamps cleanly
        const respFallbackNeg = AddOn.onSyncAllCelebrations({
          parameters: {
            isContinuation: 'true',
            isPagination: 'true',
            syncWindowDays: '365',
            pageOffset: '-5',
            resultsToken: 'sr_expired_token',
          },
        });
        expect(respFallbackNeg.navigation.updateCard.sections[1].header).toBe(
          '📋 Celebrations Found (1–25 of 35)'
        );
      } finally {
        (global as any).CacheService = origCacheService;
        triggersSpy.mockRestore();
      }
    });

    it('chunks oversized (>100 KB) Sync Results snapshots across <=80 KB UserCache keys via putAll/getAll and returns null on missing chunk', () => {
      const store = new Map<string, string>();
      const putAllSpy = jest.fn((entries: Record<string, string>, _ttl?: number) => {
        for (const [k, v] of Object.entries(entries)) {
          store.set(k, v);
        }
      });
      const getAllSpy = jest.fn((keys: string[]) => {
        const result: Record<string, string> = {};
        for (const k of keys) {
          if (store.has(k)) {
            result[k] = store.get(k)!;
          }
        }
        return result;
      });
      const mockChunkedCache = {
        get: (k: string) => (store.has(k) ? store.get(k)! : null),
        put: (k: string, v: string) => {
          store.set(k, v);
        },
        putAll: putAllSpy,
        getAll: getAllSpy,
        remove: (k: string) => {
          store.delete(k);
        },
      };

      const origCacheService = (global as any).CacheService;
      try {
        (global as any).CacheService = {
          getUserCache: () => mockChunkedCache,
        };

        const largeItems = [];
        for (let i = 1; i <= 500; i++) {
          largeItems.push({
            title: `Celebration Event With Long Display Title Number ${i} — Annual Family Gathering`,
            recipient: `Recipient Name ${i}`,
            type: 'birthday',
            occasionCategory: 'birthday',
            isMilestone: i % 10 === 0,
            date: '2027-06-15',
            dateIso: '2027-06-15',
            status: 'Active',
            calendarId: 'primary',
            eventId: `evt_large_${i}`,
            isReadOnly: false,
            description: 'SENSITIVE_RAW_DESCRIPTION_MUST_NOT_BE_CACHED',
          });
        }

        const token = AddOn.storeSyncResultsSnapshot({
          windowDays: 365,
          calendarCount: 4,
          autoEnrichEnabled: false,
          weeklyAutoSyncEnabled: true,
          pendingCount: 0,
          newlyEnrichedCount: 0,
          alreadyActiveCount: 500,
          readOnlyCount: 0,
          failedCount: 0,
          scannedCount: 1500,
          buttonCursorCalIndex: 1,
          buttonCursorEventOffset: 42,
          items: largeItems,
        });

        expect(token).toMatch(/^sr_/);
        expect(putAllSpy).toHaveBeenCalledTimes(1);
        expect(putAllSpy.mock.calls[0][1]).toBe(900);
        const writtenEntries = putAllSpy.mock.calls[0][0];
        const writtenKeys = Object.keys(writtenEntries);
        expect(writtenKeys.length).toBeGreaterThan(2);
        for (const key of writtenKeys) {
          expect(Buffer.byteLength(writtenEntries[key], 'utf8')).toBeLessThanOrEqual(80000);
          expect(writtenEntries[key]).not.toContain('SENSITIVE_RAW_DESCRIPTION_MUST_NOT_BE_CACHED');
        }

        const loaded = AddOn.loadSyncResultsSnapshot(token);
        expect(getAllSpy).toHaveBeenCalledTimes(1);
        expect(loaded).not.toBeNull();
        expect(loaded.items).toHaveLength(500);
        expect(loaded.items[0].eventId).toBe('evt_large_1');
        expect(loaded.items[499].eventId).toBe('evt_large_500');
        expect(loaded.items[0].description).toBeUndefined();
        expect(loaded.buttonCursorCalIndex).toBe(1);
        expect(loaded.buttonCursorEventOffset).toBe(42);

        // Partial chunk eviction returns null cleanly
        const chunkKey = writtenKeys.find((k) => k.includes('_c_0'))!;
        store.delete(chunkKey);
        expect(AddOn.loadSyncResultsSnapshot(token)).toBeNull();
      } finally {
        (global as any).CacheService = origCacheService;
      }
    });

    it('benchmark: 4-page Sync Results browse (4 calendars, 1,500 events, 100 celebrations) keeps 0 additional locks, CalendarList.list, Events.list, classifyEvent, getProjectTriggers, and UserProperties.getProperty reads across Pages 2-4', () => {
      AddOn.saveWeeklyAutoSyncEnabled(true);
      const calendarIds = [
        'primary',
        'cal_family@group.calendar.google.com',
        'cal_work@group.calendar.google.com',
        'cal_friends@group.calendar.google.com',
      ];
      for (let c = 1; c < calendarIds.length; c++) {
        MockCalendarAdvancedService.addCalendar({
          id: calendarIds[c],
          summary: `Calendar ${c}`,
          accessRole: 'owner',
        });
      }

      // 4 calendars x 375 events = 1,500 events, including 100 celebrations (25 per calendar)
      let celebrationIdx = 0;
      for (let c = 0; c < calendarIds.length; c++) {
        for (let eIdx = 0; eIdx < 375; eIdx++) {
          const d = makeFutureDate((eIdx % 300) + 1);
          const isCelebration = eIdx < 25;
          if (isCelebration) celebrationIdx++;
          MockCalendarAdvancedService.addEvent(calendarIds[c], {
            id: `evt_bench_${c}_${eIdx}`,
            summary: isCelebration
              ? `Benchmark Person ${celebrationIdx}'s Birthday`
              : `Regular Team Standup ${c}-${eIdx}`,
            description: '',
            start: { date: d.startDate },
            end: { date: d.endDate },
          });
        }
      }

      const calListSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');
      const eventsListSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      const classifySpy = jest.spyOn(AutoGifterCore, 'classifyEvent');
      const lockSpy = jest.spyOn(MockLockService, 'getUserLock');
      const triggersSpy = jest.spyOn(MockScriptApp, 'getProjectTriggers');
      const getPropSpy = jest.spyOn(MockPropertiesService.getUserProperties(), 'getProperty');

      try {
        // Page 1 (live scan)
        const resp1 = AddOn.onSyncAllCelebrations({ parameters: { syncWindowDays: '365' } });
        const card1 = resp1.navigation.pushCard;
        expect(card1.sections[1].header).toBe('📋 Celebrations Found (1–25 of 100)');

        const page1LockCalls = lockSpy.mock.calls.length;
        expect(page1LockCalls).toBeGreaterThanOrEqual(1);
        expect(calListSpy).toHaveBeenCalledTimes(1);
        expect(eventsListSpy).toHaveBeenCalledTimes(4);
        expect(classifySpy).toHaveBeenCalledTimes(1500);
        expect(triggersSpy).toHaveBeenCalledTimes(1);
        expect(getPropSpy).toHaveBeenCalledTimes(4);

        const getNextParams = (card: any) => {
          const btnSet = card.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
          return btnSet.buttons.find((b: any) => b.text === 'Next').onClickAction.parameters;
        };

        // Pages 2, 3, 4 (cached pagination — 0 additional calls to any service)
        const resp2 = AddOn.onSyncAllCelebrations({ parameters: getNextParams(card1) });
        const card2 = resp2.navigation.updateCard;
        expect(card2.sections[1].header).toBe('📋 Celebrations Found (26–50 of 100)');

        const resp3 = AddOn.onSyncAllCelebrations({ parameters: getNextParams(card2) });
        const card3 = resp3.navigation.updateCard;
        expect(card3.sections[1].header).toBe('📋 Celebrations Found (51–75 of 100)');

        const resp4 = AddOn.onSyncAllCelebrations({ parameters: getNextParams(card3) });
        const card4 = resp4.navigation.updateCard;
        expect(card4.sections[1].header).toBe('📋 Celebrations Found (76–100 of 100)');

        expect(lockSpy).toHaveBeenCalledTimes(page1LockCalls);
        expect(calListSpy).toHaveBeenCalledTimes(1);
        expect(eventsListSpy).toHaveBeenCalledTimes(4);
        expect(classifySpy).toHaveBeenCalledTimes(1500);
        expect(triggersSpy).toHaveBeenCalledTimes(1);
        expect(getPropSpy).toHaveBeenCalledTimes(4);
      } finally {
        calListSpy.mockRestore();
        eventsListSpy.mockRestore();
        classifySpy.mockRestore();
        lockSpy.mockRestore();
        triggersSpy.mockRestore();
        getPropSpy.mockRestore();
      }
    });

    it('renders shared occasion emojis for Sympathy and Memorial Day via core.getCelebrationEmoji with safe fallback', () => {
      const d1 = makeFutureDate(2);
      const d2 = makeFutureDate(4);
      const d3 = makeFutureDate(6);

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sympathy',
        summary: 'In Memory of Grandpa Sympathy',
        description: '',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_memorial',
        summary: 'Memorial Day',
        description: '',
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_mothers',
        summary: "Mother's Day",
        description: '',
        start: { date: d3.startDate },
        end: { date: d3.endDate },
      });

      const resp = AddOn.onSyncAllCelebrations({});
      const rows = resp.navigation.pushCard.sections[1].widgets;
      const sympathyRow = rows.find(
        (w: any) => w.onClickAction?.parameters?.eventId === 'evt_sympathy'
      );
      const memorialRow = rows.find(
        (w: any) => w.onClickAction?.parameters?.eventId === 'evt_memorial'
      );
      const mothersRow = rows.find(
        (w: any) => w.onClickAction?.parameters?.eventId === 'evt_mothers'
      );

      expect(sympathyRow.text).toContain('🤍');
      expect(memorialRow.text).toContain('🇺🇸');
      expect(mothersRow.text).toContain('💐');
    });

    it('sets setStateChanged(true) on detail card mutation handlers (enrich, create editable copy)', () => {
      const d = makeFutureDate(5);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_state_mut',
        summary: "Maya's Birthday",
        description: 'Family dinner',
        start: { date: d.startDate },
        end: { date: d.endDate },
      });

      const enrichResp = AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_state_mut' },
      });
      expect(enrichResp.stateChanged).toBe(true);

      MockCalendarAdvancedService.addCalendar({
        id: 'en.usa#holiday@group.v.calendar.google.com',
        summary: 'Holidays in United States',
        accessRole: 'reader',
        timeZone: 'America/New_York',
      });
      MockCalendarAdvancedService.addEvent('en.usa#holiday@group.v.calendar.google.com', {
        id: 'evt_ro_copy_state',
        summary: "Mother's Day",
        description: '',
        start: { date: d.startDate },
        end: { date: d.endDate },
      });

      const copyResp = AddOn.onCreateEditableReminderCopy({
        parameters: {
          calendarId: 'en.usa#holiday@group.v.calendar.google.com',
          eventId: 'evt_ro_copy_state',
        },
      });
      expect(copyResp.stateChanged).toBe(true);
    });

    it('onBackToHome from event settings replaces the root card with onCalendarHomepage instead of returning to an event card', () => {
      const backResp = AddOn.onBackToHome({
        calendar: { calendarId: 'primary', id: 'evt_some_event' },
      });
      expect(backResp.type).toBe('ActionResponse');
      expect(backResp.navigation.popToRoot).toBe(true);
      expect(backResp.navigation.updateCard).toBeDefined();
      expect(backResp.navigation.updateCard.header.title).toContain('Yearly');
      expect(backResp.navigation.updateCard.sections[0].header).toBe('Ready to Celebrate');
    });

    it('persists continuation cursor across batches, starts enrichment budget after scanning, clears cursor on completion, and resets cleanly if calendar list changes', () => {
      AddOn.saveAutoEnrichOnSyncEnabled(true);
      MockCalendarAdvancedService.addCalendar({
        id: 'secondary_owned@example.com',
        summary: 'Family Celebrations',
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });

      // 10 events on primary, 5 on secondary_owned
      for (let i = 1; i <= 10; i++) {
        const d = makeFutureDate(i);
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_cur_p_${i}`,
          summary: `Primary Friend ${i}'s Birthday`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
      }
      for (let j = 1; j <= 5; j++) {
        const d = makeFutureDate(10 + j);
        MockCalendarAdvancedService.addEvent('secondary_owned@example.com', {
          id: `evt_cur_s_${j}`,
          summary: `Family Member ${j}'s Birthday`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
      }

      // Simulate slow calendar listing (>3500ms) during Batch 1 to verify budget starts AFTER scan
      let fakeNow = Date.now();
      const dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
      const origList = MockCalendarAdvancedService.Events.list;
      const listSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation((calId: string, opts?: any) => {
          fakeNow += 2000; // 2 calendars = 4000ms > 3500ms budget if budget started before scan
          return origList(calId, opts);
        });

      try {
        // Batch 1 enriches 10 on primary and saves cursor at (1, 0) for secondary_owned
        const batch1 = AddOn.onSyncAllCelebrations({});
        const card1 = batch1.navigation.pushCard;
        expect(card1.sections[0].widgets[0].text).toContain('10 Celebrations Enriched');
        expect(card1.sections[0].widgets[0].bottomLabel).toContain('Pending: 5');

        const savedRaw =
          MockPropertiesService.getUserProperties().getProperty('autogifter_sync_cursor');
        expect(savedRaw).toBeTruthy();
        const saved = JSON.parse(savedRaw as string);
        expect(saved.cursorCalendarIndex).toBe(1);
        expect(saved.cursorEventOffset).toBe(0);

        const navBtnSet1 = card1.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
        const nextBatchBtn = navBtnSet1.buttons.find((b: any) =>
          b.text.includes('Sync Next Batch')
        );
        expect(nextBatchBtn.onClickAction.parameters.cursorCalendarIndex).toBe('1');
        expect(nextBatchBtn.onClickAction.parameters.cursorEventOffset).toBe('0');

        // Batch 2 resumes from calendar index 1 (skips listing primary!) and enriches remaining 5
        listSpy.mockClear();
        const batch2 = AddOn.onSyncAllCelebrations({
          parameters: nextBatchBtn.onClickAction.parameters,
        });
        expect(listSpy).toHaveBeenCalledTimes(1);
        expect(listSpy).toHaveBeenCalledWith('secondary_owned@example.com', expect.anything());

        const card2 = batch2.navigation.updateCard;
        expect(card2.sections[0].widgets[0].text).toContain('5 Celebrations Enriched');
        expect(card2.sections[0].widgets[0].bottomLabel).toContain('Already active: 10');
        expect(card2.sections[0].widgets[0].bottomLabel).not.toContain('Pending:');

        // Saved cursor is cleared once pendingCount reaches 0
        expect(
          MockPropertiesService.getUserProperties().getProperty('autogifter_sync_cursor')
        ).toBeNull();

        // Test calendar list invalidation: save a cursor pointing to calendar index 3 (out of bounds)
        MockPropertiesService.getUserProperties().setProperty(
          'autogifter_sync_cursor',
          JSON.stringify({
            cursorCalendarIndex: 3,
            cursorEventOffset: 2,
            calendarIds: ['primary', 'cal_a', 'cal_b', 'cal_removed'],
            windowDays: 365,
            carriedActiveCount: 5,
          })
        );
        const invalidResp = AddOn.onSyncAllCelebrations({
          parameters: {
            isContinuation: 'true',
            syncWindowDays: '365',
            cursorCalendarIndex: '3',
            cursorEventOffset: '2',
          },
        });
        expect(invalidResp.notification).not.toBeNull();
        expect(invalidResp.notification.text).toContain('calendar list changed');
        expect(
          MockPropertiesService.getUserProperties().getProperty('autogifter_sync_cursor')
        ).toBeNull();
      } finally {
        listSpy.mockRestore();
        dateNowSpy.mockRestore();
      }
    });
  });

  // =========================================================================
  // Timezone-Aware Delivery Policy & Prioritized Digital Fallback
  // =========================================================================
  describe('Timezone-Aware Delivery Policy & Prioritized Digital Fallback', () => {
    const classification = {
      isCelebration: true,
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      occasionCategory: 'birthday',
    };

    function setPrimaryCalendarTimeZone(timeZone: string) {
      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone,
      });
    }

    function getPolicyWidget(card: any) {
      const floristSection = card.sections.find((s: any) =>
        String(s.header || '').includes('FloristOne')
      );
      expect(floristSection).toBeDefined();
      return {
        floristSection,
        policyWidget: floristSection.widgets.find(
          (w: any) =>
            w.type === 'DecoratedText' &&
            String(w.text || '').includes('Service fee applies at checkout')
        ),
      };
    }

    afterEach(() => {
      jest.useRealTimers();
      AutoGifterCore.resetPartnerCredentials();
    });

    it.each([
      {
        label: 'America/New_York at 11:00 AM EST (16:00 UTC, past 3:00 PM UTC)',
        timeZone: 'America/New_York',
        nowIso: '2026-12-29T16:00:00Z',
      },
      {
        label: 'America/Los_Angeles at 11:00 AM PST (19:00 UTC, past 3:00 PM UTC)',
        timeZone: 'America/Los_Angeles',
        nowIso: '2026-12-29T19:00:00Z',
      },
    ])(
      'keeps same-day open and FloristOne above Digital Gift Cards before local 3:00 PM ($label)',
      ({ timeZone, nowIso }) => {
        jest.useFakeTimers({ now: new Date(nowIso) });
        setPrimaryCalendarTimeZone(timeZone);
        AutoGifterCore.configurePartnerCredentials({
          GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
          AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
        });

        const card = AddOn.buildCelebrationCard(
          {
            id: 'evt_pre_cutoff',
            summary: "Sarah's Birthday",
            start: { date: '2026-12-29' },
            end: { date: '2026-12-30' },
          },
          classification,
          AutoGifterCore,
          'primary',
          'evt_pre_cutoff',
          null,
          'en-US'
        );

        const floristIdx = card.sections.findIndex((s: any) =>
          String(s.header || '').includes('FloristOne')
        );
        const digitalIdx = card.sections.findIndex((s: any) =>
          String(s.header || '').includes('Digital Gift Cards')
        );
        expect(floristIdx).toBe(2);
        expect(digitalIdx).toBe(3);

        const { floristSection, policyWidget } = getPolicyWidget(card);
        expect(policyWidget.topLabel).toBe('🇺🇸🇨🇦 US & Canada Delivery Policy');
        expect(policyWidget.bottomLabel).toContain('Order before 3:00 PM recipient time');
        expect(policyWidget.bottomLabel).not.toContain('Past 3:00 PM cutoff');

        const fallbackBtnSet = floristSection.widgets.find(
          (w: any) =>
            w.type === 'ButtonSet' &&
            w.buttons.some((b: any) =>
              String(b.text || '').includes('Switch to instant digital gift cards')
            )
        );
        expect(fallbackBtnSet).toBeUndefined();
      }
    );

    it.each([
      {
        label: 'America/New_York at 3:30 PM EST (20:30 UTC)',
        timeZone: 'America/New_York',
        nowIso: '2026-12-29T20:30:00Z',
      },
      {
        label: 'America/Los_Angeles at 3:30 PM PST (23:30 UTC)',
        timeZone: 'America/Los_Angeles',
        nowIso: '2026-12-29T23:30:00Z',
      },
    ])(
      'shows warning banner, digitalFallbackCta button, and promotes Digital Gift Cards after local 3:00 PM ($label)',
      ({ timeZone, nowIso }) => {
        jest.useFakeTimers({ now: new Date(nowIso) });
        setPrimaryCalendarTimeZone(timeZone);
        AutoGifterCore.configurePartnerCredentials({
          GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
          AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
        });

        const card = AddOn.buildCelebrationCard(
          {
            id: 'evt_post_cutoff',
            summary: "Sarah's Birthday",
            start: { date: '2026-12-29' },
            end: { date: '2026-12-30' },
          },
          classification,
          AutoGifterCore,
          'primary',
          'evt_post_cutoff',
          null,
          'en-US'
        );

        const digitalIdx = card.sections.findIndex((s: any) =>
          String(s.header || '').includes('Digital Gift Cards')
        );
        const floristIdx = card.sections.findIndex((s: any) =>
          String(s.header || '').includes('FloristOne')
        );
        expect(digitalIdx).toBe(2);
        expect(floristIdx).toBe(3);

        const { floristSection, policyWidget } = getPolicyWidget(card);
        expect(policyWidget.topLabel).toBe('⚠️ Same-Day Cutoff Passed');
        expect(policyWidget.bottomLabel).toContain('Past 3:00 PM cutoff');

        const expectedPartnerUrl = AutoGifterCore.buildPartnerUrl(
          AutoGifterCore.getPartnersForSurface({ locale: 'en-US' }).digitalGiftCards[0].id,
          {
            amount: 25,
            surface: 'gas_addon',
            occasion: 'birthday',
            recipientName: 'Sarah',
          }
        );

        const fallbackBtnSet = floristSection.widgets.find(
          (w: any) =>
            w.type === 'ButtonSet' &&
            w.buttons.some(
              (b: any) => b.text === 'Need a gift today? Switch to instant digital gift cards'
            )
        );
        expect(fallbackBtnSet).toBeDefined();
        expect(fallbackBtnSet.buttons[0].openLink.url).toBe(expectedPartnerUrl);
      }
    );

    it.each([
      {
        label: 'America/New_York at 8:00 PM EST (01:00 UTC next day) all-day event',
        timeZone: 'America/New_York',
        nowIso: '2026-12-30T01:00:00Z',
        eventStart: { date: '2026-12-29' },
      },
      {
        label: 'America/New_York at 8:00 PM EST (01:00 UTC next day) timed evening event',
        timeZone: 'America/New_York',
        nowIso: '2026-12-30T01:00:00Z',
        eventStart: { dateTime: '2026-12-29T20:00:00-05:00' },
      },
      {
        label: 'America/Los_Angeles at 6:00 PM PST (02:00 UTC next day) all-day event',
        timeZone: 'America/Los_Angeles',
        nowIso: '2026-12-30T02:00:00Z',
        eventStart: { date: '2026-12-29' },
      },
      {
        label: 'America/Los_Angeles at 6:00 PM PST (02:00 UTC next day) timed evening event',
        timeZone: 'America/Los_Angeles',
        nowIso: '2026-12-30T02:00:00Z',
        eventStart: { dateTime: '2026-12-29T18:00:00-08:00' },
      },
    ])(
      'keeps celebration on today (same_day_missed, not Event date passed) after UTC midnight ($label)',
      ({ timeZone, nowIso, eventStart }) => {
        jest.useFakeTimers({ now: new Date(nowIso) });
        setPrimaryCalendarTimeZone(timeZone);
        AutoGifterCore.configurePartnerCredentials({
          GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
          AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
        });

        const card = AddOn.buildCelebrationCard(
          {
            id: 'evt_evening_utc_rollover',
            summary: "Sarah's Birthday",
            start: eventStart,
            end: { date: '2026-12-30' },
          },
          classification,
          AutoGifterCore,
          'primary',
          'evt_evening_utc_rollover',
          null,
          'en-US'
        );

        const digitalIdx = card.sections.findIndex((s: any) =>
          String(s.header || '').includes('Digital Gift Cards')
        );
        const floristIdx = card.sections.findIndex((s: any) =>
          String(s.header || '').includes('FloristOne')
        );
        expect(digitalIdx).toBe(2);
        expect(floristIdx).toBe(3);

        const { policyWidget } = getPolicyWidget(card);
        expect(policyWidget.topLabel).toBe('⚠️ Same-Day Cutoff Passed');
        expect(policyWidget.bottomLabel).toContain('Scheduled for Tue, Dec 29');
        expect(policyWidget.bottomLabel).toContain('Past 3:00 PM cutoff');
        expect(policyWidget.bottomLabel).not.toContain('Event date passed');
      }
    );

    it('falls back safely to Etc/UTC when resolveUserTimeZone returns an invalid timezone', () => {
      jest.useFakeTimers({ now: new Date('2026-12-29T16:30:00Z') });
      setPrimaryCalendarTimeZone('Invalid/Timezone_Name');

      const wallDate = AddOn.getLocalWallClockDate(
        new Date('2026-12-29T16:30:00Z'),
        'Invalid/Timezone_Name'
      );
      expect(wallDate.getFullYear()).toBe(2026);
      expect(wallDate.getMonth()).toBe(11);
      expect(wallDate.getDate()).toBe(29);
      expect(wallDate.getHours()).toBe(16);
      expect(wallDate.getMinutes()).toBe(30);

      expect(() =>
        AddOn.buildCelebrationCard(
          {
            id: 'evt_invalid_tz',
            summary: "Sarah's Birthday",
            start: { dateTime: '2026-12-29T19:00:00Z' },
          },
          classification,
          AutoGifterCore,
          'primary',
          'evt_invalid_tz',
          null,
          'en-US'
        )
      ).not.toThrow();
    });

    it('keeps warning notice visible and omits unmonetized digital gift cards without a broken affiliate fallback button when digitalPartners is empty', () => {
      jest.useFakeTimers({ now: new Date('2026-12-29T20:30:00Z') });
      setPrimaryCalendarTimeZone('America/New_York');
      AutoGifterCore.resetPartnerCredentials();

      const card = AddOn.buildCelebrationCard(
        {
          id: 'evt_no_partners_post_cutoff',
          summary: "Sarah's Birthday",
          start: { date: '2026-12-29' },
          end: { date: '2026-12-30' },
        },
        classification,
        AutoGifterCore,
        'primary',
        'evt_no_partners_post_cutoff',
        null,
        'en-US'
      );

      const digitalSection = card.sections.find((s: any) =>
        String(s.header || '').includes('Digital Gift Cards')
      );
      expect(digitalSection).toBeUndefined();

      const { floristSection, policyWidget } = getPolicyWidget(card);
      expect(policyWidget.topLabel).toBe('⚠️ Same-Day Cutoff Passed');
      expect(policyWidget.bottomLabel).toContain('Past 3:00 PM cutoff');

      const fallbackBtnSet = floristSection.widgets.find(
        (w: any) =>
          w.type === 'ButtonSet' &&
          w.buttons.some((b: any) => String(b.text || '').includes('Switch to'))
      );
      expect(fallbackBtnSet).toBeUndefined();
    });
  });

  // =========================================================================
  // 15. Manual Celebration Override, Retry Actions & Help Center Links
  // =========================================================================
  describe('Manual Celebration Override, Retry Actions & Help Center Links', () => {
    it('buildNonCelebrationCard renders Treat as Celebration override button and Support & FAQ link', () => {
      const card = AddOn.buildNonCelebrationCard(
        { id: 'evt_mom_60', summary: "Mom's Big 60" },
        'primary',
        'evt_mom_60'
      );

      expect(card.type).toBe('Card');
      const section = card.sections[0];
      expect(section.widgets[0].text).toContain('Mom&#39;s Big 60');
      expect(section.widgets[0].wrapText).toBe(true);

      const allButtons = section.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons);

      const overrideBtn = allButtons.find((b: any) => b.text.includes('Treat as Celebration'));
      expect(overrideBtn).toBeDefined();
      expect(overrideBtn.style).toBe('FILLED');
      expect(overrideBtn.onClickAction.functionName).toBe('onTreatAsCelebration');
      expect(overrideBtn.onClickAction.parameters).toEqual({
        calendarId: 'primary',
        eventId: 'evt_mom_60',
      });

      const supportBtn = allButtons.find((b: any) => b.text === 'Support & FAQ');
      expect(supportBtn).toBeDefined();
      expect(supportBtn.openLink.url).toBe('https://yearly.click/support.html');
    });

    it('buildNonCelebrationCard forwards explicit non-primary calendarId, distinct eventId, and fallback calendarId parameters cleanly', () => {
      const getOverrideParams = (card: any) => {
        const allButtons = card.sections[0].widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((w: any) => w.buttons);
        const overrideBtn = allButtons.find((b: any) => b.text.includes('Treat as Celebration'));
        expect(overrideBtn).toBeDefined();
        expect(overrideBtn.onClickAction.functionName).toBe('onTreatAsCelebration');
        return overrideBtn.onClickAction.parameters;
      };

      const explicitCard = AddOn.buildNonCelebrationCard(
        { id: 'evt_original_1', summary: 'Family Reunion Dinner' },
        'family_cal@group.calendar.google.com',
        'evt_override_target_2'
      );
      const explicitParams = getOverrideParams(explicitCard);
      expect(explicitParams).toEqual({
        calendarId: 'family_cal@group.calendar.google.com',
        eventId: 'evt_override_target_2',
      });
      expect(explicitParams.calendarId).not.toBe('[object Object]');

      const eventFallbackCard = AddOn.buildNonCelebrationCard({
        id: 'evt_from_event_3',
        _calendarId: 'shared_birthdays_cal',
        summary: 'Dinner with Sam',
      });
      expect(getOverrideParams(eventFallbackCard)).toEqual({
        calendarId: 'shared_birthdays_cal',
        eventId: 'evt_from_event_3',
      });

      const primaryFallbackCard = AddOn.buildNonCelebrationCard({
        id: 'evt_primary_fallback_4',
        summary: 'Coffee Catch-Up',
      });
      expect(getOverrideParams(primaryFallbackCard)).toEqual({
        calendarId: 'primary',
        eventId: 'evt_primary_fallback_4',
      });

      const legacySignatureCard = AddOn.buildNonCelebrationCard(
        { id: 'evt_legacy_5', summary: 'Legacy Signature Check' },
        { isCelebration: false },
        'team_cal@group.calendar.google.com',
        'evt_legacy_override_6'
      );
      const legacyParams = getOverrideParams(legacySignatureCard);
      expect(legacyParams).toEqual({
        calendarId: 'team_cal@group.calendar.google.com',
        eventId: 'evt_legacy_override_6',
      });
      expect(legacyParams.calendarId).not.toBe('[object Object]');
    });

    it('onCalendarEventOpen passes calendarId and eventId to buildNonCelebrationCard and buildEmptyCard', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_informal_60',
        summary: "Mom's Big 60",
        start: { date: '2026-11-10' },
        end: { date: '2026-11-11' },
      });

      const nonCelCard = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_informal_60' },
      });
      const nonCelBtnSet = nonCelCard.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
      const overrideBtn = nonCelBtnSet.buttons.find((b: any) =>
        b.text.includes('Treat as Celebration')
      );
      expect(overrideBtn.onClickAction.parameters).toEqual({
        calendarId: 'primary',
        eventId: 'evt_informal_60',
      });

      const missingEventCard = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'work_cal', id: 'evt_missing_123' },
      });
      const emptyBtnSet = missingEventCard.sections[0].widgets.find(
        (w: any) => w.type === 'ButtonSet'
      );
      const retryBtn = emptyBtnSet.buttons.find((b: any) => b.text.includes('Retry'));
      expect(retryBtn.onClickAction.functionName).toBe('onRetryCalendarEventOpen');
      expect(retryBtn.onClickAction.parameters).toEqual({
        calendarId: 'work_cal',
        eventId: 'evt_missing_123',
      });
    });

    it('buildEmptyCard supports positional retry params, Back to Home, and Support & FAQ link', () => {
      const withEventCard = AddOn.buildEmptyCard('Temporary load error', 'primary', 'evt_retry_1');
      const withEventButtons = withEventCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons);
      const retryWithEvent = withEventButtons.find((b: any) => b.text.includes('Retry'));
      expect(retryWithEvent.onClickAction.functionName).toBe('onRetryCalendarEventOpen');
      expect(retryWithEvent.onClickAction.parameters).toEqual({
        calendarId: 'primary',
        eventId: 'evt_retry_1',
      });
      const supportWithEvent = withEventButtons.find((b: any) => b.text === 'Support & FAQ');
      expect(supportWithEvent.openLink.url).toBe('https://yearly.click/support.html');

      const noEventCard = AddOn.buildEmptyCard('No calendar event selected.');
      const noEventButtons = noEventCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons);
      const homeNoEvent = noEventButtons.find((b: any) => b.text.includes('Back to Home'));
      expect(homeNoEvent.onClickAction.functionName).toBe('onBackToHome');
      const supportNoEvent = noEventButtons.find((b: any) => b.text === 'Support & FAQ');
      expect(supportNoEvent.openLink.url).toBe('https://yearly.click/support.html');
    });
  });

  // =========================================================================
  // 13. Shared Calendar Sync Scanner & autoSyncWeeklyTrigger Coverage
  // =========================================================================
  describe('13. Shared Calendar Sync Scanner & autoSyncWeeklyTrigger Coverage', () => {
    beforeEach(() => {
      AddOn.saveAutoEnrichOnSyncEnabled(true);
    });

    function futureDateStrings(offsetDays: number) {
      const start = new Date();
      start.setDate(start.getDate() + offsetDays);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
      const fmt = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return { startDate: fmt(start), endDate: fmt(end) };
    }

    it('autoSyncWeeklyTrigger scans multiple editable calendars, enriches celebrations inline, and skips non-celebrations', () => {
      const d1 = futureDateStrings(3);
      const d2 = futureDateStrings(6);
      const d3 = futureDateStrings(8);

      MockCalendarAdvancedService.addCalendar({
        id: 'family@group.calendar.google.com',
        summary: 'Family Birthdays',
        accessRole: 'owner',
      });

      const primaryBday = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_multi_1',
        summary: "Noah's Birthday 🎂",
        description: '',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });

      const standup = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_multi_standup',
        summary: 'Weekly Team Sync',
        description: 'Status updates',
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });

      const familyAnniv = MockCalendarAdvancedService.addEvent('family@group.calendar.google.com', {
        id: 'evt_wk_multi_2',
        summary: "Parents' Anniversary 💍",
        description: '',
        start: { date: d3.startDate },
        end: { date: d3.endDate },
      });

      const summary = AddOn.autoSyncWeeklyTrigger();
      expect(summary).toMatchObject({
        totalScanned: 3,
        newlyEnriched: 2,
        alreadyEnriched: 0,
        calendarErrors: 0,
        eventErrors: 0,
        budgetExhausted: false,
      });
      expect(primaryBday.description).toContain('FloristOne Flower Delivery');
      expect(familyAnniv.description).toContain('FloristOne Flower Delivery');
      expect(standup.description).toBe('Status updates');
    });

    it('autoSyncWeeklyTrigger deduplicates shared event IDs across calendars and handles events missing id, summary, or description', () => {
      const d1 = futureDateStrings(4);
      const d2 = futureDateStrings(5);

      MockCalendarAdvancedService.addCalendar({
        id: 'shared-family@group.calendar.google.com',
        summary: 'Shared Family',
        accessRole: 'writer',
      });

      const primaryCopy = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_shared_dup_id',
        summary: "Chloe's Birthday 🎂",
        description: '',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });

      const duplicateCopy = MockCalendarAdvancedService.addEvent(
        'shared-family@group.calendar.google.com',
        {
          id: 'evt_shared_dup_id',
          summary: "Chloe's Birthday 🎂",
          description: '',
          start: { date: d1.startDate },
          end: { date: d1.endDate },
        }
      );

      // Events without an explicit id should use fallback 'evt_<c>_<i>' without crashing
      const origList = MockCalendarAdvancedService.Events.list;
      const listSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation((calId: string, opts?: any) => {
          const res = origList(calId, opts);
          if (calId === 'primary') {
            return {
              items: [
                ...(res.items || []),
                {
                  summary: undefined,
                  description: undefined,
                  start: { date: d2.startDate },
                  end: { date: d2.endDate },
                } as any,
                null as any,
              ],
            };
          }
          return res;
        });

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        const summary = AddOn.autoSyncWeeklyTrigger();
        expect(summary.newlyEnriched).toBe(1);
        expect(summary.calendarErrors).toBe(0);
        expect(summary.eventErrors).toBe(0);
        expect(primaryCopy.description).toContain('FloristOne Flower Delivery');
        expect(duplicateCopy.description).toBe('');
        expect(patchSpy).toHaveBeenCalledTimes(1);
      } finally {
        listSpy.mockRestore();
        patchSpy.mockRestore();
      }
    });

    it('autoSyncWeeklyTrigger scans read-only holiday calendars without silent bridging while enriching editable calendars', () => {
      const d1 = futureDateStrings(4);
      const d2 = futureDateStrings(9);

      MockCalendarAdvancedService.addCalendar({
        id: 'en.usa#holiday@group.v.calendar.google.com',
        summary: 'Holidays in United States',
        accessRole: 'reader',
      });

      MockCalendarAdvancedService.addEvent('en.usa#holiday@group.v.calendar.google.com', {
        id: 'evt_wk_holiday_ro',
        summary: "Mother's Day",
        description: 'Holiday observance',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });

      const primaryBday = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_editable_bday',
        summary: "Lucas's Birthday 🎂",
        description: '',
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });

      const insertSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'insert');
      try {
        const summary = AddOn.autoSyncWeeklyTrigger();
        expect(summary.totalScanned).toBe(2);
        expect(summary.newlyEnriched).toBe(1);
        expect(summary.calendarErrors).toBe(0);
        expect(primaryBday.description).toContain('FloristOne Flower Delivery');
        expect(insertSpy).not.toHaveBeenCalled();
        expect(MockCalendarAdvancedService.getEventsForCalendar('primary')).toHaveLength(1);
      } finally {
        insertSpy.mockRestore();
      }
    });

    it('autoSyncWeeklyTrigger and onSyncAllCelebrations recover when fetching one calendar throws', () => {
      const d1 = futureDateStrings(5);

      MockCalendarAdvancedService.addCalendar({
        id: 'broken-cal@group.calendar.google.com',
        summary: 'Broken Calendar',
        accessRole: 'owner',
      });

      const healthyEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_fetch_resilience',
        summary: "Hannah's Birthday 🎂",
        description: '',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });

      const origList = MockCalendarAdvancedService.Events.list;
      const listSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation((calId: string, opts?: any) => {
          if (calId === 'broken-cal@group.calendar.google.com') {
            throw new Error('Calendar temporarily unavailable');
          }
          return origList(calId, opts);
        });
      const logSpy = jest.spyOn(Observability, 'log');

      try {
        const weeklySummary = AddOn.autoSyncWeeklyTrigger();
        expect(weeklySummary).toMatchObject({
          totalScanned: 1,
          newlyEnriched: 1,
          calendarErrors: 1,
          eventErrors: 0,
        });
        expect(healthyEvt.description).toContain('FloristOne Flower Delivery');
        expect(
          logSpy.mock.calls.some(
            (call) =>
              call[0] === 'WARN' &&
              call[1] === 'AddOn:autoSyncWeeklyTrigger' &&
              String(call[2]).includes('Failed listing events')
          )
        ).toBe(true);

        // Manual sync should also remain resilient and return a valid summary card
        const manualResp = AddOn.onSyncAllCelebrations({});
        expect(manualResp.type).toBe('ActionResponse');
        expect(manualResp.navigation.pushCard.header.subtitle).toBe('Calendar Sync Complete');
      } finally {
        listSpy.mockRestore();
        logSpy.mockRestore();
      }
    });

    it('autoSyncWeeklyTrigger logs inline enrichment failures and continues enriching subsequent celebrations', () => {
      const d1 = futureDateStrings(3);
      const d2 = futureDateStrings(7);

      const failingEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_enrich_fail',
        summary: "Ethan's Birthday 🎂",
        description: '',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });

      const okEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_wk_enrich_ok',
        summary: "Zoe's Birthday 🎂",
        description: '',
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });

      const origBuildDesc = AutoGifterCore.buildEnrichedEventDescription;
      const buildDescSpy = jest
        .spyOn(AutoGifterCore, 'buildEnrichedEventDescription')
        .mockImplementation((params: any) => {
          if (params && params.recipientName === 'Ethan') {
            throw new Error('Simulated description build failure');
          }
          return origBuildDesc(params);
        });
      const logSpy = jest.spyOn(Observability, 'log');

      try {
        const summary = AddOn.autoSyncWeeklyTrigger();
        expect(summary).toMatchObject({
          totalScanned: 2,
          newlyEnriched: 1,
          eventErrors: 1,
        });
        expect(failingEvt.description).toBe('');
        expect(okEvt.description).toContain('FloristOne Flower Delivery');
        expect(
          logSpy.mock.calls.some(
            (call) =>
              call[0] === 'WARN' &&
              call[1] === 'AddOn:autoSyncWeeklyTrigger' &&
              String(call[2]).includes('Event enrichment failed')
          )
        ).toBe(true);
        // PII must never leak into observability logs
        const serialized = JSON.stringify(logSpy.mock.calls);
        expect(serialized).not.toContain('Ethan');
        expect(serialized).not.toContain('Zoe');
      } finally {
        buildDescSpy.mockRestore();
        logSpy.mockRestore();
      }
    });

    it('bounds ignored events in UserProperties strictly under 7500 UTF-8 bytes and renders Sent Gifts & Dismissed Events sections on homepage', () => {
      // 1. Bounded ring buffer under 7500 UTF-8 bytes even with many long titles
      for (let i = 0; i < 65; i++) {
        AddOn.ignoreEvent(`evt_big_${i}`, `Very Long Work Event Title #${i} ${'x'.repeat(160)}`);
      }
      const rawStored = MockPropertiesService.getUserProperties().getProperty(
        'autogifter_ignored_events'
      );
      expect(rawStored).toBeTruthy();
      expect(Buffer.byteLength(rawStored!, 'utf8')).toBeLessThanOrEqual(7500);
      const storedIgnored = AddOn.getIgnoredEvents();
      expect(storedIgnored.length).toBeGreaterThan(0);
      expect(storedIgnored.length).toBeLessThanOrEqual(50);

      // 2. Seed a sent gift record in AUTOGIFTER_GIFT_HISTORY
      Observability.recordGiftHistory({
        eventId: 'evt_home_sent_1',
        calendarId: 'primary',
        recipientName: 'Clara',
        celebrationType: 'birthday',
        eventDate: '2026-12-31',
        giftName: 'Best Day Bouquet',
        brand: 'FloristOne',
      });

      const homeCard = AddOn.onCalendarHomepage({});
      const sentSection = homeCard.sections.find(
        (s: any) => s.header && s.header.includes('Sent Gifts')
      );
      const dismissedSection = homeCard.sections.find(
        (s: any) => s.header && s.header.includes('Dismissed Events')
      );
      expect(sentSection).toBeDefined();
      expect(sentSection.collapsible).toBe(true);
      expect(sentSection.numUncollapsibleWidgets).toBe(0);
      expect(dismissedSection).toBeDefined();
      expect(dismissedSection.collapsible).toBe(true);
      expect(dismissedSection.numUncollapsibleWidgets).toBe(0);

      // 3. Restoring a dismissed event from homepage updates card via navigation
      const firstDismissed = storedIgnored[0];
      const restoreResp = AddOn.onRestoreCelebration({
        parameters: {
          eventId: firstDismissed.id,
          title: firstDismissed.title,
          source: 'homepage',
        },
      });
      expect(restoreResp.navigation && restoreResp.navigation.updateCard).toBeTruthy();
      expect(AddOn.getIgnoredEvents().some((entry: any) => entry.id === firstDismissed.id)).toBe(
        false
      );
    });

    it('listEventsInRange and listAllCalendarListEntries pass Calendar API v3 field masks and max page sizes, preserve pagination, and cut multi-page RPC counts', () => {
      const expectedEventsFields =
        'nextPageToken,items(id,summary,description,start,end,reminders,recurringEventId)';
      const expectedCalendarListFields =
        'nextPageToken,items(id,summary,summaryOverride,primary,accessRole,timeZone,hidden,deleted,selected)';

      expect(AddOn.EVENTS_LIST_MAX_RESULTS).toBe(2500);
      expect(AddOn.EVENTS_LIST_FIELDS).toBe(expectedEventsFields);
      expect(AddOn.CALENDAR_LIST_MAX_RESULTS).toBe(250);
      expect(AddOn.CALENDAR_LIST_FIELDS).toBe(expectedCalendarListFields);

      // 1. Verify listAllCalendarListEntries passes fields + maxResults across multi-page pagination
      //    and reduces RPC count vs default maxResults (100) on a 200-calendar fixture.
      const calFixture = Array.from({ length: 200 }, (_, i) => ({
        id: i === 0 ? 'primary' : `cal_${i}@group.calendar.google.com`,
        summary: i === 0 ? 'Primary Calendar' : `Calendar ${i}`,
        primary: i === 0,
        accessRole: 'owner' as const,
        timeZone: 'America/New_York',
      }));
      const calListCalls: Array<Record<string, any>> = [];
      const origCalList = MockCalendarAdvancedService.CalendarList.list;
      MockCalendarAdvancedService.CalendarList.list = (optionalArgs?: {
        maxResults?: number;
        fields?: string;
        pageToken?: string;
      }) => {
        calListCalls.push({ ...(optionalArgs || {}) });
        const pageSize = optionalArgs?.maxResults ?? 100;
        const offset = optionalArgs?.pageToken ? Number(optionalArgs.pageToken) : 0;
        const slice = calFixture.slice(offset, offset + pageSize);
        const nextOffset = offset + slice.length;
        return {
          items: slice,
          ...(nextOffset < calFixture.length ? { nextPageToken: String(nextOffset) } : {}),
        } as any;
      };

      try {
        // 200 calendars fit in 1 RPC when maxResults is 250 (instead of 2 RPCs at default 100)
        const cals = AddOn.listAllCalendarListEntries();
        expect(cals).toHaveLength(200);
        expect(calListCalls).toHaveLength(1);
        expect(calListCalls[0]).toEqual({
          maxResults: 250,
          fields: expectedCalendarListFields,
        });

        // Multi-page pagination (>250 calendars) preserves pageToken and sends fields+maxResults on every page
        for (let i = 200; i < 310; i++) {
          calFixture.push({
            id: `cal_${i}@group.calendar.google.com`,
            summary: `Calendar ${i}`,
            primary: false,
            accessRole: 'owner',
            timeZone: 'America/New_York',
          });
        }
        calListCalls.length = 0;
        const multiPageCals = AddOn.listAllCalendarListEntries();
        expect(multiPageCals).toHaveLength(310);
        expect(calListCalls).toHaveLength(2);
        expect(calListCalls[0]).toEqual({
          maxResults: 250,
          fields: expectedCalendarListFields,
        });
        expect(calListCalls[1]).toEqual({
          maxResults: 250,
          fields: expectedCalendarListFields,
          pageToken: '250',
        });
      } finally {
        MockCalendarAdvancedService.CalendarList.list = origCalList;
      }

      // 2. Verify listEventsInRange passes fields + maxResults across multi-page pagination
      //    and reduces RPC count vs default maxResults (250) on a 600-event fixture.
      const start = new Date('2026-01-01T00:00:00.000Z');
      const end = new Date('2027-01-01T00:00:00.000Z');
      const eventFixture = Array.from({ length: 600 }, (_, i) => ({
        id: `evt_${i}`,
        summary: `Event ${i}`,
        description: '',
        start: { date: '2026-06-15' },
        end: { date: '2026-06-16' },
        reminders: { useDefault: true },
        recurringEventId: i % 2 === 0 ? `series_${i}` : undefined,
      }));
      const eventsListCalls: Array<{ calendarId: string; args: Record<string, any> }> = [];
      const origEventsList = MockCalendarAdvancedService.Events.list;
      MockCalendarAdvancedService.Events.list = (
        calendarId: string,
        optionalArgs?: {
          timeMin?: string;
          timeMax?: string;
          singleEvents?: boolean;
          orderBy?: string;
          maxResults?: number;
          fields?: string;
          pageToken?: string;
        }
      ) => {
        eventsListCalls.push({ calendarId, args: { ...(optionalArgs || {}) } });
        const pageSize = optionalArgs?.maxResults ?? 250;
        const offset = optionalArgs?.pageToken ? Number(optionalArgs.pageToken) : 0;
        const slice = eventFixture.slice(offset, offset + pageSize);
        const nextOffset = offset + slice.length;
        return {
          items: slice,
          ...(nextOffset < eventFixture.length ? { nextPageToken: String(nextOffset) } : {}),
        } as any;
      };

      try {
        // 600 events fit in 1 RPC when maxResults is 2500 (instead of 3 RPCs at default 250)
        const events = AddOn.listEventsInRange('primary', start, end);
        expect(events).toHaveLength(600);
        expect(eventsListCalls).toHaveLength(1);
        expect(eventsListCalls[0]).toEqual({
          calendarId: 'primary',
          args: {
            timeMin: start.toISOString(),
            timeMax: end.toISOString(),
            singleEvents: true,
            orderBy: 'startTime',
            maxResults: 2500,
            fields: expectedEventsFields,
          },
        });

        // Multi-page pagination (>2500 events) preserves pageToken and sends fields+maxResults on every page
        for (let i = 600; i < 2650; i++) {
          eventFixture.push({
            id: `evt_${i}`,
            summary: `Event ${i}`,
            description: '',
            start: { date: '2026-06-15' },
            end: { date: '2026-06-16' },
            reminders: { useDefault: true },
            recurringEventId: undefined,
          });
        }
        eventsListCalls.length = 0;
        const multiPageEvents = AddOn.listEventsInRange('primary', start, end);
        expect(multiPageEvents).toHaveLength(2650);
        expect(eventsListCalls).toHaveLength(2);
        expect(eventsListCalls[0].args.pageToken).toBeUndefined();
        expect(eventsListCalls[0].args.maxResults).toBe(2500);
        expect(eventsListCalls[0].args.fields).toBe(expectedEventsFields);
        expect(eventsListCalls[1]).toEqual({
          calendarId: 'primary',
          args: {
            timeMin: start.toISOString(),
            timeMax: end.toISOString(),
            singleEvents: true,
            orderBy: 'startTime',
            maxResults: 2500,
            fields: expectedEventsFields,
            pageToken: '2500',
          },
        });
      } finally {
        MockCalendarAdvancedService.Events.list = origEventsList;
      }
    });
  });

  // =========================================================================
  // 21. Hoisted & Cached Timezone and PropertiesService RPC Benchmarks
  // =========================================================================
  describe('21. Hoisted & Cached Timezone and PropertiesService RPC Benchmarks', () => {
    it('memoizes ReminderHelper.resolveUserTimeZone per execution, resets via resetCache/resetGasGlobals, and preserves fallback chain', () => {
      const ReminderHelper = require('../ReminderHelper');
      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });

      const calGetSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'get');
      try {
        expect(AddOn.resolveUserTimeZone()).toBe('America/New_York');
        expect(AddOn.resolveUserTimeZone()).toBe('America/New_York');
        expect(AddOn.resolveUserTimeZone()).toBe('America/New_York');
        expect(calGetSpy).toHaveBeenCalledTimes(1);

        // Explicit resetCache clears memoized value
        ReminderHelper.resetCache();
        expect(AddOn.resolveUserTimeZone()).toBe('America/New_York');
        expect(calGetSpy).toHaveBeenCalledTimes(2);

        // Failure falls back to Session.getScriptTimeZone() and then 'Etc/UTC'
        resetGasGlobals();
        MockSession.setScriptTimeZone('Europe/Paris');
        calGetSpy.mockImplementation(() => {
          throw new Error('CalendarList unavailable');
        });
        expect(AddOn.resolveUserTimeZone()).toBe('Europe/Paris');

        resetGasGlobals();
        MockSession.setScriptTimeZone('');
        expect(AddOn.resolveUserTimeZone()).toBe('Etc/UTC');
      } finally {
        calGetSpy.mockRestore();
      }
    });

    it('preserves event.start.timeZone precedence over fallback calTimeZone with zero CalendarList.get RPCs', () => {
      const calGetSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'get');
      const prefs = {
        reminders: [1],
        remindersMuted: false,
        alertHour: 11,
        reminderChannel: 'popup',
      };
      try {
        // 2026-07-15T18:00:00Z is 03:00 JST (+9) -> 1 day before 11:00 AM JST = 1440 + 180 - 660 = 960 mins
        // In America/New_York (-4 EDT), it is 14:00 EDT -> 1 day before 11:00 AM EDT = 1440 + 840 - 660 = 1620 mins
        const eventWithExplicitTz = {
          id: 'evt_explicit_tz',
          summary: "Kenji's Birthday",
          start: { dateTime: '2026-07-15T18:00:00Z', timeZone: 'Asia/Tokyo' },
          end: { dateTime: '2026-07-15T20:00:00Z', timeZone: 'Asia/Tokyo' },
          reminders: {
            useDefault: false,
            overrides: [{ method: 'popup', minutes: 960 }],
          },
        };
        const payloadExplicit = AddOn.buildPopupRemindersPayload(
          eventWithExplicitTz,
          [1],
          prefs,
          'America/New_York'
        );
        expect(payloadExplicit.overrides).toEqual([{ method: 'popup', minutes: 960 }]);
        expect(
          AddOn.remindersAlreadyMatch(eventWithExplicitTz, [1], prefs, 'America/New_York')
        ).toBe(true);

        const eventWithoutTz = {
          id: 'evt_no_tz',
          summary: "Sam's Birthday",
          start: { dateTime: '2026-07-15T18:00:00Z' },
          end: { dateTime: '2026-07-15T20:00:00Z' },
          reminders: {
            useDefault: false,
            overrides: [{ method: 'popup', minutes: 1620 }],
          },
        };
        const payloadFallback = AddOn.buildPopupRemindersPayload(
          eventWithoutTz,
          [1],
          prefs,
          'America/New_York'
        );
        expect(payloadFallback.overrides).toEqual([{ method: 'popup', minutes: 1620 }]);
        expect(AddOn.remindersAlreadyMatch(eventWithoutTz, [1], prefs, 'America/New_York')).toBe(
          true
        );

        expect(calGetSpy).not.toHaveBeenCalled();
      } finally {
        calGetSpy.mockRestore();
      }
    });

    it('getConfiguredFloristAffiliateId uses bulk getProperties() per store and falls back to getProperty() when unavailable', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const scriptProps = MockPropertiesService.getScriptProperties();
      const userGetPropsSpy = jest.spyOn(userProps, 'getProperties');
      const userGetPropSpy = jest.spyOn(userProps, 'getProperty');
      const scriptGetPropsSpy = jest.spyOn(scriptProps, 'getProperties');
      const scriptGetPropSpy = jest.spyOn(scriptProps, 'getProperty');

      try {
        const defaultId = AddOn.getConfiguredFloristAffiliateId(AutoGifterCore);
        expect(defaultId).toBe(AutoGifterCore.FLORIST_ONE_AFFILIATE_ID);
        expect(userGetPropsSpy).toHaveBeenCalledTimes(1);
        expect(scriptGetPropsSpy).toHaveBeenCalledTimes(1);
        expect(userGetPropSpy).not.toHaveBeenCalled();
        expect(scriptGetPropSpy).not.toHaveBeenCalled();
      } finally {
        userGetPropsSpy.mockRestore();
        userGetPropSpy.mockRestore();
        scriptGetPropsSpy.mockRestore();
        scriptGetPropSpy.mockRestore();
      }

      // Fallback when getProperties is unavailable on a minimal Properties mock
      const origGetUserProps = MockPropertiesService.getUserProperties;
      const minimalGetProp = jest.fn((key: string) =>
        key === 'autogifter_florist_affiliate_id' ? 'CUSTOM_AFF_99' : null
      );
      (MockPropertiesService as any).getUserProperties = () => ({
        getProperty: minimalGetProp,
      });
      try {
        expect(AddOn.getConfiguredFloristAffiliateId(AutoGifterCore)).toBe('CUSTOM_AFF_99');
        expect(minimalGetProp).toHaveBeenCalledWith('floristAffiliateId');
        expect(minimalGetProp).toHaveBeenCalledWith('autogifter_florist_affiliate_id');
      } finally {
        (MockPropertiesService as any).getUserProperties = origGetUserProps;
      }
    });

    it('onSyncAllCelebrations performs O(1) timezone and config/affiliate property RPCs across 10 new and 20 existing timed events', () => {
      MockPropertiesService.getUserProperties().setProperty('autogifter_reminders', '[7,3]');
      MockPropertiesService.getUserProperties().setProperty(
        'autogifter_auto_enrich_on_sync',
        'true'
      );

      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });

      const baseNow = Date.now();
      const makeFutureIso = (daysAhead: number) => {
        const d = new Date(baseNow + daysAhead * 24 * 60 * 60 * 1000);
        d.setUTCHours(18, 0, 0, 0);
        return d.toISOString();
      };

      // 10 new unenriched timed celebration events
      for (let i = 0; i < 10; i++) {
        const startIso = makeFutureIso(5 + i);
        const endIso = new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString();
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_sync_new_${i}`,
          summary: `NewFriend${i}'s Birthday`,
          description: '',
          start: { dateTime: startIso },
          end: { dateTime: endIso },
        });
      }

      // 20 already-enriched timed celebration events (10 matching reminders, 10 needing reconciliation)
      for (let j = 0; j < 20; j++) {
        const startIso = makeFutureIso(20 + j);
        const endIso = new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString();
        const enrichedDesc = AutoGifterCore.buildEnrichedEventDescription({
          recipientName: `ExistingFriend${j}`,
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          existingNotes: '',
          reminders: [7, 3],
          locale: '',
          affiliateId: AutoGifterCore.FLORIST_ONE_AFFILIATE_ID,
          surface: 'cal_desc',
        });
        const eventObj: any = {
          id: `evt_sync_existing_${j}`,
          summary: `ExistingFriend${j}'s Birthday`,
          description: enrichedDesc,
          start: { dateTime: startIso },
          end: { dateTime: endIso },
          reminders:
            j < 10
              ? {
                  useDefault: false,
                  overrides: [
                    {
                      method: 'popup',
                      minutes: AddOn.getReminderMinutesFor11Am(
                        { start: { dateTime: startIso } },
                        7,
                        'America/New_York'
                      ),
                    },
                    {
                      method: 'popup',
                      minutes: AddOn.getReminderMinutesFor11Am(
                        { start: { dateTime: startIso } },
                        3,
                        'America/New_York'
                      ),
                    },
                  ],
                }
              : { useDefault: true },
        };
        MockCalendarAdvancedService.addEvent('primary', eventObj);
      }

      const calGetSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'get');
      const userProps = MockPropertiesService.getUserProperties();
      const scriptProps = MockPropertiesService.getScriptProperties();
      const userGetPropsSpy = jest.spyOn(userProps, 'getProperties');
      const userGetPropSpy = jest.spyOn(userProps, 'getProperty');
      const scriptGetPropsSpy = jest.spyOn(scriptProps, 'getProperties');
      const scriptGetPropSpy = jest.spyOn(scriptProps, 'getProperty');

      try {
        const resp = AddOn.onSyncAllCelebrations({
          parameters: { enrichEvents: 'true' },
        });
        expect(resp.type).toBe('ActionResponse');

        // Timezone was extracted from primary calendar entry in getCalendarsToScan -> 0 CalendarList.get RPCs
        expect(calGetSpy).toHaveBeenCalledTimes(0);
        // Single bulk read for UserProperties and at most 1 bulk read for ScriptProperties
        expect(userGetPropsSpy).toHaveBeenCalledTimes(1);
        expect(scriptGetPropsSpy).toHaveBeenCalledTimes(1);
        expect(scriptGetPropSpy).toHaveBeenCalledTimes(0);

        // Zero per-event getProperty RPCs for config, affiliate, reminders, ignored events, or gift history
        const nonSnapshotUserPropReads = userGetPropSpy.mock.calls
          .map((c) => String(c[0]))
          .filter(
            (key) =>
              !key.startsWith('autogifter_snap_') &&
              key !== 'autogifter_snapshot_index' &&
              key !== 'autogifter_sync_cursor' &&
              key !== 'AUTOGIFTER_HEALTH_LOGS' &&
              key !== 'AUTOGIFTER_SYNC_LEASE' &&
              key !== 'autogifter_sync_window_days'
          );
        expect(nonSnapshotUserPropReads).toEqual([]);

        // Verify all 10 new events were enriched and all 10 mismatched existing events were reconciled
        for (let i = 0; i < 10; i++) {
          const ev = MockCalendarAdvancedService.Events.get('primary', `evt_sync_new_${i}`);
          expect(AddOn.isAlreadyEnriched(ev.description || '')).toBe(true);
          expect(ev.reminders?.useDefault).toBe(false);
          expect(ev.reminders?.overrides).toHaveLength(2);
        }
        for (let j = 10; j < 20; j++) {
          const ev = MockCalendarAdvancedService.Events.get('primary', `evt_sync_existing_${j}`);
          expect(ev.reminders?.useDefault).toBe(false);
          expect(ev.reminders?.overrides).toHaveLength(2);
        }
      } finally {
        calGetSpy.mockRestore();
        userGetPropsSpy.mockRestore();
        userGetPropSpy.mockRestore();
        scriptGetPropsSpy.mockRestore();
        scriptGetPropSpy.mockRestore();
      }
    });

    it('autoSyncWeeklyTrigger performs O(1) timezone and config/affiliate property RPCs across new and existing timed events', () => {
      MockPropertiesService.getUserProperties().setProperty('autogifter_reminders', '[7,3]');
      MockPropertiesService.getUserProperties().setProperty(
        'autogifter_auto_enrich_on_sync',
        'true'
      );

      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });

      const baseNow = Date.now();
      const makeFutureIso = (daysAhead: number) => {
        const d = new Date(baseNow + daysAhead * 24 * 60 * 60 * 1000);
        d.setUTCHours(18, 0, 0, 0);
        return d.toISOString();
      };

      for (let i = 0; i < 5; i++) {
        const startIso = makeFutureIso(3 + i);
        const endIso = new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString();
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_weekly_new_${i}`,
          summary: `WeeklyNew${i}'s Birthday`,
          description: '',
          start: { dateTime: startIso },
          end: { dateTime: endIso },
        });
      }

      for (let j = 0; j < 5; j++) {
        const startIso = makeFutureIso(12 + j);
        const endIso = new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString();
        const enrichedDesc = AutoGifterCore.buildEnrichedEventDescription({
          recipientName: `WeeklyExisting${j}`,
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          existingNotes: '',
          reminders: [7, 3],
          locale: '',
          affiliateId: AutoGifterCore.FLORIST_ONE_AFFILIATE_ID,
          surface: 'cal_desc',
        });
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_weekly_existing_${j}`,
          summary: `WeeklyExisting${j}'s Birthday`,
          description: enrichedDesc,
          start: { dateTime: startIso },
          end: { dateTime: endIso },
          reminders: { useDefault: true },
        });
      }

      const calGetSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'get');
      const userProps = MockPropertiesService.getUserProperties();
      const scriptProps = MockPropertiesService.getScriptProperties();
      const userGetPropsSpy = jest.spyOn(userProps, 'getProperties');
      const userGetPropSpy = jest.spyOn(userProps, 'getProperty');
      const scriptGetPropsSpy = jest.spyOn(scriptProps, 'getProperties');
      const scriptGetPropSpy = jest.spyOn(scriptProps, 'getProperty');

      try {
        const summary = AddOn.autoSyncWeeklyTrigger();
        expect(summary.newlyEnriched).toBe(5);
        expect(summary.alreadyEnriched).toBe(5);

        expect(calGetSpy).toHaveBeenCalledTimes(0);
        expect(userGetPropsSpy).toHaveBeenCalledTimes(1);
        expect(scriptGetPropsSpy).toHaveBeenCalledTimes(1);
        expect(scriptGetPropSpy).toHaveBeenCalledTimes(0);

        const nonSnapshotUserPropReads = userGetPropSpy.mock.calls
          .map((c) => String(c[0]))
          .filter(
            (key) =>
              !key.startsWith('autogifter_snap_') &&
              key !== 'autogifter_snapshot_index' &&
              key !== 'AUTOGIFTER_HEALTH_LOGS' &&
              key !== 'AUTOGIFTER_SYNC_LEASE'
          );
        expect(nonSnapshotUserPropReads).toEqual([]);
      } finally {
        calGetSpy.mockRestore();
        userGetPropsSpy.mockRestore();
        userGetPropSpy.mockRestore();
        scriptGetPropsSpy.mockRestore();
        scriptGetPropSpy.mockRestore();
      }
    });

    it('onCalendarHomepage performs at most 1 UserProperties and 1 ScriptProperties bulk read with 0 getProperty RPCs', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const scriptProps = MockPropertiesService.getScriptProperties();
      userProps.setProperty('autogifter_sync_window_days', '90');
      userProps.setProperty('autogifter_reminders', '[14,3]');
      userProps.setProperty('autogifter_weekly_auto_sync', 'true');
      userProps.setProperty('autogifter_auto_enrich_on_sync', 'true');
      AddOn.ignoreEvent('evt_ignored_home', 'Team Standup');
      Observability.recordGiftHistory({
        eventId: 'evt_sent_home',
        calendarId: 'primary',
        recipientName: 'Maya',
        celebrationType: 'birthday',
        eventDate: '2026-12-31',
        giftName: 'Rose Bouquet',
        brand: 'FloristOne',
      });

      const userGetPropsSpy = jest.spyOn(userProps, 'getProperties');
      const userGetPropSpy = jest.spyOn(userProps, 'getProperty');
      const scriptGetPropsSpy = jest.spyOn(scriptProps, 'getProperties');
      const scriptGetPropSpy = jest.spyOn(scriptProps, 'getProperty');

      try {
        const card = AddOn.onCalendarHomepage({});
        expect(card.type).toBe('Card');

        // 1 bulk UserProperties read + 1 bulk ScriptProperties read, 0 single-key getProperty calls
        expect(userGetPropsSpy).toHaveBeenCalledTimes(1);
        expect(userGetPropSpy).toHaveBeenCalledTimes(0);
        expect(scriptGetPropsSpy).toHaveBeenCalledTimes(1);
        expect(scriptGetPropSpy).toHaveBeenCalledTimes(0);

        // Rendered card reflects all persisted settings accurately
        const windowWidget = card.sections[0].widgets.find(
          (w: any) => w.fieldName === 'syncWindowDays'
        );
        expect(windowWidget.items.find((it: any) => it.selected).value).toBe('90');

        const settingsSection = card.sections.find(
          (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
        );
        const remindersInput = settingsSection.widgets.find(
          (w: any) => w.fieldName === 'reminders'
        );
        expect(
          remindersInput.items.filter((it: any) => it.selected).map((it: any) => it.value)
        ).toEqual(['14', '3']);
        const weeklyInput = settingsSection.widgets.find(
          (w: any) => w.fieldName === 'weeklyAutoSync'
        );
        expect(weeklyInput.items[0].selected).toBe(true);
      } finally {
        userGetPropsSpy.mockRestore();
        userGetPropSpy.mockRestore();
        scriptGetPropsSpy.mockRestore();
        scriptGetPropSpy.mockRestore();
      }
    });
  });

  describe('Add-on Card Accessibility: Labels, Section Headers, and Text Wrapping', () => {
    it('qualifies digital gift card tier buttons and More Gifts $25 fallback button with partner names', () => {
      expect(AddOn.formatGiftCardButtonLabel({ name: 'Giftcards.com eGift' }, 15)).toBe(
        'Send $15 Giftcards.com eGift'
      );
      expect(AddOn.formatGiftCardButtonLabel({ name: 'Amazon eGift Card' }, 25)).toBe(
        'Send $25 Amazon eGift Card'
      );
      expect(AddOn.formatGiftCardButtonLabel({ name: '' }, 50)).toBe('Send $50 Gift Card');
      expect(AddOn.formatGiftCardButtonLabel(null, 100)).toBe('Send $100 Gift Card');

      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      try {
        const card = AddOn.buildCelebrationCard(
          { id: 'evt_a11y_gc', summary: "Sarah's Birthday 🎂" },
          { recipientName: 'Sarah', celebrationType: 'birthday', occasionCategory: 'birthday' },
          AutoGifterCore,
          'primary',
          'evt_a11y_gc',
          'en-US'
        );

        const gcSection = card.sections.find(
          (s: any) => s.header && s.header.includes('Digital Gift Cards')
        );
        expect(gcSection).toBeDefined();
        const gcBtnSets = gcSection.widgets.filter((w: any) => w.type === 'ButtonSet');
        expect(gcBtnSets.length).toBeGreaterThanOrEqual(2);

        const allTierLabels = gcBtnSets.flatMap((bs: any) =>
          bs.buttons.map((b: any) => String(b.text || ''))
        );
        expect(gcBtnSets[0].buttons.map((b: any) => b.text)).toEqual([
          'Send $15 Giftcards.com',
          'Send $25 Giftcards.com',
          'Send $50 Giftcards.com',
          'Send $100 Giftcards.com',
        ]);
        expect(gcBtnSets[1].buttons.map((b: any) => b.text)).toEqual([
          'Send $15 Amazon',
          'Send $25 Amazon',
          'Send $50 Amazon',
          'Send $100 Amazon',
        ]);
        // All tier button labels across partners must be unique
        expect(new Set(allTierLabels).size).toBe(allTierLabels.length);

        const moreSection = card.sections.find(
          (s: any) => s.header && s.header.includes('More Gifts')
        );
        expect(moreSection).toBeDefined();
        const moreBtnSet = moreSection.widgets.find((w: any) => w.type === 'ButtonSet');
        const fallbackBtn = moreBtnSet.buttons.find((b: any) =>
          String(b.text || '').includes('Send $25 Giftcards.com')
        );
        expect(fallbackBtn).toBeDefined();
        expect(fallbackBtn.text).toBe('🎁 Send $25 Giftcards.com');
        expect(fallbackBtn.text).not.toBe('🎁 Digital Gift Cards');
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });

    it('sets descriptive headers on all fallback sections and uses specific primary text and retry label in buildEmptyCard', () => {
      // 1. buildEmptyCard
      const emptyCard = AddOn.buildEmptyCard('Temporary calendar error.', {
        calendarId: 'primary',
        eventId: 'evt_a11y_empty',
      });
      expect(emptyCard.sections[0].header).toBe('Event Status');
      expect(emptyCard.sections[0].widgets[0].text).toBe('Temporary calendar error.');
      expect(emptyCard.sections[0].widgets[0].text).not.toBe('Notice');
      expect(emptyCard.sections[0].widgets[0].wrapText).toBe(true);
      const emptyBtnSet = emptyCard.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
      expect(emptyBtnSet.buttons[0].text).toBe('🔄 Retry loading event');

      // 2. buildNonCelebrationCard (normal and dismissed)
      const nonCelebCard = AddOn.buildNonCelebrationCard(
        { id: 'evt_standup', summary: 'Daily Standup' },
        'primary',
        'evt_standup',
        AutoGifterCore
      );
      expect(nonCelebCard.sections[0].header).toBe('Event Details');

      const dismissedCard = AddOn.buildNonCelebrationCard(
        { id: 'evt_dismissed', summary: 'Quarterly Sync' },
        { dismissed: true, calendarId: 'primary', eventId: 'evt_dismissed', core: AutoGifterCore }
      );
      expect(dismissedCard.sections[0].header).toBe('Event Details');

      // 3. onCalendarHomepage catch fallback
      const origNewCardBuilder = (global as any).CardService.newCardBuilder;
      let builderCalls = 0;
      (global as any).CardService.newCardBuilder = () => {
        builderCalls += 1;
        if (builderCalls === 1) {
          throw new Error('Synthetic homepage render failure');
        }
        return origNewCardBuilder();
      };
      try {
        const fallbackCard = AddOn.onCalendarHomepage({});
        expect(fallbackCard.type).toBe('Card');
        expect(fallbackCard.sections[0].header).toBe('Calendar Assistant Unavailable');
        expect(fallbackCard.sections[0].widgets[0].wrapText).toBe(true);
      } finally {
        (global as any).CardService.newCardBuilder = origNewCardBuilder;
      }
    });

    it('defaults MockDecoratedText.wrapText to false and enables wrapText on Automatic Background Sync in onSyncAllCelebrations', () => {
      // Verify mock matches real CardService default (wrapText === false unless explicitly enabled)
      const defaultDecorated = (global as any).CardService.newDecoratedText()
        .setText('Sample')
        .build();
      expect(defaultDecorated.wrapText).toBe(false);

      // Off-state Automatic Background Sync has a 107-character bottomLabel and must wrap
      const syncResOff = AddOn.onSyncAllCelebrations({});
      const syncCardOff = syncResOff.navigation.pushCard || syncResOff.navigation.updateCard;
      const syncWidgetOff = syncCardOff.sections[0].widgets.find(
        (w: any) => w.type === 'DecoratedText' && w.topLabel === 'Automatic Background Sync'
      );
      expect(syncWidgetOff).toBeDefined();
      expect(syncWidgetOff.wrapText).toBe(true);
      expect(syncWidgetOff.bottomLabel.length).toBeGreaterThan(80);

      // Active-state Automatic Background Sync must also wrap
      AddOn.saveWeeklyAutoSyncEnabled(true);
      const syncResOn = AddOn.onSyncAllCelebrations({});
      const syncCardOn = syncResOn.navigation.pushCard || syncResOn.navigation.updateCard;
      const syncWidgetOn = syncCardOn.sections[0].widgets.find(
        (w: any) => w.type === 'DecoratedText' && w.topLabel === 'Automatic Background Sync'
      );
      expect(syncWidgetOn).toBeDefined();
      expect(syncWidgetOn.wrapText).toBe(true);
    });
  });

  // =========================================================================
  // Shared Predicate Delegation & Card Action Validation Helpers
  // =========================================================================
  describe('Shared Predicate Delegation & Card Action Validation Helpers', () => {
    it('returns exact validation error notifications for missing eventId, missing event, and missing AutoGifterCore across both action callbacks', () => {
      const callbacks = [
        { name: 'onEnrichCalendarEvent', fn: AddOn.onEnrichCalendarEvent },
        { name: 'onCreateEditableReminderCopy', fn: AddOn.onCreateEditableReminderCopy },
      ];

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_validation_target',
        summary: "Jordan's Birthday",
        start: { date: '2026-11-10' },
        end: { date: '2026-11-11' },
      });

      for (const cb of callbacks) {
        const noEventResp = cb.fn({ parameters: { calendarId: 'primary' } });
        expect(noEventResp.notification.text).toBe('No event selected.');

        const notFoundResp = cb.fn({
          parameters: { calendarId: 'primary', eventId: 'evt_does_not_exist' },
        });
        expect(notFoundResp.notification.text).toBe('Event not found.');

        const prevCore = (global as any).AutoGifterCore;
        (global as any).AutoGifterCore = null;
        try {
          const noCoreResp = cb.fn({
            parameters: { calendarId: 'primary', eventId: 'evt_validation_target' },
          });
          expect(noCoreResp.notification.text).toBe('Core Engine not available.');
        } finally {
          (global as any).AutoGifterCore = prevCore;
        }
      }
    });

    it('preserves recipientName fallback difference between onEnrichCalendarEvent ("Friend") and onCreateEditableReminderCopy (event.summary || "Friend")', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_enrich_fallback',
        summary: 'Annual Gala Dinner',
        description: '',
        start: { date: '2026-11-15' },
        end: { date: '2026-11-16' },
      });

      MockCalendarAdvancedService.addCalendar({
        id: 'ro_birthdays@group.v.calendar.google.com',
        summary: 'Read-Only Celebrations',
        accessRole: 'reader',
      });
      MockCalendarAdvancedService.addEvent('ro_birthdays@group.v.calendar.google.com', {
        id: 'evt_copy_fallback',
        summary: 'Annual Gala Dinner',
        description: '',
        start: { date: '2026-11-15' },
        end: { date: '2026-11-16' },
      });

      const classifySpy = jest.spyOn(AutoGifterCore, 'classifyEvent').mockReturnValue({
        isCelebration: true,
        recipientName: '',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
      });

      try {
        const enrichResp = AddOn.onEnrichCalendarEvent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_enrich_fallback',
          },
        });
        expect(enrichResp.notification.text).toContain("to Friend's event!");

        const copyResp = AddOn.onCreateEditableReminderCopy({
          parameters: {
            calendarId: 'ro_birthdays@group.v.calendar.google.com',
            eventId: 'evt_copy_fallback',
          },
        });
        expect(copyResp.notification.text).toContain(
          'Created editable reminder copy for Annual Gala Dinner on your primary calendar!'
        );
      } finally {
        classifySpy.mockRestore();
      }
    });

    it('delegates isAlreadyEnriched, isCalendarReadOnly, and remindersAlreadyMatch directly to BatchSyncHelper', () => {
      const enrichedSpy = jest.spyOn(BatchSyncHelper, 'isDescriptionEnriched');
      const readOnlySpy = jest.spyOn(BatchSyncHelper, 'isReadOnlyCalendar');
      const remindersSpy = jest.spyOn(BatchSyncHelper, 'remindersAlreadyMatch');

      MockPropertiesService.getUserProperties().setProperty('autogifter_reminders', '[7,3]');

      const sampleEvent = {
        id: 'evt_delegate_rem',
        summary: "Taylor's Birthday",
        start: { date: '2026-12-01' },
        end: { date: '2026-12-02' },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 9420 },
            { method: 'popup', minutes: 3660 },
          ],
        },
      };

      try {
        expect(AddOn.isAlreadyEnriched('plain notes')).toBe(false);
        expect(enrichedSpy).toHaveBeenCalledWith('plain notes');

        expect(AddOn.isCalendarReadOnly({ id: 'primary', accessRole: 'owner' }, 'primary')).toBe(
          false
        );
        expect(readOnlySpy).toHaveBeenCalledWith({ id: 'primary', accessRole: 'owner' }, 'primary');

        const matched = AddOn.remindersAlreadyMatch(sampleEvent);
        expect(matched).toBe(true);
        expect(remindersSpy).toHaveBeenCalledTimes(1);
        expect(remindersSpy.mock.calls[0][0]).toBe(sampleEvent);
        expect(remindersSpy.mock.calls[0][1]).toEqual([7, 3]);
        expect(typeof remindersSpy.mock.calls[0][2]).toBe('function');
        expect(remindersSpy.mock.calls[0][3]).toEqual({
          remindersMuted: false,
          reminderChannel: 'popup',
        });
      } finally {
        enrichedSpy.mockRestore();
        readOnlySpy.mockRestore();
        remindersSpy.mockRestore();
      }
    });
  });

  describe('Recipient Profile Persistence & Read-Only Hydration (PropertiesService.getUserProperties)', () => {
    it('keeps onCalendarEventOpen strictly read-only while hydrating saved tone, relationship, and Gift Notes', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const setPropertySpy = jest.spyOn(userProps, 'setProperty');
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');

      // Seed saved profile via saveGasRecipientProfile
      AddOn.saveGasRecipientProfile('Sarah Chen', {
        tone: 'fun',
        relationship: 'family',
        notes: 'Loves oat lattes and yellow lilies.',
      });
      setPropertySpy.mockClear();

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_profile_open',
        summary: "Sarah Chen's Birthday 🎂",
        description: '',
        start: { date: '2026-10-18' },
        end: { date: '2026-10-19' },
      });

      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_profile_open' },
      });

      // Strictly read-only on event open: zero writes to UserProperties or Calendar
      expect(setPropertySpy).not.toHaveBeenCalled();
      expect(patchSpy).not.toHaveBeenCalled();

      const greetingSection = card.sections[1];
      const toneWidget = greetingSection.widgets.find((w: any) => w.fieldName === 'greetingTone');
      const relWidget = greetingSection.widgets.find(
        (w: any) => w.fieldName === 'recipientRelationship'
      );
      const notesWidget = greetingSection.widgets.find((w: any) => w.fieldName === 'giftNotes');

      expect(toneWidget.items.find((i: any) => i.value === 'fun').selected).toBe(true);
      expect(relWidget.items.find((i: any) => i.value === 'family').selected).toBe(true);
      expect(notesWidget.value).toBe('Loves oat lattes and yellow lilies.');

      setPropertySpy.mockRestore();
      patchSpy.mockRestore();
    });

    it('persists updates via onSelectRelationship, onSelectGreetingTone, and onSaveRecipientProfile and enforces the <9KB byte cap', () => {
      // Save via onSaveRecipientProfile
      const resp = AddOn.onSaveRecipientProfile({
        parameters: {
          recipientName: 'David Kim',
          celebrationType: 'birthday',
          calendarId: 'primary',
          eventId: 'evt_david_1',
        },
        commonEventObject: {
          formInputs: {
            greetingTone: { stringInputs: { value: ['formal'] } },
            recipientRelationship: { stringInputs: { value: ['colleague'] } },
            giftNotes: { stringInputs: { value: ['Enjoys pour-over coffee'] } },
          },
        },
      });
      expect(resp.notification.text).toContain('Saved gift notes');

      const saved = AddOn.getGasRecipientProfile('  DAVID KIM  ');
      expect(saved).toMatchObject({
        tone: 'formal',
        relationship: 'colleague',
        notes: 'Enjoys pour-over coffee',
      });

      // Update relationship via onSelectRelationship
      AddOn.onSelectRelationship({
        parameters: {
          recipientName: 'David Kim',
          celebrationType: 'birthday',
          currentTone: 'formal',
        },
        commonEventObject: {
          formInputs: {
            recipientRelationship: { stringInputs: { value: ['client'] } },
          },
        },
      });
      expect(AddOn.getGasRecipientProfile('David Kim').relationship).toBe('client');

      // Enforce 300-char note cap and <9KB property size bound by inserting many profiles
      for (let i = 0; i < 40; i++) {
        AddOn.saveGasRecipientProfile(`Recipient Person ${i}`, {
          tone: 'warm',
          relationship: 'friend',
          notes: `Note ${i} ` + 'x'.repeat(280),
        });
      }
      const rawStored = MockPropertiesService.getUserProperties().getProperty(
        AddOn.RECIPIENT_PROFILES_PROP_KEY
      );
      expect(rawStored).toBeTruthy();
      expect(Buffer.byteLength(rawStored as string, 'utf8')).toBeLessThanOrEqual(
        AddOn.MAX_GAS_RECIPIENT_PROFILES_BYTES
      );
      expect(Buffer.byteLength(rawStored as string, 'utf8')).toBeLessThan(9000);
    });
  });

  describe('Homepage Quick Add Celebration Form & onQuickAddCelebration', () => {
    it('renders Quick Add Celebration section with form inputs, Add button, and Google Contacts sync help link on onCalendarHomepage', () => {
      const card = AddOn.onCalendarHomepage({});
      const quickSection = card.sections.find((s: any) => s.header === 'Quick Add Celebration');
      expect(quickSection).toBeDefined();

      const textInput = quickSection.widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'quickAddName'
      );
      expect(textInput).toBeDefined();

      const selectionFields = quickSection.widgets
        .filter((w: any) => w.type === 'SelectionInput')
        .map((w: any) => w.fieldName);
      expect(selectionFields).toEqual([
        'quickAddOccasion',
        'quickAddMonth',
        'quickAddDay',
        'quickAddRepeatYearly',
      ]);

      const buttons = quickSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons || []);
      const addBtn = buttons.find(
        (b: any) => b.onClickAction && b.onClickAction.functionName === 'onQuickAddCelebration'
      );
      expect(addBtn).toBeDefined();
      expect(addBtn.style).toBe('FILLED');

      const helpBtn = buttons.find(
        (b: any) =>
          b.openLink &&
          String(b.openLink.url).includes('https://support.google.com/calendar/answer/13748346')
      );
      expect(helpBtn).toBeDefined();
      expect(helpBtn.style).toBe('OUTLINED');

      const yearInput = quickSection.widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'quickAddYear'
      );
      expect(yearInput).toBeDefined();
    });

    it('supports optional originYear in buildQuickAddEventResource and onQuickAddCelebration with Born/Since notes and validation', () => {
      const bdayBuilt = AddOn.buildQuickAddEventResource(
        {
          recipientName: 'Sarah Chen',
          occasion: 'birthday',
          month: '5',
          day: '14',
          originYear: '1990',
          repeatYearly: true,
        },
        AutoGifterCore,
        [7, 3],
        { reminders: [7, 3], remindersMuted: false, alertHour: 11, reminderChannel: 'popup' },
        '2026097209',
        new Date(2026, 0, 10)
      );
      expect(bdayBuilt.ok).toBe(true);
      expect(bdayBuilt.resource.summary).toBe("Sarah Chen's Birthday 🎂");
      expect(bdayBuilt.resource.summary).not.toContain('1990');
      const desc = String(bdayBuilt.resource.description || '');
      expect(desc.indexOf('Born: 1990')).toBeGreaterThanOrEqual(0);
      expect(desc.indexOf('Born: 1990')).toBeLessThan(desc.indexOf('<!-- autogifter:start -->'));
      expect(desc).toContain('36th Birthday');

      const annivBuilt = AddOn.buildQuickAddEventResource(
        {
          recipientName: 'Alex & Sam',
          occasion: 'anniversary',
          month: '8',
          day: '22',
          originYear: '2020',
          repeatYearly: true,
        },
        AutoGifterCore,
        [7, 3],
        { reminders: [7, 3], remindersMuted: false, alertHour: 11, reminderChannel: 'popup' },
        '2026097209',
        new Date(2026, 0, 10)
      );
      expect(annivBuilt.ok).toBe(true);
      expect(String(annivBuilt.resource.description || '')).toContain('Since: 2020');
      expect(String(annivBuilt.resource.description || '')).toContain('6th Anniversary');

      // Feb 29 with birth year remains valid across non-leap reference years
      const leapBuilt = AddOn.buildQuickAddEventResource(
        {
          recipientName: 'Leap Friend',
          occasion: 'birthday',
          month: '2',
          day: '29',
          originYear: '1996',
          repeatYearly: true,
        },
        AutoGifterCore,
        [7, 3],
        { reminders: [7, 3], remindersMuted: false, alertHour: 11, reminderChannel: 'popup' },
        '2026097209',
        new Date(2026, 0, 10)
      );
      expect(leapBuilt.ok).toBe(true);
      expect(leapBuilt.resource.start).toEqual({ date: '2028-02-29' });
      expect(String(leapBuilt.resource.description || '')).toContain('Born: 1996');
      expect(String(leapBuilt.resource.description || '')).toContain('32nd Birthday');

      const insertSpy = jest.spyOn((global as any).Calendar.Events, 'insert');
      try {
        const badYearRes = AddOn.onQuickAddCelebration({
          formInputs: {
            quickAddName: ['Sarah Chen'],
            quickAddOccasion: ['birthday'],
            quickAddMonth: ['5'],
            quickAddDay: ['14'],
            quickAddYear: ['1850'],
            quickAddRepeatYearly: ['true'],
          },
        });
        expect(badYearRes.notification.text).toContain('1900');
        expect(insertSpy).not.toHaveBeenCalled();

        const validYearRes = AddOn.onQuickAddCelebration({
          formInputs: {
            quickAddName: ['Sarah Chen'],
            quickAddOccasion: ['birthday'],
            quickAddMonth: ['5'],
            quickAddDay: ['14'],
            quickAddYear: ['1990'],
            quickAddRepeatYearly: ['true'],
          },
        });
        expect(insertSpy).toHaveBeenCalledTimes(1);
        expect(String((insertSpy.mock.calls[0][0] as any).description || '')).toContain(
          'Born: 1990'
        );
        expect(validYearRes.notification.text).toContain('Added "Sarah Chen\'s Birthday 🎂"');
      } finally {
        insertSpy.mockRestore();
      }
    });

    it('validates dates including February 29 and builds recurring Calendar API v3 event resources', () => {
      expect(AddOn.validateQuickAddDate(2, 29)).toEqual({ ok: true, month: 2, day: 29 });
      expect(AddOn.validateQuickAddDate(2, 30).ok).toBe(false);
      expect(AddOn.validateQuickAddDate(4, 31).ok).toBe(false);

      const built = AddOn.buildQuickAddEventResource(
        {
          recipientName: 'Sarah Chen',
          occasion: 'birthday',
          month: '2',
          day: '29',
          repeatYearly: true,
        },
        AutoGifterCore,
        [7, 3],
        { reminders: [7, 3], remindersMuted: false, alertHour: 11, reminderChannel: 'popup' },
        '2026097209',
        new Date(2026, 11, 30)
      );

      expect(built.ok).toBe(true);
      expect(built.resource.summary).toBe("Sarah Chen's Birthday 🎂");
      expect(built.resource.start).toEqual({ date: '2028-02-29' });
      expect(built.resource.end).toEqual({ date: '2028-03-01' });
      expect(built.resource.recurrence).toEqual(['RRULE:FREQ=YEARLY']);
      expect(built.resource.reminders.useDefault).toBe(false);
    });

    it('inserts a recurring celebration into primary calendar on onQuickAddCelebration and rejects invalid inputs', () => {
      const insertSpy = jest.spyOn((global as any).Calendar.Events, 'insert');

      try {
        // Missing name rejected without calling Calendar.Events.insert
        const emptyRes = AddOn.onQuickAddCelebration({
          formInputs: {
            quickAddName: ['   '],
            quickAddOccasion: ['birthday'],
            quickAddMonth: ['5'],
            quickAddDay: ['14'],
            quickAddRepeatYearly: ['true'],
          },
        });
        expect(emptyRes.notification.text).toContain('recipient name');
        expect(insertSpy).not.toHaveBeenCalled();

        // Invalid date (Feb 30) rejected
        const badDateRes = AddOn.onQuickAddCelebration({
          formInputs: {
            quickAddName: ['Sarah Chen'],
            quickAddOccasion: ['birthday'],
            quickAddMonth: ['2'],
            quickAddDay: ['30'],
            quickAddRepeatYearly: ['true'],
          },
        });
        expect(badDateRes.notification.text).toContain('29 days');
        expect(insertSpy).not.toHaveBeenCalled();

        // Valid submission inserts into primary calendar and refreshes homepage card
        const okRes = AddOn.onQuickAddCelebration({
          formInputs: {
            quickAddName: ['Sarah Chen'],
            quickAddOccasion: ['anniversary'],
            quickAddMonth: ['5'],
            quickAddDay: ['14'],
            quickAddRepeatYearly: ['true'],
          },
        });
        expect(insertSpy).toHaveBeenCalledTimes(1);
        expect(insertSpy.mock.calls[0][1]).toBe('primary');
        const insertedEvent = insertSpy.mock.calls[0][0] as Record<string, unknown>;
        expect(insertedEvent.summary).toBe("Sarah Chen's Anniversary 💐");
        expect(insertedEvent.recurrence).toEqual(['RRULE:FREQ=YEARLY']);
        expect(okRes.notification.text).toContain('Added "Sarah Chen\'s Anniversary 💐"');
        expect(okRes.navigation).toBeDefined();
      } finally {
        insertSpy.mockRestore();
      }
    });

    it('uses local wall-clock date in America/Los_Angeles at 2026-06-15T03:00:00Z for Quick Add dropdowns and event creation', () => {
      const insertSpy = jest.spyOn((global as any).Calendar.Events, 'insert');
      const calGetSpy = jest
        .spyOn((global as any).Calendar.CalendarList, 'get')
        .mockReturnValue({ id: 'primary', timeZone: 'America/Los_Angeles', accessRole: 'owner' });

      if ((global as any).ReminderHelper && (global as any).ReminderHelper.resetCache) {
        (global as any).ReminderHelper.resetCache();
      }

      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-06-15T03:00:00.000Z'));

      try {
        // 2026-06-15T03:00:00Z is 2026-06-14 20:00 in America/Los_Angeles
        const quickSection = AddOn.createQuickAddCelebrationSection();
        const monthWidget = quickSection.widgets.find((w: any) => w.fieldName === 'quickAddMonth');
        const dayWidget = quickSection.widgets.find((w: any) => w.fieldName === 'quickAddDay');
        expect(monthWidget.items.find((it: any) => it.selected).value).toBe('6');
        expect(dayWidget.items.find((it: any) => it.selected).value).toBe('14');

        // Default referenceDate in buildQuickAddEventResource also uses local wall-clock date
        const defaultRefBuilt = AddOn.buildQuickAddEventResource(
          {
            recipientName: 'Jordan',
            occasion: 'birthday',
            month: '6',
            day: '14',
            repeatYearly: true,
          },
          AutoGifterCore,
          [7],
          null,
          '2026097209'
        );
        expect(defaultRefBuilt.ok).toBe(true);
        expect(defaultRefBuilt.resource.start).toEqual({ date: '2026-06-14' });

        // onQuickAddCelebration for June 14 schedules 2026-06-14 instead of 2027-06-14
        const res = AddOn.onQuickAddCelebration({
          formInputs: {
            quickAddName: ['Jordan'],
            quickAddOccasion: ['birthday'],
            quickAddMonth: ['6'],
            quickAddDay: ['14'],
            quickAddRepeatYearly: ['true'],
          },
        });
        expect(insertSpy).toHaveBeenCalledTimes(1);
        const insertedEvent = insertSpy.mock.calls[0][0] as { start: { date: string } };
        expect(insertedEvent.start).toEqual({ date: '2026-06-14' });
        expect(res.notification.text).toContain('2026-06-14');
      } finally {
        jest.useRealTimers();
        calGetSpy.mockRestore();
        insertSpy.mockRestore();
        if ((global as any).ReminderHelper && (global as any).ReminderHelper.resetCache) {
          (global as any).ReminderHelper.resetCache();
        }
      }
    });

    it('onQuickAddCelebration wraps authorization fallback card in ActionResponse with Quick Add Celebration context and throws AuthorizationException when consent URL exists', () => {
      const insertSpy = jest
        .spyOn((global as any).Calendar.Events, 'insert')
        .mockImplementation(() => {
          throw new Error('Authorization is required to perform that action.');
        });
      const formEvent = {
        formInputs: {
          quickAddName: ['Jordan'],
          quickAddOccasion: ['birthday'],
          quickAddMonth: ['6'],
          quickAddDay: ['14'],
          quickAddRepeatYearly: ['true'],
        },
      };

      try {
        // Fallback path when no authorization URL is available -> ActionResponse with updateCard
        MockScriptApp.setAuthorizationUrl('');
        const fallbackRes = AddOn.onQuickAddCelebration(formEvent);
        expect(fallbackRes.type).toBe('ActionResponse');
        expect(fallbackRes.navigation).toBeDefined();
        expect(fallbackRes.navigation.updateCard.type).toBe('Card');
        expect(fallbackRes.navigation.updateCard.header.subtitle).toBe('Authorization Required');
        const serialized = JSON.stringify(fallbackRes.navigation.updateCard);
        expect(serialized).toContain('Quick Add Celebration');
        expect(serialized).not.toContain('[object Object]');

        // OAuth consent path when authorization URL is available -> throws AuthorizationException
        MockScriptApp.setAuthorizationUrl(
          'https://accounts.google.com/o/oauth2/auth?client=quickadd'
        );
        expect(() => AddOn.onQuickAddCelebration(formEvent)).toThrow(MockAuthorizationException);
      } finally {
        insertSpy.mockRestore();
      }
    });
  });

  describe('Add-on Handler Regression Fixes (Homepage Undo, Locale/Reminders, Neutral Attribution, Local Year)', () => {
    it('onManualMarkSent from generic button stores calendarId, omits fabricated FloristOne labels, and saves brand only when explicitly provided', () => {
      const secondaryCalId = 'family@group.calendar.google.com';
      MockCalendarAdvancedService.addCalendar({
        id: secondaryCalId,
        summary: 'Family',
        accessRole: 'owner',
        timeZone: 'America/Los_Angeles',
      });
      MockCalendarAdvancedService.addEvent(secondaryCalId, {
        id: 'evt_neutral_1',
        summary: "Elena's Birthday 🎂",
        description: '',
        start: { date: '2026-09-10' },
        end: { date: '2026-09-11' },
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10080 }] },
      });

      const pendingCard = AddOn.buildCelebrationCard(
        {
          id: 'evt_neutral_1',
          summary: "Elena's Birthday 🎂",
          description: '',
          start: { date: '2026-09-10' },
        },
        { recipientName: 'Elena', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        secondaryCalId,
        'evt_neutral_1',
        'en-US'
      );

      const markBtn = pendingCard.sections[0].widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons)
        .find((b: any) => b.onClickAction && b.onClickAction.functionName === 'onManualMarkSent');

      expect(markBtn).toBeDefined();
      expect(markBtn.onClickAction.parameters.giftName).toBeUndefined();
      expect(markBtn.onClickAction.parameters.brand).toBeUndefined();

      AddOn.onManualMarkSent({ parameters: markBtn.onClickAction.parameters });

      const history = Observability.getGiftHistory();
      expect(history).toHaveLength(1);
      expect(history[0].calendarId).toBe(secondaryCalId);
      expect(history[0].giftName).toBe('Gift sent');
      expect(history[0].brand).toBeUndefined();

      // Explicit brand is preserved when passed in params.brand
      AddOn.onManualMarkSent({
        parameters: {
          calendarId: secondaryCalId,
          eventId: 'evt_explicit_brand_1',
          recipientName: 'Liam',
          celebrationType: 'birthday',
          eventDate: '2026-10-05',
          brand: 'Amazon',
        },
      });
      const updatedHistory = Observability.getGiftHistory();
      const explicitEntry = updatedHistory.find((h: any) => h.eventId === 'evt_explicit_brand_1');
      expect(explicitEntry).toBeDefined();
      expect(explicitEntry.brand).toBe('Amazon');
      expect(explicitEntry.calendarId).toBe(secondaryCalId);
    });

    it('onUndoMarkSent with source="homepage" restores reminders on stored secondary calendar and refreshes Homepage card even when event is missing', () => {
      const secondaryCalId = 'family@group.calendar.google.com';
      MockCalendarAdvancedService.addCalendar({
        id: secondaryCalId,
        summary: 'Family',
        accessRole: 'owner',
        timeZone: 'America/Los_Angeles',
      });
      MockCalendarAdvancedService.addEvent(secondaryCalId, {
        id: 'evt_home_undo_1',
        summary: "Maya's Birthday 🎂",
        description: '',
        start: { date: '2026-11-12' },
        end: { date: '2026-11-13' },
        reminders: { useDefault: false, overrides: [] },
      });

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');

      try {
        // Persist history via onManualMarkSent so calendarId is stored
        AddOn.onManualMarkSent({
          parameters: {
            calendarId: secondaryCalId,
            eventId: 'evt_home_undo_1',
            recipientName: 'Maya',
            celebrationType: 'birthday',
            eventDate: '2026-11-12',
          },
        });
        patchSpy.mockClear();

        // Homepage renders Undo Sent button with stored secondary calendarId and source: 'homepage'
        const homeCard = AddOn.onCalendarHomepage({});
        const sentSection = homeCard.sections.find(
          (s: any) => s.header && s.header.includes('Sent Gifts')
        );
        expect(sentSection).toBeDefined();
        const undoBtn = sentSection.widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((bs: any) => bs.buttons)
          .find((b: any) => b.onClickAction && b.onClickAction.functionName === 'onUndoMarkSent');
        expect(undoBtn.text).toBe('Undo Sent for Maya');
        expect(undoBtn.onClickAction.parameters.calendarId).toBe(secondaryCalId);
        expect(undoBtn.onClickAction.parameters.source).toBe('homepage');

        // Undo from Homepage with existing secondary calendar event
        const undoResp = AddOn.onUndoMarkSent({ parameters: undoBtn.onClickAction.parameters });
        expect(Observability.getGiftHistory()).toHaveLength(0);
        expect(patchSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            reminders: expect.objectContaining({
              useDefault: false,
              overrides: expect.arrayContaining([expect.objectContaining({ method: 'popup' })]),
            }),
          }),
          secondaryCalId,
          'evt_home_undo_1'
        );
        expect(undoResp.navigation).toBeDefined();
        expect(undoResp.navigation.updateCard).toBeDefined();
        expect(undoResp.navigation.updateCard.header.subtitle).toBe('Calendar Gifting Assistant');

        // Undo from Homepage when event is missing (findCalendarEvent returns null)
        Observability.recordGiftHistory({
          eventId: 'evt_deleted_missing_1',
          calendarId: secondaryCalId,
          recipientName: 'Ghost',
          celebrationType: 'birthday',
          eventDate: '2026-11-20',
          giftName: 'Gift sent',
        });
        const missingResp = AddOn.onUndoMarkSent({
          parameters: {
            calendarId: secondaryCalId,
            eventId: 'evt_deleted_missing_1',
            recipientName: 'Ghost',
            eventDate: '2026-11-20',
            source: 'homepage',
          },
        });
        expect(Observability.getGiftHistory()).toHaveLength(0);
        expect(missingResp.navigation).toBeDefined();
        expect(missingResp.navigation.updateCard).toBeDefined();
        expect(missingResp.navigation.updateCard.header.subtitle).toBe(
          'Calendar Gifting Assistant'
        );
      } finally {
        patchSpy.mockRestore();
      }
    });

    it('qualifies Sent Gifts and Dismissed Events action button labels with item context, truncates long names, and falls back safely on empty targets', () => {
      // Seed multiple Sent Gifts: distinct recipients, a long name, and a whitespace-only name
      Observability.recordGiftHistory({
        eventId: 'evt_ctx_sent_1',
        calendarId: 'primary',
        recipientName: 'Elena',
        celebrationType: 'birthday',
        eventDate: '2026-09-10',
        giftName: 'Roses',
      });
      Observability.recordGiftHistory({
        eventId: 'evt_ctx_sent_2',
        calendarId: 'primary',
        recipientName: 'Bartholomew\tAlexander\nMontgomery-Fitzwilliam III',
        celebrationType: 'anniversary',
        eventDate: '2026-09-12',
        giftName: 'Orchid',
      });
      Observability.recordGiftHistory({
        eventId: 'evt_ctx_sent_3',
        calendarId: 'primary',
        recipientName: '   \u0007  ',
        celebrationType: 'birthday',
        eventDate: '2026-09-15',
        giftName: 'Gift card',
      });

      // Seed multiple Dismissed Events: distinct titles, a long title, and a whitespace-only title
      MockPropertiesService.getUserProperties().setProperty(
        'autogifter_ignored_events',
        JSON.stringify([
          { id: 'evt_ctx_dis_1', title: 'Quarterly Planning Review' },
          {
            id: 'evt_ctx_dis_2',
            title: 'Annual\nEngineering   All-Hands Summit & Retrospective 2026',
          },
          { id: 'evt_ctx_dis_3', title: '   \u001b  ' },
        ])
      );

      const homeCard = AddOn.onCalendarHomepage({});

      const sentSection = homeCard.sections.find(
        (s: any) => s.header && s.header.includes('Sent Gifts')
      );
      expect(sentSection).toBeDefined();
      const undoButtons = sentSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons)
        .filter((b: any) => b.onClickAction && b.onClickAction.functionName === 'onUndoMarkSent');
      expect(undoButtons).toHaveLength(3);

      const undoLabels = undoButtons.map((b: any) => b.text);
      expect(new Set(undoLabels).size).toBe(3);
      expect(undoLabels).toContain('Undo Sent for Elena');
      expect(undoLabels).toContain('Undo Sent for Friend');
      const longUndoLabel = undoLabels.find((l: string) => l.includes('Bartholomew'));
      expect(longUndoLabel).toBeDefined();
      expect(longUndoLabel.startsWith('Undo Sent for ')).toBe(true);
      expect(longUndoLabel.endsWith('…')).toBe(true);
      expect(longUndoLabel.length).toBeLessThanOrEqual('Undo Sent for '.length + 28);
      expect(longUndoLabel).not.toMatch(/[\r\n\t]/);

      const dismissedSection = homeCard.sections.find(
        (s: any) => s.header && s.header.includes('Dismissed Events')
      );
      expect(dismissedSection).toBeDefined();
      const restoreButtons = dismissedSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons)
        .filter(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onRestoreCelebration'
        );
      expect(restoreButtons).toHaveLength(3);

      const restoreLabels = restoreButtons.map((b: any) => b.text);
      expect(new Set(restoreLabels).size).toBe(3);
      expect(restoreLabels).toContain('Restore Quarterly Planning Review');
      expect(restoreLabels).toContain('Restore event');
      const longRestoreLabel = restoreLabels.find((l: string) => l.includes('Annual Engineering'));
      expect(longRestoreLabel).toBeDefined();
      expect(longRestoreLabel.startsWith('Restore ')).toBe(true);
      expect(longRestoreLabel.endsWith('…')).toBe(true);
      expect(longRestoreLabel.length).toBeLessThanOrEqual('Restore '.length + 28);
      expect(longRestoreLabel).not.toMatch(/[\r\n\t]/);

      // Dismissed event card (buildNonCelebrationCard) also uses qualified Restore label & fallbacks
      const dismissedCard = AddOn.buildNonCelebrationCard(
        { id: 'evt_ctx_card_1', summary: 'Team Offsite Lunch' },
        { dismissed: true, calendarId: 'primary', eventId: 'evt_ctx_card_1' }
      );
      const cardRestoreBtn = dismissedCard.sections
        .flatMap((s: any) => s.widgets || [])
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons)
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onRestoreCelebration'
        );
      expect(cardRestoreBtn).toBeDefined();
      expect(cardRestoreBtn.text).toBe('Restore Team Offsite Lunch');

      const whitespaceDismissedCard = AddOn.buildNonCelebrationCard(
        { id: 'evt_ctx_card_2', summary: '   \u0000  ' },
        { dismissed: true, calendarId: 'primary', eventId: 'evt_ctx_card_2' }
      );
      const fallbackCardBtn = whitespaceDismissedCard.sections
        .flatMap((s: any) => s.widgets || [])
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons)
        .find(
          (b: any) => b.onClickAction && b.onClickAction.functionName === 'onRestoreCelebration'
        );
      expect(fallbackCardBtn).toBeDefined();
      expect(fallbackCardBtn.text).toBe('Restore event');

      // Direct helper edge-case checks (null/undefined, emoji surrogate safety, custom limit)
      expect(AddOn.formatContextualActionLabel('Restore', null, 'Restore event')).toBe(
        'Restore event'
      );
      expect(AddOn.formatContextualActionLabel('Restore', undefined, 'Restore event')).toBe(
        'Restore event'
      );
      const emojiTruncated = AddOn.formatContextualActionLabel(
        'Restore',
        '1234567890🎂Extra',
        'Restore event',
        12
      );
      expect(emojiTruncated).toBe('Restore 1234567890…');
    });

    it('qualifies all five Gift Tracker action button labels with recipient context, truncation, control-char stripping, and Friend fallbacks', () => {
      MockPropertiesService.getUserProperties().setProperty(
        'AUTOGIFTER_GIFT_HISTORY',
        JSON.stringify([
          {
            eventId: 'evt_gt_ctx_1',
            calendarId: 'primary',
            recipientName: 'Elena',
            celebrationType: 'birthday',
            eventDate: '2026-09-10',
            timestamp: '2026-09-01T10:00:00.000Z',
            giftName: 'Roses',
            status: 'ordered',
            thankYouNote: 'Loved them!',
            trackingUrl: 'https://www.ups.com/track?tracknum=1Z999AA10123456784',
          },
          {
            eventId: 'evt_gt_ctx_2',
            calendarId: 'primary',
            recipientName: 'Bartholomew\tAlexander\nMontgomery-Fitzwilliam III',
            celebrationType: 'anniversary',
            eventDate: '2026-09-12',
            timestamp: '2026-09-02T10:00:00.000Z',
            giftName: 'Orchid',
            status: 'shipped',
            trackingUrl: 'https://www.fedex.com/fedextrack/?trknbr=123456789012',
          },
          {
            eventId: 'evt_gt_ctx_3',
            calendarId: 'primary',
            recipientName: '   \u0007  ',
            celebrationType: 'birthday',
            eventDate: '2026-09-15',
            timestamp: '2026-09-03T10:00:00.000Z',
            giftName: 'Gift card',
            status: 'delivered',
          },
          {
            eventId: 'evt_gt_ctx_4',
            calendarId: 'primary',
            recipientName: 'Maya',
            celebrationType: 'birthday',
            eventDate: '2026-09-18',
            timestamp: '2026-09-04T10:00:00.000Z',
            giftName: 'Tulips',
            status: 'thanked',
          },
          {
            eventId: 'evt_gt_ctx_5',
            calendarId: 'primary',
            recipientName: '',
            celebrationType: 'birthday',
            eventDate: '2026-09-20',
            timestamp: '2026-09-05T10:00:00.000Z',
            giftName: 'Lilies',
            status: 'ordered',
            trackingUrl: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223',
          },
        ])
      );

      const trackerCard = AddOn.buildGiftTrackerCard({});
      const listSection = trackerCard.sections.find((s: any) =>
        String(s.header || '').includes('Tracked Gifts (5 of 5)')
      );
      expect(listSection).toBeDefined();

      const allButtons = listSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons);

      // 1. Mark <nextStatusLabel> for <recipient>
      const statusButtons = allButtons.filter(
        (b: any) => b.onClickAction && b.onClickAction.functionName === 'onCycleGiftTrackerStatus'
      );
      expect(statusButtons).toHaveLength(5);
      const statusLabels = statusButtons.map((b: any) => b.text);
      expect(statusLabels).toContain('Mark Shipped for Elena');
      expect(statusLabels).toContain('Mark Thanked for Friend');
      expect(statusLabels).toContain('Mark Ordered for Maya');
      expect(statusLabels).toContain('Mark Shipped for Friend');
      const longStatusLabel = statusLabels.find((l: string) => l.includes('Bartholomew'));
      expect(longStatusLabel).toBeDefined();
      expect(longStatusLabel.startsWith('Mark Delivered for ')).toBe(true);
      expect(longStatusLabel.endsWith('…')).toBe(true);
      expect(longStatusLabel.length).toBeLessThanOrEqual('Mark Delivered for '.length + 28);
      expect(longStatusLabel).not.toMatch(/[\r\n\t]/);

      // 2. Send Again to <recipient>
      const sendAgainButtons = allButtons.filter(
        (b: any) => b.openLink && typeof b.text === 'string' && b.text.startsWith('Send Again to ')
      );
      expect(sendAgainButtons).toHaveLength(5);
      const sendAgainLabels = sendAgainButtons.map((b: any) => b.text);
      expect(sendAgainLabels).toContain('Send Again to Elena');
      expect(sendAgainLabels).toContain('Send Again to Maya');
      expect(sendAgainLabels.filter((l: string) => l === 'Send Again to Friend')).toHaveLength(2);
      const longSendAgainLabel = sendAgainLabels.find((l: string) => l.includes('Bartholomew'));
      expect(longSendAgainLabel).toBeDefined();
      expect(longSendAgainLabel.startsWith('Send Again to ')).toBe(true);
      expect(longSendAgainLabel.endsWith('…')).toBe(true);
      expect(longSendAgainLabel.length).toBeLessThanOrEqual('Send Again to '.length + 28);
      expect(longSendAgainLabel).not.toMatch(/[\r\n\t]/);

      // 3. Edit Note / Tracking for <recipient> & + Note / Tracking for <recipient>
      const editorButtons = allButtons.filter(
        (b: any) => b.onClickAction && b.onClickAction.functionName === 'onOpenGiftTrackerEditor'
      );
      expect(editorButtons).toHaveLength(5);
      const editorLabels = editorButtons.map((b: any) => b.text);
      expect(editorLabels).toContain('Edit Note / Tracking for Elena');
      expect(editorLabels).toContain('+ Note / Tracking for Friend');
      expect(editorLabels).toContain('+ Note / Tracking for Maya');
      expect(editorLabels).toContain('Edit Note / Tracking for Friend');
      const longEditorLabel = editorLabels.find((l: string) => l.includes('Bartholomew'));
      expect(longEditorLabel).toBeDefined();
      expect(longEditorLabel.startsWith('Edit Note / Tracking for ')).toBe(true);
      expect(longEditorLabel.endsWith('…')).toBe(true);
      expect(longEditorLabel.length).toBeLessThanOrEqual('Edit Note / Tracking for '.length + 28);
      expect(longEditorLabel).not.toMatch(/[\r\n\t]/);

      // 4. Track Order for <recipient> ↗
      const trackOrderButtons = allButtons.filter(
        (b: any) =>
          b.openLink &&
          typeof b.text === 'string' &&
          b.text.startsWith('Track Order for ') &&
          b.text.endsWith(' ↗')
      );
      expect(trackOrderButtons).toHaveLength(3);
      const trackOrderLabels = trackOrderButtons.map((b: any) => b.text);
      expect(new Set(trackOrderLabels).size).toBe(3);
      expect(trackOrderLabels).toContain('Track Order for Elena ↗');
      expect(trackOrderLabels).toContain('Track Order for Friend ↗');
      const longTrackOrderLabel = trackOrderLabels.find((l: string) => l.includes('Bartholomew'));
      expect(longTrackOrderLabel).toBeDefined();
      expect(longTrackOrderLabel.startsWith('Track Order for ')).toBe(true);
      expect(longTrackOrderLabel.endsWith('… ↗')).toBe(true);
      expect(longTrackOrderLabel.length).toBeLessThanOrEqual('Track Order for '.length + 28 + 2);
      expect(longTrackOrderLabel).not.toMatch(/[\r\n\t]/);

      // 5. Undo Sent for <recipient>
      const undoButtons = allButtons.filter(
        (b: any) => b.onClickAction && b.onClickAction.functionName === 'onUndoMarkSent'
      );
      expect(undoButtons).toHaveLength(5);
      const undoLabels = undoButtons.map((b: any) => b.text);
      expect(undoLabels).toContain('Undo Sent for Elena');
      expect(undoLabels).toContain('Undo Sent for Maya');
      expect(undoLabels.filter((l: string) => l === 'Undo Sent for Friend')).toHaveLength(2);
      const longUndoLabel = undoLabels.find((l: string) => l.includes('Bartholomew'));
      expect(longUndoLabel).toBeDefined();
      expect(longUndoLabel.startsWith('Undo Sent for ')).toBe(true);
      expect(longUndoLabel.endsWith('…')).toBe(true);
      expect(longUndoLabel.length).toBeLessThanOrEqual('Undo Sent for '.length + 28);
      expect(longUndoLabel).not.toMatch(/[\r\n\t]/);
    });

    it('onUndoEnrichCalendarEvent and onCreateEditableReminderCopy preserve en-GB locale prioritization and userReminders arg 9', () => {
      MockPropertiesService.getUserProperties().setProperty(
        'autogifter_reminders',
        JSON.stringify([14, 3])
      );

      // 1. Editable event -> onUndoEnrichCalendarEvent with en-GB
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_uk_undo_1',
        summary: "Oliver's Birthday 🎂",
        description: 'Call Oliver\n\n--- Yearly Gift & Greeting Links ---\nold link',
        start: { date: '2026-08-20' },
        end: { date: '2026-08-21' },
      });

      const undoResp = AddOn.onUndoEnrichCalendarEvent({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_uk_undo_1',
          recipientName: 'Oliver',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          userLocale: 'en-GB',
        },
        commonEventObject: { userLocale: 'en-GB' },
      });
      const undoCard = undoResp.navigation.updateCard;
      const undoHeaders = undoCard.sections.map((s: any) => s.header || '');
      expect(
        undoHeaders.some((h: string) => h.includes('FloristOne Flower Bouquets (US & Canada Only)'))
      ).toBe(true);

      // 2. Read-only event -> onCreateEditableReminderCopy with en-GB
      const readOnlyCalId = 'contacts-uk@group.v.calendar.google.com';
      MockCalendarAdvancedService.addCalendar({
        id: readOnlyCalId,
        summary: 'Birthdays',
        accessRole: 'reader',
        timeZone: 'Europe/London',
      });
      MockCalendarAdvancedService.addEvent(readOnlyCalId, {
        id: 'evt_uk_ro_1',
        summary: "Charlotte's Birthday",
        description: '',
        start: { date: '2026-08-25' },
        end: { date: '2026-08-26' },
      });

      const copyResp = AddOn.onCreateEditableReminderCopy({
        parameters: {
          calendarId: readOnlyCalId,
          eventId: 'evt_uk_ro_1',
          recipientName: 'Charlotte',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          userLocale: 'en-GB',
        },
        commonEventObject: { userLocale: 'en-GB' },
      });
      const copyCard = copyResp.navigation.updateCard;
      const copyHeaders = copyCard.sections.map((s: any) => s.header || '');
      expect(
        copyHeaders.some((h: string) => h.includes('FloristOne Flower Bouquets (US & Canada Only)'))
      ).toBe(true);
    });

    it('uses local wall-clock year fallback in onManualMarkSent and onUndoMarkSent when eventDate is empty', () => {
      const calGetSpy = jest
        .spyOn((global as any).Calendar.CalendarList, 'get')
        .mockReturnValue({ id: 'primary', timeZone: 'America/Los_Angeles', accessRole: 'owner' });

      if ((global as any).ReminderHelper && (global as any).ReminderHelper.resetCache) {
        (global as any).ReminderHelper.resetCache();
      }

      // 2027-01-01T03:00:00Z is 2026-12-31 19:00 in America/Los_Angeles (still 2026 locally)
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2027-01-01T03:00:00.000Z'));

      try {
        AddOn.onManualMarkSent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_nye_1',
            recipientName: 'Sam',
            celebrationType: 'birthday',
            eventDate: '',
          },
        });
        const history = Observability.getGiftHistory();
        expect(history).toHaveLength(1);
        expect(history[0].year).toBe(2026);

        AddOn.onUndoMarkSent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_nye_1',
            recipientName: 'Sam',
            eventDate: '',
          },
        });
        expect(Observability.getGiftHistory()).toHaveLength(0);
      } finally {
        jest.useRealTimers();
        calGetSpy.mockRestore();
        if ((global as any).ReminderHelper && (global as any).ReminderHelper.resetCache) {
          (global as any).ReminderHelper.resetCache();
        }
      }
    });

    it('persists manual Recipient Region in UserProperties and suppresses all FloristOne links and disclosures in International mode', () => {
      // Seed a celebration event
      const tomorrow = new Date(Date.now() + 86400000);
      const isoDate = tomorrow.toISOString().split('T')[0];
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_region_test_1',
        summary: "Priya's Birthday",
        description: '',
        start: { date: isoDate },
        end: { date: isoDate },
      });

      // 1. Default US celebration card shows FloristOne bouquets and Recipient Region selector
      const usCard = AddOn.onCalendarEventOpen({
        calendar: { id: 'evt_region_test_1', calendarId: 'primary' },
        commonEventObject: { userLocale: 'en-US' },
      });
      const usJson = JSON.stringify(usCard);
      expect(usJson).toContain('Recipient Region');
      expect(usJson).toContain('US & Canada');
      expect(usJson).toContain('International');
      expect(usJson).toContain('floristone.com');

      // 2. Select International via onSelectRecipientRegion -> persists GLOBAL in UserProperties
      const intlResp = AddOn.onSelectRecipientRegion({
        commonEventObject: {
          userLocale: 'en-US',
          formInputs: { recipientRegion: { stringInputs: { value: ['GLOBAL'] } } },
        },
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_region_test_1',
          recipientName: 'Priya',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          userLocale: 'en-US',
        },
      });
      expect(AddOn.getUserRecipientRegion()).toBe('GLOBAL');

      // Verify zero floristone.com URLs and zero FloristOne disclosure on celebration card
      const intlCard = intlResp.navigation.updateCard;
      const intlJson = JSON.stringify(intlCard);
      expect(intlJson.toLowerCase()).not.toContain('floristone.com');
      expect(intlJson).not.toContain('affiliate links');
      expect(intlJson).toContain('Global Digital Gifts');
      expect(intlJson).toContain('Switch to US & Canada');

      // 3. Homepage card also respects persisted GLOBAL region with zero FloristOne leaks
      const homeCard = AddOn.onCalendarHomepage({
        commonEventObject: { userLocale: 'en-US' },
      });
      const homeJson = JSON.stringify(homeCard);
      expect(homeJson.toLowerCase()).not.toContain('floristone.com');
      expect(homeJson).not.toContain('affiliate links');

      // 4. Switching back to US via onSelectRecipientRegion restores FloristOne bouquets
      const backToUsResp = AddOn.onSelectRecipientRegion({
        commonEventObject: { userLocale: 'en-US' },
        parameters: {
          recipientRegion: 'US',
          calendarId: 'primary',
          eventId: 'evt_region_test_1',
          recipientName: 'Priya',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          userLocale: 'en-US',
        },
      });
      expect(AddOn.getUserRecipientRegion()).toBe('US');
      expect(JSON.stringify(backToUsResp.navigation.updateCard)).toContain('floristone.com');
    });
  });

  // =========================================================================
  // 26. Lazy Observability Routing, Snapshot Byte Guards & Ring-Buffer Locks
  // =========================================================================
  describe('26. Lazy Observability Routing, Snapshot Byte Guards & Ring-Buffer Locks', () => {
    it('emits structured WARN/ERROR logs and persists all 7 explicit sites to AUTOGIFTER_HEALTH_LOGS when gas/AddOn.js loads before gas/Observability.js (GAS V8 alphabetical order)', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

      try {
        const gasDir = path.resolve(__dirname, '..');
        const sandbox: Record<string, any> = {
          console,
          Date,
          Math,
          JSON,
          Object,
          Array,
          String,
          Number,
          Boolean,
          RegExp,
          Error,
          TypeError,
          RangeError,
          parseInt,
          parseFloat,
          isNaN,
          isFinite,
          encodeURIComponent,
          decodeURIComponent,
          CardService: MockCardService,
          Calendar: MockCalendarAdvancedService,
          PropertiesService: MockPropertiesService,
          ScriptApp: MockScriptApp,
          LockService: MockLockService,
          Session: MockSession,
          Utilities: (global as any).Utilities,
          // Explicitly omit require/module/exports to mirror GAS V8 global evaluation
        };
        const ctx = vm.createContext(sandbox);

        // Evaluate in exact GAS V8 alphabetical order: AddOn.js BEFORE Observability.js
        const filesInAlphabeticalOrder = [
          'AddOn.js',
          'BatchSyncHelper.js',
          'CoreEngine.js',
          'Observability.js',
          'PiiRedactor.js',
          'ReminderHelper.js',
        ];
        for (const fileName of filesInAlphabeticalOrder) {
          const code = fs.readFileSync(path.join(gasDir, fileName), 'utf8');
          vm.runInContext(code, ctx, { filename: fileName });
        }

        // Seed an event for onCalendarEventOpen tests
        MockCalendarAdvancedService.addEvent('primary', {
          id: 'evt_v8_order',
          summary: "Alex's Birthday",
          description: '',
          start: { date: '2026-06-15' },
          end: { date: '2026-06-16' },
        });

        // Site 1: onCalendarEventOpen when AutoGifterCore is missing
        const savedCore = ctx.AutoGifterCore;
        ctx.AutoGifterCore = undefined;
        ctx._core = null;
        ctx.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt_v8_order' },
        });

        // Site 5: onTreatAsCelebration when AutoGifterCore is missing
        ctx.onTreatAsCelebration({
          parameters: { calendarId: 'primary', eventId: 'evt_v8_order' },
        });

        // Restore CoreEngine
        ctx.AutoGifterCore = savedCore;
        ctx._core = savedCore;

        // Site 2: onCalendarEventOpen slow card render (> 1500ms)
        let tick = 10000;
        const OrigDate = ctx.Date;
        class SteppingDate extends OrigDate {
          getTime() {
            const val = tick;
            tick += 2000;
            return val;
          }
        }
        ctx.Date = SteppingDate;
        try {
          ctx.onCalendarEventOpen({
            calendar: { calendarId: 'primary', id: 'evt_v8_order' },
          });
        } finally {
          ctx.Date = OrigDate;
        }

        // Site 3: onCalendarEventOpen catch block
        const getEvtSpy = jest
          .spyOn(MockCalendarAdvancedService.Events, 'get')
          .mockImplementationOnce(() => {
            throw new Error('Authorization is required for event open');
          });
        try {
          expect(() =>
            ctx.onCalendarEventOpen({
              calendar: { calendarId: 'primary', id: 'evt_v8_order' },
            })
          ).toThrow(MockAuthorizationException);
        } finally {
          getEvtSpy.mockRestore();
        }

        // Site 4: onCalendarHomepage catch block
        const newCardSpy = jest
          .spyOn(MockCardService, 'newCardBuilder')
          .mockImplementationOnce(() => {
            throw new Error('Simulated homepage card build crash');
          });
        try {
          ctx.onCalendarHomepage({});
        } finally {
          newCardSpy.mockRestore();
        }

        // Site 6: onTreatAsCelebration catch block
        const treatSpy = jest
          .spyOn(MockCalendarAdvancedService.Events, 'get')
          .mockImplementationOnce(() => {
            throw new Error('Authorization is required for treat');
          });
        try {
          expect(() =>
            ctx.onTreatAsCelebration({
              parameters: { calendarId: 'primary', eventId: 'evt_v8_order' },
            })
          ).toThrow(MockAuthorizationException);
        } finally {
          treatSpy.mockRestore();
        }

        // Site 7: onSyncAllCelebrations authorization error catch block
        const calEventsSpy = jest
          .spyOn(MockCalendarAdvancedService.Events, 'list')
          .mockImplementationOnce(() => {
            throw new Error('Authorization is required to perform that action');
          });
        try {
          expect(() => ctx.onSyncAllCelebrations({})).toThrow(MockAuthorizationException);
        } finally {
          calEventsSpy.mockRestore();
        }

        const healthLogs = ctx.Observability.getHealthLogs(50);
        const matchLog = (component: string, severity: string, msgSubstr: string) =>
          healthLogs.some(
            (entry: any) =>
              entry.component === component &&
              entry.severity === severity &&
              String(entry.message || '').includes(msgSubstr)
          );

        expect(matchLog('AddOn:onCalendarEventOpen', 'ERROR', 'CoreEngine is not loaded.')).toBe(
          true
        );
        expect(matchLog('AddOn:onCalendarEventOpen', 'WARN', 'Slow card render')).toBe(true);
        expect(
          matchLog('AddOn:onCalendarEventOpen', 'ERROR', 'Authorization is required for event open')
        ).toBe(true);
        expect(
          matchLog('AddOn:onCalendarHomepage', 'ERROR', 'Simulated homepage card build crash')
        ).toBe(true);
        expect(matchLog('AddOn:onTreatAsCelebration', 'ERROR', 'CoreEngine is not loaded.')).toBe(
          true
        );
        expect(
          matchLog('AddOn:onTreatAsCelebration', 'ERROR', 'Authorization is required for treat')
        ).toBe(true);
        expect(
          matchLog(
            'AddOn:onSyncAllCelebrations',
            'ERROR',
            'Authorization is required to perform that action'
          )
        ).toBe(true);
      } finally {
        warnSpy.mockRestore();
        errorSpy.mockRestore();
        logSpy.mockRestore();
      }
    });

    it('routes catch-block failures in onCalendarEventOpen, onCalendarHomepage, onTreatAsCelebration, saveEnrichmentSnapshot, and dailyCelebrationScan to WARN/ERROR with error details attached', () => {
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

      try {
        // 1. onCalendarEventOpen catch
        const evtSpy = jest
          .spyOn(MockCalendarAdvancedService.Events, 'get')
          .mockImplementationOnce(() => {
            throw new Error('Authorization is required in event open catch');
          });
        try {
          expect(() =>
            AddOn.onCalendarEventOpen({
              calendar: { calendarId: 'primary', id: 'evt_catch_open' },
            })
          ).toThrow(MockAuthorizationException);
        } finally {
          evtSpy.mockRestore();
        }

        // 2. onCalendarHomepage catch
        const homeSpy = jest.spyOn(MockCardService, 'newCardBuilder').mockImplementationOnce(() => {
          throw new Error('Homepage builder boom');
        });
        try {
          AddOn.onCalendarHomepage({});
        } finally {
          homeSpy.mockRestore();
        }

        // 3. onTreatAsCelebration catch
        const treatSpy = jest
          .spyOn(MockCalendarAdvancedService.Events, 'get')
          .mockImplementationOnce(() => {
            throw new Error('Authorization is required in treat catch');
          });
        try {
          expect(() =>
            AddOn.onTreatAsCelebration({
              parameters: { calendarId: 'primary', eventId: 'evt_catch_treat' },
            })
          ).toThrow(MockAuthorizationException);
        } finally {
          treatSpy.mockRestore();
        }

        // 4. saveEnrichmentSnapshot catch
        const userPropsForSnap = MockPropertiesService.getUserProperties();
        const origSnapSetProp = userPropsForSnap.setProperty.bind(userPropsForSnap);
        const setPropSpy = jest
          .spyOn(userPropsForSnap, 'setProperty')
          .mockImplementation((key: string, value: string) => {
            if (key.startsWith('autogifter_snap_')) {
              throw new Error('Snapshot storage write failure');
            }
            return origSnapSetProp(key, value);
          });
        try {
          const snap = AddOn.saveEnrichmentSnapshot('primary', 'evt_catch_snap', {
            originalDescription: 'hello',
          });
          expect(snap).toBeNull();
        } finally {
          setPropSpy.mockRestore();
        }

        // 5. dailyCelebrationScan catch (must log ERROR and never throw, even if logging fails)
        const trigSpy = jest.spyOn(MockScriptApp, 'getProjectTriggers').mockImplementation(() => {
          throw new Error('Trigger service outage');
        });
        try {
          expect(() => AddOn.dailyCelebrationScan()).not.toThrow();
        } finally {
          trigSpy.mockRestore();
        }

        const parsedErrors = errorSpy.mock.calls
          .map((call) => {
            try {
              return JSON.parse(String(call[0]));
            } catch (_) {
              return null;
            }
          })
          .filter(Boolean);

        const assertLoggedError = (component: string, errMsg: string) => {
          const found = parsedErrors.find(
            (e: any) =>
              e.component === component &&
              (e.severity === 'ERROR' || e.severity === 'WARN') &&
              e.error &&
              String(e.error.message || '').includes(errMsg)
          );
          expect(found).toBeDefined();
        };

        assertLoggedError(
          'AddOn:onCalendarEventOpen',
          'Authorization is required in event open catch'
        );
        assertLoggedError('AddOn:onCalendarHomepage', 'Homepage builder boom');
        assertLoggedError('AddOn:onTreatAsCelebration', 'Authorization is required in treat catch');
        assertLoggedError('AddOn:saveEnrichmentSnapshot', 'Snapshot storage write failure');

        // dailyCelebrationScan logs through pruneObsoleteTriggers (WARN) or tombstone (ERROR)
        const parsedWarns = warnSpy.mock.calls
          .map((call) => {
            try {
              return JSON.parse(String(call[0]));
            } catch (_) {
              return null;
            }
          })
          .filter(Boolean);
        const trigLogged = [...parsedErrors, ...parsedWarns].find(
          (e: any) =>
            (e.component === 'AddOn:dailyCelebrationScan' ||
              e.component === 'AddOn:pruneObsoleteTriggers') &&
            (e.severity === 'ERROR' || e.severity === 'WARN') &&
            e.error &&
            String(e.error.message || '').includes('Trigger service outage')
        );
        expect(trigLogged).toBeDefined();

        // Also verify dailyCelebrationScan never throws even when Observability.log throws
        const obsLogSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {
          throw new Error('Observability logger crashed');
        });
        const trigSpy2 = jest
          .spyOn(MockScriptApp, 'getProjectTriggers')
          .mockImplementationOnce(() => {
            throw new Error('Trigger crash during logger failure');
          });
        try {
          expect(() => AddOn.dailyCelebrationScan()).not.toThrow();
        } finally {
          obsLogSpy.mockRestore();
          trigSpy2.mockRestore();
        }
      } finally {
        errorSpy.mockRestore();
        warnSpy.mockRestore();
        logSpy.mockRestore();
      }
    });

    it('logs no raw calName string when a calendar fetch fails in onSyncAllCelebrations', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

      const secretCalName = 'Sarah Connor Private Family Calendar';
      MockCalendarAdvancedService.addCalendar({
        id: 'cal_secret_family@group.calendar.google.com',
        summary: secretCalName,
        primary: false,
        accessRole: 'owner',
      });

      const listEventsSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation((calId: string) => {
          if (calId === 'cal_secret_family@group.calendar.google.com') {
            throw new Error('Calendar backend temporarily unavailable');
          }
          return { items: [] };
        });

      try {
        AddOn.onSyncAllCelebrations({});

        const allWarnText = warnSpy.mock.calls.map((c) => c.join(' ')).join('\n');
        const allLogText = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
        const healthLogs = Observability.getHealthLogs(25);
        const healthText = JSON.stringify(healthLogs);

        expect(allWarnText).toContain('calendar #');
        expect(allWarnText).not.toContain(secretCalName);
        expect(allLogText).not.toContain(secretCalName);
        expect(healthText).not.toContain(secretCalName);
        expect(
          healthLogs.some(
            (e: any) =>
              e.severity === 'WARN' &&
              e.component === 'AddOn:onSyncAllCelebrations' &&
              String(e.message || '').includes('calendar #')
          )
        ).toBe(true);
      } finally {
        listEventsSpy.mockRestore();
        warnSpy.mockRestore();
        logSpy.mockRestore();
      }
    });

    it('bounds saveEnrichmentSnapshot under 7,500 UTF-8 bytes for 15 KB descriptions and evicts oldest snapshots on quota errors or 450 KB cap', () => {
      const largeOrig = 'Birthday party notes 🎂🎉 — Café résumé\n'.repeat(400); // > 15 KB UTF-8
      const largeMaster = 'Recurring family celebration notes 誕生日\n'.repeat(400); // > 15 KB UTF-8
      expect(Buffer.byteLength(largeOrig, 'utf8')).toBeGreaterThan(15000);
      expect(Buffer.byteLength(largeMaster, 'utf8')).toBeGreaterThan(15000);

      const saved = AddOn.saveEnrichmentSnapshot('primary', 'evt_huge_15kb', {
        originalDescription: largeOrig,
        masterOriginalDescription: largeMaster,
        recurringEventId: 'evt_huge_master',
        originalReminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] },
      });
      expect(saved).not.toBeNull();

      const userProps = MockPropertiesService.getUserProperties();
      const indexRaw = userProps.getProperty('autogifter_snapshot_index');
      expect(indexRaw).toBeTruthy();
      const index = JSON.parse(indexRaw!);
      expect(index).toHaveLength(1);

      const storedRaw = userProps.getProperty('autogifter_snap_' + index[0]);
      expect(storedRaw).toBeTruthy();
      expect(Buffer.byteLength(storedRaw!, 'utf8')).toBeLessThanOrEqual(7500);
      expect(Buffer.byteLength(storedRaw!, 'utf8')).toBeLessThan(9216);

      // Seed two additional snapshots, then simulate quota errors on the first 2 setProperty writes
      AddOn.saveEnrichmentSnapshot('primary', 'evt_quota_old_1', {
        originalDescription: 'Old snapshot 1',
      });
      AddOn.saveEnrichmentSnapshot('primary', 'evt_quota_old_2', {
        originalDescription: 'Old snapshot 2',
      });

      const origSetProp = userProps.setProperty.bind(userProps);
      let quotaFailures = 0;
      const setPropSpy = jest
        .spyOn(userProps, 'setProperty')
        .mockImplementation((key: string, value: string) => {
          if (key.startsWith('autogifter_snap_') && quotaFailures < 2) {
            quotaFailures++;
            throw new Error('Exceeded maximum property storage');
          }
          return origSetProp(key, value);
        });

      try {
        const quotaSaved = AddOn.saveEnrichmentSnapshot('primary', 'evt_quota_new', {
          originalDescription: 'Fresh snapshot after eviction',
        });
        expect(quotaSaved).not.toBeNull();
        expect(quotaFailures).toBe(2);

        const postIndex = JSON.parse(userProps.getProperty('autogifter_snapshot_index') || '[]');
        // 2 oldest snapshots evicted (evt_huge_15kb and evt_quota_old_1), leaving evt_quota_old_2 and evt_quota_new
        expect(postIndex).toHaveLength(2);
        expect(AddOn.getEnrichmentSnapshot('primary', 'evt_huge_15kb')).toBeNull();
        expect(AddOn.getEnrichmentSnapshot('primary', 'evt_quota_old_1')).toBeNull();
        expect(AddOn.getEnrichmentSnapshot('primary', 'evt_quota_new')).not.toBeNull();
      } finally {
        setPropSpy.mockRestore();
      }
    });

    it('exports Observability.writeBoundedUserRingBuffer, uses it in saveIgnoredEvents, and acquires/releases LockService.getUserLock() in finally blocks', () => {
      expect(typeof Observability.writeBoundedUserRingBuffer).toBe('function');

      const writeSpy = jest.spyOn(Observability, 'writeBoundedUserRingBuffer');
      const userLock = MockLockService.getUserLock();

      try {
        // 1. saveIgnoredEvents via AddOn.ignoreEvent invokes Observability.writeBoundedUserRingBuffer under user lock
        userLock.reset();
        AddOn.ignoreEvent('evt_ign_lock_1', "Alex's Standup");
        expect(writeSpy).toHaveBeenCalledTimes(1);
        expect(userLock.tryLockCalls).toBeGreaterThanOrEqual(1);
        expect(userLock.releaseLockCalls).toBe(userLock.tryLockCalls);
        expect(userLock.hasLock()).toBe(false);

        // 2. recordHealthLog (appendBoundedUserRingBuffer) acquires & releases user lock
        userLock.reset();
        Observability.recordHealthLog({
          severity: 'WARN',
          component: 'LockTest',
          message: 'Testing append lock',
        });
        expect(userLock.tryLockCalls).toBe(1);
        expect(userLock.releaseLockCalls).toBe(1);
        expect(userLock.hasLock()).toBe(false);

        // 3. recordGiftHistory & removeGiftHistory acquire & release user lock cleanly without nested deadlock
        userLock.reset();
        const recorded = Observability.recordGiftHistory({
          eventId: 'evt_gift_lock_1',
          recipientName: 'Jamie',
          celebrationType: 'birthday',
          eventDate: '2026-08-10',
          status: 'sent',
        });
        expect(recorded).toBe(true);
        expect(userLock.tryLockCalls).toBe(1);
        expect(userLock.releaseLockCalls).toBe(1);
        expect(userLock.hasLock()).toBe(false);

        userLock.reset();
        const removed = Observability.removeGiftHistory({
          eventId: 'evt_gift_lock_1',
          eventDate: '2026-08-10',
        });
        expect(removed).toBe(true);
        expect(userLock.tryLockCalls).toBe(1);
        expect(userLock.releaseLockCalls).toBe(1);
        expect(userLock.hasLock()).toBe(false);

        // 4. Lock is released in finally even when UserProperties.setProperty throws
        userLock.reset();
        const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const setPropSpy = jest
          .spyOn(MockPropertiesService.getUserProperties(), 'setProperty')
          .mockImplementationOnce(() => {
            throw new Error('Simulated write error inside lock');
          });
        try {
          const ok = Observability.writeBoundedUserRingBuffer(
            'AUTOGIFTER_LOCK_ERR_TEST',
            [{ a: 1 }],
            10
          );
          expect(ok).toBe(false);
          expect(userLock.tryLockCalls).toBe(1);
          expect(userLock.releaseLockCalls).toBe(1);
          expect(userLock.hasLock()).toBe(false);
        } finally {
          setPropSpy.mockRestore();
          errSpy.mockRestore();
        }

        // 5. Fails open without releasing outer lock when caller already holds LockService.getUserLock()
        userLock.reset();
        expect(userLock.tryLock(1000)).toBe(true);
        const okWhileHeld = Observability.writeBoundedUserRingBuffer(
          'AUTOGIFTER_HELD_TEST',
          [{ b: 2 }],
          10
        );
        expect(okWhileHeld).toBe(true);
        expect(userLock.hasLock()).toBe(true);
        userLock.releaseLock();
      } finally {
        writeSpy.mockRestore();
      }
    });
  });

  // =========================================================================
  // Overdue 7-day lookback & Per-Recipient Reminder Lead-Time Overrides
  // =========================================================================
  describe('Overdue 7-day scan lookback and per-recipient reminder lead times', () => {
    it('saves, retrieves, and resolves per-recipient reminderDays overrides over global defaults', () => {
      const globalPrefs = {
        enableReminders: true,
        reminders: [7, 1],
        alertHour: 11,
        reminderChannel: 'popup',
      };

      expect(AddOn.getRecipientReminderDays('Mom')).toBeNull();
      expect(AddOn.resolveEffectiveReminderDays('Mom', globalPrefs.reminders)).toEqual([7, 1]);

      const saved = AddOn.saveRecipientReminderDays('Mom', [14, 7, 3, 0]);
      expect(saved).toEqual([14, 7, 3, 0]);
      expect(AddOn.getRecipientReminderDays('Mom')).toEqual([14, 7, 3, 0]);
      expect(AddOn.resolveEffectiveReminderDays('Mom', globalPrefs.reminders)).toEqual([
        14, 7, 3, 0,
      ]);

      const payload = AddOn.buildPopupRemindersPayload(
        { start: { date: '2026-09-12' } },
        globalPrefs.reminders,
        {
          ...globalPrefs,
          recipientName: 'Mom',
        }
      );
      expect(payload.useDefault).toBe(false);
      expect(payload.overrides).toHaveLength(4);
      expect(payload.overrides.map((o: any) => o.minutes)).toContain(14 * 1440 - 11 * 60);

      // Clearing override reverts to global defaults
      expect(AddOn.saveRecipientReminderDays('Mom', null)).toBeNull();
      expect(AddOn.resolveEffectiveReminderDays('Mom', globalPrefs.reminders)).toEqual([7, 1]);
    });

    it('uses per-recipient reminderDays override in enrichCalendarEvent', () => {
      AddOn.saveRecipientReminderDays('Sarah', [14, 3]);
      const event = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sarah_override',
        summary: "Sarah's Birthday",
        description: '',
        start: { date: '2026-10-01' },
        end: { date: '2026-10-02' },
      });

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const result = AddOn.enrichCalendarEvent(
        event,
        { id: 'primary', accessRole: 'owner' },
        'primary',
        'evt_sarah_override',
        {
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
        },
        '',
        AutoGifterCore,
        null,
        'en-US',
        {}
      );
      expect(result).toBe(true);
      expect(patchSpy).toHaveBeenCalled();

      const patchedPayload = patchSpy.mock.calls[0][0] as any;
      expect(patchedPayload.reminders?.useDefault).toBe(false);
      expect(patchedPayload.reminders?.overrides).toHaveLength(2);
    });

    it('scans Google Calendar with a 7-day past lookback in scanCelebrationsInWindow', () => {
      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      AddOn.scanCelebrationsInWindow(AutoGifterCore, { windowDays: 30 });
      expect(listSpy).toHaveBeenCalled();
      const opts = listSpy.mock.calls[0][1] as { timeMin?: string } | undefined;
      expect(opts?.timeMin).toBeDefined();
      const timeMinMs = new Date(opts!.timeMin!).getTime();
      const diffDays = (Date.now() - timeMinMs) / (24 * 60 * 60 * 1000);
      expect(diffDays).toBeGreaterThanOrEqual(6.5);
      expect(diffDays).toBeLessThanOrEqual(8.5);
    });
  });

  describe('Shared copy helpers, affiliate disclosure parity, Interest Tags, and Claim Link', () => {
    it('renders canonical AFFILIATE_DISCLOSURE_HEADING instead of reader-supported', () => {
      const card = AddOn.buildCelebrationCard(
        { id: 'evt_disc_1', summary: "Maya's Birthday 🎂" },
        { recipientName: 'Maya', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        'primary',
        'evt_disc_1',
        'en-US'
      );
      const disclosureSection = card.sections.find(
        (s: any) => s.header && s.header.includes('Disclosure')
      );
      expect(disclosureSection).toBeDefined();
      expect(disclosureSection.widgets[0].text).toContain(
        'Yearly is free &amp; affiliate-supported'
      );
      expect(disclosureSection.widgets[0].text).not.toContain('reader-supported');
    });

    it('sanitizes Interest Tags with count, length, deduplication, and control-char bounds', () => {
      expect(AddOn.sanitizeGasRecipientTags('coffee, orchids, Coffee, travel\n\t')).toEqual([
        'coffee',
        'orchids',
        'travel',
      ]);
      const longTag = 'a'.repeat(80);
      const manyTags = Array.from({ length: 20 }, (_, i) => `tag-${i}`);
      expect(AddOn.sanitizeGasRecipientTags([longTag])[0]).toHaveLength(
        AddOn.MAX_GAS_RECIPIENT_TAG_LENGTH
      );
      expect(AddOn.sanitizeGasRecipientTags(manyTags)).toHaveLength(AddOn.MAX_GAS_RECIPIENT_TAGS);
      expect(AddOn.sanitizeGasRecipientTags(null)).toEqual([]);
    });

    it('validates HTTPS Claim Links and rejects non-HTTPS or FloristOne cart URLs', () => {
      expect(
        AddOn.sanitizeGasClaimLink('https://ongoody.com/claim/maya-bday', AutoGifterCore)
      ).toBe('https://ongoody.com/claim/maya-bday');
      expect(AddOn.sanitizeGasClaimLink('http://ongoody.com/claim/maya', AutoGifterCore)).toBe('');
      expect(AddOn.sanitizeGasClaimLink('javascript:alert(1)', AutoGifterCore)).toBe('');
      expect(
        AddOn.sanitizeGasClaimLink(
          AutoGifterCore.getFloristOneCartUrl('T12-3', { surface: 'gas_addon' }),
          AutoGifterCore
        )
      ).toBe('');
    });

    it('persists Interest Tags in UserProperties and hydrates them across celebration card reloads', () => {
      const saveResp = AddOn.onSaveRecipientProfile({
        parameters: {
          recipientName: 'Maya',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          calendarId: 'primary',
          eventId: 'evt_maya_tags',
          currentTone: 'warm',
          relationship: 'friend',
        },
        commonEventObject: {
          formInputs: {
            greetingTone: { stringInputs: { value: ['warm'] } },
            recipientRelationship: { stringInputs: { value: ['friend'] } },
            interestTags: { stringInputs: { value: ['coffee, orchids, travel'] } },
            giftNotes: { stringInputs: { value: ['Loves white orchids'] } },
            claimLink: { stringInputs: { value: ['https://ongoody.com/claim/maya-bday'] } },
          },
        },
      });
      expect(saveResp.notification.text).toContain('Maya');

      const savedProfile = AddOn.getGasRecipientProfile('Maya');
      expect(savedProfile).toBeDefined();
      expect(savedProfile.tags).toEqual(['coffee', 'orchids', 'travel']);

      const reloadedCard = AddOn.buildCelebrationCard(
        { id: 'evt_maya_tags', summary: "Maya's Birthday 🎂" },
        { recipientName: 'Maya', celebrationType: 'birthday', occasionCategory: 'birthday' },
        AutoGifterCore,
        'primary',
        'evt_maya_tags',
        'en-US'
      );
      const greetingSection = reloadedCard.sections.find(
        (s: any) => s.header && s.header.includes('Suggested Greeting')
      );
      const tagsWidget = greetingSection.widgets.find((w: any) => w.fieldName === 'interestTags');
      const claimWidget = greetingSection.widgets.find((w: any) => w.fieldName === 'claimLink');
      expect(tagsWidget).toBeDefined();
      expect(tagsWidget.value).toBe('coffee, orchids, travel');
      expect(claimWidget).toBeDefined();
      expect(claimWidget.title).toBe('Claim Link (optional)');
    });

    it('includes valid HTTPS claim links in WhatsApp and Gmail shares and rejects non-HTTPS claim links', () => {
      const waResp = AddOn.onShareGreetingWhatsApp({
        parameters: {
          recipientName: 'Maya',
          celebrationType: 'birthday',
          giftLink: 'https://www.floristone.com/index.cfm?affiliateid=2026097209',
        },
        commonEventObject: {
          formInputs: {
            greetingText: { stringInputs: { value: ['Happy Birthday Maya!'] } },
            claimLink: { stringInputs: { value: ['https://ongoody.com/claim/maya-bday'] } },
          },
        },
      });
      expect(waResp.openLink).toBeDefined();
      expect(decodeURIComponent(waResp.openLink.url)).toContain(
        'https://ongoody.com/claim/maya-bday'
      );

      const emailResp = AddOn.onShareGreetingEmail({
        parameters: {
          recipientName: 'Maya',
          celebrationType: 'birthday',
        },
        commonEventObject: {
          formInputs: {
            greetingText: { stringInputs: { value: ['Happy Birthday Maya!'] } },
            claimLink: { stringInputs: { value: ['https://ongoody.com/claim/maya-bday'] } },
          },
        },
      });
      expect(emailResp.openLink).toBeDefined();
      expect(decodeURIComponent(emailResp.openLink.url)).toContain(
        'https://ongoody.com/claim/maya-bday'
      );

      const invalidWaResp = AddOn.onShareGreetingWhatsApp({
        parameters: { recipientName: 'Maya', celebrationType: 'birthday' },
        commonEventObject: {
          formInputs: {
            greetingText: { stringInputs: { value: ['Happy Birthday Maya!'] } },
            claimLink: { stringInputs: { value: ['http://insecure.example.com/claim'] } },
          },
        },
      });
      expect(invalidWaResp.openLink).toBeFalsy();
      expect(invalidWaResp.notification.text).toContain('https://');

      const invalidEmailResp = AddOn.onShareGreetingEmail({
        parameters: { recipientName: 'Maya', celebrationType: 'birthday' },
        commonEventObject: {
          formInputs: {
            greetingText: { stringInputs: { value: ['Happy Birthday Maya!'] } },
            claimLink: { stringInputs: { value: ['javascript:alert(1)'] } },
          },
        },
      });
      expect(invalidEmailResp.openLink).toBeFalsy();
      expect(invalidEmailResp.notification.text).toContain('https://');
    });
  });

  describe('Consolidated reminder argument parsing, normalizeAlertHour, and UTF-8 delegation', () => {
    it('supports polymorphic (reminders, prefs, timeZone) arguments across buildPopupRemindersPayload, remindersAlreadyMatch, and applyPopupReminders', () => {
      // Timed event at 15:00 UTC (11:00 AM America/New_York in EDT, 08:00 AM America/Los_Angeles in PDT)
      const baseEvent = {
        id: 'evt_poly_1',
        summary: "Jordan's Birthday",
        start: { dateTime: '2026-07-15T15:00:00Z' },
        end: { dateTime: '2026-07-15T16:00:00Z' },
      };

      // 1. String timezone passed in 3rd (prefs) slot
      const payloadFromStringTz = AddOn.buildPopupRemindersPayload(
        baseEvent,
        [1],
        'America/New_York'
      );
      expect(payloadFromStringTz).toEqual({
        useDefault: false,
        overrides: [{ method: 'popup', minutes: 1440 }],
      });
      expect(
        AddOn.remindersAlreadyMatch(
          { ...baseEvent, reminders: payloadFromStringTz },
          [1],
          'America/New_York'
        )
      ).toBe(true);

      // 2. Object prefs with embedded timeZone vs explicit 4th timeZone override
      const prefsWithTz = {
        reminders: [1],
        alertHour: 11,
        reminderChannel: 'email',
        remindersMuted: false,
        timeZone: 'America/New_York',
      };
      const payloadFromPrefsTz = AddOn.buildPopupRemindersPayload(baseEvent, [1], prefsWithTz);
      expect(payloadFromPrefsTz).toEqual({
        useDefault: false,
        overrides: [{ method: 'email', minutes: 1440 }],
      });

      // Explicit timeZone parameter overrides prefs.timeZone when event.start.timeZone is absent
      // 15:00Z is 08:00 PDT -> 1 day before at 11:00 PDT is 1440 + (8*60) - (11*60) = 1260 min
      const payloadFromExplicitTz = AddOn.buildPopupRemindersPayload(
        baseEvent,
        [1],
        prefsWithTz,
        'America/Los_Angeles'
      );
      expect(payloadFromExplicitTz).toEqual({
        useDefault: false,
        overrides: [{ method: 'email', minutes: 1260 }],
      });
      expect(
        AddOn.remindersAlreadyMatch(
          { ...baseEvent, reminders: payloadFromExplicitTz },
          [1],
          prefsWithTz,
          'America/Los_Angeles'
        )
      ).toBe(true);

      // 3. applyPopupReminders handles string timezone in 4th (prefs) slot and object prefs + explicit 5th timeZone
      const eventInCal = MockCalendarAdvancedService.addEvent('primary', {
        ...baseEvent,
        id: 'evt_poly_apply',
      });
      AddOn.applyPopupReminders(eventInCal, [1], 'primary', prefsWithTz, 'America/Los_Angeles');
      expect(eventInCal.reminders).toEqual({
        useDefault: false,
        overrides: [{ method: 'email', minutes: 1260 }],
      });
    });

    it('applyPopupReminders returns early on Gift Sent events before reading UserProperties reminder preferences', () => {
      const sentEvent = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sent_early_exit',
        summary: "Taylor's Birthday",
        start: { date: '2026-09-10' },
        end: { date: '2026-09-11' },
      });
      const preloadedHistory = [
        {
          eventId: 'evt_sent_early_exit',
          recipientName: 'Taylor',
          celebrationType: 'birthday',
          eventDate: '2026-09-10',
          year: 2026,
          status: 'ordered',
        },
      ];

      const userProps = MockPropertiesService.getUserProperties();
      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const getPropsSpy = jest.spyOn(userProps, 'getProperties');
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      getPropSpy.mockClear();
      getPropsSpy.mockClear();
      patchSpy.mockClear();

      try {
        AddOn.applyPopupReminders(sentEvent, [7, 1], 'primary', {
          giftHistory: preloadedHistory,
        });
        expect(patchSpy).not.toHaveBeenCalled();
        expect(getPropSpy).not.toHaveBeenCalled();
        expect(getPropsSpy).not.toHaveBeenCalled();
      } finally {
        getPropSpy.mockRestore();
        getPropsSpy.mockRestore();
        patchSpy.mockRestore();
      }
    });

    it('delegates UTF-8 byte counting in saveGasRecipientProfile to Observability.utf8ByteLength', () => {
      const utf8Spy = jest.spyOn(Observability, 'utf8ByteLength');
      try {
        AddOn.saveGasRecipientProfile('Élodie 🎂', {
          tone: 'warm',
          relationship: 'friend',
          notes: 'Loves 誕生日 bouquets 🌸',
        });
        expect(utf8Spy).toHaveBeenCalled();
      } finally {
        utf8Spy.mockRestore();
      }
    });

    it('preserves sanitized tags (max 10 tags, max 40 chars each) in sanitizeGasRecipientProfile and saveGasRecipientProfile while enforcing MAX_GAS_RECIPIENT_PROFILES_BYTES', () => {
      const longTag = 'T'.repeat(65);
      const rawTags = [
        'Peonies',
        'peonies',
        '  Pour-over   coffee ',
        longTag,
        'Tag 4',
        'Tag 5',
        'Tag 6',
        'Tag 7',
        'Tag 8',
        'Tag 9',
        'Tag 10',
        'Tag 11 Overflow',
      ];
      const sanitized = AddOn.sanitizeGasRecipientProfile({
        tone: 'fun',
        relationship: 'family',
        notes: 'Loves spring flowers',
        tags: rawTags,
      });
      expect(sanitized.tags).toHaveLength(AddOn.MAX_GAS_RECIPIENT_TAGS);
      expect(sanitized.tags[0]).toBe('Peonies');
      expect(sanitized.tags[1]).toBe('Pour-over coffee');
      expect(sanitized.tags[2]).toHaveLength(AddOn.MAX_GAS_RECIPIENT_TAG_LENGTH);
      expect(sanitized.tags).not.toContain('Tag 11 Overflow');

      // Partial update must retain existing tags instead of dropping them
      AddOn.saveGasRecipientProfile('Clara Bennett', {
        tone: 'warm',
        relationship: 'friend',
        notes: 'Initial note',
        tags: ['Peonies', 'Oat latte'],
      });
      const updated = AddOn.saveGasRecipientProfile('Clara Bennett', {
        notes: 'Updated note only',
      });
      expect(updated.notes).toBe('Updated note only');
      expect(updated.tags).toEqual(['Peonies', 'Oat latte']);

      // Inserting many tagged profiles stays within MAX_GAS_RECIPIENT_PROFILES_BYTES
      for (let i = 0; i < 35; i++) {
        AddOn.saveGasRecipientProfile(`Tagged Recipient ${i}`, {
          tone: 'formal',
          relationship: 'colleague',
          notes: `Notes ${i} ` + 'z'.repeat(200),
          tags: Array.from({ length: 10 }, (_, idx) => `Interest-${i}-${idx}`),
        });
      }
      const rawStored = MockPropertiesService.getUserProperties().getProperty(
        AddOn.RECIPIENT_PROFILES_PROP_KEY
      );
      expect(rawStored).toBeTruthy();
      expect(Buffer.byteLength(rawStored as string, 'utf8')).toBeLessThanOrEqual(
        AddOn.MAX_GAS_RECIPIENT_PROFILES_BYTES
      );
    });
  });

  describe('Calendar API retry, bounded pagination, snapshot guards, and trigger lock feedback', () => {
    it('callCalendarApiWithRetry retries 429, 403 rate-limit, and 5xx errors with exponential backoff via Utilities.sleep', () => {
      const sleepSpy = jest.spyOn(MockUtilities, 'sleep').mockImplementation(() => {});
      try {
        // 1. Recovers after 429, 403 userRateLimitExceeded, and 503 errors
        let attempts = 0;
        const transientErrors = [
          Object.assign(new Error('429 Too Many Requests'), { code: 429 }),
          Object.assign(
            new Error('GoogleJsonResponseException: API call failed: userRateLimitExceeded'),
            { code: 403 }
          ),
          Object.assign(new Error('503 Service Unavailable'), { code: 503 }),
        ];
        const result = AddOn.callCalendarApiWithRetry(
          'Events.list',
          () => {
            if (attempts < transientErrors.length) {
              throw transientErrors[attempts++];
            }
            return { items: [{ id: 'ok_1' }] };
          },
          { randomFn: () => 0.5 }
        );
        expect(result).toEqual({ items: [{ id: 'ok_1' }] });
        expect(attempts).toBe(3);
        expect(sleepSpy).toHaveBeenCalledTimes(3);
        const delays = sleepSpy.mock.calls.map((call) => call[0]);
        expect(delays[0]).toBeGreaterThanOrEqual(250);
        expect(delays[1]).toBeGreaterThan(delays[0]);
        expect(delays[2]).toBeGreaterThan(delays[1]);
        expect(delays[2]).toBeLessThanOrEqual(2000);

        // 2. Also classifies rateLimitExceeded in details.errors and HTTP 500
        sleepSpy.mockClear();
        let detailAttempts = 0;
        const detailResult = AddOn.callCalendarApiWithRetry('Events.patch', () => {
          detailAttempts++;
          if (detailAttempts === 1) {
            throw Object.assign(new Error('Forbidden'), {
              code: 403,
              details: { errors: [{ reason: 'rateLimitExceeded' }] },
            });
          }
          if (detailAttempts === 2) {
            throw new Error('GoogleJsonResponseException: 500 Internal Server Error');
          }
          return { patched: true };
        });
        expect(detailResult).toEqual({ patched: true });
        expect(detailAttempts).toBe(3);
        expect(sleepSpy).toHaveBeenCalledTimes(2);

        // 3. Rethrows after exhausting max retries
        sleepSpy.mockClear();
        let exhaustedCalls = 0;
        expect(() =>
          AddOn.callCalendarApiWithRetry('Events.get', () => {
            exhaustedCalls++;
            throw Object.assign(new Error('502 Bad Gateway'), { code: 502 });
          })
        ).toThrow('502 Bad Gateway');
        expect(exhaustedCalls).toBe(AddOn.CALENDAR_API_MAX_RETRIES + 1);
        expect(sleepSpy).toHaveBeenCalledTimes(AddOn.CALENDAR_API_MAX_RETRIES);
      } finally {
        sleepSpy.mockRestore();
      }
    });

    it('callCalendarApiWithRetry stops immediately on 400, 401, 404, permission 403, and authorization errors without sleeping', () => {
      const sleepSpy = jest.spyOn(MockUtilities, 'sleep').mockImplementation(() => {});
      try {
        const nonRetryableErrors = [
          Object.assign(new Error('400 Bad Request'), { code: 400 }),
          Object.assign(new Error('401 Unauthorized'), { code: 401 }),
          Object.assign(new Error('404 Not Found'), { code: 404 }),
          Object.assign(new Error('403 Forbidden: insufficientPermissions'), { code: 403 }),
          new Error('Authorization is required to perform that action.'),
        ];

        for (const err of nonRetryableErrors) {
          let calls = 0;
          expect(() =>
            AddOn.callCalendarApiWithRetry('Events.get', () => {
              calls++;
              throw err;
            })
          ).toThrow(err);
          expect(calls).toBe(1);
        }
        expect(sleepSpy).not.toHaveBeenCalled();
      } finally {
        sleepSpy.mockRestore();
      }
    });

    it('callCalendarApiWithRetry remains compatible when Utilities.sleep is omitted in mocks', () => {
      const origUtilities = (global as any).Utilities;
      (global as any).Utilities = { getUuid: origUtilities.getUuid };
      try {
        let calls = 0;
        const result = AddOn.callCalendarApiWithRetry('Events.patch', () => {
          calls++;
          if (calls === 1) {
            throw Object.assign(new Error('429 Too Many Requests'), { code: 429 });
          }
          return 'recovered';
        });
        expect(result).toBe('recovered');
        expect(calls).toBe(2);
      } finally {
        (global as any).Utilities = origUtilities;
      }
    });

    it('applyPopupReminders recovers from transient Calendar.Events.patch errors via callCalendarApiWithRetry', () => {
      const sleepSpy = jest.spyOn(MockUtilities, 'sleep').mockImplementation(() => {});
      const origPatch = MockCalendarAdvancedService.Events.patch;
      let patchAttempts = 0;
      const patchSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'patch')
        .mockImplementation((resource: any, calId: string, eventId: string) => {
          patchAttempts++;
          if (patchAttempts === 1) {
            throw Object.assign(new Error('429 Rate Limit Exceeded'), { code: 429 });
          }
          return origPatch(resource, calId, eventId);
        });

      try {
        const evt = MockCalendarAdvancedService.addEvent('primary', {
          id: 'evt_retry_patch_1',
          summary: "Maya's Birthday",
          start: { date: '2026-10-15' },
          end: { date: '2026-10-16' },
        });
        AddOn.applyPopupReminders(evt, [7, 1], 'primary', {
          reminders: [7, 1],
          remindersMuted: false,
          alertHour: 11,
          reminderChannel: 'popup',
        });
        expect(patchAttempts).toBe(2);
        expect(sleepSpy).toHaveBeenCalledTimes(1);
        expect(evt.reminders).toBeDefined();
        expect(evt.reminders?.overrides?.length ?? 0).toBeGreaterThan(0);
      } finally {
        patchSpy.mockRestore();
        sleepSpy.mockRestore();
      }
    });

    it('listAllCalendarListEntries terminates on MAX_CALENDAR_LIST_PAGES and duplicate nextPageToken', () => {
      let pageCalls = 0;
      const listSpy = jest
        .spyOn(MockCalendarAdvancedService.CalendarList, 'list')
        .mockImplementation(() => {
          pageCalls++;
          return {
            items: [
              {
                id: `cal_${pageCalls}@example.com`,
                summary: `Cal ${pageCalls}`,
                accessRole: 'owner',
              },
            ],
            nextPageToken: `token_${pageCalls}`,
          };
        });

      try {
        const capped = AddOn.listAllCalendarListEntries();
        expect(pageCalls).toBe(AddOn.MAX_CALENDAR_LIST_PAGES);
        expect(capped).toHaveLength(AddOn.MAX_CALENDAR_LIST_PAGES);

        // Cycle detection: repeated nextPageToken stops immediately
        pageCalls = 0;
        listSpy.mockImplementation(() => {
          pageCalls++;
          return {
            items: [
              {
                id: `cycle_cal_${pageCalls}@example.com`,
                summary: 'Cycle',
                accessRole: 'owner',
              },
            ],
            nextPageToken: 'stuck_token',
          };
        });
        const cycled = AddOn.listAllCalendarListEntries();
        expect(pageCalls).toBe(2);
        expect(cycled).toHaveLength(2);
      } finally {
        listSpy.mockRestore();
      }
    });

    it('listEventsInRange terminates on MAX_EVENTS_PAGES_PER_CALENDAR and duplicate nextPageToken', () => {
      const start = new Date('2026-01-01T00:00:00Z');
      const end = new Date('2026-12-31T00:00:00Z');
      let pageCalls = 0;
      const listSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation(() => {
          pageCalls++;
          return {
            items: [
              {
                id: `evt_page_${pageCalls}`,
                summary: `Event ${pageCalls}`,
                start: { date: '2026-06-01' },
                end: { date: '2026-06-02' },
              },
            ],
            nextPageToken: `evt_token_${pageCalls}`,
          };
        });

      try {
        const capped = AddOn.listEventsInRange('primary', start, end);
        expect(pageCalls).toBe(AddOn.MAX_EVENTS_PAGES_PER_CALENDAR);
        expect(capped).toHaveLength(AddOn.MAX_EVENTS_PAGES_PER_CALENDAR);

        // Cycle detection: repeated nextPageToken stops immediately
        pageCalls = 0;
        listSpy.mockImplementation(() => {
          pageCalls++;
          return {
            items: [
              {
                id: `cycle_evt_${pageCalls}`,
                summary: 'Cycle Event',
                start: { date: '2026-06-01' },
                end: { date: '2026-06-02' },
              },
            ],
            nextPageToken: 'loop_token',
          };
        });
        const cycled = AddOn.listEventsInRange('primary', start, end);
        expect(pageCalls).toBe(2);
        expect(cycled).toHaveLength(2);
      } finally {
        listSpy.mockRestore();
      }
    });

    it('saveEnrichmentSnapshot sets descriptionTruncated under 9 KB UTF-8 and logs structured diagnostics', () => {
      const logSpy = jest.spyOn(Observability, 'log');
      try {
        const hugeDesc = 'Celebration planning notes 🎂✨\n'.repeat(400);
        expect(Buffer.byteLength(hugeDesc, 'utf8')).toBeGreaterThan(9216);

        const saved = AddOn.saveEnrichmentSnapshot('primary', 'evt_trunc_flag', {
          originalDescription: hugeDesc,
          originalReminders: { useDefault: true },
        });
        expect(saved).not.toBeNull();
        expect(saved.descriptionTruncated).toBe(true);

        const loaded = AddOn.getEnrichmentSnapshot('primary', 'evt_trunc_flag');
        expect(loaded).not.toBeNull();
        expect(loaded.descriptionTruncated).toBe(true);

        const userProps = MockPropertiesService.getUserProperties();
        const storedRaw = userProps.getProperty('autogifter_snap_' + saved.key);
        expect(storedRaw).toBeTruthy();
        expect(Buffer.byteLength(storedRaw!, 'utf8')).toBeLessThanOrEqual(7500);

        const warnCall = logSpy.mock.calls.find(
          (call) =>
            call[0] === 'WARN' &&
            call[1] === 'AddOn:saveEnrichmentSnapshot' &&
            Boolean(call[3]) &&
            (call[3] as Record<string, unknown>).descriptionTruncated === true
        );
        expect(warnCall).toBeDefined();
      } finally {
        logSpy.mockRestore();
      }
    });

    it('removeWeeklyTrigger distinguishes lock contention from zero triggers removed, and onSaveAddonSettings surfaces a lock-contention notification', () => {
      const userLock = MockLockService.getUserLock();
      const origTryLock = userLock.tryLock.bind(userLock);

      // 1. Zero triggers present without lock contention
      const noneResult = AddOn.removeWeeklyTrigger();
      expect(noneResult).toEqual({ removed: 0, skippedDueToLock: false, status: 'none' });

      // 2. Active weekly trigger removed cleanly
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();
      const removedResult = AddOn.removeWeeklyTrigger();
      expect(removedResult).toEqual({ removed: 1, skippedDueToLock: false, status: 'removed' });

      // 3. Lock contention returns explicit skippedDueToLock status and does not delete trigger
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();
      const tryLockSpy = jest.spyOn(userLock, 'tryLock').mockImplementation(() => false);
      try {
        const lockResult = AddOn.removeWeeklyTrigger();
        expect(lockResult).toEqual({
          removed: 0,
          skippedDueToLock: true,
          status: 'lock_contention',
        });
        expect(MockScriptApp.getProjectTriggers()).toHaveLength(1);

        // 4. onSaveAddonSettings notifies user when disabling weeklyAutoSync hits lock contention
        const response = AddOn.onSaveAddonSettings({
          formInputs: {
            reminders: ['7', '1'],
            alertHour: ['11'],
            reminderChannel: ['popup'],
            enableReminders: ['true'],
            weeklyAutoSync: ['false'],
          },
        });
        expect(response.notification).toBeDefined();
        expect(response.notification.text).toContain('Settings saved');
        expect(response.notification.text).toContain('trigger removal was deferred');
      } finally {
        tryLockSpy.mockImplementation(origTryLock);
        tryLockSpy.mockRestore();
      }
    });
  });

  describe('GAS recipient wishlist and target budget parity', () => {
    it('caps GAS wishlist items at 5, validates HTTPS URLs, sanitizes targetBudget, and stays under 7500 bytes', () => {
      const sevenIdeas = Array.from({ length: 7 }, (_, idx) => ({
        id: `g-${idx + 1}`,
        name: `Gift Idea ${idx + 1}`,
        url:
          idx === 0
            ? 'https://fellowproducts.com/kettle'
            : idx === 1
              ? 'javascript:alert(1)'
              : idx === 2
                ? 'http://insecure.example.com/item'
                : 'https://papier.com/journal',
        estimatedPrice: 40 + idx,
        status: idx === 0 ? 'planned' : 'idea',
        updatedAt: 1700000000000 + idx,
      }));

      const saved = AddOn.saveGasRecipientProfile('Maya Lin', {
        tone: 'warm',
        relationship: 'friend',
        notes: 'Loves ceramics',
        tags: ['Coffee'],
        targetBudget: 'under_60',
        giftIdeas: sevenIdeas,
      });

      expect(saved.targetBudget).toBe('under_60');
      expect(saved.giftIdeas).toHaveLength(AddOn.MAX_GAS_RECIPIENT_GIFT_IDEAS);
      expect(saved.giftIdeas[0].url).toBe('https://fellowproducts.com/kettle');
      expect(saved.giftIdeas[1].url).toBeUndefined();
      expect(saved.giftIdeas[2].url).toBeUndefined();

      // Fill many recipients to verify 7500-byte property cap
      for (let i = 0; i < 40; i++) {
        AddOn.saveGasRecipientProfile(`Friend ${i}`, {
          notes: `Long note for friend ${i} `.repeat(4),
          targetBudget: 75,
          giftIdeas: Array.from({ length: 5 }, (_, j) => ({
            id: `f${i}-g${j}`,
            name: `Compact Gift ${j} for Friend ${i}`,
            url: `https://example.com/f${i}/g${j}`,
            estimatedPrice: 45,
            status: 'idea',
            updatedAt: 1700000000000 + i * 10 + j,
          })),
        });
      }

      const rawProfiles = MockPropertiesService.getUserProperties().getProperty(
        AddOn.RECIPIENT_PROFILES_PROP_KEY
      );
      expect(rawProfiles).toBeTruthy();
      expect(Buffer.byteLength(rawProfiles!, 'utf8')).toBeLessThanOrEqual(
        AddOn.MAX_GAS_RECIPIENT_PROFILES_BYTES
      );
    });

    it('auto-selects matching budget dropdown in buildCelebrationCard from saved targetBudget while allowing session override', () => {
      AddOn.saveGasRecipientProfile('Maya Lin', {
        tone: 'warm',
        relationship: 'friend',
        targetBudget: 'under_30',
      });

      const event = {
        id: 'evt-maya-gas',
        summary: "Maya Lin's Birthday",
        start: { date: '2027-01-20' },
      };
      const classification = {
        isCelebration: true,
        celebrationType: 'birthday',
        recipientName: 'Maya Lin',
        confidence: 0.95,
      };
      const autoCard = AddOn.buildCelebrationCard(
        event,
        classification,
        AutoGifterCore,
        'primary',
        'evt-maya-gas',
        'en-US',
        {}
      );
      const autoBudgetWidget = autoCard.sections
        .flatMap((s: any) => s.widgets)
        .find((w: any) => w.type === 'SelectionInput' && w.fieldName === 'budgetFilter');
      expect(autoBudgetWidget).toBeDefined();
      const autoSelected = autoBudgetWidget.items.find((it: any) => it.selected);
      expect(autoSelected.value).toBe('under_30');

      const overrideCard = AddOn.buildCelebrationCard(
        event,
        classification,
        AutoGifterCore,
        'primary',
        'evt-maya-gas',
        'en-US',
        { budgetFilter: '80_plus' }
      );
      const overrideBudgetWidget = overrideCard.sections
        .flatMap((s: any) => s.widgets)
        .find((w: any) => w.type === 'SelectionInput' && w.fieldName === 'budgetFilter');
      const overrideSelected = overrideBudgetWidget.items.find((it: any) => it.selected);
      expect(overrideSelected.value).toBe('80_plus');
    });

    it('handles onAddGasGiftIdea (with HTTPS validation), onToggleGasGiftIdeaStatus, onMarkGasGiftIdeaOrdered, and onDeleteGasGiftIdea', () => {
      const baseParams = {
        recipientName: 'Maya Lin',
        celebrationId: 'evt-maya-gas-2',
        celebrationType: 'birthday',
        eventYear: '2027',
        date: '2027-01-20',
        daysUntil: '19',
      };

      // Reject non-HTTPS URL
      const badRes = AddOn.onAddGasGiftIdea({
        parameters: baseParams,
        commonEventObject: {
          formInputs: {
            giftIdeaName: { stringInputs: { value: ['Bad Link Gift'] } },
            giftIdeaUrl: { stringInputs: { value: ['javascript:alert(1)'] } },
            giftIdeaPrice: { stringInputs: { value: ['45'] } },
          },
        },
      });
      expect(badRes.notification.text).toContain('https://');
      expect(AddOn.getGasRecipientProfile('Maya Lin')).toBeNull();

      // Add valid gift idea
      const addRes = AddOn.onAddGasGiftIdea({
        parameters: baseParams,
        commonEventObject: {
          formInputs: {
            giftIdeaName: { stringInputs: { value: ['Ceramic Pour-Over Set'] } },
            giftIdeaUrl: {
              stringInputs: { value: ['https://fellowproducts.com/products/kettle'] },
            },
            giftIdeaPrice: { stringInputs: { value: ['48'] } },
          },
        },
      });
      expect(addRes.notification.text).toContain('Added');
      let profile = AddOn.getGasRecipientProfile('Maya Lin');
      expect(profile.giftIdeas).toHaveLength(1);
      const ideaId = profile.giftIdeas[0].id;
      expect(profile.giftIdeas[0].status).toBe('planned');

      // Toggle Planned -> Idea
      AddOn.onToggleGasGiftIdeaStatus({
        parameters: { ...baseParams, ideaId },
      });
      profile = AddOn.getGasRecipientProfile('Maya Lin');
      expect(profile.giftIdeas[0].status).toBe('idea');

      // Mark Ordered -> logs Gift Tracker record + marks ordered
      const orderRes = AddOn.onMarkGasGiftIdeaOrdered({
        parameters: { ...baseParams, ideaId },
      });
      expect(orderRes.notification.text).toContain('Ordered');
      profile = AddOn.getGasRecipientProfile('Maya Lin');
      expect(profile.giftIdeas[0].status).toBe('ordered');
      const rawHistory =
        MockPropertiesService.getUserProperties().getProperty('AUTOGIFTER_GIFT_HISTORY');
      const history = rawHistory ? JSON.parse(rawHistory) : [];
      expect(history.length).toBeGreaterThanOrEqual(1);
      expect(history[0].giftName).toBe('Ceramic Pour-Over Set');
      expect(history[0].reorderUrl).toBe('https://fellowproducts.com/products/kettle');

      // Delete item
      AddOn.onDeleteGasGiftIdea({
        parameters: { ...baseParams, ideaId },
      });
      profile = AddOn.getGasRecipientProfile('Maya Lin');
      expect(profile.giftIdeas).toBeUndefined();
    });
  });

  describe('GAS Recipient Shipping Details & Checkout Copy Summary', () => {
    it('saves shippingAddress and recipientPhone via onSaveRecipientProfile, syncs deliveryZip, and renders selectable Checkout Copy Summary inside floristSection', () => {
      const saveResult = AddOn.onSaveRecipientProfile({
        parameters: {
          recipientName: 'Sarah',
          eventTitle: "Sarah's Birthday",
          eventId: 'evt-gas-ship-1',
          calendarId: 'primary',
          celebrationType: 'birthday',
          region: 'US',
        },
        formInput: {
          profileTone: 'warm',
          profileRelationship: 'friend',
          shippingStreet: '742 Evergreen Terrace',
          shippingUnit: 'Apt 2B',
          shippingCity: 'Springfield',
          shippingState: 'IL',
          deliveryZip: '62704',
          recipientPhone: '217-555-0192',
        },
      });

      expect(saveResult.notification.text).toContain('Saved');
      expect(saveResult.notification.text).toContain('Sarah');

      const stored = AddOn.getGasRecipientProfile('Sarah');
      expect(stored).toBeDefined();
      expect(stored.deliveryZip).toBe('62704');
      expect(stored.shippingAddress).toEqual({
        street: '742 Evergreen Terrace',
        unit: 'Apt 2B',
        city: 'Springfield',
        state: 'IL',
        postalCode: '62704',
      });
      expect(stored.recipientPhone).toBe('217-555-0192');

      const card =
        saveResult.navigation && saveResult.navigation.card
          ? saveResult.navigation.card
          : AddOn.buildCelebrationCard(
              { id: 'evt-gas-ship-1', summary: "Sarah's Birthday", start: { date: '2026-10-16' } },
              {
                isCelebration: true,
                celebrationType: 'birthday',
                recipientName: 'Sarah',
                occasionCategory: 'birthday',
              },
              'primary',
              false,
              'US'
            );

      // Checkout Copy Summary fields appear inside floristSection
      const floristSection = card.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(floristSection).toBeDefined();
      const addressField = floristSection.widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'checkoutCopyAddress'
      );
      const phoneField = floristSection.widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'checkoutCopyPhone'
      );
      const noteField = floristSection.widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'checkoutCopyCardNote'
      );
      expect(addressField).toBeDefined();
      expect(addressField.value).toContain('742 Evergreen Terrace');
      expect(addressField.value).toContain('Apt 2B');
      expect(addressField.value).toContain('62704');
      expect(phoneField).toBeDefined();
      expect(phoneField.value).toBe('217-555-0192');
      expect(noteField).toBeDefined();
      expect(noteField.value).toContain('Sarah');

      // Expandable Delivery ZIP & Floral Filters section contains Delivery Details inputs
      const deliverySection = card.sections.find(
        (s: any) => s.header && s.header.includes('Delivery ZIP & Floral Filters')
      );
      expect(deliverySection).toBeDefined();
      const streetInput = deliverySection.widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'shippingStreet'
      );
      expect(streetInput).toBeDefined();
      expect(streetInput.value).toBe('742 Evergreen Terrace');
    });

    it('truncates oversized shipping fields and stays backward compatible with deliveryZip-only GAS profiles', () => {
      const legacy = AddOn.saveGasRecipientProfile('Legacy GAS', {
        deliveryZip: '10001',
        shippingAddress: {
          street: 'A'.repeat(200),
          unit: 'B'.repeat(80),
          city: 'C'.repeat(120),
          state: 'D'.repeat(80),
          postalCode: '10001',
        },
        recipientPhone: '5'.repeat(80),
      });

      expect(legacy.shippingAddress.street.length).toBeLessThanOrEqual(100);
      expect(legacy.shippingAddress.unit.length).toBeLessThanOrEqual(30);
      expect(legacy.shippingAddress.city.length).toBeLessThanOrEqual(60);
      expect(legacy.shippingAddress.state.length).toBeLessThanOrEqual(30);
      expect(legacy.recipientPhone.length).toBeLessThanOrEqual(30);
      expect(legacy.deliveryZip).toBe('10001');
    });
  });

  // =========================================================================
  // GAS Storage Helpers: UTF-8 Byte Caps, User Locks, and Error Logging
  // =========================================================================
  describe('GAS UserProperties helpers: UTF-8 caps, user locks, and logAddOnWarn', () => {
    it('writeCachedAccessibleCalendars trims by UTF-8 bytes for multi-byte names, skips single oversized entry, and logs setProperty errors', () => {
      const userProps = MockPropertiesService.getUserProperties();
      // 3-byte UTF-8 CJK character: 900 chars = 900 UTF-16 units, 2700 UTF-8 bytes per calendar
      const cjkName = '誕'.repeat(900);
      const multiByteCalendars = [
        { id: 'primary', summary: cjkName, primary: true, accessRole: 'owner', selected: true },
        { id: 'cal-2', summary: cjkName, primary: false, accessRole: 'owner', selected: true },
        { id: 'cal-3', summary: cjkName, primary: false, accessRole: 'owner', selected: true },
      ];
      // Total UTF-16 length is ~2900 (<= 6000), but UTF-8 byte length is ~8300 (> 6000)
      const fullSerialized = JSON.stringify(multiByteCalendars);
      expect(fullSerialized.length).toBeLessThan(6000);
      expect(Buffer.byteLength(fullSerialized, 'utf8')).toBeGreaterThan(6000);

      AddOn.writeCachedAccessibleCalendars(multiByteCalendars, true);
      const stored = userProps.getProperty(AddOn.CACHED_CALENDAR_LIST_PROP_KEY);
      expect(stored).not.toBeNull();
      expect(Buffer.byteLength(stored!, 'utf8')).toBeLessThanOrEqual(6000);
      const parsed = JSON.parse(stored!);
      expect(parsed.length).toBe(2);
      expect(parsed[0].id).toBe('primary');

      // Single entry exceeding 6000 UTF-8 bytes (while < 6000 UTF-16 units) skips UserProperties write without throwing
      userProps.deleteProperty(AddOn.CACHED_CALENDAR_LIST_PROP_KEY);
      const setPropSpy = jest.spyOn(userProps, 'setProperty');
      try {
        AddOn.writeCachedAccessibleCalendars(
          [
            {
              id: 'primary',
              summary: '誕'.repeat(2100), // 2100 UTF-16 chars, 6300 UTF-8 bytes
              primary: true,
              accessRole: 'owner',
              selected: true,
            },
          ],
          true
        );
        expect(setPropSpy).not.toHaveBeenCalled();
        expect(userProps.getProperty(AddOn.CACHED_CALENDAR_LIST_PROP_KEY)).toBeNull();
      } finally {
        setPropSpy.mockRestore();
      }

      // Logs via logAddOnWarn when UserProperties.setProperty throws
      const logSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      const errSetPropSpy = jest.spyOn(userProps, 'setProperty').mockImplementationOnce(() => {
        throw new Error('Quota exceeded writing cached calendars');
      });
      try {
        expect(() =>
          AddOn.writeCachedAccessibleCalendars(
            [
              {
                id: 'primary',
                summary: 'Primary',
                primary: true,
                accessRole: 'owner',
                selected: true,
              },
            ],
            true
          )
        ).not.toThrow();
        expect(logSpy).toHaveBeenCalledWith(
          'WARN',
          'AddOn:writeCachedAccessibleCalendars',
          expect.stringContaining('Quota exceeded writing cached calendars'),
          expect.any(Object),
          expect.any(Error),
          undefined
        );
      } finally {
        errSetPropSpy.mockRestore();
        logSpy.mockRestore();
      }
    });

    it('saveRecipientReminderDays enforces 7,500-byte UTF-8 cap by evicting older non-target keys, uses user lock, and logs/returns null on failure', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const userLock = MockLockService.getUserLock();

      // Seed existing overrides near the 7,500-byte UTF-8 cap using multi-byte recipient keys
      const seeded: Record<string, number[]> = {};
      for (let i = 0; i < 40; i++) {
        seeded[`recipient_${String(i).padStart(2, '0')}_${'祝'.repeat(55)}`] = [14, 7, 3, 1];
      }
      userProps.setProperty(AddOn.RECIPIENT_REMINDERS_PROP_KEY, JSON.stringify(seeded));
      expect(Buffer.byteLength(JSON.stringify(seeded), 'utf8')).toBeGreaterThan(7500);

      userLock.reset();
      const saved = AddOn.saveRecipientReminderDays('Target Mom', [14, 7, 1]);
      expect(saved).toEqual([14, 7, 1]);
      expect(userLock.tryLockCalls).toBe(1);
      expect(userLock.releaseLockCalls).toBe(1);
      expect(userLock.hasLock()).toBe(false);

      const rawAfter = userProps.getProperty(AddOn.RECIPIENT_REMINDERS_PROP_KEY);
      expect(rawAfter).not.toBeNull();
      expect(Buffer.byteLength(rawAfter!, 'utf8')).toBeLessThanOrEqual(7500);
      const parsedAfter = JSON.parse(rawAfter!);
      expect(parsedAfter['target mom']).toEqual([14, 7, 1]);
      // Oldest key should have been evicted to stay under 7,500 UTF-8 bytes
      expect(parsedAfter[`recipient_00_${'祝'.repeat(55)}`]).toBeUndefined();

      // Releases user lock in finally, logs logAddOnWarn, and returns null when setProperty throws
      userLock.reset();
      const logSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      const setPropSpy = jest.spyOn(userProps, 'setProperty').mockImplementationOnce(() => {
        throw new Error('Simulated reminder write failure');
      });
      try {
        const failedResult = AddOn.saveRecipientReminderDays('Target Dad', [7, 1]);
        expect(failedResult).toBeNull();
        expect(userLock.tryLockCalls).toBe(1);
        expect(userLock.releaseLockCalls).toBe(1);
        expect(userLock.hasLock()).toBe(false);
        expect(logSpy).toHaveBeenCalledWith(
          'WARN',
          'AddOn:saveRecipientReminderDays',
          expect.stringContaining('Simulated reminder write failure'),
          expect.any(Object),
          expect.any(Error),
          undefined
        );
      } finally {
        setPropSpy.mockRestore();
        logSpy.mockRestore();
      }

      // Proceeds without throwing when LockService is unavailable
      const savedLockService = (global as any).LockService;
      (global as any).LockService = undefined;
      try {
        const unlockedSave = AddOn.saveRecipientReminderDays('No Lock Friend', [3, 1]);
        expect(unlockedSave).toEqual([3, 1]);
      } finally {
        (global as any).LockService = savedLockService;
      }

      // Defers with logAddOnWarn and returns null when another execution holds the user lock
      userLock.reset();
      expect(userLock.tryLock(1000)).toBe(true);
      const contentionLogSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      try {
        const deferred = AddOn.saveRecipientReminderDays('Contended Friend', [7]);
        expect(deferred).toBeNull();
        expect(contentionLogSpy).toHaveBeenCalledWith(
          'WARN',
          'AddOn:saveRecipientReminderDays',
          expect.stringContaining('user lock'),
          expect.objectContaining({ skippedDueToLock: true }),
          null,
          undefined
        );
      } finally {
        contentionLogSpy.mockRestore();
        userLock.releaseLock();
      }
    });

    it('getUserRecipientReminderOverrides logs non-auth parse/storage errors and preserves authorization rethrow', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const logSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      try {
        userProps.setProperty(AddOn.RECIPIENT_REMINDERS_PROP_KEY, '{corrupted-json');
        expect(AddOn.getUserRecipientReminderOverrides()).toEqual({});
        expect(logSpy).toHaveBeenCalledWith(
          'WARN',
          'AddOn:getUserRecipientReminderOverrides',
          expect.stringContaining('Note loading recipient reminder overrides'),
          expect.any(Object),
          expect.any(Error),
          undefined
        );
      } finally {
        logSpy.mockRestore();
      }

      // Preserves authorization error rethrow without logging as a swallowed warning
      const getPropSpy = jest.spyOn(userProps, 'getProperty').mockImplementationOnce(() => {
        throw new Error('Authorization is required to perform that action.');
      });
      const authLogSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      try {
        expect(() => AddOn.getUserRecipientReminderOverrides()).toThrow(
          'Authorization is required to perform that action.'
        );
        expect(authLogSpy).not.toHaveBeenCalled();
      } finally {
        getPropSpy.mockRestore();
        authLogSpy.mockRestore();
      }
    });

    it('saveIgnoredEvents logs ring-buffer and fallback UserProperties write failures via logAddOnWarn', () => {
      const userProps = MockPropertiesService.getUserProperties();

      // 1. Ring-buffer write returns false (e.g. quota failure inside Observability)
      const logSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      const ringSpy = jest
        .spyOn(Observability, 'writeBoundedUserRingBuffer')
        .mockReturnValueOnce(false);
      try {
        AddOn.ignoreEvent('evt_ign_warn_1', 'Weekly Sync');
        expect(logSpy).toHaveBeenCalledWith(
          'WARN',
          'AddOn:saveIgnoredEvents',
          expect.stringContaining('Failed to persist ignored events ring buffer'),
          expect.objectContaining({ entryCount: expect.any(Number) }),
          null,
          undefined
        );
      } finally {
        ringSpy.mockRestore();
        logSpy.mockRestore();
      }

      // 2. Fallback UserProperties.setProperty throws when writeBoundedUserRingBuffer is unavailable
      const origWriteRing = Observability.writeBoundedUserRingBuffer;
      const fallbackLogSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      const setPropSpy = jest.spyOn(userProps, 'setProperty').mockImplementationOnce(() => {
        throw new Error('Fallback ignored write error');
      });
      try {
        (Observability as any).writeBoundedUserRingBuffer = undefined;
        AddOn.ignoreEvent('evt_ign_warn_2', 'Daily Standup');
        expect(fallbackLogSpy).toHaveBeenCalledWith(
          'WARN',
          'AddOn:saveIgnoredEvents',
          expect.stringContaining('Fallback ignored write error'),
          expect.objectContaining({ entryCount: expect.any(Number) }),
          expect.any(Error),
          undefined
        );
      } finally {
        (Observability as any).writeBoundedUserRingBuffer = origWriteRing;
        setPropSpy.mockRestore();
        fallbackLogSpy.mockRestore();
      }
    });

    it('getGasRecipientProfilesMap logs corrupted JSON and storage errors via logAddOnWarn before returning empty map', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const logSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      try {
        userProps.setProperty(AddOn.RECIPIENT_PROFILES_PROP_KEY, '{not-valid-json');
        expect(AddOn.getGasRecipientProfile('Sarah')).toBeNull();
        expect(logSpy).toHaveBeenCalledWith(
          'WARN',
          'AddOn:getGasRecipientProfilesMap',
          expect.stringContaining('Note loading recipient profiles map'),
          expect.any(Object),
          expect.any(Error),
          undefined
        );
      } finally {
        logSpy.mockRestore();
      }

      const storageLogSpy = jest.spyOn(Observability, 'log').mockImplementation(() => {});
      const getPropSpy = jest.spyOn(userProps, 'getProperty').mockImplementationOnce(() => {
        throw new Error('UserProperties read timeout');
      });
      try {
        expect(AddOn.getGasRecipientProfile('Sarah')).toBeNull();
        expect(storageLogSpy).toHaveBeenCalledWith(
          'WARN',
          'AddOn:getGasRecipientProfilesMap',
          expect.stringContaining('UserProperties read timeout'),
          expect.any(Object),
          expect.any(Error),
          undefined
        );
      } finally {
        getPropSpy.mockRestore();
        storageLogSpy.mockRestore();
      }
    });
  });

  // =========================================================================
  // UserProperties Sync Lease & Short Lock Sections
  // =========================================================================
  describe('UserProperties Sync Lease & Short Lock Sections', () => {
    function futureDateStrings(offsetDays: number) {
      const start = new Date();
      start.setUTCDate(start.getUTCDate() + offsetDays);
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
      return {
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10),
      };
    }

    it('regression: never holds LockService.getUserLock() during CalendarList.list, Events.list, Events.get, Events.patch, Utilities.sleep, or CardService card builds in manual and weekly syncs', () => {
      const userLock = MockLockService.getUserLock();
      const userProps = MockPropertiesService.getUserProperties();
      AddOn.saveAutoEnrichOnSyncEnabled(true);
      AddOn.saveWeeklyAutoSyncEnabled(true);

      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });
      MockCalendarAdvancedService.addCalendar({
        id: 'family@group.calendar.google.com',
        summary: 'Family Birthdays',
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });

      const d1 = futureDateStrings(4);
      const d2 = futureDateStrings(8);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_lease_reg_1',
        summary: "Claire's Birthday 🎂",
        description: '',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });
      MockCalendarAdvancedService.addEvent('family@group.calendar.google.com', {
        id: 'evt_lease_reg_2',
        summary: "Daniel's Anniversary 💍",
        description: '',
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });

      const lockStatesDuringIo: Array<{ op: string; hasLock: boolean }> = [];
      let patchAttempt = 0;

      const origCalList = MockCalendarAdvancedService.CalendarList.list;
      const calListSpy = jest
        .spyOn(MockCalendarAdvancedService.CalendarList, 'list')
        .mockImplementation((opts?: any) => {
          lockStatesDuringIo.push({ op: 'CalendarList.list', hasLock: userLock.hasLock() });
          return origCalList.call(MockCalendarAdvancedService.CalendarList, opts);
        });

      const origEventsList = MockCalendarAdvancedService.Events.list;
      const eventsListSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation((calId: string, opts?: any) => {
          lockStatesDuringIo.push({ op: 'Events.list', hasLock: userLock.hasLock() });
          return origEventsList.call(MockCalendarAdvancedService.Events, calId, opts);
        });

      const origEventsGet = MockCalendarAdvancedService.Events.get;
      const eventsGetSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'get')
        .mockImplementation((calId: string, eventId: string) => {
          lockStatesDuringIo.push({ op: 'Events.get', hasLock: userLock.hasLock() });
          return origEventsGet.call(MockCalendarAdvancedService.Events, calId, eventId);
        });

      const origEventsPatch = MockCalendarAdvancedService.Events.patch;
      const eventsPatchSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'patch')
        .mockImplementation((patch: any, calId: string, eventId: string) => {
          lockStatesDuringIo.push({ op: 'Events.patch', hasLock: userLock.hasLock() });
          patchAttempt++;
          if (patchAttempt === 1) {
            throw new Error('429 Rate Limit Exceeded');
          }
          return origEventsPatch.call(MockCalendarAdvancedService.Events, patch, calId, eventId);
        });

      const sleepSpy = jest.spyOn(MockUtilities, 'sleep').mockImplementation(() => {
        lockStatesDuringIo.push({ op: 'Utilities.sleep', hasLock: userLock.hasLock() });
      });

      const origNewCardBuilder = MockCardService.newCardBuilder;
      const cardBuilderSpy = jest
        .spyOn(MockCardService, 'newCardBuilder')
        .mockImplementation(() => {
          lockStatesDuringIo.push({
            op: 'CardService.newCardBuilder',
            hasLock: userLock.hasLock(),
          });
          return origNewCardBuilder.call(MockCardService);
        });

      try {
        // 1. Manual sync
        const manualResp = AddOn.onSyncAllCelebrations({ parameters: { enrichEvents: 'true' } });
        expect(manualResp.type).toBe('ActionResponse');
        expect(userLock.hasLock()).toBe(false);
        expect(userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY)).toBeNull();

        // Reset event descriptions so weekly sync also performs get/patch/sleep
        MockCalendarAdvancedService.Events.get('primary', 'evt_lease_reg_1').description = '';
        patchAttempt = 0;

        // 2. Weekly sync
        const weeklySummary = AddOn.autoSyncWeeklyTrigger();
        expect(weeklySummary.newlyEnriched).toBeGreaterThanOrEqual(1);
        expect(userLock.hasLock()).toBe(false);
        expect(userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY)).toBeNull();

        // Every single I/O, sleep, and card-render callback must have observed hasLock() === false
        const opsSeen = new Set(lockStatesDuringIo.map((entry) => entry.op));
        expect(opsSeen.has('CalendarList.list')).toBe(true);
        expect(opsSeen.has('Events.list')).toBe(true);
        expect(opsSeen.has('Events.get')).toBe(true);
        expect(opsSeen.has('Events.patch')).toBe(true);
        expect(opsSeen.has('Utilities.sleep')).toBe(true);
        expect(opsSeen.has('CardService.newCardBuilder')).toBe(true);

        const heldDuringIo = lockStatesDuringIo.filter((entry) => entry.hasLock);
        expect(heldDuringIo).toEqual([]);
      } finally {
        calListSpy.mockRestore();
        eventsListSpy.mockRestore();
        eventsGetSpy.mockRestore();
        eventsPatchSpy.mockRestore();
        sleepSpy.mockRestore();
        cardBuilderSpy.mockRestore();
      }
    });

    it('rejects concurrent onSyncAllCelebrations and autoSyncWeeklyTrigger when an active AUTOGIFTER_SYNC_LEASE exists without invoking Calendar.Events.list', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const now = Date.now();
      const activeLease = {
        token: 'active_tok_123',
        owner: 'weekly',
        acquiredAt: now - 5000,
        expiresAt: now + 55000,
      };
      userProps.setProperty(AddOn.SYNC_LEASE_PROP_KEY, JSON.stringify(activeLease));

      const eventsListSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      try {
        const manualResp = AddOn.onSyncAllCelebrations({});
        expect(manualResp.type).toBe('ActionResponse');
        expect(manualResp.notification.text).toContain('already in progress');

        const weeklyResp = AddOn.autoSyncWeeklyTrigger();
        expect(weeklyResp).toEqual({ skippedDueToLock: true });

        expect(eventsListSpy).not.toHaveBeenCalled();

        // Active lease remains untouched
        const persisted = JSON.parse(userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY) || '{}');
        expect(persisted.token).toBe('active_tok_123');
        expect(MockLockService.getUserLock().hasLock()).toBe(false);
      } finally {
        eventsListSpy.mockRestore();
      }
    });

    it('reclaims expired AUTOGIFTER_SYNC_LEASE cleanly, keeps payload under 256 bytes without PII, and enforces token-matched lease release', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const now = Date.now();

      // 1. Seed an expired lease (simulating an abrupt Apps Script timeout)
      const expiredLease = {
        token: 'crashed_tok_old',
        owner: 'weekly',
        acquiredAt: now - 120000,
        expiresAt: now - 1000,
      };
      userProps.setProperty(AddOn.SYNC_LEASE_PROP_KEY, JSON.stringify(expiredLease));

      const d1 = futureDateStrings(5);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_reclaim_1',
        summary: "Hannah's Birthday 🎂",
        description: '',
        start: { date: d1.startDate },
        end: { date: d1.endDate },
      });
      AddOn.saveAutoEnrichOnSyncEnabled(true);

      let observedLeaseRaw: string | null = null;
      const origEventsList = MockCalendarAdvancedService.Events.list;
      const eventsListSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation((calId: string, opts?: any) => {
          observedLeaseRaw = userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY);
          return origEventsList.call(MockCalendarAdvancedService.Events, calId, opts);
        });

      try {
        const summary = AddOn.autoSyncWeeklyTrigger();
        expect(summary.newlyEnriched).toBe(1);
        expect(observedLeaseRaw).not.toBeNull();
        expect(Buffer.byteLength(observedLeaseRaw!, 'utf8')).toBeLessThan(256);
        expect(observedLeaseRaw).not.toContain('Hannah');
        expect(observedLeaseRaw).not.toContain('@');

        const parsedMidSync = JSON.parse(observedLeaseRaw!);
        expect(parsedMidSync.token).not.toBe('crashed_tok_old');
        expect(parsedMidSync.owner).toBe('weekly');
        expect(parsedMidSync.expiresAt).toBeGreaterThan(parsedMidSync.acquiredAt);

        // Normal exit deletes its own matching token
        expect(userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY)).toBeNull();
      } finally {
        eventsListSpy.mockRestore();
      }

      // 2. Token-guarded release: stale execution cannot delete a newer execution's lease
      const newerLease = AddOn.acquireSyncLease('manual', { waitMs: 1000, ttlMs: 60000 });
      expect(newerLease).not.toBe(false);
      expect(typeof (newerLease as any).token).toBe('string');

      const staleReleased = AddOn.releaseSyncLease({
        token: 'stale_wrong_token',
        owner: 'weekly',
      });
      expect(staleReleased).toBe(false);
      expect(userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY)).not.toBeNull();

      // Matching token deletes cleanly
      const ownerReleased = AddOn.releaseSyncLease(newerLease);
      expect(ownerReleased).toBe(true);
      expect(userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY)).toBeNull();
    });

    it('renews AUTOGIFTER_SYNC_LEASE heartbeat periodically during long autoSyncWeeklyTrigger runs without holding LockService during Calendar RPCs', () => {
      const userProps = MockPropertiesService.getUserProperties();
      const userLock = MockLockService.getUserLock();
      AddOn.saveAutoEnrichOnSyncEnabled(true);

      for (let i = 0; i < 4; i++) {
        const d = futureDateStrings(3 + i);
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_hb_${i}`,
          summary: `Friend${i}'s Birthday 🎂`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
      }

      let fakeNow = 1798800000000;
      const dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
      const observedExpiresAt: number[] = [];
      const origPatch = MockCalendarAdvancedService.Events.patch;
      const patchSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'patch')
        .mockImplementation((patch: any, calId: string, eventId: string) => {
          expect(userLock.hasLock()).toBe(false);
          const raw = userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY);
          if (raw) {
            observedExpiresAt.push(JSON.parse(raw).expiresAt);
          }
          const res = origPatch.call(MockCalendarAdvancedService.Events, patch, calId, eventId);
          // Advance simulated wall clock by 35 seconds per event (exceeding 30s renew interval)
          fakeNow += 35000;
          return res;
        });

      try {
        const summary = AddOn.autoSyncWeeklyTrigger();
        expect(summary.newlyEnriched).toBe(4);
        expect(observedExpiresAt).toHaveLength(4);
        // Each subsequent event after 35s should observe a renewed (higher) expiresAt
        expect(observedExpiresAt[1]).toBeGreaterThan(observedExpiresAt[0]);
        expect(observedExpiresAt[2]).toBeGreaterThan(observedExpiresAt[1]);
        expect(observedExpiresAt[3]).toBeGreaterThan(observedExpiresAt[2]);
        expect(userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY)).toBeNull();
        expect(userLock.hasLock()).toBe(false);
      } finally {
        patchSpy.mockRestore();
        dateNowSpy.mockRestore();
      }
    });

    it('benchmark: reduces LockService.getUserLock() hold duration during multi-calendar sync with retry backoffs and allows concurrent onSaveAddonSettings and recordGiftHistory with 0 lock timeouts', () => {
      const userLock = MockLockService.getUserLock();
      const userProps = MockPropertiesService.getUserProperties();
      AddOn.saveAutoEnrichOnSyncEnabled(true);
      AddOn.saveWeeklyAutoSyncEnabled(true);
      MockScriptApp.newTrigger('autoSyncWeeklyTrigger').timeBased().everyWeeks(1).create();

      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });
      MockCalendarAdvancedService.addCalendar({
        id: 'friends@group.calendar.google.com',
        summary: 'Friends Calendar',
        accessRole: 'owner',
        timeZone: 'America/New_York',
      });

      for (let i = 0; i < 3; i++) {
        const d = futureDateStrings(3 + i);
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_bench_p_${i}`,
          summary: `PrimaryFriend${i}'s Birthday 🎂`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
        MockCalendarAdvancedService.addEvent('friends@group.calendar.google.com', {
          id: `evt_bench_f_${i}`,
          summary: `SecondaryFriend${i}'s Birthday 🎂`,
          description: '',
          start: { date: d.startDate },
          end: { date: d.endDate },
        });
      }

      // Simulated virtual clock measuring lock hold time vs. total sync time
      let virtualClockMs = 1798800000000;
      const dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => virtualClockMs);

      const origTryLock = userLock.tryLock.bind(userLock);
      const origReleaseLock = userLock.releaseLock.bind(userLock);
      let lockAcquiredAt: number | null = null;
      let postFixLockHoldMs = 0;
      let postFixMaxSingleHoldMs = 0;
      let lockTimeouts = 0;

      const tryLockSpy = jest.spyOn(userLock, 'tryLock').mockImplementation((timeoutMs: number) => {
        const ok = origTryLock(timeoutMs);
        if (ok) {
          lockAcquiredAt = virtualClockMs;
          // Model brief critical-section work (2 ms per short lock section)
          virtualClockMs += 2;
        } else {
          lockTimeouts++;
        }
        return ok;
      });

      const releaseLockSpy = jest.spyOn(userLock, 'releaseLock').mockImplementation(() => {
        if (lockAcquiredAt !== null) {
          const held = virtualClockMs - lockAcquiredAt;
          postFixLockHoldMs += held;
          if (held > postFixMaxSingleHoldMs) {
            postFixMaxSingleHoldMs = held;
          }
          lockAcquiredAt = null;
        }
        origReleaseLock();
      });

      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      let foregroundRanDuringSleep = false;
      let foregroundRanDuringPatch = false;
      let settingsSaveResponse: any = null;
      let giftRecordResult: any = null;

      // Inject 2 transient 429 failures to exercise Utilities.sleep retry backoffs
      let patchCallIndex = 0;
      const origEventsList = MockCalendarAdvancedService.Events.list;
      const eventsListSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'list')
        .mockImplementation((calId: string, opts?: any) => {
          virtualClockMs += 150; // Simulate 150ms Calendar API RPC latency
          return origEventsList.call(MockCalendarAdvancedService.Events, calId, opts);
        });

      const origEventsPatch = MockCalendarAdvancedService.Events.patch;
      const eventsPatchSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'patch')
        .mockImplementation((patch: any, calId: string, eventId: string) => {
          virtualClockMs += 120; // Simulate 120ms Calendar API RPC latency
          patchCallIndex++;
          if (patchCallIndex === 1 || patchCallIndex === 4) {
            throw new Error('429 Rate Limit Exceeded');
          }
          if (!foregroundRanDuringPatch && patchCallIndex === 3) {
            foregroundRanDuringPatch = true;
            // Foreground Gift Tracker write mid-sync
            giftRecordResult = Observability.recordGiftHistory({
              eventId: 'evt_fg_gift_1',
              calendarId: 'primary',
              recipientName: 'Jordan',
              celebrationType: 'birthday',
              eventDate: '2027-02-14',
              giftName: 'Orchid Arrangement',
              brand: 'FloristOne',
            });
          }
          return origEventsPatch.call(MockCalendarAdvancedService.Events, patch, calId, eventId);
        });

      const sleepSpy = jest.spyOn(MockUtilities, 'sleep').mockImplementation((ms: number) => {
        virtualClockMs += ms; // Simulate retry backoff sleep duration
        if (!foregroundRanDuringSleep) {
          foregroundRanDuringSleep = true;
          // Foreground settings save disabling weekly auto-sync during sync retry backoff
          settingsSaveResponse = AddOn.onSaveAddonSettings({
            formInputs: {
              reminders: ['7', '3'],
              alertHour: ['11'],
              reminderChannel: ['popup'],
              enableReminders: ['true'],
              weeklyAutoSync: ['false'],
            },
          });
        }
      });

      try {
        const syncStart = virtualClockMs;
        const summary = AddOn.autoSyncWeeklyTrigger();
        const totalSyncDurationMs = virtualClockMs - syncStart;

        // Baseline model: prior coarse lock held LockService.getUserLock() for the entire sync duration
        const baselineLockHoldMs = totalSyncDurationMs;

        expect(summary.newlyEnriched).toBe(6);
        expect(foregroundRanDuringSleep).toBe(true);
        expect(foregroundRanDuringPatch).toBe(true);

        // Lock hold duration drops from 100% of sync duration to brief critical sections
        expect(baselineLockHoldMs).toBeGreaterThan(1000);
        expect(postFixLockHoldMs).toBeLessThan(baselineLockHoldMs * 0.1);
        expect(postFixMaxSingleHoldMs).toBeLessThanOrEqual(10);

        // Zero lock timeouts, zero deferred trigger removals, zero unlocked Observability warnings
        expect(lockTimeouts).toBe(0);
        expect(settingsSaveResponse).toBeDefined();
        expect(settingsSaveResponse.notification.text).toContain('Settings saved');
        expect(settingsSaveResponse.notification.text).not.toContain(
          'trigger removal was deferred'
        );
        expect(MockScriptApp.getProjectTriggers()).toHaveLength(0);

        expect(giftRecordResult).not.toBeNull();
        expect(Observability.getGiftHistory()).toHaveLength(1);
        const unlockedFallbackWarnings = warnSpy.mock.calls.filter((call) =>
          String(call[0]).includes('proceeding without lock')
        );
        expect(unlockedFallbackWarnings).toHaveLength(0);

        expect(userLock.hasLock()).toBe(false);
        expect(userProps.getProperty(AddOn.SYNC_LEASE_PROP_KEY)).toBeNull();
      } finally {
        eventsListSpy.mockRestore();
        eventsPatchSpy.mockRestore();
        sleepSpy.mockRestore();
        tryLockSpy.mockRestore();
        releaseLockSpy.mockRestore();
        warnSpy.mockRestore();
        dateNowSpy.mockRestore();
      }
    });

    it('SnapshotBatchContext.flush acquires and releases LockService.getUserLock() around its own UserProperties write section and defers cleanly on lock contention', () => {
      const userLock = MockLockService.getUserLock();
      const batch = new AddOn.SnapshotBatchContext(null);
      batch.stageSnapshot('primary', 'evt_snap_lock_1', {
        originalDescription: 'Original notes',
        originalReminders: { useDefault: true },
      });

      // Contention defers cleanly without writing unlocked
      userLock.setLocked(true);
      const deferred = batch.flush();
      expect(deferred).toEqual({ flushedCount: 0, evictedCount: 0, skippedDueToLock: true });
      expect(AddOn.getEnrichmentSnapshot('primary', 'evt_snap_lock_1')).toBeNull();

      // Once lock is available, flush writes inside a short lock section and releases it
      userLock.reset();
      const flushed = batch.flush();
      expect(flushed.flushedCount).toBe(1);
      expect(userLock.tryLockCalls).toBe(1);
      expect(userLock.releaseLockCalls).toBe(1);
      expect(userLock.hasLock()).toBe(false);
      expect(AddOn.getEnrichmentSnapshot('primary', 'evt_snap_lock_1')).not.toBeNull();
    });
  });

  describe('Cross-surface attribution & delivery prefill hardening', () => {
    it('replaces stale sub_id, delivery_date, and zip on GAS reorder links using upcoming celebration date and saved recipient profile zip', () => {
      AddOn.saveGasRecipientProfile('Elena Vance', { deliveryZip: '90210' });
      const userProps = MockPropertiesService.getUserProperties().getProperties();

      const reorderUrl = AddOn.buildGasGiftReorderUrl(
        {
          recipientName: 'Elena Vance',
          celebrationType: 'birthday',
          eventDate: '2026-05-10',
          giftCode: 'B07',
          reorderUrl:
            'https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209&sub_id=gas_addon__birthday__slot1&delivery_date=2026-05-10&zip=10001',
        },
        AutoGifterCore,
        {
          affiliateId: '2026097209',
          userProps,
          now: new Date('2027-01-15T12:00:00Z'),
        }
      );

      const parsed = new URL(reorderUrl);
      expect(parsed.searchParams.get('dcode')).toBe('B07');
      expect(parsed.searchParams.get('sub_id')).toBe('gas_addon__birthday__reorder');
      expect(parsed.searchParams.get('delivery_date')).toBe('2027-05-10');
      expect(parsed.searchParams.get('zip')).toBe('90210');
    });

    it('emits gas_cal_desc with delivery_date and recipient deliveryZip when enriching calendar events', () => {
      AddOn.saveGasRecipientProfile('Clara', { deliveryZip: '94107' });

      const event = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_clara_bday_zip',
        summary: "Clara's Birthday 🎂",
        description: '',
        start: { date: '2027-08-20' },
        end: { date: '2027-08-21' },
      });

      AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_clara_bday_zip' },
      });

      expect(event.description).toContain('sub_id=gas_cal_desc__birthday__slot1');
      expect(event.description).toContain('delivery_date=2027-08-20');
      expect(event.description).toContain('zip=94107');
    });
  });
});
