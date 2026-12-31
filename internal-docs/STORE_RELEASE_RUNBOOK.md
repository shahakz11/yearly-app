# Store Release Runbook — Chrome Web Store & Google Workspace Marketplace

This runbook is the single source of truth for building, verifying, and publishing **Yearly** releases across:

- **Chrome Web Store (CWS):** Item ID `lhifmijfheppabhbjphipdeafeklnpnn`
- **Google Workspace Marketplace (GWM):** App ID `729862306327`

All release packages MUST be built from Git via `npm run package:extension`. Never upload ad-hoc ZIP bundles or commit `.zip` archives to the repository root.

---

## 1. Live CWS v1.0.6 -> v1.0.7 Reconciliation Audit

Prior to v1.0.7, the live Chrome Web Store served version `1.0.6` while Git (`extension/manifest.json`) remained at `1.0.2`. An audit of the live CWS `1.0.6` CRX bundle against `extension/` produced the following reconciliation:

### Merged into Git (`1.0.7`)
- **`extension/storage.js`**:
  - Updated default fallback OAuth client ID to the production CWS client ID (`729862306327-an80jd949sgt4j0crmleunlhm024ffd6.apps.googleusercontent.com`) while preserving the dev extension ID mapping.
  - Added multi-calendar scanning via `GET /calendar/v3/users/me/calendarList?minAccessRole=reader` and per-calendar event enrichment (`PATCH /calendar/v3/calendars/{calendarId}/events/{eventId}`) so secondary calendars (e.g., Contacts Birthdays, family calendars) are covered.
  - Added `hasConnectedCalendar` to `getSettings()` storage keys so connection state persists reliably across browser restarts.
- **`extension/content/content.js`**:
  - Added `data-yearly-badge="true"` double-injection guard alongside `data-autogifter-injected="true"`.
- **`extension/background.js`**:
  - Added `openOrFocusGoogleCalendar()` to focus or open Google Calendar on first install and interactive sync.
  - Upgraded `performBackgroundSync(options)` to support interactive OAuth syncs that survive popup window closure, persist `yearly_sync_status` in `chrome.storage.local`, and respond to `trigger_sync` / `open_calendar` messages.
- **`extension/popup/popup.html`, `popup.css`, `popup.js`**:
  - Added the `#celebrationCount` summary bar and `#welcomeCard` onboarding CTA (`#connectCalendarBtn`).
  - Delegated interactive sync to the background service worker with direct client-side fallback, automatic silent sync for previously connected users, and `chrome.storage.onChanged` live updates.

### Intentionally Excluded from Live `1.0.6`
- **`core/analytics.js` and all GA4 Measurement Protocol calls (`trackEvent` / `sendGaEvent`)**:
  - Excluded because `core/analytics.js` embedded a hardcoded `GA_API_SECRET` and transmitted Google Calendar event `recipient_name` values to `www.google-analytics.com/mp/collect`.
  - Removing this tracker eliminates credential exposure in the extension bundle and restores compliance with the Google API Services User Data Policy (Limited Use), `docs/privacy.html`, and the Chrome Web Store Privacy tab.
- **`extension/core/telemetry.js` remote GAS WebApp POSTs**:
  - Disabled automatic remote `fetch()` POSTs in `flush()`. All diagnostic logs remain strictly local in `chrome.storage.local` (capped to 200 entries) and are only exported if the user explicitly triggers `exportDiagnosticsJson()`.

---

## 2. Single-Command Release Pipeline

Before uploading any release to Chrome Web Store or Google Workspace Marketplace:

1. **Bump `extension/manifest.json`** (`"version"` must be monotonically higher than the currently published CWS version, starting at `1.0.8`; PRs modifying `extension/` are automatically checked by `scripts/check-extension-version-bump.mjs` in CI).
2. **Run all local verification gates:**
   ```bash
   npm test
   npm run typecheck
   npm run lint:hygiene
   npm run verify:docs
   ```
3. **Build the deterministic Chrome Web Store package:**
   ```bash
   npm run package:extension
   ```
   This outputs:
   - `dist/yearly-extension-v<version>.zip` (ignored by Git)
   - `dist/yearly-extension-v<version>.zip.sha256`
4. **Verify determinism (optional sanity check):** Running `npm run package:extension` twice in a row must produce the exact same SHA-256 digest.
5. **Upload ONLY `dist/yearly-extension-v<version>.zip`** to the Chrome Web Store Developer Dashboard (or let `.github/workflows/deploy.yml` publish it automatically once `CWS_*` repository secrets are configured).

---

## 3. Chrome Web Store Console Update Checklist (`lhifmijfheppabhbjphipdeafeklnpnn`)

Apply every change below in the **Chrome Web Store Developer Dashboard** when submitting `yearly-extension-v1.0.8.zip` (aligned with `marketing-kit/cws-store-listing.md`):

