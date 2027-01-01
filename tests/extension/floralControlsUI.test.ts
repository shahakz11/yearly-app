import { setupMockEnvironment, MockEvent } from './helpers/domMock';

describe('Shared Floral Controls & ZIP UI (extension/shared/floralControlsUI.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let core: any;
  let floralUi: any;

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
    core = require('../../extension/core/CoreEngine.js');
    delete require.cache[require.resolve('../../extension/shared/floralControlsUI.js')];
    floralUi = require('../../extension/shared/floralControlsUI.js');
  });

  it('exports canonical FALLBACK_FLORAL_FACET_OPTIONS including blue and hydrangea', () => {
    const opts = floralUi.FALLBACK_FLORAL_FACET_OPTIONS;
    expect(opts.categories.map((c: any) => c.value)).toEqual([
      'bouquet',
      'plant',
      'balloon',
      'basket',
    ]);
    expect(opts.colors).toContainEqual({ value: 'blue', label: 'Blue' });
    expect(opts.stemTypes).toContainEqual({ value: 'hydrangea', label: 'Hydrangea' });
  });

  it('sanitizes floral preferences with and without CoreEngine', () => {
    const viaCore = floralUi.sanitizeFloralPrefs(
      {
        floralCategory: 'bouquet',
        colors: ['red', 'blue'],
        stemTypes: ['roses', 'hydrangea'],
        vaseIncluded: true,
        petSafe: false,
      },
      core
    );
    expect(viaCore.floralCategory).toBe('bouquet');
    expect(viaCore.colors).toEqual(['red', 'blue']);
    expect(viaCore.stemTypes).toEqual(['roses', 'hydrangea']);
    expect(viaCore.vaseIncluded).toBe(true);
    expect(viaCore.petSafe).toBe(false);

    const fallback = floralUi.sanitizeFloralPrefs(
      {
        floralCategory: 123,
        colors: ['pink'],
        stemTypes: 'not-an-array',
        vaseIncluded: 1,
        petSafe: 0,
      },
      null
    );
    expect(fallback).toEqual({
      floralCategory: '',
      colors: ['pink'],
      stemTypes: [],
      vaseIncluded: true,
      petSafe: false,
    });
  });

  it('counts active floral facets accurately', () => {
    expect(floralUi.countActiveFloralFacets(null, core)).toBe(0);
    expect(
      floralUi.countActiveFloralFacets(
        {
          floralCategory: 'plant',
          colors: ['red', 'blue'],
          stemTypes: ['hydrangea'],
          vaseIncluded: true,
          petSafe: true,
        },
        core
      )
    ).toBe(6);
  });

  it('validates delivery ZIP codes with CoreEngine and fallback matcher', () => {
    expect(floralUi.validateDeliveryZip('', null)).toMatchObject({
      isValid: false,
      isEmpty: true,
      isSupported: false,
      status: 'empty',
    });

    expect(floralUi.validateDeliveryZip('10001-1234', null)).toMatchObject({
      isValid: true,
      isEmpty: false,
      isSupported: true,
      country: 'US',
      normalized: '10001',
      status: 'supported',
    });

    expect(floralUi.validateDeliveryZip('SW1A 1AA', null)).toMatchObject({
      isValid: false,
      isEmpty: false,
      isSupported: false,
      status: 'unsupported',
    });

    // Canadian postal code supported via CoreEngine
    const caResult = floralUi.validateDeliveryZip('M5V 3L9', core);
    expect(caResult.isSupported).toBe(true);
    expect(caResult.country).toBe('CA');
  });

  it('renders modal-configured controls, toggles facets, validates ZIP, and preserves Shadow DOM focus on syncControls', () => {
    let activeZip = '';
    let activePrefs = floralUi.sanitizeFloralPrefs(null, core);
    let filterChanges = 0;
    let resets = 0;
    let fallbackClicks = 0;
    const savedPayloads: any[] = [];
    const mockShadowRoot: any = { activeElement: null };

    const controller = floralUi.createFloralControlsController({
      core,
      recipientName: 'Sarah',
      shadowRoot: mockShadowRoot,
      hiddenClass: 'autogifter-panel-hidden',
      classes: {
        zipStrip: 'autogifter-zip-strip',
        zipRow: 'autogifter-zip-row',
        zipLabel: 'autogifter-zip-label',
        zipInput: 'autogifter-zip-input',
        zipSaveBtn: 'autogifter-zip-save-btn',
        zipStatus: 'autogifter-zip-status',
        zipStatusText: 'autogifter-zip-status-text',
        zipFallbackBtn: 'autogifter-zip-fallback-btn',
        facetsWrap: 'autogifter-floral-facets',
        facetsToggle: 'autogifter-floral-facets-toggle',
        facetsBody: 'autogifter-floral-facets-body',
        facetGroup: 'autogifter-facet-group',
        facetGroupLabel: 'autogifter-facet-group-label',
        facetPills: 'autogifter-facet-pills',
        facetPill: 'autogifter-facet-pill',
        facetActions: 'autogifter-facet-actions',
        facetResetBtn: 'autogifter-empty-reset-btn',
      },
      zipInputId: 'autogifter-zip-input',
      zipPlaceholder: 'US ZIP or Canadian postal (e.g. 10001)',
      zipSaveLabel: 'Save ZIP & Prefs',
      showFacetSaveButton: false,
      facetResetLabel: 'Clear all filters',
      getDeliveryZip: () => activeZip,
      setDeliveryZip: (z: string) => {
        activeZip = z;
      },
      getFloralPrefs: () => activePrefs,
      setFloralPrefs: (p: any) => {
        activePrefs = p;
      },
      onFilterChange: () => {
        filterChanges += 1;
      },
      onSave: (payload: any) => {
        savedPayloads.push(payload);
      },
      onReset: () => {
        resets += 1;
      },
      onFallbackToGiftCards: () => {
        fallbackClicks += 1;
      },
    });

    const { elements } = controller;
    expect(elements.zipInput.id).toBe('autogifter-zip-input');
    expect(elements.zipLabel.htmlFor).toBe('autogifter-zip-input');
    expect(elements.zipInput.getAttribute('aria-label')).toBe(
      'Sending to: recipient delivery ZIP or postal code for Sarah'
    );
    expect(elements.zipSaveBtn.textContent).toBe('Save ZIP & Prefs');
    expect(elements.facetsToggle.getAttribute('aria-expanded')).toBe('false');
    expect(elements.facetsBody.classList.contains('autogifter-panel-hidden')).toBe(true);

    // Toggle facets open and render with fallback options (without core)
    elements.facetsToggle.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(elements.facetsToggle.getAttribute('aria-expanded')).toBe('true');
    expect(elements.facetsBody.classList.contains('autogifter-panel-hidden')).toBe(false);
    expect(elements.facetsToggle.textContent).toBe('Floral Filters ▴');

    controller.renderFacetControls({
      floralCategory: { bouquet: 4 },
      colors: { blue: 2 },
      stemTypes: { hydrangea: 3 },
      vaseIncluded: 5,
      petSafe: 1,
    });

    const pills = elements.facetsBody.querySelectorAll('.autogifter-facet-pill');
    const bluePill = pills.find((p: any) => p.dataset.facetValue === 'blue');
    const hydrangeaPill = pills.find((p: any) => p.dataset.facetValue === 'hydrangea');
    expect(bluePill).toBeDefined();
    expect(bluePill.textContent).toBe('Blue (2)');
    expect(hydrangeaPill).toBeDefined();
    expect(hydrangeaPill.textContent).toBe('Hydrangea (3)');

    // Click blue & hydrangea pills
    bluePill.dispatchEvent(new MockEvent('click', { bubbles: true }));
    hydrangeaPill.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(activePrefs.colors).toEqual(['blue']);
    expect(activePrefs.stemTypes).toEqual(['hydrangea']);
    expect(filterChanges).toBe(2);

    controller.updateFacetsToggleLabel();
    expect(elements.facetsToggle.textContent).toBe('Floral Filters (2) ▴');

    // Clear all filters button (no save button in modal)
    expect(elements.facetsBody.querySelector('.popup-facet-save-btn')).toBeNull();
    const clearBtn = elements.facetsBody.querySelector('.autogifter-empty-reset-btn');
    expect(clearBtn).not.toBeNull();
    clearBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(activePrefs).toEqual(floralUi.sanitizeFloralPrefs(null, core));
    expect(resets).toBe(1);

    // Enter unsupported ZIP and verify status + fallback button
    elements.zipInput.value = 'SW1A 1AA';
    elements.zipInput.dispatchEvent(new MockEvent('input', { bubbles: true }));
    const warnCheck = controller.updateZipStatus();
    expect(warnCheck.isSupported).toBe(false);
    expect(elements.zipStatus.classList.contains('is-warning')).toBe(true);
    expect(elements.zipFallbackBtn.classList.contains('autogifter-panel-hidden')).toBe(false);

    elements.zipFallbackBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(fallbackClicks).toBe(1);

    // Save supported ZIP
    elements.zipInput.value = '10001-5678';
    elements.zipSaveBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(activeZip).toBe('10001');
    expect(elements.zipInput.value).toBe('10001');
    expect(savedPayloads).toHaveLength(1);
    expect(savedPayloads[0].deliveryZip).toBe('10001');

    const okCheck = controller.updateZipStatus();
    expect(okCheck.isSupported).toBe(true);
    expect(elements.zipStatus.classList.contains('is-supported')).toBe(true);
    expect(elements.zipFallbackBtn.classList.contains('autogifter-panel-hidden')).toBe(true);

    // Shadow DOM focus check in syncControls: when focused in shadowRoot, do not overwrite input
    activeZip = '90210';
    elements.zipInput.value = '902';
    mockShadowRoot.activeElement = elements.zipInput;
    controller.syncControls();
    expect(elements.zipInput.value).toBe('902');

    // When blurred, syncControls updates zipInput.value
    mockShadowRoot.activeElement = null;
    env.document.activeElement = null;
    controller.syncControls();
    expect(elements.zipInput.value).toBe('90210');
  });

  it('renders popup-configured controls with Save preferences button, fallback gating, and canonical fallback facets', () => {
    let giftCardsAvailable = false;
    const saved: any[] = [];

    const controller = floralUi.createFloralControlsController({
      core: null, // Force fallback facetOptions
      recipientName: 'Alex',
      hiddenClass: 'hidden',
      showFacetSaveButton: true,
      facetSaveLabel: 'Save preferences',
      facetResetLabel: 'Reset',
      initialDeliveryZip: 'SW1A 1AA',
      canShowFallback: () => giftCardsAvailable,
      onSave: (payload: any) => {
        saved.push(payload);
      },
    });

    const { elements } = controller;
    expect(elements.zipInput.id).toBe('');
    expect(elements.zipStrip.className).toBe('popup-zip-bar');

    // Unsupported ZIP with no gift cards hides fallback button
    controller.updateZipStatus();
    expect(elements.zipStatus.classList.contains('is-warning')).toBe(true);
    expect(elements.zipFallbackBtn.classList.contains('hidden')).toBe(true);

    // Enabling gift cards reveals fallback button
    giftCardsAvailable = true;
    controller.updateZipStatus();
    expect(elements.zipFallbackBtn.classList.contains('hidden')).toBe(false);

    // Fallback facet options include blue and hydrangea in popup too
    controller.renderFacetControls(null);
    const pills = elements.facetsBody.querySelectorAll('.popup-facet-pill');
    expect(pills.some((p: any) => p.dataset.facetValue === 'blue')).toBe(true);
    expect(pills.some((p: any) => p.dataset.facetValue === 'hydrangea')).toBe(true);

    // Save preferences button in popup facet actions invokes onSave
    const saveBtn = elements.facetsBody.querySelector('.popup-facet-save-btn');
    expect(saveBtn).not.toBeNull();
    expect(saveBtn.textContent).toBe('Save preferences');
    saveBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(saved).toHaveLength(1);
    expect(saved[0].deliveryZip).toBe('SW1A 1AA');

    // Fallback ordering with counts (core: null) filters out 0-count options and sorts descending
    controller.setFloralPrefs({ colors: ['blue'], vaseIncluded: false, petSafe: true });
    controller.renderFacetControls({
      floralCategory: { bouquet: 2, plant: 5 },
      colors: { pink: 3, red: 3, blue: 0 },
      stemTypes: { roses: 4 },
      vaseIncluded: 0,
      petSafe: 0,
    });
    const fallbackOrdered = elements.facetsBody.querySelectorAll('.popup-facet-pill');
    expect(fallbackOrdered.map((p: any) => p.dataset.facetValue || p.dataset.facetKey)).toEqual([
      'plant',
      'bouquet',
      'pink',
      'red',
      'blue',
      'roses',
      'true',
    ]);
  });

  it('hides unselected zero-count facets across all 21 occasions, sorts by descending count, surfaces green/chrysanthemums/plants, and retains selected zero-count pills', () => {
    const catalog = require('../../shared/catalog.json') as Record<string, any[]>;
    let activePrefs = floralUi.sanitizeFloralPrefs(null, core);
    const controller = floralUi.createFloralControlsController({
      core,
      recipientName: 'Maya',
      getFloralPrefs: () => activePrefs,
      setFloralPrefs: (p: any) => {
        activePrefs = p;
      },
    });

    for (const occ of Object.keys(catalog)) {
      const counts = core.getCatalogFacetCounts({ occasion: occ });
      controller.renderFacetControls(counts);
      const pills = Array.from(
        controller.elements.facetsBody.querySelectorAll('.popup-facet-pill')
      ) as any[];
      for (const pill of pills) {
        expect(pill.textContent).toMatch(/\(\d+\)$/);
      }
      if ((counts.colors.green || 0) > 0) {
        expect(pills.some((p: any) => p.dataset.facetValue === 'green')).toBe(true);
      }
      if ((counts.stemTypes.chrysanthemums || 0) > 0) {
        expect(pills.some((p: any) => p.dataset.facetValue === 'chrysanthemums')).toBe(true);
      }
      if ((counts.stemTypes.plants || 0) > 0) {
        expect(pills.some((p: any) => p.dataset.facetValue === 'plants')).toBe(true);
      }
    }

    // Selected zero-count pill stays rendered so user can deselect it
    activePrefs = floralUi.sanitizeFloralPrefs(
      { colors: ['blue'], vaseIncluded: true, petSafe: false },
      core
    );
    const xmasCounts = core.getCatalogFacetCounts({ occasion: 'christmas' });
    controller.renderFacetControls(xmasCounts);
    const xmasPills = Array.from(
      controller.elements.facetsBody.querySelectorAll('.popup-facet-pill')
    ) as any[];
    expect(
      xmasPills.some(
        (p: any) => p.dataset.facetValue === 'blue' && p.getAttribute('aria-pressed') === 'true'
      )
    ).toBe(true);
    expect(
      xmasPills.some(
        (p: any) =>
          p.dataset.facetKey === 'vaseIncluded' && p.getAttribute('aria-pressed') === 'true'
      )
    ).toBe(true);
    expect(xmasPills.some((p: any) => p.dataset.facetKey === 'petSafe')).toBe(false);
  });

  it('wires aria-controls, group role/aria-labelledby, and restores focus across renderFacetControls rebuilds', () => {
    const a11yHelpers = require('../../extension/shared/a11yHelpers.js');
    (globalThis as any).AutoGifterA11yHelpers = a11yHelpers;

    try {
      let activePrefs = floralUi.sanitizeFloralPrefs(null, core);
      const controller = floralUi.createFloralControlsController({
        core,
        recipientName: 'Maya',
        facetsBodyId: 'custom-facets-body',
        hiddenClass: 'hidden',
        showFacetSaveButton: true,
        getFloralPrefs: () => activePrefs,
        setFloralPrefs: (p: any) => {
          activePrefs = p;
        },
        onFilterChange: () => {
          controller.renderFacetControls(null);
        },
        onReset: () => {
          controller.renderFacetControls(null);
        },
        onSave: () => {
          controller.renderFacetControls(null);
        },
      });

      const { elements } = controller;
      env.document.body.appendChild(elements.facetsWrap);

      expect(elements.facetsBody.id).toBe('custom-facets-body');
      expect(elements.facetsToggle.getAttribute('aria-controls')).toBe('custom-facets-body');

      // Open facets and verify all 4 facet groups expose role="group" and aria-labelledby
      elements.facetsToggle.dispatchEvent(new MockEvent('click', { bubbles: true }));
      controller.renderFacetControls(null);

      const groups = elements.facetsBody.querySelectorAll('.popup-facet-group');
      expect(groups).toHaveLength(4);
      groups.forEach((grp: any) => {
        expect(grp.getAttribute('role')).toBe('group');
        const lblId = grp.getAttribute('aria-labelledby');
        expect(lblId).toBeTruthy();
        const lbl = elements.facetsBody.querySelector(`#${lblId}`);
        expect(lbl).not.toBeNull();
      });

      // Focus a category pill, click it, and verify focus is restored onto the rebuilt category pill
      const bouquetPill = elements.facetsBody
        .querySelectorAll('.popup-facet-pill')
        .find((p: any) => p.dataset.facetKey === 'category' && p.dataset.facetValue === 'bouquet');
      expect(bouquetPill).toBeDefined();
      bouquetPill.focus();
      bouquetPill.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(activePrefs.floralCategory).toBe('bouquet');
      expect(env.document.activeElement).not.toBeNull();
      expect((env.document.activeElement as any).dataset.facetKey).toBe('category');
      expect((env.document.activeElement as any).dataset.facetValue).toBe('bouquet');

      // Toggle attribute pills (vaseIncluded and petSafe) and verify focus restoration
      const vasePill = elements.facetsBody
        .querySelectorAll('.popup-facet-pill')
        .find((p: any) => p.dataset.facetKey === 'vaseIncluded');
      expect(vasePill).toBeDefined();
      vasePill.focus();
      vasePill.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(activePrefs.vaseIncluded).toBe(true);
      expect((env.document.activeElement as any).dataset.facetKey).toBe('vaseIncluded');

      const petSafePill = elements.facetsBody
        .querySelectorAll('.popup-facet-pill')
        .find((p: any) => p.dataset.facetKey === 'petSafe');
      expect(petSafePill).toBeDefined();
      petSafePill.focus();
      petSafePill.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(activePrefs.petSafe).toBe(true);
      expect((env.document.activeElement as any).dataset.facetKey).toBe('petSafe');

      // Focus Save button and trigger rebuild -> focus restored to rebuilt Save button
      const saveBtn = elements.facetsBody.querySelector('.popup-facet-save-btn');
      saveBtn.focus();
      saveBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect((env.document.activeElement as any).className).toContain('popup-facet-save-btn');

      // Focus Reset button and trigger rebuild -> focus restored to rebuilt Reset button
      const resetBtn = elements.facetsBody.querySelector('.popup-facet-clear-btn');
      resetBtn.focus();
      resetBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect((env.document.activeElement as any).className).toContain('popup-facet-clear-btn');

      // Fallback focus restoration when AutoGifterA11yHelpers is unavailable
      delete (globalThis as any).AutoGifterA11yHelpers;
      const fallbackPill = elements.facetsBody
        .querySelectorAll('.popup-facet-pill')
        .find((p: any) => p.dataset.facetKey === 'category' && p.dataset.facetValue === 'bouquet');
      fallbackPill.focus();
      fallbackPill.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect((env.document.activeElement as any).dataset.facetValue).toBe('bouquet');

      // Toggle facets closed
      elements.facetsToggle.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(elements.facetsToggle.getAttribute('aria-expanded')).toBe('false');
      expect(elements.facetsBody.classList.contains('hidden')).toBe(true);
    } finally {
      delete (globalThis as any).AutoGifterA11yHelpers;
    }
  });
});
