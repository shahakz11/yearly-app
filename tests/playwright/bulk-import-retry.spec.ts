import { test, expect } from '@playwright/test';
import { ExtensionTestHarness, launchExtensionHarness } from './helpers/extensionHarness';

test.describe('Bulk Import Worker Pool, Partial 429/5xx Failures & Inline Retry E2E', () => {
  let harness: ExtensionTestHarness;

  test.beforeAll(async () => {
    harness = await launchExtensionHarness({
      profilePrefix: 'yearly-pw-bulk-retry-',
    });
  });

  test.beforeEach(async () => {
    harness.clearCalendarApiMock();
    await harness.clearStorage();
    await harness.stubServiceWorkerAuthToken('mock-oauth-token');
  });

  test.afterEach(async () => {
    harness.clearCalendarApiMock();
  });

  test.afterAll(async () => {
    if (harness) {
      await harness.close();
    }
  });

  test('Simulates partial 429 & 5xx responses, verifies bounded worker-pool concurrency and summary card, and retries failed rows inline', async () => {
    const attemptCountBySummary: Record<string, number> = {};
    let activeInFlight = 0;
    let maxObservedInFlight = 0;
    let createdSeq = 0;
    let allowPreviouslyFailedRowsToSucceed = false;

    harness.setCalendarApiMock(async (url, _headers, method, postData) => {
      if (method === 'POST' && url.includes('/calendars/primary/events')) {
        const parsed = postData ? JSON.parse(postData) : {};
        const summary = String(parsed.summary || '');
        attemptCountBySummary[summary] = (attemptCountBySummary[summary] || 0) + 1;
        const attempt = attemptCountBySummary[summary];

        activeInFlight += 1;
        if (activeInFlight > maxObservedInFlight) {
          maxObservedInFlight = activeInFlight;
        }
        try {
          // Small async delay to observe concurrent worker-pool execution
          await new Promise((resolve) => setTimeout(resolve, 45));

          // Persistent 429 during pass 1 for Row 2 (Liam RateLimited)
          if (!allowPreviouslyFailedRowsToSucceed && summary.includes('Liam RateLimited')) {
            return {
              status: 429,
              headers: { 'Retry-After': '0.05' },
              body: { error: { code: 429, message: 'Rate Limit Exceeded' } },
            };
          }

          // Persistent 503 during pass 1 for Row 5 (Sofia ServerError)
          if (!allowPreviouslyFailedRowsToSucceed && summary.includes('Sofia ServerError')) {
            return {
              status: 503,
              body: { error: { code: 503, message: 'Backend Service Unavailable' } },
            };
          }

          // Transient 429 on first attempt for Row 7 (Noah Transient429) -> recovers automatically on backoff retry
          if (summary.includes('Noah Transient429') && attempt === 1) {
            return {
              status: 429,
              headers: { 'Retry-After': '0.05' },
              body: { error: { code: 429, message: 'Transient Rate Limit' } },
            };
          }

          createdSeq += 1;
          return {
            status: 200,
            body: {
              id: `evt-bulk-retry-${createdSeq}`,
              summary,
              description: parsed.description || '',
              start: parsed.start,
              end: parsed.end,
              recurrence: parsed.recurrence,
            },
          };
        } finally {
          activeInFlight -= 1;
        }
      }
      return null;
    });

    const importPage = await harness.openPopup({
      query: 'view=import-csv',
      viewport: { width: 1280, height: 800 },
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      await expect(importPage.locator('#importTabPanel')).toBeVisible({ timeout: 8000 });

      const csvRows = [
        'Name,Date,Occasion',
        'Ava Chen,2026-06-05,Birthday',
        'Liam RateLimited,2026-06-10,Birthday',
        'Mia Patel,2026-06-15,Anniversary',
        'Lucas Romero,2026-06-20,Birthday',
        'Sofia ServerError,2026-06-25,Birthday',
        'Ethan Brooks,2026-07-02,Anniversary',
        'Noah Transient429,2026-07-08,Birthday',
        'Zoe Kim,2026-07-14,Birthday',
      ].join('\n');

      await importPage.locator('#importFileInput').setInputFiles({
        name: 'bulk-retry-8.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csvRows, 'utf8'),
      });

      await expect(importPage.locator('#importPreviewPanel')).toBeVisible();
      await expect(importPage.locator('#importPreviewSummary')).toContainText('8 ready');
      await expect(importPage.locator('#importConfirmBtn')).toContainText('Import Selected (8)');

      // Pass 1: 6 rows succeed (including Noah Transient429 via auto-backoff), 2 rows fail (429 + 503)
      await importPage.locator('#importConfirmBtn').click();

      await expect(importPage.locator('#importPreviewSummary')).toContainText(
        '6 imported · 2 failed — review and retry',
        { timeout: 15000 }
      );
      await expect(importPage.locator('#syncFeedback')).toContainText(
        'Imported 6 celebrations to Google Calendar (2 failed).'
      );

      // Verify bounded worker-pool concurrency (> 1 concurrent worker, capped at MAX_PATCH_CONCURRENCY = 5)
      expect(maxObservedInFlight).toBeGreaterThan(1);
      expect(maxObservedInFlight).toBeLessThanOrEqual(5);

      // Verify transient 429 row retried automatically and succeeded during pass 1
      const transientKey = Object.keys(attemptCountBySummary).find((k) =>
        k.includes('Noah Transient429')
      );
      expect(transientKey).toBeTruthy();
      expect(attemptCountBySummary[transientKey!]).toBe(2);

      // Verify failed rows are highlighted inline with Failed badge and error text
      const failedRowLocators = importPage.locator('.import-preview-row--failed');
      await expect(failedRowLocators).toHaveCount(2);
      await expect(failedRowLocators.nth(0)).toContainText('Liam RateLimited');
      await expect(failedRowLocators.nth(0).locator('.import-row-badge.failed')).toHaveText(
        'Failed'
      );
      await expect(failedRowLocators.nth(1)).toContainText('Sofia ServerError');
      await expect(failedRowLocators.nth(1).locator('.import-row-badge.failed')).toHaveText(
        'Failed'
      );
      await expect(importPage.locator('#importConfirmBtn')).toContainText('Retry Failed (2)');

      await importPage.screenshot({ path: '/tmp/playwright-bulk-import-retry.png' });

      // Verify 6 succeeded celebrations persisted to chrome.storage.local after pass 1
      const storedPass1 = await harness.getLocalStorage(['autogifter_cached_celebrations']);
      const cachedPass1 = (storedPass1.autogifter_cached_celebrations as any[]) || [];
      expect(cachedPass1).toHaveLength(6);

      // Pass 2: Allow previously failed rows to succeed and click inline Retry Failed (2)
      allowPreviouslyFailedRowsToSucceed = true;
      await importPage.locator('#importConfirmBtn').click();

      await expect(importPage.locator('#syncFeedback')).toContainText(
        'Imported 8 celebrations to Google Calendar.',
        { timeout: 10000 }
      );
      await expect(importPage.locator('#importPreviewPanel')).toBeHidden();

      // Verify all 8 celebrations are now persisted in chrome.storage.local
      const storedPass2 = await harness.getLocalStorage(['autogifter_cached_celebrations']);
      const cachedPass2 = (storedPass2.autogifter_cached_celebrations as any[]) || [];
      expect(cachedPass2).toHaveLength(8);
      const persistedNames = cachedPass2.map((c) => c.recipientName);
      expect(persistedNames).toEqual(
        expect.arrayContaining([
          'Ava Chen',
          'Liam RateLimited',
          'Mia Patel',
          'Lucas Romero',
          'Sofia ServerError',
          'Ethan Brooks',
          'Noah Transient429',
          'Zoe Kim',
        ])
      );
    } finally {
      await importPage.close();
    }
  });
});
