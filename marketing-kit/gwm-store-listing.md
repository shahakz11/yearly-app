# Google Workspace™ Marketplace Store Listing Specification

> **Google Cloud Project:** `yearly-app-prod-23354` (Project Number: `729862306327`)  
> **Target Surface:** Google Workspace™ Marketplace — Google Calendar™ Add-on  
> **Status:** Review-ready copy & scope parity checklist (keep `YEARLY_GWM_MARKETPLACE_APPROVED = false` in `docs/index.html` until Google approves the listing).

---

## 1. Listing Metadata

| Field | Value | Limit / Notes |
| :--- | :--- | :--- |
| **App Title** | `Yearly for Google Calendar™` | 27 characters (trademark-compliant with `™`, ≤ 50 char limit) |
| **Short Description** | `Birthday & anniversary reminders with 1-click gifts in Google Calendar™.` | 72 characters (**≤ 80 character Marketplace limit**) |
| **Primary Category** | `Productivity` | Standard Google Workspace™ Marketplace category |
| **Supported Apps** | `Google Calendar™` | Native right-hand sidebar Add-on |
| **Pricing** | `Free` | Free to install and use; standard merchant pricing applies only if ordering flowers via FloristOne |
| **Homepage URL** | `https://yearly.click/` | Public landing page |
| **Privacy Policy URL** | `https://yearly.click/privacy.html` | Includes verbatim Google API Services User Data Policy & Limited Use disclosure |
| **Terms of Service URL** | `https://yearly.click/terms.html` | Includes FTC 16 CFR Part 255 affiliate disclosure |
| **Support URL** | `https://yearly.click/support.html` | Public Support & FAQ Center |
| **Support Email** | `support@yearly.click` | Monitored support address |

---

## 2. Detailed Description (Copy-Paste for Marketplace SDK)

```text
Never forget a birthday, anniversary, or milestone again. Yearly for Google Calendar™ lives right inside your Google Calendar™ sidebar to help you prepare thoughtful greetings and floral gifts in seconds.

KEY FEATURES
• Smart Celebration Detection: Automatically identifies birthdays, anniversaries, and personal milestones when you open an event in Google Calendar™.
• Proactive Reminder Alerts: Schedules timely 7-day and 3-day reminder notifications directly on your calendar so you always have time to prepare.
• Handcrafted FloristOne Bouquets: Browse curated, seasonal flower arrangements delivered by local florists across the United States and Canada (delivery currently available in US & Canada).
• 1-Click Event Enrichment: Save curated bouquet links and reminder details directly into your calendar event notes without leaving Google Calendar™.
• Personalized Greetings: Generate warm, ready-to-send milestone greetings personalized with the celebrant's name.

PRIVACY-FIRST ARCHITECTURE
• Zero Centralized Database: Yearly does not store, sell, or transfer your Google Calendar™ events or personal data to external databases or data brokers.
• User-Owned Preferences: Settings are stored exclusively in your private Apps Script user properties.
• Google Limited Use Compliance: Yearly's use and transfer of information received from Google APIs strictly adheres to the Google API Services User Data Policy, including the Limited Use requirements. User data is never used to train AI/ML models or serve advertisements.

FREE TO INSTALL
Yearly is completely free to install and use with no subscriptions or hidden fees. You only pay standard merchant prices if you choose to place a flower order via FloristOne.

TRADEMARK NOTICE
Google Workspace™, Google Calendar™, and Google Chrome™ are trademarks of Google LLC. FloristOne is a trademark of Florist One. Yearly is an independent software application.
```

---

## 3. Storefront Visual Assets (`marketplace-assets/`)

All required visual assets are version-controlled under `marketplace-assets/`:

- **App Icons:** `icon-32x32.png`, `icon-48x48.png`, `icon-96x96.png`, `icon-128x128.png`, `icon-256x256.png`, `icon-512x512.png`
- **Banners & Promo Tiles:** `banner-220x140.png`, `promo-small-440x280.png`, `promo-marquee-1400x560.png`
- **Screenshots (1280×800):** `screenshot-1-1280x800.png`, `screenshot-2-1280x800.png`, `screenshot-3-1280x800.png`, `screenshot-4-1280x800.png` (JPG variants also available)

---

## 4. OAuth Scope Parity Checklist (9 Active Scopes)

All **9 active OAuth scopes** declared in `gas/appsscript.json` (`L25-L35`) must match **1-to-1** across:
1. `gas/appsscript.json` (`oauthScopes`)
2. **Google Workspace™ Marketplace SDK** -> App Configuration -> OAuth Scopes
3. **Google Cloud Console** -> OAuth Consent Screen -> Scopes

> **Guardrail:** The legacy `https://www.googleapis.com/auth/spreadsheets` scope has been removed and must **NOT** be present in any of the three configurations.

| # | OAuth Scope URI | `gas/appsscript.json` | GWM Marketplace SDK | OAuth Consent Screen | Feature / Purpose |
| :---: | :--- | :---: | :---: | :---: | :--- |
| 1 | `https://www.googleapis.com/auth/userinfo.email` | [x] | [ ] Verify | [ ] Verify | Identify authenticated user for user-scoped preferences (`PropertiesService`) |
| 2 | `https://www.googleapis.com/auth/userinfo.profile` | [x] | [ ] Verify | [ ] Verify | Display personalized first-name greeting in the Add-on sidebar |
| 3 | `https://www.googleapis.com/auth/calendar` | [x] | [ ] Verify | [ ] Verify | Manage popup notification alarms and calendar event reminders via `CalendarApp` |
| 4 | `https://www.googleapis.com/auth/calendar.events` | [x] | [ ] Verify | [ ] Verify | Background trigger scan across upcoming 14–30 days for milestone reminders |
| 5 | `https://www.googleapis.com/auth/calendar.addons.execute` | [x] | [ ] Verify | [ ] Verify | Core Google Workspace™ Add-on runtime execution and sidebar card rendering |
| 6 | `https://www.googleapis.com/auth/calendar.addons.current.event.read` | [x] | [ ] Verify | [ ] Verify | Read title and date of the currently open event to detect celebrations |
| 7 | `https://www.googleapis.com/auth/calendar.addons.current.event.write` | [x] | [ ] Verify | [ ] Verify | Enrich the currently open event description with bouquet links and reminders |
| 8 | `https://www.googleapis.com/auth/script.external_request` | [x] | [ ] Verify | [ ] Verify | Query FloristOne product catalog via `UrlFetchApp` for live pricing and photos |
| 9 | `https://www.googleapis.com/auth/script.scriptapp` | [x] | [ ] Verify | [ ] Verify | Install and maintain the weekly background celebration sync trigger |

---

## 5. Pre-Submission Checklist

- [ ] Confirm `YEARLY_GWM_MARKETPLACE_APPROVED` in `docs/index.html` is `false` (zero live Marketplace links or `"Officially approved"` claims before approval).
- [ ] Confirm all 9 scopes above match identically across `gas/appsscript.json`, Marketplace SDK, and OAuth Consent Screen (and no `spreadsheets` scope appears anywhere).
- [ ] Confirm the unlisted YouTube demo video passes all checks in `internal-docs/VERIFICATION_EMAIL_REPLY.md`.
- [ ] After Google approves project `729862306327`, flip `YEARLY_GWM_MARKETPLACE_APPROVED` to `true` in `docs/index.html` to restore the verified Marketplace CTAs.
