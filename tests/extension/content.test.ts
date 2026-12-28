import { setupMockEnvironment, MockElement, MockEvent } from './helpers/domMock';

describe('Content Script & Calendar DOM Injection (extension/content/content.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let content: any;
  let core: any;

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
    // Load CoreEngine into mock global scope
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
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
    birthdayChip.setAttribute('aria-label', "Sarah's Birthday 🎂, All day, Friday, October 2, 2026, Calendar: Personal");
    const bSpan = env.document.createElement('span');
    bSpan.textContent = "Sarah's Birthday 🎂";
    birthdayChip.appendChild(bSpan);

    // Positive: Wedding Anniversary
    const anniversaryChip = env.document.createElement('div');
    anniversaryChip.setAttribute('data-eventchip', 'true');
    anniversaryChip.setAttribute('data-eventid', 'evt-anniv-102');
    anniversaryChip.setAttribute('role', 'button');
    anniversaryChip.setAttribute('aria-label', "Wedding Anniversary 💍, 7:00pm, Sunday, October 4, 2026");
    const aSpan = env.document.createElement('span');
    aSpan.textContent = "Wedding Anniversary 💍";
    anniversaryChip.appendChild(aSpan);

    // Negative: Team Standup
    const standupChip = env.document.createElement('div');
    standupChip.setAttribute('data-eventchip', 'true');
    standupChip.setAttribute('data-eventid', 'evt-standup-103');
    standupChip.setAttribute('role', 'button');
    standupChip.setAttribute('aria-label', "Team Standup, 10:00am to 10:30am, Monday, October 5, 2026");
    const sSpan = env.document.createElement('span');
    sSpan.textContent = "Team Standup";
    standupChip.appendChild(sSpan);

    // Negative: Doctor Appointment
    const doctorChip = env.document.createElement('div');
    doctorChip.setAttribute('data-eventchip', 'true');
    doctorChip.setAttribute('data-eventid', 'evt-doc-104');
    doctorChip.setAttribute('role', 'button');
    doctorChip.setAttribute('aria-label', "Doctor Appointment, 2:00pm, Wednesday, October 7, 2026");
    const dSpan = env.document.createElement('span');
    dSpan.textContent = "Doctor Appointment";
    doctorChip.appendChild(dSpan);

    grid.appendChild(birthdayChip);
    grid.appendChild(anniversaryChip);
    grid.appendChild(standupChip);
    grid.appendChild(doctorChip);
    env.document.body.appendChild(grid);

    return { birthdayChip, anniversaryChip, standupChip, doctorChip };
  }

  it('scans Google Calendar grid and injects 🎁 badges only on celebration events', () => {
    const { birthdayChip, anniversaryChip, standupChip, doctorChip } = createCalendarGrid();

    const injected = content.scanAndInjectBadges(env.document.body);
    expect(injected).toBe(2);

    const bBadge = birthdayChip.querySelector('.autogifter-badge');
    expect(bBadge).not.toBeNull();
    expect(bBadge?.textContent).toBe('🎁');
    expect(birthdayChip.getAttribute('data-autogifter-injected')).toBe('true');

    const aBadge = anniversaryChip.querySelector('.autogifter-badge');
    expect(aBadge).not.toBeNull();
    expect(aBadge?.textContent).toBe('🎁');
    expect(anniversaryChip.getAttribute('data-autogifter-injected')).toBe('true');

    // Negatives should NOT have badges
    expect(standupChip.querySelector('.autogifter-badge')).toBeNull();
    expect(standupChip.getAttribute('data-autogifter-injected')).toBeNull();

    expect(doctorChip.querySelector('.autogifter-badge')).toBeNull();
    expect(doctorChip.getAttribute('data-autogifter-injected')).toBeNull();
  });

  it('enforces strict idempotency on repeated scan passes', () => {
    const { birthdayChip } = createCalendarGrid();

    const firstPass = content.scanAndInjectBadges(env.document.body);
    expect(firstPass).toBe(2);
    expect(birthdayChip.querySelectorAll('.autogifter-badge').length).toBe(1);

    // Second pass must skip already-injected chips
    const secondPass = content.scanAndInjectBadges(env.document.body);
    expect(secondPass).toBe(0);
    expect(birthdayChip.querySelectorAll('.autogifter-badge').length).toBe(1);
  });

  it('isolates click events on the badge with stopPropagation and preventDefault', () => {
    const { birthdayChip } = createCalendarGrid();
    content.scanAndInjectBadges(env.document.body);

    const badge = birthdayChip.querySelector('.autogifter-badge');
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

    const badge = birthdayChip.querySelector('.autogifter-badge');
    const clickEvt = new MockEvent('click', { bubbles: true });
    badge?.dispatchEvent(clickEvt);

    const modal = env.document.getElementById('autogifter-modal');
    expect(modal).not.toBeNull();

    const titleText = modal?.textContent || '';
    expect(titleText).toContain('Sarah');

    // FloristOne bouquets present with 1-click order buttons
    const bouquetCards = modal?.querySelectorAll('.autogifter-bouquet-card') || [];
    expect(bouquetCards.length).toBeGreaterThanOrEqual(1);

    const orderLinks = modal?.querySelectorAll('.autogifter-btn-order') || [];
    expect(orderLinks.length).toBeGreaterThanOrEqual(1);
    const firstOrderUrl = orderLinks[0].getAttribute('href') || '';
    expect(firstOrderUrl).toContain('floristone.com/cart.cfm');
    expect(firstOrderUrl).toContain('affiliateid=2026097209');
  });

  it('renders direct FloristOne cart order links for all top bouquets', () => {
    const { birthdayChip } = createCalendarGrid();
    content.scanAndInjectBadges(env.document.body);

    const badge = birthdayChip.querySelector('.autogifter-badge');
    badge?.dispatchEvent(new MockEvent('click', { bubbles: true }));

    const modal = env.document.getElementById('autogifter-modal');
    const orderBtns = modal?.querySelectorAll('.autogifter-btn-order') || [];
    expect(orderBtns.length).toBeGreaterThanOrEqual(1);

    orderBtns.forEach((btn: any) => {
      const url = btn.getAttribute('href') || '';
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
    complexChip.setAttribute('aria-label', "🎂 Omer ArvivTodo el día, 🎂 Omer Arviv, Shahak Zukerman, Sin ubicación, 14 de octubre de 2026");

    const title = content.extractTitleFromChip(complexChip);
    expect(title).toBe('🎂 Omer Arviv');

    const sarahChip = env.document.createElement('div');
    sarahChip.setAttribute('data-eventchip', 'true');
    sarahChip.setAttribute('data-eventid', 'evt-sarah-106');
    sarahChip.setAttribute('role', 'button');
    sarahChip.setAttribute('aria-label', "🎂 Sarah's Birthday 🎂, Shahak Zukerman, Sin ubicación, 12 de octubre de 2026");

    const sarahTitle = content.extractTitleFromChip(sarahChip);
    expect(sarahTitle).toBe("🎂 Sarah's Birthday 🎂");
  });

  it('renders clean title, price tag, and clean CTA button in gift modal with accordion toggle', () => {
    const modal = content.openGiftModal({
      recipientName: 'Omer Arviv',
      celebrationType: 'birthday',
      rawTitle: '🎂 Omer ArvivTodo el día, Shahak Zukerman, Sin ubicación, 14 de octubre de 2026'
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
  });

  it('scans DOM celebrations into structured items and responds to scan_calendar message', () => {
    const { birthdayChip, anniversaryChip } = createCalendarGrid();
    const items = content.scanCelebrationEvents(env.document.body);
    expect(items.length).toBe(2);
    expect(items[0].recipientName).toBe('Sarah');
    expect(items[1].celebrationType).toBe('anniversary');

    let responseData: any = null;
    content.handleRuntimeMessage(
      { action: 'scan_calendar' },
      {},
      (res: any) => {
        responseData = res;
      }
    );

    expect(responseData).not.toBeNull();
    expect(responseData.ok).toBe(true);
    expect(responseData.count).toBe(2);
    expect(responseData.celebrations.length).toBe(2);
  });

  it('closes the gift modal when clicking the backdrop, but keeps it open when clicking inside the card', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂"
    });
    expect(env.document.getElementById('autogifter-modal')).not.toBeNull();

    // Clicking inside the card must NOT close the modal
    const card = modal.querySelector('.autogifter-modal-card');
    expect(card).not.toBeNull();
    card.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(env.document.getElementById('autogifter-modal')).not.toBeNull();

    // Clicking directly on the backdrop closes the modal cleanly
    modal.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(env.document.getElementById('autogifter-modal')).toBeNull();
  });

  it('closes the gift modal when pressing the Escape key and cleans up the keydown listener', () => {
    content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂"
    });
    expect(env.document.getElementById('autogifter-modal')).not.toBeNull();

    // Non-Escape key does not close
    env.document.dispatchEvent(new MockEvent('keydown', { key: 'Enter' }));
    expect(env.document.getElementById('autogifter-modal')).not.toBeNull();

    // Escape key closes cleanly
    env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape' }));
    expect(env.document.getElementById('autogifter-modal')).toBeNull();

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

      expect(dynamicChip.querySelectorAll('.autogifter-badge').length).toBe(1);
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

    expect(esChip.querySelector('.autogifter-badge')?.dataset.recipientName).toBe('Valentina');
    expect(frChip.querySelector('.autogifter-badge')?.dataset.recipientName).toBe('Luc');
    expect(apChip.querySelector('.autogifter-badge')?.dataset.recipientName).toBe("D'Angelo");
  });

  it('renders personalized greeting with Regenerate rotation and 1-tap WhatsApp share link', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂"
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
    expect(decodeURIComponent(waHref)).toContain('affiliateid=2026097209');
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
    const sympBadge = sympathyChip.querySelector('.autogifter-badge');
    expect(sympBadge?.dataset.occasionCategory).toBe('sympathy');
    sympBadge?.dispatchEvent(new MockEvent('click', { bubbles: true }));

    const sympModal = env.document.getElementById('autogifter-modal');
    const sympCards = sympModal?.querySelectorAll('.autogifter-bouquet-card') || [];
    const expectedSympIds = core.getBestsellers('sympathy', 5).map((i: any) => i.id);
    expect(sympCards.map((c: any) => c.dataset.itemId)).toEqual(expectedSympIds);

    // Click Thanksgiving badge -> modal must show Thanksgiving SKUs (zero Christmas or birthday fallback)
    const thanksBadge = thanksgivingChip.querySelector('.autogifter-badge');
    expect(thanksBadge?.dataset.occasionCategory).toBe('thanksgiving');
    thanksBadge?.dispatchEvent(new MockEvent('click', { bubbles: true }));

    const thanksModal = env.document.getElementById('autogifter-modal');
    const thanksCards = thanksModal?.querySelectorAll('.autogifter-bouquet-card') || [];
    const expectedThanksIds = core.getBestsellers('thanksgiving', 5).map((i: any) => i.id);
    expect(thanksCards.map((c: any) => c.dataset.itemId)).toEqual(expectedThanksIds);
  });

  it('renders tiered digital gift card selector ($15-$100) with verified HTTPS links and region switching', () => {
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday 🎂",
      region: 'US'
    });

    const tierPills = modal?.querySelectorAll('.autogifter-tier-pill') || [];
    expect(tierPills.length).toBe(4);
    const activeTier = tierPills.find((p: any) => p.classList.contains('active'));
    expect(activeTier?.textContent).toBe('$25');

    const giftCardLinks = modal?.querySelectorAll('.autogifter-btn-giftcard') || [];
    expect(giftCardLinks.length).toBeGreaterThanOrEqual(2);
    giftCardLinks.forEach((link: any) => {
      const href = link.getAttribute('href') || '';
      expect(href.startsWith('https://')).toBe(true);
      expect(href).toContain('amount=25');
      expect(href).toContain('utm_campaign=chrome_modal');
      expect(href).not.toContain('autogifter-20');
    });

    const tier50 = tierPills.find((p: any) => p.textContent === '$50');
    tier50?.dispatchEvent(new MockEvent('click', { bubbles: true }));
    const updatedLinks = modal?.querySelectorAll('.autogifter-btn-giftcard') || [];
    expect(updatedLinks[0].getAttribute('href')).toContain('amount=50');

    const intlBtn = modal?.querySelectorAll('.autogifter-region-pill').find((b: any) => b.dataset.region === 'GLOBAL');
    intlBtn?.dispatchEvent(new MockEvent('click', { bubbles: true }));
    const intlNotice = modal?.querySelector('.autogifter-region-notice');
    expect(intlNotice?.textContent).toContain('US & Canada delivery only');
    const intlPartnerCards = modal?.querySelectorAll('.autogifter-partner-card') || [];
    expect(intlPartnerCards.map((c: any) => c.dataset.partnerId)).not.toContain('doordash_egift');
  });

  it('attaches HTTPS sub_id attribution, honors custom affiliateId, and logs PII-free click telemetry on modal links', () => {
    const loggedClicks: any[] = [];
    (global as any).AutoGifterTelemetry = {
      logOutboundClick: jest.fn((payload: any) => {
        loggedClicks.push(payload);
      })
    };

    try {
      const modal = content.openGiftModal({
        recipientName: 'Sarah Connor',
        celebrationType: 'anniversary',
        rawTitle: "Sarah Connor's Anniversary",
        affiliateId: '777888999'
      });

      const orderLinks = modal?.querySelectorAll('.autogifter-btn-order') || [];
      expect(orderLinks.length).toBeGreaterThanOrEqual(2);

      const firstHref = orderLinks[0].getAttribute('href') || '';
      expect(firstHref.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      expect(firstHref).toContain('affiliateid=777888999');
      expect(firstHref).toContain('sub_id=ext_modal__anniversary__slot1');

      const secondHref = orderLinks[1].getAttribute('href') || '';
      expect(secondHref).toContain('sub_id=ext_modal__anniversary__slot2');

      const browseLink = modal?.querySelector('.autogifter-browse-all-link');
      const browseHref = browseLink?.getAttribute('href') || '';
      expect(browseHref).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=777888999&sub_id=ext_modal__anniversary__browse'
      );

      // Click order link: stops propagation, does NOT cancel navigation, logs zero-PII click
      const orderEvt = new MockEvent('click', { bubbles: true });
      orderLinks[0].dispatchEvent(orderEvt);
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
        actionType: 'order'
      });
      expect(loggedClicks[0].sku).toBeTruthy();
      expect(loggedClicks[1]).toEqual({
        surface: 'ext_modal',
        occasion: 'anniversary',
        slot: 'browse',
        actionType: 'browse',
        sku: null
      });
      expect(JSON.stringify(loggedClicks)).not.toContain('Sarah');
    } finally {
      delete (global as any).AutoGifterTelemetry;
    }
  });

  it('uses thumbnailImage with lazy loading, async decoding, and 96x96 dimensions in openGiftModal, with detailImage fallback', () => {
    const bestsellers = core.getBestsellers('birthday', 5);
    const modal = content.openGiftModal({
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      rawTitle: "Sarah's Birthday"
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
          thumbnailImage: ''
        }
      ];
      const fallbackModal = content.openGiftModal({
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        rawTitle: "Sarah's Birthday"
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
});
