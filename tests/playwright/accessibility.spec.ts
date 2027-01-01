import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, BrowserContext, Page } from '@playwright/test';
import {
  ChromeExtensionGlobal,
  ExtensionTestHarness,
  launchExtensionHarness,
} from './helpers/extensionHarness';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const DOCS_DIR = path.resolve(__dirname, '../../docs');
const BUILD_DOCS_CSS_SCRIPT = path.resolve(__dirname, '../../scripts/build-docs-css.mjs');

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
  let harness: ExtensionTestHarness;
  let context: BrowserContext;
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

    harness = await launchExtensionHarness({
      profilePrefix: 'yearly-pw-a11y-',
      allowedUrlPrefixes: [`http://127.0.0.1:${docsPort}`],
      stubAllFloristOneUrls: true,
    });
    context = harness.context;
    extensionId = harness.extensionId;
  });

  test.afterAll(async () => {
    if (harness) {
      await harness.close();
    }
    if (docsServer) {
      await new Promise<void>((resolve) => docsServer.close(() => resolve()));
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

  test('Popup inline edit preserves keyboard focus, validates with aria-invalid/aria-describedby, supports occasion radiogroup arrow keys, and renders visible focus outlines', async () => {
    await harness.stubServiceWorkerAuthToken('fake-a11y-token');
    harness.setCalendarApiMock((url, _headers, method) => {
      if (url.includes('/events/') && (method === 'PATCH' || method === 'PUT')) {
        return {
          status: 200,
          body: {
            id: 'evt-a11y-sarah',
            summary: "Sarah Updated's Birthday",
            start: { date: '2027-06-15' },
            end: { date: '2027-06-16' },
          },
        };
      }
      if (url.includes('/events/') && method === 'DELETE') {
        return { status: 204, body: '' };
      }
      return null;
    });

    const popup = await openSeededPopup(context, extensionId, 'light');
    try {
      const editBtn = popup.locator('.celebration-card .card-edit-btn').first();
      await expect(editBtn).toBeVisible();
      await editBtn.click();

      const form = popup.locator('.inline-edit-form').first();
      await expect(form).toBeVisible();

      const nameInput = form.locator('.inline-edit-input').first();
      const monthSelect = form.locator('.inline-edit-select').nth(0);
      const daySelect = form.locator('.inline-edit-select').nth(1);
      await expect(nameInput).toBeFocused();

      // Verify :focus-visible renders a visible outline on .inline-edit-input and .inline-edit-select
      await popup.keyboard.press('Tab');
      await popup.keyboard.press('Shift+Tab');
      const inputOutline = await nameInput.evaluate((el) => {
        const s = getComputedStyle(el);
        return { style: s.outlineStyle, width: s.outlineWidth };
      });
      expect(inputOutline.style).not.toBe('none');
      expect(parseFloat(inputOutline.width)).toBeGreaterThanOrEqual(2);

      await monthSelect.focus();
      await popup.keyboard.press('Shift+Tab');
      await popup.keyboard.press('Tab');
      const selectOutline = await monthSelect.evaluate((el) => {
        const s = getComputedStyle(el);
        return { style: s.outlineStyle, width: s.outlineWidth };
      });
      expect(selectOutline.style).not.toBe('none');
      expect(parseFloat(selectOutline.width)).toBeGreaterThanOrEqual(2);

      // Occasion radiogroup roving tabindex & arrow-key navigation
      const occRadios = form.locator('[role="radiogroup"][aria-label="Occasion"] [role="radio"]');
      await expect(occRadios).toHaveCount(3);
      await occRadios.nth(0).focus();
      await expect(occRadios.nth(0)).toHaveAttribute('tabindex', '0');
      await expect(occRadios.nth(1)).toHaveAttribute('tabindex', '-1');
      await expect(occRadios.nth(2)).toHaveAttribute('tabindex', '-1');

      await popup.keyboard.press('ArrowRight');
      await expect(occRadios.nth(1)).toBeFocused();
      await expect(occRadios.nth(1)).toHaveAttribute('aria-checked', 'true');
      await expect(occRadios.nth(1)).toHaveAttribute('tabindex', '0');
      await expect(occRadios.nth(0)).toHaveAttribute('tabindex', '-1');

      await popup.keyboard.press('End');
      await expect(occRadios.nth(2)).toBeFocused();
      await expect(occRadios.nth(2)).toHaveAttribute('aria-checked', 'true');
      await expect(occRadios.nth(2)).toHaveAttribute('tabindex', '0');

      await popup.keyboard.press('Home');
      await expect(occRadios.nth(0)).toBeFocused();
      await expect(occRadios.nth(0)).toHaveAttribute('aria-checked', 'true');

      // Empty name validation sets aria-invalid, aria-describedby, and focuses nameInput
      await nameInput.fill('   ');
      await form.locator('.btn-inline-save').click();
      const feedback = form.locator('.inline-edit-feedback');
      await expect(feedback).toBeVisible();
      const errId = await feedback.getAttribute('id');
      expect(errId).toBeTruthy();
      await expect(nameInput).toHaveAttribute('aria-invalid', 'true');
      await expect(nameInput).toHaveAttribute('aria-describedby', errId!);
      await expect(nameInput).toBeFocused();

      // Typing clears validation error
      await nameInput.fill('Sarah Updated');
      await expect(nameInput).not.toHaveAttribute('aria-invalid', 'true');

      // Invalid date (Feb 31) sets aria-invalid, aria-describedby, and focuses daySelect
      await monthSelect.selectOption('2');
      await daySelect.selectOption('31');
      await form.locator('.btn-inline-save').click();
      await expect(feedback).toBeVisible();
      await expect(daySelect).toHaveAttribute('aria-invalid', 'true');
      await expect(daySelect).toHaveAttribute('aria-describedby', errId!);
      await expect(daySelect).toBeFocused();

      await expectZeroWcagViolations(popup, 'Popup inline edit validation error state');

      // Cancel returns focus to Edit button (never BODY)
      await form.locator('.btn-inline-cancel').click();
      await expect(form).toHaveCount(0);
      await expect(editBtn).toBeFocused();

      // Re-open, test two-step delete confirmation focus transitions
      await editBtn.click();
      const form2 = popup.locator('.inline-edit-form').first();
      const deleteBtn = form2.locator('.btn-inline-delete');
      await deleteBtn.click();
      const confirmDeleteBtn = form2.locator('.btn-confirm-delete');
      await expect(confirmDeleteBtn).toBeFocused();
      await form2.locator('.btn-cancel-delete').click();
      await expect(deleteBtn).toBeFocused();

      // Save valid edit moves focus to Undo button or card control (never BODY)
      await form2.locator('.inline-edit-input').first().fill('Sarah Updated');
      await form2.locator('.inline-edit-select').nth(0).selectOption('6');
      await form2.locator('.inline-edit-select').nth(1).selectOption('15');
      await form2.locator('.btn-inline-save').click();
      await expect(form2).toHaveCount(0);
      const activeTagAfterSave = await popup.evaluate(() => document.activeElement?.tagName || '');
      expect(activeTagAfterSave).not.toBe('BODY');
      expect(activeTagAfterSave).not.toBe('');
    } finally {
      harness.clearCalendarApiMock();
      await harness.stubServiceWorkerAuthToken('');
      await popup.close();
    }
  });

  test('Popup Gift Tracker preserves keyboard focus across status, tracking URL, and thank-you note updates and wires URL validation errors', async () => {
    const popup = await openSeededPopup(context, extensionId, 'light');
    try {
      const targetDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
      await popup.evaluate(async (dateStr) => {
        const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
        await new Promise<void>((resolve) =>
          chromeApi.storage.local.set(
            {
              autogifter_gift_history: [
                {
                  id: 'gift-a11y-1',
                  eventId: 'evt-a11y-sarah',
                  recipientName: 'Sarah',
                  celebrationType: 'birthday',
                  eventDate: dateStr,
                  giftName: 'Pink Peonies Bouquet',
                  brand: 'FloristOne',
                  status: 'ordered',
                  timestamp: Date.now() - 3600000,
                },
              ],
            },
            () => resolve()
          )
        );
      }, targetDate);

      await popup.reload({ waitUntil: 'domcontentloaded' });
      const sentToggle = popup.locator('#sentHistoryToggle');
      await expect(sentToggle).toBeVisible({ timeout: 8000 });
      await sentToggle.click();
      const card = popup.locator('#sentHistoryCards .gift-tracker-card').first();
      await expect(card).toBeVisible({ timeout: 8000 });

      // Cycle status pill and verify focus stays on the rebuilt status pill
      const statusPill = card.locator('.gift-tracker-status-pill');
      await statusPill.focus();
      await statusPill.click();
      await expect(card.locator('.gift-tracker-status-pill')).toHaveAttribute(
        'data-status',
        'shipped'
      );
      await expect(card.locator('.gift-tracker-status-pill')).toBeFocused();

      // Open tracking URL editor -> focus moves to input
      await card.locator('.gift-tracker-add-tracking-btn').click();
      const trackInput = card.locator('.gift-tracker-tracking-input');
      await expect(trackInput).toBeFocused();

      // Invalid tracking URL sets aria-invalid, aria-describedby, and focuses input
      await trackInput.fill('http://insecure.example/123');
      await card.locator('.gift-tracker-save-tracking-btn').click();
      const trackError = card.locator('.gift-tracker-feedback--error');
      await expect(trackError).toBeVisible();
      const trackErrorId = await trackError.getAttribute('id');
      expect(trackErrorId).toBeTruthy();
      await expect(trackInput).toHaveAttribute('aria-invalid', 'true');
      await expect(trackInput).toHaveAttribute('aria-describedby', trackErrorId!);
      await expect(trackInput).toBeFocused();

      await expectZeroWcagViolations(popup, 'Popup Gift Tracker tracking URL validation error');

      // Cancel returns focus to + Add tracking button
      await card.locator('.gift-tracker-tracking-editor .gift-tracker-cancel-btn').click();
      await expect(card.locator('.gift-tracker-add-tracking-btn')).toBeFocused();

      // Save valid HTTPS tracking URL returns focus to Edit tracking button
      await card.locator('.gift-tracker-add-tracking-btn').click();
      await card.locator('.gift-tracker-tracking-input').fill('https://carrier.example/track/999');
      await card.locator('.gift-tracker-save-tracking-btn').click();
      await expect(card.locator('.gift-tracker-edit-tracking-btn')).toBeFocused();

      // Thank-you note open -> input focused -> save -> Edit note button focused
      await card.locator('.gift-tracker-add-note-btn').click();
      const noteInput = card.locator('.gift-tracker-note-input');
      await expect(noteInput).toBeFocused();
      await noteInput.fill('Loved the peonies!');
      await card.locator('.gift-tracker-save-note-btn').click();
      await expect(card.locator('.gift-tracker-edit-note-btn')).toBeFocused();

      // Edit note cancel returns focus to Edit note button
      await card.locator('.gift-tracker-edit-note-btn').click();
      await expect(card.locator('.gift-tracker-note-input')).toBeFocused();
      await card.locator('.gift-tracker-note-editor .gift-tracker-cancel-btn').click();
      await expect(card.locator('.gift-tracker-edit-note-btn')).toBeFocused();
    } finally {
      await popup
        .evaluate(async () => {
          const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
          await new Promise<void>((resolve) =>
            chromeApi.storage.local.set({ autogifter_gift_history: [] }, () => resolve())
          );
        })
        .catch(() => {});
      await popup.close();
    }
  });

  test('Google Calendar modal exposes facet ARIA controls/groups, preserves focus on facet & edit flows, validates fields, and supports occasion radiogroup keys', async () => {
    await harness.stubServiceWorkerAuthToken('fake-a11y-token');
    harness.setCalendarApiMock((url, _headers, method) => {
      if (url.includes('/users/me/calendarList/')) {
        return {
          status: 200,
          body: {
            id: 'primary',
            primary: true,
            accessRole: 'owner',
          },
        };
      }
      if (url.includes('/users/me/calendarList')) {
        return {
          status: 200,
          body: {
            items: [{ id: 'primary', primary: true, accessRole: 'owner' }],
          },
        };
      }
      if (url.includes('/events/') && method === 'GET') {
        return {
          status: 200,
          body: {
            id: 'evt-sarah-bday',
            summary: "Sarah's Birthday 🎂",
            start: { date: '2027-06-15' },
            end: { date: '2027-06-16' },
            status: 'confirmed',
          },
        };
      }
      return null;
    });

    const page = await context.newPage();
    try {
      await page.emulateMedia({ colorScheme: 'light' });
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

      // Switch to Flowers tab so floral facets are visible
      const flowersTab = page.locator('#autogifter-tab-flowers');
      if (await flowersTab.isVisible()) {
        await flowersTab.click();
      }

      // Verify facets toggle aria-controls links to facetsBody id
      const facetsToggle = page.locator('.autogifter-floral-facets-toggle').first();
      await expect(facetsToggle).toBeVisible();
      const controlsId = await facetsToggle.getAttribute('aria-controls');
      expect(controlsId).toBe('autogifter-modal-facets-body');
      await facetsToggle.click();

      const facetsBody = page.locator(`#${controlsId}`);
      await expect(facetsBody).toBeVisible();

      // Verify all 4 facet groups have role="group" and aria-labelledby linked to their label
      const facetGroupChecks = await page.evaluate((bodyId) => {
        const host = document.getElementById('autogifter-modal-host');
        const root = host?.shadowRoot;
        const body = root?.getElementById(bodyId);
        if (!body) return [];
        return Array.from(body.querySelectorAll('.autogifter-facet-group')).map((grp) => {
          const labelledBy = grp.getAttribute('aria-labelledby') || '';
          const lbl = labelledBy ? root?.getElementById(labelledBy) : null;
          return {
            role: grp.getAttribute('role'),
            labelledBy,
            labelText: lbl ? lbl.textContent?.trim() : null,
          };
        });
      }, controlsId!);
      expect(facetGroupChecks).toHaveLength(4);
      for (const grp of facetGroupChecks) {
        expect(grp.role).toBe('group');
        expect(grp.labelledBy).toBeTruthy();
        expect(grp.labelText).toBeTruthy();
      }

      // Toggling a facet pill preserves focus on the rebuilt pill inside ShadowRoot
      const firstFacetPill = facetsBody.locator('.autogifter-facet-pill').first();
      const targetKey = await firstFacetPill.getAttribute('data-facet-key');
      const targetVal = await firstFacetPill.getAttribute('data-facet-value');
      await firstFacetPill.focus();
      await firstFacetPill.click();

      const activeAfterFacetToggle = await page.evaluate(() => {
        const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
        const active = root?.activeElement as HTMLElement | null;
        return active
          ? {
              tag: active.tagName,
              key: active.getAttribute('data-facet-key'),
              val: active.getAttribute('data-facet-value'),
              pressed: active.getAttribute('aria-pressed'),
            }
          : null;
      });
      expect(activeAfterFacetToggle).not.toBeNull();
      expect(activeAfterFacetToggle?.key).toBe(targetKey);
      expect(activeAfterFacetToggle?.val).toBe(targetVal);
      expect(activeAfterFacetToggle?.pressed).toBe('true');

      // Clicking Clear all filters preserves focus inside ShadowRoot (never drops to null or BODY)
      const clearFiltersBtn = facetsBody.locator('.autogifter-empty-reset-btn').first();
      await clearFiltersBtn.focus();
      await clearFiltersBtn.click();
      const activeAfterClear = await page.evaluate(() => {
        const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
        return root?.activeElement?.tagName || null;
      });
      expect(activeAfterClear).toBe('BUTTON');

      await expectZeroWcagViolations(page, 'Google Calendar modal expanded floral facets');

      // Open inline edit form -> focuses recipient name input
      const modalEditBtn = page.locator('.autogifter-btn-modal-edit').first();
      await modalEditBtn.click();
      const editForm = page.locator('.autogifter-modal-edit-form').first();
      await expect(editForm).toBeVisible();
      const modalNameInput = editForm.locator('#autogifter-modal-edit-name');
      await expect(modalNameInput).toBeFocused();

      // Occasion radiogroup arrow-key navigation & roving tabindex
      const modalOccRadios = editForm.locator('.autogifter-modal-occasion-pills [role="radio"]');
      await expect(modalOccRadios).toHaveCount(3);
      await modalOccRadios.nth(0).focus();
      await page.keyboard.press('ArrowRight');
      await expect(modalOccRadios.nth(1)).toBeFocused();
      await expect(modalOccRadios.nth(1)).toHaveAttribute('aria-checked', 'true');
      await expect(modalOccRadios.nth(1)).toHaveAttribute('tabindex', '0');
      await expect(modalOccRadios.nth(0)).toHaveAttribute('tabindex', '-1');

      // Empty recipient name sets aria-invalid, aria-describedby, and focuses name input
      await modalNameInput.fill('   ');
      await editForm.locator('.autogifter-btn-modal-save').click();
      const modalErr = editForm.locator('#autogifter-modal-edit-error');
      await expect(modalErr).toBeVisible();
      await expect(modalNameInput).toHaveAttribute('aria-invalid', 'true');
      await expect(modalNameInput).toHaveAttribute(
        'aria-describedby',
        'autogifter-modal-edit-error'
      );
      await expect(modalNameInput).toBeFocused();

      // Invalid date (Feb 31) sets aria-invalid, aria-describedby, and focuses day select
      await modalNameInput.fill('Sarah');
      await editForm.locator('#autogifter-modal-edit-month').selectOption('2');
      await editForm.locator('#autogifter-modal-edit-day').selectOption('31');
      await editForm.locator('.autogifter-btn-modal-save').click();
      await expect(modalErr).toBeVisible();
      const modalDaySel = editForm.locator('#autogifter-modal-edit-day');
      await expect(modalDaySel).toHaveAttribute('aria-invalid', 'true');
      await expect(modalDaySel).toHaveAttribute('aria-describedby', 'autogifter-modal-edit-error');
      await expect(modalDaySel).toBeFocused();

      // Two-step delete confirmation moves focus to Confirm Delete and Keep Event restores focus to Delete Event
      const modalDelBtn = editForm.locator('.autogifter-btn-modal-delete');
      await modalDelBtn.click();
      await expect(editForm.locator('.autogifter-btn-modal-confirm-delete')).toBeFocused();
      await editForm.locator('[data-action="modal-cancel-delete"]').click();
      await expect(modalDelBtn).toBeFocused();

      // Cancel inline edit restores focus to Edit Event button
      await editForm.locator('[data-action="modal-cancel-edit"]').click();
      await expect(editForm).toHaveCount(0);
      await expect(modalEditBtn).toBeFocused();
    } finally {
      harness.clearCalendarApiMock();
      await harness.stubServiceWorkerAuthToken('');
      await page.close();
    }
  });

  test('Popup light and dark interactive borders and rose rest/hover states meet WCAG 2.2 AA contrast', async () => {
    test.setTimeout(60000);
    for (const theme of ['light', 'dark'] as const) {
      const popup = await openSeededPopup(context, extensionId, theme);
      try {
        // Seed a sent gift entry with tracking URL and reorder metadata so Gift Tracker controls render
        await popup.evaluate(async () => {
          const { chrome: chromeApi } = globalThis as unknown as ChromeExtensionGlobal;
          await new Promise<void>((resolve) =>
            chromeApi.storage.local.set(
              {
                autogifter_gift_history: [
                  {
                    id: 'gift-a11y-1',
                    eventId: 'evt-a11y-sent-maya',
                    recipientName: 'Maya',
                    celebrationType: 'birthday',
                    occasion: 'birthday',
                    giftName: 'Best Day Bouquet',
                    partnerId: 'floristone',
                    productCode: 'F1-505',
                    price: 59.99,
                    status: 'shipped',
                    trackingUrl: 'https://www.ups.com/track?tracknum=1Z999AA10123456784',
                    sentAt: new Date().toISOString(),
                  },
                ],
              },
              () => resolve()
            )
          );
        });
        await popup.reload({ waitUntil: 'domcontentloaded' });
        await expect(popup.locator('.celebration-card').first()).toBeVisible({ timeout: 8000 });

        // Expand celebration card
        await popup.locator('.celebration-card .card-accordion-trigger').first().click();

        // Ensure Greeting subtab is active for Notes / Add Tag / Delivery Details controls
        const greetingTab = popup.locator('.card-subtab-btn[data-subtab="greeting"]').first();
        if (await greetingTab.isVisible().catch(() => false)) {
          await greetingTab.click();
        }
        await expect(popup.locator('.popup-add-tag-btn').first()).toBeVisible();

        // Expand delivery details if collapsed
        const deliveryToggle = popup.locator('.popup-delivery-toggle-btn').first();
        if (await deliveryToggle.isVisible().catch(() => false)) {
          const expanded = await deliveryToggle.getAttribute('aria-expanded');
          if (expanded !== 'true') {
            await deliveryToggle.click();
          }
        }

        // Expand Sent Gifts History section
        await expect(popup.locator('#sentHistorySection')).toBeVisible();
        await popup.locator('#sentHistoryToggle').click();
        await expect(popup.locator('.gift-tracker-send-again-btn').first()).toBeVisible();

        const computeContrast = async (
          selector: string,
          prop: 'color' | 'borderTopColor',
          hover = false
        ) => {
          const loc = popup.locator(selector).first();
          await expect(loc).toBeVisible();
          if (hover) {
            await loc.hover();
          }
          return popup.evaluate(
            ({ sel, cssProp }) => {
              const parseRgba = (str: string) => {
                const m = str.match(
                  /rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)/
                );
                if (!m) return null;
                return {
                  r: Number(m[1]),
                  g: Number(m[2]),
                  b: Number(m[3]),
                  a: m[4] !== undefined ? Number(m[4]) : 1,
                };
              };
              const blend = (
                fg: { r: number; g: number; b: number; a: number },
                bg: { r: number; g: number; b: number }
              ) => ({
                r: fg.r * fg.a + bg.r * (1 - fg.a),
                g: fg.g * fg.a + bg.g * (1 - fg.a),
                b: fg.b * fg.a + bg.b * (1 - fg.a),
              });
              const lum = (c: { r: number; g: number; b: number }) => {
                const lin = [c.r, c.g, c.b].map((v) => {
                  const s = v / 255;
                  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
                });
                return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
              };
              const resolveEffectiveBg = (el: HTMLElement) => {
                const layers: Array<{ r: number; g: number; b: number; a: number }> = [];
                let cur: HTMLElement | null = el;
                while (cur) {
                  const bg = parseRgba(getComputedStyle(cur).backgroundColor);
                  if (bg && bg.a > 0) {
                    layers.unshift(bg);
                    if (bg.a >= 1) break;
                  }
                  cur = cur.parentElement;
                }
                let acc = { r: 255, g: 255, b: 255 };
                for (const layer of layers) {
                  acc = blend(layer, acc);
                }
                return acc;
              };

              const el = document.querySelector(sel) as HTMLElement | null;
              if (!el) return 0;
              const style = getComputedStyle(el);
              const fgRaw = parseRgba(style[cssProp]);
              if (!fgRaw) return 0;
              const bgRef =
                cssProp === 'borderTopColor' && el.parentElement
                  ? resolveEffectiveBg(el.parentElement)
                  : resolveEffectiveBg(el);
              const fg = fgRaw.a < 1 ? blend(fgRaw, bgRef) : fgRaw;
              const l1 = Math.max(lum(fg), lum(bgRef));
              const l2 = Math.min(lum(fg), lum(bgRef));
              return (l1 + 0.05) / (l2 + 0.05);
            },
            { sel: selector, cssProp: prop }
          );
        };

        // Text / hover contrast >= 4.5:1 (SC 1.4.3) on Greeting subtab & Sent Gifts Tracker
        expect(
          await computeContrast('.gift-tracker-send-again-btn', 'color', false)
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          await computeContrast('.gift-tracker-send-again-btn', 'color', true)
        ).toBeGreaterThanOrEqual(4.5);
        expect(await computeContrast('.popup-add-tag-btn', 'color', true)).toBeGreaterThanOrEqual(
          4.5
        );
        expect(
          await computeContrast('.gift-tracker-track-link', 'color', true)
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          await computeContrast('.gift-tracker-inline-link', 'color', true)
        ).toBeGreaterThanOrEqual(4.5);

        // Interactive control border contrast >= 3.0:1 (SC 1.4.11) on Greeting subtab
        expect(
          await computeContrast('.popup-add-tag-btn', 'borderTopColor', false)
        ).toBeGreaterThanOrEqual(3.0);
        if (
          await popup
            .locator('.popup-delivery-input')
            .first()
            .isVisible()
            .catch(() => false)
        ) {
          expect(
            await computeContrast('.popup-delivery-input', 'borderTopColor', false)
          ).toBeGreaterThanOrEqual(3.0);
        }

        await expectZeroWcagViolations(
          popup,
          `Popup Greeting subtab & gift tracker (${theme} theme)`
        );

        // Switch to Gifts subtab and verify budget chips, sort select, and checkout copy button contrast
        const giftsTab = popup.locator('.card-subtab-btn[data-subtab="gifts"]').first();
        await giftsTab.click();
        await expect(popup.locator('.popup-budget-chip:not(.active)').first()).toBeVisible();
        expect(
          await computeContrast('.popup-budget-chip:not(.active)', 'color', true)
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          await computeContrast('.popup-budget-chip:not(.active)', 'borderTopColor', false)
        ).toBeGreaterThanOrEqual(3.0);
        expect(
          await computeContrast('.popup-sort-select', 'borderTopColor', false)
        ).toBeGreaterThanOrEqual(3.0);
        if (
          await popup
            .locator('.popup-checkout-copy-btn')
            .first()
            .isVisible()
            .catch(() => false)
        ) {
          expect(
            await computeContrast('.popup-checkout-copy-btn', 'borderTopColor', false)
          ).toBeGreaterThanOrEqual(3.0);
        }

        await expectZeroWcagViolations(popup, `Popup Gifts subtab & gift tracker (${theme} theme)`);
      } finally {
        await popup.close();
      }
    }
  });

  test('Calendar Modal light and dark active chips, interactive borders, and reduced-motion meet WCAG 2.2 AA', async () => {
    for (const theme of ['light', 'dark'] as const) {
      const page = await context.newPage();
      try {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.goto('https://calendar.google.com/calendar/u/0/r', {
          waitUntil: 'domcontentloaded',
        });

        if (theme === 'dark') {
          await page.evaluate(() => {
            const mainEl = document.querySelector('[role="main"]') as HTMLElement | null;
            if (mainEl) mainEl.style.backgroundColor = '#131314';
            document.body.style.backgroundColor = '#131314';
            document.documentElement.style.backgroundColor = '#131314';
          });
        }

        const sarahBadge = page.locator(
          '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
        );
        await expect(sarahBadge).toBeVisible({ timeout: 5000 });
        await sarahBadge.click();

        const modalCard = page.locator('.autogifter-modal-card');
        await expect(modalCard).toBeVisible({ timeout: 5000 });

        const metrics = await page.evaluate(() => {
          const parseRgba = (str: string) => {
            const m = str.match(
              /rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)/
            );
            if (!m) return null;
            return {
              r: Number(m[1]),
              g: Number(m[2]),
              b: Number(m[3]),
              a: m[4] !== undefined ? Number(m[4]) : 1,
            };
          };
          const blend = (
            fg: { r: number; g: number; b: number; a: number },
            bg: { r: number; g: number; b: number }
          ) => ({
            r: fg.r * fg.a + bg.r * (1 - fg.a),
            g: fg.g * fg.a + bg.g * (1 - fg.a),
            b: fg.b * fg.a + bg.b * (1 - fg.a),
          });
          const lum = (c: { r: number; g: number; b: number }) => {
            const lin = [c.r, c.g, c.b].map((v) => {
              const s = v / 255;
              return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
          };
          const resolveBg = (el: HTMLElement | null) => {
            const layers: Array<{ r: number; g: number; b: number; a: number }> = [];
            let cur: HTMLElement | null = el;
            while (cur) {
              const bg = parseRgba(getComputedStyle(cur).backgroundColor);
              if (bg && bg.a > 0) {
                layers.unshift(bg);
                if (bg.a >= 1) break;
              }
              cur = cur.parentElement;
            }
            let acc = { r: 255, g: 255, b: 255 };
            for (const layer of layers) {
              acc = blend(layer, acc);
            }
            return acc;
          };
          const contrast = (
            fgRaw: { r: number; g: number; b: number; a: number } | null,
            bg: { r: number; g: number; b: number }
          ) => {
            if (!fgRaw) return 0;
            const fg = fgRaw.a < 1 ? blend(fgRaw, bg) : fgRaw;
            const l1 = Math.max(lum(fg), lum(bg));
            const l2 = Math.min(lum(fg), lum(bg));
            return (l1 + 0.05) / (l2 + 0.05);
          };

          const host = document.getElementById('autogifter-modal-host');
          const root = host?.shadowRoot;
          if (!root) return null;

          const card = root.querySelector('.autogifter-modal-card') as HTMLElement;
          const activeChip = root.querySelector(
            'button.autogifter-budget-chip.active'
          ) as HTMLElement | null;
          const inactiveTab = root.querySelector(
            '.autogifter-tab-btn:not(.active)'
          ) as HTMLElement | null;
          const markSentBtn = root.querySelector(
            '.autogifter-btn-mark-sent, .autogifter-btn-quick-log'
          ) as HTMLElement | null;
          const deleteBtn = root.querySelector(
            '.autogifter-btn-modal-delete'
          ) as HTMLElement | null;

          return {
            modalAnimationName: getComputedStyle(card).animationName,
            activeChipTextContrast: activeChip
              ? contrast(parseRgba(getComputedStyle(activeChip).color), resolveBg(activeChip))
              : 0,
            inactiveTabBorderContrast: inactiveTab
              ? contrast(
                  parseRgba(getComputedStyle(inactiveTab).borderTopColor),
                  resolveBg(inactiveTab.parentElement)
                )
              : 0,
            markSentBorderContrast: markSentBtn
              ? contrast(
                  parseRgba(getComputedStyle(markSentBtn).borderTopColor),
                  resolveBg(markSentBtn.parentElement)
                )
              : 0,
            deleteBorderContrast: deleteBtn
              ? contrast(
                  parseRgba(getComputedStyle(deleteBtn).borderTopColor),
                  resolveBg(deleteBtn.parentElement)
                )
              : 0,
          };
        });

        expect(metrics).not.toBeNull();
        expect(metrics!.modalAnimationName).toBe('none');
        expect(metrics!.activeChipTextContrast).toBeGreaterThanOrEqual(4.5);
        expect(metrics!.inactiveTabBorderContrast).toBeGreaterThanOrEqual(3.0);
        expect(metrics!.markSentBorderContrast).toBeGreaterThanOrEqual(3.0);
        expect(metrics!.deleteBorderContrast).toBeGreaterThanOrEqual(3.0);

        await expectZeroWcagViolations(
          page,
          `Calendar Modal Flowers/All tab (${theme}, reducedMotion)`
        );

        // Switch to Addressless tab and check .autogifter-addressless-chip border contrast >= 3.0:1
        const addrTab = page.locator('#autogifter-tab-addressless');
        if (await addrTab.isVisible().catch(() => false)) {
          await addrTab.click();
          const addrChipBorderContrast = await page.evaluate(() => {
            const parseRgba = (str: string) => {
              const m = str.match(
                /rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)/
              );
              if (!m) return null;
              return {
                r: Number(m[1]),
                g: Number(m[2]),
                b: Number(m[3]),
                a: m[4] !== undefined ? Number(m[4]) : 1,
              };
            };
            const blend = (
              fg: { r: number; g: number; b: number; a: number },
              bg: { r: number; g: number; b: number }
            ) => ({
              r: fg.r * fg.a + bg.r * (1 - fg.a),
              g: fg.g * fg.a + bg.g * (1 - fg.a),
              b: fg.b * fg.a + bg.b * (1 - fg.a),
            });
            const lum = (c: { r: number; g: number; b: number }) => {
              const lin = [c.r, c.g, c.b].map((v) => {
                const s = v / 255;
                return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
              });
              return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
            };
            const resolveBg = (el: HTMLElement | null) => {
              const layers: Array<{ r: number; g: number; b: number; a: number }> = [];
              let cur: HTMLElement | null = el;
              while (cur) {
                const bg = parseRgba(getComputedStyle(cur).backgroundColor);
                if (bg && bg.a > 0) {
                  layers.unshift(bg);
                  if (bg.a >= 1) break;
                }
                cur = cur.parentElement;
              }
              let acc = { r: 255, g: 255, b: 255 };
              for (const layer of layers) {
                acc = blend(layer, acc);
              }
              return acc;
            };
            const root = document.getElementById('autogifter-modal-host')?.shadowRoot;
            const chip = root?.querySelector(
              '.autogifter-addressless-chip:not(.active)'
            ) as HTMLElement | null;
            if (!chip) return 0;
            const fgRaw = parseRgba(getComputedStyle(chip).borderTopColor);
            if (!fgRaw) return 0;
            const bg = resolveBg(chip.parentElement);
            const fg = fgRaw.a < 1 ? blend(fgRaw, bg) : fgRaw;
            const l1 = Math.max(lum(fg), lum(bg));
            const l2 = Math.min(lum(fg), lum(bg));
            return (l1 + 0.05) / (l2 + 0.05);
          });
          expect(addrChipBorderContrast).toBeGreaterThanOrEqual(3.0);
          await expectZeroWcagViolations(
            page,
            `Calendar Modal Addressless tab (${theme}, reducedMotion)`
          );
        }
      } finally {
        await page.close();
      }
    }
  });
});
