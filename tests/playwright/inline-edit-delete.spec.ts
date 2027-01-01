import { test, expect } from '@playwright/test';
import { ExtensionTestHarness, launchExtensionHarness } from './helpers/extensionHarness';

function formatIsoDate(offsetDays: number): string {
  const dt = new Date(Date.now() + offsetDays * 86400000);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

test.describe('Inline Edit, Delete & Undo E2E (Popup & Calendar Modal)', () => {
  let harness: ExtensionTestHarness;

  test.beforeAll(async () => {
    harness = await launchExtensionHarness({
      profilePrefix: 'yearly-pw-inline-edit-',
    });
  });

  test.beforeEach(async () => {
    harness.clearCalendarApiMock();
    await harness.clearStorage();
  });

  test.afterEach(async () => {
    harness.clearCalendarApiMock();
  });

  test.afterAll(async () => {
    if (harness) {
      await harness.close();
    }
  });

  test('Popup inline edit submits PATCH, updates UI & storage, and Undo reverts the edit', async () => {
    const initialDate = formatIsoDate(12);
    const patchCalls: Array<{ url: string; body: Record<string, any> }> = [];

    harness.setCalendarApiMock((url, _headers, method, postData) => {
      if (method === 'PATCH' && url.includes('/calendars/primary/events/evt-inline-1')) {
        const parsed = postData ? JSON.parse(postData) : {};
        patchCalls.push({ url, body: parsed });
        return {
          status: 200,
          body: {
            id: 'evt-inline-1',
            summary: parsed.summary || "Sarah's Birthday",
            description: parsed.description ?? '',
            start: parsed.start || { date: initialDate },
            end: parsed.end || { date: formatIsoDate(13) },
            recurrence: parsed.recurrence || [],
          },
        };
      }
      return null;
    });

    const popup = await harness.openPopup({
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [
          {
            id: 'evt-inline-1',
            rawTitle: "Sarah's Birthday",
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            date: initialDate,
            daysUntil: 12,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
            description: 'Initial note',
          },
        ],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      const card = popup.locator('.celebration-card').first();
      await expect(card).toBeVisible({ timeout: 8000 });
      await expect(card).toContainText('Sarah');

      await card.locator('.card-edit-btn').click();
      const form = card.locator('.inline-edit-form');
      await expect(form).toBeVisible();

      const targetDate = new Date(Date.now() + 20 * 86400000);
      await form.locator('input[id$="-edit-name"]').fill('Sarah Lin');
      await form.locator('.occasion-pill-btn[data-occasion="anniversary"]').click();
      await form
        .locator('select[id$="-edit-month"]')
        .selectOption(String(targetDate.getMonth() + 1));
      await form.locator('select[id$="-edit-day"]').selectOption(String(targetDate.getDate()));
      await form.locator('input[id$="-edit-notes"]').fill('Prefers peonies');
      await form.locator('.btn-inline-save').click();

      await expect(form).toHaveCount(0);
      await expect(popup.locator('.celebration-card').first()).toContainText('Sarah Lin');
      await expect(popup.locator('#undoToast')).toBeVisible();
      await expect(popup.locator('#undoToastMessage')).toContainText('Sarah Lin');

      expect(patchCalls).toHaveLength(1);
      expect(patchCalls[0].body.summary).toContain('Sarah Lin');
      expect(patchCalls[0].body.summary).toContain('Anniversary');
      expect(patchCalls[0].body.description).toContain('Prefers peonies');

      const storedAfterEdit = await harness.getLocalStorage(['autogifter_cached_celebrations']);
      const cachedAfterEdit = (storedAfterEdit.autogifter_cached_celebrations as any[]) || [];
      expect(cachedAfterEdit).toHaveLength(1);
      expect(cachedAfterEdit[0].recipientName).toBe('Sarah Lin');
      expect(cachedAfterEdit[0].celebrationType).toBe('anniversary');

      // Click Undo toast to revert PATCH
      await popup.locator('#undoDismissBtn').click();

      await expect(popup.locator('.celebration-card').first()).toContainText('Sarah');
      await expect(popup.locator('.celebration-card').first()).not.toContainText('Sarah Lin');
      expect(patchCalls).toHaveLength(2);
      expect(patchCalls[1].body.summary).toBe("Sarah's Birthday");

      const storedAfterUndo = await harness.getLocalStorage(['autogifter_cached_celebrations']);
      const cachedAfterUndo = (storedAfterUndo.autogifter_cached_celebrations as any[]) || [];
      expect(cachedAfterUndo).toHaveLength(1);
      expect(cachedAfterUndo[0].rawTitle).toBe("Sarah's Birthday");
    } finally {
      await popup.close();
    }
  });

  test('Popup inline delete confirms DELETE, removes card & cache entry, and Undo restores via POST', async () => {
    const initialDate = formatIsoDate(9);
    const deleteCalls: string[] = [];
    const restorePosts: Array<{ url: string; body: Record<string, any> }> = [];

    harness.setCalendarApiMock((url, _headers, method, postData) => {
      if (method === 'DELETE' && url.includes('/calendars/primary/events/evt-del-1')) {
        deleteCalls.push(url);
        return { status: 204, body: {} };
      }
      if (method === 'POST' && url.includes('/calendars/primary/events')) {
        const parsed = postData ? JSON.parse(postData) : {};
        restorePosts.push({ url, body: parsed });
        return {
          status: 200,
          body: {
            id: 'evt-del-1-restored',
            summary: parsed.summary,
            description: parsed.description || '',
            start: parsed.start,
            end: parsed.end,
            recurrence: parsed.recurrence,
          },
        };
      }
      return null;
    });

    const popup = await harness.openPopup({
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [
          {
            id: 'evt-del-1',
            rawTitle: "Marcus's Birthday",
            recipientName: 'Marcus',
            celebrationType: 'birthday',
            date: initialDate,
            daysUntil: 9,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
          },
        ],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      const card = popup.locator('.celebration-card', { hasText: 'Marcus' });
      await expect(card).toBeVisible({ timeout: 8000 });

      await card.locator('.card-edit-btn').click();
      const form = card.locator('.inline-edit-form');
      await expect(form).toBeVisible();

      await form.locator('.btn-inline-delete').click();
      const confirmBox = form.locator('.inline-delete-confirm');
      await expect(confirmBox).toBeVisible();

      await confirmBox.locator('.btn-confirm-delete').click();

      await expect(popup.locator('.celebration-card', { hasText: 'Marcus' })).toHaveCount(0);
      await expect(popup.locator('#undoToast')).toBeVisible();
      await expect(popup.locator('#undoToastMessage')).toContainText("Deleted Marcus's Birthday");
      expect(deleteCalls).toHaveLength(1);

      const storedAfterDelete = await harness.getLocalStorage(['autogifter_cached_celebrations']);
      expect((storedAfterDelete.autogifter_cached_celebrations as any[]) || []).toHaveLength(0);

      // Click Undo to restore deleted event via POST
      await popup.locator('#undoDismissBtn').click();

      await expect(popup.locator('.celebration-card', { hasText: 'Marcus' })).toHaveCount(1, {
        timeout: 8000,
      });
      expect(restorePosts).toHaveLength(1);
      expect(restorePosts[0].body.summary).toContain('Marcus');

      const storedAfterRestore = await harness.getLocalStorage(['autogifter_cached_celebrations']);
      const cachedAfterRestore = (storedAfterRestore.autogifter_cached_celebrations as any[]) || [];
      expect(cachedAfterRestore).toHaveLength(1);
      expect(cachedAfterRestore[0].recipientName).toBe('Marcus');
    } finally {
      await popup.close();
    }
  });

  test('Calendar modal inline edit, delete, and Undo route PATCH/DELETE/POST through MV3 background worker', async () => {
    await harness.stubServiceWorkerAuthToken('mock-modal-oauth-token');

    const patchPayloads: Array<Record<string, any>> = [];
    const deleteUrls: string[] = [];
    const postPayloads: Array<Record<string, any>> = [];

    harness.setCalendarApiMock((url, _headers, method, postData) => {
      if (method === 'PATCH' && url.includes('/calendars/primary/events/evt-sarah-bday')) {
        const parsed = postData ? JSON.parse(postData) : {};
        patchPayloads.push(parsed);
        return {
          status: 200,
          body: {
            id: 'evt-sarah-bday',
            summary: parsed.summary || "Sarah's Birthday",
            description: parsed.description ?? '',
            start: parsed.start || { date: '2026-10-12' },
            end: parsed.end || { date: '2026-10-13' },
            recurrence: parsed.recurrence || [],
          },
        };
      }
      if (method === 'DELETE' && url.includes('/calendars/primary/events/evt-sarah-bday')) {
        deleteUrls.push(url);
        return { status: 204, body: {} };
      }
      if (method === 'POST' && url.includes('/calendars/primary/events')) {
        const parsed = postData ? JSON.parse(postData) : {};
        postPayloads.push(parsed);
        return {
          status: 200,
          body: {
            id: 'evt-sarah-bday-restored',
            summary: parsed.summary,
            description: parsed.description || '',
            start: parsed.start || { date: '2026-10-12' },
            end: parsed.end || { date: '2026-10-13' },
          },
        };
      }
      return null;
    });

    await harness.setSyncStorage({ hasConnectedCalendar: true });
    await harness.setLocalStorage({
      autogifter_cached_celebrations: [
        {
          id: 'evt-sarah-bday',
          rawTitle: "Sarah's Birthday 🎂",
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: '2026-10-12',
          daysUntil: 15,
          calendarId: 'primary',
          calendarName: 'Primary Calendar',
        },
      ],
      autogifter_cache_updated_at: Date.now(),
    });

    const calPage = await harness.openCalendarFixture();
    try {
      const sarahBadge = calPage.locator(
        '[data-eventid="evt-sarah-bday"] + button.autogifter-badge[type="button"]'
      );
      await expect(sarahBadge).toBeVisible({ timeout: 5000 });
      await sarahBadge.click();

      const modalCard = calPage.locator('.autogifter-modal-card');
      await expect(modalCard).toBeVisible({ timeout: 5000 });

      // 1. Inline edit in Calendar modal -> PATCH + Undo revert PATCH
      await calPage.locator('.autogifter-btn-modal-edit').click();
      await expect(calPage.locator('.autogifter-modal-edit-form')).toBeVisible();
      await calPage.locator('#autogifter-modal-edit-name').fill('Sarah Park');
      await calPage.locator('#autogifter-modal-edit-notes').fill('Loves orchids');
      await calPage.locator('.autogifter-btn-modal-save').click();

      await expect(calPage.locator('.autogifter-modal-undo-banner')).toBeVisible({ timeout: 5000 });
      await expect(calPage.locator('.autogifter-modal-undo-banner')).toContainText('Sarah Park');
      expect(patchPayloads).toHaveLength(1);
      expect(patchPayloads[0].summary).toContain('Sarah Park');
      expect(patchPayloads[0].description).toContain('Loves orchids');

      await calPage.locator('.autogifter-btn-modal-undo').click();
      await expect(calPage.locator('.autogifter-modal-undo-banner')).toBeHidden({ timeout: 5000 });
      expect(patchPayloads).toHaveLength(2);
      expect(patchPayloads[1].summary).toContain('Sarah');

      // 2. Inline delete in Calendar modal -> DELETE + Undo restore POST
      await calPage.locator('.autogifter-btn-modal-delete').click();
      await expect(calPage.locator('.autogifter-modal-delete-confirm')).toBeVisible();
      await calPage.locator('.autogifter-btn-modal-confirm-delete').click();

      await expect(calPage.locator('.autogifter-modal-undo-banner')).toBeVisible({ timeout: 5000 });
      await expect(calPage.locator('.autogifter-modal-undo-banner')).toContainText('Deleted');
      expect(deleteUrls).toHaveLength(1);

      await calPage.screenshot({ path: '/tmp/playwright-modal-delete-undo.png' });

      await calPage.locator('.autogifter-btn-modal-undo').click();
      await expect(calPage.locator('.autogifter-modal-undo-banner')).toBeHidden({ timeout: 5000 });
      await expect(calPage.locator('.autogifter-btn-modal-edit')).toBeVisible();
      expect(postPayloads).toHaveLength(1);
      expect(postPayloads[0].summary).toContain('Sarah');
    } finally {
      await calPage.close();
    }
  });
});
