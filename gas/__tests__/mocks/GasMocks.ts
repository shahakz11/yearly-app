/**
 * In-Memory Hermetic Mocks for Google Apps Script Services
 *
 * Mocks provided:
 * - CardService: UI components AST builder
 * - CalendarApp: Calendars and events store
 * - PropertiesService: User & Script persistent properties
 * - ContentService: Web App TextOutput with MIME types
 * - ScriptApp: Project time-driven triggers
 */

// ==========================================
// 1. CardService Mocks
// ==========================================

export class MockCardService {
  static Icon = {
    STAR: 'STAR',
    EVENT: 'EVENT',
    BOOKMARK: 'BOOKMARK',
    PERSON: 'PERSON',
  };

  static OpenAs = {
    FULL_SIZE: 'FULL_SIZE',
    OVERLAY: 'OVERLAY',
  };

  static OnClose = {
    NOTHING: 'NOTHING',
    RELOAD_ADD_ON: 'RELOAD_ADD_ON',
  };

  static TextButtonStyle = {
    FILLED: 'FILLED',
    FILLED_TONAL: 'FILLED_TONAL',
    OUTLINED: 'OUTLINED',
    BORDERLESS: 'BORDERLESS',
    TEXT: 'TEXT',
  };

  static NotificationType = {
    INFO: 'INFO',
    WARNING: 'WARNING',
    ERROR: 'ERROR',
  };

  static SelectionInputType = {
    CHECK_BOX: 'CHECK_BOX',
    RADIO_BUTTON: 'RADIO_BUTTON',
    DROPDOWN: 'DROPDOWN',
    SWITCH: 'SWITCH',
  };

  static ImageStyle = {
    SQUARE: 'SQUARE',
    CIRCLE: 'CIRCLE',
  };

  static newCardBuilder() {
    return new MockCardBuilder();
  }

  static newCardHeader() {
    return new MockCardHeader();
  }

  static newCardSection() {
    return new MockCardSection();
  }

  static newDecoratedText() {
    return new MockDecoratedText();
  }

  static newImage() {
    return new MockImage();
  }

  static newTextParagraph() {
    return new MockTextParagraph();
  }

  static newTextInput() {
    return new MockTextInput();
  }

  static newSelectionInput() {
    return new MockSelectionInput();
  }

  static newDatePicker() {
    return new MockDatePicker();
  }

  static newButtonSet() {
    return new MockButtonSet();
  }

  static newTextButton() {
    return new MockTextButton();
  }

  static newOpenLink() {
    return new MockOpenLink();
  }

  static newAction() {
    return new MockAction();
  }

  static newActionResponseBuilder() {
    return new MockActionResponseBuilder();
  }

  static newUniversalActionResponseBuilder() {
    return new MockUniversalActionResponseBuilder();
  }

  static newNotification() {
    return new MockNotification();
  }

  static newNavigation() {
    return new MockNavigation();
  }

  static newAuthorizationAction() {
    return new MockAuthorizationAction();
  }

  static newAuthorizationException() {
    return new MockAuthorizationException();
  }
}

export class MockSelectionInput {
  public type: string = 'CHECK_BOX';
  public fieldName: string = '';
  public title: string = '';
  public items: { text: string; value: string; selected: boolean }[] = [];
  public onChangeAction: any = null;

  setType(t: string) {
    this.type = t;
    return this;
  }

  setFieldName(name: string) {
    this.fieldName = name;
    return this;
  }

  setTitle(title: string) {
    this.title = title;
    return this;
  }

  addItem(text: string, value: string, selected = false) {
    this.items.push({ text, value, selected });
    return this;
  }

  setOnChangeAction(action: any) {
    this.onChangeAction = action;
    return this;
  }

  build() {
    return {
      type: 'SelectionInput',
      inputType: this.type,
      fieldName: this.fieldName,
      title: this.title,
      items: this.items.slice(),
      onChangeAction:
        this.onChangeAction && typeof this.onChangeAction.build === 'function'
          ? this.onChangeAction.build()
          : this.onChangeAction,
    };
  }
}

export class MockCardBuilder {
  private header: MockCardHeader | null = null;
  private sections: MockCardSection[] = [];

  setHeader(h: MockCardHeader) {
    this.header = h;
    return this;
  }

  addSection(s: MockCardSection) {
    this.sections.push(s);
    return this;
  }

  build() {
    return {
      type: 'Card',
      header: this.header ? this.header.build() : null,
      sections: this.sections.map((s) => s.build()),
    };
  }
}

export class MockCardHeader {
  private title = '';
  private subtitle = '';
  private imageUrl = '';
  private imageAltText = '';
  private imageStyle = '';

  setTitle(t: string) {
    this.title = t;
    return this;
  }

  setSubtitle(s: string) {
    this.subtitle = s;
    return this;
  }

  setImageUrl(u: string) {
    this.imageUrl = u;
    return this;
  }

