# Yearly Chrome Extension (MV3) Manual QA Checklist

**Version:** 1.0.100  
**Date:** [YYYY-MM-DD]  
**Tester:** [Tester Name / Handle]  
**Environment:** Chrome [Version] | OS: macOS / Windows / Linux | Calendar: Personal Gmail / Workspace  

---

## 1. Setup Instructions (Prerequisites)

1. **Enable Developer Mode**: In Google Chrome, navigate to `chrome://extensions/` and toggle **Developer mode** to ON in the top-right corner.
2. **Load Unpacked Extension**: Click **Load unpacked** and select the `extension/` directory from the repository root.
3. **Pin and Verify Presence**: Confirm that **Yearly** ("Yearly - Google Calendar Assistant") appears in the extension list without warnings or errors. Note the Extension ID. Pin Yearly to the Chrome toolbar for quick access.
4. **Prepare Calendar Environment**: Open an active Google Calendar tab at `https://calendar.google.com/`. Open Chrome DevTools (`Cmd+Option+I` or `F12`) to inspect console logs and storage changes.

---

## 2. Core Flows

- [ ] **F1: Celebration Event Detection & 🎁 Badge Injection**  
  *Scenario:* Create a new calendar event titled `"Sarah's Birthday 🎂"`.  
  *Verification:* Ensure the event chip is marked with `[data-yearly-badge="true"]` and a 24px native sibling `<button>` badge (`button.autogifter-badge[type="button"]`) appears immediately after the event chip (not nested inside the chip) within 2 seconds without shifting or distorting the Google Calendar grid layout.
  
- [ ] **F2: Non-Celebration Isolation**  
  *Scenario:* Create a regular calendar event titled `"Team Standup & Sprint Sync"`.  
  *Verification:* Ensure NO 🎁 badge is injected on the event chip; the event DOM is left untouched.
  
- [ ] **F3: In-Calendar Gift Modal Launch**  
  *Scenario:* Click directly on the 🎁 badge of `"Sarah's Birthday 🎂"`.  
  *Verification:* An in-calendar modal dialog opens centered with celebrant name `"Sarah"` pre-filled. Background calendar interaction is blocked by an accessible overlay backdrop.

- [ ] **F4: Curated FloristOne Floral Arrangements Display & Affiliate Tracking**  
  *Scenario:* In the opened gifting modal, inspect the bouquet selection.  
  *Verification:* At least 4 curated bouquets display with high-resolution images, names, and pricing. Clicking `"🛒 Order on FloristOne"` opens `https://www.floristone.com/cart.cfm?...` in a new tab containing affiliate ID parameter `affiliateid=2026097209`.

- [ ] **F5: Dynamic Personalized Greeting Interpolation**  
  *Scenario:* Review the greeting text area inside the modal.  
  *Verification:* Greeting contains recipient name `"Sarah"` and birthday-specific sentiment. Tapping "Regenerate" rotates to an alternate friendly template.

- [ ] **F6: 1-Tap WhatsApp Sharing**  
  *Scenario:* Click the green "Send via WhatsApp" button, then optionally paste an HTTPS gift claim link (e.g., `https://www.ongoody.com/claim/...`) into the claim link input and re-check the share URL.  
  *Verification:* A new browser tab opens `https://api.whatsapp.com/send?text=...` with the properly URL-encoded greeting, omits raw `floristone.com/cart.cfm` links, and includes only an optional HTTPS claim link when provided.

- [ ] **F7: Toolbar Popup Quick Scan & Synchronous Progress**  
  *Scenario:* Click the Yearly icon in the Chrome toolbar. Click **"Scan Calendar (Read-Only)"** (`#syncAllEventsBtn`).  
  *Verification:* Progress bar animates to 100%. The celebration count badge updates (`[data-testid="celebration-count"]`), and upcoming milestones render in the popup list.

- [ ] **F8: Reminder Preferences Persistence**  
  *Scenario:* In the toolbar popup, open the Settings Drawer (⚙️), expand **Celebration Reminders**, toggle on 14-day and 1-day reminders, and click **"Save & Sync Calendars"** (`#saveSettingsBtn`).  
  *Verification:* Reopen the popup or reload the extension; checkboxes remain in the newly selected state (`chrome.storage.sync` persisted).

