import { auditYearlySite, ga4GetYearlyFunnel } from './analytics_client.mjs';
import { gasCreateVersionAndDeploy, gasGetProjectInfo, gasListDeployments, gasListVersions } from './gas_client.mjs';
import { githubReadRepoFile } from './github_ops_client.mjs';
import { getYearlyConstants } from './google_auth.mjs';

export async function gwmCheckLiveListing({ homepageAudit, fetchOptions = {} } = {}) {
  const { gcpProjectNumber, gcpProjectId, siteBaseUrl } = getYearlyConstants();
  const marketplaceUrl = `https://workspace.google.com/marketplace/app/yearly/${gcpProjectNumber}`;

  const fetchListing = async () => {
    try {
      const resp = await fetch(marketplaceUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; YearlyOpsMCP/1.0)' },
      });
      const html = await resp.text();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      return {
        url: marketplaceUrl,
        finalUrl: resp.url,
        httpStatus: resp.status,
        isPubliclyLive: resp.ok && !html.includes('App not found') && !html.includes('404'),
        title: titleMatch ? titleMatch[1].trim() : null,
      };
    } catch (err) {
      return { url: marketplaceUrl, isPubliclyLive: false, error: err.message };
    }
  };

  const resolveHomepage = async () => {
    if (homepageAudit !== undefined) {
      return (await homepageAudit) || {};
    }
    const siteAudit = await auditYearlySite(['/'], fetchOptions);
    return siteAudit.pages[0] || {};
  };

  const [listingResp, homepage] = await Promise.all([fetchListing(), resolveHomepage()]);

  return {
    gcpProjectId,
    gcpProjectNumber,
    marketplaceListing: listingResp,
    siteReleaseFlag: {
      url: siteBaseUrl,
      YEARLY_GWM_MARKETPLACE_APPROVED: homepage.gwmMarketplaceApprovedFlag ?? null,
    },
    consoleLinks: {
      marketplaceSdk: `https://console.cloud.google.com/apis/api/appsmarket-component.googleapis.com/googleapps_sdk?project=${gcpProjectId}`,
      storeListing: `https://console.cloud.google.com/apis/api/appsmarket-component.googleapis.com/googleapps_sdk/store_listing?project=${gcpProjectId}`,
      appConfig: `https://console.cloud.google.com/apis/api/appsmarket-component.googleapis.com/googleapps_sdk/app_configuration?project=${gcpProjectId}`,
    },
    apiLimitationNote:
      'Google does not expose a public REST API to edit Workspace Marketplace store listing text/screenshots or click Submit for Review; those edits must be finalized in the Cloud Console links above.',
  };
}

export async function gwmAuditListingReadiness({ fetchOptions = {} } = {}) {
  const { gcpProjectId, gcpProjectNumber, gasAddonDeploymentId } = getYearlyConstants();
  const siteAuditPromise = auditYearlySite(
    ['/', '/privacy.html', '/terms.html', '/support.html'],
    fetchOptions,
  );
  const [liveStatus, gasProject, deployments, versions, siteAudit, listingDoc] = await Promise.all([
    gwmCheckLiveListing({
      homepageAudit: siteAuditPromise.then((audit) => audit.pages[0] || {}),
      fetchOptions,
    }),
    gasGetProjectInfo().catch((err) => ({ error: err.message })),
    gasListDeployments().catch((err) => ({ error: err.message })),
    gasListVersions(undefined, 5).catch((err) => ({ error: err.message })),
    siteAuditPromise,
    githubReadRepoFile('marketing-kit/gwm-store-listing.md').catch((err) => ({
      error: err.message,
    })),
  ]);

  const addonDeployment = (deployments.deployments || []).find(
    (d) => d.deploymentId === gasAddonDeploymentId,
  );
  const latestVersion = versions.latestVersionNumber ?? null;
  const addonVersion = addonDeployment?.versionNumber ?? null;
  const versionDrift =
    latestVersion !== null && addonVersion !== null ? latestVersion !== addonVersion : null;

  const manifest = gasProject.manifest || {};
  const requiredSitePagesHealthy = siteAudit.pages.every((p) => p.ok);

  const blockers = [];
  if (!requiredSitePagesHealthy) {
    blockers.push(
      `One or more required yearly.click pages failed HTTP 200: ${siteAudit.pages
        .filter((p) => !p.ok)
        .map((p) => `${p.url} (${p.status || p.error})`)
        .join(', ')}`,
    );
  }
  if (versionDrift) {
    blockers.push(
      `Add-on deployment ${gasAddonDeploymentId} is on v${addonVersion}, behind latest GAS v${latestVersion}.`,
    );
  }
  if (
    liveStatus.marketplaceListing.isPubliclyLive &&
    liveStatus.siteReleaseFlag.YEARLY_GWM_MARKETPLACE_APPROVED === false
  ) {
    blockers.push(
      'Marketplace listing appears live, but YEARLY_GWM_MARKETPLACE_APPROVED is still false in docs/index.html.',
    );
  }

  return {
    gcpProjectId,
    gcpProjectNumber,
    readyForConsoleSubmission: blockers.length === 0,
    blockers,
    liveListing: liveStatus.marketplaceListing,
    siteReleaseFlag: liveStatus.siteReleaseFlag,
    gasAlignment: {
      scriptId: gasProject.scriptId || null,
      addonDeploymentId: gasAddonDeploymentId,
      addonDeploymentVersion: addonVersion,
      latestGasVersion: latestVersion,
      versionDrift,
      oauthScopes: manifest.oauthScopes || [],
      addOnName: manifest.addOns?.common?.name || null,
      logoUrl: manifest.addOns?.common?.logoUrl || null,
      calendarTriggers: manifest.addOns?.calendar || null,
    },
    requiredUrlsAudit: siteAudit.pages,
    storeListingDocAvailable: Boolean(listingDoc.content),
    storeListingDocExcerpt: listingDoc.content ? listingDoc.content.slice(0, 2000) : null,
    consoleLinks: liveStatus.consoleLinks,
  };
}

export async function gwmSyncAddonDeployment({
  versionNumber,
  description = 'Sync GWM Add-on deployment',
  dryRun = true,
  confirm = false,
} = {}) {
  const { gcpProjectId } = getYearlyConstants();
  const result = await gasCreateVersionAndDeploy({
    target: 'addon',
    versionNumber,
    description,
    dryRun,
    confirm,
  });
  return {
    ...result,
    consoleAppConfigurationUrl: `https://console.cloud.google.com/apis/api/appsmarket-component.googleapis.com/googleapps_sdk/app_configuration?project=${gcpProjectId}`,
  };
}

export async function gwmGetMarketplaceAnalytics(days = 28) {
  const funnel = await ga4GetYearlyFunnel({ days });
  return {
    ...funnel,
    note: 'Property 561171728 tracks both Google Workspace Marketplace app listing views and yearly.click (G-2KK154DBE3).',
  };
}
