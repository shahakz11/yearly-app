# Auto-Gifter 🎁

> **Zero-install dual-surface gifting assistant plugging directly into Google Calendar.**  
> Seamlessly detects birthdays, anniversaries, and personal milestones, builds 1-tap WhatsApp greetings with curated affiliate gift cards, and maintains a zero-cost audit trail in Google Sheets.

---

## 1. Architecture Overview

Auto-Gifter solves the friction of forgotten celebrations by embedding gift recommendations directly into the user's primary calendar workflow with **zero standalone app installation required**. It operates across two complementary surfaces powered by a single universal core engine:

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
    │ • onCalendarEventOpen hook  │                             │ • Click-on-badge modal      │
    │ • 8:00 AM 14-day daily cron │                             │ • Toolbar quick-action popup│
    │ • Headless WebApp JSON API  │                             │ • chrome.storage.sync       │
    └──────────────┬──────────────┘                             └──────────────┬──────────────┘
                   │                                                           │
                   │               ┌───────────────────────────┐               │
                   └──────────────►│    Universal Core Engine  │◄──────────────┘
                                   │    (Shared UMD Bundle)    │
                                   ├───────────────────────────┤
                                   │ • Event Classification    │
                                   │ • Recipient Extraction    │
                                   │ • Affiliate Brand Catalog │
                                   │ • Parameterized Greetings │
                                   │ • 1-Tap WhatsApp Link     │
                                   └─────────────┬─────────────┘
                                                 │
                                                 ▼
                                   ┌───────────────────────────┐
                                   │       Google Sheets       │
                                   │     ("CelebrationLog")    │
                                   ├───────────────────────────┤
                                   │ • 9-column audit trail    │
                                   │ • Event ID deduplication  │
                                   │ • Send status tracking    │
                                   └───────────────────────────┘
```

### Surfaces & Capabilities

1. **Google Workspace Add-on (`gas/`)**:
   - Native Calendar contextual sidebar rendered via Google Apps Script `CardService` on desktop and mobile.
   - Listens to calendar event open triggers (`onCalendarEventOpen`), detects celebrations, and displays brand chips ($15, $25, $50, $100), selectable greetings, and a 1-tap WhatsApp share link.
   - Automated 8:00 AM daily trigger scanning the upcoming 14-day calendar window, logging newly discovered events to Google Sheets with dual-key deduplication (`Event ID` + `Date_RecipientName`).
   - Exposes a token-authenticated headless JSON Web App API (`doGet`/`doPost`) where `ping` and `catalog` are public, read endpoints (`events`, `get_settings`, `history`, `health_logs`) require `AUTOGIFTER_API_TOKEN`, and state-changing endpoints (`save_settings`, `sync_all`, `log_gift`, `test_alert`, `telemetry`) require `POST` with `token` in the JSON body.

2. **Chrome Extension (`extension/`)**:
   - Lightweight Manifest V3 extension active on `https://calendar.google.com/*`.
   - Content script injects visual 🎁 badges directly onto Google Calendar event chips via a debounced `MutationObserver` targeting stable ARIA and accessibility attributes (`div[data-eventchip]`, `div[role="button"]`).
   - Clicking a 🎁 badge stops calendar event propagation and opens an in-page gifting modal with brand choices, amount chips, and 1-tap WhatsApp generation.
   - Toolbar popup displays 14-day celebration feed, settings drawer, and offline demo mode fallback (`demoCelebrations.json`).

3. **Universal Core Engine (`shared/`)**:
   - Zero-dependency modules exportable to CommonJS, ESM, Google Apps Script V8 global scope, and Chrome MV3.
   - Byte-identical bundle (`CoreEngine.js`) synced across `shared/`, `gas/`, and `extension/core/` to guarantee 100% bit-identical classification and URL generation.
   - Curated affiliate brands: **Starbucks** (☕), **DoorDash** (🍕), **Amazon** (📦), and **Target** (🎯) with standard amount chips ($15, $25, $50, $100).
   - Smart name extractor supporting possessives (`"Sarah's Birthday 🎂"` -> `"Sarah"`), markers (`"Birthday for Sarah"` -> `"Sarah"`), couple names (`"Dave & Alice"`), diacritics (`Zoë`, `José`), zero-width characters, and stop-word rejection (`"Surprise Birthday Party"` -> `null`).
   - Strict negative filtering rejecting non-celebrations (`"Team Standup"`, `"Doctor Appointment"` -> `isCelebration: false`).

4. **Audit Trail Persistence (`CelebrationLog`)**:
   - Zero-maintenance Google Sheet storing all detected events and gift send records across 9 standard columns.

---

## 2. Code Layout

