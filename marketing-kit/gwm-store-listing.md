# Google Workspace™ Marketplace Store Listing Specification

> **Google Cloud Project:** `yearly-app-prod-23354` (Project Number: `729862306327`)  
> **Target Surface:** Google Workspace™ Marketplace — Google Calendar™ Add-on  
> **Listing URL:** `https://workspace.google.com/marketplace/app/yearly/729862306327`  
> **Status:** Live on Google Workspace™ Marketplace (`YEARLY_GWM_MARKETPLACE_APPROVED = true` across `docs/`). Keep Cloud Console metadata aligned with `internal-docs/STORE_RELEASE_RUNBOOK.md`.

---

## 1. Listing Metadata

| Field | Value | Limit / Notes |
| :--- | :--- | :--- |
| **App Title** | `Yearly` | 6 characters (≤ 50 char limit; matches `gas/appsscript.json` `addOns.common.name`, no Google brand/product names or trademarks per Google Workspace Marketplace naming policy) |
| **Short Description** | `Birthday & anniversary reminders with 1-click gifts in Google Calendar™.` | 72 characters (**≤ 80 character Marketplace limit**) |
| **Primary Category** | `Productivity` | Standard Google Workspace™ Marketplace category |
| **Supported Apps** | `Google Calendar™` | Native right-hand sidebar Add-on |
| **Pricing** | `Free` | Free to install and use; standard merchant pricing applies only if ordering flowers via FloristOne |
| **Trader Status (EU DSA)** | `Trader` | Commercial FloristOne affiliate revenue (~15–20% commission on qualifying orders) |
| **Homepage URL** | `https://yearly.click/` | Public landing page |
| **Privacy Policy URL** | `https://yearly.click/privacy.html` | Includes verbatim Google API Services User Data Policy & Limited Use disclosure |
| **Terms of Service URL** | `https://yearly.click/terms.html` | Includes FTC 16 CFR Part 255 affiliate disclosure |
| **Support URL** | `https://yearly.click/support.html` | Public Support & FAQ Center |
| **Support Email** | `support@yearly.click` | Monitored support address |

---

## 2. Detailed Description (Copy-Paste for Marketplace SDK)

```text
Yearly is a Google Calendar™ add-on that helps you stay ahead of birthdays, anniversaries, and important milestones—right from your Google Calendar sidebar.

WHAT YEARLY DOES
• Contextual Celebration Detection: Open any birthday, anniversary, or milestone event in Google Calendar to view curated flower and gift suggestions directly in the side panel.
• Flexible Advance Reminders: Configure Google Calendar reminder notifications for 14 days, 7 days (recommended), 3 days, or 1 day before each upcoming celebration.
• 1-Click Event Enrichment: Add advance reminder alerts and quick FloristOne gift links to your calendar events so you are ready before the day arrives.
• Curated FloristOne Delivery: Browse hand-picked flower arrangements delivered by local florists across the United States and Canada and open FloristOne checkout in a single tap.
• Privacy-First Architecture: Yearly adheres to the Google API Services User Data Policy, including the Limited Use requirements. Your calendar data is never sold, never used for advertising, and never used to train AI/ML models.

AFFILIATE DISCLOSURE
Yearly is free to use. When you click FloristOne links inside Yearly and complete an order, Yearly may earn an affiliate commission at no extra cost to you. Product pricing, payment processing, and delivery are handled directly by FloristOne and its local florist network.

SUPPORT & LEGAL
Support: support@yearly.click | https://yearly.click/support.html
Privacy Policy: https://yearly.click/privacy.html
Terms of Service: https://yearly.click/terms.html

TRADEMARK NOTICE
Google Workspace™, Google Calendar™, and Google Chrome™ are trademarks of Google LLC. FloristOne is a trademark of Florist One. Yearly is an independent software application.
```

---

## 3. Storefront Visual Assets (`marketplace-assets/`)

All required visual assets are version-controlled under `marketplace-assets/`:

- **App Icons:** `icon-32x32.png`, `icon-48x48.png`, `icon-96x96.png`, `icon-128x128.png`, `icon-256x256.png`, `icon-512x512.png`
- **Banners & Promo Tiles:** `banner-220x140.png` (220×140 RGB PNG, Yearly rose/slate branding, zero Google trademarks or fake UI controls), `promo-small-440x280.png`, `promo-marquee-1400x560.png`
- **Dedicated Google Workspace™ Add-on Screenshots (1280×800):** `gwm-screenshot-1-1280x800.png`, `gwm-screenshot-2-1280x800.png`, `gwm-screenshot-3-1280x800.png` (JPG variants also available; native Google Calendar™ `CardService` sidebar views without Chrome Extension badges)

