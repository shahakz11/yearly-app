# Yearly 🎁

> **Smart birthday, anniversary, and milestone reminders with one-click flower bouquet gifting for Google Calendar™.**
> Current version: **1.0.100**

- **Website:** https://yearly.click/
- **Chrome Web Store:** https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn
- **Google Workspace Marketplace:** https://workspace.google.com/marketplace/app/yearly/729862306327

---

## 1. Architecture Overview

Yearly helps you never forget a birthday, anniversary, or personal milestone by embedding smart celebration detection, advance calendar reminders, and curated FloristOne flower bouquet gifting directly into Google Calendar™. It runs with a **local-first, zero-centralized-database** privacy architecture across two surfaces powered by a shared universal core engine:

```
                          ┌──────────────────────────────────────────────┐
                          │         Google Calendar Web & Mobile         │
                          └──────────────────────┬───────────────────────┘
                                                 │
                   ┌─────────────────────────────┴─────────────────────────────┐
                   ▼                                                           ▼
    ┌─────────────────────────────┐                             ┌─────────────────────────────┐
    │  Google Workspace Add-on    │                             │  Chrome Extension (MV3)     │
    │  (Google Apps Script V8)    │                             │  (calendar.google.com)      │
    ├─────────────────────────────┤                             ├─────────────────────────────┤
    │ • CardService sidebar       │                             │ • 🎁 DOM badge injector     │
    │ • onCalendarHomepage &      │                             │ • In-calendar gifting modal │
    │   onCalendarEventOpen hooks │                             │ • Toolbar celebration popup │
    │ • Automated reminder sync   │                             │ • chrome.storage local/sync │
    │ • Headless WebApp JSON API  │                             │ • FloristOne 1-click links  │
    └──────────────┬──────────────┘                             └──────────────┬──────────────┘
                   │                                                           │
                   │               ┌───────────────────────────┐               │
                   └──────────────►│    Universal Core Engine  │◄──────────────┘
                                   │    (Shared UMD Bundle)    │
                                   ├───────────────────────────┤
                                   │ • Event Classification    │
                                   │ • Recipient Extraction    │
                                   │ • FloristOne Bouquet      │
                                   │   Catalog & Cart URLs     │
                                   │ • Parameterized Greetings │
                                   │ • 1-Tap WhatsApp Sharing  │
                                   └───────────────────────────┘
```

### Surfaces & Capabilities

1. **Chrome Extension (`extension/`, Manifest V3 — v1.0.100)**:
   - Lightweight Manifest V3 extension active on `https://calendar.google.com/*`.
   - Content script injects visual 🎁 badges directly onto Google Calendar event chips via a debounced `MutationObserver` targeting stable ARIA and accessibility attributes (`div[data-eventchip]`, `div[role="button"]`).
   - Clicking a 🎁 badge opens an in-page gifting modal with curated FloristOne flower bouquets, personalized greeting templates, and 1-tap sharing.
   - Toolbar popup displays upcoming celebrations, customizable advance reminder preferences (14d, 7d, 3d, 1d), Google Calendar sync, and an offline demo mode fallback (`extension/fixtures/demoCelebrations.json`).

2. **Google Workspace Add-on (`gas/`)**:
   - Native Google Calendar contextual sidebar rendered via Google Apps Script `CardService` on desktop and mobile (`onCalendarHomepage` and `onCalendarEventOpen`).
   - Detects birthdays, anniversaries, and milestones, surfaces curated FloristOne flower bouquets with local florist delivery, customizable greeting templates, and 1-tap WhatsApp sharing.
   - Supports customizable advance calendar popup reminders via `ReminderHelper.js` and local observability/PII redaction via `Observability.js` and `PiiRedactor.js`.
   - Exposes a headless JSON Web App API (`WebApp.js` `doGet`/`doPost`) where `ping` and `catalog` are public, read endpoints (`events`, `get_settings`, `history`, `health_logs`) require `AUTOGIFTER_API_TOKEN`, and state-changing endpoints (`save_settings`, `sync_all`, `log_gift`, `test_alert`, `telemetry`) require `POST` with `token` in the JSON body.

