import fs from 'fs';
import path from 'path';

export interface ManifestParityResult {
  gasManifestScopes: string[];
  privacySection31Scopes: string[];
  extensionManifestEntries: string[];
  privacySection32Entries: string[];
  cwsListingEntries: string[];
  mismatches: string[];
}

function sortedUnique(items: string[]): string[] {
  return Array.from(new Set(items.map((item) => item.trim()).filter(Boolean))).sort();
}

/**
 * Extracts first-column cell text from the <tbody> of an HTML table identified by aria-label.
 */
export function extractHtmlTableFirstColumn(html: string, ariaLabel: string): string[] {
  const escapedLabel = ariaLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regionRe = new RegExp(
    `aria-label=["']${escapedLabel}["'][^>]*>[\\s\\S]*?<tbody[^>]*>([\\s\\S]*?)<\\/tbody>`,
    'i'
  );
  const regionMatch = regionRe.exec(html);
  if (!regionMatch) {
    throw new Error(`Could not find table tbody with aria-label="${ariaLabel}"`);
  }

  const tbody = regionMatch[1];
  const entries: string[] = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(tbody)) !== null) {
    const firstTdMatch = /<td\b[^>]*>([\s\S]*?)<\/td>/i.exec(rowMatch[1]);
    if (firstTdMatch) {
      const value = firstTdMatch[1].replace(/<[^>]+>/g, '').trim();
      if (value) {
        entries.push(value);
      }
    }
  }
  return entries;
}

/**
 * Extracts first-column backtick-wrapped permission/scope/host entries from Section 4 of cws-store-listing.md.
 */
export function extractCwsListingPermissions(markdown: string): string[] {
  const sectionMatch = /##\s*4\.\s*Manifest V3 Permission[\s\S]*?(?=\n---|\n##\s*5\.|$)/i.exec(
    markdown
  );
  if (!sectionMatch) {
    throw new Error(
      'Could not find Section 4 Manifest V3 Permission table in cws-store-listing.md'
    );
  }

  const lines = sectionMatch[0].split(/\r?\n/);
  const entries: string[] = [];
  for (const line of lines) {
    const rowMatch = /^\|\s*`([^`]+)`\s*\|/.exec(line.trim());
    if (rowMatch) {
      entries.push(rowMatch[1].trim());
    }
  }
  return entries;
}

function diffSets(label: string, expected: string[], actual: string[]): string[] {
  const expSet = new Set(expected);
  const actSet = new Set(actual);
  const errors: string[] = [];

  for (const item of expected) {
    if (!actSet.has(item)) {
      errors.push(`${label}: missing "${item}"`);
    }
  }
  for (const item of actual) {
    if (!expSet.has(item)) {
      errors.push(`${label}: unexpected extra "${item}"`);
    }
  }
  return errors;
}

export function validateManifestDisclosureParity(inputs: {
  gasManifest: { oauthScopes?: string[] };
  extensionManifest: {
    permissions?: string[];
    optional_permissions?: string[];
    oauth2?: { scopes?: string[] };
    host_permissions?: string[];
  };
  privacyHtml: string;
  cwsListingMarkdown: string;
}): ManifestParityResult {
  const gasManifestScopes = sortedUnique(inputs.gasManifest.oauthScopes || []);
  const privacySection31Scopes = sortedUnique(
    extractHtmlTableFirstColumn(inputs.privacyHtml, 'Google Workspace Add-on OAuth Scopes')
  );

  const extensionManifestEntries = sortedUnique([
    ...(inputs.extensionManifest.permissions || []),
    ...(inputs.extensionManifest.optional_permissions || []),
    ...(inputs.extensionManifest.oauth2?.scopes || []),
    ...(inputs.extensionManifest.host_permissions || []),
  ]);

  const privacySection32Entries = sortedUnique(
    extractHtmlTableFirstColumn(
      inputs.privacyHtml,
      'Google Chrome Extension Manifest V3 Permissions'
    )
  );

  const cwsListingEntries = sortedUnique(extractCwsListingPermissions(inputs.cwsListingMarkdown));

  const mismatches = [
    ...diffSets(
      'docs/privacy.html Section 3.1 vs gas/appsscript.json',
      gasManifestScopes,
      privacySection31Scopes
    ),
    ...diffSets(
      'docs/privacy.html Section 3.2 vs extension/manifest.json',
      extensionManifestEntries,
      privacySection32Entries
    ),
    ...diffSets(
      'marketing-kit/cws-store-listing.md Section 4 vs extension/manifest.json',
      extensionManifestEntries,
      cwsListingEntries
    ),
  ];

  return {
    gasManifestScopes,
    privacySection31Scopes,
    extensionManifestEntries,
    privacySection32Entries,
    cwsListingEntries,
    mismatches,
  };
}

describe('Manifest-to-Disclosure OAuth Scope & Permission Parity', () => {
  const repoRoot = path.resolve(__dirname, '../../..');
  const gasManifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'gas/appsscript.json'), 'utf8')
  );
  const extensionManifest = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'extension/manifest.json'), 'utf8')
  );
  const privacyHtml = fs.readFileSync(path.join(repoRoot, 'docs/privacy.html'), 'utf8');
  const cwsListingMarkdown = fs.readFileSync(
    path.join(repoRoot, 'marketing-kit/cws-store-listing.md'),
    'utf8'
  );

  it('maintains exact 1-to-1 scope and permission parity across manifests, docs/privacy.html, and marketing-kit/cws-store-listing.md', () => {
    const result = validateManifestDisclosureParity({
      gasManifest,
      extensionManifest,
      privacyHtml,
      cwsListingMarkdown,
    });

    expect(result.mismatches).toEqual([]);
    expect(result.gasManifestScopes).toHaveLength(6);
    expect(result.privacySection31Scopes).toEqual(result.gasManifestScopes);
    expect(result.privacySection32Entries).toEqual(result.extensionManifestEntries);
    expect(result.cwsListingEntries).toEqual(result.extensionManifestEntries);
  });

  it('keeps docs/privacy.html architecture summary aligned with 6 add-on scopes and calendar.calendarlist.readonly', () => {
    expect(privacyHtml).toContain('only the 6 OAuth scopes listed in Section 3.1');
    expect(privacyHtml).not.toContain('9 OAuth scopes');
    expect(privacyHtml).toContain('calendar.calendarlist.readonly');
  });

  it('fails parity validation when a scope or permission drifts between manifests and disclosures', () => {
    const driftedGasManifest = {
      ...gasManifest,
      oauthScopes: [
        ...gasManifest.oauthScopes,
        'https://www.googleapis.com/auth/script.external_request',
      ],
    };
    const driftedExtensionManifest = {
      ...extensionManifest,
      permissions: [...extensionManifest.permissions, 'tabs'],
    };

    const result = validateManifestDisclosureParity({
      gasManifest: driftedGasManifest,
      extensionManifest: driftedExtensionManifest,
      privacyHtml,
      cwsListingMarkdown,
    });

    expect(result.mismatches).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          'docs/privacy.html Section 3.1 vs gas/appsscript.json: missing "https://www.googleapis.com/auth/script.external_request"'
        ),
        expect.stringContaining(
          'docs/privacy.html Section 3.2 vs extension/manifest.json: missing "tabs"'
        ),
        expect.stringContaining(
          'marketing-kit/cws-store-listing.md Section 4 vs extension/manifest.json: missing "tabs"'
        ),
      ])
    );
  });
});