  setImageAltText(altText: string) {
    this.imageAltText = altText;
    return this;
  }

  setImageStyle(style: any) {
    this.imageStyle = style;
    return this;
  }

  build() {
    return {
      title: this.title,
      subtitle: this.subtitle,
      imageUrl: this.imageUrl,
      imageAltText: this.imageAltText,
      imageStyle: this.imageStyle,
    };
  }
}

export class MockCardSection {
  private header = '';
  private widgets: any[] = [];
  private collapsible = false;
  private numUncollapsibleWidgets: number | undefined = undefined;

  setHeader(h: string) {
    this.header = h;
    return this;
  }

  setCollapsible(collapsible: boolean) {
    this.collapsible = Boolean(collapsible);
    return this;
  }

  setNumUncollapsibleWidgets(num: number) {
    this.numUncollapsibleWidgets = num;
    return this;
  }

  addWidget(w: any) {
    this.widgets.push(w);
    return this;
  }

  build() {
    return {
      type: 'Section',
      header: this.header,
      collapsible: this.collapsible,
      numUncollapsibleWidgets: this.numUncollapsibleWidgets,
      widgets: this.widgets.map((w) => (w && typeof w.build === 'function' ? w.build() : w)),
    };
  }
}

export class MockDecoratedText {
  private topLabel = '';
  private text = '';
  private bottomLabel = '';
  private wrapText = false;
  private onClickAction: any = null;
  private openLink: any = null;
  private button: any = null;

  setTopLabel(l: string) {
    this.topLabel = l;
    return this;
  }

  setText(t: string) {
    this.text = t;
    return this;
  }

  setBottomLabel(l: string) {
    this.bottomLabel = l;
    return this;
  }

  setWrapText(w: boolean) {
    this.wrapText = w;
    return this;
  }

  setOnClickAction(action: any) {
    this.onClickAction = action;
    return this;
  }

  setOpenLink(openLink: any) {
    this.openLink = openLink;
    return this;
  }

  setButton(button: any) {
    this.button = button;
    return this;
  }

  build() {
    return {
      type: 'DecoratedText',
      topLabel: this.topLabel,
      text: this.text,
      bottomLabel: this.bottomLabel,
      wrapText: this.wrapText,
      onClickAction:
        this.onClickAction && typeof this.onClickAction.build === 'function'
          ? this.onClickAction.build()
          : this.onClickAction,
      openLink:
        this.openLink && typeof this.openLink.build === 'function'
          ? this.openLink.build()
          : this.openLink,
      button:
        this.button && typeof this.button.build === 'function' ? this.button.build() : this.button,
    };
  }
}

export class MockDatePicker {
  private fieldName = '';
  private title = '';
  private valueInMsSinceEpoch: number | null = null;
  private onChangeAction: any = null;

  setFieldName(name: string) {
    this.fieldName = name;
    return this;
  }

  setTitle(title: string) {
    this.title = title;
    return this;
  }

  setValueInMsSinceEpoch(ms: number) {
    this.valueInMsSinceEpoch = ms;
    return this;
  }

  setOnChangeAction(action: any) {
    this.onChangeAction = action;
    return this;
  }

  build() {
    return {
      type: 'DatePicker',
      fieldName: this.fieldName,
      title: this.title,
      valueInMsSinceEpoch: this.valueInMsSinceEpoch,
      onChangeAction:
        this.onChangeAction && typeof this.onChangeAction.build === 'function'
          ? this.onChangeAction.build()
          : this.onChangeAction,
    };
  }
}

export class MockImage {
  private imageUrl = '';
  private altText = '';

  setImageUrl(u: string) {
    this.imageUrl = u;
    return this;
  }

  setAltText(a: string) {
    this.altText = a;
    return this;
  }

  build() {
    return {
      type: 'Image',
      imageUrl: this.imageUrl,
      altText: this.altText,
    };
  }
}

export class MockTextParagraph {
  private text = '';

  setText(t: string) {
    this.text = t;
    return this;
  }

  build() {
    return {
      type: 'TextParagraph',
      text: this.text,
    };
  }
}

export class MockTextInput {
  private fieldName = '';
  private title = '';
  private value = '';
  private multiline = false;
  private onChangeAction: any = null;

  setFieldName(name: string) {
    this.fieldName = name;
    return this;
  }

  setTitle(title: string) {
    this.title = title;
    return this;
  }

  setValue(value: string) {
    this.value = value;
    return this;
  }

  setHint(_hint: string) {
    return this;
  }

  setMultiline(m: boolean) {
    this.multiline = m;
    return this;
  }

  setOnChangeAction(action: any) {
    this.onChangeAction = action;
    return this;
  }

  build() {
    return {
      type: 'TextInput',
      fieldName: this.fieldName,
      title: this.title,
      value: this.value,
      multiline: this.multiline,
      onChangeAction:
        this.onChangeAction && typeof this.onChangeAction.build === 'function'
          ? this.onChangeAction.build()
          : this.onChangeAction,
    };
  }
}

