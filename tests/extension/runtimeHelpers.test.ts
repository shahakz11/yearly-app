import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

const runtimeHelpersPath = path.resolve(__dirname, '../../extension/shared/runtimeHelpers.js');
const runtimeHelpersSource = fs.readFileSync(runtimeHelpersPath, 'utf-8');
const runtimeHelpers = require('../../extension/shared/runtimeHelpers.js');

describe('extension/shared/runtimeHelpers.js', () => {
  describe('UMD module registration', () => {
    it('attaches AutoGifterRuntimeHelpers to root and globalThis in browser/worker contexts', () => {
      const sandbox: Record<string, any> = {};
      sandbox.globalThis = sandbox;
      sandbox.self = sandbox;
      sandbox.window = sandbox;

      vm.runInNewContext(runtimeHelpersSource, sandbox);

      expect(sandbox.AutoGifterRuntimeHelpers).toBeDefined();
      expect(sandbox.globalThis.AutoGifterRuntimeHelpers).toBe(sandbox.AutoGifterRuntimeHelpers);
      expect(typeof sandbox.AutoGifterRuntimeHelpers.getCoreEngine).toBe('function');
      expect(typeof sandbox.AutoGifterRuntimeHelpers.normalizeHttpsUrl).toBe('function');
    });

    it('registers via AMD define when present', () => {
      let definedFactory: (() => any) | null = null;
      const defineFn: any = (_deps: string[], factory: () => any) => {
        definedFactory = factory;
      };
      defineFn.amd = true;

      const sandbox: Record<string, any> = { define: defineFn };
      sandbox.globalThis = sandbox;

      vm.runInNewContext(runtimeHelpersSource, sandbox);

      expect(definedFactory).not.toBeNull();
      const mod = definedFactory!();
      expect(mod.MONTH_NAMES).toHaveLength(12);
    });
  });

  describe('calendar constants and isLeapYear', () => {
    it('exports 12 full month names, 12 short month names, and 12 max days per month', () => {
      expect(runtimeHelpers.MONTH_NAMES).toEqual([
        'January',
        'February',
        'March',
        'April',
        'May',
        'June',
        'July',
        'August',
        'September',
        'October',
        'November',
        'December',
      ]);
      expect(runtimeHelpers.MONTH_SHORT).toEqual([
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ]);
      expect(runtimeHelpers.MAX_DAYS_PER_MONTH).toEqual([
        31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
      ]);
      expect(Object.isFrozen(runtimeHelpers.MONTH_NAMES)).toBe(true);
      expect(Object.isFrozen(runtimeHelpers.MONTH_SHORT)).toBe(true);
      expect(Object.isFrozen(runtimeHelpers.MAX_DAYS_PER_MONTH)).toBe(true);
    });

    it('evaluates Gregorian leap years accurately', () => {
      expect(runtimeHelpers.isLeapYear(2024)).toBe(true);
      expect(runtimeHelpers.isLeapYear(2000)).toBe(true);
      expect(runtimeHelpers.isLeapYear(1900)).toBe(false);
      expect(runtimeHelpers.isLeapYear(2025)).toBe(false);
      expect(runtimeHelpers.isLeapYear(2100)).toBe(false);
      expect(runtimeHelpers.isLeapYear(2400)).toBe(true);
    });
  });

  describe('normalizeHttpsUrl', () => {
    it('upgrades http:// URLs to https:// and trims whitespace', () => {
      expect(runtimeHelpers.normalizeHttpsUrl('http://example.com/path')).toBe(
        'https://example.com/path'
      );
      expect(runtimeHelpers.normalizeHttpsUrl('  HTTP://example.com/flowers  ')).toBe(
        'https://example.com/flowers'
      );
      expect(runtimeHelpers.normalizeHttpsUrl('https://yearly.click/')).toBe(
        'https://yearly.click/'
      );
    });

    it('returns empty string for falsy values', () => {
      expect(runtimeHelpers.normalizeHttpsUrl('')).toBe('');
      expect(runtimeHelpers.normalizeHttpsUrl(null)).toBe('');
      expect(runtimeHelpers.normalizeHttpsUrl(undefined)).toBe('');
    });
  });

  describe('resolveConfiguredAffiliateId', () => {
    it('enforces explicit > cached > settings > core > default precedence', () => {
      const core = { FLORIST_ONE_AFFILIATE_ID: 'core-id' };
      const settings = { floristAffiliateId: 'settings-id' };

      expect(
        runtimeHelpers.resolveConfiguredAffiliateId({
          explicitAffiliateId: '  explicit-id  ',
          cachedAffiliateId: 'cached-id',
          settings,
          core,
        })
      ).toBe('explicit-id');

      expect(
        runtimeHelpers.resolveConfiguredAffiliateId({
          explicitAffiliateId: '   ',
          cachedAffiliateId: ' cached-id ',
          settings,
          core,
        })
      ).toBe('cached-id');

      expect(
        runtimeHelpers.resolveConfiguredAffiliateId({
          cachedAffiliateId: '',
          settings,
          core,
        })
      ).toBe('settings-id');

      expect(
        runtimeHelpers.resolveConfiguredAffiliateId({
          settings: { floristAffiliateId: '   ' },
          core,
        })
      ).toBe('core-id');

      expect(runtimeHelpers.resolveConfiguredAffiliateId({})).toBe('2026097209');
      expect(runtimeHelpers.resolveConfiguredAffiliateId()).toBe('2026097209');
    });
  });

  describe('UMD module resolvers', () => {
    it('resolves globals from explicit root when present', () => {
      const fakeCore = { name: 'fake-core' };
      const fakeTelemetry = { name: 'fake-telemetry' };
      const fakeA11y = { name: 'fake-a11y' };
      const fakeComposite = { name: 'fake-composite' };
      const fakeGreetingUI = { name: 'fake-greeting-ui' };

      const root = {
        AutoGifterCore: fakeCore,
        AutoGifterTelemetry: fakeTelemetry,
        AutoGifterA11yHelpers: fakeA11y,
        AutoGifterAriaCompositeController: fakeComposite,
        AutoGifterGreetingShareProfileUI: fakeGreetingUI,
      };

      expect(runtimeHelpers.getCoreEngine({ required: true, root })).toBe(fakeCore);
      expect(runtimeHelpers.getTelemetry({ root })).toBe(fakeTelemetry);
      expect(runtimeHelpers.getA11yHelpers({ root })).toBe(fakeA11y);
      expect(runtimeHelpers.getAriaCompositeController({ root })).toBe(fakeComposite);
      expect(runtimeHelpers.getGreetingShareProfileUI({ root })).toBe(fakeGreetingUI);
    });

    it('falls back to CommonJS require in Node when globals are absent', () => {
      expect(runtimeHelpers.getCoreEngine({ required: true })).toBeDefined();
      expect(runtimeHelpers.getCoreEngine()).toBeDefined();
      expect(runtimeHelpers.getTelemetry()).toBeDefined();
      expect(runtimeHelpers.getA11yHelpers()).toBeDefined();
      expect(runtimeHelpers.getAriaCompositeController()).toBeDefined();
      expect(runtimeHelpers.getGreetingShareProfileUI()).toBeDefined();
    });

    it('throws when getCoreEngine is required and unavailable, and returns null when optional', () => {
      const sandbox: Record<string, any> = {};
      sandbox.globalThis = sandbox;
      sandbox.self = sandbox;
      sandbox.window = sandbox;

      vm.runInNewContext(runtimeHelpersSource, sandbox);
      const helpers = sandbox.AutoGifterRuntimeHelpers;

      expect(helpers.getCoreEngine()).toBeNull();
      expect(helpers.getCoreEngine({ required: false })).toBeNull();
      expect(() => helpers.getCoreEngine({ required: true })).toThrow(
        'AutoGifterCore not available'
      );
      expect(() => helpers.getCoreEngine(true)).toThrow('AutoGifterCore not available');

      expect(helpers.getTelemetry()).toBeNull();
      expect(helpers.getA11yHelpers()).toBeNull();
      expect(helpers.getAriaCompositeController()).toBeNull();
      expect(helpers.getGreetingShareProfileUI()).toBeNull();
    });

    it('resolves browser globals in sandboxed context without require', () => {
      const mockCore = { FLORIST_ONE_AFFILIATE_ID: '12345' };
      const mockTelemetry = { captureError: jest.fn() };
      const mockA11y = { buildLabelInName: jest.fn() };
      const mockComposite = { attachCompositeNavigation: jest.fn() };
      const mockGreetingUI = { renderGreetingCard: jest.fn() };

      const sandbox: Record<string, any> = {
        AutoGifterCore: mockCore,
        AutoGifterTelemetry: mockTelemetry,
        AutoGifterA11yHelpers: mockA11y,
        AutoGifterAriaCompositeController: mockComposite,
        AutoGifterGreetingShareProfileUI: mockGreetingUI,
      };
      sandbox.globalThis = sandbox;
      sandbox.self = sandbox;
      sandbox.window = sandbox;

      vm.runInNewContext(runtimeHelpersSource, sandbox);
      const helpers = sandbox.AutoGifterRuntimeHelpers;

      expect(helpers.getCoreEngine({ required: true })).toBe(mockCore);
      expect(helpers.getTelemetry()).toBe(mockTelemetry);
      expect(helpers.getA11yHelpers()).toBe(mockA11y);
      expect(helpers.getAriaCompositeController()).toBe(mockComposite);
      expect(helpers.getGreetingShareProfileUI()).toBe(mockGreetingUI);
    });

    it('covers require() fallback and unavailable branches in instrumented module', () => {
      jest.isolateModules(() => {
        jest.doMock('../../extension/core/CoreEngine.js', () => {
          throw new Error('missing extension CoreEngine');
        });
        const mod = require('../../extension/shared/runtimeHelpers.js');
        const core = mod.getCoreEngine({ required: true });
        expect(core).toBeDefined();
        expect(typeof core.classifyEvent).toBe('function');
      });

      const globalKeys = [
        'AutoGifterCore',
        'AutoGifterTelemetry',
        'AutoGifterA11yHelpers',
        'AutoGifterAriaCompositeController',
        'AutoGifterGreetingShareProfileUI',
      ];
      const savedGlobals: Record<string, any> = {};
      for (const key of globalKeys) {
        savedGlobals[key] = (globalThis as any)[key];
        delete (globalThis as any)[key];
      }
      try {
        jest.isolateModules(() => {
          jest.doMock('../../extension/core/CoreEngine.js', () => {
            throw new Error('missing extension CoreEngine');
          });
          jest.doMock('../../shared/CoreEngine.js', () => {
            throw new Error('missing shared CoreEngine');
          });
          jest.doMock('../../extension/core/telemetry.js', () => {
            throw new Error('missing telemetry');
          });
          jest.doMock('../../extension/shared/a11yHelpers.js', () => {
            throw new Error('missing a11y');
          });
          jest.doMock('../../extension/shared/ariaCompositeController.js', () => {
            throw new Error('missing composite');
          });
          jest.doMock('../../extension/shared/greetingShareProfileUI.js', () => {
            throw new Error('missing greeting UI');
          });

          const mod = require('../../extension/shared/runtimeHelpers.js');
          expect(mod.getCoreEngine()).toBeNull();
          expect(mod.getCoreEngine(false)).toBeNull();
          expect(() => mod.getCoreEngine({ required: true })).toThrow(
            'AutoGifterCore not available'
          );
          expect(() => mod.getCoreEngine(true)).toThrow('AutoGifterCore not available');
          expect(mod.getTelemetry()).toBeNull();
          expect(mod.getA11yHelpers()).toBeNull();
          expect(mod.getAriaCompositeController()).toBeNull();
          expect(mod.getGreetingShareProfileUI()).toBeNull();
        });
      } finally {
        for (const key of globalKeys) {
          if (savedGlobals[key] === undefined) {
            delete (globalThis as any)[key];
          } else {
            (globalThis as any)[key] = savedGlobals[key];
          }
        }
      }
    });

    it('resolves globals from globalThis when explicit root is omitted', () => {
      const prevCore = (globalThis as any).AutoGifterCore;
      const prevTelemetry = (globalThis as any).AutoGifterTelemetry;
      const mockCore = { FLORIST_ONE_AFFILIATE_ID: 'global-core' };
      const mockTelemetry = { log: jest.fn() };
      (globalThis as any).AutoGifterCore = mockCore;
      (globalThis as any).AutoGifterTelemetry = mockTelemetry;
      try {
        expect(runtimeHelpers.getCoreEngine({ required: true })).toBe(mockCore);
        expect(runtimeHelpers.getTelemetry()).toBe(mockTelemetry);
      } finally {
        if (prevCore === undefined) {
          delete (globalThis as any).AutoGifterCore;
        } else {
          (globalThis as any).AutoGifterCore = prevCore;
        }
        if (prevTelemetry === undefined) {
          delete (globalThis as any).AutoGifterTelemetry;
        } else {
          (globalThis as any).AutoGifterTelemetry = prevTelemetry;
        }
      }
    });
  });
});
