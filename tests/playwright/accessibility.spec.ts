import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, chromium, BrowserContext, Page } from '@playwright/test';

interface ChromeStorageArea {
  clear(callback: () => void): void;
  set(items: Record<string, unknown>, callback: () => void): void;
}

interface ChromeIdentityApi {
  getAuthToken: (
    opts: Record<string, unknown>,
    cb?: (token: string) => void
  ) => Promise<{ token: string }>;
}

interface ChromeExtensionGlobal {
  chrome: {
    identity?: ChromeIdentityApi;
    storage: {
      local: ChromeStorageArea;
      sync: ChromeStorageArea;
    };
  };
}

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const EXTENSION_DIR = path.resolve(__dirname, '../../extension');
const DOCS_DIR = path.resolve(__dirname, '../../docs');
const BUILD_DOCS_CSS_SCRIPT = path.resolve(__dirname, '../../scripts/build-docs-css.mjs');
const FIXTURE_HTML = fs.readFileSync(
  path.resolve(__dirname, './fixtures/google-calendar.html'),
  'utf8'
);

const PLACEHOLDER_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">' +
  '<rect width="96" height="96" rx="10" fill="#ffe4e6"/>' +
  '<text x="48" y="58" font-size="38" text-anchor="middle">💐</text></svg>';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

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

function startStaticDocsServer(rootDir: string): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const resolvedPath = path.resolve(rootDir, '.' + cleanPath);
      if (!resolvedPath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      let filePath = resolvedPath;
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind local docs HTTP server'));
        return;
      }
      resolve({ server, port: addr.port });
    });
  });
}

async function expectZeroWcagViolations(page: Page, contextLabel: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const formatted = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    description: v.description,
    nodes: v.nodes.map((n) => ({ target: n.target, html: n.html })),
  }));
  expect(
    formatted,
    `Expected 0 WCAG 2.2 AA axe violations in ${contextLabel}, found: ${JSON.stringify(formatted, null, 2)}`
  ).toEqual([]);
}

async function openSeededPopup(
  context: BrowserContext,
  extensionId: string,
  colorScheme: 'light' | 'dark' = 'light',
  extraCelebrations: Array<Record<string, unknown>> = []
): Promise<Page> {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme });
  await page.addInitScript(() => {
    const extGlobal = globalThis as unknown as ChromeExtensionGlobal;
    if (extGlobal.chrome && extGlobal.chrome.identity) {
      Object.defineProperty(extGlobal.chrome.identity, 'getAuthToken', {
        configurable: true,
        writable: true,
        value: (_opts: Record<string, unknown>, cb?: (token: string) => void) => {
          if (typeof cb === 'function') cb('fake-a11y-token');
          return Promise.resolve({ token: 'fake-a11y-token' });
        },
      });
    }
  });
  await page.setViewportSize({ width: 420, height: 760 });
  await page.goto(`chrome-extension://${extensionId}/popup/popup.html`, {
    waitUntil: 'domcontentloaded',
  });

  const targetDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  await page.evaluate(
    async ({ dateStr, extras }) => {
      const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
      await new Promise<void>((resolve) =>
        chromeApi.storage.sync.set({ hasConnectedCalendar: true }, () => resolve())
      );
      await new Promise<void>((resolve) =>
        chromeApi.storage.local.set(
          {
            autogifter_cached_celebrations: [
              {
                id: 'evt-a11y-sarah',
                rawTitle: "Sarah's Birthday",
                recipientName: 'Sarah',
                celebrationType: 'birthday',
                date: dateStr,
                daysUntil: 5,
                calendarId: 'primary',
                calendarName: 'Primary Calendar',
              },
              ...extras,
            ],
            autogifter_cache_updated_at: Date.now(),
          },
          () => resolve()
        )
      );
    },
    { dateStr: targetDate, extras: extraCelebrations }
  );

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.celebration-card').first()).toBeVisible({ timeout: 8000 });
  return page;
}

