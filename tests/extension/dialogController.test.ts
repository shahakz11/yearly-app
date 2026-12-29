import { setupMockEnvironment, MockElement, MockEvent } from './helpers/domMock';

describe('Chrome Extension Accessible Dialog Controller (extension/content/dialogController.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let DialogController: any;

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
    DialogController = require('../../extension/content/dialogController.js');
  });

  afterEach(() => {
    if (DialogController) DialogController.closeActiveDialog();
  });

  function createDialogWithButtons() {
    const trigger = env.document.createElement('button');
    trigger.id = 'trigger-btn';
    (trigger as any).isConnected = true;
    env.document.body.appendChild(trigger);

    const dialog = env.document.createElement('dialog');
    dialog.id = 'test-dialog';

    const btn1 = env.document.createElement('button');
    btn1.id = 'btn-1';
    const btn2 = env.document.createElement('button');
    btn2.id = 'btn-2';
    const btn3 = env.document.createElement('button');
    btn3.id = 'btn-3';

    dialog.appendChild(btn1);
    dialog.appendChild(btn2);
    dialog.appendChild(btn3);
    env.document.body.appendChild(dialog);

    return { trigger, dialog, btn1, btn2, btn3 };
  }

  it('filters out hidden, disabled, negative tabindex, and computedStyle-hidden elements in getFocusableElements', () => {
    expect(DialogController.getFocusableElements(null)).toEqual([]);
    expect(DialogController.getFocusableElements({})).toEqual([]);

    const container = env.document.createElement('div');
    const visibleBtn = env.document.createElement('button');
    visibleBtn.id = 'visible-btn';

    const disabledBtn = env.document.createElement('button');
    (disabledBtn as any).disabled = true;

    const disabledAttrBtn = env.document.createElement('button');
    disabledAttrBtn.setAttribute('disabled', '');

    const negTabBtn = env.document.createElement('button');
    negTabBtn.setAttribute('tabindex', '-1');

    const hiddenPropBtn = env.document.createElement('button');
    (hiddenPropBtn as any).hidden = true;

    const hiddenAttrBtn = env.document.createElement('button');
    hiddenAttrBtn.setAttribute('hidden', '');

    const ariaHiddenBtn = env.document.createElement('button');
    ariaHiddenBtn.setAttribute('aria-hidden', 'true');

    const panelHiddenWrapper = env.document.createElement('div');
    panelHiddenWrapper.classList.add('autogifter-panel-hidden');
    const nestedInHiddenPanel = env.document.createElement('button');
    panelHiddenWrapper.appendChild(nestedInHiddenPanel);

    const styleHiddenBtn = env.document.createElement('button');
    styleHiddenBtn.style.display = 'none';

    const computedHiddenBtn = env.document.createElement('button');
    computedHiddenBtn.id = 'computed-hidden';

    [
      visibleBtn,
      disabledBtn,
      disabledAttrBtn,
      negTabBtn,
      hiddenPropBtn,
      hiddenAttrBtn,
      ariaHiddenBtn,
      panelHiddenWrapper,
      styleHiddenBtn,
      computedHiddenBtn,
    ].forEach((el) => container.appendChild(el));

    (env.window as any).getComputedStyle = (node: MockElement) => ({
      display: node.id === 'computed-hidden' ? 'none' : 'block',
      visibility: 'visible',
    });

    const focusables = DialogController.getFocusableElements(container);
    expect(focusables).toHaveLength(1);
    expect(focusables[0].id).toBe('visible-btn');
  });

  it('opens natively, moves initialFocus via selector, cycles Tab/Shift+Tab, and restores trigger focus on close', () => {
    const { trigger, dialog, btn1, btn2, btn3 } = createDialogWithButtons();
    const onClose = jest.fn();

    const ctrl = DialogController.createDialogController(dialog, {
      triggerElement: trigger,
      initialFocus: '#btn-2',
      onClose,
    });

    expect(ctrl.open()).toBe(ctrl);
    // Calling open() twice is a no-op
    expect(ctrl.open()).toBe(ctrl);
    expect(ctrl.isOpen()).toBe(true);
    expect(ctrl.isUsingFallback()).toBe(false);
    expect(DialogController.getActiveController()).toBe(ctrl);
    expect(env.document.activeElement).toBe(btn2);

    // Tab forward from btn2 -> btn3 -> wrap to btn1
    dialog.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(env.document.activeElement).toBe(btn3);

    dialog.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(env.document.activeElement).toBe(btn1);

    // Shift+Tab reverse wrap from btn1 -> btn3 -> btn2
    dialog.dispatchEvent(new MockEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    expect(env.document.activeElement).toBe(btn3);

    dialog.dispatchEvent(new MockEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    expect(env.document.activeElement).toBe(btn2);

    // Close via closeActiveDialog restores focus to triggerElement
    expect(DialogController.closeActiveDialog()).toBe(true);
    expect(DialogController.closeActiveDialog()).toBe(false);
    expect(ctrl.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(env.document.activeElement).toBe(trigger);
  });

  it('falls back gracefully when showModal() is missing or throws and when close() throws', () => {
    const { dialog } = createDialogWithButtons();
    (dialog as any).showModal = () => {
      throw new Error('showModal unsupported');
    };

    const ctrl = DialogController.createDialogController(dialog);
    ctrl.open();
    expect(ctrl.isUsingFallback()).toBe(true);
    expect(dialog.getAttribute('data-autogifter-fallback')).toBe('true');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    ctrl.close();
    expect(dialog.getAttribute('data-autogifter-fallback')).toBeNull();
    expect(dialog.open).toBe(false);

    // Also test native open where dialog.close() throws
    const dialog2 = env.document.createElement('dialog');
    env.document.body.appendChild(dialog2);
    (dialog2 as any).close = () => {
      throw new Error('close failed');
    };
    const ctrl2 = DialogController.createDialogController(dialog2);
    ctrl2.open();
    expect(ctrl2.isUsingFallback()).toBe(false);
    // Empty focusables should assign tabindex="-1" and focus dialog itself
    expect(dialog2.getAttribute('tabindex')).toBe('-1');
    expect(env.document.activeElement).toBe(dialog2);

    // Tab with zero focusables keeps focus on dialog
    const tabEvt = new MockEvent('keydown', { key: 'Tab', bubbles: true });
    dialog2.dispatchEvent(tabEvt);
    expect(tabEvt.defaultPrevented).toBe(true);
    expect(env.document.activeElement).toBe(dialog2);

    ctrl2.close();
    expect(dialog2.open).toBe(false);
  });

  it('handles Escape, cancel, backdrop click, native close, and document Tab when focus leaves dialog', () => {
    const { dialog, btn1 } = createDialogWithButtons();
    const outsideBtn = env.document.createElement('button');
    outsideBtn.id = 'outside-btn';
    env.document.body.appendChild(outsideBtn);

    const ctrl = DialogController.createDialogController(dialog);
    ctrl.open();

    // Clicking a child inside dialog does NOT close
    btn1.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ctrl.isOpen()).toBe(true);

    // Document Tab when activeElement is outside dialog pulls focus back in (also test parentNode walk fallback)
    const origContains = (dialog as any).contains;
    (dialog as any).contains = undefined;
    outsideBtn.focus();
    env.document.dispatchEvent(new MockEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(env.document.activeElement).toBe(btn1);
    (dialog as any).contains = origContains;

    // Backdrop click (target === dialog) closes
    dialog.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ctrl.isOpen()).toBe(false);

    // Re-open and close via cancel event
    const ctrlCancel = DialogController.createDialogController(dialog);
    ctrlCancel.open();
    dialog.dispatchEvent(new MockEvent('cancel', { bubbles: true }));
    expect(ctrlCancel.isOpen()).toBe(false);

    // Re-open and close via document Escape
    const ctrlEsc = DialogController.createDialogController(dialog);
    ctrlEsc.open();
    env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(ctrlEsc.isOpen()).toBe(false);

    // Re-open and close via native close event
    const ctrlNativeClose = DialogController.createDialogController(dialog);
    ctrlNativeClose.open();
    dialog.dispatchEvent(new MockEvent('close', { bubbles: true }));
    expect(ctrlNativeClose.isOpen()).toBe(false);
  });
});
