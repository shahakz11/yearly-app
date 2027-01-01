import * as fs from 'fs';
import { test, expect } from '@playwright/test';
import { ExtensionTestHarness, launchExtensionHarness } from './helpers/extensionHarness';

function formatIsoDate(offsetDays: number): string {
  const dt = new Date(Date.now() + offsetDays * 86400000);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

test.describe('Backup Export, Restore & Malformed Input E2E', () => {
  let harness: ExtensionTestHarness;

  test.beforeAll(async () => {
    harness = await launchExtensionHarness({
      profilePrefix: 'yearly-pw-backup-restore-',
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

  test('Exports full JSON backup and CSV sheet with celebrations, profiles, and giftHistory', async () => {
    const bdayDate = formatIsoDate(14);
    const popup = await harness.openPopup({
      query: 'view=restore-backup',
      viewport: { width: 1280, height: 800 },
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [
          {
            id: 'evt-export-1',
            rawTitle: "Nora's Birthday",
            recipientName: 'Nora',
            celebrationType: 'birthday',
            date: bdayDate,
            daysUntil: 14,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
          },
        ],
        autogifter_recipient_profiles: {
          nora: {
            tone: 'warm',
            relationship: 'friend',
            notes: 'Loves lavender tea',
            tags: ['Tea', 'Books'],
            deliveryZip: '10014',
            updatedAt: Date.now() - 5000,
          },
        },
        autogifter_gift_history: [
          {
            id: 'gift-export-1',
            eventId: 'evt-export-1',
            recipientName: 'Nora',
            celebrationType: 'birthday',
            eventDate: bdayDate,
            giftName: 'Lavender Bouquet',
            brand: 'FloristOne',
            status: 'sent',
            timestamp: new Date(Date.now() - 4000).toISOString(),
          },
        ],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      await expect(popup.locator('#dataBackupSection')).toBeVisible({ timeout: 8000 });

      // 1. Export JSON backup and verify downloaded file content
      const [jsonDownload] = await Promise.all([
        popup.waitForEvent('download'),
        popup.locator('#exportBackupJsonBtn').click(),
      ]);
      expect(jsonDownload.suggestedFilename()).toMatch(/^yearly-backup-\d{4}-\d{2}-\d{2}\.json$/);
      const jsonPath = await jsonDownload.path();
      expect(jsonPath).toBeTruthy();
      const exportedJson = JSON.parse(fs.readFileSync(jsonPath!, 'utf8'));

      expect(exportedJson.schemaVersion).toBe(1);
      expect(exportedJson.data.celebrations).toEqual(
        expect.arrayContaining([expect.objectContaining({ recipientName: 'Nora' })])
      );
      expect(exportedJson.data.recipientProfiles.nora).toMatchObject({
        notes: 'Loves lavender tea',
        deliveryZip: '10014',
      });
      expect(exportedJson.data.giftHistory).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            recipientName: 'Nora',
            giftName: 'Lavender Bouquet',
            status: 'ordered',
          }),
        ])
      );
      await expect(popup.locator('#dataBackupFeedback')).toContainText('Full backup exported');

      // 2. Export CSV sheet and verify headers + row values
      const [csvDownload] = await Promise.all([
        popup.waitForEvent('download'),
        popup.locator('#exportBackupCsvBtn').click(),
      ]);
      expect(csvDownload.suggestedFilename()).toMatch(
        /^yearly-celebrations-\d{4}-\d{2}-\d{2}\.csv$/
      );
      const csvPath = await csvDownload.path();
      expect(csvPath).toBeTruthy();
      const csvContent = fs.readFileSync(csvPath!, 'utf8');
      expect(csvContent).toContain('Nora');
      expect(csvContent).toContain(bdayDate);
      await expect(popup.locator('#dataBackupFeedback')).toContainText(
        'Celebrations sheet exported'
      );
    } finally {
      await popup.close();
    }
  });

  test('Restores backup with newest-wins replacement for profiles & giftHistory and rejects malformed backups', async () => {
    const oldTs = Date.now() - 60000;
    const newTs = Date.now() + 60000;
    const existingDate = formatIsoDate(11);
    const restoredDate = formatIsoDate(19);

    const popup = await harness.openPopup({
      query: 'view=restore-backup',
      viewport: { width: 1280, height: 800 },
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [
          {
            id: 'evt-local-old',
            rawTitle: "Elena's Birthday",
            recipientName: 'Elena',
            celebrationType: 'birthday',
            date: existingDate,
            daysUntil: 11,
            calendarId: 'primary',
          },
        ],
        autogifter_recipient_profiles: {
          elena: {
            tone: 'formal',
            relationship: 'colleague',
            notes: 'Old stale note',
            tags: ['Coffee'],
            updatedAt: oldTs,
          },
        },
        autogifter_gift_history: [
          {
            id: 'gift-elena-1',
            eventId: 'evt-local-old',
            recipientName: 'Elena',
            celebrationType: 'birthday',
            eventDate: existingDate,
            giftName: 'Old Gift Entry',
            brand: 'FloristOne',
            status: 'sent',
            timestamp: new Date(oldTs).toISOString(),
          },
        ],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      await expect(popup.locator('#dataBackupSection')).toBeVisible({ timeout: 8000 });

      // 1. Malformed JSON syntax -> error banner, preview stays hidden, storage untouched
      await popup.locator('#restoreBackupFileInput').setInputFiles({
        name: 'corrupted.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{ not valid json', 'utf8'),
      });
      await expect(popup.locator('#restoreBackupPreview')).toBeHidden();
      await expect(popup.locator('#dataBackupFeedback')).toBeVisible();
      await expect(popup.locator('#dataBackupFeedback')).toContainText(/invalid|json/i);

      // 2. Unsupported schemaVersion -> error banner, preview stays hidden
      await popup.locator('#restoreBackupFileInput').setInputFiles({
        name: 'future-schema.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ schemaVersion: 99, data: {} }), 'utf8'),
      });
      await expect(popup.locator('#restoreBackupPreview')).toBeHidden();
      await expect(popup.locator('#dataBackupFeedback')).toBeVisible();
      await expect(popup.locator('#dataBackupFeedback')).toContainText(
        /schema|version|unsupported/i
      );

      // 3. Missing data payload -> error banner
      await popup.locator('#restoreBackupFileInput').setInputFiles({
        name: 'missing-data.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ schemaVersion: 1 }), 'utf8'),
      });
      await expect(popup.locator('#restoreBackupPreview')).toBeHidden();
      await expect(popup.locator('#dataBackupFeedback')).toBeVisible();

      // Verify malformed attempts did not corrupt existing storage
      const untouched = await harness.getLocalStorage(['autogifter_recipient_profiles']);
      expect((untouched.autogifter_recipient_profiles as any).elena.notes).toBe('Old stale note');

      // 4. Valid backup with newer profile + newer giftHistory replaces stale entries and adds new celebration
      const validBackup = JSON.stringify({
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        data: {
          celebrations: [
            {
              id: 'evt-restored-new',
              rawTitle: "Julian's Anniversary",
              recipientName: 'Julian',
              celebrationType: 'anniversary',
              date: restoredDate,
              daysUntil: 19,
              calendarId: 'primary',
            },
          ],
          recipientProfiles: {
            elena: {
              tone: 'warm',
              relationship: 'friend',
              notes: 'Replaced newer note from backup',
              tags: ['Sunflowers'],
              updatedAt: newTs,
            },
          },
          giftHistory: [
            {
              id: 'gift-elena-1',
              eventId: 'evt-local-old',
              recipientName: 'Elena',
              celebrationType: 'birthday',
              eventDate: existingDate,
              giftName: 'Updated Sunflower Bouquet',
              brand: 'FloristOne',
              status: 'sent',
              timestamp: new Date(newTs).toISOString(),
            },
          ],
          ignoredEvents: [{ id: 'evt-dismissed-backup', title: 'Old Work Event' }],
        },
      });

      await popup.locator('#restoreBackupFileInput').setInputFiles({
        name: 'yearly-backup-replace.json',
        mimeType: 'application/json',
        buffer: Buffer.from(validBackup, 'utf8'),
      });

      await expect(popup.locator('#restoreBackupPreview')).toBeVisible();
      await expect(popup.locator('#restoreBackupPreviewCounts')).toContainText('1 celebrations');
      await expect(popup.locator('#restoreBackupPreviewCounts')).toContainText('1 profiles');
      await expect(popup.locator('#restoreBackupPreviewCounts')).toContainText('1 sent gifts');
      await expect(popup.locator('#restoreBackupPreviewCounts')).toContainText('1 dismissed');

      await popup.screenshot({ path: '/tmp/playwright-backup-restore-preview.png' });

      await popup.locator('#confirmRestoreBackupBtn').click();
      await expect(popup.locator('#dataBackupFeedback')).toContainText('Backup merged');

      const restoredStorage = await harness.getLocalStorage([
        'autogifter_cached_celebrations',
        'autogifter_recipient_profiles',
        'autogifter_gift_history',
        'autogifter_ignored_events',
      ]);

      const profiles = restoredStorage.autogifter_recipient_profiles as Record<string, any>;
      expect(profiles.elena.notes).toBe('Replaced newer note from backup');
      expect(profiles.elena.tone).toBe('warm');
      expect(profiles.elena.relationship).toBe('friend');

      const giftHistory = restoredStorage.autogifter_gift_history as any[];
      expect(giftHistory).toHaveLength(1);
      expect(giftHistory[0].giftName).toBe('Updated Sunflower Bouquet');

      const celebrations = restoredStorage.autogifter_cached_celebrations as any[];
      expect(celebrations.map((c) => c.recipientName)).toEqual(
        expect.arrayContaining(['Elena', 'Julian'])
      );

      const ignored = restoredStorage.autogifter_ignored_events as any[];
      expect(ignored.some((e) => e.id === 'evt-dismissed-backup')).toBe(true);
    } finally {
      await popup.close();
    }
  });
});