export class MockButtonSet {
  private buttons: MockTextButton[] = [];

  addButton(b: MockTextButton) {
    this.buttons.push(b);
    return this;
  }

  build() {
    return {
      type: 'ButtonSet',
      buttons: this.buttons.map((b) => b.build()),
    };
  }
}

export class MockTextButton {
  private text = '';
  private style = 'TEXT';
  private openLink: any = null;
  private onClickAction: any = null;
  private onClickOpenLinkAction: any = null;
  private authorizationAction: any = null;

  setText(t: string) {
    this.text = t;
    return this;
  }

  setTextButtonStyle(s: string) {
    this.style = s;
    return this;
  }

  setOpenLink(ol: any) {
    this.openLink = ol;
    return this;
  }

  setOnClickAction(a: any) {
    this.onClickAction = a;
    return this;
  }

  setOnClickOpenLinkAction(a: any) {
    this.onClickOpenLinkAction = a;
    return this;
  }

  setAuthorizationAction(a: any) {
    this.authorizationAction = a;
    return this;
  }

  build() {
    return {
      type: 'TextButton',
      text: this.text,
      style: this.style,
      openLink: this.openLink ? this.openLink.build() : null,
      onClickAction: this.onClickAction ? this.onClickAction.build() : null,
      onClickOpenLinkAction: this.onClickOpenLinkAction ? this.onClickOpenLinkAction.build() : null,
      authorizationAction: this.authorizationAction ? this.authorizationAction.build() : null,
    };
  }
}

export class MockOpenLink {
  private url = '';
  private openAs = 'FULL_SIZE';
  private onClose = 'NOTHING';

  setUrl(u: string) {
    this.url = u;
    return this;
  }

  setOpenAs(oa: string) {
    this.openAs = oa;
    return this;
  }

  setOnClose(oc: string) {
    this.onClose = oc;
    return this;
  }

  build() {
    return {
      type: 'OpenLink',
      url: this.url,
      openAs: this.openAs,
      onClose: this.onClose,
    };
  }
}

export class MockAuthorizationAction {
  private authorizationUrl = '';

  setAuthorizationUrl(url: string) {
    this.authorizationUrl = url;
    return this;
  }

  build() {
    return {
      type: 'AuthorizationAction',
      authorizationUrl: this.authorizationUrl,
    };
  }
}

export class MockAuthorizationException extends Error {
  public authorizationUrl = '';
  public resourceDisplayName = '';
  public customUiCallback = '';

  constructor() {
    super('AuthorizationException');
    this.name = 'AuthorizationException';
  }

  setAuthorizationUrl(url: string) {
    this.authorizationUrl = url;
    return this;
  }

  setResourceDisplayName(name: string) {
    this.resourceDisplayName = name;
    return this;
  }

  setCustomUiCallback(callback: string) {
    this.customUiCallback = callback;
    return this;
  }

  throwException(): never {
    throw this;
  }
}

export class MockAction {
  private functionName = '';
  private parameters: Record<string, string> = {};

  setFunctionName(fn: string) {
    this.functionName = fn;
    return this;
  }

  setParameters(p: Record<string, string>) {
    this.parameters = p;
    return this;
  }

  build() {
    return {
      type: 'Action',
      functionName: this.functionName,
      parameters: this.parameters,
    };
  }
}

export class MockNotification {
  private text = '';
  private type = 'INFO';

  setText(t: string) {
    this.text = t;
    return this;
  }

  setType(type: string) {
    this.type = type;
    return this;
  }

  build() {
    return {
      type: 'Notification',
      text: this.text,
      notificationType: this.type,
    };
  }
}

export class MockNavigation {
  private updatedCard: any = null;
  private pushedCard: any = null;
  private poppedCard = false;
  private poppedToRoot = false;

  updateCard(card: any) {
    this.updatedCard = card;
    return this;
  }

  pushCard(card: any) {
    this.pushedCard = card;
    return this;
  }

  popCard() {
    this.poppedCard = true;
    return this;
  }

  popToRoot() {
    this.poppedToRoot = true;
    return this;
  }

  build() {
    return {
      type: 'Navigation',
      updateCard: this.updatedCard,
      pushCard: this.pushedCard,
      popCard: this.poppedCard,
      popToRoot: this.poppedToRoot,
    };
  }
}

export class MockActionResponseBuilder {
  private notification: MockNotification | null = null;
  private openLink: MockOpenLink | null = null;
  private navigation: MockNavigation | null = null;
  private stateChanged = false;

  setNotification(n: MockNotification) {
    this.notification = n;
    return this;
  }

  setOpenLink(ol: MockOpenLink) {
    this.openLink = ol;
    return this;
  }

  setNavigation(nav: MockNavigation) {
    this.navigation = nav;
    return this;
  }

  setStateChanged(changed: boolean) {
    this.stateChanged = Boolean(changed);
    return this;
  }

