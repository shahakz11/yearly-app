import crypto from 'node:crypto';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { mapWithConcurrency } from './concurrency.mjs';
import {
  githubDownloadArtifactZip,
  githubGetWorkflowRun,
  githubListArtifactsForRun,
  githubListWorkflowRuns,
} from './github_ops_client.mjs';
import { getCwsAccessToken, getCwsConfig, getYearlyConstants } from './google_auth.mjs';

const DEFAULT_MAX_ZIP_ENTRIES = 64;
const DEFAULT_MAX_ZIP_DECOMPRESSED_BYTES = 50 * 1024 * 1024;
const ALLOWED_RELEASE_BRANCH = 'main';
const ALLOWED_RELEASE_EVENTS = new Set(['push', 'workflow_dispatch']);
const ARTIFACT_SCAN_CONCURRENCY = 4;
const inflateRawAsync = promisify(zlib.inflateRaw);

function isVerifiedMainReleaseRun(run) {
  return Boolean(
    run &&
      run.branch === ALLOWED_RELEASE_BRANCH &&
      run.conclusion === 'success' &&
      ALLOWED_RELEASE_EVENTS.has(run.event)
  );
}

function verifyInnerZipSha256(entries, innerZip) {
  const innerZipBase = innerZip.name.split('/').pop();
  const expectedShaEntryName = `${innerZipBase}.sha256`;
  const shaEntry = entries.find((e) => e.name.split('/').pop() === expectedShaEntryName);
  if (!shaEntry) {
    throw new Error(
      `Artifact archive is missing required SHA-256 checksum file (${expectedShaEntryName}).`
    );
  }

  const shaText = shaEntry.data.toString('utf8').trim();
  const shaMatch = shaText.match(/^([a-f0-9]{64})(?:\s+\*?(.+))?$/i);
  if (!shaMatch) {
    throw new Error(
      `Malformed SHA-256 checksum file (${expectedShaEntryName}): expected a 64-character hex digest.`
    );
  }

  const expectedDigest = shaMatch[1].toLowerCase();
  const declaredFile = shaMatch[2]?.trim();
  if (declaredFile && declaredFile.split('/').pop() !== innerZipBase) {
    throw new Error(
      `SHA-256 checksum file (${expectedShaEntryName}) references '${declaredFile}' instead of '${innerZipBase}'.`
    );
  }

  const actualDigest = crypto.createHash('sha256').update(innerZip.data).digest('hex');
  const expectedBuf = Buffer.from(expectedDigest, 'hex');
  const actualBuf = Buffer.from(actualDigest, 'hex');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    throw new Error(
      `SHA-256 checksum mismatch for ${innerZipBase}: expected ${expectedDigest}, got ${actualDigest}.`
    );
  }

  return actualDigest;
}

/**
 * Pure-JS ZIP entry extractor (supports STORE method 0 and DEFLATE method 8)
 * so GitHub Actions artifact archives can be unpacked on minimal nodejs22 runtimes
 * without relying on an external `unzip` binary.
 */
export async function extractZipEntries(
  zipBuffer,
  {
    maxEntries = DEFAULT_MAX_ZIP_ENTRIES,
    maxTotalBytes = DEFAULT_MAX_ZIP_DECOMPRESSED_BYTES,
  } = {}
) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new Error('Invalid ZIP archive: buffer is too small.');
  }

  const entries = [];
  let totalBytes = 0;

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
  const cdEnd = cdOffset + cdSize;
  if (cdOffset > eocdOffset || cdEnd > eocdOffset || cdEnd > zipBuffer.length) {
    throw new Error('Invalid ZIP archive: central directory bounds exceed archive size.');
  }

  let ptr = cdOffset;
  while (ptr < cdEnd) {
    if (ptr + 46 > cdEnd || ptr + 46 > zipBuffer.length) {
      throw new Error('Invalid ZIP archive: truncated central directory header.');
    }
    if (zipBuffer.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Invalid ZIP archive: invalid central directory entry signature.');
    }

    const compressionMethod = zipBuffer.readUInt16LE(ptr + 10);
    const compressedSize = zipBuffer.readUInt32LE(ptr + 20);
    const nameLen = zipBuffer.readUInt16LE(ptr + 28);
    const extraLen = zipBuffer.readUInt16LE(ptr + 30);
    const commentLen = zipBuffer.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(ptr + 42);
    const nameEnd = ptr + 46 + nameLen;
    const nextPtr = nameEnd + extraLen + commentLen;
    if (nameEnd > cdEnd || nextPtr > cdEnd || nextPtr > zipBuffer.length) {
      throw new Error('Invalid ZIP archive: central directory entry exceeds bounds.');
    }

    const name = zipBuffer.subarray(ptr + 46, nameEnd).toString('utf8');
    ptr = nextPtr;

    if (name.endsWith('/')) continue;

    if (entries.length >= maxEntries) {
      throw new Error(`ZIP archive exceeds maximum allowed entry count (${maxEntries}).`);
    }

    if (localHeaderOffset + 30 > zipBuffer.length) {
      throw new Error('Invalid ZIP archive: local file header offset out of bounds.');
    }
    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error('Invalid ZIP archive: invalid local file header signature.');
    }

    const lhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataStart > zipBuffer.length || dataEnd > zipBuffer.length) {
      throw new Error('Invalid ZIP archive: entry data exceeds archive bounds.');
    }

    const compressed = zipBuffer.subarray(dataStart, dataEnd);
    const remainingBytes = maxTotalBytes - totalBytes;

    let data;
    if (compressionMethod === 0) {
      if (compressed.length > remainingBytes) {
        throw new Error(`ZIP archive exceeds maximum decompressed size (${maxTotalBytes} bytes).`);
      }
      data = Buffer.from(compressed);
    } else if (compressionMethod === 8) {
      try {
        data = await inflateRawAsync(compressed, {
          maxOutputLength: Math.max(1, remainingBytes),
        });
      } catch (err) {
        if (err?.code === 'ERR_BUFFER_TOO_LARGE') {
          throw new Error(
            `ZIP archive exceeds maximum decompressed size (${maxTotalBytes} bytes).`
          );
        }
        throw err;
      }
      if (data.length > remainingBytes) {
        throw new Error(`ZIP archive exceeds maximum decompressed size (${maxTotalBytes} bytes).`);
      }
    } else {
      continue;
    }

    totalBytes += data.length;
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
  const resp = await fetch(
    `https://www.googleapis.com/chromewebstore/v1.1/items/${encodeURIComponent(extId)}?projection=DRAFT`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'x-goog-api-version': '2',
      },
    },
  );
  const data = await resp.json().catch(() => ({}));
  return {
    extensionId: extId,
    ok: resp.ok,
    status: resp.status,
    draft: data,
  };
}

