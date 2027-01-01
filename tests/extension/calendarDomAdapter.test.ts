import { MockElement, MockDocument } from './helpers/domMock';

const adapter = require('../../extension/content/calendarDomAdapter.js');

function createTextNode(value: string) {
  return {
    nodeType: 3,
    nodeValue: value,
    parentNode: null as any,
  };
}

function createElementNode(
  tagName: string,
  opts: {
    id?: string;
    className?: string;
    attrs?: Record<string, string>;
    textContent?: string;
    childNodes?: any[];
    children?: any[];
    parentNode?: any;
    matches?: ((sel: string) => boolean) | 'throw';
    querySelector?: (sel: string) => any;
    querySelectorAll?: (sel: string) => any[];
    isConnected?: boolean;
  } = {}
) {
  const attrs: Record<string, string> = { ...(opts.attrs || {}) };
  const classes = new Set((opts.className || '').trim().split(/\s+/).filter(Boolean));
  const el: any = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    id: opts.id || '',
    classList: {
      contains: (c: string) => classes.has(c),
    },
    textContent: opts.textContent ?? '',
    childNodes: opts.childNodes || [],
    children: opts.children || [],
    parentNode: opts.parentNode || null,
    getAttribute(name: string) {
      if (name === 'id') return this.id || null;
      if (name === 'class') return Array.from(classes).join(' ') || null;
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
  if (typeof opts.isConnected === 'boolean') {
    el.isConnected = opts.isConnected;
  }
  if (opts.matches === 'throw') {
    el.matches = () => {
      throw new Error('Unsupported selector');
    };
  } else if (typeof opts.matches === 'function') {
    el.matches = opts.matches;
  }
  if (typeof opts.querySelector === 'function') {
    el.querySelector = opts.querySelector;
  }
  if (typeof opts.querySelectorAll === 'function') {
    el.querySelectorAll = opts.querySelectorAll;
  }
  return el;
}

describe('Calendar DOM Adapter (extension/content/calendarDomAdapter.js)', () => {
  describe('EVENT_CHIP_SELECTORS & isEventChip', () => {
    it('includes div and button ARIA/data-* selectors with zero obfuscated CSS classes', () => {
      expect(adapter.EVENT_CHIP_SELECTORS).toContain('div[data-eventid]');
      expect(adapter.EVENT_CHIP_SELECTORS).toContain('button[data-eventid]');
      expect(adapter.EVENT_CHIP_SELECTORS).toContain('button[role="button"][data-eventchip]');
      expect(adapter.EVENT_CHIP_SELECTORS).toContain('button[data-eventchip]');
      expect(adapter.EVENT_CHIP_SELECTOR).toContain('button[data-eventid]');
      for (const sel of adapter.EVENT_CHIP_SELECTORS) {
        expect(sel).not.toMatch(/\.[A-Za-z0-9_-]+/);
      }
    });

    it('returns false for null or undefined nodes', () => {
      expect(adapter.isEventChip(null)).toBe(false);
      expect(adapter.isEventChip(undefined)).toBe(false);
    });

    it('delegates to node.matches() when available and working', () => {
      const matched = createElementNode('button', {
        attrs: { 'data-eventid': 'evt-1' },
        matches: (sel) => sel.includes('button[data-eventid]'),
      });
      const unmatched = createElementNode('span', {
        matches: () => false,
      });
      expect(adapter.isEventChip(matched)).toBe(true);
      expect(adapter.isEventChip(unmatched)).toBe(false);
    });

    it('falls back to tag/attribute checks when matches() is absent or throws', () => {
      const divWithId = createElementNode('div', {
        attrs: { 'data-eventid': 'evt-div-1' },
        matches: 'throw',
      });
      const divWithChipRole = createElementNode('div', {
        attrs: { role: 'button', 'data-eventchip': 'true' },
      });
      const divWithChipNoRole = createElementNode('div', {
        attrs: { 'data-eventchip': 'true' },
      });
      const btnWithId = createElementNode('button', {
        attrs: { 'data-eventid': 'evt-btn-1' },
        matches: 'throw',
      });
      const btnWithRoleChip = createElementNode('button', {
        attrs: { role: 'button', 'data-eventchip': 'true' },
      });
      const btnWithChipOnly = createElementNode('button', {
        attrs: { 'data-eventchip': 'true' },
      });
      const spanWithId = createElementNode('span', {
        attrs: { 'data-eventid': 'evt-span-1' },
      });
      const plainBtn = createElementNode('button');

      expect(adapter.isEventChip(divWithId)).toBe(true);
      expect(adapter.isEventChip(divWithChipRole)).toBe(true);
      expect(adapter.isEventChip(divWithChipNoRole)).toBe(false);
      expect(adapter.isEventChip(btnWithId)).toBe(true);
      expect(adapter.isEventChip(btnWithRoleChip)).toBe(true);
      expect(adapter.isEventChip(btnWithChipOnly)).toBe(true);
      expect(adapter.isEventChip(spanWithId)).toBe(false);
      expect(adapter.isEventChip(plainBtn)).toBe(false);
    });
  });

  describe('isYearlyDataAttribute', () => {
    it('matches data-yearly-* and data-autogifter-* case-insensitively', () => {
      expect(adapter.isYearlyDataAttribute('data-yearly-badge')).toBe(true);
      expect(adapter.isYearlyDataAttribute('DATA-YEARLY-STATE')).toBe(true);
      expect(adapter.isYearlyDataAttribute('data-autogifter-for')).toBe(true);
      expect(adapter.isYearlyDataAttribute('data-eventid')).toBe(false);
      expect(adapter.isYearlyDataAttribute('')).toBe(false);
      expect(adapter.isYearlyDataAttribute(null)).toBe(false);
      expect(adapter.isYearlyDataAttribute(123)).toBe(false);
    });
  });

  describe('isYearlyUiNode', () => {
    it('detects modal, modal host, badge class, matches() fallback, and ancestors', () => {
      const modal = createElementNode('div', { id: 'autogifter-modal' });
      const modalHost = createElementNode('div', { id: 'autogifter-modal-host' });
      const badge = createElementNode('button', { className: 'autogifter-badge' });
      const childInsideBadge = createElementNode('span', { parentNode: badge });
      const matchedOnly = createElementNode('div', {
        matches: (sel) => sel.includes('.autogifter-badge'),
      });
      const throwingMatches = createElementNode('div', { matches: 'throw' });
      const regularNode = createElementNode('div', { className: 'cal-cell' });

      expect(adapter.isYearlyUiNode(modal)).toBe(true);
      expect(adapter.isYearlyUiNode(modalHost)).toBe(true);
      expect(adapter.isYearlyUiNode(badge)).toBe(true);
      expect(adapter.isYearlyUiNode(childInsideBadge)).toBe(true);
      expect(adapter.isYearlyUiNode(matchedOnly)).toBe(true);
      expect(adapter.isYearlyUiNode(throwingMatches)).toBe(false);
      expect(adapter.isYearlyUiNode(regularNode)).toBe(false);
      expect(adapter.isYearlyUiNode(null)).toBe(false);
    });
  });

  describe('isSelfMutationRecord', () => {
    it('handles null, attribute, characterData, and childList mutation records', () => {
      const badge = createElementNode('button', { className: 'autogifter-badge' });
      const regular = createElementNode('div', { className: 'cal-cell' });

      expect(adapter.isSelfMutationRecord(null)).toBe(true);

      // attributes
      expect(
        adapter.isSelfMutationRecord({
          type: 'attributes',
          attributeName: 'data-yearly-badge',
          target: regular,
        })
      ).toBe(true);
      expect(
        adapter.isSelfMutationRecord({
          type: 'attributes',
          attributeName: 'class',
          target: badge,
        })
      ).toBe(true);
      expect(
        adapter.isSelfMutationRecord({
          type: 'attributes',
          attributeName: 'aria-label',
          target: regular,
        })
      ).toBe(false);

      // characterData
      expect(
        adapter.isSelfMutationRecord({
          type: 'characterData',
          target: badge,
        })
      ).toBe(true);
      expect(
        adapter.isSelfMutationRecord({
          type: 'characterData',
          target: regular,
        })
      ).toBe(false);

      // childList
      expect(
        adapter.isSelfMutationRecord({
          type: 'childList',
          target: badge,
          addedNodes: [regular],
          removedNodes: [],
        })
      ).toBe(true);
      expect(
        adapter.isSelfMutationRecord({
          type: 'childList',
          target: regular,
          addedNodes: [],
          removedNodes: [],
        })
      ).toBe(false);
      expect(
        adapter.isSelfMutationRecord({
          type: 'childList',
          target: regular,
          addedNodes: [badge],
          removedNodes: [badge],
        })
      ).toBe(true);
      expect(
        adapter.isSelfMutationRecord({
          type: 'childList',
          target: regular,
          addedNodes: [badge, regular],
          removedNodes: [],
        })
      ).toBe(false);
      expect(
        adapter.isSelfMutationRecord({
          type: 'childList',
          target: regular,
          addedNodes: [],
          removedNodes: [regular],
        })
      ).toBe(false);
    });
  });

  describe('findEventChips', () => {
    it('returns empty array for null root and deduplicates root + queried chips', () => {
      expect(adapter.findEventChips(null)).toEqual([]);

      const chip1 = createElementNode('button', {
        attrs: { 'data-eventid': 'evt-1' },
      });
      const chip2 = createElementNode('div', {
        attrs: { 'data-eventid': 'evt-2' },
      });
      chip1.querySelectorAll = () => [chip1, chip2, null];

      const found = adapter.findEventChips(chip1);
      expect(found).toEqual([chip1, chip2]);
    });

    it('falls back to Array.indexOf deduplication when Set is unavailable', () => {
      const chip1 = createElementNode('button', {
        attrs: { 'data-eventid': 'evt-1' },
      });
      const chip2 = createElementNode('div', {
        attrs: { 'data-eventid': 'evt-2' },
      });
      const container = createElementNode('div', {
        querySelectorAll: () => [chip1, chip1, chip2],
      });
      const originalSet = global.Set;
      (global as any).Set = undefined;
      try {
        expect(adapter.findEventChips(container)).toEqual([chip1, chip2]);
      } finally {
        global.Set = originalSet;
      }
    });
  });

  describe('extractTitleFromChip & getCleanElementText', () => {
    const isTimeOnly = (s: string) => /^\d{1,2}:\d{2}\s*(am|pm)?$/i.test(s.trim());
    const isDateOnly = (s: string) => /^(mon|tue|wed|thu|fri|sat|sun)\s+\d{1,2}$/i.test(s.trim());

    it('returns empty string for null chip', () => {
      expect(adapter.extractTitleFromChip(null)).toBe('');
    });

    it('tier 1: extracts from aria-label and uses default cleanTitle when omitted', () => {
      const chip = createElementNode('button', {
        attrs: { 'aria-label': "  Sarah's Birthday  " },
      });
      expect(adapter.extractTitleFromChip(chip)).toBe("Sarah's Birthday");
    });

    it('tier 2: extracts from .event-title with childNodes traversal skipping Yearly badge nodes', () => {
      const badge = createElementNode('button', {
        className: 'autogifter-badge',
        textContent: '🎁',
      });
      const nestedSpan = createElementNode('span', {
        childNodes: [createTextNode('Birthday')],
      });
      const titleEl = createElementNode('span', {
        className: 'event-title',
        childNodes: [null, createTextNode("Elena's"), badge, nestedSpan],
      });
      const chip = createElementNode('button', {
        attrs: { 'aria-label': '10:00am' },
        querySelector: (sel) => (sel === '.event-title' ? titleEl : null),
      });

      expect(adapter.extractTitleFromChip(chip, { isTimeOnly, isDateOnly })).toBe(
        "Elena's Birthday"
      );
    });

    it('tier 3: strips leading gift emoji when childNodes is empty and badge child exists', () => {
      const badge = createElementNode('button', {
        className: 'autogifter-badge',
        textContent: '🎁',
      });
      const leafWithBadge = createElementNode('span', {
        textContent: "🎁 Maya's Anniversary",
        children: [badge],
      });
      const chip = createElementNode('div', {
        querySelector: () => null,
        querySelectorAll: () => [leafWithBadge],
      });

      expect(adapter.extractTitleFromChip(chip, { isTimeOnly, isDateOnly })).toBe(
        "Maya's Anniversary"
      );
    });

    it('tier 4: falls back to non-badge container span/div when leaves are invalid', () => {
      const timeLeaf = createElementNode('span', { textContent: '10:00am' });
      const dateLeaf = createElementNode('span', { textContent: 'Mon 12' });
      const badge = createElementNode('span', { className: 'autogifter-badge', textContent: '🎁' });
      const parentDiv = createElementNode('div', {
        children: [timeLeaf, dateLeaf],
        childNodes: [createTextNode("Marcus's 40th Birthday"), timeLeaf],
      });

      const chip = createElementNode('button', {
        querySelector: () => null,
        querySelectorAll: () => [badge, parentDiv, timeLeaf, dateLeaf],
      });

      expect(adapter.extractTitleFromChip(chip, { isTimeOnly, isDateOnly })).toBe(
        "Marcus's 40th Birthday 10:00am"
      );
    });

    it('tier 5: falls back to direct chip text when no child spans/divs yield a valid title', () => {
      const chip = createElementNode('button', {
        textContent: "Priya's Graduation",
        querySelector: () => null,
        querySelectorAll: () => [],
      });
      expect(adapter.extractTitleFromChip(chip, { isTimeOnly, isDateOnly })).toBe(
        "Priya's Graduation"
      );

      const timeOnlyChip = createElementNode('button', {
        textContent: '2:30pm',
        querySelector: () => null,
        querySelectorAll: () => [],
      });
      expect(adapter.extractTitleFromChip(timeOnlyChip, { isTimeOnly, isDateOnly })).toBe('');

      const dateOnlyChip = createElementNode('button', {
        textContent: 'Fri 16',
        querySelector: () => null,
        querySelectorAll: () => [],
      });
      expect(adapter.extractTitleFromChip(dateOnlyChip, { isTimeOnly, isDateOnly })).toBe('');
    });
  });

  describe('findBadgeAnchor', () => {
    const isTimeOnly = (s: string) => /^\d{1,2}:\d{2}\s*(am|pm)?$/i.test(s.trim());

    it('returns null for null chip', () => {
      expect(adapter.findBadgeAnchor(null)).toBeNull();
    });

    it('prefers .event-title when present and not a Yearly node', () => {
      const titleEl = createElementNode('span', { className: 'event-title', textContent: 'Party' });
      const chip = createElementNode('button', {
        querySelector: (sel) => (sel === '.event-title' ? titleEl : null),
      });
      expect(adapter.findBadgeAnchor(chip, { isTimeOnly })).toBe(titleEl);
    });

    it('selects the first non-time leaf container when .event-title is absent', () => {
      const emptyLeaf = createElementNode('span', { textContent: '' });
      const timeLeaf = createElementNode('span', { textContent: '9:00am' });
      const nameLeaf = createElementNode('span', { textContent: "Alex's Birthday" });
      const chip = createElementNode('button', {
        querySelector: () => null,
        querySelectorAll: () => [emptyLeaf, timeLeaf, nameLeaf],
      });
      expect(adapter.findBadgeAnchor(chip, { isTimeOnly })).toBe(nameLeaf);
    });

    it('falls back to firstNonEmptyLeaf when all leaves are time-only', () => {
      const timeLeaf = createElementNode('span', { textContent: '9:00am' });
      const chip = createElementNode('button', {
        querySelector: () => null,
        querySelectorAll: () => [timeLeaf],
      });
      expect(adapter.findBadgeAnchor(chip, { isTimeOnly })).toBe(timeLeaf);
    });

    it('falls back to chip itself when no non-empty leaves exist', () => {
      const chip = createElementNode('button', {
        querySelector: () => null,
        querySelectorAll: () => [],
      });
      expect(adapter.findBadgeAnchor(chip)).toBe(chip);
    });
  });

  describe('findCalendarMain, resolveObserverTarget & isNodeConnected', () => {
    it('resolves [role="main"], explicit target, body fallback, and null doc', () => {
      const doc = new MockDocument();
      const main = new MockElement('main');
      main.setAttribute('role', 'main');
      doc.body.appendChild(main);

      expect(adapter.findCalendarMain(doc)).toBe(main);
      expect(adapter.resolveObserverTarget(null, doc)).toBe(main);

      const customTarget = new MockElement('section');
      expect(adapter.resolveObserverTarget(customTarget, doc)).toBe(customTarget);

      const docWithoutMain = new MockDocument();
      expect(adapter.findCalendarMain(docWithoutMain)).toBeNull();
      expect(adapter.resolveObserverTarget(null, docWithoutMain)).toBe(docWithoutMain.body);
      expect(adapter.resolveObserverTarget(null, null)).toBeNull();
    });

    it('checks connectivity via isConnected boolean, doc.contains(), and parentNode chain', () => {
      expect(adapter.isNodeConnected(null)).toBe(false);

      const connectedByProp = createElementNode('div', { isConnected: true });
      const disconnectedByProp = createElementNode('div', { isConnected: false });
      expect(adapter.isNodeConnected(connectedByProp)).toBe(true);
      expect(adapter.isNodeConnected(disconnectedByProp)).toBe(false);

      const containsDoc = {
        contains: (n: any) => n === containedNode,
      };
      const containedNode = createElementNode('div');
      const uncontainedNode = createElementNode('div');
      expect(adapter.isNodeConnected(containedNode, containsDoc)).toBe(true);
      expect(adapter.isNodeConnected(uncontainedNode, containsDoc)).toBe(false);

      const body = createElementNode('body');
      const parent = createElementNode('div', { parentNode: body });
      const child = createElementNode('span', { parentNode: parent });
      const orphan = createElementNode('span');
      const docWithBodyOnly = { body };

      expect(adapter.isNodeConnected(child, docWithBodyOnly)).toBe(true);
      expect(adapter.isNodeConnected(orphan, docWithBodyOnly)).toBe(false);
    });
  });

  describe('decodeCalendarDomEventId', () => {
    it('decodes standard, URL-safe, and unpadded base64 event IDs for primary, secondary, and Contacts Birthdays calendars', () => {
      const primaryEncoded = Buffer.from('evtPrimary123 user@gmail.com').toString('base64');
      expect(adapter.decodeCalendarDomEventId(primaryEncoded)).toEqual({
        eventId: 'evtPrimary123',
        calendarId: 'user@gmail.com',
        rawDomEventId: primaryEncoded,
      });

      const secondaryEncoded = Buffer.from(
        'evtSec_20260518 family123@group.calendar.google.com'
      ).toString('base64');
      const urlSafeUnpadded = secondaryEncoded
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      expect(adapter.decodeCalendarDomEventId(urlSafeUnpadded)).toEqual({
        eventId: 'evtSec_20260518',
        calendarId: 'family123@group.calendar.google.com',
        rawDomEventId: urlSafeUnpadded,
      });

      const contactsEncoded = Buffer.from(
        'bdayContact99 addressbook#contacts@group.v.calendar.google.com'
      ).toString('base64');
      expect(adapter.decodeCalendarDomEventId(contactsEncoded)).toEqual({
        eventId: 'bdayContact99',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        rawDomEventId: contactsEncoded,
      });

      const primaryLiteral = Buffer.from('evt-1 primary').toString('base64').replace(/=+$/, '');
      expect(adapter.decodeCalendarDomEventId(primaryLiteral)).toEqual({
        eventId: 'evt-1',
        calendarId: 'primary',
        rawDomEventId: primaryLiteral,
      });
    });

    it('falls back safely on plain-text, empty, malformed, or non-pair inputs', () => {
      expect(adapter.decodeCalendarDomEventId('')).toEqual({
        eventId: '',
        calendarId: '',
        rawDomEventId: '',
      });
      expect(adapter.decodeCalendarDomEventId(null)).toEqual({
        eventId: '',
        calendarId: '',
        rawDomEventId: '',
      });
      expect(adapter.decodeCalendarDomEventId('evt-sarah-bday')).toEqual({
        eventId: 'evt-sarah-bday',
        calendarId: '',
        rawDomEventId: 'evt-sarah-bday',
      });
      // Invalid base64 length (len % 4 === 1)
      expect(adapter.decodeCalendarDomEventId('abcde')).toEqual({
        eventId: 'abcde',
        calendarId: '',
        rawDomEventId: 'abcde',
      });
      // Valid base64 but single token (no space)
      const singleToken = Buffer.from('justoneid').toString('base64');
      expect(adapter.decodeCalendarDomEventId(singleToken)).toEqual({
        eventId: singleToken,
        calendarId: '',
        rawDomEventId: singleToken,
      });
      // Valid base64 with short invalid calendarId
      const badCal = Buffer.from('evt1 x').toString('base64');
      expect(adapter.decodeCalendarDomEventId(badCal)).toEqual({
        eventId: badCal,
        calendarId: '',
        rawDomEventId: badCal,
      });
    });
  });
});