  build() {
    return {
      type: 'ActionResponse',
      notification: this.notification ? this.notification.build() : null,
      openLink: this.openLink ? this.openLink.build() : null,
      navigation: this.navigation ? this.navigation.build() : null,
      stateChanged: this.stateChanged,
    };
  }
}

export class MockUniversalActionResponseBuilder {
  private cards: any[] = [];
  private openLink: MockOpenLink | null = null;

  displayAddOnCards(cards: any[]) {
    this.cards = Array.isArray(cards) ? cards.slice() : [];
    return this;
  }

  setOpenLink(ol: MockOpenLink) {
    this.openLink = ol;
    return this;
  }

  build() {
    return {
      type: 'UniversalActionResponse',
      cards: this.cards,
      openLink: this.openLink ? this.openLink.build() : null,
    };
  }
}

// ==========================================
// 2. CalendarApp Mocks
// ==========================================

export class MockCalendarEvent {
  private id: string;
  private title: string;
  private description: string;
  private startTime: Date;
  private endTime: Date;

  private isAllDay: boolean = true;
  private allDayStartDate?: Date;

  constructor(
    id: string,
    title: string,
    startTime: Date,
    endTime: Date,
    description = '',
    isAllDay = true
  ) {
    this.id = id;
    this.title = title;
    this.startTime = startTime;
    this.endTime = endTime;
    this.description = description;
    this.isAllDay = isAllDay;
    if (isAllDay) {
      this.allDayStartDate = startTime;
    }
  }

  getId() {
    return this.id;
  }

  getTitle() {
    return this.title;
  }

  setTitle(t: string) {
    this.title = t;
    return this;
  }

  getDescription() {
    return this.description;
  }

  setDescription(d: string) {
    this.description = d;
    return this;
  }

  getStartTime() {
    return this.startTime;
  }

  setStartTime(t: Date) {
    this.startTime = t;
    return this;
  }

  getEndTime() {
    return this.endTime;
  }

  isAllDayEvent() {
    return this.isAllDay;
  }

  setIsAllDayEvent(allDay: boolean) {
    this.isAllDay = allDay;
    return this;
  }

  getAllDayStartDate() {
    return this.allDayStartDate || this.startTime;
  }

  private reminders: number[] = [];

  addPopupReminder(minutes: number) {
    this.reminders.push(minutes);
    return this;
  }

  removeAllReminders() {
    this.reminders = [];
    return this;
  }

  getPopupReminders(): number[] {
    return [...this.reminders];
  }
}

export class MockCalendar {
  private id: string;
  private name: string;
  private isOwned: boolean;
  private events: MockCalendarEvent[] = [];

  constructor(id = 'primary', name = 'Primary Calendar', isOwned = true) {
    this.id = id;
    this.name = name;
    this.isOwned = isOwned;
  }

  getId() {
    return this.id;
  }

  getName() {
    return this.name;
  }

  isOwnedByMe() {
    return this.isOwned;
  }

  getTimeZone() {
    return 'America/New_York';
  }

  addEvent(event: MockCalendarEvent) {
    this.events.push(event);
    return event;
  }

  createEvent(title: string, startTime: Date, endTime: Date, options?: { description?: string }) {
    const id = 'evt_' + Math.random().toString(36).substring(2, 9);
    const event = new MockCalendarEvent(
      id,
      title,
      startTime,
      endTime,
      options ? options.description : '',
      false
    );
    this.events.push(event);
    return event;
  }

  createAllDayEvent(title: string, startDate: Date, options?: { description?: string }) {
    const id = 'evt_allday_' + Math.random().toString(36).substring(2, 9);
    const endDate = new Date(startDate.getTime() + 24 * 60 * 60 * 1000);
    const event = new MockCalendarEvent(
      id,
      title,
      startDate,
      endDate,
      options ? options.description : '',
      true
    );
    this.events.push(event);
    return event;
  }

  getEventById(id: string) {
    return this.events.find((e) => e.getId() === id) || null;
  }

  getEvents(startTime: Date, endTime: Date) {
    const startMs = startTime.getTime();
    const endMs = endTime.getTime();
    return this.events.filter((e) => {
      const eStart = e.getStartTime().getTime();
      const eEnd = e.getEndTime().getTime();
      return eStart <= endMs && eEnd >= startMs;
    });
  }

  clearEvents() {
    this.events = [];
  }
}

export class MockCalendarApp {
  private static defaultCalendar = new MockCalendar('primary', 'Default Calendar', true);
  private static calendars = new Map<string, MockCalendar>([
    ['primary', MockCalendarApp.defaultCalendar],
  ]);

  static getDefaultCalendar() {
    return MockCalendarApp.defaultCalendar;
  }

  static getCalendarById(id: string) {
    let cal = MockCalendarApp.calendars.get(id);
    if (!cal) {
      const isOwned =
        !id.includes('holiday') && !id.includes('contacts') && !id.includes('group.v.calendar');
      cal = new MockCalendar(id, 'Calendar ' + id, isOwned);
      MockCalendarApp.calendars.set(id, cal);
    }
    return cal;
  }