```
Auto-gifter/
├── shared/                       # Universal Core Engine (TypeScript & UMD)
│   ├── catalog.json              # Curated brands, amounts, affiliate templates
│   ├── catalog.ts                # Catalog accessor and URL interpolator
│   ├── classifier.ts             # Regex/emoji detection, name extraction, negative rejection
│   ├── greetings.ts              # Personalized greeting template matrix
│   ├── whatsapp.ts               # WhatsApp share URL generator
│   ├── index.ts                  # Shared module entry point
│   ├── CoreEngine.js             # Universal zero-dependency standalone bundle
│   └── __tests__/                # Shared unit test suites
├── gas/                          # Google Workspace Add-on (Google Apps Script)
│   ├── appsscript.json           # Add-on manifest with Calendar triggers & scopes
│   ├── CoreEngine.js             # Byte-identical copy of universal core engine
│   ├── AddOn.js                  # CardService sidebar card builder
│   ├── SheetsLogger.js           # CelebrationLog provisioning, deduplication, & logging
│   ├── WebApp.js                 # doGet/doPost JSON dispatcher
│   └── __tests__/                # Hermetic in-memory GAS integration tests
├── extension/                    # Chrome Extension Manifest V3
│   ├── manifest.json             # Manifest V3 configuration
│   ├── core/
│   │   └── CoreEngine.js         # Byte-identical copy of universal core engine
│   ├── content/
│   │   ├── content.js            # Calendar DOM observer & 🎁 badge injector
│   │   └── content.css           # Styling for 🎁 badge and in-calendar modal
│   ├── popup/
│   │   ├── popup.html            # Toolbar popup markup
│   │   ├── popup.js              # Toolbar popup controller & settings drawer
│   │   └── popup.css             # Glassmorphic UI styling
│   ├── storage.js                # chrome.storage.sync abstraction with demo fallback
│   ├── fixtures/
│   │   └── demoCelebrations.json # Offline demo data for instant evaluation
├── tests/
│   └── extension/                # Chrome extension unit & integration tests
│       ├── background.test.ts    # Service worker tests
│       ├── content.test.ts       # Calendar DOM badge & modal tests
│       ├── manifest.test.ts      # Manifest V3 compliance tests
│       ├── popup.test.ts         # Toolbar popup UI & flow tests
│       ├── storage.test.ts       # Storage & offline demo fallback tests
│       └── telemetry.test.ts     # Local-only telemetry guardrail tests
├── DEMO_GUIDE.md                 # 60-second zero-install evaluation guide
└── README.md                     # Comprehensive project documentation
```

---

## 3. Quickstart & Verification

### Prerequisites
- Node.js (v20.5.0 or higher, v22 LTS recommended via .nvmrc)
- npm (v9.0.0 or higher)

### Installation
```bash
# Clone the repository
git clone https://github.com/your-org/auto-gifter.git
cd auto-gifter

# Install dependencies
npm install
```

### Running Tests
```bash
# Run full repository test suite
npm test

# Run TypeScript type check
npx tsc --noEmit

# Run shared core & cross-surface parity tests
npm run test:shared

# Run CoreEngine adversarial & cross-surface parity tests
npx jest shared/__tests__/coreEngineParity.test.ts

# Run Chrome extension tests
npm run test:extension

# Run Google Apps Script integration tests
npm run test:gas
```

---

## 4. Google Workspace Add-on Setup

The Workspace Add-on is defined in `/gas` and executes inside the Google Apps Script V8 runtime.

