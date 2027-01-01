# Chrome Web Store Listing Specification

> **Chrome Web Store Item ID:** `lhifmijfheppabhbjphipdeafeklnpnn`  
> **Target Surface:** Google Chrome™ Extension (Manifest V3 — `extension/manifest.json`)  
> **Release Package:** Build deterministically via `npm run package:extension` → `dist/yearly-extension-v<version>.zip`

---

## 1. Store Listing Metadata

| Field | Value | Limit / Notes |
| :--- | :--- | :--- |
| **Store Title** | `Yearly — Birthday Reminders, Gifts & Flower Delivery for Google Calendar` | 72 characters (≤ 75-character Chrome Web Store title limit; sourced from `extension/_locales/en/messages.json` `extName`) |
| **Manifest `name` / `short_name`** | `__MSG_extName__` / `Yearly` | Localized store title with concise 6-character `short_name` in `extension/manifest.json` |
| **Short Summary** | `Never miss a birthday or anniversary. Spot celebrations in Google Calendar and send hand-delivered flowers or gifts in seconds.` | 127 characters (≤ 132-character Chrome Web Store summary limit; sourced from `extension/_locales/en/messages.json` `extDescription`) |
| **Category** | `Productivity` → `Workflow & Planning` | Primary Chrome Web Store category |
| **Language** | `English (United States)` | Primary listing locale |
| **Pricing** | `Free` | Free to install and use; standard FloristOne merchant pricing applies only if placing a flower order |
| **Developer Contact Email** | `support@yearly.click` | Monitored support address |
| **Homepage URL** | `https://yearly.click/` | Public landing page |
| **Support URL** | `https://yearly.click/support.html` | Public Support & FAQ Center |
| **Privacy Policy URL** | `https://yearly.click/privacy.html` | Includes Google API Services User Data Policy (Limited Use) & MV3 permission table |
| **EU DSA Trader Status** | `Trader` | Commercial FloristOne affiliate partnership |

---

## 2. Detailed Description (Copy-Paste for CWS Dashboard)

```text
Never forget a birthday, anniversary, or family milestone again. Yearly connects directly to your Google Calendar to highlight upcoming celebrations, schedule advance reminders, and help you send fresh local flowers in seconds—without leaving your calendar.

KEY FEATURES
• Automatic Celebration Detection: Scans your Google Calendar events (including secondary birthday calendars) to highlight upcoming birthdays, anniversaries, and personal milestones with an inline gift badge inside Google Calendar and a quick-access toolbar popup.
• Customizable Advance Reminders: Choose when Google Calendar alerts you before each celebration—14 days, 7 days (default), 3 days (default), or 1 day in advance—so you always have time to prepare.
• 1-Click Curated FloristOne Bouquets: Preview curated flower arrangements and gift options for each detected celebration and open FloristOne's secure checkout in one click (hand-delivered by local florists across the United States and Canada).
• Direct Calendar Event Enrichment: Optionally enrich detected celebration events with your chosen advance reminders and quick FloristOne bouquet links directly inside your Google Calendar event notes.
• Privacy-First, Zero-Centralized-Database Design: Your Google Calendar events are processed locally in your browser via official Google OAuth (calendar.events and calendar.calendarlist.readonly scopes). Yearly operates no centralized user database, never sells your data, never serves ads, and never transmits analytics or calendar data to third-party servers.

AFFILIATE DISCLOSURE (FTC 16 CFR PART 255)
Yearly is free to install and use. When you click FloristOne flower or gift links inside Yearly and complete a qualifying purchase, Yearly may earn an affiliate commission at no extra cost to you. Product pricing, payment processing, and delivery are handled directly by FloristOne and its independent local florist network.

SUPPORT & PRIVACY
Questions or feedback? Contact support@yearly.click or visit https://yearly.click/support.html.
Privacy Policy: https://yearly.click/privacy.html

TRADEMARK NOTICE
Google Calendar™ and Google Chrome™ are trademarks of Google LLC. FloristOne is a trademark of Florist One. Yearly is an independent software application.
```

---

## 3. Single-Purpose Statement (Privacy Practices Tab)

```text
Yearly detects upcoming birthdays, anniversaries, and personal milestones in Google Calendar, configures user-selected advance reminder alerts (14, 7, 3, or 1 day before), and displays curated 1-click FloristOne flower and gift links.
```

---

## 4. Manifest V3 Permission & Host Permission Justifications

Every permission below matches `extension/manifest.json` **1-to-1**. No additional or unused browser permissions or broad host wildcards are requested.