| Field | Previous (Incorrect) | Required Value |
|---|---|---|
| **Package Version** | `1.0.7` (live CWS without localized metadata/compliance updates) | **`1.0.8`** (built from `dist/yearly-extension-v1.0.8.zip`) |
| **Store Title** | `Yearly` (6 chars) | **`Yearly — Birthday Reminders, Gifts & Flower Delivery for Google Calendar`** (72 chars, ≤ 75 limit; sourced from `extension/_locales/en/messages.json` `extName`) |
| **Short Summary** | 66-char legacy summary | **`Never miss a birthday or anniversary. Spot celebrations in Google Calendar and send hand-delivered flowers or gifts in seconds.`** (127 chars, ≤ 132 limit; sourced from `extension/_locales/en/messages.json` `extDescription`) |
| **Category** | Shopping | **`Productivity` → `Workflow & Planning`** |
| **Developer Contact Email** | Personal Gmail address | **`support@yearly.click`** |
| **Trader Status (EU DSA)** | Non-trader | **`Trader`** (commercial FloristOne affiliate partnership) |
| **Homepage / Support URL** | `https://yearly.click/` | `https://yearly.click/` / `https://yearly.click/support.html` |
| **Privacy Policy URL** | `https://yearly.click/privacy.html` | `https://yearly.click/privacy.html` |

### 3.1 Console-Ready Chrome Web Store Overview

> Copy and paste the text below directly into the **Store Listing → Description** field. It matches `marketing-kit/cws-store-listing.md`, aligns strictly with verified features in `extension/content/content.js`, `extension/popup/popup.js`, and `extension/popup/popup.html` (14, 7, 3, and 1-day reminders, FloristOne 1-click bouquet links, no unimplemented greeting generator or WhatsApp sharing claims), and includes the required FTC 16 CFR Part 255 affiliate disclosure.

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

### 3.2 Chrome Web Store Privacy Tab Declarations

Match the **Privacy Practices** tab to the actual runtime behavior of `extension/storage.js` and `extension/core/telemetry.js`:

- **Single Purpose Description:**
  `Detect upcoming birthdays, anniversaries, and milestones in Google Calendar, configure advance reminder alerts (14, 7, 3, or 1 day before), and display curated FloristOne flower and gift links.`
- **Permission Justifications:**
  - `identity` + `oauth2` (`https://www.googleapis.com/auth/calendar.events`, `https://www.googleapis.com/auth/calendar.calendarlist.readonly`): Authenticates directly with the Google Calendar API from the user's browser to discover primary and secondary birthday/family calendars, resolve the primary calendar timezone, read upcoming celebration events, and apply user-requested reminder alerts and gift links.
  - `storage`: Stores user reminder preferences (`14/7/3/1` days), local celebration cache, and strictly local diagnostic logs (`chrome.storage.local` / `chrome.storage.sync`).
  - `alarms`: Schedules a periodic background calendar sync (`yearly_periodic_sync`) to keep upcoming celebration badges up to date.
  - Host permissions (`https://calendar.google.com/*`, `https://www.googleapis.com/calendar/v3/*`): Injects celebration badges inside the Google Calendar web UI and calls the Google Calendar v3 REST API directly from the client.
- **Data Usage & Collection Disclosures:**
  - **Remote Telemetry / Analytics:** None. `extension/core/telemetry.js` stores diagnostic logs strictly locally in `chrome.storage.local` (never POSTed to remote servers), and no third-party analytics trackers are bundled.
  - **User Data Handling:** Calendar event metadata is accessed directly via Google OAuth (`calendar.events` and `calendar.calendarlist.readonly`) solely to provide the user-facing reminder and gifting UI inside the browser; it is never transferred to developer servers, never used for advertising, and never used to train AI/ML models.
  - **Certifications:** Check all three Limited Use / data-sale certifications (no sale to third parties, no use unrelated to core functionality, no creditworthiness/lending use).

---

## 4. Google Workspace Marketplace Console Update Checklist (`729862306327`)

Apply every change below in the **Google Cloud Console → Google Workspace Marketplace SDK → Store Listing**:

| Field | Previous (Incorrect) | Required Value |
|---|---|---|
| **Trader Status (EU DSA)** | Non-trader | **Trader** (commercial FloristOne affiliate revenue ~15–20%) |
| **Support Email** | Verify `support@yearly.click` | **`support@yearly.click`** |
| **Privacy Policy URL** | `https://yearly.click/privacy.html` | `https://yearly.click/privacy.html` |
| **Terms of Service URL** | `https://yearly.click/terms.html` | `https://yearly.click/terms.html` |

### 4.1 Console-Ready Google Workspace Marketplace Overview

> Copy and paste the text below into the **Google Workspace Marketplace → Detailed Description** field. It keeps reminder claims aligned with `gas/AddOn.js:L572-L575` (14, 7, 3, and 1-day options) and adds a clear FTC affiliate disclosure for FloristOne orders.