### 1. Create Apps Script Project
1. Visit [script.google.com](https://script.google.com) and create a new project named `Auto-Gifter Backend`.
2. In Project Settings, enable **"Show 'appsscript.json' manifest file in editor"**.
3. Replace the contents of `appsscript.json` with `/gas/appsscript.json`.

### 2. Copy Source Files
Add the following files into your Apps Script editor:
- `CoreEngine.gs` (paste contents of `gas/CoreEngine.js`)
- `AddOn.gs` (paste contents of `gas/AddOn.js`)
- `SheetsLogger.gs` (paste contents of `gas/SheetsLogger.js`)
- `WebApp.gs` (paste contents of `gas/WebApp.js`)

### 3. Install Add-on Triggers
In the script editor, run `installDailyTrigger()` once. This schedules `dailyCelebrationScan()` to run automatically every morning at 8:00 AM, scanning the next 14 days and recording upcoming celebrations to your `CelebrationLog` sheet.

### 4. Deploy Web App JSON API
1. In the Apps Script editor, open **Project Settings** > **Script Properties** and add a strong random secret property named `AUTOGIFTER_API_TOKEN` (for example, a 32+ character random string). The Web App fails closed and rejects all privileged requests until `AUTOGIFTER_API_TOKEN` is configured.
2. Click **Deploy** > **New deployment**.
3. Select type: **Web app**.
4. Set **Execute as**: *Me (your account)*.
5. Set **Who has access**: *Anyone* (callers authenticate using `AUTOGIFTER_API_TOKEN` rather than interactive Google login).
6. Click **Deploy** and copy your Web App URL (e.g. `https://script.google.com/macros/s/.../exec`).
7. When calling the Web App API:
   - Public `GET` actions: `ping`, `catalog`.
   - Authenticated `GET` read actions (`events`, `get_settings`, `history`, `health_logs`): pass `token=<AUTOGIFTER_API_TOKEN>`.
   - Authenticated `POST` actions (`save_settings`, `sync_all`, `log_gift`, `test_alert`, `telemetry`): send a JSON body containing `"token": "<AUTOGIFTER_API_TOKEN>"`.

### 5. Test Contextual Calendar Card
1. Open Google Calendar on web or mobile.
2. Select any birthday or anniversary event (e.g. `"Sarah's Birthday 🎂"`).
3. The Auto-Gifter right-sidebar card opens automatically showing:
   - Celebration status and detected name.
   - Gift brand chips ($15, $25, $50, $100).
   - Pre-written greeting in a selectable text field.
   - 1-tap **"Share via WhatsApp"** button.

---

## 5. Chrome Extension Installation

The extension runs on Manifest V3 and requires zero build steps or bundlers.

### 1. Load Unpacked Extension
1. Open Google Chrome and navigate to `chrome://extensions/`.
2. Toggle on **"Developer mode"** in the top-right corner.
3. Click **"Load unpacked"** in the top-left toolbar.
4. Select the `extension/` directory from this repository:
   ```
   /Users/ggbushi/Documents/Auto-gifter/extension
   ```
5. Confirm that **Auto-Gifter** appears in your extension list with version `1.0.0`.

### 2. Configure Backend Connection (Optional)
- By default, Auto-Gifter runs in **Offline Demo Mode**, serving synthetic celebrations from `extension/fixtures/demoCelebrations.json`.
- To connect to your live Google Apps Script backend:
  1. Click the Auto-Gifter 🎁 icon in Chrome's toolbar.
  2. Click the gear icon (⚙️) to open Settings.
  3. Paste your Apps Script Web App URL and your `AUTOGIFTER_API_TOKEN` (saved locally in `chrome.storage.local` as `gasApiToken`), then click **"Save & Connect"**.

### 3. Experience In-Calendar 🎁 Badges
1. Navigate to [calendar.google.com](https://calendar.google.com).
2. Any event chip matching a celebration pattern (e.g. `"Sarah's Birthday 🎂"`, `"Wedding Anniversary 💍"`) will display a prominent **🎁** badge.
3. Non-celebration events (`"Team Standup"`, `"Doctor Appointment"`) will **never** display a badge.
4. Click the 🎁 badge to open the inline gifting modal with instant 1-tap WhatsApp sharing.

---

## 6. Google Sheets Audit Trail (`CelebrationLog`)

All detected celebrations and sent gifts are recorded in a linked Google Sheet named `CelebrationLog`. If the sheet does not already exist, `SheetsLogger.js` automatically provisions it in the user's Google Drive.

### Sheet Columns (9 Standard Headers)
| # | Column Name | Type | Description | Example |
|---|---|---|---|---|
| 1 | `Date` | string (YYYY-MM-DD) | Calendar event start date | `2026-10-15` |
| 2 | `Recipient Name` | string | Extracted celebrant name | `Sarah` |
| 3 | `Event Type` | string | `birthday`, `anniversary`, or `milestone` | `birthday` |
| 4 | `Gift Sent` | boolean | `TRUE` if gift was shared, else `FALSE` | `TRUE` |
| 5 | `Greeting Used` | string | Text of message sent | `Happy Birthday Sarah! 🎂...` |
| 6 | `Brand Chosen` | string | Selected affiliate gift brand | `Starbucks` |
| 7 | `Amount` | number | Gift card dollar amount | `25` |
| 8 | `Event ID` | string | Unique Google Calendar event ID | `cal_evt_sarah_001` |
| 9 | `Last Updated` | string (ISO) | Last modification timestamp | `2026-10-15T08:00:00.000Z` |

### Idempotency & Deduplication
- Daily scans inspect the next 14 days and check for existing records using `Event ID` as primary key (with fallback to `Date_RecipientName`).
- Running the scan repeatedly **never** creates duplicate rows.
- Existing user edits and `Gift Sent = TRUE` flags are strictly preserved across recurring daily scans.

---

## 7. Verification & Test Architecture

The repository verifies production code directly across three active test suites:

| Suite | Location | Scope | Command |
|---|---|---|---|
| **Shared & Core Engine** | `shared/__tests__/` | Classifier, catalog, greetings, WhatsApp links, bundle contract, adversarial inputs, and cross-surface `CoreEngine.js` parity | `npm run test:shared` |
| **Chrome Extension** | `tests/extension/` | Manifest V3 compliance, content script badge injection, popup flows, storage, background service worker, and local telemetry | `npm run test:extension` |
| **Google Apps Script** | `gas/__tests__/` | Hermetic GAS integration, CardService flows, Sheets logging, and observability | `npm run test:gas` |

Run the complete test suite at any time:
```bash
npm test
```

---

## 8. License

MIT License. Designed and engineered for seamless, zero-maintenance personal gifting.