---

## 4. OAuth Scope Parity Checklist (6 Active Scopes)

All **6 active OAuth scopes** declared in `gas/appsscript.json` (`L14-L21`) must match **1-to-1** across:
1. `gas/appsscript.json` (`oauthScopes`)
2. **Google Workspace™ Marketplace SDK** -> App Configuration -> OAuth Scopes
3. **Google Cloud Console** -> OAuth Consent Screen -> Scopes

> **Guardrail:** Removed legacy scopes (`spreadsheets`, `userinfo.email`, `userinfo.profile`, `calendar`, `script.external_request`) must **NOT** be present in any of the three configurations.

| # | OAuth Scope URI | `gas/appsscript.json` | GWM Marketplace SDK | OAuth Consent Screen | Feature / Purpose |
| :---: | :--- | :---: | :---: | :---: | :--- |
| 1 | `https://www.googleapis.com/auth/calendar.events` | [x] | [ ] Verify | [ ] Verify | **Calendar Events Sync & Proactive Celebration Scanner:** Scan upcoming events across a 365-day Workspace scan window via `Calendar.Events`, enrich celebration descriptions, configure 11:00 AM popup reminders, bridge read-only holiday/observance events to the primary calendar, and run the weekly background scan (`autoSyncWeeklyTrigger`) |
| 2 | `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | [x] | [ ] Verify | [ ] Verify | **Secondary Calendar Discovery & Timezone Resolution:** Discover secondary birthday and family calendars via `Calendar.CalendarList.list()` and resolve the primary calendar timezone via `Calendar.CalendarList.get('primary')` for accurate daytime reminder scheduling |
| 3 | `https://www.googleapis.com/auth/calendar.addons.execute` | [x] | [ ] Verify | [ ] Verify | **Workspace Add-on Execution & Sidebar UI:** Required by the Google Workspace™ Add-on runtime to render contextual UI cards in the right sidebar of Google Calendar (`onCalendarHomepage` and `onCalendarEventOpen`) |
| 4 | `https://www.googleapis.com/auth/calendar.addons.current.event.read` | [x] | [ ] Verify | [ ] Verify | **Contextual Celebration Detection:** Read the title and timestamp of the currently open event (`onCalendarEventOpen`) to identify milestone keywords (e.g., birthdays, anniversaries) |
| 5 | `https://www.googleapis.com/auth/calendar.addons.current.event.write` | [x] | [ ] Verify | [ ] Verify | **1-Click Celebration Enrichment:** Update the currently open event description with curated FloristOne bouquet recommendations (served from the bundled static catalog in `shared/CoreEngine.js` consumed by `gas/AddOn.js` and opened via `CardService.newOpenLink()`) and configure popup reminders |
| 6 | `https://www.googleapis.com/auth/script.scriptapp` | [x] | [ ] Verify | [ ] Verify | **Background Reminder Trigger Management:** Programmatically install and maintain the weekly background celebration sync trigger (`autoSyncWeeklyTrigger`) via `ensureWeeklyTriggerInstalled()` |

---

## 5. Store Listing Maintenance Checklist

- [x] Confirm `YEARLY_GWM_MARKETPLACE_APPROVED` is `true` in `docs/index.html` and the four SEO guide pages so live Marketplace CTAs link to `https://workspace.google.com/marketplace/app/yearly/729862306327`.
- [ ] Confirm EU DSA Trader status is set to **Trader** in Google Cloud Console → Google Workspace Marketplace SDK → Store Listing (matching `internal-docs/STORE_RELEASE_RUNBOOK.md`).
- [ ] Confirm the Detailed Description includes the FTC affiliate disclosure for FloristOne orders and verified 14 / 7 / 3 / 1-day reminder options.
- [ ] Upload the updated `marketplace-assets/banner-220x140.png` and `marketplace-assets/gwm-screenshot-{1,2,3}-1280x800.png` assets in Cloud Console.
- [ ] Confirm all 6 scopes above match identically across `gas/appsscript.json`, Marketplace SDK, and OAuth Consent Screen (and no removed legacy scopes appear anywhere).
