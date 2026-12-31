import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  auditYearlySite,
  ga4GetPropertySummary,
  ga4GetYearlyFunnel,
  ga4ListCustomDefinitions,
  ga4RunRealtimeReport,
  ga4RunReport,
  gscInspectUrl,
  gscListSites,
  gscQueryAnalytics,
} from './analytics_client.mjs';
import {
  cwsGetItemStatus,
  cwsGetPublicStoreListing,
  cwsPublishItem,
  cwsUploadFromGitHubArtifact,
} from './cws_client.mjs';
import {
  gasCreateVersionAndDeploy,
  gasGetProjectInfo,
  gasListDeployments,
  gasListProcesses,
  gasListVersions,
  gasReadCloudLogs,
} from './gas_client.mjs';
import {
  checkExternalUrls,
  githubCheckDeploySecrets,
  githubGetRunJobs,
  githubListWorkflowRuns,
  githubTriggerDeployWorkflow,
} from './github_ops_client.mjs';
import {
  gwmAuditListingReadiness,
  gwmCheckLiveListing,
  gwmGetMarketplaceAnalytics,
  gwmSyncAddonDeployment,
} from './gwm_client.mjs';
import { getYearlyConstants } from './google_auth.mjs';
import { resolveSiteAuditUrl, validateUrlSyntax } from './url_guard.mjs';

function isValidSiteAuditPath(value) {
  try {
    resolveSiteAuditUrl(value, getYearlyConstants().siteBaseUrl);
    return true;
  } catch {
    return false;
  }
}

function isValidExternalHttpsUrl(value) {
  try {
    validateUrlSyntax(value);
    return true;
  } catch {
    return false;
  }
}

function okJson(payload) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

function errResult(error) {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: error?.message || String(error) }, null, 2),
      },
    ],
  };
}