export async function cwsUploadFromGitHubArtifact({
  runId,
  extensionId,
  dryRun = true,
  confirm = false,
} = {}) {
  const extId = (extensionId || getYearlyConstants().cwsExtensionId).trim();
  let resolvedRun = null;
  let extArtifact = null;

  if (runId !== undefined && runId !== null) {
    const run = await githubGetWorkflowRun(runId);
    if (!isVerifiedMainReleaseRun(run)) {
      throw new Error(
        `GitHub Actions run ${runId} is not a verified main release run (branch=${run.branch || 'unknown'}, event=${run.event || 'unknown'}, conclusion=${run.conclusion || 'unknown'}). Only successful push or workflow_dispatch runs on main are allowed.`
      );
    }
    const artifacts = await githubListArtifactsForRun(run.id);
    extArtifact = artifacts.find(
      (a) => !a.expired && a.name.startsWith('yearly-extension-release-')
    );
    if (!extArtifact) {
      throw new Error(
        `No non-expired yearly-extension-release artifact found on GitHub Actions run ${run.id}.`
      );
    }
    resolvedRun = run;
  } else {
    const runs = await githubListWorkflowRuns({
      workflow: 'deploy.yml',
      limit: 20,
      branch: ALLOWED_RELEASE_BRANCH,
    });
    const candidateRuns = runs.runs.filter(isVerifiedMainReleaseRun);
    if (candidateRuns.length === 0) {
      throw new Error(
        'No successful main release (push/workflow_dispatch) deploy.yml GitHub Actions run found to pull extension zip from.'
      );
    }

    for (let i = 0; i < candidateRuns.length; i += ARTIFACT_SCAN_CONCURRENCY) {
      const windowRuns = candidateRuns.slice(i, i + ARTIFACT_SCAN_CONCURRENCY);
      const windowMatches = await mapWithConcurrency(
        windowRuns,
        ARTIFACT_SCAN_CONCURRENCY,
        async (candidate) => {
          const artifacts = await githubListArtifactsForRun(candidate.id);
          const releaseArtifact = artifacts.find(
            (a) => !a.expired && a.name.startsWith('yearly-extension-release-')
          );
          return releaseArtifact ? { candidate, releaseArtifact } : null;
        }
      );
      const firstMatch = windowMatches.find(Boolean);
      if (firstMatch) {
        resolvedRun = firstMatch.candidate;
        extArtifact = firstMatch.releaseArtifact;
        break;
      }
    }

    if (!resolvedRun || !extArtifact) {
      throw new Error(
        'No non-expired yearly-extension-release artifact found on recent successful main deploy.yml runs.'
      );
    }
  }

  if (dryRun || !confirm) {
    return {
      dryRun: true,
      uploaded: false,
      extensionId: extId,
      runId: resolvedRun.id,
      branch: resolvedRun.branch,
      event: resolvedRun.event,
      sha: resolvedRun.sha,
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

  const outerZipBuf = await githubDownloadArtifactZip(extArtifact.id);
  const entries = await extractZipEntries(outerZipBuf);
  const innerZip = entries.find((e) => {
    const base = e.name.split('/').pop();
    return base.startsWith('yearly-extension-v') && base.endsWith('.zip');
  });
  if (!innerZip) {
    throw new Error('Artifact archive did not contain a yearly-extension-v*.zip package.');
  }
  const sha256 = verifyInnerZipSha256(entries, innerZip);
  const zipBytes = innerZip.data;

  const token = await getCwsAccessToken();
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
    }
  );
  const data = await resp.json().catch(() => ({}));
  return {
    dryRun: false,
    uploaded: resp.ok && data.uploadState === 'SUCCESS',
    httpStatus: resp.status,
    extensionId: extId,
    runId: resolvedRun.id,
    branch: resolvedRun.branch,
    event: resolvedRun.event,
    sha: resolvedRun.sha,
    packageFile: innerZip.name,
    packageBytes: zipBytes.length,
    sha256,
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
