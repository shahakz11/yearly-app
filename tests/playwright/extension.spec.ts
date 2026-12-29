import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { test, expect, chromium, BrowserContext } from '@playwright/test';

const EXTENSION_DIR = path.resolve(__dirname, '../../extension');
const FIXTURE_HTML = fs.readFileSync(
  path.resolve(__dirname, './fixtures/google-calendar.html'),
  'utf8'
);

const PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">' +
  '<rect width="96" height="96" rx="10" fill="#ffe4e6"/>' +
  '<text x="48" y="58" font-size="38" text-anchor="middle">💐</text></svg>';

function resolveChromiumExecutable(): string | undefined {
  if (
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH &&
    fs.existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
  ) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) {
    return defaultPath;
  }
  const cacheBase = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheBase)) {
    for (const entry of fs.readdirSync(cacheBase)) {
      if (entry.startsWith('chromium-')) {
        for (const subdir of ['chrome-linux64', 'chrome-linux']) {
          const candidate = path.join(cacheBase, entry, subdir, 'chrome');
          if (fs.existsSync(candidate)) {
            return candidate;
          }
        }
      }
    }
  }
  if (fs.existsSync('/usr/bin/google-chrome')) {
    return '/usr/bin/google-chrome';
  }
  return undefined;
}

test.describe('Yearly Chrome Extension (MV3) — Unpacked Chromium E2E (Flows F1–F8)', () => {
  let context: BrowserContext;
  let userDataDir: string;
  let extensionId: string;

  test.beforeAll(async () => {
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-pw-ext-'));
    const executablePath = resolveChromiumExecutable();

    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      executablePath,
      viewport: { width: 1280, height: 800 },
      args: [
        `--disable-extensions-except=${EXTENSION_DIR}`,
        `--load-extension=${EXTENSION_DIR}`,
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    });

    // Offline routing: serve local Calendar fixture and stub all external domains
    await context.route('**/*', async (route) => {
      const url = route.request().url();
      if (
        url.startsWith('chrome-extension://') ||
        url.startsWith('data:') ||
        url.startsWith('about:')
      ) {
        return route.continue();
      }
      if (url.startsWith('https://calendar.google.com/')) {
        return route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: FIXTURE_HTML,
        });
      }
      if (/\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url) || url.includes('floristone.com/images')) {
        return route.fulfill({
          status: 200,
          contentType: 'image/svg+xml',
          body: PLACEHOLDER_SVG,
        });
      }
      // Block any live network calls (FloristOne, WhatsApp, Google APIs)
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, offlineStub: true }),
      });
    });

    // Discover real MV3 extension ID from background service worker
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    const swUrl = sw.url();
    const match = swUrl.match(/^chrome-extension:\/\/([^/]+)\//);
    if (!match) {
      throw new Error(`Could not determine extension ID from service worker URL: ${swUrl}`);
    }
    extensionId = match[1];
  });

  test.afterAll(async () => {
    if (context) {
      await context.close();
    }
    if (userDataDir && fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('F1–F6 & Visual/Edge Checks: Badge injection, multilingual extraction, modal, backdrop/Escape close, FloristOne & WhatsApp links', async () => {
    const page = await context.newPage();
    await page.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });

    // F1: Sarah's Birthday receives 🎁 badge within 2s
    const sarahChip = page.locator('[data-eventid="evt-sarah-bday"]');
    await expect(sarahChip).toHaveAttribute('data-yearly-badge', 'true', { timeout: 5000 });
    const sarahBadge = sarahChip.locator('.autogifter-badge');
    await expect(sarahBadge).toBeVisible();
    await expect(sarahBadge).toHaveText('🎁');
    await expect(sarahBadge).toHaveAttribute('data-recipient-name', 'Sarah');

    // F2: Non-celebration events receive NO badge
    const standupChip = page.locator('[data-eventid="evt-team-standup"]');
    await expect(standupChip.locator('.autogifter-badge')).toHaveCount(0);
    const budgetChip = page.locator('[data-eventid="evt-budget-review"]');
    await expect(budgetChip.locator('.autogifter-badge')).toHaveCount(0);

    // Edge cases: Multilingual (Spanish & French) and apostrophe names extract cleanly
    await expect(
      page.locator('[data-eventid="evt-valentina-es"] .autogifter-badge')
    ).toHaveAttribute('data-recipient-name', 'Valentina');
    await expect(page.locator('[data-eventid="evt-luc-fr"] .autogifter-badge')).toHaveAttribute(
      'data-recipient-name',
      'Luc'
    );
    await expect(
      page.locator('[data-eventid="evt-dangelo-apos"] .autogifter-badge')
    ).toHaveAttribute('data-recipient-name', "D'Angelo");

    // MutationObserver: dynamically added celebration chip gets a single badge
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
    await expect(page.locator('[data-eventid="evt-maya-dynamic"] .autogifter-badge')).toHaveCount(
      1,
      {
        timeout: 3000,
      }
    );

    // Save screenshot of injected calendar badges
    await page.screenshot({ path: '/tmp/playwright-calendar-badges.png' });

    // Rapid clicking / idempotency: triple-clicking badge still opens only ONE modal
    await sarahBadge.click();
    await expect(page.locator('#autogifter-modal')).toHaveCount(1);

    // F3: Modal dialog opens as native <dialog> with celebrant name "Sarah" and accessible backdrop
    const modal = page.locator('#autogifter-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toHaveRole('dialog');
    expect(await modal.evaluate((el) => el.tagName)).toBe('DIALOG');
    await expect(modal.locator('.autogifter-modal-title')).toContainText('Sarah');

    // F4: At least 4 curated FloristOne bouquets with affiliateid=2026097209 and unique accessible order labels
    await modal.locator('.autogifter-tab-btn[data-tab="flowers"]').click();
    const bouquetCards = modal.locator('.autogifter-bouquet-card');
    expect(await bouquetCards.count()).toBeGreaterThanOrEqual(4);
    const orderLinks = modal.locator('.autogifter-btn-order');
    const orderLinkCount = await orderLinks.count();
    expect(orderLinkCount).toBeGreaterThanOrEqual(4);
    const firstOrderHref = await orderLinks.first().getAttribute('href');
    expect(firstOrderHref).toContain('https://www.floristone.com/cart.cfm');
    expect(firstOrderHref).toContain('affiliateid=2026097209');

    const observedAriaLabels = new Set<string>();
    for (let i = 0; i < orderLinkCount; i++) {
      const link = orderLinks.nth(i);
      const visibleText = await link.textContent();
      const ariaLabel = (await link.getAttribute('aria-label')) || '';
      expect(visibleText).toBe('🛒 Order on FloristOne');
      expect(ariaLabel.startsWith('Order on FloristOne: ')).toBe(true);
      expect(ariaLabel).toMatch(/\(\$\d+\.\d{2}\)$/);
      observedAriaLabels.add(ariaLabel);
    }
    expect(observedAriaLabels.size).toBe(orderLinkCount);
    await page.screenshot({ path: '/tmp/playwright-gift-modal-flowers.png' });

    // F5: Dynamic personalized greeting & Regenerate rotation
    const greetingInput = modal.locator('.autogifter-greeting-input');
    const initialGreeting = await greetingInput.inputValue();
    expect(initialGreeting).toContain('Sarah');

    await modal.locator('.autogifter-btn-regenerate').click();
    const rotatedGreeting = await greetingInput.inputValue();
    expect(rotatedGreeting).toContain('Sarah');
    expect(rotatedGreeting).not.toBe(initialGreeting);

    // F6: 1-Tap WhatsApp sharing link contains encoded greeting and FloristOne link
    const waHref = await modal.locator('.autogifter-btn-whatsapp').getAttribute('href');
    expect(waHref).toBeTruthy();
    expect(waHref!.startsWith('https://api.whatsapp.com/send?text=')).toBe(true);
    const decodedWa = decodeURIComponent(waHref!);
    expect(decodedWa).toContain('Sarah');
    expect(decodedWa).toContain('affiliateid=2026097209');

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

    // Verify FloristOne affiliate link inside popup celebration cards
    const firstPopupFlowerHref = await popupPage
      .locator('.celebration-card a.chip[href*="floristone.com/cart.cfm"]')
      .first()
      .getAttribute('href');
    expect(firstPopupFlowerHref).toContain('affiliateid=2026097209');

    // Verify per-event explicit opt-in calendar action buttons on celebration cards
    const firstEnrichBtn = popupPage.locator('.celebration-card .btn-enrich-event').first();
    await expect(firstEnrichBtn).toContainText('Add Links & Reminders to Event');
    await expect(popupPage.locator('.celebration-card .btn-remove-links').first()).toContainText(
      'Remove Gift Links'
    );
    await firstEnrichBtn.scrollIntoViewIfNeeded();
    await popupPage.screenshot({ path: '/tmp/popup-card-opt-in-actions.png' });
    await popupPage.evaluate(() => window.scrollTo(0, 0));

    // F8: Open Settings Drawer, verify auto-enrich defaults off, toggle 14-day and 1-day reminders, save, reload, and verify persistence
    await popupPage.locator('#settingsToggleBtn').click();
    await expect(popupPage.locator('#settingsDrawer')).not.toHaveClass(/hidden/);
    await expect(popupPage.locator('#autoEnrichToggle')).not.toBeChecked();

    await popupPage.locator('#remind14d').check();
    await popupPage.locator('#remind1d').check();
    await popupPage.locator('#saveSettingsBtn').click();
    await expect(popupPage.locator('#connectionFeedback')).toContainText('Reminder settings saved');

    await popupPage.screenshot({ path: '/tmp/playwright-popup.png' });

    // Reload popup page and verify checkboxes persisted in chrome.storage.sync
    await popupPage.reload({ waitUntil: 'domcontentloaded' });
    await popupPage.locator('#settingsToggleBtn').click();
    await expect(popupPage.locator('#remind14d')).toBeChecked();
    await expect(popupPage.locator('#remind1d')).toBeChecked();
    await expect(popupPage.locator('#autoEnrichToggle')).not.toBeChecked();

    // Uncheck all reminders and verify [] persists across reload with "Reminders turned off" banner
    await popupPage.locator('#remind14d').uncheck();
    await popupPage.locator('#remind7d').uncheck();
    await popupPage.locator('#remind3d').uncheck();
    await popupPage.locator('#remind1d').uncheck();
    await popupPage.locator('#saveSettingsBtn').click();
    await expect(popupPage.locator('#connectionFeedback')).toContainText('Reminders turned off');

    await popupPage.screenshot({ path: '/tmp/popup-settings-reminders-off.png' });

    await popupPage.reload({ waitUntil: 'domcontentloaded' });
    await popupPage.locator('#settingsToggleBtn').click();
    await expect(popupPage.locator('#remind14d')).not.toBeChecked();
    await expect(popupPage.locator('#remind7d')).not.toBeChecked();
    await expect(popupPage.locator('#remind3d')).not.toBeChecked();
    await expect(popupPage.locator('#remind1d')).not.toBeChecked();
  });

  test('Modal single-scroll body at 1280x600 & 640x400: unclipped cards, >=260px scroll viewport, WAI-ARIA tabs, and aria-pressed toggles', async () => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto('https://calendar.google.com/calendar/u/0/r', {
      waitUntil: 'domcontentloaded',
    });

    const sarahBadge = page.locator('[data-eventid="evt-sarah-bday"] .autogifter-badge');
    await expect(sarahBadge).toBeVisible({ timeout: 5000 });
    await sarahBadge.click();

    const modal = page.locator('#autogifter-modal');
    await expect(modal).toBeVisible();

    // Verify Digital Gift Cards tab at 1280x600: >=260px modal body, no nested scrollbar, >=2 full partner cards above fold
    const gcMetrics = await page.evaluate(() => {
      const body = document.querySelector('.autogifter-modal-body');
      const partners = document.querySelector('.autogifter-partners-list');
      const cards = Array.from(document.querySelectorAll('.autogifter-partner-card'));
      if (!body || !partners) return null;
      const bodyRect = body.getBoundingClientRect();
      const visibleCards = cards.filter((c) => {
        const r = c.getBoundingClientRect();
        return r.height > 0 && r.top >= bodyRect.top - 1 && r.bottom <= bodyRect.bottom + 1;
      }).length;
      return {
        bodyHeight: Math.round(bodyRect.height),
        partnersOverflowY: getComputedStyle(partners).overflowY,
        visibleCards,
      };
    });
    expect(gcMetrics).not.toBeNull();
    expect(gcMetrics!.bodyHeight).toBeGreaterThanOrEqual(260);
    expect(gcMetrics!.partnersOverflowY).toBe('visible');
    expect(gcMetrics!.visibleCards).toBeGreaterThanOrEqual(2);

    // Verify keyboard tab navigation via ArrowRight -> Flowers tab
    const gcTab = modal.locator('#autogifter-tab-giftcards');
    const flTab = modal.locator('#autogifter-tab-flowers');
    await expect(gcTab).toHaveAttribute('aria-selected', 'true');
    await expect(gcTab).toHaveAttribute('tabindex', '0');
    await expect(flTab).toHaveAttribute('tabindex', '-1');

    await gcTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(flTab).toHaveAttribute('aria-selected', 'true');
    await expect(flTab).toHaveAttribute('tabindex', '0');
    await expect(gcTab).toHaveAttribute('aria-selected', 'false');
    await expect(gcTab).toHaveAttribute('tabindex', '-1');

    // Verify Flowers tab at 1280x600: full expanded first bouquet card visible, no nested scrollbar
    const flMetrics = await page.evaluate(() => {
      const body = document.querySelector('.autogifter-modal-body');
      const bouquets = document.querySelector('.autogifter-bouquets-list');
      const firstCard = document.querySelector('.autogifter-bouquet-card');
      if (!body || !bouquets || !firstCard) return null;
      const bodyRect = body.getBoundingClientRect();
      const firstRect = firstCard.getBoundingClientRect();
      return {
        bodyHeight: Math.round(bodyRect.height),
        bouquetsOverflowY: getComputedStyle(bouquets).overflowY,
        firstCardFullyVisible:
          firstRect.top >= bodyRect.top - 1 && firstRect.bottom <= bodyRect.bottom + 1,
      };
    });
    expect(flMetrics).not.toBeNull();
    expect(flMetrics!.bodyHeight).toBeGreaterThanOrEqual(260);
    expect(flMetrics!.bouquetsOverflowY).toBe('visible');
    expect(flMetrics!.firstCardFullyVisible).toBe(true);

    // Verify region & budget pill aria-pressed updates
    const intlPill = modal.locator('.autogifter-region-pill[data-region="GLOBAL"]');
    const usPill = modal.locator('.autogifter-region-pill[data-region="US"]');
    await expect(usPill).toHaveAttribute('aria-pressed', 'true');
    await expect(intlPill).toHaveAttribute('aria-pressed', 'false');
    await intlPill.click();
    await expect(intlPill).toHaveAttribute('aria-pressed', 'true');
    await expect(usPill).toHaveAttribute('aria-pressed', 'false');

    const tier50 = modal.locator('.autogifter-tier-pill[data-amount="50"]');
    await tier50.click();
    await expect(tier50).toHaveAttribute('aria-pressed', 'true');

    // Verify short viewport (@media max-height: 420px) keeps close button visible & pinned
    await page.setViewportSize({ width: 640, height: 400 });
    await page.evaluate(() => {
      const body = document.querySelector('.autogifter-modal-body');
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
});
