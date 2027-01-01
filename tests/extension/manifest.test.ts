import * as fs from 'fs';
import * as path from 'path';

describe('Manifest V3 Compliance (extension/manifest.json)', () => {
  const manifestPath = path.resolve(__dirname, '../../extension/manifest.json');
  const messagesPath = path.resolve(__dirname, '../../extension/_locales/en/messages.json');
  let manifest: any;
  let messages: any;

  beforeAll(() => {
    expect(fs.existsSync(manifestPath)).toBe(true);
    const raw = fs.readFileSync(manifestPath, 'utf-8');
    manifest = JSON.parse(raw);

    expect(fs.existsSync(messagesPath)).toBe(true);
    messages = JSON.parse(fs.readFileSync(messagesPath, 'utf-8'));
  });

  it('declares manifest_version: 3', () => {
    expect(manifest.manifest_version).toBe(3);
  });

  it('defines valid localized name, short_name, version, description, homepage_url, and default_locale', () => {
    expect(manifest.name).toBe('__MSG_extName__');
    expect(manifest.short_name).toBe('Yearly');
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.description).toBe('__MSG_extDescription__');
    expect(manifest.homepage_url).toBe('https://yearly.click/');
    expect(manifest.default_locale).toBe('en');

    expect(typeof manifest.version).toBe('string');
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    const [major, minor, patch] = manifest.version
      .split('.')
      .map((n: string) => Number.parseInt(n, 10));
    expect(major > 1 || (major === 1 && (minor > 0 || patch >= 7))).toBe(true);

    expect(typeof messages.extName?.message).toBe('string');
    expect(messages.extName.message.length).toBeGreaterThan(0);
    expect(messages.extName.message.length).toBeLessThanOrEqual(75);
    expect(messages.extName.message.toLowerCase()).toContain('birthday');
    expect(messages.extName.message.toLowerCase()).toContain('google calendar');

    expect(typeof messages.extDescription?.message).toBe('string');
    expect(messages.extDescription.message.length).toBeGreaterThan(0);
    expect(messages.extDescription.message.length).toBeLessThanOrEqual(132);
    expect(messages.extDescription.message.toLowerCase()).not.toContain('dual-surface');
  });

  it('requests minimal permissions ("storage", "identity", "alarms") without "tabs" or required "notifications"', () => {
    expect(Array.isArray(manifest.permissions)).toBe(true);
    expect(manifest.permissions).toContain('storage');
    expect(manifest.permissions).toContain('identity');
    expect(manifest.permissions).toContain('alarms');
    expect(manifest.permissions).not.toContain('tabs');
    expect(manifest.permissions).not.toContain('notifications');
  });

  it('declares "notifications" under optional_permissions for seamless extension upgrades', () => {
    expect(Array.isArray(manifest.optional_permissions)).toBe(true);
    expect(manifest.optional_permissions).toContain('notifications');
  });

  it('declares OAuth2 configuration with client_id and calendar scope', () => {
    expect(manifest.oauth2).toBeDefined();
    expect(manifest.oauth2.client_id).toContain('729862306327');
    expect(manifest.oauth2.scopes).toContain('https://www.googleapis.com/auth/calendar.events');
    expect(manifest.oauth2.scopes).toContain(
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly'
    );
  });

  it('declares narrowed host permissions for Google Calendar and Calendar API v3', () => {
    expect(Array.isArray(manifest.host_permissions)).toBe(true);
    expect(manifest.host_permissions).toContain('https://calendar.google.com/*');
    expect(manifest.host_permissions).toContain('https://www.googleapis.com/calendar/v3/*');
    expect(manifest.host_permissions).not.toContain('https://www.googleapis.com/*');
  });

  it('configures content scripts for calendar.google.com with core engine and styling', () => {
    expect(Array.isArray(manifest.content_scripts)).toBe(true);
    expect(manifest.content_scripts.length).toBeGreaterThan(0);

    const script = manifest.content_scripts[0];
    expect(script.matches).toContain('https://calendar.google.com/*');
    expect(script.js).toContain('core/CoreEngine.js');
    expect(script.js).toContain('shared/chromeStorage.js');
    expect(script.js).toContain('shared/runtimeHelpers.js');
    expect(script.js).toContain('shared/a11yHelpers.js');
    expect(script.js).toContain('shared/ariaCompositeController.js');
    expect(script.js).toContain('shared/greetingShareProfileUI.js');
    expect(script.js).toContain('shared/floralControlsUI.js');
    expect(script.js).toContain('content/dialogController.js');
    expect(script.js).toContain('content/calendarDomAdapter.js');
    expect(script.js).toContain('content/content.js');
    expect(script.js.indexOf('shared/chromeStorage.js')).toBeLessThan(
      script.js.indexOf('content/content.js')
    );
    expect(script.js.indexOf('shared/runtimeHelpers.js')).toBeLessThan(
      script.js.indexOf('content/content.js')
    );
    expect(script.js.indexOf('shared/a11yHelpers.js')).toBeLessThan(
      script.js.indexOf('content/content.js')
    );
    expect(script.js.indexOf('shared/ariaCompositeController.js')).toBeLessThan(
      script.js.indexOf('content/content.js')
    );
    expect(script.js.indexOf('shared/greetingShareProfileUI.js')).toBeLessThan(
      script.js.indexOf('content/content.js')
    );
    expect(script.js.indexOf('shared/floralControlsUI.js')).toBeLessThan(
      script.js.indexOf('content/content.js')
    );
    expect(script.js.indexOf('content/dialogController.js')).toBeLessThan(
      script.js.indexOf('content/content.js')
    );
    expect(script.js.indexOf('content/calendarDomAdapter.js')).toBeLessThan(
      script.js.indexOf('content/content.js')
    );
    expect(script.css).toContain('content/content.css');
  });

  it('loads shared/chromeStorage.js before storage.js and shared UI helpers including shared/floralControlsUI.js before popup.js in extension/popup/popup.html', () => {
    const popupHtmlPath = path.resolve(__dirname, '../../extension/popup/popup.html');
    const popupHtml = fs.readFileSync(popupHtmlPath, 'utf-8');
    const chromeStorageScriptIdx = popupHtml.indexOf(
      '<script src="../shared/chromeStorage.js"></script>'
    );
    const runtimeHelpersScriptIdx = popupHtml.indexOf(
      '<script src="../shared/runtimeHelpers.js"></script>'
    );
    const storageScriptIdx = popupHtml.indexOf('<script src="../storage.js"></script>');
    const importParserScriptIdx = popupHtml.indexOf('<script src="importParser.js"></script>');
    const a11yScriptIdx = popupHtml.indexOf('<script src="../shared/a11yHelpers.js"></script>');
    const compositeScriptIdx = popupHtml.indexOf(
      '<script src="../shared/ariaCompositeController.js"></script>'
    );
    const sharedUiScriptIdx = popupHtml.indexOf(
      '<script src="../shared/greetingShareProfileUI.js"></script>'
    );
    const floralUiScriptIdx = popupHtml.indexOf(
      '<script src="../shared/floralControlsUI.js"></script>'
    );
    const popupScriptIdx = popupHtml.indexOf('<script src="popup.js"></script>');
    expect(chromeStorageScriptIdx).toBeGreaterThan(-1);
    expect(runtimeHelpersScriptIdx).toBeGreaterThan(-1);
    expect(storageScriptIdx).toBeGreaterThan(-1);
    expect(importParserScriptIdx).toBeGreaterThan(-1);
    expect(a11yScriptIdx).toBeGreaterThan(-1);
    expect(compositeScriptIdx).toBeGreaterThan(-1);
    expect(sharedUiScriptIdx).toBeGreaterThan(-1);
    expect(floralUiScriptIdx).toBeGreaterThan(-1);
    expect(popupScriptIdx).toBeGreaterThan(-1);
    expect(chromeStorageScriptIdx).toBeLessThan(storageScriptIdx);
    expect(runtimeHelpersScriptIdx).toBeLessThan(storageScriptIdx);
    expect(runtimeHelpersScriptIdx).toBeLessThan(importParserScriptIdx);
    expect(runtimeHelpersScriptIdx).toBeLessThan(popupScriptIdx);
    expect(storageScriptIdx).toBeLessThan(popupScriptIdx);
    expect(a11yScriptIdx).toBeLessThan(popupScriptIdx);
    expect(compositeScriptIdx).toBeLessThan(popupScriptIdx);
    expect(sharedUiScriptIdx).toBeLessThan(popupScriptIdx);
    expect(floralUiScriptIdx).toBeLessThan(popupScriptIdx);
  });

  it('loads shared/chromeStorage.js before storage.js via importScripts in extension/background.js', () => {
    const backgroundPath = path.resolve(__dirname, '../../extension/background.js');
    const backgroundSrc = fs.readFileSync(backgroundPath, 'utf-8');
    const importMatch = backgroundSrc.match(/importScripts\(([\s\S]*?)\);/);
    expect(importMatch).not.toBeNull();
    const importArgs = importMatch ? importMatch[1] : '';
    const chromeStorageIdx = importArgs.indexOf("'shared/chromeStorage.js'");
    const runtimeHelpersIdx = importArgs.indexOf("'shared/runtimeHelpers.js'");
    const storageIdx = importArgs.indexOf("'storage.js'");
    expect(chromeStorageIdx).toBeGreaterThan(-1);
    expect(runtimeHelpersIdx).toBeGreaterThan(-1);
    expect(storageIdx).toBeGreaterThan(-1);
    expect(chromeStorageIdx).toBeLessThan(storageIdx);
    expect(runtimeHelpersIdx).toBeLessThan(storageIdx);
  });

  it('configures the action default_popup to popup/popup.html', () => {
    expect(manifest.action).toBeDefined();
    expect(manifest.action.default_popup).toBe('popup/popup.html');
    expect(manifest.action.default_title).toBe('Yearly');
  });

  it('references existing icon asset files', () => {
    expect(manifest.icons).toBeDefined();
    const sizes = ['16', '32', '48', '128'];
    for (const size of sizes) {
      if (manifest.icons[size]) {
        const iconFile = path.resolve(__dirname, '../../extension', manifest.icons[size]);
        expect(fs.existsSync(iconFile)).toBe(true);
      }
    }
  });
});
