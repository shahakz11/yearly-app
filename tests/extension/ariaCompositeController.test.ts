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
  });
});
