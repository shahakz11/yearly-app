# AGENTS.md

This repository spans multiple surfaces (`shared/`, `gas/`, `extension/`, `docs/`, and `tests/`). All contributors and coding agents must verify their local runtime and run the local CI parity checks below before committing or pushing changes.

## Local Runtime & Prerequisites

- **Node.js `>=20.5.0`** (with **Node.js 22 LTS** pinned in `.nvmrc` to match `.github/workflows/ci.yml` and `.github/workflows/lint.yml`)
- **npm `>=9.0.0`** (matching `lockfileVersion: 3` in `package-lock.json` and locked dependencies such as `@google/clasp`, `@hono/node-server`, and `mute-stream`) with deterministic lockfile installs via `npm ci`
- **Python `>=3.12`** (pinned to `3.12` in `.github/workflows/verify-website.yml`) with `requirements-website-test.txt` for static website verification (`tests/verify_website.py`)

## Required Local CI Parity Checks

Run these exact commands from the repository root to match `.github/workflows/ci.yml` and `.github/workflows/lint.yml`:

```bash
# 1. Verify active Node.js version (switch via nvm if available)
nvm use
node -v

# 2. Install dependencies deterministically from package-lock.json
npm ci

# 3. Run strict ESLint 9 checks (zero errors, zero warnings; matches .github/workflows/lint.yml)
npm run lint

# 4. Verify Prettier formatting across all tracked source, test, and config files (matches .github/workflows/lint.yml)
npm run format:check

# 5. Run strict TypeScript typechecking (tsc --noEmit; owned by .github/workflows/lint.yml)
npm run typecheck

# 6. Run the single Jest CI gate across all surfaces with coverage thresholds (Unit + Integration + E2E; matches .github/workflows/ci.yml)
npm run test:coverage
```

## Auto-Fixing & Pre-Commit Hooks (ESLint 9, Prettier, Husky)

- **Auto-fix lint issues**: `npm run lint:fix`
- **Format files with Prettier**: `npm run format` (run `npm run build:core` afterwards if `shared/CoreEngine.js` changed so `gas/CoreEngine.js` and `extension/core/CoreEngine.js` stay byte-identical)
- **Husky pre-commit guardrails**: Installed automatically via `npm run prepare` (`husky`). On every commit, `.husky/pre-commit` runs `npm run check:git-ignore` and `npx lint-staged`, enforcing zero tracked git-ignored files, `eslint --max-warnings 0 --no-warn-ignored` and `prettier --check` on staged `.ts`, `.tsx`, `.js`, and `.mjs` files, and `prettier --check` on staged `.json` files. Do not bypass hooks with `--no-verify`.

## Additional CI & Lint Parity Checks

Depending on the files you modify, also run the matching workflow checks from `.github/workflows/ci.yml` and `.github/workflows/lint.yml`:

```bash
# Git ignore hygiene (verifies no tracked or staged files match .gitignore; matches .github/workflows/git-hygiene.yml)
npm run check:git-ignore

# Repository hygiene, JSON/manifest validation, JS syntax, read-only CoreEngine parity & GitHub Actions SHA-pinning policy (does not overwrite files; run `npm run build:core` to regenerate gitignored copies)
npm run lint:hygiene

# Docs static site: compile shared Tailwind CSS first (required before local preview, verify:docs, or verify_website.py)
npm run build:docs:css
npm run verify:docs
npm run verify:docs:parity

# Python website verification suite (matches .github/workflows/verify-website.yml):
# 1. Create a local virtual environment, install pinned Python deps, and install Playwright Chromium
python3 -m venv .venv
.venv/bin/pip install -r requirements-website-test.txt
.venv/bin/python -m playwright install chromium
# 2. Run the self-test fixture and the full docs/ acceptance suite (after `npm run build:docs:css`)
.venv/bin/python tests/verify_website.py --self-test
.venv/bin/python tests/verify_website.py

# Chrome extension deterministic packaging (writes dist/yearly-extension-v<version>.zip + .sha256)
npm run extension:package
# Alias used by existing CI/deploy workflows:
npm run package:extension

# Tag-triggered Chrome extension GitHub Release (.github/workflows/release-extension.yml):
# 1. Verify tag matches extension/manifest.json version (fails fast on mismatch)
node scripts/verify-extension-tag.mjs --tag extension-v<version>
# 2. Push tag `extension-v<version>` to publish zip, .sha256, and build provenance attestation
#    (or run `workflow_dispatch` for a dry-run workflow artifact without publishing a release)

# Google Apps Script local verification, manifest lock & staging-only clasp commands (never push directly to production)
npm run gas:manifest:verify
npm run gas:manifest:lock
npm run gas:verify
npm run gas:staging:status
npm run gas:staging:push
npm run gas:staging:deploy

# Playwright Chrome extension E2E (matches .github/workflows/ci.yml)
npm run test:playwright

# Full Jest suite without coverage and scoped Jest suites (for faster local iteration before running the `npm run test:coverage` CI gate)
npm test
npm run test:shared
npm run test:extension
npm run test:gas
npm run test:e2e
```

