---
id: yearly-ops-and-analytics
description: Use Yearly's hosted Cloud Run MCP servers (GA4 Analytics, GAS, Chrome Web Store, Google Workspace Marketplace readiness, and GitHub CI/CD Ops) as the authoritative source of live product telemetry and operational state.
---

# Yearly Ops, Analytics & Live Product Telemetry

Always use Yearly's dedicated Cloud Run MCP integrations (`yearly-analytics-mcp`, `yearly-gas-mcp`, `yearly-cws-mcp`, `yearly-gwm-mcp`, `yearly-github-ops-mcp`) for live telemetry and operations. Do **not** rely on unauthenticated raw Google API MCP endpoints that return `401 Unauthorized`.

## Core Yearly Identifiers

- **Product:** Yearly ("Yearly - Google Calendar Assistant", legacy repo folder `Auto-gifter`, GitHub `shahakz11/yearly-app`)
- **Website:** `https://yearly.click` (GitHub Pages from `docs/`)
- **Google Analytics 4 (GA4):** Property ID `561171728` · Measurement ID `G-2KK154DBE3` (tracks both `yearly.click` and the Google Workspace Marketplace app listing)
- **Google Ads:** `AW-18531225974`
- **Google Cloud Project:** `yearly-app-prod-23354` (Project Number `729862306327`)
- **Google Apps Script (GAS):** Script ID `1npdnwVfvZjFN144mZbavVA5PkoMPh6hs8oK8lE8iqYfojG2rwjRB26NA`
  - Add-on Deployment ID: `AKfycbz6HLaUuVMPfzcdryqjXcYRmtgCCifgWsFuq9HT8JRu5ghBB3q9UwLN2EFBHqKC9cRc`
  - Web App Deployment ID: `AKfycbxj8A8nR6GWPae55H78tCM9g5d_pwzA7zMsdlcGAl6C8zdyjBBLVsV3Cwvy0vhwmtcI`
- **Chrome Web Store Extension ID:** `lhifmijfheppabhbjphipdeafeklnpnn`
- **Google Workspace Marketplace URL:** `https://workspace.google.com/marketplace/app/yearly/729862306327`

## Which MCP to Use for Each Question

1. **Traffic, Funnels, Search Console & Conversions (`yearly-analytics-mcp`)**
   - `ga4_get_yearly_funnel` — 28-day daily trend, top pages, event counts, and acquisition channels.
   - `ga4_run_report` — Custom GA4 queries (e.g. compare `/quiz/` vs `/` engagement, filter by `eventName` or `sessionDefaultChannelGroup`).
   - `ga4_get_realtime_report` — Live active users & pages.
   - `gsc_list_sites`, `gsc_query_analytics`, `gsc_inspect_url` — Google Search Console clicks, impressions, CTR, average position, and URL indexing status for `yearly.click`.
   - `audit_yearly_site` — Live HTTP status, SEO metadata, GA4/Ads tag presence, and `YEARLY_GWM_MARKETPLACE_APPROVED` flag.
2. **Google Apps Script Health & Logs (`yearly-gas-mcp`)**
   - `gas_get_project_info`, `gas_list_deployments`, `gas_list_versions`, `gas_list_processes`, `gas_read_cloud_logs`.
3. **Chrome Web Store Status (`yearly-cws-mcp`)**
   - `cws_get_live_store_listing` (always works) and `cws_get_item_status` (DRAFT/PUBLISHED state when CWS OAuth is configured).
4. **Google Workspace Marketplace Readiness (`yearly-gwm-mcp`)**
   - `gwm_check_live_listing`, `gwm_audit_listing_readiness`, `gwm_get_marketplace_analytics`.
5. **CI/CD & Link Health (`yearly-github-ops-mcp`)**
   - `github_list_workflow_runs`, `github_get_run_jobs`, `github_check_deploy_secrets`, `check_external_urls`.
