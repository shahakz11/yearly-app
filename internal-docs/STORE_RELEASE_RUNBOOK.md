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

## 2. Continuous `main`-to-CWS Release Pipeline

Chrome Web Store releases are published automatically from `main` by `.github/workflows/deploy.yml` (`deploy-extension` job) after `ci-gate`, `lint-gate`, and `deploy-pr-verification-gate` all succeed.

### 2.1 Required Repository Secrets

Configure all four repository secrets in GitHub Settings → Secrets and variables → Actions:

- `CWS_CLIENT_ID` — Google Cloud OAuth 2.0 client ID for the Chrome Web Store API
- `CWS_CLIENT_SECRET` — Google Cloud OAuth 2.0 client secret
- `CWS_REFRESH_TOKEN` — OAuth refresh token with the `https://www.googleapis.com/auth/chromewebstore` scope
- `CWS_EXTENSION_ID` — Chrome Web Store item ID (`lhifmijfheppabhbjphipdeafeklnpnn`)

If any `CWS_*` secret is missing:
- On `push` to `main`: `Publish to Chrome Web Store (optional)` emits a `::warning::` annotation, writes setup guidance to `GITHUB_STEP_SUMMARY`, and preserves the packaged `.zip` + `.sha256` artifact.
- On `schedule` or `workflow_dispatch`: the step fails explicitly (`exit 1`) with an `::error::` annotation so misconfigured credentials are never silently ignored.

### 2.2 Automated Publish Flow, Review-Lock Deferral & Drift Check

1. **Bump `extension/manifest.json`** (`"version"` must be monotonically higher than the currently published CWS version; PRs modifying `extension/` are automatically checked by `scripts/check-extension-version-bump.mjs` in CI).
2. **Run local verification gates before opening/merging a PR:**
   ```bash
   npm test
   npm run typecheck
   npm run lint:hygiene
   npm run verify:docs
   ```
3. **Deterministic packaging (`npm run package:extension`):**
   ```bash
   npm run package:extension
   ```
   This outputs:
   - `dist/yearly-extension-v<version>.zip` (ignored by Git)
   - `dist/yearly-extension-v<version>.zip.sha256`
   Running `npm run package:extension` twice in a row must produce the exact same SHA-256 digest.
4. **Automatic publish on `push` to `main`:**
   - When a commit pushed to `main` changes extension paths (`extension/`, `shared/CoreEngine.js`, `shared/piiRedactor.js`, `shared/tokens.css`, `shared/tokens.json`, extension build scripts, or `.github/workflows/deploy.yml`), `deploy-extension` packages the archive, generates a SLSA build provenance attestation, uploads it as a workflow artifact (`yearly-extension-release-<sha>-<run_id>-<run_attempt>`), and runs `Publish to Chrome Web Store (optional)`.
   - **Version-equality skip guard:** On both `push` and `schedule` runs, if the store `DRAFT` `crxVersion` already matches `extension/manifest.json`, the upload is skipped cleanly without error.
   - **Review-lock deferral:** If the Chrome Web Store reports `uploadState=IN_PROGRESS` or returns `ITEM_NOT_UPDATABLE` (active review lock), the workflow preserves the packaged artifact, emits a `::warning::` annotation and summary notice, and exits `0` so unrelated `main` deployments are not blocked. The 48-hour scheduled run automatically retries once the review completes.
   - Pull requests (`pull_request` events) never publish to the Chrome Web Store.
5. **Scheduled 48-hour version drift check:**
   - Every 48 hours (`cron: '0 6 */2 * *'`), `.github/workflows/deploy.yml` retries any pending CWS publish and then runs `Check Chrome Web Store version drift`.
   - The drift check compares `extension/manifest.json` against the live Chrome Web Store `PUBLISHED` `crxVersion`.
   - If the live published version matches `main`, it logs a sync confirmation. If a new submission was just uploaded or a review is actively in progress (`IN_PROGRESS` / `ITEM_NOT_UPDATABLE`), it logs a warning alert in `GITHUB_STEP_SUMMARY`. If the live store still lags behind `main` without an active publish or review, the scheduled step fails with an actionable drift alert.
6. **Manual retry / dispatch instructions:**
   - Trigger **Actions → Deploy → Run workflow** (`workflow_dispatch`) on `main` and choose `cws_publish_target`:
     - `default` — upload and publish to all Chrome Web Store users
     - `trustedTesters` — upload and publish to trusted testers only
     - `draft_only` — upload to the Chrome Web Store as a draft without publishing
   - If manual dashboard upload is ever required as a fallback, upload ONLY `dist/yearly-extension-v<version>.zip` built from Git via `npm run package:extension` (or downloaded from the `yearly-extension-release-<sha>-<run_id>-<run_attempt>` workflow artifact).

---

## 3. Chrome Web Store Console Update Checklist (`lhifmijfheppabhbjphipdeafeklnpnn`)

Keep the **Chrome Web Store Developer Dashboard** metadata aligned with `extension/manifest.json`, `extension/_locales/en/messages.json`, and `marketing-kit/cws-store-listing.md` whenever submitting or auditing a release (`dist/yearly-extension-v<version>.zip`):

| Field | Previous (Incorrect) | Required Value |
|---|---|---|
| **Package Version** | Stale live CWS version lagging `main` | **Matches `extension/manifest.json`** (built from `dist/yearly-extension-v<version>.zip`) |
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
| **App Title** | `Yearly for Google Calendar™` (violates Marketplace naming policy) | **`Yearly`** (6 chars; matches `gas/appsscript.json` `addOns.common.name` — no Google brand/product names or trademarks) |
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
  - [ ] Published `crxVersion` matches `extension/manifest.json` on `main` (verified automatically by the scheduled `Check Chrome Web Store version drift` step)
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
- **Automated metadata sync:** `.github/workflows/sync-repo-metadata.yml` applies changes on merges to `main` touching `.github/repository-metadata.json`, runs a daily read-only drift `audit`, and supports manual `workflow_dispatch` (`mode=audit|apply`, `dry_run=true|false`). If Governance GitHub App credentials are not yet configured, the workflow falls back to read-only audit mode with `github.token` (non-blocking warning on `push` to `main`) and prints the exact `gh repo edit` command in `$GITHUB_STEP_SUMMARY`.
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
- **Post-apply verification** (confirm `https://yearly.click` and all 7 topics match live GitHub settings with zero drift):
  ```bash
  npm run sync:repo-metadata -- --mode audit
  ```