## Governance GitHub App Credentials

Repository governance workflows (`.github/workflows/sync_branch_protection.yml`, `.github/workflows/sync-repo-metadata.yml`, `.github/workflows/auto-update-prs.yml`, and `.github/workflows/auto-merge-prs.yml`) authenticate using short-lived GitHub App installation tokens minted via `actions/create-github-app-token` rather than long-lived PATs:

- **Repository variable**: `GOVERNANCE_APP_ID` (GitHub App ID)
- **Repository secret**: `GOVERNANCE_APP_PRIVATE_KEY` (GitHub App PEM private key)
- **Required GitHub App repository permissions**:
  - **Administration**: Read and write (`.github/workflows/sync_branch_protection.yml` and `.github/workflows/sync-repo-metadata.yml` request `permission-administration: read` for `mode=audit` and `permission-administration: write` for `mode=apply`)
  - **Contents**: Read and write (`.github/workflows/auto-update-prs.yml` and `.github/workflows/auto-merge-prs.yml` request `permission-contents: write` so branch updates trigger `pull_request` CI checks and bot merges trigger downstream `on: push` workflows on `main`)
  - **Pull requests**: Read and write (`.github/workflows/auto-update-prs.yml` and `.github/workflows/auto-merge-prs.yml` request `permission-pull-requests: write`)
  - **Workflows**: Read and write *(optional — required only if `.github/workflows/auto-update-prs.yml` or `.github/workflows/auto-merge-prs.yml` should update or merge PRs that modify `.github/workflows/*`; otherwise HTTP 403 is logged and skipped)*
- **Missing-credential fallback & fail-fast behavior**:
  - `.github/workflows/sync_branch_protection.yml` and `.github/workflows/sync-repo-metadata.yml` validate `vars.GOVERNANCE_APP_ID` and `secrets.GOVERNANCE_APP_PRIVATE_KEY` up front. When either credential is absent, scheduled runs and read-only audits skip `actions/create-github-app-token`, emit a warning with setup instructions in `$GITHUB_STEP_SUMMARY`, and fall back to a read-only drift audit using `github.token`. In `.github/workflows/sync_branch_protection.yml`, requesting `mode=apply` via `workflow_dispatch` without App credentials still fails fast (`exit 1`).
  - `.github/workflows/auto-update-prs.yml` skips token minting and branch updates on `push` events when App credentials are absent, emitting a single `::warning::` annotation and setup instructions in `$GITHUB_STEP_SUMMARY`; manual `workflow_dispatch` runs still fail fast (`exit 1`) when credentials are missing.
  - `.github/workflows/auto-merge-prs.yml` emits a warning annotation, appends setup guidance to `$GITHUB_STEP_SUMMARY`, and falls back to `GITHUB_TOKEN` when credentials are absent so PR auto-merge still succeeds.
- **One-command local bootstrap**: After creating and installing the GitHub App on the repository (one-time manual GitHub UI step), run `npm run bootstrap:governance -- --dry-run` to validate `.github/rulesets/main-branch-protection.json` (including pinned `integration_id` values) and `.github/repository-metadata.json` and preview all actions, then run `npm run bootstrap:governance -- --app-id <APP_ID> --private-key-file <PATH_TO_PEM>` using an authenticated `gh` CLI session with admin access to apply the ruleset, warn if overlapping classic branch protection is active on `main`, apply `.github/repository-metadata.json` (`homepage` and `topics`), store `GOVERNANCE_APP_ID` and `GOVERNANCE_APP_PRIVATE_KEY`, and dispatch dry-run checks for all three governance workflows.

