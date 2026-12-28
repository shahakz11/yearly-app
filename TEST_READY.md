# TEST_READY: Yearly Production Test Suites

**Status**: 🟢 **READY FOR ACCEPTANCE GATING**

---

## 1. Quick Runner Commands

Run all tests across the entire repository:
```bash
npm test
```

Run TypeScript typecheck:
```bash
npx tsc --noEmit
```

Run individual production test suites:
```bash
# Shared Core Engine unit & cross-surface parity tests
npm run test:shared

# CoreEngine adversarial classification & cross-surface parity suite
npx jest shared/__tests__/coreEngineParity.test.ts

# Chrome Extension unit & integration tests
npm run test:extension

# Google Apps Script integration & observability tests
npm run test:gas
```

---

## 2. Test Architecture & Suite Breakdown

All automated tests execute directly against real production modules in `shared/`, `extension/`, and `gas/` with zero mock-only E2E simulators:

| Suite | Directory | Focus |
|---|---|---|
| **Shared & Core Engine** | `shared/__tests__/` | Classifier, catalog, greetings, WhatsApp links, standalone `CoreEngine.js` bundle contract, adversarial inputs, and byte-identical cross-surface parity (`shared/`, `gas/`, `extension/core/`) |
| **Chrome Extension** | `tests/extension/` | Manifest V3 validation, Google Calendar content script badge injection & modal, toolbar popup, storage & offline demo fallback, background worker, and local-only telemetry |
| **Google Apps Script** | `gas/__tests__/` | Workspace Add-on sidebar cards, daily celebration scan, `CelebrationLog` sheet deduplication/audit trail, Web App endpoints, and observability |

---

## 3. Test Suite Files

```
shared/__tests__/
├── catalog.test.ts               # Affiliate catalog & URL generation tests
├── classifier.test.ts            # Celebration detection & recipient extraction tests
├── coreEngineBundle.test.ts      # Standalone CoreEngine.js contract & HTTPS link tests
├── coreEngineParity.test.ts      # Adversarial inputs & cross-surface CoreEngine.js parity
├── greetings.test.ts             # Personalized greeting template tests
├── verify-docs-parity.test.ts    # Docs parity verification tests
└── whatsapp.test.ts              # WhatsApp deep-link generation tests

tests/extension/
├── background.test.ts            # Extension service worker tests
├── content.test.ts               # Calendar DOM badge injection & modal tests
├── manifest.test.ts              # Manifest V3 specification & permission tests
├── popup.test.ts                 # Toolbar popup UI & gifting flow tests
├── storage.test.ts               # Storage sync & demo mode fallback tests
└── telemetry.test.ts             # Local-only telemetry guardrails

gas/__tests__/
├── gasIntegration.test.ts        # Hermetic GAS Add-on, WebApp, & Sheets integration tests
└── observability.test.ts         # GAS structured logging & observability tests
```

---

## 4. Verification Highlights

1. **Production-Backed Coverage**:
   - Every Jest suite imports and tests real production code in `shared/`, `extension/`, and `gas/`.
   - Zero network requests to live external services; runs deterministically in Node.
2. **Adversarial & Parity Hardening**:
   - `shared/__tests__/coreEngineParity.test.ts` verifies zero-width characters, emoji/punctuation tags, multi-line notes, joint recipient phrasing, noisy negative rejection, and byte-identical SHA-256 + behavioral parity across `shared/CoreEngine.js`, `gas/CoreEngine.js`, and `extension/core/CoreEngine.js`.
3. **Repository & Docs Hygiene**:
   - `npm run lint:hygiene` validates JSON/manifests, JS syntax, extension privacy guardrails, and `CoreEngine.js` byte parity.
   - `npm run verify:docs` validates `docs/` links, CNAME, and disclosures.