  static getAllCalendars() {
    return Array.from(MockCalendarApp.calendars.values());
  }

  static getAllOwnedCalendars() {
    return Array.from(MockCalendarApp.calendars.values()).filter((c) => c.isOwnedByMe());
  }

  static setCalendar(id: string, cal: MockCalendar) {
    MockCalendarApp.calendars.set(id, cal);
  }

  static reset() {
    MockCalendarApp.defaultCalendar.clearEvents();
    MockCalendarApp.calendars.clear();
    MockCalendarApp.calendars.set('primary', MockCalendarApp.defaultCalendar);
  }
}

// ==========================================
// 2b. Calendar Advanced Service (v3) Mocks
// ==========================================

export interface MockV3Event {
  id: string;
  summary: string;
  description?: string;
  start: { date?: string; dateTime?: string; timeZone?: string };
  end: { date?: string; dateTime?: string; timeZone?: string };
  recurringEventId?: string;
  recurrence?: string[];
  location?: string;
  timeZone?: string;
  reminders?: {
    useDefault: boolean;
    overrides?: Array<{ method: string; minutes: number }>;
  };
}

export interface MockV3CalendarListEntry {
  id: string;
  summary: string;
  primary?: boolean;
  accessRole: 'owner' | 'writer' | 'reader' | 'freeBusyReader';
  timeZone?: string;
}

function parseV3DateToMs(
  field: { date?: string; dateTime?: string } | undefined,
  isEnd = false
): number {
  if (!field) return 0;
  if (field.dateTime) {
    return new Date(field.dateTime).getTime();
  }
  if (field.date) {
    const parts = field.date.split('-').map(Number);
    if (parts.length === 3) {
      // Local midnight for start, or local midnight for exclusive end date
      return new Date(parts[0], parts[1] - 1, parts[2], isEnd ? 0 : 0, 0, 0).getTime();
    }
  }
  return 0;
}

export class MockCalendarAdvancedService {
  private static calendars = new Map<string, MockV3CalendarListEntry>([
    [
      'primary',
      {
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        timeZone: 'America/New_York',
      },
    ],
  ]);
  private static eventsByCalendar = new Map<string, MockV3Event[]>([['primary', []]]);

  static addCalendar(entry: MockV3CalendarListEntry) {
    MockCalendarAdvancedService.calendars.set(entry.id, entry);
    if (!MockCalendarAdvancedService.eventsByCalendar.has(entry.id)) {
      MockCalendarAdvancedService.eventsByCalendar.set(entry.id, []);
    }
    if (entry.primary || entry.id === 'primary') {
      resetReminderHelperCache();
    }
    return entry;
  }

  static addEvent(calendarId: string, event: MockV3Event) {
    if (!MockCalendarAdvancedService.calendars.has(calendarId)) {
      const isReadOnly =
        calendarId.includes('holiday') ||
        calendarId.includes('contacts') ||
        calendarId.includes('group.v.calendar');
      MockCalendarAdvancedService.addCalendar({
        id: calendarId,
        summary: 'Calendar ' + calendarId,
        primary: calendarId === 'primary',
        accessRole: isReadOnly ? 'reader' : 'owner',
        timeZone: 'America/New_York',
      });
    }
    const list = MockCalendarAdvancedService.eventsByCalendar.get(calendarId) || [];
    list.push(event);
    MockCalendarAdvancedService.eventsByCalendar.set(calendarId, list);
    return event;
  }

  static getEventsForCalendar(calendarId: string): MockV3Event[] {
    return MockCalendarAdvancedService.eventsByCalendar.get(calendarId) || [];
  }

  static CalendarList = {
    list(_optionalArgs?: { maxResults?: number; fields?: string; pageToken?: string }) {
      return {
        items: Array.from(MockCalendarAdvancedService.calendars.values()),
      };
    },
    get(calendarId: string, _optionalArgs?: { fields?: string }) {
      const cal = MockCalendarAdvancedService.calendars.get(calendarId);
      if (!cal) {
        throw new Error(`Calendar ${calendarId} not found`);
      }
      return cal;
    },
  };

