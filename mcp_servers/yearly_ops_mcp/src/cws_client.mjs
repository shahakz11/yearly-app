import zlib from 'node:zlib';
import {
  githubDownloadArtifactZip,
  githubListArtifactsForRun,
  githubListWorkflowRuns,
} from './github_ops_client.mjs';
import { getCwsAccessToken, getCwsConfig, getYearlyConstants } from './google_auth.mjs';

/**
 * Pure-JS ZIP entry extractor (supports STORE method 0 and DEFLATE method 8)
 * so GitHub Actions artifact archives can be unpacked on minimal nodejs22 runtimes
 * without relying on an external `unzip` binary.
 */
export function extractZipEntries(zipBuffer) {
  const entries = [];
  // Find End of Central Directory (EOCD) signature 0x06054b50 from the tail
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i -= 1) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: missing EOCD signature.');
  }
  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  let ptr = cdOffset;
  const cdEnd = cdOffset + cdSize;
  while (ptr < cdEnd) {
    if (zipBuffer.readUInt32LE(ptr) !== 0x02014b50) break;
    const compressionMethod = zipBuffer.readUInt16LE(ptr + 10);
    const compressedSize = zipBuffer.readUInt32LE(ptr + 20);
    const nameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(ptr + 42);
    const name = zipBuffer.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    const lhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compressed = zipBuffer.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (compressionMethod === 0) {
      data = Buffer.from(compressed);
    } else if (compressionMethod === 8) {
      data = zlib.inflateRawSync(compressed);
    } else {
      continue;
    }
    entries.push({ name, data });
  }
  return entries;
}

export async function cwsGetPublicStoreListing(extensionId) {
  const extId = (extensionId || getYearlyConstants().cwsExtensionId).trim();
  const url = `https://chromewebstore.google.com/detail/yearly/${encodeURIComponent(extId)}`;
  const resp = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; YearlyOpsMCP/1.0)' },
  });
  const html = await resp.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const versionMatch = html.match(/Version<\/div>\s*<div[^>]*>([^<]+)</i);
  const updatedMatch = html.match(/Updated<\/div>\s*<div[^>]*>([^<]+)</i);
  const usersMatch = html.match(/([\d,]+)\s+users/i);

  return {
    extensionId: extId,
    storeUrl: url,
    finalUrl: resp.url,
    httpStatus: resp.status,
    live: resp.ok,
    title: titleMatch ? titleMatch[1].trim() : null,
    metaDescription: descMatch ? descMatch[1].trim() : null,
    detectedVersion: versionMatch ? versionMatch[1].trim() : null,
    detectedUpdated: updatedMatch ? updatedMatch[1].trim() : null,
    detectedUsers: usersMatch ? usersMatch[1] : null,
    cwsApiConfigured: getCwsConfig().configured,
  };
}

export async function cwsGetItemStatus(extensionId) {
  const extId = (extensionId || getYearlyConstants().cwsExtensionId).trim();
  const token = await getCwsAccessToken();
  const fetchProjection = async (projection) => {
    const resp = await fetch(
      `https://www.googleapis.com/chromewebstore/v1.1/items/${encodeURIComponent(extId)}?projection=${projection}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-goog-api-version': '2',
        },
      },
    );
    const data = await resp.json().catch(() => ({}));
    return { ok: resp.ok, status: resp.status, data };
  };

  const [draft, published] = await Promise.all([
    fetchProjection('DRAFT'),
    fetchProjection('PUBLISHED'),
  ]);

  return {
    extensionId: extId,
    draft,
    published,
  };
}

export async function cwsUploadFromGitHubArtifact({
  runId,
  extensionId,
  dryRun = true,
  confirm = false,
} = {}) {
  const extId = (extensionId || getYearlyConstants().cwsExtensionId).trim();
  let resolvedRunId = runId;
  if (!resolvedRunId) {
    const runs = await githubListWorkflowRuns({ workflow: 'deploy.yml', limit: 10 });
    const latestSuccess = runs.runs.find((r) => r.conclusion === 'success');
    if (!latestSuccess) {
      throw new Error('No successful deploy.yml GitHub Actions run found to pull extension zip from.');
    }
    resolvedRunId = latestSuccess.id;
  }

  const artifacts = await githubListArtifactsForRun(resolvedRunId);
  const extArtifact = artifacts.find(
    (a) =>
      !a.expired &&
      (a.name.startsWith('yearly-extension-release-') ||
        a.name.startsWith('yearly-extension-verify-')),
  );
  if (!extArtifact) {
    throw new Error(
      `No non-expired yearly-extension artifact found on GitHub Actions run ${resolvedRunId}.`,
    );
  }

  if (dryRun || !confirm) {
    return {
      dryRun: true,
      uploaded: false,
      extensionId: extId,
      runId: resolvedRunId,
      artifact: {
        id: extArtifact.id,
        name: extArtifact.name,
        sizeInBytes: extArtifact.size_in_bytes,
        createdAt: extArtifact.created_at,
      },
      cwsApiConfigured: getCwsConfig().configured,
      note: 'Dry-run preview only. Pass dry_run=false and confirm=true to upload this verified extension zip as a DRAFT to Chrome Web Store.',
    };
  }

  const token = await getCwsAccessToken();
  const outerZipBuf = await githubDownloadArtifactZip(extArtifact.id);
  const entries = extractZipEntries(outerZipBuf);
  const innerZip = entries.find(
    (e) => e.name.split('/').pop().startsWith('yearly-extension-v') && e.name.endsWith('.zip'),
  );
  if (!innerZip) {
    throw new Error('Artifact archive did not contain a yearly-extension-v*.zip package.');
  }
  const zipBytes = innerZip.data;

  const resp = await fetch(
    `https://www.googleapis.com/upload/chromewebstore/v1.1/items/${encodeURIComponent(extId)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-goog-api-version': '2',
        'Content-Type': 'application/zip',
      },
      body: zipBytes,
    },
  );
  const data = await resp.json().catch(() => ({}));
  return {
    dryRun: false,
    uploaded: resp.ok && data.uploadState === 'SUCCESS',
    httpStatus: resp.status,
    extensionId: extId,
    packageFile: innerZip.name,
    packageBytes: zipBytes.length,
    response: data,
  };
}

export async function cwsPublishItem({
  extensionId,
  target = 'trustedTesters',
  deployPercentage,
  dryRun = true,
  confirm = false,
} = {}) {
  const extId = (extensionId || getYearlyConstants().cwsExtensionId).trim();
  if (dryRun || !confirm) {
    return {
      dryRun: true,
      published: false,
      extensionId: extId,
      target,
      deployPercentage: deployPercentage ?? 100,
      cwsApiConfigured: getCwsConfig().configured,
      note: 'Dry-run preview only. Pass dry_run=false and confirm=true to publish the uploaded Chrome Web Store draft.',
    };
  }

  const token = await getCwsAccessToken();
  const params = new URLSearchParams();
  if (target) params.set('publishTarget', target);
  if (deployPercentage !== undefined) params.set('deployPercentage', String(deployPercentage));

  const resp = await fetch(
    `https://www.googleapis.com/chromewebstore/v1.1/items/${encodeURIComponent(extId)}/publish?${params}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-goog-api-version': '2',
        'Content-Length': '0',
      },
    },
  );
  const data = await resp.json().catch(() => ({}));
  return {
    dryRun: false,
    published: resp.ok,
    httpStatus: resp.status,
    extensionId: extId,
    target,
    response: data,
  };
}