- [ ] **F9: Multi-Calendar Selection**  
  *Scenario:* In the Settings Drawer under **Calendars to Scan**, click **"Refresh calendars"**, toggle multiple Google calendars, and click **"Save & Sync Calendars"**. Also test unchecking all calendars.  
  *Verification:* Selected calendars persist across popup reopens and are scanned during sync. Unchecking all calendars displays the validation alert (`Select at least one calendar to sync.`).

- [ ] **F10: Quick Add Celebration**  
  *Scenario:* Open the **Quick Add** tab (`#creatorTabQuickAdd` or the `+` Add Celebration header button), enter a recipient name, pick an occasion (`Birthday`, `Anniversary`, or `Other`), select a Month and Day, verify **"Repeat yearly with active reminders"** is checked, and click **"Save Celebration"**.  
  *Verification:* The new celebration is created in Google Calendar and appears in the popup celebrations list.

- [ ] **F11: Import CSV / ICS / vCard (Full-Tab Upload Handoff)**  
  *Scenario:* In the toolbar popup, switch to the **Import CSV / ICS** tab (`#creatorTabImport`) and click **"Select File"** (`#importSelectFileBtn`) or the drop zone (`#importDropZone`). Verify the extension hands off to a dedicated full browser tab (`popup.html?view=import-csv`) so the OS file picker does not dismiss the popup. In that full tab, select or drop a local `.csv`, `.ics`, or `.vcf` file, review the parsed preview list, and click **"Import Selected"**.  
  *Verification:* The popup opens `popup.html?view=import-csv` in a full tab, parsing stays strictly local on-device, selected celebrations are imported into Google Calendar, and **"Clear"** resets the preview state cleanly.

- [ ] **F12: Undo All Recent Edits**  
  *Scenario:* After enriching or editing calendar events, open the Settings Drawer footer and click **"Undo All Recent Edits"** (`#undoAllRecentEditsBtn`).  
  *Verification:* Recent Yearly calendar edits are reverted cleanly and the button count resets to `(0)` and becomes disabled.

- [ ] **F13: Export Diagnostics**  
  *Scenario:* In the Settings Drawer footer, click **"Export Diagnostics"** (`#exportDiagnosticsBtn`).  
  *Verification:* A local diagnostics payload/file is exported containing extension/sync status without exposing unredacted PII or secrets.

- [ ] **F14: Inline Edit, Delete & Undo**  
  *Scenario:* On an owned celebration card in the popup, click the inline edit button (`.card-edit-btn` / `✎`), update the recipient name, date, or occasion, and save. Then trigger Delete on a test celebration and click **"Undo"** (`#undoDismissBtn`) inside the `#undoToast` banner.  
  *Verification:* Inline edits update the underlying Google Calendar event and refresh the card in-place. Deleting removes the event and displays `#undoToast`; clicking **Undo** restores the deleted event cleanly.

- [ ] **F15: JSON / CSV / ICS Backup & Full-Tab Restore**  
  *Scenario:* In the Settings Drawer under **Data & Backup**, export backups via `#exportBackupJsonBtn`, `#exportBackupCsvBtn`, and `#exportBackupIcsBtn`. Next, click **Restore Backup** (`#restoreBackupBtn`) from the popup to verify it opens a dedicated full browser tab (`popup.html?view=restore-backup`), select the exported `.json` backup file, inspect `#restoreBackupPreview`, and click **"Merge & Restore"** (`#confirmRestoreBackupBtn`).  
  *Verification:* Each export downloads a valid local file without network exfiltration. Clicking `#restoreBackupBtn` in popup mode hands off to `popup.html?view=restore-backup`, preview counts render accurately, and **"Merge & Restore"** merges celebrations, recipient profiles, and gift history without duplicating existing records.

