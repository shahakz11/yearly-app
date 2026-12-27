# Yearly Ops MCP Server (GA4 + GAS + Chrome Web Store + GWM Readiness + GitHub Ops)

Remote Streamable HTTP MCP service built for **Stitch Loop** (`MCP_REMOTE`), mirroring the FootyArcade Cloud Run architecture on Google Cloud Run (`yearly-app-prod-23354` / `europe-west3`, Always-Free scale-to-zero config).

## Endpoints

| Endpoint | Stitch Provider ID | Category | Purpose |
| --- | --- | --- | --- |
| `/analytics/mcp` | `yearly-analytics-mcp` | `ANALYTICS_DATA` | GA4 Data & Admin API (`561171728` / `G-2KK154DBE3`), realtime traffic, Yearly funnel, `yearly.click` SEO/tag audits |
| `/gas/mcp` | `yearly-gas-mcp` | `DEV_TOOLS_IT` | Apps Script project/manifest, deployments, versions, executions, Cloud Logging, gated GAS deploy |
| `/cws/mcp` | `yearly-cws-mcp` | `DEV_TOOLS_IT` | Chrome Web Store live listing, API status, CI-artifact draft upload, gated publish |
| `/gwm/mcp` | `yearly-gwm-mcp` | `MARKETING` | Google Workspace Marketplace listing status (`729862306327`), readiness audit, Add-on version sync, Console links |
| `/ops/mcp` | `yearly-github-ops-mcp` | `DEV_TOOLS_IT` | GitHub Actions workflow runs/jobs, deploy secrets audit, gated `deploy.yml` dispatch, URL health checks |
| `/health` | — | — | Unauthenticated health & boolean config status (never exposes secrets) |

## Local Development & Testing

```bash
cd mcp_servers/yearly_ops_mcp
npm install
npm test
npm start
```

## One-Command Cloud Run Deploy & Stitch Loop Sync

```bash
python3 scripts/setup_yearly_mcp_from_local.py
```

## Authorize Chrome Web Store OAuth (One-Time)

```bash
python3 scripts/connect_cws.py
```
