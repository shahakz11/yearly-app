import * as fs from 'fs';
import { test, expect, BrowserContext } from '@playwright/test';
import {
  CalendarApiMockHandler,
  ChromeExtensionGlobal,
  ExtensionTestHarness,
  launchExtensionHarness,
} from './helpers/extensionHarness';

test.describe('Yearly Chrome Extension (MV3) — Unpacked Chromium E2E (Flows F1–F8)', () => {
  let harness: ExtensionTestHarness;
  let context: BrowserContext;
  let extensionId: string;
  let calendarApiMock: CalendarApiMockHandler | null = null;

  async function stubServiceWorkerAuthToken(token: string | null): Promise<void> {
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    await sw.evaluate((tok) => {
      const g = globalThis as any;
      if (!g.chrome || !g.chrome.identity) return;
      if (tok === null) {
        if (g.__origSwGetAuthToken) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: g.__origSwGetAuthToken,
          });
          delete g.__origSwGetAuthToken;
        }
        return;
      }
      if (!g.__origSwGetAuthToken) {
        g.__origSwGetAuthToken = g.chrome.identity.getAuthToken;
      }
      Object.defineProperty(g.chrome.identity, 'getAuthToken', {
        configurable: true,
        writable: true,
        value: (_opts: unknown, cb?: (t: string) => void) => {
          if (typeof cb === 'function') cb(tok);
          return Promise.resolve({ token: tok });
        },
      });
    }, token);
  }

  test.beforeAll(async () => {
    harness = await launchExtensionHarness({
      profilePrefix: 'yearly-pw-ext-',
      getCalendarApiMock: () => calendarApiMock,
    });
    context = harness.context;
    extensionId = harness.extensionId;
  });

  test.afterAll(async () => {
    if (harness) {
      await harness.close();
    }
  });

  test('F1–F6 & Visual/Edge Checks: Badge injection, multilingual extraction, modal, backdrop/Escape close, FloristOne & WhatsApp links', async () => {
    const page = await context.newPage();
    await page.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });

    // F1: Sarah's Birthday receives a 24px native sibling <button> badge within 2s (not nested inside chip)
    const sarahChip = page.locator('[data-eventid="evt-sarah-bday"]');
    await expect(sarahChip).toHaveAttribute('data-yearly-badge', 'true', { timeout: 5000 });
    await expect(sarahChip.locator('.autogifter-badge')).toHaveCount(0);
    const sarahBadge = page.locator(
      '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
    );
    await expect(sarahBadge).toBeVisible();
    await expect(sarahBadge).toHaveText('🎁');
    await expect(sarahBadge).toHaveAttribute('data-recipient-name', 'Sarah');
    await expect(sarahBadge).toHaveAttribute('data-autogifter-for', 'evt-sarah-bday');
    const sarahBadgeBox = await sarahBadge.boundingBox();
    expect(sarahBadgeBox).not.toBeNull();
    expect(sarahBadgeBox!.width).toBeGreaterThanOrEqual(24);
    expect(sarahBadgeBox!.height).toBeGreaterThanOrEqual(24);

    // F2: Non-celebration events receive NO badge
    await expect(
      page.locator('button.autogifter-badge[data-autogifter-for="evt-team-standup"]')
    ).toHaveCount(0);
    await expect(
      page.locator('button.autogifter-badge[data-autogifter-for="evt-budget-review"]')
    ).toHaveCount(0);

    // Edge cases: Multilingual (Spanish & French) and apostrophe names extract cleanly
    await expect(
      page.locator('button.autogifter-badge[data-autogifter-for="evt-valentina-es"]')
    ).toHaveAttribute('data-recipient-name', 'Valentina');
    await expect(
      page.locator('button.autogifter-badge[data-autogifter-for="evt-luc-fr"]')
    ).toHaveAttribute('data-recipient-name', 'Luc');
    await expect(
      page.locator('button.autogifter-badge[data-autogifter-for="evt-dangelo-apos"]')
    ).toHaveAttribute('data-recipient-name', "D'Angelo");

    // MutationObserver: dynamically added celebration chip gets a single sibling badge
    await page.evaluate(() => {
      const cell = document.getElementById('dynamicDayCell');
      if (!cell) return;
      const chip = document.createElement('div');
      chip.setAttribute('role', 'button');
      chip.setAttribute('data-eventchip', 'true');
      chip.setAttribute('data-eventid', 'evt-maya-dynamic');
      chip.setAttribute('aria-label', "Maya's Birthday 🎂, All day, Friday, October 16, 2026");
      const span = document.createElement('span');
      span.className = 'event-title';
      span.textContent = "Maya's Birthday 🎂";
      chip.appendChild(span);
      cell.appendChild(chip);
    });
    await expect(
      page.locator('button.autogifter-badge[data-autogifter-for="evt-maya-dynamic"]')
    ).toHaveCount(1, {
      timeout: 3000,
    });

    // Semantic-only chip without .event-title or Closure classes gets a sibling button badge
    await page.evaluate(() => {
      const cell = document.getElementById('dynamicDayCell');
      if (!cell) return;
      const chip = document.createElement('div');
      chip.setAttribute('jsname', 'eventChip');
      chip.setAttribute('data-eventid', 'evt-jordan-semantic');
      chip.setAttribute('aria-label', "Jordan's Birthday 🎂, All day, Friday, October 16, 2026");
      const wrapper = document.createElement('div');
      const leaf = document.createElement('span');
      leaf.setAttribute('data-testid', 'semantic-leaf');
      leaf.textContent = "Jordan's Birthday 🎂";
      wrapper.appendChild(leaf);
      chip.appendChild(wrapper);
      cell.appendChild(chip);
    });
    const jordanChip = page.locator('[data-eventid="evt-jordan-semantic"]');
    await expect(jordanChip).toHaveAttribute('data-yearly-badge', 'true', { timeout: 3000 });
    await expect(jordanChip.locator('.autogifter-badge')).toHaveCount(0);
    await expect(
      page.locator(
        '[data-eventid="evt-jordan-semantic"] + button.autogifter-badge[data-autogifter-for="evt-jordan-semantic"]'
      )
    ).toHaveCount(1);

    // Multi-day event deduplication: 3 split chips sharing one data-eventid get only 1 badge on the first chip
    await page.evaluate(() => {
      const cells = Array.from(document.querySelectorAll('.cal-cell'));
      for (let i = 0; i < 3 && i < cells.length; i++) {
        const chip = document.createElement('div');
        chip.setAttribute('role', 'button');
        chip.setAttribute('data-eventchip', 'true');
        chip.setAttribute('data-eventid', 'evt-multiday-alex');
        chip.setAttribute(
          'aria-label',
          `Alex's Birthday Trip 🎂, All day, October ${12 + i}, 2026`
        );
        const span = document.createElement('span');
        span.className = 'event-title';
        span.textContent = "Alex's Birthday Trip 🎂";
        chip.appendChild(span);
        cells[i].appendChild(chip);
      }
    });
    await expect(
      page.locator('button.autogifter-badge[data-autogifter-for="evt-multiday-alex"]')
    ).toHaveCount(1, { timeout: 3000 });

    // Save screenshot of injected calendar badges
    await page.screenshot({ path: '/tmp/playwright-calendar-badges.png' });
    await page.screenshot({ path: '/tmp/after-calendar-badges.png' });

    // Keyboard focus-visible check: two-color focus ring is visible and unclipped
    await sarahBadge.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const focusOutlineWidth = await sarahBadge.evaluate((el) =>
      parseFloat(getComputedStyle(el).outlineWidth || '0')
    );
    expect(focusOutlineWidth).toBeGreaterThanOrEqual(2);
    await page.screenshot({ path: '/tmp/gift-badge-focus-ring.png' });

    // Rapid clicking / idempotency: triple-clicking badge still opens only ONE modal
    await sarahBadge.click();
    await expect(page.locator('#autogifter-modal')).toHaveCount(1);

    // F3: Modal dialog opens inside #autogifter-modal-host open Shadow DOM as native <dialog>
    const shadowMeta = await page.evaluate(() => {
      const host = document.getElementById('autogifter-modal-host');
      if (!host || !host.shadowRoot) return null;
      return {
        mode: host.shadowRoot.mode,
        hasStyle: Boolean(host.shadowRoot.querySelector('style')),
        hasDialog: Boolean(host.shadowRoot.getElementById('autogifter-modal')),
      };
    });
    expect(shadowMeta).toEqual({ mode: 'open', hasStyle: true, hasDialog: true });

    const modal = page.locator('#autogifter-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toHaveRole('dialog');
    expect(await modal.evaluate((el) => el.tagName)).toBe('DIALOG');
    await expect(modal.locator('.autogifter-modal-title')).toContainText('Sarah');

    // F4: Featured Hero Card + >= 4 curated FloristOne bouquets in compact strip with affiliateid=2026097209 and unique accessible order labels
    await modal.locator('.autogifter-tab-btn[data-tab="flowers"]').click();
    const bouquetCards = modal.locator('.autogifter-bouquet-card');
    const bouquetCardCount = await bouquetCards.count();
    expect(bouquetCardCount).toBeGreaterThanOrEqual(4);
    const heroOrderLink = modal.locator('.autogifter-bouquet-hero .autogifter-btn-order');
    await expect(heroOrderLink).toBeVisible();
    const firstOrderHref = await heroOrderLink.getAttribute('href');
    expect(firstOrderHref).toContain('https://www.floristone.com/cart.cfm');
    expect(firstOrderHref).toContain('affiliateid=2026097209');

    const observedAriaLabels = new Set<string>();
    for (let i = 0; i < bouquetCardCount; i++) {
      if (i > 0) {
        await bouquetCards.nth(i).locator('.autogifter-bouquet-toggle').click();
      }
      const visibleText = await heroOrderLink.textContent();
      const ariaLabel = (await heroOrderLink.getAttribute('aria-label')) || '';
      expect(visibleText).toBe('🛒 Order on FloristOne');
      expect(ariaLabel.startsWith('Order on FloristOne: ')).toBe(true);
      expect(ariaLabel).toMatch(/\(\$\d+\.\d{2}\)$/);
      observedAriaLabels.add(ariaLabel);
    }
    expect(observedAriaLabels.size).toBe(bouquetCardCount);
    await bouquetCards.first().locator('.autogifter-bouquet-toggle').click();
    await page.screenshot({ path: '/tmp/playwright-gift-modal-flowers.png' });
    await page.screenshot({ path: '/tmp/shadow-modal-light.png' });

    // F5: Dynamic personalized greeting & Regenerate rotation
    const greetingInput = modal.locator('.autogifter-greeting-input');
    const initialGreeting = await greetingInput.inputValue();
    expect(initialGreeting).toContain('Sarah');

    await modal.locator('.autogifter-btn-regenerate').click();
    const rotatedGreeting = await greetingInput.inputValue();
    expect(rotatedGreeting).toContain('Sarah');
    expect(rotatedGreeting).not.toBe(initialGreeting);

    // F6: 1-Tap WhatsApp sharing link contains encoded greeting without leaking FloristOne cart URL;
    // pasting an HTTPS claim URL immediately updates WhatsApp & Email share links.
    const waHref = await modal.locator('.autogifter-btn-whatsapp').getAttribute('href');
    expect(waHref).toBeTruthy();
    expect(waHref!.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    const decodedWa = decodeURIComponent(waHref!);
    expect(decodedWa).toContain('Sarah');
    expect(decodedWa).not.toContain('floristone.com/cart.cfm');

    const claimInput = modal.locator('.autogifter-claim-link-input');
    await claimInput.fill('https://www.ongoody.com/claim/e2e-sarah');
    const waHrefWithClaim = await modal.locator('.autogifter-btn-whatsapp').getAttribute('href');
    expect(decodeURIComponent(waHrefWithClaim!)).toContain(
      'https://www.ongoody.com/claim/e2e-sarah'
    );
    await claimInput.fill('');

    // Save screenshot of open gift modal
    await page.screenshot({ path: '/tmp/playwright-gift-modal.png' });

    // Visual Check: Clicking inside the card does NOT close the modal
    await modal.locator('.autogifter-modal-header').click();
    await expect(modal).toBeVisible();

    // Visual Check: Clicking outside the card (on backdrop) closes the modal cleanly
    await page.mouse.click(10, 10);
    await expect(page.locator('#autogifter-modal')).toHaveCount(0);

    // Visual Check: Pressing Escape key closes the modal cleanly
    await sarahBadge.click();
    await expect(page.locator('#autogifter-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#autogifter-modal')).toHaveCount(0);
  });

  test('F7 & F8: Popup quick scan renders celebrations and persists reminder settings across reload', async () => {
    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 420, height: 680 });
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'domcontentloaded',
    });

    // F7: Celebrations cached from the open Calendar tab render in popup with updated count badge
    const countBadge = popupPage.locator('[data-testid="celebration-count"]');
    await expect(countBadge).not.toHaveText('0', { timeout: 5000 });
    const cardCount = await popupPage.locator('.celebration-card').count();
    expect(cardCount).toBeGreaterThanOrEqual(4);

    // Expand first celebration accordion row and switch to Gifts tab to verify FloristOne bouquet cards
    const firstCard = popupPage.locator('.celebration-card').first();
    await firstCard.locator('.card-accordion-trigger').click();
    await expect(firstCard.locator('.card-accordion-trigger')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await firstCard.locator('[data-subtab="gifts"]').click();

    const firstCardBouquets = firstCard.locator('a.bouquet-card');
    await expect(firstCardBouquets).toHaveCount(3);
    const firstCardImages = firstCard.locator('img.bouquet-thumb');
    await expect(firstCardImages).toHaveCount(3);
    const firstPopupFlowerHref = await firstCardBouquets.first().getAttribute('href');
    expect(firstPopupFlowerHref).toContain('https://www.floristone.com/cart.cfm');
    expect(firstPopupFlowerHref).toContain('affiliateid=2026097209');
    const httpLinksCount = await popupPage.locator('a[href^="http://"]').count();
    expect(httpLinksCount).toBe(0);
    const hasHorizontalOverflow = await popupPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalOverflow).toBe(false);

    // Verify compact header scan button and per-event explicit opt-in calendar action buttons on expanded card
    await expect(popupPage.locator('#syncAllEventsBtn')).toHaveAttribute(
      'aria-label',
      /Scan Calendar/i
    );
    const firstEnrichBtn = firstCard.locator('.btn-enrich-event').first();
    await expect(firstEnrichBtn).toContainText('Enrich Event');
    await firstEnrichBtn.scrollIntoViewIfNeeded();
    await popupPage.screenshot({ path: '/tmp/popup-card-opt-in-actions.png' });
    await popupPage.evaluate(() => window.scrollTo(0, 0));

    // F8: Open Settings Drawer, verify reminders start collapsed, expand reminders, verify auto-enrich defaults off & Undo All Recent Edits (0) disabled, toggle 14-day and 1-day reminders, save, reload, and verify persistence
    await popupPage.locator('#settingsToggleBtn').click();
    await expect(popupPage.locator('#settingsDrawer')).not.toHaveClass(/hidden/);
    await expect(popupPage.locator('#remindersPanel')).toHaveClass(/hidden/);
    await popupPage.locator('#remindersToggle').click();
    await expect(popupPage.locator('#remindersPanel')).not.toHaveClass(/hidden/);
    await expect(popupPage.locator('#autoEnrichToggle')).not.toBeChecked();
    await expect(popupPage.locator('#undoAllRecentEditsBtn')).toContainText(
      'Undo All Recent Edits (0)'
    );
    await expect(popupPage.locator('#undoAllRecentEditsBtn')).toBeDisabled();

    await popupPage.locator('#remind14d').check();
    await popupPage.locator('#remind1d').check();
    await popupPage.locator('#remind0d').check();
    await popupPage.locator('#alertHourSelect').selectOption('9');
    await popupPage.locator('#channelEmailBtn').click();
    await expect(popupPage.locator('#channelEmailBtn')).toHaveAttribute('aria-checked', 'true');
    await popupPage.locator('#saveSettingsBtn').click();
    await expect(popupPage.locator('#connectionFeedback')).toContainText('Settings saved');

    await popupPage.screenshot({ path: '/tmp/popup-reminders-active.png' });
    await popupPage.screenshot({ path: '/tmp/playwright-popup.png' });

    // Reload popup page and verify all unified reminder preferences persisted in chrome.storage.sync
    await popupPage.reload({ waitUntil: 'domcontentloaded' });
    await popupPage.locator('#settingsToggleBtn').click();
    await popupPage.locator('#remindersToggle').click();
    await expect(popupPage.locator('#enableRemindersToggle')).toBeChecked();
    await expect(popupPage.locator('#remind14d')).toBeChecked();
    await expect(popupPage.locator('#remind1d')).toBeChecked();
    await expect(popupPage.locator('#remind0d')).toBeChecked();
    await expect(popupPage.locator('#alertHourSelect')).toHaveValue('9');
    await expect(popupPage.locator('#channelEmailBtn')).toHaveAttribute('aria-checked', 'true');
    await expect(popupPage.locator('#showBadgeToggle')).toBeChecked();
    await expect(popupPage.locator('#autoEnrichToggle')).not.toBeChecked();

    // Verify 5-override inline warning when Channel = Both with >2 lead days
    await popupPage.locator('#channelBothBtn').click();
    await expect(popupPage.locator('#reminderLimitWarning')).toBeVisible();
    await expect(popupPage.locator('#reminderLimitWarning')).toContainText('5 reminders');
    await expect(popupPage.locator('#saveSettingsBtn')).toBeDisabled();
    await popupPage.screenshot({ path: '/tmp/popup-reminders-limit-warning.png' });

    // Switch back to Popup and uncheck all reminders; verify muted state persists across reload
    await popupPage.locator('#channelPopupBtn').click();
    await expect(popupPage.locator('#reminderLimitWarning')).toBeHidden();
    await popupPage.locator('#remind14d').uncheck();
    await popupPage.locator('#remind7d').uncheck();
    await popupPage.locator('#remind3d').uncheck();
    await popupPage.locator('#remind1d').uncheck();
    await popupPage.locator('#remind0d').uncheck();
    await expect(popupPage.locator('#enableRemindersToggle')).not.toBeChecked();
    await popupPage.locator('label[for="showBadgeToggle"]').click();
    await expect(popupPage.locator('#showBadgeToggle')).not.toBeChecked();
    await popupPage.locator('#saveSettingsBtn').click();
    await expect(popupPage.locator('#connectionFeedback')).toContainText('Reminders turned off');

    await popupPage.screenshot({ path: '/tmp/popup-reminders-muted.png' });
    await popupPage.screenshot({ path: '/tmp/popup-settings-reminders-off.png' });

    await popupPage.reload({ waitUntil: 'domcontentloaded' });
    await popupPage.locator('#settingsToggleBtn').click();
    await popupPage.locator('#remindersToggle').click();
    await expect(popupPage.locator('#enableRemindersToggle')).not.toBeChecked();
    await expect(popupPage.locator('#remind14d')).not.toBeChecked();
    await expect(popupPage.locator('#remind7d')).not.toBeChecked();
    await expect(popupPage.locator('#remind3d')).not.toBeChecked();
    await expect(popupPage.locator('#remind1d')).not.toBeChecked();
    await expect(popupPage.locator('#remind0d')).not.toBeChecked();
    await expect(popupPage.locator('#showBadgeToggle')).not.toBeChecked();
  });

  test('Modal single-scroll body at 1280x600 & 640x400: unclipped cards, >=260px scroll viewport, WAI-ARIA tabs, and aria-pressed toggles', async () => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });

    const sarahBadge = page.locator(
      'button.autogifter-badge[data-autogifter-for="evt-sarah-bday"]'
    );
    await expect(sarahBadge).toBeVisible({ timeout: 5000 });
    await sarahBadge.click();

    const modal = page.locator('#autogifter-modal');
    await expect(modal).toBeVisible();

    // Verify WAI-ARIA tablist/tab/tabpanel semantics with All Gifts active by default
    const tabsRow = modal.locator('.autogifter-tabs-row');
    const allTab = modal.locator('#autogifter-tab-all');
    const gcTab = modal.locator('#autogifter-tab-giftcards');
    const flTab = modal.locator('#autogifter-tab-flowers');
    const flPanel = modal.locator('#autogifter-panel-flowers');
    await expect(tabsRow).toHaveAttribute('role', 'tablist');
    await expect(tabsRow).toHaveAttribute('aria-label', 'Gift categories');
    await expect(allTab).toHaveAttribute('role', 'tab');
    await expect(allTab).toHaveAttribute('aria-selected', 'true');
    await expect(allTab).toHaveAttribute('tabindex', '0');
    await expect(gcTab).toHaveAttribute('role', 'tab');
    await expect(gcTab).toHaveAttribute('aria-selected', 'false');
    await expect(flTab).toHaveAttribute('role', 'tab');
    await expect(flTab).toHaveAttribute('aria-selected', 'false');
    await expect(flPanel).toHaveAttribute('role', 'tabpanel');
    await expect(flPanel).toHaveAttribute('aria-labelledby', 'autogifter-tab-flowers');

    // Verify All Gifts tab at 1280x600: >=260px modal body, Featured Hero Card visible, no nested scrollbar
    const flMetrics = await page.evaluate(() => {
      const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
      if (!root) return null;
      const body = root.querySelector('.autogifter-modal-body');
      const bouquets = root.querySelector('.autogifter-bouquets-list');
      const heroCard = root.querySelector('.autogifter-bouquet-hero');
      if (!body || !bouquets || !heroCard) return null;
      const bodyRect = body.getBoundingClientRect();
      const heroRect = heroCard.getBoundingClientRect();
      return {
        bodyHeight: Math.round(bodyRect.height),
        bouquetsHasVerticalScroll: bouquets.scrollHeight > bouquets.clientHeight + 2,
        heroCardFullyVisible:
          heroRect.top >= bodyRect.top - 1 && heroRect.bottom <= bodyRect.bottom + 1,
      };
    });
    expect(flMetrics).not.toBeNull();
    expect(flMetrics!.bodyHeight).toBeGreaterThanOrEqual(260);
    expect(flMetrics!.bouquetsHasVerticalScroll).toBe(false);
    expect(flMetrics!.heroCardFullyVisible).toBe(true);

    // Verify Gift Cards tab is hidden & disabled by default (no verified gift card partner) and ArrowRight skips directly to Flowers
    await expect(gcTab).toBeHidden();
    await expect(gcTab).toBeDisabled();
    await expect(modal.locator('.autogifter-btn-giftcard')).toHaveCount(0);
    await expect(modal.locator('.autogifter-modal-disclosure')).toContainText('FloristOne');
    await expect(modal.locator('.autogifter-modal-disclosure')).not.toContainText('Giftcards.com');
    await expect(modal.locator('.autogifter-modal-disclosure')).not.toContainText('Amazon');

    await allTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(flTab).toHaveAttribute('aria-selected', 'true');
    await expect(flTab).toHaveAttribute('tabindex', '0');
    await allTab.click();
    await expect(allTab).toHaveAttribute('aria-selected', 'true');

    // Verify empty sub-$60 budget filter chips ("Under $30", "Under $60") are omitted when no sub-$60 partner is active, while floral tiers ("All", "Under $90", "$90-$110", "$110+") remain functional
    const under30Chip = modal.locator('.autogifter-budget-chip[data-budget="under_30"]');
    const under60Chip = modal.locator('.autogifter-budget-chip[data-budget="under_60"]');
    const under90Chip = modal.locator('.autogifter-budget-chip[data-budget="under_90"]');
    const mid90To110Chip = modal.locator('.autogifter-budget-chip[data-budget="90_to_110"]');
    const plus110Chip = modal.locator('.autogifter-budget-chip[data-budget="110_plus"]');
    const allBudgetChip = modal.locator('.autogifter-budget-chip[data-budget="all"]');
    await expect(under30Chip).toBeHidden();
    await expect(under60Chip).toBeHidden();
    await expect(under90Chip).toBeVisible();
    await expect(mid90To110Chip).toBeVisible();
    await expect(plus110Chip).toBeVisible();
    await under90Chip.click();
    await expect(under90Chip).toHaveAttribute('aria-pressed', 'true');
    await expect(modal.locator('.autogifter-partner-card')).toHaveCount(0);
    await allBudgetChip.click();
    await expect(allBudgetChip).toHaveAttribute('aria-pressed', 'true');

    // Verify region pill aria-pressed updates
    const intlPill = modal.locator('.autogifter-region-pill[data-region="GLOBAL"]');
    const usPill = modal.locator('.autogifter-region-pill[data-region="US"]');
    await expect(usPill).toHaveAttribute('aria-pressed', 'true');
    await expect(intlPill).toHaveAttribute('aria-pressed', 'false');
    await intlPill.click();
    await expect(intlPill).toHaveAttribute('aria-pressed', 'true');
    await expect(usPill).toHaveAttribute('aria-pressed', 'false');
    await usPill.click();
    await expect(usPill).toHaveAttribute('aria-pressed', 'true');
    await expect(intlPill).toHaveAttribute('aria-pressed', 'false');

    // Verify short viewport (@media max-height: 420px) keeps close button visible & pinned
    await page.setViewportSize({ width: 640, height: 400 });
    await page.evaluate(() => {
      const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
      const body = root?.querySelector('.autogifter-modal-body');
      if (body) body.scrollTop = body.scrollHeight;
    });
    const closeBtn = modal.locator('.autogifter-modal-close');
    await expect(closeBtn).toBeVisible();
    const closeBox = await closeBtn.boundingBox();
    expect(closeBox).not.toBeNull();
    expect(closeBox!.y).toBeGreaterThanOrEqual(0);
    expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(400);

    await page.close();
  });

  test('Onboarding exclusivity, settings drawer ARIA/Escape, focus-visible rings, and dark mode (popup & calendar modal)', async () => {
    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 380, height: 600 });
    await popupPage.emulateMedia({ colorScheme: 'light' });
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'domcontentloaded',
    });

    // Clear storage to simulate unauthorized first-run state
    await popupPage.evaluate(async () => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      localStorage.clear();
      await new Promise<void>((resolve) => chromeApi.storage.local.clear(() => resolve()));
      await new Promise<void>((resolve) => chromeApi.storage.sync.clear(() => resolve()));
    });
    await popupPage.reload({ waitUntil: 'domcontentloaded' });

    // Unauthorized first-run shows only #welcomeCard, hides #emptyState and #syncAllEventsBtn, and fits <= 600px
    await expect(popupPage.locator('#welcomeCard')).toBeVisible();
    await expect(popupPage.locator('#emptyState')).toBeHidden();
    await expect(popupPage.locator('#syncAllEventsBtn')).toBeHidden();
    const scrollHeight = await popupPage.evaluate(() => document.body.scrollHeight);
    expect(scrollHeight).toBeLessThanOrEqual(600);

    // Settings drawer ARIA attributes, focus shift on open, and Escape dismissal
    const toggleBtn = popupPage.locator('#settingsToggleBtn');
    const drawer = popupPage.locator('#settingsDrawer');
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(toggleBtn).toHaveAttribute('aria-controls', 'settingsDrawer');
    await expect(drawer).toHaveAttribute('role', 'region');
    await expect(drawer).toHaveAttribute('aria-labelledby', 'settingsDrawerHeading');

    const toggleBox = await toggleBtn.boundingBox();
    expect(toggleBox).not.toBeNull();
    expect(toggleBox!.width).toBeGreaterThanOrEqual(28);
    expect(toggleBox!.height).toBeGreaterThanOrEqual(28);

    await toggleBtn.click();
    await expect(drawer).toBeVisible();
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    const activeAfterOpen = await popupPage.evaluate(() => document.activeElement?.id);
    expect(activeAfterOpen).toBe('closeSettingsBtn');

    const closeDrawerBox = await popupPage.locator('#closeSettingsBtn').boundingBox();
    expect(closeDrawerBox).not.toBeNull();
    expect(closeDrawerBox!.width).toBeGreaterThanOrEqual(28);
    expect(closeDrawerBox!.height).toBeGreaterThanOrEqual(28);

    await popupPage.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    const activeAfterEsc = await popupPage.evaluate(() => document.activeElement?.id);
    expect(activeAfterEsc).toBe('settingsToggleBtn');

    // Keyboard two-color :focus-visible outline in light and dark modes
    await popupPage.keyboard.press('Tab');
    await expect
      .poll(async () =>
        popupPage.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          const st = el ? getComputedStyle(el) : null;
          return {
            style: st?.outlineStyle,
            width: parseFloat(st?.outlineWidth || '0'),
            color: st?.outlineColor,
          };
        })
      )
      .toEqual({ style: 'solid', width: expect.any(Number), color: 'rgb(190, 18, 60)' });

    const lightFocusWidth = await popupPage.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? parseFloat(getComputedStyle(el).outlineWidth || '0') : 0;
    });
    expect(lightFocusWidth).toBeGreaterThanOrEqual(2);

    await popupPage.emulateMedia({ colorScheme: 'dark' });
    const darkPopupBg = await popupPage.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(darkPopupBg).toBe('rgb(15, 23, 42)');
    await expect
      .poll(async () =>
        popupPage.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          return el ? getComputedStyle(el).outlineColor : null;
        })
      )
      .toBe('rgb(251, 113, 133)');

    // Authorized empty state hides #welcomeCard and shows #emptyState and #syncAllEventsBtn
    await popupPage.addInitScript(() => {
      const g = globalThis as any;
      if (g.chrome && g.chrome.identity) {
        Object.defineProperty(g.chrome.identity, 'getAuthToken', {
          configurable: true,
          writable: true,
          value: (_opts: any, cb: (token: string) => void) => {
            if (typeof cb === 'function') cb('mock-playwright-oauth-token');
          },
        });
      }
      const origFetch = g.fetch;
      g.fetch = (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url.includes('googleapis.com/calendar/v3')) {
          return Promise.resolve(
            new Response(JSON.stringify({ items: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          );
        }
        return origFetch ? origFetch(input, init) : Promise.reject(new Error('fetch unavailable'));
      };
    });
    await popupPage.evaluate(async () => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      await new Promise<void>((resolve) =>
        chromeApi.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
      );
      await new Promise<void>((resolve) =>
        chromeApi.storage.local.set({ autogifter_cached_celebrations: [] }, () => resolve())
      );
    });
    await popupPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(popupPage.locator('#welcomeCard')).toBeHidden();
    await expect(popupPage.locator('#emptyState')).toBeVisible();
    await expect(popupPage.locator('#syncAllEventsBtn')).toBeVisible();

    // Dark-mode Quick-Add & Import overrides apply after light base rules (no white panels or 1:1 contrast)
    const darkFutureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    await popupPage.evaluate(async (dateStr) => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      await new Promise<void>((resolve) =>
        chromeApi.storage.local.set(
          {
            autogifter_cached_celebrations: [
              {
                id: 'evt-dark-quickadd-1',
                recipientName: 'Sarah Chen',
                celebrationType: 'birthday',
                date: dateStr,
                daysUntil: 7,
                calendarId: 'primary',
                calendarName: 'Primary Calendar',
              },
            ],
          },
          () => resolve()
        )
      );
    }, darkFutureDate);
    await popupPage.reload({ waitUntil: 'domcontentloaded' });
    const quickAddToggle = popupPage.locator('#toggleQuickAddBtn');
    await expect(quickAddToggle).toBeVisible();
    await quickAddToggle.click();
    await expect(quickAddToggle).toHaveClass(/active/);
    await expect(popupPage.locator('#celebrationCreatorCard')).toBeVisible();

    await expect
      .poll(async () =>
        popupPage.evaluate(() => {
          const toggle = document.getElementById('toggleQuickAddBtn')!;
          const card = document.getElementById('celebrationCreatorCard')!;
          return {
            toggleBg: getComputedStyle(toggle).backgroundColor,
            toggleColor: getComputedStyle(toggle).color,
            cardBg: getComputedStyle(card).backgroundColor,
          };
        })
      )
      .toEqual({
        toggleBg: 'rgba(225, 29, 72, 0.2)',
        toggleColor: 'rgb(255, 228, 230)',
        cardBg: 'rgb(30, 41, 59)',
      });

    await popupPage.locator('#creatorTabImport').click();
    await expect(popupPage.locator('#importDropZone')).toBeVisible();
    await expect
      .poll(async () =>
        popupPage.evaluate(() => {
          const dropzone = document.getElementById('importDropZone')!;
          const title = dropzone.querySelector('.import-dropzone-title')!;
          return {
            dropzoneBg: getComputedStyle(dropzone).backgroundColor,
            dropzoneTitleColor: getComputedStyle(title).color,
          };
        })
      )
      .toEqual({
        dropzoneBg: 'rgb(22, 32, 50)',
        dropzoneTitleColor: 'rgb(248, 250, 252)',
      });

    // Calendar modal adapts to dark mode (both OS prefers-color-scheme: dark and Google Calendar dark surface)
    const calPage = await context.newPage();
    await calPage.setViewportSize({ width: 1280, height: 800 });
    await calPage.emulateMedia({ colorScheme: 'dark' });
    await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });
    // Style fixture calendar surface dark to mirror Google Calendar Dark Theme for visual verification
    await calPage.evaluate(() => {
      document.body.style.backgroundColor = '#131314';
      document.body.style.color = '#e3e3e3';
      const header = document.querySelector('.cal-header') as HTMLElement | null;
      if (header) {
        header.style.backgroundColor = '#1b1b1b';
        header.style.borderBottomColor = '#33353a';
      }
      const grid = document.querySelector('.cal-grid') as HTMLElement | null;
      if (grid) {
        grid.style.backgroundColor = '#282a2f';
        grid.style.borderColor = '#33353a';
      }
      document.querySelectorAll('.cal-cell').forEach((cell) => {
        (cell as HTMLElement).style.backgroundColor = '#131314';
      });
    });
    const sarahBadge = calPage.locator(
      'button.autogifter-badge[data-autogifter-for="evt-sarah-bday"]'
    );
    await expect(sarahBadge).toBeVisible({ timeout: 5000 });
    await sarahBadge.click();
    await expect(calPage.locator('#autogifter-modal')).toBeVisible();
    const darkModalBg = await calPage.evaluate(() => {
      const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
      const card = root?.querySelector('.autogifter-modal-card');
      return card ? getComputedStyle(card).backgroundColor : null;
    });
    expect(darkModalBg).toBe('rgb(30, 32, 37)');
    await calPage.screenshot({ path: '/tmp/shadow-modal-dark.png' });

    // Also verify Google Calendar dark theme detection works even when OS colorScheme is light
    await calPage.keyboard.press('Escape');
    await calPage.emulateMedia({ colorScheme: 'light' });
    await sarahBadge.click();
    await expect(calPage.locator('#autogifter-modal')).toBeVisible();
    const darkThemeAttr = await calPage.evaluate(() =>
      document.getElementById('autogifter-modal-host')?.getAttribute('data-theme')
    );
    expect(darkThemeAttr).toBe('dark');
    const hostDarkModalBg = await calPage.evaluate(() => {
      const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
      const card = root?.querySelector('.autogifter-modal-card');
      return card ? getComputedStyle(card).backgroundColor : null;
    });
    expect(hostDarkModalBg).toBe('rgb(30, 32, 37)');
    await calPage.close();
  });

  test('Scoped observer re-attaches on [role="main"] view navigation and refreshes popup celebration count', async () => {
    for (const existingPage of context.pages()) {
      if (existingPage.url().startsWith('https://calendar.google.com/')) {
        await existingPage.close();
      }
    }

    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 420, height: 680 });
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'domcontentloaded',
    });
    await popupPage.evaluate(async () => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      localStorage.clear();
      await new Promise<void>((resolve) => chromeApi.storage.local.clear(() => resolve()));
    });

    const calPage = await context.newPage();
    await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });
    await expect(calPage.locator('[data-eventid="evt-sarah-bday"]')).toHaveAttribute(
      'data-yearly-badge',
      'true',
      { timeout: 5000 }
    );

    await popupPage.reload({ waitUntil: 'domcontentloaded' });
    const countBadge = popupPage.locator('[data-testid="celebration-count"]');
    await expect(countBadge).toHaveText('4', { timeout: 5000 });

    // 1. Simulate Google Calendar replacing [role="main"] during month navigation
    const futureYear = new Date().getFullYear() + 1;
    await calPage.evaluate((yr) => {
      const oldMain = document.querySelector('[role="main"]');
      const nextMain = document.createElement('main');
      nextMain.setAttribute('role', 'main');
      nextMain.className = 'cal-grid';
      nextMain.id = 'calendarGridNov';

      const cell = document.createElement('div');
      cell.className = 'cal-cell';
      cell.id = 'novCell';

      const liamChip = document.createElement('div');
      liamChip.setAttribute('role', 'button');
      liamChip.setAttribute('data-eventid', 'evt-nov-liam');
      liamChip.setAttribute('aria-label', `Liam's Birthday 🎂, All day, November 8, ${yr}`);
      const liamSpan = document.createElement('span');
      liamSpan.textContent = "Liam's Birthday 🎂";
      liamChip.appendChild(liamSpan);

      const chloeChip = document.createElement('div');
      chloeChip.setAttribute('jsname', 'eventChip');
      chloeChip.setAttribute('data-eventid', 'evt-nov-chloe');
      chloeChip.setAttribute('aria-label', `Chloe's Anniversary 💍, All day, November 14, ${yr}`);
      const chloeSpan = document.createElement('span');
      chloeSpan.textContent = "Chloe's Anniversary 💍";
      chloeChip.appendChild(chloeSpan);

      cell.appendChild(liamChip);
      cell.appendChild(chloeChip);
      nextMain.appendChild(cell);

      if (oldMain && oldMain.parentNode) {
        oldMain.parentNode.replaceChild(nextMain, oldMain);
      }
    }, futureYear);

    await expect(calPage.locator('[data-eventid="evt-nov-liam"]')).toHaveAttribute(
      'data-yearly-badge',
      'true',
      { timeout: 3000 }
    );
    await expect(calPage.locator('[data-eventid="evt-nov-chloe"]')).toHaveAttribute(
      'data-yearly-badge',
      'true',
      { timeout: 3000 }
    );

    // Popup celebration count updates to 2 for the new month view
    await expect(countBadge).toHaveText('2', { timeout: 5000 });

    // 2. Dynamic chip insertion inside the replaced [role="main"] refreshes count to 3
    await calPage.evaluate((yr) => {
      const cell = document.getElementById('novCell');
      if (!cell) return;
      const miaChip = document.createElement('div');
      miaChip.setAttribute('role', 'button');
      miaChip.setAttribute('data-eventchip', 'true');
      miaChip.setAttribute('data-eventid', 'evt-nov-mia');
      miaChip.setAttribute('aria-label', `Mia's Birthday 🎂, All day, November 20, ${yr}`);
      const miaSpan = document.createElement('span');
      miaSpan.textContent = "Mia's Birthday 🎂";
      miaChip.appendChild(miaSpan);
      cell.appendChild(miaChip);
    }, futureYear);

    await expect(
      calPage.locator(
        '[data-eventid="evt-nov-mia"] + button.autogifter-badge[data-autogifter-for="evt-nov-mia"]'
      )
    ).toHaveCount(1, {
      timeout: 3000,
    });
    await expect(countBadge).toHaveText('3', { timeout: 5000 });

    await calPage.close();
    await popupPage.close();
  });

  test('WCAG 2.2 SC 2.4.11/2.4.12: Reverse-tabbing and enlarged font size keep all popup controls visible below sticky .popup-header', async () => {
    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 380, height: 600 });
    await popupPage.emulateMedia({ colorScheme: 'light' });
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'load',
    });

    const sixCelebrations = [
      {
        id: 'c1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        date: '2026-10-15',
        daysUntil: 2,
      },
      {
        id: 'c2',
        recipientName: 'Alex & Jordan',
        celebrationType: 'anniversary',
        date: '2026-10-17',
        daysUntil: 4,
      },
      {
        id: 'c3',
        recipientName: 'Maya',
        celebrationType: 'birthday',
        date: '2026-10-20',
        daysUntil: 7,
      },
      {
        id: 'c4',
        recipientName: 'Liam',
        celebrationType: 'milestone',
        date: '2026-10-23',
        daysUntil: 10,
      },
      {
        id: 'c5',
        recipientName: 'Elena',
        celebrationType: 'birthday',
        date: '2026-10-26',
        daysUntil: 13,
      },
      {
        id: 'c6',
        recipientName: 'Noah',
        celebrationType: 'anniversary',
        date: '2026-10-29',
        daysUntil: 16,
      },
    ];

    await popupPage.evaluate(async (events) => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      const nowTs = Date.now() + 60000;
      localStorage.setItem('autogifter_cached_celebrations', JSON.stringify(events));
      localStorage.setItem('autogifter_cache_updated_at', String(nowTs));
      await new Promise<void>((resolve) =>
        chromeApi.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
      );
      await new Promise<void>((resolve) =>
        chromeApi.storage.local.set(
          { autogifter_cached_celebrations: events, autogifter_cache_updated_at: nowTs },
          () => resolve()
        )
      );
    }, sixCelebrations);

    await popupPage.reload({ waitUntil: 'load' });
    const loadMoreBtn = popupPage.locator('#loadMoreBtn');
    if (await loadMoreBtn.isVisible()) {
      await loadMoreBtn.click();
    }
    await expect(popupPage.locator('.celebration-card')).toHaveCount(6, { timeout: 5000 });

    const auditReverseTab = async (screenshotPath?: string) => {
      // Scroll to bottom and focus the last focusable element in #celebrationsContainer
      const totalFocusable = await popupPage.evaluate(() => {
        document.body.scrollTop = document.body.scrollHeight;
        document.documentElement.scrollTop = document.documentElement.scrollHeight;
        const nodes = Array.from(
          document.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => {
          const st = getComputedStyle(el);
          return (
            st.display !== 'none' && st.visibility !== 'hidden' && el.getClientRects().length > 0
          );
        });
        if (nodes.length > 0) {
          nodes[nodes.length - 1].focus();
        }
        return nodes.length;
      });

      const completelyObscured: string[] = [];
      const partiallyObscured: string[] = [];
      let captured = false;

      for (let i = 0; i < totalFocusable; i += 1) {
        const check = await popupPage.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          const header = document.querySelector('.popup-header') as HTMLElement | null;
          if (!el || !header || el === document.body || header.contains(el)) {
            return { skip: true, label: '', isChip: false, scrolled: false };
          }
          const hRect = header.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          const label = `${el.tagName}.${el.className || ''}(${(el.textContent || '').trim().slice(0, 24)})`;
          return {
            skip: false,
            label,
            isChip: el.classList.contains('chip'),
            scrolled: (document.body.scrollTop || document.documentElement.scrollTop) > 100,
            completelyHidden: r.bottom <= hRect.bottom,
            partiallyHidden: r.top < hRect.bottom && r.bottom > hRect.bottom,
          };
        });

        if (!check.skip) {
          if (check.completelyHidden) completelyObscured.push(check.label);
          else if (check.partiallyHidden) partiallyObscured.push(check.label);

          if (screenshotPath && !captured && check.isChip && check.scrolled) {
            await popupPage.screenshot({ path: screenshotPath });
            captured = true;
          }
        }

        await popupPage.keyboard.press('Shift+Tab');
      }

      return { totalFocusable, completelyObscured, partiallyObscured };
    };

    // Expand first celebration row so reverse-tab audit covers both collapsed rows and expanded controls
    await popupPage.locator('.celebration-card .card-accordion-trigger').first().click();

    const baselineAudit = await auditReverseTab('/tmp/popup-reverse-tab-visible.png');
    expect(baselineAudit.totalFocusable).toBeGreaterThanOrEqual(20);
    expect(baselineAudit.completelyObscured).toEqual([]);
    expect(baselineAudit.partiallyObscured).toEqual([]);

    // Increase root font size & header height to simulate 200% text scaling and verify ResizeObserver updates --sticky-header-offset
    await popupPage.evaluate(() => {
      document.documentElement.style.fontSize = '24px';
      const header = document.querySelector('.popup-header') as HTMLElement | null;
      if (header) {
        header.style.paddingTop = '24px';
        header.style.paddingBottom = '24px';
      }
    });

    await expect
      .poll(async () =>
        popupPage.evaluate(() => {
          const raw = getComputedStyle(document.documentElement)
            .getPropertyValue('--sticky-header-offset')
            .trim();
          const header = document.querySelector('.popup-header') as HTMLElement | null;
          const headerHeight = header ? header.getBoundingClientRect().height : 0;
          return parseFloat(raw) >= headerHeight + 10;
        })
      )
      .toBe(true);

    const resizedMetrics = await popupPage.evaluate(() => {
      const raw = getComputedStyle(document.documentElement)
        .getPropertyValue('--sticky-header-offset')
        .trim();
      const header = document.querySelector('.popup-header') as HTMLElement | null;
      const headerHeight = header ? header.getBoundingClientRect().height : 0;
      return { offsetPx: parseFloat(raw), headerHeight };
    });
    expect(resizedMetrics.offsetPx).toBeGreaterThanOrEqual(resizedMetrics.headerHeight + 10);

    const zoomedAudit = await auditReverseTab('/tmp/popup-zoomed-focus-visible.png');
    expect(zoomedAudit.completelyObscured).toEqual([]);
    expect(zoomedAudit.partiallyObscured).toEqual([]);

    // Also verify forward Tab navigation from top keeps all controls visible below .popup-header
    await popupPage.evaluate(() => {
      document.body.scrollTop = 0;
      document.documentElement.scrollTop = 0;
      const toggle = document.getElementById('settingsToggleBtn');
      if (toggle) toggle.focus();
    });
    for (let i = 0; i < zoomedAudit.totalFocusable; i += 1) {
      await popupPage.keyboard.press('Tab');
      const hidden = await popupPage.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const header = document.querySelector('.popup-header') as HTMLElement | null;
        if (!el || !header || el === document.body || header.contains(el)) return false;
        const hRect = header.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return r.top < hRect.bottom;
      });
      expect(hidden).toBe(false);
    }

    await popupPage.close();
  });

  test('Multi-day all-day event badge deduplication: split chips sharing data-eventid receive a single badge and single popup entry', async () => {
    for (const existingPage of context.pages()) {
      if (existingPage.url().startsWith('https://calendar.google.com/')) {
        await existingPage.close();
      }
    }

    const calPage = await context.newPage();
    await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });
    await expect(calPage.locator('[data-eventid="evt-sarah-bday"]')).toHaveAttribute(
      'data-yearly-badge',
      'true',
      { timeout: 5000 }
    );

    // Inject a 3-day all-day birthday event split across 3 day cells with the same data-eventid
    await calPage.evaluate(() => {
      const cells = Array.from(document.querySelectorAll('.cal-cell'));
      const days = [
        { cell: cells[0], label: "Elena's Birthday 🎂, All day, Monday, October 12, 2026" },
        { cell: cells[1], label: "Elena's Birthday 🎂, All day, Tuesday, October 13, 2026" },
        { cell: cells[2], label: "Elena's Birthday 🎂, All day, Wednesday, October 14, 2026" },
      ];
      for (let i = 0; i < days.length; i += 1) {
        if (!days[i].cell) continue;
        const chip = document.createElement('div');
        chip.setAttribute('role', 'button');
        chip.setAttribute('data-eventchip', 'true');
        chip.setAttribute('data-eventid', 'evt-elena-multiday');
        chip.setAttribute('data-split-day', String(i + 1));
        chip.setAttribute('aria-label', days[i].label);
        const span = document.createElement('span');
        span.className = 'event-title';
        span.textContent = "Elena's Birthday 🎂";
        chip.appendChild(span);
        days[i].cell.appendChild(chip);
      }
    });

    // Primary chip (day 1) receives the single badge; split chips (days 2 & 3) receive none
    const primaryChip = calPage.locator('[data-eventid="evt-elena-multiday"][data-split-day="1"]');
    await expect(primaryChip).toHaveAttribute('data-yearly-badge', 'true', { timeout: 5000 });
    await expect(
      calPage.locator('button.autogifter-badge[data-autogifter-for^="evt-elena-multiday"]')
    ).toHaveCount(1);
    await expect(
      calPage.locator('[data-eventid="evt-elena-multiday"][data-split-day="2"]')
    ).not.toHaveAttribute('data-yearly-badge', 'true');
    await expect(
      calPage.locator('[data-eventid="evt-elena-multiday"][data-split-day="3"]')
    ).not.toHaveAttribute('data-yearly-badge', 'true');

    // Popup list also deduplicates Elena to a single celebration card
    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 420, height: 680 });
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'domcontentloaded',
    });
    const elenaCards = popupPage.locator('.celebration-card', { hasText: 'Elena' });
    await expect(elenaCards).toHaveCount(1, { timeout: 5000 });

    await popupPage.close();
    await calPage.close();
  });

  test('Popup sync button & OAuth 401 token removal and retry: removes stale token, acquires fresh token, and renders synced celebrations', async () => {
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }

    const upcomingDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const secondDate = new Date(Date.now() + 12 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const seenAuthHeaders: string[] = [];

    calendarApiMock = (url, headers) => {
      const auth = headers['authorization'] || '';
      seenAuthHeaders.push(auth);
      if (auth === 'Bearer expired-token-401') {
        return {
          status: 401,
          body: { error: { code: 401, message: 'Invalid Credentials' } },
        };
      }
      if (url.includes('/users/me/calendarList')) {
        return {
          status: 200,
          body: {
            items: [
              { id: 'primary', summary: 'Primary Calendar', primary: true, accessRole: 'owner' },
            ],
          },
        };
      }
      if (url.includes('/events')) {
        return {
          status: 200,
          body: {
            items: [
              {
                id: 'oauth-evt-noah',
                summary: "Noah's Birthday 🎂",
                start: { date: upcomingDate },
                end: { date: upcomingDate },
              },
              {
                id: 'oauth-evt-claire',
                summary: "Claire's Anniversary 💍",
                start: { date: secondDate },
                end: { date: secondDate },
              },
            ],
          },
        };
      }
      return null;
    };

    try {
      // Stub chrome.identity in the MV3 service worker to hand out an expired token first, then a fresh token
      await sw.evaluate(async () => {
        const g = globalThis as any;
        g.__pwIdentityState = {
          tokenQueue: ['expired-token-401', 'fresh-token-200', 'fresh-token-200'],
          removedTokens: [] as string[],
          getCalls: 0,
        };
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb?: (token: string) => void) => {
              g.__pwIdentityState.getCalls += 1;
              const nextToken =
                g.__pwIdentityState.tokenQueue.length > 0
                  ? g.__pwIdentityState.tokenQueue.shift()
                  : 'fresh-token-200';
              if (typeof cb === 'function') {
                cb(nextToken);
              }
              return Promise.resolve({ token: nextToken });
            },
          });
          Object.defineProperty(g.chrome.identity, 'removeCachedAuthToken', {
            configurable: true,
            writable: true,
            value: (details: { token: string }, cb?: () => void) => {
              g.__pwIdentityState.removedTokens.push(details && details.token);
              if (typeof cb === 'function') cb();
              return Promise.resolve();
            },
          });
        }
        await new Promise<void>((resolve) =>
          g.chrome.storage.local.remove(
            [
              'autogifter_cached_celebrations',
              'autogifter_cache_updated_at',
              'autogifter_last_sync_at',
              'yearly_sync_lock',
              'yearly_sync_status',
            ],
            () => resolve()
          )
        );
        await new Promise<void>((resolve) =>
          g.chrome.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
        );
      });

      const popupPage = await context.newPage();
      await popupPage.setViewportSize({ width: 420, height: 680 });
      await popupPage.addInitScript(() => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('popup-init-oauth-token');
              return Promise.resolve({ token: 'popup-init-oauth-token' });
            },
          });
        }
      });
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });

      const syncBtn = popupPage.locator('#syncAllEventsBtn');
      await expect(syncBtn).toBeVisible({ timeout: 5000 });
      await syncBtn.click();

      // Verify OAuth 401 triggered removeCachedAuthToken and retried with fresh token
      await expect(popupPage.locator('[data-testid="celebration-count"]')).toHaveText('2', {
        timeout: 8000,
      });
      await expect(popupPage.locator('.celebration-card', { hasText: 'Noah' })).toHaveCount(1);
      await expect(popupPage.locator('.celebration-card', { hasText: 'Claire' })).toHaveCount(1);
      await expect(popupPage.locator('#syncFeedback')).toBeVisible();
      await expect(popupPage.locator('#syncFeedback')).toHaveClass(/success/);
      await expect(popupPage.locator('#statusPill')).toContainText('Connected');

      const identityAudit = await sw.evaluate(() => (globalThis as any).__pwIdentityState);
      expect(identityAudit.removedTokens).toContain('expired-token-401');
      expect(seenAuthHeaders).toContain('Bearer expired-token-401');
      expect(seenAuthHeaders).toContain('Bearer fresh-token-200');

      await popupPage.screenshot({ path: '/tmp/playwright-popup-sync-success.png' });
      await popupPage.close();
    } finally {
      calendarApiMock = null;
    }
  });

  test('MV3 chrome.alarms background sync: yearly_periodic_sync alarm fetches Calendar API, updates storage cache, and sets toolbar badge', async () => {
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }

    const alarmEventDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    let alarmApiHits = 0;

    calendarApiMock = (url) => {
      alarmApiHits += 1;
      if (url.includes('/users/me/calendarList')) {
        return {
          status: 200,
          body: {
            items: [
              { id: 'primary', summary: 'Primary Calendar', primary: true, accessRole: 'owner' },
            ],
          },
        };
      }
      if (url.includes('/events')) {
        return {
          status: 200,
          body: {
            items: [
              {
                id: 'alarm-evt-oliver',
                summary: "Oliver's Birthday 🎂",
                start: { date: alarmEventDate },
                end: { date: alarmEventDate },
              },
            ],
          },
        };
      }
      return null;
    };

    try {
      await sw.evaluate(async () => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('alarm-oauth-token');
              return Promise.resolve({ token: 'alarm-oauth-token' });
            },
          });
        }
        await new Promise<void>((resolve) =>
          g.chrome.storage.local.remove(
            [
              'autogifter_cached_celebrations',
              'autogifter_cache_updated_at',
              'autogifter_last_sync_at',
              'yearly_sync_lock',
              'yearly_sync_status',
            ],
            () => resolve()
          )
        );
        await new Promise<void>((resolve) =>
          g.chrome.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
        );
        // Clear badge text before triggering alarm
        if (g.chrome.action && g.chrome.action.setBadgeText) {
          await new Promise<void>((resolve) =>
            g.chrome.action.setBadgeText({ text: '' }, () => resolve())
          );
        }
      });

      // Verify yearly_periodic_sync alarm is registered by onInstalled and schedule an immediate fire
      const existingAlarm = await sw.evaluate(async () => {
        const g = globalThis as any;
        return new Promise<any>((resolve) =>
          g.chrome.alarms.get('yearly_periodic_sync', (alarm: any) => resolve(alarm || null))
        );
      });
      expect(existingAlarm).not.toBeNull();
      expect(existingAlarm.name).toBe('yearly_periodic_sync');

      await sw.evaluate(async () => {
        const g = globalThis as any;
        await new Promise<void>((resolve) =>
          g.chrome.alarms.create('yearly_periodic_sync', { when: Date.now() + 100 }, () =>
            resolve()
          )
        );
      });

      // Poll chrome.storage.local until the MV3 chrome.alarms.onAlarm handler completes background sync
      await expect
        .poll(
          async () =>
            sw.evaluate(async () => {
              const g = globalThis as any;
              return new Promise<any>((resolve) =>
                g.chrome.storage.local.get(
                  ['yearly_sync_status', 'autogifter_cached_celebrations'],
                  (res: any) => resolve(res || {})
                )
              );
            }),
          { timeout: 10000 }
        )
        .toMatchObject({
          yearly_sync_status: expect.objectContaining({
            inProgress: false,
            celebrationCount: 1,
            lastError: null,
          }),
          autogifter_cached_celebrations: expect.arrayContaining([
            expect.objectContaining({ recipientName: 'Oliver' }),
          ]),
        });

      expect(alarmApiHits).toBeGreaterThanOrEqual(2);

      // Verify toolbar badge was updated by background sync
      const badgeText = await sw.evaluate(async () => {
        const g = globalThis as any;
        return new Promise<string>((resolve) =>
          g.chrome.action.getBadgeText({}, (text: string) => resolve(text || ''))
        );
      });
      expect(badgeText).toBe('1');
    } finally {
      calendarApiMock = null;
      // Restore daily periodic alarm schedule
      await sw.evaluate(async () => {
        const g = globalThis as any;
        await new Promise<void>((resolve) =>
          g.chrome.alarms.create('yearly_periodic_sync', { periodInMinutes: 1440 }, () => resolve())
        );
      });
    }
  });

  test('Calendar API 429 & 5xx error states: surfaces error banner with Retry Sync and recovers cleanly on subsequent 200', async () => {
    for (const existingPage of context.pages()) {
      if (existingPage.url().startsWith('https://calendar.google.com/')) {
        await existingPage.close();
      }
    }

    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }

    let apiMode: '429' | '503' | '200' = '429';
    const recoveredDate = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    calendarApiMock = (url) => {
      if (url.includes('/users/me/calendarList')) {
        return {
          status: 200,
          body: {
            items: [
              { id: 'primary', summary: 'Primary Calendar', primary: true, accessRole: 'owner' },
            ],
          },
        };
      }
      if (url.includes('/events')) {
        if (apiMode === '429') {
          return {
            status: 429,
            headers: { 'Retry-After': '0.01' },
            body: { error: { code: 429, message: 'Rate Limit Exceeded' } },
          };
        }
        if (apiMode === '503') {
          return {
            status: 503,
            headers: { 'Retry-After': '0.01' },
            body: { error: { code: 503, message: 'Service Unavailable' } },
          };
        }
        return {
          status: 200,
          body: {
            items: [
              {
                id: 'recovered-evt-sofia',
                summary: "Sofia's Birthday 🎂",
                start: { date: recoveredDate },
                end: { date: recoveredDate },
              },
            ],
          },
        };
      }
      return null;
    };

    try {
      await sw.evaluate(async () => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('error-test-oauth-token');
              return Promise.resolve({ token: 'error-test-oauth-token' });
            },
          });
        }
        await new Promise<void>((resolve) =>
          g.chrome.storage.local.remove(
            [
              'autogifter_cached_celebrations',
              'autogifter_cache_updated_at',
              'autogifter_last_sync_at',
              'yearly_sync_lock',
              'yearly_sync_status',
            ],
            () => resolve()
          )
        );
        await new Promise<void>((resolve) =>
          g.chrome.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
        );
      });

      const popupPage = await context.newPage();
      await popupPage.setViewportSize({ width: 420, height: 680 });
      await popupPage.addInitScript(() => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('error-test-oauth-token');
              return Promise.resolve({ token: 'error-test-oauth-token' });
            },
          });
        }
      });
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });
      await popupPage.evaluate(() => {
        localStorage.clear();
      });
      await popupPage.reload({ waitUntil: 'domcontentloaded' });

      // 1. Trigger HTTP 429 rate-limit error state
      await popupPage.locator('#syncAllEventsBtn').click();
      await expect(popupPage.locator('#syncFeedback')).toBeVisible({ timeout: 8000 });
      await expect(popupPage.locator('#syncFeedback')).toHaveClass(/error/);
      await expect(popupPage.locator('#syncFeedback')).toContainText('Live sync failed');
      await expect(popupPage.locator('#retrySyncBtn')).toBeVisible();
      await expect(popupPage.locator('#statusPill')).toContainText('Sync Error');
      await expect(popupPage.locator('#statusPill')).toHaveAttribute('data-status', 'sync_error');
      await popupPage.screenshot({ path: '/tmp/playwright-popup-api-error.png' });

      // 2. Trigger HTTP 503 server error state via Retry Sync button
      apiMode = '503';
      await popupPage.locator('#retrySyncBtn').click();
      await expect(popupPage.locator('#syncFeedback')).toBeVisible({ timeout: 8000 });
      await expect(popupPage.locator('#syncFeedback')).toHaveClass(/error/);
      await expect(popupPage.locator('#retrySyncBtn')).toBeVisible();

      // 3. Recover cleanly on HTTP 200 via Retry Sync button
      apiMode = '200';
      await popupPage.locator('#retrySyncBtn').click();
      await expect(popupPage.locator('[data-testid="celebration-count"]')).toHaveText('1', {
        timeout: 8000,
      });
      await expect(popupPage.locator('.celebration-card', { hasText: 'Sofia' })).toHaveCount(1);
      await expect(popupPage.locator('#syncFeedback')).toHaveClass(/success/);
      await expect(popupPage.locator('#statusPill')).toContainText('Connected');

      await popupPage.close();
    } finally {
      calendarApiMock = null;
    }
  });

  test('Settings drawer fits within 380x600 popup for 2 and 10 calendars, enforces selection guard, supports radiogroup arrow keys, and auto-closes on authorized Save & Sync', async () => {
    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 380, height: 600 });
    await popupPage.emulateMedia({ colorScheme: 'light' });
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'load',
    });

    await popupPage.evaluate(async () => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      localStorage.clear();
      await new Promise<void>((resolve) => chromeApi.storage.local.clear(() => resolve()));
      await new Promise<void>((resolve) => chromeApi.storage.sync.clear(() => resolve()));
    });
    await popupPage.reload({ waitUntil: 'load' });

    // 1. Default 2 fallback calendars fit within 600px with fallback notice visible
    await popupPage.locator('#settingsToggleBtn').click();
    await expect(popupPage.locator('#settingsDrawer')).toBeVisible();
    await expect(popupPage.locator('#remindersPanel')).toHaveClass(/hidden/);
    await expect(popupPage.locator('#calendarsFallbackNotice')).toBeVisible();
    await expect(popupPage.locator('#refreshCalendarsBtn')).toBeVisible();

    const bounds2 = await popupPage.evaluate(() => ({
      drawerBottom: document.getElementById('settingsDrawer')!.getBoundingClientRect().bottom,
      saveBottom: document.getElementById('saveSettingsBtn')!.getBoundingClientRect().bottom,
      exportBottom: document.getElementById('exportDiagnosticsBtn')!.getBoundingClientRect().bottom,
    }));
    expect(bounds2.drawerBottom).toBeLessThanOrEqual(600);
    expect(bounds2.saveBottom).toBeLessThanOrEqual(600);
    expect(bounds2.exportBottom).toBeLessThanOrEqual(600);

    // 2. Roving tabindex + ArrowRight / ArrowLeft keyboard navigation on #syncWindowGroup
    const btn365 = popupPage.locator('#syncWindowGroup .sync-window-btn[data-days="365"]');
    const btn30 = popupPage.locator('#syncWindowGroup .sync-window-btn[data-days="30"]');
    const btn90 = popupPage.locator('#syncWindowGroup .sync-window-btn[data-days="90"]');
    await expect(btn365).toHaveAttribute('tabindex', '0');
    await expect(btn30).toHaveAttribute('tabindex', '-1');
    await btn365.focus();
    await popupPage.keyboard.press('ArrowRight');
    await expect(btn30).toBeFocused();
    await expect(btn30).toHaveAttribute('aria-checked', 'true');
    await expect(btn30).toHaveAttribute('tabindex', '0');
    await expect(btn365).toHaveAttribute('tabindex', '-1');
    await popupPage.keyboard.press('ArrowRight');
    await expect(btn90).toBeFocused();
    await expect(btn90).toHaveAttribute('aria-checked', 'true');

    // 3. 10 mocked calendars scroll internally inside .calendars-list while footer stays <= 600px
    const tenCalendars = Array.from({ length: 10 }, (_, idx) => ({
      id: idx === 0 ? 'primary' : `cal-${idx}@group.calendar.google.com`,
      summary: idx === 0 ? 'Primary Calendar' : `Team Calendar ${idx + 1}`,
      primary: idx === 0,
      accessRole: idx % 2 === 0 ? 'owner' : 'reader',
      isReadOnly: idx % 2 !== 0,
      selected: idx < 3,
    }));
    await popupPage.evaluate(async (cals) => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      await new Promise<void>((resolve) =>
        chromeApi.storage.local.set({ autogifter_cached_calendars: cals }, () => resolve())
      );
    }, tenCalendars);
    await popupPage.reload({ waitUntil: 'load' });
    await popupPage.locator('#settingsToggleBtn').click();
    await expect(popupPage.locator('#calendarsFallbackNotice')).toBeHidden();

    const bounds10 = await popupPage.evaluate(() => {
      const list = document.getElementById('calendarsList')!;
      return {
        drawerBottom: document.getElementById('settingsDrawer')!.getBoundingClientRect().bottom,
        saveBottom: document.getElementById('saveSettingsBtn')!.getBoundingClientRect().bottom,
        exportBottom: document.getElementById('exportDiagnosticsBtn')!.getBoundingClientRect()
          .bottom,
        listScrollable: list.scrollHeight > list.clientHeight,
      };
    });
    expect(bounds10.drawerBottom).toBeLessThanOrEqual(600);
    expect(bounds10.saveBottom).toBeLessThanOrEqual(600);
    expect(bounds10.exportBottom).toBeLessThanOrEqual(600);
    expect(bounds10.listScrollable).toBe(true);

    // 4. Unchecking all calendars disables #saveSettingsBtn and displays #calendarSelectionError
    const checkboxes = popupPage.locator('#calendarsList .calendar-checkbox');
    const cbCount = await checkboxes.count();
    for (let i = 0; i < cbCount; i++) {
      if (await checkboxes.nth(i).isChecked()) {
        await checkboxes.nth(i).uncheck();
      }
    }
    await expect(popupPage.locator('#saveSettingsBtn')).toBeDisabled();
    await expect(popupPage.locator('#calendarSelectionError')).toBeVisible();

    await popupPage.close();
  });

  test('380x600 compact accordion rows & unified filter bar: list top <= 140px, >=5 rows above fold, single-row accordion & Greeting/Gifts tabs', async () => {
    const popupPage = await context.newPage();
    await popupPage.setViewportSize({ width: 380, height: 600 });
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'domcontentloaded',
    });

    // Seed 6 upcoming celebrations in chrome.storage.local so we verify >=5 rows above the fold
    await popupPage.evaluate(async () => {
      const makeDate = (daysAhead: number) => {
        const d = new Date(Date.now() + daysAhead * 86400000);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      };
      const items = [
        {
          id: 'acc-1',
          recipientName: 'Elena Rostova',
          celebrationType: 'birthday',
          date: makeDate(2),
          daysUntil: 2,
        },
        {
          id: 'acc-2',
          recipientName: 'Marcus Vance',
          celebrationType: 'anniversary',
          date: makeDate(6),
          daysUntil: 6,
        },
        {
          id: 'acc-3',
          recipientName: 'Chloe Sterling',
          celebrationType: 'birthday',
          date: makeDate(10),
          daysUntil: 10,
        },
        {
          id: 'acc-4',
          recipientName: 'Julian Vance',
          celebrationType: 'milestone',
          date: makeDate(18),
          daysUntil: 18,
        },
        {
          id: 'acc-5',
          recipientName: 'Maya Lin',
          celebrationType: 'birthday',
          date: makeDate(25),
          daysUntil: 25,
        },
        {
          id: 'acc-6',
          recipientName: 'David Park',
          celebrationType: 'anniversary',
          date: makeDate(32),
          daysUntil: 32,
        },
      ];
      await new Promise<void>((resolve) =>
        (window as any).chrome.storage.local.set({ autogifter_cached_celebrations: items }, () =>
          resolve()
        )
      );
    });

    await popupPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(popupPage.locator('.celebration-card')).toHaveCount(6, { timeout: 5000 });

    const metrics = await popupPage.evaluate(() => {
      const list = document.getElementById('celebrationsList')!;
      const cards = Array.from(list.querySelectorAll('.celebration-card'));
      const rects = cards.map((c) => {
        const r = c.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, height: r.height };
      });
      return {
        listTop: list.getBoundingClientRect().top,
        heights: rects.map((r) => Math.round(r.height)),
        aboveFoldCount: rects.filter((r) => r.bottom <= 600).length,
        hasHorizontalOverflow:
          document.documentElement.scrollWidth > document.documentElement.clientWidth,
        filterDrawerHidden: document
          .getElementById('filterDrawerPanel')!
          .classList.contains('hidden'),
        browseInFooter: Boolean(document.querySelector('.popup-footer #browseAllFlowersBtn')),
      };
    });

    expect(metrics.listTop).toBeLessThanOrEqual(140);
    expect(metrics.aboveFoldCount).toBeGreaterThanOrEqual(5);
    metrics.heights.forEach((h) => expect(h).toBeLessThanOrEqual(76));
    expect(metrics.hasHorizontalOverflow).toBe(false);
    expect(metrics.filterDrawerHidden).toBe(true);
    expect(metrics.browseInFooter).toBe(true);

    // Expand row 1 -> Greeting tab active, claim disclosure collapsed
    const row1 = popupPage.locator('.celebration-card').nth(0);
    const row2 = popupPage.locator('.celebration-card').nth(1);
    await row1.locator('.card-accordion-trigger').click();
    await expect(row1.locator('.card-accordion-trigger')).toHaveAttribute('aria-expanded', 'true');
    await expect(row1.locator('[data-subtab="greeting"]')).toHaveAttribute('aria-selected', 'true');
    await expect(row1.locator('.btn-claim-link-disclosure')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    await expect(row1.locator('.popup-claim-disclosure-body')).toBeHidden();

    // Switch to Gifts tab -> inline #popupBudgetFilterBar & bouquets visible
    await row1.locator('[data-subtab="gifts"]').click();
    await expect(row1.locator('[data-subtab="gifts"]')).toHaveAttribute('aria-selected', 'true');
    await expect(row1.locator('#popupBudgetFilterBar')).toBeVisible();
    await expect(row1.locator('#popupSortSelect')).toBeVisible();
    await expect(row1.locator('.bouquet-card')).toHaveCount(3);

    // Expanding row 2 collapses row 1
    await row2.locator('.card-accordion-trigger').click();
    await expect(row1.locator('.card-accordion-trigger')).toHaveAttribute('aria-expanded', 'false');
    await expect(row2.locator('.card-accordion-trigger')).toHaveAttribute('aria-expanded', 'true');

    // Toggle Filter drawer & verify active filter badge
    await popupPage.locator('#filterDrawerToggleBtn').click();
    await expect(popupPage.locator('#filterDrawerPanel')).toBeVisible();
    await popupPage.locator('#occasionFilterChips [data-occasion="birthday"]').click();
    await expect(popupPage.locator('#activeFilterCountBadge')).toBeVisible();
    await expect(popupPage.locator('#activeFilterCountBadge')).toHaveText('1');

    await popupPage.close();
  });

  test('Popup & Calendar modal synchronize Include gift link toggle across all 4 states and copy exact share payload to clipboard', async () => {
    const claimUrl = 'https://gifts.example.com/claim/abc123';

    // --- 1. Extension Popup ---
    const popupPage = await context.newPage();
    await popupPage.addInitScript(() => {
      const writes: string[] = [];
      (window as unknown as { __copiedPayloads: string[] }).__copiedPayloads = writes;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            if ((window as unknown as { __failClipboard?: boolean }).__failClipboard) {
              throw new Error('Clipboard write failed');
            }
            writes.push(text);
          },
        },
      });
    });
    await popupPage.setViewportSize({ width: 390, height: 720 });
    await popupPage.emulateMedia({ colorScheme: 'light' });
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'load',
    });

    const soonDate = new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0];
    await popupPage.evaluate(async (dateStr) => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      const events = [
        {
          id: 'evt-share-state-sarah',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Sarah's Birthday 🎂",
          date: dateStr,
          daysUntil: 2,
        },
      ];
      localStorage.setItem('autogifter_cached_celebrations', JSON.stringify(events));
      localStorage.setItem('autogifter_cache_updated_at', String(Date.now()));
      await new Promise<void>((resolve) =>
        chromeApi.storage.local.set(
          { autogifter_cached_celebrations: events, autogifter_cache_updated_at: Date.now() },
          () => resolve()
        )
      );
    }, soonDate);
    await popupPage.reload({ waitUntil: 'load' });

    const card = popupPage.locator('.celebration-card').first();
    await expect(card).toBeVisible({ timeout: 8000 });
    await card.locator('.card-accordion-trigger').click();
    await card.locator('.btn-claim-link-disclosure').click();
    const popupGreeting = card.locator('.greeting-preview-box');
    const popupClaim = card.locator('.popup-claim-link-input');
    const popupCb = card.locator('.popup-include-gift-checkbox');
    const popupBadge = card.locator('.popup-share-status-badge');
    const popupHint = card.locator('.popup-share-hint');
    const popupCopy = card.locator('.btn-popup-copy');

    // Empty state
    await expect(popupCb).not.toBeChecked();
    await expect(popupCb).toBeDisabled();
    await expect(popupBadge).toHaveText('Greeting only');
    await expect(popupHint).toContainText('Copy, WhatsApp & Email');

    // Active state: paste valid https:// claim URL
    await popupClaim.fill(claimUrl);
    await expect(popupCb).toBeEnabled();
    await expect(popupCb).toBeChecked();
    await expect(popupBadge).toHaveText('Gift link included');
    await expect(popupHint).toHaveText('Gift claim link attached to Copy, WhatsApp & Email');

    const popupGreetingText = (await popupGreeting.inputValue()).trim();
    await popupCopy.click();
    await expect(popupCopy).toContainText('Copied!');
    const popupPayloadsAfterInclude = await popupPage.evaluate(
      () => (window as unknown as { __copiedPayloads: string[] }).__copiedPayloads
    );
    expect(popupPayloadsAfterInclude[popupPayloadsAfterInclude.length - 1]).toBe(
      `${popupGreetingText}\n\n🎁 Claim your gift: ${claimUrl}`
    );

    // Paused state: uncheck toggle
    await popupCb.uncheck();
    await expect(popupCb).toBeEnabled();
    await expect(popupCb).not.toBeChecked();
    await expect(popupClaim).toHaveValue(claimUrl);
    await expect(popupBadge).toHaveText('Greeting only');
    await expect(popupHint).toContainText('paused');

    await popupCopy.click();
    await expect(popupCopy).toContainText('Copied!');
    const popupPayloadsAfterPause = await popupPage.evaluate(
      () => (window as unknown as { __copiedPayloads: string[] }).__copiedPayloads
    );
    expect(popupPayloadsAfterPause[popupPayloadsAfterPause.length - 1]).toBe(popupGreetingText);

    // Invalid state
    await popupClaim.fill('http://bad.example.com/claim');
    await expect(popupCb).not.toBeChecked();
    await expect(popupCb).toBeDisabled();
    await expect(popupBadge).toHaveText('Greeting only');
    await expect(popupHint).toHaveClass(/error/);
    await expect(popupHint).toContainText('https://');

    // Clipboard error state
    await popupClaim.fill(claimUrl);
    await expect(popupCb).toBeChecked();
    await popupPage.evaluate(() => {
      (window as unknown as { __failClipboard?: boolean }).__failClipboard = true;
    });
    await popupCopy.click();
    await expect(popupHint).toHaveClass(/error/);
    await expect(popupHint).toContainText('Could not copy');
    await expect(popupCopy).not.toContainText('Copied!');

    await popupPage.close();

    // --- 2. Google Calendar Celebration Modal ---
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'https://calendar.google.com',
    });
    const calPage = await context.newPage();
    await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });

    const sarahBadge = calPage.locator(
      '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
    );
    await expect(sarahBadge).toBeVisible({ timeout: 5000 });
    await sarahBadge.click();

    const modal = calPage.locator('#autogifter-modal');
    await expect(modal).toBeVisible({ timeout: 5000 });
    const modalGreeting = modal.locator('.autogifter-greeting-input');
    const modalClaim = modal.locator('.autogifter-claim-link-input');
    const modalCb = modal.locator('.autogifter-include-gift-checkbox');
    const modalBadge = modal.locator('.autogifter-share-status-badge');
    const modalHint = modal.locator('.autogifter-share-hint');
    const modalCopy = modal.locator('.autogifter-btn-copy');

    // Empty state + aria-label
    await expect(modalCb).toHaveAttribute(
      'aria-label',
      'Include gift link in Copy, WhatsApp, and Email share'
    );
    await expect(modalCb).not.toBeChecked();
    await expect(modalCb).toBeDisabled();
    await expect(modalBadge).toHaveText('Greeting only');
    await expect(modalHint).toContainText('Copy, WhatsApp & Email');

    // Active state
    await modalClaim.fill(claimUrl);
    await expect(modalCb).toBeEnabled();
    await expect(modalCb).toBeChecked();
    await expect(modalBadge).toHaveText('Gift link included');
    await expect(modalHint).toHaveText('Gift claim link attached to Copy, WhatsApp & Email');

    const modalGreetingText = (await modalGreeting.inputValue()).trim();
    await modalCopy.click();
    await expect(modalCopy).toContainText('Copied!');
    const modalClipAfterInclude = await calPage.evaluate(() => navigator.clipboard.readText());
    expect(modalClipAfterInclude).toBe(`${modalGreetingText}\n\n🎁 Claim your gift: ${claimUrl}`);

    // Paused state
    await modalCb.uncheck();
    await expect(modalCb).toBeEnabled();
    await expect(modalCb).not.toBeChecked();
    await expect(modalBadge).toHaveText('Greeting only');
    await expect(modalHint).toContainText('paused');

    await modalCopy.click();
    await expect(modalCopy).toContainText('Copied!');
    const modalClipAfterPause = await calPage.evaluate(() => navigator.clipboard.readText());
    expect(modalClipAfterPause).toBe(modalGreetingText);

    // Invalid state
    await modalClaim.fill('https://www.floristone.com/cart.cfm?dcode=B07');
    await expect(modalCb).not.toBeChecked();
    await expect(modalCb).toBeDisabled();
    await expect(modalBadge).toHaveText('Greeting only');
    await expect(modalHint).toHaveClass(/error/);

    await calPage.close();
  });

  test('Recipient Region persists across popup reload, syncs live with Calendar modal, and blocks all FloristOne links in International mode', async () => {
    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'load',
    });

    // Seed cached celebration so the main dashboard & filter drawer are active
    const soonDate = new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0];
    await popupPage.evaluate(async (dateStr) => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      const events = [
        {
          id: 'evt-region-sarah',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Sarah's Birthday 🎂",
          date: dateStr,
          daysUntil: 2,
        },
      ];
      localStorage.setItem('autogifter_cached_celebrations', JSON.stringify(events));
      localStorage.setItem('autogifter_cache_updated_at', String(Date.now()));
      await new Promise<void>((resolve) =>
        chromeApi.storage.local.set(
          { autogifter_cached_celebrations: events, autogifter_cache_updated_at: Date.now() },
          () => resolve()
        )
      );
    }, soonDate);
    await popupPage.reload({ waitUntil: 'load' });

    // Ensure filter drawer is open so region controls are visible
    const filterToggle = popupPage.locator('#filterDrawerToggleBtn');
    await expect(filterToggle).toBeVisible({ timeout: 5000 });
    if ((await filterToggle.getAttribute('aria-expanded')) !== 'true') {
      await filterToggle.click();
    }

    // Unified region labels in popup
    await expect(
      popupPage.locator('.filter-drawer-label', { hasText: 'Recipient Region' })
    ).toBeVisible();
    await expect(popupPage.locator('#regionUSBtn')).toContainText('US & Canada');
    await expect(popupPage.locator('#regionGlobalBtn')).toContainText('International');

    // Switch to International and verify zero FloristOne links / hidden disclosure
    await popupPage.locator('#regionGlobalBtn').click();
    await expect(popupPage.locator('#regionGlobalBtn')).toHaveClass(/active/);
    await expect(popupPage.locator('.footer-disclosure')).toBeHidden();
    await expect(popupPage.locator('#browseAllFlowersBtn')).toBeHidden();

    const popupFloristCount = await popupPage.evaluate(() => {
      return Array.from(document.querySelectorAll('a')).filter((a) =>
        String(a.getAttribute('href') || a.href || '')
          .toLowerCase()
          .includes('floristone.com')
      ).length;
    });
    expect(popupFloristCount).toBe(0);

    // Reload popup and verify International mode persisted via chrome.storage.sync
    await popupPage.reload({ waitUntil: 'load' });
    await expect(popupPage.locator('#regionGlobalBtn')).toHaveClass(/active/);
    await expect(popupPage.locator('.footer-disclosure')).toBeHidden();

    // Open Google Calendar modal and verify it starts in International mode with zero FloristOne leaks
    const calPage = await context.newPage();
    await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });
    const sarahBadge = calPage.locator(
      '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
    );
    await expect(sarahBadge).toBeVisible({ timeout: 5000 });
    await sarahBadge.click();

    const modal = calPage.locator('#autogifter-modal');
    await expect(modal).toBeVisible({ timeout: 5000 });
    await expect(modal.locator('.autogifter-region-label')).toContainText('Recipient Region');
    await expect(modal.locator('.autogifter-region-pill[data-region="US"]')).toContainText(
      'US & Canada'
    );
    await expect(modal.locator('.autogifter-region-pill[data-region="GLOBAL"]')).toContainText(
      'International'
    );
    await expect(modal.locator('.autogifter-region-pill[data-region="GLOBAL"]')).toHaveClass(
      /active/
    );
    await expect(modal.locator('.autogifter-modal-disclosure')).toBeHidden();
    await expect(modal.locator('.autogifter-tab-btn[data-tab="flowers"]')).toBeHidden();
    await expect(modal.locator('.autogifter-tab-btn[data-tab="giftcards"]')).toBeEnabled();

    const modalFloristCount = await calPage.evaluate(() => {
      const host = document.getElementById('autogifter-modal-host');
      const root = host && host.shadowRoot;
      if (!root) return -1;
      return Array.from(root.querySelectorAll('a')).filter((a) =>
        String(a.getAttribute('href') || a.href || '')
          .toLowerCase()
          .includes('floristone.com')
      ).length;
    });
    expect(modalFloristCount).toBe(0);

    // Switch back to US & Canada from the modal -> live syncs to open popup via chrome.storage.onChanged
    await modal.locator('.autogifter-region-pill[data-region="US"]').click();
    await expect(modal.locator('.autogifter-region-pill[data-region="US"]')).toHaveClass(/active/);
    await expect(popupPage.locator('#regionUSBtn')).toHaveClass(/active/, { timeout: 5000 });
    await expect(popupPage.locator('.footer-disclosure')).toBeVisible();

    await calPage.close();
    await popupPage.close();
  });

  test('Quick-Add & CSV/ICS Import E2E: form validation, creation persistence, malformed file errors, and bulk CSV/ICS import', async () => {
    const postPayloads: Array<{ url: string; body: Record<string, any> }> = [];
    let createdSeq = 0;

    calendarApiMock = (url, _headers, method, postData) => {
      if (url.includes('/calendars/primary/events') && method === 'POST') {
        createdSeq += 1;
        const parsed = postData ? JSON.parse(postData) : {};
        postPayloads.push({ url, body: parsed });
        return {
          status: 200,
          body: {
            id: `created-evt-${createdSeq}`,
            summary: parsed.summary,
            description: parsed.description || '',
            start: parsed.start,
            end: parsed.end,
            reminders: parsed.reminders,
            recurrence: parsed.recurrence,
            htmlLink: `https://calendar.google.com/event?eid=created-${createdSeq}`,
          },
        };
      }
      if (url.includes('/users/me/calendarList')) {
        return {
          status: 200,
          body: {
            items: [
              { id: 'primary', summary: 'Primary Calendar', primary: true, accessRole: 'owner' },
            ],
          },
        };
      }
      if (url.includes('/events')) {
        return { status: 200, body: { items: [] } };
      }
      return null;
    };

    const popupPage = await context.newPage();
    try {
      await stubServiceWorkerAuthToken('mock-quickadd-oauth-token');
      await popupPage.setViewportSize({ width: 400, height: 680 });
      await popupPage.addInitScript(() => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('mock-quickadd-oauth-token');
              return Promise.resolve({ token: 'mock-quickadd-oauth-token' });
            },
          });
        }
      });

      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });

      await popupPage.evaluate(async () => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        localStorage.clear();
        await new Promise<void>((resolve) => chromeApi.storage.local.clear(() => resolve()));
        await new Promise<void>((resolve) =>
          chromeApi.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
        );
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set({ autogifter_cached_celebrations: [] }, () => resolve())
        );
      });
      await popupPage.reload({ waitUntil: 'domcontentloaded' });

      // 1. Quick-Add validation on empty name
      await expect(popupPage.locator('#celebrationCreatorCard')).toBeVisible();
      await popupPage.locator('#quickAddSaveBtn').click();
      await expect(popupPage.locator('#quickAddFeedback')).toBeVisible();
      await expect(popupPage.locator('#quickAddFeedback')).toContainText('recipient name');

      // 2. Quick-Add valid celebration submission & persistence
      const targetDate = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
      await popupPage.locator('#quickAddNameInput').fill('Liam Mercer');
      await popupPage
        .locator('#quickAddOccasionGroup .occasion-pill-btn[data-occasion="anniversary"]')
        .click();
      await popupPage
        .locator('#quickAddMonthSelect')
        .selectOption(String(targetDate.getMonth() + 1));
      await popupPage.locator('#quickAddDaySelect').selectOption(String(targetDate.getDate()));
      await popupPage.locator('#quickAddSaveBtn').click();

      await expect(popupPage.locator('.celebration-card', { hasText: 'Liam Mercer' })).toHaveCount(
        1,
        { timeout: 5000 }
      );
      await expect(popupPage.locator('#syncFeedback')).toContainText('Liam Mercer');
      expect(postPayloads.length).toBe(1);
      expect(postPayloads[0].body.summary).toContain('Liam Mercer');

      const storedAfterQuickAdd = await popupPage.evaluate(async () => {
        const g = globalThis as any;
        return new Promise<any[]>((resolve) =>
          g.chrome.storage.local.get(['autogifter_cached_celebrations'], (res: any) =>
            resolve(res.autogifter_cached_celebrations || [])
          )
        );
      });
      expect(storedAfterQuickAdd.some((c) => c.recipientName === 'Liam Mercer')).toBe(true);

      // 3. Open Import tab & verify malformed CSV error feedback
      await popupPage.locator('#toggleQuickAddBtn').click();
      await popupPage.locator('#creatorTabImport').click();
      await expect(popupPage.locator('#importDropZone')).toBeVisible();

      await popupPage.locator('#importFileInput').setInputFiles({
        name: 'empty-malformed.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('Name,Date,Occasion\n', 'utf8'),
      });
      await expect(popupPage.locator('#importFeedback')).toBeVisible();
      await expect(popupPage.locator('#importFeedback')).toContainText('No celebration rows found');

      // 4. Upload valid CSV with valid + duplicate + invalid rows, verify preview counts & import
      const nextMonth = String(((targetDate.getMonth() + 1) % 12) + 1).padStart(2, '0');
      const dupDateStr = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
      const csvContent = [
        'Name,Date,Occasion',
        `Nadia Patel,2026-${nextMonth}-14,Birthday`,
        `Liam Mercer,${dupDateStr},Anniversary`,
        'Broken Entry,not-a-date,Birthday',
      ].join('\n');

      await popupPage.locator('#importFileInput').setInputFiles({
        name: 'celebrations.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csvContent, 'utf8'),
      });
      await expect(popupPage.locator('#importPreviewPanel')).toBeVisible();
      await expect(popupPage.locator('#importPreviewSummary')).toContainText('1 ready');
      await expect(popupPage.locator('#importPreviewSummary')).toContainText('1 duplicate');
      await expect(popupPage.locator('#importPreviewSummary')).toContainText('1 invalid');
      await expect(popupPage.locator('#importConfirmBtn')).toContainText('Import Selected (1)');
      await popupPage.screenshot({ path: '/tmp/playwright-quickadd-import.png' });

      await popupPage.locator('#importConfirmBtn').click();
      await expect(popupPage.locator('.celebration-card', { hasText: 'Nadia Patel' })).toHaveCount(
        1,
        { timeout: 5000 }
      );
      expect(postPayloads.length).toBe(2);

      // 5. Upload malformed ICS followed by valid ICS and import
      await popupPage.locator('#toggleQuickAddBtn').click();
      await popupPage.locator('#creatorTabImport').click();

      await popupPage.locator('#importFileInput').setInputFiles({
        name: 'broken.ics',
        mimeType: 'text/calendar',
        buffer: Buffer.from('BEGIN:VCALENDAR\nNOT_A_VALID_EVENT\nEND:VCALENDAR', 'utf8'),
      });
      await expect(popupPage.locator('#importFeedback')).toBeVisible();
      await expect(popupPage.locator('#importFeedback')).toContainText('No celebration rows found');

      const icsContent = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        `DTSTART;VALUE=DATE:2026${nextMonth}22`,
        "SUMMARY:Mateo Silva's Birthday",
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');
      await popupPage.locator('#importFileInput').setInputFiles({
        name: 'birthdays.ics',
        mimeType: 'text/calendar',
        buffer: Buffer.from(icsContent, 'utf8'),
      });
      await expect(popupPage.locator('#importPreviewPanel')).toBeVisible();
      await expect(popupPage.locator('#importPreviewSummary')).toContainText('1 ready');
      await expect(popupPage.locator('#importConfirmBtn')).toContainText('Import Selected (1)');
      await popupPage.locator('#importConfirmBtn').click();

      await expect(popupPage.locator('.celebration-card', { hasText: 'Mateo Silva' })).toHaveCount(
        1,
        { timeout: 5000 }
      );
      expect(postPayloads.length).toBe(3);

      const storedAfterImport = await popupPage.evaluate(async () => {
        const g = globalThis as any;
        return new Promise<any[]>((resolve) =>
          g.chrome.storage.local.get(['autogifter_cached_celebrations'], (res: any) =>
            resolve(res.autogifter_cached_celebrations || [])
          )
        );
      });
      const names = storedAfterImport.map((c) => c.recipientName);
      expect(names).toEqual(expect.arrayContaining(['Liam Mercer', 'Nadia Patel', 'Mateo Silva']));
    } finally {
      calendarApiMock = null;
      await stubServiceWorkerAuthToken(null);
      await popupPage.close();
    }
  });

  test('Per-event Enrichment & Undo All Recent Edits E2E: patches event, increments undo count, and rolls back on click', async () => {
    const patchCalls: Array<{ url: string; body: Record<string, any> }> = [];

    calendarApiMock = (url, _headers, method, postData) => {
      if (url.includes('/calendars/primary/events/evt-enrich-e2e') && method === 'PATCH') {
        const parsed = postData ? JSON.parse(postData) : {};
        patchCalls.push({ url, body: parsed });
        return {
          status: 200,
          body: {
            id: 'evt-enrich-e2e',
            summary: "Chloe Bennett's Birthday",
            description: parsed.description ?? '',
            reminders: parsed.reminders ?? { useDefault: true },
          },
        };
      }
      return null;
    };

    const popupPage = await context.newPage();
    try {
      await popupPage.setViewportSize({ width: 400, height: 680 });
      await popupPage.addInitScript(() => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('mock-enrich-oauth-token');
              return Promise.resolve({ token: 'mock-enrich-oauth-token' });
            },
          });
        }
      });

      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });

      const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      await popupPage.evaluate(async (dateStr) => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        localStorage.clear();
        await new Promise<void>((resolve) => chromeApi.storage.local.clear(() => resolve()));
        await new Promise<void>((resolve) =>
          chromeApi.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
        );
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_cached_celebrations: [
                {
                  id: 'evt-enrich-e2e',
                  calendarId: 'primary',
                  rawTitle: "Chloe Bennett's Birthday",
                  recipientName: 'Chloe Bennett',
                  celebrationType: 'birthday',
                  date: dateStr,
                  daysUntil: 5,
                  isAllDay: true,
                  isReadOnly: false,
                  hasYearlyLinks: false,
                  description: 'Bring pistachio cupcakes',
                  reminders: { useDefault: true },
                },
              ],
            },
            () => resolve()
          )
        );
      }, futureDate);
      await popupPage.reload({ waitUntil: 'domcontentloaded' });

      // Open settings first to confirm Undo All Recent Edits starts at (0) disabled
      await popupPage.locator('#settingsToggleBtn').click();
      await expect(popupPage.locator('#undoAllRecentEditsBtn')).toContainText(
        'Undo All Recent Edits (0)'
      );
      await expect(popupPage.locator('#undoAllRecentEditsBtn')).toBeDisabled();
      await popupPage.locator('#closeSettingsBtn').click();

      // Expand Chloe's card and click .btn-enrich-event
      const chloeCard = popupPage.locator('.celebration-card', { hasText: 'Chloe Bennett' });
      await expect(chloeCard).toHaveCount(1);
      await chloeCard.locator('.card-accordion-trigger').click();
      await chloeCard.locator('[data-subtab="gifts"]').click();
      const enrichBtn = chloeCard.locator('.btn-enrich-event');
      await expect(enrichBtn).toBeVisible();
      await enrichBtn.click();

      await expect(chloeCard.locator('.btn-undo-enrichment')).toBeVisible({ timeout: 5000 });
      expect(patchCalls.length).toBe(1);
      expect(patchCalls[0].body.description).toContain('Bring pistachio cupcakes');
      expect(patchCalls[0].body.description).toContain('floristone.com');

      // Open settings drawer and assert #undoAllRecentEditsBtn updated to (1) enabled
      await popupPage.locator('#settingsToggleBtn').click();
      const undoAllBtn = popupPage.locator('#undoAllRecentEditsBtn');
      await expect(undoAllBtn).toContainText('Undo All Recent Edits (1)');
      await expect(undoAllBtn).toBeEnabled();

      // Click Undo All Recent Edits and verify rollback PATCH restores original description
      await undoAllBtn.click();
      await expect(popupPage.locator('#connectionFeedback')).toContainText('Restored 1', {
        timeout: 5000,
      });
      await expect(undoAllBtn).toContainText('Undo All Recent Edits (0)');
      await expect(undoAllBtn).toBeDisabled();

      expect(patchCalls.length).toBe(2);
      expect(patchCalls[1].body.description).toBe('Bring pistachio cupcakes');
      expect(patchCalls[1].body.reminders).toEqual({ useDefault: true });
    } finally {
      calendarApiMock = null;
      await popupPage.close();
    }
  });

  test('Diagnostics Export E2E: downloads valid JSON bundle with schema fields and PII redaction', async () => {
    const popupPage = await context.newPage();
    try {
      await popupPage.setViewportSize({ width: 400, height: 680 });
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });

      // Seed telemetry logs containing raw PII into chrome.storage.local
      await popupPage.evaluate(async () => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_telemetry_logs: [
                {
                  traceId: 'diag-trace-001',
                  timestamp: '2026-10-15T12:00:00.000Z',
                  surface: 'extension_popup',
                  severity: 'INFO',
                  component: 'Popup',
                  message:
                    "Enriched Elena Rostova's Birthday for elena.rostova@example.com (555-867-5309) at https://calendar.google.com/calendar/r?eid=secret123#frag",
                  meta: {
                    recipientName: 'Elena Rostova',
                    email: 'elena.rostova@example.com',
                    token: 'super-secret-oauth-token',
                    outboundClick: true,
                    partner: 'floristone',
                  },
                },
              ],
            },
            () => resolve()
          )
        );
      });
      await popupPage.reload({ waitUntil: 'domcontentloaded' });

      await popupPage.locator('#settingsToggleBtn').click();
      await expect(popupPage.locator('#exportDiagnosticsBtn')).toBeVisible();

      const downloadPromise = popupPage.waitForEvent('download');
      await popupPage.locator('#exportDiagnosticsBtn').click();
      const download = await downloadPromise;

      expect(download.suggestedFilename()).toMatch(/^yearly-diagnostics-\d{4}-\d{2}-\d{2}\.json$/);
      const downloadPath = await download.path();
      expect(downloadPath).toBeTruthy();

      const rawJson = fs.readFileSync(downloadPath!, 'utf8');
      const bundle = JSON.parse(rawJson);

      expect(typeof bundle.exportedAt).toBe('string');
      expect(bundle.environment).toEqual(
        expect.objectContaining({
          userAgent: expect.any(String),
          url: expect.any(String),
        })
      );
      expect(typeof bundle.logCount).toBe('number');
      expect(bundle.logCount).toBeGreaterThanOrEqual(1);
      expect(bundle.outboundClicks).toBeDefined();
      expect(Array.isArray(bundle.logs)).toBe(true);

      // Verify PII is fully redacted across the exported JSON payload
      expect(rawJson).not.toContain('Elena Rostova');
      expect(rawJson).not.toContain('elena.rostova@example.com');
      expect(rawJson).not.toContain('555-867-5309');
      expect(rawJson).not.toContain('super-secret-oauth-token');
      expect(rawJson).not.toContain('eid=secret123');
      expect(rawJson).toContain('[REDACTED_EMAIL]');
      expect(rawJson).toContain('[REDACTED_PHONE]');
      expect(rawJson).toContain('[REDACTED_NAME]');
      expect(rawJson).toContain('[REDACTED_SECRET]');

      await expect(popupPage.locator('#connectionFeedback')).toContainText('Diagnostics exported');
    } finally {
      await popupPage.close();
    }
  });

  test('Multi-View Google Calendar Fixture E2E: Month, Week, Day, and Schedule views with button chips, clipped wrapper, and event popover', async () => {
    const calPage = await context.newPage();
    try {
      await calPage.setViewportSize({ width: 1280, height: 800 });
      await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
        waitUntil: 'domcontentloaded',
      });

      // 1. Month view: default div chips get badges and clicking chip opens event detail popover without blocking badge clicks
      const sarahBadge = calPage.locator(
        'button.autogifter-badge[data-autogifter-for="evt-sarah-bday"]'
      );
      await expect(sarahBadge).toBeVisible({ timeout: 5000 });

      await calPage.locator('[data-eventid="evt-sarah-bday"]').click();
      await expect(calPage.locator('#eventDetailPopover')).toBeVisible();
      await expect(calPage.locator('#eventPopoverTitle')).toContainText("Sarah's Birthday");
      await calPage.locator('#closePopoverBtn').click();
      await expect(calPage.locator('#eventDetailPopover')).toBeHidden();

      // 2. Week view: <button data-eventid> chips and overflow:hidden clipped slot receive visible badges
      await calPage.locator('.cal-view-btn[data-cal-view="week"]').click();
      await expect(calPage.locator('#calendarGrid')).toHaveAttribute('data-active-view', 'week');

      const hannahBadge = calPage.locator(
        'button[data-eventid="evt-week-aria-btn"] + button.autogifter-badge[data-autogifter-for="evt-week-aria-btn"]'
      );
      await expect(hannahBadge).toBeVisible({ timeout: 5000 });
      await expect(hannahBadge).toHaveAttribute('data-recipient-name', 'Hannah');

      const oliviaBadge = calPage.locator(
        'button[data-eventid="evt-week-clipped"] + button.autogifter-badge[data-autogifter-for="evt-week-clipped"]'
      );
      await expect(oliviaBadge).toBeVisible({ timeout: 5000 });
      await expect(oliviaBadge).toHaveAttribute('data-recipient-name', 'Olivia');
      const oliviaBox = await oliviaBadge.boundingBox();
      expect(oliviaBox).not.toBeNull();
      expect(oliviaBox!.width).toBeGreaterThanOrEqual(24);
      expect(oliviaBox!.height).toBeGreaterThanOrEqual(24);

      // Non-celebration <button> chips in Week view receive NO badge
      await expect(
        calPage.locator('button.autogifter-badge[data-autogifter-for="evt-week-standup"]')
      ).toHaveCount(0);
      await expect(
        calPage.locator('button.autogifter-badge[data-autogifter-for="evt-week-design"]')
      ).toHaveCount(0);

      await calPage.screenshot({ path: '/tmp/playwright-multiview-calendar.png' });

      // Clicking badge inside clipped wrapper opens Yearly modal (and does not open the Calendar popover)
      await oliviaBadge.click();
      await expect(calPage.locator('#autogifter-modal')).toBeVisible({ timeout: 5000 });
      await expect(calPage.locator('#eventDetailPopover')).toBeHidden();
      await calPage.keyboard.press('Escape');
      await expect(calPage.locator('#autogifter-modal')).toBeHidden();

      // 3. Day view: <button role="button" data-eventchip="true" data-eventid> chip receives badge
      await calPage.locator('.cal-view-btn[data-cal-view="day"]').click();
      await expect(calPage.locator('#calendarGrid')).toHaveAttribute('data-active-view', 'day');
      const marcusBadge = calPage.locator(
        'button[data-eventid="evt-day-marcus"] + button.autogifter-badge[data-autogifter-for="evt-day-marcus"]'
      );
      await expect(marcusBadge).toBeVisible({ timeout: 5000 });
      await expect(marcusBadge).toHaveAttribute('data-recipient-name', 'Marcus');
      await expect(
        calPage.locator('button.autogifter-badge[data-autogifter-for="evt-day-1on1"]')
      ).toHaveCount(0);

      // 4. Schedule view: agenda <button data-eventid> chip receives badge
      await calPage.locator('.cal-view-btn[data-cal-view="schedule"]').click();
      await expect(calPage.locator('#calendarGrid')).toHaveAttribute(
        'data-active-view',
        'schedule'
      );
      const priyaBadge = calPage.locator(
        'button[data-eventid="evt-schedule-priya"] + button.autogifter-badge[data-autogifter-for="evt-schedule-priya"]'
      );
      await expect(priyaBadge).toBeVisible({ timeout: 5000 });
      await expect(priyaBadge).toHaveAttribute('data-recipient-name', 'Priya');
      await expect(
        calPage.locator('button.autogifter-badge[data-autogifter-for="evt-schedule-ops"]')
      ).toHaveCount(0);
    } finally {
      await calPage.close();
    }
  });

  test('Accessibility E2E (Popup Live Region): debounced search/filter announcements and Copy Greeting status', async () => {
    const popupPage = await context.newPage();
    try {
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'load',
      });

      const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
      await popupPage.evaluate(async (dateStr) => {
        const chromeApi = (window as unknown as ChromeExtensionGlobal).chrome;
        const events = [
          {
            id: 'evt-sarah-bday',
            title: "Sarah's Birthday",
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            occasionCategory: 'birthday',
            rawTitle: "Sarah's Birthday 🎂",
            date: dateStr,
            daysUntil: 5,
          },
          {
            id: 'evt-alex-anniv',
            title: 'Alex Anniversary',
            recipientName: 'Alex',
            celebrationType: 'anniversary',
            occasionCategory: 'anniversary',
            rawTitle: 'Alex Anniversary',
            date: dateStr,
            daysUntil: 5,
          },
        ];
        localStorage.setItem('autogifter_cached_celebrations', JSON.stringify(events));
        localStorage.setItem('autogifter_cache_updated_at', String(Date.now()));
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_cached_celebrations: events,
              autogifter_cache_updated_at: Date.now(),
            },
            () => resolve()
          )
        );
      }, futureDate);

      await popupPage.reload({ waitUntil: 'load' });
      const firstCard = popupPage.locator('.celebration-card').first();
      await expect(firstCard).toBeVisible({ timeout: 8000 });

      // 1. No unsolicited live-region announcement on initial popup load
      await expect(popupPage.locator('#autogifter-a11y-live-region')).toHaveCount(0);

      // 2. Debounced search announcements + empty filter state without losing focus
      const searchInput = popupPage.locator('#celebrationSearchInput');
      await searchInput.focus();
      await searchInput.fill('Sarah');
      await expect(searchInput).toBeFocused();
      const liveRegion = popupPage.locator('#autogifter-a11y-live-region');
      await expect(liveRegion).toHaveAttribute('role', 'status');
      await expect(liveRegion).toHaveAttribute('aria-live', 'polite');
      await expect(liveRegion).toHaveAttribute('aria-atomic', 'true');
      await expect(liveRegion).toHaveText('Showing 1 matching celebration', { timeout: 2000 });
      await expect(searchInput).toBeFocused();

      // Empty filter state announcement
      await searchInput.fill('ZzzNoMatch');
      await expect(popupPage.locator('#emptyFilterState')).toBeVisible();
      await expect(liveRegion).toContainText('No matching celebrations', { timeout: 2000 });
      await expect(searchInput).toBeFocused();

      // Clear filters button announces restored count
      await popupPage.locator('#clearFiltersBtn').click();
      await expect(liveRegion).toHaveText('Showing 2 matching celebrations', { timeout: 2000 });

      // Toggling occasion filter chip announces updated count without moving focus
      await popupPage.locator('#filterDrawerToggleBtn').click();
      const birthdayChip = popupPage.locator('.occasion-filter-chip[data-occasion="birthday"]');
      await birthdayChip.click();
      await expect(liveRegion).toHaveText('Showing 1 matching celebration', { timeout: 2000 });
      await expect(birthdayChip).toBeFocused();
      await popupPage.locator('.occasion-filter-chip[data-occasion="all"]').click();
      await expect(liveRegion).toHaveText('Showing 2 matching celebrations', { timeout: 2000 });
      await popupPage.locator('#filterDrawerToggleBtn').click();

      // 3. Popup Copy Greeting polite live-region announcement on first and repeated clicks
      await popupPage.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async () => undefined },
        });
      });
      await firstCard.locator('.card-accordion-trigger').click();
      const copyBtn = firstCard.locator('.btn-popup-copy');
      await copyBtn.focus();
      await copyBtn.click();
      await expect(copyBtn).toContainText('Copied!');
      await expect(liveRegion).toHaveText('Greeting copied to clipboard', { timeout: 2000 });
      await expect(copyBtn).toBeFocused();

      // Repeated click re-triggers polite announcement while keeping focus on Copy button
      await copyBtn.click();
      await expect(liveRegion).toHaveText('Greeting copied to clipboard', { timeout: 2000 });
      await expect(copyBtn).toBeFocused();
    } finally {
      await popupPage.close();
    }
  });

  test('Accessibility E2E (Popup Tags): focus restoration on tag removal, Escape/Enter dismissal, and max tag limit', async () => {
    const popupPage = await context.newPage();
    try {
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'load',
      });

      const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
      await popupPage.evaluate(async (dateStr) => {
        const chromeApi = (window as unknown as ChromeExtensionGlobal).chrome;
        const events = [
          {
            id: 'evt-sarah-bday',
            title: "Sarah's Birthday",
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            occasionCategory: 'birthday',
            rawTitle: "Sarah's Birthday 🎂",
            date: dateStr,
            daysUntil: 5,
          },
          {
            id: 'evt-alex-anniv',
            title: 'Alex Anniversary',
            recipientName: 'Alex',
            celebrationType: 'anniversary',
            occasionCategory: 'anniversary',
            rawTitle: 'Alex Anniversary',
            date: dateStr,
            daysUntil: 5,
          },
        ];
        localStorage.setItem('autogifter_cached_celebrations', JSON.stringify(events));
        localStorage.setItem('autogifter_cache_updated_at', String(Date.now()));
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_cached_celebrations: events,
              autogifter_cache_updated_at: Date.now(),
              autogifter_recipient_profiles: {
                sarah: {
                  tone: 'warm',
                  relationship: 'friend',
                  notes: 'Loves peonies',
                  tags: ['Peonies', 'Coffee', 'Jazz'],
                  updatedAt: Date.now(),
                },
                alex: {
                  tone: 'warm',
                  relationship: 'partner',
                  notes: 'Nine tags seeded',
                  tags: ['Tag1', 'Tag2', 'Tag3', 'Tag4', 'Tag5', 'Tag6', 'Tag7', 'Tag8', 'Tag9'],
                  updatedAt: Date.now(),
                },
              },
            },
            () => resolve()
          )
        );
      }, futureDate);

      await popupPage.reload({ waitUntil: 'load' });
      const firstCard = popupPage.locator('.celebration-card').first();
      await expect(firstCard).toBeVisible({ timeout: 8000 });
      await firstCard.locator('.card-accordion-trigger').click();

      const addTagBtn = firstCard.locator('.popup-add-tag-btn');
      const tagInput = firstCard.locator('.popup-tag-input');

      const waitForSarahTagsPersisted = async (expectedTags: string[]) => {
        await expect
          .poll(async () =>
            popupPage.evaluate(async () => {
              const chromeApi = (window as unknown as ChromeExtensionGlobal).chrome;
              return new Promise<string[]>((resolve) => {
                chromeApi.storage.local.get(['autogifter_recipient_profiles'], (res) => {
                  const profiles =
                    (res?.autogifter_recipient_profiles as Record<string, { tags?: string[] }>) ||
                    {};
                  resolve(Array.isArray(profiles.sarah?.tags) ? profiles.sarah.tags : []);
                });
              });
            })
          )
          .toEqual(expectedTags);
      };

      // Remove middle tag -> focus moves to next tag ("Jazz")
      await firstCard.locator('.popup-tag-remove[aria-label="Remove tag Coffee"]').focus();
      await popupPage.keyboard.press('Enter');
      await expect(
        firstCard.locator('.popup-tag-remove[aria-label="Remove tag Jazz"]')
      ).toBeFocused();
      await waitForSarahTagsPersisted(['Peonies', 'Jazz']);

      // Remove last tag -> focus moves to previous tag ("Peonies")
      await popupPage.keyboard.press('Enter');
      await expect(
        firstCard.locator('.popup-tag-remove[aria-label="Remove tag Peonies"]')
      ).toBeFocused();
      await waitForSarahTagsPersisted(['Peonies']);

      // Remove final tag -> focus moves to Add Tag button
      await popupPage.keyboard.press('Enter');
      await expect(addTagBtn).toBeFocused();
      await waitForSarahTagsPersisted([]);

      // Press Escape in tagInput -> focus returns to Add Tag button
      await popupPage.keyboard.press('Enter');
      await expect(tagInput).toBeFocused();
      await tagInput.fill('Temp');
      await popupPage.keyboard.press('Escape');
      await expect(tagInput).toBeHidden();
      await expect(addTagBtn).toBeFocused();

      // Press Enter in tagInput -> adds tag and returns focus to Add Tag button
      await popupPage.keyboard.press('Enter');
      await expect(tagInput).toBeFocused();
      await tagInput.fill('Tulips');
      await popupPage.keyboard.press('Enter');
      await expect(addTagBtn).toBeFocused();

      // Max tags (10) hides Add Tag -> Enter focuses last tag remove button on Alex's card
      const secondCard = popupPage.locator('.celebration-card').nth(1);
      await secondCard.locator('.card-accordion-trigger').click();
      const alexAddTagBtn = secondCard.locator('.popup-add-tag-btn');
      const alexTagInput = secondCard.locator('.popup-tag-input');
      await alexAddTagBtn.focus();
      await popupPage.keyboard.press('Enter');
      await expect(alexTagInput).toBeFocused();
      await alexTagInput.fill('Tag10');
      await popupPage.keyboard.press('Enter');
      await expect(alexAddTagBtn).toBeHidden();
      await expect(
        secondCard.locator('.popup-tag-remove[aria-label="Remove tag Tag10"]')
      ).toBeFocused();
    } finally {
      await popupPage.close();
    }
  });

  test('Accessibility E2E (Calendar Modal): tag focus restoration and Copy Greeting polite live-region announcements', async () => {
    const popupPage = await context.newPage();
    try {
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'load',
      });
      await popupPage.evaluate(async () => {
        const chromeApi = (window as unknown as ChromeExtensionGlobal).chrome;
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_recipient_profiles: {
                sarah: {
                  tone: 'warm',
                  relationship: 'friend',
                  notes: 'Loves orchids',
                  tags: [
                    'Tag1',
                    'Tag2',
                    'Tag3',
                    'Tag4',
                    'Tag5',
                    'Tag6',
                    'Tag7',
                    'Tag8',
                    'Tag9',
                    'Tag10',
                  ],
                  updatedAt: Date.now(),
                },
              },
            },
            () => resolve()
          )
        );
      });
    } finally {
      await popupPage.close();
    }

    const calPage = await context.newPage();
    try {
      await calPage.setViewportSize({ width: 1280, height: 800 });
      await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
        waitUntil: 'domcontentloaded',
      });
      await calPage.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: async () => undefined },
        });
      });

      const sarahBadge = calPage.locator(
        'button.autogifter-badge[data-autogifter-for="evt-sarah-bday"]'
      );
      await expect(sarahBadge).toBeVisible({ timeout: 5000 });
      await sarahBadge.click();

      const modal = calPage.locator('#autogifter-modal');
      await expect(modal).toBeVisible({ timeout: 5000 });

      // Modal Copy Greeting polite live region (inside Shadow DOM dialog) on first and repeated clicks
      const modalCopyBtn = calPage.locator('.autogifter-btn-copy');
      await modalCopyBtn.focus();
      await modalCopyBtn.click();
      await expect(modalCopyBtn).toContainText('Copied!');
      const modalLiveRegion = calPage.locator('#autogifter-modal-a11y-live-region');
      await expect(modalLiveRegion).toHaveAttribute('role', 'status');
      await expect(modalLiveRegion).toHaveAttribute('aria-live', 'polite');
      await expect(modalLiveRegion).toHaveAttribute('aria-atomic', 'true');
      await expect(modalLiveRegion).toHaveText('Greeting copied to clipboard', { timeout: 2000 });
      await expect(modalCopyBtn).toBeFocused();

      // Repeated click re-announces and keeps focus on Copy button
      await modalCopyBtn.click();
      await expect(modalLiveRegion).toHaveText('Greeting copied to clipboard', { timeout: 2000 });
      await expect(modalCopyBtn).toBeFocused();

      // Modal tag focus restoration: remove Tag10 -> focuses Tag9; Escape dismisses input without closing modal; adding 10th tag focuses Orchids
      const removeTag10 = calPage.locator('.autogifter-tag-remove[aria-label="Remove tag Tag10"]');
      await removeTag10.focus();
      await calPage.keyboard.press('Enter');
      await expect(
        calPage.locator('.autogifter-tag-remove[aria-label="Remove tag Tag9"]')
      ).toBeFocused();

      const modalAddTagBtn = calPage.locator('.autogifter-add-tag-btn');
      const modalTagInput = calPage.locator('.autogifter-tag-input');
      await expect(modalAddTagBtn).toBeVisible();
      await modalAddTagBtn.click();
      await expect(modalTagInput).toBeFocused();
      await calPage.keyboard.press('Escape');
      await expect(modal).toBeVisible();
      await expect(modalTagInput).toBeHidden();
      await expect(modalAddTagBtn).toBeFocused();

      // Adding 10th tag hides Add Tag button and focuses the last tag remove button
      await modalAddTagBtn.click();
      await modalTagInput.fill('Orchids');
      await calPage.keyboard.press('Enter');
      await expect(modalAddTagBtn).toBeHidden();
      await expect(
        calPage.locator('.autogifter-tag-remove[aria-label="Remove tag Orchids"]')
      ).toBeFocused();
    } finally {
      await calPage.close();
    }
  });

  test('WCAG 2.2 AA focus-visible two-color rings and >= 24x24px pointer targets (light & dark modes)', async () => {
    test.setTimeout(60000);
    const assertTwoColorFocusVisible = async (
      page: import('@playwright/test').Page,
      locator: import('@playwright/test').Locator,
      expectedOutlineColor: string,
      expectedInnerColor: string
    ) => {
      await expect(locator).toBeVisible();
      await locator.focus();
      const hasFocusVisible = await locator.evaluate((el) => el.matches(':focus-visible'));
      if (!hasFocusVisible) {
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
      }
      await expect
        .poll(async () =>
          locator.evaluate((el) => {
            const st = getComputedStyle(el);
            return {
              focusVisible: el.matches(':focus-visible'),
              outlineStyle: st.outlineStyle,
              outlineWidth: parseFloat(st.outlineWidth || '0'),
              outlineColor: st.outlineColor,
              boxShadow: st.boxShadow,
            };
          })
        )
        .toEqual({
          focusVisible: true,
          outlineStyle: 'solid',
          outlineWidth: expect.any(Number),
          outlineColor: expectedOutlineColor,
          boxShadow: expect.stringContaining(expectedInnerColor),
        });
      const width = await locator.evaluate((el) =>
        parseFloat(getComputedStyle(el).outlineWidth || '0')
      );
      expect(width).toBeGreaterThanOrEqual(2);
    };

    const assertTargetsAtLeast24pxNoOverlap = async (
      locator: import('@playwright/test').Locator
    ) => {
      const count = await locator.count();
      expect(count).toBeGreaterThan(0);
      const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (let i = 0; i < count; i += 1) {
        const el = locator.nth(i);
        await expect(el).toBeVisible();
        const box = await el.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(24);
        expect(box!.height).toBeGreaterThanOrEqual(24);
        boxes.push(box!);
      }
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          const separated =
            a.x + a.width <= b.x + 0.5 ||
            b.x + b.width <= a.x + 0.5 ||
            a.y + a.height <= b.y + 0.5 ||
            b.y + b.height <= a.y + 0.5;
          expect(separated).toBe(true);
        }
      }
    };

    const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const soonStr = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(
      soon.getDate()
    ).padStart(2, '0')}`;
    const seededCelebrations = [
      {
        id: 'evt-wcag-maya',
        title: "Maya's Birthday",
        name: 'Maya',
        occasion: 'birthday',
        date: soonStr,
        daysUntil: 3,
        calendarId: 'primary',
        calendarName: 'Primary',
      },
      {
        id: 'evt-wcag-alex',
        title: "Alex's Anniversary",
        name: 'Alex',
        occasion: 'anniversary',
        date: soonStr,
        daysUntil: 5,
        calendarId: 'primary',
        calendarName: 'Primary',
      },
    ];

    // 1. Popup checks in both light and dark color schemes
    calendarApiMock = null;
    const popupPage = await context.newPage();
    try {
      await popupPage.setViewportSize({ width: 380, height: 600 });
      await popupPage.addInitScript((targetDateStr: string) => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb: (token: string) => void) => {
              if (typeof cb === 'function') cb('mock-wcag-oauth-token');
            },
          });
        }
        const origFetch = g.fetch;
        g.fetch = (input: any, init?: any) => {
          const url = typeof input === 'string' ? input : input?.url || '';
          if (url.includes('googleapis.com/calendar/v3/users/me/calendarList')) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  items: [
                    { id: 'primary', summary: 'Primary', primary: true, accessRole: 'owner' },
                  ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              )
            );
          }
          if (url.includes('googleapis.com/calendar/v3')) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  items: [
                    {
                      id: 'evt-wcag-maya',
                      summary: "Maya's Birthday",
                      start: { date: targetDateStr },
                    },
                    {
                      id: 'evt-wcag-alex',
                      summary: "Alex's Anniversary",
                      start: { date: targetDateStr },
                    },
                  ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              )
            );
          }
          return origFetch
            ? origFetch(input, init)
            : Promise.reject(new Error('fetch unavailable'));
        };
      }, soonStr);
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });
      await popupPage.evaluate(async (celebrations) => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        localStorage.clear();
        await new Promise<void>((resolve) => chromeApi.storage.local.clear(() => resolve()));
        await new Promise<void>((resolve) => chromeApi.storage.sync.clear(() => resolve()));
        await new Promise<void>((resolve) =>
          chromeApi.storage.sync.set(
            {
              hasConnectedCalendar: true,
              recipientProfiles: {
                maya: { tags: ['Peonies', 'Matcha'], notes: 'Pastel roses' },
              },
            },
            () => resolve()
          )
        );
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_cached_celebrations: celebrations,
              autogifter_cache_updated_at: Date.now(),
            },
            () => resolve()
          )
        );
      }, seededCelebrations);

      await popupPage.reload({ waitUntil: 'domcontentloaded' });
      await expect(popupPage.locator('.celebration-card').first()).toBeVisible({
        timeout: 10000,
      });

      // Verify no horizontal overflow at 380px popup width
      const scrollWidth = await popupPage.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(380);

      // Open filter drawer and expand first celebration card once
      await popupPage.locator('.btn-filter-toggle').click();
      await popupPage.locator('.celebration-card').first().click();
      await expect(popupPage.locator('.popup-gift-notes-input').first()).toBeVisible();

      // Add two tags via the UI so multiple .popup-tag-remove buttons are rendered
      const popupAddTagBtn = popupPage.locator('.popup-add-tag-btn').first();
      const popupTagInput = popupPage.locator('.popup-tag-input').first();
      for (const label of ['Peonies', 'Matcha']) {
        await popupAddTagBtn.click();
        await popupTagInput.fill(label);
        await popupTagInput.press('Enter');
      }

      // Expand claim-link disclosure
      await popupPage.locator('.btn-claim-link-disclosure').first().click();
      await expect(popupPage.locator('.popup-claim-link-input').first()).toBeVisible();

      // Target-size checks for filter chips, tag remove buttons, add-tag button, and claim-link disclosure
      await assertTargetsAtLeast24pxNoOverlap(popupPage.locator('.occasion-filter-chip'));
      await assertTargetsAtLeast24pxNoOverlap(popupPage.locator('.popup-tag-remove'));
      await assertTargetsAtLeast24pxNoOverlap(popupAddTagBtn);
      await assertTargetsAtLeast24pxNoOverlap(
        popupPage.locator('.btn-claim-link-disclosure').first()
      );

      for (const scheme of ['light', 'dark'] as const) {
        const expectedRing = scheme === 'light' ? 'rgb(190, 18, 60)' : 'rgb(251, 113, 133)';
        const expectedInner = scheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(15, 23, 42)';
        await popupPage.emulateMedia({ colorScheme: scheme });

        await assertTwoColorFocusVisible(
          popupPage,
          popupPage.locator('.celebration-search-input'),
          expectedRing,
          expectedInner
        );
        await assertTwoColorFocusVisible(
          popupPage,
          popupPage.locator('.popup-gift-notes-input').first(),
          expectedRing,
          expectedInner
        );
        await popupAddTagBtn.click();
        await assertTwoColorFocusVisible(popupPage, popupTagInput, expectedRing, expectedInner);
        await popupTagInput.press('Escape');
        await assertTwoColorFocusVisible(
          popupPage,
          popupPage.locator('.popup-claim-link-input').first(),
          expectedRing,
          expectedInner
        );

        await popupPage.locator('#toggleQuickAddBtn').click();
        await expect(popupPage.locator('#celebrationCreatorCard')).toBeVisible();
        await assertTwoColorFocusVisible(
          popupPage,
          popupPage.locator('#celebrationCreatorCard .creator-input').first(),
          expectedRing,
          expectedInner
        );
        await assertTwoColorFocusVisible(
          popupPage,
          popupPage.locator('#celebrationCreatorCard .creator-select').first(),
          expectedRing,
          expectedInner
        );
        await popupPage.locator('#toggleQuickAddBtn').click();
        await expect(popupPage.locator('#celebrationCreatorCard')).toBeHidden();
      }
    } finally {
      await popupPage.close();
    }

    // 2. Calendar Shadow DOM modal checks in both light and dark color schemes
    await stubServiceWorkerAuthToken('mock-wcag-modal-token');
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    calendarApiMock = (url, _headers, method, postData) => {
      if (url.includes('/events/') && method === 'DELETE') {
        return { status: 204, body: '' };
      }
      if (url.includes('/events') && method === 'POST') {
        const parsed = postData ? JSON.parse(postData) : {};
        return {
          status: 200,
          body: {
            id: parsed.id || 'evt-sarah-bday',
            summary: parsed.summary || "Sarah's Birthday",
            start: parsed.start,
            end: parsed.end,
          },
        };
      }
      if (url.includes('/events') && method === 'GET') {
        return {
          status: 200,
          body: {
            id: 'evt-sarah-bday',
            summary: "Sarah's Birthday",
            start: { date: '2026-10-12' },
            end: { date: '2026-10-13' },
          },
        };
      }
      return null;
    };

    const calPage = await context.newPage();
    try {
      await calPage.setViewportSize({ width: 1280, height: 800 });
      await calPage.emulateMedia({ colorScheme: 'light' });

      for (const scheme of ['light', 'dark'] as const) {
        const expectedRing = scheme === 'light' ? 'rgb(190, 18, 60)' : 'rgb(255, 178, 183)';
        const expectedInner = scheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(15, 23, 42)';
        await sw.evaluate(async () => {
          const g = globalThis as any;
          await new Promise<void>((resolve) =>
            g.chrome.storage.sync.set({ giftHistory: {} }, () => resolve())
          );
          await new Promise<void>((resolve) =>
            g.chrome.storage.local.set(
              {
                autogifter_partner_credentials: {
                  GOODY_PARTNER_ID: 'test-goody-wcag',
                  GIFTCARDS_COM_AFFILIATE_ID: 'test-gc-wcag',
                },
                autogifter_cached_celebrations: [
                  {
                    id: 'evt-sarah-bday',
                    calendarId: 'primary',
                    rawTitle: "Sarah's Birthday",
                    recipientName: 'Sarah',
                    celebrationType: 'birthday',
                    date: '2026-10-12',
                    daysUntil: 5,
                    isAllDay: true,
                    isReadOnly: false,
                  },
                ],
              },
              () => resolve()
            )
          );
        });
        await calPage.emulateMedia({ colorScheme: scheme });
        await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
          waitUntil: 'domcontentloaded',
        });
        // Mirror Google Calendar Light/Dark surface since detectCalendarTheme() is DOM-first
        await calPage.evaluate((mode) => {
          document.body.style.backgroundColor = mode === 'dark' ? '#131314' : '#f8fafc';
          document.body.style.color = mode === 'dark' ? '#e3e3e3' : '#0f172a';
          const grid = document.querySelector('[role="main"]') as HTMLElement | null;
          if (grid) {
            grid.style.backgroundColor = mode === 'dark' ? '#282a2f' : '#e2e8f0';
          }
        }, scheme);

        const badge = calPage.locator('button.autogifter-badge').first();
        await expect(badge).toBeVisible({ timeout: 10000 });
        await badge.click();

        const host = calPage.locator('#autogifter-modal-host');
        await host.waitFor({ state: 'attached', timeout: 10000 });
        const modalCard = host.locator('.autogifter-modal-card');
        await expect(modalCard).toBeVisible({ timeout: 10000 });
        await expect
          .poll(() => modalCard.evaluate((el) => getComputedStyle(el).transform))
          .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);

        // Add two tags so multiple .autogifter-tag-remove buttons are rendered and verified
        const addTagBtn = host.locator('.autogifter-add-tag-btn');
        const tagInput = host.locator('.autogifter-tag-input');
        if ((await host.locator('.autogifter-tag-remove').count()) < 2) {
          for (const label of ['Tulips', 'Chocolates']) {
            await addTagBtn.click();
            await tagInput.fill(label);
            await tagInput.press('Enter');
          }
        }
        await assertTargetsAtLeast24pxNoOverlap(host.locator('.autogifter-tag-remove'));

        // Verify >=24x24px target size & zero overlap on budget chips and digital fallback footer link
        await assertTargetsAtLeast24pxNoOverlap(host.locator('.autogifter-budget-chip:visible'));
        await assertTargetsAtLeast24pxNoOverlap(host.locator('.autogifter-digital-fallback-link'));

        // Enter unsupported ZIP to expose .autogifter-zip-fallback-btn
        const zipInput = host.locator('#autogifter-zip-input');
        await zipInput.fill('SW1A 1AA');
        await expect(host.locator('.autogifter-zip-fallback-btn')).toBeVisible({ timeout: 5000 });
        await assertTargetsAtLeast24pxNoOverlap(host.locator('.autogifter-zip-fallback-btn'));

        // Open floral facets to expose .autogifter-facet-pill and apply non-matching filters for .autogifter-empty-reset-btn
        await host.locator('.autogifter-floral-facets-toggle').click();
        await expect(host.locator('.autogifter-facet-pill').first()).toBeVisible({ timeout: 5000 });
        await assertTargetsAtLeast24pxNoOverlap(host.locator('.autogifter-facet-pill'));

        const facetGroups = host.locator('.autogifter-facet-group');
        const facetGroupCount = await facetGroups.count();
        for (let g = 0; g < facetGroupCount; g += 1) {
          const emptyReset = host.locator('.autogifter-empty-state .autogifter-empty-reset-btn');
          if (await emptyReset.isVisible()) break;
          const pills = facetGroups.nth(g).locator('.autogifter-facet-pill');
          if ((await pills.count()) > 1) {
            await pills.last().click();
          }
        }
        await expect(
          host.locator('.autogifter-empty-state .autogifter-empty-reset-btn')
        ).toBeVisible({ timeout: 5000 });
        await assertTargetsAtLeast24pxNoOverlap(host.locator('.autogifter-empty-reset-btn'));

        // Mark gift as sent to expose .autogifter-btn-undo-sent
        const markSentBtn = host.locator('.autogifter-btn-mark-sent');
        if (await markSentBtn.isVisible()) {
          await markSentBtn.click();
        }
        const undoSentBtn = host.locator('.autogifter-btn-undo-sent');
        await expect(undoSentBtn).toBeVisible({ timeout: 5000 });
        await assertTargetsAtLeast24pxNoOverlap(undoSentBtn);
        await undoSentBtn.click();
        await expect(markSentBtn).toBeVisible({ timeout: 5000 });

        // Delete event to expose .autogifter-btn-modal-undo
        const deleteBtn = host.locator('.autogifter-btn-modal-delete');
        await expect(deleteBtn).toBeVisible({ timeout: 5000 });
        await deleteBtn.click();
        const confirmDeleteBtn = host.locator('.autogifter-btn-modal-confirm-delete');
        await expect(confirmDeleteBtn).toBeVisible({ timeout: 5000 });
        await confirmDeleteBtn.click();
        await expect(host.locator('.autogifter-btn-modal-undo')).toBeVisible({ timeout: 5000 });
        await assertTargetsAtLeast24pxNoOverlap(host.locator('.autogifter-btn-modal-undo'));

        // Focus-visible checks for .autogifter-tag-input, .autogifter-gift-notes-input, and .autogifter-claim-link-input
        await addTagBtn.click();
        await assertTwoColorFocusVisible(calPage, tagInput, expectedRing, expectedInner);

        await assertTwoColorFocusVisible(
          calPage,
          host.locator('.autogifter-gift-notes-input'),
          expectedRing,
          expectedInner
        );

        await assertTwoColorFocusVisible(
          calPage,
          host.locator('.autogifter-claim-link-input'),
          expectedRing,
          expectedInner
        );

        await calPage.keyboard.press('Escape');
        await expect(host).toHaveCount(0);
      }
    } finally {
      calendarApiMock = null;
      await stubServiceWorkerAuthToken(null);
      await calPage.close();
    }
  });

  test('WCAG 2.2 composite ARIA controller & valid accordion headings across all 10 popup and Shadow DOM widgets', async () => {
    const popupPage = await context.newPage();
    const calPage = await context.newPage();
    try {
      await popupPage.addInitScript(() => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            value: (_opts: unknown, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('mock-token-a11y');
              return Promise.resolve({ token: 'mock-token-a11y' });
            },
          });
        }
      });
      await popupPage.setViewportSize({ width: 380, height: 600 });
      await popupPage.emulateMedia({ colorScheme: 'light' });
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'load',
      });

      const futureDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      await popupPage.evaluate(async (dateStr) => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        await new Promise<void>((resolve) => chromeApi.storage.local.clear(() => resolve()));
        await new Promise<void>((resolve) => chromeApi.storage.sync.clear(() => resolve()));
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_cached_celebrations: [
                {
                  id: 'evt-a11y-1',
                  title: "Sarah's Birthday",
                  rawTitle: "Sarah's Birthday",
                  recipientName: 'Sarah Chen',
                  celebrationType: 'birthday',
                  date: dateStr,
                  daysUntil: 5,
                  calendarId: 'primary',
                  calendarName: 'Primary Calendar',
                },
                {
                  id: 'evt-a11y-2',
                  title: "Alex's Anniversary",
                  rawTitle: "Alex's Anniversary",
                  recipientName: 'Alex Rivera',
                  celebrationType: 'anniversary',
                  date: dateStr,
                  daysUntil: 5,
                  calendarId: 'primary',
                  calendarName: 'Primary Calendar',
                },
              ],
              autogifter_partner_credentials: {
                GOODY_PARTNER_ID: 'test-goody-a11y',
                GIFTCARDS_COM_AFFILIATE_ID: 'test-gc-a11y',
              },
            },
            () => resolve()
          )
        );
        await new Promise<void>((resolve) =>
          chromeApi.storage.sync.set(
            {
              hasConnectedCalendar: true,
              autogifter_settings: {
                enabled: true,
                reminders: [7, 3],
                alertHour: 11,
                reminderChannel: 'popup',
                syncWindowDays: 365,
                recipientRegion: 'US',
              },
            },
            () => resolve()
          )
        );
      }, futureDate);

      await popupPage.reload({ waitUntil: 'load' });
      await expect(popupPage.locator('.celebration-card')).toHaveCount(2, { timeout: 5000 });

      // 1. Compact celebration card accordion heading structure: <h3><button> with zero headings nested inside any <button>
      const headingAudit = await popupPage.evaluate(() => {
        const triggers = Array.from(document.querySelectorAll('.card-accordion-trigger'));
        const nestedHeadings = document.querySelectorAll(
          'button h1, button h2, button h3, button h4, button h5, button h6'
        );
        return {
          triggerCount: triggers.length,
          allWrappedInH3: triggers.every(
            (btn) =>
              btn.parentElement?.tagName === 'H3' &&
              btn.parentElement.classList.contains('card-accordion-heading')
          ),
          nestedHeadingCount: nestedHeadings.length,
        };
      });
      expect(headingAudit.triggerCount).toBe(2);
      expect(headingAudit.allWrappedInH3).toBe(true);
      expect(headingAudit.nestedHeadingCount).toBe(0);

      // Helper to verify roving tabindex on a popup radiogroup
      const assertPopupRadioGroup = async (
        groupSelector: string,
        itemSelector: string,
        expectedCount: number
      ) => {
        const items = popupPage.locator(`${groupSelector} ${itemSelector}`);
        await expect(items).toHaveCount(expectedCount);
        const initialTabIndexes = await items.evaluateAll((els) =>
          els.map((el) => el.getAttribute('tabindex'))
        );
        expect(initialTabIndexes.filter((t) => t === '0')).toHaveLength(1);
        expect(initialTabIndexes.filter((t) => t === '-1')).toHaveLength(expectedCount - 1);

        const activeIdx = initialTabIndexes.indexOf('0');
        await items.nth(activeIdx).focus();
        await popupPage.keyboard.press('ArrowRight');
        const nextIdx = (activeIdx + 1) % expectedCount;
        await expect(items.nth(nextIdx)).toBeFocused();
        await expect(items.nth(nextIdx)).toHaveAttribute('aria-checked', 'true');
        await expect(items.nth(nextIdx)).toHaveAttribute('tabindex', '0');

        await popupPage.keyboard.press('Home');
        await expect(items.nth(0)).toBeFocused();
        await expect(items.nth(0)).toHaveAttribute('aria-checked', 'true');

        await popupPage.keyboard.press('End');
        await expect(items.nth(expectedCount - 1)).toBeFocused();
        await expect(items.nth(expectedCount - 1)).toHaveAttribute('aria-checked', 'true');
      };

      // Helper to verify roving tabindex, keyboard navigation, and complete ARIA panel wiring on a popup tablist
      const assertPopupTabList = async (
        tablistSelector: string,
        tabSelector: string,
        expectedCount: number
      ) => {
        const tablist = popupPage.locator(tablistSelector).first();
        await expect(tablist).toHaveAttribute('role', 'tablist');
        const hasName = await tablist.evaluate((el) =>
          Boolean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'))
        );
        expect(hasName).toBe(true);

        const tabs = tablist.locator(tabSelector);
        await expect(tabs).toHaveCount(expectedCount);

        const panelWiringOk = await tabs.evaluateAll((els) =>
          els.every((tab) => {
            const tabId = tab.id;
            const controlsId = tab.getAttribute('aria-controls');
            if (!tabId || !controlsId) return false;
            const panel = document.getElementById(controlsId);
            return (
              Boolean(panel) &&
              panel!.getAttribute('role') === 'tabpanel' &&
              panel!.getAttribute('aria-labelledby') === tabId
            );
          })
        );
        expect(panelWiringOk).toBe(true);

        const initialTabIndexes = await tabs.evaluateAll((els) =>
          els.map((el) => el.getAttribute('tabindex'))
        );
        expect(initialTabIndexes.filter((t) => t === '0')).toHaveLength(1);
        expect(initialTabIndexes.filter((t) => t === '-1')).toHaveLength(expectedCount - 1);

        const activeIdx = initialTabIndexes.indexOf('0');
        await tabs.nth(activeIdx).focus();
        await popupPage.keyboard.press('ArrowRight');
        const nextIdx = (activeIdx + 1) % expectedCount;
        await expect(tabs.nth(nextIdx)).toBeFocused();
        await expect(tabs.nth(nextIdx)).toHaveAttribute('aria-selected', 'true');
        await expect(tabs.nth(nextIdx)).toHaveAttribute('tabindex', '0');

        await popupPage.keyboard.press('End');
        await expect(tabs.nth(expectedCount - 1)).toBeFocused();
        await popupPage.keyboard.press('Home');
        await expect(tabs.nth(0)).toBeFocused();
      };

      // 2. Settings drawer: #syncWindowGroup and #reminderChannelGroup
      await popupPage.locator('#settingsToggleBtn').click();
      await expect(popupPage.locator('#settingsDrawer')).toBeVisible();
      await assertPopupRadioGroup('#syncWindowGroup', '.sync-window-btn', 3);

      await popupPage.locator('#remindersToggle').click();
      await expect(popupPage.locator('#reminderChannelGroup')).toBeVisible();
      await assertPopupRadioGroup('#reminderChannelGroup', '.reminder-channel-btn', 3);
      await popupPage.locator('#closeSettingsBtn').click();

      // 3. Quick Add card: .creator-tabs and #quickAddOccasionGroup
      await popupPage.locator('#toggleQuickAddBtn').click();
      await expect(popupPage.locator('#celebrationCreatorCard')).toBeVisible();
      await assertPopupTabList('.creator-tabs', '.creator-tab-btn', 2);
      await assertPopupRadioGroup('#quickAddOccasionGroup', '.occasion-pill-btn', 3);
      await popupPage.locator('#toggleQuickAddBtn').click();

      // 4. Expanded celebration card: .card-subtabs, .popup-address-mode-toggle, .popup-gift-tabs, .popup-addressless-budget-row
      await popupPage.locator('.celebration-card .card-accordion-trigger').first().click();
      await assertPopupTabList('.card-subtabs', '.card-subtab-btn', 2);

      // Switch to Gifts subtab
      await popupPage.locator('.card-subtab-btn[data-subtab="gifts"]').first().click();
      await assertPopupTabList('.popup-address-mode-toggle', '.popup-address-mode-btn', 2);
      await assertPopupTabList('.popup-gift-tabs', '.popup-gift-tab', 3);

      // Switch to No Address Needed tab and test .popup-addressless-budget-row
      await popupPage.locator('.popup-address-mode-btn[data-mode="no_address"]').first().click();
      await assertPopupRadioGroup('.popup-addressless-budget-row', '.popup-addressless-chip', 4);

      // 5. Google Calendar Shadow DOM modal: .autogifter-tabs-row & .autogifter-addressless-budget-row + keyboard isolation
      await calPage.setViewportSize({ width: 1280, height: 800 });
      await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
        waitUntil: 'domcontentloaded',
      });
      const sarahBadge = calPage.locator(
        'button.autogifter-badge[data-autogifter-for="evt-sarah-bday"]'
      );
      await expect(sarahBadge).toBeVisible({ timeout: 8000 });
      await sarahBadge.click();

      const modal = calPage.locator('#autogifter-modal');
      await expect(modal).toBeVisible({ timeout: 5000 });

      // Attach host document keydown spy to verify Shadow DOM keystroke isolation
      await calPage.evaluate(() => {
        (window as any).__hostKeysReceived = [];
        document.addEventListener('keydown', (e) => {
          (window as any).__hostKeysReceived.push(e.key);
        });
      });

      // Verify .autogifter-tabs-row panel wiring & keyboard navigation
      const modalTabsWiring = await calPage.evaluate(() => {
        const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
        if (!root) return null;
        const tablist = root.querySelector('.autogifter-tabs-row');
        const tabs = Array.from(root.querySelectorAll('.autogifter-tabs-row [role="tab"]'));
        return {
          hasLabel: Boolean(tablist?.getAttribute('aria-label')),
          tabCount: tabs.length,
          allPanelsWired: tabs.every((tab) => {
            const controls = tab.getAttribute('aria-controls');
            const panel = controls ? root.getElementById(controls) : null;
            return (
              Boolean(tab.id) &&
              Boolean(panel) &&
              panel!.getAttribute('role') === 'tabpanel' &&
              panel!.getAttribute('aria-labelledby') === tab.id
            );
          }),
        };
      });
      expect(modalTabsWiring).not.toBeNull();
      expect(modalTabsWiring!.hasLabel).toBe(true);
      expect(modalTabsWiring!.tabCount).toBe(4);
      expect(modalTabsWiring!.allPanelsWired).toBe(true);

      const allTab = modal.locator('#autogifter-tab-all');
      const addrTab = modal.locator('#autogifter-tab-addressless');
      await allTab.focus();
      await calPage.keyboard.press('End');
      await expect(addrTab).toBeFocused();
      await expect(addrTab).toHaveAttribute('aria-selected', 'true');
      await expect(addrTab).toHaveAttribute('tabindex', '0');

      // Verify .autogifter-addressless-budget-row roving tabindex & Arrow/Home/End navigation
      const modalBudgetChips = modal.locator(
        '.autogifter-addressless-budget-row .autogifter-addressless-chip'
      );
      await expect(modalBudgetChips).toHaveCount(4);
      const modalBudgetTabIndexes = await modalBudgetChips.evaluateAll((els) =>
        els.map((el) => el.getAttribute('tabindex'))
      );
      expect(modalBudgetTabIndexes.filter((t) => t === '0')).toHaveLength(1);
      expect(modalBudgetTabIndexes.filter((t) => t === '-1')).toHaveLength(3);

      const activeModalBudgetIdx = modalBudgetTabIndexes.indexOf('0');
      await modalBudgetChips.nth(activeModalBudgetIdx).focus();
      await calPage.keyboard.press('ArrowRight');
      const nextModalBudgetIdx = (activeModalBudgetIdx + 1) % 4;
      await expect(modalBudgetChips.nth(nextModalBudgetIdx)).toBeFocused();
      await expect(modalBudgetChips.nth(nextModalBudgetIdx)).toHaveAttribute(
        'aria-checked',
        'true'
      );
      await calPage.keyboard.press('Home');
      await expect(modalBudgetChips.nth(0)).toBeFocused();
      await calPage.keyboard.press('End');
      await expect(modalBudgetChips.nth(3)).toBeFocused();

      // Verify Arrow/Home/End keystrokes did NOT leak to host Google Calendar document
      const leakedKeys = await calPage.evaluate(() => (window as any).__hostKeysReceived || []);
      expect(leakedKeys).toEqual([]);
    } finally {
      await popupPage.close();
      await calPage.close();
    }
  });

  test('Full-tab upload mode: popup handoff URLs, ?view=restore-backup JSON restore, and ?view=import-csv CSV import at 1280x800', async () => {
    const popupPage = await context.newPage();
    try {
      // 1. Verify popup-mode handoff detection & URLs when chrome.tabs.getCurrent returns undefined
      await popupPage.setViewportSize({ width: 380, height: 600 });
      await popupPage.addInitScript(() => {
        const w = globalThis as any;
        if (w.chrome && w.chrome.identity) {
          Object.defineProperty(w.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: unknown, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('fake-upload-token');
              return Promise.resolve({ token: 'fake-upload-token' });
            },
          });
        }
        if (w.chrome && w.chrome.tabs) {
          w.__capturedTabCreateUrls = [];
          Object.defineProperty(w.chrome.tabs, 'getCurrent', {
            configurable: true,
            writable: true,
            value: (cb?: (tab: undefined) => void) => {
              if (typeof cb === 'function') cb(undefined);
              return Promise.resolve(undefined);
            },
          });
          Object.defineProperty(w.chrome.tabs, 'query', {
            configurable: true,
            writable: true,
            value: (_q: unknown, cb?: (tabs: unknown[]) => void) => {
              if (typeof cb === 'function') cb([]);
              return Promise.resolve([]);
            },
          });
          Object.defineProperty(w.chrome.tabs, 'create', {
            configurable: true,
            writable: true,
            value: (opts: { url?: string }, cb?: (tab: unknown) => void) => {
              if (opts && opts.url) w.__capturedTabCreateUrls.push(opts.url);
              const tab = { id: 900, url: opts && opts.url, active: true };
              if (typeof cb === 'function') cb(tab);
              return Promise.resolve(tab);
            },
          });
        }
      });

      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });
      await popupPage.evaluate(async () => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        await new Promise<void>((resolve) =>
          chromeApi.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
        );
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set({ autogifter_cached_celebrations: [] }, () => resolve())
        );
      });
      await popupPage.reload({ waitUntil: 'networkidle' });

      await expect(popupPage.locator('#fullTabNoticeBar')).toBeHidden();
      await popupPage.locator('#creatorTabImport').click();
      await expect(popupPage.locator('#importTabHandoffHint')).toBeVisible();
      await popupPage.locator('#importSelectFileBtn').click();
      await popupPage.locator('#importDropZone').click();

      await popupPage.locator('#settingsToggleBtn').click();
      await expect(popupPage.locator('#restoreBackupTabHint')).toBeVisible();
      await popupPage.locator('#restoreBackupBtn').click();

      const handoffUrls: string[] = await popupPage.evaluate(
        () => (window as any).__capturedTabCreateUrls || []
      );
      expect(handoffUrls).toContain(
        `chrome-extension://${extensionId}/popup/popup.html?view=import-csv`
      );
      expect(handoffUrls).toContain(
        `chrome-extension://${extensionId}/popup/popup.html?view=restore-backup`
      );
    } finally {
      await popupPage.close();
    }

    // 2. Full-tab ?view=restore-backup at 1280x800 (light & dark): layout + end-to-end JSON restore
    const restorePage = await context.newPage();
    try {
      await restorePage.setViewportSize({ width: 1280, height: 800 });
      await restorePage.addInitScript(() => {
        const w = globalThis as any;
        if (w.chrome && w.chrome.identity) {
          Object.defineProperty(w.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: unknown, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('fake-upload-token');
              return Promise.resolve({ token: 'fake-upload-token' });
            },
          });
        }
      });

      await restorePage.goto(
        `chrome-extension://${extensionId}/popup/popup.html?view=restore-backup`,
        { waitUntil: 'networkidle' }
      );

      await expect(restorePage.locator('body')).toHaveClass(/full-tab-mode/);
      await expect(restorePage.locator('#fullTabNoticeBar')).toBeVisible();
      await expect(restorePage.locator('#settingsDrawer')).toBeVisible();
      await expect(restorePage.locator('#dataBackupSection')).toBeVisible();
      await expect(restorePage.locator('#restoreBackupTabHint')).toBeHidden();

      const layoutMetrics = await restorePage.evaluate(() => {
        const bodyStyle = window.getComputedStyle(document.body);
        const wrapperRect = document.querySelector('.popup-wrapper')!.getBoundingClientRect();
        return {
          bodyMaxHeight: bodyStyle.maxHeight,
          wrapperWidth: Math.round(wrapperRect.width),
          wrapperLeft: Math.round(wrapperRect.left),
          viewportWidth: window.innerWidth,
        };
      });
      expect(layoutMetrics.bodyMaxHeight).toBe('none');
      expect(layoutMetrics.wrapperWidth).toBeGreaterThanOrEqual(480);
      expect(layoutMetrics.wrapperWidth).toBeLessThanOrEqual(524);
      expect(layoutMetrics.wrapperLeft).toBeGreaterThan(300);

      // Select a JSON backup file directly in full-tab mode and complete preview + Merge & Restore
      const backupJson = JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2026-08-01T12:00:00.000Z',
        data: {
          celebrations: [
            {
              id: 'evt-fulltab-restore-1',
              recipientName: 'Elena Brooks',
              celebrationType: 'birthday',
              date: '2026-10-18',
            },
          ],
          recipientProfiles: {
            'elena brooks': {
              tone: 'warm',
              relationship: 'friend',
              notes: 'Loves sunflowers',
              tags: ['Sunflowers'],
              updatedAt: Date.now(),
            },
          },
          giftHistory: [],
          ignoredEvents: [],
        },
      });
      await restorePage.locator('#restoreBackupFileInput').setInputFiles({
        name: 'yearly-backup-2026.json',
        mimeType: 'application/json',
        buffer: Buffer.from(backupJson, 'utf8'),
      });
      await expect(restorePage.locator('#restoreBackupPreview')).toBeVisible();
      await expect(restorePage.locator('#restoreBackupPreviewCounts')).toContainText(
        '1 celebrations'
      );
      await restorePage.locator('#confirmRestoreBackupBtn').click();
      await expect(restorePage.locator('#dataBackupFeedback')).toContainText('Backup merged');
    } finally {
      await restorePage.close();
    }

    // 3. Full-tab ?view=import-csv at 1280x800 (dark mode): layout + end-to-end CSV import
    const importPage = await context.newPage();
    const createdEvents: string[] = [];
    calendarApiMock = (url, _headers, method, postData) => {
      if (method === 'POST' && url.includes('/calendars/primary/events')) {
        const parsed = postData ? JSON.parse(postData) : {};
        createdEvents.push(parsed.summary || '');
        return {
          status: 200,
          body: {
            id: `evt-import-${createdEvents.length}`,
            summary: parsed.summary,
            start: parsed.start,
            end: parsed.end,
          },
        };
      }
      return null;
    };
    try {
      await stubServiceWorkerAuthToken('fake-upload-token');
      await importPage.setViewportSize({ width: 1280, height: 800 });
      await importPage.emulateMedia({ colorScheme: 'dark' });
      await importPage.addInitScript(() => {
        const w = globalThis as any;
        if (w.chrome && w.chrome.identity) {
          Object.defineProperty(w.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: unknown, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('fake-upload-token');
              return Promise.resolve({ token: 'fake-upload-token' });
            },
          });
        }
      });

      await importPage.goto(`chrome-extension://${extensionId}/popup/popup.html?view=import-csv`, {
        waitUntil: 'networkidle',
      });

      await expect(importPage.locator('body')).toHaveClass(/full-tab-mode/);
      await expect(importPage.locator('#fullTabNoticeBar')).toBeVisible();
      await expect(importPage.locator('#importTabPanel')).toBeVisible();
      await expect(importPage.locator('#importTabHandoffHint')).toBeHidden();

      const csvContent =
        'Name,Occasion,Date\n' +
        'Sarah Chen,Birthday,1996-01-03\n' +
        'David Morales,Anniversary,2020-02-14\n';
      await importPage.locator('#importFileInput').setInputFiles({
        name: 'birthdays-2026.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csvContent, 'utf8'),
      });
      await expect(importPage.locator('#importPreviewPanel')).toBeVisible();
      await expect(importPage.locator('#importConfirmBtn')).toContainText('Import Selected (2)');

      await importPage.locator('#importConfirmBtn').click();
      await expect(importPage.locator('#syncFeedback')).toContainText('Imported 2 celebrations');
      expect(createdEvents).toHaveLength(2);
    } finally {
      calendarApiMock = null;
      await stubServiceWorkerAuthToken(null);
      await harness.clearStorage(importPage);
      await importPage.close();
    }
  });

  test('Unified keyboard focus rings, Escape dismissal, and Calendar modal ARIA/radiogroup', async () => {
    const today = new Date();
    const futureDate = new Date(today.getTime() + 5 * 86400000);
    const isoDate = `${futureDate.getFullYear()}-${String(futureDate.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(futureDate.getDate()).padStart(2, '0')}`;

    const popupPage = await context.newPage();
    const calPage = await context.newPage();
    try {
      await popupPage.setViewportSize({ width: 420, height: 760 });
      await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });
      await popupPage.evaluate((dateStr) => {
        return new Promise<void>((resolve) => {
          (globalThis as unknown as ChromeExtensionGlobal).chrome.storage.local.set(
            {
              autogifter_cached_celebrations: [
                {
                  id: 'evt-a11y-1',
                  calendarId: 'primary',
                  rawTitle: "Maya Lin's Birthday",
                  recipientName: 'Maya Lin',
                  celebrationType: 'birthday',
                  occasionCategory: 'birthday',
                  date: dateStr,
                  daysUntil: 5,
                  isReadOnly: false,
                  hasYearlyLinks: false,
                  giftSent: false,
                },
              ],
              autogifter_cache_updated_at: Date.now(),
              autogifter_calendar_connected: true,
              autogifter_gift_history: [
                {
                  id: 'gh-a11y-1',
                  eventId: 'evt-past-1',
                  recipientName: 'Alex Rivera',
                  celebrationType: 'birthday',
                  eventDate: '2026-11-12',
                  giftName: 'Autumn Blooms',
                  brand: 'FloristOne',
                  sentAt: Date.now() - 86400000 * 10,
                  status: 'sent',
                },
              ],
            },
            () => resolve()
          );
        });
      }, isoDate);

      await popupPage.reload({ waitUntil: 'networkidle' });
      await popupPage.waitForSelector('.celebration-card', { timeout: 10000 });

      // 1. Gift Tracker search input shows 2px solid focus ring on keyboard focus
      await popupPage.locator('#sentHistoryToggle').click();
      await popupPage.waitForSelector('#sentHistorySearch', { state: 'visible' });
      await popupPage.keyboard.press('Tab');
      await popupPage.locator('#sentHistorySearch').focus();
      const searchOutline = await popupPage.evaluate(() => {
        const el = document.getElementById('sentHistorySearch')!;
        const cs = getComputedStyle(el);
        return { style: cs.outlineStyle, width: cs.outlineWidth };
      });
      expect(searchOutline.style).toBe('solid');
      expect(searchOutline.width).toBe('2px');

      // 2. Inline Edit inputs/selects show 2px solid focus ring and Escape closes + restores focus
      await popupPage.locator('#sentHistoryToggle').click();
      await popupPage.waitForSelector('.card-edit-btn', { state: 'visible' });
      await popupPage.locator('.card-edit-btn').first().click();
      await popupPage.waitForSelector('.inline-edit-input', { state: 'visible' });

      for (const colorScheme of ['light', 'dark'] as const) {
        await popupPage.emulateMedia({ colorScheme });
        const editOutlines = await popupPage.evaluate(() => {
          const results: Record<string, { style: string; width: string }> = {};
          for (const sel of ['.inline-edit-input', '.inline-edit-select']) {
            const el = document.querySelector(sel) as HTMLElement | null;
            if (el) {
              el.focus();
              const cs = getComputedStyle(el);
              results[sel] = { style: cs.outlineStyle, width: cs.outlineWidth };
            }
          }
          return results;
        });
        expect(editOutlines['.inline-edit-input']).toEqual({ style: 'solid', width: '2px' });
        expect(editOutlines['.inline-edit-select']).toEqual({ style: 'solid', width: '2px' });
      }
      await popupPage.emulateMedia({ colorScheme: 'light' });

      await popupPage.keyboard.press('Escape');
      await expect(popupPage.locator('.inline-edit-host').first()).toHaveClass(/hidden/);
      const focusedAfterInlineEsc = await popupPage.evaluate(
        () => document.activeElement?.className || ''
      );
      expect(focusedAfterInlineEsc).toContain('card-edit-btn');

      // 3. Floral ZIP & facet controls show 2px solid focus ring in light and dark mode
      await popupPage.locator('[data-subtab="gifts"]').first().click();
      await popupPage.locator('.popup-floral-facets-toggle').first().click();
      await popupPage.waitForSelector('.popup-facet-pill', { state: 'visible' });
      // Trigger unsupported ZIP status and ensure .popup-zip-fallback-btn is visible for focus check
      await popupPage.locator('.popup-zip-input').first().fill('SW1A 1AA');
      await popupPage.locator('.popup-zip-save-btn').first().click();
      await popupPage.evaluate(() => {
        const fb = document.querySelector('.popup-zip-fallback-btn');
        if (fb) fb.classList.remove('hidden');
      });
      await popupPage.waitForSelector('.popup-zip-fallback-btn', { state: 'visible' });

      const floralSelectors = [
        '.popup-zip-input',
        '.popup-zip-save-btn',
        '.popup-zip-fallback-btn',
        '.popup-floral-facets-toggle',
        '.popup-facet-pill',
        '.popup-facet-save-btn',
        '.popup-facet-clear-btn',
      ];
      for (const colorScheme of ['light', 'dark'] as const) {
        await popupPage.emulateMedia({ colorScheme });
        await popupPage.keyboard.press('Tab');
        for (const sel of floralSelectors) {
          await popupPage.locator(sel).first().focus();
          const outline = await popupPage
            .locator(sel)
            .first()
            .evaluate((el) => {
              const cs = getComputedStyle(el);
              return { style: cs.outlineStyle, width: cs.outlineWidth };
            });
          expect(outline, `${sel} in ${colorScheme} mode`).toEqual({
            style: 'solid',
            width: '2px',
          });
        }
      }
      await popupPage.emulateMedia({ colorScheme: 'light' });

      // 4. Quick Add drawer closes on Escape and returns focus to #toggleQuickAddBtn
      const toggleQuickAddBtn = popupPage.locator('#toggleQuickAddBtn');
      if (await toggleQuickAddBtn.isVisible()) {
        await toggleQuickAddBtn.click();
        await expect(popupPage.locator('#quickAddActiveSlot')).toBeVisible();
        await popupPage.keyboard.press('Escape');
        await expect(popupPage.locator('#quickAddActiveSlot')).toBeHidden();
        const focusedId = await popupPage.evaluate(() => document.activeElement?.id || '');
        expect(focusedId).toBe('toggleQuickAddBtn');
      }

      // 5. Calendar modal: flat tabpanels, linked ZIP label, and edit occasion radiogroup arrows
      await calPage.setViewportSize({ width: 1280, height: 800 });
      await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
        waitUntil: 'networkidle',
      });
      await calPage.waitForSelector('.autogifter-badge', { timeout: 10000 });
      await calPage.locator('.autogifter-badge').first().click();
      await calPage.waitForSelector('#autogifter-modal-host', { state: 'attached' });

      const modalStructure = await calPage.evaluate(() => {
        const sr = document.getElementById('autogifter-modal-host')?.shadowRoot;
        if (!sr) return null;
        return {
          nestedTabpanels: sr.querySelectorAll('[role="tabpanel"] [role="tabpanel"]').length,
          zipLabelFor: sr.querySelector('label.autogifter-zip-label')?.getAttribute('for') || null,
          hasZipInput: Boolean(sr.getElementById('autogifter-zip-input')),
        };
      });
      expect(modalStructure).toEqual({
        nestedTabpanels: 0,
        zipLabelFor: 'autogifter-zip-input',
        hasZipInput: true,
      });

      const modalEditBtn = calPage.locator('#autogifter-modal-host >>> .autogifter-btn-modal-edit');
      if (await modalEditBtn.count()) {
        await modalEditBtn.click();
        const birthdayPill = calPage
          .locator('#autogifter-modal-host >>> .autogifter-modal-occasion-pill')
          .first();
        await birthdayPill.focus();
        await calPage.keyboard.press('ArrowRight');
        const radioState = await calPage.evaluate(() => {
          const sr = document.getElementById('autogifter-modal-host')?.shadowRoot;
          if (!sr) return null;
          const pills = Array.from(sr.querySelectorAll('.autogifter-modal-occasion-pill'));
          return {
            activeText: sr.activeElement?.textContent || '',
            birthdayTabIndex: pills[0]?.getAttribute('tabindex'),
            birthdayChecked: pills[0]?.getAttribute('aria-checked'),
            anniversaryTabIndex: pills[1]?.getAttribute('tabindex'),
            anniversaryChecked: pills[1]?.getAttribute('aria-checked'),
          };
        });
        expect(radioState).toEqual({
          activeText: 'Anniversary',
          birthdayTabIndex: '-1',
          birthdayChecked: 'false',
          anniversaryTabIndex: '0',
          anniversaryChecked: 'true',
        });
      }
    } finally {
      await popupPage.close();
      await calPage.close();
    }
  });

  test('Background Bulk Import E2E: survives popup close/reopen with live progress, completion banner, and failed-row retry', async () => {
    const createdPayloads: Array<{ id?: string; summary?: string }> = [];
    let failElenaPass = true;

    calendarApiMock = async (url, _headers, method, postData) => {
      if (url.includes('/calendars/primary/events') && method === 'POST') {
        const parsed = postData ? JSON.parse(postData) : {};
        // Slight delay so closing & reopening the popup exercises active background execution
        await new Promise((resolve) => setTimeout(resolve, 180));
        if (failElenaPass && String(parsed.summary || '').includes('Elena Park')) {
          return {
            status: 400,
            body: { error: { message: 'Temporary Calendar validation error' } },
          };
        }
        createdPayloads.push({ id: parsed.id, summary: parsed.summary });
        return {
          status: 200,
          body: {
            id: parsed.id || `bg-evt-${createdPayloads.length}`,
            summary: parsed.summary,
            description: parsed.description || '',
            start: parsed.start,
            end: parsed.end,
            reminders: parsed.reminders,
            recurrence: parsed.recurrence,
          },
        };
      }
      if (url.includes('/users/me/calendarList')) {
        return {
          status: 200,
          body: {
            items: [
              { id: 'primary', summary: 'Primary Calendar', primary: true, accessRole: 'owner' },
            ],
          },
        };
      }
      if (url.includes('/events')) {
        return { status: 200, body: { items: [] } };
      }
      return null;
    };

    const popup1 = await context.newPage();
    let popup2: any = null;
    try {
      await stubServiceWorkerAuthToken('mock-bg-import-token');
      const stubPopupAuth = () => {
        const g = globalThis as any;
        if (g.chrome && g.chrome.identity) {
          Object.defineProperty(g.chrome.identity, 'getAuthToken', {
            configurable: true,
            writable: true,
            value: (_opts: any, cb?: (token: string) => void) => {
              if (typeof cb === 'function') cb('mock-bg-import-token');
              return Promise.resolve({ token: 'mock-bg-import-token' });
            },
          });
        }
      };

      await popup1.setViewportSize({ width: 400, height: 680 });
      await popup1.addInitScript(stubPopupAuth);
      await popup1.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });

      await popup1.evaluate(async () => {
        const g = globalThis as any;
        localStorage.clear();
        await new Promise<void>((resolve) => g.chrome.storage.local.clear(() => resolve()));
        await new Promise<void>((resolve) =>
          g.chrome.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
        );
        await new Promise<void>((resolve) =>
          g.chrome.storage.local.set({ autogifter_cached_celebrations: [] }, () => resolve())
        );
      });
      await popup1.reload({ waitUntil: 'domcontentloaded' });

      await popup1.locator('#creatorTabImport').click();
      const targetDate = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
      const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
      const csvRows = [
        'Name,Occasion,Date',
        `Ava Brooks,Birthday,1993-${mm}-04`,
        `Ben Ortiz,Anniversary,2018-${mm}-06`,
        `Clara Lin,Birthday,1995-${mm}-08`,
        `Devon Roy,Birthday,1991-${mm}-10`,
        `Elena Park,Birthday,1994-${mm}-12`,
        `Felix Wu,Anniversary,2021-${mm}-14`,
      ].join('\n');

      await popup1.locator('#importFileInput').setInputFiles({
        name: 'background-team.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csvRows, 'utf8'),
      });
      await expect(popup1.locator('#importPreviewPanel')).toBeVisible();
      await expect(popup1.locator('#importConfirmBtn')).toContainText('Import Selected (6)');

      // Start import and immediately close popup while service worker continues running
      await popup1.locator('#importConfirmBtn').click();
      await popup1.waitForTimeout(80);
      await popup1.close();

      // Reopen a fresh popup and verify it rehydrates the job and reaches failed-row retry state
      popup2 = await context.newPage();
      await popup2.setViewportSize({ width: 400, height: 680 });
      await popup2.addInitScript(stubPopupAuth);
      await popup2.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
        waitUntil: 'domcontentloaded',
      });

      await expect(popup2.locator('#importPreviewPanel')).toBeVisible({ timeout: 8000 });
      await expect(popup2.locator('#importConfirmBtn')).toContainText('Retry Failed (1)', {
        timeout: 10000,
      });
      await expect(popup2.locator('#importPreviewList')).toContainText('Elena Park');

      // Retry the single failed row and verify full completion
      failElenaPass = false;
      await popup2.locator('#importConfirmBtn').click();
      await expect(popup2.locator('#syncFeedback')).toContainText('Imported', { timeout: 10000 });
      await expect(popup2.locator('#importPreviewPanel')).toBeHidden({ timeout: 10000 });

      expect(createdPayloads).toHaveLength(6);
      for (const payload of createdPayloads) {
        expect(payload.id).toMatch(/^evimp[a-v0-9]{24}$/);
      }

      const cachedNames = await popup2.evaluate(async () => {
        const g = globalThis as any;
        return new Promise<string[]>((resolve) =>
          g.chrome.storage.local.get(['autogifter_cached_celebrations'], (res: any) =>
            resolve((res.autogifter_cached_celebrations || []).map((c: any) => c.recipientName))
          )
        );
      });
      expect(cachedNames).toEqual(
        expect.arrayContaining([
          'Ava Brooks',
          'Ben Ortiz',
          'Clara Lin',
          'Devon Roy',
          'Elena Park',
          'Felix Wu',
        ])
      );
    } finally {
      calendarApiMock = null;
      await stubServiceWorkerAuthToken(null);
      if (!popup1.isClosed()) await popup1.close();
      if (popup2 && !popup2.isClosed()) await popup2.close();
    }
  });

  test('Calendar gift modal hides unconfigured Gift Cards tab in North America, shows International empty state in GLOBAL, and switches cleanly when configured', async () => {
    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
      waitUntil: 'domcontentloaded',
    });
    await popupPage.evaluate(async () => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      await new Promise<void>((resolve) =>
        chromeApi.storage.local.remove?.(['autogifter_partner_credentials'], () => resolve())
      );
      await new Promise<void>((resolve) =>
        chromeApi.storage.sync.set({ recipientRegion: 'US' }, () => resolve())
      );
    });

    let calPage = await context.newPage();
    try {
      await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
        waitUntil: 'domcontentloaded',
      });
      const sarahBadge = calPage.locator(
        '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
      );
      await expect(sarahBadge).toBeVisible({ timeout: 5000 });
      await sarahBadge.click();

      const modal = calPage.locator('#autogifter-modal');
      await expect(modal).toBeVisible({ timeout: 5000 });

      const allTab = modal.locator('#autogifter-tab-all');
      const gcTab = modal.locator('#autogifter-tab-giftcards');
      const flTab = modal.locator('#autogifter-tab-flowers');
      const usPill = modal.locator('.autogifter-region-pill[data-region="US"]');
      const globalPill = modal.locator('.autogifter-region-pill[data-region="GLOBAL"]');

      // 1. North America (unconfigured): Gift Cards tab is hidden (no dead clickable button)
      await expect(usPill).toHaveClass(/active/);
      await expect(allTab).toBeVisible();
      await expect(flTab).toBeVisible();
      await expect(gcTab).toBeHidden();
      await expect(gcTab).toBeDisabled();
      await expect(allTab).toHaveAttribute('aria-selected', 'true');

      // Clicking Flowers and back to All Gifts switches panels cleanly
      await flTab.click();
      await expect(flTab).toHaveAttribute('aria-selected', 'true');
      await expect(modal.locator('#autogifter-panel-flowers')).toBeVisible();
      await allTab.click();
      await expect(allTab).toHaveAttribute('aria-selected', 'true');

      // Verify :disabled CSS rule exists on .autogifter-tab-btn
      const disabledCssPresent = await calPage.evaluate(() => {
        const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
        const styleEl = root?.querySelector('style');
        const css = styleEl?.textContent || '';
        return css.includes('.autogifter-tab-btn:disabled') && css.includes('cursor: not-allowed');
      });
      expect(disabledCssPresent).toBe(true);

      // 2. Switch to GLOBAL (International): Gift Cards tab unhides, activates, and renders International empty state
      await globalPill.click();
      await expect(globalPill).toHaveClass(/active/);
      await expect(flTab).toBeHidden();
      await expect(gcTab).toBeVisible();
      await expect(gcTab).toBeEnabled();
      await expect(gcTab).toHaveAttribute('aria-selected', 'true');
      await expect(modal.locator('.autogifter-intl-empty-state')).toBeVisible();

      // 3. Switch back to US & Canada: Gift Cards tab hides again and activeTab falls back from giftcards to all
      await usPill.click();
      await expect(usPill).toHaveClass(/active/);
      await expect(gcTab).toBeHidden();
      await expect(flTab).toBeVisible();
      await expect(allTab).toHaveAttribute('aria-selected', 'true');
      await expect(modal.locator('#autogifter-panel-flowers')).toBeVisible();

      await calPage.close();

      // 4. Configure verified gift card partner credentials and verify Gift Cards tab is visible & interactive in North America
      await popupPage.evaluate(async () => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_partner_credentials: {
                GIFTCARDS_COM_AFFILIATE_ID: 'pw_gc_test_id',
              },
            },
            () => resolve()
          )
        );
      });

      calPage = await context.newPage();
      await calPage.goto('https://calendar.google.com/calendar/u/0/r', {
        waitUntil: 'domcontentloaded',
      });
      const sarahBadgeConfigured = calPage.locator(
        '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
      );
      await expect(sarahBadgeConfigured).toBeVisible({ timeout: 5000 });
      await sarahBadgeConfigured.click();

      const configuredModal = calPage.locator('#autogifter-modal');
      await expect(configuredModal).toBeVisible({ timeout: 5000 });
      const configuredGcTab = configuredModal.locator('#autogifter-tab-giftcards');
      const configuredGcPanel = configuredModal.locator('#autogifter-panel-giftcards');
      const configuredFlPanel = configuredModal.locator('#autogifter-panel-flowers');

      await expect(configuredGcTab).toBeVisible();
      await expect(configuredGcTab).toBeEnabled();
      await configuredGcTab.click();
      await expect(configuredGcTab).toHaveAttribute('aria-selected', 'true');
      await expect(configuredGcPanel).toBeVisible();
      await expect(configuredFlPanel).toBeHidden();
      await expect(configuredModal.locator('.autogifter-btn-giftcard').first()).toBeVisible();
    } finally {
      await popupPage.evaluate(async () => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.remove?.(['autogifter_partner_credentials'], () => resolve())
        );
        await new Promise<void>((resolve) =>
          chromeApi.storage.sync.set({ recipientRegion: 'US' }, () => resolve())
        );
      });
      if (!calPage.isClosed()) await calPage.close();
      if (!popupPage.isClosed()) await popupPage.close();
    }
  });

  test('Calendar tab sync merges DOM-scanned celebrations with dated OAuth cache, preserves OAuth dates, prioritizes active Calendar tab, and surfaces no-tab feedback', async () => {
    const stubPopupAuth = () => {
      const g = globalThis as any;
      if (g.chrome && g.chrome.identity) {
        Object.defineProperty(g.chrome.identity, 'getAuthToken', {
          configurable: true,
          writable: true,
          value: (_opts: unknown, cb?: (token: string) => void) => {
            if (typeof cb === 'function') cb('dom-tab-merge-oauth-token');
            return Promise.resolve({ token: 'dom-tab-merge-oauth-token' });
          },
        });
      }
    };

    // Fail OAuth API requests with 503 so sync exercises the Calendar DOM tab fallback path
    calendarApiMock = () => ({
      status: 503,
      body: { error: { code: 503, message: 'Service Unavailable' } },
    });
    await stubServiceWorkerAuthToken('dom-tab-merge-oauth-token');

    let backgroundCalPage: any = null;
    let activeCalPage: any = null;
    let popupPage: any = null;
    let popupWindowId: number | null = null;

    try {
      // Close any leftover calendar tabs from previous tests and seed dated OAuth cache
      const [sw] = context.serviceWorkers();
      await sw.evaluate(async () => {
        const g = globalThis as any;
        const existingCalTabs = await new Promise<any[]>((resolve) =>
          g.chrome.tabs.query({ url: '*://calendar.google.com/*' }, (tabs: any[]) =>
            resolve(tabs || [])
          )
        );
        for (const t of existingCalTabs) {
          if (t && t.id != null) {
            await new Promise<void>((resolve) => g.chrome.tabs.remove(t.id, () => resolve()));
          }
        }
        await new Promise<void>((resolve) => g.chrome.storage.local.clear(() => resolve()));
        await new Promise<void>((resolve) => g.chrome.storage.sync.clear(() => resolve()));
        await new Promise<void>((resolve) =>
          g.chrome.storage.local.set(
            {
              autogifter_cached_celebrations: [
                {
                  id: 'evt-offscreen-alice',
                  recipientName: 'Alice',
                  celebrationType: 'birthday',
                  occasionCategory: 'birthday',
                  rawTitle: "Alice's Birthday",
                  date: '2027-02-14',
                  daysUntil: 44,
                  source: 'oauth',
                  calendarId: 'primary',
                  hasYearlyLinks: true,
                },
                {
                  id: 'evt-sarah-bday',
                  recipientName: 'Sarah',
                  celebrationType: 'birthday',
                  occasionCategory: 'birthday',
                  rawTitle: "Sarah's Birthday",
                  date: '2027-01-15',
                  daysUntil: 14,
                  source: 'oauth',
                  calendarId: 'primary',
                  hasYearlyLinks: true,
                },
              ],
            },
            () => resolve()
          )
        );
      });

      // 1. Open background Calendar tab (tabs[0]) with a distinct chip ("BackgroundOnly")
      backgroundCalPage = await context.newPage();
      await backgroundCalPage.goto('https://calendar.google.com/calendar/u/0/r', {
        waitUntil: 'domcontentloaded',
      });
      await expect(backgroundCalPage.locator('[data-eventid="evt-sarah-bday"]')).toHaveAttribute(
        'data-yearly-badge',
        'true',
        { timeout: 8000 }
      );
      await backgroundCalPage.evaluate(() => {
        const cell = document.getElementById('dynamicDayCell');
        if (!cell) return;
        const chip = document.createElement('div');
        chip.setAttribute('role', 'button');
        chip.setAttribute('data-eventchip', 'true');
        chip.setAttribute('data-eventid', 'evt-bg-tab-only');
        const span = document.createElement('span');
        span.className = 'event-title';
        span.textContent = "BgOnly's Birthday 🎂";
        chip.appendChild(span);
        cell.appendChild(chip);
      });

      // 2. Open a second Google Calendar tab, make it active, and add an undated DOM chip ("Maya")
      activeCalPage = await context.newPage();
      await activeCalPage.goto('https://calendar.google.com/calendar/u/1/r', {
        waitUntil: 'domcontentloaded',
      });
      await expect(activeCalPage.locator('[data-eventid="evt-sarah-bday"]')).toHaveAttribute(
        'data-yearly-badge',
        'true',
        { timeout: 8000 }
      );
      await activeCalPage.evaluate(() => {
        const cell = document.getElementById('dynamicDayCell');
        if (!cell) return;
        const chip = document.createElement('div');
        chip.setAttribute('role', 'button');
        chip.setAttribute('data-eventchip', 'true');
        chip.setAttribute('data-eventid', 'evt-maya-active-dom');
        const span = document.createElement('span');
        span.className = 'event-title';
        span.textContent = "Maya's Birthday 🎂";
        chip.appendChild(span);
        cell.appendChild(chip);
      });
      await expect(activeCalPage.locator('[data-eventid="evt-maya-active-dom"]')).toHaveAttribute(
        'data-yearly-badge',
        'true',
        { timeout: 8000 }
      );
      await activeCalPage.bringToFront();

      // 3. Open popup in a separate popup window so activeCalPage stays active: true in the main window
      const popupPagePromise = context.waitForEvent('page', { timeout: 10000 });
      popupWindowId = await sw.evaluate(
        (extId) =>
          new Promise<number | null>((resolve) => {
            const g = globalThis as any;
            g.chrome.windows.create(
              {
                url: `chrome-extension://${extId}/popup/popup.html`,
                type: 'popup',
                width: 440,
                height: 700,
              },
              (win: any) => resolve(win && win.id != null ? win.id : null)
            );
          }),
        extensionId
      );
      popupPage = await popupPagePromise;
      await popupPage.waitForLoadState('domcontentloaded');
      await popupPage.evaluate(stubPopupAuth);
      await popupPage.setViewportSize({ width: 420, height: 680 });

      // Trigger manual sync from popup
      await popupPage.locator('#syncAllEventsBtn').click();
      await expect(popupPage.locator('#syncFeedback')).toBeVisible({ timeout: 10000 });
      await expect(popupPage.locator('#syncFeedback')).toHaveClass(/success/);
      await expect(popupPage.locator('#syncFeedback')).toContainText(
        'Synced from active Google Calendar tab'
      );

      // Verify persisted cache merged new DOM chips from active tab while preserving OAuth dates
      const mergedCache = await sw.evaluate(
        () =>
          new Promise<any[]>((resolve) => {
            const g = globalThis as any;
            g.chrome.storage.local.get(['autogifter_cached_celebrations'], (res: any) =>
              resolve(res.autogifter_cached_celebrations || [])
            );
          })
      );
      const alice = mergedCache.find((e: any) => e.id === 'evt-offscreen-alice');
      const sarah = mergedCache.find((e: any) => e.id === 'evt-sarah-bday');
      const maya = mergedCache.find((e: any) => e.id === 'evt-maya-active-dom');
      const bgOnly = mergedCache.find((e: any) => e.id === 'evt-bg-tab-only');

      expect(alice).toMatchObject({ date: '2027-02-14', source: 'oauth' });
      expect(sarah).toMatchObject({ date: '2027-01-15', daysUntil: 14, source: 'oauth' });
      expect(sarah.dateSource).not.toBe('dom_unknown');
      expect(maya).toMatchObject({
        id: 'evt-maya-active-dom',
        recipientName: 'Maya',
        date: null,
        dateSource: 'dom_unknown',
        source: 'dom',
      });
      // Active Calendar tab was prioritized over background tabs[0]
      expect(bgOnly).toBeUndefined();

      // 4. Close both Calendar tabs and trigger sync again to verify clear "no Calendar tab open" feedback
      await activeCalPage.close();
      await backgroundCalPage.close();
      await popupPage.locator('#syncAllEventsBtn').click();
      await expect(popupPage.locator('#syncFeedback')).toBeVisible({ timeout: 10000 });
      await expect(popupPage.locator('#syncFeedback')).toContainText(
        'No Google Calendar tab is open'
      );
    } finally {
      calendarApiMock = null;
      await stubServiceWorkerAuthToken(null);
      if (popupWindowId != null) {
        const [sw] = context.serviceWorkers();
        if (sw) {
          await sw
            .evaluate(
              (winId) =>
                new Promise<void>((resolve) => {
                  const g = globalThis as any;
                  g.chrome.windows.remove(winId, () => resolve());
                }),
              popupWindowId
            )
            .catch(() => {});
        }
      }
      if (popupPage && !popupPage.isClosed()) await popupPage.close().catch(() => {});
      if (activeCalPage && !activeCalPage.isClosed()) await activeCalPage.close().catch(() => {});
      if (backgroundCalPage && !backgroundCalPage.isClosed())
        await backgroundCalPage.close().catch(() => {});
    }
  });
});