  static Events = {
    get(calendarId: string, eventId: string, _optionalArgs?: { fields?: string }) {
      const events = MockCalendarAdvancedService.eventsByCalendar.get(calendarId) || [];
      const found = events.find((e) => e.id === eventId);
      if (!found) {
        throw new Error(`Event ${eventId} not found in calendar ${calendarId}`);
      }
      return found;
    },
    list(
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
    ) {
      const events = MockCalendarAdvancedService.eventsByCalendar.get(calendarId) || [];
      const minMs =
        optionalArgs && optionalArgs.timeMin ? new Date(optionalArgs.timeMin).getTime() : -Infinity;
      const maxMs =
        optionalArgs && optionalArgs.timeMax ? new Date(optionalArgs.timeMax).getTime() : Infinity;
      const filtered = events.filter((e) => {
        const eStart = parseV3DateToMs(e.start, false);
        const eEnd = parseV3DateToMs(e.end, true) || eStart;
        return eStart <= maxMs && eEnd >= minMs;
      });
      return { items: filtered };
    },
    patch(resource: Partial<MockV3Event>, calendarId: string, eventId: string) {
      const cal = MockCalendarAdvancedService.calendars.get(calendarId);
      if (cal && cal.accessRole !== 'owner' && cal.accessRole !== 'writer') {
        throw new Error(`Calendar ${calendarId} is read-only`);
      }
      const events = MockCalendarAdvancedService.eventsByCalendar.get(calendarId) || [];
      const target = events.find((e) => e.id === eventId);
      if (!target) {
        throw new Error(`Event ${eventId} not found in calendar ${calendarId}`);
      }
      if (resource.summary !== undefined) target.summary = resource.summary;
      if (resource.description !== undefined) target.description = resource.description;
      if (resource.start !== undefined) target.start = resource.start;
      if (resource.end !== undefined) target.end = resource.end;
      if (resource.recurrence !== undefined) target.recurrence = resource.recurrence;
      if (resource.location !== undefined) target.location = resource.location;
      if (resource.timeZone !== undefined) target.timeZone = resource.timeZone;
      if (resource.reminders !== undefined) target.reminders = resource.reminders;
      return target;
    },
    update(resource: MockV3Event, calendarId: string, eventId: string) {
      return MockCalendarAdvancedService.Events.patch(resource, calendarId, eventId);
    },
    insert(resource: Partial<MockV3Event>, calendarId: string) {
      const cal = MockCalendarAdvancedService.calendars.get(calendarId);
      if (cal && cal.accessRole !== 'owner' && cal.accessRole !== 'writer') {
        throw new Error(`Calendar ${calendarId} is read-only`);
      }
      const created: MockV3Event = {
        id: resource.id || 'evt_v3_' + Math.random().toString(36).substring(2, 9),
        summary: resource.summary || '',
        description: resource.description || '',
        start: resource.start || { date: new Date().toISOString().split('T')[0] },
        end: resource.end || { date: new Date().toISOString().split('T')[0] },
        recurrence: resource.recurrence,
        location: resource.location,
        timeZone: resource.timeZone,
        reminders: resource.reminders,
      };
      MockCalendarAdvancedService.addEvent(calendarId, created);
      return created;
    },
    remove(calendarId: string, eventId: string) {
      const cal = MockCalendarAdvancedService.calendars.get(calendarId);
      if (cal && cal.accessRole !== 'owner' && cal.accessRole !== 'writer') {
        throw new Error(`Calendar ${calendarId} is read-only`);
      }
      const events = MockCalendarAdvancedService.eventsByCalendar.get(calendarId) || [];
      const idx = events.findIndex((e) => e.id === eventId);
      if (idx === -1) {
        throw new Error(`Event ${eventId} not found in calendar ${calendarId}`);
      }
      events.splice(idx, 1);
      MockCalendarAdvancedService.eventsByCalendar.set(calendarId, events);
    },
  };

  static reset() {
    MockCalendarAdvancedService.calendars.clear();
    MockCalendarAdvancedService.calendars.set('primary', {
      id: 'primary',
      summary: 'Primary Calendar',
      primary: true,
      accessRole: 'owner',
      timeZone: 'America/New_York',
    });
    MockCalendarAdvancedService.eventsByCalendar.clear();
    MockCalendarAdvancedService.eventsByCalendar.set('primary', []);
  }
}

// ==========================================
// 3. ContentService Mocks
// ==========================================

export class MockTextOutput {
  private content = '';
  private mimeType = 'text/plain';

  constructor(content = '') {
    this.content = content;
  }

  setContent(c: string) {
    this.content = c;
    return this;
  }

  getContent() {
    return this.content;
  }

  setMimeType(m: string) {
    this.mimeType = m;
    return this;
  }

  getMimeType() {
    return this.mimeType;
  }
}

export class MockContentService {
  static MimeType = {
    JSON: 'application/json',
    TEXT: 'text/plain',
    CSV: 'text/csv',
  };

  static createTextOutput(content = '') {
    return new MockTextOutput(content);
  }
}

// ==========================================
// 5. PropertiesService Mocks
// ==========================================

export class MockProperties {
  private map = new Map<string, string>();

  getProperty(key: string) {
    return this.map.get(key) || null;
  }

  setProperty(key: string, value: string) {
    this.map.set(key, String(value));
    return this;
  }

  setProperties(properties: Record<string, string>, deleteAllOthers = false) {
    if (deleteAllOthers) {
      this.map.clear();
    }
    if (properties && typeof properties === 'object') {
      Object.keys(properties).forEach((k) => {
        this.map.set(k, String(properties[k]));
      });
    }
    return this;
  }

