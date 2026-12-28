# AGENTS.md

## Local Runtime & CI Parity

This repository requires **Node.js `>=20.5.0`** (with **Node.js 22 LTS** pinned in `.nvmrc` to match GitHub Actions CI) and **npm `>=9.0.0`** (matching `lockfileVersion: 3` in `package-lock.json` and locked dependencies such as `@google/clasp`, `@hono/node-server`, and `mute-stream`).

Before running tests or submitting changes, verify your local runtime and run the core checks:

```bash
# 1. Verify active Node.js version (switch via nvm if available)
nvm use
node -v

# 2. Install dependencies cleanly
npm ci

# 3. Run full test suite (Unit + Integration + E2E)
npm test

# 4. Run TypeScript typecheck
npx tsc --noEmit

# 5. Run repository hygiene and docs validation (matches CI)
npm run lint:hygiene
npm run verify:docs
```

## Notes
- `package.json` declares `"engines": { "node": ">=20.5.0", "npm": ">=9.0.0" }`. Running `npm install` on Node 18 emits an `EBADENGINE` warning; switch to Node 22 via `nvm use` (or upgrade to Node 20.5.0+).
- Keep `shared/CoreEngine.js`, `gas/CoreEngine.js`, and `extension/core/CoreEngine.js` byte-identical (enforced by `npm run lint:hygiene`).
