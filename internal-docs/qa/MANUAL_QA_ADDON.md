# Yearly Google Workspace Add-on (GAS) Manual QA Checklist

**Version:** 1.0.0  
**Date:** [YYYY-MM-DD]  
**Tester:** [Tester Name / Handle]  
**Environment:** Workspace Domain / Personal Gmail | Web Calendar Sidebar vs Android/iOS Mobile App | Deployment ID: [AKfy...]  

---

## 1. Setup Instructions (Prerequisites)

1. **Use the Staging Deployment (`gas-staging`)**: Do **not** push directly to production. Wait for the `Deploy Google Apps Script (clasp)` job (`deploy-gas`) in `.github/workflows/deploy.yml` to deploy your merged `main` commit (or trigger `.github/workflows/deploy.yml` via `workflow_dispatch`), and confirm the post-deploy verification checks passed in the job summary.
   - If you need to push a local branch to your personal staging script for ad-hoc QA, copy `.clasp.example.json` to `.clasp.staging.json` with your staging `scriptId` and run `npm run gas:staging:push` (which runs `npm run gas:verify` first and pushes without `-f`).
2. **Install Staging Test Deployment**: In the Google Cloud Console / Apps Script editor for the **staging** project, inspect the `gas-staging` deployment URL and install the test deployment from `gas/appsscript.json` via **Deploy > Test deployments** (or Google Workspace Marketplace SDK test deployment).
3. **Open Google Calendar Companion Bar**: Open Google Calendar (`https://calendar.google.com/`) in Google Chrome. Locate the **Yearly** icon in the right-side companion bar.
4. **Grant OAuth Permissions**: Click the Yearly icon to expand the sidebar card and authorize the requested OAuth scopes (`calendar.events`, `calendar.calendarlist.readonly`, `calendar.addons.execute`, `calendar.addons.current.event.read`, `calendar.addons.current.event.write`, `script.scriptapp`).

---

## 2. Core Flows

- [ ] **A1: Contextual Event Open Trigger**  
  *Scenario:* Select an existing event titled `"Sarah's Birthday 🎂"` in Google Calendar.  
  *Verification:* The Yearly sidebar automatically updates to show celebration details: celebrant name `"Sarah"`, type `birthday`, and high confidence score.

- [ ] **A2: Non-Celebration Event Fallback**  
  *Scenario:* Select a work event titled `"Quarterly Budget Review"`.  
  *Verification:* Sidebar displays clean non-celebration placeholder card with informative guidance and no affiliate gifting buttons.

- [ ] **A3: FloristOne Card Section Rendering**  
  *Scenario:* View the celebration card in sidebar.  
  *Verification:* FloristOne bouquet arrangement cards render with product photo, title, price, and CTA.

- [ ] **A4: Affiliate Link Destination Verification**  
  *Scenario:* Click `"🛒 Order on FloristOne"` on a featured floral arrangement.  
  *Verification:* Destination browser tab opens FloristOne checkout with affiliate ID parameter `affiliateid=2026097209`.

- [ ] **A5: Algorithmic Greeting Customization**  
  *Scenario:* Click "Regenerate Greeting" button in sidebar.  
  *Verification:* Greeting refreshes with an alternate personalized message including celebrant name.

- [ ] **A6: 1-Tap WhatsApp Share Link**  
  *Scenario:* Click "Send via WhatsApp" (both without a claim link and after pasting an optional HTTPS claim link).  
  *Verification:* WhatsApp opens `https://api.whatsapp.com/send?text=...` with pre-populated URL-encoded greeting text, omits raw `floristone.com/cart.cfm` FloristOne cart URLs, and includes only an optional HTTPS claim link when provided.

- [ ] **A7: Calendar Event Note & 11:00 AM Reminder Enrichment**  
  *Scenario:* Click "Enrich Calendar Event" in sidebar.  
  *Verification:* Event notes now contain FloristOne links and greeting. Popup reminders are set for 14d, 7d, 3d, 1d at 11:00 AM daytime offset `(days * 24 - 11) * 60`.

- [ ] **A8: Calendar Picker & Paste CSV / ICS / vCard Bulk Importer**  
  *Scenario:* On the homepage sidebar, select target calendars via the Calendar Picker (and test **"Refresh Calendars"**). Open **"Bulk Import (CSV / ICS)"**, choose a writable target calendar, paste CSV, ICS, or vCard (`.vcf`) celebration text, click **"Preview Import"**, verify **"Edit Input"**, and click **"Import Selected"**. Also test a batch with a failing row.  
  *Verification:* Parsed rows preview cleanly before any writes, selected celebrations are inserted into the chosen calendar, and partial failures display the **Bulk Import Summary** card with per-row error reasons and a **Retry Failed** action.

