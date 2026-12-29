import fs from 'fs';
import path from 'path';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
  MockScriptApp,
  MockLockService,
  MockSession,
} from './mocks/GasMocks';

// Setup GAS globals before requiring GAS source modules
setupGasGlobals();

const AutoGifterCore = require('../CoreEngine');
const Observability = require('../Observability');
const BatchSyncHelper = require('../BatchSyncHelper');
const AddOn = require('../AddOn');
const WebApp = require('../WebApp');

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
          'https://yearly.click/',
        ])
      );
      expect(manifest.addOns.common.universalActions).toEqual(
        expect.arrayContaining([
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

      // Web App must be locked down to MYSELF + USER_ACCESSING
      expect(manifest.webapp).toEqual({
        access: 'MYSELF',
        executeAs: 'USER_ACCESSING',
      });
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
      const addBtn = actionBtnSet.buttons.find((b: any) =>
        b.text.includes('Add Yearly Reminders & Gift Links')
      );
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
      expect(refreshedBtnSet.buttons.some((b: any) => b.text.includes('Remove Gift Links'))).toBe(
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
      const floristButtons = floristSection.widgets.filter((w: any) => w.type === 'ButtonSet');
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

    it('uses thumbnailImage in buildCelebrationCard and falls back to detailImage when thumbnailImage is absent', () => {
      const bestsellers = AutoGifterCore.getBestsellers('birthday', 5);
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
      expect(imageWidgets.length).toBe(bestsellers.length);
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

    it('renders unique bouquet-specific FloristOne order button labels in buildCelebrationCard for birthday and anniversary occasions', () => {
      (['birthday', 'anniversary'] as const).forEach((occasion) => {
        const bestsellers = AutoGifterCore.getBestsellers(occasion, 5);
        expect(bestsellers).toHaveLength(5);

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
        expect(buttonSets).toHaveLength(5);

        const labels = buttonSets.map((bs: any) => bs.buttons[0].text);
        expect(new Set(labels).size).toBe(5);

        labels.forEach((label: string, idx: number) => {
          const item = bestsellers[idx];
          expect(label).toBe(
            AutoGifterCore.formatFloristOneOrderLabel(item, { includeEmoji: true })
          );
          expect(label).toContain(item.name);
          expect(label).toContain(`$${item.price.toFixed(2)}`);
        });
      });
    });

    it('falls back safely in buildCelebrationCard when core.formatFloristOneOrderLabel or item fields are missing', () => {
      const sample = AutoGifterCore.getBestsellers('birthday', 1)[0];
      const fallbackCore = {
        ...AutoGifterCore,
        formatFloristOneOrderLabel: undefined,
        getBestsellers: () => [
          { ...sample, name: 'Pink Posh Bouquet', price: 89.95 },
          { ...sample, id: 'B99', name: 'Name Only Bouquet', price: undefined },
          { ...sample, id: 'B98', name: '', price: 65 },
          { ...sample, id: 'B97', name: '', price: undefined },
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
        '🛒 Order on FloristOne: Pink Posh Bouquet ($89.95)',
        '🛒 Order on FloristOne: Name Only Bouquet',
        '🛒 Order on FloristOne ($65.00)',
        '🛒 Order on FloristOne',
      ]);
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

      // No gift sections rendered
      const giftSection = card.sections.find((s: any) => s.header === 'Gift Card Options');
      expect(giftSection).toBeUndefined();
    });

    it('renders clean fallback card when event id is missing or not found', () => {
      const card = AddOn.onCalendarEventOpen(null);
      expect(card.type).toBe('Card');
      expect(card.sections[0].widgets[0].text).toBe('Notice');

      const card2 = AddOn.onCalendarEventOpen({ calendar: { id: 'non_existent' } });
      expect(card2.type).toBe('Card');
      expect(card2.sections[0].widgets[0].bottomLabel).toContain('not be found');
    });

    it('renders homepage card on onCalendarHomepage', () => {
      const card = AddOn.onCalendarHomepage({});
      expect(card.type).toBe('Card');
      expect(card.header.title).toMatch(/Auto-Gifter|Yearly/);
      expect(card.sections[0].header).toBe('Ready to Celebrate');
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

      const resp = AddOn.onSyncAllCelebrations({});
      expect(resp.type).toBe('ActionResponse');
      expect(resp.navigation).toBeDefined();
      const card = resp.navigation.pushCard;
      expect(card.type).toBe('Card');
      expect(card.header.subtitle).toBe('Calendar Sync Complete');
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

      AddOn.autoSyncWeeklyTrigger();
      expect(evt.description).toContain('FloristOne Flower Delivery');
      expect(evt.reminders?.overrides?.length).toBe(2);
    });

    it('handles action callbacks onRegenerateGreeting, onManualMarkSent, and onSaveAddonSettings', () => {
      const regResp = AddOn.onRegenerateGreeting({
        parameters: { recipientName: 'Sarah', celebrationType: 'birthday' },
      });
      expect(regResp.type).toBe('ActionResponse');
      expect(regResp.notification.text).toContain('greeting');

      const markResp = AddOn.onManualMarkSent({
        parameters: { eventId: 'evt_sarah_1', recipientName: 'Sarah', celebrationType: 'birthday' },
      });
      expect(markResp.type).toBe('ActionResponse');
      expect(markResp.notification.text).toContain('Sarah');

      const saveResp = AddOn.onSaveAddonSettings({
        formInputs: { reminders: ['14', '3'] },
      });
      expect(saveResp.type).toBe('ActionResponse');
      expect(MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')).toBe(
        '[14,3]'
      );
    });
  });

  // =========================================================================
  // 3. Headless Web App JSON API (WebApp.js)
  // =========================================================================
  describe('3. Headless Web App JSON API (WebApp.js)', () => {
    const createTestToken = () => `ephemeral-${Date.now()}-secret`;

    it('doGet(?action=ping) returns service status without requiring a token', () => {
      const resp = WebApp.doGet({ parameter: { action: 'ping' } });
      expect(resp.getMimeType()).toBe('application/json');
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('ok');
      expect(data.service).toBe('Yearly GAS Backend');
      expect(data.version).toBe('1.0.7');
      expect(data.timestamp).toBeDefined();
    });

    it('doGet(?action=catalog) returns verified affiliate gift brands with chips when real credentials are configured', () => {
      // Without real credentials, zero unverified placeholder gift card brands are returned
      const defaultResp = WebApp.doGet({ parameter: { action: 'catalog' } });
      const defaultData = JSON.parse(defaultResp.getContent());
      expect(defaultData.status).toBe('ok');
      expect(defaultData.catalog).toEqual([]);

      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      try {
        const resp = WebApp.doGet({ parameter: { action: 'catalog' } });
        const data = JSON.parse(resp.getContent());
        expect(data.status).toBe('ok');
        expect(Array.isArray(data.catalog)).toBe(true);
        expect(data.catalog.length).toBe(2);

        const brandIds = data.catalog.map((b: any) => b.id);
        expect(brandIds).toContain('giftcards_com');
        expect(brandIds).toContain('amazon_egift');
        expect(brandIds).not.toContain('starbucks_egift');
        expect(brandIds).not.toContain('doordash_egift');
        expect(brandIds).not.toContain('target_egift');

        data.catalog.forEach((brand: any) => {
          expect(brand.supportedAmounts).toEqual([15, 25, 50, 100]);
          expect(brand.affiliateUrlTemplate).toContain('{affiliateId}');
          expect(brand.affiliateUrlTemplate.startsWith('https://')).toBe(true);
        });
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });

    it('renders FloristOne ahead of tiered digital gift card section when real credentials are configured for non-US/CA locales', () => {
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
        // Section 2 is FloristOne; Section 3 is Global Digital Gift Cards
        expect(card.sections[0].header).toContain('Calendar Reminders & Gift Links');
        expect(card.sections[1].header).toContain('Suggested Greeting');
        expect(card.sections[2].header).toContain('US & Canada Only');
        expect(card.sections[3].header).toContain('Global Digital Gift Cards');

        const gcButtonSets = card.sections[3].widgets.filter((w: any) => w.type === 'ButtonSet');
        expect(gcButtonSets.length).toBe(2);
        gcButtonSets.forEach((bs: any) => {
          expect(bs.buttons.length).toBe(4); // $15, $25, $50, $100
          bs.buttons.forEach((btn: any) => {
            const url = btn.openLink.url;
            expect(url.startsWith('https://')).toBe(true);
            expect(url).toContain('utm_campaign=gas_addon');
            expect(url).not.toContain('autogifter-20');
          });
        });

        // Zero writes on open; user explicitly clicks Add Gift Links & Reminders
        expect(event.description).toBe('Bring birthday cake!');
        AddOn.onEnrichCalendarEvent({
          parameters: { calendarId: 'primary', eventId: 'evt_intl_bday' },
          commonEventObject: { userLocale: 'en-GB' },
        });

        // Enriched description preserves user notes and prioritizes global gift cards
        const desc = event.description || '';
        expect(desc.startsWith('Bring birthday cake!')).toBe(true);
        expect(desc).toContain('🌍 Global Digital Gift Cards');
        expect(desc).toContain('https://www.giftcards.com/');
        expect(desc.indexOf('🌍 Global Digital Gift Cards')).toBeLessThan(
          desc.indexOf('🌸 FloristOne Flower Delivery')
        );
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }
    });

    it('fails closed when AUTOGIFTER_API_TOKEN is unset for all privileged doGet and doPost actions', () => {
      const futureDate = new Date(Date.now() + 3 * 86400000);
      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_unconfigured',
        summary: "Claire's Birthday 🎂",
        start: { dateTime: futureDate.toISOString() },
        end: { dateTime: new Date(futureDate.getTime() + 3600000).toISOString() },
      });

      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      const setPropSpy = jest.spyOn(MockPropertiesService.getUserProperties(), 'setProperty');

      try {
        const privilegedGetActions = [
          { action: 'events', days: '14' },
          { action: 'get_settings' },
          { action: 'save_settings', reminders: '[1,2]' },
          { action: 'sync_all', days: '30' },
        ];

        for (const params of privilegedGetActions) {
          const resp = WebApp.doGet({ parameter: params });
          const data = JSON.parse(resp.getContent());
          expect(data.status).toBe('error');
          expect(data.error).toMatch(/Unauthorized/i);
        }

        const privilegedPostPayloads = [
          { action: 'telemetry', logs: [{ severity: 'INFO', message: 'hi' }] },
          { action: 'test_alert', url: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=1' },
          { action: 'save_settings', reminders: [1, 2] },
          { action: 'sync_all', days: 30 },
          { action: 'log_gift', eventId: 'evt_post_1', recipientName: 'Alice' },
        ];

        for (const payload of privilegedPostPayloads) {
          const resp = WebApp.doPost({
            postData: { contents: JSON.stringify(payload) },
          });
          const data = JSON.parse(resp.getContent());
          expect(data.status).toBe('error');
          expect(data.error).toMatch(/Unauthorized/i);
        }

        expect(listSpy).not.toHaveBeenCalled();
        expect(patchSpy).not.toHaveBeenCalled();
        expect(setPropSpy).not.toHaveBeenCalled();
        expect(evt.description).toBeUndefined();
      } finally {
        listSpy.mockRestore();
        patchSpy.mockRestore();
        setPropSpy.mockRestore();
      }
    });

    it('rejects missing or wrong tokens without leaking the configured secret or mutating state', () => {
      const secret = createTestToken();
      MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_API_TOKEN', secret);

      const badGet = WebApp.doGet({
        parameter: { action: 'events', days: '14', token: 'wrong-token' },
      });
      const badGetData = JSON.parse(badGet.getContent());
      expect(badGetData.status).toBe('error');
      expect(badGetData.error).toMatch(/Unauthorized/i);
      expect(badGet.getContent()).not.toContain(secret);

      // Query-string token on doPost must NOT authenticate a POST request
      const queryTokenPost = WebApp.doPost({
        parameter: { token: secret },
        postData: { contents: JSON.stringify({ action: 'save_settings', reminders: [1, 2] }) },
      });
      const queryTokenPostData = JSON.parse(queryTokenPost.getContent());
      expect(queryTokenPostData.status).toBe('error');
      expect(queryTokenPostData.error).toMatch(/Unauthorized/i);
      expect(
        MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')
      ).toBeNull();
    });

    it('rejects state-changing actions over doGet even with a valid token (405 Method Not Allowed)', () => {
      const secret = createTestToken();
      MockPropertiesService.getUserProperties().setProperty('AUTOGIFTER_API_TOKEN', secret);

      for (const action of ['save_settings', 'sync_all']) {
        const resp = WebApp.doGet({ parameter: { action, token: secret, reminders: '[1,2]' } });
        const data = JSON.parse(resp.getContent());
        expect(data.status).toBe('error');
        expect(data.error).toMatch(/POST/i);
      }
      expect(
        MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')
      ).toBeNull();
    });

    it('doGet(?action=events&days=14&token=...) scans calendar via Calendar.Events.list and returns upcoming celebrations', () => {
      const secret = createTestToken();
      MockPropertiesService.getUserProperties().setProperty('AUTOGIFTER_API_TOKEN', secret);
      const bday = new Date(Date.now() + 3 * 86400000);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_claire',
        summary: "Claire's Birthday 🎂",
        start: { dateTime: bday.toISOString() },
        end: { dateTime: new Date(bday.getTime() + 3600000).toISOString() },
      });

      const resp = WebApp.doGet({ parameter: { action: 'events', days: '14', token: secret } });
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('ok');
      expect(data.days).toBe(14);
      expect(data.count).toBeGreaterThanOrEqual(1);

      const event = data.events.find((e: any) => e.recipientName === 'Claire');
      expect(event).toBeDefined();
      expect(event.celebrationType).toBe('birthday');
      expect(event.suggestedGreeting).toContain('Claire');
      expect(event.bestsellers.length).toBeGreaterThanOrEqual(1);
      expect(event.bestsellers[0].cartUrl).toContain('floristone.com/cart.cfm');
    });

    it('doPost(action=sync_all) with valid token batch enriches all upcoming celebrations', () => {
      const secret = createTestToken();
      MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_API_TOKEN', secret);

      const futureDate = new Date(Date.now() + 5 * 86400000);
      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sync_web',
        summary: "Emma's Birthday 🎂",
        start: { dateTime: futureDate.toISOString() },
        end: { dateTime: new Date(futureDate.getTime() + 3600000).toISOString() },
      });

      const resp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'sync_all',
            days: 90,
            reminders: [14, 3],
            token: secret,
          }),
        },
      });
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('ok');
      expect(data.sync).toBeDefined();
      expect(data.sync.scanned).toBeGreaterThanOrEqual(1);
      expect(data.sync.enriched).toBeGreaterThanOrEqual(1);
      expect(evt.description).toContain('FloristOne Flower Delivery');
      expect(MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')).toBe(
        '[14,3]'
      );
    });

    it('doPost(action=save_settings) and doGet(?action=get_settings) work with valid token', () => {
      const secret = createTestToken();
      MockPropertiesService.getUserProperties().setProperty('AUTOGIFTER_API_TOKEN', secret);

      const saveResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'save_settings',
            reminders: [14, 7, 1],
            token: secret,
          }),
        },
      });
      const saveData = JSON.parse(saveResp.getContent());
      expect(saveData.status).toBe('ok');
      expect(saveData.saved).toBe(true);
      expect(saveData.reminders).toEqual([14, 7, 1]);

      const getResp = WebApp.doGet({ parameter: { action: 'get_settings', token: secret } });
      const getData = JSON.parse(getResp.getContent());
      expect(getData.status).toBe('ok');
      expect(getData.reminders).toEqual([14, 7, 1]);
    });

    it('returns standard unknown-action error for retired Sheets actions (log_gift, history, health_logs)', () => {
      const secret = createTestToken();
      MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_API_TOKEN', secret);

      for (const retiredAction of ['log_gift', 'history', 'health_logs']) {
        const getResp = WebApp.doGet({ parameter: { action: retiredAction, token: secret } });
        const getData = JSON.parse(getResp.getContent());
        expect(getData.status).toBe('error');
        expect(getData.error).toContain('Unknown action: ' + retiredAction);

        const postResp = WebApp.doPost({
          postData: {
            contents: JSON.stringify({
              action: retiredAction,
              eventId: 'evt_retired',
              recipientName: 'Sophia',
              token: secret,
            }),
          },
        });
        const postData = JSON.parse(postResp.getContent());
        expect(postData.status).toBe('error');
        expect(postData.error).toContain('Unsupported POST action: ' + retiredAction);
      }
    });

    it('returns error for unknown actions', () => {
      const resp = WebApp.doGet({ parameter: { action: 'invalid_action' } });
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('error');
      expect(data.error).toContain('Unknown action');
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

    it('tags AddOn sidebar order/browse links with gas_addon sub_id, cal_desc on event descriptions, and honors configured floristAffiliateId', () => {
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

      // Enriched calendar description should use cal_desc surface + configured affiliateId over HTTPS
      expect(event.description).not.toContain('http://www.floristone.com');
      expect(event.description).toContain('affiliateid=88776655');
      expect(event.description).toContain('sub_id=cal_desc__anniversary__slot1');
      expect(event.description).toContain('sub_id=cal_desc__anniversary__browse');

      // Sidebar bouquet order buttons should use gas_addon surface + slot index
      const floristSection = card.sections.find(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      expect(floristSection).toBeDefined();
      const orderBtnSets = floristSection.widgets.filter((w: any) => w.type === 'ButtonSet');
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
      expect(userLock.tryLockCalls).toBe(1);
      expect(userLock.releaseLockCalls).toBe(1);
      expect(userLock.hasLock()).toBe(false);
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
        const result = AddOn.autoSyncWeeklyTrigger();

        // Lock acquired and released
        const userLock = MockLockService.getUserLock();
        expect(userLock.tryLockCalls).toBe(1);
        expect(userLock.releaseLockCalls).toBe(1);
        expect(userLock.hasLock()).toBe(false);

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

    it('WebApp.getUpcomingCelebrations builds real WhatsApp share URLs and emailShareUrl', () => {
      const bday = new Date(Date.now() + 2 * 86400000);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_webapp_share',
        summary: "Elena's Birthday 🎂",
        start: { dateTime: bday.toISOString() },
        end: { dateTime: new Date(bday.getTime() + 3600000).toISOString() },
      });

      const celebrations = WebApp.getUpcomingCelebrations(14);
      expect(celebrations.length).toBe(1);
      const item = celebrations[0];
      expect(item.whatsAppUrl.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
      expect(decodeURIComponent(item.whatsAppUrl)).toContain('Elena');
      expect(item.whatsAppUrl).not.toBe(item.giftUrl);
      expect(item.emailShareUrl.startsWith('mailto:?subject=')).toBe(true);
      expect(decodeURIComponent(item.emailShareUrl)).toContain('Elena');
    });
  });

  // =========================================================================
  // 6. WebApp Active-User Session Guard, Timezone-Aware Reminders & Trigger TZ
  // =========================================================================
  describe('6. WebApp Active-User Session Guard, Timezone-Aware Reminders & Trigger TZ', () => {
    it('rejects doGet and doPost with 401 when no active authenticated user session exists and performs zero mutations', () => {
      const secret = 'valid-token-should-not-bypass-session-guard';
      MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_API_TOKEN', secret);
      MockSession.setAnonymous();

      const listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      const setPropSpy = jest.spyOn(MockPropertiesService.getUserProperties(), 'setProperty');

      try {
        const getPing = WebApp.doGet({ parameter: { action: 'ping' } });
        const getPingData = JSON.parse(getPing.getContent());
        expect(getPingData.status).toBe('error');
        expect(getPingData.code).toBe(401);
        expect(getPingData.error).toMatch(/Unauthorized/i);

        const getEvents = WebApp.doGet({
          parameter: { action: 'events', days: '14', token: secret },
        });
        const getEventsData = JSON.parse(getEvents.getContent());
        expect(getEventsData.status).toBe('error');
        expect(getEventsData.code).toBe(401);

        const postSave = WebApp.doPost({
          postData: {
            contents: JSON.stringify({ action: 'save_settings', reminders: [1, 2], token: secret }),
          },
        });
        const postSaveData = JSON.parse(postSave.getContent());
        expect(postSaveData.status).toBe('error');
        expect(postSaveData.code).toBe(401);

        expect(listSpy).not.toHaveBeenCalled();
        expect(setPropSpy).not.toHaveBeenCalled();
      } finally {
        listSpy.mockRestore();
        setPropSpy.mockRestore();
      }
    });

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
      expect(WebApp.getReminderMinutesFor11Am(timedEvent, 1)).toBe(1620);
      // 7 days before at 11:00 AM EDT = 7*1440 + 840 - 660 = 10260 mins
      expect(AddOn.getReminderMinutesFor11Am(timedEvent, 7)).toBe(10260);
      expect(WebApp.getReminderMinutesFor11Am(timedEvent, 7)).toBe(10260);

      // Positive UTC offset: Asia/Tokyo
      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'Asia/Tokyo',
      });
      expect(AddOn.getReminderMinutesFor11Am(timedEvent, 1)).toBe(960);
      expect(WebApp.getReminderMinutesFor11Am(timedEvent, 1)).toBe(960);
      // 3 days before at 11:00 AM JST = 3*1440 + 180 - 660 = 3840 mins
      expect(AddOn.getReminderMinutesFor11Am(timedEvent, 3)).toBe(3840);
      expect(WebApp.getReminderMinutesFor11Am(timedEvent, 3)).toBe(3840);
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

    it('persists empty reminders [] when all checkboxes are unchecked, shows re-sync guidance, renders all checkboxes unchecked on reopen, and omits reminders from PATCH', () => {
      const saveResp = AddOn.onSaveAddonSettings({
        formInputs: {},
      });
      expect(saveResp.notification.text).toContain('Reminders turned off');
      expect(saveResp.notification.text).toMatch(/re-sync/i);
      expect(AddOn.getUserReminderSettings()).toEqual([]);
      expect(MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')).toBe(
        '[]'
      );

      // Reopening settings must render all reminder checkboxes unchecked + Sync All Celebrations button
      const settingsSection = AddOn.createReminderSettingsSection().build();
      const remindersInput = settingsSection.widgets.find((w: any) => w.fieldName === 'reminders');
      expect(remindersInput).toBeDefined();
      expect(remindersInput.items).toHaveLength(4);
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
            b.text.includes('Sync All Celebrations') &&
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
      // Existing reminder must remain untouched when user turned reminders off
      expect(evt.reminders).toEqual(existingReminders);
    });

    it('onRemoveYearlyLinks strips only the Yearly marker block, preserves user notes and reminders, and refreshes the card back to unenriched', () => {
      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_remove_links',
        summary: "Sam's Birthday 🎂",
        description: 'Bring balloons and vegan cupcakes!',
        start: { date: '2026-12-01' },
        end: { date: '2026-12-02' },
        reminders: {
          useDefault: false,
          overrides: [{ method: 'email', minutes: 60 }],
        },
      });

      AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_remove_links' },
      });
      expect(evt.description).toContain('autogifter:start');
      const remindersAfterEnrich = JSON.parse(JSON.stringify(evt.reminders));

      const removeResp = AddOn.onRemoveYearlyLinks({
        parameters: { calendarId: 'primary', eventId: 'evt_remove_links' },
      });
      expect(removeResp.type).toBe('ActionResponse');
      expect(removeResp.notification.text).toMatch(/removed/i);
      expect(removeResp.navigation).not.toBeNull();
      expect(removeResp.navigation.updateCard.sections[0].widgets[0].text).toContain(
        'Not yet added to this event'
      );
      expect(evt.description).toBe('Bring balloons and vegan cupcakes!');
      expect(evt.description).not.toContain('autogifter:start');
      expect(evt.reminders).toEqual(remindersAfterEnrich);
    });

    it('WebApp save_settings preserves [] reminders and syncAllCelebrations merges reminders additively without bridging read-only calendars', () => {
      const secret = `ephemeral-webapp-${Date.now()}`;
      MockPropertiesService.getScriptProperties().setProperty('AUTOGIFTER_API_TOKEN', secret);

      const future = new Date(Date.now() + 4 * 86400000);
      const yyyy = future.getFullYear();
      const mm = String(future.getMonth() + 1).padStart(2, '0');
      const dd = String(future.getDate()).padStart(2, '0');
      const nextDay = new Date(yyyy, future.getMonth(), future.getDate() + 1);
      const endStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;

      // Save empty reminders via WebApp API
      const saveEmptyResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({ action: 'save_settings', token: secret, reminders: [] }),
        },
      });
      const saveEmptyData = JSON.parse(saveEmptyResp.getContent());
      expect(saveEmptyData.status).toBe('ok');
      expect(saveEmptyData.reminders).toEqual([]);
      expect(WebApp.getUserReminderSettings()).toEqual([]);

      // Restore [7] and verify additive merge + no silent read-only bridging
      WebApp.doPost({
        postData: {
          contents: JSON.stringify({ action: 'save_settings', token: secret, reminders: [7] }),
        },
      });

      const primaryEvt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_web_merge',
        summary: "Elena's Birthday 🎂",
        description: 'Dinner at 7pm',
        start: { date: `${yyyy}-${mm}-${dd}` },
        end: { date: endStr },
        reminders: {
          useDefault: false,
          overrides: [{ method: 'email', minutes: 30 }],
        },
      });

      MockCalendarAdvancedService.addCalendar({
        id: 'en.usa#holiday@group.v.calendar.google.com',
        summary: 'US Holidays',
        accessRole: 'reader',
      });
      MockCalendarAdvancedService.addEvent('en.usa#holiday@group.v.calendar.google.com', {
        id: 'evt_web_ro_holiday',
        summary: "Mother's Day",
        start: { date: `${yyyy}-${mm}-${dd}` },
        end: { date: endStr },
      });

      WebApp.syncAllCelebrations(14);

      expect(primaryEvt.reminders).toEqual({
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 30 },
          { method: 'popup', minutes: (7 * 24 - 11) * 60 },
        ],
      });
      // Read-only holiday event must NOT be silently bridged to primary calendar
      const allPrimary = MockCalendarAdvancedService.getEventsForCalendar('primary');
      expect(allPrimary.some((e) => e.summary.includes("Mother's Day"))).toBe(false);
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

      // Discloses default 30-day window and batch limit
      const introWidget = readySection.widgets[0];
      expect(introWidget.bottomLabel).toContain('30 days');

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
        expect.objectContaining({ value: '30', selected: true }),
        expect.objectContaining({ value: '90', selected: false }),
        expect.objectContaining({ value: '365', selected: false }),
      ]);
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

      // Batch 1: initial sync via pushCard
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

    it('skips applyPopupReminders and Calendar.Events.patch for read-only holiday/contacts events and reports Failed status without hanging Sync Next Batch', () => {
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
        const resp = AddOn.onSyncAllCelebrations({});
        expect(patchSpy).not.toHaveBeenCalled();

        const card = resp.navigation.pushCard;
        expect(card.sections[0].widgets[0].bottomLabel).toContain('Failed: 1');
        expect(card.sections[0].widgets[0].bottomLabel).not.toContain('Pending:');

        // Sync Next Batch must not appear for read-only failures
        const navBtnSet = card.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
        expect(navBtnSet.buttons.some((b: any) => b.text.includes('Sync Next Batch'))).toBe(false);

        const row = card.sections[1].widgets[0];
        expect(row.bottomLabel).toContain('Failed');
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

      // Clicking Back to Home returns popToRoot navigation
      const backResp = AddOn.onBackToHome({});
      expect(backResp.type).toBe('ActionResponse');
      expect(backResp.navigation.popToRoot).toBe(true);
    });

    it('respects 90-day and 365-day scan windows selected from the homepage dropdown', () => {
      const d60 = futureDateStrings(60);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_60d_bday',
        summary: "Noah's Birthday 🎂",
        start: { date: d60.startDate },
        end: { date: d60.endDate },
      });

      // Default 30-day window does not include event 60 days out
      const resp30 = AddOn.onSyncAllCelebrations({});
      expect(resp30.navigation.pushCard.sections[0].header).toBe('Sync Results (Next 30 Days)');
      expect(resp30.navigation.pushCard.sections).toHaveLength(1);

      // 90-day window includes event 60 days out
      const resp90 = AddOn.onSyncAllCelebrations({
        formInputs: { syncWindowDays: ['90'] },
      });
      expect(resp90.navigation.pushCard.sections[0].header).toBe('Sync Results (Next 90 Days)');
      expect(resp90.navigation.pushCard.sections[1].widgets).toHaveLength(1);
      expect(resp90.navigation.pushCard.sections[1].widgets[0].text).toContain("Noah's Birthday");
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

        // Single user lock acquisition/release preserved
        expect(userLock.tryLockCalls).toBe(1);
        expect(userLock.releaseLockCalls).toBe(1);
        expect(userLock.hasLock()).toBe(false);
      } finally {
        deleteSpy.mockRestore();
      }
    });

    it('onCalendarEventOpen catches OAuth/authorization exceptions and returns a clear re-authorization card matching appsscript.json scopes and openLinkUrlPrefixes', () => {
      const manifest = require('../appsscript.json');
      const allowedPrefixes: string[] = manifest.addOns.common.openLinkUrlPrefixes;
      const getSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'get')
        .mockImplementation(() => {
          throw new Error(
            'Exception: You do not have permission to call Calendar.Events.get. Required permissions: https://www.googleapis.com/auth/calendar.events'
          );
        });

      try {
        const card = AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt_oauth_err' },
        });

        expect(card.type).toBe('Card');
        expect(card.header.subtitle).toBe('Authorization Required');
        const serialized = JSON.stringify(card);
        expect(serialized).toContain('Re-authorize Yearly');
        expect(serialized).toContain('Calendar events');
        expect(serialized).toContain('Apps Script triggers');

        // Verify any openLink URL in the re-authorization card is allowlisted in appsscript.json
        const buttonSets = card.sections
          .flatMap((s: any) => s.widgets)
          .filter((w: any) => w.type === 'ButtonSet');
        const openLinkUrls = buttonSets
          .flatMap((bs: any) => bs.buttons)
          .filter((b: any) => b.openLink && b.openLink.url)
          .map((b: any) => b.openLink.url as string);
        expect(openLinkUrls.length).toBeGreaterThanOrEqual(1);
        for (const url of openLinkUrls) {
          expect(allowedPrefixes.some((prefix) => url.startsWith(prefix))).toBe(true);
        }
      } finally {
        getSpy.mockRestore();
      }
    });

    it('onCalendarHomepage catches OAuth/authorization exceptions and returns a clear re-authorization card', () => {
      const propsSpy = jest
        .spyOn(MockPropertiesService, 'getUserProperties')
        .mockImplementation(() => {
          throw new Error('Authorization is required to perform that action.');
        });

      try {
        const card = AddOn.onCalendarHomepage({});
        expect(card.type).toBe('Card');
        expect(card.header.subtitle).toBe('Authorization Required');
        const serialized = JSON.stringify(card);
        expect(serialized).toContain('Reconnect Google Calendar');
        expect(serialized).toContain('Re-authorize Yearly');
        expect(serialized).toContain('Calendar Homepage');
      } finally {
        propsSpy.mockRestore();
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

    it('WebApp.syncAllCelebrations issues at most 1 Calendar.Events.patch per unenriched event, 0 description writes on already-enriched events, and 0 writes on read-only events', () => {
      const d1 = futureDateStrings(2);
      const d2 = futureDateStrings(4);
      const d3 = futureDateStrings(6);

      MockCalendarAdvancedService.addCalendar({
        id: 'addressbook#contacts@group.v.calendar.google.com',
        summary: 'Birthdays',
        accessRole: 'reader',
      });

      // Already enriched with matching reminders -> 0 patches
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_web_active_ok',
        summary: "Liam's Birthday 🎂",
        description: ENRICHED_HTML,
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

      // Already enriched with missing reminders -> 1 reminder-only patch (0 description patches)
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_web_active_rem',
        summary: "Noah's Birthday 🎂",
        description: ENRICHED_HTML,
        start: { date: d2.startDate },
        end: { date: d2.endDate },
      });

      // Unenriched editable event -> 1 combined description + reminders patch (NOT 2!)
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_web_unenriched',
        summary: "Ava's Birthday 🎂",
        description: '',
        start: { date: d3.startDate },
        end: { date: d3.endDate },
      });

      // Read-only birthday -> 0 patches
      MockCalendarAdvancedService.addEvent('addressbook#contacts@group.v.calendar.google.com', {
        id: 'evt_web_ro',
        summary: "Zoe's Birthday",
        description: '',
        start: { date: d3.startDate },
        end: { date: d3.endDate },
      });

      const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        const res = WebApp.syncAllCelebrations(30, [7, 3]);
        expect(res.scanned).toBe(4);
        expect(res.events).toHaveLength(4);

        const callsById = (id: string) => patchSpy.mock.calls.filter((c) => c[2] === id);
        expect(callsById('evt_web_active_ok')).toHaveLength(0);
        expect(callsById('evt_web_active_rem')).toHaveLength(1);
        expect(callsById('evt_web_active_rem')[0][0]).not.toHaveProperty('description');
        expect(callsById('evt_web_active_rem')[0][0]).toHaveProperty('reminders');

        expect(callsById('evt_web_unenriched')).toHaveLength(1);
        expect(callsById('evt_web_unenriched')[0][0]).toHaveProperty('description');
        expect(callsById('evt_web_unenriched')[0][0]).toHaveProperty('reminders');

        expect(callsById('evt_web_ro')).toHaveLength(0);
      } finally {
        patchSpy.mockRestore();
      }
    });

    it('30-day dataset (12 enriched owned, 8 unenriched owned, 5 read-only birthdays) has 0 starvation, 0 redundant description patches, and 0 in-loop primary list RPCs across all batch sync entry points', () => {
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

      // 3. WebApp.syncAllCelebrations
      seedDataset();
      listSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'list');
      patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        WebApp.syncAllCelebrations(30);
        expect(listSpy.mock.calls.filter((c) => c[0] === 'primary')).toHaveLength(1);
        expect(patchSpy).toHaveBeenCalledTimes(8);
      } finally {
        listSpy.mockRestore();
        patchSpy.mockRestore();
      }
    });
  });
});