- [ ] **F16: Bulk Import Summary Card & Retry Failed**  
  *Scenario:* In the full-tab importer (`?view=import-csv`), import a batch where at least one row fails (e.g., transient API error or simulated failure) alongside valid rows.  
  *Verification:* A bulk import summary card renders succeeded and failed counts with per-row error reasons, and clicking **Retry Failed** retries only the failed rows without re-inserting already-succeeded events.

- [ ] **F17: Recipient Profiles**  
  *Scenario:* Open a celebration's Recipient Profile controls (in the popup or in-calendar modal), save a custom tone, relationship, target budget, and personal notes, then reopen the celebration.  
  *Verification:* Recipient profile fields persist across reloads, hydrate personalized greeting generation, and pre-select the matching gift budget filter when configured.

- [ ] **F18: Gift Tracker (Sent Gifts History)**  
  *Scenario:* Mark a celebration's gift as sent, expand **Sent Gifts History** (`#sentHistoryToggle` / `#sentHistorySection`), filter via `#sentHistorySearch` and `#sentHistoryFilterChips`, add/edit a tracking URL and thank-you note inline, and test **Undo Sent**.  
  *Verification:* Sent gift entries persist and filter accurately, inline tracking URL and note edits save cleanly, and **Undo Sent** restores the celebration to the active upcoming list.

- [ ] **F19: Overdue & Snooze Queue**  
  *Scenario:* With a recently passed unsent celebration, filter by **Overdue** (`[data-status="overdue"]`), verify the overdue badge (`N days ago`), snooze the celebration using a snooze preset, then switch to the **Snoozed** filter (`[data-status="snoozed"]`) and unsnooze (or click Undo).  
  *Verification:* Overdue celebrations surface under the Overdue filter, snoozing moves the item out of the active queue with a `Snoozed until ...` indicator and persists across popup reopens, and unsnoozing immediately returns it to the queue.

---

## 3. Visual Checks

- [ ] **Badge Alignment**: 24px native sibling `<button>` badge (`button.autogifter-badge[type="button"]`) renders cleanly immediately after the event chip across Month, Week, and Day views without overlapping chip text or distorting the calendar grid.
- [ ] **High-DPI Icon Fidelity**: Icons (16px, 32px, 48px, 128px) render crisp on Retina and 4K displays without blurring or pixelation.
- [ ] **Modal Overlay Backdrop**: Background blur/dim applies smoothly; clicking outside the modal or pressing the `Escape` key closes the modal cleanly.
- [ ] **Dark Mode Compatibility**: If Google Calendar or the operating system is in Dark Mode, contrast on modal cards, text, and buttons remains WCAG AA compliant.

---

## 4. Edge Cases

- [ ] **Multi-Day All-Day Events**: Create a birthday event spanning 3 days. Verify badge is only injected once on the primary container and does not duplicate across split chips.
- [ ] **Multilingual Celebration Titles**: Test `"Cumpleaños de Valentina 🎂"` and `"Anniversaire de Luc 💍"`. Verify names `"Valentina"` and `"Luc"` extract correctly.
- [ ] **Special Characters & Apostrophes**: Test `"D'Angelo's Birthday Party 🎂"`. Verify escaping does not corrupt modal display or WhatsApp URL query parameters.
- [ ] **Rapid Clicking / Idempotency**: Rapidly double-click or triple-click the 🎁 badge. Verify only a single modal instance opens and no duplicate DOM elements are created.

---

## 5. Local + Production Simultaneously

- [ ] **Profile Partitioning**: Load both the local unpacked extension and the Chrome Web Store production build in separate Chrome profiles.
- [ ] **Storage Isolation**: Verify `chrome.storage.sync` storage partitions do not cross-contaminate between profiles.
- [ ] **No DOM Badge Clashing**: Ensure calendar DOM injection does not duplicate badges if both extensions are active simultaneously on the same machine.

---

## 6. QA Sign-Off

**Tester Name:** ____________________________________  
**Date:** ____________________  
**Result:** [ ] PASS  /  [ ] FAIL  

- [ ] **CLEARED FOR SUBMISSION TO CHROME WEB STORE**
