import { test, expect } from '@playwright/test';
import { ExtensionTestHarness, launchExtensionHarness } from './helpers/extensionHarness';

function formatIsoDate(offsetDays: number): string {
  const dt = new Date(Date.now() + offsetDays * 86400000);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

test.describe('Gift Tracking & Recipient Profiles E2E', () => {
  let harness: ExtensionTestHarness;

  test.beforeAll(async () => {
    harness = await launchExtensionHarness({
      profilePrefix: 'yearly-pw-gift-profiles-',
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

  test('Marks gift sent, persists giftHistory with tracking note edits across reload, and supports Undo', async () => {
    const targetDate = formatIsoDate(6);
    const popup = await harness.openPopup({
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [
          {
            id: 'evt-gift-1',
            rawTitle: "Chloe's Birthday",
            recipientName: 'Chloe',
            celebrationType: 'birthday',
            date: targetDate,
            daysUntil: 6,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
          },
        ],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      const card = popup.locator('.celebration-card', { hasText: 'Chloe' });
      await expect(card).toBeVisible({ timeout: 8000 });

      // Expand celebration card and click Mark as Sent
      await card.locator('.card-accordion-trigger').click();
      const markSentBtn = card.locator('.btn-mark-sent');
      await expect(markSentBtn).toBeVisible();
      await markSentBtn.click();

      // Verify Undo toast & Sent Gifts History section update
      await expect(popup.locator('#undoToast')).toBeVisible();
      await expect(popup.locator('#undoToastMessage')).toContainText("Marked 'Chloe' as sent");
      await expect(popup.locator('#sentHistorySection')).toBeVisible();
      await expect(popup.locator('#sentHistoryTitle')).toContainText('Sent Gifts History (1)');

      // Verify giftHistory persisted in chrome.storage.local
      const storedAfterMark = await harness.getLocalStorage(['autogifter_gift_history']);
      const historyAfterMark = (storedAfterMark.autogifter_gift_history as any[]) || [];
      expect(historyAfterMark).toHaveLength(1);
      expect(historyAfterMark[0].recipientName).toBe('Chloe');
      expect(['ordered', 'sent']).toContain(historyAfterMark[0].status);
      expect(historyAfterMark[0].eventId).toBe('evt-gift-1');

      // Expand Sent Gifts History and add a personal note + tracking URL
      await popup.locator('#sentHistoryToggle').click();
      await expect(popup.locator('#sentHistoryList')).toBeVisible();

      const addNoteBtn = popup.locator('.gift-tracker-add-note-btn').first();
      await expect(addNoteBtn).toBeVisible();
      await addNoteBtn.click();
      await popup.locator('.gift-tracker-note-input').first().fill('Sent rose bouquet + card');
      await popup.locator('.gift-tracker-save-note-btn').first().click();
      await expect(popup.locator('.gift-tracker-note-text').first()).toContainText(
        'Sent rose bouquet + card'
      );

      await popup.locator('.gift-tracker-add-tracking-btn').first().click();
      await popup
        .locator('.gift-tracker-tracking-input')
        .first()
        .fill('https://www.ups.com/track?tracknum=1Z999AA10123456784');
      await popup.locator('.gift-tracker-save-tracking-btn').first().click();
      await expect(popup.locator('.gift-tracker-track-link').first()).toBeVisible();

      await popup.screenshot({ path: '/tmp/playwright-gift-tracking.png' });

      // Reload popup and verify giftHistory note + tracking URL survived reload
      await popup.reload({ waitUntil: 'domcontentloaded' });
      await expect(popup.locator('#sentHistorySection')).toBeVisible({ timeout: 8000 });
      await popup.locator('#sentHistoryToggle').click();
      await expect(popup.locator('.gift-tracker-note-text').first()).toContainText(
        'Sent rose bouquet + card'
      );
      await expect(popup.locator('.gift-tracker-track-link').first()).toBeVisible();

      const storedAfterReload = await harness.getLocalStorage(['autogifter_gift_history']);
      const historyAfterReload = (storedAfterReload.autogifter_gift_history as any[]) || [];
      expect(historyAfterReload[0].thankYouNote).toBe('Sent rose bouquet + card');
      expect(historyAfterReload[0].trackingUrl).toContain('ups.com/track');

      // Undo sent gift from Sent Gifts History tracker
      await popup.locator('.gift-tracker-undo-btn').first().click();
      await expect(popup.locator('#sentHistorySection')).toBeHidden({ timeout: 5000 });

      const storedAfterUndo = await harness.getLocalStorage(['autogifter_gift_history']);
      const historyAfterUndo = (storedAfterUndo.autogifter_gift_history as any[]) || [];
      expect(historyAfterUndo.every((entry) => entry.status === 'undone')).toBe(true);
    } finally {
      await popup.close();
    }
  });

  test('Edits recipient profile fields (tags, notes, relationship, tone, delivery ZIP, custom reminders) and persists across reload', async () => {
    const targetDate = formatIsoDate(8);
    const popup = await harness.openPopup({
      seedSync: { hasConnectedCalendar: true },
      seedLocal: {
        autogifter_cached_celebrations: [
          {
            id: 'evt-profile-1',
            rawTitle: "Maya's Birthday",
            recipientName: 'Maya',
            celebrationType: 'birthday',
            date: targetDate,
            daysUntil: 8,
            calendarId: 'primary',
            calendarName: 'Primary Calendar',
          },
        ],
        autogifter_cache_updated_at: Date.now(),
      },
    });

    try {
      const card = popup.locator('.celebration-card', { hasText: 'Maya' });
      await expect(card).toBeVisible({ timeout: 8000 });

      // Expand card (Gifts tab is default -> interest tags, notes, delivery details, custom reminders)
      await card.locator('.card-accordion-trigger').click();

      // 1. Add an interest tag
      await card.locator('.popup-add-tag-btn').click();
      const tagInput = card.locator('.popup-tag-input');
      await expect(tagInput).toBeVisible();
      await tagInput.fill('Matcha');
      await tagInput.press('Enter');
      await expect(card.locator('.popup-tag-chip', { hasText: 'Matcha' })).toBeVisible();

      // 2. Edit personal gift notes (debounced 400ms)
      const notesInput = card.locator('.popup-gift-notes-input');
      await notesInput.fill('Loves ceramic mugs and handwritten notes');

      // 3. Edit delivery details (postal code / ZIP)
      await card.locator('.popup-delivery-toggle-btn').click();
      const zipInput = card.locator('input[data-delivery-field="postalCode"]');
      await expect(zipInput).toBeVisible();
      await zipInput.fill('94107');

      // 4. Enable custom reminder lead times and toggle 14d
      await card.locator('.popup-custom-reminders-toggle').check();
      await card.locator('.popup-recipient-lead-pill[data-lead-day="14"]').click();

      // 5. Switch to Greeting subtab and update relationship + tone
      await card.locator('.card-subtab-btn[data-subtab="greeting"]').click();
      await card.locator('.popup-relationship-select').selectOption('family');
      await card.locator('.popup-tone-pill[data-tone="fun"]').click();

      // Poll chrome.storage.local until debounced profile save completes
      await expect
        .poll(
          async () => {
            const res = await harness.getLocalStorage(['autogifter_recipient_profiles']);
            const profiles = (res.autogifter_recipient_profiles as Record<string, any>) || {};
            return profiles.maya || null;
          },
          { timeout: 6000 }
        )
        .toMatchObject({
          relationship: 'family',
          tone: 'fun',
          notes: 'Loves ceramic mugs and handwritten notes',
          deliveryZip: '94107',
          tags: expect.arrayContaining(['Matcha']),
          reminderDays: expect.arrayContaining([14]),
        });

      // Reload popup and verify all recipient profile fields rehydrate from storage
      await popup.reload({ waitUntil: 'domcontentloaded' });
      const reloadedCard = popup.locator('.celebration-card', { hasText: 'Maya' });
      await expect(reloadedCard).toBeVisible({ timeout: 8000 });
      await reloadedCard.locator('.card-accordion-trigger').click();

      await expect(reloadedCard.locator('.popup-tag-chip', { hasText: 'Matcha' })).toBeVisible();
      await expect(reloadedCard.locator('.popup-gift-notes-input')).toHaveValue(
        'Loves ceramic mugs and handwritten notes'
      );
      await expect(reloadedCard.locator('.popup-custom-reminders-toggle')).toBeChecked();
      await expect(
        reloadedCard.locator('.popup-recipient-lead-pill[data-lead-day="14"]')
      ).toHaveAttribute('aria-pressed', 'true');

      await reloadedCard.locator('.card-subtab-btn[data-subtab="greeting"]').click();
      await expect(reloadedCard.locator('.popup-relationship-select')).toHaveValue('family');
      await expect(reloadedCard.locator('.popup-tone-pill[data-tone="fun"]')).toHaveAttribute(
        'aria-pressed',
        'true'
      );
    } finally {
      await popup.close();
    }
  });
});
