import { MockDocument, MockEvent } from './helpers/domMock';

describe('Shared ARIA Composite Controller (extension/shared/ariaCompositeController.js)', () => {
  let AriaCompositeController: any;
  let doc: MockDocument;

  beforeEach(() => {
    jest.resetModules();
    doc = new MockDocument();
    (global as any).document = doc;
    AriaCompositeController = require('../../extension/shared/ariaCompositeController.js');
  });

  afterEach(() => {
    delete (global as any).document;
  });

  function createRadioGroup(labels: string[], initialActiveIndex = 0) {
    const group = doc.createElement('div');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Options');
    const items = labels.map((label, idx) => {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'radio-item' + (idx === initialActiveIndex ? ' active' : '');
      btn.dataset.value = label.toLowerCase();
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', idx === initialActiveIndex ? 'true' : 'false');
      btn.textContent = label;
      group.appendChild(btn);
      return btn;
    });
    doc.body.appendChild(group);
    return { group, items };
  }

  function createTabList(labels: string[], withIds = false) {
    const tablist = doc.createElement('div');
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', 'Views');
    const tabs: any[] = [];
    const panels: any[] = [];
    labels.forEach((label, idx) => {
      const tab = doc.createElement('button');
      tab.type = 'button';
      tab.className = 'tab-item' + (idx === 0 ? ' active' : '');
      tab.dataset.tab = label.toLowerCase();
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
      if (withIds) {
        tab.id = 'custom-tab-' + idx;
      }
      tab.textContent = label;
      tablist.appendChild(tab);
      tabs.push(tab);

      const panel = doc.createElement('div');
      if (withIds) {
        panel.id = 'custom-panel-' + idx;
      }
      panel.textContent = label + ' Panel';
      doc.body.appendChild(panel);
      panels.push(panel);
    });
    doc.body.appendChild(tablist);
    return { tablist, tabs, panels };
  }

  function dispatchKey(el: any, key: string) {
    const evt = new MockEvent('keydown', { key, bubbles: true });
    el.dispatchEvent(evt);
    return evt;
  }

  describe('radiogroup mode', () => {
    it('enforces roving tabindex on init and updates selection on click', () => {
      const { group, items } = createRadioGroup(['Popup', 'Email', 'Both'], 0);
      const selected: string[] = [];

      AriaCompositeController.createCompositeController({
        container: group,
        mode: 'radiogroup',
        itemSelector: '.radio-item',
        onSelect: (el: any) => selected.push(el.dataset.value),
      });

      expect(items.map((el) => el.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
      expect(items.map((el) => el.getAttribute('aria-checked'))).toEqual([
        'true',
        'false',
        'false',
      ]);

      items[2].click();
      expect(selected).toEqual(['both']);
      expect(items.map((el) => el.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
      expect(items.map((el) => el.getAttribute('aria-checked'))).toEqual([
        'false',
        'false',
        'true',
      ]);
      expect(items[2].classList.contains('active')).toBe(true);
      expect(items[0].classList.contains('active')).toBe(false);
    });

    it('supports ArrowRight, ArrowDown, ArrowLeft, ArrowUp, Home, End with wraparound', () => {
      const { group, items } = createRadioGroup(['30d', '90d', '365d'], 2);

      AriaCompositeController.createCompositeController({
        container: group,
        mode: 'radiogroup',
        itemSelector: '.radio-item',
      });

      // ArrowRight wraps from last (2) -> first (0)
      const eRight = dispatchKey(items[2], 'ArrowRight');
      expect(eRight.defaultPrevented).toBe(true);
      expect(doc.activeElement).toBe(items[0]);
      expect(items.map((el) => el.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);

      // ArrowDown moves 0 -> 1
      dispatchKey(items[0], 'ArrowDown');
      expect(doc.activeElement).toBe(items[1]);
      expect(items[1].getAttribute('aria-checked')).toBe('true');

      // ArrowUp moves 1 -> 0
      dispatchKey(items[1], 'ArrowUp');
      expect(doc.activeElement).toBe(items[0]);

      // ArrowLeft wraps 0 -> 2
      dispatchKey(items[0], 'ArrowLeft');
      expect(doc.activeElement).toBe(items[2]);

      // Home jumps to 0
      dispatchKey(items[2], 'Home');
      expect(doc.activeElement).toBe(items[0]);

      // End jumps to 2
      dispatchKey(items[0], 'End');
      expect(doc.activeElement).toBe(items[2]);
    });

    it('skips disabled items during Arrow, Home, End, and click interactions', () => {
      const { group, items } = createRadioGroup(['A', 'B', 'C', 'D'], 0);
      items[1].disabled = true;
      items[3].setAttribute('aria-disabled', 'true');

      const onSelect = jest.fn();
      AriaCompositeController.createCompositeController({
        container: group,
        mode: 'radiogroup',
        itemSelector: '.radio-item',
        onSelect,
      });

      // ArrowRight skips disabled B (index 1) and lands on C (index 2)
      dispatchKey(items[0], 'ArrowRight');
      expect(doc.activeElement).toBe(items[2]);
      expect(items[2].getAttribute('aria-checked')).toBe('true');

      // ArrowRight wraps skipping disabled D (index 3) back to A (index 0)
      dispatchKey(items[2], 'ArrowRight');
      expect(doc.activeElement).toBe(items[0]);

      // End skips disabled D (index 3) and lands on C (index 2)
      dispatchKey(items[0], 'End');
      expect(doc.activeElement).toBe(items[2]);

      // Clicking disabled item does not trigger selection
      onSelect.mockClear();
      items[1].click();
      expect(onSelect).not.toHaveBeenCalled();
      expect(items[2].getAttribute('aria-checked')).toBe('true');
    });

    it('stops event propagation when stopPropagation is true', () => {
      const { group, items } = createRadioGroup(['$25', '$50', '$75'], 0);
      const parentKeySpy = jest.fn();
      const parentClickSpy = jest.fn();
      doc.body.addEventListener('keydown', parentKeySpy);
      doc.body.addEventListener('click', parentClickSpy);

      AriaCompositeController.createCompositeController({
        container: group,
        mode: 'radiogroup',
        itemSelector: '.radio-item',
        stopPropagation: true,
      });

      dispatchKey(items[0], 'ArrowRight');
      expect(parentKeySpy).not.toHaveBeenCalled();

      items[2].click();
      expect(parentClickSpy).not.toHaveBeenCalled();
    });
  });

  describe('tablist mode', () => {
    it('automatically wires unique ids, aria-controls, role="tabpanel", and aria-labelledby', () => {
      const { tablist, tabs, panels } = createTabList(['Greeting', 'Gifts'], false);

      AriaCompositeController.createCompositeController({
        container: tablist,
        mode: 'tablist',
        items: tabs,
        panels,
        idPrefix: 'card-1',
      });

      expect(tabs[0].id).toBe('card-1-tab-0');
      expect(tabs[1].id).toBe('card-1-tab-1');
      expect(panels[0].id).toBe('card-1-panel-0');
      expect(panels[1].id).toBe('card-1-panel-1');

      expect(tabs[0].getAttribute('aria-controls')).toBe('card-1-panel-0');
      expect(tabs[1].getAttribute('aria-controls')).toBe('card-1-panel-1');
      expect(panels[0].getAttribute('role')).toBe('tabpanel');
      expect(panels[1].getAttribute('role')).toBe('tabpanel');
      expect(panels[0].getAttribute('aria-labelledby')).toBe('card-1-tab-0');
      expect(panels[1].getAttribute('aria-labelledby')).toBe('card-1-tab-1');
    });

    it('preserves existing tab and panel IDs and handles ArrowLeft/ArrowRight/Home/End while ignoring ArrowDown', () => {
      const { tablist, tabs, panels } = createTabList(['All', 'Gift Cards', 'Flowers'], true);
      tabs[1].disabled = true;

      AriaCompositeController.createCompositeController({
        container: tablist,
        mode: 'tablist',
        items: tabs,
        panels,
      });

      expect(tabs[0].id).toBe('custom-tab-0');
      expect(panels[0].id).toBe('custom-panel-0');
      expect(tabs[0].getAttribute('aria-controls')).toBe('custom-panel-0');
      expect(panels[0].getAttribute('aria-labelledby')).toBe('custom-tab-0');

      // ArrowDown is ignored in tablist mode
      const downEvt = dispatchKey(tabs[0], 'ArrowDown');
      expect(downEvt.defaultPrevented).toBe(false);
      expect(tabs[0].getAttribute('aria-selected')).toBe('true');

      // ArrowRight skips disabled Gift Cards tab (index 1) -> Flowers (index 2)
      dispatchKey(tabs[0], 'ArrowRight');
      expect(doc.activeElement).toBe(tabs[2]);
      expect(tabs[2].getAttribute('aria-selected')).toBe('true');
      expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);

      // Home -> All (index 0), End -> Flowers (index 2)
      dispatchKey(tabs[2], 'Home');
      expect(doc.activeElement).toBe(tabs[0]);
      dispatchKey(tabs[0], 'End');
      expect(doc.activeElement).toBe(tabs[2]);
    });

    it('supports external sync() and destroy() cleanup', () => {
      const { tablist, tabs, panels } = createTabList(['Quick Add', 'Import'], true);
      const onSelect = jest.fn();

      const ctrl = AriaCompositeController.createCompositeController({
        container: tablist,
        mode: 'tablist',
        items: tabs,
        panels,
        onSelect,
      });

      ctrl.sync(tabs[1]);
      expect(tabs[1].getAttribute('aria-selected')).toBe('true');
      expect(tabs[1].getAttribute('tabindex')).toBe('0');
      expect(tabs[0].getAttribute('tabindex')).toBe('-1');

      ctrl.destroy();
      onSelect.mockClear();
      dispatchKey(tabs[1], 'ArrowLeft');
      expect(onSelect).not.toHaveBeenCalled();
    });

    it('auto-generates unique ids when idPrefix is omitted and resolves panels via getPanel, dataset map, and aria-controls', () => {
      // 1. Auto IDs + dataset map
      const { tablist, tabs, panels } = createTabList(['Alpha', 'Beta'], false);
      const panelMap = { alpha: panels[0], beta: panels[1] };

      const ctrl = AriaCompositeController.createCompositeController({
        container: tablist,
        mode: 'tablist',
        items: tabs,
        panels: panelMap,
      });

      expect(tabs[0].id).toMatch(/^ag-tab-\d+$/);
      expect(panels[0].id).toMatch(/^ag-tabpanel-\d+$/);
      expect(tabs[0].getAttribute('aria-controls')).toBe(panels[0].id);
      expect(panels[1].getAttribute('aria-labelledby')).toBe(tabs[1].id);

      // Dynamic wirePanels(nextPanels) update
      const altPanel0 = doc.createElement('div');
      const altPanel1 = doc.createElement('div');
      ctrl.wirePanels([altPanel0, altPanel1]);
      expect(altPanel0.getAttribute('role')).toBe('tabpanel');
      expect(tabs[0].getAttribute('aria-controls')).toBe(altPanel0.id);

      // 2. getPanel callback
      const { tablist: tl2, tabs: tabs2, panels: panels2 } = createTabList(['One', 'Two'], false);
      AriaCompositeController.createCompositeController({
        container: tl2,
        mode: 'tablist',
        items: tabs2,
        getPanel: (_tab: any, idx: number) => panels2[idx],
      });
      expect(panels2[0].getAttribute('aria-labelledby')).toBe(tabs2[0].id);

      // 3. aria-controls resolution via document.getElementById and getRootNode().getElementById
      const tl3 = doc.createElement('div');
      const tabDoc = doc.createElement('button');
      tabDoc.setAttribute('aria-controls', 'doc-panel-id');
      const panelDoc = doc.createElement('div');
      panelDoc.id = 'doc-panel-id';
      doc.body.appendChild(panelDoc);

      const tabRoot = doc.createElement('button');
      tabRoot.setAttribute('aria-controls', 'shadow-panel-id');
      const shadowPanel = doc.createElement('div');
      shadowPanel.id = 'shadow-panel-id';
      (tabRoot as any).getRootNode = () => ({
        getElementById: (id: string) => (id === 'shadow-panel-id' ? shadowPanel : null),
      });

      tl3.appendChild(tabDoc);
      tl3.appendChild(tabRoot);
      doc.body.appendChild(tl3);

      AriaCompositeController.createCompositeController({
        container: tl3,
        mode: 'tablist',
        items: [tabDoc, tabRoot],
      });
      expect(panelDoc.getAttribute('role')).toBe('tabpanel');
      expect(panelDoc.getAttribute('aria-labelledby')).toBe(tabDoc.id);
      expect(shadowPanel.getAttribute('role')).toBe('tabpanel');
      expect(shadowPanel.getAttribute('aria-labelledby')).toBe(tabRoot.id);
    });
  });

  describe('edge cases and defensive branches', () => {
    it('returns null when container is missing and destroys prior controller on re-init', () => {
      expect(AriaCompositeController.createCompositeController(null)).toBeNull();
      expect(AriaCompositeController.createCompositeController({})).toBeNull();

      const { group, items } = createRadioGroup(['X', 'Y'], 0);
      const firstSelect = jest.fn();
      const secondSelect = jest.fn();

      AriaCompositeController.createCompositeController({
        container: group,
        mode: 'radiogroup',
        itemSelector: '.radio-item',
        onSelect: firstSelect,
      });

      AriaCompositeController.createCompositeController({
        container: group,
        mode: 'radiogroup',
        itemSelector: '.radio-item',
        onSelect: secondSelect,
      });

      items[1].click();
      expect(firstSelect).not.toHaveBeenCalled();
      expect(secondSelect).toHaveBeenCalledTimes(1);
    });

    it('assigns missing container/item roles, ariaLabel, and supports items function, array-like, and default role query', () => {
      const container = doc.createElement('div');
      const b0 = doc.createElement('button');
      const b1 = doc.createElement('button');
      container.appendChild(b0);
      container.appendChild(b1);
      doc.body.appendChild(container);

      // items as function returning array-like (non-Array)
      const arrayLike = { 0: b0, 1: b1, length: 2 };
      const ctrl = AriaCompositeController.createCompositeController({
        container,
        mode: 'radiogroup',
        ariaLabel: 'Gift Amount',
        activeClass: '',
        items: () => arrayLike,
      });

      expect(container.getAttribute('role')).toBe('radiogroup');
      expect(container.getAttribute('aria-label')).toBe('Gift Amount');
      expect(b0.getAttribute('role')).toBe('radio');
      expect(b1.getAttribute('role')).toBe('radio');
      expect(ctrl.getItems()).toEqual([b0, b1]);

      // Default role query fallback when neither items nor itemSelector is given
      const ctrl2 = AriaCompositeController.createCompositeController({
        container,
        mode: 'radiogroup',
      });
      expect(ctrl2.getItems()).toEqual([b0, b1]);
    });

    it('handles hidden/disabled states, custom isDisabled, getActiveItem, numeric select, nested target bubbling, and container keydown', () => {
      const container = doc.createElement('div');
      const b0 = doc.createElement('button');
      b0.className = 'radio-item hidden';
      const b1 = doc.createElement('button');
      b1.className = 'radio-item active';
      const b1Span = doc.createElement('span');
      b1Span.textContent = 'Nested';
      b1.appendChild(b1Span);
      const b2 = doc.createElement('button');
      b2.className = 'radio-item';
      b2.setAttribute('disabled', '');
      const b3 = doc.createElement('button');
      b3.className = 'radio-item';
      (b3 as any).hidden = true;
      const b4 = doc.createElement('button');
      b4.className = 'radio-item';
      container.appendChild(b0);
      container.appendChild(b1);
      container.appendChild(b2);
      container.appendChild(b3);
      container.appendChild(b4);
      doc.body.appendChild(container);

      const onSelect = jest.fn();
      const ctrl = AriaCompositeController.createCompositeController({
        container,
        mode: 'radiogroup',
        itemSelector: '.radio-item',
        onSelect,
      });

      // Active falls back to .active class (b1) when no aria-checked="true" is set
      expect(b1.getAttribute('aria-checked')).toBe('true');
      expect(ctrl.getEnabledItems()).toEqual([b1, b4]);

      // Click on nested span inside b1 resolves parent item b1
      b1Span.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(onSelect).toHaveBeenCalledWith(b1, 1, { trigger: 'click', key: null });

      // Keydown directly on container falls back to active item (b1 -> b4)
      dispatchKey(container, 'ArrowRight');
      expect(doc.activeElement).toBe(b4);

      // Programmatic select by index, out-of-range, and disabled item
      expect(ctrl.select(1)).toBe(b1);
      expect(ctrl.select(99)).toBeNull();
      expect(ctrl.select(b0)).toBeNull();
      expect(ctrl.select(doc.createElement('div'))).toBeNull();

      // Syncing a disabled item falls back focusable tabindex="0" to first enabled item (b1)
      ctrl.sync(b0);
      expect(b1.getAttribute('tabindex')).toBe('0');
      expect(b0.getAttribute('tabindex')).toBe('-1');

      // Custom isDisabled + getActiveItem + all-disabled guard
      const ctrlCustom = AriaCompositeController.createCompositeController({
        container,
        mode: 'radiogroup',
        itemSelector: '.radio-item',
        isDisabled: () => true,
        getActiveItem: (list: any[]) => list[4],
      });
      expect(ctrlCustom.getEnabledItems()).toEqual([]);
      dispatchKey(container, 'ArrowRight');
      expect(b4.getAttribute('aria-checked')).toBe('true');
    });
  });
});