## Guardrails & Notes

- **Node/npm engine constraint**: `package.json` declares `"engines": { "node": ">=20.5.0", "npm": ">=9.0.0" }`. Running `npm install` on Node 18 emits an `EBADENGINE` warning; switch to Node 22 via `nvm use` (or upgrade to Node 20.5.0+).
- **Strict exit codes**: Never suppress failures with `continue-on-error: true`, `|| true`, or error-masking flags in CI workflows or verification scripts.
- **No skipped required checks**: Do not add `paths` or `paths-ignore` filters to `.github/workflows/ci.yml` or `.github/workflows/lint.yml` so required branch-protection checks always report.
- **Compiler & test strictness**: Keep `tsconfig.json` (`strict: true`) and `jest.config.js` (hermetic `node` test environment) intact.
- **CoreEngine parity**: Keep `shared/CoreEngine.js`, `gas/CoreEngine.js`, and `extension/core/CoreEngine.js` byte-identical (`npm run lint:hygiene` verifies parity read-only without overwriting files; run `npm run build:core` to regenerate the gitignored copies locally).
- **Workflow supply-chain pinning**: Pin all non-local `uses:` references in `.github/workflows/*.{yml,yaml}` to immutable 40-character commit SHAs (with trailing version comments) and never pipe `curl` directly to `sh`/`bash` (enforced by `npm run lint:hygiene`).
- **Workflow job timeouts**: Set an explicit integer `timeout-minutes` (`1`–`60`) on every standard runner job (`runs-on:`) in `.github/workflows/*.{yml,yaml}` (omit `timeout-minutes` on reusable workflow caller jobs using `uses:` without `runs-on:`, as GitHub Actions forbids it on callers; enforced by `npm run lint:hygiene`).
- **Git ignore hygiene & local setup**: Never track or force-add files matched by `.gitignore` (enforced locally via `.husky/pre-commit`, wired by `npm run prepare`, and in CI via `.github/workflows/git-hygiene.yml` running `npm run check:git-ignore`). Production GAS releases are consolidated in `.github/workflows/deploy.yml` (`verify-gas-bundle` -> `package-gas-bundle` with SHA-256 + build provenance attestation -> `deploy-gas` using ephemeral `${RUNNER_TEMP}` clasp config, PR-approved manifest lock verification, single-version Add-on deployment, and optional `archive_stale_gas_deployments` / `allow_manifest_overwrite` dispatch inputs). Whenever `gas/appsscript.json` changes in a PR, run `npm run gas:manifest:lock` locally to refresh `gas/appsscript.approved.json` (canonical SHA-256 + approved `oauthScopes`), verify OAuth scope parity against `marketing-kit/gwm-store-listing.md` via `npm run gas:manifest:verify` (enforced in `verify-gas-bundle`), and commit both files for human PR review (CI never rewrites `gas/appsscript.approved.json`). During scheduled `deploy-gas` runs, `scripts/deploy-gas.js --push-only --approved-manifest-lock` verifies the canonical SHA-256 of `gas/appsscript.json` against `gas/appsscript.approved.json`, pulls the live remote manifest into an ephemeral `${RUNNER_TEMP}` directory to log a sorted field-level diff (highlighting `oauthScopes`, `webapp`, `urlFetchWhitelist`, and `dependencies`) to stdout and `$GITHUB_STEP_SUMMARY`, and only then runs `clasp push --force`; any hash mismatch or missing lock file fails fast before pushing. Manual `workflow_dispatch` with `allow_manifest_overwrite: true` remains available for emergency overrides (`--force-manifest`), while unverified `--force-manifest` is rejected in non-dispatch CI contexts. For local staging QA or dry-run inspection, copy `.clasp.example.json` to `.clasp.staging.json` with your staging `scriptId` and run `npm run gas:manifest:verify`, `npm run gas:verify`, `npm run gas:staging:push`, `node scripts/deploy-gas.js --push-only --dry-run` (or `--diff-manifest` / `--push-only --dry-run --approved-manifest-lock` / `--push-only --dry-run --force-manifest`), and `npm run gas:archive:stale -- --dry-run` (never force-push against production directly from a local machine).