| Permission / Scope / Host | Type | Justification for CWS Reviewers |
| :--- | :--- | :--- |
| `storage` | MV3 Permission | Stores the user's selected advance reminder preferences (`14d`, `7d`, `3d`, `1d`) in `chrome.storage.sync` and caches upcoming celebration metadata, sync status, and strictly local diagnostic logs (capped at 200 entries, never uploaded) in `chrome.storage.local`. |
| `identity` | MV3 Permission | Runs Google's official OAuth 2.0 flow (`chrome.identity.getAuthToken`) directly from the browser to obtain a user-authorized access token for the Google Calendar REST API without any intermediate developer server. |
| `alarms` | MV3 Permission | Schedules a periodic background sync (`yearly_periodic_sync`) in the MV3 service worker so detected celebration badges and upcoming event lists stay current without keeping a persistent background page open. |
| `notifications` | MV3 Optional Permission | Requested only when the user enables desktop celebration alerts via `chrome.permissions.request`, displaying native browser notifications (`chrome.notifications.create`) for upcoming birthdays, anniversaries, and milestones. |
| `https://www.googleapis.com/auth/calendar.events` | OAuth 2.0 Scope | Reads upcoming calendar event titles and dates to detect birthdays, anniversaries, and milestones, and—only when requested by the user—updates those celebration events with configured advance reminders and FloristOne bouquet links. |
| `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | OAuth 2.0 Scope | Read-only access to the user's Google Calendar list to discover secondary birthday and family calendars and resolve the primary calendar's local timezone without modifying calendar settings. |
| `https://calendar.google.com/*` | Host Permission | Allows the content script (`content/content.js`, `content/content.css`) to inject inline gift badges onto detected celebration event chips and render the in-calendar FloristOne bouquet preview modal on Google Calendar. |
| `https://www.googleapis.com/calendar/v3/*` | Host Permission | Enables direct HTTPS calls from the extension scoped strictly to the Google Calendar v3 REST API using the user's OAuth 2.0 token to list upcoming celebrations and apply user-requested event reminders and enrichment. |

---

## 5. Privacy Practices Tab Answers

### Remote Code
- **Are you using remote code?** **No.** All JavaScript, HTML, and CSS execute from static files packaged inside the extension archive (`background.js`, `storage.js`, `core/CoreEngine.js`, `core/telemetry.js`, `content/content.js`, `popup/popup.js`).

### Data Usage & Collection Disclosures
- **Personally identifiable information:** Not collected or transmitted to developer servers.
- **Health, financial/payment, authentication credentials, personal communications, location, web history, user activity:** Not collected. FloristOne handles checkout and payment directly on `floristone.com` only if the user clicks through to order.
- **Website content (Google Calendar event titles & dates):** Accessed locally in the user's browser via Google Calendar DOM inspection on `calendar.google.com` and the Google Calendar API (`calendar.events` and `calendar.calendarlist.readonly` scopes) solely to detect celebrations across primary and secondary calendars and configure user-requested reminders and bouquet links. Never transmitted to developer servers or third-party analytics endpoints.
- **Remote Telemetry / Analytics:** None. `extension/core/telemetry.js` stores diagnostic entries strictly locally in `chrome.storage.local` and never performs remote `fetch()` POSTs.

### Limited Use & Data Handling Certifications
Check all three required Chrome Web Store certifications:
- [x] **I do not sell or transfer user data to third parties**, outside of the approved use cases.
- [x] **I do not use or transfer user data for purposes that are unrelated to my item's single purpose.**
- [x] **I do not use or transfer user data to determine creditworthiness or for lending purposes.**

Additional Google API Services User Data Policy guarantee (mirrored verbatim in `https://yearly.click/privacy.html`):
- Raw or derived Google Calendar data is **never** used to develop, train, improve, or fine-tune generalized AI/ML models and is **never** used for advertising.

---

## 6. Storefront Visual Assets (`marketplace-assets/`)

All Chrome Web Store graphical assets are version-controlled under `marketplace-assets/` in RGB PNG format (no alpha channel issues, no star ratings or unverified superlative badges, clean demo data, unclipped CTAs, and visible FTC affiliate disclosures):

- **Store Icon (128×128):** `marketplace-assets/icon-128x128.png`
- **Small Promo Tile (440×280):** `marketplace-assets/promo-small-440x280.png`
- **Marquee Promo Tile (1400×560):** `marketplace-assets/promo-marquee-1400x560.png` (mirrored at `marketing-kit/marketplace-marquee-1400x560.png`)
- **Annotated Screenshots (1280×800 RGB PNG):**
  1. `marketplace-assets/screenshot-1-1280x800.png` — Automatic celebration detection with inline `🎁` badges inside Google Calendar
  2. `marketplace-assets/screenshot-2-1280x800.png` — In-calendar FloristOne bouquet preview modal with unclipped `Order on FloristOne` buttons and FTC affiliate disclosure footer
  3. `marketplace-assets/screenshot-3-1280x800.png` — Toolbar popup with upcoming celebrations, 1-click bouquet links, and FTC affiliate disclosure footer
  4. `marketplace-assets/screenshot-4-1280x800.png` — Customizable advance reminder settings drawer (`14d`, `7d`, `3d`, `1d`) with clean demo data and FTC affiliate disclosure footer
  5. `marketplace-assets/screenshot-5-1280x800.png` — Enriched Google Calendar event with configured reminders and direct FloristOne bouquet links