export function createAnalyticsMcpServer() {
  const server = new McpServer({
    name: 'yearly-analytics-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'ga4_get_property_summary',
    {
      description:
        'Get GA4 property metadata and web data streams (including Measurement ID G-2KK154DBE3) for Yearly property 561171728.',
      inputSchema: {
        property_id: z
          .string()
          .optional()
          .describe('Optional override GA4 property ID (default: 561171728).'),
      },
    },
    async ({ property_id }) => {
      try {
        return okJson(await ga4GetPropertySummary(property_id));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'ga4_run_report',
    {
      description:
        'Run a custom Google Analytics 4 Data API report for Yearly (sessions, activeUsers, screenPageViews, eventCount, engagementRate, conversions, etc. across date, pagePath, eventName, sessionDefaultChannelGroup, country, deviceCategory).',
      inputSchema: {
        property_id: z.string().optional().describe('Optional GA4 property ID (default: 561171728).'),
        start_date: z
          .string()
          .default('28daysAgo')
          .describe('Start date (e.g. "7daysAgo", "28daysAgo", "2026-12-01").'),
        end_date: z
          .string()
          .default('today')
          .describe('End date (e.g. "today", "yesterday", "2026-12-27").'),
        metrics: z
          .array(z.string())
          .min(1)
          .default(['activeUsers', 'sessions', 'screenPageViews', 'eventCount', 'engagementRate'])
          .describe('GA4 metric names.'),
        dimensions: z
          .array(z.string())
          .default(['date'])
          .describe('GA4 dimension names.'),
        filter_dimension: z
          .string()
          .optional()
          .describe('Optional dimension name to filter on (e.g. "eventName" or "pagePath").'),
        filter_value: z.string().optional().describe('Substring filter value for filter_dimension.'),
        order_by_metric: z.string().optional().describe('Optional metric name to sort descending by.'),
        limit: z.number().int().min(1).max(250).default(50).describe('Max rows to return (1-250).'),
      },
    },
    async ({
      property_id,
      start_date,
      end_date,
      metrics,
      dimensions,
      filter_dimension,
      filter_value,
      order_by_metric,
      limit,
    }) => {
      try {
        const dimensionFilter =
          filter_dimension && filter_value
            ? { fieldName: filter_dimension, value: filter_value }
            : undefined;
        return okJson(
          await ga4RunReport({
            propertyId: property_id,
            startDate: start_date,
            endDate: end_date,
            metrics,
            dimensions,
            dimensionFilter,
            orderByMetric: order_by_metric,
            limit,
          }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'ga4_get_realtime_report',
    {
      description:
        'Get live realtime active users, pages, and events on Yearly (last 30 minutes) from GA4.',
      inputSchema: {
        property_id: z.string().optional().describe('Optional GA4 property ID (default: 561171728).'),
        metrics: z
          .array(z.string())
          .default(['activeUsers', 'screenPageViews', 'eventCount'])
          .describe('Realtime metric names.'),
        dimensions: z
          .array(z.string())
          .default(['unifiedScreenName'])
          .describe('Realtime dimension names.'),
        limit: z.number().int().min(1).max(100).default(25).describe('Max rows to return.'),
      },
    },
    async ({ property_id, metrics, dimensions, limit }) => {
      try {
        return okJson(
          await ga4RunRealtimeReport({ propertyId: property_id, metrics, dimensions, limit }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'ga4_get_yearly_funnel',
    {
      description:
        'Get a consolidated Yearly growth & conversion funnel report from GA4 (daily trend, event breakdown, top pages, and acquisition channels).',
      inputSchema: {
        days: z.number().int().min(1).max(365).default(28).describe('Lookback window in days (1-365).'),
        property_id: z.string().optional().describe('Optional GA4 property ID (default: 561171728).'),
      },
    },
    async ({ days, property_id }) => {
      try {
        return okJson(await ga4GetYearlyFunnel({ propertyId: property_id, days }));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'ga4_list_key_events_and_dimensions',
    {
      description:
        'List configured GA4 key events (conversions) and custom dimensions on Yearly property 561171728.',
      inputSchema: {
        property_id: z.string().optional().describe('Optional GA4 property ID (default: 561171728).'),
      },
    },
    async ({ property_id }) => {
      try {
        return okJson(await ga4ListCustomDefinitions(property_id));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'audit_yearly_site',
    {
      description:
        'Audit live yearly.click pages for HTTP status, latency, SEO metadata, GA4 (G-2KK154DBE3) & Google Ads (AW-18531225974) tags, Chrome Web Store links, and YEARLY_GWM_MARKETPLACE_APPROVED release flag.',
      inputSchema: {
        paths: z
          .array(
            z
              .string()
              .min(1)
              .refine(isValidSiteAuditPath, {
                message:
                  'Path must be a relative path or an HTTPS URL on the configured yearly.click origin without credentials or non-standard ports.',
              }),
          )
          .default(['/', '/quiz/', '/privacy.html', '/terms.html'])
          .describe('Relative paths or HTTPS URLs on yearly.click to audit.'),
      },
    },
    async ({ paths }) => {
      try {
        const result = await auditYearlySite(paths);
        if (result.pages.some((p) => p.blocked)) {
          return {
            isError: true,
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          };
        }
        return okJson(result);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gsc_list_sites',
    {
      description:
        'List all verified Google Search Console properties accessible for Yearly (e.g. sc-domain:yearly.click).',
      inputSchema: {},
    },
    async () => {
      try {
        return okJson(await gscListSites());
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gsc_query_analytics',
    {
      description:
        'Query Google Search Console clicks, impressions, CTR, and average position for yearly.click by query, page, country, device, or date.',
      inputSchema: {
        site_url: z
          .string()
          .optional()
          .describe('Optional GSC property URL (auto-detects yearly.click property if omitted).'),
        start_date: z
          .string()
          .optional()
          .describe('Start date in YYYY-MM-DD format (default: 30 days ago).'),
        end_date: z
          .string()
          .optional()
          .describe('End date in YYYY-MM-DD format (default: 2 days ago).'),
        dimensions: z
          .array(z.enum(['query', 'page', 'country', 'device', 'date']))
          .default(['query'])
          .describe('Dimensions to group Search Console metrics by.'),
        row_limit: z.number().int().min(1).max(250).default(50).describe('Max rows to return (1-250).'),
        search_type: z
          .enum(['web', 'image', 'video', 'news', 'discover', 'googleNews'])
          .default('web')
          .describe('Search type.'),
      },
    },
    async ({ site_url, start_date, end_date, dimensions, row_limit, search_type }) => {
      try {
        return okJson(
          await gscQueryAnalytics({
            siteUrl: site_url,
            startDate: start_date,
            endDate: end_date,
            dimensions,
            rowLimit: row_limit,
            searchType: search_type,
          }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gsc_inspect_url',
    {
      description:
        'Inspect live Google Search Console indexing, canonical, and crawl status for a yearly.click URL.',
      inputSchema: {
        inspection_url: z
          .string()
          .url()
          .default('https://yearly.click/')
          .describe('Full URL on yearly.click to inspect.'),
        site_url: z
          .string()
          .optional()
          .describe('Optional GSC property URL (auto-detects yearly.click property if omitted).'),
      },
    },
    async ({ inspection_url, site_url }) => {
      try {
        return okJson(await gscInspectUrl({ inspectionUrl: inspection_url, siteUrl: site_url }));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  return server;
}

export function createGasMcpServer() {
  const server = new McpServer({
    name: 'yearly-gas-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'gas_get_project_info',
    {
      description:
        'Inspect the live Google Apps Script project metadata, file inventory, and appsscript.json manifest for Yearly.',
      inputSchema: {
        script_id: z.string().optional().describe('Optional override Apps Script project ID.'),
      },
    },
    async ({ script_id }) => {
      try {
        return okJson(await gasGetProjectInfo(script_id));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gas_list_deployments',
    {
      description:
        'List all Google Apps Script deployments (Web App & Add-on) with their active version numbers and descriptions.',
      inputSchema: {
        script_id: z.string().optional().describe('Optional override Apps Script project ID.'),
      },
    },
    async ({ script_id }) => {
      try {
        return okJson(await gasListDeployments(script_id));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gas_list_versions',
    {
      description: 'List recent Google Apps Script versions for Yearly.',
      inputSchema: {
        script_id: z.string().optional().describe('Optional override Apps Script project ID.'),
        page_size: z.number().int().min(1).max(50).default(20).describe('Max versions to return.'),
      },
    },
    async ({ script_id, page_size }) => {
      try {
        return okJson(await gasListVersions(script_id, page_size));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gas_list_processes',
    {
      description:
        'Inspect recent Google Apps Script executions (function names, durations, and FAILED/COMPLETED statuses).',
      inputSchema: {
        script_id: z.string().optional().describe('Optional override Apps Script project ID.'),
        page_size: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe('Max execution processes to return.'),
        statuses: z
          .array(z.enum(['COMPLETED', 'FAILED', 'TIMED_OUT', 'CANCELED', 'RUNNING']))
          .optional()
          .describe('Optional filter by process statuses (e.g. ["FAILED", "TIMED_OUT"]).'),
      },
    },
    async ({ script_id, page_size, statuses }) => {
      try {
        return okJson(await gasListProcesses({ scriptId: script_id, pageSize: page_size, statuses }));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gas_read_cloud_logs',
    {
      description:
        'Read Google Cloud Logging entries for Yearly GCP project yearly-app-prod-23354 (Apps Script & Add-on runtime errors/warnings).',
      inputSchema: {
        severity: z
          .enum(['DEFAULT', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'])
          .default('WARNING')
          .describe('Minimum log severity.'),
        hours: z.number().int().min(1).max(720).default(72).describe('Lookback window in hours.'),
        limit: z.number().int().min(1).max(100).default(30).describe('Max log entries to return.'),
      },
    },
    async ({ severity, hours, limit }) => {
      try {
        return okJson(await gasReadCloudLogs({ severity, hours, limit }));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gas_create_version_and_deploy',
    {
      description:
        'Create a new GAS version and update the Web App and/or Add-on deployment. Defaults to dry_run=true; requires dry_run=false AND confirm=true to mutate.',
      inputSchema: {
        target: z
          .enum(['addon', 'webapp', 'both'])
          .default('both')
          .describe('Which deployment(s) to update.'),
        description: z
          .string()
          .default('Stitch Loop GAS deployment')
          .describe('Version/deployment description.'),
        version_number: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Optional existing GAS version number to pin (if omitted, creates a new version from HEAD).'),
        dry_run: z.boolean().default(true).describe('When true, preview changes without deploying.'),
        confirm: z
          .boolean()
          .default(false)
          .describe('Must be true alongside dry_run=false to execute live GAS deployment.'),
      },
    },
    async ({ target, description, version_number, dry_run, confirm }) => {
      try {
        return okJson(
          await gasCreateVersionAndDeploy({
            target,
            description,
            versionNumber: version_number,
            dryRun: dry_run,
            confirm,
          }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gas_trigger_gated_deploy',
    {
      description:
        'Trigger the CI/lint-gated GitHub Actions deploy.yml workflow on main (runs CI + Lint + clasp push + GAS deploy). Defaults to dry_run=true.',
      inputSchema: {
        ref: z.string().default('main').describe('Git branch or tag ref to deploy (default: main).'),
        dry_run: z.boolean().default(true).describe('Preview without dispatching.'),
        confirm: z.boolean().default(false).describe('Must be true with dry_run=false to dispatch.'),
      },
    },
    async ({ ref, dry_run, confirm }) => {
      try {
        return okJson(await githubTriggerDeployWorkflow({ ref, dryRun: dry_run, confirm }));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  return server;
}

export function createCwsMcpServer() {
  const server = new McpServer({
    name: 'yearly-cws-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'cws_get_live_store_listing',
    {
      description:
        'Fetch live public Chrome Web Store listing metadata (version, users, last updated, HTTP status) for Yearly extension lhifmijfheppabhbjphipdeafeklnpnn.',
      inputSchema: {
        extension_id: z.string().optional().describe('Optional override Chrome Web Store extension ID.'),
      },
    },
    async ({ extension_id }) => {
      try {
        return okJson(await cwsGetPublicStoreListing(extension_id));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'cws_get_item_status',
    {
      description:
        'Query Chrome Web Store API v1.1 (DRAFT and PUBLISHED projections) for upload state, version, and review status (requires CWS OAuth credentials).',
      inputSchema: {
        extension_id: z.string().optional().describe('Optional override Chrome Web Store extension ID.'),
      },
    },
    async ({ extension_id }) => {
      try {
        return okJson(await cwsGetItemStatus(extension_id));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'cws_upload_from_github_artifact',
    {
      description:
        'Download the latest verified main release (yearly-extension-release-*) artifact from GitHub Actions deploy.yml, verify its SHA-256 checksum, and upload it as a DRAFT to Chrome Web Store. Defaults to dry_run=true.',
      inputSchema: {
        run_id: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            'Optional specific GitHub Actions run ID (must be a successful push or workflow_dispatch run on main; defaults to latest verified main release run).',
          ),
        extension_id: z.string().optional().describe('Optional override Chrome Web Store extension ID.'),
        dry_run: z.boolean().default(true).describe('Preview artifact without uploading.'),
        confirm: z.boolean().default(false).describe('Must be true with dry_run=false to upload.'),
      },
    },
    async ({ run_id, extension_id, dry_run, confirm }) => {
      try {
        return okJson(
          await cwsUploadFromGitHubArtifact({
            runId: run_id,
            extensionId: extension_id,
            dryRun: dry_run,
            confirm,
          }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'cws_publish_item',
    {
      description:
        'Publish the uploaded Chrome Web Store draft to trustedTesters (safe default) or default (public). Defaults to dry_run=true.',
      inputSchema: {
        target: z
          .enum(['trustedTesters', 'default'])
          .default('trustedTesters')
          .describe('Publish target: trustedTesters or default (public).'),
        deploy_percentage: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Optional staged rollout percentage (1-100).'),
        extension_id: z.string().optional().describe('Optional override Chrome Web Store extension ID.'),
        dry_run: z.boolean().default(true).describe('Preview without publishing.'),
        confirm: z.boolean().default(false).describe('Must be true with dry_run=false to publish.'),
      },
    },
    async ({ target, deploy_percentage, extension_id, dry_run, confirm }) => {
      try {
        return okJson(
          await cwsPublishItem({
            extensionId: extension_id,
            target,
            deployPercentage: deploy_percentage,
            dryRun: dry_run,
            confirm,
          }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'cws_trigger_gated_deploy',
    {
      description:
        'Trigger the CI/lint-gated GitHub Actions deploy.yml workflow on main (packages extension + checksum + publishes to CWS when CWS secrets are configured). Defaults to dry_run=true.',
      inputSchema: {
        ref: z.string().default('main').describe('Git ref to deploy (default: main).'),
        dry_run: z.boolean().default(true).describe('Preview without dispatching.'),
        confirm: z.boolean().default(false).describe('Must be true with dry_run=false to dispatch.'),
      },
    },
    async ({ ref, dry_run, confirm }) => {
      try {
        return okJson(await githubTriggerDeployWorkflow({ ref, dryRun: dry_run, confirm }));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  return server;
}

export function createGwmMcpServer() {
  const server = new McpServer({
    name: 'yearly-gwm-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'gwm_check_live_listing',
    {
      description:
        'Check live Google Workspace Marketplace listing status for Yearly (project 729862306327) and whether YEARLY_GWM_MARKETPLACE_APPROVED is enabled on yearly.click.',
      inputSchema: {},
    },
    async () => {
      try {
        return okJson(await gwmCheckLiveListing());
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gwm_audit_listing_readiness',
    {
      description:
        'Run a full Google Workspace Marketplace review-readiness audit: live GAS manifest/scopes, Add-on deployment version drift, yearly.click legal pages, marketing-kit/gwm-store-listing.md, and Console deep links.',
      inputSchema: {},
    },
    async () => {
      try {
        return okJson(await gwmAuditListingReadiness());
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gwm_sync_addon_deployment',
    {
      description:
        'Sync the Google Workspace Add-on GAS deployment (AKfycbz6...) to the latest or specified GAS version and output the version number for Marketplace SDK App Configuration. Defaults to dry_run=true.',
      inputSchema: {
        version_number: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Optional existing GAS version number (creates a new version if omitted).'),
        description: z
          .string()
          .default('Sync GWM Add-on deployment')
          .describe('Deployment description.'),
        dry_run: z.boolean().default(true).describe('Preview without mutating.'),
        confirm: z
          .boolean()
          .default(false)
          .describe('Must be true with dry_run=false to update deployment.'),
      },
    },
    async ({ version_number, description, dry_run, confirm }) => {
      try {
        return okJson(
          await gwmSyncAddonDeployment({
            versionNumber: version_number,
            description,
            dryRun: dry_run,
            confirm,
          }),
        );
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'gwm_get_marketplace_analytics',
    {
      description:
        'Query GA4 property 561171728 for Google Workspace Marketplace listing views, top pages, events, and acquisition channels.',
      inputSchema: {
        days: z.number().int().min(1).max(365).default(28).describe('Lookback window in days (1-365).'),
      },
    },
    async ({ days }) => {
      try {
        return okJson(await gwmGetMarketplaceAnalytics(days));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  return server;
}

export function createGitHubOpsMcpServer() {
  const server = new McpServer({
    name: 'yearly-github-ops-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'github_list_workflow_runs',
    {
      description:
        'List recent GitHub Actions workflow runs (deploy.yml, ci.yml, lint.yml, auto-update-prs.yml, or all) for shahakz11/yearly-app.',
      inputSchema: {
        workflow: z
          .string()
          .default('deploy.yml')
          .describe('Workflow filename (e.g. "deploy.yml", "ci.yml", "lint.yml") or "all".'),
        limit: z.number().int().min(1).max(30).default(10).describe('Max runs to return.'),
        status: z
          .enum(['completed', 'in_progress', 'queued', 'failure', 'success'])
          .optional()
          .describe('Optional status filter.'),
        branch: z.string().optional().describe('Optional branch filter (e.g. "main").'),
        event: z
          .string()
          .optional()
          .describe('Optional triggering event filter (e.g. "push", "workflow_dispatch").'),
      },
    },
    async ({ workflow, limit, status, branch, event }) => {
      try {
        return okJson(await githubListWorkflowRuns({ workflow, limit, status, branch, event }));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'github_get_run_jobs',
    {
      description:
        'Inspect per-job statuses and failed steps for a specific GitHub Actions workflow run ID.',
      inputSchema: {
        run_id: z.number().int().positive().describe('GitHub Actions workflow run ID.'),
      },
    },
    async ({ run_id }) => {
      try {
        return okJson(await githubGetRunJobs(run_id));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'github_check_deploy_secrets',
    {
      description:
        'Check which automated deployment secrets (CLASPRC_JSON, CWS_*) are configured vs missing in shahakz11/yearly-app (returns secret names only, never values).',
      inputSchema: {},
    },
    async () => {
      try {
        return okJson(await githubCheckDeploySecrets());
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'github_trigger_deploy_workflow',
    {
      description:
        'Trigger .github/workflows/deploy.yml via workflow_dispatch (runs CI + Lint + GitHub Pages + Chrome Extension + GAS deploy). Defaults to dry_run=true.',
      inputSchema: {
        ref: z.string().default('main').describe('Git branch or tag to deploy (default: main).'),
        dry_run: z.boolean().default(true).describe('Preview without dispatching.'),
        confirm: z.boolean().default(false).describe('Must be true with dry_run=false to dispatch.'),
      },
    },
    async ({ ref, dry_run, confirm }) => {
      try {
        return okJson(await githubTriggerDeployWorkflow({ ref, dryRun: dry_run, confirm }));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  server.registerTool(
    'check_external_urls',
    {
      description:
        'Verify HTTP status and latency for live URLs (yearly.click pages, FloristOne affiliate destinations, Chrome Web Store, Marketplace listing).',
      inputSchema: {
        urls: z
          .array(
            z
              .string()
              .url()
              .refine(isValidExternalHttpsUrl, {
                message:
                  'URL must be a public HTTPS URL without credentials, non-standard ports, or blocked internal hosts.',
              }),
          )
          .min(1)
          .max(20)
          .describe('List of public HTTPS URLs to check (max 20).'),
      },
    },
    async ({ urls }) => {
      try {
        const result = await checkExternalUrls(urls);
        if (result.results.some((r) => r.blocked)) {
          return {
            isError: true,
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          };
        }
        return okJson(result);
      } catch (err) {
        return errResult(err);
      }
    },
  );

  return server;
}
