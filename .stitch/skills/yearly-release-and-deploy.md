---
id: yearly-release-and-deploy
description: Safe release runbook for deploying Yearly across Google Apps Script (clasp/API), Chrome Web Store, GitHub Pages, and Google Workspace Marketplace listing readiness.
---

# Yearly Release & Deployment Runbook

Yearly ships across **three surfaces**: `yearly.click` (GitHub Pages from `docs/`), Chrome Extension (`extension/`), and Google Workspace Add-on (`gas/`), with `shared/CoreEngine.js` kept byte-identical across `shared/`, `gas/`, and `extension/core/`.

## Safety & Quality Gates (Mandatory)

1. **Prefer Gated GitHub Actions Deploys (`deploy.yml`)**
   - All production code changes should land on `main` via PR so `ci.yml`, `lint.yml`, and `deploy.yml` verification gates run automatically.
   - Check `github_check_deploy_secrets` before assuming auto-deploy is active:
     - GAS auto-deploy requires `CLASPRC_JSON`.
     - Chrome Web Store auto-publish requires `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`, `CWS_EXTENSION_ID`.
   - Use `github_trigger_deploy_workflow` (or `gas_trigger_gated_deploy` / `cws_trigger_gated_deploy`) with `dry_run=true` first, then `dry_run=false, confirm=true` only when explicitly requested.

2. **Direct GAS Version & Deployment Updates (`yearly-gas-mcp`)**
   - Always inspect `gas_list_deployments` and `gas_list_versions` first.
   - Run `gas_create_version_and_deploy` with `dry_run=true` to verify target deployment IDs (`addon` vs `webapp` vs `both`) before setting `dry_run=false, confirm=true`.

3. **Chrome Web Store Releases (`yearly-cws-mcp`)**
   - Check `cws_get_live_store_listing` and `cws_get_item_status` first.
   - Upload verified CI zips via `cws_upload_from_github_artifact` (uploads as **DRAFT**).
   - Default to `target="trustedTesters"` on `cws_publish_item`; only publish to `target="default"` (public) when explicitly confirmed.

4. **Google Workspace Marketplace Store Listing (`yearly-gwm-mcp`)**
   - Google does **not** offer a public REST API to edit Marketplace store listing copy/screenshots or click "Submit for Review".
   - Always run `gwm_audit_listing_readiness` to verify:
     1. Zero version drift between GAS latest version and Add-on deployment `AKfycbz6...` (fix via `gwm_sync_addon_deployment`).
     2. All required `yearly.click` legal/support URLs return HTTP 200.
     3. `gas/appsscript.json` OAuth scopes match `marketing-kit/gwm-store-listing.md`.
   - When manual submission is required, provide the exact Cloud Console deep links returned by `gwm_audit_listing_readiness` and the exact GAS version number to enter in App Configuration.
   - Once `gwm_check_live_listing` confirms the listing is publicly live, open a PR flipping `YEARLY_GWM_MARKETPLACE_APPROVED` to `true` in `docs/index.html`.
