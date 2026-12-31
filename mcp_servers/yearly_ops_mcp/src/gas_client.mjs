import {
  getClaspAccessToken,
  getCwsAccessToken,
  getCwsConfig,
  getYearlyConstants,
} from './google_auth.mjs';

async function googleAuthedFetch(url, options = {}, { useGoogleOpsToken = false } = {}) {
  const token =
    useGoogleOpsToken && getCwsConfig().configured
      ? await getCwsAccessToken()
      : await getClaspAccessToken();
  const resp = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await resp.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!resp.ok) {
    const msg = json?.error?.message || text.slice(0, 400);
    throw new Error(`Google API error (HTTP ${resp.status}): ${msg}`);
  }
  return json;
}

export async function gasGetProjectInfo(scriptId) {
  const constants = getYearlyConstants();
  const sid = (scriptId || constants.gasScriptId).trim();
  const [meta, content] = await Promise.all([
    googleAuthedFetch(`https://script.googleapis.com/v1/projects/${encodeURIComponent(sid)}`),
    googleAuthedFetch(`https://script.googleapis.com/v1/projects/${encodeURIComponent(sid)}/content`),
  ]);

  const files = (content.files || []).map((f) => ({
    name: f.name,
    type: f.type,
    sizeChars: (f.source || '').length,
    updateTime: f.updateTime || null,
  }));

  let manifest = null;
  const manifestFile = (content.files || []).find((f) => f.name === 'appsscript');
  if (manifestFile?.source) {
    try {
      manifest = JSON.parse(manifestFile.source);
    } catch {
      manifest = { parseError: true };
    }
  }

  return {
    scriptId: meta.scriptId || sid,
    title: meta.title,
    parentId: meta.parentId || null,
    createTime: meta.createTime,
    updateTime: meta.updateTime,
    fileCount: files.length,
    files,
    manifest,
  };
}

export async function gasListDeployments(scriptId) {
  const constants = getYearlyConstants();
  const sid = (scriptId || constants.gasScriptId).trim();
  const data = await googleAuthedFetch(
    `https://script.googleapis.com/v1/projects/${encodeURIComponent(sid)}/deployments`,
  );
  const deployments = (data.deployments || []).map((d) => ({
    deploymentId: d.deploymentId,
    isConfiguredWebApp: d.deploymentId === constants.gasWebAppDeploymentId,
    isConfiguredAddon: d.deploymentId === constants.gasAddonDeploymentId,
    versionNumber: d.deploymentConfig?.versionNumber ?? null,
    description: d.deploymentConfig?.description ?? null,
    updateTime: d.updateTime || null,
    entryPoints: (d.entryPoints || []).map((ep) => ({
      entryPointType: ep.entryPointType,
      webAppUrl: ep.webApp?.url || null,
      access: ep.webApp?.entryPointConfig?.access || null,
      executeAs: ep.webApp?.entryPointConfig?.executeAs || null,
    })),
  }));
  return {
    scriptId: sid,
    configuredDeploymentIds: {
      webApp: constants.gasWebAppDeploymentId,
      addon: constants.gasAddonDeploymentId,
    },
    count: deployments.length,
    deployments,
  };
}

export async function gasListVersions(scriptId, pageSize = 20) {
  const constants = getYearlyConstants();
  const sid = (scriptId || constants.gasScriptId).trim();
  const clamped = Math.min(Math.max(1, Number(pageSize) || 20), 50);
  const data = await googleAuthedFetch(
    `https://script.googleapis.com/v1/projects/${encodeURIComponent(sid)}/versions?pageSize=${clamped}`,
  );
  const versions = (data.versions || []).map((v) => ({
    versionNumber: v.versionNumber,
    description: v.description || '',
    createTime: v.createTime || null,
  }));
  return {
    scriptId: sid,
    latestVersionNumber: versions[0]?.versionNumber ?? null,
    versions,
  };
}

export async function gasListProcesses({ scriptId, pageSize = 20, statuses } = {}) {
  const constants = getYearlyConstants();
  const sid = (scriptId || constants.gasScriptId).trim();
  const params = new URLSearchParams({
    'userProcessFilter.scriptId': sid,
    pageSize: String(Math.min(Math.max(1, Number(pageSize) || 20), 50)),
  });
  if (Array.isArray(statuses) && statuses.length > 0) {
    for (const s of statuses) {
      params.append('userProcessFilter.statuses', s);
    }
  }
  const data = await googleAuthedFetch(
    `https://script.googleapis.com/v1/processes?${params}`,
    {},
    { useGoogleOpsToken: true },
  );
  return {
    scriptId: sid,
    processes: (data.processes || []).map((p) => ({
      functionName: p.functionName,
      processType: p.processType,
      processStatus: p.processStatus,
      startTime: p.startTime,
      duration: p.duration,
      runtimeVersion: p.runtimeVersion,
    })),
  };
}