  deleteProperty(key: string) {
    this.map.delete(key);
    return this;
  }

  deleteAllProperties() {
    this.map.clear();
    return this;
  }

  getProperties() {
    const res: Record<string, string> = {};
    this.map.forEach((v, k) => {
      res[k] = v;
    });
    return res;
  }
}

export class MockPropertiesService {
  private static userProperties = new MockProperties();
  private static scriptProperties = new MockProperties();

  static getUserProperties() {
    return MockPropertiesService.userProperties;
  }

  static getScriptProperties() {
    return MockPropertiesService.scriptProperties;
  }

  static reset() {
    MockPropertiesService.userProperties.deleteAllProperties();
    MockPropertiesService.scriptProperties.deleteAllProperties();
  }
}

// ==========================================
// 6. ScriptApp Mocks
// ==========================================

export class MockTrigger {
  private functionName: string;
  private id: string;
  private timeZone: string | null;

  constructor(fn: string, timeZone: string | null = null) {
    this.functionName = fn;
    this.id = 'trg_' + Math.random().toString(36).substring(2, 9);
    this.timeZone = timeZone;
  }

  getHandlerFunction() {
    return this.functionName;
  }

  getUniqueId() {
    return this.id;
  }

  getTimeZone() {
    return this.timeZone;
  }
}

export class MockTriggerBuilder {
  private functionName: string;
  private timeZone: string | null = null;

  constructor(fn: string) {
    this.functionName = fn;
  }

  timeBased() {
    return this;
  }

  everyDays(_n: number) {
    return this;
  }

  everyWeeks(_n: number) {
    return this;
  }

  onWeekDay(_day: any) {
    return this;
  }

  atHour(_h: number) {
    return this;
  }

  inTimezone(tz: string) {
    this.timeZone = tz;
    return this;
  }

  create() {
    const trigger = new MockTrigger(this.functionName, this.timeZone);
    MockScriptApp.addTrigger(trigger);
    return trigger;
  }
}

export class MockScriptApp {
  private static triggers: MockTrigger[] = [];
  private static authorizationUrl = 'https://accounts.google.com/o/oauth2/auth?mock=yearly';

  static AuthMode = {
    NONE: 'NONE',
    CUSTOM_FUNCTION: 'CUSTOM_FUNCTION',
    LIMITED: 'LIMITED',
    FULL: 'FULL',
  };

  static WeekDay = {
    MONDAY: 'MONDAY',
    TUESDAY: 'TUESDAY',
    WEDNESDAY: 'WEDNESDAY',
    THURSDAY: 'THURSDAY',
    FRIDAY: 'FRIDAY',
    SATURDAY: 'SATURDAY',
    SUNDAY: 'SUNDAY',
  };

  static getAuthorizationInfo(_authMode?: string) {
    const url = MockScriptApp.authorizationUrl;
    return {
      getAuthorizationUrl: () => url,
    };
  }

  static setAuthorizationUrl(url: string) {
    MockScriptApp.authorizationUrl = url;
  }

  static newTrigger(functionName: string) {
    return new MockTriggerBuilder(functionName);
  }

  static getProjectTriggers() {
    return [...MockScriptApp.triggers];
  }

  static deleteTrigger(trigger: MockTrigger) {
    MockScriptApp.triggers = MockScriptApp.triggers.filter(
      (t) => t.getUniqueId() !== trigger.getUniqueId()
    );
  }

  static addTrigger(trigger: MockTrigger) {
    MockScriptApp.triggers.push(trigger);
  }

  static reset() {
    MockScriptApp.triggers = [];
    MockScriptApp.authorizationUrl = 'https://accounts.google.com/o/oauth2/auth?mock=yearly';
  }
}

export class MockUrlFetchApp {
  static requests: Array<{ url: string; params: any }> = [];
  static mockResponse = {
    getResponseCode: () => 200,
    getContentText: () => '{"status":"ok"}',
  };

  static fetch(url: string, params?: any) {
    MockUrlFetchApp.requests.push({ url, params });
    return MockUrlFetchApp.mockResponse;
  }

  static reset() {
    MockUrlFetchApp.requests = [];
    MockUrlFetchApp.mockResponse = {
      getResponseCode: () => 200,
      getContentText: () => '{"status":"ok"}',
    };
  }
}

export class MockUtilities {
  static getUuid() {
    return '12345678-1234-1234-1234-123456789abc';
  }

  static sleep(_milliseconds: number) {
    // No-op in Jest tests; spied on to verify backoff delays
  }

  static newBlob(data: string) {
    const bytes = Array.from(Buffer.from(String(data), 'utf8'));
    return {
      getBytes: () => bytes,
    };
  }

