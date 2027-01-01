import {
  setupGasGlobals,
  resetGasGlobals,
  MockCacheService,
  MockCalendarAdvancedService,
  MockLockService,
  MockPropertiesService,
  MockSession,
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

    const buttonSets = floristSection.widgets.filter(
      (w: any) =>
        w.type === 'ButtonSet' &&
        w.buttons.some((b: any) => String(b.text || '').includes('Order on FloristOne'))
    );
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

  it('A6: 1-Tap WhatsApp Share Link builds URL-encoded greeting and omits raw FloristOne cart links while allowing HTTPS claim links', () => {
    const bestsellers = AutoGifterCore.getBestsellers('birthday', 1);
    expect(bestsellers[0].cartUrl).toContain('affiliateid=2026097209');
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
    expect(decoded).not.toContain('floristone.com/cart.cfm');

    const claimWaUrl = AutoGifterCore.buildWhatsAppShareUrl({
      greeting,
      giftLink: 'https://www.ongoody.com/claim/sarah-gas',
    });
    expect(decodeURIComponent(claimWaUrl)).toContain('https://www.ongoody.com/claim/sarah-gas');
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

    // Opt in to batch auto-enrichment and run twice to verify strict idempotency / deduplication
    AddOn.saveAutoEnrichOnSyncEnabled(true);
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
    jest.useFakeTimers({ now: new Date('2026-10-01T15:00:00Z') });
    try {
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
      expect(statusBtnSet.buttons.some((b: any) => b.text.includes('Enrich Event'))).toBe(true);

      // Section 1: Suggested Greeting (single editable input, no duplicate DecoratedText preview)
      const greetingSection = card.sections[1];
      expect(greetingSection.header).toContain('Suggested Greeting');
      const duplicatePreview = greetingSection.widgets.find((w: any) => w.type === 'DecoratedText');
      expect(duplicatePreview).toBeUndefined();

      const toneSelector = greetingSection.widgets.find(
        (w: any) => w.type === 'SelectionInput' && w.fieldName === 'greetingTone'
      );
      expect(toneSelector).toBeDefined();
      expect(toneSelector.items.find((i: any) => i.value === 'warm').selected).toBe(true);

      const greetingInput = greetingSection.widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
      );
      expect(greetingInput).toBeDefined();
      expect(greetingInput.multiline).toBe(true);
      expect(greetingInput.value).toContain('Sarah');
      expect(greetingInput.onChangeAction).toBeNull();

      const btnSet = greetingSection.widgets.find((w: any) => w.type === 'ButtonSet');
      const regenBtn = btnSet.buttons.find((b: any) => b.text.includes('Regenerate'));
      const waBtn = btnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
      const emailBtn = btnSet.buttons.find((b: any) => b.text.includes('Email'));

      expect(regenBtn.onClickAction.functionName).toBe('onRegenerateGreeting');
      expect(waBtn.onClickOpenLinkAction.functionName).toBe('onShareGreetingWhatsApp');
      expect(waBtn.onClickAction).toBeNull();
      expect(waBtn.openLink).toBeNull();
      expect(emailBtn.onClickOpenLinkAction.functionName).toBe('onShareGreetingEmail');
      expect(emailBtn.onClickAction).toBeNull();
      expect(emailBtn.openLink).toBeNull();

      // Section 2: FloristOne Bouquets render at index 2; unmonetized gift cards are omitted by default
      const floristIdx = card.sections.findIndex(
        (s: any) => s.header && s.header.includes('FloristOne')
      );
      const gcIdx = card.sections.findIndex((s: any) => s.header && s.header.includes('$15–$100'));
      expect(floristIdx).toBe(2);
      expect(gcIdx).toBe(-1);

      // Verify Budget Filter dropdown is wired to onSelectBudgetFilter
      const budgetWidget = card.sections[floristIdx].widgets.find(
        (w: any) => w.type === 'SelectionInput' && w.fieldName === 'budgetFilter'
      );
      expect(budgetWidget).toBeDefined();
      expect(budgetWidget.onChangeAction.functionName).toBe('onSelectBudgetFilter');

      // When real digital gift card credentials are configured, FloristOne still renders before Gift Cards and Under $30 filters to $15/$25
      AutoGifterCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      try {
        const cardWithGc = AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt_greet_1' },
        });
        const floristIdxWithCreds = cardWithGc.sections.findIndex(
          (s: any) => s.header && s.header.includes('FloristOne')
        );
        const gcIdxWithCreds = cardWithGc.sections.findIndex(
          (s: any) => s.header && s.header.includes('$15–$100')
        );
        expect(gcIdxWithCreds).toBeGreaterThan(floristIdxWithCreds);
        const gcSection = cardWithGc.sections[gcIdxWithCreds];
        const gcBtnSets = gcSection.widgets.filter((w: any) => w.type === 'ButtonSet');
        expect(gcBtnSets.length).toBe(2);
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

        const under30Response = AddOn.onSelectBudgetFilter({
          parameters: budgetWidget.onChangeAction.parameters,
          commonEventObject: {
            formInputs: { budgetFilter: { stringInputs: { value: ['under_30'] } } },
          },
        });
        expect(under30Response.type).toBe('ActionResponse');
        expect(under30Response.notification.text).toContain('Under $30');
        const under30Card = under30Response.navigation.updateCard;
        const under30Florist = under30Card.sections.find(
          (s: any) => s.header && s.header.includes('FloristOne')
        );
        expect(under30Florist).toBeUndefined();
        const under30Gc = under30Card.sections.find(
          (s: any) => s.header && s.header.includes('$15–$100')
        );
        expect(under30Gc).toBeDefined();
        const under30BtnSets = under30Gc.widgets.filter((w: any) => w.type === 'ButtonSet');
        expect(under30BtnSets.length).toBe(2);
        expect(under30BtnSets[0].buttons.map((b: any) => b.text)).toEqual([
          'Send $15 Giftcards.com',
          'Send $25 Giftcards.com',
        ]);
        expect(under30BtnSets[1].buttons.map((b: any) => b.text)).toEqual([
          'Send $15 Amazon',
          'Send $25 Amazon',
        ]);
      } finally {
        AutoGifterCore.resetPartnerCredentials();
      }

      // With zero active gift card partners, selecting Under $30 or Under $60 keeps Budget Filter dropdown visible and renders Show All Budgets reset
      for (const emptyBudget of ['under_30', 'under_60']) {
        const emptyResponse = AddOn.onSelectBudgetFilter({
          parameters: budgetWidget.onChangeAction.parameters,
          commonEventObject: {
            formInputs: { budgetFilter: { stringInputs: { value: [emptyBudget] } } },
          },
        });
        expect(emptyResponse.type).toBe('ActionResponse');
        const emptyCard = emptyResponse.navigation.updateCard;
        const emptySection = emptyCard.sections.find((s: any) =>
          s.widgets.some((w: any) => w.type === 'SelectionInput' && w.fieldName === 'budgetFilter')
        );
        expect(emptySection).toBeDefined();
        const emptyNotice = emptySection.widgets.find(
          (w: any) => w.type === 'DecoratedText' && String(w.text || '').includes('$79.95')
        );
        expect(emptyNotice).toBeDefined();
        const resetBtnSet = emptySection.widgets.find(
          (w: any) =>
            w.type === 'ButtonSet' && w.buttons.some((b: any) => b.text === 'Show All Budgets')
        );
        expect(resetBtnSet).toBeDefined();
        const resetBtn = resetBtnSet.buttons.find((b: any) => b.text === 'Show All Budgets');
        expect(resetBtn.onClickAction.functionName).toBe('onSelectBudgetFilter');
        expect(resetBtn.onClickAction.parameters.budgetFilter).toBe('all');

        // Clicking Show All Budgets restores FloristOne bouquets even when card formInputs still hold the sub-$60 filter
        const restoredResponse = AddOn.onSelectBudgetFilter({
          parameters: resetBtn.onClickAction.parameters,
          commonEventObject: {
            formInputs: { budgetFilter: { stringInputs: { value: [emptyBudget] } } },
          },
        });
        const restoredCard = restoredResponse.navigation.updateCard;
        const restoredFlorist = restoredCard.sections.find(
          (s: any) => s.header && s.header.includes('FloristOne')
        );
        expect(restoredFlorist).toBeDefined();
      }

      // Invoking onRegenerateGreeting preserves the active Warm tone and rotates template variants
      const regenResponse = AddOn.onRegenerateGreeting({
        parameters: regenBtn.onClickAction.parameters,
      });
      expect(regenResponse.type).toBe('ActionResponse');
      expect(regenResponse.notification.text).toContain('warm');
      expect(regenResponse.navigation).not.toBeNull();
      expect(regenResponse.navigation.type).toBe('Navigation');

      const updatedCard = regenResponse.navigation.updateCard;
      expect(updatedCard).not.toBeNull();
      const updatedToneSelector = updatedCard.sections[1].widgets.find(
        (w: any) => w.type === 'SelectionInput' && w.fieldName === 'greetingTone'
      );
      expect(updatedToneSelector.items.find((i: any) => i.value === 'warm').selected).toBe(true);
      expect(updatedToneSelector.items.find((i: any) => i.value === 'fun').selected).toBe(false);

      const updatedGreetingInput = updatedCard.sections[1].widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
      );
      expect(updatedGreetingInput.value).not.toBe(greetingInput.value);
      expect(updatedGreetingInput.value).toContain('Sarah');
    } finally {
      jest.useRealTimers();
    }
  });

  test('Delivery policy banner & Calendar v3 start.date support in GAS celebration card', () => {
    jest.useFakeTimers({ now: new Date('2026-12-01T15:00:00Z') });
    const core = require('../../shared/CoreEngine.js');
    const v3Event = {
      id: 'evt_policy_sat',
      summary: "Maya's Birthday",
      start: { date: '2026-12-12' },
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
        v3Event,
        classification,
        core,
        'primary',
        'evt_policy_sat',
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
        String(b.text || '').includes('Send $25 Giftcards.com')
      );
      expect(digitalFallbackBtn).toBeDefined();
      expect(digitalFallbackBtn.openLink.url).toMatch(/^https:\/\//);
    } finally {
      core.resetPartnerCredentials();
      jest.useRealTimers();
    }
  });

  it('renders CardService.newDatePicker and quick-shift buttons in GAS floristSection and updates delivery_date on every order button via onSelectDeliveryDate and onShiftDeliveryDate', () => {
    const core = require('../CoreEngine.js');
    jest.useFakeTimers();
    // Thu, May 14, 2026 at 10:00 AM UTC
    jest.setSystemTime(new Date('2026-05-14T15:00:00.000Z'));
    try {
      const evtId = 'evt_gas_sunday_shift';
      const sundayEvent = {
        id: evtId,
        summary: "Sarah's Birthday",
        start: { date: '2026-05-17' },
        end: { date: '2026-05-18' },
      };
      (global as any).Calendar.Events.insert(sundayEvent, 'primary');

      const classification = core.classifyEvent(sundayEvent.summary);
      const card = AddOn.buildCelebrationCard(
        sundayEvent,
        classification,
        core,
        'primary',
        evtId,
        'en-US'
      );

      const floristSection = card.sections.find((s: any) =>
        String(s.header || '').includes('FloristOne')
      );
      expect(floristSection).toBeDefined();

      // DatePicker is rendered and pre-filled with shifted Saturday (2026-05-16)
      const datePicker = floristSection.widgets.find((w: any) => w.type === 'DatePicker');
      expect(datePicker).toBeDefined();
      expect(datePicker.fieldName).toBe('deliveryDate');
      expect(datePicker.valueInMsSinceEpoch).toBe(Date.UTC(2026, 4, 16));
      expect(datePicker.onChangeAction.functionName).toBe('onSelectDeliveryDate');

      // Quick-shift button set offers Saturday and Monday
      const shiftBtnSet = floristSection.widgets.find(
        (w: any) =>
          w.type === 'ButtonSet' &&
          w.buttons.some((b: any) => b.onClickAction?.functionName === 'onShiftDeliveryDate')
      );
      expect(shiftBtnSet).toBeDefined();
      expect(shiftBtnSet.buttons.map((b: any) => b.onClickAction.parameters.deliveryDate)).toEqual([
        '2026-05-16',
        '2026-05-18',
      ]);

      // All order buttons default to shifted Saturday instead of Sunday
      const initialOrderButtons = floristSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons)
        .filter((b: any) => String(b.openLink?.url || '').includes('floristone.com/cart.cfm'));
      expect(initialOrderButtons.length).toBeGreaterThan(0);
      initialOrderButtons.forEach((btn: any) => {
        expect(btn.openLink.url).toContain('delivery_date=2026-05-16');
      });

      // Clicking Monday quick-shift button re-renders floristSection with delivery_date=2026-05-18
      const mondayBtn = shiftBtnSet.buttons[1];
      const shiftRes = AddOn.onShiftDeliveryDate({
        parameters: mondayBtn.onClickAction.parameters,
      });
      const shiftedCard = shiftRes.navigation.updateCard;
      const shiftedFlorist = shiftedCard.sections.find((s: any) =>
        String(s.header || '').includes('FloristOne')
      );
      const shiftedOrderButtons = shiftedFlorist.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons)
        .filter((b: any) => String(b.openLink?.url || '').includes('floristone.com/cart.cfm'));
      expect(shiftedOrderButtons.length).toBeGreaterThan(0);
      shiftedOrderButtons.forEach((btn: any) => {
        expect(btn.openLink.url).toContain('delivery_date=2026-05-18');
      });

      // Picking a date in DatePicker via commonEventObject.formInputs re-renders with delivery_date=2026-05-19
      const pickRes = AddOn.onSelectDeliveryDate({
        parameters: datePicker.onChangeAction.parameters,
        commonEventObject: {
          formInputs: {
            deliveryDate: {
              dateInput: { msSinceEpoch: Date.UTC(2026, 4, 19) },
            },
          },
        },
      });
      const pickedCard = pickRes.navigation.updateCard;
      const pickedFlorist = pickedCard.sections.find((s: any) =>
        String(s.header || '').includes('FloristOne')
      );
      const pickedOrderButtons = pickedFlorist.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons)
        .filter((b: any) => String(b.openLink?.url || '').includes('floristone.com/cart.cfm'));
      expect(pickedOrderButtons.length).toBeGreaterThan(0);
      pickedOrderButtons.forEach((btn: any) => {
        expect(btn.openLink.url).toContain('delivery_date=2026-05-19');
      });

      // Overdue celebration never emits past delivery_date on FloristOne order buttons
      const overdueEvent = {
        id: 'evt_gas_overdue',
        summary: "Alex's Birthday",
        start: { date: '2026-05-13' },
        end: { date: '2026-05-14' },
      };
      const overdueCard = AddOn.buildCelebrationCard(
        overdueEvent,
        core.classifyEvent(overdueEvent.summary),
        core,
        'primary',
        'evt_gas_overdue',
        'en-US'
      );
      const overdueFlorist = overdueCard.sections.find((s: any) =>
        String(s.header || '').includes('FloristOne')
      );
      const overdueOrderButtons = overdueFlorist.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons)
        .filter((b: any) => String(b.openLink?.url || '').includes('floristone.com/cart.cfm'));
      expect(overdueOrderButtons.length).toBeGreaterThan(0);
      overdueOrderButtons.forEach((btn: any) => {
        expect(btn.openLink.url).not.toContain('delivery_date=2026-05-13');
        expect(btn.openLink.url).toContain('delivery_date=2026-05-14');
      });
    } finally {
      jest.useRealTimers();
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

  it('renders single editable greeting input, preserves selected tone on regenerate, and shares live edited text over HTTPS WhatsApp and Gmail compose', () => {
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
    expect(greetingSection.widgets.find((w: any) => w.type === 'DecoratedText')).toBeUndefined();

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
    expect(textInput.onChangeAction).toBeNull();

    // Selecting Formal directly rebuilds card with Formal tone selected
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
    const formalToneSelector = formalCard.sections[1].widgets.find(
      (w: any) => w.type === 'SelectionInput' && w.fieldName === 'greetingTone'
    );
    const formalInput = formalCard.sections[1].widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );
    const formalBtnSet = formalCard.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
    const formalRegenBtn = formalBtnSet.buttons.find((b: any) => b.text.includes('Regenerate'));
    const formalWaBtn = formalBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    const formalEmailBtn = formalBtnSet.buttons.find((b: any) => b.text.includes('Email'));

    expect(formalToneSelector.items.find((i: any) => i.value === 'formal').selected).toBe(true);
    expect(formalInput.value).toContain('continued success');

    // Clicking Regenerate while Formal is active preserves Formal tone and returns a different Formal template
    const regenFormalResp = AddOn.onRegenerateGreeting({
      parameters: formalRegenBtn.onClickAction.parameters,
      commonEventObject: {
        formInputs: {
          greetingTone: { stringInputs: { value: ['formal'] } },
        },
      },
    });
    const regenFormalCard = regenFormalResp.navigation.updateCard;
    const regenFormalTone = regenFormalCard.sections[1].widgets.find(
      (w: any) => w.type === 'SelectionInput' && w.fieldName === 'greetingTone'
    );
    const regenFormalInput = regenFormalCard.sections[1].widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );
    expect(regenFormalTone.items.find((i: any) => i.value === 'formal').selected).toBe(true);
    expect(regenFormalInput.value).not.toBe(formalInput.value);
    expect(regenFormalInput.value).toContain('Alex');

    // Clicking WhatsApp or Email immediately after editing reads live greetingText from formInput
    const customText = 'Warmest birthday wishes, Alex! Enjoy your special day 🎉';
    const waShareResp = AddOn.onShareGreetingWhatsApp({
      parameters: formalWaBtn.onClickOpenLinkAction.parameters,
      formInput: { greetingText: customText },
    });
    expect(waShareResp.type).toBe('ActionResponse');
    expect(waShareResp.openLink.url).toContain('https://api.whatsapp.com/send?text=');
    expect(decodeURIComponent(waShareResp.openLink.url)).toContain(customText);

    const emailShareResp = AddOn.onShareGreetingEmail({
      parameters: formalEmailBtn.onClickOpenLinkAction.parameters,
      commonEventObject: {
        formInputs: {
          greetingText: { stringInputs: { value: [customText] } },
        },
      },
    });
    expect(emailShareResp.type).toBe('ActionResponse');
    expect(emailShareResp.openLink.url).toContain('https://mail.google.com/mail/?view=cm&fs=1&su=');
    expect(emailShareResp.openLink.url).not.toContain('mailto:');
    expect(decodeURIComponent(emailShareResp.openLink.url)).toContain(customText);

    // Clearing greetingText falls back to the default generated greeting so share links are never empty
    const emptyWaResp = AddOn.onShareGreetingWhatsApp({
      parameters: formalWaBtn.onClickOpenLinkAction.parameters,
      formInput: { greetingText: '   ' },
    });
    expect(emptyWaResp.openLink.url).toContain('https://api.whatsapp.com/send?text=');
    expect(decodeURIComponent(emptyWaResp.openLink.url)).toContain('Alex');

    const emptyEmailResp = AddOn.onShareGreetingEmail({
      parameters: formalEmailBtn.onClickOpenLinkAction.parameters,
      formInput: { greetingText: '' },
    });
    expect(emptyEmailResp.openLink.url).toContain('https://mail.google.com/mail/?view=cm&fs=1&su=');
    expect(decodeURIComponent(emptyEmailResp.openLink.url)).toContain('Alex');
  });

  it('onSelectRelationship preserves milestone ordinals when milestoneNumber is provided and handles empty or invalid milestoneNumber safely', () => {
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_milestone_sarah_30',
      summary: "Sarah's 30th Birthday",
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });

    const initialCard = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_milestone_sarah_30' },
    });
    const greetingSection = initialCard.sections[1];
    const relSelector = greetingSection.widgets.find(
      (w: any) => w.type === 'SelectionInput' && w.fieldName === 'recipientRelationship'
    );
    expect(relSelector).toBeDefined();
    expect(relSelector.onChangeAction.functionName).toBe('onSelectRelationship');
    expect(relSelector.onChangeAction.parameters.milestoneNumber).toBe('30');

    // Selecting Family preserves the 30th milestone ordinal in Edit Greeting
    const familyResp = AddOn.onSelectRelationship({
      parameters: relSelector.onChangeAction.parameters,
      commonEventObject: {
        formInputs: {
          recipientRelationship: { stringInputs: { value: ['family'] } },
        },
      },
    });
    expect(familyResp.type).toBe('ActionResponse');
    const familyCard = familyResp.navigation.updateCard;
    const familyGreetingInput = familyCard.sections[1].widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );
    expect(familyGreetingInput.value).toContain('30th');
    expect(familyGreetingInput.value).toContain('Sarah');

    const familyBtnSet = familyCard.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
    const familyWaBtn = familyBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    const familyEmailBtn = familyBtnSet.buttons.find((b: any) => b.text.includes('Email'));
    expect(familyWaBtn.onClickOpenLinkAction.functionName).toBe('onShareGreetingWhatsApp');
    expect(familyWaBtn.onClickAction).toBeNull();
    expect(familyEmailBtn.onClickOpenLinkAction.functionName).toBe('onShareGreetingEmail');
    expect(familyEmailBtn.onClickAction).toBeNull();

    // Empty milestoneNumber generates a valid non-milestone greeting without NaN
    const emptyMilestoneResp = AddOn.onSelectRelationship({
      parameters: {
        ...relSelector.onChangeAction.parameters,
        milestoneNumber: '',
      },
      commonEventObject: {
        formInputs: {
          recipientRelationship: { stringInputs: { value: ['colleague'] } },
        },
      },
    });
    const emptyMilestoneInput = emptyMilestoneResp.navigation.updateCard.sections[1].widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );
    expect(emptyMilestoneInput.value).toContain('Sarah');
    expect(emptyMilestoneInput.value).not.toContain('NaN');
    expect(emptyMilestoneInput.value).not.toContain('30th');

    // Non-numeric milestoneNumber falls back cleanly without NaN
    const invalidMilestoneResp = AddOn.onSelectRelationship({
      parameters: {
        ...relSelector.onChangeAction.parameters,
        milestoneNumber: 'not-a-number',
      },
      commonEventObject: {
        formInputs: {
          recipientRelationship: { stringInputs: { value: ['partner'] } },
        },
      },
    });
    const invalidMilestoneInput =
      invalidMilestoneResp.navigation.updateCard.sections[1].widgets.find(
        (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
      );
    expect(invalidMilestoneInput.value).toContain('Sarah');
    expect(invalidMilestoneInput.value).not.toContain('NaN');
  });

  it('onCalendarHomepage renders Account & Authorization section with active identity and Re-authorize Calendar Access button wired to onForceReauthorization', () => {
    const invalidateAuthMock = jest.fn();
    (global as any).ScriptApp.invalidateAuth = invalidateAuthMock;
    (global as any).Session = {
      getActiveUser: () => ({ getEmail: () => 'alex.workspace@company.com' }),
    };

    try {
      const card = AddOn.onCalendarHomepage({});
      const accountSection = card.sections.find(
        (s: any) => s.header && s.header.includes('Account & Authorization')
      );
      expect(accountSection).toBeDefined();

      const identityWidget = accountSection.widgets.find((w: any) => w.type === 'DecoratedText');
      expect(identityWidget).toBeDefined();
      expect(identityWidget.text).toContain('alex.workspace@company.com');

      const btnSet = accountSection.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(btnSet).toBeDefined();
      const reauthBtn = btnSet.buttons.find((b: any) =>
        b.text.includes('Re-authorize Calendar Access')
      );
      expect(reauthBtn).toBeDefined();
      expect(reauthBtn.onClickAction.functionName).toBe('onForceReauthorization');

      const actionResp = AddOn.onForceReauthorization({});
      expect(invalidateAuthMock).toHaveBeenCalledTimes(1);
      expect(actionResp.type).toBe('ActionResponse');
      expect(actionResp.notification.text).toContain('authorization refreshed');
      expect(actionResp.navigation.type).toBe('Navigation');
      expect(actionResp.navigation.updateCard.type).toBe('Card');
    } finally {
      delete (global as any).ScriptApp.invalidateAuth;
      delete (global as any).Session;
    }
  });

  it('supports Not a celebration dismiss (persisting ignore, clearing Yearly links & popup reminders while preserving user notes/reminders), Restore, and skipping ignored events in sync', () => {
    const startDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const yearly7dMins = AddOn.getReminderMinutesFor11Am({ start: { date: startDate } }, 7);
    const yearly3dMins = AddOn.getReminderMinutesFor11Am({ start: { date: startDate } }, 3);

    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_dismiss_gas_1',
      summary: "Taylor's Birthday 🎂",
      description:
        'Bring homemade cake.\n\n🎁 Yearly — Quick Gift & Flowers\n<a href="https://www.floristone.com/cart.cfm?dcode=B07&source_id=aff&affiliateid=2026097209">Order</a>',
      start: { date: startDate },
      end: { date: startDate },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 1440 },
          { method: 'popup', minutes: yearly7dMins },
          { method: 'popup', minutes: yearly3dMins },
        ],
      },
    });

    // Open event -> celebration card includes "Not a celebration" button
    const openCard = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_dismiss_gas_1' },
    });
    const allButtons = openCard.sections.flatMap((s: any) =>
      (s.widgets || []).flatMap((w: any) => (w.type === 'ButtonSet' ? w.buttons || [] : []))
    );
    const dismissBtn = allButtons.find((b: any) => b.text === 'Not a celebration');
    expect(dismissBtn).toBeDefined();
    expect(dismissBtn.onClickAction.functionName).toBe('onDismissCelebration');

    // Dismiss event
    const dismissResp = AddOn.onDismissCelebration({
      parameters: dismissBtn.onClickAction.parameters,
    });
    expect(dismissResp.type).toBe('ActionResponse');
    expect(AddOn.isEventIgnored('evt_dismiss_gas_1', "Taylor's Birthday 🎂")).toBe(true);

    // Verify Yearly links & popup reminders were cleared while user note and email reminder were preserved
    const updatedEvent = (global as any).Calendar.Events.get('primary', 'evt_dismiss_gas_1');
    expect(updatedEvent.description).toContain('Bring homemade cake.');
    expect(updatedEvent.description).not.toContain('floristone.com');
    expect(updatedEvent.reminders.overrides).toEqual([{ method: 'email', minutes: 1440 }]);

    // Dismissed card offers Restore button with event title context
    const dismissedCard = dismissResp.navigation.updateCard;
    expect(dismissedCard.header.subtitle).toBe('Dismissed Event');
    const dismissedButtons = dismissedCard.sections.flatMap((s: any) =>
      (s.widgets || []).flatMap((w: any) => (w.type === 'ButtonSet' ? w.buttons || [] : []))
    );
    const restoreBtn = dismissedButtons.find(
      (b: any) => b.onClickAction && b.onClickAction.functionName === 'onRestoreCelebration'
    );
    expect(restoreBtn).toBeDefined();
    expect(restoreBtn.text).toBe("Restore Taylor's Birthday 🎂");
    expect(restoreBtn.onClickAction.functionName).toBe('onRestoreCelebration');

    // Re-opening event renders dismissed card
    const reopenedCard = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_dismiss_gas_1' },
    });
    expect(reopenedCard.header.subtitle).toBe('Dismissed Event');

    // Manual sync and weekly trigger both skip the dismissed event
    const patchSpy = jest.spyOn((global as any).Calendar.Events, 'patch');
    try {
      AddOn.onSyncAllCelebrations({ parameters: { syncWindowDays: '30' } });
      AddOn.autoSyncWeeklyTrigger();
      expect(patchSpy).not.toHaveBeenCalled();
    } finally {
      patchSpy.mockRestore();
    }

    // Restore event -> removes from ignore list and updates card back to celebration card
    const restoreResp = AddOn.onRestoreCelebration({
      parameters: restoreBtn.onClickAction.parameters,
    });
    expect(AddOn.isEventIgnored('evt_dismiss_gas_1', "Taylor's Birthday 🎂")).toBe(false);
    expect(restoreResp.navigation.updateCard.header.subtitle).not.toBe('Dismissed Event');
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
      'en-GB'
    );
    const ukGreetingSection = ukCard.sections[1];
    const ukBtnSet = ukGreetingSection.widgets.find((w: any) => w.type === 'ButtonSet');
    const ukWaBtn = ukBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    const ukEmailBtn = ukBtnSet.buttons.find((b: any) => b.text.includes('Email'));

    expect(ukWaBtn.onClickOpenLinkAction.parameters.giftLink).toBe('');
    const ukWaResp = AddOn.onShareGreetingWhatsApp({
      parameters: ukWaBtn.onClickOpenLinkAction.parameters,
    });
    const ukEmailResp = AddOn.onShareGreetingEmail({
      parameters: ukEmailBtn.onClickOpenLinkAction.parameters,
    });
    expect(decodeURIComponent(ukWaResp.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(ukEmailResp.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(ukWaResp.openLink.url)).toContain('Sarah');

    // North America locale (en-US) renders includeGiftLink toggle and omits raw FloristOne cart URL from share links
    const usCard = AddOn.buildCelebrationCard(
      sampleEvent,
      classification,
      CoreEngine,
      'primary',
      'evt_intl_1',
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
    expect(toggleWidget.title).toContain('Greeting only');
    const usWaResp = AddOn.onShareGreetingWhatsApp({
      parameters: usWaBtn.onClickOpenLinkAction.parameters,
    });
    expect(decodeURIComponent(usWaResp.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(usWaResp.openLink.url)).toContain('Sarah');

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
    const offToggleWidget = offCard.sections[1].widgets.find(
      (w: any) => w.type === 'SelectionInput' && w.fieldName === 'includeGiftLink'
    );
    expect(offToggleWidget.title).toContain('Greeting only');
    const offBtnSet = offCard.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
    const offWaBtn = offBtnSet.buttons.find((b: any) => b.text.includes('WhatsApp'));
    const offEmailBtn = offBtnSet.buttons.find((b: any) => b.text.includes('Email'));

    const offWaShare = AddOn.onShareGreetingWhatsApp({
      parameters: offWaBtn.onClickOpenLinkAction.parameters,
      commonEventObject: {
        formInputs: {
          greetingText: {
            stringInputs: { value: ['Happy Birthday, Sarah! Have a wonderful day!'] },
          },
        },
      },
    });
    const offEmailShare = AddOn.onShareGreetingEmail({
      parameters: offEmailBtn.onClickOpenLinkAction.parameters,
      commonEventObject: {
        formInputs: {
          greetingText: {
            stringInputs: { value: ['Happy Birthday, Sarah! Have a wonderful day!'] },
          },
        },
      },
    });
    expect(decodeURIComponent(offWaShare.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(offEmailShare.openLink.url)).not.toContain('floristone.com');
    expect(decodeURIComponent(offWaShare.openLink.url)).toContain(
      'Happy Birthday, Sarah! Have a wonderful day!'
    );

    // Address-less gift link section is omitted when unconfigured and rendered when GOODY_PARTNER_ID is enabled
    expect(
      usCard.sections.find((s: any) => String(s.header || '').includes('Send Without Address'))
    ).toBeUndefined();

    try {
      CoreEngine.configurePartnerCredentials({ GOODY_PARTNER_ID: 'verified_goody_gas_1' });
      const addrCard = AddOn.buildCelebrationCard(
        sampleEvent,
        classification,
        CoreEngine,
        'primary',
        'evt_intl_1',
        'en-US'
      );
      const addrSection = addrCard.sections.find((s: any) =>
        String(s.header || '').includes('Send Without Address')
      );
      expect(addrSection).toBeDefined();
      const addrBtnSet = addrSection.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(addrBtnSet.buttons.length).toBe(4);
      const cardFilledButtons = addrCard.sections.flatMap((s: any) =>
        s.widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((w: any) => w.buttons)
          .filter((b: any) => b.style === 'FILLED')
      );
      expect(cardFilledButtons.length).toBe(1);
      expect(['FILLED', 'OUTLINED']).toContain(addrBtnSet.buttons[1].style);
      expect(addrBtnSet.buttons[1].openLink.url).toMatch(/^https:\/\/www\.ongoody\.com\/\?/);
      expect(addrBtnSet.buttons[1].openLink.url).toContain('partner=verified_goody_gas_1');
    } finally {
      CoreEngine.resetPartnerCredentials();
    }
  });

  it('displays turning-age milestone subtitle and propagates milestoneNumber through greeting regeneration and tone changes', () => {
    const milestoneEvent = {
      id: 'evt-sarah-30th',
      summary: "Sarah's Birthday (1996)",
      description: '',
      start: { date: '2026-11-15' },
      end: { date: '2026-11-16' },
    };
    MockCalendarAdvancedService.addEvent('primary', milestoneEvent);

    const card = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt-sarah-30th' },
      commonEventObject: { userLocale: 'en-US' },
    });

    expect(card.header.subtitle).toBe("Sarah's 30th Birthday ✨");

    const greetingInput = card.sections[1].widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );
    expect(greetingInput).toBeDefined();
    expect(greetingInput.value).toContain('Happy 30th Birthday, Sarah!');

    const btnSet = card.sections[1].widgets.find((w: any) => w.type === 'ButtonSet');
    const regenBtn = btnSet.buttons.find((b: any) => b.text.includes('Regenerate'));
    expect(regenBtn.onClickAction.parameters.milestoneNumber).toBe('30');
    expect(regenBtn.onClickAction.parameters.milestoneLabel).toBe('30th Birthday');
    expect(regenBtn.onClickAction.parameters.isMilestone).toBe('true');

    // Regenerating greeting preserves 30th age and card subtitle
    const regenResp = AddOn.onRegenerateGreeting({
      parameters: regenBtn.onClickAction.parameters,
    });
    const regenCard = regenResp.navigation.updateCard;
    expect(regenCard.header.subtitle).toBe("Sarah's 30th Birthday ✨");
    const regenInput = regenCard.sections[1].widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );
    expect(regenInput.value).toContain('30th');

    // Switching tone to fun preserves 30th age
    const toneResp = AddOn.onSelectGreetingTone({
      parameters: regenBtn.onClickAction.parameters,
      commonEventObject: {
        formInputs: {
          greetingTone: { stringInputs: { value: ['fun'] } },
        },
      },
    });
    const toneCard = toneResp.navigation.updateCard;
    const toneInput = toneCard.sections[1].widgets.find(
      (w: any) => w.type === 'TextInput' && w.fieldName === 'greetingText'
    );
    expect(toneInput.value).toContain('30th Birthday');
  });

  it('hydrates partner credentials from ScriptProperties into CoreEngine and updates Send Without Address and Affiliate Disclosure', () => {
    AutoGifterCore.resetPartnerCredentials();
    try {
      const scriptProps = MockPropertiesService.getScriptProperties();
      scriptProps.setProperty('GOODY_PARTNER_ID', 'script_prop_goody_42');
      scriptProps.setProperty('GIFTCARDS_COM_AFFILIATE_ID', '   ');
      scriptProps.setProperty('IMPACT_PARTNER_ID', 'script_prop_impact_9');
      scriptProps.setProperty('CJ_PUBLISHER_ID', 'script_prop_cj_7');
      scriptProps.setProperty('TARGET_IMPACT_PARTNER_ID', 'script_prop_target_3');

      const birthdayEvent = {
        id: 'evt-alex-goody-hydrate',
        summary: "Alex's Birthday",
        description: '',
        start: { date: '2026-12-30' },
        end: { date: '2026-12-31' },
      };
      MockCalendarAdvancedService.addEvent('primary', birthdayEvent);

      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt-alex-goody-hydrate' },
        commonEventObject: { userLocale: 'en-US' },
      });

      const addrSection = card.sections.find((s: any) =>
        String(s.header || '').includes('Send Without Address')
      );
      expect(addrSection).toBeDefined();
      const addrBtnSet = addrSection.widgets.find((w: any) => w.type === 'ButtonSet');
      expect(addrBtnSet.buttons.length).toBe(4);
      const cardFilledButtons = card.sections.flatMap((s: any) =>
        s.widgets
          .filter((w: any) => w.type === 'ButtonSet')
          .flatMap((w: any) => w.buttons)
          .filter((b: any) => b.style === 'FILLED')
      );
      expect(cardFilledButtons.length).toBe(1);
      expect(['FILLED', 'OUTLINED']).toContain(addrBtnSet.buttons[1].style);
      expect(addrBtnSet.buttons[1].openLink.url).toMatch(/^https:\/\/www\.ongoody\.com\/\?/);
      expect(addrBtnSet.buttons[1].openLink.url).toContain('partner=script_prop_goody_42');

      // Blank GIFTCARDS_COM_AFFILIATE_ID stays hidden (fail closed)
      const gcSection = card.sections.find((s: any) =>
        String(s.header || '').includes('Digital Gift Cards')
      );
      expect(gcSection).toBeUndefined();

      // Disclosure names FloristOne and Goody accurately as bouquets or gift links
      const disclosureSection = card.sections.find((s: any) =>
        String(s.header || '').includes('Affiliate Disclosure')
      );
      expect(disclosureSection).toBeDefined();
      const disclosureLabel = disclosureSection.widgets[0].bottomLabel;
      expect(disclosureLabel).toContain('bouquets or gift links');
      expect(disclosureLabel).toContain('FloristOne');
      expect(disclosureLabel).toContain('Goody');
      expect(disclosureLabel).not.toContain('Goody Gift Link');
      expect(disclosureLabel).not.toContain('digital gift cards');

      // Homepage also hydrates and reflects Goody in its disclosure
      AutoGifterCore.resetPartnerCredentials();
      const homeCard = AddOn.onCalendarHomepage({});
      const homeDisclosure = homeCard.sections.find((s: any) =>
        String(s.header || '').includes('Affiliate Disclosure')
      );
      expect(homeDisclosure).toBeDefined();
      expect(homeDisclosure.widgets[0].bottomLabel).toContain('Goody');
      expect(homeDisclosure.widgets[0].bottomLabel).toContain('gift links');

      // Action callbacks via resolveCalendarActionContext also hydrate credentials
      AutoGifterCore.resetPartnerCredentials();
      const regenResp = AddOn.onRegenerateGreeting({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt-alex-goody-hydrate',
          recipientName: 'Alex',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          userLocale: 'en-US',
        },
      });
      const regenCard = regenResp.navigation.updateCard;
      expect(
        regenCard.sections.find((s: any) => String(s.header || '').includes('Send Without Address'))
      ).toBeDefined();
    } finally {
      AutoGifterCore.resetPartnerCredentials();
    }
  });

  it('ignores placeholder or throwing ScriptProperties and preserves FloristOne fallback', () => {
    AutoGifterCore.resetPartnerCredentials();
    const originalGetScriptProperties = (global as any).PropertiesService.getScriptProperties;
    try {
      // Placeholder ID must fail closed
      const scriptProps = MockPropertiesService.getScriptProperties();
      scriptProps.setProperty('GOODY_PARTNER_ID', 'yearly_goody_partner');
      scriptProps.setProperty('GIFTCARDS_COM_AFFILIATE_ID', 'yearly_gc_partner');

      const evt = {
        id: 'evt-placeholder-check',
        summary: "Jordan's Birthday",
        description: '',
        start: { date: '2026-12-30' },
        end: { date: '2026-12-31' },
      };
      const classification = AutoGifterCore.classifyEvent(evt.summary);

      const placeholderCard = AddOn.buildCelebrationCard(
        evt,
        classification,
        AutoGifterCore,
        'primary',
        evt.id,
        'en-US'
      );
      expect(
        placeholderCard.sections.find((s: any) =>
          String(s.header || '').includes('Send Without Address')
        )
      ).toBeUndefined();
      const placeholderDisclosure = placeholderCard.sections.find((s: any) =>
        String(s.header || '').includes('Affiliate Disclosure')
      );
      expect(placeholderDisclosure.widgets[0].bottomLabel).toContain('FloristOne');
      expect(placeholderDisclosure.widgets[0].bottomLabel).not.toContain('Goody');

      // Throwing PropertiesService.getScriptProperties() must not crash rendering
      AutoGifterCore.resetPartnerCredentials();
      (global as any).PropertiesService.getScriptProperties = () => {
        throw new Error('Permission denied');
      };

      const resilientCard = AddOn.buildCelebrationCard(
        evt,
        classification,
        AutoGifterCore,
        'primary',
        evt.id,
        'en-US'
      );
      expect(resilientCard.type).toBe('Card');
      expect(
        resilientCard.sections.find((s: any) => String(s.header || '').includes('FloristOne'))
      ).toBeDefined();
    } finally {
      (global as any).PropertiesService.getScriptProperties = originalGetScriptProperties;
      AutoGifterCore.resetPartnerCredentials();
    }
  });

  it('escapes untrusted HTML in Sent Gifts, Dismissed Events, Gift Sent status, and Recent Sent Gifts while preserving raw action params', () => {
    const dismissMarker = '</b><font color="#ff0000">MARKER_DISMISS</font><b>';
    const sentMarker = '</b><font color="#00aa00">MARKER_SENT</font><b>';
    const dismissTitle = 'Alice Birthday ' + dismissMarker;
    const recipientName = "O'B & Co " + sentMarker;
    const giftName = 'Roses & Lilies ' + sentMarker;

    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_malicious_dismiss',
      summary: dismissTitle,
      start: { date: '2026-10-18' },
      end: { date: '2026-10-19' },
    });
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_malicious_sent',
      summary: "Bob's Birthday",
      start: { date: '2026-10-20' },
      end: { date: '2026-10-21' },
    });

    AddOn.onDismissCelebration({
      parameters: {
        calendarId: 'primary',
        eventId: 'evt_malicious_dismiss',
        title: dismissTitle,
      },
    });
    AddOn.onManualMarkSent({
      parameters: {
        calendarId: 'primary',
        eventId: 'evt_malicious_sent',
        recipientName,
        giftName,
        celebrationType: 'birthday',
        eventDate: '2026-10-20',
      },
    });

    const homeCard = AddOn.onCalendarHomepage({});
    const homeSentSection = homeCard.sections.find((s: any) =>
      String(s.header || '').includes('Sent Gifts')
    );
    expect(homeSentSection).toBeDefined();
    const homeSentWidget = homeSentSection.widgets.find((w: any) => w.type === 'DecoratedText');
    expect(homeSentWidget).toBeDefined();
    expect(homeSentWidget.text).toContain('MARKER_SENT');
    expect(homeSentWidget.text).toContain('&lt;/b&gt;&lt;font color=&quot;#00aa00&quot;&gt;');
    expect(homeSentWidget.text).toContain('O&#39;B &amp; Co');
    expect(homeSentWidget.text).not.toContain(sentMarker);
    expect(homeSentWidget.text).not.toContain('&amp;amp;');

    const undoBtn = homeSentSection.widgets
      .filter((w: any) => w.type === 'ButtonSet')
      .flatMap((w: any) => w.buttons)
      .find((b: any) => b.onClickAction && b.onClickAction.functionName === 'onUndoMarkSent');
    expect(undoBtn).toBeDefined();
    expect(undoBtn.onClickAction.parameters.recipientName).toBe(recipientName);

    const homeDismissedSection = homeCard.sections.find((s: any) =>
      String(s.header || '').includes('Dismissed Events')
    );
    expect(homeDismissedSection).toBeDefined();
    const homeDismissedWidget = homeDismissedSection.widgets.find(
      (w: any) => w.type === 'DecoratedText'
    );
    expect(homeDismissedWidget).toBeDefined();
    expect(homeDismissedWidget.text).toContain('MARKER_DISMISS');
    expect(homeDismissedWidget.text).toContain('&lt;/b&gt;&lt;font color=&quot;#ff0000&quot;&gt;');
    expect(homeDismissedWidget.text).not.toContain(dismissMarker);

    const restoreBtn = homeDismissedSection.widgets
      .filter((w: any) => w.type === 'ButtonSet')
      .flatMap((w: any) => w.buttons)
      .find((b: any) => b.onClickAction && b.onClickAction.functionName === 'onRestoreCelebration');
    expect(restoreBtn).toBeDefined();
    expect(restoreBtn.onClickAction.parameters.title).toBe(dismissTitle);

    const eventCard = AddOn.onCalendarEventOpen({
      calendar: { calendarId: 'primary', id: 'evt_malicious_sent' },
    });
    const sentStatusWidget = eventCard.sections
      .flatMap((s: any) => s.widgets || [])
      .find((w: any) => w.type === 'DecoratedText' && String(w.text || '').includes('Gift Sent'));
    expect(sentStatusWidget).toBeDefined();
    expect(sentStatusWidget.bottomLabel).toContain('MARKER_SENT');
    expect(sentStatusWidget.bottomLabel).toContain('Roses &amp; Lilies');
    expect(sentStatusWidget.bottomLabel).toContain(
      '&lt;/b&gt;&lt;font color=&quot;#00aa00&quot;&gt;'
    );
    expect(sentStatusWidget.bottomLabel).not.toContain(sentMarker);

    const recentSentSection = eventCard.sections.find((s: any) =>
      String(s.header || '').includes('Recent Sent Gifts')
    );
    expect(recentSentSection).toBeDefined();
    const recentSentWidget = recentSentSection.widgets.find((w: any) => w.type === 'DecoratedText');
    expect(recentSentWidget).toBeDefined();
    expect(recentSentWidget.text).toContain('MARKER_SENT');
    expect(recentSentWidget.text).toContain('&lt;/b&gt;&lt;font color=&quot;#00aa00&quot;&gt;');
    expect(recentSentWidget.text).toContain('O&#39;B &amp; Co');
    expect(recentSentWidget.text).not.toContain(sentMarker);

    // Undo and Restore still work with raw unescaped parameters
    AddOn.onUndoMarkSent({ parameters: undoBtn.onClickAction.parameters });
    AddOn.onRestoreCelebration({ parameters: restoreBtn.onClickAction.parameters });
    const homeAfter = AddOn.onCalendarHomepage({});
    expect(
      homeAfter.sections.find((s: any) => String(s.header || '').includes('Sent Gifts'))
    ).toBeUndefined();
    expect(
      homeAfter.sections.find((s: any) => String(s.header || '').includes('Dismissed Events'))
    ).toBeUndefined();
  });

  it('persists deliveryZip and floralPreferences in GAS, forwards validated ZIP to FloristOne URLs, warns on unsupported ZIP with digital fallback, and filters floral facets', () => {
    const evtId = 'evt_gas_floral_zip_1';
    const calEvent = {
      id: evtId,
      summary: "Hannah's Birthday 🎂",
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    };
    (global as any).Calendar.Events.insert(calEvent, 'primary');

    // 1. Save recipient profile with US ZIP + floral preferences
    const saveRes = AddOn.onSaveRecipientProfile({
      parameters: {
        calendarId: 'primary',
        eventId: evtId,
        recipientName: 'Hannah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        userLocale: 'en-US',
      },
      commonEventObject: {
        formInputs: {
          greetingTone: { stringInputs: { value: ['warm'] } },
          relationship: { stringInputs: { value: ['friend'] } },
          giftNotes: { stringInputs: { value: ['Loves roses'] } },
          deliveryZip: { stringInputs: { value: ['10001'] } },
          floralCategory: { stringInputs: { value: ['bouquet'] } },
          floralStemType: { stringInputs: { value: ['roses'] } },
          floralAttributes: { stringInputs: { value: ['vaseIncluded'] } },
        },
      },
    });
    expect(saveRes.type).toBe('ActionResponse');
    const savedCard = saveRes.navigation.updateCard;
    const floristSection = savedCard.sections.find(
      (s: any) => s.header && s.header.includes('FloristOne')
    );
    expect(floristSection).toBeDefined();
    const firstOrderBtn = floristSection.widgets.find(
      (w: any) => w.type === 'ButtonSet' && w.buttons.some((b: any) => b.openLink)
    ).buttons[0];
    expect(firstOrderBtn.openLink.url).toContain('zip=10001');

    // 2. Apply unsupported UK postal code -> shows warning + digital gift card fallback
    const ukRes = AddOn.onApplyFloralFilters({
      parameters: {
        calendarId: 'primary',
        eventId: evtId,
        recipientName: 'Hannah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        userLocale: 'en-US',
      },
      commonEventObject: {
        formInputs: {
          deliveryZip: { stringInputs: { value: ['SW1A 1AA'] } },
          floralCategory: { stringInputs: { value: [''] } },
        },
      },
    });
    const ukCard = ukRes.navigation.updateCard;
    const filterSection = ukCard.sections.find(
      (s: any) => s.header && s.header.includes('Delivery ZIP & Floral Filters')
    );
    expect(filterSection).toBeDefined();
    const warningWidget = filterSection.widgets.find(
      (w: any) =>
        w.type === 'DecoratedText' &&
        String(w.topLabel || '').includes('Unsupported Delivery Postal Code')
    );
    expect(warningWidget).toBeDefined();
    const ukFloristSection = ukCard.sections.find(
      (s: any) => s.header && s.header.includes('FloristOne')
    );
    expect(ukFloristSection).toBeDefined();
    const ukOrderBtn = ukFloristSection.widgets.find(
      (w: any) => w.type === 'ButtonSet' && w.buttons.some((b: any) => b.openLink)
    ).buttons[0];
    expect(ukOrderBtn.openLink.url).not.toContain('zip=');

    // 3. Clear floral filters resets active facets
    const clearRes = AddOn.onClearFloralFilters({
      parameters: {
        calendarId: 'primary',
        eventId: evtId,
        recipientName: 'Hannah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        userLocale: 'en-US',
      },
    });
    expect(clearRes.type).toBe('ActionResponse');
    expect(clearRes.notification.text).toContain('Cleared all floral & budget filters');
  });

  it('bulk-loads UserProperties and ScriptProperties once per render in onCalendarEventOpen and onSelectGreetingTone (0 getProperty calls, <= 2 read RPCs)', () => {
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_bulk_props_sarah',
      summary: "Sarah's Birthday 🎂",
      description: 'Dinner at 7pm',
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });

    const userProps = MockPropertiesService.getUserProperties();
    const scriptProps = MockPropertiesService.getScriptProperties();
    userProps.setProperty('autogifter_reminders', '[14,7]');
    userProps.setProperty(
      'AUTOGIFTER_GIFT_HISTORY',
      JSON.stringify([
        {
          eventId: 'evt_other_1',
          recipientName: 'Alex',
          celebrationType: 'birthday',
          eventDate: '2026-09-01',
          year: 2026,
          giftName: 'Birthday Roses',
          status: 'sent',
          timestamp: '2026-09-01T12:00:00.000Z',
        },
      ])
    );

    const userGetPropertySpy = jest.spyOn(userProps, 'getProperty');
    const userGetPropertiesSpy = jest.spyOn(userProps, 'getProperties');
    const scriptGetPropertySpy = jest.spyOn(scriptProps, 'getProperty');
    const scriptGetPropertiesSpy = jest.spyOn(scriptProps, 'getProperties');

    try {
      const openCard = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_bulk_props_sarah' },
      });
      expect(openCard.type).toBe('Card');

      const openReadRpcs =
        userGetPropertySpy.mock.calls.length +
        userGetPropertiesSpy.mock.calls.length +
        scriptGetPropertySpy.mock.calls.length +
        scriptGetPropertiesSpy.mock.calls.length;
      expect(userGetPropertySpy).toHaveBeenCalledTimes(0);
      expect(scriptGetPropertySpy).toHaveBeenCalledTimes(0);
      expect(userGetPropertiesSpy.mock.calls.length).toBeLessThanOrEqual(1);
      expect(scriptGetPropertiesSpy.mock.calls.length).toBeLessThanOrEqual(1);
      expect(openReadRpcs).toBeLessThanOrEqual(2);

      // Verify recent sent gifts section rendered from bulk-loaded map
      const recentSection = openCard.sections.find((s: any) =>
        String(s.header || '').includes('Recent Sent Gifts')
      );
      expect(recentSection).toBeDefined();

      userGetPropertySpy.mockClear();
      userGetPropertiesSpy.mockClear();
      scriptGetPropertySpy.mockClear();
      scriptGetPropertiesSpy.mockClear();

      const toneResp = AddOn.onSelectGreetingTone({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_bulk_props_sarah',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          currentTone: 'warm',
          relationship: 'friend',
        },
        commonEventObject: {
          formInputs: {
            greetingTone: { stringInputs: { value: ['fun'] } },
          },
        },
      });
      expect(toneResp.type).toBe('ActionResponse');
      expect(toneResp.notification.text).toContain('fun');

      const toneReadRpcs =
        userGetPropertySpy.mock.calls.length +
        userGetPropertiesSpy.mock.calls.length +
        scriptGetPropertySpy.mock.calls.length +
        scriptGetPropertiesSpy.mock.calls.length;
      expect(userGetPropertySpy).toHaveBeenCalledTimes(0);
      expect(scriptGetPropertySpy).toHaveBeenCalledTimes(0);
      expect(userGetPropertiesSpy.mock.calls.length).toBeLessThanOrEqual(1);
      expect(scriptGetPropertiesSpy.mock.calls.length).toBeLessThanOrEqual(1);
      expect(toneReadRpcs).toBeLessThanOrEqual(2);

      // Verify freshly written tone is persisted and reflected in rebuilt card
      const updatedCard = toneResp.navigation.updateCard;
      const toneWidget = updatedCard.sections
        .flatMap((s: any) => s.widgets || [])
        .find((w: any) => w.fieldName === 'greetingTone');
      expect(toneWidget).toBeDefined();
      const selectedToneItem = toneWidget.items.find((i: any) => i.selected);
      expect(selectedToneItem?.value).toBe('fun');
    } finally {
      userGetPropertySpy.mockRestore();
      userGetPropertiesSpy.mockRestore();
      scriptGetPropertySpy.mockRestore();
      scriptGetPropertiesSpy.mockRestore();
    }
  });

  it('benchmark: simulated 30ms/RPC PropertiesService delay confirms <= 2 read RPCs and >= 85% RPC reduction vs 14-17 RPC baseline', () => {
    MockCalendarAdvancedService.addEvent('primary', {
      id: 'evt_bench_sarah',
      summary: "Sarah's Birthday 🎂",
      description: 'Dinner at 7pm',
      start: { date: '2026-10-15' },
      end: { date: '2026-10-16' },
    });

    const userProps = MockPropertiesService.getUserProperties();
    const scriptProps = MockPropertiesService.getScriptProperties();
    const SIMULATED_RPC_DELAY_MS = 30;
    const BASELINE_MIN_RPCS = 14;

    const busyWait = (ms: number) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        // intentional synchronous wait to simulate blocking Apps Script RPC latency
      }
    };

    let readRpcCount = 0;
    const origUserGetProp = userProps.getProperty.bind(userProps);
    const origUserGetProps = userProps.getProperties.bind(userProps);
    const origScriptGetProp = scriptProps.getProperty.bind(scriptProps);
    const origScriptGetProps = scriptProps.getProperties.bind(scriptProps);

    const spies = [
      jest.spyOn(userProps, 'getProperty').mockImplementation((key: string) => {
        readRpcCount += 1;
        busyWait(SIMULATED_RPC_DELAY_MS);
        return origUserGetProp(key);
      }),
      jest.spyOn(userProps, 'getProperties').mockImplementation(() => {
        readRpcCount += 1;
        busyWait(SIMULATED_RPC_DELAY_MS);
        return origUserGetProps();
      }),
      jest.spyOn(scriptProps, 'getProperty').mockImplementation((key: string) => {
        readRpcCount += 1;
        busyWait(SIMULATED_RPC_DELAY_MS);
        return origScriptGetProp(key);
      }),
      jest.spyOn(scriptProps, 'getProperties').mockImplementation(() => {
        readRpcCount += 1;
        busyWait(SIMULATED_RPC_DELAY_MS);
        return origScriptGetProps();
      }),
    ];

    try {
      const startOpen = Date.now();
      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_bench_sarah' },
      });
      const openElapsedMs = Date.now() - startOpen;
      const openRpcCount = readRpcCount;

      expect(card.type).toBe('Card');
      expect(openRpcCount).toBeLessThanOrEqual(2);
      const reductionPct = ((BASELINE_MIN_RPCS - openRpcCount) / BASELINE_MIN_RPCS) * 100;
      expect(reductionPct).toBeGreaterThanOrEqual(85);
      // 2 RPCs * 30ms = ~60ms vs 14-17 RPCs * 30ms = 420-510ms
      expect(openElapsedMs).toBeLessThan(BASELINE_MIN_RPCS * SIMULATED_RPC_DELAY_MS);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });

  describe('Shared Card Refresh & Classification Helpers', () => {
    it('routes homepage restores and undo-mark-sent to onCalendarHomepage and omits setStateChanged', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_home_restore',
        summary: "Elena's Birthday",
        start: { date: '2026-11-12' },
        end: { date: '2026-11-13' },
      });

      AddOn.ignoreEvent('evt_home_restore', "Elena's Birthday");
      const restoreResp = AddOn.onRestoreCelebration({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_home_restore',
          title: "Elena's Birthday",
          source: 'homepage',
        },
      });
      expect(restoreResp.type).toBe('ActionResponse');
      expect(restoreResp.stateChanged).toBe(false);
      expect(restoreResp.notification.text).toBe(
        '✓ Restored "Elena\'s Birthday" as a celebration.'
      );
      expect(restoreResp.navigation.updateCard).toBeDefined();
      expect(restoreResp.navigation.updateCard.sections[0].header).toBe('Ready to Celebrate');

      // Missing event still routes to homepage when source === 'homepage'
      const undoResp = AddOn.onUndoMarkSent({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_missing_home_undo',
          recipientName: 'Elena',
          source: 'homepage',
        },
      });
      expect(undoResp.type).toBe('ActionResponse');
      expect(undoResp.stateChanged).toBe(false);
      expect(undoResp.notification.text).toBe('Restored pending status for Elena.');
      expect(undoResp.navigation.updateCard).toBeDefined();
      expect(undoResp.navigation.updateCard.sections[0].header).toBe('Ready to Celebrate');
    });

    it('handles non-celebration fallback in onRestoreCelebration and preferDetected fallback in onManualMarkSent / onUndoMarkSent without setStateChanged', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_non_celeb_helper',
        summary: 'Quarterly Planning Sync',
        description: 'Agenda notes',
        start: { date: '2026-11-14' },
        end: { date: '2026-11-15' },
      });

      const restoreResp = AddOn.onRestoreCelebration({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_non_celeb_helper',
          title: 'Quarterly Planning Sync',
        },
      });
      expect(restoreResp.stateChanged).toBe(false);
      expect(restoreResp.navigation.updateCard).toBeDefined();
      expect(restoreResp.navigation.updateCard.header.title).toContain('Yearly');
      expect(
        restoreResp.navigation.updateCard.sections.some(
          (s: any) =>
            Array.isArray(s.widgets) &&
            s.widgets.some(
              (w: any) =>
                w.type === 'ButtonSet' &&
                w.buttons.some(
                  (b: any) =>
                    b.onClickAction && b.onClickAction.functionName === 'onTreatAsCelebration'
                )
            )
        )
      ).toBe(true);

      const markResp = AddOn.onManualMarkSent({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_non_celeb_helper',
          recipientName: 'Dana',
          celebrationType: 'anniversary',
          occasionCategory: 'anniversary',
          eventDate: '2026-11-14',
        },
      });
      expect(markResp.stateChanged).toBe(false);
      expect(markResp.notification.text).toBe('Marked gift for Dana as sent! Reminders paused.');
      expect(markResp.navigation.updateCard.header.subtitle).toContain("Dana's");

      const undoResp = AddOn.onUndoMarkSent({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_non_celeb_helper',
          recipientName: 'Dana',
          celebrationType: 'anniversary',
          occasionCategory: 'anniversary',
          eventDate: '2026-11-14',
        },
      });
      expect(undoResp.stateChanged).toBe(false);
      expect(undoResp.notification.text).toBe('Restored pending status for Dana.');
      expect(undoResp.navigation.updateCard.header.subtitle).toContain("Dana's");
    });

    it('supports pushCard preference, updateCard fallback, dismissed card, and non-celebration card in onOpenCelebrationFromSync with no notification', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sync_bday',
        summary: "Nora's Birthday",
        start: { date: '2026-11-20' },
        end: { date: '2026-11-21' },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sync_ignored',
        summary: "Liam's Birthday",
        start: { date: '2026-11-22' },
        end: { date: '2026-11-23' },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_sync_plain',
        summary: 'Dentist Appointment',
        start: { date: '2026-11-24' },
        end: { date: '2026-11-25' },
      });

      // Default pushCard mode with no notification and stateChanged omitted
      const pushResp = AddOn.onOpenCelebrationFromSync({
        parameters: { calendarId: 'primary', eventId: 'evt_sync_bday' },
      });
      expect(pushResp.notification).toBeNull();
      expect(pushResp.stateChanged).toBe(false);
      expect(pushResp.navigation.pushCard).toBeDefined();
      expect(pushResp.navigation.pushCard.header.subtitle).toContain("Nora's Celebration");

      // Dismissed event returns dismissed card
      AddOn.ignoreEvent('evt_sync_ignored', "Liam's Birthday");
      const dismissedResp = AddOn.onOpenCelebrationFromSync({
        parameters: { calendarId: 'primary', eventId: 'evt_sync_ignored' },
      });
      expect(dismissedResp.notification).toBeNull();
      expect(dismissedResp.navigation.pushCard).toBeDefined();
      expect(
        dismissedResp.navigation.pushCard.sections.some(
          (s: any) =>
            Array.isArray(s.widgets) &&
            s.widgets.some(
              (w: any) =>
                w.type === 'ButtonSet' &&
                w.buttons.some(
                  (b: any) =>
                    b.onClickAction && b.onClickAction.functionName === 'onRestoreCelebration'
                )
            )
        )
      ).toBe(true);

      // Non-celebration event returns non-celebration card
      const plainResp = AddOn.onOpenCelebrationFromSync({
        parameters: { calendarId: 'primary', eventId: 'evt_sync_plain' },
      });
      expect(plainResp.notification).toBeNull();
      expect(plainResp.navigation.pushCard).toBeDefined();
      expect(
        plainResp.navigation.pushCard.sections.some(
          (s: any) =>
            Array.isArray(s.widgets) &&
            s.widgets.some(
              (w: any) =>
                w.type === 'ButtonSet' &&
                w.buttons.some(
                  (b: any) =>
                    b.onClickAction && b.onClickAction.functionName === 'onTreatAsCelebration'
                )
            )
        )
      ).toBe(true);

      // Fallback to updateCard when nav.pushCard is unavailable
      const origNewNavigation = (global as any).CardService.newNavigation;
      (global as any).CardService.newNavigation = () => {
        let updated: any = null;
        return {
          updateCard(c: any) {
            updated = c;
            return this;
          },
          build() {
            return { type: 'Navigation', updateCard: updated, pushCard: null };
          },
        };
      };
      try {
        const fallbackResp = AddOn.onOpenCelebrationFromSync({
          parameters: { calendarId: 'primary', eventId: 'evt_sync_bday' },
        });
        expect(fallbackResp.notification).toBeNull();
        expect(fallbackResp.navigation.pushCard).toBeNull();
        expect(fallbackResp.navigation.updateCard).toBeDefined();
        expect(fallbackResp.navigation.updateCard.header.subtitle).toContain("Nora's Celebration");
      } finally {
        (global as any).CardService.newNavigation = origNewNavigation;
      }
    });

    it('guards missing CardService.newNavigation across mark-sent, undo-mark-sent, restore, and open-from-sync handlers', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_minimal_nav',
        summary: "Maya's Birthday",
        start: { date: '2026-11-26' },
        end: { date: '2026-11-27' },
      });

      const origNewNavigation = (global as any).CardService.newNavigation;
      (global as any).CardService.newNavigation = undefined;
      try {
        const markResp = AddOn.onManualMarkSent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_minimal_nav',
            recipientName: 'Maya',
          },
        });
        expect(markResp.notification.text).toContain('Marked gift for Maya as sent!');
        expect(markResp.navigation).toBeNull();
        expect(markResp.stateChanged).toBe(false);

        const undoResp = AddOn.onUndoMarkSent({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_minimal_nav',
            recipientName: 'Maya',
          },
        });
        expect(undoResp.notification.text).toBe('Restored pending status for Maya.');
        expect(undoResp.navigation).toBeNull();

        const restoreResp = AddOn.onRestoreCelebration({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_minimal_nav',
            title: "Maya's Birthday",
          },
        });
        expect(restoreResp.notification.text).toContain('Restored "Maya\'s Birthday"');
        expect(restoreResp.navigation).toBeNull();

        const openResp = AddOn.onOpenCelebrationFromSync({
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_minimal_nav',
          },
        });
        expect(openResp.notification).toBeNull();
        expect(openResp.navigation).toBeNull();
      } finally {
        (global as any).CardService.newNavigation = origNewNavigation;
      }
    });

    it('preserves setStateChanged(true) on enrich/undo-enrich/editable-copy, recipientName precedence on undo-enrich, and emoji fallback on treat-as-celebration', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_state_changed',
        summary: "Oliver's Birthday",
        description: 'Existing note',
        start: { date: '2026-11-28' },
        end: { date: '2026-11-29' },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_emoji_treat',
        summary: '🎉 Team Celebration Dinner',
        description: '',
        start: { date: '2026-11-29' },
        end: { date: '2026-11-30' },
      });

      const enrichResp = AddOn.onEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_state_changed' },
      });
      expect(enrichResp.stateChanged).toBe(true);
      expect(enrichResp.navigation.updateCard).toBeDefined();

      // Omit params.recipientName -> onUndoEnrichCalendarEvent must keep 'Friend' precedence over detected recipientName
      const undoResp = AddOn.onUndoEnrichCalendarEvent({
        parameters: { calendarId: 'primary', eventId: 'evt_state_changed' },
      });
      expect(undoResp.stateChanged).toBe(true);
      expect(undoResp.notification.text).toContain('Friend');
      expect(undoResp.navigation.updateCard.header.subtitle).toContain("Friend's Celebration");

      // onTreatAsCelebration strips leading emoji for fallback recipient and omits setStateChanged
      const treatResp = AddOn.onTreatAsCelebration({
        parameters: { calendarId: 'primary', eventId: 'evt_emoji_treat' },
      });
      expect(treatResp.stateChanged).toBe(false);
      expect(treatResp.notification.text).toContain('Team Celebration Dinner');
      expect(treatResp.navigation.updateCard.header.subtitle).toContain('Team Celebration Dinner');

      // onCreateEditableReminderCopy when insert fails -> omits setStateChanged and navigation
      const origInsert = (global as any).Calendar.Events.insert;
      (global as any).Calendar.Events.insert = () => {
        throw new Error('Quota exceeded');
      };
      MockCalendarAdvancedService.addCalendar({
        id: 'ro_fail_copy@group.v.calendar.google.com',
        summary: 'Read-Only Copy Test',
        accessRole: 'reader',
      });
      MockCalendarAdvancedService.addEvent('ro_fail_copy@group.v.calendar.google.com', {
        id: 'evt_ro_fail_copy',
        summary: "Chloe's Birthday",
        start: { date: '2026-11-30' },
        end: { date: '2026-12-01' },
      });
      try {
        const failedCopyResp = AddOn.onCreateEditableReminderCopy({
          parameters: {
            calendarId: 'ro_fail_copy@group.v.calendar.google.com',
            eventId: 'evt_ro_fail_copy',
          },
        });
        expect(failedCopyResp.stateChanged).toBe(false);
        expect(failedCopyResp.navigation).toBeNull();
        expect(failedCopyResp.notification.text).toBe('Could not create editable reminder copy.');
      } finally {
        (global as any).Calendar.Events.insert = origInsert;
      }
    });
  });

  describe('Enriched Gift Tracker Card (Search, Filter, Status, Notes, Tracking & Reorder)', () => {
    it('links to dedicated searchable Gift Tracker from homepage and event detail, searches beyond 5 rows, updates status/tracking/notes, and preserves FloristOne affiliate reorder links', () => {
      // Seed 7 sent gifts (beyond the 5-row preview) including a legacy status: 'sent' record
      const seeded = [];
      for (let i = 1; i <= 7; i++) {
        seeded.push({
          timestamp: `2026-03-0${i}T10:00:00.000Z`,
          eventId: `evt_gt_${i}`,
          calendarId: 'primary',
          recipientName: i === 1 ? 'Maya Patel' : `Recipient ${i}`,
          celebrationType: i % 2 === 0 ? 'anniversary' : 'birthday',
          eventDate: `2026-03-1${i}`,
          year: 2026,
          giftName: i === 1 ? 'Sunny Citrus Bouquet' : `Floral Gift ${i}`,
          brand: 'FloristOne',
          giftCode: i === 1 ? 'T152-1A' : '',
          status: i === 7 ? 'sent' : i === 1 ? 'delivered' : 'ordered',
          thankYouNote: i === 1 ? 'Loved the bright lilies! <b>wow</b>' : '',
          trackingUrl: i === 1 ? 'https://carrier.example.com/track/maya' : '',
        });
      }
      MockPropertiesService.getUserProperties().setProperty(
        'AUTOGIFTER_GIFT_HISTORY',
        JSON.stringify(seeded)
      );

      // 1. Homepage Sent Gifts section shows total count (7) and Open Gift Tracker button
      const homeCard = AddOn.onCalendarHomepage({});
      const homeSentSection = homeCard.sections.find((s: any) =>
        String(s.header || '').includes('Sent Gifts (7)')
      );
      expect(homeSentSection).toBeDefined();
      const openTrackerBtn = homeSentSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons)
        .find((b: any) => b.onClickAction && b.onClickAction.functionName === 'onOpenGiftTracker');
      expect(openTrackerBtn).toBeDefined();

      // 2. Event detail Recent Sent Gifts section also links to Open Gift Tracker
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_gt_detail',
        summary: "Elena's Birthday",
        start: { date: '2026-10-15' },
        end: { date: '2026-10-16' },
      });
      const eventCard = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_gt_detail' },
      });
      const recentSection = eventCard.sections.find((s: any) =>
        String(s.header || '').includes('Recent Sent Gifts (7)')
      );
      expect(recentSection).toBeDefined();
      const detailTrackerBtn = recentSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons)
        .find((b: any) => b.onClickAction && b.onClickAction.functionName === 'onOpenGiftTracker');
      expect(detailTrackerBtn).toBeDefined();

      // 3. Open Gift Tracker displays all 7 entries (beyond 5-row preview) & escapes HTML in notes
      const openResp = AddOn.onOpenGiftTracker({});
      const trackerCard = openResp.navigation.pushCard || openResp.navigation.updateCard;
      expect(trackerCard.header.subtitle).toBe('Gift Tracker (7)');
      const listSection = trackerCard.sections.find((s: any) =>
        String(s.header || '').includes('Tracked Gifts (7 of 7)')
      );
      expect(listSection).toBeDefined();
      const itemWidgets = listSection.widgets.filter((w: any) => w.type === 'DecoratedText');
      expect(itemWidgets).toHaveLength(7);

      // Legacy status: 'sent' (Recipient 7) displays cleanly as Ordered
      const legacyWidget = itemWidgets.find((w: any) => String(w.text).includes('Recipient 7'));
      expect(legacyWidget?.bottomLabel).toContain('Status: Ordered');

      // HTML in thank-you note is escaped
      const mayaWidget = itemWidgets.find((w: any) => String(w.text).includes('Maya Patel'));
      expect(mayaWidget?.text).toContain('&lt;b&gt;wow&lt;/b&gt;');

      // Send Again button uses HTTPS FloristOne cart URL with affiliateid
      const allButtons = listSection.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((w: any) => w.buttons);
      const sendAgainBtns = allButtons.filter(
        (b: any) => typeof b.text === 'string' && b.text.startsWith('Send Again to ')
      );
      expect(sendAgainBtns).toHaveLength(7);
      const mayaSendAgain = sendAgainBtns.find((b: any) =>
        String(b.openLink?.url || '').includes('dcode=T152-1A')
      );
      expect(mayaSendAgain).toBeDefined();
      expect(mayaSendAgain.openLink.url).toContain('https://www.floristone.com/cart.cfm');
      expect(mayaSendAgain.openLink.url).toContain('affiliateid=2026097209');

      // 4. Filter by thank-you note query and status
      const filterResp = AddOn.onFilterGiftTracker({
        formInputs: {
          giftTrackerQuery: ['bright lilies'],
          giftTrackerStatus: ['delivered'],
        },
      });
      const filteredCard = filterResp.navigation.updateCard;
      const filteredSection = filteredCard.sections.find((s: any) =>
        String(s.header || '').includes('Tracked Gifts (1 of 7)')
      );
      expect(filteredSection).toBeDefined();

      // 5. Cycle status and persist
      const cycleResp = AddOn.onCycleGiftTrackerStatus({
        parameters: {
          eventId: 'evt_gt_7',
          recipientName: 'Recipient 7',
          eventDate: '2026-03-17',
          timestamp: '2026-03-07T10:00:00.000Z',
          nextStatus: 'shipped',
        },
      });
      expect(cycleResp.notification.text).toContain('Shipped');

      // 6. Edit details: reject non-HTTPS tracking URL, accept valid HTTPS + thank-you note
      const badSaveResp = AddOn.onSaveGiftTrackerDetails({
        parameters: {
          eventId: 'evt_gt_7',
          recipientName: 'Recipient 7',
          eventDate: '2026-03-17',
          timestamp: '2026-03-07T10:00:00.000Z',
        },
        formInputs: {
          giftEditStatus: ['delivered'],
          giftEditTrackingUrl: ['http://not-https.example.com/123'],
          giftEditThankYouNote: ['Thanks so much!'],
        },
      });
      expect(badSaveResp.notification.text).toContain('https://');

      const goodSaveResp = AddOn.onSaveGiftTrackerDetails({
        parameters: {
          eventId: 'evt_gt_7',
          recipientName: 'Recipient 7',
          eventDate: '2026-03-17',
          timestamp: '2026-03-07T10:00:00.000Z',
        },
        formInputs: {
          giftEditStatus: ['thanked'],
          giftEditTrackingUrl: ['https://ups.example.com/track/777'],
          giftEditThankYouNote: ['Absolutely loved the roses!'],
        },
      });
      expect(goodSaveResp.notification.text).toContain('saved');
      const afterSaveCard = goodSaveResp.navigation.updateCard;
      const afterSerialized = JSON.stringify(afterSaveCard);
      expect(afterSerialized).toContain('Absolutely loved the roses!');
      expect(afterSerialized).toContain('https://ups.example.com/track/777');
      expect(afterSerialized).toContain('Status: Thanked');
    });
  });

  describe('Primary calendar metadata UserCache, field masks, and RPC budget regressions', () => {
    const ReminderHelper = require('../ReminderHelper');

    it('benchmarks Calendar API RPC counts across cold homepage (<=1), warm homepage (0), onBackToHome (0), and cold-after-warm onCalendarEventOpen (1)', () => {
      const origCalListGet = MockCalendarAdvancedService.CalendarList.get;
      MockCalendarAdvancedService.CalendarList.get = jest.fn(
        (_calendarId: string, _optionalArgs?: { fields?: string }) => ({
          id: 'maya.patel@gmail.com',
          summary: 'Maya Primary',
          primary: true,
          accessRole: 'owner' as const,
          timeZone: 'America/Los_Angeles',
        })
      );
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_bench_1',
        summary: "Liam's Birthday 🎂",
        description: 'Dinner party',
        start: { dateTime: '2026-10-15T18:00:00Z' },
        end: { dateTime: '2026-10-15T20:00:00Z' },
      });

      const calListGetSpy = MockCalendarAdvancedService.CalendarList.get as jest.Mock;
      const calListListSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');
      const eventsGetSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');
      const userCachePutSpy = jest.spyOn(MockCacheService.getUserCache(), 'put');
      const scriptCachePutSpy = jest.spyOn(MockCacheService.getScriptCache(), 'put');

      try {
        // 1. Cold onCalendarHomepage: at most 1 masked CalendarList.get('primary', { fields: 'id,timeZone' }) RPC
        const coldHomeCard = AddOn.onCalendarHomepage({});
        expect(coldHomeCard.type).toBe('Card');
        const accountSec = coldHomeCard.sections.find(
          (s: any) => s.header && s.header.includes('Account & Authorization')
        );
        expect(accountSec).toBeDefined();
        expect(accountSec.widgets[0].text).toContain('maya.patel@gmail.com');

        const coldHomepageRpcCount =
          calListGetSpy.mock.calls.length + calListListSpy.mock.calls.length;
        expect(coldHomepageRpcCount).toBe(1);
        expect(calListGetSpy).toHaveBeenCalledWith('primary', { fields: 'id,timeZone' });
        expect(calListListSpy).not.toHaveBeenCalled();

        // Stored in UserCache with 1-hour TTL (3600s) and never in ScriptCache
        expect(userCachePutSpy).toHaveBeenCalledWith(
          ReminderHelper.PRIMARY_CALENDAR_META_CACHE_KEY,
          expect.stringContaining('maya.patel@gmail.com'),
          3600
        );
        expect(scriptCachePutSpy).not.toHaveBeenCalled();

        // 2. Simulated cold GAS execution for second onCalendarHomepage (module memory cleared, UserCache warm): 0 RPCs
        calListGetSpy.mockClear();
        calListListSpy.mockClear();
        ReminderHelper.resetCache({ preserveUserCache: true });

        const warmHomeCard = AddOn.onCalendarHomepage({});
        expect(warmHomeCard.type).toBe('Card');
        const warmAccountSec = warmHomeCard.sections.find(
          (s: any) => s.header && s.header.includes('Account & Authorization')
        );
        expect(warmAccountSec.widgets[0].text).toContain('maya.patel@gmail.com');
        expect(calListGetSpy).not.toHaveBeenCalled();
        expect(calListListSpy).not.toHaveBeenCalled();

        // 3. onBackToHome with warm UserCache (after resetting module memory): 0 RPCs
        ReminderHelper.resetCache({ preserveUserCache: true });
        const backResp = AddOn.onBackToHome({});
        expect(backResp.type).toBe('ActionResponse');
        expect(calListGetSpy).not.toHaveBeenCalled();
        expect(calListListSpy).not.toHaveBeenCalled();

        // 4. Cold-after-warm onCalendarEventOpen (module memory cleared, UserCache warm):
        //    1 Calendar.Events.get RPC and 0 Calendar.CalendarList.get RPCs
        eventsGetSpy.mockClear();
        ReminderHelper.resetCache({ preserveUserCache: true });
        const eventCard = AddOn.onCalendarEventOpen({
          calendar: { calendarId: 'primary', id: 'evt_bench_1' },
        });
        expect(eventCard.type).toBe('Card');
        expect(eventsGetSpy).toHaveBeenCalledTimes(1);
        expect(calListGetSpy).not.toHaveBeenCalled();
        expect(calListListSpy).not.toHaveBeenCalled();
      } finally {
        MockCalendarAdvancedService.CalendarList.get = origCalListGet;
        calListListSpy.mockRestore();
        eventsGetSpy.mockRestore();
        userCachePutSpy.mockRestore();
        scriptCachePutSpy.mockRestore();
      }
    });

    it('ReminderHelper.resolveUserTimeZone passes { fields: "timeZone" } on miss and reuses UserCache on cold executions', () => {
      MockCalendarAdvancedService.addCalendar({
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'Asia/Tokyo',
      });
      const calGetSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'get');
      const userCachePutSpy = jest.spyOn(MockCacheService.getUserCache(), 'put');

      try {
        expect(ReminderHelper.resolveUserTimeZone()).toBe('Asia/Tokyo');
        expect(calGetSpy).toHaveBeenCalledTimes(1);
        expect(calGetSpy).toHaveBeenCalledWith('primary', { fields: 'timeZone' });
        expect(userCachePutSpy).toHaveBeenCalledWith(
          ReminderHelper.PRIMARY_CALENDAR_META_CACHE_KEY,
          expect.stringContaining('Asia/Tokyo'),
          3600
        );

        // Simulate fresh GAS execution with warm UserCache
        ReminderHelper.resetCache({ preserveUserCache: true });
        expect(ReminderHelper.resolveUserTimeZone()).toBe('Asia/Tokyo');
        expect(calGetSpy).toHaveBeenCalledTimes(1);
      } finally {
        calGetSpy.mockRestore();
        userCachePutSpy.mockRestore();
      }
    });

    it('getActiveCalendarIdentity checks UserCache and Session before any Calendar API RPC', () => {
      const calGetSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'get');
      const calListSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');
      MockSession.setActiveUserEmail('session.active@company.com');

      try {
        // Session hit -> 0 Calendar API RPCs
        expect(AddOn.getActiveCalendarIdentity()).toBe('session.active@company.com');
        expect(calGetSpy).not.toHaveBeenCalled();
        expect(calListSpy).not.toHaveBeenCalled();

        // Subsequent cold execution with empty Session still hits UserCache -> 0 Calendar API RPCs
        MockSession.setActiveUserEmail('');
        ReminderHelper.resetCache({ preserveUserCache: true });
        expect(AddOn.getActiveCalendarIdentity()).toBe('session.active@company.com');
        expect(calGetSpy).not.toHaveBeenCalled();
        expect(calListSpy).not.toHaveBeenCalled();
      } finally {
        calGetSpy.mockRestore();
        calListSpy.mockRestore();
      }
    });

    it('applies { fields: "id" } to Calendar.Calendars.get and CALENDAR_LIST_FIELDS/MAX_RESULTS to Calendar.CalendarList.list fallbacks', () => {
      const origCalListGet = MockCalendarAdvancedService.CalendarList.get;
      const origCalendars = (global as any).Calendar.Calendars;
      const calendarsGetMock = jest.fn(() => {
        throw new Error('Calendars.get unavailable');
      });
      const calListSpy = jest.spyOn(MockCalendarAdvancedService.CalendarList, 'list');

      MockCalendarAdvancedService.CalendarList.get = jest.fn(() => {
        throw new Error('CalendarList.get unavailable');
      });
      (global as any).Calendar.Calendars = { get: calendarsGetMock };
      MockCalendarAdvancedService.addCalendar({
        id: 'fallback.user@example.com',
        summary: 'Primary Fallback',
        primary: true,
        accessRole: 'owner',
        timeZone: 'Europe/London',
      });

      try {
        expect(AddOn.getActiveCalendarIdentity()).toBe('fallback.user@example.com');
        expect(calendarsGetMock).toHaveBeenCalledWith('primary', { fields: 'id' });
        expect(calListSpy).toHaveBeenCalledWith({
          maxResults: AddOn.CALENDAR_LIST_MAX_RESULTS,
          fields: AddOn.CALENDAR_LIST_FIELDS,
        });
      } finally {
        MockCalendarAdvancedService.CalendarList.get = origCalListGet;
        if (origCalendars === undefined) {
          delete (global as any).Calendar.Calendars;
        } else {
          (global as any).Calendar.Calendars = origCalendars;
        }
        calListSpy.mockRestore();
      }
    });

    it('onForceReauthorization invalidates cached primary calendar metadata so refreshed homepage loads updated account info', () => {
      const origCalListGet = MockCalendarAdvancedService.CalendarList.get;
      let activeEmail = 'old.account@company.com';
      let activeTz = 'America/New_York';
      MockCalendarAdvancedService.CalendarList.get = jest.fn(() => ({
        id: activeEmail,
        summary: 'Primary',
        primary: true,
        accessRole: 'owner' as const,
        timeZone: activeTz,
      }));
      const userCacheRemoveSpy = jest.spyOn(MockCacheService.getUserCache(), 'remove');

      try {
        const initialCard = AddOn.onCalendarHomepage({});
        const initialAccountSec = initialCard.sections.find(
          (s: any) => s.header && s.header.includes('Account & Authorization')
        );
        expect(initialAccountSec.widgets[0].text).toContain('old.account@company.com');
        expect(AddOn.resolveUserTimeZone()).toBe('America/New_York');

        // Account/timezone changes on Google side; before reauth, warm cache serves cached value
        activeEmail = 'new.account@company.com';
        activeTz = 'Europe/Berlin';

        const reauthResp = AddOn.onForceReauthorization({});
        expect(userCacheRemoveSpy).toHaveBeenCalledWith(
          ReminderHelper.PRIMARY_CALENDAR_META_CACHE_KEY
        );
        const refreshedCard = reauthResp.navigation.updateCard;
        const refreshedAccountSec = refreshedCard.sections.find(
          (s: any) => s.header && s.header.includes('Account & Authorization')
        );
        expect(refreshedAccountSec.widgets[0].text).toContain('new.account@company.com');
        expect(AddOn.resolveUserTimeZone()).toBe('Europe/Berlin');
      } finally {
        MockCalendarAdvancedService.CalendarList.get = origCalListGet;
        userCacheRemoveSpy.mockRestore();
      }
    });

    it('degrades gracefully without throwing when CacheService.getUserCache() is unavailable or throws', () => {
      const origCacheService = (global as any).CacheService;
      (global as any).CacheService = {
        getUserCache: () => {
          throw new Error('CacheService temporarily unavailable');
        },
        getScriptCache: () => {
          throw new Error('ScriptCache should never be called');
        },
      };

      try {
        const card = AddOn.onCalendarHomepage({});
        expect(card.type).toBe('Card');
        expect(AddOn.resolveUserTimeZone()).toBe('America/New_York');
        expect(AddOn.getActiveCalendarIdentity()).toBe('Primary Google Calendar');
        expect(() => AddOn.onForceReauthorization({})).not.toThrow();
      } finally {
        (global as any).CacheService = origCacheService;
      }
    });
  });

  describe('Intl formatter caching & ignored-events indexing performance', () => {
    const ReminderHelper = require('../ReminderHelper');

    beforeEach(() => {
      AddOn.resetFormatterCaches();
      ReminderHelper.resetCache();
    });

    it('preserves identical wall-clock date parsing, V3 date formatting, and reminder hour extraction while falling back cleanly on invalid timezones without caching failures', () => {
      const sampleUtc = new Date('2026-07-15T23:30:00Z');

      // Wall-clock date parsing across distinct timezones
      const nyWall = AddOn.getLocalWallClockDate(sampleUtc, 'America/New_York');
      expect(nyWall.getFullYear()).toBe(2026);
      expect(nyWall.getMonth()).toBe(6); // July (0-indexed)
      expect(nyWall.getDate()).toBe(15);
      expect(nyWall.getHours()).toBe(19);
      expect(nyWall.getMinutes()).toBe(30);

      const tokyoWall = AddOn.getLocalWallClockDate(sampleUtc, 'Asia/Tokyo');
      expect(tokyoWall.getFullYear()).toBe(2026);
      expect(tokyoWall.getMonth()).toBe(6);
      expect(tokyoWall.getDate()).toBe(16);
      expect(tokyoWall.getHours()).toBe(8);
      expect(tokyoWall.getMinutes()).toBe(30);

      // ReminderHelper.getLocalHourMinute matches expected wall-clock hours
      expect(ReminderHelper.getLocalHourMinute(sampleUtc, 'America/New_York')).toEqual({
        hour: 19,
        minute: 30,
      });
      expect(ReminderHelper.getLocalHourMinute(sampleUtc, 'Asia/Tokyo')).toEqual({
        hour: 8,
        minute: 30,
      });

      // getV3EventDateString Intl fallback (when Utilities.formatDate is absent)
      const origUtilities = (global as any).Utilities;
      (global as any).Utilities = undefined;
      try {
        const timedEvt = { start: { dateTime: '2026-07-15T23:30:00Z' } };
        expect(AddOn.getV3EventDateString(timedEvt, 'America/New_York')).toBe('2026-07-15');
        expect(AddOn.getV3EventDateString(timedEvt, 'Asia/Tokyo')).toBe('2026-07-16');

        // Invalid timezone falls back to UTC without caching failed constructors
        const intlSpy = jest.spyOn(Intl, 'DateTimeFormat');
        try {
          const invalidWall1 = AddOn.getLocalWallClockDate(sampleUtc, 'Invalid/Not_A_Zone');
          const invalidWall2 = AddOn.getLocalWallClockDate(sampleUtc, 'Invalid/Not_A_Zone');
          expect(invalidWall1.getFullYear()).toBe(2026);
          expect(invalidWall1.getMonth()).toBe(6);
          expect(invalidWall1.getDate()).toBe(15);
          expect(invalidWall1.getHours()).toBe(23);
          expect(invalidWall1.getMinutes()).toBe(30);
          expect(invalidWall2.getTime()).toBe(invalidWall1.getTime());

          const invalidHm1 = ReminderHelper.getLocalHourMinute(sampleUtc, 'Invalid/Not_A_Zone');
          const invalidHm2 = ReminderHelper.getLocalHourMinute(sampleUtc, 'Invalid/Not_A_Zone');
          expect(invalidHm1).toEqual({ hour: 23, minute: 30 });
          expect(invalidHm2).toEqual({ hour: 23, minute: 30 });

          const invalidDateStr1 = AddOn.getV3EventDateString(timedEvt, 'Invalid/Not_A_Zone');
          const invalidDateStr2 = AddOn.getV3EventDateString(timedEvt, 'Invalid/Not_A_Zone');
          expect(invalidDateStr1).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(invalidDateStr2).toBe(invalidDateStr1);

          // All 6 invalid-timezone calls attempted construction (none were cached)
          expect(intlSpy).toHaveBeenCalledTimes(6);
        } finally {
          intlSpy.mockRestore();
        }
      } finally {
        (global as any).Utilities = origUtilities;
      }
    });

    it('matches exact IDs, recurring base IDs, and whitespace-normalized titles identically between raw Array and buildIgnoredEventsIndex', () => {
      const rawIgnored = [
        null,
        { id: 'evt_exact_1', title: '' },
        { id: 'evtrecurringbase', title: '' },
        { id: 'evtinstanceonly_20260501', title: '' },
        { id: 'evt_title_only', title: "  Sarah's   Birthday \t " },
        { id: '', title: 'Team  Offsite', normalizedTitle: 'team offsite' },
      ];
      const index = AddOn.buildIgnoredEventsIndex(rawIgnored);
      expect(index.isIgnoredIndex).toBe(true);
      expect(index.isEmpty).toBe(false);
      // Idempotent pass-through when already indexed
      expect(AddOn.buildIgnoredEventsIndex(index)).toBe(index);

      const emptyIndex = AddOn.buildIgnoredEventsIndex([]);
      expect(emptyIndex.isEmpty).toBe(true);
      expect(AddOn.isEventIgnored('evt_exact_1', "Sarah's Birthday", emptyIndex)).toBe(false);

      const testCases: Array<[any, string | undefined, boolean]> = [
        ['evt_exact_1', 'Unrelated Title', true],
        ['evtrecurringbase_20261015T000000Z', 'Unrelated Title', true],
        ['evtinstanceonly_20260501', 'Unrelated Title', true],
        ['evtinstanceonly_20260502', 'Unrelated Title', false],
        ['evt_other_1', "SARAH'S   birthday", true],
        ['evt_other_2', '  team\n\toffsite  ', true],
        [{ id: 'evtrecurringbase_20261101', summary: 'Anything' }, undefined, true],
        [{ id: 'evt_unmatched', summary: "  Sarah's Birthday  " }, undefined, true],
        ['toString', 'constructor', false],
        ['__proto__', 'valueOf', false],
        ['evt_fresh', "Alex's Birthday", false],
      ];

      for (const [eventOrId, title, expected] of testCases) {
        const arrayResult = AddOn.isEventIgnored(eventOrId, title, rawIgnored);
        const indexResult = AddOn.isEventIgnored(eventOrId, title, index);
        expect(arrayResult).toBe(expected);
        expect(indexResult).toBe(expected);
      }
    });

    it('constructs Intl.DateTimeFormat only once per distinct timezone during multi-event scan and ReminderHelper calls', () => {
      const futureBase = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
      const calNy = {
        id: 'primary',
        summary: 'Primary NY',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      };
      const calLondon = {
        id: 'london@group.v.calendar.google.com',
        summary: 'London Team',
        primary: false,
        accessRole: 'owner' as const,
        timeZone: 'Europe/London',
      };
      MockCalendarAdvancedService.addCalendar(calLondon);

      for (let i = 0; i < 20; i++) {
        const dt = new Date(futureBase.getTime() + i * 3600 * 1000).toISOString();
        const dtEnd = new Date(futureBase.getTime() + (i + 1) * 3600 * 1000).toISOString();
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_ny_${i}`,
          summary: i % 5 === 0 ? `Maya${i}'s Birthday` : `Standup ${i}`,
          start: { dateTime: dt },
          end: { dateTime: dtEnd },
        });
        MockCalendarAdvancedService.addEvent(calLondon.id, {
          id: `evt_ldn_${i}`,
          summary: i % 5 === 0 ? `Liam${i}'s Birthday` : `Sync ${i}`,
          start: { dateTime: dt },
          end: { dateTime: dtEnd },
        });
      }

      const intlSpy = jest.spyOn(Intl, 'DateTimeFormat');
      try {
        // 40 timed events across 2 distinct timezones -> exactly 2 wall-clock formatter constructions
        const scanResult = AddOn.scanCelebrationsInWindow(AutoGifterCore, {
          calendars: [calNy, calLondon],
          windowDays: 365,
          ignoredEvents: [],
        });
        expect(scanResult.scannedCount).toBe(40);
        expect(scanResult.matchedItems.length).toBe(8);
        expect(intlSpy).toHaveBeenCalledTimes(2);

        // Second scan reuses cached formatters -> 0 additional constructions
        AddOn.scanCelebrationsInWindow(AutoGifterCore, {
          calendars: [calNy, calLondon],
          windowDays: 365,
          ignoredEvents: [],
        });
        expect(intlSpy).toHaveBeenCalledTimes(2);

        // ReminderHelper.getLocalHourMinute across 20 calls in 2 timezones -> 2 constructions
        intlSpy.mockClear();
        for (let i = 0; i < 10; i++) {
          const d = new Date(futureBase.getTime() + i * 3600 * 1000);
          ReminderHelper.getLocalHourMinute(d, 'America/New_York');
          ReminderHelper.getLocalHourMinute(d, 'Europe/London');
        }
        expect(intlSpy).toHaveBeenCalledTimes(2);

        // Resetting ReminderHelper cache clears its formatter cache cleanly
        ReminderHelper.resetCache();
        ReminderHelper.getLocalHourMinute(futureBase, 'America/New_York');
        expect(intlSpy).toHaveBeenCalledTimes(3);

        // getV3EventDateString Intl fallback caches 1 formatter per timezone when Utilities.formatDate is absent
        const origUtilities = (global as any).Utilities;
        (global as any).Utilities = undefined;
        try {
          intlSpy.mockClear();
          const metaScan = AddOn.scanCelebrationsInWindow(AutoGifterCore, {
            calendars: [calNy, calLondon],
            windowDays: 365,
            ignoredEvents: [],
            includeDateMeta: true,
          });
          expect(metaScan.matchedItems.length).toBe(8);
          // 2 new date-string formatters (1 per timezone); wall-clock formatters already cached
          expect(intlSpy).toHaveBeenCalledTimes(2);
        } finally {
          (global as any).Utilities = origUtilities;
        }
      } finally {
        intlSpy.mockRestore();
      }
    });

    it('benchmarks 2,000 events with 50 ignored entries and confirms faster execution and identical matches vs baseline', () => {
      const EVENT_COUNT = 2000;
      const IGNORED_COUNT = 50;
      const futureBase = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

      const calA = {
        id: 'primary',
        summary: 'Primary Bench',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      };
      const calB = {
        id: 'bench_west@group.v.calendar.google.com',
        summary: 'West Bench',
        primary: false,
        accessRole: 'owner' as const,
        timeZone: 'America/Los_Angeles',
      };
      MockCalendarAdvancedService.addCalendar(calB);

      const ignoredEntries: Array<{ id: string; title: string; normalizedTitle?: string }> = [];
      for (let m = 0; m < IGNORED_COUNT; m++) {
        if (m < 20) {
          ignoredEntries.push({ id: `bench_evt_${m * 20}`, title: '' });
        } else if (m < 35) {
          ignoredEntries.push({ id: `benchrec${m}`, title: '' });
        } else {
          ignoredEntries.push({
            id: `unrelated_ign_${m}`,
            title: `Ignored  Celebration   ${m}'s Birthday`,
          });
        }
      }

      const allEvents: Array<{ cal: typeof calA; event: any }> = [];
      for (let i = 0; i < EVENT_COUNT; i++) {
        const cal = i < EVENT_COUNT / 2 ? calA : calB;
        const startIso = new Date(futureBase.getTime() + (i % 200) * 3600 * 1000).toISOString();
        const endIso = new Date(futureBase.getTime() + ((i % 200) + 1) * 3600 * 1000).toISOString();
        let id = `bench_evt_${i}`;
        let summary = `Weekly Sync Meeting ${i}`;
        if (i >= 400 && i < 415) {
          id = `benchrec${20 + (i - 400)}_20260715T000000Z`;
          summary = `Recurring${i}'s Birthday`;
        } else if (i >= 500 && i < 515) {
          summary = `ignored celebration ${35 + (i - 500)}'s birthday`;
        } else if (i % 40 === 0) {
          summary = `Friend${i}'s Birthday`;
        }
        const evt = {
          id,
          summary,
          description: '',
          start: { dateTime: startIso },
          end: { dateTime: endIso },
        };
        MockCalendarAdvancedService.addEvent(cal.id, evt);
        allEvents.push({ cal, event: evt });
      }

      // Baseline: uncached Intl.DateTimeFormat per timed event + linear O(M) isEventIgnored array scan
      const baselineMatchedIds: string[] = [];
      let baselineFormatterConstructions = 0;
      const baselineStart = process.hrtime.bigint();
      for (let i = 0; i < allEvents.length; i++) {
        const { cal, event } = allEvents[i];
        if (AddOn.isEventIgnored(event.id, event.summary, ignoredEntries)) continue;
        const parsedTimed = new Date(event.start.dateTime);
        baselineFormatterConstructions++;
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: cal.timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hourCycle: 'h23',
        }).formatToParts(parsedTimed);
        let y = 0;
        let mo = 0;
        let da = 0;
        for (let p = 0; p < parts.length; p++) {
          if (parts[p].type === 'year') y = parseInt(parts[p].value, 10);
          else if (parts[p].type === 'month') mo = parseInt(parts[p].value, 10);
          else if (parts[p].type === 'day') da = parseInt(parts[p].value, 10);
        }
        const policyDate = new Date(y, mo - 1, da, 12, 0, 0);
        const cls = AutoGifterCore.classifyEvent(event.summary, event.description, policyDate);
        if (cls && cls.isCelebration) {
          baselineMatchedIds.push(event.id);
        }
      }
      const baselineMs = Number(process.hrtime.bigint() - baselineStart) / 1e6;

      // Optimized: scanCelebrationsInWindow with cached Intl.DateTimeFormat + O(1) ignored index
      AddOn.resetFormatterCaches();
      const intlSpy = jest.spyOn(Intl, 'DateTimeFormat');
      let optimizedResult: any;
      let optimizedMs = 0;
      try {
        const optStart = process.hrtime.bigint();
        optimizedResult = AddOn.scanCelebrationsInWindow(AutoGifterCore, {
          calendars: [calA, calB],
          windowDays: 365,
          ignoredEvents: ignoredEntries,
        });
        optimizedMs = Number(process.hrtime.bigint() - optStart) / 1e6;
        expect(intlSpy).toHaveBeenCalledTimes(2);
      } finally {
        intlSpy.mockRestore();
      }

      const optimizedMatchedIds = optimizedResult.matchedItems.map((m: any) => m.eventId);
      expect(optimizedResult.scannedCount).toBe(EVENT_COUNT);
      expect(optimizedMatchedIds).toEqual(baselineMatchedIds);
      expect(baselineFormatterConstructions).toBeGreaterThan(1900);
      expect(optimizedMs).toBeLessThan(baselineMs);
    });
  });

  describe('Batched Snapshot Writes & Masked Recurring Master Fetches', () => {
    const seedRecurringCelebrations = (count: number, startDayOffset = 5) => {
      const baseNow = Date.now();
      const created: Array<{ instanceId: string; masterId: string }> = [];
      for (let i = 0; i < count; i++) {
        const eventDate = new Date(baseNow + (startDayOffset + i) * 24 * 60 * 60 * 1000);
        const ymd = eventDate.toISOString().split('T')[0];
        const nextYmd = new Date(eventDate.getTime() + 24 * 60 * 60 * 1000)
          .toISOString()
          .split('T')[0];
        const masterId = `rec_master_${i}`;
        const instanceId = `rec_master_${i}_${ymd.replace(/-/g, '')}`;

        MockCalendarAdvancedService.addEvent('primary', {
          id: masterId,
          summary: `Friend${i}'s Birthday`,
          description: `Master notes for Friend${i}`,
          start: { date: '2020-01-01' },
          end: { date: '2020-01-02' },
          reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 1440 }] },
        });
        MockCalendarAdvancedService.addEvent('primary', {
          id: instanceId,
          recurringEventId: masterId,
          summary: `Friend${i}'s Birthday`,
          description: `Instance notes for Friend${i}`,
          start: { date: ymd },
          end: { date: nextYmd },
          reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] },
        });
        created.push({ instanceId, masterId });
      }
      return created;
    };

    it('onSyncAllCelebrations enriches 10 recurring celebrations with 0 snapshot getProperty RPCs, 1 setProperties flush, and masked Calendar.Events.get', () => {
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperty('autogifter_auto_enrich_on_sync', 'true');
      userProps.setProperty('autogifter_reminders', '[7,3]');

      const seeded = seedRecurringCelebrations(10);

      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const setPropSpy = jest.spyOn(userProps, 'setProperty');
      const setPropsSpy = jest.spyOn(userProps, 'setProperties');
      const eventsGetSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');

      try {
        const resp = AddOn.onSyncAllCelebrations({
          parameters: { enrichEvents: 'true' },
        });
        expect(resp.type).toBe('ActionResponse');

        const snapshotGetCalls = getPropSpy.mock.calls.filter(
          (c) =>
            String(c[0]).startsWith('autogifter_snap_') ||
            String(c[0]) === 'autogifter_snapshot_index'
        );
        expect(snapshotGetCalls).toHaveLength(0);

        const snapshotSetPropCalls = setPropSpy.mock.calls.filter(
          (c) =>
            String(c[0]).startsWith('autogifter_snap_') ||
            String(c[0]) === 'autogifter_snapshot_index'
        );
        expect(snapshotSetPropCalls).toHaveLength(0);

        expect(setPropsSpy).toHaveBeenCalledTimes(1);
        const [flushedMap, deleteAllOthers] = setPropsSpy.mock.calls[0];
        expect(deleteAllOthers).toBe(false);
        expect(Object.keys(flushedMap)).toContain('autogifter_snapshot_index');
        expect(
          Object.keys(flushedMap).filter((k) => k.startsWith('autogifter_snap_'))
        ).toHaveLength(10);

        const masterGetCalls = eventsGetSpy.mock.calls.filter((c) =>
          String(c[1]).startsWith('rec_master_')
        );
        expect(masterGetCalls).toHaveLength(10);
        for (const call of masterGetCalls) {
          expect(call[2]).toEqual({ fields: 'description,reminders' });
        }

        // Verify snapshots remain readable in exact schema for undo flows
        for (let i = 0; i < seeded.length; i++) {
          const snap = AddOn.getEnrichmentSnapshot('primary', seeded[i].instanceId);
          expect(snap).not.toBeNull();
          expect(snap.originalDescription).toBe(`Instance notes for Friend${i}`);
          expect(snap.recurringEventId).toBe(seeded[i].masterId);
          expect(snap.masterOriginalDescription).toBe(`Master notes for Friend${i}`);
          expect(snap.masterOriginalReminders).toEqual({
            useDefault: false,
            overrides: [{ method: 'popup', minutes: 1440 }],
          });
        }
      } finally {
        getPropSpy.mockRestore();
        setPropSpy.mockRestore();
        setPropsSpy.mockRestore();
        eventsGetSpy.mockRestore();
      }
    });

    it('preserves LRU eviction at MAX_ENRICHMENT_SNAPSHOTS (50) during batched onSyncAllCelebrations', () => {
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperty('autogifter_auto_enrich_on_sync', 'true');
      userProps.setProperty('autogifter_reminders', '[7,3]');

      // Pre-seed 45 existing snapshots
      const preSeededIndex: string[] = [];
      for (let i = 0; i < 45; i++) {
        const key = `primary::evt_old_${i}`;
        preSeededIndex.push(key);
        userProps.setProperty(
          'autogifter_snap_' + key,
          JSON.stringify({
            key,
            calendarId: 'primary',
            eventId: `evt_old_${i}`,
            originalDescription: `Old desc ${i}`,
            originalReminders: null,
            recurringEventId: null,
            masterOriginalDescription: null,
            masterOriginalReminders: null,
            companionEventId: null,
            companionCalendarId: null,
            isReadOnlySource: false,
            updatedAt: 1000 + i,
          })
        );
      }
      userProps.setProperty('autogifter_snapshot_index', JSON.stringify(preSeededIndex));

      const seeded = seedRecurringCelebrations(10);

      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const setPropsSpy = jest.spyOn(userProps, 'setProperties');
      const deletePropSpy = jest.spyOn(userProps, 'deleteProperty');

      try {
        AddOn.onSyncAllCelebrations({ parameters: { enrichEvents: 'true' } });

        const snapshotGetCalls = getPropSpy.mock.calls.filter(
          (c) =>
            String(c[0]).startsWith('autogifter_snap_') ||
            String(c[0]) === 'autogifter_snapshot_index'
        );
        expect(snapshotGetCalls).toHaveLength(0);
        expect(setPropsSpy).toHaveBeenCalledTimes(1);

        const evictedDeletes = deletePropSpy.mock.calls.filter((c) =>
          String(c[0]).startsWith('autogifter_snap_')
        );
        expect(evictedDeletes).toHaveLength(5);

        const finalIndex = JSON.parse(userProps.getProperty('autogifter_snapshot_index') || '[]');
        expect(finalIndex).toHaveLength(AddOn.MAX_ENRICHMENT_SNAPSHOTS);

        // Oldest 5 evicted, remaining 40 old + 10 new retained
        for (let i = 0; i < 5; i++) {
          expect(AddOn.getEnrichmentSnapshot('primary', `evt_old_${i}`)).toBeNull();
        }
        for (let i = 5; i < 45; i++) {
          expect(AddOn.getEnrichmentSnapshot('primary', `evt_old_${i}`)).not.toBeNull();
        }
        for (let i = 0; i < seeded.length; i++) {
          expect(AddOn.getEnrichmentSnapshot('primary', seeded[i].instanceId)).not.toBeNull();
        }
      } finally {
        getPropSpy.mockRestore();
        setPropsSpy.mockRestore();
        deletePropSpy.mockRestore();
      }
    });

    it('discards staged snapshot when Calendar.Events.patch fails on one event in onSyncAllCelebrations', () => {
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperty('autogifter_auto_enrich_on_sync', 'true');
      userProps.setProperty('autogifter_reminders', '[7,3]');

      const seeded = seedRecurringCelebrations(10);
      const failingInstanceId = seeded[4].instanceId;

      const origPatch = MockCalendarAdvancedService.Events.patch.bind(
        MockCalendarAdvancedService.Events
      );
      const patchSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'patch')
        .mockImplementation((resource: any, calId: string, eventId: string) => {
          if (eventId === failingInstanceId) {
            throw new Error('Simulated Calendar API 503 on patch');
          }
          return origPatch(resource, calId, eventId);
        });
      const setPropsSpy = jest.spyOn(userProps, 'setProperties');

      try {
        AddOn.onSyncAllCelebrations({ parameters: { enrichEvents: 'true' } });

        expect(setPropsSpy).toHaveBeenCalledTimes(1);
        expect(AddOn.getEnrichmentSnapshot('primary', failingInstanceId)).toBeNull();

        const index = JSON.parse(userProps.getProperty('autogifter_snapshot_index') || '[]');
        expect(index).toHaveLength(9);
        for (let i = 0; i < seeded.length; i++) {
          if (i === 4) continue;
          expect(AddOn.getEnrichmentSnapshot('primary', seeded[i].instanceId)).not.toBeNull();
        }
      } finally {
        patchSpy.mockRestore();
        setPropsSpy.mockRestore();
      }
    });

    it('autoSyncWeeklyTrigger batches snapshot writes into 1 setProperties RPC with 0 snapshot getProperty calls and masked master fetches', () => {
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperty('autogifter_auto_enrich_on_sync', 'true');
      userProps.setProperty('autogifter_reminders', '[7,3]');
      userProps.setProperty('autogifter_sync_window_days', '365');

      const seeded = seedRecurringCelebrations(10);

      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const setPropsSpy = jest.spyOn(userProps, 'setProperties');
      const eventsGetSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');

      try {
        const summary = AddOn.autoSyncWeeklyTrigger();
        expect(summary.newlyEnriched).toBe(10);

        const snapshotGetCalls = getPropSpy.mock.calls.filter(
          (c) =>
            String(c[0]).startsWith('autogifter_snap_') ||
            String(c[0]) === 'autogifter_snapshot_index'
        );
        expect(snapshotGetCalls).toHaveLength(0);
        expect(setPropsSpy).toHaveBeenCalledTimes(1);

        const masterGetCalls = eventsGetSpy.mock.calls.filter((c) =>
          String(c[1]).startsWith('rec_master_')
        );
        expect(masterGetCalls).toHaveLength(10);
        for (const call of masterGetCalls) {
          expect(call[2]).toEqual({ fields: 'description,reminders' });
        }

        for (let i = 0; i < seeded.length; i++) {
          expect(AddOn.getEnrichmentSnapshot('primary', seeded[i].instanceId)).not.toBeNull();
        }
      } finally {
        getPropSpy.mockRestore();
        setPropsSpy.mockRestore();
        eventsGetSpy.mockRestore();
      }
    });

    it('single-event onEnrichCalendarEvent uses at most 3 UserProperties RPCs with no duplicate snapshot read', () => {
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperty('autogifter_reminders', '[7,3]');
      const seeded = seedRecurringCelebrations(1);

      const getPropsSpy = jest.spyOn(userProps, 'getProperties');
      const getPropSpy = jest.spyOn(userProps, 'getProperty');
      const setPropSpy = jest.spyOn(userProps, 'setProperty');
      const eventsGetSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');

      try {
        const resp = AddOn.onEnrichCalendarEvent({
          parameters: {
            calendarId: 'primary',
            eventId: seeded[0].instanceId,
            recipientName: 'Friend0',
            celebrationType: 'birthday',
          },
        });
        expect(resp.type).toBe('ActionResponse');

        const snapshotGetCalls = getPropSpy.mock.calls.filter(
          (c) =>
            String(c[0]).startsWith('autogifter_snap_') ||
            String(c[0]) === 'autogifter_snapshot_index'
        );
        expect(snapshotGetCalls).toHaveLength(0);

        const snapshotSetCalls = setPropSpy.mock.calls.filter(
          (c) =>
            String(c[0]).startsWith('autogifter_snap_') ||
            String(c[0]) === 'autogifter_snapshot_index'
        );
        // 1 bulk getProperties + 2 snapshot setProperty writes = at most 3 property RPCs
        expect(snapshotSetCalls.length).toBeLessThanOrEqual(2);
        expect(getPropsSpy.mock.calls.length + snapshotSetCalls.length).toBeLessThanOrEqual(3);

        const masterGetCall = eventsGetSpy.mock.calls.find((c) => c[1] === seeded[0].masterId);
        expect(masterGetCall).toBeDefined();
        expect(masterGetCall![2]).toEqual({ fields: 'description,reminders' });
        expect(AddOn.getEnrichmentSnapshot('primary', seeded[0].instanceId)).not.toBeNull();
      } finally {
        getPropsSpy.mockRestore();
        getPropSpy.mockRestore();
        setPropSpy.mockRestore();
        eventsGetSpy.mockRestore();
      }
    });

    it('benchmark: 10 enriched celebrations with 30ms/RPC simulated latency drops snapshot RPCs from 50+ to 1 bulk write', () => {
      const SIMULATED_RPC_DELAY_MS = 30;
      const busyWait = (ms: number) => {
        const end = process.hrtime.bigint() + BigInt(ms) * BigInt(1_000_000);
        while (process.hrtime.bigint() < end) {
          // intentional synchronous spin to emulate GAS PropertiesService RPC latency
        }
      };

      const userProps = MockPropertiesService.getUserProperties();
      const origGetProp = userProps.getProperty.bind(userProps);
      const origSetProp = userProps.setProperty.bind(userProps);

      // 1. Baseline: unbatched per-event snapshot read + saveEnrichmentSnapshot (legacy waterfall)
      let baselineSnapshotRpcs = 0;
      const baselineGetSpy = jest
        .spyOn(userProps, 'getProperty')
        .mockImplementation((key: string) => {
          if (key.startsWith('autogifter_snap_') || key === 'autogifter_snapshot_index') {
            baselineSnapshotRpcs++;
            busyWait(SIMULATED_RPC_DELAY_MS);
          }
          return origGetProp(key);
        });
      const baselineSetSpy = jest
        .spyOn(userProps, 'setProperty')
        .mockImplementation((key: string, value: string) => {
          if (key.startsWith('autogifter_snap_') || key === 'autogifter_snapshot_index') {
            baselineSnapshotRpcs++;
            busyWait(SIMULATED_RPC_DELAY_MS);
          }
          return origSetProp(key, value);
        });

      let baselineMs = 0;
      try {
        const baselineStart = process.hrtime.bigint();
        for (let i = 0; i < 10; i++) {
          // Legacy enrichCalendarEvent called getEnrichmentSnapshot then saveEnrichmentSnapshot
          // (which duplicated getEnrichmentSnapshot, read index, scanned prior sizes, and wrote 2 props)
          AddOn.getEnrichmentSnapshot('primary', `bench_legacy_${i}`);
          AddOn.saveEnrichmentSnapshot('primary', `bench_legacy_${i}`, {
            originalDescription: `Original notes ${i}`,
          });
        }
        baselineMs = Number(process.hrtime.bigint() - baselineStart) / 1e6;
      } finally {
        baselineGetSpy.mockRestore();
        baselineSetSpy.mockRestore();
      }

      // 2. Post-fix: batched onSyncAllCelebrations with SnapshotBatchContext
      resetGasGlobals();
      (global as any).AutoGifterCore = AutoGifterCore;
      const postUserProps = MockPropertiesService.getUserProperties();
      postUserProps.setProperty('autogifter_auto_enrich_on_sync', 'true');
      postUserProps.setProperty('autogifter_reminders', '[7,3]');
      seedRecurringCelebrations(10);

      let postFixSnapshotGetRpcs = 0;
      let postFixSnapshotSetPropRpcs = 0;
      let postFixBulkWriteRpcs = 0;
      const postOrigGetProp = postUserProps.getProperty.bind(postUserProps);
      const postOrigSetProp = postUserProps.setProperty.bind(postUserProps);
      const postOrigSetProps = postUserProps.setProperties.bind(postUserProps);

      const postGetSpy = jest
        .spyOn(postUserProps, 'getProperty')
        .mockImplementation((key: string) => {
          if (key.startsWith('autogifter_snap_') || key === 'autogifter_snapshot_index') {
            postFixSnapshotGetRpcs++;
            busyWait(SIMULATED_RPC_DELAY_MS);
          }
          return postOrigGetProp(key);
        });
      const postSetSpy = jest
        .spyOn(postUserProps, 'setProperty')
        .mockImplementation((key: string, value: string) => {
          if (key.startsWith('autogifter_snap_') || key === 'autogifter_snapshot_index') {
            postFixSnapshotSetPropRpcs++;
            busyWait(SIMULATED_RPC_DELAY_MS);
          }
          return postOrigSetProp(key, value);
        });
      const postSetPropsSpy = jest
        .spyOn(postUserProps, 'setProperties')
        .mockImplementation((props: Record<string, string>, deleteAllOthers?: boolean) => {
          postFixBulkWriteRpcs++;
          busyWait(SIMULATED_RPC_DELAY_MS);
          return postOrigSetProps(props, deleteAllOthers);
        });

      let postFixMs = 0;
      try {
        const postStart = process.hrtime.bigint();
        AddOn.onSyncAllCelebrations({ parameters: { enrichEvents: 'true' } });
        postFixMs = Number(process.hrtime.bigint() - postStart) / 1e6;
      } finally {
        postGetSpy.mockRestore();
        postSetSpy.mockRestore();
        postSetPropsSpy.mockRestore();
      }

      const postFixTotalSnapshotRpcs =
        postFixSnapshotGetRpcs + postFixSnapshotSetPropRpcs + postFixBulkWriteRpcs;
      console.info(
        `[Snapshot Batch Benchmark 10 events @ ${SIMULATED_RPC_DELAY_MS}ms/RPC] ` +
          `baseline=${baselineSnapshotRpcs} RPCs (${baselineMs.toFixed(1)}ms) -> ` +
          `postFix=${postFixTotalSnapshotRpcs} RPC (${postFixMs.toFixed(1)}ms)`
      );

      expect(baselineSnapshotRpcs).toBeGreaterThanOrEqual(50);
      expect(postFixSnapshotGetRpcs).toBe(0);
      expect(postFixSnapshotSetPropRpcs).toBe(0);
      expect(postFixBulkWriteRpcs).toBe(1);
      expect(postFixMs).toBeLessThan(baselineMs / 5);
    });
  });

  describe('CardService v2 formInputs & manual override preservation', () => {
    it('reads all 9 settings fields from CardService v2 commonEventObject.formInputs without wiping preferences', () => {
      const resp = AddOn.onSaveAddonSettings({
        commonEventObject: {
          parameters: { sourceCard: 'homepage' },
          formInputs: {
            selectedCalendarIds: { stringInputs: { value: ['primary'] } },
            reminders: { stringInputs: { value: ['7', '1'] } },
            alertHour: { stringInputs: { value: ['9'] } },
            reminderChannel: { stringInputs: { value: ['email'] } },
            enableReminders: { stringInputs: { value: ['true'] } },
            syncWindowDays: { stringInputs: { value: ['90'] } },
            recipientRegion: { stringInputs: { value: ['GLOBAL'] } },
            weeklyAutoSync: { stringInputs: { value: ['true'] } },
            autoEnrichOnSync: { stringInputs: { value: ['true'] } },
          },
        },
      });

      expect(resp.notification.text).toContain('7, 1 days before at 9:00 AM (email)');
      const userProps = MockPropertiesService.getUserProperties();
      expect(userProps.getProperty('autogifter_reminders')).toBe('[7,1]');
      expect(userProps.getProperty('autogifter_reminders_muted')).toBe('false');
      expect(userProps.getProperty('autogifter_alert_hour')).toBe('9');
      expect(userProps.getProperty('autogifter_reminder_channel')).toBe('email');
      expect(userProps.getProperty('autogifter_sync_window_days')).toBe('90');
      expect(userProps.getProperty('autogifter_recipient_region')).toBe('GLOBAL');
      expect(userProps.getProperty('autogifter_weekly_auto_sync')).toBe('true');
      expect(userProps.getProperty('autogifter_auto_enrich_on_sync')).toBe('true');

      // Explicit remindersMuted in v2 payload mutes reminders without wiping dropdowns
      const mutedResp = AddOn.onSaveAddonSettings({
        commonEventObject: {
          parameters: { sourceCard: 'homepage' },
          formInputs: {
            selectedCalendarIds: { stringInputs: { value: ['primary'] } },
            reminders: { stringInputs: { value: ['7', '1'] } },
            remindersMuted: { stringInputs: { value: ['true'] } },
            alertHour: { stringInputs: { value: ['9'] } },
            reminderChannel: { stringInputs: { value: ['email'] } },
            syncWindowDays: { stringInputs: { value: ['90'] } },
            recipientRegion: { stringInputs: { value: ['GLOBAL'] } },
          },
        },
      });

      expect(mutedResp.notification.text).toContain('Reminders turned off (muted)');
      expect(userProps.getProperty('autogifter_reminders')).toBe('[]');
      expect(userProps.getProperty('autogifter_reminders_muted')).toBe('true');
      expect(userProps.getProperty('autogifter_alert_hour')).toBe('9');
      expect(userProps.getProperty('autogifter_reminder_channel')).toBe('email');
      expect(userProps.getProperty('autogifter_sync_window_days')).toBe('90');
      expect(userProps.getProperty('autogifter_recipient_region')).toBe('GLOBAL');
      expect(userProps.getProperty('autogifter_weekly_auto_sync')).toBe('false');
      expect(userProps.getProperty('autogifter_auto_enrich_on_sync')).toBe('false');
    });

    it('handles omitted unchecked switches in CardService v2 payloads without wiping unrelated settings', () => {
      // Seed initial enabled settings
      AddOn.onSaveAddonSettings({
        commonEventObject: {
          formInputs: {
            selectedCalendarIds: { stringInputs: { value: ['primary'] } },
            reminders: { stringInputs: { value: ['14', '3'] } },
            alertHour: { stringInputs: { value: ['10'] } },
            reminderChannel: { stringInputs: { value: ['popup'] } },
            enableReminders: { stringInputs: { value: ['true'] } },
            syncWindowDays: { stringInputs: { value: ['30'] } },
            recipientRegion: { stringInputs: { value: ['US'] } },
            weeklyAutoSync: { stringInputs: { value: ['true'] } },
            autoEnrichOnSync: { stringInputs: { value: ['true'] } },
          },
        },
      });

      // Omit enableReminders, weeklyAutoSync, and autoEnrichOnSync (all switches unchecked in v2)
      const resp = AddOn.onSaveAddonSettings({
        commonEventObject: {
          formInputs: {
            selectedCalendarIds: { stringInputs: { value: ['primary'] } },
            alertHour: { stringInputs: { value: ['8'] } },
            reminderChannel: { stringInputs: { value: ['email'] } },
            syncWindowDays: { stringInputs: { value: ['365'] } },
            recipientRegion: { stringInputs: { value: ['GLOBAL'] } },
          },
        },
      });

      expect(resp.notification.text).toContain('Reminders turned off (muted)');
      const userProps = MockPropertiesService.getUserProperties();
      expect(userProps.getProperty('autogifter_reminders')).toBe('[]');
      expect(userProps.getProperty('autogifter_reminders_muted')).toBe('true');
      expect(userProps.getProperty('autogifter_alert_hour')).toBe('8');
      expect(userProps.getProperty('autogifter_reminder_channel')).toBe('email');
      expect(userProps.getProperty('autogifter_sync_window_days')).toBe('365');
      expect(userProps.getProperty('autogifter_recipient_region')).toBe('GLOBAL');
      expect(userProps.getProperty('autogifter_weekly_auto_sync')).toBe('false');
      expect(userProps.getProperty('autogifter_auto_enrich_on_sync')).toBe('false');
    });

    it('preserves manually overridden Celebration card after saving settings via v2 payload and falls back to homepage if event is missing', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_manual_alex',
        summary: 'Alex',
        description: 'Casual get-together',
        start: { date: '2027-06-15' },
        end: { date: '2027-06-16' },
      });

      // Confirm event is NOT auto-classified as a celebration
      const autoClass = AutoGifterCore.classifyEvent('Alex', 'Casual get-together');
      expect(autoClass.isCelebration).toBe(false);

      // User manually overrides via "Treat as Celebration"
      const treatResp = AddOn.onTreatAsCelebration({
        parameters: { calendarId: 'primary', eventId: 'evt_manual_alex' },
      });
      const treatCard = treatResp.navigation.updateCard;
      expect(treatCard.header.subtitle).toContain("Alex's Celebration");

      const settingsSec = treatCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(settingsSec).toBeDefined();

      const allButtons = settingsSec.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons);
      const saveBtn = allButtons.find((b: any) => b.text === 'Save Reminder Settings');
      const refreshBtn = allButtons.find((b: any) => b.text === 'Refresh Calendars');
      expect(saveBtn.onClickAction.parameters).toMatchObject({
        sourceCard: 'celebration',
        calendarId: 'primary',
        eventId: 'evt_manual_alex',
        isManualOverride: 'true',
        recipientName: 'Alex',
        celebrationType: 'birthday',
      });
      expect(refreshBtn.onClickAction.parameters).toMatchObject({
        sourceCard: 'celebration',
        calendarId: 'primary',
        eventId: 'evt_manual_alex',
        isManualOverride: 'true',
        recipientName: 'Alex',
        celebrationType: 'birthday',
      });

      // Save settings from the overridden Celebration card using CardService v2 payload
      const saveResp = AddOn.onSaveAddonSettings({
        commonEventObject: {
          parameters: saveBtn.onClickAction.parameters,
          formInputs: {
            selectedCalendarIds: { stringInputs: { value: ['primary'] } },
            reminders: { stringInputs: { value: ['7', '1'] } },
            alertHour: { stringInputs: { value: ['9'] } },
            reminderChannel: { stringInputs: { value: ['popup'] } },
            enableReminders: { stringInputs: { value: ['true'] } },
            weeklyAutoSync: { stringInputs: { value: ['true'] } },
            autoEnrichOnSync: { stringInputs: { value: ['true'] } },
          },
        },
      });

      expect(saveResp.notification.text).toContain('7, 1 days before at 9:00 AM (popup)');
      const rebuiltCard = saveResp.navigation.updateCard;
      expect(rebuiltCard.header.subtitle).toContain("Alex's Celebration");

      // Reminder settings section stays expanded and retains override parameters for subsequent saves
      const rebuiltSettingsSec = rebuiltCard.sections.find(
        (s: any) => s.header && s.header.includes('Reminder & Sync Settings')
      );
      expect(rebuiltSettingsSec).toBeDefined();
      expect(rebuiltSettingsSec.collapsible).toBe(false);
      const rebuiltSaveBtn = rebuiltSettingsSec.widgets
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons)
        .find((b: any) => b.text === 'Save Reminder Settings');
      expect(rebuiltSaveBtn.onClickAction.parameters.isManualOverride).toBe('true');

      // Missing/deleted event falls back gracefully to homepage
      const missingResp = AddOn.onSaveAddonSettings({
        commonEventObject: {
          parameters: {
            sourceCard: 'celebration',
            calendarId: 'primary',
            eventId: 'evt_deleted_999',
            isManualOverride: 'true',
            recipientName: 'Alex',
            celebrationType: 'birthday',
          },
          formInputs: {
            selectedCalendarIds: { stringInputs: { value: ['primary'] } },
            reminders: { stringInputs: { value: ['7'] } },
            alertHour: { stringInputs: { value: ['9'] } },
            reminderChannel: { stringInputs: { value: ['popup'] } },
            enableReminders: { stringInputs: { value: ['true'] } },
          },
        },
      });
      expect(missingResp.navigation.updateCard).toBeDefined();
      expect(missingResp.navigation.updateCard.header.subtitle).not.toContain("Alex's Celebration");
    });

    it('filters upcoming celebrations in onSyncAllCelebrations by saved relationship and interest tag and supports clearing filters', () => {
      const futureIso = (daysAhead: number) => {
        const d = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
        return d.toISOString().slice(0, 10);
      };

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_gas_filter_elena',
        summary: "Elena Vance's Birthday",
        start: { date: futureIso(5) },
        end: { date: futureIso(6) },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_gas_filter_marcus',
        summary: "Marcus Chen's Birthday",
        start: { date: futureIso(10) },
        end: { date: futureIso(11) },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_gas_filter_daniel',
        summary: "Daniel Vance's Anniversary",
        start: { date: futureIso(15) },
        end: { date: futureIso(16) },
      });

      AddOn.saveGasRecipientProfile('Elena Vance', {
        relationship: 'family',
        tags: ['orchids', 'travel'],
      });
      AddOn.saveGasRecipientProfile('Marcus Chen', {
        relationship: 'client',
        tags: ['coffee'],
      });
      AddOn.saveGasRecipientProfile('Daniel Vance', {
        relationship: 'family',
        tags: ['coffee', 'orchids'],
      });

      // Pure helper verification
      const profilesMap = JSON.parse(
        MockPropertiesService.getUserProperties().getProperty(AddOn.RECIPIENT_PROFILES_PROP_KEY) ||
          '{}'
      );
      expect(AddOn.collectGasAvailableProfileTags(profilesMap)).toEqual([
        'coffee',
        'orchids',
        'travel',
      ]);

      // Unfiltered sync renders all 3 celebrations plus Relationship & Tag dropdowns in the unified filter toolbar
      const initialResp = AddOn.onSyncAllCelebrations({ parameters: { syncWindowDays: '365' } });
      const initialCard = initialResp.navigation.pushCard;
      const listSection = initialCard.sections[1];
      expect(listSection.widgets).toHaveLength(3);

      const toolbarSection = initialCard.sections[0];
      expect(toolbarSection).toBeDefined();
      const relSelect = toolbarSection.widgets.find(
        (w: any) => w.fieldName === 'celebrationRelationshipFilter'
      );
      const tagSelect = toolbarSection.widgets.find(
        (w: any) => w.fieldName === 'celebrationTagFilter'
      );
      expect(relSelect).toBeDefined();
      expect(tagSelect).toBeDefined();
      expect(tagSelect.items.map((i: any) => i.value)).toEqual([
        'all',
        'coffee',
        'orchids',
        'travel',
      ]);

      // Filter via cached onFilterSyncResults by relationship=family AND tag=coffee -> matches Daniel Vance only
      const filteredResp = AddOn.onFilterSyncResults({
        parameters: {
          syncWindowDays: '365',
          pageOffset: '0',
        },
        commonEventObject: {
          formInputs: {
            celebrationRelationshipFilter: { stringInputs: { value: ['family'] } },
            celebrationTagFilter: { stringInputs: { value: ['coffee'] } },
          },
        },
      });
      const filteredCard = filteredResp.navigation.updateCard;
      expect(filteredCard.sections[1].widgets).toHaveLength(1);
      expect(filteredCard.sections[1].widgets[0].text).toContain('Daniel Vance');

      // Search via #tag query also indexes saved recipient profile tags
      const tagSearchResp = AddOn.onFilterSyncResults({
        commonEventObject: {
          formInputs: {
            syncSearchQuery: { stringInputs: { value: ['#travel'] } },
          },
        },
      });
      expect(tagSearchResp.navigation.updateCard.sections[1].widgets).toHaveLength(1);
      expect(tagSearchResp.navigation.updateCard.sections[1].widgets[0].text).toContain(
        'Elena Vance'
      );

      // Reset button restores all 3 celebrations
      const resetResp = AddOn.onResetSyncFilters({});
      expect(resetResp.navigation.updateCard.sections[1].widgets).toHaveLength(3);

      // onSyncAllCelebrations pagination also honors relationship/tag filters and clearCelebrationFilters
      const pagedFilteredResp = AddOn.onSyncAllCelebrations({
        parameters: {
          isContinuation: 'true',
          isPagination: 'true',
          syncWindowDays: '365',
          pageOffset: '0',
          celebrationRelationshipFilter: 'family',
          celebrationTagFilter: 'coffee',
        },
      });
      expect(pagedFilteredResp.navigation.updateCard.sections[1].widgets).toHaveLength(1);
      expect(pagedFilteredResp.navigation.updateCard.sections[1].widgets[0].text).toContain(
        'Daniel Vance'
      );

      const clearedResp = AddOn.onSyncAllCelebrations({
        parameters: {
          isContinuation: 'true',
          isPagination: 'true',
          syncWindowDays: '365',
          pageOffset: '0',
          clearCelebrationFilters: 'true',
        },
      });
      expect(clearedResp.navigation.updateCard.sections[1].widgets).toHaveLength(3);
    });
  });

  describe('Add-on Error Recovery, Sync Pagination & Gift Tracker Cancel Stack', () => {
    it('onCalendarHomepage renders structured error recovery card with Retry and Support & FAQ buttons and guards minimal mocks', () => {
      const origNewCardBuilder = (global as any).CardService.newCardBuilder;
      let calls = 0;
      (global as any).CardService.newCardBuilder = () => {
        calls += 1;
        if (calls === 1) {
          throw new Error('Service invoked too many times: timeout');
        }
        return origNewCardBuilder();
      };

      try {
        const card = AddOn.onCalendarHomepage({});
        expect(card.type).toBe('Card');
        expect(card.header.subtitle).toBe('Calendar Assistant');
        expect(card.sections).toHaveLength(1);
        expect(card.sections[0].header).toBe('Calendar Assistant Unavailable');

        const statusWidget = card.sections[0].widgets[0];
        expect(statusWidget.type).toBe('DecoratedText');
        expect(statusWidget.text).toBe(
          'Google Calendar took too long to respond. Please wait a moment and tap Retry.'
        );
        expect(statusWidget.text).not.toContain('Yearly is ready');
        expect(statusWidget.bottomLabel).toContain('Your calendar events are safe.');
        expect(statusWidget.wrapText).toBe(true);

        const btnSet = card.sections[0].widgets.find((w: any) => w.type === 'ButtonSet');
        expect(btnSet).toBeDefined();
        expect(btnSet.buttons).toHaveLength(2);

        const retryBtn = btnSet.buttons.find((b: any) => b.text === 'Retry');
        expect(retryBtn).toBeDefined();
        expect(retryBtn.style).toBe('FILLED');
        expect(retryBtn.onClickAction.functionName).toBe('onBackToHome');

        const supportBtn = btnSet.buttons.find((b: any) => b.text === 'Support & FAQ');
        expect(supportBtn).toBeDefined();
        expect(supportBtn.style).toBe('OUTLINED');
        expect(supportBtn.openLink.url).toBe('https://yearly.click/support.html');
        expect(supportBtn.openLink.openAs).toBe('FULL_SIZE');
      } finally {
        (global as any).CardService.newCardBuilder = origNewCardBuilder;
      }

      // Minimal CardService mock without setTextButtonStyle still builds cleanly
      const origNewTextButton = (global as any).CardService.newTextButton;
      let calls2 = 0;
      (global as any).CardService.newCardBuilder = () => {
        calls2 += 1;
        if (calls2 === 1) {
          throw new Error('Synthetic transient failure');
        }
        return origNewCardBuilder();
      };
      (global as any).CardService.newTextButton = () => {
        const btn = origNewTextButton();
        (btn as any).setTextButtonStyle = undefined;
        return btn;
      };
      try {
        const minimalCard = AddOn.onCalendarHomepage({});
        expect(minimalCard.type).toBe('Card');
        expect(minimalCard.sections[0].header).toBe('Calendar Assistant Unavailable');
      } finally {
        (global as any).CardService.newCardBuilder = origNewCardBuilder;
        (global as any).CardService.newTextButton = origNewTextButton;
      }
    });

    it('onSyncAllCelebrations logs non-auth errors, returns an ActionResponse notification, releases user lock, and preserves auth error routing', () => {
      const tryLockSpy = jest.fn(() => true);
      const releaseLockSpy = jest.fn();
      const origLockService = (global as any).LockService;
      (global as any).LockService = {
        getUserLock: () => ({
          tryLock: tryLockSpy,
          releaseLock: releaseLockSpy,
        }),
      };

      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const origNewCardBuilder = (global as any).CardService.newCardBuilder;
      (global as any).CardService.newCardBuilder = () => {
        throw new Error('Service invoked too many times: rate limit');
      };

      try {
        const resp = AddOn.onSyncAllCelebrations({ parameters: { syncWindowDays: '30' } });
        expect(resp.type).toBe('ActionResponse');
        expect(resp.notification).toBeDefined();
        expect(resp.notification.text).toContain(
          'Google Calendar took too long to respond. Please wait a moment and tap Retry.'
        );
        expect(tryLockSpy).toHaveBeenCalled();
        expect(releaseLockSpy).toHaveBeenCalledTimes(tryLockSpy.mock.calls.length);
        expect(errorSpy).toHaveBeenCalled();

        // Authorization errors must still route to handleAuthorizationError and release lock
        (global as any).CardService.newCardBuilder = origNewCardBuilder;
        tryLockSpy.mockClear();
        releaseLockSpy.mockClear();
        const listSpy = jest
          .spyOn(MockCalendarAdvancedService.Events, 'list')
          .mockImplementation(() => {
            throw new Error('Authorization is required to perform that action.');
          });
        const origNewAuthException = (global as any).CardService.newAuthorizationException;
        (global as any).CardService.newAuthorizationException = undefined;
        try {
          const authResp = AddOn.onSyncAllCelebrations({ parameters: { syncWindowDays: '30' } });
          expect(authResp.type).toBe('ActionResponse');
          const reauthCard = authResp.navigation.updateCard;
          expect(reauthCard).toBeDefined();
          expect(reauthCard.header.subtitle).toBe('Authorization Required');
          expect(tryLockSpy).toHaveBeenCalled();
          expect(releaseLockSpy).toHaveBeenCalledTimes(tryLockSpy.mock.calls.length);
        } finally {
          listSpy.mockRestore();
          (global as any).CardService.newAuthorizationException = origNewAuthException;
        }
      } finally {
        (global as any).CardService.newCardBuilder = origNewCardBuilder;
        errorSpy.mockRestore();
        (global as any).LockService = origLockService;
      }
    });

    it('onSyncAllCelebrations shows Active Celebrations headline on Page 2 during pagination while keeping read-only scan headline intact', () => {
      const now = new Date();
      for (let i = 1; i <= 30; i++) {
        const d = new Date(now.getTime() + (i + 1) * 24 * 60 * 60 * 1000);
        const dateStr = d.toISOString().slice(0, 10);
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_page_${i}`,
          summary: `Friend ${i}'s Birthday`,
          description: '',
          start: { date: dateStr },
          end: { date: dateStr },
        });
      }

      // Enable auto-enrich on sync
      AddOn.saveAutoEnrichOnSyncEnabled(true);

      // Page 1 enriches up to 10 celebrations
      const page1Resp = AddOn.onSyncAllCelebrations({
        parameters: { syncWindowDays: '365' },
      });
      const page1Card = page1Resp.navigation.pushCard || page1Resp.navigation.updateCard;
      expect(page1Card.sections[0].widgets[0].text).toBe('<b>10 Celebrations Enriched</b>');

      // Find the Next pagination button and invoke Page 2
      const listSection1 = page1Card.sections[1];
      const pageBtnSet = listSection1.widgets.find((w: any) => w.type === 'ButtonSet');
      const nextBtn = pageBtnSet.buttons.find((b: any) => b.text === 'Next');
      expect(nextBtn).toBeDefined();
      expect(nextBtn.onClickAction.parameters.isPagination).toBe('true');

      const page2Resp = AddOn.onSyncAllCelebrations({
        parameters: nextBtn.onClickAction.parameters,
      });
      expect(page2Resp.navigation.updateCard).toBeDefined();
      expect(page2Resp.navigation.pushCard).toBeNull();

      const page2Card = page2Resp.navigation.updateCard;
      const page2Summary = page2Card.sections[0].widgets[0];
      expect(page2Summary.text).toBe('<b>10 Active Celebrations</b>');
      expect(page2Summary.text).not.toContain('0 Celebrations Enriched');
      expect(page2Summary.bottomLabel).toContain('Active: 10');
      expect(page2Summary.bottomLabel).toContain('Found: 30');
      expect(page2Summary.bottomLabel).toContain('Pending: 20');
      expect(page2Summary.bottomLabel).not.toContain('Newly enriched: 0');

      // Read-only scan keeps its existing headline even during pagination
      AddOn.saveAutoEnrichOnSyncEnabled(false);
      const readOnlyPage2Resp = AddOn.onSyncAllCelebrations({
        parameters: nextBtn.onClickAction.parameters,
      });
      const readOnlyPage2Card = readOnlyPage2Resp.navigation.updateCard;
      expect(readOnlyPage2Card.sections[0].widgets[0].text).toBe(
        '<b>30 Celebrations Found (Read-Only)</b>'
      );
    });

    it('Gift Tracker Cancel button replaces edit card in place via updateCard while Home open still pushes onto stack', () => {
      MockPropertiesService.getUserProperties().setProperty(
        'AUTOGIFTER_GIFT_HISTORY',
        JSON.stringify([
          {
            timestamp: '2026-04-01T10:00:00.000Z',
            eventId: 'evt_cancel_1',
            calendarId: 'primary',
            recipientName: 'Priya Sharma',
            celebrationType: 'birthday',
            eventDate: '2026-04-12',
            year: 2026,
            giftName: 'Spring Tulips',
            brand: 'FloristOne',
            status: 'ordered',
          },
        ])
      );

      // 1. Opening Gift Tracker from Home pushes onto the navigation stack
      const openFromHomeResp = AddOn.onOpenGiftTracker({});
      expect(openFromHomeResp.navigation.pushCard).toBeDefined();
      expect(openFromHomeResp.navigation.updateCard).toBeNull();

      // 2. Opening Gift Tracker Editor replaces the tracker card in place via updateCard
      const editResp = AddOn.onOpenGiftTrackerEditor({
        parameters: {
          eventId: 'evt_cancel_1',
          recipientName: 'Priya Sharma',
          eventDate: '2026-04-12',
          timestamp: '2026-04-01T10:00:00.000Z',
          query: 'Priya',
          statusFilter: 'ordered',
        },
      });
      expect(editResp.navigation.updateCard).toBeDefined();
      expect(editResp.navigation.pushCard).toBeNull();

      const editCard = editResp.navigation.updateCard;
      const editButtons = editCard.sections
        .flatMap((s: any) => s.widgets)
        .filter((w: any) => w.type === 'ButtonSet')
        .flatMap((bs: any) => bs.buttons);
      const cancelBtn = editButtons.find((b: any) => b.text === 'Cancel');
      expect(cancelBtn).toBeDefined();
      expect(cancelBtn.onClickAction.functionName).toBe('onOpenGiftTracker');
      expect(cancelBtn.onClickAction.parameters.replaceCard).toBe('true');
      expect(cancelBtn.onClickAction.parameters.query).toBe('Priya');
      expect(cancelBtn.onClickAction.parameters.statusFilter).toBe('ordered');

      // 3. Clicking Cancel replaces the edit card in place (updateCard) without duplicating on the stack
      const cancelResp = AddOn.onOpenGiftTracker({
        parameters: cancelBtn.onClickAction.parameters,
      });
      expect(cancelResp.navigation.updateCard).toBeDefined();
      expect(cancelResp.navigation.pushCard).toBeNull();
      expect(cancelResp.navigation.updateCard.header.subtitle).toBe('Gift Tracker (1)');
    });
  });

  describe('CardService Triage, Cached Filter/Search, Snooze, Per-Recipient Lead Times, Sharded Storage & JSON Backup', () => {
    const formatLocalIsoDate = (offsetDays: number) => {
      const d = new Date();
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() + offsetDays);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const getAllWidgets = (card: any): any[] =>
      (card?.sections || []).flatMap((s: any) => s.widgets || []);

    const getAllText = (card: any): string =>
      (card?.sections || [])
        .map((s: any) => {
          const header = s.header || '';
          const widgetTexts = (s.widgets || []).map((w: any) =>
            [w.topLabel, w.text, w.bottomLabel, w.title, w.value].filter(Boolean).join(' ')
          );
          return [header, ...widgetTexts].join(' ');
        })
        .join('\n');

    it('groups synced celebrations into Overdue (Past 7 Days with Belated Xd), Today, Upcoming, and Snoozed buckets', () => {
      const overdueDate = formatLocalIsoDate(-2);
      const todayDate = formatLocalIsoDate(0);
      const upcomingDate = formatLocalIsoDate(5);
      const snoozedDate = formatLocalIsoDate(8);

      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_triage_overdue',
        summary: "Elena's Birthday",
        start: { date: overdueDate },
        end: { date: formatLocalIsoDate(-1) },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_triage_today',
        summary: "Marcus's Anniversary",
        start: { date: todayDate },
        end: { date: formatLocalIsoDate(1) },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_triage_upcoming',
        summary: "Priya's Birthday",
        start: { date: upcomingDate },
        end: { date: formatLocalIsoDate(6) },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_triage_snoozed',
        summary: "Liam's Birthday",
        start: { date: snoozedDate },
        end: { date: formatLocalIsoDate(9) },
      });

      AddOn.snoozeGasEvent({
        calendarId: 'primary',
        eventId: 'evt_triage_snoozed',
        preset: 'next_week',
        recipientName: 'Liam',
        date: snoozedDate,
      });

      const resp = AddOn.onSyncAllCelebrations({ parameters: { windowDays: '30' } });
      const card = resp.navigation.pushCard;
      expect(card.type).toBe('Card');

      const sectionHeaders = card.sections.map((s: any) => s.header || '');
      const overdueIdx = sectionHeaders.findIndex((h: string) => h.includes('Overdue'));
      const foundIdx = sectionHeaders.findIndex((h: string) => h.includes('Celebrations Found'));
      const snoozedIdx = sectionHeaders.findIndex((h: string) => h.includes('Snoozed'));

      expect(overdueIdx).toBeGreaterThan(0);
      expect(foundIdx).toBeGreaterThan(overdueIdx);
      expect(snoozedIdx).toBeGreaterThan(foundIdx);

      const overdueText = (card.sections[overdueIdx].widgets || [])
        .map((w: any) => [w.topLabel, w.text, w.bottomLabel].filter(Boolean).join(' '))
        .join(' ');
      expect(overdueText).toContain('Elena');
      expect(overdueText).toContain('Belated (2d)');

      const foundText = (card.sections[foundIdx].widgets || [])
        .map((w: any) => [w.topLabel, w.text, w.bottomLabel].filter(Boolean).join(' '))
        .join(' ');
      // Today (Marcus) is pinned before Upcoming (Priya)
      expect(foundText.indexOf('Marcus')).toBeGreaterThanOrEqual(0);
      expect(foundText.indexOf('Priya')).toBeGreaterThan(foundText.indexOf('Marcus'));

      const snoozedText = (card.sections[snoozedIdx].widgets || [])
        .map((w: any) => [w.topLabel, w.text, w.bottomLabel].filter(Boolean).join(' '))
        .join(' ');
      expect(snoozedText).toContain('Liam');
      expect(snoozedText).toContain('Snoozed until');
    });

    it('filters, searches, resets, and paginates from CacheService.getUserCache() with zero Calendar.Events.list calls', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_cache_overdue',
        summary: "Sarah's Birthday",
        start: { date: formatLocalIsoDate(-3) },
        end: { date: formatLocalIsoDate(-2) },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_cache_anniv',
        summary: "Jordan's Anniversary",
        start: { date: formatLocalIsoDate(4) },
        end: { date: formatLocalIsoDate(5) },
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_cache_bday',
        summary: "Devon's Birthday",
        start: { date: formatLocalIsoDate(10) },
        end: { date: formatLocalIsoDate(11) },
      });

      const listSpy = jest.spyOn((global as any).Calendar.Events, 'list');
      try {
        AddOn.onSyncAllCelebrations({ parameters: { syncWindowDays: '30' } });
        expect(listSpy).toHaveBeenCalled();
        listSpy.mockClear();

        // 1. Search by recipient name
        const searchResp = AddOn.onFilterSyncResults({
          commonEventObject: {
            formInputs: {
              syncSearchQuery: { stringInputs: { value: ['Jordan'] } },
              syncStatusFilter: { stringInputs: { value: ['all'] } },
              syncOccasionFilter: { stringInputs: { value: ['all'] } },
            },
          },
        });
        expect(listSpy).toHaveBeenCalledTimes(0);
        const searchCardText = getAllText(searchResp.navigation.updateCard);
        expect(searchCardText).toContain('Jordan');
        expect(searchCardText).not.toContain('Sarah');

        // 2. Filter by Status = Overdue
        const overdueResp = AddOn.onFilterSyncResults({
          commonEventObject: {
            formInputs: {
              syncSearchQuery: { stringInputs: { value: [''] } },
              syncStatusFilter: { stringInputs: { value: ['overdue'] } },
              syncOccasionFilter: { stringInputs: { value: ['all'] } },
            },
          },
        });
        expect(listSpy).toHaveBeenCalledTimes(0);
        const overdueCardText = getAllText(overdueResp.navigation.updateCard);
        expect(overdueCardText).toContain('Sarah');
        expect(overdueCardText).toContain('Belated (3d)');
        expect(overdueCardText).not.toContain('Jordan');

        // 3. Filter by Occasion = Anniversary
        const annivResp = AddOn.onFilterSyncResults({
          commonEventObject: {
            formInputs: {
              syncSearchQuery: { stringInputs: { value: [''] } },
              syncStatusFilter: { stringInputs: { value: ['all'] } },
              syncOccasionFilter: { stringInputs: { value: ['anniversary'] } },
            },
          },
        });
        expect(listSpy).toHaveBeenCalledTimes(0);
        const annivCardText = getAllText(annivResp.navigation.updateCard);
        expect(annivCardText).toContain('Jordan');
        expect(annivCardText).not.toContain('Devon');

        // 4. Reset filters
        const resetResp = AddOn.onResetSyncFilters({ parameters: {} });
        expect(listSpy).toHaveBeenCalledTimes(0);
        const resetCardText = getAllText(resetResp.navigation.updateCard);
        expect(resetCardText).toContain('Sarah');
        expect(resetCardText).toContain('Jordan');
        expect(resetCardText).toContain('Devon');

        // 5. Pagination from cache
        const pageResp = AddOn.onSyncAllCelebrations({
          parameters: {
            isPagination: 'true',
            isContinuation: 'true',
            pageOffset: '0',
            syncWindowDays: '30',
          },
        });
        expect(listSpy).toHaveBeenCalledTimes(0);
        expect(pageResp.navigation.updateCard).toBeDefined();
      } finally {
        listSpy.mockRestore();
      }
    });

    it('supports snooze presets, custom DatePicker snooze, automatic expiry cleanup, and Unsnooze', () => {
      const futureDate = formatLocalIsoDate(15);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_snooze_flow',
        summary: "Nadia's Birthday",
        start: { date: futureDate },
        end: { date: formatLocalIsoDate(16) },
      });

      // Initially not snoozed -> Celebration card shows presets + custom DatePicker
      const initialCard = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_snooze_flow' },
      });
      const initialWidgets = getAllWidgets(initialCard);
      const hasDatePicker = initialWidgets.some(
        (w: any) => w.type === 'DatePicker' && w.fieldName === 'snoozeCustomDate'
      );
      expect(hasDatePicker).toBe(true);

      // Snooze with 'three_days_before' preset
      const presetResp = AddOn.onSnoozeCelebration({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_snooze_flow',
          recipientName: 'Nadia',
          eventDate: futureDate,
          preset: 'three_days_before',
          sourceView: 'celebration',
        },
      });
      expect(presetResp.notification.text).toContain('Snoozed');
      const snoozedCardText = getAllText(presetResp.navigation.updateCard);
      expect(snoozedCardText).toContain('Snoozed until');

      const storedMap = AddOn.getGasSnoozedEvents({ readOnly: true });
      const key = AddOn.getGasSnoozeEventKey({ calendarId: 'primary', eventId: 'evt_snooze_flow' });
      expect(storedMap[key]).toBeDefined();
      expect(storedMap[key].preset).toBe('three_days_before');
      expect(storedMap[key].recipientName).toBe('Nadia');

      // Snooze with custom DatePicker (msSinceEpoch)
      const customWakeMs = Date.now() + 5 * 86400000;
      const customResp = AddOn.onSnoozeCelebration({
        commonEventObject: {
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_snooze_flow',
            recipientName: 'Nadia',
            eventDate: futureDate,
            preset: 'custom',
            sourceView: 'celebration',
          },
          formInputs: {
            snoozeCustomDate: {
              dateInput: { msSinceEpoch: customWakeMs },
            },
          },
        },
      });
      expect(customResp.notification.text).toContain('Snoozed');
      const customMap = AddOn.getGasSnoozedEvents({ readOnly: true });
      expect(customMap[key].preset).toBe('custom');

      // Unsnooze removes record
      const unsnoozeResp = AddOn.onUnsnoozeCelebration({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_snooze_flow',
          recipientName: 'Nadia',
          sourceView: 'celebration',
        },
      });
      expect(unsnoozeResp.notification.text).toContain('Unsnoozed');
      expect(AddOn.getGasSnoozedEvents({ readOnly: true })[key]).toBeUndefined();

      // Automatic expiry cleanup removes expired snooze records from UserProperties
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperty(
        AddOn.SNOOZED_EVENTS_PROP_KEY,
        JSON.stringify({
          'primary::evt_expired': {
            eventKey: 'primary::evt_expired',
            wakeAt: new Date(Date.now() - 3600000).toISOString(),
            preset: 'tomorrow',
            recipientName: 'Old',
            date: formatLocalIsoDate(-1),
          },
          'primary::evt_active': {
            eventKey: 'primary::evt_active',
            wakeAt: new Date(Date.now() + 3 * 86400000).toISOString(),
            preset: 'tomorrow',
            recipientName: 'Active',
            date: futureDate,
          },
        })
      );
      const cleanedMap = AddOn.getGasSnoozedEvents();
      expect(cleanedMap['primary::evt_expired']).toBeUndefined();
      expect(cleanedMap['primary::evt_active']).toBeDefined();
      const persistedAfterCleanup = JSON.parse(
        userProps.getProperty(AddOn.SNOOZED_EVENTS_PROP_KEY) || '{}'
      );
      expect(persistedAfterCleanup['primary::evt_expired']).toBeUndefined();
    });

    it('wires per-recipient reminder lead times into buildCelebrationCard, onSaveRecipientProfile, and enrichCalendarEvent', () => {
      const eventDate = formatLocalIsoDate(20);
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_leadtime_maya',
        summary: "Maya's Birthday",
        start: { date: eventDate },
        end: { date: formatLocalIsoDate(21) },
      });

      const card = AddOn.onCalendarEventOpen({
        calendar: { calendarId: 'primary', id: 'evt_leadtime_maya' },
      });
      const leadTimeWidget = getAllWidgets(card).find(
        (w: any) => w.fieldName === 'recipientReminderDays'
      );
      expect(leadTimeWidget).toBeDefined();

      // Save custom per-recipient lead times (14d, 3d) via onSaveRecipientProfile
      const saveResp = AddOn.onSaveRecipientProfile({
        commonEventObject: {
          parameters: {
            calendarId: 'primary',
            eventId: 'evt_leadtime_maya',
            recipientName: 'Maya',
            celebrationType: 'birthday',
          },
          formInputs: {
            recipientRelationship: { stringInputs: { value: ['family'] } },
            recipientInterests: { stringInputs: { value: ['pottery, coffee'] } },
            recipientReminderDays: { stringInputs: { value: ['14', '3'] } },
          },
        },
      });
      expect(saveResp.notification.text).toContain('Maya');
      expect(AddOn.getRecipientReminderDays('Maya')).toEqual([14, 3]);

      // Subsequent enrichment applies Maya's [14, 3] lead times instead of global [7, 3]
      const enrichResp = AddOn.onEnrichCalendarEvent({
        parameters: {
          calendarId: 'primary',
          eventId: 'evt_leadtime_maya',
          recipientName: 'Maya',
          celebrationType: 'birthday',
        },
      });
      expect(enrichResp.notification.text).toBeDefined();

      const updatedEvt = MockCalendarAdvancedService.Events.get('primary', 'evt_leadtime_maya');
      const overrideMinutes = (updatedEvt.reminders?.overrides || []).map((o: any) => o.minutes);
      expect(overrideMinutes.length).toBe(2);
      // 14 days * 1440 = 20160 (adjusted by alert hour); ensure both 14d and 3d windows exist
      expect(Math.max(...overrideMinutes)).toBeGreaterThan(10 * 1440);
      expect(Math.min(...overrideMinutes)).toBeLessThan(5 * 1440);
    });

    it('shards recipient profile storage across UserProperties <= 7,500 UTF-8 bytes without evicting profiles and migrates legacy single-key data', () => {
      const userProps = MockPropertiesService.getUserProperties();

      // Seed legacy single-key payload first
      const legacyProfiles = {
        'legacy alice': {
          name: 'Legacy Alice',
          relationship: 'friend',
          notes: 'Loves orchids and herbal tea',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      };
      userProps.setProperty(AddOn.RECIPIENT_PROFILES_PROP_KEY, JSON.stringify(legacyProfiles));
      expect(AddOn.getGasRecipientProfilesMap()['legacy alice'].name).toBe('Legacy Alice');

      // Save 45 rich profiles (> 10 KB total) via saveGasRecipientProfile
      for (let i = 0; i < 45; i++) {
        AddOn.saveGasRecipientProfile(`Recipient ${i}`, {
          relationship: 'friend',
          interests: `photography, espresso, hiking, architecture #${i}`,
          notes: `Thoughtful gift notes and preferences for recipient number ${i} with extra details to exceed single shard limit.`,
          deliveryZip: '10001',
          address: `${100 + i} Madison Ave, New York, NY 10001`,
          tone: 'warm',
        });
      }

      const allProfiles = AddOn.getGasRecipientProfilesMap();
      // Legacy profile + all 45 new profiles preserved (zero eviction!)
      expect(allProfiles['legacy alice']).toBeDefined();
      expect(Object.keys(allProfiles).length).toBe(46);
      expect(allProfiles['recipient 0']).toBeDefined();
      expect(allProfiles['recipient 44']).toBeDefined();

      // Verify shard count > 1 and EVERY shard is strictly <= 7,500 UTF-8 bytes
      const shardCount = Number(
        userProps.getProperty(AddOn.RECIPIENT_PROFILES_SHARD_COUNT_KEY) || '1'
      );
      expect(shardCount).toBeGreaterThan(1);

      const shard0 = userProps.getProperty(AddOn.RECIPIENT_PROFILES_PROP_KEY) || '';
      expect(Buffer.byteLength(shard0, 'utf8')).toBeLessThanOrEqual(7500);
      for (let s = 1; s < shardCount; s++) {
        const shardVal =
          userProps.getProperty(`${AddOn.RECIPIENT_PROFILES_SHARD_PREFIX}${s}`) || '';
        expect(shardVal.length).toBeGreaterThan(0);
        expect(Buffer.byteLength(shardVal, 'utf8')).toBeLessThanOrEqual(7500);
      }
    });

    it('exports copyable JSON backup excluding secrets, rejects malformed JSON, and merge-restores without overwriting newer profiles', () => {
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperty('FLORISTONE_API_KEY', 'super-secret-key-should-not-export');
      userProps.setProperty('AFFILIATE_API_SECRET', 'secret-token-123');

      AddOn.saveGasRecipientProfile('Claire', {
        relationship: 'sister',
        notes: 'Newer local note',
        updatedAt: '2027-06-01T00:00:00.000Z',
      });
      AddOn.saveRecipientReminderDays('Claire', [14, 7]);
      AddOn.snoozeGasEvent({
        calendarId: 'primary',
        eventId: 'evt_backup_1',
        preset: 'next_week',
        recipientName: 'Claire',
        date: formatLocalIsoDate(12),
      });

      // Open Data & Backup card from Settings
      const openResp = AddOn.onOpenDataBackupCard({ parameters: {} });
      const backupCard = openResp.navigation.pushCard;
      expect(backupCard.header.subtitle).toContain('Data & Backup');
      const exportInput = getAllWidgets(backupCard).find(
        (w: any) => w.fieldName === 'backupExportJson'
      );
      expect(exportInput).toBeDefined();
      expect(exportInput.value).not.toContain('super-secret-key');
      expect(exportInput.value).not.toContain('secret-token-123');

      const parsedExport = JSON.parse(exportInput.value);
      expect(parsedExport.schemaVersion).toBe(1);
      expect(parsedExport.data.recipientProfiles.claire).toBeDefined();
      expect(parsedExport.data.recipientReminderOverrides.claire).toEqual([14, 7]);
      expect(Object.keys(parsedExport.data.snoozedEvents).length).toBe(1);

      // Malformed JSON is rejected with clear error notification
      const badResp = AddOn.onRestoreGasBackupJson({
        commonEventObject: {
          formInputs: {
            backupRestoreJson: { stringInputs: { value: ['{not valid json'] } },
          },
        },
      });
      expect(badResp.notification.text).toContain('Invalid');

      // Merge-restore adds new profile 'Theo' while preserving newer local 'Claire'
      const restorePayload = {
        schemaVersion: 1,
        exportedAt: '2027-01-01T00:00:00.000Z',
        app: 'yearly-extension',
        data: {
          recipientProfiles: {
            claire: {
              name: 'Claire',
              relationship: 'sister',
              notes: 'Older backup note that must NOT overwrite',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
            theo: {
              name: 'Theo',
              relationship: 'brother',
              notes: 'Restored from backup',
              updatedAt: '2027-02-01T00:00:00.000Z',
            },
          },
          recipientReminderOverrides: {
            theo: [7, 1],
          },
          settings: {
            alertHour: 10,
            reminderChannel: 'email',
          },
        },
      };

      const restoreResp = AddOn.onRestoreGasBackupJson({
        commonEventObject: {
          formInputs: {
            backupRestoreJson: { stringInputs: { value: [JSON.stringify(restorePayload)] } },
          },
        },
      });
      expect(restoreResp.notification.text).toContain('Restored');

      const mergedProfiles = AddOn.getGasRecipientProfilesMap();
      expect(mergedProfiles.claire.notes).toBe('Newer local note');
      expect(mergedProfiles.theo.notes).toBe('Restored from backup');
      expect(AddOn.getRecipientReminderDays('Theo')).toEqual([7, 1]);
    });
  });

  describe('Calendar.Events.get partial-response fields masks', () => {
    it('exports EVENT_GET_FIELDS with only valid Calendar v3 Event properties (no top-level timeZone)', () => {
      expect(AddOn.EVENT_GET_FIELDS).toBe(
        'id,summary,description,start,end,reminders,recurringEventId,recurrence,location'
      );
      expect(AddOn.EVENT_GET_FIELDS.split(',')).not.toContain('timeZone');
    });

    it('findCalendarEvent passes { fields: EVENT_GET_FIELDS } to Calendar.Events.get', () => {
      MockCalendarAdvancedService.addEvent('primary', {
        id: 'evt_fields_mask_find',
        summary: "Elena's Birthday",
        description: 'Loves lilies',
        start: { date: '2026-09-10' },
        end: { date: '2026-09-11' },
        recurrence: ['RRULE:FREQ=YEARLY'],
        location: 'Boston, MA',
      });

      const eventsGetSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');
      try {
        const found = AddOn.findCalendarEvent('primary', 'evt_fields_mask_find');
        expect(found).not.toBeNull();
        expect(found.id).toBe('evt_fields_mask_find');
        expect(eventsGetSpy).toHaveBeenCalledWith('primary', 'evt_fields_mask_find', {
          fields: AddOn.EVENT_GET_FIELDS,
        });
      } finally {
        eventsGetSpy.mockRestore();
      }
    });

    it('onUndoEnrichCalendarEvent passes { fields: "description" } when fetching recurring master fallback', () => {
      const masterId = 'evt_undo_mask_master';
      const instanceId = 'evt_undo_mask_master_20260910';
      const enrichedDesc = AutoGifterCore.buildEnrichedEventDescription({
        existingNotes: 'Original master notes',
        recipientName: 'Elena',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
      });

      MockCalendarAdvancedService.addEvent('primary', {
        id: masterId,
        summary: "Elena's Birthday",
        description: enrichedDesc,
        start: { date: '2026-09-10' },
        end: { date: '2026-09-11' },
        recurrence: ['RRULE:FREQ=YEARLY'],
      });
      MockCalendarAdvancedService.addEvent('primary', {
        id: instanceId,
        recurringEventId: masterId,
        summary: "Elena's Birthday",
        description: enrichedDesc,
        start: { date: '2026-09-10' },
        end: { date: '2026-09-11' },
      });

      // Seed a legacy snapshot without masterOriginalDescription to exercise the fallback Calendar.Events.get(resolvedCalId, masterId) path
      AddOn.saveEnrichmentSnapshot('primary', instanceId, {
        calendarId: 'primary',
        eventId: instanceId,
        originalDescription: 'Original instance notes',
        recurringEventId: masterId,
      });

      const eventsGetSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'get');
      const eventsPatchSpy = jest.spyOn(MockCalendarAdvancedService.Events, 'patch');
      try {
        const resp = AddOn.onUndoEnrichCalendarEvent({
          parameters: {
            calendarId: 'primary',
            eventId: instanceId,
          },
        });
        expect(resp.type).toBe('ActionResponse');

        const instanceGetCall = eventsGetSpy.mock.calls.find((c) => c[1] === instanceId);
        expect(instanceGetCall).toBeDefined();
        expect(instanceGetCall![2]).toEqual({ fields: AddOn.EVENT_GET_FIELDS });

        const masterGetCall = eventsGetSpy.mock.calls.find((c) => c[1] === masterId);
        expect(masterGetCall).toBeDefined();
        expect(masterGetCall![2]).toEqual({ fields: 'description' });

        const masterPatchCall = eventsPatchSpy.mock.calls.find((c) => c[2] === masterId);
        expect(masterPatchCall).toBeDefined();
        expect(masterPatchCall![0].description).toBe('Original master notes');
      } finally {
        eventsGetSpy.mockRestore();
        eventsPatchSpy.mockRestore();
      }
    });

    it('reduces shared event payload from multi-KB unmasked response to under 1 KB with EVENT_GET_FIELDS and description masks', () => {
      const attendees = Array.from({ length: 100 }, (_, i) => ({
        email: `guest${i + 1}@example.com`,
        displayName: `Invited Guest ${i + 1}`,
        responseStatus: i % 3 === 0 ? 'accepted' : 'needsAction',
        optional: i % 2 === 0,
        comment: `Looking forward to celebrating with everyone (#${i + 1})!`,
      }));

      const fullSharedEvent: Record<string, any> = {
        kind: 'calendar#event',
        etag: '"3412345678900000"',
        id: 'evt_shared_party_100',
        status: 'confirmed',
        htmlLink: 'https://www.google.com/calendar/event?eid=evt_shared_party_100',
        created: '2026-01-15T10:00:00.000Z',
        updated: '2026-06-01T12:00:00.000Z',
        summary: "Elena's 30th Birthday Dinner",
        description: 'Bring cards and flowers! Surprise starts at 7pm.',
        location: '123 Beacon St, Boston, MA',
        creator: { email: 'host@example.com', displayName: 'Party Host' },
        organizer: { email: 'host@example.com', displayName: 'Party Host' },
        start: { dateTime: '2026-09-10T19:00:00-04:00', timeZone: 'America/New_York' },
        end: { dateTime: '2026-09-10T22:00:00-04:00', timeZone: 'America/New_York' },
        recurringEventId: 'evt_shared_party_master',
        recurrence: ['RRULE:FREQ=YEARLY'],
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 10080 },
            { method: 'popup', minutes: 4320 },
          ],
        },
        attendees,
        conferenceData: {
          conferenceId: 'abc-defg-hij',
          conferenceSolution: {
            key: { type: 'hangoutsMeet' },
            name: 'Google Meet',
            iconUri: 'https://fonts.gstatic.com/s/i/productlogos/meet_2020q4/v6/web-512dp/logo.png',
          },
          entryPoints: [
            {
              entryPointType: 'video',
              uri: 'https://meet.google.com/abc-defg-hij',
              label: 'meet.google.com/abc-defg-hij',
            },
            {
              entryPointType: 'phone',
              uri: 'tel:+1-555-010-9999',
              label: '+1 555-010-9999',
              pin: '123456789',
            },
          ],
        },
        attachments: [
          {
            fileUrl: 'https://drive.google.com/file/d/party-menu-pdf/view',
            title: 'Birthday Dinner Menu & Seating Chart.pdf',
            mimeType: 'application/pdf',
            iconLink: 'https://drive-thirdparty.googleusercontent.com/16/type/application/pdf',
            fileId: 'party-menu-pdf',
          },
          {
            fileUrl: 'https://drive.google.com/file/d/gift-registry-sheet/view',
            title: 'Group Gift Ideas Spreadsheet.xlsx',
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            iconLink: 'https://drive-thirdparty.googleusercontent.com/16/type/application/sheet',
            fileId: 'gift-registry-sheet',
          },
        ],
      };

      const projectByFields = (obj: Record<string, any>, fieldsCsv: string) => {
        const projected: Record<string, any> = {};
        for (const key of fieldsCsv.split(',')) {
          if (Object.prototype.hasOwnProperty.call(obj, key)) {
            projected[key] = obj[key];
          }
        }
        return projected;
      };

      const unmaskedBytes = Buffer.byteLength(JSON.stringify(fullSharedEvent), 'utf8');
      const eventGetProjected = projectByFields(fullSharedEvent, AddOn.EVENT_GET_FIELDS);
      const eventGetBytes = Buffer.byteLength(JSON.stringify(eventGetProjected), 'utf8');
      const descProjected = projectByFields(fullSharedEvent, 'description');
      const descBytes = Buffer.byteLength(JSON.stringify(descProjected), 'utf8');

      expect(unmaskedBytes).toBeGreaterThan(15 * 1024);
      expect(eventGetBytes).toBeLessThan(1024);
      expect(descBytes).toBeLessThan(1024);
      expect(eventGetProjected.attendees).toBeUndefined();
      expect(eventGetProjected.conferenceData).toBeUndefined();
      expect(eventGetProjected.attachments).toBeUndefined();
      expect(descProjected).toEqual({ description: fullSharedEvent.description });
    });
  });

  describe('findCalendarEvent 404 probe miss log downgrade', () => {
    it('isCalendarNotFoundError classifies 404 objects, error messages, and plain strings while rejecting non-404 errors', () => {
      expect(AddOn.isCalendarNotFoundError(null)).toBe(false);
      expect(AddOn.isCalendarNotFoundError(undefined)).toBe(false);
      expect(AddOn.isCalendarNotFoundError({ code: 404 })).toBe(true);
      expect(AddOn.isCalendarNotFoundError({ details: { code: 404 } })).toBe(true);
      expect(AddOn.isCalendarNotFoundError(new Error('Event evt_1 not found in calendar c1'))).toBe(
        true
      );
      expect(AddOn.isCalendarNotFoundError(new Error('No such event'))).toBe(true);
      expect(AddOn.isCalendarNotFoundError(new Error('Resource has been deleted'))).toBe(true);
      expect(AddOn.isCalendarNotFoundError(new Error('Event does not exist'))).toBe(true);
      expect(
        AddOn.isCalendarNotFoundError(
          'GoogleJsonResponseException: API call to calendar.events.get failed with error: 404'
        )
      ).toBe(true);
      expect(AddOn.isCalendarNotFoundError(new Error('500 Internal Server Error'))).toBe(false);
      expect(AddOn.isCalendarNotFoundError(new Error('429 Rate Limit Exceeded'))).toBe(false);
      expect(AddOn.isCalendarNotFoundError(new Error('403 Forbidden: usageLimits'))).toBe(false);
    });

    it('makes 0 LockService.getUserLock calls and 0 AUTOGIFTER_HEALTH_LOGS writes on a 10-calendar 3-variant fallback match', () => {
      for (let i = 2; i <= 10; i++) {
        MockCalendarAdvancedService.addCalendar({
          id: `cal_${i}`,
          summary: `Calendar ${i}`,
          accessRole: 'owner',
        });
      }
      // Match only on calendar 10 with the 3rd ID variant (base ID before '_')
      MockCalendarAdvancedService.addEvent('cal_10', {
        id: 'evt10',
        summary: "Nora's Birthday",
        start: { date: '2026-10-15' },
        end: { date: '2026-10-16' },
      });

      const getUserLockSpy = jest.spyOn(MockLockService, 'getUserLock');
      const setPropertySpy = jest.spyOn(MockPropertiesService.getUserProperties(), 'setProperty');
      try {
        const found = AddOn.findCalendarEvent('primary', 'evt10_20261015@google.com');
        expect(found).not.toBeNull();
        expect(found.id).toBe('evt10');
        expect(found._calendarId).toBe('cal_10');
        expect(found._calendar?.id).toBe('cal_10');
        expect(getUserLockSpy).not.toHaveBeenCalled();
        expect(MockLockService.getUserLock().tryLockCalls).toBe(0);
        expect(
          setPropertySpy.mock.calls.filter((c) => c[0] === 'AUTOGIFTER_HEALTH_LOGS')
        ).toHaveLength(0);
        expect(
          MockPropertiesService.getUserProperties().getProperty('AUTOGIFTER_HEALTH_LOGS')
        ).toBeNull();
      } finally {
        getUserLockSpy.mockRestore();
        setPropertySpy.mockRestore();
      }
    });

    it('writes exactly 1 summary WARN health log entry on a total miss across 10 calendars with 3 ID variants', () => {
      for (let i = 2; i <= 10; i++) {
        MockCalendarAdvancedService.addCalendar({
          id: `cal_${i}`,
          summary: `Calendar ${i}`,
          accessRole: 'owner',
        });
      }

      const getUserLockSpy = jest.spyOn(MockLockService, 'getUserLock');
      const setPropertySpy = jest.spyOn(MockPropertiesService.getUserProperties(), 'setProperty');
      try {
        const found = AddOn.findCalendarEvent('primary', 'missing10_20261015@google.com');
        expect(found).toBeNull();
        expect(getUserLockSpy).toHaveBeenCalledTimes(1);
        expect(MockLockService.getUserLock().tryLockCalls).toBe(1);
        expect(
          setPropertySpy.mock.calls.filter((c) => c[0] === 'AUTOGIFTER_HEALTH_LOGS')
        ).toHaveLength(1);

        const raw = MockPropertiesService.getUserProperties().getProperty('AUTOGIFTER_HEALTH_LOGS');
        expect(raw).toBeTruthy();
        const logs = JSON.parse(raw!);
        expect(logs).toHaveLength(1);
        expect(logs[0].severity).toBe('WARN');
        expect(logs[0].component).toBe('AddOn:findCalendarEvent');
        expect(logs[0].message).toContain('Could not resolve event with ID:');
        expect(logs[0].message).toContain('10 calendar(s)');
      } finally {
        getUserLockSpy.mockRestore();
        setPropertySpy.mockRestore();
      }
    });

    it('still persists WARN health logs for non-404 API errors and re-throws authorization errors', () => {
      const eventsGetSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'get')
        .mockImplementation(() => {
          throw new Error('403 Forbidden: usageLimits');
        });
      try {
        const found = AddOn.findCalendarEvent('primary', 'evt_non_404');
        expect(found).toBeNull();
        const raw = MockPropertiesService.getUserProperties().getProperty('AUTOGIFTER_HEALTH_LOGS');
        expect(raw).toBeTruthy();
        const logs = JSON.parse(raw!);
        // 1 WARN from the non-404 probe failure + 1 summary WARN for unresolved event
        expect(logs.length).toBeGreaterThanOrEqual(2);
        expect(
          logs.some((l: any) => l.severity === 'WARN' && l.message.includes('403 Forbidden'))
        ).toBe(true);
      } finally {
        eventsGetSpy.mockRestore();
      }

      const authSpy = jest
        .spyOn(MockCalendarAdvancedService.Events, 'get')
        .mockImplementation(() => {
          throw new Error('Authorization is required to perform that action.');
        });
      try {
        expect(() => AddOn.findCalendarEvent('primary', 'evt_auth_err')).toThrow(
          /Authorization is required/
        );
      } finally {
        authSpy.mockRestore();
      }
    });
  });

  describe('Hoisted reminder overrides and sharded recipient profiles in batch sync', () => {
    const buildShardedProfilesAndOverridesProps = () => {
      const overrides: Record<string, number[]> = {};
      for (let i = 0; i < 40; i++) {
        overrides[`recipient ${i}`] = [14, 3];
      }
      const shard0: Record<string, any> = {};
      const shard1: Record<string, any> = {};
      const shard2: Record<string, any> = {};
      for (let i = 0; i < 90; i++) {
        const key = `recipient ${i}`;
        const entry = {
          deliveryZip: String(10000 + i),
          relationship: 'friend',
          updatedAt: 1700000000000 + i,
        };
        if (i < 30) shard0[key] = entry;
        else if (i < 60) shard1[key] = entry;
        else shard2[key] = entry;
      }
      const rawOverrides = JSON.stringify(overrides);
      const rawShard0 = JSON.stringify(shard0);
      const rawShard1 = JSON.stringify(shard1);
      const rawShard2 = JSON.stringify(shard2);

      const propsMap: Record<string, string> = {
        autogifter_reminders: JSON.stringify([7, 1]),
        autogifter_reminders_muted: 'false',
        autogifter_alert_hour: '11',
        autogifter_reminder_channel: 'popup',
        autogifter_auto_enrich_on_sync: 'true',
        autogifter_sync_window_days: '365',
        autogifter_recipient_reminders: rawOverrides,
        [AddOn.RECIPIENT_PROFILES_PROP_KEY]: rawShard0,
        [AddOn.RECIPIENT_PROFILES_SHARD_PREFIX + '1']: rawShard1,
        [AddOn.RECIPIENT_PROFILES_SHARD_PREFIX + '2']: rawShard2,
        [AddOn.RECIPIENT_PROFILES_SHARD_COUNT_KEY]: '3',
      };
      for (let k = 0; k < 30; k++) {
        propsMap[`autogifter_extra_key_${k}`] = `v_${k}`;
      }
      return { propsMap, rawOverrides, rawShard0, rawShard1, rawShard2 };
    };

    it('enriches 100 events with hoisted maps using at most 4 JSON.parse calls and 1 Object.keys(userProps) scan with identical output', () => {
      const { propsMap } = buildShardedProfilesAndOverridesProps();
      const cal = { id: 'primary', accessRole: 'owner', timeZone: 'America/New_York' };
      const reminderPrefsBase = {
        reminders: [7, 1],
        remindersMuted: false,
        alertHour: 11,
        reminderChannel: 'popup',
      };

      const makeEvent = (i: number) => ({
        id: `evt_hoist_${i}`,
        summary: `Recipient ${i % 90}'s Birthday`,
        description: '',
        start: { date: '2026-11-15' },
        end: { date: '2026-11-16' },
        reminders: { useDefault: true },
      });

      const makeClassification = (i: number) => ({
        isCelebration: true,
        recipientName: `Recipient ${i % 90}`,
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
      });

      // Baseline single-event unhoisted enrichment for representative events across all 3 shards
      // and both overridden (<40) and default (>=40) reminder recipients
      const sampleIndices = [0, 15, 39, 40, 65, 89];
      const baselineOutputs: Record<number, { description: string; reminders: any }> = {};
      for (const idx of sampleIndices) {
        const evt = makeEvent(idx);
        MockCalendarAdvancedService.addEvent('primary', evt);
        const ok = AddOn.enrichCalendarEvent(
          evt,
          cal,
          'primary',
          evt.id,
          makeClassification(idx),
          '',
          AutoGifterCore,
          [7, 1],
          null,
          {
            timeZone: 'America/New_York',
            affiliateId: '2026097209',
            reminderPrefs: Object.assign({}, reminderPrefsBase, {
              recipientName: `Recipient ${idx % 90}`,
              userPropsMap: propsMap,
            }),
            userProps: propsMap,
            giftHistory: [],
            snapshotBatch: { getSnapshot: () => null, stageSnapshot: () => {} },
          }
        );
        expect(ok).toBe(true);
        baselineOutputs[idx] = {
          description: evt.description,
          reminders: evt.reminders,
        };
      }

      // Now run hoisted batch enrichment of 100 events and instrument JSON.parse + Object.keys
      const origJsonParse = JSON.parse;
      const origObjectKeys = Object.keys;
      let jsonParseCount = 0;
      let userPropsKeyScanCount = 0;

      const parseSpy = jest.spyOn(JSON, 'parse').mockImplementation((...args: any[]) => {
        jsonParseCount++;
        return (origJsonParse as any).apply(JSON, args);
      });
      const keysSpy = jest.spyOn(Object, 'keys').mockImplementation((obj: any) => {
        if (obj === propsMap) {
          userPropsKeyScanCount++;
        }
        return origObjectKeys.call(Object, obj);
      });

      const hoistedEvents: Record<number, any> = {};
      try {
        const hoistedOverrides = AddOn.getUserRecipientReminderOverrides(propsMap);
        const hoistedProfiles = AddOn.getGasRecipientProfilesMap(propsMap);
        const snapshotBatch = { getSnapshot: () => null, stageSnapshot: () => {} };

        for (let i = 0; i < 100; i++) {
          const evt = makeEvent(i);
          MockCalendarAdvancedService.addEvent('primary', evt);
          const ok = AddOn.enrichCalendarEvent(
            evt,
            cal,
            'primary',
            evt.id,
            makeClassification(i),
            '',
            AutoGifterCore,
            [7, 1],
            null,
            {
              timeZone: 'America/New_York',
              affiliateId: '2026097209',
              reminderPrefs: Object.assign({}, reminderPrefsBase, {
                recipientName: `Recipient ${i % 90}`,
                userPropsMap: propsMap,
                reminderOverridesMap: hoistedOverrides,
              }),
              userProps: propsMap,
              reminderOverridesMap: hoistedOverrides,
              profilesMap: hoistedProfiles,
              giftHistory: [],
              snapshotBatch,
            }
          );
          expect(ok).toBe(true);
          hoistedEvents[i] = evt;
        }
      } finally {
        parseSpy.mockRestore();
        keysSpy.mockRestore();
      }

      expect(jsonParseCount).toBeLessThanOrEqual(4);
      expect(userPropsKeyScanCount).toBe(1);

      for (const idx of sampleIndices) {
        expect(hoistedEvents[idx].description).toBe(baselineOutputs[idx].description);
        expect(hoistedEvents[idx].reminders).toEqual(baselineOutputs[idx].reminders);
      }
      // Verify deliveryZip from shard 2 (recipient 65 -> zip 10065) is preserved in description
      expect(hoistedEvents[65].description).toContain('10065');
    });

    it('autoSyncWeeklyTrigger hoists reminder overrides and sharded profiles once across 100 events', () => {
      const { propsMap, rawOverrides, rawShard0, rawShard1, rawShard2 } =
        buildShardedProfilesAndOverridesProps();
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperties(propsMap, false);

      const futureDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      const y = futureDate.getUTCFullYear();
      const m = String(futureDate.getUTCMonth() + 1).padStart(2, '0');
      const d = String(futureDate.getUTCDate()).padStart(2, '0');
      const dateIso = `${y}-${m}-${d}`;
      const nextDate = new Date(futureDate.getTime() + 24 * 60 * 60 * 1000);
      const endIso = `${nextDate.getUTCFullYear()}-${String(nextDate.getUTCMonth() + 1).padStart(2, '0')}-${String(nextDate.getUTCDate()).padStart(2, '0')}`;

      for (let i = 0; i < 100; i++) {
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_weekly_hoist_${i}`,
          summary: `Recipient ${i % 90}'s Birthday`,
          description: '',
          start: { date: dateIso },
          end: { date: endIso },
          reminders: { useDefault: true },
        });
      }

      const targetRaws = new Set([rawOverrides, rawShard0, rawShard1, rawShard2]);
      const origJsonParse = JSON.parse;
      let targetParseCount = 0;
      const parseSpy = jest.spyOn(JSON, 'parse').mockImplementation((...args: any[]) => {
        if (typeof args[0] === 'string' && targetRaws.has(args[0])) {
          targetParseCount++;
        }
        return (origJsonParse as any).apply(JSON, args);
      });

      try {
        const summary = AddOn.autoSyncWeeklyTrigger();
        expect(summary.newlyEnriched).toBe(100);
      } finally {
        parseSpy.mockRestore();
      }

      expect(targetParseCount).toBe(4);
      const patched0 = MockCalendarAdvancedService.Events.get('primary', 'evt_weekly_hoist_0');
      const patched65 = MockCalendarAdvancedService.Events.get('primary', 'evt_weekly_hoist_65');
      expect(patched0.description).toContain('10000');
      expect(patched65.description).toContain('10065');
    });

    it('onSyncAllCelebrations hoists reminder overrides and sharded profiles for both enrichment and reminder reconciliation', () => {
      const { propsMap, rawOverrides, rawShard0, rawShard1, rawShard2 } =
        buildShardedProfilesAndOverridesProps();
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperties(propsMap, false);

      const futureDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      const dateIso = `${futureDate.getUTCFullYear()}-${String(futureDate.getUTCMonth() + 1).padStart(2, '0')}-${String(futureDate.getUTCDate()).padStart(2, '0')}`;
      const nextDate = new Date(futureDate.getTime() + 24 * 60 * 60 * 1000);
      const endIso = `${nextDate.getUTCFullYear()}-${String(nextDate.getUTCMonth() + 1).padStart(2, '0')}-${String(nextDate.getUTCDate()).padStart(2, '0')}`;

      // Seed 10 unenriched events + 5 already-enriched events that need reminder reconciliation
      for (let i = 0; i < 10; i++) {
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_sync_new_${i}`,
          summary: `Recipient ${i}'s Birthday`,
          description: '',
          start: { date: dateIso },
          end: { date: endIso },
          reminders: { useDefault: true },
        });
      }
      for (let i = 10; i < 15; i++) {
        MockCalendarAdvancedService.addEvent('primary', {
          id: `evt_sync_active_${i}`,
          summary: `Recipient ${i}'s Birthday`,
          description: '🎁 Yearly Auto-Gifter Active',
          start: { date: dateIso },
          end: { date: endIso },
          reminders: { useDefault: true },
        });
      }

      const targetRaws = new Set([rawOverrides, rawShard0, rawShard1, rawShard2]);
      const origJsonParse = JSON.parse;
      let targetParseCount = 0;
      const parseSpy = jest.spyOn(JSON, 'parse').mockImplementation((...args: any[]) => {
        if (typeof args[0] === 'string' && targetRaws.has(args[0])) {
          targetParseCount++;
        }
        return (origJsonParse as any).apply(JSON, args);
      });

      try {
        const resp = AddOn.onSyncAllCelebrations({ parameters: { syncWindowDays: '365' } });
        expect(resp).toBeDefined();
      } finally {
        parseSpy.mockRestore();
      }

      // 4 parses hoisted once before the loop in onSyncAllCelebrations + 4 parses hoisted once in buildSyncResultsCard = at most 8
      // (without hoisting, 10 enriched * 6 + 5 reconciled * 2 + 4 = 74 parses)
      expect(targetParseCount).toBeLessThanOrEqual(8);
    });

    it('falls back safely to live reads when optional pre-parsed maps are omitted', () => {
      const { propsMap } = buildShardedProfilesAndOverridesProps();
      const userProps = MockPropertiesService.getUserProperties();
      userProps.setProperties(propsMap, false);

      expect(AddOn.getRecipientReminderDays('Recipient 5')).toEqual([14, 3]);
      expect(AddOn.resolveEffectiveReminderDays('Recipient 5', [7, 1])).toEqual([14, 3]);
      expect(AddOn.resolveEffectiveReminderDays('Recipient 55', [7, 1])).toEqual([7, 1]);
      expect(AddOn.getGasRecipientProfile('Recipient 65')?.deliveryZip).toBe('10065');
    });
  });
});
