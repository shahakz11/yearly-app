---
id: yearly-growth-and-seo
description: Use GA4 analytics, SEO/GEO audits, Chrome Web Store listing data, and Workspace Marketplace telemetry to identify high-impact growth improvements for Yearly.
---

# Yearly Growth, SEO & Conversion Optimization

When proposing product or landing-page improvements for **Yearly** (`yearly.click`), ground every insight in live data rather than speculation.

## Data-Grounded Loop Workflow

1. **Pull Conversion & Traffic Baselines (`yearly-analytics-mcp`)**
   - Run `ga4_get_yearly_funnel(days=28)` to inspect daily active users, top pages (`/` vs `/quiz/`), acquisition channels, and event breakdown (`conversion`, `add_to_chrome_click`, etc.).
   - Run `audit_yearly_site` to confirm GA4 (`G-2KK154DBE3`), Google Ads (`AW-18531225974`), canonical tags, meta descriptions, and Chrome Web Store / GWM CTAs are intact.
2. **Audit SEO / AEO / GEO (`seo-aeo-geo-mcp`)**
   - Evaluate `https://yearly.click` and `https://yearly.click/quiz/` for structured data (JSON-LD), Core Web Vitals signals, and AI search discoverability.
3. **Check Storefront Funnel Alignment (`yearly-cws-mcp` & `yearly-gwm-mcp`)**
   - Verify the live Chrome Web Store listing (`cws_get_live_store_listing`) and Workspace Marketplace readiness (`gwm_check_live_listing`).
   - Verify FloristOne affiliate links and legal pages return HTTP 200 via `check_external_urls`.
4. **Stay True to Yearly's Core Product Scope**
   - Yearly is a frictionless Google Calendar assistant for birthdays, anniversaries, and celebrations with FloristOne flower/bouquet/balloon gifting and customizable reminders (14d, 7d, 3d, 1d).
   - Never add WhatsApp greeting generators or generic gift cards.
   - Reference official Chrome MV3, Apps Script, and Workspace Marketplace docs via `developer-knowledge-mcp` before changing manifests or OAuth scopes.