3. **Universal Core Engine (`shared/`)**:
   - Zero-dependency modules exportable to CommonJS, ESM, Google Apps Script V8 global scope, and Chrome MV3.
   - Byte-identical bundle (`CoreEngine.js`) synced across `shared/`, `gas/`, and `extension/core/` via `npm run build:core` to guarantee bit-identical classification, FloristOne checkout URL generation, and greeting formatting.
   - Smart recipient name extractor supporting possessives (`"Sarah's Birthday 🎂"` -> `"Sarah"`), markers (`"Birthday for Sarah"` -> `"Sarah"`), couple names (`"Dave & Alice"`), diacritics (`Zoë`, `José`), zero-width characters, and stop-word rejection (`"Surprise Birthday Party"` -> `null`).
   - Strict negative filtering rejecting non-celebrations (`"Team Standup"`, `"Doctor Appointment"` -> `isCelebration: false`).

4. **FloristOne Bouquet Gifting**:
   - Curated occasion-matched FloristOne flower bouquets (birthdays, anniversaries, sympathy, holidays, and everyday milestones) with direct HTTPS 1-click checkout links (`https://www.floristone.com/cart.cfm?...`) for local florist delivery across the US and Canada.

---

## 2. Code Layout

```
yearly-app/
├── shared/                       # Universal Core Engine (canonical source of truth)
│   ├── catalog.json              # Curated gift catalog metadata
│   ├── CoreEngine.js             # Universal zero-dependency standalone bundle
│   ├── piiRedactor.js            # Local PII redaction utilities
│   └── __tests__/                # Shared unit & parity test suites
├── gas/                          # Google Workspace Add-on (Google Apps Script)
│   ├── appsscript.json           # Add-on manifest with Calendar triggers & scopes
│   ├── CoreEngine.js             # Synced byte-identical copy (via npm run build:core)
│   ├── AddOn.js                  # CardService sidebar & homepage card builder
│   ├── ReminderHelper.js         # Advance calendar reminder scheduling helpers
│   ├── Observability.js          # Local health/telemetry logging
│   ├── PiiRedactor.js            # GAS PII redaction helper
│   ├── WebApp.js                 # doGet/doPost JSON dispatcher
│   └── __tests__/                # Hermetic in-memory GAS integration tests
├── extension/                    # Chrome Extension Manifest V3 (v1.0.100)
│   ├── manifest.json             # Manifest V3 configuration
│   ├── background.js             # MV3 service worker & calendar sync alarms
│   ├── _locales/                 # Localized extension names and descriptions
│   ├── core/
│   │   ├── CoreEngine.js         # Synced byte-identical copy (via npm run build:core)
│   │   ├── piiRedactor.js        # Local PII redaction helper
│   │   └── telemetry.js          # Strictly local-only click telemetry
│   ├── content/
│   │   ├── content.js            # Calendar DOM observer & 🎁 badge injector
│   │   ├── dialogController.js   # In-calendar gifting modal controller
│   │   └── content.css           # Styling for 🎁 badge and in-calendar modal
│   ├── popup/
│   │   ├── popup.html            # Toolbar popup markup
│   │   ├── popup.js              # Toolbar popup controller & settings drawer
│   │   └── popup.css             # Popup UI styling
│   ├── storage.js                # chrome.storage abstraction with demo fallback
│   └── fixtures/
│       └── demoCelebrations.json # Offline demo data for instant evaluation
├── docs/                         # Public website (https://yearly.click/)
├── tests/
│   └── extension/                # Chrome extension unit & integration tests
├── DEMO_GUIDE.md                 # 60-second evaluation guide
└── README.md                     # Project documentation
```

---

## 3. Quickstart & Verification

### Prerequisites
- Node.js `>=20.5.0` (Node.js 22 LTS recommended via `.nvmrc`)
- npm `>=9.0.0`

### Installation
```bash
# Clone the repository
git clone https://github.com/shahakz11/yearly-app.git
cd yearly-app

# Install dependencies
npm ci
```

