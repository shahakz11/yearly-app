import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { setupMockEnvironment } from './helpers/domMock';

const ROOT_DIR = path.resolve(__dirname, '../..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');

describe('Chrome Extension Partner Credential Hydration (extension/core/partnerConfig.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let core: any;

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
    core = require('../../extension/core/CoreEngine.js');
    core.resetPartnerCredentials();
    (global as any).AutoGifterCore = core;
  });

  afterEach(() => {
    if (core && typeof core.resetPartnerCredentials === 'function') {
      core.resetPartnerCredentials();
    }
    delete (global as any).AutoGifterCore;
    delete (global as any).AutoGifterPartnerConfig;
  });

  it('loads core/partnerConfig.js after core/CoreEngine.js and before popup.js, content.js, and background.js', () => {
    const popupHtml = fs.readFileSync(path.join(EXT_DIR, 'popup', 'popup.html'), 'utf8');
    const coreIdxPopup = popupHtml.indexOf('../core/CoreEngine.js');
    const cfgIdxPopup = popupHtml.indexOf('../core/partnerConfig.js');
    const popupJsIdx = popupHtml.indexOf('popup.js');
    expect(coreIdxPopup).toBeGreaterThan(-1);
    expect(cfgIdxPopup).toBeGreaterThan(coreIdxPopup);
    expect(popupJsIdx).toBeGreaterThan(cfgIdxPopup);

    const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
    const contentJsList: string[] = manifest.content_scripts[0].js;
    const coreIdxContent = contentJsList.indexOf('core/CoreEngine.js');
    const cfgIdxContent = contentJsList.indexOf('core/partnerConfig.js');
    const contentIdx = contentJsList.indexOf('content/content.js');
    expect(coreIdxContent).toBeGreaterThan(-1);
    expect(cfgIdxContent).toBeGreaterThan(coreIdxContent);
    expect(contentIdx).toBeGreaterThan(cfgIdxContent);

    const backgroundSrc = fs.readFileSync(path.join(EXT_DIR, 'background.js'), 'utf8');
    const coreIdxBg = backgroundSrc.indexOf('core/CoreEngine.js');
    const cfgIdxBg = backgroundSrc.indexOf('core/partnerConfig.js');
    expect(coreIdxBg).toBeGreaterThan(-1);
    expect(cfgIdxBg).toBeGreaterThan(coreIdxBg);
  });

  it('ships checked-in extension/core/partnerConfig.js with empty default credentials (zero committed secrets)', () => {
    const partnerConfig = require('../../extension/core/partnerConfig.js');
    const defaults = partnerConfig.BUILD_PARTNER_CREDENTIALS;
    expect(defaults).toBeDefined();
    for (const val of Object.values(defaults)) {
      expect(val).toBe('');
    }
    expect(core.getAddresslessPartners({ region: 'US' })).toEqual([]);
    expect(core.buildPartnerUrl('amazon_egift', { amount: 25 })).toBe('');
  });

  it('hydrates chrome.storage.local overrides into AutoGifterCore for local testing', async () => {
    await new Promise<void>((resolve) => {
      env.chrome.storage.local.set(
        {
          autogifter_partner_credentials: {
            AMAZON_ASSOCIATES_TAG: 'localtest-20',
            GOODY_PARTNER_ID: 'local_goody_test_1',
          },
        },
        () => resolve()
      );
    });

    const partnerConfig = require('../../extension/core/partnerConfig.js');
    await partnerConfig.ready;

    const amazonUrl = core.buildPartnerUrl('amazon_egift', {
      amount: 25,
      surface: 'chrome_popup',
      occasion: 'birthday',
    });
    expect(amazonUrl).toMatch(/^https:\/\/www\.amazon\.com\/dp\/B07PCMWTSG\?/);
    expect(amazonUrl).toContain('tag=localtest-20');

    const goodyPartners = core.getAddresslessPartners({ region: 'US' });
    expect(goodyPartners.map((p: any) => p.id)).toEqual(['goody']);
    const goodyUrl = core.buildAddresslessGiftUrl('goody', {
      amount: 50,
      surface: 'chrome_popup',
      occasion: 'birthday',
    });
    expect(goodyUrl).toMatch(/^https:\/\/www\.ongoody\.com\/\?/);
    expect(goodyUrl).toContain('partner=local_goody_test_1');
  });

  it('hydrates build-time generated credentials synchronously on load before extension scripts run', () => {
    const generatorPath = path.join(ROOT_DIR, 'scripts', 'partner-config-generator.mjs');
    const res = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { renderPartnerConfigScript } from ${JSON.stringify(generatorPath)};
         process.stdout.write(renderPartnerConfigScript({
           GIFTCARDS_COM_AFFILIATE_ID: 'build_gc_99',
           AMAZON_ASSOCIATES_TAG: 'buildamz-20',
           GOODY_PARTNER_ID: 'build_goody_99',
         }));`,
      ],
      { cwd: ROOT_DIR, encoding: 'utf8' }
    );
    expect(res.status).toBe(0);
    const rendered = res.stdout;

    const sandbox: Record<string, any> = {
      AutoGifterCore: core,
      globalThis: undefined,
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(rendered, sandbox);

    expect(
      core.buildPartnerUrl('giftcards_com', { amount: 25, surface: 'chrome_popup' })
    ).toContain('partnerId=build_gc_99');
    expect(core.buildPartnerUrl('amazon_egift', { amount: 25, surface: 'chrome_popup' })).toContain(
      'tag=buildamz-20'
    );
    expect(
      core.buildAddresslessGiftUrl('goody', { amount: 50, surface: 'chrome_modal' })
    ).toContain('partner=build_goody_99');
  });

  it('awaits AutoGifterPartnerConfig.ready in popup.js, content.js, and background.js before first catalog query', async () => {
    let resolvePopupReady!: () => void;
    const popupReadyPromise = new Promise<void>((resolve) => {
      resolvePopupReady = resolve;
    });
    let popupReadyResolved = false;
    (global as any).AutoGifterPartnerConfig = {
      ready: popupReadyPromise.then(() => {
        core.configurePartnerCredentials({
          GIFTCARDS_COM_AFFILIATE_ID: 'async_popup_gc_1',
          AMAZON_ASSOCIATES_TAG: 'asyncpopup-20',
        });
        popupReadyResolved = true;
      }),
    };

    const querySpy = jest.spyOn(core, 'queryUnifiedCatalog');
    const storage = require('../../extension/storage.js');
    const fetchAccountEmailSpy = jest
      .spyOn(storage, 'fetchActiveAccountEmail')
      .mockResolvedValue({ ok: true, email: 'test@example.com' });
    (global as any).AutoGifterStorage = storage;
    env.document.readyState = 'loading';
    const popup = require('../../extension/popup/popup.js');
    const initPromise = popup.init();
    expect(querySpy).not.toHaveBeenCalled();
    resolvePopupReady();
    await initPromise;
    expect(popupReadyResolved).toBe(true);
    querySpy.mockRestore();
    fetchAccountEmailSpy.mockRestore();

    // Content script modal defers first renderCatalog() until AutoGifterPartnerConfig.ready settles
    core.resetPartnerCredentials();
    let resolveModalReady!: () => void;
    const modalReadyPromise = new Promise<void>((resolve) => {
      resolveModalReady = resolve;
    });
    (global as any).AutoGifterPartnerConfig = {
      ready: modalReadyPromise.then(() => {
        core.configurePartnerCredentials({
          GIFTCARDS_COM_AFFILIATE_ID: 'async_modal_gc_1',
          AMAZON_ASSOCIATES_TAG: 'asyncmodal-20',
        });
      }),
    };
    const modalQuerySpy = jest.spyOn(core, 'queryUnifiedCatalog');
    const content = require('../../extension/content/content.js');
    const modal = content.openGiftModal({
      recipientName: 'Nadia',
      celebrationType: 'birthday',
      region: 'GLOBAL',
    });
    expect(modalQuerySpy).not.toHaveBeenCalled();
    resolveModalReady();
    await (global as any).AutoGifterPartnerConfig.ready;
    await new Promise((r) => setTimeout(r, 10));
    expect(modalQuerySpy).toHaveBeenCalled();
    const gcLinks = modal?.querySelectorAll('.autogifter-btn-giftcard') || [];
    expect(gcLinks.length).toBe(2);
    modalQuerySpy.mockRestore();
    content.closeGiftModal();

    // Background worker awaits AutoGifterPartnerConfig.ready in performBackgroundSync
    const bgSrc = fs.readFileSync(path.join(EXT_DIR, 'background.js'), 'utf8');
    expect(bgSrc).toContain('waitForPartnerConfigReady');
    expect(bgSrc).toContain('await partnerConfigReady');
  });
});
