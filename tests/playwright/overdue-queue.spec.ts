import { test, expect } from '@playwright/test';
import { ExtensionTestHarness, launchExtensionHarness } from './helpers/extensionHarness';

function formatIsoDate(offsetDays: number): string {
  const dt = new Date(Date.now() + offsetDays * 86400000);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

test.describe('Overdue Queue, Belated Actions, Snooze & Dismiss Persistence E2E', () => {
  let harness: ExtensionTestHarness;

  test.beforeAll(async () => {
    harness = await launchExtensionHarness({
      profilePrefix: 'yearly-pw-overdue-queue-',
    });
  });

  test.beforeEach(async () => {
    harness.clearCalendarApiMock();
    await harness.clearStorage();
  });

  test.afterAll(async () => {
    if (harness) {
      await harness.close();
    }
  });

  test('Excludes overdue events from default Upcoming view, isolates them under Overdue filter, and completes belated Mark as Sent action', async () => {
    const overdueDate = formatIsoDate(-2);
    const upcomingDate = formatIsoDate(10);

    const popup = await harness.openPopup({
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [
          {
            id: 'evt-overdue-1',
            rawTitle: "Daniel's Birthday",
            recipientName: 'Daniel',
            celebrationType: 'birthday',
            date: overdueDate,
            daysUntil: -2,
            overdueDays: 2,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
          },
          {
            id: 'evt-upcoming-1',
            rawTitle: "Clara's Anniversary",
            recipientName: 'Clara',
            celebrationType: 'anniversary',
            date: upcomingDate,
            daysUntil: 10,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
          },
        ],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      // Default Upcoming view excludes past events (daysUntil < 0) and shows only upcoming celebrations
      await expect(popup.locator('.celebration-card', { hasText: 'Clara' })).toBeVisible({
        timeout: 8000,
      });
      await expect(popup.locator('.overdue-queue-section')).toHaveCount(0);
      await expect(popup.locator('.celebration-card', { hasText: 'Daniel' })).toHaveCount(0);

      await popup.screenshot({ path: '/tmp/after-popup-open.png' });

      // Filter to Overdue status only -> shows overdue queue section with Daniel
      await popup.locator('#filterDrawerToggleBtn').click();
      await popup.locator('.status-filter-chip[data-status="overdue"]').click();
      const overdueSection = popup.locator('.overdue-queue-section');
      await expect(overdueSection).toBeVisible({ timeout: 5000 });
      await expect(overdueSection.locator('.overdue-queue-count')).toHaveText('1');

      const overdueCard = overdueSection.locator('.celebration-card--overdue');
      await expect(overdueCard).toHaveCount(1);
      await expect(overdueCard).toContainText('Daniel');
      await expect(overdueCard.locator('.overdue-pill')).toContainText('2 days ago');
      await expect(popup.locator('.celebration-card', { hasText: 'Clara' })).toHaveCount(0);

      await popup.screenshot({ path: '/tmp/playwright-overdue-queue.png' });

      // Run belated action: open greeting subtab (verify personalized greeting renders) then Mark as Sent
      const filteredOverdueCard = popup.locator('.celebration-card--overdue', {
        hasText: 'Daniel',
      });
      await filteredOverdueCard.locator('.card-accordion-trigger').click();
      await filteredOverdueCard.locator('.card-subtab-btn[data-subtab="greeting"]').click();
      await expect(filteredOverdueCard.locator('.greeting-preview-box')).not.toHaveValue('');

      await filteredOverdueCard.locator('.btn-mark-sent').click();
      await expect(popup.locator('#undoToast')).toBeVisible();
      await expect(popup.locator('#undoToastMessage')).toContainText("Marked 'Daniel' as sent");
      await expect(popup.locator('.overdue-queue-section')).toHaveCount(0);

      // Verify belated gift persisted in chrome.storage.local
      const stored = await harness.getLocalStorage(['autogifter_gift_history']);
      const history = (stored.autogifter_gift_history as any[]) || [];
      expect(history).toHaveLength(1);
      expect(history[0].eventId).toBe('evt-overdue-1');
      expect(history[0].recipientName).toBe('Daniel');
      expect(['ordered', 'sent']).toContain(history[0].status);
    } finally {
      await popup.close();
    }
  });

  test('Persists snooze/unsnooze and dismiss states across popup reloads', async () => {
    const overdueDate1 = formatIsoDate(-1);
    const overdueDate2 = formatIsoDate(-3);

    const popup = await harness.openPopup({
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [
          {
            id: 'evt-overdue-snooze',
            rawTitle: "Owen's Birthday",
            recipientName: 'Owen',
            celebrationType: 'birthday',
            date: overdueDate1,
            daysUntil: -1,
            overdueDays: 1,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
          },
          {
            id: 'evt-overdue-dismiss',
            rawTitle: "Priya's Birthday",
            recipientName: 'Priya',
            celebrationType: 'birthday',
            date: overdueDate2,
            daysUntil: -3,
            overdueDays: 3,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
          },
        ],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      // Past events are excluded from default Upcoming view; switch to Overdue filter
      await expect(popup.locator('.overdue-queue-section')).toHaveCount(0);
      await popup.locator('#filterDrawerToggleBtn').click();
      await popup.locator('.status-filter-chip[data-status="overdue"]').click();
      await expect(popup.locator('.overdue-queue-count')).toHaveText('2', { timeout: 8000 });

      // 1. Snooze Owen until Tomorrow
      const owenCard = popup.locator('.celebration-card', { hasText: 'Owen' });
      await owenCard.locator('.card-snooze-btn').click();
      await expect(owenCard.locator('.card-snooze-popover')).toBeVisible();
      await owenCard.locator('[data-snooze-preset="tomorrow"]').click();

      await expect(popup.locator('#undoToastMessage')).toContainText("Snoozed 'Owen'");
      await expect(popup.locator('.overdue-queue-count')).toHaveText('1');

      const snoozedStorage = await harness.getLocalStorage(['autogifter_snoozed_events']);
      const snoozedMap = (snoozedStorage.autogifter_snoozed_events as Record<string, any>) || {};
      expect(Object.keys(snoozedMap).length).toBe(1);
      expect(Object.values(snoozedMap)[0].preset).toBe('tomorrow');

      // 2. Dismiss Priya from the overdue queue
      const priyaCard = popup.locator('.celebration-card', { hasText: 'Priya' });
      await priyaCard.locator('.card-dismiss-btn').click();
      await expect(popup.locator('.overdue-queue-section')).toHaveCount(0);

      const dismissedStorage = await harness.getLocalStorage(['autogifter_ignored_events']);
      const ignoredList = (dismissedStorage.autogifter_ignored_events as any[]) || [];
      expect(ignoredList.some((entry) => entry.id === 'evt-overdue-dismiss')).toBe(true);

      // 3. Reload popup and verify both Snoozed and Dismissed states persist
      await popup.reload({ waitUntil: 'domcontentloaded' });
      await expect(popup.locator('.overdue-queue-section')).toHaveCount(0);

      await popup.locator('#filterDrawerToggleBtn').click();
      await popup.locator('.status-filter-chip[data-status="snoozed"]').click();
      const snoozedOwenCard = popup.locator('.celebration-card--snoozed', { hasText: 'Owen' });
      await expect(snoozedOwenCard).toBeVisible({ timeout: 5000 });
      await expect(snoozedOwenCard).toContainText('Snoozed until');

      // Unsnooze Owen and verify return to Overdue queue + storage cleared
      await snoozedOwenCard.locator('.btn-unsnooze-card').click();
      await popup.locator('.status-filter-chip[data-status="overdue"]').click();
      await expect(popup.locator('.celebration-card--overdue', { hasText: 'Owen' })).toBeVisible({
        timeout: 5000,
      });

      const snoozedAfterUnsnooze = await harness.getLocalStorage(['autogifter_snoozed_events']);
      expect(
        Object.keys((snoozedAfterUnsnooze.autogifter_snoozed_events as Record<string, any>) || {})
      ).toHaveLength(0);

      // Verify Priya remains in Dismissed status filter after reload
      await popup.locator('.status-filter-chip[data-status="dismissed"]').click();
      await expect(popup.locator('.celebration-card--dismissed', { hasText: 'Priya' })).toBeVisible(
        { timeout: 5000 }
      );
    } finally {
      await popup.close();
    }
  });

  test('Auto-sync on popup open queries Calendar API from start of today and displays only today and future celebrations', async () => {
    const pastDate = formatIsoDate(-2);
    const todayDate = formatIsoDate(0);
    const tomorrowDate = formatIsoDate(1);
    const futureDate = formatIsoDate(5);
    const now = new Date();
    const expectedStartOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      0,
      0,
      0
    );
    const capturedEventsUrls: string[] = [];

    await harness.stubServiceWorkerAuthToken('pw-startup-sync-token');
    harness.setCalendarApiMock((url) => {
      if (url.includes('/users/me/calendarList')) {
        return {
          status: 200,
          body: {
            items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
          },
        };
      }
      if (url.includes('/calendars/primary/events?')) {
        capturedEventsUrls.push(url);
        return {
          status: 200,
          body: {
            items: [
              {
                id: 'evt-past-sync',
                summary: "Daniel's Birthday",
                start: { date: pastDate },
                end: { date: formatIsoDate(-1) },
              },
              {
                id: 'evt-today-sync',
                summary: "Maya's Birthday",
                start: { date: todayDate },
                end: { date: tomorrowDate },
              },
              {
                id: 'evt-future-sync',
                summary: "Clara's Anniversary",
                start: { date: futureDate },
                end: { date: formatIsoDate(6) },
              },
            ],
          },
        };
      }
      return null;
    });

    const popup = await harness.openPopup({
      authToken: 'pw-startup-sync-token',
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [],
      },
    });

    try {
      await expect(popup.locator('.celebration-card', { hasText: 'Maya' })).toBeVisible({
        timeout: 10000,
      });
      await expect(popup.locator('.celebration-card', { hasText: 'Clara' })).toBeVisible();
      await expect(popup.locator('.celebration-card', { hasText: 'Daniel' })).toHaveCount(0);
      await expect(popup.locator('.overdue-queue-section')).toHaveCount(0);

      expect(capturedEventsUrls.length).toBeGreaterThanOrEqual(1);
      const parsed = new URL(capturedEventsUrls[0]);
      const timeMinStr = parsed.searchParams.get('timeMin');
      expect(timeMinStr).toBeTruthy();
      const timeMinMs = new Date(timeMinStr!).getTime();
      // Must be at today's local start (00:00:00), not 7 days ago
      expect(Math.abs(timeMinMs - expectedStartOfToday.getTime())).toBeLessThan(60 * 1000);
    } finally {
      await popup.close();
    }
  });
});