### Running Tests & Checks
```bash
# Run full repository test suite
npm test

# Run TypeScript type check
npm run typecheck

# Run repository hygiene, manifest, JS syntax & CoreEngine parity checks
npm run lint:hygiene

# Run shared core & cross-surface parity tests
npm run test:shared

# Run Chrome extension tests
npm run test:extension

# Run Google Apps Script integration tests
npm run test:gas

# Verify docs/ static site links and disclosures
npm run verify:docs
```

---

## 4. Google Workspace Add-on Setup

The Google Workspace Add-on lives in `gas/` and runs on the Google Apps Script V8 runtime. You can install the published add-on from the [Google Workspace Marketplace](https://workspace.google.com/marketplace/app/yearly/729862306327) or deploy from source:

### 1. Gated CI/CD Deployment (Staging & Production)
Google Apps Script releases are automated through `.github/workflows/deploy-gas.yml`:
1. **Pull Requests**: Any PR touching `gas/**` or `shared/CoreEngine.js` runs the `verify` job (`npm ci`, `npm test`, `diff -u shared/CoreEngine.js gas/CoreEngine.js`, and `npm run lint:hygiene`).
2. **Staging (`gas-staging`)**: Pushes to `main` (or manual `workflow_dispatch` with `environment=gas-staging`) package pushable `gas/` files with a SHA-256 checksum manifest and build provenance attestation, push without `-f`, create an immutable Apps Script version, redeploy both staging Web App and Calendar Add-on deployment IDs, and verify `?action=ping` returns `status: "ok"`.
3. **Production (`gas-production`)**: Triggered only on `v*` tags or manual `workflow_dispatch` with `environment=gas-production` after `verify` passes and a required reviewer approves the `gas-production` GitHub Environment.

### 2. Local Verification & Staging-Only Clasp Setup
Never push directly to production from a local workstation:
1. Run `npm run gas:verify` to execute the full Jest suite and verify zero diff between `shared/CoreEngine.js` and `gas/CoreEngine.js`.
2. For local staging iteration, copy `.clasp.example.json` to `.clasp.staging.json` (git-ignored) and set your **staging** `scriptId`.
3. Authenticate with `npm run gas:login`, check pushable files with `npm run gas:staging:status` (`.claspignore` excludes `gas/__tests__/**`), and push to staging with `npm run gas:staging:push`.
4. Alternatively, to evaluate manually in [script.google.com](https://script.google.com), enable **"Show 'appsscript.json' manifest file in editor"** in Project Settings, run `npm run build:core`, and copy `gas/appsscript.json` and the runtime `.js` files (`CoreEngine.js`, `AddOn.js`, `ReminderHelper.js`, `Observability.js`, `PiiRedactor.js`, `WebApp.js`).

### 3. Deploy the Web App JSON API (Optional)
1. In the Apps Script editor, open **Project Settings** > **Script Properties** and add a strong random secret property named `AUTOGIFTER_API_TOKEN` (32+ random characters). The Web App fails closed and rejects privileged requests until `AUTOGIFTER_API_TOKEN` is configured.
2. Click **Deploy** > **New deployment** > **Web app**.
3. Copy your Web App URL (e.g. `https://script.google.com/macros/s/.../exec`).
4. API authentication:
   - Public `GET` actions: `ping`, `catalog`.
   - Authenticated `GET` read actions (`events`, `get_settings`, `history`, `health_logs`): pass `token=<AUTOGIFTER_API_TOKEN>`.
   - Authenticated `POST` actions (`save_settings`, `sync_all`, `log_gift`, `test_alert`, `telemetry`): send a JSON body containing `"token": "<AUTOGIFTER_API_TOKEN>"`.

### 4. Test the Contextual Calendar Card
1. Open Google Calendar on web or mobile.
2. Open the **Yearly** sidebar or select any birthday or anniversary event (e.g. `"Sarah's Birthday 🎂"`).
3. Verify the sidebar shows the detected recipient, curated FloristOne flower bouquets, a personalized greeting, and 1-tap sharing actions.

---

## 5. Chrome Extension Installation

You can install Yearly directly from the [Chrome Web Store](https://chromewebstore.google.com/detail/yearly/lhifmijfheppabhbjphipdeafeklnpnn), or load the unpacked Manifest V3 extension locally with zero build steps:

### 1. Load Unpacked Extension
1. Run `npm run build:core` to ensure `extension/core/CoreEngine.js` is up to date.
2. Open Google Chrome and navigate to `chrome://extensions/`.
3. Toggle on **"Developer mode"** in the top-right corner.
4. Click **"Load unpacked"** in the top-left toolbar.
5. Select the `./extension` directory inside your local `yearly-app` clone.
6. Confirm that **Yearly** appears in your extension list with version `1.0.100`.

### 2. Connect Google Calendar or Evaluate Offline
- By default, Yearly can run in **Offline Demo Mode**, serving synthetic celebrations from `extension/fixtures/demoCelebrations.json`.
- Click the Yearly 🎁 icon in Chrome's toolbar to sync your Google Calendar, customize advance reminders, or optionally connect a Google Apps Script Web App URL and `AUTOGIFTER_API_TOKEN` in Settings.

### 3. Experience In-Calendar 🎁 Badges
1. Navigate to [calendar.google.com](https://calendar.google.com).
2. Celebration events (e.g. `"Sarah's Birthday 🎂"`, `"Wedding Anniversary 💍"`) display a **🎁** badge.
3. Non-celebration events (`"Team Standup"`, `"Doctor Appointment"`) never display a badge.
4. Click the 🎁 badge to open the inline modal with curated FloristOne flower bouquets and 1-tap greeting sharing.

### 4. Packaging & Tag-Triggered GitHub Releases
Binary `.zip` archives are never committed to git (`*.zip` is ignored in `.gitignore`). To build a reproducible release archive locally before tagging:

```bash
npm run extension:package
```

This syncs `CoreEngine.js` and outputs `dist/yearly-extension-v<version>.zip` alongside `dist/yearly-extension-v<version>.zip.sha256` with `manifest.json` at the archive root.

To publish a verifiable GitHub Release (automated by `.github/workflows/release-extension.yml`):
1. Update `extension/manifest.json` to the new semantic version (for example, `1.0.100`) and merge to `main`.
2. Run `npm run extension:package` locally to test the archive (or trigger a manual `workflow_dispatch` dry run in GitHub Actions).
3. Create and push a matching release tag:
   ```bash
   git tag extension-v1.0.100
   git push origin extension-v1.0.100
   ```
4. GitHub Actions validates that the tag matches `extension/manifest.json`, builds the deterministic zip and `.sha256` checksum, generates a build provenance attestation via `actions/attest-build-provenance`, and publishes both assets to the GitHub Release.
5. Reviewers and users can verify any downloaded release archive:
   ```bash
   sha256sum -c yearly-extension-v1.0.100.zip.sha256
   gh attestation verify yearly-extension-v1.0.100.zip --repo shahakz11/yearly-app
   ```
6. Upload the verified GitHub Release zip manually to the Chrome Web Store developer dashboard.

---

## 6. Verification & Test Architecture

The repository verifies production code directly across three active Jest suites plus static site and hygiene checks:

| Suite | Location | Scope | Command |
|---|---|---|---|
| **Shared & Core Engine** | `shared/__tests__/` | Classifier, catalog, greetings, FloristOne & WhatsApp links, bundle contract, adversarial inputs, and cross-surface `CoreEngine.js` parity | `npm run test:shared` |
| **Chrome Extension** | `tests/extension/` | Manifest V3 compliance, content script badge injection, popup flows, storage, background service worker, and local telemetry | `npm run test:extension` |
| **Google Apps Script** | `gas/__tests__/` | Hermetic GAS integration, CardService flows, reminders, WebApp API, and observability | `npm run test:gas` |
| **Hygiene & Docs** | `scripts/` | JSON/manifest validation, JS syntax, `CoreEngine.js` parity, and `docs/` site checks | `npm run lint:hygiene` / `npm run verify:docs` |

Run the complete test suite at any time:
```bash
npm test
```

---

## 7. License

MIT License. Built for effortless, privacy-first personal gifting with [Yearly](https://yearly.click/).