export async function gasReadCloudLogs({ severity = 'WARNING', hours = 72, limit = 30 } = {}) {
  const { gcpProjectId } = getYearlyConstants();
  const since = new Date(Date.now() - Math.min(Math.max(1, Number(hours) || 72), 720) * 3600_000);
  const filterParts = [`timestamp >= "${since.toISOString()}"`];
  if (severity && severity !== 'DEFAULT') {
    filterParts.push(`severity >= ${severity}`);
  }
  const data = await googleAuthedFetch('https://logging.googleapis.com/v2/entries:list', {
    method: 'POST',
    body: JSON.stringify({
      resourceNames: [`projects/${gcpProjectId}`],
      filter: filterParts.join(' AND '),
      orderBy: 'timestamp desc',
      pageSize: Math.min(Math.max(1, Number(limit) || 30), 100),
    }),
  });
  return {
    gcpProjectId,
    severity,
    sinceUtc: since.toISOString(),
    entries: (data.entries || []).map((e) => ({
      timestamp: e.timestamp,
      severity: e.severity,
      logName: e.logName,
      resourceType: e.resource?.type || null,
      textPayload: e.textPayload || null,
      jsonPayload: e.jsonPayload || null,
    })),
  };
}

export async function gasCreateVersionAndDeploy({
  target = 'both',
  description = 'Stitch Loop GAS deployment',
  versionNumber,
  dryRun = true,
  confirm = false,
} = {}) {
  const constants = getYearlyConstants();
  const sid = constants.gasScriptId;
  const targets = [];
  if (target === 'addon' || target === 'both') {
    targets.push({ role: 'addon', deploymentId: constants.gasAddonDeploymentId });
  }
  if (target === 'webapp' || target === 'both') {
    targets.push({ role: 'webapp', deploymentId: constants.gasWebAppDeploymentId });
  }

  const [currentDeployments, versions] = await Promise.all([
    gasListDeployments(sid),
    gasListVersions(sid, 5),
  ]);

  if (dryRun || !confirm) {
    return {
      dryRun: true,
      executed: false,
      note: 'Dry-run preview only. Pass dry_run=false and confirm=true to create a version and update GAS deployments, or use gas_trigger_gated_deploy to run CI/lint gates via GitHub Actions first.',
      scriptId: sid,
      latestExistingVersion: versions.latestVersionNumber,
      requestedVersionNumber: versionNumber ?? 'create_new_version',
      description,
      plannedTargets: targets.map((t) => {
        const cur = currentDeployments.deployments.find((d) => d.deploymentId === t.deploymentId);
        return {
          ...t,
          currentVersionNumber: cur?.versionNumber ?? null,
          currentDescription: cur?.description ?? null,
        };
      }),
    };
  }

  let resolvedVersion = versionNumber;
  if (!resolvedVersion) {
    const created = await googleAuthedFetch(
      `https://script.googleapis.com/v1/projects/${encodeURIComponent(sid)}/versions`,
      {
        method: 'POST',
        body: JSON.stringify({ description }),
      },
    );
    resolvedVersion = created.versionNumber;
  }

  const updated = await Promise.all(
    targets.map(async (t) => {
      const res = await googleAuthedFetch(
        `https://script.googleapis.com/v1/projects/${encodeURIComponent(sid)}/deployments/${encodeURIComponent(t.deploymentId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            deploymentConfig: {
              scriptId: sid,
              versionNumber: resolvedVersion,
              manifestFileName: 'appsscript',
              description: `${description} (${t.role})`,
            },
          }),
        },
      );
      return {
        role: t.role,
        deploymentId: res.deploymentId || t.deploymentId,
        versionNumber: res.deploymentConfig?.versionNumber ?? resolvedVersion,
        description: res.deploymentConfig?.description ?? description,
        updateTime: res.updateTime || null,
      };
    }),
  );

  return {
    dryRun: false,
    executed: true,
    scriptId: sid,
    versionNumber: resolvedVersion,
    updatedDeployments: updated,
    nextStepForWorkspaceMarketplace:
      target === 'addon' || target === 'both'
        ? `If publishing a new Workspace Marketplace Add-on version, update the Apps Script deployment version to ${resolvedVersion} in Google Cloud Console → Workspace Marketplace SDK → App Configuration.`
        : null,
  };
}
