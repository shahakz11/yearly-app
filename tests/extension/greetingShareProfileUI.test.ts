import { setupMockEnvironment, MockEvent } from './helpers/domMock';

describe('Shared Greeting, Share & Profile UI (extension/shared/greetingShareProfileUI.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let core: any;
  let sharedUi: any;

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
    core = require('../../extension/core/CoreEngine.js');
    delete require.cache[require.resolve('../../extension/shared/greetingShareProfileUI.js')];
    sharedUi = require('../../extension/shared/greetingShareProfileUI.js');
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (global as any).navigator;
  });

  it('builds occasion-specific email subjects identically for both surfaces', () => {
    expect(sharedUi.buildEmailSubject('sympathy', 'Sarah')).toBe('Thinking of you, Sarah');
    expect(sharedUi.buildEmailSubject('get_well', 'Sarah')).toBe('Get Well Soon, Sarah');
    expect(sharedUi.buildEmailSubject('thank_you', 'Sarah')).toBe('Thank You, Sarah!');
    expect(sharedUi.buildEmailSubject('memorial_day', 'Sarah')).toBe('Memorial Day Wishes, Sarah');
    expect(sharedUi.buildEmailSubject('anniversary', 'Sarah')).toBe('Happy Anniversary, Sarah!');
    expect(sharedUi.buildEmailSubject('birthday', 'Sarah')).toBe('Happy Birthday, Sarah!');
    expect(sharedUi.buildEmailSubject('general', 'Sarah')).toBe('Happy Celebration, Sarah!');
    expect(sharedUi.buildEmailSubject('', 'Sarah')).toBe('Happy Celebration, Sarah!');
    expect(sharedUi.buildEmailSubject(undefined, 'Sarah')).toBe('Happy Celebration, Sarah!');
  });

  it('supports tone selection, relationship change, and regenerate cycling with profile persistence', () => {
    const persisted: any[] = [];
    const ui = sharedUi.createGreetingShareProfileUI({
      core,
      recipientName: 'Sarah',
      recipientKey: 'sarah',
      celebrationType: 'birthday',
      onPersistProfile: (payload: any, onSaved: () => void) => {
        persisted.push(payload);
        onSaved();
      },
    });

    const toneButtons = ui.elements.tonePillsGroup.querySelectorAll('button');
    expect(toneButtons.length).toBe(3);
    expect(toneButtons[0].getAttribute('aria-pressed')).toBe('true');

    // Select 'fun' tone
    toneButtons[1].dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(toneButtons[1].classList.contains('active')).toBe(true);
    expect(toneButtons[1].getAttribute('aria-pressed')).toBe('true');
    expect(toneButtons[0].getAttribute('aria-pressed')).toBe('false');
    expect(persisted[persisted.length - 1].tone).toBe('fun');
    expect(ui.elements.notesSavedBadge.classList.contains('hidden')).toBe(false);

    // Regenerate cycles fun -> formal -> warm
    ui.elements.regenerateBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.getProfileState().tone).toBe('formal');
    expect(toneButtons[2].getAttribute('aria-pressed')).toBe('true');

    ui.elements.regenerateBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.getProfileState().tone).toBe('warm');
    expect(toneButtons[0].getAttribute('aria-pressed')).toBe('true');

    // Change relationship
    ui.elements.relationshipSelect.value = 'colleague';
    ui.elements.relationshipSelect.dispatchEvent(new MockEvent('change', { bubbles: true }));
    expect(ui.getProfileState().relationship).toBe('colleague');
    expect(persisted[persisted.length - 1].relationship).toBe('colleague');
  });

  it('sanitizes claim links, toggles include-gift-link, and falls back gracefully without core.resolveShareState', () => {
    const ui = sharedUi.createGreetingShareProfileUI({
      core,
      recipientName: 'Sarah',
      recipientKey: 'sarah',
      celebrationType: 'birthday',
      buildShareStateParams: (ctx: any) => ({
        greeting: ctx.greeting,
        subject: ctx.subject,
        region: 'US',
        activeTab: 'all',
        includeGiftLink: ctx.includeGiftLink,
        claimUrl: ctx.claimUrl,
        surface: 'ext_modal',
        partnerSurface: 'ext_modal',
        occasion: 'birthday',
        recipientName: 'Sarah',
      }),
    });

    // Initially greeting-only (no claim link pasted)
    expect(ui.elements.includeGiftCheckbox.disabled).toBe(true);
    expect(ui.elements.shareStatusBadge.classList.contains('greeting-only')).toBe(true);

    // Invalid claim link shows error state
    ui.elements.claimLinkInput.value = 'javascript:alert(1)';
    ui.elements.claimLinkInput.dispatchEvent(new MockEvent('input'));
    expect(ui.elements.shareHint.classList.contains('error')).toBe(true);
    expect(ui.elements.includeGiftCheckbox.disabled).toBe(true);

    // Valid HTTPS claim link enables checkbox and includes link
    ui.elements.claimLinkInput.value = 'https://gifts.example.com/claim/abc123';
    ui.elements.claimLinkInput.dispatchEvent(new MockEvent('input'));
    expect(ui.elements.shareHint.classList.contains('error')).toBe(false);
    expect(ui.elements.includeGiftCheckbox.disabled).toBe(false);
    expect(ui.elements.includeGiftCheckbox.checked).toBe(true);
    expect(decodeURIComponent(ui.elements.whatsappLink.getAttribute('href') || '')).toContain(
      'https://gifts.example.com/claim/abc123'
    );

    // Uncheck includeGiftCheckbox -> switches back to greeting-only
    ui.elements.includeGiftCheckbox.checked = false;
    ui.elements.includeGiftCheckbox.dispatchEvent(new MockEvent('change'));
    expect(decodeURIComponent(ui.elements.whatsappLink.getAttribute('href') || '')).not.toContain(
      'https://gifts.example.com/claim/abc123'
    );

    // Fallback when core is null
    const fallbackUi = sharedUi.createGreetingShareProfileUI({
      core: null,
      recipientName: 'Alex',
      recipientKey: 'alex',
      celebrationType: 'anniversary',
    });
    expect(fallbackUi.elements.shareStatusBadge.textContent).toBe('Greeting only');
    expect(fallbackUi.elements.emailLink.getAttribute('href')).toContain(
      encodeURIComponent('Happy Anniversary, Alex!')
    );
  });

  it('handles clipboard copy success with 1500 ms reset timer, custom icon renderer, and copy failures', async () => {
    jest.useFakeTimers();
    const writeText = jest.fn().mockResolvedValue(undefined);
    (global as any).navigator = { clipboard: { writeText } };
    const announcements: string[] = [];

    const renderIconText = (el: any, icon: string, label: string) => {
      el.textContent = `[${icon}] ${label}`;
    };

    const ui = sharedUi.createGreetingShareProfileUI({
      core,
      recipientName: 'Sarah',
      recipientKey: 'sarah',
      celebrationType: 'birthday',
      renderIconText,
      onCopyAnnounce: (msg: string) => announcements.push(msg),
    });

    expect(ui.elements.copyBtn.textContent).toBe('[📋] Copy');

    ui.elements.copyBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(ui.elements.copyBtn.textContent).toBe('[✓] Copied!');
    expect(ui.elements.copyBtn.classList.contains('copied')).toBe(true);
    expect(announcements).toEqual(['Greeting copied to clipboard']);

    jest.advanceTimersByTime(1499);
    expect(ui.elements.copyBtn.classList.contains('copied')).toBe(true);

    jest.advanceTimersByTime(1);
    expect(ui.elements.copyBtn.textContent).toBe('[📋] Copy');
    expect(ui.elements.copyBtn.classList.contains('copied')).toBe(false);

    // Rejected clipboard write shows error hint
    writeText.mockRejectedValueOnce(new Error('denied'));
    ui.elements.copyBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(ui.elements.shareHint.textContent).toBe(
      'Could not copy — copy manually from the box above'
    );
    expect(ui.elements.shareHint.classList.contains('error')).toBe(true);

    // Missing navigator.clipboard shows error hint
    (global as any).navigator = {};
    ui.elements.copyBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.elements.shareHint.classList.contains('error')).toBe(true);
  });

  it('normalizes tags, rejects case-insensitive duplicates, enforces max limit, and restores focus on removal', () => {
    const persisted: any[] = [];
    const focusCalls: any[] = [];
    const ui = sharedUi.createGreetingShareProfileUI({
      core,
      recipientName: 'Sarah',
      recipientKey: 'sarah',
      celebrationType: 'birthday',
      maxProfileTags: 2,
      onPersistProfile: (payload: any, onSaved: () => void) => {
        persisted.push(payload);
        onSaved();
      },
      getA11yHelpers: () => ({
        restoreTagFocus: (args: any) => focusCalls.push(args),
      }),
    });

    // Open input and commit tag with extra whitespace
    ui.elements.addTagBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.elements.tagInput.classList.contains('hidden')).toBe(false);
    ui.elements.tagInput.value = '  Red   Roses  ';
    ui.elements.tagInput.dispatchEvent(new MockEvent('keydown', { key: 'Enter' }));
    expect(ui.getProfileState().tags).toEqual(['Red Roses']);
    expect(ui.elements.tagInput.classList.contains('hidden')).toBe(true);

    // Case-insensitive duplicate is rejected
    ui.elements.addTagBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    ui.elements.tagInput.value = 'red roses';
    ui.elements.tagInput.dispatchEvent(new MockEvent('blur'));
    expect(ui.getProfileState().tags).toEqual(['Red Roses']);
    expect(persisted.length).toBe(1);

    // Adding second tag hits maxProfileTags (2) and hides + Add tag button
    ui.elements.addTagBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    ui.elements.tagInput.value = 'Peonies';
    ui.elements.tagInput.dispatchEvent(new MockEvent('keydown', { key: 'Enter' }));
    expect(ui.getProfileState().tags).toEqual(['Red Roses', 'Peonies']);
    expect(ui.elements.addTagBtn.classList.contains('hidden')).toBe(true);

    // Removing first tag updates tags, shows + Add tag button, and calls restoreTagFocus
    const removeBtns = ui.elements.tagsRow.querySelectorAll('.autogifter-tag-remove');
    expect(removeBtns.length).toBe(2);
    removeBtns[0].dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.getProfileState().tags).toEqual(['Peonies']);
    expect(ui.elements.addTagBtn.classList.contains('hidden')).toBe(false);
    expect(focusCalls[focusCalls.length - 1].action).toBe('remove');

    // Escape dismisses input without adding tag
    ui.elements.addTagBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    ui.elements.tagInput.value = 'Tulips';
    ui.elements.tagInput.dispatchEvent(new MockEvent('keydown', { key: 'Escape' }));
    expect(ui.getProfileState().tags).toEqual(['Peonies']);
    expect(ui.elements.tagInput.value).toBe('');
    expect(ui.elements.tagInput.classList.contains('hidden')).toBe(true);
  });

  it('debounces notes saves and protects focused notes textarea during external profile sync', () => {
    jest.useFakeTimers();
    const persisted: any[] = [];
    let activeEl: any = null;

    const ui = sharedUi.createGreetingShareProfileUI({
      core,
      recipientName: 'Sarah',
      recipientKey: 'sarah',
      celebrationType: 'birthday',
      notesDebounceMs: 400,
      maxNoteLength: 50,
      onPersistProfile: (payload: any, onSaved: () => void) => {
        persisted.push(payload);
        onSaved();
      },
      getActiveElement: () => activeEl,
    });

    // Rapid typing debounces to a single save after 400 ms
    ui.elements.giftNotesInput.value = 'Loves';
    ui.elements.giftNotesInput.dispatchEvent(new MockEvent('input'));
    jest.advanceTimersByTime(200);
    ui.elements.giftNotesInput.value = 'Loves tulips';
    ui.elements.giftNotesInput.dispatchEvent(new MockEvent('input'));
    jest.advanceTimersByTime(399);
    expect(persisted.length).toBe(0);

    jest.advanceTimersByTime(1);
    expect(persisted.length).toBe(1);
    expect(persisted[0].notes).toBe('Loves tulips');

    // While notes textarea is focused (e.g., via shadowRoot.activeElement), external sync must NOT overwrite it
    activeEl = ui.elements.giftNotesInput;
    ui.applyExternalProfile({
      tone: 'formal',
      relationship: 'partner',
      notes: 'External overwrite attempt',
      tags: ['Orchids'],
    });
    expect(ui.elements.giftNotesInput.value).toBe('Loves tulips');
    expect(ui.getProfileState().tone).toBe('formal');
    expect(ui.getProfileState().relationship).toBe('partner');
    expect(ui.getProfileState().tags).toEqual(['Orchids']);

    // Once unfocused, external sync updates notes
    activeEl = env.document.body;
    ui.applyExternalProfile({
      tone: 'formal',
      relationship: 'partner',
      notes: 'Synced external note',
      tags: ['Orchids'],
    });
    expect(ui.elements.giftNotesInput.value).toBe('Synced external note');

    // Null profile hides saved badge
    ui.applyExternalProfile(null);
    expect(ui.elements.notesSavedBadge.classList.contains('hidden')).toBe(true);
  });

  it('supports target budget preset pills and custom amount input with persistence callbacks', () => {
    const persisted: any[] = [];
    const budgetChanges: any[] = [];

    const ui = sharedUi.createGreetingShareProfileUI({
      core,
      recipientName: 'Maya Lin',
      recipientKey: 'maya lin',
      celebrationType: 'birthday',
      initialProfile: {
        tone: 'warm',
        relationship: 'friend',
        notes: 'Loves ceramics',
        tags: ['Coffee'],
        targetBudget: 'under_60',
      },
      onPersistProfile: (payload: any, onSaved: () => void) => {
        persisted.push(payload);
        onSaved();
      },
      onTargetBudgetChange: (nextBudget: any) => {
        budgetChanges.push(nextBudget);
      },
    });

    expect(ui.getProfileState().targetBudget).toBe('under_60');

    // Click Under $30 preset pill
    const presetButtons = ui.elements.budgetChipsRow.querySelectorAll('button');
    const under30Btn = presetButtons.find((b: any) => b.dataset.budget === 'under_30');
    expect(under30Btn).toBeDefined();
    under30Btn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.getProfileState().targetBudget).toBe('under_30');
    expect(budgetChanges[budgetChanges.length - 1]).toBe('under_30');
    expect(persisted[persisted.length - 1].targetBudget).toBe('under_30');

    // Enter custom budget amount
    ui.elements.customBudgetInput.value = '75';
    ui.elements.customBudgetInput.dispatchEvent(new MockEvent('blur'));
    expect(ui.getProfileState().targetBudget).toBe(75);
    expect(budgetChanges[budgetChanges.length - 1]).toBe(75);
    expect(persisted[persisted.length - 1].targetBudget).toBe(75);
  });

  it('supports adding, validating HTTPS URLs, editing, toggling status, marking ordered, and deleting wishlist items', () => {
    const persisted: any[] = [];
    const orderedEvents: any[] = [];

    const ui = sharedUi.createGreetingShareProfileUI({
      core,
      recipientName: 'Maya Lin',
      recipientKey: 'maya lin',
      celebrationType: 'birthday',
      onPersistProfile: (payload: any, onSaved: () => void) => {
        persisted.push(payload);
        onSaved();
      },
      onMarkGiftIdeaOrdered: (idea: any) => {
        orderedEvents.push(idea);
      },
    });

    // Reject non-HTTPS URL with inline error and do not persist
    ui.elements.ideaNameInput.value = 'Ceramic Pour-Over Set';
    ui.elements.ideaUrlInput.value = 'javascript:alert(1)';
    ui.elements.addIdeaForm.dispatchEvent(new MockEvent('submit', { bubbles: true }));
    expect(ui.elements.ideaErrorHint.classList.contains('hidden')).toBe(false);
    expect(ui.getProfileState().giftIdeas).toHaveLength(0);
    expect(persisted).toHaveLength(0);

    // Valid HTTPS URL saves item (default form status is 'planned')
    ui.elements.ideaUrlInput.value = 'https://fellowproducts.com/products/kettle';
    ui.elements.ideaPriceInput.value = '48';
    ui.elements.addIdeaForm.dispatchEvent(new MockEvent('submit', { bubbles: true }));
    expect(ui.elements.ideaErrorHint.classList.contains('hidden')).toBe(true);
    expect(ui.getProfileState().giftIdeas).toHaveLength(1);
    expect(ui.getProfileState().giftIdeas[0].name).toBe('Ceramic Pour-Over Set');
    expect(ui.getProfileState().giftIdeas[0].estimatedPrice).toBe(48);
    expect(ui.getProfileState().giftIdeas[0].status).toBe('planned');

    // Toggle status Planned -> Idea
    const findRowBtn = (predicate: (btn: any) => boolean) =>
      ui.elements.giftIdeasList.querySelectorAll('button').find(predicate);

    const statusBtn = findRowBtn((b: any) => b.textContent === 'Planned');
    expect(statusBtn).toBeDefined();
    statusBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.getProfileState().giftIdeas[0].status).toBe('idea');

    // Edit existing item
    const editBtn = findRowBtn((b: any) =>
      String(b.getAttribute('aria-label') || '').includes('Edit')
    );
    expect(editBtn).toBeDefined();
    editBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    ui.elements.ideaNameInput.value = 'Stagg Ceramic Pour-Over';
    ui.elements.addIdeaForm.dispatchEvent(new MockEvent('submit', { bubbles: true }));
    expect(ui.getProfileState().giftIdeas[0].name).toBe('Stagg Ceramic Pour-Over');

    // Click Mark Ordered -> status becomes 'ordered' and triggers onMarkGiftIdeaOrdered
    const markOrderedBtn = findRowBtn((b: any) => b.textContent === 'Mark Ordered');
    expect(markOrderedBtn).toBeDefined();
    markOrderedBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.getProfileState().giftIdeas[0].status).toBe('ordered');
    expect(orderedEvents).toHaveLength(1);
    expect(orderedEvents[0].name).toBe('Stagg Ceramic Pour-Over');
    expect(orderedEvents[0].url).toBe('https://fellowproducts.com/products/kettle');

    // Delete item
    const deleteBtn = findRowBtn((b: any) =>
      String(b.getAttribute('aria-label') || '').includes('Delete')
    );
    expect(deleteBtn).toBeDefined();
    deleteBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.getProfileState().giftIdeas).toHaveLength(0);
  });

  it('renders collapsible Delivery Details collapsed when empty, auto-saves with Saved badge, and syncs ZIP', () => {
    jest.useFakeTimers();
    const persisted: any[] = [];
    const zipChanges: string[] = [];
    const checkoutChanges: any[] = [];

    const ui = sharedUi.createGreetingShareProfileUI({
      core,
      recipientName: 'Sarah',
      recipientKey: 'sarah',
      celebrationType: 'birthday',
      notesDebounceMs: 300,
      onPersistProfile: (payload: any, onSaved: () => void) => {
        persisted.push(payload);
        onSaved();
      },
      onDeliveryZipChange: (zip: string) => zipChanges.push(zip),
      onCheckoutDetailsChange: (details: any) => checkoutChanges.push(details),
    });

    // Collapsed by default when empty
    expect(ui.elements.deliveryBody.classList.contains('hidden')).toBe(true);
    expect(ui.elements.deliveryToggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(ui.elements.deliverySavedBadge.classList.contains('hidden')).toBe(true);

    // Expanding toggles body visibility and aria-expanded
    ui.elements.deliveryToggleBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
    expect(ui.elements.deliveryBody.classList.contains('hidden')).toBe(false);
    expect(ui.elements.deliveryToggleBtn.getAttribute('aria-expanded')).toBe('true');

    // Editing delivery fields debounces auto-save and updates Saved badge & ZIP callback
    ui.elements.deliveryStreetInput.value = '742 Evergreen Terrace';
    ui.elements.deliveryStreetInput.dispatchEvent(new MockEvent('input'));
    ui.elements.deliveryCityInput.value = 'Springfield';
    ui.elements.deliveryCityInput.dispatchEvent(new MockEvent('input'));
    ui.elements.deliveryStateInput.value = 'IL';
    ui.elements.deliveryStateInput.dispatchEvent(new MockEvent('input'));
    ui.elements.deliveryPostalInput.value = '62704';
    ui.elements.deliveryPostalInput.dispatchEvent(new MockEvent('input'));
    ui.elements.deliveryPhoneInput.value = '217-555-0192';
    ui.elements.deliveryPhoneInput.dispatchEvent(new MockEvent('input'));

    jest.advanceTimersByTime(300);
    expect(persisted.length).toBe(1);
    expect(persisted[0].deliveryZip).toBe('62704');
    expect(persisted[0].shippingAddress).toEqual({
      street: '742 Evergreen Terrace',
      unit: '',
      city: 'Springfield',
      state: 'IL',
      postalCode: '62704',
    });
    expect(persisted[0].recipientPhone).toBe('217-555-0192');
    expect(ui.elements.deliverySavedBadge.classList.contains('hidden')).toBe(false);
    expect(zipChanges).toContain('62704');
    expect(checkoutChanges[checkoutChanges.length - 1].shippingAddress.street).toBe(
      '742 Evergreen Terrace'
    );

    // External ZIP update syncs postal input without wiping other fields
    ui.setDeliveryZipExternal('10001');
    expect(ui.elements.deliveryPostalInput.value).toBe('10001');
    expect(ui.getProfileState().shippingAddress.postalCode).toBe('10001');
  });

  it('creates Checkout Copy Bar with temporary Copied state, live region, and clipboard failure inline error', async () => {
    jest.useFakeTimers();
    const announcements: string[] = [];
    const copiedTexts: string[] = [];
    let shouldFail = false;

    const origNav = (global as any).navigator;
    (global as any).navigator = {
      ...(origNav || {}),
      clipboard: {
        writeText: jest.fn(async (text: string) => {
          if (shouldFail) throw new Error('Clipboard denied');
          copiedTexts.push(text);
        }),
      },
    };

    try {
      const bar = sharedUi.createCheckoutCopyBar({
        getShippingAddress: () => ({
          street: '742 Evergreen Terrace',
          unit: 'Apt 2',
          city: 'Springfield',
          state: 'IL',
          postalCode: '62704',
        }),
        getRecipientPhone: () => '217-555-0192',
        getCardNote: () => 'Happy Birthday Sarah!',
        onCopyAnnounce: (msg: string) => announcements.push(msg),
      });

      expect(bar.elements.copyAddressBtn.disabled).toBe(false);
      expect(bar.elements.copyPhoneBtn.disabled).toBe(false);
      expect(bar.elements.copyCardNoteBtn.disabled).toBe(false);

      // Copy Address succeeds, shows temporary ✓ Copied!, and announces via live region
      bar.elements.copyAddressBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      expect(copiedTexts[0]).toBe('742 Evergreen Terrace, Apt 2\nSpringfield, IL 62704');
      expect(bar.elements.copyAddressBtn.textContent).toContain('Copied!');
      expect(bar.elements.copyAddressBtn.classList.contains('copied')).toBe(true);
      expect(announcements.some((m) => m.toLowerCase().includes('address'))).toBe(true);

      jest.advanceTimersByTime(2200);
      expect(bar.elements.copyAddressBtn.textContent).toContain('Copy Address');
      expect(bar.elements.copyAddressBtn.classList.contains('copied')).toBe(false);

      // Clipboard failure shows inline error hint and announces failure
      shouldFail = true;
      bar.elements.copyPhoneBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      expect(bar.elements.errorHint.classList.contains('hidden')).toBe(false);
      expect(bar.elements.errorHint.textContent.toLowerCase()).toContain('copy');
      expect(announcements[announcements.length - 1].toLowerCase()).toContain('copy');
    } finally {
      (global as any).navigator = origNav;
    }
  });
});