  static formatDate(date: Date, timeZone: string, _format: string) {
    const tz = typeof timeZone === 'string' && timeZone.trim() ? timeZone.trim() : 'Etc/UTC';
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    let y = '';
    let m = '';
    let d = '';
    for (const part of parts) {
      if (part.type === 'year') y = part.value;
      else if (part.type === 'month') m = part.value;
      else if (part.type === 'day') d = part.value;
    }
    return `${y}-${m}-${d}`;
  }
}

export class MockCache {
  private map = new Map<string, string>();

  get(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  put(key: string, value: string, _expirationInSeconds?: number) {
    this.map.set(key, String(value));
  }

  remove(key: string) {
    this.map.delete(key);
  }

  clear() {
    this.map.clear();
  }
}

export class MockCacheService {
  private static scriptCache = new MockCache();
  private static userCache = new MockCache();

  static getScriptCache() {
    return MockCacheService.scriptCache;
  }

  static getUserCache() {
    return MockCacheService.userCache;
  }

  static reset() {
    MockCacheService.scriptCache.clear();
    MockCacheService.userCache.clear();
  }
}

export class MockLock {
  private locked = false;
  public tryLockCalls = 0;
  public releaseLockCalls = 0;

  tryLock(_timeoutInMillis: number) {
    this.tryLockCalls++;
    if (this.locked) {
      return false;
    }
    this.locked = true;
    return true;
  }

  hasLock() {
    return this.locked;
  }

  releaseLock() {
    this.releaseLockCalls++;
    this.locked = false;
  }

  setLocked(state: boolean) {
    this.locked = state;
  }

  reset() {
    this.locked = false;
    this.tryLockCalls = 0;
    this.releaseLockCalls = 0;
  }
}

export class MockLockService {
  private static userLock = new MockLock();
  private static scriptLock = new MockLock();
  private static documentLock = new MockLock();

  static getUserLock() {
    return MockLockService.userLock;
  }

  static getScriptLock() {
    return MockLockService.scriptLock;
  }

  static getDocumentLock() {
    return MockLockService.documentLock;
  }

  static reset() {
    MockLockService.userLock.reset();
    MockLockService.scriptLock.reset();
    MockLockService.documentLock.reset();
  }
}

export class MockSession {
  private static activeUserEmail = '';
  private static effectiveUserEmail = '';
  private static temporaryActiveUserKey = 'mock-active-user-key';
  private static scriptTimeZone = 'Etc/UTC';

  static getActiveUser() {
    return {
      getEmail: () => MockSession.activeUserEmail,
    };
  }

  static getEffectiveUser() {
    return {
      getEmail: () => MockSession.effectiveUserEmail,
    };
  }

  static getTemporaryActiveUserKey() {
    return MockSession.temporaryActiveUserKey;
  }

  static getScriptTimeZone() {
    return MockSession.scriptTimeZone;
  }

  static setActiveUserEmail(email: string) {
    MockSession.activeUserEmail = email;
  }

  static setEffectiveUserEmail(email: string) {
    MockSession.effectiveUserEmail = email;
  }

  static setTemporaryActiveUserKey(key: string) {
    MockSession.temporaryActiveUserKey = key;
  }

  static setScriptTimeZone(tz: string) {
    MockSession.scriptTimeZone = tz;
    resetReminderHelperCache();
  }

  static setAnonymous() {
    MockSession.activeUserEmail = '';
    MockSession.temporaryActiveUserKey = '';
  }

  static reset() {
    MockSession.activeUserEmail = '';
    MockSession.effectiveUserEmail = '';
    MockSession.temporaryActiveUserKey = 'mock-active-user-key';
    MockSession.scriptTimeZone = 'Etc/UTC';
    (global as any).Session = MockSession;
  }
}

// ==========================================
// Environment Setup & Reset Helpers
// ==========================================

export function setupGasGlobals() {
  (global as any).CardService = MockCardService;
  (global as any).Calendar = MockCalendarAdvancedService;
  (global as any).PropertiesService = MockPropertiesService;
  (global as any).ContentService = MockContentService;
  (global as any).ScriptApp = MockScriptApp;
  (global as any).UrlFetchApp = MockUrlFetchApp;
  (global as any).Utilities = MockUtilities;
  (global as any).CacheService = MockCacheService;
  (global as any).LockService = MockLockService;
  (global as any).Session = MockSession;
}

function resetReminderHelperCache() {
  try {
    const reminderHelper = require('../../ReminderHelper');
    if (reminderHelper && typeof reminderHelper.resetCache === 'function') {
      reminderHelper.resetCache();
    }
  } catch (_) {}
  try {
    const globalHelper = (global as any).ReminderHelper;
    if (globalHelper && typeof globalHelper.resetCache === 'function') {
      globalHelper.resetCache();
    }
  } catch (_) {}
}

export function resetGasGlobals() {
  MockCalendarAdvancedService.reset();
  MockPropertiesService.reset();
  MockScriptApp.reset();
  MockUrlFetchApp.reset();
  MockCacheService.reset();
  MockLockService.reset();
  MockSession.reset();
  resetReminderHelperCache();
}
