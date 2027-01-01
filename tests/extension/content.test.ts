import * as fs from 'node:fs';
import * as path from 'node:path';
import { setupMockEnvironment, MockElement, MockEvent } from './helpers/domMock';

describe('Content Script & Calendar DOM Injection (extension/content/content.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let content: any;
  let core: any;

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
    // Load CoreEngine and dialogController into mock global scope
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
    delete require.cache[require.resolve('../../extension/shared/greetingShareProfileUI.js')];
    (
      global as any
    ).AutoGifterGreetingShareProfileUI = require('../../extension/shared/greetingShareProfileUI.js');
    delete require.cache[require.resolve('../../extension/shared/floralControlsUI.js')];
    (
      global as any
    ).AutoGifterFloralControlsUI = require('../../extension/shared/floralControlsUI.js');
    delete require.cache[require.resolve('../../extension/content/dialogController.js')];
    (
      global as any
    ).AutoGifterDialogController = require('../../extension/content/dialogController.js');
    delete require.cache[require.resolve('../../extension/content/calendarDomAdapter.js')];
    (
      global as any
    ).AutoGifterCalendarDomAdapter = require('../../extension/content/calendarDomAdapter.js');
    // Load content script
    content = require('../../extension/content/content.js');
  });

  afterEach(() => {
    content.closeGiftModal();
  });

  function createCalendarGrid(): {
    birthdayChip: MockElement;
    anniversaryChip: MockElement;
    standupChip: MockElement;
    doctorChip: MockElement;
  } {
    const grid = env.document.createElement('div');
    grid.setAttribute('role', 'main');

    // Positive: Sarah's Birthday
    const birthdayChip = env.document.createElement('div');
    birthdayChip.setAttribute('data-eventchip', 'true');
    birthdayChip.setAttribute('data-eventid', 'evt-sarah-101');
    birthdayChip.setAttribute('role', 'button');
    birthdayChip.setAttribute(
      'aria-label',
      "Sarah's Birthday 🎂, All day, Friday, October 2, 2026, Calendar: Personal"
    );
    const bSpan = env.document.createElement('span');
    bSpan.textContent = "Sarah's Birthday 🎂";
    birthdayChip.appendChild(bSpan);

    // Positive: Wedding Anniversary
    const anniversaryChip = env.document.createElement('div');
    anniversaryChip.setAttribute('data-eventchip', 'true');
    anniversaryChip.setAttribute('data-eventid', 'evt-anniv-102');
    anniversaryChip.setAttribute('role', 'button');
    anniversaryChip.setAttribute(
      'aria-label',
      'Wedding Anniversary 💍, 7:00pm, Sunday, October 4, 2026'
    );
    const aSpan = env.document.createElement('span');
    aSpan.textContent = 'Wedding Anniversary 💍';
    anniversaryChip.appendChild(aSpan);

    // Negative: Team Standup
    const standupChip = env.document.createElement('div');
    standupChip.setAttribute('data-eventchip', 'true');
    standupChip.setAttribute('data-eventid', 'evt-standup-103');
    standupChip.setAttribute('role', 'button');
    standupChip.setAttribute(
      'aria-label',
      'Team Standup, 10:00am to 10:30am, Monday, October 5, 2026'
    );
    const sSpan = env.document.createElement('span');
    sSpan.textContent = 'Team Standup';
    standupChip.appendChild(sSpan);

    // Negative: Doctor Appointment
    const doctorChip = env.document.createElement('div');
    doctorChip.setAttribute('data-eventchip', 'true');
    doctorChip.setAttribute('data-eventid', 'evt-doc-104');
    doctorChip.setAttribute('role', 'button');
    doctorChip.setAttribute('aria-label', 'Doctor Appointment, 2:00pm, Wednesday, October 7, 2026');
    const dSpan = env.document.createElement('span');
    dSpan.textContent = 'Doctor Appointment';
    doctorChip.appendChild(dSpan);

    grid.appendChild(birthdayChip);
    grid.appendChild(anniversaryChip);
    grid.appendChild(standupChip);
    grid.appendChild(doctorChip);
    env.document.body.appendChild(grid);

    return { birthdayChip, anniversaryChip, standupChip, doctorChip };
  }

  function getSiblingBadges(chip: MockElement): MockElement[] {
    if (!chip.parentNode) return [];
    const key = chip.getAttribute('data-autogifter-chip-id') || chip.getAttribute('data-eventid');
    return chip.parentNode.children.filter(
      (child) =>
        child.classList.contains('autogifter-badge') &&
        (!key || child.getAttribute('data-autogifter-for') === key)
    );
  }

  function getSiblingBadge(chip: MockElement): MockElement | null {
    return getSiblingBadges(chip)[0] || null;
  }

  function getModalHost(): MockElement | null {
    return env.document.getElementById('autogifter-modal-host');
  }

  function getModalFromShadow(): MockElement | null {
    return getModalHost()?.shadowRoot?.getElementById('autogifter-modal') || null;
  }

  it('scans Google Calendar grid and injects 🎁 native sibling buttons only for celebration events', () => {
    const { birthdayChip, anniversaryChip, standupChip, doctorChip } = createCalendarGrid();

    const injected = content.scanAndInjectBadges(env.document.body);
    expect(injected).toBe(2);

    // Badges must NOT be nested inside interactive div[role="button"] chips
    expect(birthdayChip.querySelector('.autogifter-badge')).toBeNull();
    expect(anniversaryChip.querySelector('.autogifter-badge')).toBeNull();
    expect(birthdayChip.getAttribute('data-autogifter-title')).toBeNull();
    expect(birthdayChip.querySelector('span')?.getAttribute('data-autogifter-title')).toBeNull();

    const bBadge = getSiblingBadge(birthdayChip);
    expect(bBadge).not.toBeNull();
    expect(bBadge?.tagName).toBe('BUTTON');
    expect(bBadge?.getAttribute('type')).toBe('button');
    expect(bBadge?.getAttribute('role')).toBeNull();
    expect(bBadge?.getAttribute('tabindex')).toBeNull();
    expect(bBadge?.getAttribute('aria-label')).toBe('Yearly: Prepare gift for Sarah');
    expect(bBadge?.getAttribute('data-autogifter-for')).toBe('evt-sarah-101');
    expect(bBadge?.textContent).toBe('🎁');
    expect(bBadge?.querySelector('span')?.getAttribute('aria-hidden')).toBe('true');
    expect(bBadge?.parentNode).toBe(birthdayChip.parentNode);
    expect(birthdayChip.parentNode?.children.indexOf(bBadge!)).toBe(
      birthdayChip.parentNode!.children.indexOf(birthdayChip) + 1
    );
    expect(birthdayChip.getAttribute('data-autogifter-injected')).toBe('true');

    const aBadge = getSiblingBadge(anniversaryChip);
    expect(aBadge).not.toBeNull();
    expect(aBadge?.tagName).toBe('BUTTON');
    expect(aBadge?.getAttribute('type')).toBe('button');
    expect(aBadge?.textContent).toBe('🎁');
    expect(aBadge?.getAttribute('data-autogifter-for')).toBe('evt-anniv-102');
    expect(anniversaryChip.getAttribute('data-autogifter-injected')).toBe('true');

    // Negatives should NOT have badges
    expect(getSiblingBadge(standupChip)).toBeNull();
    expect(standupChip.getAttribute('data-autogifter-injected')).toBeNull();

    expect(getSiblingBadge(doctorChip)).toBeNull();
    expect(doctorChip.getAttribute('data-autogifter-injected')).toBeNull();
  });

  it('enforces strict idempotency on repeated scan passes', () => {
    const { birthdayChip } = createCalendarGrid();

    const firstPass = content.scanAndInjectBadges(env.document.body);
    expect(firstPass).toBe(2);
    expect(getSiblingBadges(birthdayChip).length).toBe(1);

    // Second pass must skip already-injected chips
    const secondPass = content.scanAndInjectBadges(env.document.body);
    expect(secondPass).toBe(0);
    expect(getSiblingBadges(birthdayChip).length).toBe(1);
  });

  it('isolates click events on the sibling badge with stopPropagation and preventDefault without firing chip handlers', () => {
    const { birthdayChip } = createCalendarGrid();
    content.scanAndInjectBadges(env.document.body);

    const badge = getSiblingBadge(birthdayChip);
    expect(badge).not.toBeNull();

    let calendarChipClicked = false;
    birthdayChip.addEventListener('click', () => {
      calendarChipClicked = true;
    });

    const clickEvt = new MockEvent('click', { bubbles: true });
    badge?.dispatchEvent(clickEvt);

    expect(clickEvt.defaultPrevented).toBe(true);
    expect(clickEvt.propagationStopped).toBe(true);
    expect(calendarChipClicked).toBe(false);
  });

  it('opens an inline gift modal when the badge is clicked', () => {
    const { birthdayChip } = createCalendarGrid();
    content.scanAndInjectBadges(env.document.body);

    const badge = getSiblingBadge(birthdayChip);
    const clickEvt = new MockEvent('click', { bubbles: true });
    badge?.dispatchEvent(clickEvt);

    const modalHost = getModalHost();
    expect(modalHost).not.toBeNull();
    expect(modalHost?.shadowRoot).not.toBeNull();
    expect(modalHost?.shadowRoot?.mode).toBe('open');
    expect(modalHost?.shadowRoot?.querySelector('style')).not.toBeNull();

    const modal = getModalFromShadow();
    expect(modal).not.toBeNull();

    const titleText = modal?.textContent || '';
    expect(titleText).toContain('Sarah');

    // FloristOne bouquets present with Featured Hero Card + compact selector strip
    const bouquetCards = modal?.querySelectorAll('.autogifter-bouquet-card') || [];
    expect(bouquetCards.length).toBeGreaterThanOrEqual(1);

    const orderLinks = modal?.querySelectorAll('.autogifter-btn-order') || [];
    expect(orderLinks.length).toBeGreaterThanOrEqual(1);
    const firstOrderUrl = orderLinks[0].getAttribute('href') || '';
    expect(firstOrderUrl.startsWith('https://')).toBe(true);
    expect(firstOrderUrl).toContain('floristone.com/cart.cfm');
    expect(firstOrderUrl).toContain('affiliateid=2026097209');
  });

  it('renders direct FloristOne cart order links for all top bouquets when selected', () => {
    const { birthdayChip } = createCalendarGrid();
    content.scanAndInjectBadges(env.document.body);

    const badge = getSiblingBadge(birthdayChip);
    badge?.dispatchEvent(new MockEvent('click', { bubbles: true }));

    const modal = getModalFromShadow();
    const cards = modal?.querySelectorAll('.autogifter-bouquet-card') || [];
    expect(cards.length).toBeGreaterThanOrEqual(4);

    cards.forEach((card: any, idx: number) => {
      if (idx > 0) {
        card.dispatchEvent(new MockEvent('click', { bubbles: true }));
      }
      const orderBtn = modal?.querySelector('.autogifter-btn-order');
      const url = orderBtn?.getAttribute('href') || '';
      expect(url.startsWith('https://')).toBe(true);
      expect(url).toContain('floristone.com/cart.cfm');
      expect(url).toContain('source_id=aff');
      expect(url).toContain('affiliateid=2026097209');
    });
  });

  it('extracts clean event title stripping attendee, location and date metadata', () => {
    const complexChip = env.document.createElement('div');
    complexChip.setAttribute('data-eventchip', 'true');
    complexChip.setAttribute('data-eventid', 'evt-complex-105');
    complexChip.setAttribute('role', 'button');
    complexChip.setAttribute(
      'aria-label',
      '🎂 Omer ArvivTodo el día, 🎂 Omer Arviv, Shahak Zukerman, Sin ubicación, 14 de octubre de 2026'
    );

    const title = content.extractTitleFromChip(complexChip);
    expect(title).toBe('🎂 Omer Arviv');

    const sarahChip = env.document.createElement('div');
    sarahChip.setAttribute('data-eventchip', 'true');
    sarahChip.setAttribute('data-eventid', 'evt-sarah-106');
    sarahChip.setAttribute('role', 'button');
    sarahChip.setAttribute(
      'aria-label',
      "🎂 Sarah's Birthday 🎂, Shahak Zukerman, Sin ubicación, 12 de octubre de 2026"
    );

    const sarahTitle = content.extractTitleFromChip(sarahChip);
    expect(sarahTitle).toBe("🎂 Sarah's Birthday 🎂");
  });

  it('renders clean title, price tag, and clean CTA button in gift modal with accordion toggle', () => {
    const modal = content.openGiftModal({
      recipientName: 'Omer Arviv',
      celebrationType: 'birthday',
      rawTitle: '🎂 Omer ArvivTodo el día, Shahak Zukerman, Sin ubicación, 14 de octubre de 2026',
    });

    const titleEl = modal?.querySelector('.autogifter-modal-title');
    expect(titleEl?.textContent).toBe('🎂 Omer Arviv');

    const priceEl = modal?.querySelector('.autogifter-bouquet-price');
    expect(priceEl?.textContent).toMatch(/^\$\d+\.\d{2}$/);

    const orderBtns = modal?.querySelectorAll('.autogifter-btn-order') || [];
    expect(orderBtns.length).toBeGreaterThanOrEqual(1);
    expect(orderBtns[0].textContent).toBe('🛒 Order on FloristOne');

    const cards = modal?.querySelectorAll('.autogifter-bouquet-card') || [];
    expect(cards.length).toBeGreaterThanOrEqual(2);

    // First card should be active initially
    expect(cards[0].classList.contains('active')).toBe(true);
    expect(cards[1].classList.contains('active')).toBe(false);

    // Clicking active card collapses it
    cards[0].dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(cards[0].classList.contains('active')).toBe(false);

    // Clicking second card expands it
    cards[1].dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(cards[0].classList.contains('active')).toBe(false);
    expect(cards[1].classList.contains('active')).toBe(true);

    // Verify affiliate disclosure element
    const disclosureEl = modal?.querySelector('.autogifter-modal-disclosure');
    expect(disclosureEl).toBeDefined();
    expect(disclosureEl?.textContent).toContain('affiliate');
    expect(disclosureEl?.textContent).toContain('FloristOne');
    expect(disclosureEl?.textContent).not.toContain('Giftcards.com');
    expect(disclosureEl?.textContent).not.toContain('Amazon');
  });

  it('scans DOM celebrations into structured items and responds to scan_calendar message', () => {
    createCalendarGrid();
    const items = content.scanCelebrationEvents(env.document.body);
    expect(items.length).toBe(2);
    expect(items[0].recipientName).toBe('Sarah');
    expect(items[1].celebrationType).toBe('anniversary');

    let responseData: any = null;
    content.handleRuntimeMessage({ action: 'scan_calendar' }, {}, (res: any) => {
      responseData = res;
    });

    expect(responseData).not.toBeNull();
    expect(responseData.ok).toBe(true);
    expect(responseData.count).toBe(2);
    expect(responseData.celebrations.length).toBe(2);
  });

  it('closes the gift modal when clicking the backdrop, but keeps it open when clicking inside the card', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂",
    });
    expect(getModalFromShadow()).not.toBeNull();

    // Clicking inside the card must NOT close the modal
    const card = modal.querySelector('.autogifter-modal-card');
    expect(card).not.toBeNull();
    card.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(getModalFromShadow()).not.toBeNull();

    // Clicking directly on the backdrop closes the modal cleanly and removes the Shadow DOM host
    modal.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(getModalFromShadow()).toBeNull();
    expect(getModalHost()).toBeNull();
  });

  it('closes the gift modal when pressing the Escape key and cleans up the keydown listener', () => {
    content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂",
    });
    expect(getModalFromShadow()).not.toBeNull();

    // Non-Escape key does not close
    env.document.dispatchEvent(new MockEvent('keydown', { key: 'Enter' }));
    expect(getModalFromShadow()).not.toBeNull();

    // Escape key closes cleanly
    env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape' }));
    expect(getModalFromShadow()).toBeNull();
    expect(getModalHost()).toBeNull();

    // Listener was cleaned up on close
    expect((env.document.listeners['keydown'] || []).length).toBe(0);
  });

  it('observes DOM mutations and injects badges onto dynamically added celebration chips without duplicating', () => {
    jest.useFakeTimers();
    try {
      const observer = content.initCalendarObserver(env.document.body);
      expect(observer).not.toBeNull();

      const dynamicChip = env.document.createElement('div');
      dynamicChip.setAttribute('data-eventid', 'evt-dynamic-999');
      dynamicChip.setAttribute('role', 'button');
      dynamicChip.setAttribute('aria-label', "Maya's Birthday 🎂, All day");
      const span = env.document.createElement('span');
      span.textContent = "Maya's Birthday 🎂";
      dynamicChip.appendChild(span);
      env.document.body.appendChild(dynamicChip);

      // Simulate MutationObserver firing twice rapidly
      observer.trigger([{ type: 'childList' }]);
      observer.trigger([{ type: 'childList' }]);
      jest.advanceTimersByTime(200);

      expect(getSiblingBadges(dynamicChip).length).toBe(1);
      expect(dynamicChip.getAttribute('data-yearly-badge')).toBe('true');
    } finally {
      jest.useRealTimers();
    }
  });

  it('extracts multilingual names (Spanish & French) and apostrophes per MANUAL_QA_EXTENSION.md', () => {
    const esChip = env.document.createElement('div');
    esChip.setAttribute('data-eventid', 'evt-es-1');
    esChip.setAttribute('aria-label', 'Cumpleaños de Valentina 🎂, Todo el día');
    const esSpan = env.document.createElement('span');
    esSpan.textContent = 'Cumpleaños de Valentina 🎂';
    esChip.appendChild(esSpan);

    const frChip = env.document.createElement('div');
    frChip.setAttribute('data-eventid', 'evt-fr-1');
    frChip.setAttribute('aria-label', 'Anniversaire de Luc 💍, All day');
    const frSpan = env.document.createElement('span');
    frSpan.textContent = 'Anniversaire de Luc 💍';
    frChip.appendChild(frSpan);

    const apChip = env.document.createElement('div');
    apChip.setAttribute('data-eventid', 'evt-ap-1');
    apChip.setAttribute('aria-label', "D'Angelo's Birthday Party 🎂");
    const apSpan = env.document.createElement('span');
    apSpan.textContent = "D'Angelo's Birthday Party 🎂";
    apChip.appendChild(apSpan);

    env.document.body.appendChild(esChip);
    env.document.body.appendChild(frChip);
    env.document.body.appendChild(apChip);

    const injected = content.scanAndInjectBadges(env.document.body);
    expect(injected).toBe(3);

    expect(getSiblingBadge(esChip)?.dataset.recipientName).toBe('Valentina');
    expect(getSiblingBadge(frChip)?.dataset.recipientName).toBe('Luc');
    expect(getSiblingBadge(apChip)?.dataset.recipientName).toBe("D'Angelo");
  });

  it('renders personalized greeting with Regenerate rotation and 1-tap WhatsApp share link', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂",
    });

    const greetingInput = modal.querySelector('.autogifter-greeting-input') as any;
    const regenBtn = modal.querySelector('.autogifter-btn-regenerate') as any;
    const waLink = modal.querySelector('.autogifter-btn-whatsapp') as any;

    expect(greetingInput).not.toBeNull();
    expect(greetingInput.value).toContain('Sarah');

    const initialGreeting = greetingInput.value;
    regenBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(greetingInput.value).toContain('Sarah');
    expect(greetingInput.value).not.toBe(initialGreeting);

    const waHref = waLink.getAttribute('href') || '';
    expect(waHref.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    expect(decodeURIComponent(waHref)).toContain('Sarah');
    expect(decodeURIComponent(waHref)).not.toContain('floristone.com/cart.cfm');
    const firstBouquetBtn = modal.querySelector('.autogifter-btn-order') as any;
    expect(firstBouquetBtn?.getAttribute('href') || '').toContain('affiliateid=2026097209');
  });

  it('passes occasionCategory to modal bestsellers and preserves it in cached DOM celebrations for sympathy and holiday events', () => {
    const grid = env.document.createElement('div');
    grid.setAttribute('role', 'main');

    const sympathyChip = env.document.createElement('div');
    sympathyChip.setAttribute('data-eventchip', 'true');
    sympathyChip.setAttribute('data-eventid', 'evt-symp-201');
    sympathyChip.setAttribute('role', 'button');
    sympathyChip.setAttribute('aria-label', "Sympathy for Sarah's Family");
    const sSpan = env.document.createElement('span');
    sSpan.textContent = "Sympathy for Sarah's Family";
    sympathyChip.appendChild(sSpan);

    const thanksgivingChip = env.document.createElement('div');
    thanksgivingChip.setAttribute('data-eventchip', 'true');
    thanksgivingChip.setAttribute('data-eventid', 'evt-thanks-202');
    thanksgivingChip.setAttribute('role', 'button');
    thanksgivingChip.setAttribute('aria-label', 'Thanksgiving Family Dinner');
    const tSpan = env.document.createElement('span');
    tSpan.textContent = 'Thanksgiving Family Dinner';
    thanksgivingChip.appendChild(tSpan);

    grid.appendChild(sympathyChip);
    grid.appendChild(thanksgivingChip);
    env.document.body.appendChild(grid);

    const injected = content.scanAndInjectBadges(grid);
    expect(injected).toBe(2);

    const scanned = content.scanCelebrationEvents(grid);
    const sympItem = scanned.find((c: any) => c.id === 'evt-symp-201');
    const thanksItem = scanned.find((c: any) => c.id === 'evt-thanks-202');
    expect(sympItem.occasionCategory).toBe('sympathy');
    expect(thanksItem.occasionCategory).toBe('thanksgiving');

    // Click sympathy badge -> modal must show sympathy SKUs (zero patriotic or birthday fallback)
    const sympBadge = getSiblingBadge(sympathyChip);
    expect(sympBadge?.dataset.occasionCategory).toBe('sympathy');
    sympBadge?.dispatchEvent(new MockEvent('click', { bubbles: true }));

    const sympModal = getModalFromShadow();
    const sympCards = sympModal?.querySelectorAll('.autogifter-bouquet-card') || [];
    const expectedSympIds = core.getBestsellers('sympathy', 5).map((i: any) => i.id);
    expect(sympCards.map((c: any) => c.dataset.itemId)).toEqual(expectedSympIds);

    // Click Thanksgiving badge -> modal must show Thanksgiving SKUs (zero Christmas or birthday fallback)
    const thanksBadge = getSiblingBadge(thanksgivingChip);
    expect(thanksBadge?.dataset.occasionCategory).toBe('thanksgiving');
    thanksBadge?.dispatchEvent(new MockEvent('click', { bubbles: true }));

    const thanksModal = getModalFromShadow();
    const thanksCards = thanksModal?.querySelectorAll('.autogifter-bouquet-card') || [];
    const expectedThanksIds = core.getBestsellers('thanksgiving', 5).map((i: any) => i.id);
    expect(thanksCards.map((c: any) => c.dataset.itemId)).toEqual(expectedThanksIds);
  });

  it('defaults to All Gifts tab with Gift Cards disabled when no verified gift card credentials exist, and enables verified gift cards when credentials are configured', () => {
    core.resetPartnerCredentials();
    const defaultModal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂",
      region: 'US',
    });

    const defaultTabs = defaultModal?.querySelectorAll('.autogifter-tab-btn') || [];
    const defaultAllTab = defaultTabs.find((t: any) => t.dataset.tab === 'all') as any;
    const defaultFlowersTab = defaultTabs.find((t: any) => t.dataset.tab === 'flowers') as any;
    const defaultGiftCardsTab = defaultTabs.find((t: any) => t.dataset.tab === 'giftcards') as any;
    const defaultBouquetPanel = defaultModal?.querySelector('.autogifter-flowers-panel') as any;
    const defaultGiftCardsPanel = defaultModal?.querySelector('.autogifter-giftcards-panel') as any;

    expect(defaultAllTab?.classList.contains('active')).toBe(true);
    expect(defaultAllTab?.getAttribute('aria-selected')).toBe('true');
    expect(defaultFlowersTab?.getAttribute('aria-selected')).toBe('false');
    expect(defaultGiftCardsTab?.classList.contains('autogifter-panel-hidden')).toBe(true);
    expect(defaultGiftCardsTab?.disabled).toBe(true);
    const modalStyleText =
      (defaultModal?.ownerDocument?.head?.textContent || '') +
      (defaultModal?.parentNode?.querySelector?.('style')?.textContent || '');
    expect(modalStyleText).toContain('.autogifter-tab-btn:disabled');
    expect(modalStyleText).toContain('cursor: not-allowed');
    expect(defaultBouquetPanel?.classList.contains('autogifter-panel-hidden')).toBe(false);
    expect(defaultGiftCardsPanel?.classList.contains('autogifter-panel-hidden')).toBe(true);
    expect(defaultModal?.querySelectorAll('.autogifter-btn-giftcard') || []).toHaveLength(0);
    const defaultDisclosure = defaultModal?.querySelector('.autogifter-modal-disclosure');
    expect(defaultDisclosure?.textContent).toContain('FloristOne');
    expect(defaultDisclosure?.textContent).not.toContain('Giftcards.com');
    expect(defaultDisclosure?.textContent).not.toContain('Amazon');

    // When verified gift card credentials are configured, unified tabs, budget chips, and denomination pills activate automatically
    core.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    try {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
        region: 'US',
      });

      const tabBtns = modal?.querySelectorAll('.autogifter-tab-btn') || [];
      const giftCardsTab = tabBtns.find((t: any) => t.dataset.tab === 'giftcards') as any;
      const bouquetPanel = modal?.querySelector('.autogifter-flowers-panel') as any;
      const giftCardsPanel = modal?.querySelector('.autogifter-giftcards-panel') as any;

      expect(giftCardsTab?.classList.contains('autogifter-panel-hidden')).toBe(false);
      expect(giftCardsTab?.disabled).toBe(false);
      expect(giftCardsPanel?.classList.contains('autogifter-panel-hidden')).toBe(false);
      const gcLinks = modal?.querySelectorAll('.autogifter-btn-giftcard') || [];
      expect(gcLinks.length).toBe(2);
      gcLinks.forEach((l: any) => {
        const href = l.getAttribute('href') || '';
        expect(href.startsWith('https://')).toBe(true);
        expect(href).not.toContain('autogifter-20');
      });

      const under30Chip = modal
        ?.querySelectorAll('.autogifter-budget-chip')
        .find((b: any) => b.dataset.budget === 'under_30');
      under30Chip?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(under30Chip?.getAttribute('aria-pressed')).toBe('true');
      expect(bouquetPanel?.classList.contains('autogifter-panel-hidden')).toBe(true);
      const firstCard = modal?.querySelector('.autogifter-partner-card') as any;
      const denomPills = firstCard?.querySelectorAll('.autogifter-denom-pill') || [];
      expect(denomPills.map((p: any) => p.textContent)).toEqual(['$15', '$25']);

      const pill15 = denomPills.find((p: any) => p.dataset.amount === '15');
      pill15?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const firstCta = firstCard?.querySelector('.autogifter-btn-giftcard') as any;
      expect(firstCta?.textContent).toContain('Send $15 Gift Card');
      expect(firstCta?.getAttribute('href')).toContain('amount=15');

      const intlBtn = modal
        ?.querySelectorAll('.autogifter-region-pill')
        .find((b: any) => b.dataset.region === 'GLOBAL');
      intlBtn?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(modal?.querySelector('.autogifter-region-notice')).toBeNull();
      const intlBanner = bouquetPanel?.querySelector('.autogifter-delivery-policy-banner');
      expect(intlBanner?.textContent).toContain('US & Canada local florist delivery only');
      expect(intlBanner?.classList.contains('warning')).toBe(true);
      expect(giftCardsPanel?.classList.contains('autogifter-panel-hidden')).toBe(false);
    } finally {
      core.resetPartnerCredentials();
    }
  });

  it('renders tiered digital gift card selector ($15-$100) with verified HTTPS links, telemetry, and region switching when real credentials are configured', () => {
    const loggedClicks: any[] = [];
    (global as any).AutoGifterTelemetry = {
      logOutboundClick: jest.fn((payload: any) => {
        loggedClicks.push(payload);
      }),
    };
    core.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });

    try {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
        region: 'US',
      });

      const tabBtns = modal?.querySelectorAll('.autogifter-tab-btn') || [];
      const giftCardsTab = tabBtns.find((t: any) => t.dataset.tab === 'giftcards') as any;
      expect(giftCardsTab?.classList.contains('autogifter-panel-hidden')).toBe(false);
      giftCardsTab?.click();

      const tierPills = modal?.querySelectorAll('.autogifter-tier-pill') || [];
      expect(tierPills.length).toBe(4);
      const activeTier = tierPills.find((p: any) => p.classList.contains('active'));
      expect(activeTier?.textContent).toBe('$25');

      const giftCardLinks = modal?.querySelectorAll('.autogifter-btn-giftcard') || [];
      expect(giftCardLinks.length).toBeGreaterThanOrEqual(2);
      // Verified affiliate partners (first two: Giftcards.com, Amazon) include ext_modal UTM attribution
      expect(giftCardLinks[0].getAttribute('href')).toContain('utm_campaign=ext_modal');
      giftCardLinks.forEach((link: any) => {
        const href = link.getAttribute('href') || '';
        expect(href.startsWith('https://')).toBe(true);
        expect(href).toContain('amount=25');
        expect(href).not.toContain('autogifter-20');
      });

      // Clicking an enabled gift card link logs privacy-safe outbound click telemetry
      const clickEvt = new MockEvent('click', { bubbles: true });
      giftCardLinks[0].dispatchEvent(clickEvt);
      expect(clickEvt.propagationStopped).toBe(true);
      expect(clickEvt.defaultPrevented).toBe(false);
      expect(loggedClicks).toHaveLength(1);
      expect(loggedClicks[0]).toMatchObject({
        surface: 'ext_modal',
        occasion: 'birthday',
        slot: 'giftcard_1',
        actionType: 'giftcard',
        sku: 'giftcards_com',
      });
      expect(JSON.stringify(loggedClicks)).not.toContain('Sarah');

      const tier50 = tierPills.find((p: any) => p.textContent === '$50');
      tier50?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const updatedLinks = modal?.querySelectorAll('.autogifter-btn-giftcard') || [];
      expect(updatedLinks[0].getAttribute('href')).toContain('amount=50');

      const intlBtn = modal
        ?.querySelectorAll('.autogifter-region-pill')
        .find((b: any) => b.dataset.region === 'GLOBAL');
      intlBtn?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(modal?.querySelector('.autogifter-region-notice')).toBeNull();
      const flowersPanel = modal?.querySelector('#autogifter-panel-flowers');
      const intlBanner = flowersPanel?.querySelector('.autogifter-delivery-policy-banner');
      expect(intlBanner?.textContent).toContain('US & Canada local florist delivery only');
      const intlPartnerCards = modal?.querySelectorAll('.autogifter-partner-card') || [];
      expect(intlPartnerCards.map((c: any) => c.dataset.partnerId)).not.toContain('doordash_egift');
    } finally {
      core.resetPartnerCredentials();
      delete (global as any).AutoGifterTelemetry;
    }
  });

  it('hides under_30 and under_60 budget chips when no sub-$60 partners are active and hides budget bar in International empty state', () => {
    core.resetPartnerCredentials();
    const usModal = content.openGiftModal({
      recipientName: 'Jordan',
      celebrationType: 'birthday',
      region: 'US',
    });
    const usChips = Array.from(usModal?.querySelectorAll('.autogifter-budget-chip') || []).map(
      (b: any) => b.dataset.budget
    );
    expect(usChips).toEqual(['all', 'under_90', '90_to_110', '110_plus']);

    const intlModal = content.openGiftModal({
      recipientName: 'Jordan',
      celebrationType: 'birthday',
      region: 'GLOBAL',
    });
    const intlBudgetBar = intlModal?.querySelector('.autogifter-budget-bar') as any;
    expect(intlBudgetBar?.hidden).toBe(true);
    expect(intlModal?.querySelector('.autogifter-intl-empty-state')).not.toBeNull();
    content.closeGiftModal();
  });

  it('attaches HTTPS sub_id attribution, honors custom affiliateId, and logs PII-free click telemetry on modal links', () => {
    const loggedClicks: any[] = [];
    (global as any).AutoGifterTelemetry = {
      logOutboundClick: jest.fn((payload: any) => {
        loggedClicks.push(payload);
      }),
    };

    try {
      const modal = content.openGiftModal({
        recipientName: 'Sarah Connor',
        celebrationType: 'anniversary',
        rawTitle: "Sarah Connor's Anniversary",
        affiliateId: '777888999',
      });

      const orderLink = modal?.querySelector('.autogifter-btn-order');
      expect(orderLink).not.toBeNull();

      const firstHref = orderLink?.getAttribute('href') || '';
      expect(firstHref.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(firstHref).toContain('affiliateid=777888999');
      expect(firstHref).toContain('sub_id=ext_modal__anniversary__slot1');

      // Selecting second bouquet tile updates hero order link to slot2
      const cards = modal?.querySelectorAll('.autogifter-bouquet-card') || [];
      expect(cards.length).toBeGreaterThanOrEqual(2);
      cards[1].dispatchEvent(new MockEvent('click', { bubbles: true }));
      const secondHref = orderLink?.getAttribute('href') || '';
      expect(secondHref).toContain('sub_id=ext_modal__anniversary__slot2');

      // Select first bouquet tile again before clicking order link for slot1 telemetry check
      cards[0].dispatchEvent(new MockEvent('click', { bubbles: true }));

      const browseLink = modal?.querySelector('.autogifter-browse-all-link');
      const browseHref = browseLink?.getAttribute('href') || '';
      expect(browseHref).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=777888999&sub_id=ext_modal__anniversary__browse'
      );

      // Click order link: stops propagation, does NOT cancel navigation, logs zero-PII click
      const orderEvt = new MockEvent('click', { bubbles: true });
      orderLink?.dispatchEvent(orderEvt);
      expect(orderEvt.propagationStopped).toBe(true);
      expect(orderEvt.defaultPrevented).toBe(false);

      // Click browse link
      const browseEvt = new MockEvent('click', { bubbles: true });
      browseLink?.dispatchEvent(browseEvt);
      expect(browseEvt.propagationStopped).toBe(true);
      expect(browseEvt.defaultPrevented).toBe(false);

      expect(loggedClicks).toHaveLength(2);
      expect(loggedClicks[0]).toMatchObject({
        surface: 'ext_modal',
        occasion: 'anniversary',
        slot: 'slot1',
        actionType: 'order',
      });
      expect(loggedClicks[0].sku).toBeTruthy();
      expect(loggedClicks[1]).toEqual({
        surface: 'ext_modal',
        occasion: 'anniversary',
        slot: 'browse',
        actionType: 'browse',
        sku: null,
      });
      expect(JSON.stringify(loggedClicks)).not.toContain('Sarah');
    } finally {
      delete (global as any).AutoGifterTelemetry;
    }
  });

  it('upgrades cleartext http:// checkout and browse URLs to https:// in the gift modal', () => {
    const originalCore = (global as any).AutoGifterCore;
    (global as any).AutoGifterCore = {
      ...originalCore,
      getFloristOneCartUrl: (code: string) =>
        `http://www.floristone.com/cart.cfm?dcode=${code}&source_id=aff&affiliateid=2026097209`,
      getFloristOneBrowseUrl: () =>
        'HTTP://www.floristone.com/index.cfm?source_id=aff&affiliateid=2026097209',
    };

    try {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday",
      });

      const orderLinks = modal?.querySelectorAll('.autogifter-btn-order') || [];
      expect(orderLinks.length).toBeGreaterThanOrEqual(1);
      orderLinks.forEach((btn: any) => {
        const href = btn.getAttribute('href') || '';
        expect(href.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      });

      const browseLink = modal?.querySelector('.autogifter-browse-all-link');
      expect(browseLink?.getAttribute('href')).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=2026097209'
      );
    } finally {
      (global as any).AutoGifterCore = originalCore;
    }
  });

  it('opens #autogifter-modal as a native <dialog> with ARIA labelling and moves focus inside on native button activation', () => {
    const { birthdayChip } = createCalendarGrid();
    content.scanAndInjectBadges(env.document.body);

    const badge = getSiblingBadge(birthdayChip)!;
    expect(badge.tagName).toBe('BUTTON');
    expect(badge.getAttribute('type')).toBe('button');
    expect(badge.listeners['keydown']).toBeUndefined();
    badge.focus();
    expect(env.document.activeElement).toBe(badge);

    // Native <button type="button"> dispatches click on Enter/Space activation
    badge.click();

    const modal = getModalFromShadow();
    const shadowRoot = getModalHost()?.shadowRoot;
    expect(modal).not.toBeNull();
    expect(modal?.tagName).toBe('DIALOG');
    expect(modal?.open).toBe(true);
    expect(modal?.showModalCalled).toBe(true);
    expect(modal?.getAttribute('aria-labelledby')).toBe('autogifter-modal-title');
    expect(modal?.getAttribute('aria-describedby')).toBe('autogifter-modal-subtitle');
    expect(shadowRoot?.getElementById('autogifter-modal-title')).not.toBeNull();
    expect(shadowRoot?.getElementById('autogifter-modal-subtitle')).not.toBeNull();

    // Focus should be placed inside the modal (on close button)
    const closeBtn = modal?.querySelector('.autogifter-modal-close');
    expect(shadowRoot?.activeElement).toBe(closeBtn);
    expect(modal?.contains(shadowRoot?.activeElement || null)).toBe(true);
  });

  it('traps Tab and Shift+Tab focus inside #autogifter-modal and isolates keys from Google Calendar', () => {
    const { birthdayChip } = createCalendarGrid();
    content.scanAndInjectBadges(env.document.body);

    let calendarKeydownFired = false;
    env.document.body.addEventListener('keydown', () => {
      calendarKeydownFired = true;
    });

    const badge = getSiblingBadge(birthdayChip)!;
    badge.focus();
    badge.click();

    const modal = getModalFromShadow()!;
    const shadowRoot = getModalHost()!.shadowRoot!;
    const closeBtn = modal.querySelector('.autogifter-modal-close')!;
    const browseLink = modal.querySelector('.autogifter-browse-all-link')!;
    const regionPills = modal.querySelectorAll('.autogifter-region-pill');
    const flowersTabBtn = modal
      .querySelectorAll('.autogifter-tab-btn')
      .find((b: any) => b.dataset.tab === 'flowers')!;
    const toggles = modal.querySelectorAll('.autogifter-bouquet-toggle');

    expect(shadowRoot.activeElement).toBe(closeBtn);

    // Shift+Tab from first focusable element wraps to last focusable element (browseLink)
    const shiftTabEvt = new MockEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true });
    closeBtn.dispatchEvent(shiftTabEvt);
    expect(shiftTabEvt.defaultPrevented).toBe(true);
    expect(shiftTabEvt.propagationStopped).toBe(true);
    expect(shadowRoot.activeElement).toBe(browseLink);

    // Tab from last focusable element wraps back to first focusable element (closeBtn)
    const wrapTabEvt = new MockEvent('keydown', { key: 'Tab', bubbles: true });
    browseLink.dispatchEvent(wrapTabEvt);
    expect(wrapTabEvt.defaultPrevented).toBe(true);
    expect(wrapTabEvt.propagationStopped).toBe(true);
    expect(shadowRoot.activeElement).toBe(closeBtn);

    // Tab from closeBtn advances to the first visible control (region pill), skipping hidden panels
    const nextTabEvt = new MockEvent('keydown', { key: 'Tab', bubbles: true });
    closeBtn.dispatchEvent(nextTabEvt);
    expect(shadowRoot.activeElement).toBe(regionPills[0]);

    const controllerLib = require('../../extension/content/dialogController.js');
    const defaultFlowerFocusables = controllerLib.getFocusableElements(modal);
    // Flowers panel is visible by default so bouquet toggles are immediately focusable
    expect(defaultFlowerFocusables).toContain(toggles[0]);

    // Clicking Flowers tab keeps bouquet toggles focusable
    flowersTabBtn.click();
    const flowerFocusables = controllerLib.getFocusableElements(modal);
    expect(flowerFocusables).toContain(toggles[0]);

    expect(calendarKeydownFired).toBe(false);
  });

  it('dismisses #autogifter-modal on Escape, close button, and backdrop click while restoring focus to badge', () => {
    const { birthdayChip } = createCalendarGrid();
    content.scanAndInjectBadges(env.document.body);
    const badge = getSiblingBadge(birthdayChip)!;

    // 1. Escape dismissal
    badge.focus();
    badge.click();
    let modal = getModalFromShadow()!;
    expect(modal).not.toBeNull();

    const escEvt = new MockEvent('keydown', { key: 'Escape', bubbles: true });
    modal.dispatchEvent(escEvt);
    expect(escEvt.defaultPrevented).toBe(true);
    expect(escEvt.propagationStopped).toBe(true);
    expect(getModalFromShadow()).toBeNull();
    expect(getModalHost()).toBeNull();
    expect(env.document.activeElement).toBe(badge);

    // 2. Close button dismissal
    badge.click();
    modal = getModalFromShadow()!;
    const closeBtn = modal.querySelector('.autogifter-modal-close')!;
    closeBtn.click();
    expect(getModalFromShadow()).toBeNull();
    expect(getModalHost()).toBeNull();
    expect(env.document.activeElement).toBe(badge);

    // 3. Backdrop click dismissal (clicking dialog element directly)
    badge.click();
    modal = getModalFromShadow()!;
    modal.click();
    expect(getModalFromShadow()).toBeNull();
    expect(getModalHost()).toBeNull();
    expect(env.document.activeElement).toBe(badge);
  });

  it('supports fallback focus-trap and Escape exit when HTMLDialogElement.prototype.showModal is absent', () => {
    const controllerLib = require('../../extension/content/dialogController.js');
    const trigger = env.document.createElement('button');
    env.document.body.appendChild(trigger);
    trigger.focus();

    const dialog = env.document.createElement('dialog');
    (dialog as any).showModal = undefined;
    (dialog as any).close = undefined;

    const btn1 = env.document.createElement('button');
    const btn2 = env.document.createElement('button');
    dialog.appendChild(btn1);
    dialog.appendChild(btn2);
    env.document.body.appendChild(dialog);

    let closedCallbackFired = false;
    const ctrl = controllerLib.createDialogController(dialog, {
      triggerElement: trigger,
      onClose: () => {
        closedCallbackFired = true;
      },
    });
    ctrl.open();

    expect(ctrl.isUsingFallback()).toBe(true);
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('open')).toBe('');
    expect(env.document.activeElement).toBe(btn1);

    // Tab cycles btn1 -> btn2 -> btn1
    btn1.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(env.document.activeElement).toBe(btn2);
    btn2.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(env.document.activeElement).toBe(btn1);

    // Escape exits fallback dialog without trapping the user and restores focus
    btn1.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(closedCallbackFired).toBe(true);
    expect(ctrl.isOpen()).toBe(false);
    expect(dialog.getAttribute('open')).toBeNull();
    expect(env.document.activeElement).toBe(trigger);
  });

  it('exposes semantic bouquet selector buttons with aria-pressed, Featured Hero Card sync, and no nested links', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday",
    });

    const heroCard = modal.querySelector('.autogifter-bouquet-hero');
    expect(heroCard).not.toBeNull();

    const cards = modal.querySelectorAll('.autogifter-bouquet-card');
    const toggles = modal.querySelectorAll('.autogifter-bouquet-toggle');
    expect(toggles.length).toBe(cards.length);
    expect(toggles.length).toBeGreaterThanOrEqual(2);

    // Verify semantics and non-nesting on every bouquet tile
    toggles.forEach((toggle: MockElement, idx: number) => {
      expect(toggle.tagName).toBe('BUTTON');
      expect(toggle.type).toBe('button');
      expect(toggle.getAttribute('aria-pressed')).toBe(idx === 0 ? 'true' : 'false');

      // No <a> element may be nested inside a <button>
      expect(toggle.querySelectorAll('a').length).toBe(0);
    });

    // Verify no <a> is nested inside any <button> or [role="button"] anywhere in modal
    const buttons = modal.querySelectorAll('button, [role="button"]');
    buttons.forEach((btn: MockElement) => {
      expect(btn.querySelectorAll('a').length).toBe(0);
    });

    // Clicking second toggle selects second card and updates Featured Hero Card
    toggles[1].click();
    expect(cards[0].classList.contains('active')).toBe(false);
    expect(cards[1].classList.contains('active')).toBe(true);
    expect(toggles[0].getAttribute('aria-pressed')).toBe('false');
    expect(toggles[1].getAttribute('aria-pressed')).toBe('true');
    expect(heroCard?.dataset.itemId).toBe(cards[1].dataset.itemId);

    // Clicking active second toggle deselects it
    toggles[1].click();
    expect(cards[1].classList.contains('active')).toBe(false);
    expect(toggles[1].getAttribute('aria-pressed')).toBe('false');
  });

  it('uses thumbnailImage with lazy loading, async decoding, and 96x96 dimensions in openGiftModal, with detailImage fallback', () => {
    const bestsellers = core.getBestsellers('birthday', 5);
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday",
    });

    const thumbs = modal?.querySelectorAll('.autogifter-bouquet-thumb') || [];
    expect(thumbs.length).toBe(bestsellers.length);

    thumbs.forEach((thumb: any, idx: number) => {
      expect(thumb.src).toBe(bestsellers[idx].thumbnailImage);
      expect(thumb.src).toContain('/small/');
      expect(thumb.loading).toBe('lazy');
      expect(thumb.decoding).toBe('async');
      expect(thumb.width).toBe(96);
      expect(thumb.height).toBe(96);
    });

    // Verify fallback to detailImage when thumbnailImage is absent
    const originalGetBestsellers = core.getBestsellers;
    try {
      core.getBestsellers = () => [
        {
          ...bestsellers[0],
          thumbnailImage: '',
        },
      ];
      const fallbackModal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday",
      });
      const fallbackThumb = fallbackModal?.querySelector('.autogifter-bouquet-thumb');
      expect(fallbackThumb).not.toBeNull();
      expect(fallbackThumb?.src).toBe(bestsellers[0].detailImage);
      expect(fallbackThumb?.loading).toBe('lazy');
      expect(fallbackThumb?.decoding).toBe('async');
      expect(fallbackThumb?.width).toBe(96);
      expect(fallbackThumb?.height).toBe(96);
    } finally {
      core.getBestsellers = originalGetBestsellers;
    }
  });

  it('renders greeting composer with tone chips, relationship selector, Regenerate, Copy/WhatsApp/Email share bar, and Gift Cards vs Flowers tabs', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday",
    });
    expect(modal).not.toBeNull();

    const textarea = modal?.querySelector('.autogifter-greeting-input') as any;
    const toneButtons = modal?.querySelectorAll('.autogifter-tone-pill') || [];
    const relSelect = modal?.querySelector('.autogifter-relationship-select') as any;
    const regenBtn = modal?.querySelector('.autogifter-btn-regenerate') as any;
    const copyBtn = modal?.querySelector('.autogifter-btn-copy') as any;
    const waLink = modal?.querySelector('.autogifter-btn-whatsapp') as any;
    const emailLink = modal?.querySelector('.autogifter-btn-email') as any;

    expect(textarea).not.toBeNull();
    expect(textarea.value).toContain('Sarah');
    expect(toneButtons.length).toBe(3);
    expect(relSelect).not.toBeNull();
    expect(regenBtn).not.toBeNull();
    expect(copyBtn).not.toBeNull();
    expect(waLink?.href).toContain('https://api.whatsapp.com/send?text=');
    expect(emailLink?.href).toContain('mailto:?subject=');

    // Switching tone to Formal updates textarea and share links
    const formalBtn = Array.from(toneButtons).find((b: any) => b.dataset.tone === 'formal') as any;
    expect(formalBtn).toBeDefined();
    formalBtn.click();
    expect(textarea.value).toContain('continued success');
    expect(decodeURIComponent(waLink.href)).toContain('continued success');

    // Switching relationship to Client updates greeting
    relSelect.value = 'client';
    relSelect.dispatchEvent({ type: 'change', target: relSelect, stopPropagation: () => {} });
    expect(textarea.value).toContain('Sarah');
    expect(textarea.value).toContain('prosperity');

    // Clicking Regenerate cycles tone and updates textarea
    const beforeRegen = textarea.value;
    regenBtn.click();
    expect(textarea.value).not.toBe(beforeRegen);

    // All Gifts, Gift Cards, and Flowers tabs exist and switch active panel
    const giftTabs = modal?.querySelectorAll('.autogifter-tab-btn') || [];
    expect(giftTabs.length).toBe(3);
    const giftCardsTab = Array.from(giftTabs).find(
      (t: any) => t.dataset.tab === 'giftcards'
    ) as any;
    const flowersTab = Array.from(giftTabs).find((t: any) => t.dataset.tab === 'flowers') as any;
    expect(giftCardsTab).toBeDefined();
    expect(flowersTab).toBeDefined();

    // Verify $15, $25, $50, $100 tier pills are present
    const tierPills = modal?.querySelectorAll('.autogifter-tier-pill') || [];
    const tierTexts = Array.from(tierPills).map((p: any) => p.textContent);
    expect(tierTexts).toEqual(expect.arrayContaining(['$15', '$25', '$50', '$100']));

    // Selecting a gift card partner card pairs its checkout URL into the share links when enabled
    core.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    try {
      const enabledModal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
      });
      const enabledWaLink = enabledModal?.querySelector('.autogifter-btn-whatsapp') as any;
      const enabledEmailLink = enabledModal?.querySelector('.autogifter-btn-email') as any;
      const enabledTabs = enabledModal?.querySelectorAll('.autogifter-tab-btn') || [];
      const enabledGcTab = enabledTabs.find((t: any) => t.dataset.tab === 'giftcards') as any;
      const enabledFlowersTab = enabledTabs.find((t: any) => t.dataset.tab === 'flowers') as any;
      enabledGcTab.click();

      const partnerCard = enabledModal?.querySelector('.autogifter-partner-card') as any;
      expect(partnerCard).not.toBeNull();
      partnerCard.click();
      expect(decodeURIComponent(enabledWaLink.href)).toContain('utm_campaign=ext_modal');
      expect(decodeURIComponent(enabledEmailLink.href)).toContain('utm_campaign=ext_modal');

      // Switching to Flowers tab activates flowers panel
      enabledFlowersTab.click();
      expect(enabledFlowersTab.getAttribute('aria-selected')).toBe('true');
      expect(enabledGcTab.getAttribute('aria-selected')).toBe('false');
    } finally {
      core.resetPartnerCredentials();
    }
  });

  it('sets unique accessible aria-label values starting with "Order on FloristOne" on hero order link as each bouquet is selected', () => {
    const bestsellers = core.getBestsellers('birthday', 5);
    expect(bestsellers.length).toBe(5);

    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday",
    });

    const cards = modal?.querySelectorAll('.autogifter-bouquet-card') || [];
    expect(cards.length).toBe(5);
    const orderLink = modal?.querySelector('.autogifter-btn-order');
    expect(orderLink).not.toBeNull();

    const ariaLabels: string[] = [];
    cards.forEach((card: MockElement, idx: number) => {
      if (idx > 0) {
        card.dispatchEvent(new MockEvent('click', { bubbles: true }));
      }
      const item = bestsellers[idx];
      const ariaLabel = orderLink?.getAttribute('aria-label') || '';
      ariaLabels.push(ariaLabel);
      expect(orderLink?.textContent).toBe('🛒 Order on FloristOne');
      expect(ariaLabel.startsWith('Order on FloristOne')).toBe(true);
      expect(ariaLabel).toContain(item.name);
      expect(ariaLabel).toContain(`$${item.price.toFixed(2)}`);
      expect(ariaLabel).toBe(core.formatFloristOneOrderLabel(item));
    });

    expect(new Set(ariaLabels).size).toBe(5);
  });

  it('falls back safely for order link aria-label when core.formatFloristOneOrderLabel or item fields are missing', () => {
    const originalCore = (global as any).AutoGifterCore;
    const baseItem = core.getBestsellers('birthday', 1)[0];
    (global as any).AutoGifterCore = {
      ...originalCore,
      formatFloristOneOrderLabel: undefined,
      getBestsellers: () => [
        { ...baseItem, name: 'Pink Posh Bouquet', price: 89.95 },
        { ...baseItem, id: 'B99', name: 'Name Only Bouquet', price: undefined },
        { ...baseItem, id: 'B98', name: '', price: 74.5 },
        { ...baseItem, id: 'B97', name: '', price: undefined },
      ],
    };

    try {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday",
      });

      const cards = modal?.querySelectorAll('.autogifter-bouquet-card') || [];
      const orderLink = modal?.querySelector('.autogifter-btn-order');
      expect(cards).toHaveLength(4);
      expect(orderLink?.getAttribute('aria-label')).toBe(
        'Order on FloristOne: Pink Posh Bouquet ($89.95)'
      );
      cards[1].dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(orderLink?.getAttribute('aria-label')).toBe('Order on FloristOne: Name Only Bouquet');
      cards[2].dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(orderLink?.getAttribute('aria-label')).toBe('Order on FloristOne ($74.50)');
      cards[3].dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(orderLink?.getAttribute('aria-label')).toBe('Order on FloristOne');
    } finally {
      (global as any).AutoGifterCore = originalCore;
    }
  });

  it('extracts real dates from chip aria-label and ancestor data-date / data-datekey attributes', () => {
    const enChip = env.document.createElement('div');
    enChip.setAttribute('aria-label', "Mom's Birthday, December 14, 2026");
    expect(content.extractDateFromChip(enChip)).toMatchObject({
      date: '2026-12-14',
      dateSource: 'dom_parsed',
    });

    const esChip = env.document.createElement('div');
    esChip.setAttribute('aria-label', 'Cumpleaños de Ana, 5 de octubre de 2026');
    expect(content.extractDateFromChip(esChip)).toMatchObject({
      date: '2026-10-05',
      dateSource: 'dom_parsed',
    });

    const frChip = env.document.createElement('div');
    frChip.setAttribute('aria-label', 'Anniversaire de Luc, 19 mars 2026');
    expect(content.extractDateFromChip(frChip)).toMatchObject({
      date: '2026-03-19',
      dateSource: 'dom_parsed',
    });

    const cell = env.document.createElement('div');
    cell.setAttribute('data-date', '20261225');
    const nestedChip = env.document.createElement('div');
    nestedChip.textContent = "Alex's Birthday";
    cell.appendChild(nestedChip);
    expect(content.extractDateFromChip(nestedChip)).toMatchObject({
      date: '2026-12-25',
      dateSource: 'dom_parsed',
    });

    // Google Calendar packed datekey: ((year - 1970) << 9) | (month << 5) | day
    const packedDateKey = ((2026 - 1970) << 9) | (11 << 5) | 18;
    const keyCell = env.document.createElement('div');
    keyCell.setAttribute('data-datekey', String(packedDateKey));
    const keyChip = env.document.createElement('div');
    keyChip.textContent = "Sam's Anniversary";
    keyCell.appendChild(keyChip);
    expect(content.extractDateFromChip(keyChip)).toMatchObject({
      date: '2026-11-18',
      dateSource: 'dom_parsed',
    });
  });

  it('stores date: null and dateSource: dom_unknown when no date is present and never overwrites valid dated OAuth cache', async () => {
    const existingOAuthEvents = [
      {
        id: 'oauth-bday-1',
        recipientName: 'Elena',
        celebrationType: 'birthday',
        date: '2026-12-30',
        daysUntil: 1,
        calendarId: 'primary',
      },
    ];
    await new Promise<void>((resolve) =>
      env.chrome.storage.local.set({ autogifter_cached_celebrations: existingOAuthEvents }, () =>
        resolve()
      )
    );

    const grid = env.document.createElement('div');
    grid.setAttribute('role', 'main');
    const undatedChip = env.document.createElement('div');
    undatedChip.setAttribute('data-eventchip', 'true');
    undatedChip.setAttribute('data-eventid', 'evt-noah-undated');
    undatedChip.setAttribute('role', 'button');
    const span = env.document.createElement('span');
    span.textContent = "Noah's Birthday";
    undatedChip.appendChild(span);
    grid.appendChild(undatedChip);
    env.document.body.appendChild(grid);

    const scanned = content.scanCelebrationEvents(env.document.body);
    expect(scanned).toHaveLength(1);
    expect(scanned[0]).toMatchObject({
      recipientName: 'Noah',
      date: null,
      daysUntil: null,
      dateSource: 'dom_unknown',
    });

    // Valid dated OAuth entry must be preserved intact while newly discovered DOM chip is merged alongside it
    const stored: any = await new Promise((resolve) =>
      env.chrome.storage.local.get(['autogifter_cached_celebrations'], resolve)
    );
    expect(stored.autogifter_cached_celebrations).toHaveLength(2);
    expect(stored.autogifter_cached_celebrations[0]).toEqual(existingOAuthEvents[0]);
    expect(stored.autogifter_cached_celebrations[1]).toMatchObject({
      id: 'evt-noah-undated',
      recipientName: 'Noah',
      date: null,
      daysUntil: null,
      dateSource: 'dom_unknown',
    });
  });

  it('preserves valid OAuth date metadata when a matching DOM chip is undated (dom_unknown) while appending new chips', async () => {
    const existingOAuthEvents = [
      {
        id: 'evt-sarah-oauth',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        date: '2026-12-30',
        daysUntil: 1,
        source: 'oauth',
        calendarId: 'primary',
      },
    ];
    await new Promise<void>((resolve) =>
      env.chrome.storage.local.set({ autogifter_cached_celebrations: existingOAuthEvents }, () =>
        resolve()
      )
    );
    content.resetOAuthCacheStateForTest('unknown');
    content.loadCachedCelebrationsCacheForTest();

    const grid = env.document.createElement('div');
    grid.setAttribute('role', 'main');

    const matchingUndatedChip = env.document.createElement('div');
    matchingUndatedChip.setAttribute('data-eventchip', 'true');
    matchingUndatedChip.setAttribute('data-eventid', 'evt-sarah-oauth');
    matchingUndatedChip.setAttribute('role', 'button');
    const sarahSpan = env.document.createElement('span');
    sarahSpan.textContent = "Sarah's Birthday 🎂";
    matchingUndatedChip.appendChild(sarahSpan);
    grid.appendChild(matchingUndatedChip);

    const newChip = env.document.createElement('div');
    newChip.setAttribute('data-eventchip', 'true');
    newChip.setAttribute('data-eventid', 'evt-maya-new');
    newChip.setAttribute('role', 'button');
    newChip.setAttribute('aria-label', "Maya's Birthday 🎂, All day, December 20, 2026");
    const mayaSpan = env.document.createElement('span');
    mayaSpan.textContent = "Maya's Birthday 🎂";
    newChip.appendChild(mayaSpan);
    grid.appendChild(newChip);

    env.document.body.appendChild(grid);

    const sendResponse = jest.fn();
    content.handleRuntimeMessage({ action: 'scan_calendar' }, {}, sendResponse);
    expect(sendResponse).toHaveBeenCalledWith(expect.objectContaining({ ok: true, count: 2 }));

    const stored: any = await new Promise((resolve) =>
      env.chrome.storage.local.get(['autogifter_cached_celebrations'], resolve)
    );
    expect(stored.autogifter_cached_celebrations).toHaveLength(2);
    const sarah = stored.autogifter_cached_celebrations.find(
      (e: any) => e.id === 'evt-sarah-oauth'
    );
    const maya = stored.autogifter_cached_celebrations.find((e: any) => e.id === 'evt-maya-new');
    expect(sarah).toMatchObject({
      id: 'evt-sarah-oauth',
      date: '2026-12-30',
      daysUntil: 1,
      source: 'oauth',
    });
    expect(sarah.dateSource).not.toBe('dom_unknown');
    expect(maya).toMatchObject({
      id: 'evt-maya-new',
      recipientName: 'Maya',
      date: '2026-12-20',
      source: 'dom',
    });
  });

  describe('Delivery Policy Banner & Event Date Extraction', () => {
    it('extracts scheduled dates from aria-label, data-date, data-datekey, and ancestor elements', () => {
      const refDate = new Date(2026, 9, 1, 10, 0, 0); // Oct 1, 2026

      // 1. English aria-label
      const enChip = env.document.createElement('div');
      enChip.setAttribute(
        'aria-label',
        "Maya's Birthday 🎂, All day, Friday, October 16, 2026, Calendar: Personal"
      );
      expect(content.extractEventDateFromChip(enChip, refDate)).toEqual({
        date: '2026-10-16',
        daysUntil: 15,
        extracted: true,
      });

      // 2. Direct data-date attribute
      const attrChip = env.document.createElement('div');
      attrChip.setAttribute('data-date', '2026-10-05');
      expect(content.extractEventDateFromChip(attrChip, refDate)).toEqual({
        date: '2026-10-05',
        daysUntil: 4,
        extracted: true,
      });

      // 3. Google Calendar packed data-datekey on ancestor cell (2026-12-12)
      const dayCell = env.document.createElement('div');
      const packedKey = ((2026 - 1970) << 9) | (12 << 5) | 12;
      dayCell.setAttribute('data-datekey', String(packedKey));
      const childChip = env.document.createElement('div');
      dayCell.appendChild(childChip);
      expect(content.extractEventDateFromChip(childChip, new Date(2026, 11, 10, 9, 0, 0))).toEqual({
        date: '2026-12-12',
        daysUntil: 2,
        extracted: true,
      });

      // 4. Spanish aria-label
      const esChip = env.document.createElement('div');
      esChip.setAttribute('aria-label', 'Cumpleaños de Valentina, 14 de octubre de 2026');
      expect(content.extractEventDateFromChip(esChip, refDate)).toEqual({
        date: '2026-10-14',
        daysUntil: 13,
        extracted: true,
      });

      // 5. Safe fallback when chip has no date metadata
      const bareChip = env.document.createElement('div');
      bareChip.textContent = "Alex's Birthday";
      expect(content.extractEventDateFromChip(bareChip, refDate)).toEqual({
        date: '2026-10-01',
        daysUntil: 0,
        extracted: false,
      });
    });

    it('resolves real future dates and daysUntil in scanCelebrationEvents instead of hardcoding daysUntil: 0', () => {
      createCalendarGrid();
      const refDate = new Date(2026, 8, 25, 10, 0, 0); // Sep 25, 2026
      const events = content.scanCelebrationEvents(env.document.body, refDate);

      expect(events.length).toBe(2);
      const sarah = events.find((e: any) => e.recipientName === 'Sarah');
      expect(sarah).toBeDefined();
      expect(sarah.date).toBe('2026-10-02');
      expect(sarah.daysUntil).toBe(7);

      const anniv = events.find((e: any) => e.celebrationType === 'anniversary');
      expect(anniv).toBeDefined();
      expect(anniv.date).toBe('2026-10-04');
      expect(anniv.daysUntil).toBe(9);
    });

    it('scopes consolidated delivery policy banner and in-UI digital fallback button to Flowers panel', () => {
      core.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
        AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
      });
      try {
        // Saturday, Dec 12, 2026 at 11:00 AM local time
        const modal = content.openGiftModal({
          recipientName: 'Maya',
          celebrationType: 'birthday',
          rawTitle: "Maya's Birthday",
          eventDate: '2026-12-12',
          region: 'US',
          now: new Date(2026, 11, 12, 11, 0, 0),
        });

        const flowersPanel = modal?.querySelector('#autogifter-panel-flowers');
        const giftCardsPanel = modal?.querySelector('#autogifter-panel-giftcards');
        const giftCardsTab = modal?.querySelector('#autogifter-tab-giftcards') as any;
        const flowersTab = modal?.querySelector('#autogifter-tab-flowers') as any;
        const footer = modal?.querySelector('.autogifter-modal-footer');

        // Exactly one delivery policy banner inside #autogifter-panel-flowers and zero duplicate region notices
        expect(modal?.querySelectorAll('.autogifter-delivery-policy-banner')).toHaveLength(1);
        expect(modal?.querySelectorAll('.autogifter-region-notice')).toHaveLength(0);
        const banner = flowersPanel?.querySelector('.autogifter-delivery-policy-banner');
        expect(banner).not.toBeNull();
        expect(banner?.textContent).toContain('US & Canada local florist delivery');
        expect(banner?.textContent).toContain('Service fee applies at checkout');
        expect(banner?.textContent).toContain('Sat, Dec 12');
        expect(banner?.textContent).toContain('2:00 PM');
        expect(banner?.dataset.cutoffStatus).toBe('same_day_open');

        const firstOrderLink = modal?.querySelector('.autogifter-btn-order');
        expect(firstOrderLink?.getAttribute('href')).toContain('delivery_date=2026-12-12');

        // Fallback control is a semantic <button type="button"> inside #autogifter-panel-flowers, not in footer
        expect(footer?.querySelector('.autogifter-digital-fallback-link')).toBeNull();
        const fallbackBtn = flowersPanel?.querySelector('.autogifter-digital-fallback-link') as any;
        expect(fallbackBtn).not.toBeNull();
        expect(fallbackBtn?.tagName).toBe('BUTTON');
        expect(fallbackBtn?.type).toBe('button');
        expect(fallbackBtn?.getAttribute('href')).toBeNull();
        expect(fallbackBtn?.textContent).toContain('Switch to digital gift cards');

        // Clicking fallback button activates Digital Gift Cards tab in place, updates aria-selected, and transfers focus
        const focusSpy = jest.fn();
        giftCardsTab.focus = focusSpy;
        fallbackBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
        expect(giftCardsTab.getAttribute('aria-selected')).toBe('true');
        expect(flowersTab.getAttribute('aria-selected')).toBe('false');
        expect(giftCardsPanel?.classList.contains('autogifter-panel-hidden')).toBe(false);
        expect(flowersPanel?.classList.contains('autogifter-panel-hidden')).toBe(true);
        expect(focusSpy).toHaveBeenCalledTimes(1);

        // Toggling to International updates banner to warning & digital gift card emphasis
        const regionPills = modal?.querySelectorAll('.autogifter-region-pill') || [];
        const intlBtn = regionPills.find((el: MockElement) => el.dataset.region === 'GLOBAL');
        expect(intlBtn).toBeDefined();
        intlBtn?.dispatchEvent(new MockEvent('click', { bubbles: true }));
        expect(banner?.classList.contains('warning')).toBe(true);
        expect(banner?.textContent).toContain('US & Canada local florist delivery only');
      } finally {
        core.resetPartnerCredentials();
      }
    });

    it('updates Calendar modal policy banner and FloristOne URLs via inline date picker and shift chips without closing modal, and cleans up countdown timer on close', () => {
      jest.useFakeTimers();
      try {
        // Future Sunday birthday (Sun, May 17, 2026; now = Thu, May 14, 2026 10:00 AM)
        const modal = content.openGiftModal({
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          rawTitle: "Sarah's Birthday",
          eventDate: '2026-05-17',
          region: 'US',
          now: new Date(2026, 4, 14, 10, 0, 0),
        });
        expect(modal).not.toBeNull();

        const dateInput = modal?.querySelector('.autogifter-delivery-date-input') as any;
        const shiftChips = modal?.querySelectorAll('.autogifter-delivery-shift-chip') || [];
        expect(dateInput).not.toBeNull();
        expect(dateInput.getAttribute('aria-label')).toBe('Delivery date');
        expect(dateInput.value).toBe('2026-05-16');
        expect(shiftChips.length).toBe(2);

        const initialOrderLink = modal?.querySelector('.autogifter-btn-order');
        expect(initialOrderLink?.getAttribute('href')).toContain('delivery_date=2026-05-16');

        // Click Monday shift chip -> updates FloristOne cart URLs without closing modal
        shiftChips[1].dispatchEvent(new MockEvent('click', { bubbles: true }));
        expect(modal?.parentNode).not.toBeNull();
        expect(dateInput.value).toBe('2026-05-18');
        expect(modal?.querySelector('.autogifter-btn-order')?.getAttribute('href')).toContain(
          'delivery_date=2026-05-18'
        );

        // Pick a custom open date via inline date input -> updates URLs without closing modal
        dateInput.value = '2026-05-19';
        dateInput.dispatchEvent(new MockEvent('change', { bubbles: true }));
        expect(modal?.parentNode).not.toBeNull();
        expect(modal?.querySelector('.autogifter-btn-order')?.getAttribute('href')).toContain(
          'delivery_date=2026-05-19'
        );

        // Same-day open modal starts 60s countdown timer and clears it on close
        const sameDayModal = content.openGiftModal({
          recipientName: 'Nina',
          celebrationType: 'birthday',
          rawTitle: "Nina's Birthday",
          eventDate: '2026-05-14',
          region: 'US',
          now: new Date(2026, 4, 14, 12, 46, 0),
        });
        const countdownEl = sameDayModal?.querySelector('.autogifter-policy-countdown');
        expect(countdownEl?.textContent).toBe('Order within 2h 14m for same-day delivery');
        expect(jest.getTimerCount()).toBeGreaterThan(0);

        sameDayModal?.dispatchEvent(new MockEvent('close'));
        expect(jest.getTimerCount()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    it('includes dark-mode WCAG AA contrast tokens and rules in Shadow DOM modal styles for banner, fallback button, and greeting divider', () => {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday",
      });
      const rootNode = typeof modal.getRootNode === 'function' ? modal.getRootNode() : null;
      const styleEl = rootNode?.querySelector?.('style');
      const css = styleEl?.textContent || '';
      expect(css).toContain('@media (prefers-color-scheme: dark)');
      expect(css).toContain(':host([data-theme="dark"])');
      expect(css).toContain('.autogifter-delivery-policy-banner');
      expect(css).toContain('.autogifter-delivery-policy-banner.warning');
      expect(css).toContain('.autogifter-digital-fallback-link');
      expect(css).toContain('background: transparent');
      expect(css).toContain('.autogifter-greeting-section');
    });
  });
  it('wraps gift panels, greeting section, and footer inside .autogifter-modal-body with header, region bar, and tabs pinned above', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday",
    });

    const card = modal.querySelector('.autogifter-modal-card')!;
    const closeBtn = modal.querySelector('.autogifter-modal-close')!;
    const header = modal.querySelector('.autogifter-modal-header')!;
    const regionBar = modal.querySelector('.autogifter-region-bar')!;
    const tabsRow = modal.querySelector('.autogifter-tabs-row')!;
    const modalBody = modal.querySelector('.autogifter-modal-body')!;
    const giftCardsPanel = modal.querySelector('.autogifter-giftcards-panel')!;
    const flowersPanel = modal.querySelector('.autogifter-flowers-panel')!;
    const greetingSection = modal.querySelector('.autogifter-greeting-section')!;
    const footer = modal.querySelector('.autogifter-modal-footer')!;

    expect(modalBody).not.toBeNull();
    // Pinned chrome elements are direct children of card and NOT inside modalBody
    expect(closeBtn.parentNode).toBe(card);
    expect(header.parentNode).toBe(card);
    expect(regionBar.parentNode).toBe(card);
    expect(tabsRow.parentNode).toBe(card);
    expect(modalBody.parentNode).toBe(card);
    expect(modalBody.contains(header)).toBe(false);
    expect(modalBody.contains(regionBar)).toBe(false);
    expect(modalBody.contains(tabsRow)).toBe(false);

    // Variable content sections live inside modalBody
    expect(modalBody.contains(giftCardsPanel)).toBe(true);
    expect(modalBody.contains(flowersPanel)).toBe(true);
    expect(modalBody.contains(greetingSection)).toBe(true);
    expect(modalBody.contains(footer)).toBe(true);
  });

  it('exposes WAI-ARIA tablist/tab/tabpanel semantics with roving tabindex and Arrow/Home/End keyboard navigation', () => {
    core.configurePartnerCredentials({
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    const partnersSpy = jest.spyOn(core, 'getPartnersForSurface').mockReturnValue({
      region: 'US',
      isNorthAmerica: true,
      prioritizeDigitalGiftCards: false,
      digitalGiftCards: [
        {
          id: 'amazon',
          name: 'Amazon eGift Card',
          tagline: 'Instant email delivery',
          logoEmoji: '🎁',
          isGlobal: false,
          regionLabel: 'US',
        },
      ],
      floralPartners: [],
      floralAvailableInRegion: true,
      floralNotice: 'Hand-delivered across the US & Canada',
    });

    try {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday",
      });

      const tabsRow = modal.querySelector('.autogifter-tabs-row')!;
      const allTab = modal.querySelector('#autogifter-tab-all')!;
      const giftCardsTab = modal.querySelector('#autogifter-tab-giftcards')!;
      const flowersTab = modal.querySelector('#autogifter-tab-flowers')!;
      const giftCardsPanel = modal.querySelector('#autogifter-panel-giftcards')!;
      const flowersPanel = modal.querySelector('#autogifter-panel-flowers')!;

      expect(tabsRow.getAttribute('role')).toBe('tablist');
      expect(tabsRow.getAttribute('aria-label')).toBe('Gift categories');

      // All Gifts is active by default
      expect(allTab.getAttribute('role')).toBe('tab');
      expect(allTab.getAttribute('aria-selected')).toBe('true');
      expect(allTab.getAttribute('aria-controls')).toBe('autogifter-panel-all');
      expect(allTab.getAttribute('tabindex')).toBe('0');

      expect(giftCardsTab.getAttribute('role')).toBe('tab');
      expect(giftCardsTab.getAttribute('aria-selected')).toBe('false');
      expect(giftCardsTab.getAttribute('aria-controls')).toBe('autogifter-panel-giftcards');
      expect(giftCardsTab.getAttribute('tabindex')).toBe('-1');

      expect(flowersTab.getAttribute('role')).toBe('tab');
      expect(flowersTab.getAttribute('aria-selected')).toBe('false');
      expect(flowersTab.getAttribute('aria-controls')).toBe('autogifter-panel-flowers');
      expect(flowersTab.getAttribute('tabindex')).toBe('-1');

      expect(giftCardsPanel.getAttribute('role')).toBe('tabpanel');
      expect(giftCardsPanel.getAttribute('aria-labelledby')).toBe('autogifter-tab-giftcards');
      expect(flowersPanel.getAttribute('role')).toBe('tabpanel');
      expect(flowersPanel.getAttribute('aria-labelledby')).toBe('autogifter-tab-flowers');

      // ArrowRight moves from All Gifts to Gift Cards tab when a verified gift card partner is active
      expect(giftCardsTab.disabled).toBe(false);
      allTab.focus();
      const rightEvt = new MockEvent('keydown', { key: 'ArrowRight', bubbles: true });
      allTab.dispatchEvent(rightEvt);
      expect(rightEvt.defaultPrevented).toBe(true);
      expect(giftCardsTab.getAttribute('aria-selected')).toBe('true');
      expect(giftCardsTab.getAttribute('tabindex')).toBe('0');
      expect(allTab.getAttribute('aria-selected')).toBe('false');
      expect(allTab.getAttribute('tabindex')).toBe('-1');
      expect(giftCardsPanel.classList.contains('autogifter-panel-hidden')).toBe(false);
      expect(flowersPanel.classList.contains('autogifter-panel-hidden')).toBe(true);
      expect(env.document.activeElement).toBe(giftCardsTab);

      // ArrowRight again moves to Flowers tab
      const rightEvt2 = new MockEvent('keydown', { key: 'ArrowRight', bubbles: true });
      giftCardsTab.dispatchEvent(rightEvt2);
      expect(flowersTab.getAttribute('aria-selected')).toBe('true');
      expect(flowersTab.getAttribute('tabindex')).toBe('0');
      expect(giftCardsTab.getAttribute('tabindex')).toBe('-1');
      expect(env.document.activeElement).toBe(flowersTab);

      // Home jumps to first tab (All Gifts)
      const homeEvt = new MockEvent('keydown', { key: 'Home', bubbles: true });
      flowersTab.dispatchEvent(homeEvt);
      expect(allTab.getAttribute('aria-selected')).toBe('true');
      expect(env.document.activeElement).toBe(allTab);

      // End jumps to last tab (Flowers)
      const endEvt = new MockEvent('keydown', { key: 'End', bubbles: true });
      allTab.dispatchEvent(endEvt);
      expect(flowersTab.getAttribute('aria-selected')).toBe('true');
      expect(env.document.activeElement).toBe(flowersTab);

      // #autogifter-panel-all, #autogifter-panel-giftcards, and #autogifter-panel-flowers are flat sibling tabpanels
      const panelAll = modal.querySelector('#autogifter-panel-all')!;
      expect(panelAll.getAttribute('role')).toBe('tabpanel');
      expect(panelAll.getAttribute('aria-labelledby')).toBe('autogifter-tab-all');
      expect(panelAll.querySelector('#autogifter-panel-flowers')).toBeNull();
      expect(panelAll.querySelector('#autogifter-panel-giftcards')).toBeNull();
      expect(giftCardsPanel.getAttribute('role')).toBe('tabpanel');
      expect(flowersPanel.getAttribute('role')).toBe('tabpanel');

      // Sending to ZIP label is programmatically linked to #autogifter-zip-input
      const zipLabel = modal.querySelector('.autogifter-zip-label') as any;
      expect(zipLabel).toBeTruthy();
      expect(zipLabel.tagName).toBe('LABEL');
      expect(zipLabel.getAttribute('for')).toBe('autogifter-zip-input');
      expect(modal.querySelector('#autogifter-zip-input')).toBeTruthy();
    } finally {
      core.resetPartnerCredentials();
      partnersSpy.mockRestore();
    }
  });

  it('skips disabled Gift Cards tab during keyboard navigation when unified catalog returns zero gift cards', () => {
    const querySpy = jest.spyOn(core, 'queryUnifiedCatalog').mockImplementation((opts: any) => {
      if (opts && opts.category === 'gift_card') return [];
      return core.getBestsellers(opts?.occasion || 'birthday', 5);
    });
    try {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday",
      });

      const allTab = modal.querySelector('#autogifter-tab-all')!;
      const giftCardsTab = modal.querySelector('#autogifter-tab-giftcards') as any;
      const flowersTab = modal.querySelector('#autogifter-tab-flowers')!;

      expect(giftCardsTab.disabled).toBe(true);
      expect(allTab.getAttribute('aria-selected')).toBe('true');

      allTab.focus();
      const rightEvt = new MockEvent('keydown', { key: 'ArrowRight', bubbles: true });
      allTab.dispatchEvent(rightEvt);
      expect(rightEvt.defaultPrevented).toBe(true);
      expect(flowersTab.getAttribute('aria-selected')).toBe('true');
      expect(giftCardsTab.getAttribute('aria-selected')).toBe('false');
      expect(env.document.activeElement).toBe(flowersTab);
    } finally {
      querySpy.mockRestore();
    }
  });

  it('sets role="group", aria-label, and dynamic aria-pressed on modal region and budget tier pills', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday",
      region: 'US',
    });

    const regionGroup = modal.querySelector('.autogifter-region-pills')!;
    expect(regionGroup.getAttribute('role')).toBe('group');
    expect(regionGroup.getAttribute('aria-label')).toBe('Recipient region');

    const regionPills = modal.querySelectorAll('.autogifter-region-pill');
    const usPill = regionPills.find((p: any) => p.dataset.region === 'US')!;
    const intlPill = regionPills.find((p: any) => p.dataset.region === 'GLOBAL')!;
    expect(usPill.getAttribute('aria-pressed')).toBe('true');
    expect(intlPill.getAttribute('aria-pressed')).toBe('false');

    intlPill.click();
    expect(usPill.getAttribute('aria-pressed')).toBe('false');
    expect(intlPill.getAttribute('aria-pressed')).toBe('true');

    const tierGroup = modal.querySelector('.autogifter-tier-pills')!;
    expect(tierGroup.getAttribute('role')).toBe('group');
    expect(tierGroup.getAttribute('aria-label')).toBe('Gift card budget');

    const tierPills = modal.querySelectorAll('.autogifter-tier-pill');
    const tier25 = tierPills.find((p: any) => p.dataset.amount === '25')!;
    const tier50 = tierPills.find((p: any) => p.dataset.amount === '50')!;
    expect(tier25.getAttribute('aria-pressed')).toBe('true');
    expect(tier50.getAttribute('aria-pressed')).toBe('false');

    tier50.click();
    expect(tier25.getAttribute('aria-pressed')).toBe('false');
    expect(tier50.getAttribute('aria-pressed')).toBe('true');
  });

  it('never leaks FloristOne cart URLs into WhatsApp or Email share URLs when selecting or deselecting bouquets', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday",
    });

    const bouquetCards = modal?.querySelectorAll('.autogifter-bouquet-card') || [];
    const waLink = modal?.querySelector('.autogifter-btn-whatsapp') as any;
    const emailLink = modal?.querySelector('.autogifter-btn-email') as any;
    const textarea = modal?.querySelector('.autogifter-greeting-input') as any;

    expect(bouquetCards.length).toBeGreaterThanOrEqual(2);
    // Greeting-only by default — raw FloristOne cart URLs are never attached to recipient share messages
    expect(decodeURIComponent(waLink.href)).toContain(textarea.value);
    expect(decodeURIComponent(waLink.href)).not.toContain('floristone.com');
    expect(decodeURIComponent(emailLink.href)).not.toContain('floristone.com');

    // Clicking the active first bouquet or second bouquet keeps recipient share URLs free of cart.cfm
    bouquetCards[0].click();
    expect(decodeURIComponent(waLink.href)).not.toContain('floristone.com');
    expect(decodeURIComponent(emailLink.href)).not.toContain('floristone.com');

    bouquetCards[1].click();
    expect(decodeURIComponent(waLink.href)).not.toContain('floristone.com');
    expect(decodeURIComponent(emailLink.href)).not.toContain('floristone.com');
  });

  it('runs a single DOM query and single classifyEvent pass per chip in initCalendarObserver and scan_calendar', () => {
    const { birthdayChip, anniversaryChip } = createCalendarGrid();
    const qsaSpy = jest.spyOn(env.document.body, 'querySelectorAll');
    const classifySpy = jest.spyOn(core, 'classifyEvent');

    const observer = content.initCalendarObserver(env.document.body);
    expect(observer).not.toBeNull();
    expect(qsaSpy).toHaveBeenCalledTimes(1);
    expect(classifySpy).toHaveBeenCalledTimes(4);
    expect(getSiblingBadges(birthdayChip).length).toBe(1);
    expect(getSiblingBadges(anniversaryChip).length).toBe(1);

    qsaSpy.mockClear();
    classifySpy.mockClear();

    let responseData: any = null;
    content.handleRuntimeMessage({ action: 'scan_calendar' }, {}, (res: any) => {
      responseData = res;
    });

    expect(qsaSpy).toHaveBeenCalledTimes(1);
    expect(classifySpy).toHaveBeenCalledTimes(0);
    expect(responseData).not.toBeNull();
    expect(responseData.ok).toBe(true);
    expect(responseData.count).toBe(2);
    expect(getSiblingBadges(birthdayChip).length).toBe(1);
    expect(getSiblingBadges(anniversaryChip).length).toBe(1);

    qsaSpy.mockRestore();
    classifySpy.mockRestore();
  });

  it('replaces broken bouquet thumbnail URLs with an inline floral SVG placeholder via onerror', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday",
    });

    const thumbs = modal?.querySelectorAll('.autogifter-bouquet-thumb') || [];
    expect(thumbs.length).toBeGreaterThanOrEqual(1);

    thumbs.forEach((thumb: any) => {
      expect(typeof thumb.onerror).toBe('function');
      thumb.onerror();
      expect(thumb.src.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
      expect(thumb.getAttribute('src')?.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
      expect(thumb.onerror).toBeNull();
    });
  });

  it('caches chip classifications in WeakMap across 10 rescans of a 100-chip fixture (100 calls instead of 1,000)', () => {
    const grid = env.document.createElement('div');
    grid.setAttribute('role', 'main');

    for (let i = 0; i < 100; i++) {
      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventchip', 'true');
      chip.setAttribute('data-eventid', `evt-bench-${i}`);
      chip.setAttribute('role', 'button');
      const isCeleb = i % 10 === 0;
      const title = isCeleb ? `Person${i}'s Birthday 🎂` : `Team Standup ${i}`;
      chip.setAttribute('aria-label', `${title}, 10:00am, Monday, October 5, 2026`);
      const span = env.document.createElement('span');
      span.textContent = title;
      chip.appendChild(span);
      grid.appendChild(chip);
    }
    env.document.body.appendChild(grid);

    const classifySpy = jest.spyOn(core, 'classifyEvent');
    try {
      const firstInjected = content.scanAndInjectBadges(env.document.body);
      expect(firstInjected).toBe(10);

      for (let scan = 1; scan < 10; scan++) {
        expect(content.scanAndInjectBadges(env.document.body)).toBe(0);
      }

      expect(classifySpy).toHaveBeenCalledTimes(100);

      // Reusing the same cache in scanCelebrationEvents should also avoid reclassifying unchanged chips
      const celebrations = content.scanCelebrationEvents(env.document.body);
      expect(celebrations.length).toBe(10);
      expect(classifySpy).toHaveBeenCalledTimes(100);
    } finally {
      classifySpy.mockRestore();
    }
  });

  it('invalidates WeakMap cache on in-place chip edits to inject new badges and remove stale badges', () => {
    const { birthdayChip, standupChip } = createCalendarGrid();

    expect(content.scanAndInjectBadges(env.document.body)).toBe(2);
    expect(getSiblingBadge(standupChip)).toBeNull();
    expect(getSiblingBadge(birthdayChip)).not.toBeNull();

    // Edit non-celebration chip in place into a celebration
    standupChip.setAttribute('aria-label', "Alex's Birthday 🎂, All day, Monday, October 5, 2026");
    standupChip.querySelector('span')!.textContent = "Alex's Birthday 🎂";

    // Edit badged celebration chip in place into a non-celebration
    birthdayChip.setAttribute(
      'aria-label',
      'Weekly Planning Sync, 11:00am, Friday, October 2, 2026'
    );
    const birthdayTextSpan = birthdayChip
      .querySelectorAll('span')
      .find((s: MockElement) => !s.classList.contains('autogifter-badge'));
    expect(birthdayTextSpan).toBeDefined();
    birthdayTextSpan!.textContent = 'Weekly Planning Sync';

    const classifySpy = jest.spyOn(core, 'classifyEvent');
    try {
      const injected = content.scanAndInjectBadges(env.document.body);
      expect(injected).toBe(1);
      // Only the 2 edited chips should be reclassified; unchanged chips stay cached
      expect(classifySpy).toHaveBeenCalledTimes(2);

      // Newly edited celebration chip gets a badge
      expect(getSiblingBadges(standupChip).length).toBe(1);
      expect(standupChip.getAttribute('data-autogifter-injected')).toBe('true');

      // Reused chip edited to non-celebration has stale badge & attributes removed
      expect(getSiblingBadge(birthdayChip)).toBeNull();
      expect(birthdayChip.getAttribute('data-autogifter-injected')).toBeNull();
      expect(birthdayChip.getAttribute('data-yearly-badge')).toBeNull();

      // Subsequent scan hits cache with 0 classifications
      classifySpy.mockClear();
      expect(content.scanAndInjectBadges(env.document.body)).toBe(0);
      expect(classifySpy).toHaveBeenCalledTimes(0);
    } finally {
      classifySpy.mockRestore();
    }
  });

  it('runs initial startup scan before observing and ignores .autogifter-badge and #autogifter-modal mutations', () => {
    jest.useFakeTimers();
    const { birthdayChip } = createCalendarGrid();

    const events: string[] = [];
    const origClassify = core.classifyEvent;
    const classifySpy = jest.spyOn(core, 'classifyEvent').mockImplementation((...args: any[]) => {
      events.push('classify');
      return origClassify.apply(core, args);
    });

    const OrigMutationObserver = (global as any).MutationObserver;
    const observeSpy = jest.fn((_target: any, options: any) => {
      if (options && options.childList) {
        events.push('observe');
      }
    });
    (global as any).MutationObserver = class TrackingMutationObserver extends OrigMutationObserver {
      observe(target: any, options: any) {
        observeSpy(target, options);
        super.observe(target, options);
      }
    };

    try {
      const observer = content.initCalendarObserver(env.document.body);
      expect(observer).not.toBeNull();
      const childListObserveCalls = observeSpy.mock.calls.filter(
        (call) => call[1] && call[1].childList
      );
      expect(childListObserveCalls).toHaveLength(1);
      expect(classifySpy).toHaveBeenCalledTimes(4);
      // All 4 startup classifications happen BEFORE observe() attaches
      expect(events).toEqual(['classify', 'classify', 'classify', 'classify', 'observe']);

      const qsaBodySpy = jest.spyOn(env.document.body, 'querySelectorAll');
      classifySpy.mockClear();

      // 1. Badge mutation must be ignored (no scheduled rescan)
      const badgeEl = getSiblingBadge(birthdayChip)!;
      observer.trigger([
        {
          type: 'childList',
          target: birthdayChip.parentNode,
          addedNodes: [badgeEl],
          removedNodes: [],
        },
      ]);

      // 2. Modal add/remove mutations must be ignored (no scheduled rescan)
      const modalEl = env.document.createElement('dialog');
      modalEl.id = 'autogifter-modal';
      const modalChild = env.document.createElement('div');
      modalEl.appendChild(modalChild);
      observer.trigger([
        {
          type: 'childList',
          target: env.document.body,
          addedNodes: [modalEl],
          removedNodes: [],
        },
        {
          type: 'childList',
          target: modalEl,
          addedNodes: [modalChild],
          removedNodes: [],
        },
        {
          type: 'childList',
          target: env.document.body,
          addedNodes: [],
          removedNodes: [modalEl],
        },
      ]);

      jest.advanceTimersByTime(300);
      expect(qsaBodySpy).not.toHaveBeenCalled();
      expect(classifySpy).not.toHaveBeenCalled();

      // 3. Adding a new celebration chip scans only that mutated subtree, not document.body
      const newChip = env.document.createElement('div');
      newChip.setAttribute('data-eventid', 'evt-subtree-500');
      newChip.setAttribute('role', 'button');
      newChip.setAttribute('aria-label', "Elena's Birthday 🎂, All day");
      const span = env.document.createElement('span');
      span.textContent = "Elena's Birthday 🎂";
      newChip.appendChild(span);
      env.document.body.appendChild(newChip);

      observer.trigger([
        {
          type: 'childList',
          target: env.document.body,
          addedNodes: [newChip],
          removedNodes: [],
        },
      ]);
      jest.advanceTimersByTime(200);

      expect(qsaBodySpy).not.toHaveBeenCalled();
      expect(classifySpy).toHaveBeenCalledTimes(1);
      expect(getSiblingBadges(newChip).length).toBe(1);

      qsaBodySpy.mockRestore();
    } finally {
      (global as any).MutationObserver = OrigMutationObserver;
      classifySpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it('guards detached chips with null parentNode and does not throw', () => {
    const detachedChip = env.document.createElement('div');
    detachedChip.setAttribute('data-eventid', 'evt-detached-1');
    detachedChip.setAttribute('role', 'button');
    detachedChip.setAttribute('aria-label', "Sarah's Birthday 🎂");

    const badge = content.injectBadge(
      detachedChip,
      { isCelebration: true, recipientName: 'Sarah', celebrationType: 'birthday' },
      "Sarah's Birthday 🎂"
    );
    expect(badge).toBeNull();
    expect(detachedChip.getAttribute('data-autogifter-injected')).toBeNull();
  });

  it('positions sibling badge using chip offset geometry and repositions on window resize', () => {
    const { birthdayChip, anniversaryChip } = createCalendarGrid();

    // All-day chip (short, 28px tall -> centered vertically, anchored at top-right)
    Object.assign(birthdayChip as any, {
      offsetLeft: 10,
      offsetTop: 40,
      offsetWidth: 180,
      offsetHeight: 28,
    });

    // Tall timed chip (60px tall -> anchored 4px from top-right)
    Object.assign(anniversaryChip as any, {
      offsetLeft: 200,
      offsetTop: 100,
      offsetWidth: 160,
      offsetHeight: 60,
    });

    content.initCalendarObserver(env.document.body);

    const bBadge = getSiblingBadge(birthdayChip)!;
    const aBadge = getSiblingBadge(anniversaryChip)!;

    // left = 10 + 180 - 24 - 2 = 164px, top = 40 + round((28 - 24) / 2) = 42px
    expect(bBadge.style.left).toBe('164px');
    expect(bBadge.style.top).toBe('42px');

    // left = 200 + 160 - 24 - 2 = 334px, top = 100 + 4 = 104px
    expect(aBadge.style.left).toBe('334px');
    expect(aBadge.style.top).toBe('104px');

    // Simulate viewport resize changing chip width and narrow 18px month-view height
    Object.assign(birthdayChip as any, {
      offsetLeft: 12,
      offsetTop: 50,
      offsetWidth: 140,
      offsetHeight: 18,
    });
    env.document.dispatchEvent(new MockEvent('resize'));

    // left = 12 + 140 - 24 - 2 = 126px, top = 50 + round((18 - 24) / 2) = 47px (extends slightly beyond narrow chip)
    expect(bBadge.style.left).toBe('126px');
    expect(bBadge.style.top).toBe('47px');
  });

  it('prunes orphaned sibling badges when Google Calendar removes an event chip during scan or MutationObserver', () => {
    jest.useFakeTimers();
    try {
      const { birthdayChip, anniversaryChip } = createCalendarGrid();
      const grid = birthdayChip.parentNode!;
      const observer = content.initCalendarObserver(env.document.body);

      expect(getSiblingBadge(birthdayChip)).not.toBeNull();
      expect(getSiblingBadge(anniversaryChip)).not.toBeNull();
      expect(grid.querySelectorAll('.autogifter-badge').length).toBe(2);

      // 1. Remove birthdayChip and trigger MutationObserver -> its sibling badge must be pruned
      grid.removeChild(birthdayChip);
      observer.trigger([
        {
          type: 'childList',
          target: grid,
          addedNodes: [],
          removedNodes: [birthdayChip],
        },
      ]);
      jest.advanceTimersByTime(200);

      expect(grid.querySelectorAll('.autogifter-badge').length).toBe(1);
      expect(getSiblingBadge(anniversaryChip)).not.toBeNull();

      // 2. Remove anniversaryChip and call scanAndInjectBadges -> remaining orphan must be pruned
      grid.removeChild(anniversaryChip);
      content.scanAndInjectBadges(env.document.body);
      expect(grid.querySelectorAll('.autogifter-badge').length).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('discovers semantic-only chips without Closure classes, prioritizes aria-label, and injects sibling button badges outside each chip', () => {
    const main = env.document.createElement('main');
    main.setAttribute('role', 'main');

    // 1. aria-label takes precedence over generic text
    const ariaChip = env.document.createElement('div');
    ariaChip.setAttribute('role', 'button');
    ariaChip.setAttribute('data-eventid', 'evt-sem-aria');
    ariaChip.setAttribute('aria-label', "Hannah's Birthday 🎂, All day, October 12, 2026");
    const eventTitleSpan = env.document.createElement('span');
    eventTitleSpan.className = 'event-title';
    eventTitleSpan.textContent = '10:00am';
    ariaChip.appendChild(eventTitleSpan);

    // 2. No aria-label, no .event-title -> falls back to non-badge leaf text container for title
    const leafChip = env.document.createElement('div');
    leafChip.setAttribute('jsname', 'eventChip');
    leafChip.setAttribute('data-eventid', 'evt-sem-leaf');
    const wrapper = env.document.createElement('div');
    const timeLeaf = env.document.createElement('span');
    timeLeaf.textContent = '7:00pm';
    const titleLeaf = env.document.createElement('span');
    titleLeaf.textContent = "Jordan's Anniversary 💍";
    wrapper.appendChild(timeLeaf);
    wrapper.appendChild(titleLeaf);
    leafChip.appendChild(wrapper);

    // 3. No child containers -> falls back to chip element itself for title
    const directChip = env.document.createElement('div');
    directChip.setAttribute('role', 'button');
    directChip.setAttribute('data-eventchip', 'true');
    directChip.setAttribute('aria-label', "Noah's Birthday 🎂, All day");
    directChip.textContent = "Noah's Birthday 🎂";

    main.appendChild(ariaChip);
    main.appendChild(leafChip);
    main.appendChild(directChip);
    env.document.body.appendChild(main);

    expect(content.extractTitleFromChip(ariaChip)).toBe("Hannah's Birthday 🎂");
    expect(content.extractTitleFromChip(leafChip)).toBe("Jordan's Anniversary 💍");
    expect(content.extractTitleFromChip(directChip)).toBe("Noah's Birthday 🎂");

    const injected = content.scanAndInjectBadges(main);
    expect(injected).toBe(3);

    // Each chip gets a native sibling <button> badge outside the chip
    expect(getSiblingBadge(ariaChip)?.tagName).toBe('BUTTON');
    expect(ariaChip.querySelector('.autogifter-badge')).toBeNull();
    expect(ariaChip.getAttribute('data-yearly-badge')).toBe('true');

    expect(getSiblingBadge(leafChip)?.tagName).toBe('BUTTON');
    expect(leafChip.querySelector('.autogifter-badge')).toBeNull();
    expect(leafChip.getAttribute('data-yearly-badge')).toBe('true');

    expect(getSiblingBadge(directChip)?.tagName).toBe('BUTTON');
    expect(directChip.querySelector('.autogifter-badge')).toBeNull();
    expect(directChip.getAttribute('data-yearly-badge')).toBe('true');
  });

  it('scopes initCalendarObserver to [role="main"], falls back to document.body, and re-attaches when [role="main"] is replaced', () => {
    const observedTargets: Array<{ target: any; options: any; instance: any }> = [];
    const OrigMutationObserver = (global as any).MutationObserver;
    (global as any).MutationObserver = class ScopedTrackingObserver extends OrigMutationObserver {
      observe(target: any, options: any) {
        observedTargets.push({ target, options, instance: this });
        super.observe(target, options);
      }
    };

    try {
      // 1. Without [role="main"], falls back to document.body
      const fallbackObserver = content.initCalendarObserver();
      expect(fallbackObserver).not.toBeNull();
      expect(observedTargets[0].target).toBe(env.document.body);

      // 2. With [role="main"] present, scopes primary observer to [role="main"]
      observedTargets.length = 0;
      const firstMain = env.document.createElement('main');
      firstMain.setAttribute('role', 'main');
      const octChip = env.document.createElement('div');
      octChip.setAttribute('data-eventid', 'evt-oct-1');
      octChip.setAttribute('role', 'button');
      octChip.setAttribute('aria-label', "Sarah's Birthday 🎂, All day, October 12, 2026");
      const octSpan = env.document.createElement('span');
      octSpan.textContent = "Sarah's Birthday 🎂";
      octChip.appendChild(octSpan);
      firstMain.appendChild(octChip);
      env.document.body.appendChild(firstMain);

      content.initCalendarObserver();
      const childListObserved = observedTargets.filter((t) => t.options && t.options.childList);
      expect(childListObserved.length).toBe(2);
      expect(childListObserved[0].target).toBe(firstMain);
      expect(childListObserved[0].options).toEqual({ childList: true, subtree: true });
      // Subtree body watcher detects [role="main"] and ancestor replacement
      expect(childListObserved[1].target).toBe(env.document.body);
      expect(childListObserved[1].options).toEqual({ childList: true, subtree: true });

      const parentWatcher = childListObserved[1].instance;
      expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(1);
      expect(env.chrome.storage._localMap.autogifter_cached_celebrations[0].recipientName).toBe(
        'Sarah'
      );

      // 3. Simulate Google Calendar replacing [role="main"] during view navigation
      observedTargets.length = 0;
      env.document.body.removeChild(firstMain);
      const nextMain = env.document.createElement('main');
      nextMain.setAttribute('role', 'main');
      const novChip = env.document.createElement('div');
      novChip.setAttribute('data-eventid', 'evt-nov-1');
      novChip.setAttribute('role', 'button');
      novChip.setAttribute('aria-label', "Liam's Birthday 🎂, All day, November 8, 2026");
      const novSpan = env.document.createElement('span');
      novSpan.textContent = "Liam's Birthday 🎂";
      novChip.appendChild(novSpan);
      nextMain.appendChild(novChip);
      env.document.body.appendChild(nextMain);

      parentWatcher.trigger([
        {
          type: 'childList',
          target: env.document.body,
          addedNodes: [nextMain],
          removedNodes: [firstMain],
        },
      ]);

      expect(observedTargets.length).toBeGreaterThanOrEqual(1);
      expect(observedTargets[0].target).toBe(nextMain);
      expect(getSiblingBadges(novChip)).toHaveLength(1);
      expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(1);
      expect(env.chrome.storage._localMap.autogifter_cached_celebrations[0].recipientName).toBe(
        'Liam'
      );
    } finally {
      (global as any).MutationObserver = OrigMutationObserver;
    }
  });

  it('ignores Yearly data-attribute self-mutations and refreshes cached celebrations on navigation while skipping duplicate and empty writes', () => {
    jest.useFakeTimers();
    const { birthdayChip } = createCalendarGrid();
    const setSpy = jest.spyOn(env.chrome.storage.local, 'set');
    const classifySpy = jest.spyOn(core, 'classifyEvent');

    try {
      const main = env.document.querySelector('[role="main"]')!;
      const observer = content.initCalendarObserver();
      expect(observer).not.toBeNull();
      expect(setSpy).toHaveBeenCalledTimes(1);
      expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(2);

      setSpy.mockClear();
      classifySpy.mockClear();

      // 1. Yearly data-attribute mutations must be ignored (zero rescans, zero storage writes)
      observer.trigger([
        {
          type: 'attributes',
          target: birthdayChip,
          attributeName: 'data-yearly-badge',
        },
        {
          type: 'attributes',
          target: birthdayChip,
          attributeName: 'data-autogifter-injected',
        },
        {
          type: 'attributes',
          target: birthdayChip,
          attributeName: 'data-autogifter-title',
        },
      ]);
      jest.advanceTimersByTime(500);
      expect(classifySpy).not.toHaveBeenCalled();
      expect(setSpy).not.toHaveBeenCalled();

      // 2. Non-self mutation adding a non-celebration chip does not rewrite unchanged cache signature
      const meetingChip = env.document.createElement('div');
      meetingChip.setAttribute('data-eventid', 'evt-sync-300');
      meetingChip.setAttribute('role', 'button');
      meetingChip.setAttribute('aria-label', 'Weekly Sync, 3:00pm, October 8, 2026');
      const mSpan = env.document.createElement('span');
      mSpan.textContent = 'Weekly Sync';
      meetingChip.appendChild(mSpan);
      main.appendChild(meetingChip);

      observer.trigger([
        {
          type: 'childList',
          target: main,
          addedNodes: [meetingChip],
          removedNodes: [],
        },
      ]);
      jest.advanceTimersByTime(500);
      expect(setSpy).not.toHaveBeenCalled();

      // 3. Navigation mutation adding a new celebration chip refreshes autogifter_cached_celebrations
      const nextMonthChip = env.document.createElement('div');
      nextMonthChip.setAttribute('data-eventid', 'evt-nov-birthday');
      nextMonthChip.setAttribute('role', 'button');
      nextMonthChip.setAttribute('aria-label', "Clara's Birthday 🎂, All day, November 10, 2026");
      const cSpan = env.document.createElement('span');
      cSpan.textContent = "Clara's Birthday 🎂";
      nextMonthChip.appendChild(cSpan);
      main.appendChild(nextMonthChip);

      observer.trigger([
        {
          type: 'childList',
          target: main,
          addedNodes: [nextMonthChip],
          removedNodes: [],
        },
      ]);
      jest.advanceTimersByTime(500);

      expect(getSiblingBadges(nextMonthChip)).toHaveLength(1);
      expect(setSpy).toHaveBeenCalledTimes(1);
      expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(3);
      expect(
        env.chrome.storage._localMap.autogifter_cached_celebrations.map((c: any) => c.recipientName)
      ).toContain('Clara');

      // 4. Transient empty loading state (0 chips) must NOT overwrite existing cached celebrations
      setSpy.mockClear();
      const removedChildren = [...main.children];
      for (const child of removedChildren) {
        main.removeChild(child);
      }
      observer.trigger([
        {
          type: 'childList',
          target: main,
          addedNodes: [],
          removedNodes: removedChildren,
        },
      ]);
      jest.advanceTimersByTime(500);

      expect(setSpy).not.toHaveBeenCalled();
      expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(3);
    } finally {
      setSpy.mockRestore();
      classifySpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it('skips ignored events during scanAndInjectBadges and persists ignore + removes badge when clicking Not a celebration in modal', () => {
    content.resetIgnoredEventsCacheForTest();

    const main = env.document.createElement('div');
    main.setAttribute('role', 'main');
    env.document.body.appendChild(main);

    const chip = env.document.createElement('div');
    chip.setAttribute('data-eventid', 'evt-dismiss-content-1');
    chip.setAttribute('role', 'button');
    chip.setAttribute('aria-label', "Jordan's Birthday 🎂, All day, December 15, 2026");
    const titleSpan = env.document.createElement('span');
    titleSpan.textContent = "Jordan's Birthday 🎂";
    chip.appendChild(titleSpan);
    main.appendChild(chip);

    // First scan injects badge
    expect(content.scanAndInjectBadges(main)).toBe(1);
    const badge = main.querySelector('.autogifter-badge')!;
    expect(badge).not.toBeNull();

    // Clicking badge opens modal with "Not a celebration" button inside Shadow DOM
    badge.dispatchEvent(new MockEvent('click'));
    const modal = getModalFromShadow()!;
    expect(modal).not.toBeNull();

    const notCelebrationBtn = modal.querySelector('#autogifter-not-celebration-btn')!;
    expect(notCelebrationBtn).not.toBeNull();
    expect(notCelebrationBtn.textContent).toBe('Not a celebration');

    // Clicking "Not a celebration" persists ignore, removes badge, and closes modal
    notCelebrationBtn.dispatchEvent(new MockEvent('click'));
    expect(getModalFromShadow()).toBeNull();
    expect(main.querySelector('.autogifter-badge')).toBeNull();
    expect(content.isChipEventIgnored('evt-dismiss-content-1', "Jordan's Birthday 🎂")).toBe(true);
    expect(env.chrome.storage._syncMap.autogifter_ignored_events).toHaveLength(1);

    // Re-scanning does NOT re-inject the badge
    expect(content.scanAndInjectBadges(main)).toBe(0);
    expect(main.querySelector('.autogifter-badge')).toBeNull();
  });

  it('gates share links and hides FloristOne browse footer in International mode, updates links on tab switch, and supports Include gift link toggle', () => {
    const core = (global as any).AutoGifterCore || require('../../extension/core/CoreEngine.js');
    try {
      const dialog = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
        region: 'US',
      });

      const waLink = dialog.querySelector('.autogifter-btn-whatsapp');
      const emailLink = dialog.querySelector('.autogifter-btn-email');
      const browseLink = dialog.querySelector('.autogifter-browse-all-link');
      const includeGiftCheckbox = dialog.querySelector('.autogifter-include-gift-checkbox');
      const statusBadge = dialog.querySelector('.autogifter-share-status-badge');
      const claimInput = dialog.querySelector('.autogifter-claim-link-input');
      const regionPills = dialog.querySelectorAll('.autogifter-region-pill');
      const intlBtn = regionPills.find((el: any) => el.dataset.region === 'GLOBAL');
      const usBtn = regionPills.find((el: any) => el.dataset.region === 'US');

      expect(waLink).toBeTruthy();
      expect(emailLink).toBeTruthy();
      expect(browseLink).toBeTruthy();
      expect(includeGiftCheckbox).toBeTruthy();
      expect(claimInput).toBeTruthy();
      expect(includeGiftCheckbox.getAttribute('aria-label')).toContain('Include gift link');
      expect(statusBadge.textContent).toBe('Greeting only');

      // US & Canada Flowers mode shows browse footer but never attaches raw FloristOne cart URL to share links
      expect(decodeURIComponent(waLink.getAttribute('href') || '')).not.toContain('floristone.com');
      expect(decodeURIComponent(emailLink.getAttribute('href') || '')).not.toContain(
        'floristone.com'
      );
      expect(browseLink.classList.contains('autogifter-panel-hidden')).toBe(false);

      // Pasting a valid HTTPS claim link immediately attaches it to WhatsApp & Email share buttons
      claimInput.value = 'https://www.ongoody.com/claim/modal-gift-1';
      claimInput.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
      expect(statusBadge.textContent).toBe('Gift link included');
      expect(decodeURIComponent(waLink.getAttribute('href') || '')).toContain(
        'https://www.ongoody.com/claim/modal-gift-1'
      );
      expect(decodeURIComponent(emailLink.getAttribute('href') || '')).toContain(
        'https://www.ongoody.com/claim/modal-gift-1'
      );

      // Turning off Include gift link removes gift URL while keeping greeting text intact
      includeGiftCheckbox.checked = false;
      includeGiftCheckbox.dispatchEvent({ type: 'change', stopPropagation: jest.fn() });

      expect(statusBadge.textContent).toBe('Greeting only');
      expect(decodeURIComponent(waLink.getAttribute('href') || '')).not.toContain('ongoody.com');
      expect(decodeURIComponent(waLink.getAttribute('href') || '')).toContain('Sarah');
      expect(decodeURIComponent(emailLink.getAttribute('href') || '')).not.toContain('ongoody.com');
      expect(decodeURIComponent(emailLink.getAttribute('href') || '')).toContain('Sarah');

      // Turning Include gift link back on restores pasted claim link
      includeGiftCheckbox.checked = true;
      includeGiftCheckbox.dispatchEvent({ type: 'change', stopPropagation: jest.fn() });
      expect(statusBadge.textContent).toBe('Gift link included');
      expect(decodeURIComponent(waLink.getAttribute('href') || '')).toContain(
        'https://www.ongoody.com/claim/modal-gift-1'
      );

      // Clearing pasted claim link returns to Greeting only; International mode hides browse footer
      claimInput.value = '';
      claimInput.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
      intlBtn.click();
      expect(browseLink.classList.contains('autogifter-panel-hidden')).toBe(true);
      expect(browseLink.hidden).toBe(true);
      expect(statusBadge.textContent).toBe('Greeting only');
      expect(decodeURIComponent(waLink.getAttribute('href') || '')).not.toContain('floristone.com');
      expect(decodeURIComponent(emailLink.getAttribute('href') || '')).not.toContain(
        'floristone.com'
      );

      // Switching back to US & Canada restores browse footer without leaking FloristOne cart URL
      usBtn.click();
      expect(browseLink.classList.contains('autogifter-panel-hidden')).toBe(false);
      expect(decodeURIComponent(waLink.getAttribute('href') || '')).not.toContain('floristone.com');

      // With a digital gift card partner enabled, switching to Gift Cards tab attaches digital partner URL
      core.configurePartnerCredentials({ giftcards_com: 'test_gc_modal_123' });
      const dialogWithGc = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
        region: 'US',
      });
      const gcTabBtn = dialogWithGc
        .querySelectorAll('.autogifter-tab-btn')
        .find((el: any) => el.dataset.tab === 'giftcards');
      const gcWaLink = dialogWithGc.querySelector('.autogifter-btn-whatsapp');
      const gcEmailLink = dialogWithGc.querySelector('.autogifter-btn-email');

      expect(decodeURIComponent(gcWaLink.getAttribute('href') || '')).not.toContain(
        'floristone.com'
      );
      gcTabBtn.click();
      expect(decodeURIComponent(gcWaLink.getAttribute('href') || '')).not.toContain(
        'floristone.com'
      );
      expect(decodeURIComponent(gcEmailLink.getAttribute('href') || '')).not.toContain(
        'floristone.com'
      );

      // With address-less partner enabled, modal renders No Address Needed tab & budget chips
      core.configurePartnerCredentials({ GOODY_PARTNER_ID: 'verified_goody_modal_1' });
      const dialogAddr = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
        region: 'US',
      });
      const addrTabBtn = dialogAddr.querySelector('#autogifter-tab-addressless');
      const addrPanel = dialogAddr.querySelector('#autogifter-panel-addressless');
      expect(addrTabBtn).toBeTruthy();
      expect(addrPanel).toBeTruthy();
      addrTabBtn.click();
      expect(addrPanel.classList.contains('autogifter-panel-hidden')).toBe(false);
      const addrCta = dialogAddr.querySelector('.autogifter-btn-addressless-cta');
      expect(addrCta.getAttribute('href')).toMatch(/^https:\/\/www\.ongoody\.com\/\?/);
      expect(addrCta.getAttribute('href')).toContain('partner=verified_goody_modal_1');
      expect(decodeURIComponent(gcWaLink.getAttribute('href') || '')).toContain('https://');
    } finally {
      core.resetPartnerCredentials();
    }
  });

  it('synchronizes modal toggle/badge/hint across all four share states, updates aria-label, and copies assembled payload', async () => {
    const originalNavigator = (global as any).navigator;
    const writeTextMock = jest.fn().mockResolvedValue(undefined);
    (global as any).navigator = { clipboard: { writeText: writeTextMock } };

    try {
      const dialog = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
        region: 'US',
      });

      const greetingTextarea = dialog.querySelector('.autogifter-greeting-input') as any;
      const claimInput = dialog.querySelector('.autogifter-claim-link-input') as any;
      const checkbox = dialog.querySelector('.autogifter-include-gift-checkbox') as any;
      const badge = dialog.querySelector('.autogifter-share-status-badge') as any;
      const hint = dialog.querySelector('.autogifter-share-hint') as any;
      const copyBtn = dialog.querySelector('.autogifter-btn-copy') as any;

      // Updated aria-label includes Copy, WhatsApp, and Email
      expect(checkbox.getAttribute('aria-label')).toContain('Copy');
      expect(checkbox.getAttribute('aria-label')).toContain('WhatsApp');
      expect(checkbox.getAttribute('aria-label')).toContain('Email');

      // 1. Empty state: unchecked & disabled
      expect(checkbox.checked).toBe(false);
      expect(checkbox.disabled).toBe(true);
      expect(badge.textContent).toBe('Greeting only');
      expect(hint.textContent).toContain('Copy, WhatsApp & Email');

      // 2. Valid claim link auto-checks and Copy writes greeting + link
      const claimUrl = 'https://gifts.example.com/claim/modal-abc';
      claimInput.value = claimUrl;
      claimInput.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
      expect(checkbox.checked).toBe(true);
      expect(checkbox.disabled).toBe(false);
      expect(badge.textContent).toBe('Gift link included');
      expect(hint.textContent).toBe('Gift claim link attached to Copy, WhatsApp & Email');

      copyBtn.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
      await Promise.resolve();
      await Promise.resolve();
      expect(writeTextMock).toHaveBeenLastCalledWith(
        `${greetingTextarea.value.trim()}\n\n🎁 Claim your gift: ${claimUrl}`
      );
      expect(copyBtn.textContent).toBe('✓ Copied!');

      // 3. Paused state: unchecked & enabled, distinct paused hint, greeting-only Copy
      checkbox.checked = false;
      checkbox.dispatchEvent({ type: 'change', stopPropagation: jest.fn() });
      expect(checkbox.checked).toBe(false);
      expect(checkbox.disabled).toBe(false);
      expect(badge.textContent).toBe('Greeting only');
      expect(hint.textContent.toLowerCase()).toContain('paused');

      copyBtn.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
      await Promise.resolve();
      await Promise.resolve();
      expect(writeTextMock).toHaveBeenLastCalledWith(greetingTextarea.value.trim());

      // 4. Invalid URL disables toggle and shows error hint
      claimInput.value = 'https://www.floristone.com/cart.cfm?dcode=B07';
      claimInput.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
      expect(checkbox.checked).toBe(false);
      expect(checkbox.disabled).toBe(true);
      expect(hint.classList.contains('error')).toBe(true);

      // 5. Clipboard rejection shows inline error instead of Copied!
      writeTextMock.mockRejectedValueOnce(new Error('Clipboard blocked'));
      copyBtn.classList.remove('copied');
      copyBtn.textContent = '📋 Copy';
      copyBtn.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
      await Promise.resolve();
      await Promise.resolve();
      expect(copyBtn.textContent).toBe('📋 Copy');
      expect(copyBtn.classList.contains('copied')).toBe(false);
      expect(hint.classList.contains('error')).toBe(true);
      expect(hint.textContent).toContain('Could not copy');
    } finally {
      (global as any).navigator = originalNavigator;
    }
  });

  describe('Gift Sent Badges, Modal Controls & Quick-Log Prompt', () => {
    it('renders checkmark handled badge for events logged in the same year and standard gift badge for the next year', async () => {
      env.chrome.storage._localMap.autogifter_gift_history = [
        {
          id: 'gh-1',
          eventId: 'evt-sarah-101',
          recipientName: 'Sarah',
          eventDate: '2026-10-02',
          year: 2026,
          giftName: 'Roses',
          sentAt: '2026-09-25T10:00:00.000Z',
        },
      ];

      // Reload content script with pre-populated gift history
      jest.resetModules();
      (global as any).AutoGifterCore = core;
      (
        global as any
      ).AutoGifterDialogController = require('../../extension/content/dialogController.js');
      (
        global as any
      ).AutoGifterCalendarDomAdapter = require('../../extension/content/calendarDomAdapter.js');
      content = require('../../extension/content/content.js');
      await new Promise((r) => setTimeout(r, 10));

      const { birthdayChip } = createCalendarGrid();
      content.scanAndInjectBadges(env.document.body);

      const badge = getSiblingBadge(birthdayChip);
      expect(badge).toBeTruthy();
      expect(badge?.textContent).toBe('✓');
      expect(badge?.className).toContain('autogifter-badge--sent');
      expect(badge?.getAttribute('data-gift-sent')).toBe('true');

      // Next-year occurrence resets to standard gift icon (simulating navigating to 2027 view)
      birthdayChip.parentNode!.removeChild(birthdayChip);
      const nextYearChip = env.document.createElement('div');
      nextYearChip.setAttribute('data-eventchip', 'true');
      nextYearChip.setAttribute('data-eventid', 'evt-sarah-101');
      nextYearChip.setAttribute('role', 'button');
      nextYearChip.setAttribute(
        'aria-label',
        "Sarah's Birthday 🎂, All day, Saturday, October 2, 2027"
      );
      const nSpan = env.document.createElement('span');
      nSpan.textContent = "Sarah's Birthday 🎂";
      nextYearChip.appendChild(nSpan);
      env.document.body.querySelector('[role="main"]')!.appendChild(nextYearChip);

      content.scanAndInjectBadges(env.document.body);
      const nextYearBadge = getSiblingBadge(nextYearChip);
      expect(nextYearBadge).toBeTruthy();
      expect(nextYearBadge?.textContent).toBe('🎁');
      expect(nextYearBadge?.className).not.toContain('autogifter-badge--sent');
    });

    it('toggles Mark as Sent and Undo in the gift modal and shows non-blocking quick-log prompt after affiliate click', async () => {
      const sendMessageSpy = jest
        .spyOn(env.chrome.runtime, 'sendMessage')
        .mockImplementation((_msg: any, cb?: any) => {
          if (typeof cb === 'function') cb({ ok: true });
          return Promise.resolve({ ok: true });
        });

      try {
        content.openGiftModal({
          eventId: 'evt-modal-sent',
          eventTitle: "Sarah's Birthday 🎂",
          eventDate: '2026-10-02',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
        });

        const modal = getModalFromShadow()!;
        expect(modal).toBeTruthy();

        const statusBar = modal.querySelector('.autogifter-gift-status-bar')!;
        expect(statusBar).toBeTruthy();
        const markBtn = statusBar.querySelector('.autogifter-btn-mark-sent')!;
        expect(markBtn).toBeTruthy();

        // Clicking an affiliate order link reveals non-blocking 1-click quick-log prompt
        const orderLink = modal.querySelector('.autogifter-btn-order');
        if (orderLink) {
          orderLink.dispatchEvent(new MockEvent('click'));
          const quickLog = modal.querySelector('.autogifter-quick-log-prompt')!;
          expect(quickLog).toBeTruthy();
          expect(quickLog.style.display).not.toBe('none');
          expect(quickLog.querySelector('.autogifter-btn-quick-log')).toBeTruthy();
        }

        // Click Mark as Sent -> persists to storage, suppresses reminders, switches to Undo
        markBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));

        expect(env.chrome.storage._localMap.autogifter_gift_history).toHaveLength(1);
        expect(statusBar.textContent).toContain('Gift Sent');
        expect(statusBar.querySelector('.autogifter-btn-undo-sent')).toBeTruthy();
        expect(sendMessageSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'SUPPRESS_EVENT_REMINDERS',
            event: expect.objectContaining({ id: 'evt-modal-sent' }),
          }),
          expect.any(Function)
        );

        // Click Undo -> removes from storage, restores reminders, switches back to Mark as Sent
        const undoBtn = statusBar.querySelector('.autogifter-btn-undo-sent')!;
        undoBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));

        expect(env.chrome.storage._localMap.autogifter_gift_history).toHaveLength(0);
        expect(statusBar.querySelector('.autogifter-btn-mark-sent')).toBeTruthy();
        expect(sendMessageSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'RESTORE_EVENT_REMINDERS',
            event: expect.objectContaining({ id: 'evt-modal-sent' }),
          }),
          expect.any(Function)
        );
      } finally {
        sendMessageSpy.mockRestore();
      }
    });
  });

  it('deduplicates badges and collected celebrations across multi-day split chips sharing the same data-eventid', () => {
    const main = env.document.createElement('div');
    main.setAttribute('role', 'main');

    const cells: MockElement[] = [];
    const chips: MockElement[] = [];
    for (let day = 1; day <= 3; day += 1) {
      const cell = env.document.createElement('div');
      cell.className = 'cal-cell';
      const chip = env.document.createElement('div');
      chip.setAttribute('role', 'button');
      chip.setAttribute('data-eventchip', 'true');
      chip.setAttribute('data-eventid', 'evt-elena-3day');
      chip.setAttribute('aria-label', `Elena's Birthday 🎂, All day, October ${11 + day}, 2026`);
      const span = env.document.createElement('span');
      span.textContent = "Elena's Birthday 🎂";
      chip.appendChild(span);
      cell.appendChild(chip);
      main.appendChild(cell);
      cells.push(cell);
      chips.push(chip);
    }
    env.document.body.appendChild(main);

    // Full scan injects exactly 1 badge on the primary chip and collects 1 celebration
    const injected = content.scanAndInjectBadges(main);
    expect(injected).toBe(1);
    expect(getSiblingBadges(chips[0])).toHaveLength(1);
    expect(getSiblingBadges(chips[1])).toHaveLength(0);
    expect(getSiblingBadges(chips[2])).toHaveLength(0);

    // Incremental sub-root scan on split day 2 cell does NOT inject a duplicate badge
    expect(content.scanAndInjectBadges(cells[1])).toBe(0);
    expect(getSiblingBadges(chips[1])).toHaveLength(0);

    // Celebration collection also deduplicates across split chips
    const celebrations = content.scanCelebrationEvents(main);
    expect(celebrations.filter((c: any) => c.recipientName === 'Elena')).toHaveLength(1);
  });

  describe('Shadow DOM Isolation, Multi-Day Deduplication, Adaptive Dark Mode & Selector Contracts', () => {
    it('deduplicates multi-day celebration chips sharing data-eventid so only the first chip gets a badge', () => {
      const grid = env.document.createElement('div');
      grid.setAttribute('role', 'main');

      const chips: MockElement[] = [];
      for (let day = 1; day <= 3; day++) {
        const cell = env.document.createElement('div');
        const chip = env.document.createElement('div');
        chip.setAttribute('data-eventchip', 'true');
        chip.setAttribute('data-eventid', 'evt-multiday-bday');
        chip.setAttribute('role', 'button');
        chip.setAttribute(
          'aria-label',
          `Alex's Birthday Trip 🎂, All day, October ${10 + day}, 2026`
        );
        const span = env.document.createElement('span');
        span.textContent = "Alex's Birthday Trip 🎂";
        chip.appendChild(span);
        cell.appendChild(chip);
        grid.appendChild(cell);
        chips.push(chip);
      }
      env.document.body.appendChild(grid);

      const injected = content.scanAndInjectBadges(grid);
      expect(injected).toBe(1);
      expect(grid.querySelectorAll('.autogifter-badge')).toHaveLength(1);
      expect(getSiblingBadge(chips[0])).not.toBeNull();
      expect(getSiblingBadge(chips[1])).toBeNull();
      expect(getSiblingBadge(chips[2])).toBeNull();

      // scanCelebrationEvents also deduplicates multi-day chips by data-eventid
      const events = content.scanCelebrationEvents(grid);
      expect(events).toHaveLength(1);
      expect(events[0].id).toBe('evt-multiday-bday');

      // Adding a 4th continuation segment for the same eventid must NOT inject another badge
      const cell4 = env.document.createElement('div');
      const chip4 = env.document.createElement('div');
      chip4.setAttribute('data-eventchip', 'true');
      chip4.setAttribute('data-eventid', 'evt-multiday-bday');
      chip4.setAttribute('role', 'button');
      chip4.setAttribute('aria-label', "Alex's Birthday Trip 🎂, All day, October 14, 2026");
      cell4.appendChild(chip4);
      grid.appendChild(cell4);
      expect(content.scanAndInjectBadges(cell4)).toBe(0);
      expect(getSiblingBadge(chip4)).toBeNull();

      // If the first chip is removed from the DOM, rescanning promotes the next segment to receive the badge
      chips[0].parentNode!.removeChild(chips[0]);
      expect(content.scanAndInjectBadges(grid)).toBe(1);
      expect(grid.querySelectorAll('.autogifter-badge')).toHaveLength(1);
      expect(getSiblingBadge(chips[1])).not.toBeNull();
    });

    it('detects dark mode from Google Calendar computed background luminance before falling back to prefers-color-scheme', () => {
      // 1. Default light background -> light
      env.document.body.style.backgroundColor = 'rgb(255, 255, 255)';
      expect(content.detectCalendarTheme()).toBe('light');

      // 2. Dark Google Calendar [role="main"] background -> dark (even when OS is light)
      const main = env.document.createElement('main');
      main.setAttribute('role', 'main');
      main.style.backgroundColor = 'rgb(19, 19, 20)';
      env.document.body.appendChild(main);
      expect(content.detectCalendarTheme()).toBe('dark');

      const darkModal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
      });
      expect(getModalHost()?.getAttribute('data-theme')).toBe('dark');
      expect(darkModal.getAttribute('data-theme')).toBe('dark');
      content.closeGiftModal();

      // 3. Light Calendar DOM background + OS prefers-color-scheme: dark -> light (DOM wins over OS)
      main.style.backgroundColor = 'rgb(255, 255, 255)';
      (global as any).window.matchMedia = () => ({ matches: true });
      expect(content.detectCalendarTheme()).toBe('light');

      const lightModal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday 🎂",
      });
      expect(getModalHost()?.getAttribute('data-theme')).toBe('light');
      expect(lightModal.getAttribute('data-theme')).toBe('light');
      content.closeGiftModal();

      // 4. Transparent DOM backgrounds fall back to OS prefers-color-scheme: dark -> dark
      main.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      env.document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      env.document.documentElement.style.backgroundColor = 'transparent';
      expect(content.detectCalendarTheme()).toBe('dark');

      // 5. Transparent main falls through to dark document.body -> dark (even when OS is light)
      (global as any).window.matchMedia = () => ({ matches: false });
      main.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      env.document.body.style.backgroundColor = 'rgb(27, 27, 27)';
      expect(content.detectCalendarTheme()).toBe('dark');
    });

    it('propagates data-yearly-theme onto badges on creation and theme refreshes, and styles dark badges via attribute in content.css', () => {
      const { birthdayChip } = createCalendarGrid();
      const main = env.document.querySelector('[role="main"]')!;

      // OS Dark + Calendar Light -> badge receives data-yearly-theme="light"
      (global as any).window.matchMedia = () => ({ matches: true });
      main.style.backgroundColor = 'rgb(255, 255, 255)';
      env.document.body.style.backgroundColor = 'rgb(255, 255, 255)';
      content.initCalendarObserver(main);

      const badge = getSiblingBadge(birthdayChip);
      expect(badge).not.toBeNull();
      expect(badge!.getAttribute('data-yearly-theme')).toBe('light');

      // OS Light + Calendar Dark -> refreshTrackedBadgeThemes updates badge to data-yearly-theme="dark"
      (global as any).window.matchMedia = () => ({ matches: false });
      main.style.backgroundColor = 'rgb(19, 19, 20)';
      expect(content.refreshTrackedBadgeThemes()).toBe('dark');
      expect(badge!.getAttribute('data-yearly-theme')).toBe('dark');

      // Switching back to Light updates badge back to light
      main.style.backgroundColor = 'rgb(255, 255, 255)';
      expect(content.refreshTrackedBadgeThemes()).toBe('light');
      expect(badge!.getAttribute('data-yearly-theme')).toBe('light');

      // Verify content.css uses [data-yearly-theme='dark'] and preserves .autogifter-badge--sent
      const cssPath = path.resolve(__dirname, '../../extension/content/content.css');
      const cssText = fs.readFileSync(cssPath, 'utf8');
      expect(cssText).toMatch(/\.autogifter-badge\[data-yearly-theme=['"]dark['"]\]/);
      expect(cssText).toMatch(/\.autogifter-badge\[data-yearly-theme=['"]dark['"]\]:hover/);
      expect(cssText).toMatch(/\.autogifter-badge\[data-yearly-theme=['"]dark['"]\]:focus-visible/);
      expect(cssText).toMatch(/\.autogifter-badge:not\(\[data-yearly-theme=['"]light['"]\]\)/);
      expect(cssText).toContain('.autogifter-badge--sent');
      expect(cssText).toContain('#047857 !important');
    });

    it('attaches a feature-guarded ResizeObserver to [role="main"] to reposition tracked badges on sidebar toggle and cleans up on disconnect', () => {
      const OrigResizeObserver = (global as any).ResizeObserver;
      const OrigRAF = (global as any).window.requestAnimationFrame;
      const observedInstances: Array<{
        targets: any[];
        disconnected: boolean;
        trigger: () => void;
      }> = [];
      const rafQueue: Array<() => void> = [];

      class MockResizeObserver {
        callback: () => void;
        targets: any[] = [];
        disconnected = false;
        constructor(cb: () => void) {
          this.callback = cb;
          observedInstances.push(this);
        }
        observe(target: any) {
          this.targets.push(target);
        }
        disconnect() {
          this.disconnected = true;
        }
        trigger() {
          if (!this.disconnected) this.callback();
        }
      }

      (global as any).ResizeObserver = MockResizeObserver;
      (global as any).window.requestAnimationFrame = (cb: () => void) => {
        rafQueue.push(cb);
        return rafQueue.length;
      };

      try {
        const { birthdayChip } = createCalendarGrid();
        const main = env.document.querySelector('[role="main"]')!;
        (birthdayChip as any).offsetLeft = 20;
        (birthdayChip as any).offsetTop = 10;
        (birthdayChip as any).offsetWidth = 220;
        (birthdayChip as any).offsetHeight = 28;

        content.initCalendarObserver();
        expect(observedInstances.length).toBe(1);
        expect(observedInstances[0].targets).toEqual([main]);

        const badge = getSiblingBadge(birthdayChip)!;
        expect(badge.style.left).toBe('214px');

        // Simulate left sidebar opening: chip shrinks without window resize
        (birthdayChip as any).offsetWidth = 160;
        observedInstances[0].trigger();
        observedInstances[0].trigger(); // Second rapid callback coalesced into single rAF
        expect(rafQueue.length).toBe(1);

        const flushRaf = rafQueue.shift()!;
        flushRaf();
        expect(badge.style.left).toBe('154px');

        // Re-initializing disconnects the previous ResizeObserver
        content.initCalendarObserver();
        expect(observedInstances[0].disconnected).toBe(true);
        expect(observedInstances.length).toBe(2);

        // If [role="main"] is disconnected when callback fires, observer disconnects itself
        env.document.body.removeChild(main);
        observedInstances[1].trigger();
        expect(observedInstances[1].disconnected).toBe(true);

        // Environments without ResizeObserver do not throw
        delete (global as any).ResizeObserver;
        expect(() => content.initCalendarObserver()).not.toThrow();
      } finally {
        (global as any).ResizeObserver = OrigResizeObserver;
        (global as any).window.requestAnimationFrame = OrigRAF;
      }
    });

    it('wraps .autogifter-tabs-row and applies compact responsive padding for narrow viewports', () => {
      const styles = content.getModalShadowStyles();
      expect(styles).toMatch(/\.autogifter-tabs-row\s*\{[^}]*flex-wrap:\s*wrap/);
      expect(styles).toMatch(/\.autogifter-tab-btn\s*\{[^}]*min-width:\s*0/);
      expect(styles).toContain('@media (max-width: 440px)');
      expect(styles).toMatch(
        /@media \(max-width: 440px\)[\s\S]*\.autogifter-tab-btn\s*\{[^}]*padding:\s*5px 8px/
      );
    });

    it('ignores #autogifter-modal-host mutations and unrelated non-chip DOM insertions in MutationObserver', () => {
      jest.useFakeTimers();
      try {
        const { birthdayChip } = createCalendarGrid();
        const main = env.document.querySelector('[role="main"]')!;
        const observer = content.initCalendarObserver(main);
        const classifySpy = jest.spyOn(core, 'classifyEvent');
        classifySpy.mockClear();

        // 1. Shadow DOM host node mutation is ignored
        const hostEl = env.document.createElement('div');
        hostEl.id = 'autogifter-modal-host';
        observer.trigger([
          {
            type: 'childList',
            target: env.document.body,
            addedNodes: [hostEl],
            removedNodes: [],
          },
        ]);

        // 2. Unrelated non-chip element inserted into [role="main"] is ignored
        const unrelatedTooltip = env.document.createElement('div');
        unrelatedTooltip.className = 'calendar-hover-tooltip';
        unrelatedTooltip.textContent = 'Hover preview';
        main.appendChild(unrelatedTooltip);
        observer.trigger([
          {
            type: 'childList',
            target: main,
            addedNodes: [unrelatedTooltip],
            removedNodes: [],
          },
        ]);

        jest.advanceTimersByTime(300);
        expect(classifySpy).not.toHaveBeenCalled();
        expect(getSiblingBadges(birthdayChip)).toHaveLength(1);
        classifySpy.mockRestore();
      } finally {
        jest.useRealTimers();
      }
    });

    it('uses zero minified Google Calendar class names and zero !important host chip layout overrides', () => {
      const fs = require('fs');
      const path = require('path');
      const contentJs = fs.readFileSync(
        path.resolve(__dirname, '../../extension/content/content.js'),
        'utf8'
      );
      const adapterJs = fs.readFileSync(
        path.resolve(__dirname, '../../extension/content/calendarDomAdapter.js'),
        'utf8'
      );
      const contentCss = fs.readFileSync(
        path.resolve(__dirname, '../../extension/content/content.css'),
        'utf8'
      );

      const forbiddenSelectors = [
        '.FaVP5e',
        '.N4MHg',
        '.g3dbUc',
        '.FA1g1e',
        '.tD12ae',
        '.l9uCfc',
        '.I5hhAf',
        '.WBiqje',
        '.ef2AEc',
      ];
      for (const sel of forbiddenSelectors) {
        expect(contentJs).not.toContain(sel);
        expect(adapterJs).not.toContain(sel);
      }

      // content.css must not inject !important host chip/title layout overrides
      expect(contentCss).not.toMatch(/\[data-autogifter-injected[\s\S]*!important/);
      expect(contentCss).not.toMatch(/:has\(\s*>\s*\.autogifter-badge[\s\S]*!important/);
    });
  });

  describe('Mutation Rescan Gating, Linear Root Deduplication, Single-Pass Date Parsing & OAuth Cache Memoization', () => {
    it('does not invoke full-container celebration rescans, JSON.stringify, or chrome.storage.local.get for unrelated non-chip DOM mutations', () => {
      jest.useFakeTimers();
      const { birthdayChip } = createCalendarGrid();
      const main = env.document.querySelector('[role="main"]')!;
      const observer = content.initCalendarObserver(main);
      expect(observer).not.toBeNull();
      expect(getSiblingBadges(birthdayChip)).toHaveLength(1);

      const qsaMainSpy = jest.spyOn(main, 'querySelectorAll');
      const getStorageSpy = jest.spyOn(env.chrome.storage.local, 'get');
      const stringifySpy = jest.spyOn(JSON, 'stringify');

      try {
        qsaMainSpy.mockClear();
        getStorageSpy.mockClear();
        stringifySpy.mockClear();

        // 1. Insert hover tooltip and selection highlight into [role="main"]
        const tooltip = env.document.createElement('div');
        tooltip.className = 'calendar-hover-tooltip';
        tooltip.textContent = 'Hover preview details';
        const highlight = env.document.createElement('div');
        highlight.className = 'calendar-selection-highlight';
        main.appendChild(tooltip);
        main.appendChild(highlight);

        observer.trigger([
          {
            type: 'childList',
            target: main,
            addedNodes: [tooltip, highlight],
            removedNodes: [],
          },
        ]);

        // 2. Remove hover tooltip while activeBadgePairs.length > 0
        main.removeChild(tooltip);
        observer.trigger([
          {
            type: 'childList',
            target: main,
            addedNodes: [],
            removedNodes: [tooltip],
          },
        ]);

        // 3. Attribute mutation on non-chip node inside [role="main"]
        observer.trigger([
          {
            type: 'attributes',
            target: highlight,
            attributeName: 'aria-selected',
          },
        ]);

        // Advance well past both 150ms flushPendingScans and 400ms scheduleCelebrationCacheRefresh
        jest.advanceTimersByTime(1000);

        expect(qsaMainSpy).not.toHaveBeenCalled();
        expect(getStorageSpy).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();
      } finally {
        qsaMainSpy.mockRestore();
        getStorageSpy.mockRestore();
        stringifySpy.mockRestore();
        jest.useRealTimers();
      }
    });

    it('runs date parsing at most once per celebration chip in scanCelebrationEvents (injectBadges: false) via unified extractEventDateFromChip and caches parsed dates across repeated scans', () => {
      const main = env.document.createElement('div');
      main.setAttribute('role', 'main');

      const dayCell = env.document.createElement('div');
      dayCell.setAttribute('data-date', '2026-10-16');
      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventchip', 'true');
      chip.setAttribute('data-eventid', 'evt-single-parse-1');
      chip.setAttribute('role', 'button');
      const titleSpan = env.document.createElement('span');
      titleSpan.textContent = "Maya's Birthday 🎂";
      chip.appendChild(titleSpan);
      dayCell.appendChild(chip);
      main.appendChild(dayCell);
      env.document.body.appendChild(main);

      // Wrap querySelector and ancestor getAttribute to detect duplicate date parsing
      const timeQuerySpy = jest.spyOn(chip, 'querySelector');
      let ancestorDateReads = 0;
      const origDayCellGetAttr = dayCell.getAttribute.bind(dayCell);
      jest.spyOn(dayCell, 'getAttribute').mockImplementation((name: string) => {
        if (name === 'data-date' || name === 'data-iso-date' || name === 'data-datekey') {
          ancestorDateReads++;
        }
        return origDayCellGetAttr(name);
      });

      const refDate = new Date(2026, 9, 1, 10, 0, 0);
      const firstPass = content.scanCelebrationEvents(main, refDate);
      expect(firstPass).toHaveLength(1);
      expect(firstPass[0]).toMatchObject({
        recipientName: 'Maya',
        date: '2026-10-16',
        daysUntil: 15,
        dateSource: 'dom_parsed',
      });

      // Unified extractDateFromChip delegates to extractEventDateFromChip at most once on first pass
      const firstPassTimeQueries = timeQuerySpy.mock.calls.filter(
        (call) => call[0] === 'time[datetime]'
      ).length;
      expect(firstPassTimeQueries).toBe(1);
      // First pass reads parent context key + single extractEventDateFromChip ancestor read
      const readsAfterFirstPass = ancestorDateReads;
      expect(readsAfterFirstPass).toBeLessThanOrEqual(4);

      // Second pass with same referenceDate and unchanged chip must hit chipClassificationCache
      // without repeating extractEventDateFromChip queries or ancestor walks
      ancestorDateReads = 0;
      timeQuerySpy.mockClear();
      const secondPass = content.scanCelebrationEvents(main, refDate);
      expect(secondPass).toHaveLength(1);
      expect(secondPass[0]).toMatchObject({
        recipientName: 'Maya',
        date: '2026-10-16',
        daysUntil: 15,
        dateSource: 'dom_parsed',
      });
      expect(timeQuerySpy.mock.calls.filter((call) => call[0] === 'time[datetime]').length).toBe(0);
      // Only the O(1) parent context check (3 attr reads) runs; no ancestor walk / re-parse
      expect(ancestorDateReads).toBeLessThanOrEqual(3);

      // Third pass with a DIFFERENT referenceDate invalidates cached daysUntil and recomputes accurately
      const laterRefDate = new Date(2026, 9, 11, 10, 0, 0);
      const thirdPass = content.scanCelebrationEvents(main, laterRefDate);
      expect(thirdPass).toHaveLength(1);
      expect(thirdPass[0]).toMatchObject({
        recipientName: 'Maya',
        date: '2026-10-16',
        daysUntil: 5,
        dateSource: 'dom_parsed',
      });
    });

    it('parses each celebration chip date once when both injectBadges and collectCelebrations run in the same pass and preserves badge click data and cached celebration fields', () => {
      const main = env.document.createElement('div');
      main.setAttribute('role', 'main');

      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventchip', 'true');
      chip.setAttribute('data-eventid', 'evt-combined-pass-1');
      chip.setAttribute('role', 'button');
      chip.setAttribute('aria-label', "Sarah's Birthday 🎂, All day, October 16, 2026");
      const span = env.document.createElement('span');
      span.textContent = "Sarah's Birthday 🎂";
      chip.appendChild(span);
      main.appendChild(chip);
      env.document.body.appendChild(main);

      // Count how many times chip's time[datetime] is queried (extractEventDateFromChip)
      // and aria-label is read during combined scan_calendar pass
      const origGetAttr = chip.getAttribute.bind(chip);
      let ariaLabelReads = 0;
      jest.spyOn(chip, 'getAttribute').mockImplementation((name: string) => {
        if (name === 'aria-label') ariaLabelReads++;
        return origGetAttr(name);
      });

      let responsePayload: any = null;
      content.handleRuntimeMessage({ action: 'scan_calendar' }, {}, (resp: any) => {
        responsePayload = resp;
      });

      expect(responsePayload).not.toBeNull();
      expect(responsePayload.ok).toBe(true);
      expect(responsePayload.celebrations).toHaveLength(1);
      expect(responsePayload.celebrations[0]).toMatchObject({
        id: 'evt-combined-pass-1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        date: '2026-10-16',
        dateSource: 'dom_parsed',
        source: 'dom',
      });
      expect(typeof responsePayload.celebrations[0].daysUntil).toBe('number');

      // Badge must be injected with preserved eventDate dataset and click handler
      const badge = getSiblingBadge(chip);
      expect(badge).not.toBeNull();
      expect(badge!.dataset.eventDate).toBe('2026-10-16');

      // Previously: signature + extractTitle + extractEventDateFromChip + extractDateFromChip + updateChipCacheEntry
      // Now extractDateFromChip is skipped on the combined pass (reusing eventDateInfo)
      // Wait: aria-label is read in getChipRawSignature (1), extractTitleFromChip (1),
      // extractEventDateFromChip (1), updateChipCacheEntry (1) = 4 reads (never 5+).
      expect(ariaLabelReads).toBeLessThanOrEqual(4);

      // Clicking the badge opens the gift modal with the preserved eventDate
      badge!.dispatchEvent(new MockEvent('click'));
      const modal = getModalFromShadow();
      expect(modal).not.toBeNull();
    });

    it('flushing 200 pending mutation roots falls back to one full-container scan with zero quadratic Node.contains checks', () => {
      jest.useFakeTimers();
      const main = env.document.createElement('div');
      main.setAttribute('role', 'main');
      env.document.body.appendChild(main);

      const observer = content.initCalendarObserver(main);
      expect(observer).not.toBeNull();

      const qsaMainSpy = jest.spyOn(main, 'querySelectorAll');
      const containsSpy = jest.spyOn(MockElement.prototype, 'contains');

      try {
        qsaMainSpy.mockClear();
        containsSpy.mockClear();

        // Simulate a month-view transition inserting 200 distinct day-cell roots containing chips
        const addedRoots: MockElement[] = [];
        for (let i = 0; i < 200; i++) {
          const cell = env.document.createElement('div');
          cell.className = 'calendar-day-cell';
          const chip = env.document.createElement('div');
          chip.setAttribute('data-eventid', `evt-bulk-${i}`);
          chip.setAttribute('role', 'button');
          const isBirthday = i % 20 === 0;
          const label = isBirthday
            ? `Friend${i}'s Birthday 🎂, All day, October ${(i % 28) + 1}, 2026`
            : `Team Sync ${i}, 10:00am, October ${(i % 28) + 1}, 2026`;
          chip.setAttribute('aria-label', label);
          const span = env.document.createElement('span');
          span.textContent = isBirthday ? `Friend${i}'s Birthday 🎂` : `Team Sync ${i}`;
          chip.appendChild(span);
          cell.appendChild(chip);
          main.appendChild(cell);
          addedRoots.push(cell);
        }

        const startMs = Date.now();
        observer.trigger(
          addedRoots.map((cell) => ({
            type: 'childList',
            target: main,
            addedNodes: [cell],
            removedNodes: [],
          }))
        );
        jest.advanceTimersByTime(160);
        const elapsedMs = Date.now() - startMs;

        // Batch cap triggers a single full-container scan of [role="main"]
        expect(qsaMainSpy).toHaveBeenCalledTimes(1);
        // Zero quadratic Node.contains checks (previously up to 39,800 calls for 200 roots!)
        expect(containsSpy).toHaveBeenCalledTimes(0);
        // All 10 birthday chips (i = 0, 20, ..., 180) received badges
        expect(main.querySelectorAll('.autogifter-badge')).toHaveLength(10);
        expect(elapsedMs).toBeLessThan(2000);
      } finally {
        qsaMainSpy.mockRestore();
        containsSpy.mockRestore();
        jest.useRealTimers();
      }
    });

    it('deduplicates nested pending mutation roots under the batch cap using linear parentNode walks without Node.contains', () => {
      jest.useFakeTimers();
      const main = env.document.createElement('div');
      main.setAttribute('role', 'main');
      env.document.body.appendChild(main);

      const observer = content.initCalendarObserver(main);
      expect(observer).not.toBeNull();

      const containsSpy = jest.spyOn(MockElement.prototype, 'contains');
      try {
        const weekWrapper = env.document.createElement('div');
        const dayCell = env.document.createElement('div');
        const chip = env.document.createElement('div');
        chip.setAttribute('data-eventid', 'evt-nested-dedup-1');
        chip.setAttribute('role', 'button');
        chip.setAttribute('aria-label', "Elena's Birthday 🎂, All day, October 20, 2026");
        const span = env.document.createElement('span');
        span.textContent = "Elena's Birthday 🎂";
        chip.appendChild(span);
        dayCell.appendChild(chip);
        weekWrapper.appendChild(dayCell);
        main.appendChild(weekWrapper);

        const qsaDayCellSpy = jest.spyOn(dayCell, 'querySelectorAll');
        const qsaWeekSpy = jest.spyOn(weekWrapper, 'querySelectorAll');
        containsSpy.mockClear();

        observer.trigger([
          {
            type: 'childList',
            target: main,
            addedNodes: [weekWrapper],
            removedNodes: [],
          },
          {
            type: 'childList',
            target: weekWrapper,
            addedNodes: [dayCell],
            removedNodes: [],
          },
        ]);
        qsaWeekSpy.mockClear();
        qsaDayCellSpy.mockClear();
        containsSpy.mockClear();
        jest.advanceTimersByTime(160);

        // weekWrapper covers dayCell via parentNode walk; dayCell is not scanned separately
        expect(qsaWeekSpy).toHaveBeenCalledTimes(1);
        expect(qsaDayCellSpy).not.toHaveBeenCalled();
        expect(containsSpy).toHaveBeenCalledTimes(0);
        expect(getSiblingBadges(chip)).toHaveLength(1);
      } finally {
        containsSpy.mockRestore();
        jest.useRealTimers();
      }
    });

    it('memoizes dated OAuth cache presence across repeated DOM mutation bursts and observer re-initializations until storage changes', () => {
      jest.useFakeTimers();
      const existingOAuthEvents = [
        {
          id: 'oauth-bday-1',
          recipientName: 'Elena',
          celebrationType: 'birthday',
          date: '2026-12-30',
          daysUntil: 1,
          calendarId: 'primary',
        },
      ];
      // Seed dated OAuth cache directly in underlying storage map (simulating pre-existing cache before load)
      env.chrome.storage._localMap.autogifter_cached_celebrations = existingOAuthEvents;

      createCalendarGrid();
      const main = env.document.querySelector('[role="main"]')!;
      const getSpy = jest.spyOn(env.chrome.storage.local, 'get');
      const setSpy = jest.spyOn(env.chrome.storage.local, 'set');
      const stringifySpy = jest.spyOn(JSON, 'stringify');

      try {
        const observer = content.initCalendarObserver(main);
        expect(observer).not.toBeNull();
        // Initial scan reads storage once, detects dated OAuth cache, and memoizes it
        expect(getSpy).toHaveBeenCalledTimes(1);
        expect(setSpy).not.toHaveBeenCalled();

        getSpy.mockClear();
        setSpy.mockClear();
        stringifySpy.mockClear();

        // Repeated DOM mutation bursts adding celebration chips must NOT repeat storage.local.get or JSON.stringify
        for (let i = 0; i < 3; i++) {
          const newChip = env.document.createElement('div');
          newChip.setAttribute('data-eventid', `evt-oauth-burst-${i}`);
          newChip.setAttribute('role', 'button');
          newChip.setAttribute(
            'aria-label',
            `Guest${i}'s Birthday 🎂, All day, November ${i + 5}, 2026`
          );
          const span = env.document.createElement('span');
          span.textContent = `Guest${i}'s Birthday 🎂`;
          newChip.appendChild(span);
          main.appendChild(newChip);

          observer.trigger([
            {
              type: 'childList',
              target: main,
              addedNodes: [newChip],
              removedNodes: [],
            },
          ]);
          jest.advanceTimersByTime(500);
        }

        expect(getSpy).not.toHaveBeenCalled();
        expect(setSpy).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();
        expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toEqual(
          existingOAuthEvents
        );

        // 1. Re-initializing the observer (SPA view swap) preserves the memoized OAuth flag with 0 storage reads
        content.initCalendarObserver(main);
        expect(getSpy).not.toHaveBeenCalled();
        expect(setSpy).not.toHaveBeenCalled();

        // 2. Clearing OAuth cache via chrome.storage.onChanged invalidates memoization so DOM scan can persist
        getSpy.mockClear();
        setSpy.mockClear();
        env.chrome.storage.local.set({ autogifter_cached_celebrations: [] });
        setSpy.mockClear();

        content.scanCelebrationEvents(main);
        expect(getSpy).toHaveBeenCalledTimes(1);
        expect(setSpy).toHaveBeenCalledTimes(1);
        expect(env.chrome.storage._localMap.autogifter_cached_celebrations.length).toBeGreaterThan(
          0
        );
      } finally {
        getSpy.mockRestore();
        setSpy.mockRestore();
        stringifySpy.mockRestore();
        jest.useRealTimers();
      }
    });
  });

  describe('Preloaded OAuth Cache State & Gated DOM Collection', () => {
    const datedOAuthEvents = [
      {
        id: 'oauth-bday-101',
        recipientName: 'Elena',
        celebrationType: 'birthday',
        date: '2026-12-30',
        daysUntil: 1,
        calendarId: 'primary',
      },
    ];

    it('gates flushPendingScans and scheduleCelebrationCacheRefresh when dated OAuth cache is preloaded while still injecting and pruning badges', () => {
      jest.useFakeTimers();
      env.chrome.storage._localMap.autogifter_cached_celebrations = datedOAuthEvents;
      content.resetOAuthCacheStateForTest('unknown');
      content.loadCachedCelebrationsCacheForTest();
      expect(content.getOAuthCacheStateForTest()).toEqual({
        status: 'oauth_dated',
        hasKnownDatedOAuthCache: true,
        hasPendingRefreshTimer: false,
      });

      const { birthdayChip } = createCalendarGrid();
      const main = env.document.querySelector('[role="main"]')!;
      const adapter = (global as any).AutoGifterCalendarDomAdapter;
      const findChipsSpy = jest.spyOn(adapter, 'findEventChips');
      const getSpy = jest.spyOn(env.chrome.storage.local, 'get');
      const setSpy = jest.spyOn(env.chrome.storage.local, 'set');
      const setTimeoutSpy = jest.spyOn(global, 'setTimeout');

      try {
        const observer = content.initCalendarObserver(main);
        expect(observer).not.toBeNull();
        expect(getSiblingBadges(birthdayChip)).toHaveLength(1);
        expect(getSpy).not.toHaveBeenCalled();
        expect(setSpy).not.toHaveBeenCalled();

        findChipsSpy.mockClear();
        setTimeoutSpy.mockClear();

        // Trigger badge-injecting mutation in flushPendingScans
        const newChip = env.document.createElement('div');
        newChip.setAttribute('data-eventchip', 'true');
        newChip.setAttribute('data-eventid', 'evt-oauth-mut-1');
        newChip.setAttribute('role', 'button');
        newChip.setAttribute('aria-label', "Maya's Birthday 🎂, All day, November 12, 2026");
        const span = env.document.createElement('span');
        span.textContent = "Maya's Birthday 🎂";
        newChip.appendChild(span);
        main.appendChild(newChip);

        observer.trigger([
          {
            type: 'childList',
            target: main,
            addedNodes: [newChip],
            removedNodes: [],
          },
        ]);
        jest.advanceTimersByTime(150);

        // Badge is still injected on the mutated chip
        expect(getSiblingBadges(newChip)).toHaveLength(1);
        // Zero 250ms scheduleCelebrationCacheRefresh timers scheduled
        const refreshTimers = setTimeoutSpy.mock.calls.filter((call) => call[1] === 250);
        expect(refreshTimers).toHaveLength(0);
        expect(content.getOAuthCacheStateForTest().hasPendingRefreshTimer).toBe(false);

        // Advance well past refresh delay: zero full-grid scanCelebrationEvents calls on main
        jest.advanceTimersByTime(500);
        const fullGridScans = findChipsSpy.mock.calls.filter((call) => call[0] === main);
        expect(fullGridScans).toHaveLength(0);
        expect(getSpy).not.toHaveBeenCalled();
        expect(setSpy).not.toHaveBeenCalled();

        // Removing the chip still prunes its badge without scheduling a cache refresh
        setTimeoutSpy.mockClear();
        main.removeChild(newChip);
        observer.trigger([
          {
            type: 'childList',
            target: main,
            addedNodes: [],
            removedNodes: [newChip],
          },
        ]);
        jest.advanceTimersByTime(500);
        expect(content.getOAuthCacheStateForTest().hasPendingRefreshTimer).toBe(false);
        expect(setTimeoutSpy.mock.calls.filter((call) => call[1] === 250)).toHaveLength(0);
        expect(getSpy).not.toHaveBeenCalled();
        expect(setSpy).not.toHaveBeenCalled();
      } finally {
        findChipsSpy.mockRestore();
        getSpy.mockRestore();
        setSpy.mockRestore();
        setTimeoutSpy.mockRestore();
        jest.useRealTimers();
      }
    });

    it('preserves oauth_dated status across SPA [role="main"] swaps with collectCelebrations: false and 0 storage reads', () => {
      env.chrome.storage._localMap.autogifter_cached_celebrations = datedOAuthEvents;
      content.resetOAuthCacheStateForTest('unknown');
      content.loadCachedCelebrationsCacheForTest();

      const getSpy = jest.spyOn(env.chrome.storage.local, 'get');
      const setSpy = jest.spyOn(env.chrome.storage.local, 'set');
      const stringifySpy = jest.spyOn(JSON, 'stringify');

      try {
        for (let swap = 0; swap < 3; swap++) {
          const prevMain = env.document.querySelector('[role="main"]');
          if (prevMain && prevMain.parentNode) {
            prevMain.parentNode.removeChild(prevMain);
          }
          const nextMain = env.document.createElement('main');
          nextMain.setAttribute('role', 'main');
          const chip = env.document.createElement('div');
          chip.setAttribute('data-eventchip', 'true');
          chip.setAttribute('data-eventid', `evt-swap-${swap}`);
          chip.setAttribute('role', 'button');
          chip.setAttribute('aria-label', `Alex${swap}'s Birthday 🎂, All day, October 15, 2026`);
          const span = env.document.createElement('span');
          span.textContent = `Alex${swap}'s Birthday 🎂`;
          chip.appendChild(span);
          nextMain.appendChild(chip);
          env.document.body.appendChild(nextMain);

          content.initCalendarObserver();
          expect(getSiblingBadges(chip)).toHaveLength(1);
        }

        expect(content.getOAuthCacheStateForTest()).toEqual({
          status: 'oauth_dated',
          hasKnownDatedOAuthCache: true,
          hasPendingRefreshTimer: false,
        });
        expect(getSpy).not.toHaveBeenCalled();
        expect(setSpy).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();
      } finally {
        getSpy.mockRestore();
        setSpy.mockRestore();
        stringifySpy.mockRestore();
      }
    });

    it('gates initial scan while startup preload is unknown and runs one debounced fallback collection when preload resolves to dom_fallback', () => {
      jest.useFakeTimers();
      const { birthdayChip } = createCalendarGrid();
      const main = env.document.querySelector('[role="main"]')!;
      const origGet = env.chrome.storage.local.get;
      let deferredCallback: ((res: Record<string, any>) => void) | null = null;

      env.chrome.storage.local.get = ((keys: any, cb?: (res: Record<string, any>) => void) => {
        if (Array.isArray(keys) && keys.includes('autogifter_cached_celebrations') && cb) {
          deferredCallback = cb;
          return Promise.resolve({});
        }
        return origGet(keys, cb);
      }) as any;

      try {
        content.resetOAuthCacheStateForTest('unknown');
        content.loadCachedCelebrationsCacheForTest();
        expect(content.getOAuthCacheStateForTest().status).toBe('unknown');

        // Initial observer scan injects badges immediately with collectCelebrations: false while preload is pending
        const observer = content.initCalendarObserver(main);
        expect(observer).not.toBeNull();
        expect(getSiblingBadges(birthdayChip)).toHaveLength(1);
        expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toBeUndefined();

        // Restore real get so fallback persistence can read/write storage
        env.chrome.storage.local.get = origGet;
        expect(deferredCallback).not.toBeNull();

        // Preload resolves with DOM-only/empty cache -> transitions to dom_fallback and schedules 1 debounced pass
        deferredCallback!({
          autogifter_cached_celebrations: [
            {
              id: 'dom-only-1',
              recipientName: 'Old',
              source: 'dom',
              date: '2026-10-01',
              dateSource: 'dom_parsed',
            },
          ],
        });
        expect(content.getOAuthCacheStateForTest()).toEqual({
          status: 'dom_fallback',
          hasKnownDatedOAuthCache: false,
          hasPendingRefreshTimer: true,
        });

        jest.advanceTimersByTime(250);
        expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(2);
        expect(
          env.chrome.storage._localMap.autogifter_cached_celebrations.map(
            (c: any) => c.recipientName
          )
        ).toContain('Sarah');

        // Subsequent badge mutation in dom_fallback mode continues to update cache
        const addedChip = env.document.createElement('div');
        addedChip.setAttribute('data-eventchip', 'true');
        addedChip.setAttribute('data-eventid', 'evt-fallback-mut-1');
        addedChip.setAttribute('role', 'button');
        addedChip.setAttribute('aria-label', "Nora's Birthday 🎂, All day, November 3, 2026");
        const span = env.document.createElement('span');
        span.textContent = "Nora's Birthday 🎂";
        addedChip.appendChild(span);
        main.appendChild(addedChip);

        observer.trigger([
          {
            type: 'childList',
            target: main,
            addedNodes: [addedChip],
            removedNodes: [],
          },
        ]);
        jest.advanceTimersByTime(500);
        expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(3);
      } finally {
        env.chrome.storage.local.get = origGet;
        jest.useRealTimers();
      }
    });

    it('transitions via chrome.storage.onChanged between oauth_dated and dom_fallback, cancelling pending timers or scheduling one fallback pass', () => {
      jest.useFakeTimers();
      createCalendarGrid();
      const main = env.document.querySelector('[role="main"]')!;
      env.chrome.storage._localMap.autogifter_cached_celebrations = datedOAuthEvents;
      content.resetOAuthCacheStateForTest('unknown');
      content.loadCachedCelebrationsCacheForTest();

      const observer = content.initCalendarObserver(main);
      expect(observer).not.toBeNull();
      expect(content.getOAuthCacheStateForTest().status).toBe('oauth_dated');

      try {
        // 1. Clearing dated OAuth cache transitions to dom_fallback and schedules one fallback refresh
        env.chrome.storage.local.remove(['autogifter_cached_celebrations']);
        expect(content.getOAuthCacheStateForTest()).toEqual({
          status: 'dom_fallback',
          hasKnownDatedOAuthCache: false,
          hasPendingRefreshTimer: true,
        });

        jest.advanceTimersByTime(250);
        expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(2);

        // 2. Writing a dated OAuth cache cancels any pending cacheRefreshTimer and prevents DOM overwrite
        const mutChip = env.document.createElement('div');
        mutChip.setAttribute('data-eventchip', 'true');
        mutChip.setAttribute('data-eventid', 'evt-cancel-timer-1');
        mutChip.setAttribute('role', 'button');
        mutChip.setAttribute('aria-label', "Owen's Birthday 🎂, All day, December 4, 2026");
        const span = env.document.createElement('span');
        span.textContent = "Owen's Birthday 🎂";
        mutChip.appendChild(span);
        main.appendChild(mutChip);

        observer.trigger([
          {
            type: 'childList',
            target: main,
            addedNodes: [mutChip],
            removedNodes: [],
          },
        ]);
        // Flush 150ms debounce so the 250ms cacheRefreshTimer is scheduled
        jest.advanceTimersByTime(150);
        expect(content.getOAuthCacheStateForTest().hasPendingRefreshTimer).toBe(true);

        // OAuth sync arrives before the 250ms timer fires
        env.chrome.storage.local.set({ autogifter_cached_celebrations: datedOAuthEvents });
        expect(content.getOAuthCacheStateForTest()).toEqual({
          status: 'oauth_dated',
          hasKnownDatedOAuthCache: true,
          hasPendingRefreshTimer: false,
        });

        jest.advanceTimersByTime(500);
        expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toEqual(
          datedOAuthEvents
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('merges explicit scanCelebrationEvents and handleRuntimeMessage scan_calendar results into dated OAuth cache without overwriting OAuth dates', () => {
      createCalendarGrid();
      const main = env.document.querySelector('[role="main"]')!;
      env.chrome.storage._localMap.autogifter_cached_celebrations = datedOAuthEvents;
      content.resetOAuthCacheStateForTest('unknown');
      content.loadCachedCelebrationsCacheForTest();

      const setSpy = jest.spyOn(env.chrome.storage.local, 'set');
      try {
        const directScanned = content.scanCelebrationEvents(main);
        expect(directScanned).toHaveLength(2);
        expect(directScanned.map((c: any) => c.recipientName)).toContain('Sarah');

        const sendResponse = jest.fn();
        const handled = content.handleRuntimeMessage({ action: 'scan_calendar' }, {}, sendResponse);
        expect(handled).toBe(true);
        expect(sendResponse).toHaveBeenCalledWith(
          expect.objectContaining({
            ok: true,
            count: 2,
          })
        );
        expect(setSpy).toHaveBeenCalledTimes(1);
        const merged = env.chrome.storage._localMap.autogifter_cached_celebrations;
        expect(merged).toHaveLength(3);
        expect(merged[0]).toEqual(datedOAuthEvents[0]);
        expect(merged.map((c: any) => c.recipientName)).toContain('Sarah');
      } finally {
        setSpy.mockRestore();
      }
    });

    it('benchmark: eliminates full-grid celebration rescans and storage.local.get reads across 200 chips, 10 badge mutations, and 5 SPA view swaps for OAuth users', () => {
      jest.useFakeTimers({ doNotFake: ['hrtime', 'performance'] });
      const adapter = (global as any).AutoGifterCalendarDomAdapter;
      const CHIP_COUNT = 200;
      const MUTATION_COUNT = 10;
      const SWAP_COUNT = 5;

      function mount200ChipGrid(viewIndex: number): MockElement {
        const existingMain = env.document.querySelector('[role="main"]');
        if (existingMain && existingMain.parentNode) {
          existingMain.parentNode.removeChild(existingMain);
        }
        const main = env.document.createElement('main');
        main.setAttribute('role', 'main');
        for (let i = 0; i < CHIP_COUNT; i++) {
          const chip = env.document.createElement('div');
          chip.setAttribute('data-eventchip', 'true');
          chip.setAttribute('data-eventid', `evt-bench-v${viewIndex}-c${i}`);
          chip.setAttribute('role', 'button');
          const isCelebration = i % 5 === 0;
          const title = isCelebration ? `Friend${i}'s Birthday 🎂` : `Project Sync #${i}`;
          chip.setAttribute('aria-label', `${title}, All day, October ${(i % 28) + 1}, 2026`);
          const span = env.document.createElement('span');
          span.textContent = title;
          chip.appendChild(span);
          main.appendChild(chip);
        }
        env.document.body.appendChild(main);
        return main;
      }

      function appendMutationChip(main: MockElement, idx: number, prefix: string): MockElement {
        const chip = env.document.createElement('div');
        chip.setAttribute('data-eventchip', 'true');
        chip.setAttribute('data-eventid', `evt-${prefix}-${idx}`);
        chip.setAttribute('role', 'button');
        chip.setAttribute(
          'aria-label',
          `Guest${idx}'s Birthday 🎂, All day, November ${(idx % 28) + 1}, 2026`
        );
        const span = env.document.createElement('span');
        span.textContent = `Guest${idx}'s Birthday 🎂`;
        chip.appendChild(span);
        main.appendChild(chip);
        return chip;
      }

      env.chrome.storage._localMap.autogifter_cached_celebrations = datedOAuthEvents;
      const findChipsSpy = jest.spyOn(adapter, 'findEventChips');
      const getSpy = jest.spyOn(env.chrome.storage.local, 'get');

      try {
        // --- Baseline (pre-fix behavior: reset OAuth cache on each view swap + full-grid scanCelebrationEvents on each mutation) ---
        findChipsSpy.mockClear();
        getSpy.mockClear();
        const baselineStartNs = process.hrtime.bigint();
        let baselineMain: MockElement = env.document.body;
        let baselineObserver: any = null;
        for (let s = 0; s < SWAP_COUNT; s++) {
          content.resetOAuthCacheStateForTest('dom_fallback');
          baselineMain = mount200ChipGrid(s);
          baselineObserver = content.initCalendarObserver(baselineMain);
        }
        for (let m = 0; m < MUTATION_COUNT; m++) {
          const mutChip = appendMutationChip(baselineMain, m, 'base');
          baselineObserver.trigger([
            {
              type: 'childList',
              target: baselineMain,
              addedNodes: [mutChip],
              removedNodes: [],
            },
          ]);
          jest.advanceTimersByTime(150);
          // Pre-fix flushPendingScans unconditionally ran scanCelebrationEvents(main) after 250ms
          content.scanCelebrationEvents(baselineMain);
        }
        const baselineElapsedMs = Number(process.hrtime.bigint() - baselineStartNs) / 1e6;
        const baselineFindChipsCalls = findChipsSpy.mock.calls.length;
        const baselineFullGridFindCalls = findChipsSpy.mock.calls.filter(
          (call: any[]) =>
            call[0] && call[0].getAttribute && call[0].getAttribute('role') === 'main'
        ).length;
        const baselineStorageGetCalls = getSpy.mock.calls.length;

        // --- Post-fix (preloaded OAuth cache preserved across swaps + mutation refresh gated) ---
        content.resetOAuthCacheStateForTest('unknown');
        content.loadCachedCelebrationsCacheForTest();
        findChipsSpy.mockClear();
        getSpy.mockClear();
        const postFixStartNs = process.hrtime.bigint();
        let postFixMain: MockElement = env.document.body;
        let postFixObserver: any = null;
        for (let s = 0; s < SWAP_COUNT; s++) {
          postFixMain = mount200ChipGrid(s + 100);
          postFixObserver = content.initCalendarObserver(postFixMain);
        }
        for (let m = 0; m < MUTATION_COUNT; m++) {
          const mutChip = appendMutationChip(postFixMain, m, 'opt');
          postFixObserver.trigger([
            {
              type: 'childList',
              target: postFixMain,
              addedNodes: [mutChip],
              removedNodes: [],
            },
          ]);
          jest.advanceTimersByTime(500);
        }
        const postFixElapsedMs = Number(process.hrtime.bigint() - postFixStartNs) / 1e6;
        const postFixFindChipsCalls = findChipsSpy.mock.calls.length;
        const postFixFullGridFindCalls = findChipsSpy.mock.calls.filter(
          (call: any[]) =>
            call[0] && call[0].getAttribute && call[0].getAttribute('role') === 'main'
        ).length;
        const postFixStorageGetCalls = getSpy.mock.calls.length;

        // Record benchmark metrics for regression visibility
        expect({
          baselineFindChipsCalls,
          postFixFindChipsCalls,
          baselineFullGridFindCalls,
          postFixFullGridFindCalls,
          baselineStorageGetCalls,
          postFixStorageGetCalls,
          baselineElapsedMs: Number(baselineElapsedMs.toFixed(2)),
          postFixElapsedMs: Number(postFixElapsedMs.toFixed(2)),
        }).toMatchObject({
          baselineFullGridFindCalls: SWAP_COUNT + MUTATION_COUNT,
          postFixFullGridFindCalls: SWAP_COUNT,
          baselineStorageGetCalls: SWAP_COUNT + MUTATION_COUNT,
          postFixStorageGetCalls: 0,
        });

        // Strict regression assertions: fail immediately if OAuth gate or swap preservation is removed
        expect(postFixFindChipsCalls).toBeLessThan(baselineFindChipsCalls);
        expect(postFixFullGridFindCalls).toBe(SWAP_COUNT);
        expect(postFixStorageGetCalls).toBe(0);
        expect(baselineElapsedMs).toBeGreaterThanOrEqual(0);
        expect(postFixElapsedMs).toBeGreaterThanOrEqual(0);
        expect(postFixElapsedMs).toBeLessThan(baselineElapsedMs);
      } finally {
        findChipsSpy.mockRestore();
        getSpy.mockRestore();
        jest.useRealTimers();
      }
    });
  });

  describe('Batched badge layout reads/writes and rAF resize coalescing', () => {
    function createTrackedCelebrationChip(
      grid: MockElement,
      index: number,
      geometry: { left: number; top: number; width: number; height: number }
    ): MockElement {
      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventchip', '');
      chip.setAttribute('data-eventid', `batch-evt-${index}`);
      chip.setAttribute(
        'aria-label',
        `Friend ${index}'s Birthday 🎂, All day, Monday, October ${index + 1}, 2026`
      );
      const span = env.document.createElement('span');
      span.textContent = `Friend ${index}'s Birthday 🎂`;
      chip.appendChild(span);
      Object.assign(chip as any, {
        offsetLeft: geometry.left,
        offsetTop: geometry.top,
        offsetWidth: geometry.width,
        offsetHeight: geometry.height,
      });
      grid.appendChild(chip);
      return chip;
    }

    function instrumentChipGeometry(
      chip: MockElement,
      state: { left: number; top: number; width: number; height: number },
      onRead: (prop: string) => void
    ): void {
      Object.defineProperties(chip, {
        offsetLeft: {
          configurable: true,
          get: () => {
            onRead('offsetLeft');
            return state.left;
          },
        },
        offsetTop: {
          configurable: true,
          get: () => {
            onRead('offsetTop');
            return state.top;
          },
        },
        offsetWidth: {
          configurable: true,
          get: () => {
            onRead('offsetWidth');
            return state.width;
          },
        },
        offsetHeight: {
          configurable: true,
          get: () => {
            onRead('offsetHeight');
            return state.height;
          },
        },
      });
    }

    function instrumentBadgeStyleWrites(
      badge: MockElement,
      onWrite: (prop: 'left' | 'top', value: string) => void
    ): void {
      let leftVal = badge.style.left || '';
      let topVal = badge.style.top || '';
      Object.defineProperties(badge.style, {
        left: {
          configurable: true,
          get: () => leftVal,
          set: (val: string) => {
            leftVal = val;
            onWrite('left', val);
          },
        },
        top: {
          configurable: true,
          get: () => topVal,
          set: (val: string) => {
            topVal = val;
            onWrite('top', val);
          },
        },
      });
    }

    it('repositionTrackedBadges completes all offset geometry reads before any badge.style write', () => {
      const grid = env.document.createElement('div');
      grid.setAttribute('role', 'main');
      env.document.body.appendChild(grid);

      const states = [
        { left: 10, top: 20, width: 180, height: 28 },
        { left: 200, top: 40, width: 160, height: 60 },
        { left: 380, top: 60, width: 150, height: 24 },
        { left: 540, top: 80, width: 140, height: 50 },
      ];
      const chips = states.map((s, idx) => createTrackedCelebrationChip(grid, idx, s));
      expect(content.scanAndInjectBadges(env.document.body)).toBe(4);

      const ops: string[] = [];
      chips.forEach((chip, idx) => {
        const badge = getSiblingBadge(chip)!;
        expect(badge).not.toBeNull();
        // Shift chip geometry so every badge requires a style write
        states[idx].left += 15;
        states[idx].top += 10;
        instrumentChipGeometry(chip, states[idx], (prop) => ops.push(`read:${idx}:${prop}`));
        instrumentBadgeStyleWrites(badge, (prop) => ops.push(`write:${idx}:${prop}`));
      });

      content.repositionTrackedBadges();

      const readIndices = ops
        .map((op, i) => (op.startsWith('read:') ? i : -1))
        .filter((i) => i >= 0);
      const writeIndices = ops
        .map((op, i) => (op.startsWith('write:') ? i : -1))
        .filter((i) => i >= 0);

      expect(readIndices.length).toBeGreaterThanOrEqual(16);
      expect(writeIndices.length).toBe(8);
      expect(Math.max(...readIndices)).toBeLessThan(Math.min(...writeIndices));

      // Verify exact coordinates were applied
      expect(getSiblingBadge(chips[0])!.style.left).toBe('179px');
      expect(getSiblingBadge(chips[0])!.style.top).toBe('32px');
      expect(getSiblingBadge(chips[1])!.style.left).toBe('349px');
      expect(getSiblingBadge(chips[1])!.style.top).toBe('54px');
    });

    it('scanCalendarChips completes all insertBefore DOM mutations before geometry reads and style writes', () => {
      const grid = env.document.createElement('div');
      grid.setAttribute('role', 'main');
      env.document.body.appendChild(grid);

      const states = [
        { left: 10, top: 20, width: 180, height: 28 },
        { left: 210, top: 50, width: 160, height: 60 },
        { left: 410, top: 80, width: 140, height: 20 },
      ];
      const chips = states.map((s, idx) => createTrackedCelebrationChip(grid, idx, s));
      const ops: string[] = [];

      chips.forEach((chip, idx) => {
        instrumentChipGeometry(chip, states[idx], (prop) => ops.push(`read:${idx}:${prop}`));
      });

      const origInsertBefore = grid.insertBefore.bind(grid);
      grid.insertBefore = ((newNode: MockElement, refNode: MockElement | null) => {
        ops.push(`insert:${ops.length}`);
        instrumentBadgeStyleWrites(newNode, (prop) => ops.push(`write:${prop}`));
        return origInsertBefore(newNode, refNode);
      }) as typeof grid.insertBefore;

      expect(content.scanAndInjectBadges(env.document.body)).toBe(3);

      const insertIndices = ops
        .map((op, i) => (op.startsWith('insert:') ? i : -1))
        .filter((i) => i >= 0);
      const readIndices = ops
        .map((op, i) => (op.startsWith('read:') ? i : -1))
        .filter((i) => i >= 0);
      const writeIndices = ops
        .map((op, i) => (op.startsWith('write:') ? i : -1))
        .filter((i) => i >= 0);

      expect(insertIndices.length).toBe(3);
      expect(readIndices.length).toBeGreaterThanOrEqual(12);
      expect(writeIndices.length).toBe(6);

      // Strict 3-phase order: all DOM inserts -> all geometry reads -> all style writes
      expect(Math.max(...insertIndices)).toBeLessThan(Math.min(...readIndices));
      expect(Math.max(...readIndices)).toBeLessThan(Math.min(...writeIndices));
    });

    it('skips redundant badge.style.left and badge.style.top writes when coordinates are unchanged', () => {
      const grid = env.document.createElement('div');
      grid.setAttribute('role', 'main');
      env.document.body.appendChild(grid);

      const state = { left: 10, top: 40, width: 180, height: 28 };
      const chip = createTrackedCelebrationChip(grid, 0, state);
      expect(content.scanAndInjectBadges(env.document.body)).toBe(1);

      const badge = getSiblingBadge(chip)!;
      expect(badge.style.left).toBe('164px');
      expect(badge.style.top).toBe('42px');

      const writes: Array<{ prop: string; value: string }> = [];
      instrumentChipGeometry(chip, state, () => {});
      instrumentBadgeStyleWrites(badge, (prop, value) => writes.push({ prop, value }));

      // Unchanged geometry -> zero style writes via repositionTrackedBadges, positionBadgeForChip, and scanAndInjectBadges
      content.repositionTrackedBadges();
      content.positionBadgeForChip(chip, badge);
      content.scanAndInjectBadges(env.document.body);
      expect(writes).toHaveLength(0);

      // Change only horizontal coordinate -> only style.left is written
      state.left = 25;
      content.repositionTrackedBadges();
      expect(writes).toEqual([{ prop: 'left', value: '179px' }]);

      // Change only vertical coordinate -> only style.top is written
      writes.length = 0;
      state.top = 70;
      content.repositionTrackedBadges();
      expect(writes).toEqual([{ prop: 'top', value: '72px' }]);
    });

    it('coalesces burst window resize events into one requestAnimationFrame reposition per frame', () => {
      const rafCallbacks: Array<(ts: number) => void> = [];
      const rafSpy = jest.fn((cb: (ts: number) => void) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      env.window.requestAnimationFrame = rafSpy;

      try {
        const grid = env.document.createElement('div');
        grid.setAttribute('role', 'main');
        env.document.body.appendChild(grid);

        const state = { left: 10, top: 40, width: 180, height: 28 };
        const chip = createTrackedCelebrationChip(grid, 0, state);
        content.initCalendarObserver(env.document.body);

        const badge = getSiblingBadge(chip)!;
        expect(badge.style.left).toBe('164px');
        expect(badge.style.top).toBe('42px');

        let readCount = 0;
        let writeCount = 0;
        instrumentChipGeometry(chip, state, () => {
          readCount++;
        });
        instrumentBadgeStyleWrites(badge, () => {
          writeCount++;
        });

        // Dispatch 10 burst resize events within a single animation frame
        for (let i = 1; i <= 10; i++) {
          state.left = 10 + i * 5;
          state.width = 180 - i * 2;
          env.document.dispatchEvent(new MockEvent('resize'));
        }

        // Only one rAF scheduled and zero synchronous layout reads/writes before frame runs
        expect(rafSpy).toHaveBeenCalledTimes(1);
        expect(rafCallbacks).toHaveLength(1);
        expect(readCount).toBe(0);
        expect(writeCount).toBe(0);

        // Flush the animation frame -> single reposition using the latest chip geometry
        // state.left = 60, state.width = 160 -> left = 60 + 160 - 24 - 2 = 194px
        rafCallbacks.shift()!(16.7);
        expect(badge.style.left).toBe('194px');
        expect(badge.style.top).toBe('42px');
        expect(writeCount).toBe(1); // Only left changed; top was skipped by dirty check

        // Subsequent resize after frame completes schedules a new rAF
        state.top = 60;
        env.document.dispatchEvent(new MockEvent('resize'));
        expect(rafSpy).toHaveBeenCalledTimes(2);
        rafCallbacks.shift()!(33.4);
        expect(badge.style.top).toBe('62px');
      } finally {
        delete env.window.requestAnimationFrame;
      }
    });

    it('preserves immediate badge positioning when injectBadge is called directly', () => {
      const grid = env.document.createElement('div');
      grid.setAttribute('role', 'main');
      env.document.body.appendChild(grid);

      const chip = createTrackedCelebrationChip(grid, 0, {
        left: 20,
        top: 30,
        width: 150,
        height: 28,
      });

      const badge = content.injectBadge(
        chip,
        {
          isCelebration: true,
          celebrationType: 'birthday',
          recipientName: 'Friend 0',
          confidenceScore: 95,
        },
        "Friend 0's Birthday 🎂"
      );

      expect(badge).not.toBeNull();
      // left = 20 + 150 - 24 - 2 = 144px, top = 30 + round((28 - 24) / 2) = 32px
      expect(badge.style.left).toBe('144px');
      expect(badge.style.top).toBe('32px');
    });

    it('benchmark: reduces forced synchronous layouts from O(B) / O(F*B) to <= 1 per pass', () => {
      const BADGE_COUNT = 20;
      const RESIZE_BURST = 10;

      // Helper modeling browser layout invalidation:
      // Any DOM mutation or style write marks layout dirty; any offset* read while dirty
      // forces a synchronous layout and clears the dirty bit.
      function runLegacyInterleavedReposition(count: number): number {
        let layoutDirty = true;
        let forcedLayouts = 0;
        for (let i = 0; i < count; i++) {
          if (layoutDirty) {
            forcedLayouts++;
            layoutDirty = false;
          }
          // Legacy interleaved write immediately dirties layout for the next badge's read
          layoutDirty = true;
        }
        return forcedLayouts;
      }

      const legacyScanForcedLayouts = runLegacyInterleavedReposition(BADGE_COUNT);
      const legacyResizeBurstForcedLayouts =
        runLegacyInterleavedReposition(BADGE_COUNT) * RESIZE_BURST;

      // Now measure actual batched implementation across B = 20 celebration chips
      const grid = env.document.createElement('div');
      grid.setAttribute('role', 'main');
      env.document.body.appendChild(grid);

      let layoutDirty = false;
      let scanForcedLayouts = 0;
      const states = Array.from({ length: BADGE_COUNT }, (_, idx) => ({
        left: 10 + idx * 12,
        top: 20 + idx * 8,
        width: 180,
        height: 28,
      }));
      const chips = states.map((s, idx) => createTrackedCelebrationChip(grid, idx, s));

      chips.forEach((chip, idx) => {
        instrumentChipGeometry(chip, states[idx], () => {
          if (layoutDirty) {
            scanForcedLayouts++;
            layoutDirty = false;
          }
        });
      });

      const origInsertBefore = grid.insertBefore.bind(grid);
      grid.insertBefore = ((newNode: MockElement, refNode: MockElement | null) => {
        layoutDirty = true;
        instrumentBadgeStyleWrites(newNode, () => {
          layoutDirty = true;
        });
        return origInsertBefore(newNode, refNode);
      }) as typeof grid.insertBefore;

      expect(content.scanAndInjectBadges(env.document.body)).toBe(BADGE_COUNT);
      expect(legacyScanForcedLayouts).toBe(BADGE_COUNT);
      expect(scanForcedLayouts).toBeLessThanOrEqual(1);

      // Measure rAF-coalesced resize burst across F = 10 resize events on B = 20 badges
      const rafQueue: Array<(ts: number) => void> = [];
      env.window.requestAnimationFrame = (cb: (ts: number) => void) => {
        rafQueue.push(cb);
        return rafQueue.length;
      };

      try {
        content.initCalendarObserver(env.document.body);
        layoutDirty = true;
        let resizeForcedLayouts = 0;
        chips.forEach((chip, idx) => {
          instrumentChipGeometry(chip, states[idx], () => {
            if (layoutDirty) {
              resizeForcedLayouts++;
              layoutDirty = false;
            }
          });
        });

        for (let f = 0; f < RESIZE_BURST; f++) {
          states.forEach((s) => {
            s.left += 2;
          });
          env.document.dispatchEvent(new MockEvent('resize'));
        }

        expect(rafQueue).toHaveLength(1);
        rafQueue.shift()!(16.7);

        expect(legacyResizeBurstForcedLayouts).toBe(BADGE_COUNT * RESIZE_BURST);
        expect(resizeForcedLayouts).toBeLessThanOrEqual(1);
      } finally {
        delete env.window.requestAnimationFrame;
      }
    });

    it('rejects overflow calendar dates and preserves year bounds across extractDateFromChip and extractEventDateFromChip', () => {
      const refDate = new Date(2026, 1, 20, 10, 0, 0); // Feb 20, 2026

      // Overflow date 2026-02-30 must be rejected by both extractDateFromChip and extractEventDateFromChip
      const overflowIsoChip = env.document.createElement('div');
      overflowIsoChip.setAttribute('aria-label', "Pat's Birthday, 2026-02-30");
      expect(content.extractDateFromChip(overflowIsoChip, refDate)).toEqual({
        date: null,
        daysUntil: null,
        dateSource: 'dom_unknown',
      });
      expect(content.extractEventDateFromChip(overflowIsoChip, refDate)).toEqual({
        date: '2026-02-20',
        daysUntil: 0,
        extracted: false,
      });

      // Overflow date 2026-04-31 must also be rejected
      const overflowTextChip = env.document.createElement('div');
      overflowTextChip.setAttribute('aria-label', "Sam's Birthday, April 31, 2026");
      expect(content.extractDateFromChip(overflowTextChip, refDate)).toEqual({
        date: null,
        daysUntil: null,
        dateSource: 'dom_unknown',
      });
      expect(content.extractEventDateFromChip(overflowTextChip, refDate)).toEqual({
        date: '2026-02-20',
        daysUntil: 0,
        extracted: false,
      });

      // Unified year bounds: packed datekey for year 2150 is accepted consistently by both
      // extractDateFromChip and extractEventDateFromChip (<=2200), while >2200 is rejected by both
      const packed2150 = ((2150 - 1970) << 9) | (5 << 5) | 15;
      const cell2150 = env.document.createElement('div');
      cell2150.setAttribute('data-datekey', String(packed2150));
      const chip2150 = env.document.createElement('div');
      chip2150.textContent = "Future's Birthday";
      cell2150.appendChild(chip2150);

      expect(content.extractDateFromChip(chip2150, refDate)).toMatchObject({
        date: '2150-05-15',
        dateSource: 'dom_parsed',
      });
      expect(content.extractEventDateFromChip(chip2150, refDate)).toMatchObject({
        date: '2150-05-15',
        extracted: true,
      });

      const packed2250 = ((2250 - 1970) << 9) | (5 << 5) | 15;
      const cell2250 = env.document.createElement('div');
      cell2250.setAttribute('data-datekey', String(packed2250));
      const chip2250 = env.document.createElement('div');
      chip2250.textContent = "Far Future's Birthday";
      cell2250.appendChild(chip2250);

      expect(content.extractDateFromChip(chip2250, refDate)).toEqual({
        date: null,
        daysUntil: null,
        dateSource: 'dom_unknown',
      });
      expect(content.extractEventDateFromChip(chip2250, refDate)).toEqual({
        date: '2026-02-20',
        daysUntil: 0,
        extracted: false,
      });
    });

    it('renders turning-age and milestone pills in openGiftModal header and interpolates milestoneNumber into the modal greeting', () => {
      const modal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's 30th Birthday (1996)",
        eventDate: '2026-11-15',
        milestoneNumber: 30,
        milestoneLabel: '30th Birthday',
        isMilestone: true,
      });

      const occasionPill = modal?.querySelector('.autogifter-occasion-pill');
      expect(occasionPill).not.toBeNull();
      expect(occasionPill?.textContent).toBe('🎂 30th Birthday');

      const milestonePill = modal?.querySelector('.autogifter-milestone-pill');
      expect(milestonePill).not.toBeNull();
      expect(milestonePill?.textContent).toBe('✨ Milestone');

      const textarea = modal?.querySelector('.autogifter-greeting-input') as any;
      expect(textarea?.value).toContain('Happy 30th Birthday, Sarah!');

      // Switching tone preserves ordinal age in greeting
      const funPill = modal
        ?.querySelectorAll('.autogifter-tone-pill')
        .find((p: any) => p.dataset.tone === 'fun') as any;
      expect(funPill).toBeDefined();
      funPill.click();
      expect(textarea?.value).toContain('30th Birthday');

      content.closeGiftModal();
    });

    it('extracts milestone metadata from calendar chip title and date during scanCelebrationEvents', () => {
      const chip = env.document.createElement('div');
      chip.setAttribute('data-eventchip', 'true');
      chip.setAttribute('data-eventid', 'evt-sarah-1996');
      chip.setAttribute('role', 'button');
      chip.setAttribute(
        'aria-label',
        "Sarah's Birthday (1996), All day, Sunday, November 15, 2026"
      );
      const span = env.document.createElement('span');
      span.textContent = "Sarah's Birthday (1996)";
      chip.appendChild(span);
      env.document.body.appendChild(chip);

      const celebrations = content.scanCelebrationEvents(env.document.body);
      const sarah = celebrations.find((c: any) => c.recipientName === 'Sarah');
      expect(sarah).toBeDefined();
      expect(sarah.milestoneNumber).toBe(30);
      expect(sarah.milestoneLabel).toBe('30th Birthday');
      expect(sarah.isMilestone).toBe(true);
    });
  });

  describe('Recipient Profile Persistence & Live Sync in Calendar Overlay Modal', () => {
    it('hydrates saved profile on modal open, auto-saves edits, and syncs live via chrome.storage.onChanged', () => {
      jest.useFakeTimers();
      try {
        const localStore: Record<string, any> = {
          autogifter_recipient_profiles: {
            'sarah chen': {
              tone: 'fun',
              relationship: 'family',
              notes: 'Loves yellow lilies',
              tags: ['Peonies'],
              updatedAt: 1000,
            },
          },
        };
        const changeListeners: Array<(changes: any, areaName?: string) => void> = [];
        (global as any).chrome.storage = {
          local: {
            get: jest.fn((keys: any, cb: any) => {
              const out: Record<string, any> = {};
              const arr = Array.isArray(keys) ? keys : [keys];
              arr.forEach((k) => {
                if (localStore[k] !== undefined) out[k] = localStore[k];
              });
              if (cb) cb(out);
            }),
            set: jest.fn((items: any, cb: any) => {
              Object.assign(localStore, items);
              if (cb) cb();
            }),
          },
          sync: {
            get: jest.fn((_keys: any, cb: any) => {
              if (cb) cb({});
            }),
            set: jest.fn((_items: any, cb: any) => {
              if (cb) cb();
            }),
          },
          onChanged: {
            addListener: jest.fn((fn: any) => changeListeners.push(fn)),
          },
        };

        jest.resetModules();
        const freshContent = require('../../extension/content/content.js');
        freshContent.openGiftModal({
          recipientName: 'Sarah Chen',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Sarah Chen's Birthday",
        });

        const host = env.document.getElementById('autogifter-modal-host') as any;
        expect(host).toBeTruthy();
        const root = host.shadowRoot;

        const relSelect = root.querySelector('.autogifter-relationship-select') as any;
        const notesInput = root.querySelector('.autogifter-gift-notes-input') as any;
        const funPill = root
          .querySelectorAll('.autogifter-tone-pill')
          .find((b: any) => b.dataset && b.dataset.tone === 'fun');
        expect(relSelect.value).toBe('family');
        expect(notesInput.value).toBe('Loves yellow lilies');
        expect(funPill.classList.contains('active')).toBe(true);
        expect(root.querySelectorAll('.autogifter-tag-chip')).toHaveLength(1);

        // Edit Gift Notes -> debounced 400ms save
        notesInput.value = 'Prefers experiences over mugs';
        notesInput.dispatchEvent({ type: 'input' });
        jest.advanceTimersByTime(450);
        expect(localStore.autogifter_recipient_profiles['sarah chen'].notes).toBe(
          'Prefers experiences over mugs'
        );

        // Simulate cross-surface update from popup via chrome.storage.onChanged
        changeListeners.forEach((fn) =>
          fn(
            {
              autogifter_recipient_profiles: {
                newValue: {
                  'sarah chen': {
                    tone: 'formal',
                    relationship: 'colleague',
                    notes: 'Edited from popup',
                    tags: ['Peonies', 'Tea'],
                    updatedAt: 2000,
                  },
                },
              },
            },
            'local'
          )
        );
        expect(relSelect.value).toBe('colleague');
        expect(notesInput.value).toBe('Edited from popup');
        expect(root.querySelectorAll('.autogifter-tag-chip')).toHaveLength(2);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('Recipient region persistence, cross-surface sync, and zero-FloristOne International mode', () => {
    it('persists recipientRegion to chrome.storage.sync, syncs live on storage.onChanged, and blocks all FloristOne leaks in International mode', () => {
      const syncStore: Record<string, any> = { recipientRegion: 'GLOBAL' };
      const changeListeners: Array<(changes: any, areaName: string) => void> = [];
      const origCore = (global as any).AutoGifterCore;
      const origGetPartners = origCore?.getPartnersForSurface;

      (global as any).chrome.storage = {
        sync: {
          get: jest.fn((keys: any, cb?: (res: any) => void) => {
            const out: Record<string, any> = {};
            const list = Array.isArray(keys) ? keys : [keys];
            list.forEach((k: string) => {
              if (k in syncStore) out[k] = syncStore[k];
            });
            if (cb) cb(out);
            return Promise.resolve(out);
          }),
          set: jest.fn((obj: Record<string, any>, cb?: () => void) => {
            Object.assign(syncStore, obj);
            if (cb) cb();
            return Promise.resolve();
          }),
        },
        local: {
          get: jest.fn((_keys: any, cb?: (res: any) => void) => {
            if (cb) cb({});
            return Promise.resolve({});
          }),
          set: jest.fn((_obj: any, cb?: () => void) => {
            if (cb) cb();
            return Promise.resolve();
          }),
        },
        onChanged: {
          addListener: jest.fn((fn: any) => changeListeners.push(fn)),
        },
      };

      if (origCore) {
        origCore.getPartnersForSurface = jest.fn((opts?: any) => {
          const r = typeof opts === 'string' ? opts : opts?.region || 'US';
          return {
            partners: [],
            digitalGiftCards: [],
            isNorthAmerica: r === 'US' || r === 'CA',
            region: r,
            floralNotice: 'US & Canada delivery',
          };
        });
      }

      try {
        jest.resetModules();
        const freshContent = require('../../extension/content/content.js');
        freshContent.openGiftModal({
          recipientName: 'Aarav Patel',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Aarav Patel's Birthday",
        });

        const host = env.document.getElementById('autogifter-modal-host') as any;
        expect(host).toBeTruthy();
        const root = host.shadowRoot;

        // Unified region labels
        const regionLabel = root.querySelector('.autogifter-region-label');
        expect(regionLabel?.textContent).toContain('Recipient Region');
        const regionBtns = root.querySelectorAll('.autogifter-region-pill') as any[];
        const usBtn = regionBtns.find(
          (b: any) =>
            (b.getAttribute && b.getAttribute('data-region') === 'US') ||
            (b.dataset && b.dataset.region === 'US') ||
            String(b.textContent || '').includes('US & Canada')
        );
        const globalBtn = regionBtns.find(
          (b: any) =>
            (b.getAttribute && b.getAttribute('data-region') === 'GLOBAL') ||
            (b.dataset && b.dataset.region === 'GLOBAL') ||
            String(b.textContent || '').includes('International')
        );
        expect(usBtn?.textContent).toContain('US & Canada');
        expect(globalBtn?.textContent).toContain('International');
        expect(globalBtn.classList.contains('active')).toBe(true);

        // Zero floristone.com links anywhere in modal shadow DOM
        const anchors = root.querySelectorAll('a');
        const floristAnchors = anchors.filter((a: any) =>
          String(a.href || a.getAttribute('href') || '')
            .toLowerCase()
            .includes('floristone.com')
        );
        expect(floristAnchors).toHaveLength(0);

        // Affiliate disclosure and Flowers tab hidden; Gift Cards tab NOT disabled
        const disclosure = root.querySelector('.autogifter-modal-disclosure') as any;
        const tabs = root.querySelectorAll('.autogifter-tab-btn') as any[];
        const flowersTab = tabs.find(
          (b: any) =>
            (b.getAttribute && b.getAttribute('data-tab') === 'flowers') ||
            (b.dataset && b.dataset.tab === 'flowers') ||
            String(b.textContent || '').includes('Flowers')
        );
        const giftCardsTab = tabs.find(
          (b: any) =>
            (b.getAttribute && b.getAttribute('data-tab') === 'giftcards') ||
            (b.dataset && b.dataset.tab === 'giftcards') ||
            String(b.textContent || '').includes('Gift Cards')
        );
        expect(disclosure.classList.contains('autogifter-panel-hidden')).toBe(true);
        expect(flowersTab.classList.contains('autogifter-panel-hidden')).toBe(true);
        expect(giftCardsTab.classList.contains('autogifter-panel-hidden')).toBe(false);
        expect(giftCardsTab.disabled).toBe(false);

        // Clean international empty state with one-click Switch to US & Canada
        const emptyState = root.querySelector('.autogifter-intl-empty-state');
        expect(emptyState).toBeTruthy();
        const switchBtn = root.querySelector('.autogifter-intl-switch-btn') as any;
        expect(switchBtn).toBeTruthy();
        expect(switchBtn.textContent).toContain('Switch to US & Canada');

        // Clicking Switch to US & Canada updates region and persists 'US' to chrome.storage.sync
        switchBtn.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
        expect(syncStore.recipientRegion).toBe('US');
        expect(usBtn.classList.contains('active')).toBe(true);
        expect(disclosure.classList.contains('autogifter-panel-hidden')).toBe(false);
        expect(flowersTab.classList.contains('autogifter-panel-hidden')).toBe(false);
        expect(giftCardsTab.classList.contains('autogifter-panel-hidden')).toBe(true);
        expect(giftCardsTab.disabled).toBe(true);

        // Live sync back to GLOBAL via chrome.storage.onChanged
        changeListeners.forEach((fn) =>
          fn({ recipientRegion: { oldValue: 'US', newValue: 'GLOBAL' } }, 'sync')
        );
        expect(globalBtn.classList.contains('active')).toBe(true);
        expect(giftCardsTab.classList.contains('autogifter-panel-hidden')).toBe(false);
        expect(giftCardsTab.disabled).toBe(false);
        expect(disclosure.classList.contains('autogifter-panel-hidden')).toBe(true);
      } finally {
        if (origCore && origGetPartners) {
          origCore.getPartnersForSurface = origGetPartners;
        }
      }
    });

    it('auto-populates recipient deliveryZip and floralPreferences, validates postal codes, forwards ZIP to cart URLs, and filters floral facets with clear-all reset', () => {
      const localStore: Record<string, any> = {
        autogifter_recipient_profiles: {
          elena: {
            tone: 'warm',
            relationship: 'friend',
            notes: 'Loves roses',
            tags: ['Flowers'],
            deliveryZip: '10001',
            floralPreferences: {
              floralCategory: 'bouquet',
              colors: [],
              stemTypes: ['roses'],
              vaseIncluded: true,
              petSafe: false,
            },
            updatedAt: 1000,
          },
        },
      };
      (global as any).chrome.storage = {
        local: {
          get: jest.fn((keys: any, cb: any) => {
            const out: Record<string, any> = {};
            const arr = Array.isArray(keys) ? keys : [keys];
            arr.forEach((k) => {
              if (localStore[k] !== undefined) out[k] = localStore[k];
            });
            if (cb) cb(out);
          }),
          set: jest.fn((items: any, cb: any) => {
            Object.assign(localStore, items);
            if (cb) cb();
          }),
        },
        sync: {
          get: jest.fn((_keys: any, cb: any) => {
            if (cb) cb({ recipientRegion: 'US' });
          }),
          set: jest.fn((_items: any, cb: any) => {
            if (cb) cb();
          }),
        },
        onChanged: {
          addListener: jest.fn(),
        },
      };

      jest.resetModules();
      const freshContent = require('../../extension/content/content.js');
      freshContent.openGiftModal({
        eventId: 'evt-modal-facets',
        calendarId: 'primary',
        recipientName: 'Elena',
        celebrationType: 'birthday',
        rawTitle: "Elena's Birthday",
        eventDate: '2026-10-15',
      });
      const host = env.document.getElementById('autogifter-modal-host') as any;
      expect(host).toBeTruthy();
      const modal = host.shadowRoot;
      expect(modal).toBeTruthy();

      const zipInput = modal.querySelector('.autogifter-zip-input') as any;
      expect(zipInput).toBeTruthy();
      expect(zipInput.value).toBe('10001');

      const orderLink = modal.querySelector('.autogifter-btn-order') as any;
      expect(orderLink).toBeTruthy();
      expect(orderLink.href).toContain('zip=10001');

      // Unsupported postal code shows warning + digital fallback without blocking manual browsing
      zipInput.value = 'SW1A 1AA';
      zipInput.dispatchEvent(new MockEvent('input'));
      const zipStatus = modal.querySelector('.autogifter-zip-status')!;
      expect(zipStatus.textContent).toContain('US & Canada');
      const fallbackBtn = modal.querySelector('.autogifter-zip-fallback-btn') as any;
      expect(fallbackBtn).toBeTruthy();
      expect(fallbackBtn.classList.contains('autogifter-panel-hidden')).toBe(false);
      expect(modal.querySelectorAll('.autogifter-bouquet-card').length).toBeGreaterThan(0);

      // Selecting an impossible floral facet combo renders clear-all reset button
      const facetsToggle = modal.querySelector('.autogifter-floral-facets-toggle') as any;
      expect(facetsToggle).toBeTruthy();
      facetsToggle.dispatchEvent(new MockEvent('click'));
      const balloonPill = Array.from(modal.querySelectorAll('.autogifter-facet-pill')).find(
        (p: any) => p.dataset && p.dataset.facetValue === 'balloon'
      ) as any;
      expect(balloonPill).toBeTruthy();
      balloonPill.dispatchEvent(new MockEvent('click'));
      const clearBtn = modal.querySelector('.autogifter-empty-reset-btn') as any;
      expect(clearBtn).toBeTruthy();
      clearBtn.dispatchEvent(new MockEvent('click'));
      expect(modal.querySelectorAll('.autogifter-bouquet-card').length).toBeGreaterThan(0);
    });
  });

  describe('Dynamic reminder pause prompt in Google Calendar modal', () => {
    it('formats pause prompt from saved reminder preferences and shows neutral prompt when muted', () => {
      content.openGiftModal({
        recipientName: 'Maya',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        region: 'US',
        reminders: [14, 3],
        remindersMuted: false,
      });
      let host = env.document.getElementById('autogifter-modal-host') as any;
      let statusText = host.shadowRoot.querySelector('.autogifter-gift-status-text') as any;
      expect(statusText.textContent).toBe('Already ordered a gift? Pause 14d & 3d reminders.');

      content.openGiftModal({
        recipientName: 'Maya',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        region: 'US',
        reminders: [14],
        remindersMuted: false,
      });
      host = env.document.getElementById('autogifter-modal-host') as any;
      statusText = host.shadowRoot.querySelector('.autogifter-gift-status-text') as any;
      expect(statusText.textContent).toBe('Already ordered a gift? Pause 14d reminder.');

      content.openGiftModal({
        recipientName: 'Maya',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        region: 'US',
        reminders: [],
        remindersMuted: true,
      });
      host = env.document.getElementById('autogifter-modal-host') as any;
      statusText = host.shadowRoot.querySelector('.autogifter-gift-status-text') as any;
      expect(statusText.textContent).toBe('Already ordered a gift? Mark it as sent to track it.');
    });
  });

  describe('Multilingual date parsing, unified chip date extraction, SPA observer hardening, and storage lastError guards', () => {
    it('cleans German, Portuguese, Italian, French, and Hebrew titles without metadata leaks and preserves Hebrew ב inside names', () => {
      const cases = [
        {
          label:
            'Ganztägig, Mittwoch, 14. Oktober 2026, Annas Geburtstag, Kein Ort, Kalender: Privat',
          expected: 'Annas Geburtstag',
        },
        {
          label:
            'O dia todo, Quarta-feira, 14 de outubro de 2026, Aniversário da Maria, Sem local, Agenda: Pessoal',
          expected: 'Aniversário da Maria',
        },
        {
          label:
            'Tutto il giorno, Mercoledì, 14 ottobre 2026, Compleanno di Luca, Nessuna posizione, Calendario: Personale',
          expected: 'Compleanno di Luca',
        },
        {
          label:
            'Toute la journée, Mercredi, 14 février 2026, Anniversaire de Chloé, Aucun lieu, Agenda: Personnel',
          expected: 'Anniversaire de Chloé',
        },
        {
          label: 'כל היום, יום רביעי, 14 באוקטובר 2026, יום הולדת לדנה, אין מיקום, יומן: אישי',
          expected: 'יום הולדת לדנה',
        },
        {
          label: 'יום הולדת לבן, כל היום, 14 באוקטובר 2026, ללא מיקום',
          expected: 'יום הולדת לבן',
        },
      ];

      for (const tc of cases) {
        const chip = env.document.createElement('div');
        chip.setAttribute('data-eventchip', 'true');
        chip.setAttribute('aria-label', tc.label);
        expect(content.extractTitleFromChip(chip)).toBe(tc.expected);
      }
    });

    it('parses German ordinal dots, Portuguese de, Italian, French, and Hebrew ב dates via both extractDateFromChip and extractEventDateFromChip', () => {
      const refDate = new Date(2026, 9, 1, 10, 0, 0); // 2026-10-01

      const cases = [
        {
          label: 'Annas Geburtstag, Ganztägig, Mittwoch, 14. Oktober 2026, Kein Ort',
          expectedDate: '2026-10-14',
          expectedDays: 13,
        },
        {
          label: 'Max Geburtstag, 5. März 2026',
          expectedDate: '2026-03-05',
          expectedDays: -210,
        },
        {
          label: 'Aniversário da Maria, O dia todo, 14 de outubro de 2026, Sem local',
          expectedDate: '2026-10-14',
          expectedDays: 13,
        },
        {
          label: 'Compleanno di Luca, Tutto il giorno, 14 ottobre 2026, Nessuna posizione',
          expectedDate: '2026-10-14',
          expectedDays: 13,
        },
        {
          label: 'Anniversaire de Chloé, Toute la journée, 14 février 2026, Aucun lieu',
          expectedDate: '2026-02-14',
          expectedDays: -229,
        },
        {
          label: 'יום הולדת לדנה, כל היום, יום רביעי, 14 באוקטובר 2026, אין מיקום',
          expectedDate: '2026-10-14',
          expectedDays: 13,
        },
        {
          label: 'יום הולדת לבן, כל היום, 14 באוקטובר 2026',
          expectedDate: '2026-10-14',
          expectedDays: 13,
        },
      ];

      for (const tc of cases) {
        const chip = env.document.createElement('div');
        chip.setAttribute('aria-label', tc.label);

        expect(content.extractDateFromChip(chip, refDate)).toEqual({
          date: tc.expectedDate,
          daysUntil: tc.expectedDays,
          dateSource: 'dom_parsed',
        });
        expect(content.extractEventDateFromChip(chip, refDate)).toEqual({
          date: tc.expectedDate,
          daysUntil: tc.expectedDays,
          extracted: true,
        });
      }
    });

    it('extracts slash dates and child <time datetime> elements via unified extractDateFromChip', () => {
      const refDate = new Date(2026, 9, 1, 10, 0, 0); // 2026-10-01

      const slashMdyChip = env.document.createElement('div');
      slashMdyChip.setAttribute('aria-label', "Alex's Birthday, 10/16/2026");
      expect(content.extractDateFromChip(slashMdyChip, refDate)).toEqual({
        date: '2026-10-16',
        daysUntil: 15,
        dateSource: 'dom_parsed',
      });

      const slashYmdChip = env.document.createElement('div');
      slashYmdChip.setAttribute('aria-label', "Alex's Birthday, 2026/10/18");
      expect(content.extractDateFromChip(slashYmdChip, refDate)).toEqual({
        date: '2026-10-18',
        daysUntil: 17,
        dateSource: 'dom_parsed',
      });

      const timeElChip = env.document.createElement('div');
      timeElChip.setAttribute('aria-label', "Dana's Birthday");
      const timeEl = env.document.createElement('time');
      timeEl.setAttribute('datetime', '2026-10-20');
      timeElChip.appendChild(timeEl);
      expect(content.extractDateFromChip(timeElChip, refDate)).toEqual({
        date: '2026-10-20',
        daysUntil: 19,
        dateSource: 'dom_parsed',
      });
    });

    it('upgrades from document.body to [role="main"] even when the newly mounted view has no event chips', () => {
      const observedTargets: Array<{ target: any; options: any; instance: any }> = [];
      const OrigMutationObserver = (global as any).MutationObserver;
      (global as any).MutationObserver = class UpgradeTrackingObserver extends (
        OrigMutationObserver
      ) {
        observe(target: any, options: any) {
          observedTargets.push({ target, options, instance: this });
          super.observe(target, options);
        }
      };

      try {
        content.initCalendarObserver();
        const initialChildList = observedTargets.filter((t) => t.options && t.options.childList);
        expect(initialChildList).toHaveLength(1);
        expect(initialChildList[0].target).toBe(env.document.body);
        const bodyObserver = initialChildList[0].instance;

        // Mount an empty [role="main"] (no celebration or event chips inside)
        observedTargets.length = 0;
        const emptyMain = env.document.createElement('div');
        emptyMain.setAttribute('role', 'main');
        env.document.body.appendChild(emptyMain);

        bodyObserver.trigger([
          {
            type: 'childList',
            target: env.document.body,
            addedNodes: [emptyMain],
            removedNodes: [],
          },
        ]);

        // Must immediately upgrade primary observer to emptyMain + attach body subtree watcher
        const upgradedChildList = observedTargets.filter((t) => t.options && t.options.childList);
        expect(upgradedChildList).toHaveLength(2);
        expect(upgradedChildList[0].target).toBe(emptyMain);
        expect(upgradedChildList[1].target).toBe(env.document.body);
        expect(upgradedChildList[1].options).toEqual({ childList: true, subtree: true });
      } finally {
        (global as any).MutationObserver = OrigMutationObserver;
      }
    });

    it('reattaches when an ancestor wrapper of [role="main"] is replaced and exits early on busy connected views', () => {
      const observedTargets: Array<{ target: any; options: any; instance: any }> = [];
      const OrigMutationObserver = (global as any).MutationObserver;
      (global as any).MutationObserver = class AncestorTrackingObserver extends (
        OrigMutationObserver
      ) {
        observe(target: any, options: any) {
          observedTargets.push({ target, options, instance: this });
          super.observe(target, options);
        }
      };

      try {
        const outerWrapper = env.document.createElement('div');
        const innerWrapper = env.document.createElement('div');
        const firstMain = env.document.createElement('div');
        firstMain.setAttribute('role', 'main');
        innerWrapper.appendChild(firstMain);
        outerWrapper.appendChild(innerWrapper);
        env.document.body.appendChild(outerWrapper);

        content.initCalendarObserver();
        const initialAncestorChildList = observedTargets.filter(
          (t) => t.options && t.options.childList
        );
        expect(initialAncestorChildList).toHaveLength(2);
        expect(initialAncestorChildList[0].target).toBe(firstMain);
        const containerWatcher = initialAncestorChildList[1].instance;

        // Busy-view non-removal mutation inside connected [role="main"] should exit immediately without re-querying [role="main"]
        const querySpy = jest.spyOn(env.document, 'querySelector');
        const busySpan = env.document.createElement('span');
        firstMain.appendChild(busySpan);
        containerWatcher.trigger([
          {
            type: 'childList',
            target: firstMain,
            addedNodes: [busySpan],
            removedNodes: [],
          },
        ]);
        expect(querySpy).not.toHaveBeenCalled();
        querySpy.mockRestore();

        // Replace outerWrapper (an ancestor of [role="main"], not its direct parent)
        observedTargets.length = 0;
        env.document.body.removeChild(outerWrapper);
        const nextOuter = env.document.createElement('div');
        const nextMain = env.document.createElement('div');
        nextMain.setAttribute('role', 'main');
        const chip = env.document.createElement('div');
        chip.setAttribute('data-eventchip', 'true');
        chip.setAttribute('data-eventid', 'evt-reattach-1');
        chip.setAttribute('aria-label', "Nora's Birthday 🎂, All day, October 22, 2026");
        const span = env.document.createElement('span');
        span.textContent = "Nora's Birthday 🎂";
        chip.appendChild(span);
        nextMain.appendChild(chip);
        nextOuter.appendChild(nextMain);
        env.document.body.appendChild(nextOuter);

        containerWatcher.trigger([
          {
            type: 'childList',
            target: env.document.body,
            addedNodes: [nextOuter],
            removedNodes: [outerWrapper],
          },
        ]);

        expect(observedTargets.length).toBeGreaterThanOrEqual(1);
        expect(observedTargets[0].target).toBe(nextMain);
        expect(getSiblingBadges(chip)).toHaveLength(1);
      } finally {
        (global as any).MutationObserver = OrigMutationObserver;
      }
    });

    it('consumes chrome.runtime.lastError in storage read/write callbacks and still completes write handlers', async () => {
      let lastErrorReads = 0;
      let activeLastError: { message: string } | null = {
        message: 'Extension context invalidated.',
      };

      Object.defineProperty(env.chrome.runtime, 'lastError', {
        configurable: true,
        get() {
          lastErrorReads += 1;
          return activeLastError;
        },
      });

      // 1. Storage read error in loadIgnoredEvents must consume lastError and exit safely
      env.chrome.storage._localMap.autogifter_ignored_events = [
        { id: 'evt-ignored-1', title: "Ghost's Birthday" },
      ];
      content.resetIgnoredEventsCacheForTest();
      content.loadIgnoredEvents();
      expect(lastErrorReads).toBeGreaterThanOrEqual(1);
      // Because lastError was set, cache must not have been populated from the errored callback
      expect(content.isChipEventIgnored('evt-ignored-1', "Ghost's Birthday")).toBe(false);

      // 2. Storage write error in persistIgnoredEvent must consume lastError on both local and sync
      const readsBeforePersist = lastErrorReads;
      content.persistIgnoredEvent('evt-err-1', "Alex's Birthday");
      expect(lastErrorReads).toBeGreaterThanOrEqual(readsBeforePersist + 2);

      // 3. Storage write error in Mark as Sent (persistGiftHistoryFromContent) must consume lastError and still resolve
      const readsBeforeGift = lastErrorReads;
      content.openGiftModal({
        eventId: 'evt-gift-err-1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        eventDate: '2026-10-16',
        region: 'US',
      });
      const modal = getModalFromShadow();
      const statusBar = modal?.querySelector('.autogifter-gift-status-bar') as any;
      const markSentBtn = statusBar?.querySelector('.autogifter-btn-mark-sent') as any;
      expect(markSentBtn).toBeTruthy();
      markSentBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(lastErrorReads).toBeGreaterThan(readsBeforeGift);
      // Status bar transitioned to Gift Sent / Undo proving the promise resolved despite lastError
      expect(statusBar.textContent).toContain('Gift Sent');
      expect(statusBar.querySelector('.autogifter-btn-undo-sent')).toBeTruthy();

      activeLastError = null;
    });
  });

  describe('Telemetry error instrumentation for messaging and DOM catch blocks', () => {
    it('captures PII-redacted telemetry entries when background messaging or ResizeObserver initialization fails', async () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const Telemetry = require('../../extension/core/telemetry.js');
      (global as any).AutoGifterTelemetry = Telemetry;
      await Telemetry.clearStoredLogs();

      const origSendMessage = env.chrome.runtime.sendMessage;
      const origResizeObserver = (global as any).ResizeObserver;

      try {
        // 1. Trigger messaging error via chrome.runtime.sendMessage throwing when marking gift sent
        env.chrome.runtime.sendMessage = jest.fn(() => {
          throw new Error('Messaging failed for john.doe@example.com');
        });

        content.openGiftModal({
          eventId: 'evt-telemetry-1',
          recipientName: 'John Doe',
          celebrationType: 'birthday',
          eventDate: '2026-10-16',
          region: 'US',
        });
        const modal = getModalFromShadow();
        const markSentBtn = modal?.querySelector('.autogifter-btn-mark-sent') as any;
        expect(markSentBtn).toBeTruthy();
        markSentBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));

        // 2. Trigger DOM observer catch block (ResizeObserver.observe throws)
        (global as any).ResizeObserver = jest.fn(() => ({
          observe: () => {
            throw new Error("ResizeObserver failed on John Doe's Birthday");
          },
          disconnect: jest.fn(),
        }));
        content.initCalendarObserver(env.document.body);

        await Telemetry.flush();
        const logs = await Telemetry.getStoredLogs();
        const contentErrors = logs.filter((e: any) => e.component === 'ContentScript');
        const actions = contentErrors.map((e: any) => e.meta && e.meta.action);

        expect(actions).toContain('notifyBackgroundReminderUpdate');
        expect(actions).toContain('resizeObserverInit');

        const serialized = JSON.stringify(contentErrors);
        expect(serialized).not.toContain('john.doe@example.com');
        expect(serialized).not.toContain("John Doe's Birthday");
      } finally {
        env.chrome.runtime.sendMessage = origSendMessage;
        (global as any).ResizeObserver = origResizeObserver;
        delete (global as any).AutoGifterTelemetry;
        errSpy.mockRestore();
      }
    });
  });

  describe('Base64 DOM event ID decoding, reminder suppression, and legacy sent-state matching', () => {
    it('decodes standard, URL-safe, unpadded, and plain-text event IDs via decodeDomEventId', () => {
      const primaryB64 = Buffer.from('evt-prim-1 alice@gmail.com').toString('base64');
      expect(content.decodeDomEventId(primaryB64)).toEqual({
        eventId: 'evt-prim-1',
        calendarId: 'alice@gmail.com',
        rawDomEventId: primaryB64,
      });

      const secondaryUrlSafe = Buffer.from('evt-sec-2 team@group.calendar.google.com')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      expect(content.decodeDomEventId(secondaryUrlSafe)).toEqual({
        eventId: 'evt-sec-2',
        calendarId: 'team@group.calendar.google.com',
        rawDomEventId: secondaryUrlSafe,
      });

      const contactsB64 = Buffer.from(
        'evt-bday-3 addressbook#contacts@group.v.calendar.google.com'
      ).toString('base64');
      expect(content.decodeDomEventId(contactsB64)).toEqual({
        eventId: 'evt-bday-3',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        rawDomEventId: contactsB64,
      });

      expect(content.decodeDomEventId('plain-event-id')).toEqual({
        eventId: 'plain-event-id',
        calendarId: '',
        rawDomEventId: 'plain-event-id',
      });
    });

    it('sends decoded eventId, real calendarId, and isReadOnly to SUPPRESS_EVENT_REMINDERS and RESTORE_EVENT_REMINDERS', async () => {
      const b64Id = Buffer.from('evt-rem-99 family@group.calendar.google.com').toString('base64');
      const sentMessages: any[] = [];
      const origSendMessage = env.chrome.runtime.sendMessage;

      env.chrome.runtime.sendMessage = jest.fn((msg: any, cb?: any) => {
        sentMessages.push(msg);
        if (msg.type === 'RESOLVE_CELEBRATION_EVENT') {
          if (cb) {
            cb({
              ok: true,
              source: 'api',
              celebration: {
                id: 'evt-rem-99',
                calendarId: 'family@group.calendar.google.com',
                isReadOnly: false,
              },
            });
          }
          return;
        }
        if (cb) cb({ ok: true });
      });

      try {
        const container = env.document.createElement('div');
        const chip = env.document.createElement('div');
        chip.setAttribute('data-eventid', b64Id);
        chip.setAttribute('aria-label', "Nora's Birthday, May 18, 2026");
        container.appendChild(chip);
        env.document.body.appendChild(container);

        const badge = content.injectBadge(
          chip,
          { recipientName: 'Nora', celebrationType: 'birthday', confidenceScore: 95 },
          "Nora's Birthday",
          { extracted: true, date: '2026-05-18', daysUntil: 4 }
        );
        badge.dispatchEvent(new MockEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 15));

        const modal = getModalFromShadow();
        const markSentBtn = modal?.querySelector('.autogifter-btn-mark-sent') as any;
        expect(markSentBtn).toBeTruthy();
        markSentBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));

        const suppressMsg = sentMessages.find((m) => m.type === 'SUPPRESS_EVENT_REMINDERS');
        expect(suppressMsg).toBeTruthy();
        expect(suppressMsg.event.id).toBe('evt-rem-99');
        expect(suppressMsg.event.calendarId).toBe('family@group.calendar.google.com');
        expect(suppressMsg.event.isReadOnly).toBe(false);

        const undoBtn = modal?.querySelector('.autogifter-btn-undo-sent') as any;
        expect(undoBtn).toBeTruthy();
        undoBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));

        const restoreMsg = sentMessages.find((m) => m.type === 'RESTORE_EVENT_REMINDERS');
        expect(restoreMsg).toBeTruthy();
        expect(restoreMsg.event.id).toBe('evt-rem-99');
        expect(restoreMsg.event.calendarId).toBe('family@group.calendar.google.com');
        expect(restoreMsg.event.isReadOnly).toBe(false);
      } finally {
        env.chrome.runtime.sendMessage = origSendMessage;
      }
    });

    it('matches badge sent state against gift history entries using either decoded eventId or legacy raw base64 IDs', () => {
      const legacyRawId = Buffer.from('evt-legacy-1 user@gmail.com').toString('base64');
      const decodedRawId = Buffer.from('evt-decoded-2 user@gmail.com').toString('base64');

      const giftHistory = [
        {
          eventId: legacyRawId,
          recipientName: 'Different Name',
          eventDate: '2026-07-01',
          year: 2026,
          status: 'sent',
        },
        {
          eventId: 'evt-decoded-2',
          recipientName: 'Other Name',
          eventDate: '2026-07-02',
          year: 2026,
          status: 'sent',
        },
      ];
      env.chrome.storage.local.set({ autogifter_gift_history: giftHistory });

      const container = env.document.createElement('div');
      const chipLegacy = env.document.createElement('div');
      chipLegacy.setAttribute('data-eventid', legacyRawId);
      const chipDecoded = env.document.createElement('div');
      chipDecoded.setAttribute('data-eventid', decodedRawId);
      container.appendChild(chipLegacy);
      container.appendChild(chipDecoded);
      env.document.body.appendChild(container);

      const badgeLegacy = content.injectBadge(
        chipLegacy,
        { recipientName: 'Legacy Person', celebrationType: 'birthday', confidenceScore: 90 },
        "Legacy Person's Birthday",
        { extracted: true, date: '2026-07-01', daysUntil: 10 }
      );
      const badgeDecoded = content.injectBadge(
        chipDecoded,
        { recipientName: 'Decoded Person', celebrationType: 'birthday', confidenceScore: 90 },
        "Decoded Person's Birthday",
        { extracted: true, date: '2026-07-02', daysUntil: 11 }
      );

      expect(badgeLegacy.getAttribute('data-gift-sent')).toBe('true');
      expect(badgeDecoded.getAttribute('data-gift-sent')).toBe('true');
    });
  });

  describe('Live Calendar DOM theme MutationObserver', () => {
    it('watches class, style, and data-theme on documentElement, body, and [role="main"] with subtree:false and updates tracked badges and open modal on rAF', () => {
      const origMutationObserver = (global as any).MutationObserver;
      const origRaf = env.window.requestAnimationFrame;
      const origCancelRaf = env.window.cancelAnimationFrame;
      const origGetComputedStyle = env.window.getComputedStyle;

      const observedInstances: Array<{
        callback: (mutations: any[]) => void;
        calls: Array<{ target: any; options: any }>;
        disconnected: boolean;
      }> = [];
      const rafCallbacks: Array<() => void> = [];
      const cancelledRafIds: number[] = [];

      class RecordingMutationObserver {
        public calls: Array<{ target: any; options: any }> = [];
        public disconnected = false;
        public callback: (mutations: any[]) => void;

        constructor(cb: (mutations: any[]) => void) {
          this.callback = cb;
          observedInstances.push(this);
        }

        observe(target: any, options: any) {
          this.calls.push({ target, options });
        }

        disconnect() {
          this.disconnected = true;
        }
      }

      let currentBg = 'rgb(255, 255, 255)';

      try {
        (global as any).MutationObserver = RecordingMutationObserver;
        env.window.requestAnimationFrame = jest.fn((cb: () => void) => {
          rafCallbacks.push(cb);
          return rafCallbacks.length;
        });
        env.window.cancelAnimationFrame = jest.fn((id: number) => {
          cancelledRafIds.push(id);
        });
        env.window.getComputedStyle = jest.fn(() => ({ backgroundColor: currentBg })) as any;

        const { birthdayChip } = createCalendarGrid();
        content.initCalendarObserver();

        const badge = getSiblingBadge(birthdayChip);
        expect(badge).not.toBeNull();
        expect(badge!.getAttribute('data-yearly-theme')).toBe('light');

        // Open modal while light
        content.openGiftModal({
          eventId: 'evt-sarah-101',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          eventDate: '2026-10-02',
          region: 'US',
        });
        const host = getModalHost();
        expect(host?.getAttribute('data-theme')).toBe('light');

        // Find the bounded attribute-only theme observer
        const themeObs = observedInstances.find((inst) =>
          inst.calls.some((c) => c.options && c.options.attributes === true)
        );
        expect(themeObs).toBeDefined();
        expect(themeObs!.calls.length).toBeGreaterThanOrEqual(2);
        for (const call of themeObs!.calls) {
          expect(call.options).toEqual({
            attributes: true,
            attributeFilter: ['class', 'style', 'data-theme'],
            subtree: false,
          });
        }
        const observedTargets = themeObs!.calls.map((c) => c.target);
        expect(observedTargets).toContain(env.document.body);
        expect(observedTargets).toContain(env.document.querySelector('[role="main"]'));

        // Simulate live Calendar DOM dark-mode switch without window resize
        currentBg = 'rgb(19, 19, 20)';
        themeObs!.callback([
          { type: 'attributes', attributeName: 'style', target: env.document.body },
        ]);
        themeObs!.callback([
          { type: 'attributes', attributeName: 'class', target: env.document.body },
        ]);

        // Debounced to a single rAF frame
        expect(rafCallbacks).toHaveLength(1);
        rafCallbacks.shift()!();

        expect(badge!.getAttribute('data-yearly-theme')).toBe('dark');
        expect(host?.getAttribute('data-theme')).toBe('dark');

        // Re-initializing observers disconnects the old theme observer and cancels pending rAF
        themeObs!.callback([
          { type: 'attributes', attributeName: 'data-theme', target: env.document.body },
        ]);
        expect(rafCallbacks).toHaveLength(1);
        content.initCalendarObserver();
        expect(themeObs!.disconnected).toBe(true);
        expect(cancelledRafIds.length).toBeGreaterThanOrEqual(1);
      } finally {
        (global as any).MutationObserver = origMutationObserver;
        env.window.requestAnimationFrame = origRaf;
        env.window.cancelAnimationFrame = origCancelRaf;
        env.window.getComputedStyle = origGetComputedStyle;
      }
    });
  });

  describe('Modal Delivery Details & Pinned Checkout Copy Bar', () => {
    it('renders Checkout Copy Bar in bouquet section and pins a synchronized copy bar above quickLogPrompt on Order on FloristOne click', async () => {
      // Seed a saved recipient profile with shipping address and phone
      await new Promise<void>((resolve) => {
        env.chrome.storage.sync.set(
          {
            autogifter_recipient_profiles: {
              sarah: {
                tone: 'warm',
                relationship: 'friend',
                deliveryZip: '10001',
                shippingAddress: {
                  street: '350 Fifth Ave',
                  unit: 'Suite 2100',
                  city: 'New York',
                  state: 'NY',
                  postalCode: '10001',
                },
                recipientPhone: '212-555-0148',
                updatedAt: '2026-06-01T00:00:00.000Z',
              },
            },
          },
          resolve
        );
      });

      const copied: string[] = [];
      (global as any).navigator = {
        ...(global as any).navigator,
        clipboard: {
          writeText: jest.fn(async (txt: string) => {
            copied.push(txt);
          }),
        },
      };

      content.openGiftModal({
        eventId: 'evt-checkout-copy-1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        eventDate: '2026-10-16',
        region: 'US',
      });
      await new Promise((r) => setTimeout(r, 20));

      const modal = getModalFromShadow();
      expect(modal).toBeTruthy();

      // Delivery Details editor starts expanded because saved shipping details exist
      const deliveryToggle = modal?.querySelector('.autogifter-delivery-toggle-btn') as any;
      expect(deliveryToggle).toBeTruthy();
      expect(deliveryToggle.getAttribute('aria-expanded')).toBe('true');
      const streetInput = modal?.querySelector('input[data-delivery-field="street"]') as any;
      expect(streetInput?.value).toBe('350 Fifth Ave');

      // Checkout Copy Bar in bouquet section is visible and copies formatted address
      const copyBars = Array.from(modal?.querySelectorAll('.autogifter-checkout-copy-bar') || []);
      expect(copyBars.length).toBe(2);
      const pinnedBar = copyBars.find((el: any) =>
        el.classList.contains('autogifter-panel-hidden')
      ) as any;
      expect(pinnedBar).toBeTruthy();
      const bouquetBar = copyBars.find((el: any) => el !== pinnedBar) as any;
      expect(bouquetBar).toBeTruthy();

      const copyAddressBtn = bouquetBar.querySelector('[data-copy-field="address"]') as any;
      expect(copyAddressBtn).toBeTruthy();
      expect(copyAddressBtn.disabled).toBe(false);
      copyAddressBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
      expect(copied[0]).toBe('350 Fifth Ave, Suite 2100\nNew York, NY 10001');

      // Clicking "Order on FloristOne" reveals the pinned Checkout Copy Bar right next to quickLogPrompt
      const heroCta = modal?.querySelector('.autogifter-btn-order') as any;
      expect(heroCta).toBeTruthy();
      expect(heroCta.href).toContain('zip=10001');
      heroCta.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));

      expect(pinnedBar.classList.contains('autogifter-panel-hidden')).toBe(false);
      const quickLogPrompt = modal?.querySelector('.autogifter-quick-log-prompt') as any;
      expect(quickLogPrompt).toBeTruthy();
      expect(quickLogPrompt.classList.contains('autogifter-panel-hidden')).toBe(false);
    });
  });

  describe('Region-aware gift brand attribution and International status bar suppression', () => {
    it('records Digital Gift (never FloristOne) when clicking Mark as Sent in International mode and records partner name when a gift card partner is selected', async () => {
      core.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'aff-gc-intl',
        AMAZON_ASSOCIATES_TAG: 'yearly-20',
      });

      try {
        content.openGiftModal({
          eventId: 'evt-intl-mark-1',
          recipientName: 'Maya Chen',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          eventDate: '2026-07-15',
          region: 'GLOBAL',
        });

        const host = env.document.getElementById('autogifter-modal-host') as any;
        const modal = host.shadowRoot.querySelector('#autogifter-modal') as any;
        const markBtn = modal.querySelector('[data-action="modal-mark-sent"]') as any;
        expect(markBtn).toBeTruthy();

        markBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));

        const statusText = modal.querySelector('.autogifter-gift-status-text') as any;
        expect(statusText?.textContent).toBe('✓ Gift Sent · Reminders paused · Digital Gift');
        expect(statusText?.textContent).not.toContain('FloristOne');

        const savedHistory = await new Promise<any[]>((resolve) => {
          (global as any).chrome.storage.local.get(['autogifter_gift_history'], (res: any) =>
            resolve(res.autogifter_gift_history || [])
          );
        });
        const rec = savedHistory.find((r) => r.eventId === 'evt-intl-mark-1');
        expect(rec).toBeTruthy();
        expect(rec.brand).toBe('Digital Gift');
        expect(rec.brand).not.toContain('FloristOne');

        // Undo, select a digital gift card partner, and Mark as Sent again
        const undoBtn = modal.querySelector('[data-action="modal-undo-sent"]') as any;
        undoBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));

        const partnerCards = modal.querySelectorAll('.autogifter-partner-card');
        expect(partnerCards.length).toBeGreaterThan(0);
        partnerCards[0].dispatchEvent(new MockEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 10));

        const markBtn2 = modal.querySelector('[data-action="modal-mark-sent"]') as any;
        markBtn2.dispatchEvent(new MockEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));

        const statusText2 = modal.querySelector('.autogifter-gift-status-text') as any;
        expect(statusText2?.textContent).toContain('✓ Gift Sent · Reminders paused · ');
        expect(statusText2?.textContent).not.toContain('FloristOne');
      } finally {
        core.configurePartnerCredentials({
          GIFTCARDS_COM_AFFILIATE_ID: '',
          AMAZON_ASSOCIATES_TAG: '',
        });
      }
    });

    it('preserves FloristOne floral attribution in US & Canada mode and suppresses FloristOne fallback when toggling to International', async () => {
      // Seed a legacy sent record with empty giftName and FloristOne brand
      await new Promise<void>((resolve) => {
        (global as any).chrome.storage.local.set(
          {
            autogifter_gift_history: [
              {
                id: 'evt-legacy-floral',
                eventId: 'evt-legacy-floral',
                recipientName: 'Liam Carter',
                celebrationType: 'birthday',
                eventDate: '2026-08-20',
                year: 2026,
                giftName: '',
                brand: 'FloristOne',
                status: 'sent',
                timestamp: '2026-08-20T10:00:00.000Z',
              },
            ],
          },
          () => resolve()
        );
      });

      content.openGiftModal({
        eventId: 'evt-legacy-floral',
        recipientName: 'Liam Carter',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        eventDate: '2026-08-20',
        region: 'US',
      });

      const host = env.document.getElementById('autogifter-modal-host') as any;
      const modal = host.shadowRoot.querySelector('#autogifter-modal') as any;
      // In US mode, FloristOne fallback is shown
      let statusText = modal.querySelector('.autogifter-gift-status-text') as any;
      expect(statusText?.textContent).toBe('✓ Gift Sent · Reminders paused · FloristOne');

      // Toggling to International immediately suppresses FloristOne in the status bar
      const regionPills = modal.querySelectorAll('.autogifter-region-pill') as any[];
      const intlBtn = regionPills.find((b: any) => b.dataset?.region === 'GLOBAL');
      expect(intlBtn).toBeTruthy();
      intlBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      statusText = modal.querySelector('.autogifter-gift-status-text') as any;
      expect(statusText?.textContent).toBe('✓ Gift Sent · Reminders paused');
      expect(statusText?.textContent).not.toContain('FloristOne');

      // Toggling back to US & Canada restores floral attribution
      const usBtn = regionPills.find((b: any) => b.dataset?.region === 'US');
      expect(usBtn).toBeTruthy();
      usBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      statusText = modal.querySelector('.autogifter-gift-status-text') as any;
      expect(statusText?.textContent).toBe('✓ Gift Sent · Reminders paused · FloristOne');
    });

    it('records floral brand for Mark as Sent in US & Canada mode when a bouquet is selected', async () => {
      content.openGiftModal({
        eventId: 'evt-us-floral-1',
        recipientName: 'Noah Brooks',
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        eventDate: '2026-09-10',
        region: 'US',
      });

      const host = env.document.getElementById('autogifter-modal-host') as any;
      const modal = host.shadowRoot.querySelector('#autogifter-modal') as any;
      const markBtn = modal.querySelector('[data-action="modal-mark-sent"]') as any;
      markBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));

      const savedHistory = await new Promise<any[]>((resolve) => {
        (global as any).chrome.storage.local.get(['autogifter_gift_history'], (res: any) =>
          resolve(res.autogifter_gift_history || [])
        );
      });
      const rec = savedHistory.find((r) => r.eventId === 'evt-us-floral-1');
      expect(rec).toBeTruthy();
      expect(rec.brand).toBe('FloristOne');
      expect(rec.giftName).toBeTruthy();
    });
  });

  describe('Indexed DOM celebration merge & serialization elimination', () => {
    it('matches exact, bidirectional underscore prefix, recurringEventId, synthetic dom_, and normalized name-type-date while preserving OAuth dates', () => {
      const existing = [
        {
          id: 'oauth_base',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: '2026-05-12',
          daysUntil: 8,
          source: 'oauth',
          dateSource: 'oauth',
        },
        {
          id: 'recur_inst_20260601T000000Z',
          recurringEventId: 'recur_master',
          recipientName: 'Alex',
          celebrationType: 'anniversary',
          date: '2026-06-01',
          daysUntil: 28,
          source: 'oauth',
          dateSource: 'oauth',
        },
        {
          id: 'dom_100',
          recipientName: 'Sam',
          celebrationType: 'birthday',
          date: '2026-07-10',
          daysUntil: 67,
          source: 'dom',
          dateSource: 'dom_parsed',
        },
        {
          id: 'oauth_norm',
          recipientName: '  Jordan   Lee ',
          celebrationType: 'Birthday',
          date: '2026-08-20',
          daysUntil: 108,
          source: 'oauth',
          dateSource: 'oauth',
        },
      ];

      const incoming = [
        // candId starts with exId + '_'
        {
          id: 'oauth_base_20260512T000000Z',
          recipientName: 'Sarah K',
          celebrationType: 'birthday',
          rawTitle: "Sarah K's Birthday",
          date: '',
          dateSource: 'dom_unknown',
          source: 'dom',
        },
        // exRecurring === candId
        {
          id: 'recur_master',
          recipientName: 'Alex M',
          celebrationType: 'anniversary',
          rawTitle: "Alex M's Anniversary",
          date: '2026-12-01',
          dateSource: 'dom_parsed',
          source: 'dom',
        },
        // Synthetic dom_ exact match preserving parsed date over dom_unknown
        {
          id: 'dom_100',
          recipientName: 'Sam Updated',
          celebrationType: 'birthday',
          date: '',
          dateSource: 'dom_unknown',
          source: 'dom',
        },
        // Normalized name-type-date match
        {
          id: 'dom_other_999',
          recipientName: 'jordan lee',
          celebrationType: 'birthday',
          rawTitle: "Jordan Lee's Birthday",
          date: '2026-08-20',
          dateSource: 'dom_parsed',
          source: 'dom',
        },
        // Duplicate incoming entries in the same batch
        {
          id: 'fresh_dom_1',
          recipientName: 'Taylor',
          celebrationType: 'birthday',
          date: '2026-09-01',
          source: 'dom',
          dateSource: 'dom_parsed',
        },
        {
          id: 'fresh_dom_1_20260901T000000Z',
          recipientName: 'Taylor Updated',
          celebrationType: 'birthday',
          date: '',
          source: 'dom',
          dateSource: 'dom_unknown',
        },
      ];

      const merged = content.mergeDomCelebrationsWithCacheForTest(existing, incoming);
      expect(merged).toHaveLength(5);
      expect(merged[0]).toMatchObject({
        id: 'oauth_base',
        recipientName: 'Sarah K',
        date: '2026-05-12',
        daysUntil: 8,
        source: 'oauth',
        dateSource: 'oauth',
      });
      expect(merged[1]).toMatchObject({
        id: 'recur_inst_20260601T000000Z',
        recipientName: 'Alex M',
        date: '2026-06-01',
        daysUntil: 28,
        source: 'oauth',
      });
      expect(merged[2]).toMatchObject({
        id: 'dom_100',
        recipientName: 'Sam Updated',
        date: '2026-07-10',
        dateSource: 'dom_parsed',
      });
      expect(merged[3]).toMatchObject({
        id: 'oauth_norm',
        rawTitle: "Jordan Lee's Birthday",
        date: '2026-08-20',
        daysUntil: 108,
      });
      expect(merged[4]).toMatchObject({
        recipientName: 'Taylor Updated',
        date: '2026-09-01',
        dateSource: 'dom_parsed',
      });
    });

    it('skips chrome.storage.local.set and full-array JSON.stringify when OAuth merge produces no changes', () => {
      const datedOAuth = [
        {
          id: 'oauth_same_1',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Sarah's Birthday",
          date: '2026-05-12',
          daysUntil: 8,
          source: 'oauth',
          dateSource: 'oauth',
        },
      ];
      env.chrome.storage._localMap.autogifter_cached_celebrations = datedOAuth;
      content.resetOAuthCacheStateForTest('oauth_dated');

      const setSpy = jest.spyOn(env.chrome.storage.local, 'set');
      const stringifySpy = jest.spyOn(JSON, 'stringify');

      try {
        content.persistCelebrationsCacheForTest([
          {
            id: 'oauth_same_1',
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            occasionCategory: 'birthday',
            rawTitle: "Sarah's Birthday",
            date: '',
            dateSource: 'dom_unknown',
            source: 'dom',
          },
        ]);

        expect(setSpy).not.toHaveBeenCalled();
        expect(stringifySpy).not.toHaveBeenCalled();
      } finally {
        setSpy.mockRestore();
        stringifySpy.mockRestore();
      }
    });

    it('runs at most one full-array JSON.stringify across persistCelebrationsCache and self-triggered chrome.storage.onChanged', () => {
      const datedOAuth = [
        {
          id: 'oauth_existing_1',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Sarah's Birthday",
          date: '2026-05-12',
          daysUntil: 8,
          source: 'oauth',
          dateSource: 'oauth',
        },
      ];
      env.chrome.storage._localMap.autogifter_cached_celebrations = datedOAuth;
      content.resetOAuthCacheStateForTest('oauth_dated');

      const setSpy = jest.spyOn(env.chrome.storage.local, 'set');
      const stringifySpy = jest.spyOn(JSON, 'stringify');

      try {
        content.persistCelebrationsCacheForTest([
          {
            id: 'dom_brand_new_1',
            recipientName: 'New Person',
            celebrationType: 'birthday',
            occasionCategory: 'birthday',
            rawTitle: "New Person's Birthday",
            date: '2026-06-15',
            daysUntil: 42,
            dateSource: 'dom_parsed',
            source: 'dom',
          },
        ]);

        expect(setSpy).toHaveBeenCalledTimes(1);
        const arrayStringifyCalls = stringifySpy.mock.calls.filter((call) =>
          Array.isArray(call[0])
        );
        expect(arrayStringifyCalls.length).toBeLessThanOrEqual(1);
        expect(env.chrome.storage._localMap.autogifter_cached_celebrations).toHaveLength(2);
      } finally {
        setSpy.mockRestore();
        stringifySpy.mockRestore();
      }
    });
  });

  describe('Guarded and debounced mainContainerObserver reattachment', () => {
    it('skips querySelector and isSelfMutationRecord for tooltip removals and chip recycles inside a connected [role="main"]', () => {
      jest.useFakeTimers();
      const observedTargets: Array<{ target: any; options: any; instance: any }> = [];
      const OrigMutationObserver = (global as any).MutationObserver;
      (global as any).MutationObserver = class TrackingObserver extends OrigMutationObserver {
        observe(target: any, options: any) {
          observedTargets.push({ target, options, instance: this });
          super.observe(target, options);
        }
      };

      try {
        const main = env.document.createElement('div');
        main.setAttribute('role', 'main');
        const grid = env.document.createElement('div');
        const cell = env.document.createElement('div');
        grid.appendChild(cell);
        main.appendChild(grid);
        env.document.body.appendChild(main);

        content.initCalendarObserver();
        const childListObserved = observedTargets.filter((t) => t.options && t.options.childList);
        expect(childListObserved).toHaveLength(2);
        const containerWatcher = childListObserved[1].instance;

        const docQuerySpy = jest.spyOn(env.document, 'querySelector');
        const selfCheckSpy = jest.spyOn(
          (global as any).AutoGifterCalendarDomAdapter,
          'isSelfMutationRecord'
        );

        // 250 tooltip removals inside connected [role="main"]
        for (let i = 0; i < 250; i++) {
          const tooltip = env.document.createElement('div');
          containerWatcher.trigger([
            {
              type: 'childList',
              target: cell,
              addedNodes: [],
              removedNodes: [tooltip],
            },
          ]);
        }

        // 150 event-chip recycles inside connected [role="main"]
        for (let i = 0; i < 150; i++) {
          const oldChip = env.document.createElement('div');
          const newChip = env.document.createElement('div');
          containerWatcher.trigger([
            {
              type: 'childList',
              target: grid,
              addedNodes: [newChip],
              removedNodes: [oldChip],
            },
          ]);
        }

        jest.advanceTimersByTime(500);
        expect(docQuerySpy).not.toHaveBeenCalled();
        expect(selfCheckSpy).not.toHaveBeenCalled();

        docQuerySpy.mockRestore();
        selfCheckSpy.mockRestore();
      } finally {
        (global as any).MutationObserver = OrigMutationObserver;
        jest.useRealTimers();
      }
    });

    it('avoids synchronous addedNode.querySelector on outer popovers, debounces findCalendarMain once per burst, and catches replacement [role="main"] mounted before removal', () => {
      jest.useFakeTimers();
      const observedTargets: Array<{ target: any; options: any; instance: any }> = [];
      const OrigMutationObserver = (global as any).MutationObserver;
      (global as any).MutationObserver = class TrackingObserver extends OrigMutationObserver {
        observe(target: any, options: any) {
          observedTargets.push({ target, options, instance: this });
          super.observe(target, options);
        }
      };

      try {
        const firstMain = env.document.createElement('div');
        firstMain.setAttribute('role', 'main');
        env.document.body.appendChild(firstMain);

        content.initCalendarObserver();
        const childListObserved = observedTargets.filter((t) => t.options && t.options.childList);
        expect(childListObserved).toHaveLength(2);
        const containerWatcher = childListObserved[1].instance;

        const docQuerySpy = jest.spyOn(env.document, 'querySelector');
        let addedNodeQueryCount = 0;

        // 1. Self-mutation outside [role="main"] (#autogifter-modal-host) schedules zero checks
        const modalHost = env.document.createElement('div');
        modalHost.id = 'autogifter-modal-host';
        containerWatcher.trigger([
          {
            type: 'childList',
            target: env.document.body,
            addedNodes: [modalHost],
            removedNodes: [],
          },
        ]);
        jest.advanceTimersByTime(300);
        expect(docQuerySpy).not.toHaveBeenCalled();

        // 2. Burst of 100 outer popover additions triggers 0 addedNode.querySelector calls and 0 synchronous doc queries
        for (let i = 0; i < 100; i++) {
          const popover = env.document.createElement('div');
          const origPopoverQuery = popover.querySelector.bind(popover);
          popover.querySelector = (sel: string) => {
            if (sel === '[role="main"]') addedNodeQueryCount += 1;
            return origPopoverQuery(sel);
          };
          containerWatcher.trigger([
            {
              type: 'childList',
              target: env.document.body,
              addedNodes: [popover],
              removedNodes: [],
            },
          ]);
        }

        expect(addedNodeQueryCount).toBe(0);
        expect(docQuerySpy).not.toHaveBeenCalled();

        // After 150ms debounce settles, findCalendarMain runs exactly once and does not reinitialize
        observedTargets.length = 0;
        jest.advanceTimersByTime(150);
        expect(docQuerySpy).toHaveBeenCalledTimes(1);
        expect(docQuerySpy).toHaveBeenCalledWith('[role="main"]');
        expect(observedTargets).toHaveLength(0);

        // 3. Google Calendar mounts a replacement [role="main"] before removing the old one
        docQuerySpy.mockClear();
        const replacementMain = env.document.createElement('div');
        replacementMain.setAttribute('role', 'main');
        // Insert replacementMain ahead of firstMain so querySelector('[role="main"]') resolves to it
        env.document.body.insertBefore(replacementMain, firstMain);
        containerWatcher.trigger([
          {
            type: 'childList',
            target: env.document.body,
            addedNodes: [replacementMain],
            removedNodes: [],
          },
        ]);

        // Not yet reattached before debounce expires
        expect(observedTargets).toHaveLength(0);
        jest.advanceTimersByTime(150);

        const reattachedChildList = observedTargets.filter((t) => t.options && t.options.childList);
        expect(reattachedChildList.length).toBeGreaterThanOrEqual(1);
        expect(reattachedChildList[0].target).toBe(replacementMain);

        docQuerySpy.mockRestore();
      } finally {
        (global as any).MutationObserver = OrigMutationObserver;
        jest.useRealTimers();
      }
    });

    it('clears pending reattachment debounce timer when initCalendarObserver reinitializes or disconnects', () => {
      jest.useFakeTimers();
      const observedTargets: Array<{ target: any; options: any; instance: any }> = [];
      const OrigMutationObserver = (global as any).MutationObserver;
      (global as any).MutationObserver = class TrackingObserver extends OrigMutationObserver {
        observe(target: any, options: any) {
          observedTargets.push({ target, options, instance: this });
          super.observe(target, options);
        }
      };

      try {
        const firstMain = env.document.createElement('div');
        firstMain.setAttribute('role', 'main');
        env.document.body.appendChild(firstMain);

        content.initCalendarObserver();
        const initialChildList = observedTargets.filter((t) => t.options && t.options.childList);
        const containerWatcher = initialChildList[1].instance;

        // Schedule a pending debounced outer check
        const popover = env.document.createElement('div');
        containerWatcher.trigger([
          {
            type: 'childList',
            target: env.document.body,
            addedNodes: [popover],
            removedNodes: [],
          },
        ]);

        // Reinitialize before the 150ms timer fires
        const replacementMain = env.document.createElement('div');
        replacementMain.setAttribute('role', 'main');
        env.document.body.insertBefore(replacementMain, firstMain);
        content.initCalendarObserver();

        const docQuerySpy = jest.spyOn(env.document, 'querySelector');
        observedTargets.length = 0;

        // Advancing timers must NOT fire the stale reattachment timer
        jest.advanceTimersByTime(500);
        expect(docQuerySpy).not.toHaveBeenCalled();
        expect(observedTargets).toHaveLength(0);

        docQuerySpy.mockRestore();
      } finally {
        (global as any).MutationObserver = OrigMutationObserver;
        jest.useRealTimers();
      }
    });
  });
});
