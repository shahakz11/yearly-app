import { setupMockEnvironment } from './helpers/domMock';

describe('Shared Accessibility Helpers (extension/shared/a11yHelpers.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let A11yHelpers: any;

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
    A11yHelpers = require('../../extension/shared/a11yHelpers.js');
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (globalThis as any).requestAnimationFrame;
    delete (globalThis as any).cancelAnimationFrame;
  });

  function buildTagToolbar(tagLabels: string[], hideAddBtn = false) {
    const tagsRow = env.document.createElement('div');
    tagsRow.className = 'popup-tags-row';

    const removeButtons = tagLabels.map((label) => {
      const chip = env.document.createElement('span');
      chip.className = 'popup-tag-chip';
      const btn = env.document.createElement('button');
      btn.className = 'popup-tag-remove';
      btn.setAttribute('aria-label', `Remove tag ${label}`);
      btn.focus = jest.fn(() => {
        (env.document as any).activeElement = btn;
      });
      chip.appendChild(btn);
      tagsRow.appendChild(chip);
      return btn;
    });

    const addTagBtn = env.document.createElement('button');
    addTagBtn.className = hideAddBtn ? 'popup-add-tag-btn hidden' : 'popup-add-tag-btn';
    addTagBtn.focus = jest.fn(() => {
      (env.document as any).activeElement = addTagBtn;
    });
    tagsRow.appendChild(addTagBtn);
    env.document.body.appendChild(tagsRow);

    return { tagsRow, removeButtons, addTagBtn };
  }

  describe('isElementFocusable', () => {
    it('rejects null, disabled, hidden, negative tabindex, and computedStyle-hidden controls', () => {
      expect(A11yHelpers.isElementFocusable(null)).toBe(false);
      expect(A11yHelpers.isElementFocusable({})).toBe(false);

      const visibleBtn = env.document.createElement('button');
      expect(A11yHelpers.isElementFocusable(visibleBtn)).toBe(true);

      const disabledBtn = env.document.createElement('button');
      disabledBtn.disabled = true;
      expect(A11yHelpers.isElementFocusable(disabledBtn)).toBe(false);

      const disabledAttrBtn = env.document.createElement('button');
      disabledAttrBtn.setAttribute('disabled', '');
      expect(A11yHelpers.isElementFocusable(disabledAttrBtn)).toBe(false);

      const hiddenPropBtn = env.document.createElement('button');
      (hiddenPropBtn as any).hidden = true;
      expect(A11yHelpers.isElementFocusable(hiddenPropBtn)).toBe(false);

      const hiddenAttrBtn = env.document.createElement('button');
      hiddenAttrBtn.setAttribute('hidden', '');
      expect(A11yHelpers.isElementFocusable(hiddenAttrBtn)).toBe(false);

      const ariaHiddenBtn = env.document.createElement('button');
      ariaHiddenBtn.setAttribute('aria-hidden', 'true');
      expect(A11yHelpers.isElementFocusable(ariaHiddenBtn)).toBe(false);

      const negTabBtn = env.document.createElement('button');
      negTabBtn.setAttribute('tabindex', '-1');
      expect(A11yHelpers.isElementFocusable(negTabBtn)).toBe(false);

      const hiddenClassBtn = env.document.createElement('button');
      hiddenClassBtn.classList.add('hidden');
      expect(A11yHelpers.isElementFocusable(hiddenClassBtn)).toBe(false);

      const styleHiddenBtn = env.document.createElement('button');
      styleHiddenBtn.style.display = 'none';
      expect(A11yHelpers.isElementFocusable(styleHiddenBtn)).toBe(false);

      const computedHiddenBtn = env.document.createElement('button');
      computedHiddenBtn.id = 'computed-hidden';
      const origGetComputedStyle = (globalThis as any).window.getComputedStyle;
      (globalThis as any).window.getComputedStyle = (node: any) =>
        node === computedHiddenBtn
          ? { display: 'none', visibility: 'visible' }
          : { display: 'block', visibility: 'visible' };
      expect(A11yHelpers.isElementFocusable(computedHiddenBtn)).toBe(false);
      (globalThis as any).window.getComputedStyle = origGetComputedStyle;
    });
  });

  describe('restoreTagFocus / resolveTagFocusTarget', () => {
    it('focuses the next remaining tag remove button at the same index after removing a middle tag', () => {
      const { tagsRow, removeButtons, addTagBtn } = buildTagToolbar(['Peonies', 'Coffee']);

      const target = A11yHelpers.restoreTagFocus({
        action: 'remove',
        container: tagsRow,
        removeButtonSelector: '.popup-tag-remove',
        removedIndex: 1,
        addButton: addTagBtn,
      });

      expect(target).toBe(removeButtons[1]);
      expect(removeButtons[1].focus).toHaveBeenCalledTimes(1);
    });

    it('focuses the previous tag remove button when removing the last tag in the list', () => {
      const { tagsRow, removeButtons, addTagBtn } = buildTagToolbar(['Peonies', 'Coffee']);

      const target = A11yHelpers.restoreTagFocus({
        action: 'remove',
        container: tagsRow,
        removeButtonSelector: '.popup-tag-remove',
        removedIndex: 2,
        addButton: addTagBtn,
      });

      expect(target).toBe(removeButtons[1]);
      expect(removeButtons[1].focus).toHaveBeenCalledTimes(1);
    });

    it('focuses the Add Tag button when no tags remain after removal', () => {
      const { tagsRow, addTagBtn } = buildTagToolbar([]);

      const target = A11yHelpers.restoreTagFocus({
        action: 'remove',
        container: tagsRow,
        removeButtonSelector: '.popup-tag-remove',
        removedIndex: 0,
        addButton: addTagBtn,
      });

      expect(target).toBe(addTagBtn);
      expect(addTagBtn.focus).toHaveBeenCalledTimes(1);
    });

    it('focuses the Add Tag button on tag input dismissal when Add Tag is visible', () => {
      const { tagsRow, addTagBtn } = buildTagToolbar(['Peonies', 'Coffee'], false);

      const target = A11yHelpers.restoreTagFocus({
        action: 'dismiss',
        container: tagsRow,
        removeButtonSelector: '.popup-tag-remove',
        addButton: addTagBtn,
      });

      expect(target).toBe(addTagBtn);
      expect(addTagBtn.focus).toHaveBeenCalledTimes(1);
    });

    it('focuses the last tag remove button on dismissal when max tags hides Add Tag', () => {
      const { tagsRow, removeButtons, addTagBtn } = buildTagToolbar(
        ['Peonies', 'Coffee', 'Jazz'],
        true
      );

      const target = A11yHelpers.restoreTagFocus({
        action: 'dismiss',
        container: tagsRow,
        removeButtonSelector: '.popup-tag-remove',
        addButton: addTagBtn,
      });

      expect(target).toBe(removeButtons[2]);
      expect(removeButtons[2].focus).toHaveBeenCalledTimes(1);
    });

    it('returns null safely when options or focusable targets are missing', () => {
      expect(A11yHelpers.resolveTagFocusTarget(null)).toBeNull();
      const { tagsRow, addTagBtn } = buildTagToolbar([], true);
      expect(
        A11yHelpers.restoreTagFocus({
          action: 'dismiss',
          container: tagsRow,
          removeButtonSelector: '.popup-tag-remove',
          addButton: addTagBtn,
        })
      ).toBeNull();
    });
  });

  describe('ensureLiveRegion & announcePolite', () => {
    it('creates and reuses a single polite status live region with required ARIA attributes', () => {
      const first = A11yHelpers.ensureLiveRegion({ className: 'sr-only' });
      const second = A11yHelpers.ensureLiveRegion({ className: 'sr-only' });

      expect(first).toBeTruthy();
      expect(second).toBe(first);
      expect(first.id).toBe(A11yHelpers.DEFAULT_LIVE_REGION_ID);
      expect(first.className).toBe('sr-only');
      expect(first.getAttribute('role')).toBe('status');
      expect(first.getAttribute('aria-live')).toBe('polite');
      expect(first.getAttribute('aria-atomic')).toBe('true');
    });

    it('supports custom container and id for Shadow DOM / modal isolation', () => {
      const dialog = env.document.createElement('dialog');
      env.document.body.appendChild(dialog);

      const modalRegion = A11yHelpers.ensureLiveRegion({
        container: dialog,
        id: 'autogifter-modal-a11y-live-region',
        className: 'autogifter-sr-only',
      });

      expect(modalRegion).toBeTruthy();
      expect(modalRegion.parentNode).toBe(dialog);
      expect(modalRegion.className).toBe('autogifter-sr-only');
      expect(modalRegion.getAttribute('role')).toBe('status');
      expect(modalRegion.getAttribute('aria-live')).toBe('polite');
      expect(modalRegion.getAttribute('aria-atomic')).toBe('true');
    });

    it('clears text synchronously and writes on the next animation frame so identical messages re-announce', () => {
      const rafCallbacks: Array<() => void> = [];
      (globalThis as any).requestAnimationFrame = jest.fn((cb: () => void) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      (globalThis as any).cancelAnimationFrame = jest.fn();

      expect(A11yHelpers.announcePolite('Greeting copied to clipboard')).toBe(true);
      const region = env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID)!;
      expect(region.textContent).toBe('');

      rafCallbacks.shift()!();
      expect(region.textContent).toBe('Greeting copied to clipboard');

      // Second identical announcement clears first, then re-populates on next frame
      expect(A11yHelpers.announcePolite('Greeting copied to clipboard')).toBe(true);
      expect(region.textContent).toBe('');

      rafCallbacks.shift()!();
      expect(region.textContent).toBe('Greeting copied to clipboard');
    });

    it('cancels a pending animation frame when a newer announcement supersedes it', () => {
      const rafCallbacks = new Map<number, () => void>();
      let nextId = 1;
      (globalThis as any).requestAnimationFrame = jest.fn((cb: () => void) => {
        const id = nextId++;
        rafCallbacks.set(id, cb);
        return id;
      });
      (globalThis as any).cancelAnimationFrame = jest.fn((id: number) => {
        rafCallbacks.delete(id);
      });

      A11yHelpers.announcePolite('First message');
      A11yHelpers.announcePolite('Second message');

      expect((globalThis as any).cancelAnimationFrame).toHaveBeenCalledWith(1);
      expect(rafCallbacks.size).toBe(1);
      const [, remainingCb] = Array.from(rafCallbacks.entries())[0];
      remainingCb();

      const region = env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID)!;
      expect(region.textContent).toBe('Second message');
    });

    it('falls back to setTimeout when requestAnimationFrame is unavailable and ignores empty messages', () => {
      jest.useFakeTimers();
      expect(A11yHelpers.announcePolite('   ')).toBe(false);
      expect(A11yHelpers.announcePolite(null)).toBe(false);

      expect(A11yHelpers.announcePolite('Showing 2 matching celebrations')).toBe(true);
      const region = env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID)!;
      expect(region.textContent).toBe('');

      jest.advanceTimersByTime(0);
      expect(region.textContent).toBe('Showing 2 matching celebrations');
    });
  });

  describe('createDebouncedAnnouncer', () => {
    it('debounces rapid announcements and emits only the latest message after the delay', () => {
      jest.useFakeTimers();
      const announcer = A11yHelpers.createDebouncedAnnouncer({
        className: 'sr-only',
        debounceMs: 250,
      });

      announcer.announce('Showing 5 matching celebrations');
      jest.advanceTimersByTime(100);
      announcer.announce('Showing 2 matching celebrations');
      jest.advanceTimersByTime(100);
      announcer.announce('Showing 1 matching celebration');

      // Nothing announced yet before debounce completes
      const regionBefore = env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID);
      expect(regionBefore).toBeNull();

      jest.advanceTimersByTime(250);
      jest.advanceTimersByTime(20);

      const regionAfter = env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID)!;
      expect(regionAfter.textContent).toBe('Showing 1 matching celebration');
    });

    it('supports announceNow, cancel, and flush', () => {
      jest.useFakeTimers();
      const announcer = A11yHelpers.createDebouncedAnnouncer({
        className: 'sr-only',
        debounceMs: 300,
      });

      announcer.announce('Pending search count');
      announcer.cancel();
      jest.advanceTimersByTime(400);
      expect(env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID)).toBeNull();

      announcer.announce('Flushed count');
      expect(announcer.flush()).toBe(true);
      jest.advanceTimersByTime(20);
      expect(env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID)!.textContent).toBe(
        'Flushed count'
      );

      announcer.announce('Stale search count');
      announcer.announceNow('Immediate filter count');
      jest.advanceTimersByTime(20);
      expect(env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID)!.textContent).toBe(
        'Immediate filter count'
      );

      // Ensure stale debounced timer was canceled
      jest.advanceTimersByTime(400);
      expect(env.document.getElementById(A11yHelpers.DEFAULT_LIVE_REGION_ID)!.textContent).toBe(
        'Immediate filter count'
      );
    });
  });

  describe('buildLabelInName', () => {
    it('formats visible label followed by context suffix with colon separator', () => {
      expect(A11yHelpers.buildLabelInName('Edit Event', "Sarah's Birthday")).toBe(
        "Edit Event: Sarah's Birthday"
      );
      expect(A11yHelpers.buildLabelInName('Delete Copy', 'Alex Reminder')).toBe(
        'Delete Copy: Alex Reminder'
      );
      expect(
        A11yHelpers.buildLabelInName('Open in Calendar', "Sarah's Birthday (Google Calendar)")
      ).toBe("Open in Calendar: Sarah's Birthday (Google Calendar)");
    });

    it('trims and collapses whitespace and strips leading decorative symbols', () => {
      expect(A11yHelpers.buildLabelInName('  ✎   Edit   Event  ', "  Sarah's   Birthday  ")).toBe(
        "Edit Event: Sarah's Birthday"
      );
      expect(A11yHelpers.buildLabelInName('🗑 Delete Event', "Mom's Birthday")).toBe(
        "Delete Event: Mom's Birthday"
      );
      expect(
        A11yHelpers.buildLabelInName('↗ Open in Calendar', "Mom's Birthday (Google Calendar)")
      ).toBe("Open in Calendar: Mom's Birthday (Google Calendar)");
      expect(A11yHelpers.buildLabelInName('📅 Create Editable Copy', 'Team Party')).toBe(
        'Create Editable Copy: Team Party'
      );
    });

    it('avoids duplicate colons when visible label ends with a colon', () => {
      expect(
        A11yHelpers.buildLabelInName('Sending to:', 'recipient delivery ZIP or postal code for Sam')
      ).toBe('Sending to: recipient delivery ZIP or postal code for Sam');
    });

    it('falls back cleanly when suffix or visible label is missing or empty', () => {
      expect(A11yHelpers.buildLabelInName('✎ Edit Event')).toBe('Edit Event');
      expect(A11yHelpers.buildLabelInName('Delete Event', '')).toBe('Delete Event');
      expect(A11yHelpers.buildLabelInName('Delete Event', '   ')).toBe('Delete Event');
      expect(A11yHelpers.buildLabelInName('Delete Event', null)).toBe('Delete Event');
      expect(A11yHelpers.buildLabelInName('   ', 'Fallback Context')).toBe('Fallback Context');
      expect(A11yHelpers.buildLabelInName('✎ 🗑', 'Fallback Context')).toBe('Fallback Context');
      expect(A11yHelpers.buildLabelInName(null, undefined)).toBe('');
    });
  });

  describe('restoreFocusAfterRender', () => {
    it('focuses the first focusable candidate in document order and skips hidden, disabled, and detached nodes', () => {
      const hiddenBtn = env.document.createElement('button');
      hiddenBtn.className = 'candidate-hidden hidden';
      hiddenBtn.focus = jest.fn();

      const disabledBtn = env.document.createElement('button');
      disabledBtn.className = 'candidate-disabled';
      disabledBtn.disabled = true;
      disabledBtn.focus = jest.fn();

      const detachedBtn = env.document.createElement('button');
      detachedBtn.className = 'candidate-detached';
      (detachedBtn as any).isConnected = false;
      detachedBtn.focus = jest.fn();

      const validBtn = env.document.createElement('button');
      validBtn.className = 'candidate-valid';
      validBtn.focus = jest.fn(() => {
        (env.document as any).activeElement = validBtn;
      });

      const fallbackBtn = env.document.createElement('button');
      fallbackBtn.className = 'candidate-fallback';
      fallbackBtn.focus = jest.fn();

      env.document.body.appendChild(hiddenBtn);
      env.document.body.appendChild(disabledBtn);
      env.document.body.appendChild(validBtn);
      env.document.body.appendChild(fallbackBtn);

      const focused = A11yHelpers.restoreFocusAfterRender({
        rootNode: env.document,
        candidates: [
          '.does-not-exist',
          '.candidate-hidden',
          '.candidate-disabled',
          detachedBtn,
          () => '.candidate-valid',
        ],
        fallback: fallbackBtn,
      });

      expect(focused).toBe(validBtn);
      expect(validBtn.focus).toHaveBeenCalledTimes(1);
      expect(hiddenBtn.focus).not.toHaveBeenCalled();
      expect(disabledBtn.focus).not.toHaveBeenCalled();
      expect(detachedBtn.focus).not.toHaveBeenCalled();
      expect(fallbackBtn.focus).not.toHaveBeenCalled();
    });

    it('falls back to the fallback selector or element when no candidate is focusable', () => {
      const fallbackBtn = env.document.createElement('button');
      fallbackBtn.id = 'fallback-control';
      fallbackBtn.focus = jest.fn();
      env.document.body.appendChild(fallbackBtn);

      const focused = A11yHelpers.restoreFocusAfterRender({
        rootNode: env.document,
        candidates: ['.missing-a', '[[[invalid-selector'],
        fallback: '#fallback-control',
        preventScroll: true,
      });

      expect(focused).toBe(fallbackBtn);
      expect(fallbackBtn.focus).toHaveBeenCalledWith({ preventScroll: true });
    });

    it('queries ShadowRoot candidates without leaking into light document', () => {
      const lightBtn = env.document.createElement('button');
      lightBtn.className = 'modal-pill';
      lightBtn.focus = jest.fn();
      env.document.body.appendChild(lightBtn);

      const host = env.document.createElement('div');
      env.document.body.appendChild(host);
      const shadowRoot = host.attachShadow({ mode: 'open' });

      const shadowPill = env.document.createElement('button');
      shadowPill.className = 'modal-pill';
      shadowPill.focus = jest.fn(() => {
        (shadowRoot as any).activeElement = shadowPill;
      });
      shadowRoot.appendChild(shadowPill);

      const focused = A11yHelpers.restoreFocusAfterRender({
        rootNode: shadowRoot,
        candidates: ['.modal-pill'],
        fallback: lightBtn,
      });

      expect(focused).toBe(shadowPill);
      expect(shadowPill.focus).toHaveBeenCalledTimes(1);
      expect(lightBtn.focus).not.toHaveBeenCalled();

      // Missing selector inside ShadowRoot must not match light DOM elements
      const onlyLightBtn = env.document.createElement('button');
      onlyLightBtn.className = 'light-only';
      onlyLightBtn.focus = jest.fn();
      env.document.body.appendChild(onlyLightBtn);

      const noneFocused = A11yHelpers.restoreFocusAfterRender({
        rootNode: shadowRoot,
        candidates: ['.light-only'],
      });
      expect(noneFocused).toBeNull();
      expect(onlyLightBtn.focus).not.toHaveBeenCalled();
    });

    it('returns null safely for invalid options or when no target is focusable', () => {
      expect(A11yHelpers.restoreFocusAfterRender(null)).toBeNull();
      expect(A11yHelpers.restoreFocusAfterRender({ candidates: [] })).toBeNull();
    });
  });

  describe('setFieldValidationError & clearFieldValidationError', () => {
    it('assigns a stable error ID, links aria-invalid and aria-describedby, reveals error, and focuses input', () => {
      const input = env.document.createElement('input');
      input.id = 'edit-recipient-name';
      input.setAttribute('aria-describedby', 'recipient-hint');
      input.focus = jest.fn(() => {
        (env.document as any).activeElement = input;
      });

      const errorEl = env.document.createElement('div');
      errorEl.className = 'inline-edit-feedback hidden';

      env.document.body.appendChild(input);
      env.document.body.appendChild(errorEl);

      const res = A11yHelpers.setFieldValidationError(
        input,
        errorEl,
        'Recipient name is required.'
      );

      expect(res.errorId).toBe('edit-recipient-name-error');
      expect(res.focusedEl).toBe(input);
      expect(errorEl.id).toBe('edit-recipient-name-error');
      expect(errorEl.getAttribute('role')).toBe('alert');
      expect(errorEl.textContent).toBe('Recipient name is required.');
      expect(errorEl.classList.contains('hidden')).toBe(false);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toBe(
        'recipient-hint edit-recipient-name-error'
      );
      expect(input.focus).toHaveBeenCalledTimes(1);

      // Clearing removes aria-invalid and only the error ID, preserving recipient-hint
      A11yHelpers.clearFieldValidationError(input, errorEl);
      expect(input.getAttribute('aria-invalid')).toBeNull();
      expect(input.getAttribute('aria-describedby')).toBe('recipient-hint');
      expect(errorEl.textContent).toBe('');
      expect(errorEl.classList.contains('hidden')).toBe(true);
    });

    it('supports custom errorId, Shadow DOM hiddenClass, focus: false, and full aria-describedby cleanup', () => {
      const selectEl = env.document.createElement('select');
      selectEl.focus = jest.fn();

      const errBox = env.document.createElement('div');
      errBox.className = 'autogifter-modal-edit-error autogifter-panel-hidden';

      A11yHelpers.setFieldValidationError(selectEl, errBox, 'Invalid calendar date.', {
        errorId: 'autogifter-modal-edit-error',
        hiddenClass: 'autogifter-panel-hidden',
        focus: false,
      });

      expect(errBox.id).toBe('autogifter-modal-edit-error');
      expect(errBox.classList.contains('autogifter-panel-hidden')).toBe(false);
      expect(selectEl.getAttribute('aria-invalid')).toBe('true');
      expect(selectEl.getAttribute('aria-describedby')).toBe('autogifter-modal-edit-error');
      expect(selectEl.focus).not.toHaveBeenCalled();

      A11yHelpers.clearFieldValidationError(selectEl, errBox, {
        hiddenClass: 'autogifter-panel-hidden',
      });

      expect(selectEl.getAttribute('aria-invalid')).toBeNull();
      expect(selectEl.getAttribute('aria-describedby')).toBeNull();
      expect(errBox.classList.contains('autogifter-panel-hidden')).toBe(true);
    });
  });
});