test.describe('WCAG 2.2 AA Accessibility Regression Suite (@axe-core/playwright)', () => {
  let context: BrowserContext;
  let userDataDir: string;
  let extensionId: string;
  let docsServer: http.Server;
  let docsPort: number;

  test.beforeAll(async () => {
    const compiledCssPath = path.join(DOCS_DIR, 'assets', 'styles.css');
    if (!fs.existsSync(compiledCssPath)) {
      execFileSync(process.execPath, [BUILD_DOCS_CSS_SCRIPT], { stdio: 'pipe' });
    }

    const started = await startStaticDocsServer(DOCS_DIR);
    docsServer = started.server;
    docsPort = started.port;

    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-pw-a11y-'));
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

    await context.route('**/*', async (route) => {
      const url = route.request().url();
      if (
        url.startsWith('chrome-extension://') ||
        url.startsWith(`http://127.0.0.1:${docsPort}`) ||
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
      if (/\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url) || url.includes('floristone.com')) {
        return route.fulfill({
          status: 200,
          contentType: 'image/svg+xml',
          body: PLACEHOLDER_SVG,
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, offlineStub: true }),
      });
    });

    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    }
    const match = sw.url().match(/^chrome-extension:\/\/([^/]+)\//);
    if (!match) {
      throw new Error(`Could not determine extension ID from service worker URL: ${sw.url()}`);
    }
    extensionId = match[1];
  });

  test.afterAll(async () => {
    if (context) {
      await context.close();
    }
    if (docsServer) {
      await new Promise<void>((resolve) => docsServer.close(() => resolve()));
    }
    if (userDataDir && fs.existsSync(userDataDir)) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('Popup default & expanded celebration card pass WCAG 2.2 AA and expose valid control labels', async () => {
    const popup = await openSeededPopup(context, extensionId, 'light');
    try {
      await expectZeroWcagViolations(popup, 'Popup default state (light theme)');

      // Expand celebration card (Gifts subtab)
      await popup.locator('.celebration-card .card-accordion-trigger').first().click();
      const addTagBtn = popup.locator('.popup-add-tag-btn').first();
      await expect(addTagBtn).toBeVisible();
      await expect(addTagBtn).toHaveAttribute('aria-label', 'Add tag for Sarah');
      await expectZeroWcagViolations(
        popup,
        'Popup expanded celebration card — Gifts subtab (light theme)'
      );

      // Switch to Greeting subtab, expand claim-link disclosure, and verify claim-link label/input association
      await popup.locator('.card-subtab-btn[data-subtab="greeting"]').first().click();
      await popup.locator('.btn-claim-link-disclosure').first().click();
      const claimLabel = popup.locator('.popup-claim-link-label').first();
      const claimInput = popup.locator('.popup-claim-link-input').first();
      await expect(claimLabel).toBeVisible();
      await expect(claimInput).toBeVisible();

      const labelFor = await claimLabel.getAttribute('for');
      const inputId = await claimInput.getAttribute('id');
      expect(labelFor).toBeTruthy();
      expect(inputId).toBe(labelFor);
      await expect(claimInput).toHaveAttribute(
        'aria-label',
        'Paste claim link to share (optional) for Sarah'
      );

      // Clicking label focuses the URL input
      await claimLabel.click();
      await expect(claimInput).toBeFocused();

      await expectZeroWcagViolations(
        popup,
        'Popup expanded celebration card — Greeting subtab (light theme)'
      );
    } finally {
      await popup.close();
    }
  });

  test('Popup snooze popover uses dialog semantics, manages keyboard focus & Escape dismissal, syncs sibling aria-expanded, and passes WCAG 2.2 AA', async () => {
    const secondDate = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
    const popup = await openSeededPopup(context, extensionId, 'light', [
      {
        id: 'evt-a11y-marcus',
        rawTitle: "Marcus's Anniversary",
        recipientName: 'Marcus',
        celebrationType: 'anniversary',
        date: secondDate,
        daysUntil: 9,
        calendarId: 'primary',
        calendarName: 'Primary Calendar',
      },
    ]);
    try {
      const cards = popup.locator('.celebration-card');
      await expect(cards).toHaveCount(2);

      const card1SnoozeBtn = cards.nth(0).locator('.card-snooze-btn');
      const card1Popover = cards.nth(0).locator('.card-snooze-popover');
      const card1TonightBtn = card1Popover.locator('[data-snooze-preset="tonight"]');

      const card2SnoozeBtn = cards.nth(1).locator('.card-snooze-btn');
      const card2Popover = cards.nth(1).locator('.card-snooze-popover');
      const card2TonightBtn = card2Popover.locator('[data-snooze-preset="tonight"]');
      const card2CustomToggleBtn = card2Popover.locator('[data-snooze-preset="custom"]');
      const card2CustomRow = card2Popover.locator('.snooze-custom-date-row');
      const card2CustomDateInput = card2Popover.locator('.snooze-custom-date-input');

      // Open Card 1 snooze popover by keyboard and verify dialog semantics & initial focus
      const card1PopoverId = await card1Popover.getAttribute('id');
      expect(card1PopoverId).toBeTruthy();
      await expect(card1SnoozeBtn).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(card1SnoozeBtn).toHaveAttribute('aria-controls', card1PopoverId!);
      await expect(card1Popover).toHaveAttribute('role', 'dialog');
      await expect(card1Popover.locator('[role="menuitem"]')).toHaveCount(0);

      await card1SnoozeBtn.focus();
      await popup.keyboard.press('Enter');
      await expect(card1Popover).toBeVisible();
      await expect(card1SnoozeBtn).toHaveAttribute('aria-expanded', 'true');
      await expect(card1TonightBtn).toBeFocused();

      // Open Card 2 snooze popover and confirm Card 1 resets aria-expanded="false"
      await card2SnoozeBtn.focus();
      await popup.keyboard.press('Enter');
      await expect(card2Popover).toBeVisible();
      await expect(card2SnoozeBtn).toHaveAttribute('aria-expanded', 'true');
      await expect(card2TonightBtn).toBeFocused();
      await expect(card1Popover).toBeHidden();
      await expect(card1SnoozeBtn).toHaveAttribute('aria-expanded', 'false');

      // Reveal custom date row and verify WCAG 2.2 AA compliance with <input type="date"> visible
      await card2CustomToggleBtn.click();
      await expect(card2CustomRow).toBeVisible();
      await expect(card2CustomDateInput).toBeFocused();
      await expectZeroWcagViolations(
        popup,
        'Popup snooze popover dialog with custom date row visible'
      );

      // Press Escape from inside custom date input to close popover and restore focus to trigger
      await popup.keyboard.press('Escape');
      await expect(card2Popover).toBeHidden();
      await expect(card2CustomRow).toBeHidden();
      await expect(card2SnoozeBtn).toHaveAttribute('aria-expanded', 'false');
      await expect(card2SnoozeBtn).toBeFocused();

      // Re-opening starts with custom date row collapsed
      await popup.keyboard.press('Enter');
      await expect(card2Popover).toBeVisible();
      await expect(card2CustomRow).toBeHidden();
      await expect(card2TonightBtn).toBeFocused();
    } finally {
      await popup.close();
    }
  });

  test('Popup Quick-Add validation errors link aria-invalid/aria-describedby, move focus, clear on edit, and pass WCAG 2.2 AA', async () => {
    const popup = await openSeededPopup(context, extensionId, 'light');
    try {
      await popup.locator('#toggleQuickAddBtn').click();
      const nameInput = popup.locator('#quickAddNameInput');
      const monthSelect = popup.locator('#quickAddMonthSelect');
      const daySelect = popup.locator('#quickAddDaySelect');
      const saveBtn = popup.locator('#quickAddSaveBtn');
      const feedback = popup.locator('#quickAddFeedback');

      await expect(nameInput).toBeVisible();

      // 1. Blank recipient name validation error
      await nameInput.fill('');
      await saveBtn.click();
      await expect(feedback).toBeVisible();
      await expect(feedback).toContainText('Please enter a recipient name.');
      await expect(nameInput).toHaveAttribute('aria-invalid', 'true');
      await expect(nameInput).toHaveAttribute('aria-describedby', 'quickAddFeedback');
      await expect(nameInput).toBeFocused();

      await expectZeroWcagViolations(popup, 'Popup Quick-Add blank-name validation error');

      // Typing into recipient name clears error attributes
      await nameInput.fill('Alex');
      await expect(nameInput).not.toHaveAttribute('aria-invalid', 'true');
      await expect(nameInput).not.toHaveAttribute('aria-describedby', 'quickAddFeedback');

      // 2. Invalid calendar date (Feb 30) validation error
      await monthSelect.selectOption('2');
      await popup.evaluate(() => {
        const dayEl = document.getElementById('quickAddDaySelect') as HTMLSelectElement | null;
        if (!dayEl) return;
        const opt30 = dayEl.querySelector('option[value="30"]') as HTMLOptionElement | null;
        if (opt30) opt30.disabled = false;
        dayEl.value = '30';
      });
      await saveBtn.click();
      await expect(feedback).toBeVisible();
      await expect(monthSelect).toHaveAttribute('aria-invalid', 'true');
      await expect(monthSelect).toHaveAttribute('aria-describedby', 'quickAddFeedback');
      await expect(daySelect).toHaveAttribute('aria-invalid', 'true');
      await expect(daySelect).toHaveAttribute('aria-describedby', 'quickAddFeedback');
      await expect(daySelect).toBeFocused();

      await expectZeroWcagViolations(popup, 'Popup Quick-Add invalid-date validation error');

      // Changing day clears error attributes on both date selects
      await daySelect.selectOption('14');
      await expect(monthSelect).not.toHaveAttribute('aria-invalid', 'true');
      await expect(monthSelect).not.toHaveAttribute('aria-describedby', 'quickAddFeedback');
      await expect(daySelect).not.toHaveAttribute('aria-invalid', 'true');
      await expect(daySelect).not.toHaveAttribute('aria-describedby', 'quickAddFeedback');
    } finally {
      await popup.close();
    }
  });

  test('Popup Import panel excludes #importFileInput from tab order, preserves click forwarding, and passes WCAG 2.2 AA', async () => {
    const popup = await openSeededPopup(context, extensionId, 'light');
    try {
      await popup.locator('#toggleQuickAddBtn').click();
      await popup.locator('#creatorTabImport').click();

      const fileInput = popup.locator('#importFileInput');
      const dropZone = popup.locator('#importDropZone');
      const selectFileBtn = popup.locator('#importSelectFileBtn');

      await expect(dropZone).toBeVisible();
      await expect(selectFileBtn).toBeVisible();
      await expect(fileInput).toHaveAttribute('tabindex', '-1');
      await expect(fileInput).toHaveAttribute('aria-hidden', 'true');
      await expect(dropZone).not.toHaveAttribute('aria-label', /.+/);

      // Verify clicking #importDropZone and #importSelectFileBtn still invokes fileInput.click()
      const clickCount = await popup.evaluate(() => {
        const input = document.getElementById('importFileInput');
        if (!input) return 0;
        let clicks = 0;
        input.click = () => {
          clicks += 1;
        };
        document.getElementById('importDropZone')?.click();
        document.getElementById('importSelectFileBtn')?.click();
        return clicks;
      });
      expect(clickCount).toBe(2);

      await expectZeroWcagViolations(popup, 'Popup Import panel (light theme)');
    } finally {
      await popup.close();
    }
  });

  test('Popup Settings toggles have single labels, working hitboxes, and pass WCAG 2.2 AA in light and dark themes', async () => {
    for (const theme of ['light', 'dark'] as const) {
      const popup = await openSeededPopup(context, extensionId, theme);
      try {
        await expectZeroWcagViolations(popup, `Popup default state (${theme} theme)`);

        await popup.locator('#settingsToggleBtn').click();
        await expect(popup.locator('#settingsDrawer')).toBeVisible();
        await popup.locator('#remindersToggle').click();
        await expect(popup.locator('#remindersPanel')).toBeVisible();

        for (const toggleId of ['enableRemindersToggle', 'showBadgeToggle', 'autoEnrichToggle']) {
          const toggleInfo = await popup.evaluate((id) => {
            const input = document.getElementById(id) as HTMLInputElement | null;
            if (!input) return null;
            const labels = input.labels ? Array.from(input.labels) : [];
            const parentTag = input.parentElement?.tagName.toLowerCase() || '';
            const parentAriaLabel = input.parentElement?.getAttribute('aria-label');
            return {
              labelCount: labels.length,
              labelFor: labels[0]?.getAttribute('for') || null,
              labelAriaLabel: labels[0]?.getAttribute('aria-label') || null,
              parentTag,
              parentAriaLabel,
            };
          }, toggleId);

          expect(toggleInfo).toEqual({
            labelCount: 1,
            labelFor: toggleId,
            labelAriaLabel: null,
            parentTag: 'span',
            parentAriaLabel: null,
          });

          // Clicking the switch hitbox directly toggles the checkbox
          const input = popup.locator(`#${toggleId}`);
          const initialChecked = await input.isChecked();
          await input.click();
          expect(await input.isChecked()).toBe(!initialChecked);
          await input.click();
          expect(await input.isChecked()).toBe(initialChecked);
        }

        await expectZeroWcagViolations(popup, `Popup Settings panel (${theme} theme)`);
      } finally {
        await popup.close();
      }
    }
  });

  test('Google Calendar modal associates claim-link label/input and aligns add-tag accessible name', async () => {
    const page = await context.newPage();
    try {
      await page.goto('https://calendar.google.com/calendar/u/0/r', {
        waitUntil: 'domcontentloaded',
      });
      const sarahBadge = page.locator(
        '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
      );
      await expect(sarahBadge).toBeVisible({ timeout: 5000 });
      await sarahBadge.click();

      const modalCard = page.locator('.autogifter-modal-card');
      await expect(modalCard).toBeVisible({ timeout: 5000 });

      const modalClaimLabel = page.locator('.autogifter-claim-link-label');
      const modalClaimInput = page.locator('.autogifter-claim-link-input');
      await expect(modalClaimLabel).toBeVisible();
      await expect(modalClaimInput).toBeVisible();

      const labelFor = await modalClaimLabel.getAttribute('for');
      const inputId = await modalClaimInput.getAttribute('id');
      expect(labelFor).toBeTruthy();
      expect(inputId).toBe(labelFor);
      await expect(modalClaimInput).toHaveAttribute(
        'aria-label',
        'Paste claim link to share (optional) for Sarah'
      );

      await modalClaimLabel.click();
      await expect(modalClaimInput).toBeFocused();

      const modalAddTagBtn = page.locator('.autogifter-add-tag-btn');
      await expect(modalAddTagBtn).toHaveAttribute('aria-label', 'Add tag for Sarah');

      // Verify Sending to: ZIP label/input programmatic association and click-focus
      const zipLabel = page.locator('.autogifter-zip-label');
      const zipInput = page.locator('#autogifter-zip-input');
      await expect(zipLabel).toBeVisible();
      await expect(zipInput).toBeVisible();
      await expect(zipLabel).toHaveAttribute('for', 'autogifter-zip-input');
      await expect(zipInput).toHaveAttribute(
        'aria-label',
        'Sending to: recipient delivery ZIP or postal code for Sarah'
      );
      await zipLabel.click();
      await expect(zipInput).toBeFocused();

      // Verify header Edit Event and Delete Event buttons satisfy Label in Name
      await expect(page.locator('.autogifter-btn-modal-edit')).toHaveAttribute(
        'aria-label',
        "Edit Event: Sarah's Birthday 🎂"
      );
      await expect(page.locator('.autogifter-btn-modal-delete')).toHaveAttribute(
        'aria-label',
        "Delete Event: Sarah's Birthday 🎂"
      );

      await expectZeroWcagViolations(page, 'Google Calendar modal default state');
    } finally {
      await page.close();
    }
  });

  test('Popup inline edit and delete confirmation pass WCAG 2.2 AA contrast in light and dark modes', async () => {
    for (const theme of ['light', 'dark'] as const) {
      const popup = await openSeededPopup(context, extensionId, theme);
      try {
        const editBtn = popup.locator('.celebration-card .card-edit-btn').first();
        await expect(editBtn).toBeVisible();
        await editBtn.click();

        const form = popup.locator('.inline-edit-form').first();
        await expect(form).toBeVisible();

        const deleteBtn = form.locator('.btn-inline-delete').first();
        await expect(deleteBtn).toBeVisible();
        await expect(deleteBtn).toHaveAttribute('aria-label', "Delete Event: Sarah's Birthday");
        await expectZeroWcagViolations(popup, `Popup inline edit view (${theme} theme)`);

        await deleteBtn.click();

        const confirmBox = form.locator('.inline-delete-confirm').first();
        await expect(confirmBox).toBeVisible();
        await expect(confirmBox.locator('.btn-confirm-delete')).toHaveAttribute(
          'aria-label',
          "Confirm Delete: Sarah's Birthday"
        );

        const colors = await popup.evaluate(() => {
          const parseRgb = (str: string) => {
            const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
            return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
          };
          const lum = (rgb: number[]) => {
            const lin = rgb.map((v) => {
              const s = v / 255;
              return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
          };
          const ratio = (fgStr: string, bgStr: string) => {
            const fg = parseRgb(fgStr);
            const bg = parseRgb(bgStr);
            if (!fg || !bg) return 0;
            const l1 = Math.max(lum(fg), lum(bg));
            const l2 = Math.min(lum(fg), lum(bg));
            return (l1 + 0.05) / (l2 + 0.05);
          };

          const card = document.querySelector('.celebration-card') as HTMLElement;
          const editIcon = document.querySelector('.card-edit-btn') as HTMLElement;
          const formEl = document.querySelector('.inline-edit-form') as HTMLElement;
          const labelEl = document.querySelector('.inline-edit-label') as HTMLElement;
          const inputEl = document.querySelector('.inline-edit-input') as HTMLElement;
          const checkboxRow = document.querySelector('.inline-edit-checkbox-row') as HTMLElement;
          const saveBtn = document.querySelector('.btn-inline-save') as HTMLElement;
          const cancelBtn = document.querySelector('.btn-inline-cancel') as HTMLElement;
          const delBtn = document.querySelector('.btn-inline-delete') as HTMLElement;
          const confirmEl = document.querySelector('.inline-delete-confirm') as HTMLElement;
          const confirmText = document.querySelector('.inline-delete-confirm-text') as HTMLElement;
          const confirmDelBtn = document.querySelector('.btn-confirm-delete') as HTMLElement;

          const cardBg = getComputedStyle(card).backgroundColor;
          const formBg = getComputedStyle(formEl).backgroundColor;
          const confirmBg = getComputedStyle(confirmEl).backgroundColor;

          return {
            formBg,
            confirmBg,
            editIconContrast: ratio(getComputedStyle(editIcon).color, cardBg),
            labelContrast: ratio(getComputedStyle(labelEl).color, formBg),
            inputContrast: ratio(
              getComputedStyle(inputEl).color,
              getComputedStyle(inputEl).backgroundColor
            ),
            checkboxContrast: ratio(getComputedStyle(checkboxRow).color, formBg),
            saveContrast: ratio(
              getComputedStyle(saveBtn).color,
              getComputedStyle(saveBtn).backgroundColor
            ),
            cancelContrast: ratio(
              getComputedStyle(cancelBtn).color,
              getComputedStyle(cancelBtn).backgroundColor
            ),
            deleteContrast: ratio(
              getComputedStyle(delBtn).color,
              getComputedStyle(delBtn).backgroundColor
            ),
            confirmTextContrast: ratio(getComputedStyle(confirmText).color, confirmBg),
            confirmDeleteContrast: ratio(
              getComputedStyle(confirmDelBtn).color,
              getComputedStyle(confirmDelBtn).backgroundColor
            ),
          };
        });

        if (theme === 'dark') {
          expect(colors.formBg).not.toBe('rgb(250, 248, 255)');
          expect(colors.confirmBg).not.toBe('rgb(254, 242, 242)');
        }
        expect(colors.editIconContrast).toBeGreaterThanOrEqual(4.5);
        expect(colors.labelContrast).toBeGreaterThanOrEqual(4.5);
        expect(colors.inputContrast).toBeGreaterThanOrEqual(4.5);
        expect(colors.checkboxContrast).toBeGreaterThanOrEqual(4.5);
        expect(colors.saveContrast).toBeGreaterThanOrEqual(4.5);
        expect(colors.cancelContrast).toBeGreaterThanOrEqual(4.5);
        expect(colors.deleteContrast).toBeGreaterThanOrEqual(4.5);
        expect(colors.confirmTextContrast).toBeGreaterThanOrEqual(4.5);
        expect(colors.confirmDeleteContrast).toBeGreaterThanOrEqual(4.5);

        await expectZeroWcagViolations(
          popup,
          `Popup inline edit & delete confirmation (${theme} theme)`
        );
      } finally {
        await popup.close();
      }
    }
  });

  test('Google Calendar modal inline edit and delete confirmation meet WCAG AA contrast in dark and light themes', async () => {
    for (const mode of ['light', 'dark-attr', 'dark-media'] as const) {
      const page = await context.newPage();
      try {
        await page.emulateMedia({ colorScheme: mode === 'light' ? 'light' : 'dark' });
        await page.goto('https://calendar.google.com/calendar/u/0/r', {
          waitUntil: 'domcontentloaded',
        });

        if (mode === 'dark-attr') {
          await page.evaluate(() => {
            const mainEl = document.querySelector('[role="main"]') as HTMLElement | null;
            if (mainEl) mainEl.style.backgroundColor = '#131314';
            document.body.style.backgroundColor = '#131314';
            document.documentElement.style.backgroundColor = '#131314';
          });
        } else if (mode === 'dark-media') {
          await page.evaluate(() => {
            const mainEl = document.querySelector('[role="main"]') as HTMLElement | null;
            if (mainEl) mainEl.style.backgroundColor = 'transparent';
            document.body.style.backgroundColor = 'transparent';
            document.documentElement.style.backgroundColor = 'transparent';
          });
        }

        const sarahBadge = page.locator(
          '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
        );
        await expect(sarahBadge).toBeVisible({ timeout: 5000 });
        await sarahBadge.click();

        const modalCard = page.locator('.autogifter-modal-card');
        await expect(modalCard).toBeVisible({ timeout: 5000 });

        if (mode === 'dark-media') {
          await page.evaluate(() => {
            const host = document.getElementById('autogifter-modal-host');
            if (host) host.removeAttribute('data-theme');
            const root = host?.shadowRoot;
            const backdrop = root?.querySelector('.autogifter-modal-backdrop');
            if (backdrop) backdrop.removeAttribute('data-theme');
          });
        }

        await page.locator('.autogifter-btn-modal-edit').first().click();
        await expect(page.locator('.autogifter-modal-edit-form').first()).toBeVisible();
        const inlineDeleteBtn = page
          .locator('.autogifter-modal-edit-form .autogifter-btn-modal-delete')
          .first();
        await expect(inlineDeleteBtn).toHaveAttribute(
          'aria-label',
          "Delete Event: Sarah's Birthday 🎂"
        );
        await expectZeroWcagViolations(page, `Google Calendar modal edit state (${mode})`);

        await inlineDeleteBtn.click();
        await expect(page.locator('.autogifter-modal-delete-confirm').first()).toBeVisible();
        await expectZeroWcagViolations(page, `Google Calendar modal delete state (${mode})`);

        const metrics = await page.evaluate(() => {
          const parseRgb = (str: string) => {
            const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
            return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
          };
          const lum = (rgb: number[]) => {
            const lin = rgb.map((v) => {
              const s = v / 255;
              return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
          };
          const ratio = (fgStr: string, bgStr: string) => {
            const fg = parseRgb(fgStr);
            const bg = parseRgb(bgStr);
            if (!fg || !bg) return 0;
            const l1 = Math.max(lum(fg), lum(bg));
            const l2 = Math.min(lum(fg), lum(bg));
            return (l1 + 0.05) / (l2 + 0.05);
          };

          const host = document.getElementById('autogifter-modal-host');
          const root = host?.shadowRoot;
          if (!root) return null;

          const saveBtn = root.querySelector('.autogifter-btn-modal-save') as HTMLElement;
          const deleteBtn = root.querySelector('.autogifter-btn-modal-delete') as HTMLElement;
          const confirmBox = root.querySelector('.autogifter-modal-delete-confirm') as HTMLElement;
          const confirmTxt = root.querySelector('.autogifter-modal-delete-text') as HTMLElement;
          const confirmDelBtn = root.querySelector(
            '.autogifter-btn-modal-confirm-delete'
          ) as HTMLElement;

          const confirmBg = getComputedStyle(confirmBox).backgroundColor;
          return {
            confirmBg,
            saveContrast: ratio(
              getComputedStyle(saveBtn).color,
              getComputedStyle(saveBtn).backgroundColor
            ),
            deleteContrast: ratio(
              getComputedStyle(deleteBtn).color,
              getComputedStyle(deleteBtn).backgroundColor
            ),
            confirmTextContrast: ratio(getComputedStyle(confirmTxt).color, confirmBg),
            confirmDeleteContrast: ratio(
              getComputedStyle(confirmDelBtn).color,
              getComputedStyle(confirmDelBtn).backgroundColor
            ),
          };
        });

        expect(metrics).not.toBeNull();
        if (mode !== 'light') {
          expect(metrics!.confirmBg).not.toBe('rgb(254, 242, 242)');
        }
        expect(metrics!.saveContrast).toBeGreaterThanOrEqual(4.5);
        expect(metrics!.deleteContrast).toBeGreaterThanOrEqual(4.5);
        expect(metrics!.confirmTextContrast).toBeGreaterThanOrEqual(4.5);
        expect(metrics!.confirmDeleteContrast).toBeGreaterThanOrEqual(4.5);
      } finally {
        await page.close();
      }
    }
  });

  test('SEO guide pages pass WCAG 2.2 AA and expose compliant FloristOne bouquet CTA labels', async () => {
    const seoGuidePages: Array<{ path: string; expectedLabels: string[] }> = [
      {
        path: 'send-flowers-from-google-calendar/index.html',
        expectedLabels: [
          'Order on FloristOne: Best Day Bouquet (opens in a new tab)',
          'Order on FloristOne: Pink Posh Bouquet (opens in a new tab)',
          'Order on FloristOne: High Style Bouquet (opens in a new tab)',
          'Order on FloristOne: French Garden (opens in a new tab)',
        ],
      },
      {
        path: 'google-calendar-birthday-reminders/index.html',
        expectedLabels: [
          'Order on FloristOne: Happy Birthday Balloon Bouquet (opens in a new tab)',
          'Order on FloristOne: The Bright Lights Bouquet (opens in a new tab)',
          'Order on FloristOne: Emerald Garden Basket (opens in a new tab)',
          'Order on FloristOne: The Graceful Grandeur Rose Bouquet (opens in a new tab)',
        ],
      },
      {
        path: 'how-to-never-forget-birthdays/index.html',
        expectedLabels: [
          'Order on FloristOne: Happy Anniversary Balloon Bouquet (opens in a new tab)',
          'Order on FloristOne: Pure Perfection Bouquet (opens in a new tab)',
          'Order on FloristOne: The Tranquil Bouquet (opens in a new tab)',
          'Order on FloristOne: Dazzling Day Bouquet (opens in a new tab)',
        ],
      },
      {
        path: 'yearly-vs-calendar-reminders-and-florists/index.html',
        expectedLabels: [
          'Order on FloristOne: Happy Birthday Balloon Bouquet (opens in a new tab)',
          'Order on FloristOne: Fresh (opens in a new tab)',
          'Order on FloristOne: Lively Flower Arrangement (opens in a new tab)',
          'Order on FloristOne: The Blushing Beauty Bouquet (opens in a new tab)',
        ],
      },
    ];

    for (const { path: guidePath, expectedLabels } of seoGuidePages) {
      const guidePage = await context.newPage();
      try {
        await guidePage.goto(`http://127.0.0.1:${docsPort}/${guidePath}`, {
          waitUntil: 'domcontentloaded',
        });
        const declineBtn = guidePage.locator('#yearly-consent-decline');
        if (await declineBtn.isVisible().catch(() => false)) {
          await declineBtn.click();
        }

        const actualLabels = await guidePage
          .locator('a[href*="floristone.com/cart.cfm"]')
          .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
        expect(actualLabels).toEqual(expectedLabels);

        await expectZeroWcagViolations(guidePage, `docs/${guidePath}`);
      } finally {
        await guidePage.close();
      }
    }
  });

  test('Quiz intro, results FloristOne bouquet CTAs, and homepage pass WCAG 2.2 AA', async () => {
    const quizPage = await context.newPage();
    try {
      await quizPage.emulateMedia({ reducedMotion: 'reduce' });
      await quizPage.goto(`http://127.0.0.1:${docsPort}/quiz/index.html`, {
        waitUntil: 'domcontentloaded',
      });
      const declineBtn = quizPage.locator('#yearly-consent-decline');
      if (await declineBtn.isVisible().catch(() => false)) {
        await declineBtn.click();
      }

      await expectZeroWcagViolations(quizPage, 'docs/quiz/index.html (intro screen)');

      await quizPage.locator('#btn-start-quiz').click();
      for (let q = 0; q < 6; q += 1) {
        await expect(quizPage.locator('#screen-questions')).toContainText(
          `Question ${q + 1} of 6`,
          { timeout: 5000 }
        );
        const firstOptionLabel = quizPage.locator('label[data-option-index="0"]').first();
        await expect(firstOptionLabel).toBeVisible({ timeout: 5000 });
        await firstOptionLabel.click();
        await expect(firstOptionLabel.locator('input')).toBeChecked({ timeout: 5000 });
        await expect(quizPage.locator('#btn-next-question')).toBeEnabled({ timeout: 5000 });
        await expect(async () => {
          await quizPage.locator('#btn-next-question').click();
          if (q < 5) {
            await expect(quizPage.locator('#screen-questions')).toContainText(
              `Question ${q + 2} of 6`,
              { timeout: 500 }
            );
          } else {
            await expect(quizPage.locator('#screen-results')).toBeVisible({ timeout: 500 });
          }
        }).toPass({ timeout: 5000 });
      }

      await expect(quizPage.locator('#screen-results')).toBeVisible({ timeout: 5000 });
      await expect(quizPage.locator('#screen-results')).toHaveCSS('opacity', '1', {
        timeout: 5000,
      });
      const quizBouquetLabels = await quizPage
        .locator('#result-gifting-bouquet-strip a[href*="floristone.com/cart.cfm"]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
      expect(quizBouquetLabels).toHaveLength(3);
      for (const label of quizBouquetLabels) {
        expect(label).toMatch(/^Order on FloristOne: .+ \(opens in a new tab\)$/);
      }

      await expectZeroWcagViolations(quizPage, 'docs/quiz/index.html (results screen)');
    } finally {
      await quizPage.close();
    }

    const homePage = await context.newPage();
    try {
      await homePage.goto(`http://127.0.0.1:${docsPort}/index.html`, {
        waitUntil: 'domcontentloaded',
      });
      const declineBtn = homePage.locator('#yearly-consent-decline');
      if (await declineBtn.isVisible().catch(() => false)) {
        await declineBtn.click();
      }

      await expectZeroWcagViolations(homePage, 'docs/index.html');
    } finally {
      await homePage.close();
    }
  });

  test('Quiz character key shortcuts (1-4 and A-D) are scoped to #options-container (WCAG 2.2 SC 2.1.4)', async () => {
    const quizPage = await context.newPage();
    try {
      await quizPage.goto(`http://127.0.0.1:${docsPort}/quiz/index.html`, {
        waitUntil: 'domcontentloaded',
      });
      const declineBtn = quizPage.locator('#yearly-consent-decline');
      if (await declineBtn.isVisible().catch(() => false)) {
        await declineBtn.click();
      }

      await quizPage.locator('#btn-start-quiz').click();
      await expect(quizPage.locator('#screen-questions')).toBeVisible();

      const questionTitle = quizPage.locator('#question-title');
      const nextBtn = quizPage.locator('#btn-next-question');
      const opt0 = quizPage.locator('#quiz-q1-opt-0');
      const opt1 = quizPage.locator('#quiz-q1-opt-1');
      const checkedRadios = quizPage.locator('#options-container input[type="radio"]:checked');

      await questionTitle.focus();
      await expect(questionTitle).toBeFocused();

      // Pressing bare 'a' or '1' on #question-title must not steal focus or select an option
      await quizPage.keyboard.press('a');
      await expect(questionTitle).toBeFocused();
      await expect(checkedRadios).toHaveCount(0);

      await quizPage.keyboard.press('1');
      await expect(questionTitle).toBeFocused();
      await expect(checkedRadios).toHaveCount(0);

      // Focus inside #options-container: pressing '2' selects and focuses #quiz-q1-opt-1
      await opt0.focus();
      await expect(opt0).toBeFocused();
      await quizPage.keyboard.press('2');
      await expect(opt1).toBeChecked();
      await expect(opt1).toBeFocused();

      // Pressing 'a' then 'b' inside #options-container selects and focuses the matching radio
      await quizPage.keyboard.press('a');
      await expect(opt0).toBeChecked();
      await expect(opt0).toBeFocused();

      await quizPage.keyboard.press('b');
      await expect(opt1).toBeChecked();
      await expect(opt1).toBeFocused();

      // Select option 0 so pressing 'b' or '2' on #btn-next-question tests both focus and checked state
      await quizPage.keyboard.press('1');
      await expect(opt0).toBeChecked();
      await expect(nextBtn).toBeEnabled();

      // Pressing bare 'b' or '2' on #btn-next-question must not steal focus or change checked radio
      await nextBtn.focus();
      await expect(nextBtn).toBeFocused();

      await quizPage.keyboard.press('b');
      await expect(nextBtn).toBeFocused();
      await expect(opt0).toBeChecked();
      await expect(opt1).not.toBeChecked();

      await quizPage.keyboard.press('2');
      await expect(nextBtn).toBeFocused();
      await expect(opt0).toBeChecked();
      await expect(opt1).not.toBeChecked();
    } finally {
      await quizPage.close();
    }
  });

  test('Full-tab upload mode (?view=import-csv and ?view=restore-backup) passes WCAG 2.2 AA in light and dark themes', async () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const view of ['import-csv', 'restore-backup'] as const) {
        const page = await context.newPage();
        try {
          await page.emulateMedia({ colorScheme: theme });
          await page.setViewportSize({ width: 1280, height: 800 });
          await page.addInitScript(() => {
            const extGlobal = globalThis as unknown as ChromeExtensionGlobal;
            if (extGlobal.chrome && extGlobal.chrome.identity) {
              Object.defineProperty(extGlobal.chrome.identity, 'getAuthToken', {
                configurable: true,
                writable: true,
                value: (_opts: Record<string, unknown>, cb?: (token: string) => void) => {
                  if (typeof cb === 'function') cb('fake-a11y-token');
                  return Promise.resolve({ token: 'fake-a11y-token' });
                },
              });
            }
          });
          await page.goto(`chrome-extension://${extensionId}/popup/popup.html?view=${view}`, {
            waitUntil: 'networkidle',
          });
          await expect(page.locator('#fullTabNoticeBar')).toBeVisible();
          await expectZeroWcagViolations(page, `Full-tab upload mode ?view=${view} (${theme})`);
        } finally {
          await page.close();
        }
      }
    }
  });
});