- [ ] **A9: Optional-Year Quick-Add Celebration**  
  *Scenario:* In the **"Quick Add Celebration"** homepage section, create one celebration without an origin year and a second celebration with a 4-digit optional year (`quickAddYear`, e.g., `1992`). Also test an invalid date (e.g., `Feb 30`) or malformed year.  
  *Verification:* Both valid celebrations save as yearly recurring all-day events; the event with an origin year records `Born: YYYY` (or `Since: YYYY`) in its description and displays the milestone age/years, while invalid dates or years return a clear validation notification without writing to Calendar.

- [ ] **A10: Inline Edit / Delete & Safe Undo**  
  *Scenario:* On an owned celebration card, click **"Edit Event"** to update title, date, or occasion and save. Next, click **"Delete Event"**, confirm deletion, and click **"Undo Delete"** on the resulting confirmation card. On a read-only/subscribed event, verify **"Create Editable Reminder Copy"** / **"Edit Reminder Copy"** and **"Undo Enrichment"** where applicable.  
  *Verification:* Inline edits persist to Google Calendar, deleting stores a safe undo snapshot before removing the event, **"Undo Delete"** recreates the event cleanly (or warns explicitly with **"Delete Permanently Without Undo"** if snapshot storage cannot be saved), and read-only events never throw unhandled write errors.

- [ ] **A11: Recipient Profiles & Data & Backup (JSON)**  
  *Scenario:* On a celebration card, update recipient tone, relationship, target budget, and notes and click **"Save Recipient Profile"**. Then open **"Data & Backup (JSON)"**, copy the exported JSON backup payload, and test **"Restore Backup (Merge)"**.  
  *Verification:* Saved recipient profiles persist in `UserProperties` and hydrate subsequent greeting generation; **"Data & Backup (JSON)"** exports a valid JSON payload and **"Restore Backup (Merge)"** merges profiles and state safely without clobbering existing entries.

- [ ] **A12: Contacts & OpenLink URL Allowlist Guard**  
  *Scenario:* Click **"Open Google Contacts"** (on a Google Contacts birthday event) and **"Contacts Sync Help"** from the sidebar, and verify any user-supplied claim or tracking URL against the `openLinkUrlPrefixes` allowlist (`isAllowlistedOpenLinkUrl`).  
  *Verification:* Allowlisted HTTPS destinations (`https://contacts.google.com/`, `https://support.google.com/`, `https://api.whatsapp.com/`, FloristOne, and partner prefixes in `gas/appsscript.json`) open via `CardService.newOpenLink()`, while non-HTTPS or non-allowlisted URLs are safely blocked or omitted from OpenLink buttons.

---

## 3. Visual Checks

- [ ] **CardService Design Compliance**: Brand colors `#E11D48` (primary) and `#9F1239` (secondary) match `gas/appsscript.json`.
- [ ] **Layout Responsiveness**: Cards render cleanly on standard desktop sidebar width (300px) without clipped text or overflowing buttons.
- [ ] **Loading Spinners & Feedback**: State transitions show native CardService progress indicators and notification callouts upon action completion.

---

## 4. Edge Cases

- [ ] **Read-Only / Subscribed Calendars**: Event is on a subscribed read-only calendar (`isOwnedByMe() === false`). Verify companion bridging handles write restrictions gracefully without uncaught exceptions.
- [ ] **Midnight Timezone Offset**: All-day events starting at 00:00 UTC have reminder offsets calculated relative to 11:00 AM daytime alert window.

---

## 5. Cross-Surface Verification

- [ ] **Multi-Client Consistency**: Verify sidebar card renders identically in Google Calendar Web and inside Google Calendar app on Android / iOS.
- [ ] **Cross-Surface Coexistence**: Verify coexistence with Chrome Extension: Note enrichment performed by add-on does not conflict with extension modal triggers or duplicate notifications.

---

## 6. QA Sign-Off

**Tester Name:** ____________________________________  
**Date:** ____________________  
**Result:** [ ] PASS  /  [ ] FAIL  

- [ ] **CLEARED FOR GOOGLE WORKSPACE MARKETPLACE SUBMISSION**
