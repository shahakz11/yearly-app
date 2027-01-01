import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '..');
const HYGIENE_SCRIPT_URL = new URL(
  `file://${path.resolve(REPO_ROOT, 'scripts', 'verify-repo-hygiene.mjs')}`
).href;

interface HygieneResult {
  passed: string[];
  failures: string[];
}

function runQaChecklistHygiene(rootDir: string): HygieneResult {
  const script = `
    import { verifyManualQaChecklistHygiene } from ${JSON.stringify(HYGIENE_SCRIPT_URL)};
    const result = verifyManualQaChecklistHygiene(${JSON.stringify(rootDir)});
    process.stdout.write(JSON.stringify(result));
  `;
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`verifyManualQaChecklistHygiene runner failed: ${res.stderr || res.stdout}`);
  }
  return JSON.parse(res.stdout) as HygieneResult;
}

function writeFixtureRepo(
  rootDir: string,
  overrides: {
    extVersion?: string;
    extChecklist?: string;
    addonChecklist?: string;
    primaryColor?: string;
    secondaryColor?: string;
    workflows?: string[];
  } = {}
): void {
  const extVersion = overrides.extVersion ?? '1.0.66';
  const primaryColor = overrides.primaryColor ?? '#E11D48';
  const secondaryColor = overrides.secondaryColor ?? '#9F1239';
  const workflows = overrides.workflows ?? ['deploy.yml'];

  fs.mkdirSync(path.join(rootDir, 'extension'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'gas'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'internal-docs', 'qa'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, '.github', 'workflows'), { recursive: true });

  fs.writeFileSync(
    path.join(rootDir, 'extension', 'manifest.json'),
    JSON.stringify({ manifest_version: 3, version: extVersion }, null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(rootDir, 'gas', 'appsscript.json'),
    JSON.stringify(
      {
        addOns: {
          common: {
            layoutProperties: {
              primaryColor,
              secondaryColor,
            },
          },
        },
      },
      null,
      2
    ),
    'utf8'
  );

  for (const wf of workflows) {
    fs.writeFileSync(path.join(rootDir, '.github', 'workflows', wf), 'name: Workflow\n', 'utf8');
  }

  const extChecklist =
    overrides.extChecklist ??
    [
      '# Yearly Chrome Extension (MV3) Manual QA Checklist',
      '',
      `**Version:** ${extVersion}  `,
      '',
      '- Clicking `"🛒 Order on FloristOne"` opens checkout.',
      '- WhatsApp omits raw `floristone.com/cart.cfm` links and includes only optional HTTPS claim links.',
      '- Click **"Scan Calendar (Read-Only)"** and **"Save & Sync Calendars"**.',
      '- F11: `#creatorTabImport` hands off to `popup.html?view=import-csv` in a full tab.',
      '- F14: Inline Edit, Delete & Undo via `#undoToast`.',
      '- F15: JSON/CSV Backup & Full-Tab Restore via `popup.html?view=restore-backup`.',
      '- F16: Bulk Import Summary Card & Retry Failed.',
      '- F17: Recipient Profiles persistence and hydration.',
      '- F18: Gift Tracker (`#sentHistorySection`) search, filter, and Undo Sent.',
      '- F19: Overdue & Snooze Queue filters and presets.',
    ].join('\n');

  const addonChecklist =
    overrides.addonChecklist ??
    [
      '# Yearly Google Workspace Add-on (GAS) Manual QA Checklist',
      '',
      '1. Wait for `.github/workflows/deploy.yml` (`deploy-gas`).',
      '- Click `"🛒 Order on FloristOne"`.',
      '- WhatsApp omits raw `floristone.com/cart.cfm` links.',
      '- A8: Calendar Picker & Bulk Import (CSV / ICS) paste card.',
      '- A9: Optional-Year Quick-Add Celebration (`quickAddYear`).',
      '- A10: Inline Edit Event, Delete Event, and Undo Delete.',
      '- A11: Recipient Profiles & Data & Backup (JSON).',
      '- A12: Contacts & OpenLink URL allowlist guard (`openLinkUrlPrefixes`).',
      `- Brand colors \`${primaryColor}\` (primary) and \`${secondaryColor}\` (secondary).`,
    ].join('\n');

  fs.writeFileSync(
    path.join(rootDir, 'internal-docs', 'qa', 'MANUAL_QA_EXTENSION.md'),
    extChecklist,
    'utf8'
  );
  fs.writeFileSync(
    path.join(rootDir, 'internal-docs', 'qa', 'MANUAL_QA_ADDON.md'),
    addonChecklist,
    'utf8'
  );
}

describe('verifyManualQaChecklistHygiene', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yearly-qa-hygiene-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('passes on the real repository checklists', () => {
    const result = runQaChecklistHygiene(REPO_ROOT);
    expect(result.failures).toEqual([]);
    expect(result.passed.length).toBeGreaterThanOrEqual(10);
  });

  it('matches workflow filenames and hex colors case-insensitively on valid fixtures', () => {
    writeFixtureRepo(tmpDir, {
      addonChecklist: [
        '# Add-on QA',
        '1. Use `.github/workflows/DEPLOY.YML` for GAS deploys.',
        '- Calendar Picker & Bulk Import (CSV / ICS).',
        '- Optional-Year Quick-Add Celebration.',
        '- Edit Event, Delete Event, and Undo Delete.',
        '- Recipient Profiles & Data & Backup (JSON).',
        '- Contacts & OpenLink URL allowlist guard.',
        '- Brand colors `#e11d48` and `#9f1239`.',
      ].join('\n'),
    });

    const result = runQaChecklistHygiene(tmpDir);
    expect(result.failures).toEqual([]);
  });

  it('fails when MANUAL_QA_EXTENSION.md version does not match extension/manifest.json', () => {
    writeFixtureRepo(tmpDir, {
      extVersion: '1.0.67',
      extChecklist: [
        '# Yearly Chrome Extension (MV3) Manual QA Checklist',
        '',
        '**Version:** 1.0.66  ',
        '- Full-tab `?view=import-csv` and `?view=restore-backup` handoffs.',
        '- Inline Edit & Undo, Backup & Restore, Retry Failed, Recipient Profiles, Gift Tracker, Overdue & Snooze.',
      ].join('\n'),
    });

    const result = runQaChecklistHygiene(tmpDir);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toContain('internal-docs/qa/MANUAL_QA_EXTENSION.md');
    expect(result.failures[0]).toContain('1.0.67');
  });

  it('fails when MANUAL_QA_ADDON.md references a missing workflow filename or omits deploy.yml', () => {
    writeFixtureRepo(tmpDir, {
      addonChecklist: [
        '# Add-on QA',
        '1. Wait for `.github/workflows/deploy-gas.yml`.',
        '- Calendar Picker & Bulk Import (CSV / ICS).',
        '- Optional-Year Quick-Add Celebration.',
        '- Edit Event, Delete Event, and Undo Delete.',
        '- Recipient Profiles & Data & Backup (JSON).',
        '- Contacts & OpenLink URL allowlist guard.',
        '- Brand colors `#E11D48` and `#9F1239`.',
      ].join('\n'),
    });

    const result = runQaChecklistHygiene(tmpDir);
    expect(result.failures).toHaveLength(2);
    expect(result.failures[0]).toContain('.github/workflows/deploy-gas.yml');
    expect(result.failures[1]).toContain('.github/workflows/deploy.yml');
  });

  it('fails when MANUAL_QA_ADDON.md uses outdated brand colors or omits manifest colors', () => {
    writeFixtureRepo(tmpDir, {
      addonChecklist: [
        '# Add-on QA',
        '1. Wait for `.github/workflows/deploy.yml`.',
        '- Calendar Picker & Bulk Import (CSV / ICS).',
        '- Optional-Year Quick-Add Celebration.',
        '- Edit Event, Delete Event, and Undo Delete.',
        '- Recipient Profiles & Data & Backup (JSON).',
        '- Contacts & OpenLink URL allowlist guard.',
        '- Brand colors `#FF3008` and `#006241`.',
      ].join('\n'),
    });

    const result = runQaChecklistHygiene(tmpDir);
    expect(result.failures.some((msg) => msg.includes('#E11D48'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('#9F1239'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('#FF3008'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('#006241'))).toBe(true);
  });

  it('fails on legacy CTA labels and WhatsApp FloristOne link expectations', () => {
    writeFixtureRepo(tmpDir, {
      extChecklist: [
        '# Extension QA',
        '**Version:** 1.0.66',
        '- Click "Send Bouquet".',
        '- Click "⚡ Sync & Enrich All Celebrations".',
        '- WhatsApp opens with properly URL-encoded greeting and the FloristOne gifting link.',
        '- Full-tab `?view=import-csv` and `?view=restore-backup` handoffs.',
        '- Inline Edit & Undo, Backup & Restore, Retry Failed, Recipient Profiles, Gift Tracker, Overdue & Snooze.',
      ].join('\n'),
      addonChecklist: [
        '# Add-on QA',
        '1. Wait for `.github/workflows/deploy.yml`.',
        '- Click "Send Bouquet".',
        '- WhatsApp opens with pre-populated greeting text and bouquet link.',
        '- Calendar Picker & Bulk Import (CSV / ICS).',
        '- Optional-Year Quick-Add Celebration.',
        '- Edit Event, Delete Event, and Undo Delete.',
        '- Recipient Profiles & Data & Backup (JSON).',
        '- Contacts & OpenLink URL allowlist guard.',
        '- Brand colors `#E11D48` and `#9F1239`.',
      ].join('\n'),
    });

    const result = runQaChecklistHygiene(tmpDir);
    expect(result.failures.some((msg) => msg.includes("removed UI label 'Send Bouquet'"))).toBe(
      true
    );
    expect(
      result.failures.some((msg) =>
        msg.includes("removed UI label 'Sync & Enrich All Celebrations'")
      )
    ).toBe(true);
    expect(result.failures.filter((msg) => msg.includes('WhatsApp shares')).length).toBe(2);
  });

  it('fails when MANUAL_QA_EXTENSION.md contains stale popup file-drop wording inside #creatorTabImport', () => {
    writeFixtureRepo(tmpDir, {
      extChecklist: [
        '# Yearly Chrome Extension (MV3) Manual QA Checklist',
        '**Version:** 1.0.66',
        '- Switch to the Import CSV / ICS tab (`#creatorTabImport`), drop or browse for a local `.csv` or `.ics` file.',
        '- Full-tab `?view=import-csv` and `?view=restore-backup` handoffs.',
        '- Inline Edit & Undo, Backup & Restore, Retry Failed, Recipient Profiles, Gift Tracker, Overdue & Snooze.',
      ].join('\n'),
    });

    const result = runQaChecklistHygiene(tmpDir);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toContain('#creatorTabImport');
    expect(result.failures[0]).toContain('?view=import-csv');
  });

  it('fails when required workflow markers are missing from extension or add-on checklists', () => {
    writeFixtureRepo(tmpDir, {
      extChecklist: [
        '# Yearly Chrome Extension (MV3) Manual QA Checklist',
        '**Version:** 1.0.66',
        '- Basic scan only.',
      ].join('\n'),
      addonChecklist: [
        '# Add-on QA',
        '1. Wait for `.github/workflows/deploy.yml`.',
        '- Brand colors `#E11D48` and `#9F1239`.',
      ].join('\n'),
    });

    const result = runQaChecklistHygiene(tmpDir);
    expect(result.failures.some((msg) => msg.includes('?view=import-csv'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('?view=restore-backup'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('inline edit'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('recipient profiles'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('gift tracker'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('overdue & snooze'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('Calendar Picker & Bulk Import'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('Optional-Year Quick-Add'))).toBe(true);
    expect(result.failures.some((msg) => msg.includes('Inline Edit / Delete & Safe Undo'))).toBe(
      true
    );
    expect(result.failures.some((msg) => msg.includes('OpenLink URL allowlist guard'))).toBe(true);
  });
});
