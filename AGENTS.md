# Repository Agent & Contributor Guidelines

This repository spans multiple surfaces (`shared/`, `gas/`, `extension/`, `src/`, `docs/`, and `tests/`). All contributors and coding agents must run the local CI parity checks below before committing or pushing changes.

## Prerequisites

- **Node.js 22 LTS** (matches `.github/workflows/ci.yml` and `.github/workflows/lint.yml`)
- **npm** with deterministic lockfile installs via `npm ci` (using the committed `package-lock.json`)

## Required Local CI Parity Checks

Run these exact commands from the repository root to match `.github/workflows/ci.yml`:

```bash
# 1. Install dependencies deterministically from package-lock.json
npm ci

# 2. Run strict TypeScript typechecking (tsc --noEmit)
npm run typecheck

# 3. Run the full Jest test suite across all surfaces (jest --runInBand)
npm test
```

## Additional CI & Lint Parity Checks

Depending on the files you modify, also run the matching workflow checks from `.github/workflows/ci.yml` and `.github/workflows/lint.yml`:

```bash
# Repository hygiene, JSON/manifest validation, JS syntax & CoreEngine parity
npm run lint:hygiene

# Docs static site, link, CNAME, disclosure & FAQ schema validation
npm run verify:docs
npm run verify:docs:parity

# Chrome extension packaging dry-run
npm run package:extension

# Scoped Jest suites (for faster local iteration before running full `npm test`)
npm run test:shared
npm run test:extension
npm run test:gas
npm run test:e2e
```

## Guardrails

- **Strict exit codes**: Never suppress failures with `continue-on-error: true`, `|| true`, or error-masking flags in CI workflows or verification scripts.
- **No skipped required checks**: Do not add `paths` or `paths-ignore` filters to `.github/workflows/ci.yml` or `.github/workflows/lint.yml` so required branch-protection checks always report.
- **Compiler & test strictness**: Keep `tsconfig.json` (`strict: true`) and `jest.config.js` (hermetic `node` test environment) intact.
- **CoreEngine parity**: Keep `shared/CoreEngine.js`, `gas/CoreEngine.js`, and `extension/core/CoreEngine.js` byte-identical (verified by `npm run lint:hygiene`).
