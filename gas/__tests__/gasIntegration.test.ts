import fs from 'fs';
import path from 'path';
import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
  MockScriptApp
} from './mocks/GasMocks';

// Setup GAS globals before requiring GAS source modules
setupGasGlobals();

const AutoGifterCore = require('../CoreEngine');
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
    it('appsscript.json enables Calendar Advanced Service and declares least-privilege scopes, prefixes, universalActions, and whitelist', () => {
      const manifest = require('../appsscript.json');
      expect(manifest.runtimeVersion).toBe('V8');

      // Calendar Advanced Service enabled
      expect(manifest.dependencies).toBeDefined();
      expect(manifest.dependencies.enabledAdvancedServices).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            userSymbol: 'Calendar',
            version: 'v3',
            serviceId: 'calendar'
          })
        ])
      );

      // Exact least-privilege OAuth scopes
      const expectedScopes = [
        'https://www.googleapis.com/auth/calendar.events',
        'https://www.googleapis.com/auth/calendar.addons.execute',
        'https://www.googleapis.com/auth/calendar.addons.current.event.read',
        'https://www.googleapis.com/auth/calendar.addons.current.event.write',
        'https://www.googleapis.com/auth/script.external_request',
        'https://www.googleapis.com/auth/script.scriptapp'
      ];
      expect(manifest.oauthScopes).toHaveLength(expectedScopes.length);
      expectedScopes.forEach(scope => {
        expect(manifest.oauthScopes).toContain(scope);
      });

      // Pruned broad/unused scopes must not be present
      expect(manifest.oauthScopes).not.toContain('https://www.googleapis.com/auth/calendar');
      expect(manifest.oauthScopes).not.toContain('https://www.googleapis.com/auth/userinfo.profile');
      expect(manifest.oauthScopes).not.toContain('https://www.googleapis.com/auth/userinfo.email');

      // urlFetchWhitelist contains only active webhook domains
      expect(manifest.urlFetchWhitelist).toEqual([
        'https://chat.googleapis.com/',
        'https://discord.com/api/webhooks/',
        'https://hooks.slack.com/',
        'https://ntfy.sh/'
      ]);

      // Add-on common configuration: openLinkUrlPrefixes & universalActions
      expect(manifest.addOns).toBeDefined();
      expect(manifest.addOns.common.openLinkUrlPrefixes).toEqual(
        expect.arrayContaining([
          'https://www.floristone.com/',
          'https://floristone.com/',
          'https://yearly.click/'
        ])
      );
      expect(manifest.addOns.common.universalActions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ label: 'Privacy Policy', openLink: 'https://yearly.click/privacy.html' }),
          expect.objectContaining({ label: 'Terms of Service', openLink: 'https://yearly.click/terms.html' }),
          expect.objectContaining({ label: 'Support', openLink: 'https://yearly.click/support.html' })
        ])
      );

      expect(manifest.addOns.calendar).toBeDefined();
      expect(manifest.addOns.calendar.currentEventAccess).toBe('READ_WRITE');
      expect(manifest.addOns.calendar.eventOpenTrigger.runFunction).toBe('onCalendarEventOpen');
    });

    it('no active file in gas/ calls CalendarApp, SpreadsheetApp, or MailApp', () => {
      const gasDir = path.resolve(__dirname, '..');
      const gasFiles = fs.readdirSync(gasDir).filter(f => f.endsWith('.js'));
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
    it('renders celebration card and enriches event with reminders and FloristOne links via Calendar.Events.patch', () => {
      const event = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sarah_bday',
        summary: "Sarah's Birthday 🎂",
        description: 'Remember to celebrate!',
        start: { date: '2026-10-01' },
        end: { date: '2026-10-02' }
      });

      const triggerEvent = {
        calendar: {
          calendarId: 'primary',
          id: 'evt_sarah_bday'
        }
      };

      const card = AddOn.onCalendarEventOpen(triggerEvent);
      expect(card).toBeDefined();
      expect(card.type).toBe('Card');
      expect(card.header.title).toMatch(/Auto-Gifter|Yearly/);
      expect(card.header.subtitle).toContain("Sarah's Celebration");

      // Verify automatic calendar enrichment via Calendar Advanced Service
      expect(event.description).toContain('FloristOne Flower Delivery');
      expect(event.description).toContain('affiliateid=2026097209');
      expect(event.reminders).toEqual({
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 9420 },
          { method: 'popup', minutes: 3660 }
        ]
      });

      // Verify sections
      expect(card.sections.length).toBeGreaterThanOrEqual(2);

      // Section 1: FloristOne Bestsellers (1-Click Order Buttons & Images)
      const floristSection = card.sections.find((s: any) => s.header && s.header.includes('FloristOne'));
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
        end: { date: '2026-10-06' }
      });

      const card = AddOn.onCalendarEventOpen({ calendar: { id: 'evt_anniv' } });
      expect(card.type).toBe('Card');
      const floristSection = card.sections.find((s: any) => s.header && s.header.includes('FloristOne'));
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

      const floristSection = card.sections.find((s: any) => s.header && s.header.includes('FloristOne'));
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
            thumbnailImage: ''
          }
        ]
      };
      const fallbackCard = AddOn.buildCelebrationCard(
        { id: 'evt_fallback_test', summary: "Alex's Birthday 🎂" },
        { recipientName: 'Alex', celebrationType: 'birthday', occasionCategory: 'birthday' },
        fallbackCore,
        'primary',
        'evt_fallback_test'
      );
      const fallbackSection = fallbackCard.sections.find((s: any) => s.header && s.header.includes('FloristOne'));
      const fallbackImages = fallbackSection.widgets.filter((w: any) => w.type === 'Image');
      expect(fallbackImages).toHaveLength(1);
      expect(fallbackImages[0].imageUrl).toBe(bestsellers[0].detailImage);
    });

    it('renders clean non-intrusive card when opened event is not a celebration', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_standup',
        summary: 'Team Standup',
        start: { dateTime: '2026-10-02T09:00:00Z' },
        end: { dateTime: '2026-10-02T09:30:00Z' }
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

    it('handles onSyncAllCelebrations, installs weekly trigger, and returns sync summary card', () => {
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
        end: { date: endStr }
      });

      const card = AddOn.onSyncAllCelebrations({});
      expect(card.type).toBe('Card');
      expect(card.header.subtitle).toBe('Calendar Sync Complete');
      expect(card.sections[0].widgets[0].text).toContain('Celebrations Enriched');
      expect(evt.description).toContain('FloristOne Flower Delivery');

      const triggers = MockScriptApp.getProjectTriggers();
      expect(triggers.some(t => t.getHandlerFunction() === 'autoSyncWeeklyTrigger')).toBe(true);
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
        end: { date: endStr }
      });

      AddOn.autoSyncWeeklyTrigger();
      expect(evt.description).toContain('FloristOne Flower Delivery');
      expect(evt.reminders?.overrides?.length).toBe(2);
    });

    it('handles action callbacks onRegenerateGreeting, onManualMarkSent, and onSaveAddonSettings', () => {
      const regResp = AddOn.onRegenerateGreeting({
        parameters: { recipientName: 'Sarah', celebrationType: 'birthday' }
      });
      expect(regResp.type).toBe('ActionResponse');
      expect(regResp.notification.text).toContain('greeting');

      const markResp = AddOn.onManualMarkSent({
        parameters: { eventId: 'evt_sarah_1', recipientName: 'Sarah', celebrationType: 'birthday' }
      });
      expect(markResp.type).toBe('ActionResponse');
      expect(markResp.notification.text).toContain('Sarah');

      const saveResp = AddOn.onSaveAddonSettings({
        formInputs: { reminders: ['14', '3'] }
      });
      expect(saveResp.type).toBe('ActionResponse');
      expect(MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')).toBe('[14,3]');
    });
  });

  // =========================================================================
  // 3. Headless Web App JSON API (WebApp.js)
  // =========================================================================
  describe('3. Headless Web App JSON API (WebApp.js)', () => {
    it('doGet(?action=ping) returns service status', () => {
      const resp = WebApp.doGet({ parameter: { action: 'ping' } });
      expect(resp.getMimeType()).toBe('application/json');
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('ok');
      expect(data.service).toBe('Auto-Gifter GAS Backend');
      expect(data.version).toBe('1.0.0');
      expect(data.timestamp).toBeDefined();
    });

    it('doGet(?action=catalog) returns 4 affiliate gift brands with chips', () => {
      const resp = WebApp.doGet({ parameter: { action: 'catalog' } });
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('ok');
      expect(Array.isArray(data.catalog)).toBe(true);
      expect(data.catalog.length).toBeGreaterThanOrEqual(4);

      const brandIds = data.catalog.map((b: any) => b.id);
      expect(brandIds).toContain('giftcards_com');
      expect(brandIds).toContain('amazon_egift');
      expect(brandIds).toContain('starbucks_egift');
      expect(brandIds).toContain('doordash_egift');
      expect(brandIds).not.toContain('target_egift');

      data.catalog.forEach((brand: any) => {
        expect(brand.supportedAmounts).toEqual([15, 25, 50, 100]);
        expect(brand.affiliateUrlTemplate).toContain('{affiliateId}');
        expect(brand.affiliateUrlTemplate.startsWith('https://')).toBe(true);
      });
    });

    it('renders tiered digital gift card section alongside FloristOne and prioritizes global gift cards for non-US/CA locales', () => {
      const event = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_intl_bday',
        summary: "Oliver's Birthday 🎂",
        description: 'Bring birthday cake!',
        start: { date: '2026-11-10' },
        end: { date: '2026-11-11' }
      });

      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_intl_bday' },
        commonEventObject: { userLocale: 'en-GB' }
      });

      expect(card.sections.length).toBeGreaterThanOrEqual(3);
      // Section 0 should be Global Digital Gift Cards ahead of FloristOne
      expect(card.sections[0].header).toContain('Global Digital Gift Cards');
      expect(card.sections[1].header).toContain('US & Canada Only');

      const gcButtonSets = card.sections[0].widgets.filter((w: any) => w.type === 'ButtonSet');
      expect(gcButtonSets.length).toBeGreaterThanOrEqual(2);
      gcButtonSets.forEach((bs: any) => {
        expect(bs.buttons.length).toBe(3); // $15, $25, $50
        bs.buttons.forEach((btn: any) => {
          const url = btn.openLink.url;
          expect(url.startsWith('https://')).toBe(true);
          expect(url).toContain('utm_campaign=gas_addon');
          expect(url).not.toContain('autogifter-20');
        });
      });

      // Enriched description preserves user notes and prioritizes global gift cards
      const desc = event.description || '';
      expect(desc.startsWith('Bring birthday cake!')).toBe(true);
      expect(desc).toContain('🌍 Global Digital Gift Cards');
      expect(desc).toContain('https://www.giftcards.com/');
      expect(desc.indexOf('🌍 Global Digital Gift Cards')).toBeLessThan(
        desc.indexOf('🌸 FloristOne Flower Delivery')
      );
    });

    it('doGet(?action=events&days=14) scans calendar via Calendar.Events.list and returns upcoming celebrations', () => {
      const bday = new Date(Date.now() + 3 * 86400000);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_claire',
        summary: "Claire's Birthday 🎂",
        start: { dateTime: bday.toISOString() },
        end: { dateTime: new Date(bday.getTime() + 3600000).toISOString() }
      });

      const resp = WebApp.doGet({ parameter: { action: 'events', days: '14' } });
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

    it('doGet(?action=sync_all&days=90) batch enriches all upcoming celebrations', () => {
      const futureDate = new Date(Date.now() + 5 * 86400000);
      const evt = MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sync_web',
        summary: "Emma's Birthday 🎂",
        start: { dateTime: futureDate.toISOString() },
        end: { dateTime: new Date(futureDate.getTime() + 3600000).toISOString() }
      });

      const resp = WebApp.doGet({ parameter: { action: 'sync_all', days: '90' } });
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('ok');
      expect(data.sync).toBeDefined();
      expect(data.sync.scanned).toBeGreaterThanOrEqual(1);
      expect(data.sync.enriched).toBeGreaterThanOrEqual(1);
      expect(evt.description).toContain('FloristOne Flower Delivery');
    });

    it('doGet(?action=log_gift) and doPost(action=log_gift) return zero-database response without calling SheetsLogger', () => {
      const getResp = WebApp.doGet({
        parameter: {
          action: 'log_gift',
          eventId: 'evt_web_1',
          recipient: 'Oliver'
        }
      });
      const getData = JSON.parse(getResp.getContent());
      expect(getData.status).toBe('ok');
      expect(getData.logged).toBe(false);

      const postResp = WebApp.doPost({
        postData: {
          contents: JSON.stringify({
            action: 'log_gift',
            eventId: 'evt_post_2',
            recipientName: 'Sophia'
          })
        }
      });
      const postData = JSON.parse(postResp.getContent());
      expect(postData.status).toBe('ok');
      expect(postData.logged).toBe(false);
    });

    it('doGet(?action=history) returns empty history array in zero-database mode', () => {
      const resp = WebApp.doGet({ parameter: { action: 'history' } });
      const data = JSON.parse(resp.getContent());
      expect(data.status).toBe('ok');
      expect(Array.isArray(data.history)).toBe(true);
      expect(data.history).toHaveLength(0);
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
    it('creates bridged celebration event on the EXACT date (not off by one day) for New Year\'s Eve', () => {
      MockCalendarAdvancedService.addCalendar({
        id: 'en.usa#holiday@group.v.calendar.google.com',
        summary: 'Holidays in United States',
        accessRole: 'reader'
      });

      MockCalendarAdvancedService.addEvent('en.usa#holiday@group.v.calendar.google.com', {
        id: 'evt_nye_2026',
        summary: "New Year's Eve",
        description: 'Holiday observance',
        start: { date: '2026-12-31' },
        end: { date: '2027-01-01' }
      });

      const triggerEvent = {
        calendar: {
          calendarId: 'en.usa#holiday@group.v.calendar.google.com',
          id: 'evt_nye_2026'
        }
      };

      const card = AddOn.onCalendarEventOpen(triggerEvent);
      expect(card).toBeDefined();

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

    it('scans observance and holiday calendars during onSyncAllCelebrations and bridges Mother\'s Day & Father\'s Day', () => {
      MockCalendarAdvancedService.addCalendar({
        id: 'es.spain#holiday@group.v.calendar.google.com',
        summary: 'Festivos en España',
        accessRole: 'reader'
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
        end: { date: fmt(mothersDayEnd) }
      });

      const fathersDayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 10);
      const fathersDayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 11);
      MockCalendarAdvancedService.addEvent('es.spain#holiday@group.v.calendar.google.com', {
        id: 'evt_fathers_day',
        summary: "Father's Day",
        description: 'Observance',
        start: { date: fmt(fathersDayDate) },
        end: { date: fmt(fathersDayEnd) }
      });

      const resp = AddOn.onSyncAllCelebrations({});
      expect(resp).toBeDefined();

      // Check that events were bridged to primary calendar with exact dates
      const primaryEvents = MockCalendarAdvancedService.getEventsForCalendar('primary');
      const mBridged = primaryEvents.find(e => e.summary.includes('Día de la Madre'));
      expect(mBridged).toBeDefined();
      expect(mBridged?.start.date).toBe(fmt(mothersDayDate));

      const fBridged = primaryEvents.find(e => e.summary.includes("Father's Day"));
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
        end: { date: '2026-10-06' }
      });

      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_aff_anniv' }
      });

      // Enriched calendar description should use cal_desc surface + configured affiliateId over HTTPS
      expect(event.description).not.toContain('http://www.floristone.com');
      expect(event.description).toContain('affiliateid=88776655');
      expect(event.description).toContain('sub_id=cal_desc__anniversary__slot1');
      expect(event.description).toContain('sub_id=cal_desc__anniversary__browse');

      // Sidebar bouquet order buttons should use gas_addon surface + slot index
      const floristSection = card.sections.find((s: any) => s.header && s.header.includes('FloristOne'));
      expect(floristSection).toBeDefined();
      const orderBtnSets = floristSection.widgets.filter((w: any) => w.type === 'ButtonSet');
      expect(orderBtnSets.length).toBeGreaterThanOrEqual(2);
      expect(orderBtnSets[0].buttons[0].openLink.url).toContain('https://www.floristone.com/cart.cfm?');
      expect(orderBtnSets[0].buttons[0].openLink.url).toContain('affiliateid=88776655');
      expect(orderBtnSets[0].buttons[0].openLink.url).toContain('sub_id=gas_addon__anniversary__slot1');
      expect(orderBtnSets[1].buttons[0].openLink.url).toContain('sub_id=gas_addon__anniversary__slot2');

      // Sidebar browse button should use core.getFloristOneBrowseUrl with gas_addon__anniversary__browse
      const moreSection = card.sections.find((s: any) => s.header && s.header.includes('More Gifts'));
      expect(moreSection).toBeDefined();
      const browseBtnSet = moreSection.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(browseBtnSet.buttons[0].openLink.url).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=88776655&sub_id=gas_addon__anniversary__browse'
      );
    });
  });
});