```text
Yearly is a Google Calendar™ add-on that helps you stay ahead of birthdays, anniversaries, and important milestones—right from your Google Calendar sidebar.

WHAT YEARLY DOES
• Contextual Celebration Detection: Open any birthday, anniversary, or milestone event in Google Calendar to view curated flower and gift suggestions directly in the side panel.
• Flexible Advance Reminders: Configure Google Calendar reminder notifications for 14 days, 7 days (recommended), 3 days, or 1 day before each upcoming celebration.
• 1-Click Event Enrichment: Add advance reminder alerts and quick FloristOne gift links to your calendar events so you are ready before the day arrives.
• Curated FloristOne Delivery: Browse hand-picked flower arrangements and open FloristOne checkout in a single tap.
• Privacy-First Architecture: Yearly adheres to the Google API Services User Data Policy, including the Limited Use requirements. Your calendar data is never sold, never used for advertising, and never used to train AI/ML models.

AFFILIATE DISCLOSURE
Yearly is free to use. When you click FloristOne links inside Yearly and complete an order, Yearly may earn an affiliate commission at no extra cost to you. Product pricing, payment processing, and delivery are handled directly by FloristOne and its local florist network.

SUPPORT & LEGAL
Support: support@yearly.click | https://yearly.click/support.html
Privacy Policy: https://yearly.click/privacy.html
Terms of Service: https://yearly.click/terms.html
```

---

## 5. Post-Publish Verification Checklist

After submitting updates to both consoles and waiting for Google review approval:

- [ ] Live Chrome Web Store (`https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn`) shows:
  - [ ] Version **`1.0.8`** matching `extension/manifest.json`
  - [ ] Title **`Yearly — Birthday Reminders, Gifts & Flower Delivery for Google Calendar`** (72 chars) and 127-char summary from `extension/_locales/en/messages.json`
  - [ ] Category **`Workflow & Planning`** (under Productivity)
  - [ ] Developer email **`support@yearly.click`**
  - [ ] Trader status **`Trader`**
  - [ ] Overview includes FTC 16 CFR Part 255 FloristOne affiliate disclosure and omits unimplemented Heartfelt Greeting Generator / WhatsApp sharing claims
  - [ ] Privacy tab matches local-only `extension/core/telemetry.js` and Google Calendar OAuth usage in `extension/storage.js`
- [ ] Live Google Workspace Marketplace (`https://workspace.google.com/marketplace/app/yearly/729862306327`) shows:
  - [ ] Trader status **`Trader`**
  - [ ] Overview includes FTC FloristOne affiliate disclosure and verified 14 / 7 / 3 / 1-day reminder options

---

## 6. GitHub Repository Governance, Metadata Sync & CLI Fallback

GitHub repository discovery metadata (`homepage` and `topics`) is declared in `.github/repository-metadata.json` so it stays in sync with `docs/index.html` (`SoftwareApplication.sameAs`), and `main` branch protection is declared in `.github/rulesets/main-branch-protection.json`.

- **Unified Governance GitHub App auth:** All three governance workflows (`.github/workflows/sync_branch_protection.yml`, `.github/workflows/sync-repo-metadata.yml`, and `.github/workflows/auto-update-prs.yml`) authenticate with short-lived GitHub App installation tokens minted from `vars.GOVERNANCE_APP_ID` and `secrets.GOVERNANCE_APP_PRIVATE_KEY` (with least-privilege `permission-administration: read` for `audit` and `write` for `apply`) and fail fast if credentials are missing.
- **One-command governance bootstrap** (creates/updates the live `main-branch-protection` ruleset, sets `GOVERNANCE_APP_ID` and `GOVERNANCE_APP_PRIVATE_KEY`, and dispatches dry-run checks for all three workflows):
  ```bash
  # Preview and validate .github/rulesets/main-branch-protection.json without mutating GitHub
  npm run bootstrap:governance -- --dry-run

  # Apply ruleset, store Governance GitHub App credentials, and dispatch dry-run verification workflows
  npm run bootstrap:governance -- --app-id <GITHUB_APP_ID> --private-key-file <PATH_TO_PEM>
  ```
- **Automated metadata sync:** `.github/workflows/sync-repo-metadata.yml` applies changes on merges to `main` touching `.github/repository-metadata.json`, runs a daily read-only drift `audit`, and supports manual `workflow_dispatch` (`mode=audit|apply`, `dry_run=true|false`).
- **Local audit / dry-run:**
  ```bash
  npm run sync:repo-metadata -- --mode audit
  npm run sync:repo-metadata -- --mode apply --dry-run
  ```
- **Manual one-step `gh` CLI fallback** (use if Governance GitHub App credentials are not yet provisioned or need immediate reconciliation):
  ```bash
  gh repo edit shahakz11/yearly-app \
    --homepage https://yearly.click \
    --add-topic google-calendar \
    --add-topic chrome-extension \
    --add-topic google-workspace-addon \
    --add-topic birthday-reminders \
    --add-topic apps-script \
    --add-topic floristone \
    --add-topic gifting
  ```

