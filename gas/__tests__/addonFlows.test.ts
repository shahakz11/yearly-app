import {
  setupGasGlobals,
  resetGasGlobals,
  MockCalendarAdvancedService,
  MockPropertiesService,
} from './mocks/GasMocks';

setupGasGlobals();

const AutoGifterCore = require('../CoreEngine');
const AddOn = require('../AddOn');

describe('Google Workspace Add-on Manual QA Flows A1–A8 (Shipped GAS Modules)', () => {
  beforeEach(() => {
    resetGasGlobals();
    (global as any).AutoGifterCore = AutoGifterCore;
  });

  it('A1: Contextual Event Open Trigger detects "Sarah\'s Birthday 🎂" with celebrant "Sarah" and birthday type', () => {
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_a1_sarah',
      summary: "Sarah's Birthday 🎂",
      description: 'Dinner at 7pm',
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });

    const card = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_a1_sarah' },
    });

    expect(card.type).toBe('Card');
    expect(card.header.subtitle).toContain("Sarah's Celebration");
    const classification = AutoGifterCore.classifyEvent("Sarah's Birthday 🎂");
    expect(classification.isCelebration).toBe(true);
    expect(classification.recipientName).toBe('Sarah');
    expect(classification.celebrationType).toBe('birthday');
    expect(classification.confidenceScore).toBeGreaterThanOrEqual(0.9);
  });

  it('A2: Non-Celebration Event Fallback renders clean placeholder card with no affiliate gifting buttons', () => {
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_a2_budget',
      summary: 'Quarterly Budget Review',
      start: { dateTime: '2026-10-15T14:00:00Z' },
      end: { dateTime: '2026-10-15T15:00:00Z' },
    });

    const card = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_a2_budget' },
    });

    expect(card.type).toBe('Card');
    expect(card.header.subtitle).toBe('No Celebration Detected');
    const serialized = JSON.stringify(card);
    expect(serialized).not.toContain('floristone.com/cart.cfm');
  });

  it('A3 & A4: FloristOne Card Section renders bouquets with images, prices, and affiliateid=2026097209 checkout links', () => {
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_a3_sarah',
      summary: "Sarah's Birthday 🎂",
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });

    const card = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_a3_sarah' },
    });

    const floristSection = card.sections.find(
      (s: any) => s.header && s.header.includes('FloristOne')
    );
    expect(floristSection).toBeDefined();

    const imageWidgets = floristSection.widgets.filter((w: any) => w.type === 'Image');
    expect(imageWidgets.length).toBeGreaterThanOrEqual(1);

    const buttonSets = floristSection.widgets.filter((w: any) => w.type === 'ButtonSet');
    expect(buttonSets.length).toBeGreaterThanOrEqual(1);

    for (const bs of buttonSets) {
      const btn = bs.buttons[0];
      expect(btn.openLink.url).toContain('https://www.floristone.com/cart.cfm');
      expect(btn.openLink.url).toContain('affiliateid=2026097209');
    }
  });

  it('A5: Algorithmic Greeting Customization regenerates personalized message with celebrant name', () => {
    const resp = AddOn.onRegenerateGreeting({
      parameters: { recipientName: 'Sarah', celebrationType: 'birthday' },
    });

    expect(resp.type).toBe('ActionResponse');
    expect(resp.notification.text).toContain('greeting');

    const warm = AutoGifterCore.generateGreeting({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      tone: 'warm',
    });
    const fun = AutoGifterCore.generateGreeting({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      tone: 'fun',
    });
    expect(warm).toContain('Sarah');
    expect(fun).toContain('Sarah');
    expect(warm).not.toBe(fun);
  });

  it('A6: 1-Tap WhatsApp Share Link builds URL-encoded greeting + FloristOne bouquet link', () => {
    const bestsellers = AutoGifterCore.getBestsellers('birthday', 1);
    const greeting = AutoGifterCore.generateGreeting({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
    });
    const waUrl = AutoGifterCore.buildWhatsAppShareUrl({
      greeting,
      giftLink: bestsellers[0].cartUrl,
    });

    expect(waUrl.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    const decoded = decodeURIComponent(waUrl);
    expect(decoded).toContain('Sarah');
    expect(decoded).toContain('affiliateid=2026097209');
  });

  it('A7: Calendar Event Note & 11:00 AM Daytime Reminder Enrichment computes (days * 24 - 11) * 60 for 14d, 7d, 3d, 1d', () => {
    // Configure user reminder preference to [14, 7, 3, 1]
    AddOn.onSaveAddonSettings({
      formInputs: { reminders: ['14', '7', '3', '1'] },
    });
    expect(MockPropertiesService.getUserProperties().getProperty('autogifter_reminders')).toBe(
      '[14,7,3,1]'
    );

    const evt = MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_a7_reminders',
      summary: "Sarah's Birthday 🎂",
      description: 'Original user note',
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });

    AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_a7_reminders' },
    });

    // Zero writes on event open
    expect(evt.description).toBe('Original user note');
    expect(evt.reminders).toBeUndefined();

    // Explicit enrichment applies links + 11:00 AM daytime reminders
    AddOn.onEnrichCalendarEvent({
      parameters: { calendarId: 'primary', eventId: 'evt_a7_reminders' },
    });

    expect(evt.description).toContain('Original user note');
    expect(evt.description).toContain('FloristOne Flower Delivery');
    expect(evt.description).toContain('affiliateid=2026097209');
    expect(evt.reminders).toEqual({
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: (14 * 24 - 11) * 60 }, // 19500
        { method: 'popup', minutes: (7 * 24 - 11) * 60 }, // 9420
        { method: 'popup', minutes: (3 * 24 - 11) * 60 }, // 3660
        { method: 'popup', minutes: (1 * 24 - 11) * 60 }, // 780
      ],
    });
  });

  it('A8: Repeated daily/weekly scan preserves enriched events without duplicating descriptions or bridged read-only events', () => {
    MockCalendarAdvancedService.addCalendar({
      id: 'read.only#holiday@group.v.calendar.google.com',
      summary: 'Read-Only Holidays',
      accessRole: 'reader',
    });

    const future = new Date(Date.now() + 5 * 86400000);
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const nextDay = new Date(future.getFullYear(), future.getMonth(), future.getDate() + 1);

    const primaryEvt = MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_a8_primary',
      summary: "Valentina's Birthday 🎂",
      description: 'Bring balloons',
      start: { date: fmt(future) },
      end: { date: fmt(nextDay) },
    });

    MockCalendarAdvancedService.addEvent('read.only#holiday@group.v.calendar.google.com', {
      id: 'evt_a8_holiday',
      summary: "Mother's Day",
      start: { date: fmt(future) },
      end: { date: fmt(nextDay) },
    });

    // Run twice to verify strict idempotency / deduplication
    AddOn.autoSyncWeeklyTrigger();
    const countAfterFirst = MockCalendarAdvancedService.getEventsForCalendar('primary').length;
    const descAfterFirst = primaryEvt.description || '';

    AddOn.autoSyncWeeklyTrigger();
    const countAfterSecond = MockCalendarAdvancedService.getEventsForCalendar('primary').length;
    const descAfterSecond = primaryEvt.description || '';

    expect(countAfterSecond).toBe(countAfterFirst);
    expect(descAfterSecond).toBe(descAfterFirst);
    expect((descAfterSecond.match(/<!-- autogifter:start -->/g) || []).length).toBe(1);
  });

  it('buildCelebrationCard renders Suggested Greeting with Regenerate, WhatsApp, Email, and $15-$100 gift cards; onRegenerateGreeting returns updateCard navigation', () => {
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_greet_1',
      summary: "Sarah's Birthday 🎂",
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });

    const card = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_greet_1' },
    });

    // Section 0: Calendar Reminders & Gift Links (unenriched read-only notice + opt-in button)
    const statusSection = card.sections[0];
    expect(statusSection.header).toContain('Calendar Reminders & Gift Links');
    const statusWidget = statusSection.widgets.find((w: any) => w.type === 'DecoratedText');
    expect(statusWidget.text).toContain('Not yet added to this event');
    const statusBtnSet = statusSection.widgets.find((w: any) => w.type === 'ButtonSet');
    expect(
      statusBtnSet.buttons.some((b: any) => b.text.includes('Add Yearly Reminders & Gift Links'))
    ).toBe(true);

    // Section 1: Suggested Greeting
    const greetingSection = card.sections[1];
    expect(greetingSection.header).toContain('Suggested Greeting');
    const greetingWidget = greetingSection.widgets.find((w: any) => w.type === 'DecoratedText');
    expect(greetingWidget.text).toContain('Sarah');
    expect(greetingWidget.topLabel).toContain('Warm');

    const btnSet = greetingSection.widgets.find((w: any) => w.type === 'ButtonSet');
    const regenBtn = btnSet.buttons.find((b: any) => b.text.includes('Regenerate'));
    const waBtn = btnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    const emailBtn = btnSet.buttons.find((b: any) => b.text.includes('Email'));

    expect(regenBtn.onClickAction.functionName).toBe('onRegenerateGreeting');
    expect(waBtn.openLink.url).toContain('https://api.whatsapp.com/send?text=');
    expect(emailBtn.openLink.url).toContain('mailto:?subject=');

    // Section 2: FloristOne Bouquets render first, and no Digital Gift Card section renders when unverified
    const floristSection = card.sections[2];
    expect(floristSection.header).toContain('FloristOne');
    const giftCardSectionWhenDisabled = card.sections.find(
      (s: any) => s.header && s.header.includes('Digital Gift Cards')
    );
    expect(giftCardSectionWhenDisabled).toBeUndefined();

    // When real digital gift card credentials are configured, FloristOne still renders before Digital Gift Cards
    AutoGifterCore.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    try {
      const cardWithGc = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_greet_1' },
      });
      const floristIdx = cardWithGc.sections.findIndex(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      const gcIdx = cardWithGc.sections.findIndex(
        (s: any) => s.header && s.header.includes('$15–$100')
      );
      expect(floristIdx).toBe(2);
      expect(gcIdx).toBeGreaterThan(floristIdx);

      const gcSection = cardWithGc.sections[gcIdx];
      const gcBtnSets = gcSection.widgets.filter((w: any) => w.type === 'ButtonSet');
      expect(gcBtnSets.length).toBe(2);
      gcBtnSets.forEach((bs: any) => {
        const labels = bs.buttons.map((b: any) => b.text);
        expect(labels).toEqual(['Send $15', 'Send $25', 'Send $50', 'Send $100']);
      });
    } finally {
      AutoGifterCore.resetPartnerCredentials();
    }

    // Invoking onRegenerateGreeting cycles tone and returns a Navigation updateCard response
    const regenResponse = AddOn.onRegenerateGreeting({
      parameters: regenBtn.onClickAction.parameters,
    });
    expect(regenResponse.type).toBe('ActionResponse');
    expect(regenResponse.notification.text).toContain('fun');
    expect(regenResponse.navigation).not.toBeNull();
    expect(regenResponse.navigation.type).toBe('Navigation');

    const updatedCard = regenResponse.navigation.updateCard;
    expect(updatedCard).not.toBeNull();
    const updatedGreetingWidget = updatedCard.sections[1].widgets.find(
      (w: any) => w.type === 'DecoratedText'
    );
    expect(updatedGreetingWidget.topLabel).toContain('Fun');
    expect(updatedGreetingWidget.text).not.toBe(greetingWidget.text);
    expect(updatedGreetingWidget.text).toContain('Sarah');
  });

  test('Delivery policy banner & event.getStartTime() support in GAS celebration card', () => {
    const core = require('../../shared/CoreEngine.js');
    const legacyEvent = {
      id: 'evt_policy_sat',
      summary: "Maya's Birthday",
      getStartTime: () => new Date(2026, 11, 12, 12, 0, 0),
    };
    const classification = {
      isCelebration: true,
      recipientName: 'Maya',
      celebrationType: 'birthday',
      occasionCategory: 'birthday',
    };

    core.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    try {
      const card = AddOn.buildCelebrationCard(
        legacyEvent,
        classification,
        core,
        'primary',
        'evt_policy_sat',
        null,
        'en-US'
      );

      const floristSection = card.sections.find((s: any) =>
        String(s.header || '').includes('FloristOne')
      );
      expect(floristSection).toBeDefined();

      const policyWidget = floristSection.widgets.find(
        (w: any) =>
          w.type === 'DecoratedText' &&
          String(w.text || '').includes('Service fee applies at checkout')
      );
      expect(policyWidget).toBeDefined();
      expect(policyWidget.text).toContain('US & Canada local florist delivery');
      expect(policyWidget.bottomLabel).toContain('Sat, Dec 12');

      const firstOrderBtn = floristSection.widgets.find((w: any) => w.type === 'ButtonSet')
        .buttons[0];
      expect(firstOrderBtn.openLink.url).toContain('delivery_date=2026-12-12');

      const moreSection = card.sections.find((s: any) =>
        String(s.header || '').includes('More Gifts')
      );
      expect(moreSection).toBeDefined();
      const moreBtnSet = moreSection.widgets.find((w: any) => w.type === 'ButtonSet');
      const digitalFallbackBtn = moreBtnSet.buttons.find((b: any) =>
        String(b.text || '').includes('Digital Gift Cards')
      );
      expect(digitalFallbackBtn).toBeDefined();
      expect(digitalFallbackBtn.openLink.url).toMatch(/^https:\/\//);
    } finally {
      core.resetPartnerCredentials();
    }
  });

  it('onCalendarEventOpen renders Reminders Active with configured days for already-enriched events without patching', () => {
    AddOn.onSaveAddonSettings({
      formInputs: { reminders: ['14', '3'] },
    });

    const evt = MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_already_enriched_card',
      summary: "Maya's Birthday 🎂",
      description:
        'Bring flowers\n<a href="https://www.floristone.com/cart.cfm?pid=1&affiliateid=2026097209">Order</a>',
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });

    const patchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
    try {
      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_already_enriched_card' },
      });

      expect(patchSpy).not.toHaveBeenCalled();
      expect(evt.description).toContain('Bring flowers');
      const statusSection = card.sections[0];
      expect(statusSection.header).toContain('Calendar Reminders & Gift Links');
      const statusWidget = statusSection.widgets.find((w: any) => w.type === 'DecoratedText');
      expect(statusWidget.text).toContain('Reminders Active');
      expect(statusWidget.bottomLabel).toContain('14d, 3d');
    } finally {
      patchSpy.mockRestore();
    }
  });

  it('renders greeting tone dropdown and editable greeting input; selecting Formal or editing text updates card and share links in place', () => {
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_greet_2',
      summary: "Alex's Birthday 🎂",
      start: { date: '2026-11-20' },
      end: { date: '2026-11-21' },
    });

    const card = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_greet_2' },
    });

    const greetingSection = card.sections[1];
    const toneSelector = greetingSection.widgets.find(
      (w: any) => w.type === 'SelectionInput' && w.fieldName === 'greetingTone'
    );
    const textInput = greetingSection.widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );

    expect(toneSelector).toBeDefined();
    expect(toneSelector.inputType).toBe('DROPDOWN');
    expect(toneSelector.items.map((i: any) => i.value)).toEqual(['warm', 'fun', 'formal']);
    expect(toneSelector.onChangeAction.functionName).toBe('onSelectGreetingTone');

    expect(textInput).toBeDefined();
    expect(textInput.multiline).toBe(true);
    expect(textInput.value).toContain('Alex');
    expect(textInput.onChangeAction.functionName).toBe('onGreetingTextChange');

    // Selecting Formal directly rebuilds card with Formal tone & updated share links
    const formalResp = AddOn.onSelectGreetingTone({
      parameters: toneSelector.onChangeAction.parameters,
      commonEventObject: {
        formInputs: {
          greetingTone: { stringInputs: { value: ['formal'] } },
        },
      },
    });
    expect(formalResp.type).toBe('ActionResponse');
    expect(formalResp.navigation.type).toBe('Navigation');
    const formalCard = formalResp.navigation.updateCard;
    const formalDecorated = formalCard.sections[1].widgets.find(
      (w: any) => w.type === 'DecoratedText'
    );
    const formalInput = formalCard.sections[1].widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );
    const formalBtnSet = formalCard.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
    const formalEmailBtn = formalBtnSet.buttons.find((b: any) => b.text.includes('Email'));

    expect(formalDecorated.topLabel).toContain('Formal');
    expect(formalInput.value).toContain('continued success');
    expect(decodeURIComponent(formalEmailBtn.openLink.url)).toContain('continued success');

    // Editing greeting text updates WhatsApp and Email share URLs with the custom text
    const customText = 'Warmest birthday wishes, Alex! Enjoy your special day 🎉';
    const editedResp = AddOn.onGreetingTextChange({
      parameters: textInput.onChangeAction.parameters,
      formInput: { greetingText: customText },
    });
    const editedCard = editedResp.navigation.updateCard;
    const editedBtnSet = editedCard.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
    const editedWaBtn = editedBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    const editedEmailBtn = editedBtnSet.buttons.find((b: any) => b.text.includes('Email'));

    expect(decodeURIComponent(editedWaBtn.openLink.url)).toContain(customText);
    expect(decodeURIComponent(editedEmailBtn.openLink.url)).toContain(customText);
  });

  it('never attaches FloristOne URLs for non-North-America userLocale and supports Include gift link toggle via onToggleShareGiftLink', () => {
    const CoreEngine = require('../../shared/CoreEngine.js');
    const sampleEvent = {
      id: 'evt_intl_1',
      summary: "Sarah's Birthday 🎂",
      start: { date: '2026-10-14' },
      end: { date: '2026-10-15' },
    };
    const classification = {
      isCelebration: true,
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      occasionCategory: 'birthday',
    };

    // Non-North-America locale (en-GB) with no enabled digital partners never attaches floristone.com
    const ukCard = AddOn.buildCelebrationCard(
      sampleEvent,
      classification,
      CoreEngine,
      'primary',
      'evt_intl_1',
      false,
      'en-GB'
    );
    const ukGreetingSection = ukCard.sections[1];
    const ukBtnSet = ukGreetingSection.widgets.find((w: any) => w.type === 'ButtonSet');
    const ukWaBtn = ukBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    const ukEmailBtn = ukBtnSet.buttons.find((b: any) => b.text.includes('Email'));

    expect(decodeURIComponent(ukWaBtn.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(ukEmailBtn.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(ukWaBtn.openLink.url)).toContain('Sarah');

    // North America locale (en-US) renders includeGiftLink toggle wired to onToggleShareGiftLink
    const usCard = AddOn.buildCelebrationCard(
      sampleEvent,
      classification,
      CoreEngine,
      'primary',
      'evt_intl_1',
      false,
      'en-US'
    );
    const usGreetingSection = usCard.sections[1];
    const toggleWidget = usGreetingSection.widgets.find(
      (w: any) => w.type === 'SelectionInput' && w.fieldName === 'includeGiftLink'
    );
    const usBtnSet = usGreetingSection.widgets.find((w: any) => w.type === 'ButtonSet');
    const usWaBtn = usBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));

    expect(toggleWidget).toBeDefined();
    expect(toggleWidget.onChangeAction.functionName).toBe('onToggleShareGiftLink');
    expect(decodeURIComponent(usWaBtn.openLink.url)).toContain('floristone.com');

    // Toggling includeGiftLink OFF rebuilds card via updateCard with greeting-only share links
    const offResp = AddOn.onToggleShareGiftLink({
      parameters: toggleWidget.onChangeAction.parameters,
      commonEventObject: {
        formInputs: {
          greetingText: {
            stringInputs: { value: ['Happy Birthday, Sarah! Have a wonderful day!'] },
          },
        },
      },
    });
    expect(offResp.type).toBe('ActionResponse');
    expect(offResp.navigation.type).toBe('Navigation');
    const offCard = offResp.navigation.updateCard;
    const offBtnSet = offCard.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
    const offWaBtn = offBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    const offEmailBtn = offBtnSet.buttons.find((b: any) => b.text.includes('Email'));

    expect(decodeURIComponent(offWaBtn.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(offEmailBtn.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(offWaBtn.openLink.url)).toContain(
      'Happy Birthday, Sarah! Have a wonderful day!'
    );

    // Toggling includeGiftLink back ON restores FloristOne share link for en-US
    const onResp = AddOn.onToggleShareGiftLink({
      parameters: toggleWidget.onChangeAction.parameters,
      commonEventObject: {
        formInputs: {
          includeGiftLink: { stringInputs: { value: ['true'] } },
        },
      },
    });
    const onCard = onResp.navigation.updateCard;
    const onBtnSet = onCard.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
    const onWaBtn = onBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    expect(decodeURIComponent(onWaBtn.openLink.url)).toContain('floristone.com');
  });
});
