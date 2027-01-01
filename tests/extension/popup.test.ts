import * as fs from 'fs';
import * as path from 'path';
import { setupMockEnvironment, MockEvent } from './helpers/domMock';

describe('Popup Controller & UI (extension/popup/popup.js)', () => {
  let env: ReturnType<typeof setupMockEnvironment>;
  let popup: any;
  let storage: any;
  let core: any;

  function expandCard(card: any) {
    if (!card) return card;
    const trigger = card.querySelector('.card-accordion-trigger');
    if (trigger && trigger.getAttribute('aria-expanded') !== 'true') {
      trigger.dispatchEvent(new MockEvent('click', { bubbles: true }));
    }
    return card;
  }

  beforeEach(async () => {
    env = setupMockEnvironment();

    // Setup popup HTML structure in mock document.body
    env.document.body.innerHTML = '';
    const wrapper = env.document.createElement('div');
    wrapper.className = 'popup-wrapper';

    // Header
    const statusPill = env.document.createElement('span');
    statusPill.id = 'statusPill';
    statusPill.className = 'status-pill demo';
    statusPill.textContent = '● Demo Mode';

    const settingsToggleBtn = env.document.createElement('button');
    settingsToggleBtn.id = 'settingsToggleBtn';

    // Drawer
    const settingsDrawer = env.document.createElement('section');
    settingsDrawer.id = 'settingsDrawer';
    settingsDrawer.className = 'settings-drawer hidden';

    const closeSettingsBtn = env.document.createElement('button');
    closeSettingsBtn.id = 'closeSettingsBtn';

    const enableRemindersToggle = env.document.createElement('input');
    enableRemindersToggle.id = 'enableRemindersToggle';
    enableRemindersToggle.type = 'checkbox';
    enableRemindersToggle.checked = true;

    const remindersControlsGroup = env.document.createElement('div');
    remindersControlsGroup.id = 'remindersControlsGroup';

    const remindersSummaryText = env.document.createElement('p');
    remindersSummaryText.id = 'remindersSummaryText';

    const remind14d = env.document.createElement('input');
    remind14d.id = 'remind14d';
    remind14d.type = 'checkbox';

    const remind7d = env.document.createElement('input');
    remind7d.id = 'remind7d';
    remind7d.type = 'checkbox';

    const remind3d = env.document.createElement('input');
    remind3d.id = 'remind3d';
    remind3d.type = 'checkbox';

    const remind1d = env.document.createElement('input');
    remind1d.id = 'remind1d';
    remind1d.type = 'checkbox';

    const remind0d = env.document.createElement('input');
    remind0d.id = 'remind0d';
    remind0d.type = 'checkbox';

    const alertHourSelect = env.document.createElement('select');
    alertHourSelect.id = 'alertHourSelect';
    alertHourSelect.value = '11';

    const reminderChannelGroup = env.document.createElement('div');
    reminderChannelGroup.id = 'reminderChannelGroup';

    const channelPopupBtn = env.document.createElement('button');
    channelPopupBtn.id = 'channelPopupBtn';
    channelPopupBtn.className = 'reminder-channel-btn active';
    channelPopupBtn.setAttribute('data-channel', 'popup');
    channelPopupBtn.setAttribute('aria-checked', 'true');

    const channelEmailBtn = env.document.createElement('button');
    channelEmailBtn.id = 'channelEmailBtn';
    channelEmailBtn.className = 'reminder-channel-btn';
    channelEmailBtn.setAttribute('data-channel', 'email');
    channelEmailBtn.setAttribute('aria-checked', 'false');

    const channelBothBtn = env.document.createElement('button');
    channelBothBtn.id = 'channelBothBtn';
    channelBothBtn.className = 'reminder-channel-btn';
    channelBothBtn.setAttribute('data-channel', 'both');
    channelBothBtn.setAttribute('aria-checked', 'false');

    reminderChannelGroup.appendChild(channelPopupBtn);
    reminderChannelGroup.appendChild(channelEmailBtn);
    reminderChannelGroup.appendChild(channelBothBtn);

    const reminderLimitWarning = env.document.createElement('div');
    reminderLimitWarning.id = 'reminderLimitWarning';
    reminderLimitWarning.className = 'reminder-limit-warning hidden';

    const showBadgeToggle = env.document.createElement('input');
    showBadgeToggle.id = 'showBadgeToggle';
    showBadgeToggle.type = 'checkbox';
    showBadgeToggle.checked = true;

    const autoEnrichToggle = env.document.createElement('input');
    autoEnrichToggle.id = 'autoEnrichToggle';
    autoEnrichToggle.type = 'checkbox';

    const saveSettingsBtn = env.document.createElement('button');
    saveSettingsBtn.id = 'saveSettingsBtn';

    const exportDiagnosticsBtn = env.document.createElement('button');
    exportDiagnosticsBtn.id = 'exportDiagnosticsBtn';

    const dataBackupSection = env.document.createElement('div');
    dataBackupSection.id = 'dataBackupSection';
    const chromeSyncStatusBadge = env.document.createElement('span');
    chromeSyncStatusBadge.id = 'chromeSyncStatusBadge';
    const chromeSyncStatusText = env.document.createElement('span');
    chromeSyncStatusText.id = 'chromeSyncStatusText';
    chromeSyncStatusBadge.appendChild(chromeSyncStatusText);
    const dataBackupSummary = env.document.createElement('p');
    dataBackupSummary.id = 'dataBackupSummary';
    const syncQuotaNotice = env.document.createElement('div');
    syncQuotaNotice.id = 'syncQuotaNotice';
    syncQuotaNotice.classList.add('hidden');
    const exportBackupJsonBtn = env.document.createElement('button');
    exportBackupJsonBtn.id = 'exportBackupJsonBtn';
    const exportBackupCsvBtn = env.document.createElement('button');
    exportBackupCsvBtn.id = 'exportBackupCsvBtn';
    const exportBackupIcsBtn = env.document.createElement('button');
    exportBackupIcsBtn.id = 'exportBackupIcsBtn';
    const restoreBackupFileInput = env.document.createElement('input');
    restoreBackupFileInput.id = 'restoreBackupFileInput';
    restoreBackupFileInput.type = 'file';
    const restoreBackupBtn = env.document.createElement('button');
    restoreBackupBtn.id = 'restoreBackupBtn';
    const restoreBackupPreview = env.document.createElement('div');
    restoreBackupPreview.id = 'restoreBackupPreview';
    restoreBackupPreview.classList.add('hidden');
    const restoreBackupPreviewTitle = env.document.createElement('div');
    restoreBackupPreviewTitle.id = 'restoreBackupPreviewTitle';
    const restoreBackupPreviewCounts = env.document.createElement('div');
    restoreBackupPreviewCounts.id = 'restoreBackupPreviewCounts';
    const confirmRestoreBackupBtn = env.document.createElement('button');
    confirmRestoreBackupBtn.id = 'confirmRestoreBackupBtn';
    const cancelRestoreBackupBtn = env.document.createElement('button');
    cancelRestoreBackupBtn.id = 'cancelRestoreBackupBtn';
    restoreBackupPreview.appendChild(restoreBackupPreviewTitle);
    restoreBackupPreview.appendChild(restoreBackupPreviewCounts);
    restoreBackupPreview.appendChild(confirmRestoreBackupBtn);
    restoreBackupPreview.appendChild(cancelRestoreBackupBtn);
    const dataBackupFeedback = env.document.createElement('div');
    dataBackupFeedback.id = 'dataBackupFeedback';
    dataBackupFeedback.classList.add('hidden');

    dataBackupSection.appendChild(chromeSyncStatusBadge);
    dataBackupSection.appendChild(dataBackupSummary);
    dataBackupSection.appendChild(syncQuotaNotice);
    dataBackupSection.appendChild(exportBackupJsonBtn);
    dataBackupSection.appendChild(exportBackupCsvBtn);
    dataBackupSection.appendChild(exportBackupIcsBtn);
    dataBackupSection.appendChild(restoreBackupFileInput);
    dataBackupSection.appendChild(restoreBackupBtn);
    dataBackupSection.appendChild(restoreBackupPreview);
    dataBackupSection.appendChild(dataBackupFeedback);

    const connectionFeedback = env.document.createElement('div');
    connectionFeedback.id = 'connectionFeedback';

    settingsDrawer.appendChild(closeSettingsBtn);
    settingsDrawer.appendChild(enableRemindersToggle);
    settingsDrawer.appendChild(remindersControlsGroup);
    settingsDrawer.appendChild(remindersSummaryText);
    settingsDrawer.appendChild(remind14d);
    settingsDrawer.appendChild(remind7d);
    settingsDrawer.appendChild(remind3d);
    settingsDrawer.appendChild(remind1d);
    settingsDrawer.appendChild(remind0d);
    settingsDrawer.appendChild(alertHourSelect);
    settingsDrawer.appendChild(reminderChannelGroup);
    settingsDrawer.appendChild(reminderLimitWarning);
    settingsDrawer.appendChild(showBadgeToggle);
    settingsDrawer.appendChild(autoEnrichToggle);
    settingsDrawer.appendChild(dataBackupSection);
    settingsDrawer.appendChild(saveSettingsBtn);
    settingsDrawer.appendChild(exportDiagnosticsBtn);
    settingsDrawer.appendChild(connectionFeedback);

    // Main
    const celebrationsContainer = env.document.createElement('main');
    celebrationsContainer.id = 'celebrationsContainer';

    const loadingIndicator = env.document.createElement('div');
    loadingIndicator.id = 'loadingIndicator';

    const celebrationsList = env.document.createElement('div');
    celebrationsList.id = 'celebrationsList';

    const loadMoreContainer = env.document.createElement('div');
    loadMoreContainer.id = 'loadMoreContainer';
    loadMoreContainer.className = 'load-more-container hidden';

    const loadMoreBtn = env.document.createElement('button');
    loadMoreBtn.id = 'loadMoreBtn';
    loadMoreContainer.appendChild(loadMoreBtn);

    const emptyState = env.document.createElement('div');
    emptyState.id = 'emptyState';
    emptyState.className = 'empty-state hidden';

    celebrationsContainer.appendChild(loadingIndicator);
    celebrationsContainer.appendChild(celebrationsList);
    celebrationsContainer.appendChild(loadMoreContainer);
    celebrationsContainer.appendChild(emptyState);

    wrapper.appendChild(statusPill);
    wrapper.appendChild(settingsToggleBtn);
    wrapper.appendChild(settingsDrawer);

    const browseAllFlowersBtn = env.document.createElement('a');
    browseAllFlowersBtn.id = 'browseAllFlowersBtn';
    browseAllFlowersBtn.className = 'btn btn-browse';
    browseAllFlowersBtn.setAttribute(
      'href',
      'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=2026097209&sub_id=ext_popup__general__browse'
    );
    wrapper.appendChild(browseAllFlowersBtn);

    wrapper.appendChild(celebrationsContainer);
    env.document.body.appendChild(wrapper);

    const mockEvents = [
      {
        id: 'evt-1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        date: '2026-10-15',
        daysUntil: 3,
      },
      {
        id: 'evt-2',
        recipientName: 'Alex & Jordan',
        celebrationType: 'anniversary',
        date: '2026-10-20',
        daysUntil: 8,
      },
    ];

    // Mock global fetch to return fast dummy JSON and avoid live network delays
    (global as any).fetch = jest.fn().mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          status: 'ok',
          service: 'Auto-Gifter',
          celebrations: mockEvents,
        }),
      })
    );

    // Global mock dependencies
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;

    delete require.cache[require.resolve('../../extension/shared/greetingShareProfileUI.js')];
    (
      global as any
    ).AutoGifterGreetingShareProfileUI = require('../../extension/shared/greetingShareProfileUI.js');

    delete require.cache[require.resolve('../../extension/shared/floralControlsUI.js')];
    (
      global as any
    ).AutoGifterFloralControlsUI = require('../../extension/shared/floralControlsUI.js');

    delete require.cache[require.resolve('../../extension/storage.js')];
    storage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    await storage.clearSettings();

    delete require.cache[require.resolve('../../extension/popup/popup.js')];
    popup = require('../../extension/popup/popup.js');
  });

  afterEach(() => {
    delete (global as any).fetch;
  });

  it('initializes and renders celebration cards', async () => {
    const mockEvents = [
      {
        id: 'evt-1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        date: '2026-10-15',
        daysUntil: 3,
      },
      {
        id: 'evt-2',
        recipientName: 'Alex & Jordan',
        celebrationType: 'anniversary',
        date: '2026-10-20',
        daysUntil: 8,
      },
    ];
    await popup.init();
    await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

    const celebrationsList = env.document.getElementById('celebrationsList');
    const cards = celebrationsList?.querySelectorAll('.celebration-card') || [];
    expect(cards.length).toBeGreaterThanOrEqual(2);

    // Sarah's Birthday
    const sarahCard = cards[0];
    expect(sarahCard.textContent).toContain('Sarah');
    expect(sarahCard.textContent).toContain('Birthday');

    // Wedding Anniversary
    const annivCard = cards[1];
    expect(annivCard.textContent).toContain('Alex & Jordan');
    expect(annivCard.textContent).toContain('Anniversary');
  });

  it('renders FloristOne flower bouquets with 1-click cart URLs for celebrations', async () => {
    const mockEvents = [
      {
        id: 'evt-1',
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        date: '2026-10-15',
        daysUntil: 3,
      },
    ];
    await popup.init();
    await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

    const celebrationsList = env.document.getElementById('celebrationsList');
    const firstCard = expandCard(celebrationsList?.querySelectorAll('.celebration-card')[0]);
    expect(firstCard).toBeDefined();

    // Check visual FloristOne bouquet cards (3 thumbnails + https:// 1-click cart URLs)
    const bouquetCards = firstCard?.querySelectorAll('.bouquet-card') || [];
    expect(bouquetCards.length).toBe(3);

    bouquetCards.forEach((bouquetCard: any) => {
      const url = bouquetCard.getAttribute('href') || '';
      expect(url.startsWith('https://')).toBe(true);
      expect(url).toContain('floristone.com/cart.cfm');
      expect(url).toContain('source_id=aff');
      expect(url).toContain('affiliateid=2026097209');

      const img = bouquetCard.querySelector('.bouquet-thumb');
      expect(img).not.toBeNull();
      expect(img?.tagName).toBe('IMG');
      expect((img?.getAttribute('src') || '').startsWith('https://')).toBe(true);
      expect(img?.getAttribute('loading')).toBe('lazy');
      expect(img?.getAttribute('width')).toBe('96');
      expect(img?.getAttribute('height')).toBe('96');
      expect(img?.getAttribute('alt')).toBe('');

      // WCAG 2.2 SC 2.5.3 Label in Name: rely on native visible text, avoid redundant alt/punctuation
      expect(bouquetCard.getAttribute('aria-label')).toBeNull();
      const nameEl = bouquetCard.querySelector('.bouquet-name');
      expect((nameEl?.textContent || '').trim().length).toBeGreaterThan(0);
      const ctaEl = bouquetCard.querySelector('.bouquet-cta');
      expect(ctaEl).not.toBeNull();
      expect(ctaEl?.textContent).toContain('Order');
      const hiddenArrow = ctaEl?.querySelector('[aria-hidden="true"]');
      expect(hiddenArrow).not.toBeNull();
      expect(hiddenArrow?.textContent).toBe('↗');
    });

    // Verify image error triggers clean floral fallback placeholder
    const firstThumbWrap = bouquetCards[0].querySelector('.bouquet-thumb-wrap');
    const firstImg = bouquetCards[0].querySelector('.bouquet-thumb');
    firstImg?.dispatchEvent(new MockEvent('error'));
    expect(firstImg?.classList.contains('hidden')).toBe(true);
    expect(firstThumbWrap?.classList.contains('is-fallback')).toBe(true);
  });

  it('toggles the settings drawer when settings button is clicked', async () => {
    await popup.init();

    const settingsDrawer = env.document.getElementById('settingsDrawer');
    const settingsToggleBtn = env.document.getElementById('settingsToggleBtn');

    expect(settingsDrawer?.classList.contains('hidden')).toBe(true);

    settingsToggleBtn?.dispatchEvent(new MockEvent('click'));
    expect(settingsDrawer?.classList.contains('hidden')).toBe(false);

    settingsToggleBtn?.dispatchEvent(new MockEvent('click'));
    expect(settingsDrawer?.classList.contains('hidden')).toBe(true);
  });

  it('saves reminder preferences to storage and displays confirmation', async () => {
    await popup.init();

    const remind14d = env.document.getElementById('remind14d') as any;
    const remind7d = env.document.getElementById('remind7d') as any;
    const remind3d = env.document.getElementById('remind3d') as any;
    const remind1d = env.document.getElementById('remind1d') as any;

    remind14d.checked = true;
    remind7d.checked = true;
    remind3d.checked = true;
    remind1d.checked = false;

    await popup.savePopupSettings();

    const stored = await storage.getSettings();
    expect(stored.reminders).toEqual([14, 7, 3]);

    const feedback = env.document.getElementById('connectionFeedback');
    expect(feedback?.textContent).toContain('Settings saved');
    expect(feedback?.textContent).toContain('365-day window');
    expect(feedback?.textContent).toContain('3 reminders');
    expect(feedback?.textContent).toContain('Syncing calendars');
  });

  it('supports pagination displaying 8 events initially and expanding on load more', async () => {
    await popup.init();

    // Generate 12 mock celebrations
    const mock12Events = [];
    for (let i = 1; i <= 12; i++) {
      mock12Events.push({
        id: `evt-${i}`,
        recipientName: `Friend ${i}`,
        celebrationType: 'birthday',
        date: '2026-10-15',
        daysUntil: i,
      });
    }

    const mockFetcher = jest.fn().mockResolvedValue(mock12Events);
    await popup.refreshCelebrations(mockFetcher);

    const celebrationsList = env.document.getElementById('celebrationsList');
    let cards = celebrationsList?.querySelectorAll('.celebration-card') || [];
    expect(cards.length).toBe(8); // First page of 8

    const loadMoreContainer = env.document.getElementById('loadMoreContainer');
    const loadMoreBtn = env.document.getElementById('loadMoreBtn');
    expect(loadMoreContainer?.classList.contains('hidden')).toBe(false);
    expect(loadMoreBtn?.textContent).toContain('+4');

    // Click load more
    loadMoreBtn?.dispatchEvent(new MockEvent('click'));
    cards = celebrationsList?.querySelectorAll('.celebration-card') || [];
    expect(cards.length).toBe(12); // All 12 now visible
    expect(loadMoreContainer?.classList.contains('hidden')).toBe(true);
  });

  it('switches to Connected status when GAS fetch succeeds', async () => {
    const liveFetcher = jest.fn().mockResolvedValue([
      {
        id: 'gas-evt-1',
        recipientName: 'Samantha',
        celebrationType: 'birthday',
        date: '2026-10-18',
        daysUntil: 6,
      },
    ]);

    const result = await popup.refreshCelebrations(liveFetcher);

    expect(result.source).toBe('gas');
    expect(result.celebrations.length).toBe(1);

    const statusPill = env.document.getElementById('statusPill');
    expect(statusPill?.textContent).toContain('Connected');
    expect(statusPill?.className).toContain('connected');

    const celebrationsList = env.document.getElementById('celebrationsList');
    expect(celebrationsList?.textContent).toContain('Samantha');
  });

  it('fetches real Google Calendar events via chrome.identity OAuth and classifies celebrations', async () => {
    const futureDate1 = storage.formatLocalDateString(
      new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)
    );
    const futureDate2 = storage.formatLocalDateString(
      new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
    );
    const eventsListGetUrls: string[] = [];
    (global as any).fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
      if (url.includes('googleapis.com/calendar/v3')) {
        if (url.includes('/events?') && (!opts?.method || opts.method === 'GET')) {
          eventsListGetUrls.push(url);
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: 'gcal-bday-1',
                summary: "Emily's Birthday 🎂",
                description: 'Party at 7pm',
                start: { date: futureDate1 },
              },
              {
                id: 'gcal-work-2',
                summary: 'Design Review',
                start: { dateTime: `${futureDate2}T10:00:00Z` },
              },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, true);
    expect(res.ok).toBe(true);
    expect(res.data.sync.events.length).toBe(1);
    expect(res.data.sync.events[0].recipientName).toBe('Emily');
    expect(res.data.sync.events[0].celebrationType).toBe('birthday');
    expect(eventsListGetUrls.length).toBeGreaterThan(0);
    const parsedUrl = new URL(eventsListGetUrls[0]);
    expect(parsedUrl.searchParams.get('fields')).toBe(
      'nextPageToken,items(id,summary,description,start,reminders)'
    );
  });

  it('requests events.list with fields projection parameter including nextPageToken and reminders', async () => {
    const eventsGetUrls: string[] = [];
    (global as any).fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
      if (url.includes('/users/me/calendarList')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
          }),
        });
      }
      if (url.includes('/calendars/primary/events?') && (!opts?.method || opts.method === 'GET')) {
        eventsGetUrls.push(url);
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: 'evt-fields-1',
                summary: "Alex's Birthday",
                start: {
                  date: storage.formatLocalDateString(
                    new Date(Date.now() + 12 * 24 * 60 * 60 * 1000)
                  ),
                },
              },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, true);
    expect(res.ok).toBe(true);
    expect(eventsGetUrls).toHaveLength(1);
    const parsed = new URL(eventsGetUrls[0]);
    expect(parsed.searchParams.get('fields')).toBe(
      'nextPageToken,items(id,summary,description,start,reminders)'
    );
    expect(parsed.searchParams.get('maxResults')).toBe('250');
    expect(parsed.searchParams.get('singleEvents')).toBe('true');
    expect(parsed.searchParams.get('orderBy')).toBe('startTime');
  });

  it('handles empty {} partial response from Google Calendar events.list when no events match', async () => {
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes('/users/me/calendarList')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
          }),
        });
      }
      if (url.includes('/calendars/primary/events?')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({}),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, true);
    expect(res.ok).toBe(true);
    expect(res.data.sync.scanned).toBe(0);
    expect(res.data.sync.enriched).toBe(0);
    expect(res.data.sync.events).toEqual([]);
  });

  it('handles partial-response events missing description, reminders, or start without throwing', async () => {
    const patchCalls: any[] = [];
    (global as any).fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
      if (url.includes('/users/me/calendarList')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
          }),
        });
      }
      if (url.includes('/calendars/primary/events?') && (!opts?.method || opts.method === 'GET')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: 'evt-no-desc-reminders',
                summary: "Jordan's Birthday",
                start: {
                  date: storage.formatLocalDateString(
                    new Date(Date.now() + 8 * 24 * 60 * 60 * 1000)
                  ),
                },
              },
              {
                id: 'evt-no-start',
                summary: "Taylor's Anniversary",
              },
            ],
          }),
        });
      }
      if (opts?.method === 'PATCH') {
        patchCalls.push({ url, body: JSON.parse(opts.body) });
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, true, { enrichEvents: true });
    expect(res.ok).toBe(true);
    expect(res.data.sync.scanned).toBe(2);
    expect(res.data.sync.events).toHaveLength(2);
    const names = res.data.sync.events.map((e: any) => e.recipientName);
    expect(names).toContain('Jordan');
    expect(names).toContain('Taylor');
    expect(patchCalls).toHaveLength(2);
  });

  it('evicts cached OAuth token and returns error on HTTP 401 from events.list', async () => {
    env.chrome.identity._mockToken = 'stale-oauth-token-401';
    (global as any).fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes('/users/me/calendarList')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ id: 'primary', primary: true, selected: true, accessRole: 'owner' }],
          }),
        });
      }
      if (url.includes('/calendars/primary/events?')) {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({ error: { code: 401, message: 'Invalid Credentials' } }),
        });
      }
      return Promise.resolve({ ok: false, status: 401, json: async () => ({}) });
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, false);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('HTTP 401');
    expect(env.chrome.identity._removedTokens).toContain('stale-oauth-token-401');
  });

  it('syncs celebrations directly from open calendar tab or local cache when OAuth is unavailable', async () => {
    env.chrome.identity.getAuthToken = (_options: any, cb: (token: string | null) => void) =>
      cb(null);
    env.chrome.tabs._messageHandler = (_tabId: number, _msg: any) => ({
      ok: true,
      celebrations: [
        {
          id: 'tab-evt-101',
          recipientName: 'David',
          celebrationType: 'birthday',
          date: '2026-10-20',
          daysUntil: 8,
        },
      ],
    });

    const result = await storage.syncAllCelebrations(30);
    expect(result.ok).toBe(true);
    expect(result.data.sync.events.length).toBe(1);
    expect(result.data.sync.events[0].recipientName).toBe('David');
  });

  it('handles #syncAllEventsBtn click via background sync_calendar_events message and updates #statusPill and #syncFeedback', async () => {
    const syncBtn = env.document.createElement('button');
    syncBtn.id = 'syncAllEventsBtn';
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    env.document.body.appendChild(syncBtn);
    env.document.body.appendChild(syncFeedback);

    env.chrome.runtime.sendMessage = jest.fn((msg: any, cb: (resp: any) => void) => {
      expect(msg).toMatchObject({
        action: 'sync_calendar_events',
        days: 365,
        force: true,
        interactive: true,
      });
      cb({
        ok: true,
        data: {
          status: 'ok',
          sync: {
            calendarsScanned: 2,
            syncWindowDays: 365,
            scanned: 3,
            enriched: 1,
            enrichedCount: 1,
            readOnlyCount: 0,
            events: [
              {
                id: 'bg-evt-1',
                recipientName: 'Clara',
                celebrationType: 'birthday',
                calendarName: 'Primary Calendar',
                date: '2026-10-22',
                daysUntil: 4,
              },
            ],
          },
        },
      });
    });

    await popup.init();
    syncBtn.click();
    await new Promise((r) => setTimeout(r, 20));

    expect(env.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
    const celebrationsList = env.document.getElementById('celebrationsList');
    expect(celebrationsList?.textContent).toContain('Clara');
    expect(celebrationsList?.textContent).toContain('Primary Calendar');

    const statusPill = env.document.getElementById('statusPill');
    expect(statusPill?.textContent).toContain('Connected');
    expect(statusPill?.className).toContain('connected');

    expect(syncFeedback.className).toContain('success');
    expect(syncFeedback.textContent).toContain(
      'Synced 2 calendars (365 days) · 1 celebration found (1 enriched, 0 read-only)'
    );
    await storage.clearSettings();
  });

  it('falls back cleanly when chrome.runtime.sendMessage returns chrome.runtime.lastError on #syncAllEventsBtn click', async () => {
    await storage.clearSettings();
    const syncBtn = env.document.createElement('button');
    syncBtn.id = 'syncAllEventsBtn';
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    env.document.body.appendChild(syncBtn);
    env.document.body.appendChild(syncFeedback);

    env.chrome.runtime.sendMessage = jest.fn((_msg: any, cb: (resp: any) => void) => {
      env.chrome.runtime.lastError = {
        message: 'Could not establish connection. Receiving end does not exist.',
      };
      cb(undefined);
      env.chrome.runtime.lastError = null;
    });
    env.chrome.identity.getAuthToken = (_options: any, cb: (token: string | null) => void) =>
      cb(null);
    env.chrome.tabs._messageHandler = (_tabId: number, _msg: any) => ({
      ok: true,
      celebrations: [
        {
          id: 'fallback-tab-evt',
          recipientName: 'Lucas',
          celebrationType: 'birthday',
          date: '2026-10-24',
          daysUntil: 5,
        },
      ],
    });

    await popup.init();
    syncBtn.click();
    await new Promise((r) => setTimeout(r, 20));

    expect(env.chrome.runtime.sendMessage).toHaveBeenCalledTimes(1);
    const celebrationsList = env.document.getElementById('celebrationsList');
    expect(celebrationsList?.textContent).toContain('Lucas');
    const statusPill = env.document.getElementById('statusPill');
    expect(statusPill?.textContent).toContain('Cached');
    expect(syncFeedback.className).toContain('success');
    await storage.clearSettings();
  });

  it('passes occasionCategory to getBestsellers in popup cards for sympathy and holiday events', async () => {
    const mockEvents = [
      {
        id: 'evt-symp',
        recipientName: "Sarah's Family",
        celebrationType: 'milestone',
        occasionCategory: 'sympathy',
        rawTitle: "Sympathy for Sarah's Family",
        date: '2026-11-18',
        daysUntil: 2,
      },
      {
        id: 'evt-hanukkah',
        recipientName: 'Hanukkah Celebration',
        celebrationType: 'hanukkah',
        occasionCategory: 'hanukkah',
        rawTitle: 'Hanukkah Celebration',
        date: '2026-12-05',
        daysUntil: 19,
      },
    ];

    await popup.init();
    await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

    const celebrationsList = env.document.getElementById('celebrationsList');
    const cards = celebrationsList?.querySelectorAll('.celebration-card') || [];
    expect(cards.length).toBe(2);

    const sympExpected = core.getBestsellers('sympathy', 3);
    expandCard(cards[0]);
    expect(cards[0].textContent).toContain(sympExpected[0].name);
    expect(cards[0].textContent).not.toContain('Best Day Bouquet');
    expect(cards[0].textContent).not.toContain('Independence Bouquet');

    const hanukkahExpected = core.getBestsellers('hanukkah', 3);
    expandCard(cards[1]);
    expect(cards[1].textContent).toContain(hanukkahExpected[0].name);
    expect(cards[1].textContent).not.toContain('Christmas');
    expect(cards[1].textContent).not.toContain('Best Day Bouquet');
  });

  it('formats badges directly by type for sympathy, get_well, thank_you, and memorial_day', () => {
    expect(popup.formatCelebrationTypeBadge('sympathy')).toEqual({
      label: '🤍 Sympathy',
      className: 'milestone',
    });
    expect(popup.formatCelebrationTypeBadge('get_well')).toEqual({
      label: '💐 Get Well',
      className: 'milestone',
    });
    expect(popup.formatCelebrationTypeBadge('thank_you')).toEqual({
      label: '🙏 Thank You',
      className: 'milestone',
    });
    expect(popup.formatCelebrationTypeBadge('memorial_day')).toEqual({
      label: '🇺🇸 Memorial Day',
      className: 'milestone',
    });
  });

  it('preserves occasionCategory and passes it to buildEnrichedEventDescription during OAuth calendar sync', async () => {
    env.chrome.identity.getAuthToken = (_options: any, cb: (token: string | null) => void) =>
      cb('mock-oauth-token-occ');
    const patchedBodies: any[] = [];
    (global as any).fetch = jest.fn().mockImplementation((url: string, opts?: any) => {
      if (url.includes('/users/me/calendarList')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ items: [{ id: 'primary' }] }),
        });
      }
      if (opts && opts.method === 'PATCH') {
        patchedBodies.push(JSON.parse(opts.body));
        return Promise.resolve({ ok: true, json: async () => ({}) });
      }
      if (url.includes('/events')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            items: [
              {
                id: 'gcal-symp-1',
                summary: "Sympathy for Sarah's Family",
                description: 'Send condolence flowers',
                start: {
                  date: storage.formatLocalDateString(
                    new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
                  ),
                },
              },
              {
                id: 'gcal-july4-2',
                summary: '4th of July Celebration',
                description: 'Backyard BBQ',
                start: {
                  date: storage.formatLocalDateString(
                    new Date(Date.now() + 15 * 24 * 60 * 60 * 1000)
                  ),
                },
              },
            ],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });

    const res = await storage.fetchCalendarEventsViaOAuth(30, true, { enrichEvents: true });
    expect(res.ok).toBe(true);
    expect(res.data.sync.events.length).toBe(2);

    const sympEvt = res.data.sync.events.find((e: any) => e.id === 'gcal-symp-1');
    const july4Evt = res.data.sync.events.find((e: any) => e.id === 'gcal-july4-2');
    expect(sympEvt.occasionCategory).toBe('sympathy');
    expect(july4Evt.occasionCategory).toBe('patriotic');

    expect(patchedBodies.length).toBe(2);
    const sympDesc = patchedBodies[0].description;
    const july4Desc = patchedBodies[1].description;
    expect(sympDesc).toContain(core.getBestsellers('sympathy', 1)[0].name);
    expect(sympDesc).not.toContain('Independence Bouquet');
    expect(july4Desc).toContain(core.getBestsellers('patriotic', 1)[0].name);
  });

  it('defaults to FloristOne flowers and hides gift card section when no verified gift card credentials exist', async () => {
    const mockEvents = [
      {
        id: 'evt-default-flowers',
        recipientName: 'Taylor',
        celebrationType: 'birthday',
        date: '2026-10-18',
        daysUntil: 5,
      },
    ];
    await popup.init();
    await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

    const celebrationsList = env.document.getElementById('celebrationsList');
    const card = expandCard(celebrationsList?.querySelectorAll('.celebration-card')[0]);
    expect(card).toBeDefined();
    expect(card?.querySelector('.popup-gift-tabs')).toBeNull();
    expect(card?.querySelector('.giftcard-section')).toBeNull();
    const flowerSection = card?.querySelector('.flowers-section');
    expect(flowerSection).not.toBeNull();
    expect(flowerSection?.classList.contains('popup-panel-hidden')).toBe(false);
    expect(card?.querySelectorAll('.chip-giftcard') || []).toHaveLength(0);

    // Filtering by Under $30 hides $79.95+ flowers without rendering unmonetized gift cards
    popup.setBudgetFilter('under_30');
    const filteredCard = expandCard(celebrationsList?.querySelectorAll('.celebration-card')[0]);
    expect(filteredCard?.querySelector('.flowers-section')).toBeNull();
    expect(filteredCard?.querySelector('.giftcard-section')).toBeNull();
    popup.setBudgetFilter('all');
  });

  it('connects suggestedBrandId and suggestedAmount to pre-select digital gift card tier, partner, and click telemetry in popup when real credentials are configured', async () => {
    const loggedClicks: any[] = [];
    (global as any).AutoGifterTelemetry = {
      logOutboundClick: jest.fn((payload: any) => {
        loggedClicks.push(payload);
      }),
    };
    core.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });

    try {
      const mockEvents = [
        {
          id: 'evt-budget',
          recipientName: 'Taylor',
          celebrationType: 'birthday',
          date: '2026-10-18',
          daysUntil: 5,
          suggestedBrandId: 'amazon',
          suggestedAmount: 50,
        },
      ];
      await popup.init();
      await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

      const celebrationsList = env.document.getElementById('celebrationsList');
      const card = expandCard(celebrationsList?.querySelectorAll('.celebration-card')[0]);
      expect(card).toBeDefined();
      expect(card?.dataset.suggestedBrand).toBe('amazon_egift');
      expect(card?.dataset.selectedAmount).toBe('50');

      const tierChips = card?.querySelectorAll('.tier-chip') || [];
      const activeTier = tierChips.find((t: any) => t.classList.contains('active'));
      expect(activeTier?.textContent).toBe('$50');

      const giftCardChips = card?.querySelectorAll('.chip-giftcard') || [];
      expect(giftCardChips.length).toBeGreaterThanOrEqual(2);
      const recommendedChip = giftCardChips.find((c: any) =>
        c.classList.contains('chip-recommended')
      );
      expect(recommendedChip?.dataset.partnerId).toBe('amazon_egift');
      const href = recommendedChip?.getAttribute('href') || '';
      expect(href.startsWith('https://')).toBe(true);
      expect(href).toContain('amount=50');
      expect(href).toContain('utm_campaign=ext_popup');
      expect(href).not.toContain('autogifter-20');

      // Clicking an enabled gift card link logs privacy-safe outbound click telemetry
      const clickEvt = new MockEvent('click', { bubbles: true });
      recommendedChip?.dispatchEvent(clickEvt);
      expect(clickEvt.propagationStopped).toBe(true);
      expect(clickEvt.defaultPrevented).toBe(false);
      expect(loggedClicks).toHaveLength(1);
      expect(loggedClicks[0]).toMatchObject({
        surface: 'ext_popup',
        occasion: 'birthday',
        actionType: 'giftcard',
        sku: 'amazon_egift',
      });
      expect(JSON.stringify(loggedClicks)).not.toContain('Taylor');

      const tier15 = tierChips.find((t: any) => t.textContent === '$15');
      tier15?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const updatedChips = card?.querySelectorAll('.chip-giftcard') || [];
      expect(updatedChips[0].getAttribute('href')).toContain('amount=15');

      popup.setRegion('GLOBAL');
      const intlCard = celebrationsList?.querySelectorAll('.celebration-card')[0];
      expect(intlCard?.textContent).toContain('Global Digital Gift Cards');
      expect(intlCard?.textContent).not.toContain('FloristOne');
      expect(intlCard?.querySelectorAll('.bouquet-card') || []).toHaveLength(0);
    } finally {
      core.resetPartnerCredentials();
      delete (global as any).AutoGifterTelemetry;
    }
  });

  it('renders popup order and browse links with ext_popup sub_id, configured floristAffiliateId, and click telemetry', async () => {
    const loggedClicks: any[] = [];
    (global as any).AutoGifterTelemetry = {
      logOutboundClick: jest.fn((payload: any) => {
        loggedClicks.push(payload);
      }),
    };

    try {
      await storage.saveSettings({ floristAffiliateId: '33445566' });
      await popup.init();
      await popup.refreshCelebrations(
        jest.fn().mockResolvedValue([
          {
            id: 'evt-99',
            recipientName: 'Secret Recipient',
            celebrationType: 'birthday',
            date: '2026-10-15',
            daysUntil: 3,
          },
        ])
      );

      const celebrationsList = env.document.getElementById('celebrationsList');
      const card = expandCard(celebrationsList?.querySelectorAll('.celebration-card')[0]);
      const orderCards = card?.querySelectorAll('.bouquet-card') || [];
      const browseChip = card?.querySelector('.chip-more');
      const topBrowseBtn = env.document.getElementById('browseAllFlowersBtn');

      expect(browseChip).toBeNull();
      expect(orderCards.length).toBe(3);
      expect(orderCards[0].getAttribute('href')).toContain('https://www.floristone.com/cart.cfm?');
      expect(orderCards[0].getAttribute('href')).toContain('affiliateid=33445566');
      expect(orderCards[0].getAttribute('href')).toContain('sub_id=ext_popup__birthday__slot1');
      expect(orderCards[1].getAttribute('href')).toContain('sub_id=ext_popup__birthday__slot2');

      expect(topBrowseBtn?.getAttribute('href')).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=33445566&sub_id=ext_popup__general__browse'
      );

      const orderEvt = new MockEvent('click', { bubbles: true });
      orderCards[0].dispatchEvent(orderEvt);
      expect(orderEvt.propagationStopped).toBe(true);
      expect(orderEvt.defaultPrevented).toBe(false);

      const browseEvt = new MockEvent('click', { bubbles: true });
      topBrowseBtn?.dispatchEvent(browseEvt);
      expect(browseEvt.propagationStopped).toBe(true);
      expect(browseEvt.defaultPrevented).toBe(false);

      expect(loggedClicks).toHaveLength(2);
      expect(loggedClicks[0]).toMatchObject({
        surface: 'ext_popup',
        occasion: 'birthday',
        slot: 'slot1',
        actionType: 'order',
      });
      expect(loggedClicks[0].sku).toBeTruthy();
      expect(loggedClicks[1]).toEqual({
        surface: 'ext_popup',
        occasion: 'general',
        slot: 'browse',
        actionType: 'browse',
        sku: null,
      });
      expect(JSON.stringify(loggedClicks)).not.toContain('Secret Recipient');
      expect(JSON.stringify(loggedClicks)).not.toContain('evt-99');
    } finally {
      delete (global as any).AutoGifterTelemetry;
    }
  });

  it('renders 3-column bouquet cards with thumbnails, names, prices, and floral fallback on image error', async () => {
    await popup.init();
    await popup.refreshCelebrations(
      jest.fn().mockResolvedValue([
        {
          id: 'evt-thumb-1',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: '2026-10-15',
          daysUntil: 3,
        },
      ])
    );

    const celebrationsList = env.document.getElementById('celebrationsList');
    const card = expandCard(celebrationsList?.querySelectorAll('.celebration-card')[0]);
    expect(card?.querySelector('.chip-more')).toBeNull();

    const bouquetCards = card?.querySelectorAll('.bouquet-card') || [];
    expect(bouquetCards).toHaveLength(3);

    bouquetCards.forEach((bouquetCard: any) => {
      const thumbWrap = bouquetCard.querySelector('.bouquet-thumb-wrap');
      const thumb = bouquetCard.querySelector('.bouquet-thumb');
      const nameEl = bouquetCard.querySelector('.bouquet-name');
      const priceEl = bouquetCard.querySelector('.bouquet-price');
      expect(thumb).not.toBeNull();
      expect(nameEl?.textContent).toBeTruthy();
      expect(priceEl?.textContent).toMatch(/^\$\d+\.\d{2}$/);
      expect(typeof thumb.onerror).toBe('function');

      thumb.onerror();
      expect(thumb.classList.contains('hidden')).toBe(true);
      expect(thumbWrap?.classList.contains('is-fallback')).toBe(true);
      expect(thumb.onerror).toBeNull();
    });
  });

  it('upgrades cleartext http:// checkout and browse URLs to https:// in the popup UI', async () => {
    const originalCore = (global as any).AutoGifterCore;
    (global as any).AutoGifterCore = {
      ...originalCore,
      getFloristOneCartUrl: (code: string) =>
        `http://www.floristone.com/cart.cfm?dcode=${code}&source_id=aff&affiliateid=2026097209`,
      getFloristOneBrowseUrl: () =>
        'HTTP://www.floristone.com/index.cfm?source_id=aff&affiliateid=2026097209',
    };

    try {
      await popup.init();
      await popup.refreshCelebrations(
        jest.fn().mockResolvedValue([
          {
            id: 'evt-http-test',
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            date: '2026-10-15',
            daysUntil: 3,
          },
        ])
      );

      const celebrationsList = env.document.getElementById('celebrationsList');
      const card = expandCard(celebrationsList?.querySelectorAll('.celebration-card')[0]);
      const orderCards = card?.querySelectorAll('.bouquet-card') || [];

      expect(orderCards.length).toBe(3);
      orderCards.forEach((bouquetCard: any) => {
        const href = bouquetCard.getAttribute('href') || '';
        expect(href.startsWith('https://www.floristone.com/cart.cfm?')).toBe(true);
      });

      expect(card?.querySelector('.chip-more')).toBeNull();
      const topBrowseBtn = env.document.getElementById('browseAllFlowersBtn');
      expect(topBrowseBtn?.getAttribute('href')).toBe(
        'https://www.floristone.com/index.cfm?source_id=aff&affiliateid=2026097209'
      );
    } finally {
      (global as any).AutoGifterCore = originalCore;
    }
  });

  it('skips duplicate render during cached init() while updating status pill', async () => {
    const mock25Events = Array.from({ length: 25 }, (_, i) => ({
      id: `cached-evt-${i + 1}`,
      recipientName: `Cached Friend ${i + 1}`,
      celebrationType: 'birthday',
      date: '2026-10-15',
      daysUntil: i + 1,
    }));

    // Reset Jest module registry so popup starts with fresh state and does not auto-init before spying
    env.document.readyState = 'loading';
    jest.resetModules();
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
    storage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    storage.saveCachedCelebrations(mock25Events);
    popup = require('../../extension/popup/popup.js');

    const celebrationsList = env.document.getElementById('celebrationsList')!;
    const cardRenderSpy = jest.spyOn(core, 'resolveOccasionCategory');
    const bestsellersSpy = jest.spyOn(core, 'getBestsellers');
    const appendSpy = jest.spyOn(celebrationsList, 'appendChild');

    try {
      await popup.init();

      const cards = celebrationsList.querySelectorAll('.celebration-card');
      expect(cards.length).toBe(8);
      expect(cardRenderSpy).toHaveBeenCalledTimes(8);
      expect(bestsellersSpy).toHaveBeenCalledTimes(0);
      expect(appendSpy).toHaveBeenCalledTimes(1);

      const statusPill = env.document.getElementById('statusPill');
      expect(statusPill?.textContent).toContain('Connected');
    } finally {
      cardRenderSpy.mockRestore();
      bestsellersSpy.mockRestore();
      appendSpy.mockRestore();
    }
  });

  it('preserves existing card nodes on Load More and appends only new slices via DocumentFragment', async () => {
    const mock20Events = Array.from({ length: 20 }, (_, i) => ({
      id: `page-evt-${i + 1}`,
      recipientName: `Paged Friend ${i + 1}`,
      celebrationType: 'birthday',
      date: '2026-10-15',
      daysUntil: i + 1,
    }));

    env.document.readyState = 'loading';
    jest.resetModules();
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
    storage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    storage.saveCachedCelebrations(mock20Events);
    popup = require('../../extension/popup/popup.js');

    await popup.init();

    const celebrationsList = env.document.getElementById('celebrationsList')!;
    const loadMoreBtn = env.document.getElementById('loadMoreBtn')!;
    const initialCards = celebrationsList.children.slice();
    expect(initialCards.length).toBe(8);

    const cardRenderSpy = jest.spyOn(core, 'resolveOccasionCategory');
    const appendSpy = jest.spyOn(celebrationsList, 'appendChild');

    try {
      loadMoreBtn.dispatchEvent(new MockEvent('click'));

      expect(celebrationsList.children.length).toBe(16);
      // First 8 DOM nodes must be the exact same instances
      for (let i = 0; i < 8; i++) {
        expect(celebrationsList.children[i]).toBe(initialCards[i]);
      }
      expect(cardRenderSpy).toHaveBeenCalledTimes(8);
      expect(appendSpy).toHaveBeenCalledTimes(1);

      // Load final 4 cards
      loadMoreBtn.dispatchEvent(new MockEvent('click'));
      expect(celebrationsList.children.length).toBe(20);
      expect(cardRenderSpy).toHaveBeenCalledTimes(12);
      expect(appendSpy).toHaveBeenCalledTimes(2);

      // Calling append-only render again past the end performs zero DOM writes
      popup.renderCelebrationsPage(true);
      expect(celebrationsList.children.length).toBe(20);
      expect(cardRenderSpy).toHaveBeenCalledTimes(12);
      expect(appendSpy).toHaveBeenCalledTimes(2);
    } finally {
      cardRenderSpy.mockRestore();
      appendSpy.mockRestore();
    }
  });

  it('runs a full re-render on forceRefresh, handleSyncAllEvents, and external DOM clear', async () => {
    const mockEvents = Array.from({ length: 10 }, (_, i) => ({
      id: `refresh-evt-${i + 1}`,
      recipientName: `Refresh Friend ${i + 1}`,
      celebrationType: 'birthday',
      date: '2026-10-15',
      daysUntil: i + 1,
    }));

    env.document.readyState = 'loading';
    jest.resetModules();
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
    storage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    storage.saveCachedCelebrations(mockEvents);
    popup = require('../../extension/popup/popup.js');

    await popup.init();

    const celebrationsList = env.document.getElementById('celebrationsList')!;
    const firstRenderCard0 = celebrationsList.children[0];
    expect(celebrationsList.children.length).toBe(8);

    // forceRefresh should re-render even when cached reference matches
    await popup.refreshCelebrations(undefined, true);
    expect(celebrationsList.children.length).toBe(8);
    expect(celebrationsList.children[0]).not.toBe(firstRenderCard0);

    // External DOM clear before append-only render falls back to full render
    celebrationsList.innerHTML = '';
    popup.renderCelebrationsPage(true);
    expect(celebrationsList.children.length).toBe(8);
    const afterFallbackCard0 = celebrationsList.children[0];

    // handleSyncAllEvents should run a full re-render with newly synced events
    env.chrome.tabs._messageHandler = () => ({
      ok: true,
      celebrations: [
        {
          id: 'synced-1',
          recipientName: 'Synced Person',
          celebrationType: 'anniversary',
          date: '2026-11-01',
          daysUntil: 12,
        },
      ],
    });
    env.chrome.identity.getAuthToken = (_options: any, cb: (token: string | null) => void) =>
      cb(null);

    const setTimeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation(((fn: any) => {
      if (typeof fn === 'function') fn();
      return 0 as any;
    }) as any);

    try {
      await popup.handleSyncAllEvents(false, false);
      // DOM tab sync merges newly scanned events with existing dated cached celebrations
      expect(celebrationsList.children.length).toBe(8);
      expect(celebrationsList.children[0]).not.toBe(afterFallbackCard0);
      const persisted = await storage.getCachedCelebrationsAsync();
      expect(persisted.some((ev: any) => ev.recipientName === 'Synced Person')).toBe(true);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it('surfaces clear status feedback when DOM tab sync succeeds or when no Google Calendar tab is open', async () => {
    let syncFeedback = env.document.getElementById('syncFeedback');
    if (!syncFeedback) {
      syncFeedback = env.document.createElement('div');
      syncFeedback.id = 'syncFeedback';
      env.document.body.appendChild(syncFeedback);
    }
    const syncSpy = jest.spyOn(storage, 'syncAllCelebrations').mockResolvedValueOnce({
      ok: true,
      source: 'dom_tab',
      usedActiveTab: true,
      fromCache: false,
      stale: false,
      lastSyncedAt: Date.now(),
      data: {
        status: 'ok',
        sync: {
          source: 'dom_tab',
          usedActiveTab: true,
          addedCount: 2,
          mergedWithCache: true,
          events: [
            { id: 'e1', recipientName: 'Alice', celebrationType: 'birthday', date: '2027-02-14' },
            { id: 'e2', recipientName: 'Maya', celebrationType: 'birthday', date: null },
            { id: 'e3', recipientName: 'Noah', celebrationType: 'anniversary', date: '2027-03-01' },
          ],
        },
      },
    });

    try {
      await popup.handleSyncAllEvents(false, false);
      expect(syncFeedback.textContent).toContain('Synced from active Google Calendar tab');
      expect(syncFeedback.textContent).toContain('3 celebrations');
      expect(syncFeedback.textContent).toContain('2 new');

      syncSpy.mockResolvedValueOnce({
        ok: true,
        source: 'cache',
        fromCache: true,
        stale: true,
        noCalendarTabOpen: true,
        error: 'OAuth unavailable',
        data: {
          status: 'ok',
          sync: {
            source: 'cache',
            fromCache: true,
            stale: true,
            noCalendarTabOpen: true,
            events: [
              { id: 'e1', recipientName: 'Alice', celebrationType: 'birthday', date: '2027-02-14' },
            ],
          },
        },
      });
      await popup.handleSyncAllEvents(false, false);
      expect(syncFeedback.textContent).toContain('Showing cached celebrations');
      expect(syncFeedback.textContent).toContain('No Google Calendar tab is open');

      syncSpy.mockResolvedValueOnce({
        ok: false,
        source: 'none',
        noCalendarTabOpen: true,
        error: 'OAuth unavailable',
      });
      await popup.handleSyncAllEvents(false, false);
      expect(syncFeedback.textContent).toContain('Live sync failed');
      expect(syncFeedback.textContent).toContain('No Google Calendar tab is open');
    } finally {
      syncSpy.mockRestore();
    }
  });

  it('renders greeting composer, Copy/WhatsApp/Email share bar, and Gift Cards ($15-$100) vs Flowers switcher on celebration cards', () => {
    const container = env.document.getElementById('celebrationsList')!;
    const card = expandCard(
      popup.renderCelebrationCard(
        {
          id: 'evt-hub-1',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: '2026-10-15',
          daysUntil: 3,
        },
        container
      )
    );

    const textarea = card.querySelector('.greeting-preview-box') as any;
    const tonePills = card.querySelectorAll('.popup-tone-pill');
    const relSelect = card.querySelector('.popup-relationship-select') as any;
    const regenBtn = card.querySelector('.popup-btn-regenerate') as any;
    const copyBtn = card.querySelector('.btn-popup-copy') as any;
    const waLink = card.querySelector('.btn-popup-whatsapp') as any;
    const emailLink = card.querySelector('.btn-popup-email') as any;

    expect(textarea).not.toBeNull();
    expect(textarea.value).toContain('Sarah');
    expect(tonePills.length).toBe(3);
    expect(relSelect).not.toBeNull();
    expect(regenBtn).not.toBeNull();
    expect(copyBtn).not.toBeNull();
    expect(waLink.href).toContain('https://api.whatsapp.com/send?text=');
    expect(emailLink.href).toContain('mailto:?subject=');

    // Changing tone updates textarea and WhatsApp share URL
    const formalPill = Array.from(tonePills).find((p: any) => p.dataset.tone === 'formal') as any;
    formalPill.dispatchEvent(new MockEvent('click'));
    expect(textarea.value).toContain('continued success');
    expect(decodeURIComponent(waLink.href)).toContain('continued success');

    // Clicking Regenerate cycles tone and updates textarea
    const beforeRegen = textarea.value;
    regenBtn.dispatchEvent(new MockEvent('click'));
    expect(textarea.value).not.toBe(beforeRegen);

    // Verify Gift Cards vs Flowers tabs and $15/$25/$50/$100 tiers when verified gift cards are enabled
    core.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    try {
      const enabledCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'evt-hub-2',
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            date: '2026-10-15',
            daysUntil: 3,
          },
          container
        )
      );
      const giftTabs = enabledCard.querySelectorAll('.popup-gift-tab');
      expect(giftTabs.length).toBe(3);
      const tierPills = enabledCard.querySelectorAll('.tier-chip');
      const tierTexts = Array.from(tierPills).map((p: any) => p.textContent);
      expect(tierTexts).toEqual(expect.arrayContaining(['$15', '$25', '$50', '$100']));

      const allTab = Array.from(giftTabs).find((t: any) => t.dataset.tab === 'all') as any;
      const flowersTab = Array.from(giftTabs).find((t: any) => t.dataset.tab === 'flowers') as any;
      expect(allTab.getAttribute('aria-selected')).toBe('true');
      flowersTab.dispatchEvent(new MockEvent('click'));
      expect(flowersTab.getAttribute('aria-selected')).toBe('true');
    } finally {
      core.resetPartnerCredentials();
    }
  });

  it('persists empty reminders [] and shows "Reminders turned off" when all reminder checkboxes are unchecked, and saves autoEnrichBackground toggle', async () => {
    const r14 = env.document.getElementById('remind14d') as any;
    const r7 = env.document.getElementById('remind7d') as any;
    const r3 = env.document.getElementById('remind3d') as any;
    const r1 = env.document.getElementById('remind1d') as any;
    const autoEnrichToggle = env.document.getElementById('autoEnrichToggle') as any;
    const feedback = env.document.getElementById('connectionFeedback') as any;

    expect(autoEnrichToggle).not.toBeNull();
    expect(autoEnrichToggle.checked).toBe(false);

    r14.checked = false;
    r7.checked = false;
    r3.checked = false;
    r1.checked = false;
    autoEnrichToggle.checked = false;

    await popup.savePopupSettings();

    const saved = await storage.getSettings();
    expect(saved.reminders).toEqual([]);
    expect(saved.autoEnrichBackground).toBe(false);
    expect(feedback.textContent).toContain('Reminders turned off');

    // Enabling auto-enrich toggle persists true
    autoEnrichToggle.checked = true;
    await popup.savePopupSettings();
    const updated = await storage.getSettings();
    expect(updated.autoEnrichBackground).toBe(true);
    expect(updated.reminders).toEqual([]);
  });

  it('renders per-event Add Links & Reminders / Remove Gift Links buttons on editable cards and Create Editable Reminder Copy on read-only cards', async () => {
    const container = env.document.getElementById('celebrationsList')!;
    container.innerHTML = '';

    const enrichSpy = jest.spyOn(storage, 'enrichCalendarEvent').mockResolvedValue({
      ok: true,
      eventId: 'evt-editable-card',
      description: 'User note\n<!-- autogifter:start -->links<!-- autogifter:end -->',
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 9420 }] },
    });
    const undoSpy = jest.spyOn(storage, 'undoEventEnrichment').mockResolvedValue({
      ok: true,
      mode: 'snapshot_restored',
      eventId: 'evt-editable-card',
      calendarId: 'primary',
      description: 'User note',
    });
    const copySpy = jest.spyOn(storage, 'createEditableReminderCopy').mockResolvedValue({
      ok: true,
      eventId: 'evt-copy-created',
    });
    const snapsSpy = jest.spyOn(storage, 'getEnrichmentSnapshots').mockResolvedValue([]);

    try {
      const editableCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'evt-editable-card',
            calendarId: 'primary',
            isReadOnly: false,
            recipientName: 'Maya',
            celebrationType: 'birthday',
            date: '2026-10-20',
            daysUntil: 5,
            description: 'User note',
          },
          container
        )
      );

      const enrichBtn = editableCard.querySelector('.btn-enrich-event') as any;
      expect(enrichBtn).not.toBeNull();
      expect(enrichBtn.textContent).toContain('Enrich Event');
      expect(editableCard.querySelector('.btn-undo-enrichment')).toBeNull();

      enrichBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 10));
      expect(enrichSpy).toHaveBeenCalledTimes(1);
      expect(editableCard.querySelector('.card-action-feedback')!.textContent).toContain(
        'Event enriched'
      );

      // Card swaps in place to emerald status bar + Undo Enrichment button
      const enrichedBar = editableCard.querySelector('.card-enriched-bar') as any;
      expect(enrichedBar).not.toBeNull();
      expect(enrichedBar.textContent).toContain('Enriched · Original alarms kept');
      const undoBtn = editableCard.querySelector('.btn-undo-enrichment') as any;
      expect(undoBtn).not.toBeNull();
      expect(undoBtn.textContent).toContain('Undo Enrichment');

      undoBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 10));
      expect(undoSpy).toHaveBeenCalledTimes(1);
      expect(editableCard.querySelector('.card-action-feedback')!.textContent).toContain(
        'Enrichment undone'
      );
      // Card swaps back to Enrich Event button
      expect(editableCard.querySelector('.btn-enrich-event')).not.toBeNull();

      const readOnlyCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'evt-ro-card',
            calendarId: 'en.usa#holiday@group.v.calendar.google.com',
            isReadOnly: true,
            recipientName: 'Mom',
            celebrationType: 'mothers_day',
            date: '2026-05-10',
            daysUntil: 8,
          },
          container
        )
      );

      const copyBtn = readOnlyCard.querySelector('.btn-create-copy') as any;
      expect(copyBtn).not.toBeNull();
      expect(copyBtn.textContent).toContain('Create Editable Reminder Copy');
      expect(readOnlyCard.querySelector('.btn-enrich-event')).toBeNull();

      copyBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 10));
      expect(copySpy).toHaveBeenCalledTimes(1);
      expect(readOnlyCard.querySelector('.card-action-feedback')!.textContent).toContain(
        'Editable reminder copy added'
      );
      // Read-only card swaps to Undo Enrichment button for the companion copy
      expect(readOnlyCard.querySelector('.btn-undo-enrichment')).not.toBeNull();
    } finally {
      enrichSpy.mockRestore();
      undoSpy.mockRestore();
      copySpy.mockRestore();
      snapsSpy.mockRestore();
    }
  });

  it('recomputes dynamic local countdowns and formats Today, Tomorrow, In N days, and Date unavailable without (in 0d)', () => {
    const refNow = new Date(2026, 11, 10, 22, 15, 0); // Dec 10, 2026 22:15 local
    expect(popup.formatCelebrationDateLabel({ date: '2026-12-10', daysUntil: 99 }, refNow)).toBe(
      'Dec 10 · Today'
    );
    expect(popup.formatCelebrationDateLabel({ date: '2026-12-11', daysUntil: 99 }, refNow)).toBe(
      'Dec 11 · Tomorrow'
    );
    expect(popup.formatCelebrationDateLabel({ date: '2026-12-14', daysUntil: 1 }, refNow)).toBe(
      'Dec 14 · In 4 days'
    );
    expect(
      popup.formatCelebrationDateLabel(
        { date: null, daysUntil: null, dateSource: 'dom_unknown' },
        refNow
      )
    ).toBe('Date unavailable · Scanned from open tab');
    expect(popup.formatCelebrationDateLabel({ date: null, daysUntil: null }, refNow)).toBe(
      'Date unavailable'
    );
    expect(
      popup.formatCelebrationDateLabel({ date: '2026-12-10', daysUntil: 0 }, refNow)
    ).not.toContain('(in 0d)');

    // Fallback to CoreEngine when AutoGifterStorage is mocked without date helpers
    const origParse = storage.parseLocalDateString;
    const origCompute = storage.computeDaysUntilLocalDate;
    try {
      delete storage.parseLocalDateString;
      delete storage.computeDaysUntilLocalDate;
      expect(popup.formatCelebrationDateLabel({ date: '2026-12-11', daysUntil: 99 }, refNow)).toBe(
        'Dec 11 · Tomorrow'
      );
      expect(popup.formatCelebrationDateLabel({ date: '2026-02-30', daysUntil: 5 }, refNow)).toBe(
        'Date unavailable'
      );
    } finally {
      storage.parseLocalDateString = origParse;
      storage.computeDaysUntilLocalDate = origCompute;
    }
  });

  it('reflects real OAuth state on init() (Not Connected when unauthenticated & empty, Cached when unauthenticated with cache)', async () => {
    await storage.clearSettings();
    env.chrome.identity.getAuthToken = (_opts: any, cb: (token: string | null) => void) => {
      env.chrome.runtime.lastError = { message: 'User interaction required' };
      cb(null);
      env.chrome.runtime.lastError = null;
    };

    await popup.init();
    const statusPill = env.document.getElementById('statusPill')!;
    expect(statusPill.textContent).toContain('Not Connected');
    expect(statusPill.classList.contains('idle')).toBe(true);
    expect(statusPill.classList.contains('connected')).toBe(false);

    // Now seed cache while still unauthenticated -> should show Cached pill
    const futureDate = storage.formatLocalDateString(
      new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    );
    await storage.saveCachedCelebrations([
      {
        id: 'cached-only-1',
        recipientName: 'Priya',
        celebrationType: 'birthday',
        date: futureDate,
        daysUntil: 3,
      },
    ]);
    await popup.init();
    expect(statusPill.textContent).toContain('Cached');
    expect(statusPill.className).toContain('cached');
  });

  it('renders amber cache fallback banner without raw stack traces and wires Retry Sync button', async () => {
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    env.document.body.appendChild(syncFeedback);

    const futureDate = storage.formatLocalDateString(
      new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    );
    const syncSpy = jest
      .spyOn(storage, 'syncAllCelebrations')
      .mockResolvedValueOnce({
        ok: true,
        source: 'cache',
        fromCache: true,
        stale: true,
        error:
          'HTTP 401 Invalid Credentials\n    at fetchCalendarEvents (extension/storage.js:123:4)',
        lastSyncedAt: Date.now() - 120000,
        data: {
          status: 'ok',
          sync: {
            scanned: 1,
            enriched: 1,
            fromCache: true,
            stale: true,
            error: 'HTTP 401 Invalid Credentials',
            events: [
              {
                id: 'cached-fallback-1',
                recipientName: 'Elena',
                celebrationType: 'birthday',
                date: futureDate,
                daysUntil: 2,
              },
            ],
          },
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        source: 'oauth',
        stale: false,
        error: null,
        lastSyncedAt: Date.now(),
        data: {
          status: 'ok',
          sync: {
            scanned: 1,
            enriched: 1,
            events: [
              {
                id: 'live-retry-1',
                recipientName: 'Elena',
                celebrationType: 'birthday',
                date: futureDate,
                daysUntil: 2,
              },
            ],
          },
        },
      });

    try {
      await popup.handleSyncAllEvents(true, false);

      const statusPill = env.document.getElementById('statusPill')!;
      expect(statusPill.textContent).toContain('Cached');
      expect(statusPill.className).toContain('cached');

      expect(syncFeedback.className).toContain('warning');
      expect(syncFeedback.textContent).toContain('Showing cached celebrations');
      expect(syncFeedback.textContent).toContain('Google Calendar access expired');
      // Must never expose raw stack traces in UI
      expect(syncFeedback.textContent).not.toContain('extension/storage.js');

      const retryBtn = syncFeedback.querySelector('.btn-retry-sync') as any;
      expect(retryBtn).not.toBeNull();
      expect(retryBtn.textContent).toBe('Retry Sync');

      // Clicking Retry Sync triggers a fresh interactive sync and upgrades to Connected
      retryBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 20));
      expect(syncSpy).toHaveBeenCalledTimes(2);
      expect(statusPill.textContent).toContain('Connected');
      expect(statusPill.className).toContain('connected');
    } finally {
      syncSpy.mockRestore();
    }
  });

  it('drives progress bar from stage-based onProgress callbacks without setInterval and hides #syncFeedback during active sync', async () => {
    const progressContainer = env.document.createElement('div');
    progressContainer.id = 'syncProgressContainer';
    progressContainer.classList.add('hidden');
    const progressBar = env.document.createElement('div');
    progressBar.id = 'syncProgressBar';
    const progressPct = env.document.createElement('span');
    progressPct.id = 'syncProgressPercent';
    const progressStatus = env.document.createElement('span');
    progressStatus.id = 'syncProgressStatus';
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    syncFeedback.className = 'sync-feedback success';
    syncFeedback.textContent = 'Stale message';
    env.document.body.appendChild(progressContainer);
    env.document.body.appendChild(progressBar);
    env.document.body.appendChild(progressPct);
    env.document.body.appendChild(progressStatus);
    env.document.body.appendChild(syncFeedback);

    const setIntervalSpy = jest.spyOn(global, 'setInterval');
    const observedStates: Array<{
      indeterminate: boolean;
      pct: string;
      status: string;
      feedbackHidden: boolean;
      progressHidden: boolean;
    }> = [];

    const syncSpy = jest
      .spyOn(storage, 'syncAllCelebrations')
      .mockImplementation(async (_days: any, opts: any) => {
        opts.onProgress({
          stage: 'fetching',
          label: 'Scanning Google Calendar...',
          indeterminate: true,
        });
        observedStates.push({
          indeterminate: progressBar.classList.contains('indeterminate'),
          pct: progressPct.textContent || '',
          status: progressStatus.textContent || '',
          feedbackHidden: syncFeedback.classList.contains('hidden'),
          progressHidden: progressContainer.classList.contains('hidden'),
        });

        opts.onProgress({
          stage: 'enriching',
          label: 'Enriching 2 of 4 celebrations...',
          current: 2,
          total: 4,
          percent: 50,
          indeterminate: false,
        });
        observedStates.push({
          indeterminate: progressBar.classList.contains('indeterminate'),
          pct: progressPct.textContent || '',
          status: progressStatus.textContent || '',
          feedbackHidden: syncFeedback.classList.contains('hidden'),
          progressHidden: progressContainer.classList.contains('hidden'),
        });

        return {
          ok: true,
          source: 'oauth',
          data: { status: 'ok', sync: { scanned: 4, enriched: 4, events: [] } },
        };
      });

    try {
      await popup.handleSyncAllEvents(true, false);
      expect(setIntervalSpy).not.toHaveBeenCalled();
      expect(observedStates[0]).toEqual({
        indeterminate: true,
        pct: '',
        status: 'Scanning Google Calendar...',
        feedbackHidden: true,
        progressHidden: false,
      });
      expect(observedStates[1]).toEqual({
        indeterminate: false,
        pct: '2/4',
        status: 'Enriching 2 of 4 celebrations...',
        feedbackHidden: true,
        progressHidden: false,
      });
      // After completion: progress hides immediately and single summary banner appears
      expect(progressContainer.classList.contains('hidden')).toBe(true);
      expect(syncFeedback.classList.contains('hidden')).toBe(false);
      expect(syncFeedback.className).toContain('success');
    } finally {
      setIntervalSpy.mockRestore();
      syncSpy.mockRestore();
    }
  });

  it('renders delivery policy banner, service fee notice, date-aware cart links, and digital fallback link on popup cards', () => {
    core.configurePartnerCredentials({
      GIFTCARDS_COM_AFFILIATE_ID: 'prod_gc_123',
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    try {
      const container = env.document.createElement('div');
      const futureCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'evt-policy-future',
            recipientName: 'Maya',
            celebrationType: 'birthday',
            date: '2026-12-12',
            daysUntil: 3,
            now: new Date(2026, 11, 9, 10, 0, 0),
          },
          container
        )
      );

      const flowerSection = futureCard.querySelector('.flowers-section');
      const giftCardSection = futureCard.querySelector('.giftcard-section');
      const banner = flowerSection?.querySelector('.popup-delivery-policy-banner');
      expect(banner).not.toBeNull();
      expect(banner?.textContent).toContain('US & Canada local florist delivery');
      expect(banner?.textContent).toContain('Service fee applies at checkout');
      expect(banner?.textContent).toContain('Sat, Dec 12 (in 3 days)');
      expect(banner?.dataset.cutoffStatus).toBe('scheduled_open');
      expect(giftCardSection?.querySelector('.popup-delivery-policy-banner')).toBeNull();

      const flowerCard = flowerSection?.querySelector('.bouquet-card');
      expect(flowerCard?.getAttribute('href')).toContain('delivery_date=2026-12-12');

      const fallbackBtn = flowerSection?.querySelector('.popup-digital-fallback-link') as any;
      expect(fallbackBtn).not.toBeNull();
      expect(fallbackBtn?.tagName).toBe('BUTTON');
      expect(fallbackBtn?.type).toBe('button');
      expect(fallbackBtn?.getAttribute('href')).toBeNull();
      expect(fallbackBtn?.textContent).toContain('Switch to digital gift cards');

      // Clicking fallback button switches to Digital Gift Cards tab in place and hides Flowers panel (and banner)
      const giftTabs = futureCard.querySelectorAll('.popup-gift-tab');
      const gcTab = giftTabs.find((t: any) => t.dataset.tab === 'giftcards') as any;
      const flTab = giftTabs.find((t: any) => t.dataset.tab === 'flowers') as any;
      const focusSpy = jest.fn();
      gcTab.focus = focusSpy;
      fallbackBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(gcTab.getAttribute('aria-selected')).toBe('true');
      expect(flTab.getAttribute('aria-selected')).toBe('false');
      expect(giftCardSection?.classList.contains('popup-panel-hidden')).toBe(false);
      expect(flowerSection?.classList.contains('popup-panel-hidden')).toBe(true);
      expect(focusSpy).toHaveBeenCalledTimes(1);

      // Past-cutoff same-day Saturday card shows warning banner inside Flowers section
      const missedCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'evt-policy-missed',
            recipientName: 'Dan',
            celebrationType: 'birthday',
            date: '2026-12-12',
            daysUntil: 0,
            now: new Date(2026, 11, 12, 15, 30, 0),
          },
          container
        )
      );
      const missedBanner = missedCard
        .querySelector('.flowers-section')
        ?.querySelector('.popup-delivery-policy-banner');
      expect(missedBanner?.classList.contains('warning')).toBe(true);
      expect(missedBanner?.dataset.cutoffStatus).toBe('same_day_missed');
      expect(missedBanner?.textContent).toContain('Past 2:00 PM cutoff');
    } finally {
      core.resetPartnerCredentials();
    }
  });

  it('supports inline delivery date picker, Saturday/Monday quick-shift chips, overdue default shifting, and live 60s countdown in popup cards', () => {
    jest.useFakeTimers();
    try {
      const container = env.document.createElement('div');
      // Sunday, May 17, 2026 (now = Thu, May 14, 2026 at 10:00 AM)
      const sundayCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'evt-sunday-shift',
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            date: '2026-05-17',
            daysUntil: 3,
            now: new Date(2026, 4, 14, 10, 0, 0),
          },
          container
        )
      );

      const flowerSection = sundayCard.querySelector('.flowers-section');
      const dateInput = flowerSection?.querySelector('.popup-delivery-date-input') as any;
      const shiftChips = flowerSection?.querySelectorAll('.popup-delivery-shift-chip') || [];
      expect(dateInput).not.toBeNull();
      expect(dateInput.getAttribute('aria-label')).toBe('Delivery date');
      expect(dateInput.value).toBe('2026-05-16');
      expect(shiftChips.length).toBe(2);
      expect(shiftChips[0].dataset.deliveryDate).toBe('2026-05-16');
      expect(shiftChips[0].getAttribute('aria-pressed')).toBe('true');
      expect(shiftChips[1].dataset.deliveryDate).toBe('2026-05-18');
      expect(shiftChips[1].getAttribute('aria-pressed')).toBe('false');

      // Initial FloristOne links default to shifted Saturday instead of Sunday
      const initialLinks = flowerSection?.querySelectorAll('.bouquet-card') || [];
      expect(initialLinks.length).toBeGreaterThan(0);
      initialLinks.forEach((link: any) => {
        expect(link.getAttribute('href')).toContain('delivery_date=2026-05-16');
      });

      // Click Monday shift chip -> updates input and all FloristOne links immediately
      shiftChips[1].dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(dateInput.value).toBe('2026-05-18');
      const shiftedLinks = flowerSection?.querySelectorAll('.bouquet-card') || [];
      shiftedLinks.forEach((link: any) => {
        expect(link.getAttribute('href')).toContain('delivery_date=2026-05-18');
      });

      // Change inline date input directly -> updates all FloristOne links immediately
      dateInput.value = '2026-05-19';
      dateInput.dispatchEvent(new MockEvent('change', { bubbles: true }));
      const pickedLinks = flowerSection?.querySelectorAll('.bouquet-card') || [];
      pickedLinks.forEach((link: any) => {
        expect(link.getAttribute('href')).toContain('delivery_date=2026-05-19');
      });

      // Overdue/past event defaults to next valid business day instead of expired event date
      const overdueCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'evt-overdue-shift',
            recipientName: 'Alex',
            celebrationType: 'birthday',
            date: '2026-05-13',
            daysUntil: -1,
            now: new Date(2026, 4, 14, 10, 0, 0),
          },
          container
        )
      );
      const overdueLinks =
        overdueCard.querySelector('.flowers-section')?.querySelectorAll('.bouquet-card') || [];
      expect(overdueLinks.length).toBeGreaterThan(0);
      overdueLinks.forEach((link: any) => {
        expect(link.getAttribute('href')).not.toContain('delivery_date=2026-05-13');
        expect(link.getAttribute('href')).toContain('delivery_date=2026-05-14');
      });

      // Same-day open event shows live countdown and cleans up timer on pagehide
      const sameDayCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'evt-same-day-timer',
            recipientName: 'Nina',
            celebrationType: 'birthday',
            date: '2026-05-14',
            daysUntil: 0,
            now: new Date(2026, 4, 14, 12, 46, 0),
          },
          container
        )
      );
      const countdownEl = sameDayCard
        .querySelector('.flowers-section')
        ?.querySelector('.popup-policy-countdown');
      expect(countdownEl?.textContent).toBe('Order within 2h 14m for same-day delivery');
      expect(jest.getTimerCount()).toBeGreaterThan(0);

      popup.renderCelebrationsPage();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('omits popup digital fallback tab-switch button and gift card section without affiliate credentials and includes dark-mode rules in popup.css', () => {
    core.resetPartnerCredentials();
    const container = env.document.createElement('div');
    const card = expandCard(
      popup.renderCelebrationCard(
        {
          id: 'evt-no-partners',
          recipientName: 'Alex',
          celebrationType: 'birthday',
          date: '2026-12-15',
          daysUntil: 5,
          now: new Date(2026, 11, 10, 10, 0, 0),
        },
        container
      )
    );
    expect(card.querySelector('.popup-digital-fallback-link')).toBeNull();
    expect(card.querySelector('.giftcard-section')).toBeNull();
    expect(card.querySelector('.flowers-section')?.classList.contains('popup-panel-hidden')).toBe(
      false
    );
    expect(
      card.querySelector('.flowers-section')?.querySelector('.popup-delivery-policy-banner')
    ).not.toBeNull();

    const css = fs.readFileSync(path.resolve(__dirname, '../../extension/popup/popup.css'), 'utf8');
    const darkIdx = css.indexOf('@media (prefers-color-scheme: dark)');
    expect(darkIdx).toBeGreaterThan(-1);
    const darkBlock = css.slice(darkIdx);
    expect(darkBlock).toContain('.popup-delivery-policy-banner');
    expect(darkBlock).toContain('.popup-delivery-policy-banner.warning');
    expect(darkBlock).toContain('.popup-digital-fallback-link');
    expect(darkBlock).toContain('.status-pill.checking');
    expect(darkBlock).toContain('.status-pill.cached');
    expect(darkBlock).toContain('.status-pill.not-connected');
    expect(darkBlock).toContain('.status-pill.error');
    expect(darkBlock).toContain('.sync-feedback.warning');
    expect(darkBlock).toContain('.btn-retry-sync');
  });

  it('declares Quick-Add, Import, address-less, and share-hint error dark overrides after their light base rules in popup.css', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../extension/popup/popup.css'), 'utf8');
    const lastDarkIdx = css.lastIndexOf('@media (prefers-color-scheme: dark)');
    expect(lastDarkIdx).toBeGreaterThan(-1);

    const beforeLastDark = css.slice(0, lastDarkIdx);
    const lastDarkBlock = css.slice(lastDarkIdx);

    const baseSelectors = [
      '.btn-quick-add-toggle',
      '.btn-quick-add-toggle.active',
      '.creator-card',
      '.creator-tabs',
      '.creator-input',
      '.occasion-pill-btn',
      '.import-dropzone',
      '.import-dropzone:hover',
      '.import-progress-text',
      '.contacts-sync-help-link',
      '.popup-address-mode-toggle',
      '.popup-addressless-panel',
      '.popup-addressless-chip',
      '.popup-share-hint.error',
    ];

    for (const selector of baseSelectors) {
      const basePos = beforeLastDark.lastIndexOf(selector);
      const darkPos = lastDarkBlock.indexOf(selector);
      expect(basePos).toBeGreaterThan(-1);
      expect(darkPos).toBeGreaterThan(-1);
      expect(lastDarkIdx + darkPos).toBeGreaterThan(basePos);
    }

    expect(lastDarkBlock).toContain('color: #fda4af');
    expect(lastDarkBlock).toContain('color: #fb7185');
    expect(lastDarkBlock).toContain('border-color: var(--popup-border-strong)');
  });

  it('persists syncWindowDays (30/90/365) and selectedCalendarIds from Settings Drawer and displays calendar labels on cards', async () => {
    const settingsDrawer = env.document.getElementById('settingsDrawer')!;

    const syncWindowGroup = env.document.createElement('div');
    syncWindowGroup.id = 'syncWindowGroup';
    [30, 90, 365].forEach((d) => {
      const btn = env.document.createElement('button');
      btn.className = 'sync-window-btn' + (d === 365 ? ' active' : '');
      btn.dataset.days = String(d);
      btn.textContent = `${d} days`;
      syncWindowGroup.appendChild(btn);
    });

    const calendarsList = env.document.createElement('div');
    calendarsList.id = 'calendarsList';
    settingsDrawer.appendChild(syncWindowGroup);
    settingsDrawer.appendChild(calendarsList);

    await storage.saveCachedCalendars([
      {
        id: 'primary',
        summary: 'Primary Calendar',
        primary: true,
        accessRole: 'owner',
        isReadOnly: false,
        selected: true,
      },
      {
        id: 'addressbook#contacts@group.v.calendar.google.com',
        summary: 'Contacts Birthdays',
        primary: false,
        accessRole: 'reader',
        isReadOnly: true,
        selected: true,
      },
      {
        id: 'work@company.com',
        summary: 'Work Calendar',
        primary: false,
        accessRole: 'writer',
        isReadOnly: false,
        selected: true,
      },
    ]);

    await popup.init();

    // Select 90-day window
    const btn90 = Array.from(syncWindowGroup.querySelectorAll('.sync-window-btn')).find(
      (b: any) => b.dataset.days === '90'
    ) as any;
    expect(btn90).toBeDefined();
    btn90.dispatchEvent(new MockEvent('click'));

    // Uncheck Work Calendar
    const calCheckboxes = calendarsList.querySelectorAll('.calendar-checkbox') as any[];
    expect(calCheckboxes).toHaveLength(3);
    const workCb = calCheckboxes.find((cb: any) => cb.value === 'work@company.com');
    expect(workCb).toBeDefined();
    workCb.checked = false;
    workCb.dispatchEvent(new MockEvent('change'));

    const saveBtn = env.document.getElementById('saveSettingsBtn')!;
    expect(saveBtn.textContent).toContain('Save & Sync 2 Calendars');

    await popup.savePopupSettings();

    const persisted = await storage.getSettings();
    expect(persisted.syncWindowDays).toBe(90);
    expect(persisted.selectedCalendarIds).toEqual([
      'primary',
      'addressbook#contacts@group.v.calendar.google.com',
    ]);

    // Verify source calendar label renders on read-only celebration card
    const listContainer = env.document.getElementById('celebrationsList')!;
    listContainer.innerHTML = '';
    const mayaCard = popup.renderCelebrationCard(
      {
        id: 'evt-maya',
        calendarId: 'addressbook#contacts@group.v.calendar.google.com',
        calendarName: 'Contacts Birthdays',
        isReadOnly: true,
        recipientName: 'Maya Chen',
        celebrationType: 'birthday',
        date: '2026-12-19',
        daysUntil: 9,
        now: new Date(2026, 11, 10, 10, 0, 0),
      },
      listContainer
    );
    expect(mayaCard.querySelector('.card-date')!.textContent).toBe(
      'Dec 19 · In 9 days · Contacts Birthdays'
    );
  });

  it('syncs aria-pressed on popup region toggle buttons and exposes role="group" + aria-pressed on budget tier pills', async () => {
    core.configurePartnerCredentials({
      AMAZON_ASSOCIATES_TAG: 'prod_amz-20',
    });
    const partnersSpy = jest
      .spyOn(core, 'getPartnersForSurface')
      .mockImplementation(({ region }: any) => ({
        region: region || 'US',
        isNorthAmerica: region !== 'GLOBAL',
        prioritizeDigitalGiftCards: false,
        digitalGiftCards: [
          {
            id: 'amazon',
            name: 'Amazon eGift Card',
            tagline: 'Instant email delivery',
            logoEmoji: '🎁',
            isGlobal: region === 'GLOBAL',
            regionLabel: region === 'GLOBAL' ? 'Global' : 'US',
          },
        ],
        floralPartners: [],
        floralAvailableInRegion: region !== 'GLOBAL',
        floralNotice: 'US & Canada delivery',
      }));
    const buildUrlSpy = jest
      .spyOn(core, 'buildPartnerUrl')
      .mockReturnValue('https://example.com/egift');

    try {
      const regionToggle = env.document.createElement('div');
      regionToggle.className = 'popup-region-toggle';
      regionToggle.setAttribute('role', 'group');
      regionToggle.setAttribute('aria-label', 'Recipient region');

      const usBtn = env.document.createElement('button');
      usBtn.id = 'regionUSBtn';
      usBtn.className = 'popup-region-btn active';
      usBtn.dataset.region = 'US';
      usBtn.setAttribute('aria-pressed', 'true');

      const globalBtn = env.document.createElement('button');
      globalBtn.id = 'regionGlobalBtn';
      globalBtn.className = 'popup-region-btn';
      globalBtn.dataset.region = 'GLOBAL';
      globalBtn.setAttribute('aria-pressed', 'false');

      regionToggle.appendChild(usBtn);
      regionToggle.appendChild(globalBtn);
      env.document.body.appendChild(regionToggle);

      await popup.init();
      await popup.refreshCelebrations(
        jest.fn().mockResolvedValue([
          {
            id: 'evt-aria-1',
            recipientName: 'Sarah',
            celebrationType: 'birthday',
            date: '2026-10-15',
            daysUntil: 3,
          },
        ])
      );

      popup.setRegion('GLOBAL');
      expect(globalBtn.classList.contains('active')).toBe(true);
      expect(globalBtn.getAttribute('aria-pressed')).toBe('true');
      expect(usBtn.classList.contains('active')).toBe(false);
      expect(usBtn.getAttribute('aria-pressed')).toBe('false');

      popup.setRegion('US');
      expect(usBtn.classList.contains('active')).toBe(true);
      expect(usBtn.getAttribute('aria-pressed')).toBe('true');
      expect(globalBtn.classList.contains('active')).toBe(false);
      expect(globalBtn.getAttribute('aria-pressed')).toBe('false');

      const card = expandCard(
        env.document.getElementById('celebrationsList')?.querySelector('.celebration-card')
      );
      expect(card).not.toBeNull();
      const tierGroup = card?.querySelector('.tier-chips-row');
      expect(tierGroup?.getAttribute('role')).toBe('group');
      expect(tierGroup?.getAttribute('aria-label')).toBe('Gift card budget');

      const tierBtns = card?.querySelectorAll('.tier-chip') || [];
      const tier25 = tierBtns.find((b: any) => b.dataset.amount === '25');
      const tier100 = tierBtns.find((b: any) => b.dataset.amount === '100');
      expect(tier25?.getAttribute('aria-pressed')).toBe('true');
      expect(tier100?.getAttribute('aria-pressed')).toBe('false');

      tier100?.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(tier25?.getAttribute('aria-pressed')).toBe('false');
      expect(tier100?.getAttribute('aria-pressed')).toBe('true');
    } finally {
      core.resetPartnerCredentials();
      partnersSpy.mockRestore();
      buildUrlSpy.mockRestore();
    }
  });

  it('exports PII-redacted local diagnostics JSON when #exportDiagnosticsBtn is clicked and shows success feedback', async () => {
    const exportedJson = JSON.stringify({
      exportedAt: '2026-12-29T12:00:00.000Z',
      logCount: 2,
      logs: [
        { surface: 'extension_popup', severity: 'ERROR', message: 'Popup failure' },
        { surface: 'extension_background', severity: 'ERROR', message: 'Sync failure' },
      ],
    });
    const mockTelemetry = {
      exportDiagnosticsJson: jest.fn().mockResolvedValue(exportedJson),
    };
    (global as any).AutoGifterTelemetry = mockTelemetry;

    const createObjectURLSpy = jest.fn().mockReturnValue('blob:mock-diagnostics-url');
    const revokeObjectURLSpy = jest.fn();
    const prevCreateObjectURL = (URL as any).createObjectURL;
    const prevRevokeObjectURL = (URL as any).revokeObjectURL;
    (URL as any).createObjectURL = createObjectURLSpy;
    (URL as any).revokeObjectURL = revokeObjectURLSpy;

    const clickedDownloads: Array<{ href: string; download: string }> = [];
    const origCreateElement = env.document.createElement.bind(env.document);
    jest.spyOn(env.document, 'createElement').mockImplementation((tag: string) => {
      const el: any = origCreateElement(tag);
      if (tag.toLowerCase() === 'a') {
        el.click = jest.fn(() => {
          clickedDownloads.push({ href: el.href, download: el.download });
        });
      }
      return el;
    });

    try {
      await popup.init();
      const exportBtn = env.document.getElementById('exportDiagnosticsBtn')!;
      exportBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 15));

      expect(mockTelemetry.exportDiagnosticsJson).toHaveBeenCalledTimes(1);
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-diagnostics-url');
      expect(clickedDownloads).toHaveLength(1);
      expect(clickedDownloads[0].href).toBe('blob:mock-diagnostics-url');
      expect(clickedDownloads[0].download).toMatch(/^yearly-diagnostics-\d{4}-\d{2}-\d{2}\.json$/);

      const feedback = env.document.getElementById('connectionFeedback')!;
      expect(feedback.className).toContain('success');
      expect(feedback.textContent).toContain('Diagnostics exported locally');
    } finally {
      delete (global as any).AutoGifterTelemetry;
      (URL as any).createObjectURL = prevCreateObjectURL;
      (URL as any).revokeObjectURL = prevRevokeObjectURL;
      jest.restoreAllMocks();
    }
  });

  it('displays error feedback in #connectionFeedback when local diagnostics export fails', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const mockTelemetry = {
      exportDiagnosticsJson: jest.fn().mockRejectedValue(new Error('Storage quota read failed')),
    };
    (global as any).AutoGifterTelemetry = mockTelemetry;

    try {
      await popup.init();
      const exportBtn = env.document.getElementById('exportDiagnosticsBtn')!;
      exportBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 15));

      const feedback = env.document.getElementById('connectionFeedback')!;
      expect(feedback.className).toContain('error');
      expect(feedback.textContent).toContain('Storage quota read failed');
      expect(exportBtn.disabled).toBe(false);
    } finally {
      delete (global as any).AutoGifterTelemetry;
      warnSpy.mockRestore();
    }
  });

  it('shows only #welcomeCard and hides #emptyState and #syncAllEventsBtn when unauthorized with zero celebrations', async () => {
    const syncBtn = env.document.createElement('button');
    syncBtn.id = 'syncAllEventsBtn';
    syncBtn.className = 'btn btn-sync';
    const welcomeCard = env.document.createElement('div');
    welcomeCard.id = 'welcomeCard';
    welcomeCard.className = 'welcome-card hidden';
    env.document.body.appendChild(syncBtn);
    env.document.body.appendChild(welcomeCard);

    env.chrome.identity.getAuthToken = (_options: any, cb: (token: string | null) => void) =>
      cb(null);

    env.document.readyState = 'loading';
    jest.resetModules();
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
    storage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    await storage.clearSettings();
    await storage.saveSettings({ hasConnectedCalendar: false });
    storage.saveCachedCelebrations([]);
    popup = require('../../extension/popup/popup.js');

    await popup.init();

    const emptyState = env.document.getElementById('emptyState')!;
    expect(welcomeCard.classList.contains('hidden')).toBe(false);
    expect(emptyState.classList.contains('hidden')).toBe(true);
    expect(syncBtn.classList.contains('hidden')).toBe(true);
  });

  it('hides #welcomeCard and shows #emptyState and #syncAllEventsBtn when authorized with zero celebrations', async () => {
    const syncBtn = env.document.createElement('button');
    syncBtn.id = 'syncAllEventsBtn';
    syncBtn.className = 'btn btn-sync hidden';
    const welcomeCard = env.document.createElement('div');
    welcomeCard.id = 'welcomeCard';
    welcomeCard.className = 'welcome-card';
    env.document.body.appendChild(syncBtn);
    env.document.body.appendChild(welcomeCard);

    env.chrome.identity.getAuthToken = (_options: any, cb: (token: string | null) => void) =>
      cb('mock-oauth-token');
    env.chrome.tabs._messageHandler = () => ({ ok: true, celebrations: [] });

    env.document.readyState = 'loading';
    jest.resetModules();
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
    storage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    await storage.clearSettings();
    await storage.saveSettings({ hasConnectedCalendar: true });
    storage.saveCachedCelebrations([]);
    popup = require('../../extension/popup/popup.js');

    const syncSpy = jest.spyOn(storage, 'syncAllCelebrations').mockResolvedValue({
      ok: true,
      source: 'oauth',
      fromCache: false,
      stale: false,
      error: null,
      data: { sync: { events: [], enriched: 0 } },
    });
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation((() => 0) as any);
    try {
      await popup.init();

      const emptyState = env.document.getElementById('emptyState')!;
      expect(welcomeCard.classList.contains('hidden')).toBe(true);
      expect(emptyState.classList.contains('hidden')).toBe(false);
      expect(syncBtn.classList.contains('hidden')).toBe(false);
    } finally {
      syncSpy.mockRestore();
      setTimeoutSpy.mockRestore();
    }
  });

  it('manages settings drawer aria-expanded, moves focus on open, and closes on Escape restoring focus', async () => {
    env.document.readyState = 'loading';
    jest.resetModules();
    core = require('../../extension/core/CoreEngine.js');
    (global as any).AutoGifterCore = core;
    storage = require('../../extension/storage.js');
    (global as any).AutoGifterStorage = storage;
    popup = require('../../extension/popup/popup.js');

    await popup.init();

    const settingsToggleBtn = env.document.getElementById('settingsToggleBtn')!;
    const settingsDrawer = env.document.getElementById('settingsDrawer')!;

    expect(settingsToggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(settingsDrawer.classList.contains('hidden')).toBe(true);

    // Open drawer via toggle button
    settingsToggleBtn.dispatchEvent(new MockEvent('click'));
    expect(settingsDrawer.classList.contains('hidden')).toBe(false);
    expect(settingsToggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(env.document.activeElement?.id).toBe('closeSettingsBtn');

    // Close drawer via Escape key and verify focus returns to toggle button
    const escEvent = new MockEvent('keydown', { key: 'Escape' });
    env.document.dispatchEvent(escEvent);
    expect(escEvent.defaultPrevented).toBe(true);
    expect(settingsDrawer.classList.contains('hidden')).toBe(true);
    expect(settingsToggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(env.document.activeElement?.id).toBe('settingsToggleBtn');
  });

  it('displays "Reminders paused" and keeps all checkboxes unchecked after init() reload when reminders is []', async () => {
    const r14 = env.document.getElementById('remind14d') as any;
    const r7 = env.document.getElementById('remind7d') as any;
    const r3 = env.document.getElementById('remind3d') as any;
    const r1 = env.document.getElementById('remind1d') as any;
    const feedback = env.document.getElementById('connectionFeedback') as any;

    r14.checked = false;
    r7.checked = false;
    r3.checked = false;
    r1.checked = false;

    await popup.savePopupSettings();
    expect(feedback.textContent).toContain('Reminders paused');

    // Re-initialize popup and verify empty reminders [] is preserved instead of reverting to [7, 3]
    await popup.init();
    expect(r14.checked).toBe(false);
    expect(r7.checked).toBe(false);
    expect(r3.checked).toBe(false);
    expect(r1.checked).toBe(false);
  });

  it('updates #syncProgressBar aria-valuenow on determinate progress and omits it while indeterminate', () => {
    const progressContainer = env.document.createElement('div');
    progressContainer.id = 'syncProgressContainer';
    progressContainer.className = 'sync-progress-container hidden';

    const progressBar = env.document.createElement('div');
    progressBar.id = 'syncProgressBar';
    progressBar.setAttribute('role', 'progressbar');
    progressBar.setAttribute('aria-valuemin', '0');
    progressBar.setAttribute('aria-valuemax', '100');
    progressBar.setAttribute('aria-valuenow', '0');

    const progressPct = env.document.createElement('span');
    progressPct.id = 'syncProgressPercent';
    const progressStatus = env.document.createElement('span');
    progressStatus.id = 'syncProgressStatus';

    progressContainer.appendChild(progressStatus);
    progressContainer.appendChild(progressPct);
    progressContainer.appendChild(progressBar);
    env.document.body.appendChild(progressContainer);

    // Determinate numeric progress
    popup.updateSyncProgress(64, '🔍 Scanning Google Calendar...');
    expect(progressContainer.classList.contains('hidden')).toBe(false);
    expect(progressBar.getAttribute('aria-valuenow')).toBe('64');
    expect(progressBar.style.width).toBe('64%');
    expect(progressPct.textContent).toBe('64%');
    const hiddenStatusIcons = progressStatus.querySelectorAll('[aria-hidden="true"]');
    expect(hiddenStatusIcons.length).toBeGreaterThanOrEqual(1);

    // Indeterminate progress removes aria-valuenow per ARIA 1.2
    popup.updateSyncProgress({ indeterminate: true, label: 'Connecting...' });
    expect(progressBar.classList.contains('indeterminate')).toBe(true);
    expect(progressBar.getAttribute('aria-valuenow')).toBeNull();

    // Clamped 100% completion restores aria-valuenow="100"
    popup.updateSyncProgress({ percent: 120, indeterminate: false, label: '✨ Sync complete!' });
    expect(progressBar.getAttribute('aria-valuenow')).toBe('100');
    expect(progressBar.style.width).toBe('100%');
  });

  it('switches #syncFeedback and #connectionFeedback between polite status and assertive alert live regions', async () => {
    const syncBtn = env.document.createElement('button');
    syncBtn.id = 'syncAllEventsBtn';
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    syncFeedback.setAttribute('role', 'status');
    syncFeedback.setAttribute('aria-live', 'polite');
    env.document.body.appendChild(syncBtn);
    env.document.body.appendChild(syncFeedback);

    const connectionFeedback = env.document.getElementById('connectionFeedback')!;

    // Saving settings sets polite status live region
    await popup.savePopupSettings();
    expect(connectionFeedback.getAttribute('role')).toBe('status');
    expect(connectionFeedback.getAttribute('aria-live')).toBe('polite');

    // Error during diagnostics export switches #connectionFeedback to role="alert"
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    (global as any).AutoGifterTelemetry = {
      exportDiagnosticsJson: jest.fn().mockRejectedValue(new Error('Disk error')),
    };
    try {
      await popup.handleExportDiagnostics();
      expect(connectionFeedback.getAttribute('role')).toBe('alert');
      expect(connectionFeedback.getAttribute('aria-live')).toBe('assertive');
    } finally {
      delete (global as any).AutoGifterTelemetry;
      warnSpy.mockRestore();
    }

    // Failed sync switches #syncFeedback to role="alert"
    const failSpy = jest.spyOn(storage, 'syncAllCelebrations').mockResolvedValue({
      ok: false,
      error: 'HTTP 503 unavailable',
    });
    try {
      await popup.handleSyncAllEvents(true, false);
      expect(syncFeedback.getAttribute('role')).toBe('alert');
      expect(syncFeedback.getAttribute('aria-live')).toBe('assertive');
    } finally {
      failSpy.mockRestore();
    }

    // Subsequent successful sync restores #syncFeedback to role="status" / polite
    const okSpy = jest.spyOn(storage, 'syncAllCelebrations').mockResolvedValue({
      ok: true,
      source: 'oauth',
      data: { status: 'ok', sync: { calendarsScanned: 1, events: [] } },
    });
    const timeoutSpy = jest.spyOn(global, 'setTimeout').mockImplementation((() => 0) as any);
    try {
      await popup.handleSyncAllEvents(true, false);
      expect(syncFeedback.getAttribute('role')).toBe('status');
      expect(syncFeedback.getAttribute('aria-live')).toBe('polite');
    } finally {
      okSpy.mockRestore();
      timeoutSpy.mockRestore();
    }
  });

  it('closes #settingsDrawer via #closeSettingsBtn and restores focus to #settingsToggleBtn', async () => {
    await popup.init();
    const settingsToggleBtn = env.document.getElementById('settingsToggleBtn')!;
    const closeSettingsBtn = env.document.getElementById('closeSettingsBtn')!;
    const settingsDrawer = env.document.getElementById('settingsDrawer')!;

    popup.setDrawerOpen(true);
    expect(settingsDrawer.classList.contains('hidden')).toBe(false);
    expect(settingsToggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(env.document.activeElement?.id).toBe('closeSettingsBtn');

    closeSettingsBtn.dispatchEvent(new MockEvent('click'));
    expect(settingsDrawer.classList.contains('hidden')).toBe(true);
    expect(settingsToggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(env.document.activeElement?.id).toBe('settingsToggleBtn');
  });

  it('wraps decorative emojis in aria-hidden="true" spans inside rendered celebration cards and popup.html', async () => {
    const fs = require('fs');
    const path = require('path');
    const popupHtml = fs.readFileSync(
      path.resolve(__dirname, '../../extension/popup/popup.html'),
      'utf8'
    );

    // Static popup.html WCAG 2.2 semantics checks
    expect(popupHtml).toContain('aria-expanded="false"');
    expect(popupHtml).toContain('aria-controls="settingsDrawer"');
    expect(popupHtml).toContain('aria-labelledby="settingsDrawerHeading"');
    expect(popupHtml).toContain('id="settingsDrawerHeading"');
    expect(popupHtml).toContain('role="progressbar"');
    expect(popupHtml).toContain('aria-valuemin="0"');
    expect(popupHtml).toContain('aria-valuemax="100"');
    expect(popupHtml).toContain('aria-valuenow="0"');
    expect(popupHtml).toContain('aria-labelledby="syncProgressStatus"');
    expect(popupHtml).toContain(
      'id="connectionFeedback" class="feedback-box" role="status" aria-live="polite"'
    );
    expect(popupHtml).toContain(
      'id="syncFeedback" class="sync-feedback hidden" role="status" aria-live="polite"'
    );
    expect(popupHtml).toContain(
      'id="loadingIndicator" class="loading-state hidden" role="status" aria-live="polite"'
    );
    expect(popupHtml).toContain('<h2 class="sr-only">Upcoming Celebrations</h2>');

    // Rendered celebration card wraps decorative emojis in aria-hidden="true" spans
    const container = env.document.createElement('div');
    const card = expandCard(
      popup.renderCelebrationCard(
        {
          id: 'evt-emoji-check',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: '2026-10-15',
          daysUntil: 3,
        },
        container
      )
    );
    const hiddenIcons = card.querySelectorAll('[aria-hidden="true"]');
    expect(hiddenIcons.length).toBeGreaterThanOrEqual(5);
    const badgeHiddenIcon = card.querySelector('.badge-tag')?.querySelector('[aria-hidden="true"]');
    expect(badgeHiddenIcon?.textContent).toBe('🎂');
  });

  it('updates --sticky-header-offset from .popup-header height and reacts to ResizeObserver', () => {
    const header = env.document.createElement('header') as any;
    header.className = 'popup-header';
    let currentHeight = 66.2;
    header.getBoundingClientRect = () => ({ height: currentHeight });
    env.document.body.appendChild(header);

    const cssVars: Record<string, string> = {};
    (env.document as any).documentElement = {
      style: {
        setProperty: (name: string, value: string) => {
          cssVars[name] = value;
        },
      },
    };

    let resizeCallback: (() => void) | null = null;
    const observeMock = jest.fn();
    const disconnectMock = jest.fn();
    const OriginalResizeObserver = (global as any).ResizeObserver;

    class MockResizeObserver {
      constructor(cb: () => void) {
        resizeCallback = cb;
      }
      observe = observeMock;
      disconnect = disconnectMock;
    }

    (global as any).ResizeObserver = MockResizeObserver;
    try {
      const observer = popup.setupStickyHeaderOffsetObserver();
      expect(observer).toBeTruthy();
      expect(observeMock).toHaveBeenCalledWith(header, { box: 'border-box' });
      expect(cssVars['--sticky-header-offset']).toBe('77px');

      // Simulate header growing taller under increased font size / zoom
      currentHeight = 94.4;
      expect(resizeCallback).not.toBeNull();
      resizeCallback!();
      expect(cssVars['--sticky-header-offset']).toBe('105px');

      // Re-attaching disconnects the previous observer
      popup.setupStickyHeaderOffsetObserver();
      expect(disconnectMock).toHaveBeenCalledTimes(1);
    } finally {
      if (OriginalResizeObserver === undefined) {
        delete (global as any).ResizeObserver;
      } else {
        (global as any).ResizeObserver = OriginalResizeObserver;
      }
    }
  });

  it('filters celebrations live via search input and occasion chips, shows empty-filter state, and clears filters', async () => {
    // Add filter, count, & empty-filter DOM elements matching popup.html
    const countSpan = env.document.createElement('span');
    countSpan.id = 'celebrationCount';
    env.document.body.appendChild(countSpan);

    const filtersWrap = env.document.createElement('div');
    filtersWrap.id = 'celebrationsFilters';
    const searchInput = env.document.createElement('input') as any;
    searchInput.id = 'celebrationSearchInput';
    searchInput.type = 'search';
    filtersWrap.appendChild(searchInput);

    const chipsWrap = env.document.createElement('div');
    chipsWrap.id = 'occasionFilterChips';
    for (const occ of ['all', 'birthday', 'anniversary', 'milestone', 'holiday']) {
      const chip = env.document.createElement('button');
      chip.className = 'occasion-filter-chip' + (occ === 'all' ? ' active' : '');
      chip.dataset.occasion = occ;
      chip.textContent = occ;
      chipsWrap.appendChild(chip);
    }
    filtersWrap.appendChild(chipsWrap);
    env.document.body.appendChild(filtersWrap);

    const emptyFilterState = env.document.createElement('div');
    emptyFilterState.id = 'emptyFilterState';
    emptyFilterState.className = 'empty-state hidden';
    const clearBtn = env.document.createElement('button');
    clearBtn.id = 'clearFiltersBtn';
    clearBtn.textContent = 'Clear filters';
    emptyFilterState.appendChild(clearBtn);
    env.document.body.appendChild(emptyFilterState);

    const futureDate = storage.formatLocalDateString(
      new Date(Date.now() + 4 * 24 * 60 * 60 * 1000)
    );
    await storage.saveCachedCelebrations([
      {
        id: 'f-1',
        recipientName: 'Sarah',
        rawTitle: "Sarah's Birthday",
        celebrationType: 'birthday',
        occasionCategory: 'birthday',
        date: futureDate,
        daysUntil: 4,
      },
      {
        id: 'f-2',
        recipientName: 'Maya & Leo',
        rawTitle: 'Wedding Anniversary',
        celebrationType: 'anniversary',
        occasionCategory: 'anniversary',
        date: futureDate,
        daysUntil: 4,
      },
      {
        id: 'f-3',
        recipientName: 'Alex',
        rawTitle: "Alex's Graduation",
        celebrationType: 'milestone',
        occasionCategory: 'milestone',
        date: futureDate,
        daysUntil: 4,
      },
      {
        id: 'f-4',
        recipientName: 'Mom',
        rawTitle: "Mother's Day",
        celebrationType: 'mothers_day',
        occasionCategory: 'mothers_day',
        date: futureDate,
        daysUntil: 4,
      },
    ]);

    await popup.init();

    const listEl = env.document.getElementById('celebrationsList')!;
    const countEl = env.document.getElementById('celebrationCount')!;
    expect(listEl.children.length).toBe(4);
    expect(countEl.textContent).toBe('4');

    // Click Birthday chip
    const bdayChip = chipsWrap.querySelectorAll('.occasion-filter-chip')[1]!;
    bdayChip.dispatchEvent(new MockEvent('click'));
    expect(listEl.children.length).toBe(1);
    expect(countEl.textContent).toBe('1');
    expect(bdayChip.getAttribute('aria-pressed')).toBe('true');

    // Click Holiday chip
    const holidayChip = chipsWrap.querySelectorAll('.occasion-filter-chip')[4]!;
    holidayChip.dispatchEvent(new MockEvent('click'));
    expect(listEl.children.length).toBe(1);
    expect(listEl.children[0].dataset.id).toBe('f-4');

    // Search for non-matching query -> emptyFilterState visible after 120ms debounce
    jest.useFakeTimers();
    try {
      searchInput.value = 'NoSuchPerson';
      searchInput.dispatchEvent(new MockEvent('input'));
      jest.advanceTimersByTime(120);
    } finally {
      jest.useRealTimers();
    }
    expect(listEl.children.length).toBe(0);
    expect(countEl.textContent).toBe('0');
    expect(emptyFilterState.classList.contains('hidden')).toBe(false);

    // Click Clear filters -> restores all 4 cards
    clearBtn.dispatchEvent(new MockEvent('click'));
    expect(listEl.children.length).toBe(4);
    expect(countEl.textContent).toBe('4');
    expect(emptyFilterState.classList.contains('hidden')).toBe(true);
    expect(searchInput.value).toBe('');
  });

  it('dismisses a celebration card with 5-second undo toast, restores via Undo, and restores via Settings Drawer Dismissed Events list', async () => {
    jest.useFakeTimers();
    try {
      const undoToast = env.document.createElement('div');
      undoToast.id = 'undoToast';
      undoToast.className = 'undo-toast hidden';
      const undoMsg = env.document.createElement('span');
      undoMsg.id = 'undoToastMessage';
      const undoBtn = env.document.createElement('button');
      undoBtn.id = 'undoDismissBtn';
      undoBtn.textContent = 'Undo';
      undoToast.appendChild(undoMsg);
      undoToast.appendChild(undoBtn);
      env.document.body.appendChild(undoToast);

      const dismissedCount = env.document.createElement('span');
      dismissedCount.id = 'dismissedEventsCount';
      const dismissedList = env.document.createElement('div');
      dismissedList.id = 'dismissedEventsList';
      env.document.body.appendChild(dismissedCount);
      env.document.body.appendChild(dismissedList);

      const futureDate = storage.formatLocalDateString(
        new Date(Date.now() + 6 * 24 * 60 * 60 * 1000)
      );
      await storage.saveCachedCelebrations([
        {
          id: 'd-1',
          recipientName: 'Sarah',
          rawTitle: "Sarah's Birthday",
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          date: futureDate,
          daysUntil: 6,
        },
        {
          id: 'd-2',
          recipientName: 'Team',
          rawTitle: 'Team Milestone Dinner',
          celebrationType: 'milestone',
          occasionCategory: 'milestone',
          date: futureDate,
          daysUntil: 6,
        },
      ]);

      await popup.init();

      const listEl = env.document.getElementById('celebrationsList')!;
      expect(listEl.children.length).toBe(2);

      // Click per-card dismiss button on second card
      const secondCard = listEl.children[1];
      const dismissBtn = secondCard.querySelector('.card-dismiss-btn')!;
      expect(dismissBtn).not.toBeNull();
      dismissBtn.dispatchEvent(new MockEvent('click'));
      await jest.advanceTimersByTimeAsync(10);

      expect(listEl.children.length).toBe(1);
      expect(undoToast.classList.contains('hidden')).toBe(false);
      expect(undoMsg.textContent).toContain("Dismissed 'Team Milestone Dinner'");
      expect(dismissedCount.textContent).toBe('1');
      expect(dismissedList.querySelectorAll('.dismissed-event-row').length).toBe(1);

      // Click Undo -> restores card and hides toast
      undoBtn.dispatchEvent(new MockEvent('click'));
      await jest.advanceTimersByTimeAsync(10);

      expect(listEl.children.length).toBe(2);
      expect(undoToast.classList.contains('hidden')).toBe(true);
      expect(dismissedCount.textContent).toBe('0');

      // Dismiss again and verify toast auto-hides after 5 seconds
      const dismissBtnAgain = listEl.children[1].querySelector('.card-dismiss-btn')!;
      dismissBtnAgain.dispatchEvent(new MockEvent('click'));
      await jest.advanceTimersByTimeAsync(10);
      expect(undoToast.classList.contains('hidden')).toBe(false);

      await jest.advanceTimersByTimeAsync(5000);
      expect(undoToast.classList.contains('hidden')).toBe(true);

      // Restore via Settings Drawer Dismissed Events list
      const restoreBtn = dismissedList.querySelector('.btn-restore-event')!;
      expect(restoreBtn).not.toBeNull();
      restoreBtn.dispatchEvent(new MockEvent('click'));
      await jest.advanceTimersByTimeAsync(10);

      expect(dismissedCount.textContent).toBe('0');
      const remainingIgnored = await storage.getIgnoredEvents();
      expect(remainingIgnored).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('hides browseAllFlowersBtn and removes FloristOne URLs in Global mode, and supports per-card Include gift link toggle', () => {
    let browseBtn: any = env.document.getElementById('browseAllFlowersBtn');
    if (!browseBtn) {
      browseBtn = env.document.createElement('a');
      browseBtn.id = 'browseAllFlowersBtn';
      env.document.body.appendChild(browseBtn);
    }

    const sampleEvent = {
      id: 'evt-popup-gating',
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      occasionCategory: 'birthday',
      rawTitle: "Sarah's Birthday 🎂",
      date: '2026-10-14',
      daysUntil: 5,
    };

    // US mode: browse button visible, greeting-only by default (never attaches raw FloristOne cart URL)
    popup.setRegion('US');
    expect(browseBtn.classList.contains('hidden')).toBe(false);
    expect(browseBtn.hidden).toBe(false);

    const container = env.document.createElement('div');
    const usCard = expandCard(popup.renderCelebrationCard(sampleEvent, container));
    const waUs = usCard.querySelector('.btn-popup-whatsapp');
    const emailUs = usCard.querySelector('.btn-popup-email');
    const checkboxUs = usCard.querySelector('.popup-include-gift-checkbox');
    const badgeUs = usCard.querySelector('.popup-share-status-badge');
    const claimInputUs = usCard.querySelector('.popup-claim-link-input');

    expect(checkboxUs).toBeTruthy();
    expect(checkboxUs.getAttribute('aria-label')).toContain('Include gift link');
    expect(badgeUs.textContent).toBe('Greeting only');
    expect(decodeURIComponent(waUs.getAttribute('href') || '')).not.toContain('floristone.com');
    expect(decodeURIComponent(emailUs.getAttribute('href') || '')).not.toContain('floristone.com');

    // Pasting a valid HTTPS claim link immediately attaches it to WhatsApp & Email share buttons
    expect(claimInputUs).toBeTruthy();
    claimInputUs.value = 'https://www.ongoody.com/claim/sarah-bday';
    claimInputUs.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
    expect(badgeUs.textContent).toBe('Gift link included');
    expect(decodeURIComponent(waUs.getAttribute('href') || '')).toContain(
      'https://www.ongoody.com/claim/sarah-bday'
    );
    expect(decodeURIComponent(emailUs.getAttribute('href') || '')).toContain(
      'https://www.ongoody.com/claim/sarah-bday'
    );

    // Turning off Include gift link strips gift URL while preserving greeting text
    checkboxUs.checked = false;
    checkboxUs.dispatchEvent({ type: 'change', stopPropagation: jest.fn() });
    expect(badgeUs.textContent).toBe('Greeting only');
    expect(decodeURIComponent(waUs.getAttribute('href') || '')).not.toContain('ongoody.com');
    expect(decodeURIComponent(waUs.getAttribute('href') || '')).toContain('Sarah');
    expect(decodeURIComponent(emailUs.getAttribute('href') || '')).not.toContain('ongoody.com');
    expect(decodeURIComponent(emailUs.getAttribute('href') || '')).toContain('Sarah');

    // Pasting a FloristOne cart URL or non-HTTPS link is rejected
    checkboxUs.checked = true;
    checkboxUs.dispatchEvent({ type: 'change', stopPropagation: jest.fn() });
    claimInputUs.value = 'https://www.floristone.com/cart.cfm?dcode=B07';
    claimInputUs.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
    expect(badgeUs.textContent).toBe('Greeting only');
    expect(decodeURIComponent(waUs.getAttribute('href') || '')).not.toContain('floristone.com');

    // Global mode: hides browseAllFlowersBtn and omits floristone.com from share links
    popup.setRegion('GLOBAL');
    expect(browseBtn.classList.contains('hidden')).toBe(true);
    expect(browseBtn.hidden).toBe(true);

    const globalCard = expandCard(popup.renderCelebrationCard(sampleEvent, container));
    const waGlobal = globalCard.querySelector('.btn-popup-whatsapp');
    const emailGlobal = globalCard.querySelector('.btn-popup-email');
    const badgeGlobal = globalCard.querySelector('.popup-share-status-badge');

    expect(badgeGlobal.textContent).toBe('Greeting only');
    expect(decodeURIComponent(waGlobal.getAttribute('href') || '')).not.toContain('floristone.com');
    expect(decodeURIComponent(emailGlobal.getAttribute('href') || '')).not.toContain(
      'floristone.com'
    );
  });

  it('synchronizes popup toggle/badge/hint across empty, included, paused, and invalid states and copies assembled share payload', async () => {
    const originalNavigator = (global as any).navigator;
    const writeTextMock = jest.fn().mockResolvedValue(undefined);
    (global as any).navigator = { clipboard: { writeText: writeTextMock } };

    try {
      popup.setRegion('US');
      const container = env.document.createElement('div');
      const card = popup.renderCelebrationCard(
        {
          id: 'evt-popup-copy-states',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Sarah's Birthday 🎂",
          date: '2026-10-14',
          daysUntil: 5,
        },
        container
      );
      card
        .querySelector('.card-accordion-trigger')
        ?.dispatchEvent(new MockEvent('click', { bubbles: true }));

      const greetingInput = card.querySelector('.greeting-preview-box') as any;
      const claimInput = card.querySelector('.popup-claim-link-input') as any;
      const checkbox = card.querySelector('.popup-include-gift-checkbox') as any;
      const badge = card.querySelector('.popup-share-status-badge') as any;
      const hint = card.querySelector('.popup-share-hint') as any;
      const copyBtn = card.querySelector('.btn-popup-copy') as any;

      // 1. Empty state: unchecked & disabled with Greeting only
      expect(checkbox.checked).toBe(false);
      expect(checkbox.disabled).toBe(true);
      expect(badge.textContent).toBe('Greeting only');
      expect(hint.textContent).toContain('Copy, WhatsApp & Email');

      // 2. Pasting a valid https:// claim URL auto-checks and copies greeting + gift link
      const claimUrl = 'https://gifts.example.com/claim/abc123';
      claimInput.value = claimUrl;
      claimInput.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
      expect(checkbox.checked).toBe(true);
      expect(checkbox.disabled).toBe(false);
      expect(badge.textContent).toBe('Gift link included');
      expect(hint.textContent).toBe('Gift claim link attached to Copy, WhatsApp & Email');

      copyBtn.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
      await Promise.resolve();
      await Promise.resolve();
      expect(writeTextMock).toHaveBeenLastCalledWith(
        `${greetingInput.value.trim()}\n\n🎁 Claim your gift: ${claimUrl}`
      );
      expect(copyBtn.classList.contains('copied')).toBe(true);

      // 3. Unchecking pauses the gift link without clearing input and copies greeting only
      checkbox.checked = false;
      checkbox.dispatchEvent({ type: 'change', stopPropagation: jest.fn() });
      expect(checkbox.checked).toBe(false);
      expect(checkbox.disabled).toBe(false);
      expect(claimInput.value).toBe(claimUrl);
      expect(badge.textContent).toBe('Greeting only');
      expect(hint.textContent.toLowerCase()).toContain('paused');

      // Editing valid claim URL while paused preserves manual uncheck
      claimInput.value = `${claimUrl}9`;
      claimInput.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
      expect(checkbox.checked).toBe(false);
      expect(checkbox.disabled).toBe(false);

      copyBtn.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
      await Promise.resolve();
      await Promise.resolve();
      expect(writeTextMock).toHaveBeenLastCalledWith(greetingInput.value.trim());

      // 4. Invalid URL disables toggle and shows error hint; pasting valid URL afterward auto-checks
      claimInput.value = 'http://insecure.example.com/claim';
      claimInput.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
      expect(checkbox.checked).toBe(false);
      expect(checkbox.disabled).toBe(true);
      expect(hint.classList.contains('error')).toBe(true);

      claimInput.value = claimUrl;
      claimInput.dispatchEvent({ type: 'input', stopPropagation: jest.fn() });
      expect(checkbox.checked).toBe(true);
      expect(checkbox.disabled).toBe(false);

      // 5. Clipboard write failure shows inline error instead of Copied!
      writeTextMock.mockRejectedValueOnce(new Error('Permission denied'));
      copyBtn.classList.remove('copied');
      copyBtn.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
      await Promise.resolve();
      await Promise.resolve();
      expect(copyBtn.classList.contains('copied')).toBe(false);
      expect(hint.classList.contains('error')).toBe(true);
      expect(hint.textContent).toContain('Could not copy');
    } finally {
      (global as any).navigator = originalNavigator;
    }
  });

  it('renders Deliver to Address / No Address Needed toggle when address-less partner is enabled and degrades cleanly when absent', () => {
    const core = (global as any).AutoGifterCore;
    const sampleEvent = {
      id: 'evt-popup-addressless',
      recipientName: 'Sarah',
      celebrationType: 'birthday',
      occasionCategory: 'birthday',
      rawTitle: "Sarah's Birthday 🎂",
      date: '2026-10-14',
      daysUntil: 5,
    };

    try {
      core.resetPartnerCredentials();
      popup.setRegion('US');
      const container = env.document.createElement('div');

      // Absent when unconfigured
      const cardNoPartner = expandCard(popup.renderCelebrationCard(sampleEvent, container));
      expect(cardNoPartner.querySelector('.popup-address-mode-toggle')).toBeNull();
      expect(cardNoPartner.querySelector('.popup-addressless-panel')).toBeNull();

      // Enabled when GOODY_PARTNER_ID is configured
      core.configurePartnerCredentials({ GOODY_PARTNER_ID: 'verified_goody_popup_1' });
      const cardWithPartner = expandCard(popup.renderCelebrationCard(sampleEvent, container));
      const toggle = cardWithPartner.querySelector('.popup-address-mode-toggle');
      const addresslessPanel = cardWithPartner.querySelector('.popup-addressless-panel');
      expect(toggle).toBeTruthy();
      expect(addresslessPanel).toBeTruthy();

      const segBtns = cardWithPartner.querySelectorAll('.popup-address-mode-btn');
      const noAddrBtn = segBtns.find((b: any) => b.dataset.mode === 'no_address');
      expect(noAddrBtn).toBeTruthy();
      noAddrBtn.click();
      expect(addresslessPanel.classList.contains('popup-panel-hidden')).toBe(false);

      const cta = cardWithPartner.querySelector('.btn-popup-addressless-cta');
      expect(cta).toBeTruthy();
      expect(cta.getAttribute('href')).toMatch(/^https:\/\/www\.ongoody\.com\/\?/);
      expect(cta.getAttribute('href')).toContain('amount=50');
      expect(cta.getAttribute('href')).toContain('partner=verified_goody_popup_1');

      // Selecting $75 budget chip updates the CTA URL immediately
      const chips = cardWithPartner.querySelectorAll('.popup-addressless-chip');
      const chip75 = chips.find((c: any) => c.dataset.amount === '75');
      expect(chip75).toBeTruthy();
      chip75.click();
      expect(cta.getAttribute('href')).toContain('amount=75');
    } finally {
      core.resetPartnerCredentials();
    }
  });

  describe('Gift Sent Controls & Sent Gifts History', () => {
    function mountSentHistoryDom() {
      const container = env.document.getElementById('celebrationsContainer');
      const section = env.document.createElement('section');
      section.id = 'sentHistorySection';
      section.className = 'sent-history-section hidden';

      const toggle = env.document.createElement('button');
      toggle.id = 'sentHistoryToggle';
      toggle.setAttribute('aria-expanded', 'false');

      const title = env.document.createElement('span');
      title.id = 'sentHistoryTitle';
      title.textContent = 'Sent Gifts History (0)';

      const chevron = env.document.createElement('span');
      chevron.id = 'sentHistoryChevron';
      chevron.textContent = '▾';

      toggle.appendChild(title);
      toggle.appendChild(chevron);

      const list = env.document.createElement('div');
      list.id = 'sentHistoryList';
      list.className = 'sent-history-list hidden';

      section.appendChild(toggle);
      section.appendChild(list);
      container!.appendChild(section);

      return { section, toggle, title, list };
    }

    it('renders Mark as Sent on pending cards, transitions to Gift Sent with paused reminders bar on click, and restores on Undo', async () => {
      const { section, toggle, title, list } = mountSentHistoryDom();

      const futureDate = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const markSpy = jest.spyOn(storage, 'markCelebrationSent');
      const undoSpy = jest.spyOn(storage, 'undoCelebrationSent');

      try {
        await storage.saveCachedCelebrations([
          {
            id: 'evt-popup-sarah',
            calendarId: 'primary',
            title: "Sarah Chen's Birthday",
            recipientName: 'Sarah Chen',
            celebrationType: 'birthday',
            date: futureDate,
            daysUntil: 4,
          },
        ]);
        await popup.init();

        const listEl = env.document.getElementById('celebrationsList')!;
        expandCard(listEl.querySelector('.celebration-card'));
        const markBtn = listEl.querySelector('.btn-mark-sent')!;
        expect(markBtn).toBeTruthy();
        expect(markBtn.textContent).toContain('Mark as Sent');

        // Click "Mark as Sent"
        markBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));

        // Card should now be in handled state with Gift Sent pill, paused bar, and Undo button
        const sentCard = listEl.querySelector('.celebration-card--sent')!;
        expect(sentCard).toBeTruthy();
        expect(sentCard.querySelector('.gift-sent-pill')?.textContent).toContain('Gift Sent');
        expect(sentCard.querySelector('.gift-sent-bar')?.textContent).toContain('reminders paused');
        const undoBtn = sentCard.querySelector('.btn-undo-sent')!;
        expect(undoBtn).toBeTruthy();

        // markCelebrationSent was invoked with the celebration event
        expect(markSpy).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'evt-popup-sarah' }),
          expect.anything()
        );

        // Sent Gifts History drawer is visible with count 1 and expands on toggle
        expect(section.className).not.toContain('hidden');
        expect(title.textContent).toBe('Sent Gifts History (1)');
        expect(list.className).toContain('hidden');

        // Click toggle to expand history list
        toggle.dispatchEvent(new MockEvent('click'));
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(list.className).not.toContain('hidden');
        expect(list.querySelectorAll('.sent-history-item')).toHaveLength(1);

        // Click Undo to revert to pending state
        undoBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));

        expect(listEl.querySelector('.celebration-card--sent')).toBeNull();
        expandCard(listEl.querySelector('.celebration-card'));
        expect(listEl.querySelector('.btn-mark-sent')).toBeTruthy();
        expect(undoSpy).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'evt-popup-sarah' }),
          expect.anything()
        );
      } finally {
        markSpy.mockRestore();
        undoSpy.mockRestore();
      }
    });

    it('supports Gift Tracker search, status filter chips with counts, status pill cycling, HTTPS tracking & note editors, legacy status mapping, and FloristOne Send Again', async () => {
      const { toggle, list } = mountSentHistoryDom();

      // Seed 3 records including one legacy status: 'sent'
      await new Promise<void>((resolve) => {
        env.chrome.storage.local.set(
          {
            [storage.GIFT_HISTORY_KEY]: [
              {
                id: 'gift-maya',
                eventId: 'gift-maya',
                recipientName: 'Maya Patel',
                celebrationType: 'birthday',
                eventDate: '2026-03-14',
                year: 2026,
                giftName: 'Sunny Citrus Bouquet',
                brand: 'FloristOne',
                giftCode: 'T152-1A',
                status: 'delivered',
                trackingUrl: 'https://carrier.example.com/track/maya',
                thankYouNote: 'Loved the bright lilies, thank you!',
                timestamp: '2026-03-14T10:00:00.000Z',
              },
              {
                id: 'gift-daniel',
                eventId: 'gift-daniel',
                recipientName: 'Daniel Kim',
                celebrationType: 'anniversary',
                eventDate: '2026-03-18',
                year: 2026,
                giftName: 'Classic Red Roses',
                brand: 'FloristOne',
                status: 'shipped',
                timestamp: '2026-03-18T10:00:00.000Z',
              },
              {
                id: 'gift-elena',
                eventId: 'gift-elena',
                recipientName: 'Elena Gomez',
                celebrationType: 'birthday',
                eventDate: '2026-03-22',
                year: 2026,
                giftName: 'Spring Meadow Vase',
                brand: 'FloristOne',
                status: 'sent', // Legacy status should map to Ordered
                timestamp: '2026-03-22T10:00:00.000Z',
              },
            ],
          },
          () => resolve()
        );
      });

      await popup.init();
      toggle.dispatchEvent(new MockEvent('click'));

      // Verify accurate status filter chip counts (including legacy 'sent' counted as Ordered)
      const chips = list.querySelectorAll('.gift-tracker-filter-chip');
      const chipTexts = chips.map((c: any) => c.textContent);
      expect(chipTexts).toEqual([
        'All (3)',
        'Ordered (1)',
        'Shipped (1)',
        'Delivered (1)',
        'Thanked (0)',
      ]);
      expect(list.querySelectorAll('.sent-history-item')).toHaveLength(3);

      // Verify Send Again button opens HTTPS FloristOne cart URL with affiliate parameters
      const mayaCard = list.querySelector('[data-gift-key="gift-maya"]')!;
      const sendAgainLink = mayaCard.querySelector('.gift-tracker-send-again-btn') as any;
      expect(sendAgainLink.href).toContain('https://www.floristone.com/cart.cfm');
      expect(sendAgainLink.href).toContain('dcode=T152-1A');
      expect(sendAgainLink.href).toContain('affiliateid=2026097209');

      // Filter by status chip 'shipped'
      const shippedChip = chips.find(
        (c: any) => c.getAttribute('data-status-filter') === 'shipped'
      )!;
      shippedChip.dispatchEvent(new MockEvent('click'));
      expect(list.querySelectorAll('.sent-history-item')).toHaveLength(1);
      expect(list.querySelector('.gift-tracker-recipient')?.textContent).toBe('Daniel Kim');

      // Reset to All and search by thank-you note text (debounced by 120ms)
      const allChip = list.querySelector('[data-status-filter="all"]')!;
      allChip.dispatchEvent(new MockEvent('click'));
      const searchInput = list.querySelector('#sentHistorySearch') as any;
      searchInput.value = 'bright lilies';
      searchInput.dispatchEvent(new MockEvent('input'));
      await new Promise((r) => setTimeout(r, 140));
      expect(list.querySelectorAll('.sent-history-item')).toHaveLength(1);
      expect(list.querySelector('.gift-tracker-recipient')?.textContent).toBe('Maya Patel');

      // Clear search renders immediately without waiting for debounce
      searchInput.value = '';
      searchInput.dispatchEvent(new MockEvent('input'));
      expect(list.querySelectorAll('.sent-history-item')).toHaveLength(3);

      // Click Elena's status pill (Ordered -> Shipped) and verify persistence
      const elenaCard = list.querySelector('[data-gift-key="gift-elena"]')!;
      const elenaPill = elenaCard.querySelector('.gift-tracker-status-pill')!;
      expect(elenaPill.textContent).toContain('Ordered');
      elenaPill.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 25));

      const updatedHistory = await storage.getCelebrationHistory();
      const updatedElena = updatedHistory.find((r: any) => r.id === 'gift-elena');
      expect(updatedElena.status).toBe('shipped');

      // Add tracking URL: reject http://, then save valid https://
      const elenaAfter = list.querySelector('[data-gift-key="gift-elena"]')!;
      elenaAfter
        .querySelector('.gift-tracker-add-tracking-btn')!
        .dispatchEvent(new MockEvent('click'));
      const trackInput = list.querySelector('.gift-tracker-tracking-input') as any;
      trackInput.value = 'http://insecure.example.com/123';
      list.querySelector('.gift-tracker-save-tracking-btn')!.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 20));
      expect(list.querySelector('.gift-tracker-feedback--error')?.textContent).toContain(
        'https://'
      );

      const trackInput2 = list.querySelector('.gift-tracker-tracking-input') as any;
      trackInput2.value = 'https://fedex.example.com/track/456';
      list.querySelector('.gift-tracker-save-tracking-btn')!.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 25));
      const elenaWithTrack = list.querySelector('[data-gift-key="gift-elena"]')!;
      expect((elenaWithTrack.querySelector('.gift-tracker-track-link') as any)?.href).toBe(
        'https://fedex.example.com/track/456'
      );

      // Add thank-you note inline and verify persistence
      elenaWithTrack
        .querySelector('.gift-tracker-add-note-btn')!
        .dispatchEvent(new MockEvent('click'));
      const noteInput = list.querySelector('.gift-tracker-note-input') as any;
      noteInput.value = 'She loved the vase!';
      list.querySelector('.gift-tracker-save-note-btn')!.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 25));

      const finalHistory = await storage.getCelebrationHistory();
      const finalElena = finalHistory.find((r: any) => r.id === 'gift-elena');
      expect(finalElena.thankYouNote).toBe('She loved the vase!');
      expect(finalElena.trackingUrl).toBe('https://fedex.example.com/track/456');
    });
  });

  it('persists alertHour, reminderChannel, Same Day (0), and immediately clears toolbar badge when showBadge is toggled off', async () => {
    const badgeCalls: any[] = [];
    env.chrome.action = {
      setBadgeText: jest.fn((payload: any) => badgeCalls.push(payload)),
      setBadgeBackgroundColor: jest.fn(),
    };
    await popup.init();

    const enableToggle = env.document.getElementById('enableRemindersToggle') as any;
    const r0 = env.document.getElementById('remind0d') as any;
    const alertHourSelect = env.document.getElementById('alertHourSelect') as any;
    const emailBtn = env.document.getElementById('channelEmailBtn') as any;
    const showBadgeToggle = env.document.getElementById('showBadgeToggle') as any;

    expect(enableToggle.checked).toBe(true);
    expect(showBadgeToggle.checked).toBe(true);

    r0.checked = true;
    alertHourSelect.value = '9';
    emailBtn.dispatchEvent(new MockEvent('click'));
    showBadgeToggle.checked = false;

    const saveRes = await popup.savePopupSettings();
    expect(saveRes.ok).toBe(true);
    expect(saveRes.settings.alertHour).toBe(9);
    expect(saveRes.settings.reminderChannel).toBe('email');
    expect(saveRes.settings.reminders).toEqual([7, 3, 0]);
    expect(saveRes.settings.showBadge).toBe(false);
    expect(badgeCalls[badgeCalls.length - 1]).toEqual({ text: '' });

    await popup.init();
    expect((env.document.getElementById('remind0d') as any).checked).toBe(true);
    expect((env.document.getElementById('alertHourSelect') as any).value).toBe('9');
    expect(env.document.getElementById('channelEmailBtn')!.getAttribute('aria-checked')).toBe(
      'true'
    );
    expect((env.document.getElementById('showBadgeToggle') as any).checked).toBe(false);
  });

  it('shows inline 5-override limit warning and blocks save when Channel=Both has >2 lead days', async () => {
    await popup.init();
    const r14 = env.document.getElementById('remind14d') as any;
    const r7 = env.document.getElementById('remind7d') as any;
    const r3 = env.document.getElementById('remind3d') as any;
    const bothBtn = env.document.getElementById('channelBothBtn') as any;
    const warning = env.document.getElementById('reminderLimitWarning') as any;
    const saveBtn = env.document.getElementById('saveSettingsBtn') as any;

    r14.checked = true;
    r7.checked = true;
    r3.checked = true;
    bothBtn.dispatchEvent(new MockEvent('click'));

    expect(warning.classList.contains('hidden')).toBe(false);
    expect(warning.textContent).toContain('5 reminders');
    expect(saveBtn.disabled).toBe(true);

    const blocked = await popup.savePopupSettings();
    expect(blocked.ok).toBe(false);

    // Reducing to 2 lead days clears the warning and enables saving
    r14.checked = false;
    r14.dispatchEvent(new MockEvent('change'));
    expect(warning.classList.contains('hidden')).toBe(true);
    expect(saveBtn.disabled).toBe(false);

    const allowed = await popup.savePopupSettings();
    expect(allowed.ok).toBe(true);
    expect(allowed.settings.reminderChannel).toBe('both');
    expect(allowed.settings.reminders).toEqual([7, 3]);
  });

  it('flips master Enable Reminders switch off when all lead days are unchecked and preserves muted state on reload', async () => {
    await popup.init();
    const enableToggle = env.document.getElementById('enableRemindersToggle') as any;
    const r14 = env.document.getElementById('remind14d') as any;
    const r7 = env.document.getElementById('remind7d') as any;
    const r3 = env.document.getElementById('remind3d') as any;
    const r1 = env.document.getElementById('remind1d') as any;
    const r0 = env.document.getElementById('remind0d') as any;

    r14.checked = false;
    r7.checked = false;
    r3.checked = false;
    r1.checked = false;
    r0.checked = false;
    r3.dispatchEvent(new MockEvent('change'));

    expect(enableToggle.checked).toBe(false);

    const res = await popup.savePopupSettings();
    expect(res.ok).toBe(true);
    expect(res.settings.remindersMuted).toBe(true);
    expect(res.settings.reminders).toEqual([]);

    await popup.init();
    expect((env.document.getElementById('enableRemindersToggle') as any).checked).toBe(false);
    expect((env.document.getElementById('remind7d') as any).checked).toBe(false);
    expect((env.document.getElementById('remind3d') as any).checked).toBe(false);
  });

  it('disables #saveSettingsBtn, shows inline validation, and blocks saving empty selectedCalendarIds when all calendars are unchecked', async () => {
    const settingsDrawer = env.document.getElementById('settingsDrawer')!;
    const calendarsList = env.document.createElement('div');
    calendarsList.id = 'calendarsList';
    const calendarSelectionError = env.document.createElement('div');
    calendarSelectionError.id = 'calendarSelectionError';
    calendarSelectionError.className = 'calendar-selection-error hidden';
    settingsDrawer.appendChild(calendarsList);
    settingsDrawer.appendChild(calendarSelectionError);

    await storage.saveSettings({ selectedCalendarIds: ['primary'] });
    await popup.init();

    const saveBtn = env.document.getElementById('saveSettingsBtn') as any;
    const checkboxes = calendarsList.querySelectorAll('.calendar-checkbox') as any[];
    expect(checkboxes.length).toBeGreaterThanOrEqual(2);

    // Uncheck every calendar
    checkboxes.forEach((cb: any) => {
      cb.checked = false;
      cb.dispatchEvent(new MockEvent('change'));
    });

    expect(saveBtn.disabled).toBe(true);
    expect(saveBtn.getAttribute('aria-disabled')).toBe('true');
    expect(calendarSelectionError.classList.contains('hidden')).toBe(false);
    expect(calendarSelectionError.textContent).toContain('Select at least one calendar');

    // Direct call to savePopupSettings must refuse to persist []
    const saveRes = await popup.savePopupSettings();
    expect(saveRes).toEqual({ saved: false, reason: 'no_calendars_selected' });

    const persisted = await storage.getSettings();
    expect(persisted.selectedCalendarIds).toEqual(['primary']);

    // Re-checking one calendar re-enables save and hides inline error
    checkboxes[0].checked = true;
    checkboxes[0].dispatchEvent(new MockEvent('change'));
    expect(saveBtn.disabled).toBe(false);
    expect(calendarSelectionError.classList.contains('hidden')).toBe(true);
  });

  it('closes #settingsDrawer automatically on Save & Sync when authorized and keeps drawer open with accurate copy when unauthorized', async () => {
    const settingsDrawer = env.document.getElementById('settingsDrawer')!;
    const calendarsList = env.document.createElement('div');
    calendarsList.id = 'calendarsList';
    const syncProgressContainer = env.document.createElement('div');
    syncProgressContainer.id = 'syncProgressContainer';
    syncProgressContainer.className = 'sync-progress-container hidden';
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    syncFeedback.className = 'sync-feedback hidden';
    settingsDrawer.appendChild(calendarsList);
    env.document.body.appendChild(syncProgressContainer);
    env.document.body.appendChild(syncFeedback);

    // 1. Unauthorized: clicking Save keeps drawer open and shows accurate copy
    const authSpy = jest
      .spyOn(storage, 'getGoogleAuthToken')
      .mockResolvedValue({ ok: false, error: 'not signed in' });
    await popup.init();
    popup.setDrawerOpen(true);

    const saveBtn = env.document.getElementById('saveSettingsBtn')!;
    const feedback = env.document.getElementById('connectionFeedback')!;
    await saveBtn.dispatchEvent(new MockEvent('click'));
    await new Promise((r) => setTimeout(r, 10));

    expect(settingsDrawer.classList.contains('hidden')).toBe(false);
    expect(feedback.textContent).toContain('2 calendars');
    expect(feedback.textContent).toContain('Connect Google Calendar to sync');
    expect(feedback.textContent).not.toContain('Reminder settings saved successfully');

    // 2. Authorized: clicking Save & Sync closes drawer and triggers sync
    authSpy.mockResolvedValue({ ok: true, token: 'tok-authorized' });
    const syncSpy = jest.spyOn(storage, 'syncAllCelebrations').mockResolvedValue({
      ok: true,
      source: 'oauth',
      data: { status: 'ok', sync: { calendarsScanned: 2, syncWindowDays: 365, events: [] } },
    });
    try {
      await popup.init();
      popup.setDrawerOpen(true);
      expect(settingsDrawer.classList.contains('hidden')).toBe(false);

      saveBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 20));

      expect(settingsDrawer.classList.contains('hidden')).toBe(true);
      expect(syncSpy).toHaveBeenCalled();
    } finally {
      authSpy.mockRestore();
      syncSpy.mockRestore();
    }
  });

  it('displays active account email in settings drawer & status tooltip, switches accounts, and disconnects with keep/clear cache choice', async () => {
    const settingsDrawer = env.document.getElementById('settingsDrawer')!;

    const accountSection = env.document.createElement('div');
    accountSection.id = 'accountSection';
    const accountSectionLabel = env.document.createElement('span');
    accountSectionLabel.id = 'accountSectionLabel';
    const accountAvatar = env.document.createElement('div');
    accountAvatar.id = 'accountAvatar';
    const accountEmail = env.document.createElement('span');
    accountEmail.id = 'accountEmail';
    const accountSubtext = env.document.createElement('span');
    accountSubtext.id = 'accountSubtext';
    const connectedActions = env.document.createElement('div');
    connectedActions.id = 'accountConnectedActions';
    const switchAccountBtn = env.document.createElement('button');
    switchAccountBtn.id = 'switchAccountBtn';
    const disconnectAccountBtn = env.document.createElement('button');
    disconnectAccountBtn.id = 'disconnectAccountBtn';
    connectedActions.appendChild(switchAccountBtn);
    connectedActions.appendChild(disconnectAccountBtn);

    const disconnectedActions = env.document.createElement('div');
    disconnectedActions.id = 'accountDisconnectedActions';
    const connectAccountDrawerBtn = env.document.createElement('button');
    connectAccountDrawerBtn.id = 'connectAccountDrawerBtn';
    disconnectedActions.appendChild(connectAccountDrawerBtn);

    const clearCacheRow = env.document.createElement('label');
    clearCacheRow.id = 'clearCacheOnDisconnectRow';
    const clearCacheCheckbox = env.document.createElement('input') as any;
    clearCacheCheckbox.id = 'clearCacheOnDisconnectCheckbox';
    clearCacheCheckbox.type = 'checkbox';
    clearCacheRow.appendChild(clearCacheCheckbox);

    accountSection.appendChild(accountSectionLabel);
    accountSection.appendChild(accountAvatar);
    accountSection.appendChild(accountEmail);
    accountSection.appendChild(accountSubtext);
    accountSection.appendChild(connectedActions);
    accountSection.appendChild(disconnectedActions);
    accountSection.appendChild(clearCacheRow);
    settingsDrawer.appendChild(accountSection);

    const switchSpy = jest.spyOn(storage, 'switchGoogleAccount').mockResolvedValueOnce({
      ok: true,
      email: 'alex.personal@gmail.com',
      syncResult: {
        ok: true,
        lastSyncedAt: Date.now(),
        data: {
          sync: {
            calendarsScanned: 1,
            syncWindowDays: 365,
            events: [
              {
                id: 'evt-p1',
                recipientName: 'Sarah Chen',
                celebrationType: 'birthday',
                date: '2026-10-15',
                daysUntil: 4,
              },
            ],
          },
        },
      },
    });
    const disconnectSpy = jest
      .spyOn(storage, 'disconnectGoogleAccount')
      .mockResolvedValueOnce({ ok: true, clearedCache: false, revokedTokensCount: 1 })
      .mockResolvedValueOnce({ ok: true, clearedCache: true, revokedTokensCount: 1 });

    try {
      await popup.init();

      // Switch Account updates email, avatar, tooltip, and status pill
      await popup.handleSwitchAccount();
      expect(switchSpy).toHaveBeenCalledTimes(1);

      const statusPill = env.document.getElementById('statusPill')!;
      expect(statusPill.textContent).toContain('Connected');
      expect(statusPill.title).toContain('alex.personal@gmail.com');
      expect(accountEmail.textContent).toBe('alex.personal@gmail.com');
      expect(accountAvatar.textContent).toBe('A');
      expect(connectedActions.classList.contains('hidden')).toBe(false);
      expect(disconnectedActions.classList.contains('hidden')).toBe(true);

      // Disconnect with clearCache unchecked keeps celebrations and resets badge to Not Connected
      clearCacheCheckbox.checked = false;
      await popup.handleDisconnectAccount();
      expect(disconnectSpy).toHaveBeenNthCalledWith(1, { clearCache: false });
      expect(statusPill.textContent).toContain('Not Connected');
      expect(statusPill.classList.contains('connected')).toBe(false);
      expect(accountEmail.textContent).toBe('Not Connected');
      expect(
        env.document.getElementById('celebrationsList')?.querySelectorAll('.celebration-card')
          .length
      ).toBe(1);

      // Disconnect with clearCache checked clears celebrations list
      clearCacheCheckbox.checked = true;
      await popup.handleDisconnectAccount();
      expect(disconnectSpy).toHaveBeenNthCalledWith(2, { clearCache: true });
      expect(
        env.document.getElementById('celebrationsList')?.querySelectorAll('.celebration-card')
          .length
      ).toBe(0);
    } finally {
      switchSpy.mockRestore();
      disconnectSpy.mockRestore();
    }
  });

  it('clears connected badge state to Sync Error and shows Reconnect button on HTTP 401 or rejected sync', async () => {
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    env.document.body.appendChild(syncFeedback);

    const statusPill = env.document.getElementById('statusPill')!;
    popup.setStatusPill('connected');
    expect(statusPill.classList.contains('connected')).toBe(true);

    const syncSpy = jest.spyOn(storage, 'syncAllCelebrations').mockResolvedValueOnce({
      ok: false,
      error: 'Google Calendar API error (HTTP 401)',
    });

    try {
      await popup.handleSyncAllEvents(true, false);

      expect(statusPill.classList.contains('connected')).toBe(false);
      expect(statusPill.classList.contains('error')).toBe(true);
      expect(statusPill.textContent).toContain('Sync Error');

      const reconnectBtn = syncFeedback.querySelector('#reconnectSyncBtn') as any;
      expect(reconnectBtn).not.toBeNull();
      expect(reconnectBtn.textContent).toBe('Reconnect');
    } finally {
      syncSpy.mockRestore();
    }
  });

  it('bounds HTTP 401 retry to a single attempt so revoked grants do not loop infinitely', async () => {
    let tokenCalls = 0;
    env.chrome.identity.getAuthToken = jest.fn((_opts: any, cb: (token: string | null) => void) => {
      tokenCalls += 1;
      cb(`revoked-token-${tokenCalls}`);
    });
    const removeSpy = jest.spyOn(env.chrome.identity, 'removeCachedAuthToken');

    (global as any).fetch = jest.fn().mockImplementation(() =>
      Promise.resolve({
        ok: false,
        status: 401,
        json: async () => ({ error: { code: 401, message: 'Invalid Credentials' } }),
      })
    );

    const res = await storage.fetchCalendarEventsViaOAuth(30, false);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('HTTP 401');
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(tokenCalls).toBe(2);
  });

  it('falls back to manifest client ID ending in 024ffd6 when chrome.runtime.getManifest is unavailable', () => {
    const prevId = env.chrome.runtime.id;
    const prevGetManifest = env.chrome.runtime.getManifest;
    env.chrome.runtime.id = 'unmapped-test-extension-id';
    delete env.chrome.runtime.getManifest;

    try {
      const clientId = storage.getOAuthClientId();
      expect(clientId).toBe(
        '729862306327-an80jd949sgt4j0crmleunlhm024ffd6.apps.googleusercontent.com'
      );
    } finally {
      env.chrome.runtime.id = prevId;
      env.chrome.runtime.getManifest = prevGetManifest;
    }
  });

  it('maps OAuth 401 and authorization failures in handleSyncAllEvents to plain recovery copy directing users to Retry Sync', async () => {
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    env.document.body.appendChild(syncFeedback);

    const syncSpy = jest
      .spyOn(storage, 'syncAllCelebrations')
      .mockResolvedValueOnce({
        ok: false,
        error: 'Google Calendar API error (HTTP 401)',
      })
      .mockResolvedValueOnce({
        ok: false,
        error: 'Google Calendar authorization could not be completed.',
      });

    try {
      await popup.handleSyncAllEvents(true, false);
      expect(syncFeedback.className).toContain('error');
      expect(syncFeedback.textContent).toContain(
        'Google Calendar access expired. Click Retry Sync to reconnect.'
      );
      expect(syncFeedback.textContent).not.toContain('HTTP 401');
      expect(syncFeedback.querySelector('.btn-retry-sync')).not.toBeNull();

      await popup.handleSyncAllEvents(true, false);
      expect(syncFeedback.className).toContain('error');
      expect(syncFeedback.textContent).toContain(
        'Google Calendar authorization was not completed. Click Retry Sync to try again.'
      );
      expect(syncFeedback.querySelector('.btn-retry-sync')).not.toBeNull();
    } finally {
      syncSpy.mockRestore();
    }
  });

  it('shows fallback calendar notice before discovery and calls storage.fetchCalendarList when Refresh calendars is clicked', async () => {
    const settingsDrawer = env.document.getElementById('settingsDrawer')!;
    const calendarsList = env.document.createElement('div');
    calendarsList.id = 'calendarsList';
    const fallbackNotice = env.document.createElement('p');
    fallbackNotice.id = 'calendarsFallbackNotice';
    fallbackNotice.className = 'calendars-fallback-notice hidden';
    const refreshBtn = env.document.createElement('button');
    refreshBtn.id = 'refreshCalendarsBtn';
    settingsDrawer.appendChild(fallbackNotice);
    settingsDrawer.appendChild(refreshBtn);
    settingsDrawer.appendChild(calendarsList);

    await popup.init();

    // Before discovery, fallback calendars notice is visible
    expect(fallbackNotice.classList.contains('hidden')).toBe(false);
    expect(calendarsList.querySelectorAll('.calendar-checkbox')).toHaveLength(2);

    const fetchCalSpy = jest.spyOn(storage, 'fetchCalendarList').mockResolvedValue({
      ok: true,
      calendars: [
        {
          id: 'primary',
          summary: 'Primary Calendar',
          primary: true,
          accessRole: 'owner',
          isReadOnly: false,
          selected: true,
        },
        {
          id: 'family@group.calendar.google.com',
          summary: 'Family Birthdays',
          primary: false,
          accessRole: 'writer',
          isReadOnly: false,
          selected: true,
        },
        {
          id: 'holidays@group.v.calendar.google.com',
          summary: 'US Holidays',
          primary: false,
          accessRole: 'reader',
          isReadOnly: true,
          selected: false,
        },
      ],
    });

    try {
      await popup.handleRefreshCalendars();
      expect(fetchCalSpy).toHaveBeenCalledWith(true);
      expect(fallbackNotice.classList.contains('hidden')).toBe(true);
      expect(calendarsList.querySelectorAll('.calendar-checkbox')).toHaveLength(3);
      const feedback = env.document.getElementById('connectionFeedback')!;
      expect(feedback.textContent).toContain('Loaded 3 Google calendars');
    } finally {
      fetchCalSpy.mockRestore();
    }
  });

  it('supports roving tabindex and ArrowLeft/ArrowRight/Home/End keyboard navigation on #syncWindowGroup', async () => {
    const settingsDrawer = env.document.getElementById('settingsDrawer')!;
    const syncWindowGroup = env.document.createElement('div');
    syncWindowGroup.id = 'syncWindowGroup';
    syncWindowGroup.setAttribute('role', 'radiogroup');

    const btns: any[] = [];
    [30, 90, 365].forEach((d) => {
      const btn = env.document.createElement('button');
      btn.className = 'sync-window-btn' + (d === 365 ? ' active' : '');
      btn.dataset.days = String(d);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', d === 365 ? 'true' : 'false');
      btn.setAttribute('tabindex', d === 365 ? '0' : '-1');
      syncWindowGroup.appendChild(btn);
      btns.push(btn);
    });
    settingsDrawer.appendChild(syncWindowGroup);

    await popup.init();

    // Initial state: 365 days is active with tabindex="0", others "-1"
    expect(btns[0].getAttribute('tabindex')).toBe('-1');
    expect(btns[1].getAttribute('tabindex')).toBe('-1');
    expect(btns[2].getAttribute('tabindex')).toBe('0');
    expect(btns[2].getAttribute('aria-checked')).toBe('true');

    // ArrowRight wraps from 365 -> 30
    const rightEvt = new MockEvent('keydown', { key: 'ArrowRight' });
    btns[2].dispatchEvent(rightEvt);
    expect(rightEvt.defaultPrevented).toBe(true);
    expect(btns[0].getAttribute('aria-checked')).toBe('true');
    expect(btns[0].getAttribute('tabindex')).toBe('0');
    expect(btns[2].getAttribute('tabindex')).toBe('-1');
    expect(env.document.activeElement).toBe(btns[0]);

    // ArrowRight moves 30 -> 90
    btns[0].dispatchEvent(new MockEvent('keydown', { key: 'ArrowRight' }));
    expect(btns[1].getAttribute('aria-checked')).toBe('true');
    expect(btns[1].getAttribute('tabindex')).toBe('0');
    expect(env.document.activeElement).toBe(btns[1]);

    // ArrowLeft moves 90 -> 30
    btns[1].dispatchEvent(new MockEvent('keydown', { key: 'ArrowLeft' }));
    expect(btns[0].getAttribute('aria-checked')).toBe('true');
    expect(btns[0].getAttribute('tabindex')).toBe('0');
    expect(env.document.activeElement).toBe(btns[0]);

    // End jumps to 365, Home jumps to 30
    btns[0].dispatchEvent(new MockEvent('keydown', { key: 'End' }));
    expect(btns[2].getAttribute('aria-checked')).toBe('true');
    expect(btns[2].getAttribute('tabindex')).toBe('0');
    expect(env.document.activeElement).toBe(btns[2]);

    btns[2].dispatchEvent(new MockEvent('keydown', { key: 'Home' }));
    expect(btns[0].getAttribute('aria-checked')).toBe('true');
    expect(btns[0].getAttribute('tabindex')).toBe('0');
    expect(env.document.activeElement).toBe(btns[0]);
  });

  it('shows recovery prompt and Open Calendar Settings button in #emptyState when stored selectedCalendarIds is empty', async () => {
    const emptyState = env.document.getElementById('emptyState')!;
    const emptyTitle = env.document.createElement('p');
    emptyTitle.id = 'emptyStateTitle';
    const emptyHint = env.document.createElement('p');
    emptyHint.id = 'emptyStateHint';
    const emptyOpenBtn = env.document.createElement('button');
    emptyOpenBtn.id = 'emptyStateOpenSettingsBtn';
    emptyOpenBtn.className = 'btn btn-secondary empty-settings-btn hidden';
    emptyState.appendChild(emptyTitle);
    emptyState.appendChild(emptyHint);
    emptyState.appendChild(emptyOpenBtn);

    await storage.saveSettings({ selectedCalendarIds: [] });
    const authSpy = jest
      .spyOn(storage, 'getGoogleAuthToken')
      .mockResolvedValue({ ok: true, token: 'tok-valid' });
    const loadSpy = jest
      .spyOn(storage, 'loadCelebrations')
      .mockResolvedValue({ celebrations: [], source: 'cache' });

    try {
      await popup.init();
      expect(emptyState.classList.contains('hidden')).toBe(false);
      expect(emptyTitle.textContent).toContain('No calendars are selected');
      expect(emptyOpenBtn.classList.contains('hidden')).toBe(false);

      const settingsDrawer = env.document.getElementById('settingsDrawer')!;
      expect(settingsDrawer.classList.contains('hidden')).toBe(true);
      emptyOpenBtn.dispatchEvent(new MockEvent('click'));
      expect(settingsDrawer.classList.contains('hidden')).toBe(false);
    } finally {
      authSpy.mockRestore();
      loadSpy.mockRestore();
    }
  });

  it('collapses #remindersPanel by default in popup.html and includes roving tabindex on #syncWindowGroup', () => {
    const fs = require('fs');
    const path = require('path');
    const popupHtml = fs.readFileSync(
      path.resolve(__dirname, '../../extension/popup/popup.html'),
      'utf8'
    );
    expect(popupHtml).toContain(
      'id="remindersToggle" class="reminders-toggle-row" aria-expanded="false" aria-controls="remindersPanel"'
    );
    expect(popupHtml).toContain('id="remindersPanel" class="reminders-panel hidden"');
    expect(popupHtml).toContain('data-days="30" role="radio" aria-checked="false" tabindex="-1"');
    expect(popupHtml).toContain('data-days="365" role="radio" aria-checked="true" tabindex="0"');
  });

  it('renders inline Retry Sync, Open Google Calendar, and Support & FAQ recovery controls in #syncFeedback on sync errors without injecting HTML', async () => {
    const syncFeedback = env.document.createElement('div');
    syncFeedback.id = 'syncFeedback';
    syncFeedback.className = 'sync-feedback hidden';
    env.document.body.appendChild(syncFeedback);

    const syncSpy = jest
      .spyOn(storage, 'syncAllCelebrations')
      .mockRejectedValueOnce(new Error('<img src=x onerror=alert(1)> network timeout'));

    try {
      await popup.handleSyncAllEvents(true, false);

      expect(syncFeedback.className).toContain('error');
      expect(syncFeedback.classList.contains('hidden')).toBe(false);
      expect(syncFeedback.querySelector('img')).toBeNull();

      const retryBtn = syncFeedback.querySelector('#retrySyncBtn') as any;
      expect(retryBtn).not.toBeNull();
      expect(retryBtn.textContent).toBe('Retry Sync');

      const openCalLink = syncFeedback.querySelector('#syncOpenCalendarLink') as any;
      expect(openCalLink).not.toBeNull();
      expect(openCalLink.textContent).toBe('Open Google Calendar');
      expect(openCalLink.href).toBe('https://calendar.google.com/');
      expect(openCalLink.target).toBe('_blank');
      expect(openCalLink.rel).toBe('noopener noreferrer');

      const supportLink = syncFeedback.querySelector('#syncSupportLink') as any;
      expect(supportLink).not.toBeNull();
      expect(supportLink.textContent).toBe('Support & FAQ');
      expect(supportLink.href).toBe('https://yearly.click/support.html');
      expect(supportLink.target).toBe('_blank');
      expect(supportLink.rel).toBe('noopener noreferrer');
    } finally {
      syncSpy.mockRestore();
    }
  });

  it('includes Open Google Calendar and Support & FAQ links in popup.html #emptyState and Support & FAQ in .popup-footer', () => {
    const fs = require('fs');
    const path = require('path');
    const html = fs.readFileSync(
      path.resolve(__dirname, '../../extension/popup/popup.html'),
      'utf8'
    );

    const emptyStateMatch = html.match(
      /<div id="emptyState"[\s\S]*?<\/div>\s*(?=<section id="sentHistorySection"|<\/main>)/
    );
    expect(emptyStateMatch).not.toBeNull();
    const emptyStateHtml = emptyStateMatch![0];
    expect(emptyStateHtml).toContain('href="https://calendar.google.com/"');
    expect(emptyStateHtml).toContain('Open Google Calendar');
    expect(emptyStateHtml).toContain('href="https://yearly.click/support.html"');
    expect(emptyStateHtml).toContain('Support &amp; FAQ');

    const footerMatch = html.match(/<footer class="popup-footer">[\s\S]*?<\/footer>/);
    expect(footerMatch).not.toBeNull();
    const footerHtml = footerMatch![0];
    expect(footerHtml).toContain('href="https://yearly.click/support.html"');
    expect(footerHtml).toContain('Support &amp; FAQ');
  });

  it('supports Upcoming, This Week, Sent, and Dismissed status filter chips with Mark Sent undo toast, badge decrement, and Restore', async () => {
    const badgeCalls: any[] = [];
    env.chrome.action = {
      setBadgeText: jest.fn((payload: any) => badgeCalls.push(payload)),
      setBadgeBackgroundColor: jest.fn(),
    };

    // Mount status filter chips + search input + undo toast
    const filtersWrap = env.document.createElement('div');
    filtersWrap.id = 'celebrationsFilters';

    const searchInput = env.document.createElement('input');
    searchInput.id = 'celebrationSearchInput';
    searchInput.type = 'search';
    filtersWrap.appendChild(searchInput);

    const statusGroup = env.document.createElement('div');
    statusGroup.id = 'statusFilterChips';
    const statuses = [
      { key: 'upcoming', label: 'Upcoming', active: true },
      { key: 'this_week', label: 'This Week', active: false },
      { key: 'sent', label: 'Sent', active: false },
      { key: 'dismissed', label: 'Dismissed', active: false },
    ];
    const chipMap: Record<string, any> = {};
    statuses.forEach((st) => {
      const btn = env.document.createElement('button');
      btn.className = st.active ? 'status-filter-chip active' : 'status-filter-chip';
      btn.dataset.status = st.key;
      btn.setAttribute('aria-pressed', st.active ? 'true' : 'false');
      btn.textContent = st.label;
      statusGroup.appendChild(btn);
      chipMap[st.key] = btn;
    });
    filtersWrap.appendChild(statusGroup);
    env.document.body.appendChild(filtersWrap);

    const undoToast = env.document.createElement('div');
    undoToast.id = 'undoToast';
    undoToast.className = 'undo-toast hidden';
    const undoMsg = env.document.createElement('span');
    undoMsg.id = 'undoToastMessage';
    const undoToastBtn = env.document.createElement('button');
    undoToastBtn.id = 'undoDismissBtn';
    undoToast.appendChild(undoMsg);
    undoToast.appendChild(undoToastBtn);
    env.document.body.appendChild(undoToast);

    const d2 = new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0];
    const d5 = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];
    const d20 = new Date(Date.now() + 20 * 86400000).toISOString().split('T')[0];

    await storage.saveCachedCelebrations([
      {
        id: 'evt-status-sarah',
        calendarId: 'primary',
        title: "Sarah's Birthday",
        rawTitle: "Sarah's Birthday",
        recipientName: 'Sarah',
        celebrationType: 'birthday',
        date: d2,
        daysUntil: 2,
      },
      {
        id: 'evt-status-david',
        calendarId: 'primary',
        title: "David's Anniversary",
        rawTitle: "David's Anniversary",
        recipientName: 'David',
        celebrationType: 'anniversary',
        date: d5,
        daysUntil: 5,
      },
      {
        id: 'evt-status-emma',
        calendarId: 'primary',
        title: "Emma's Graduation",
        rawTitle: "Emma's Graduation",
        recipientName: 'Emma',
        celebrationType: 'milestone',
        date: d20,
        daysUntil: 20,
      },
    ]);

    await popup.init();
    const listEl = env.document.getElementById('celebrationsList')!;
    expect(listEl.children.length).toBe(3);

    // Filter to This Week (only daysUntil <= 7: Sarah + David)
    chipMap.this_week.dispatchEvent(new MockEvent('click'));
    expect(chipMap.this_week.getAttribute('aria-pressed')).toBe('true');
    expect(chipMap.upcoming.getAttribute('aria-pressed')).toBe('false');
    expect(listEl.children.length).toBe(2);

    // Mark Sarah as Sent -> moves out of This Week, shows undo toast, decrements badge to 1
    expandCard(listEl.querySelector('.celebration-card'));
    const markBtn = listEl.querySelector('.btn-mark-sent')!;
    markBtn.dispatchEvent(new MockEvent('click'));
    await new Promise((r) => setTimeout(r, 25));

    expect(listEl.children.length).toBe(1);
    expect(undoToast.classList.contains('hidden')).toBe(false);
    expect(undoMsg.textContent).toContain("Marked 'Sarah' as sent");
    expect(badgeCalls[badgeCalls.length - 1]).toEqual({ text: '1' });

    // Switch to Sent view -> Sarah appears with Undo Sent button
    chipMap.sent.dispatchEvent(new MockEvent('click'));
    expect(listEl.children.length).toBe(1);
    const undoSentBtn = listEl.querySelector('.btn-undo-sent')!;
    expect(undoSentBtn).toBeTruthy();
    expect(undoSentBtn.textContent).toBe('Undo Sent');

    // Undo Sent -> Sarah returns to Upcoming and badge restores to 2
    undoSentBtn.dispatchEvent(new MockEvent('click'));
    await new Promise((r) => setTimeout(r, 25));
    expect(badgeCalls[badgeCalls.length - 1]).toEqual({ text: '2' });

    // Switch to Upcoming, dismiss David -> badge decrements to 1, David appears in Dismissed view
    chipMap.upcoming.dispatchEvent(new MockEvent('click'));
    expect(listEl.children.length).toBe(3);
    const davidCard = listEl.children[1];
    davidCard.querySelector('.card-dismiss-btn')!.dispatchEvent(new MockEvent('click'));
    await new Promise((r) => setTimeout(r, 25));
    expect(badgeCalls[badgeCalls.length - 1]).toEqual({ text: '1' });

    chipMap.dismissed.dispatchEvent(new MockEvent('click'));
    expect(listEl.children.length).toBe(1);
    const restoreBtn = listEl.querySelector('.btn-restore-event')!;
    expect(restoreBtn).toBeTruthy();
    restoreBtn.dispatchEvent(new MockEvent('click'));
    await new Promise((r) => setTimeout(r, 25));
    expect(listEl.children.length).toBe(0);
    expect(badgeCalls[badgeCalls.length - 1]).toEqual({ text: '2' });
  });

  describe('Startup parallelization and sync render deduplication', () => {
    it('runs getSettings, getCachedCalendarsAsync, and getGoogleAuthToken(false) concurrently in init() with per-call error fallbacks', async () => {
      env.document.readyState = 'loading';
      jest.resetModules();
      core = require('../../extension/core/CoreEngine.js');
      (global as any).AutoGifterCore = core;
      storage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = storage;

      const DELAY_MS = 45;
      const events: string[] = [];
      const started = { settings: false, calendars: false, auth: false };
      let allStartedBeforeFirstResolve = false;

      const getSettingsSpy = jest.spyOn(storage, 'getSettings').mockImplementation(
        () =>
          new Promise((resolve) => {
            started.settings = true;
            events.push('start:settings');
            setTimeout(() => {
              if (started.settings && started.calendars && started.auth) {
                allStartedBeforeFirstResolve = true;
              }
              events.push('end:settings');
              resolve({
                defaultTone: 'warm',
                reminders: [7, 3],
                syncWindowDays: 365,
                hasConnectedCalendar: true,
              });
            }, DELAY_MS);
          })
      );

      const getCalsSpy = jest.spyOn(storage, 'getCachedCalendarsAsync').mockImplementation(
        () =>
          new Promise((resolve) => {
            started.calendars = true;
            events.push('start:calendars');
            setTimeout(() => {
              events.push('end:calendars');
              resolve([{ id: 'primary', summary: 'Primary', primary: true }]);
            }, DELAY_MS);
          })
      );

      const getAuthSpy = jest.spyOn(storage, 'getGoogleAuthToken').mockImplementation(
        () =>
          new Promise((resolve) => {
            started.auth = true;
            events.push('start:auth');
            setTimeout(() => {
              events.push('end:auth');
              resolve({ ok: true, token: 'parallel-token-1' });
            }, DELAY_MS);
          })
      );

      const loadCelsSpy = jest
        .spyOn(storage, 'loadCelebrations')
        .mockResolvedValue({ celebrations: [], source: 'cache' });
      const emailSpy = jest
        .spyOn(storage, 'getConnectedAccountEmailAsync')
        .mockResolvedValue('user@example.com');
      const syncSpy = jest
        .spyOn(storage, 'syncAllCelebrations')
        .mockResolvedValue({ ok: false, skipped: true } as any);

      try {
        popup = require('../../extension/popup/popup.js');
        const t0 = Date.now();
        await popup.init();
        const elapsedMs = Date.now() - t0;

        // All three independent lookups must start before any resolves
        expect(allStartedBeforeFirstResolve).toBe(true);
        expect(events.slice(0, 3)).toEqual(['start:settings', 'start:calendars', 'start:auth']);
        // Parallel duration (~45ms) should be well below sequential sum (3 * 45ms = 135ms)
        expect(elapsedMs).toBeLessThan(DELAY_MS * 2.5);

        // Per-call error fallback: failing calendar and auth lookups still complete init() cleanly
        getCalsSpy.mockRejectedValueOnce(new Error('Calendar storage unavailable'));
        getAuthSpy.mockRejectedValueOnce(new Error('Auth lookup failed'));
        await expect(popup.init()).resolves.toBeUndefined();
      } finally {
        syncSpy.mockRestore();
        getSettingsSpy.mockRestore();
        getCalsSpy.mockRestore();
        getAuthSpy.mockRestore();
        loadCelsSpy.mockRestore();
        emailSpy.mockRestore();
      }
    });

    it('renders each visible celebration card once (O(K)) per sync across both chrome.storage.onChanged orderings and still renders idle background updates', async () => {
      const K = 6;
      const syncedEvents = Array.from({ length: K }, (_, i) => ({
        id: `dedupe-evt-${i + 1}`,
        calendarId: 'primary',
        recipientName: `Friend ${i + 1}`,
        celebrationType: 'birthday',
        date: `2026-11-${String(i + 10).padStart(2, '0')}`,
        daysUntil: i + 2,
      }));

      env.document.readyState = 'loading';
      jest.resetModules();
      core = require('../../extension/core/CoreEngine.js');
      (global as any).AutoGifterCore = core;
      storage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = storage;
      popup = require('../../extension/popup/popup.js');
      await popup.init();

      const celebrationsList = env.document.getElementById('celebrationsList')!;

      // Count rendered celebration cards via resolveOccasionCategory (called once per renderCelebrationCard)
      const cardRenderSpy = jest.spyOn(core, 'resolveOccasionCategory');
      const syncSpy = jest.spyOn(storage, 'syncAllCelebrations');
      const saveSettingsSpy = jest.spyOn(storage, 'saveSettings');

      try {
        // Ordering A: chrome.storage.onChanged fires DURING storage.syncAllCelebrations()
        cardRenderSpy.mockClear();
        syncSpy.mockImplementationOnce(async () => {
          storage.saveCachedCelebrations(syncedEvents);
          return {
            ok: true,
            source: 'oauth',
            handledByBackground: true,
            data: { sync: { events: syncedEvents, scanned: K, enriched: K } },
          };
        });

        await popup.handleSyncAllEvents(true, false);
        expect(celebrationsList.children.length).toBe(K);
        // Exactly K card renders (1 pass), NOT 2 * K
        expect(cardRenderSpy).toHaveBeenCalledTimes(K);
        // Background worker already persisted hasConnectedCalendar
        expect(saveSettingsSpy).not.toHaveBeenCalled();

        // Ordering B: chrome.storage.onChanged arrives AFTER handleSyncAllEvents() finishes
        const nextEvents = syncedEvents.map((ev) => ({
          ...ev,
          id: `${ev.id}-v2`,
          recipientName: `${ev.recipientName} Updated`,
        }));
        cardRenderSpy.mockClear();
        syncSpy.mockImplementationOnce(async () => ({
          ok: true,
          source: 'oauth',
          handledByBackground: true,
          data: { sync: { events: nextEvents, scanned: K, enriched: K } },
        }));

        await popup.handleSyncAllEvents(true, false);
        expect(cardRenderSpy).toHaveBeenCalledTimes(K);
        const firstCardAfterSync = celebrationsList.children[0];

        // Late chrome.storage.onChanged with a cloned array of identical synced events
        const clonedFromIpc = JSON.parse(JSON.stringify(nextEvents));
        env.chrome.storage.onChanged._listeners.forEach((fn: any) =>
          fn({ autogifter_cached_celebrations: { newValue: clonedFromIpc } }, 'local')
        );
        // Must skip redundant DOM rebuild
        expect(cardRenderSpy).toHaveBeenCalledTimes(K);
        expect(celebrationsList.children[0]).toBe(firstCardAfterSync);

        // Edge case: Idle background alarm sync with NEW celebrations still renders immediately
        const alarmEvents = [
          {
            id: 'alarm-evt-1',
            calendarId: 'primary',
            recipientName: 'Alarm Sync Friend',
            celebrationType: 'anniversary',
            date: '2026-12-01',
            daysUntil: 5,
          },
        ];
        cardRenderSpy.mockClear();
        env.chrome.storage.onChanged._listeners.forEach((fn: any) =>
          fn({ autogifter_cached_celebrations: { newValue: alarmEvents } }, 'local')
        );
        expect(celebrationsList.children.length).toBe(1);
        expect(celebrationsList.children[0].textContent).toContain('Alarm Sync Friend');
        expect(cardRenderSpy).toHaveBeenCalledTimes(1);
      } finally {
        cardRenderSpy.mockRestore();
        syncSpy.mockRestore();
        saveSettingsSpy.mockRestore();
      }
    });

    it('persists hasConnectedCalendar once on direct OAuth fallback when unset and skips redundant writes once connected', async () => {
      env.document.readyState = 'loading';
      jest.resetModules();
      core = require('../../extension/core/CoreEngine.js');
      (global as any).AutoGifterCore = core;
      storage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = storage;
      await storage.saveSettings({ hasConnectedCalendar: false });

      popup = require('../../extension/popup/popup.js');
      await popup.init();

      const saveSettingsSpy = jest.spyOn(storage, 'saveSettings');
      const syncSpy = jest.spyOn(storage, 'syncAllCelebrations').mockResolvedValue({
        ok: true,
        source: 'oauth',
        data: {
          sync: {
            events: [
              {
                id: 'direct-oauth-1',
                recipientName: 'Direct OAuth Friend',
                celebrationType: 'birthday',
                date: '2026-11-15',
                daysUntil: 4,
              },
            ],
            scanned: 1,
            enriched: 1,
          },
        },
      });

      try {
        // First sync via direct OAuth fallback (not handledByBackground, hasConnectedCalendar=false)
        await popup.handleSyncAllEvents(true, false);
        expect(saveSettingsSpy).toHaveBeenCalledTimes(1);
        expect(saveSettingsSpy).toHaveBeenCalledWith({ hasConnectedCalendar: true });

        // Second sync: currentSettings.hasConnectedCalendar is now true in memory -> skip write
        saveSettingsSpy.mockClear();
        await popup.handleSyncAllEvents(true, false);
        expect(saveSettingsSpy).not.toHaveBeenCalled();
      } finally {
        saveSettingsSpy.mockRestore();
        syncSpy.mockRestore();
      }
    });

    it('renders turning-age badge, warm-gold milestone pill, and ordinal greeting on milestone celebration cards', () => {
      expect(popup.formatCelebrationTypeBadge('birthday', 'birthday', '30th Birthday')).toEqual({
        label: '🎂 30th Birthday',
        className: 'birthday',
      });
      expect(
        popup.formatCelebrationTypeBadge('anniversary', 'anniversary', '25th Anniversary')
      ).toEqual({
        label: '💍 25th Anniversary',
        className: 'anniversary',
      });
      expect(popup.formatCelebrationTypeBadge('birthday', 'birthday')).toEqual({
        label: '🎂 Birthday',
        className: 'birthday',
      });

      const container = env.document.createElement('div');
      const milestoneCard = popup.renderCelebrationCard(
        {
          id: 'evt-sarah-30th',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Sarah's 30th Birthday (1996)",
          date: '2026-11-15',
          daysUntil: 2,
          milestoneNumber: 30,
          milestoneLabel: '30th Birthday',
          isMilestone: true,
        },
        container
      );

      const badges = milestoneCard.querySelectorAll('.badge-tag');
      const typeBadge = badges.find((el: any) => el.classList.contains('birthday'));
      expect(typeBadge?.textContent?.replace(/\s+/g, ' ').trim()).toBe('🎂 30th Birthday');

      const milestonePill = milestoneCard.querySelector('.milestone-pill');
      expect(milestonePill).not.toBeNull();
      expect(milestonePill?.textContent?.replace(/\s+/g, ' ').trim()).toBe('✨ Milestone');

      expandCard(milestoneCard);
      const greetingInput = milestoneCard.querySelector('.greeting-preview-box') as any;
      expect(greetingInput?.value).toContain('Happy 30th Birthday, Sarah!');

      // Non-milestone turning age shows ordinal badge without the ✨ Milestone pill
      const regularAgeCard = popup.renderCelebrationCard(
        {
          id: 'evt-alex-27th',
          recipientName: 'Alex',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Alex's 27th Birthday",
          date: '2026-11-20',
          daysUntil: 7,
          milestoneNumber: 27,
          milestoneLabel: '27th Birthday',
          isMilestone: false,
        },
        container
      );

      const regularTypeBadge = regularAgeCard
        .querySelectorAll('.badge-tag')
        .find((el: any) => el.classList.contains('birthday'));
      expect(regularTypeBadge?.textContent?.replace(/\s+/g, ' ').trim()).toBe('🎂 27th Birthday');
      expect(regularAgeCard.querySelector('.milestone-pill')).toBeNull();
      expandCard(regularAgeCard);
      const regularGreetingInput = regularAgeCard.querySelector('.greeting-preview-box') as any;
      expect(regularGreetingInput?.value).toContain('Happy 27th Birthday, Alex!');
    });

    it('renders upcoming celebration card headers in a two-row stacked layout while preserving gift-sent cards', async () => {
      await storage.saveRecipientProfile('Sarah Chen', {
        reminderDays: [7, 1],
      });
      await popup.refreshRecipientProfiles();

      const container = document.getElementById('celebrationsList')!;
      const card = popup.renderCelebrationCard(
        {
          id: 'evt-sarah-two-row',
          recipientName: 'Sarah Chen',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          rawTitle: "Sarah Chen's 30th Birthday",
          date: '2026-01-03',
          daysUntil: 3,
          calendarName: 'Primary',
          milestoneNumber: 30,
          milestoneLabel: '30th Birthday',
          isMilestone: true,
          isReadOnly: false,
        },
        container
      );

      const header = card.querySelector('.card-accordion-header')!;
      const trigger = header.querySelector('.card-accordion-trigger')!;
      const actions = header.querySelector('.card-header-actions')!;
      const metaRow = header.querySelector('.card-header-meta-row')!;

      expect(header).toBeTruthy();
      expect(trigger).toBeTruthy();
      expect(actions).toBeTruthy();
      expect(metaRow).toBeTruthy();

      // Row 1: recipient name + chevron inside trigger; quick actions in sibling actions container
      expect(trigger.querySelector('.card-recipient-name')?.textContent).toBe('Sarah Chen');
      expect(trigger.querySelector('.card-accordion-chevron')).toBeTruthy();
      expect(trigger.querySelector('.card-date')).toBeNull();
      expect(trigger.querySelector('.milestone-pill')).toBeNull();
      expect(trigger.querySelector('.card-custom-reminders-pill')).toBeNull();

      const snoozeBtn = actions.querySelector('.card-snooze-btn')!;
      const editBtn = actions.querySelector('.card-edit-btn')!;
      const dismissBtn = actions.querySelector('.card-dismiss-btn')!;
      expect(snoozeBtn).toBeTruthy();
      expect(editBtn).toBeTruthy();
      expect(dismissBtn).toBeTruthy();
      expect(snoozeBtn.getAttribute('aria-label')).toContain('Snooze');
      expect(editBtn.getAttribute('aria-label')).toContain('Edit');
      expect(dismissBtn.getAttribute('aria-label')).toContain('Dismiss');

      // Row 2: date subline, occasion pill, milestone pill, and custom reminders pill
      expect(metaRow.querySelector('.card-date')?.textContent).toContain('Primary');
      const occasionPill = metaRow
        .querySelectorAll('.badge-tag')
        .find((el: any) => el.classList.contains('birthday'));
      expect(occasionPill?.textContent?.replace(/\s+/g, ' ').trim()).toBe('🎂 30th Birthday');
      expect(metaRow.querySelector('.milestone-pill')).toBeTruthy();
      const customPill = metaRow.querySelector('.card-custom-reminders-pill')!;
      expect(customPill).toBeTruthy();
      expect(customPill.classList.contains('hidden')).toBe(false);

      // Clicking Row 2 toggles accordion expansion without needing to hit Row 1
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      metaRow.click();
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(card.classList.contains('celebration-card--expanded')).toBe(true);

      // Clicking Snooze opens non-modal dialog popover without collapsing the expanded card
      const snoozePopover = card.querySelector('.card-snooze-popover')!;
      expect(snoozeBtn.getAttribute('aria-haspopup')).toBe('dialog');
      expect(snoozeBtn.getAttribute('aria-controls')).toBe(snoozePopover.id);
      expect(snoozePopover.id).toBeTruthy();
      expect(snoozePopover.getAttribute('role')).toBe('dialog');
      expect(snoozePopover.getAttribute('aria-label')).toBe('Snooze options for Sarah Chen');
      expect(snoozePopover.querySelectorAll('[role="menuitem"]')).toHaveLength(0);

      snoozeBtn.click();
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(snoozeBtn.getAttribute('aria-expanded')).toBe('true');
      expect(snoozePopover.classList.contains('hidden')).toBe(false);
      expect(env.document.activeElement).toBe(
        snoozePopover.querySelector('[data-snooze-preset="tonight"]')
      );

      // Opening Custom Date and pressing Escape closes popover, collapses custom row,
      // restores focus to snoozeBtn, and keeps parent card accordion expanded
      const customToggleBtn = snoozePopover.querySelector('[data-snooze-preset="custom"]')!;
      const customRow = snoozePopover.querySelector('.snooze-custom-date-row')!;
      const customDateInput = snoozePopover.querySelector('.snooze-custom-date-input')!;
      customToggleBtn.click();
      expect(customRow.classList.contains('hidden')).toBe(false);
      expect(env.document.activeElement).toBe(customDateInput);

      const escEvt = new MockEvent('keydown', { key: 'Escape', bubbles: true });
      customDateInput.dispatchEvent(escEvt);
      expect(escEvt.defaultPrevented).toBe(true);
      expect(snoozePopover.classList.contains('hidden')).toBe(true);
      expect(customRow.classList.contains('hidden')).toBe(true);
      expect(snoozeBtn.getAttribute('aria-expanded')).toBe('false');
      expect(env.document.activeElement).toBe(snoozeBtn);
      expect(trigger.getAttribute('aria-expanded')).toBe('true');

      // Re-opening after Escape starts with customRow collapsed
      snoozeBtn.click();
      expect(snoozePopover.classList.contains('hidden')).toBe(false);
      expect(customRow.classList.contains('hidden')).toBe(true);
      snoozeBtn.click();
      expect(snoozePopover.classList.contains('hidden')).toBe(true);

      // Clicking Row 2 again collapses the card
      metaRow.click();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(card.classList.contains('celebration-card--expanded')).toBe(false);

      // Gift-sent card layout remains unchanged (single .card-top, no .card-header-meta-row)
      const sentCard = popup.renderCelebrationCard(
        {
          id: 'evt-sent-unchanged',
          recipientName: 'Jamie',
          celebrationType: 'birthday',
          date: '2026-01-05',
          daysUntil: 5,
          giftSent: true,
          giftSentRecord: { giftName: 'Rose Bouquet' },
        },
        container
      );
      expect(sentCard.querySelector('.card-top')).toBeTruthy();
      expect(sentCard.querySelector('.card-header-meta-row')).toBeNull();
    });
  });

  describe('Recipient Profile Persistence & Live Sync in Popup Cards', () => {
    it('hydrates saved tone, relationship, tags, and Gift Notes on card render and persists edits with 400ms notes debounce', async () => {
      jest.useFakeTimers();
      try {
        await storage.saveRecipientProfile('Sarah Chen', {
          tone: 'fun',
          relationship: 'family',
          notes: 'Loves oat lattes',
          tags: ['Peonies', 'Pour-over coffee'],
        });
        await popup.refreshRecipientProfiles();

        const container = env.document.createElement('div');
        expandCard(
          popup.renderCelebrationCard(
            {
              id: 'evt-sarah-profile',
              recipientName: 'Sarah Chen',
              celebrationType: 'birthday',
              date: '2026-10-18',
              daysUntil: 5,
            },
            container
          )
        );

        const tonePills = container.querySelectorAll('.popup-tone-pill');
        const funPill = tonePills.find((b: any) => b.dataset && b.dataset.tone === 'fun') as any;
        const formalPill = tonePills.find(
          (b: any) => b.dataset && b.dataset.tone === 'formal'
        ) as any;
        expect(funPill.classList.contains('active')).toBe(true);

        const relSelect = container.querySelector('.popup-relationship-select') as any;
        expect(relSelect.value).toBe('family');

        const notesInput = container.querySelector('.popup-gift-notes-input') as any;
        expect(notesInput.value).toBe('Loves oat lattes');

        const tagChips = container.querySelectorAll('.popup-tag-chip');
        expect(tagChips).toHaveLength(2);

        // Immediate auto-save on tone pill click
        formalPill.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
        await Promise.resolve();
        await Promise.resolve();
        expect((await storage.getRecipientProfile('Sarah Chen')).tone).toBe('formal');

        // Immediate auto-save on relationship change
        relSelect.value = 'colleague';
        relSelect.dispatchEvent({ type: 'change', stopPropagation: jest.fn() });
        await Promise.resolve();
        await Promise.resolve();
        expect((await storage.getRecipientProfile('Sarah Chen')).relationship).toBe('colleague');

        // Add tag via inline input
        const addTagBtn = container.querySelector('.popup-add-tag-btn') as any;
        const tagInput = container.querySelector('.popup-tag-input') as any;
        addTagBtn.dispatchEvent({ type: 'click', stopPropagation: jest.fn() });
        tagInput.value = 'Matcha';
        tagInput.dispatchEvent({
          type: 'keydown',
          key: 'Enter',
          preventDefault: jest.fn(),
          stopPropagation: jest.fn(),
        });
        await Promise.resolve();
        await Promise.resolve();
        expect((await storage.getRecipientProfile('Sarah Chen')).tags).toEqual([
          'Peonies',
          'Pour-over coffee',
          'Matcha',
        ]);

        // Debounced 400ms save for Gift Notes edits
        notesInput.value = 'Prefers yellow lilies and experiences';
        notesInput.dispatchEvent({ type: 'input' });
        jest.advanceTimersByTime(300);
        await Promise.resolve();
        expect((await storage.getRecipientProfile('Sarah Chen')).notes).toBe('Loves oat lattes');

        jest.advanceTimersByTime(150);
        await Promise.resolve();
        await Promise.resolve();
        expect((await storage.getRecipientProfile('Sarah Chen')).notes).toBe(
          'Prefers yellow lilies and experiences'
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('propagates cross-surface profile updates via chrome.storage.onChanged without manual reload', async () => {
      const listeners: Array<(changes: any, areaName: string) => void> = [];
      (global as any).chrome.storage.onChanged = {
        addListener: jest.fn((fn: any) => listeners.push(fn)),
      };
      jest.resetModules();
      const freshPopup = require('../../extension/popup/popup.js');

      const container = env.document.createElement('div');
      expandCard(
        freshPopup.renderCelebrationCard(
          {
            id: 'evt-cross-1',
            recipientName: 'Maya Lin',
            celebrationType: 'birthday',
            date: '2026-11-01',
            daysUntil: 8,
          },
          container
        )
      );

      expect(listeners.length).toBeGreaterThan(0);
      listeners.forEach((fn) =>
        fn(
          {
            autogifter_recipient_profiles: {
              newValue: {
                'maya lin': {
                  tone: 'fun',
                  relationship: 'partner',
                  notes: 'Updated from Calendar modal',
                  tags: ['Orchids'],
                  updatedAt: Date.now(),
                },
              },
            },
          },
          'local'
        )
      );

      const relSelect = container.querySelector('.popup-relationship-select') as any;
      const notesInput = container.querySelector('.popup-gift-notes-input') as any;
      const funPill = container
        .querySelectorAll('.popup-tone-pill')
        .find((b: any) => b.dataset && b.dataset.tone === 'fun') as any;
      expect(relSelect.value).toBe('partner');
      expect(notesInput.value).toBe('Updated from Calendar modal');
      expect(funPill.classList.contains('active')).toBe(true);
      expect(container.querySelectorAll('.popup-tag-chip')).toHaveLength(1);
    });
  });

  describe('Inline Quick Add Form & Local CSV/ICS Import', () => {
    function mountCreatorDom() {
      const syncBanner = env.document.createElement('div');
      const toggleBtn = env.document.createElement('button');
      toggleBtn.id = 'toggleQuickAddBtn';
      toggleBtn.className = 'btn btn-quick-add-toggle hidden';
      syncBanner.appendChild(toggleBtn);
      env.document.body.appendChild(syncBanner);

      const activeSlot = env.document.createElement('div');
      activeSlot.id = 'quickAddActiveSlot';
      activeSlot.className = 'quick-add-active-slot hidden';
      env.document.body.appendChild(activeSlot);

      const emptyState =
        env.document.getElementById('emptyState') || env.document.createElement('div');
      const creatorCard = env.document.createElement('section');
      creatorCard.id = 'celebrationCreatorCard';
      creatorCard.className = 'creator-card';

      const tabQuick = env.document.createElement('button');
      tabQuick.id = 'creatorTabQuickAdd';
      tabQuick.className = 'creator-tab-btn active';
      const tabImport = env.document.createElement('button');
      tabImport.id = 'creatorTabImport';
      tabImport.className = 'creator-tab-btn';

      const quickPanel = env.document.createElement('form');
      quickPanel.id = 'quickAddTabPanel';
      quickPanel.className = 'creator-panel';

      const nameInput = env.document.createElement('input');
      nameInput.id = 'quickAddNameInput';
      nameInput.value = '';

      const occasionGroup = env.document.createElement('div');
      occasionGroup.id = 'quickAddOccasionGroup';
      ['birthday', 'anniversary', 'other'].forEach((occ) => {
        const pill = env.document.createElement('button');
        pill.className = occ === 'birthday' ? 'occasion-pill-btn active' : 'occasion-pill-btn';
        pill.dataset.occasion = occ;
        occasionGroup.appendChild(pill);
      });

      const monthSelect = env.document.createElement('select');
      monthSelect.id = 'quickAddMonthSelect';
      monthSelect.value = '5';
      const daySelect = env.document.createElement('select');
      daySelect.id = 'quickAddDaySelect';
      daySelect.value = '14';

      const yearInput = env.document.createElement('input');
      yearInput.id = 'quickAddYearInput';
      yearInput.value = '';

      const yearPreview = env.document.createElement('div');
      yearPreview.id = 'quickAddYearPreview';
      yearPreview.className = 'creator-year-preview hidden';
      const yearPreviewIcon = env.document.createElement('span');
      yearPreviewIcon.id = 'quickAddYearPreviewIcon';
      const yearPreviewText = env.document.createElement('span');
      yearPreviewText.id = 'quickAddYearPreviewText';
      yearPreview.appendChild(yearPreviewIcon);
      yearPreview.appendChild(yearPreviewText);

      const repeatCheckbox = env.document.createElement('input');
      repeatCheckbox.id = 'quickAddRepeatCheckbox';
      repeatCheckbox.type = 'checkbox';
      repeatCheckbox.checked = true;

      const quickFeedback = env.document.createElement('div');
      quickFeedback.id = 'quickAddFeedback';
      quickFeedback.className = 'creator-feedback hidden';

      const saveBtn = env.document.createElement('button');
      saveBtn.id = 'quickAddSaveBtn';
      saveBtn.textContent = 'Save Celebration';

      quickPanel.appendChild(nameInput);
      quickPanel.appendChild(occasionGroup);
      quickPanel.appendChild(monthSelect);
      quickPanel.appendChild(daySelect);
      quickPanel.appendChild(yearInput);
      quickPanel.appendChild(yearPreview);
      quickPanel.appendChild(repeatCheckbox);
      quickPanel.appendChild(quickFeedback);
      quickPanel.appendChild(saveBtn);

      const importPanel = env.document.createElement('div');
      importPanel.id = 'importTabPanel';
      importPanel.className = 'creator-panel hidden';

      const importFileInput = env.document.createElement('input');
      importFileInput.id = 'importFileInput';
      const importDropZone = env.document.createElement('div');
      importDropZone.id = 'importDropZone';
      const importSelectFileBtn = env.document.createElement('button');
      importSelectFileBtn.id = 'importSelectFileBtn';

      const importPreviewPanel = env.document.createElement('div');
      importPreviewPanel.id = 'importPreviewPanel';
      importPreviewPanel.className = 'import-preview-panel hidden';
      const importPreviewSummary = env.document.createElement('div');
      importPreviewSummary.id = 'importPreviewSummary';
      const importPreviewList = env.document.createElement('div');
      importPreviewList.id = 'importPreviewList';
      const importProgressText = env.document.createElement('div');
      importProgressText.id = 'importProgressText';
      importProgressText.className = 'import-progress-text hidden';
      const importConfirmBtn = env.document.createElement('button');
      importConfirmBtn.id = 'importConfirmBtn';
      const importClearBtn = env.document.createElement('button');
      importClearBtn.id = 'importClearBtn';
      const importFeedback = env.document.createElement('div');
      importFeedback.id = 'importFeedback';
      importFeedback.className = 'creator-feedback hidden';

      importPreviewPanel.appendChild(importPreviewSummary);
      importPreviewPanel.appendChild(importPreviewList);
      importPreviewPanel.appendChild(importProgressText);
      importPreviewPanel.appendChild(importConfirmBtn);
      importPreviewPanel.appendChild(importClearBtn);
      importPanel.appendChild(importFileInput);
      importPanel.appendChild(importDropZone);
      importPanel.appendChild(importSelectFileBtn);
      importPanel.appendChild(importPreviewPanel);
      importPanel.appendChild(importFeedback);

      creatorCard.appendChild(tabQuick);
      creatorCard.appendChild(tabImport);
      creatorCard.appendChild(quickPanel);
      creatorCard.appendChild(importPanel);
      emptyState.appendChild(creatorCard);

      return {
        toggleBtn,
        activeSlot,
        creatorCard,
        tabQuick,
        tabImport,
        quickPanel,
        importPanel,
        nameInput,
        monthSelect,
        daySelect,
        yearInput,
        yearPreview,
        yearPreviewText,
        repeatCheckbox,
        quickFeedback,
        saveBtn,
        importPreviewPanel,
        importPreviewSummary,
        importPreviewList,
        importConfirmBtn,
        importFeedback,
      };
    }

    it('validates empty name, creates a recurring celebration on submit, and renders it in #celebrationsList', async () => {
      const dom = mountCreatorDom();
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      await popup.init();

      // Empty name blocked before API call
      const createSpy = jest.spyOn(storage, 'createCelebrationEvent');
      const invalidRes = await popup.handleQuickAddSubmit(new MockEvent('submit'));
      expect(invalidRes.ok).toBe(false);
      expect(createSpy).not.toHaveBeenCalled();
      expect(dom.quickFeedback.textContent).toContain('recipient name');

      // Valid submission creates event and renders celebration card
      createSpy.mockResolvedValue({
        ok: true,
        eventId: 'evt-quick-1',
        celebration: {
          id: 'evt-quick-1',
          calendarId: 'primary',
          rawTitle: "Sarah Chen's Anniversary 💐",
          recipientName: 'Sarah Chen',
          celebrationType: 'anniversary',
          occasionCategory: 'anniversary',
          date: '2027-05-14',
          daysUntil: 12,
          isAllDay: true,
          hasYearlyLinks: true,
        },
      });

      popup.setSelectedQuickAddOccasion('anniversary');
      dom.nameInput.value = 'Sarah Chen';
      dom.monthSelect.value = '5';
      dom.daySelect.value = '14';
      dom.repeatCheckbox.checked = true;

      const res = await popup.handleQuickAddSubmit(new MockEvent('submit'));
      expect(res.ok).toBe(true);
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientName: 'Sarah Chen',
          occasion: 'anniversary',
          month: 5,
          day: 14,
          repeatYearly: true,
        }),
        expect.objectContaining({ interactive: true })
      );
      expect(dom.nameInput.value).toBe('');
      const listEl = env.document.getElementById('celebrationsList');
      expect(listEl?.children.length).toBeGreaterThan(0);

      // Persistent toggle opens/closes creator card above populated list
      popup.setQuickAddPanelOpen(true);
      expect(dom.activeSlot.classList.contains('hidden')).toBe(false);
      expect(dom.toggleBtn.getAttribute('aria-expanded')).toBe('true');
      popup.setQuickAddPanelOpen(false);
      expect(dom.activeSlot.classList.contains('hidden')).toBe(true);

      createSpy.mockRestore();
    });

    it('previews turning age for valid optional year, rejects invalid years inline, and passes originYear on submit and import', async () => {
      const dom = mountCreatorDom();
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      await popup.init();

      const createSpy = jest.spyOn(storage, 'createCelebrationEvent');
      let batchSpy: jest.SpyInstance | null = null;

      try {
        // Invalid year shows inline error and blocks API call
        popup.setSelectedQuickAddOccasion('birthday');
        dom.nameInput.value = 'Sarah Chen';
        dom.monthSelect.value = '5';
        dom.daySelect.value = '14';
        dom.yearInput.value = '1850';

        const badRes = await popup.handleQuickAddSubmit(new MockEvent('submit'));
        expect(badRes.ok).toBe(false);
        expect(createSpy).not.toHaveBeenCalled();
        expect(dom.quickFeedback.textContent).toContain('1900');
        expect(dom.yearInput.getAttribute('aria-invalid')).toBe('true');

        // Valid year updates inline warm-amber preview and submits originYear
        dom.yearInput.value = '1990';
        dom.yearInput.dispatchEvent(new MockEvent('input'));
        expect(dom.yearPreview.classList.contains('hidden')).toBe(false);
        expect(dom.yearPreviewText.textContent).toContain('Born: 1990');
        expect(dom.yearPreviewText.textContent).toContain('Birthday badge enabled');

        createSpy.mockResolvedValue({
          ok: true,
          eventId: 'evt-quick-year-1',
          celebration: {
            id: 'evt-quick-year-1',
            calendarId: 'primary',
            rawTitle: "Sarah Chen's Birthday 🎂",
            recipientName: 'Sarah Chen',
            celebrationType: 'birthday',
            occasionCategory: 'birthday',
            originYear: 1990,
            milestoneNumber: 36,
            milestoneLabel: '36th Birthday',
            date: '2026-05-14',
            daysUntil: 12,
            isAllDay: true,
            hasYearlyLinks: true,
          },
        });

        const okRes = await popup.handleQuickAddSubmit(new MockEvent('submit'));
        expect(okRes.ok).toBe(true);
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            recipientName: 'Sarah Chen',
            occasion: 'birthday',
            month: 5,
            day: 14,
            originYear: 1990,
          }),
          expect.objectContaining({ interactive: true })
        );
        expect(dom.yearInput.value).toBe('');
        expect(dom.yearPreview.classList.contains('hidden')).toBe(true);

        // Bulk import preview displays parsed year & turning age and passes originYear to batch/create
        const csvText = 'Name,Occasion,Date\nElena Rostova,Birthday,1990-05-14\n';
        const parsed = popup.handleImportFileContent('birthdays.csv', csvText);
        expect(parsed.validCount).toBe(1);
        expect(dom.importPreviewList.textContent).toContain('1990');
        expect(dom.importPreviewList.textContent).toContain('Turning');

        batchSpy = jest.spyOn(storage, 'createCelebrationEventsBatch').mockResolvedValue({
          ok: true,
          importedCount: 1,
          failedCount: 0,
          createdCelebrations: [],
          results: [],
        });
        await popup.handleImportConfirm();
        expect(batchSpy).toHaveBeenCalledWith(
          [expect.objectContaining({ recipientName: 'Elena Rostova', originYear: 1990 })],
          expect.any(Object)
        );
      } finally {
        if (batchSpy) batchSpy.mockRestore();
        createSpy.mockRestore();
      }
    });

    it('switches to Import CSV / ICS tab, previews rows with duplicate warnings, and imports selected rows sequentially', async () => {
      const dom = mountCreatorDom();
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      await popup.init();

      popup.setActiveCreatorTab('import');
      expect(dom.importPanel.classList.contains('hidden')).toBe(false);
      expect(dom.quickPanel.classList.contains('hidden')).toBe(true);

      const csvText = [
        'Name,Occasion,Date',
        'Maya Lin,Birthday,06/10',
        'Maya Lin,Birthday,06/10',
        'Bad Row,Birthday,02/30',
      ].join('\n');

      const parsed = popup.handleImportFileContent('friends.csv', csvText);
      expect(parsed.validCount).toBe(1);
      expect(parsed.duplicateCount).toBe(1);
      expect(parsed.invalidCount).toBe(1);
      expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(false);
      expect(dom.importPreviewSummary.textContent).toContain('1 ready');
      expect(dom.importPreviewSummary.textContent).toContain('1 duplicate');
      expect(dom.importConfirmBtn.textContent).toBe('Import Selected (1)');

      const createSpy = jest.spyOn(storage, 'createCelebrationEvent').mockResolvedValue({
        ok: true,
        eventId: 'evt-imp-1',
        authState: { token: 'batch-tok', interactive: true, authRetried: false },
        celebration: {
          id: 'evt-imp-1',
          calendarId: 'primary',
          rawTitle: "Maya Lin's Birthday 🎂",
          recipientName: 'Maya Lin',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          date: '2027-06-10',
          daysUntil: 20,
          isAllDay: true,
          hasYearlyLinks: true,
        },
      });

      const confirmRes = await popup.handleImportConfirm();
      expect(confirmRes).toEqual({ ok: true, importedCount: 1, failedCount: 0 });
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(true);

      popup.clearImportPreview();
      popup.setActiveCreatorTab('quick-add');
      expect(dom.quickPanel.classList.contains('hidden')).toBe(false);

      // Skipped no-birthday contacts appear cleanly in the preview summary without invalid errors
      const vcfText = [
        'BEGIN:VCARD',
        'VERSION:4.0',
        'FN:Alice Smith',
        'BDAY:1990-07-22',
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:No Birthday Contact',
        'END:VCARD',
      ].join('\r\n');
      const vcfParsed = popup.handleImportFileContent('contacts.vcf', vcfText);
      expect(vcfParsed.format).toBe('vcard');
      expect(vcfParsed.validCount).toBe(1);
      expect(vcfParsed.skippedNoDateCount).toBe(1);
      expect(dom.importPreviewSummary.textContent).toContain('1 ready');
      expect(dom.importPreviewSummary.textContent).toContain('1 skipped (no birthday)');

      createSpy.mockRestore();
    });

    it('imports 20 selected rows via bounded concurrency-5 worker pool with 2 storage reads, single cache save, and ~5x speedup', async () => {
      const dom = mountCreatorDom();
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      await popup.init();

      const csvLines = ['Name,Occasion,Date'];
      for (let i = 1; i <= 20; i++) {
        const month = String(((i - 1) % 12) + 1).padStart(2, '0');
        const day = String(((i - 1) % 28) + 1).padStart(2, '0');
        csvLines.push(`Friend ${i},Birthday,${month}/${day}`);
      }
      const parsed = popup.handleImportFileContent('friends20.csv', csvLines.join('\n'));
      expect(parsed.validCount).toBe(20);

      let inFlight = 0;
      let peakInFlight = 0;
      let seq = 0;
      const originalFetch = (global as any).fetch;
      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        inFlight += 1;
        if (inFlight > peakInFlight) peakInFlight = inFlight;
        const body = JSON.parse(opts.body);
        await new Promise((resolve) => setTimeout(resolve, 50));
        inFlight -= 1;
        seq += 1;
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({
            id: `evt-popup-batch-${seq}`,
            summary: body.summary,
            start: body.start,
            end: body.end,
            recurrence: body.recurrence,
            description: body.description,
            reminders: body.reminders,
            htmlLink: `https://calendar.google.com/event?eid=${seq}`,
          }),
        };
      });

      const getSettingsSpy = jest.spyOn(storage, 'getSettings');
      const saveCacheSpy = jest.spyOn(storage, 'saveCachedCelebrations');
      const localGetSpy = jest.spyOn(env.chrome.storage.local, 'get');
      const syncGetSpy = jest.spyOn(env.chrome.storage.sync, 'get');

      const progressEl = env.document.getElementById('importProgressText')!;
      const progressSnapshots: string[] = [];
      let currentProgressText = '';
      Object.defineProperty(progressEl, 'textContent', {
        get: () => currentProgressText,
        set: (v: string) => {
          currentProgressText = String(v);
          if (currentProgressText) progressSnapshots.push(currentProgressText);
        },
        configurable: true,
      });

      getSettingsSpy.mockClear();
      saveCacheSpy.mockClear();
      localGetSpy.mockClear();
      syncGetSpy.mockClear();

      try {
        const startMs = Date.now();
        const confirmRes = await popup.handleImportConfirm();
        const elapsedMs = Date.now() - startMs;

        expect(confirmRes).toEqual({ ok: true, importedCount: 20, failedCount: 0 });
        expect(peakInFlight).toBeGreaterThan(1);
        expect(peakInFlight).toBeLessThanOrEqual(5);
        expect(peakInFlight).toBe(5);
        // 20 rows @ 50ms with concurrency 5 ~= 200ms (vs ~1000ms sequential)
        expect(elapsedMs).toBeLessThan(650);
        expect(getSettingsSpy).toHaveBeenCalledTimes(1);
        const settingsLocalGets = localGetSpy.mock.calls.filter(
          (call: any[]) => Array.isArray(call[0]) && call[0].includes('affiliateTag')
        );
        expect(settingsLocalGets.length + syncGetSpy.mock.calls.length).toBe(2);
        expect(localGetSpy.mock.calls.length + syncGetSpy.mock.calls.length).toBeLessThanOrEqual(3);
        expect(saveCacheSpy).toHaveBeenCalledTimes(1);
        expect(progressSnapshots[0]).toBe('Importing 0 of 20...');
        expect(progressSnapshots).toContain('Importing 20 of 20...');
        expect(progressSnapshots.length).toBe(21);
        expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(true);
      } finally {
        (global as any).fetch = originalFetch;
        getSettingsSpy.mockRestore();
        saveCacheSpy.mockRestore();
        localGetSpy.mockRestore();
        syncGetSpy.mockRestore();
      }
    });

    it('aborts handleImportConfirm immediately without launching workers when initial OAuth fails', async () => {
      const dom = mountCreatorDom();
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      await popup.init();

      const csvText = [
        'Name,Occasion,Date',
        'Alice One,Birthday,06/10',
        'Bob Two,Birthday,06/11',
        'Cara Three,Birthday,06/12',
      ].join('\n');
      popup.handleImportFileContent('oauth-fail.csv', csvText);

      const originalFetch = (global as any).fetch;
      const fetchMock = jest.fn();
      (global as any).fetch = fetchMock;
      env.chrome.identity._authError = { message: 'User cancelled authorization' };

      try {
        const confirmRes = await popup.handleImportConfirm();
        expect(confirmRes).toEqual({ ok: false, importedCount: 0, failedCount: 3 });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(dom.importFeedback.textContent).toContain(
          'Could not import selected celebrations. Please check your Google Calendar connection.'
        );
      } finally {
        env.chrome.identity._authError = null;
        (global as any).fetch = originalFetch;
      }
    });

    it('merges succeeded rows and saves cache once when partial failures occur in handleImportConfirm', async () => {
      mountCreatorDom();
      const syncFeedback = env.document.createElement('div');
      syncFeedback.id = 'syncFeedback';
      env.document.body.appendChild(syncFeedback);
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      await popup.init();

      const csvText = [
        'Name,Occasion,Date',
        'Row One,Birthday,07/01',
        'Row Two,Birthday,07/02',
        'Row Three,Birthday,07/03',
        'Row Four,Birthday,07/04',
        'Row Five,Birthday,07/05',
        'Row Six,Birthday,07/06',
      ].join('\n');
      popup.handleImportFileContent('partial.csv', csvText);

      const originalFetch = (global as any).fetch;
      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        const body = JSON.parse(opts.body);
        if (body.summary.includes('Row Two') || body.summary.includes('Row Five')) {
          return {
            ok: false,
            status: 403,
            headers: { get: () => null },
            json: async () => ({ error: 'forbidden' }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({
            id: `evt-partial-${body.summary}`,
            summary: body.summary,
            start: body.start,
            end: body.end,
          }),
        };
      });

      const saveCacheSpy = jest.spyOn(storage, 'saveCachedCelebrations');
      saveCacheSpy.mockClear();

      try {
        const confirmRes = await popup.handleImportConfirm();
        expect(confirmRes).toEqual({ ok: true, importedCount: 4, failedCount: 2 });
        expect(saveCacheSpy).toHaveBeenCalledTimes(1);
        const savedList = saveCacheSpy.mock.calls[0][0] as any[];
        expect(savedList.filter((c) => String(c.id).startsWith('evt-partial-'))).toHaveLength(4);
        expect(syncFeedback.textContent).toContain(
          'Imported 4 celebrations to Google Calendar (2 failed).'
        );
      } finally {
        (global as any).fetch = originalFetch;
        saveCacheSpy.mockRestore();
      }
    });

    it('retains failed rows with per-row errors on partial failure and retries them cleanly to completion', async () => {
      const dom = mountCreatorDom();
      const clearBtn = env.document.getElementById('importClearBtn')!;
      const syncFeedback = env.document.createElement('div');
      syncFeedback.id = 'syncFeedback';
      env.document.body.appendChild(syncFeedback);
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      await popup.init();

      popup.setQuickAddPanelOpen(true);
      popup.setActiveCreatorTab('import');

      const csvText = [
        'Name,Occasion,Date',
        'Elena Rostova,Birthday,04/12',
        'Marcus Vance,Birthday,11/18',
        'Priya Nair,Anniversary,06/10',
      ].join('\n');
      popup.handleImportFileContent('retry-flow.csv', csvText);
      expect(clearBtn.textContent || 'Clear').toBe('Clear');

      const originalFetch = (global as any).fetch;
      let attempt = 0;
      (global as any).fetch = jest.fn(async (_url: string, opts: any) => {
        const body = JSON.parse(opts.body);
        if (attempt === 0 && body.summary.includes('Marcus Vance')) {
          return {
            ok: false,
            status: 429,
            headers: { get: () => null },
            json: async () => ({ error: 'rate limited' }),
          };
        }
        if (attempt === 0 && body.summary.includes('Priya Nair')) {
          return {
            ok: false,
            status: 403,
            headers: { get: () => null },
            json: async () => ({ error: 'forbidden' }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => null },
          json: async () => ({
            id: `evt-retry-${attempt}-${body.summary}`,
            summary: body.summary,
            start: body.start,
            end: body.end,
          }),
        };
      });

      try {
        // First attempt: 1 succeeds, 2 fail
        const firstRes = await popup.handleImportConfirm();
        expect(firstRes).toEqual({ ok: true, importedCount: 1, failedCount: 2 });

        // Preview and panel stay open in retry mode with only the 2 failed rows
        expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(false);
        expect(dom.activeSlot.classList.contains('hidden')).toBe(false);
        expect(dom.importPreviewSummary.textContent).toContain('1 imported');
        expect(dom.importPreviewSummary.textContent).toContain('2 failed');
        expect(dom.importConfirmBtn.textContent).toBe('Retry Failed (2)');
        expect(dom.importConfirmBtn.disabled).toBe(false);
        expect(clearBtn.textContent).toBe('Dismiss');

        expect(dom.importPreviewList.children).toHaveLength(2);
        const firstFailedText = dom.importPreviewList.children[0].textContent;
        expect(firstFailedText).toContain('Marcus Vance');
        expect(firstFailedText).toContain('Row #3');
        expect(firstFailedText).toContain('Nov 18');
        expect(firstFailedText).toContain('Failed');
        expect(firstFailedText).toContain('HTTP 429');

        const secondFailedText = dom.importPreviewList.children[1].textContent;
        expect(secondFailedText).toContain('Priya Nair');
        expect(secondFailedText).toContain('Row #4');
        expect(secondFailedText).toContain('Jun 10');
        expect(secondFailedText).toContain('Failed');
        expect(secondFailedText).toContain('HTTP 403');

        // Retry attempt: both remaining rows now succeed
        attempt = 1;
        const retryRes = await popup.handleImportConfirm();
        expect(retryRes).toEqual({ ok: true, importedCount: 2, failedCount: 0 });
        expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(true);
        expect(dom.activeSlot.classList.contains('hidden')).toBe(true);
        expect(clearBtn.textContent).toBe('Clear');
        expect(syncFeedback.textContent).toContain('Imported 2 celebrations to Google Calendar.');
      } finally {
        (global as any).fetch = originalFetch;
      }
    });

    it('keeps failed rows open on total failure, disables retry when unchecked, and resets on dismiss', async () => {
      const dom = mountCreatorDom();
      const clearBtn = env.document.getElementById('importClearBtn')!;
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      await popup.init();

      const csvText = [
        'Name,Occasion,Date',
        'Marcus Vance,Birthday,11/18',
        'Priya Nair,Anniversary,06/10',
      ].join('\n');
      popup.handleImportFileContent('all-fail.csv', csvText);

      const originalFetch = (global as any).fetch;
      (global as any).fetch = jest.fn(async () => ({
        ok: false,
        status: 500,
        headers: { get: () => null },
        json: async () => ({ error: 'server error' }),
      }));

      try {
        const res = await popup.handleImportConfirm();
        expect(res).toEqual({ ok: false, importedCount: 0, failedCount: 2 });
        expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(false);
        expect(dom.importPreviewSummary.textContent).toContain('2 failed');
        expect(dom.importConfirmBtn.textContent).toBe('Retry Failed (2)');
        expect(clearBtn.textContent).toBe('Dismiss');
        expect(dom.importPreviewList.children).toHaveLength(2);
        expect(dom.importPreviewList.children[0].textContent).toContain('HTTP 500');

        // Uncheck both failed rows -> Retry Failed (0) and button disabled
        const checkboxes = dom.importPreviewList.children.map((row: any) => row.children[0]);
        checkboxes.forEach((cb: any) => {
          cb.checked = false;
          cb.dispatchEvent(new MockEvent('change'));
        });
        expect(dom.importConfirmBtn.textContent).toBe('Retry Failed (0)');
        expect(dom.importConfirmBtn.disabled).toBe(true);

        // Dismiss clears preview and resets clear button label back to Clear
        popup.clearImportPreview();
        expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(true);
        expect(dom.importPreviewList.children).toHaveLength(0);
        expect(clearBtn.textContent).toBe('Clear');
      } finally {
        (global as any).fetch = originalFetch;
      }
    });

    it('delegates handleImportConfirm to background worker and updates live progress and completion banner via chrome.storage.onChanged', async () => {
      const dom = mountCreatorDom();
      const syncFeedback = env.document.createElement('div');
      syncFeedback.id = 'syncFeedback';
      env.document.body.appendChild(syncFeedback);
      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');

      const storageListeners: Array<(changes: any, areaName: string) => void> = [];
      (global as any).chrome.storage.onChanged = {
        addListener: jest.fn((fn: any) => storageListeners.push(fn)),
      };
      const prevReadyState = env.document.readyState;
      env.document.readyState = 'loading';
      jest.resetModules();
      const freshPopup = require('../../extension/popup/popup.js');
      env.document.readyState = prevReadyState;
      await freshPopup.init();

      const sentMessages: any[] = [];
      env.chrome.runtime._sendMessageHandler = (msg: any, cb?: (res: any) => void) => {
        sentMessages.push(msg);
        if (msg.action === 'start_bulk_import') {
          if (cb) {
            cb({
              ok: true,
              startedInBackground: true,
              job: {
                jobId: 'imp-bg-1',
                format: 'csv',
                status: 'running',
                totalRows: 2,
                importedCount: 0,
                failedCount: 0,
                pendingCount: 2,
                rows: [
                  {
                    rowId: 'row-0',
                    index: 0,
                    rowNumber: 2,
                    recipientName: 'Elena Rostova',
                    occasion: 'birthday',
                    month: 5,
                    day: 14,
                    dateLabel: 'May 14',
                    status: 'pending',
                  },
                  {
                    rowId: 'row-1',
                    index: 1,
                    rowNumber: 3,
                    recipientName: 'Marcus Vance',
                    occasion: 'birthday',
                    month: 11,
                    day: 18,
                    dateLabel: 'Nov 18',
                    status: 'pending',
                  },
                ],
              },
            });
          }
          return;
        }
        if (msg.action === 'clear_bulk_import_job') {
          if (cb) cb({ ok: true });
          return;
        }
        if (cb) cb(null);
      };

      try {
        const csvText = [
          'Name,Occasion,Date',
          'Elena Rostova,Birthday,05/14',
          'Marcus Vance,Birthday,11/18',
        ].join('\n');
        freshPopup.handleImportFileContent('bg-test.csv', csvText);

        const confirmRes = await freshPopup.handleImportConfirm();
        expect(confirmRes.ok).toBe(true);
        expect(confirmRes.startedInBackground).toBe(true);
        expect(sentMessages[0].action).toBe('start_bulk_import');
        expect(sentMessages[0].rows).toHaveLength(2);
        const progressEl = env.document.getElementById('importProgressText')!;
        expect(dom.importConfirmBtn.textContent).toBe('Importing...');
        expect(dom.importConfirmBtn.disabled).toBe(true);
        expect(progressEl.textContent).toContain('Importing 0 of 2');

        // Simulate background worker persisting mid-batch progress via chrome.storage.onChanged
        storageListeners.forEach((fn) =>
          fn(
            {
              yearly_bulk_import_job: {
                newValue: {
                  jobId: 'imp-bg-1',
                  format: 'csv',
                  status: 'running',
                  totalRows: 2,
                  importedCount: 1,
                  failedCount: 0,
                  pendingCount: 1,
                  rows: [
                    {
                      rowId: 'row-0',
                      index: 0,
                      rowNumber: 2,
                      recipientName: 'Elena Rostova',
                      occasion: 'birthday',
                      month: 5,
                      day: 14,
                      dateLabel: 'May 14',
                      status: 'created',
                    },
                    {
                      rowId: 'row-1',
                      index: 1,
                      rowNumber: 3,
                      recipientName: 'Marcus Vance',
                      occasion: 'birthday',
                      month: 11,
                      day: 18,
                      dateLabel: 'Nov 18',
                      status: 'pending',
                    },
                  ],
                },
              },
            },
            'local'
          )
        );
        expect(progressEl.textContent).toContain('Importing 1 of 2');
        expect(dom.importPreviewList.textContent).toContain('Imported');
        expect(dom.importPreviewList.textContent).toContain('Pending');

        // Simulate background worker completion via chrome.storage.onChanged
        storageListeners.forEach((fn) =>
          fn(
            {
              yearly_bulk_import_job: {
                newValue: {
                  jobId: 'imp-bg-1',
                  format: 'csv',
                  status: 'completed',
                  totalRows: 2,
                  importedCount: 2,
                  failedCount: 0,
                  pendingCount: 0,
                  rows: [],
                },
              },
            },
            'local'
          )
        );
        expect(syncFeedback.textContent).toContain('Imported 2 celebrations to Google Calendar.');
        expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(true);
        expect(sentMessages.some((m) => m.action === 'clear_bulk_import_job')).toBe(true);
      } finally {
        env.chrome.runtime._sendMessageHandler = null;
      }
    });

    it('rehydrates running, interrupted, and failed retry bulk import states when reopening popup', async () => {
      const dom = mountCreatorDom();
      const syncFeedback = env.document.createElement('div');
      syncFeedback.id = 'syncFeedback';
      env.document.body.appendChild(syncFeedback);

      // 1. Rehydrate interrupted job -> Resume Import (1)
      env.chrome.storage._localMap.yearly_bulk_import_job = {
        jobId: 'imp-rehydrate-int',
        format: 'csv',
        status: 'interrupted',
        totalRows: 2,
        importedCount: 1,
        failedCount: 0,
        pendingCount: 1,
        lastError: 'Previous import was interrupted before completion.',
        rows: [
          {
            rowId: 'row-0',
            index: 0,
            rowNumber: 2,
            recipientName: 'Done Row',
            occasion: 'birthday',
            month: 5,
            day: 14,
            dateLabel: 'May 14',
            status: 'created',
          },
          {
            rowId: 'row-1',
            index: 1,
            rowNumber: 3,
            recipientName: 'Pending Row',
            occasion: 'birthday',
            month: 6,
            day: 20,
            dateLabel: 'Jun 20',
            status: 'pending',
          },
        ],
      };

      await popup.rehydrateBulkImportState();
      expect(dom.importPreviewPanel.classList.contains('hidden')).toBe(false);
      expect(dom.importPreviewSummary.textContent).toContain('1 imported');
      expect(dom.importPreviewSummary.textContent).toContain('1 remaining');
      expect(dom.importConfirmBtn.textContent).toBe('Resume Import (1)');

      // 2. Rehydrate completed_with_errors -> Retry Failed (1) and dispatch resume_bulk_import
      env.chrome.storage._localMap.yearly_bulk_import_job = {
        jobId: 'imp-rehydrate-err',
        format: 'csv',
        status: 'completed_with_errors',
        totalRows: 2,
        importedCount: 1,
        failedCount: 1,
        pendingCount: 0,
        rows: [
          {
            rowId: 'row-0',
            index: 0,
            rowNumber: 2,
            recipientName: 'Done Row',
            occasion: 'birthday',
            month: 5,
            day: 14,
            dateLabel: 'May 14',
            status: 'created',
          },
          {
            rowId: 'row-1',
            index: 1,
            rowNumber: 3,
            recipientName: 'Failed Row',
            occasion: 'birthday',
            month: 6,
            day: 20,
            dateLabel: 'Jun 20',
            status: 'failed',
            error: 'Failed to create celebration (HTTP 429)',
          },
        ],
      };

      await popup.rehydrateBulkImportState();
      expect(dom.importPreviewSummary.textContent).toContain('1 imported');
      expect(dom.importPreviewSummary.textContent).toContain('1 failed');
      expect(dom.importConfirmBtn.textContent).toBe('Retry Failed (1)');
      expect(dom.importPreviewList.textContent).toContain('HTTP 429');

      const resumeMessages: any[] = [];
      env.chrome.runtime._sendMessageHandler = (msg: any, cb?: (res: any) => void) => {
        resumeMessages.push(msg);
        if (msg.action === 'resume_bulk_import') {
          if (cb) {
            cb({
              ok: true,
              startedInBackground: true,
              job: {
                jobId: 'imp-rehydrate-err',
                format: 'csv',
                status: 'running',
                totalRows: 2,
                importedCount: 1,
                failedCount: 0,
                pendingCount: 1,
                rows: env.chrome.storage._localMap.yearly_bulk_import_job.rows,
              },
            });
          }
          return;
        }
        if (cb) cb(null);
      };

      try {
        await popup.handleImportConfirm();
        expect(resumeMessages[0]).toEqual(
          expect.objectContaining({
            action: 'resume_bulk_import',
            retryFailed: true,
            rowIds: ['row-1'],
          })
        );
      } finally {
        env.chrome.runtime._sendMessageHandler = null;
        delete env.chrome.storage._localMap.yearly_bulk_import_job;
      }
    });
  });

  describe('Compact Accordion Rows & Unified Filter Bar', () => {
    it('renders collapsed rows by default, enforces single-row accordion expand/collapse, and switches Greeting/Gifts sub-tabs', async () => {
      const mockEvents = [
        {
          id: 'acc-evt-1',
          recipientName: 'Elena Rostova',
          celebrationType: 'birthday',
          date: '2026-11-12',
          daysUntil: 2,
        },
        {
          id: 'acc-evt-2',
          recipientName: 'Marcus Vance',
          celebrationType: 'anniversary',
          date: '2026-11-18',
          daysUntil: 8,
        },
      ];

      await popup.init();
      await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

      const listEl = env.document.getElementById('celebrationsList')!;
      const cards = listEl.querySelectorAll('.celebration-card');
      expect(cards).toHaveLength(2);

      // Collapsed by default: aria-expanded="false" and lazy panel not yet mounted
      const trigger0 = cards[0].querySelector('.card-accordion-trigger')!;
      const trigger1 = cards[1].querySelector('.card-accordion-trigger')!;
      expect(trigger0.getAttribute('aria-expanded')).toBe('false');
      expect(trigger1.getAttribute('aria-expanded')).toBe('false');
      expect(cards[0].querySelector('.greeting-preview-box')).toBeNull();
      expect(cards[0].querySelector('.bouquet-card')).toBeNull();

      // Expand first card -> Greeting tab active, claim disclosure collapsed, Gifts hidden
      trigger0.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(trigger0.getAttribute('aria-expanded')).toBe('true');
      expect(cards[0].classList.contains('celebration-card--expanded')).toBe(true);
      expect(popup.getExpandedCelebrationId()).toBe('acc-evt-1');

      const greetingTab = cards[0].querySelector('[data-subtab="greeting"]')!;
      const giftsTab = cards[0].querySelector('[data-subtab="gifts"]')!;
      const greetingPanel = cards[0].querySelector('[data-subtab-panel="greeting"]')!;
      const giftsPanel = cards[0].querySelector('[data-subtab-panel="gifts"]')!;
      expect(greetingTab.getAttribute('aria-selected')).toBe('true');
      expect(giftsTab.getAttribute('aria-selected')).toBe('false');
      expect(greetingPanel.classList.contains('hidden')).toBe(false);
      expect(giftsPanel.classList.contains('hidden')).toBe(true);

      // Claim link disclosure starts collapsed and toggles on click
      const claimBtn = cards[0].querySelector('.btn-claim-link-disclosure')!;
      const claimBody = cards[0].querySelector('.popup-claim-disclosure-body')!;
      expect(claimBtn.getAttribute('aria-expanded')).toBe('false');
      expect(claimBody.classList.contains('hidden')).toBe(true);
      claimBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(claimBtn.getAttribute('aria-expanded')).toBe('true');
      expect(claimBody.classList.contains('hidden')).toBe(false);

      // Switch to Gifts tab -> inline #popupBudgetFilterBar and bouquets revealed
      giftsTab.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(giftsTab.getAttribute('aria-selected')).toBe('true');
      expect(giftsPanel.classList.contains('hidden')).toBe(false);
      expect(greetingPanel.classList.contains('hidden')).toBe(true);
      expect(giftsPanel.querySelector('#popupBudgetFilterBar')).not.toBeNull();
      expect(giftsPanel.querySelector('#popupSortSelect')).not.toBeNull();
      expect(giftsPanel.querySelectorAll('.bouquet-card')).toHaveLength(3);

      // Changing budget filter inside Gifts tab re-renders while keeping row expanded on Gifts tab
      popup.setBudgetFilter('80_plus');
      const rerenderedCard0 = listEl.querySelectorAll('.celebration-card')[0];
      expect(rerenderedCard0.classList.contains('celebration-card--expanded')).toBe(true);
      expect(
        rerenderedCard0.querySelector('[data-subtab="gifts"]')?.getAttribute('aria-selected')
      ).toBe('true');
      expect(rerenderedCard0.querySelectorAll('.bouquet-card')).toHaveLength(3);

      // Selecting <$30 or <$60 with zero matching items shows an empty state with a Show All Budgets reset button
      for (const emptyBudget of ['under_30', 'under_60']) {
        popup.setBudgetFilter(emptyBudget);
        const emptyCard = listEl.querySelectorAll('.celebration-card')[0];
        expect(emptyCard.querySelectorAll('.bouquet-card')).toHaveLength(0);
        const emptyStateEl = emptyCard.querySelector('.popup-gift-empty-state');
        expect(emptyStateEl).not.toBeNull();
        expect(emptyStateEl?.textContent).toContain('$79.95');
        const resetBtn = emptyStateEl?.querySelector('.popup-empty-reset-btn');
        expect(resetBtn).not.toBeNull();
        expect(resetBtn?.textContent).toBe('Show All Budgets');

        resetBtn!.dispatchEvent(new MockEvent('click', { bubbles: true }));
        const restoredCard = listEl.querySelectorAll('.celebration-card')[0];
        expect(restoredCard.querySelector('.popup-gift-empty-state')).toBeNull();
        expect(restoredCard.querySelectorAll('.bouquet-card')).toHaveLength(3);
      }

      // Expanding second card collapses first card
      const freshCards = listEl.querySelectorAll('.celebration-card');
      freshCards[1]
        .querySelector('.card-accordion-trigger')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(
        freshCards[0].querySelector('.card-accordion-trigger')?.getAttribute('aria-expanded')
      ).toBe('false');
      expect(freshCards[0].classList.contains('celebration-card--expanded')).toBe(false);
      expect(
        freshCards[1].querySelector('.card-accordion-trigger')?.getAttribute('aria-expanded')
      ).toBe('true');
      expect(popup.getExpandedCelebrationId()).toBe('acc-evt-2');

      // Clicking second card again collapses it
      freshCards[1]
        .querySelector('.card-accordion-trigger')!
        .dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(
        freshCards[1].querySelector('.card-accordion-trigger')?.getAttribute('aria-expanded')
      ).toBe('false');
      expect(popup.getExpandedCelebrationId()).toBeNull();
    });

    it('toggles collapsible filter drawer and updates active filter count badge', async () => {
      let filtersWrap = env.document.getElementById('celebrationsFilters');
      if (!filtersWrap) {
        filtersWrap = env.document.createElement('div');
        filtersWrap.id = 'celebrationsFilters';
        env.document.body.appendChild(filtersWrap);
      }
      const filterBtn = env.document.createElement('button');
      filterBtn.id = 'filterDrawerToggleBtn';
      filterBtn.setAttribute('aria-expanded', 'false');
      const badge = env.document.createElement('span');
      badge.id = 'activeFilterCountBadge';
      badge.className = 'active-filter-badge hidden';
      badge.textContent = '0';
      filterBtn.appendChild(badge);

      const drawerPanel = env.document.createElement('div');
      drawerPanel.id = 'filterDrawerPanel';
      drawerPanel.className = 'filter-drawer-panel hidden';

      const statusGroup = env.document.createElement('div');
      statusGroup.id = 'statusFilterChips';
      const upcomingChip = env.document.createElement('button');
      upcomingChip.className = 'status-filter-chip active';
      upcomingChip.dataset.status = 'upcoming';
      const weekChip = env.document.createElement('button');
      weekChip.className = 'status-filter-chip';
      weekChip.dataset.status = 'this_week';
      statusGroup.appendChild(upcomingChip);
      statusGroup.appendChild(weekChip);

      const occGroup = env.document.createElement('div');
      occGroup.id = 'occasionFilterChips';
      const allOccChip = env.document.createElement('button');
      allOccChip.className = 'occasion-filter-chip active';
      allOccChip.dataset.occasion = 'all';
      const bdayChip = env.document.createElement('button');
      bdayChip.className = 'occasion-filter-chip';
      bdayChip.dataset.occasion = 'birthday';
      occGroup.appendChild(allOccChip);
      occGroup.appendChild(bdayChip);

      drawerPanel.appendChild(statusGroup);
      drawerPanel.appendChild(occGroup);
      filtersWrap.appendChild(filterBtn);
      filtersWrap.appendChild(drawerPanel);

      await popup.init();

      expect(drawerPanel.classList.contains('hidden')).toBe(true);
      expect(badge.classList.contains('hidden')).toBe(true);

      // Click toggle opens drawer
      filterBtn.dispatchEvent(new MockEvent('click'));
      expect(drawerPanel.classList.contains('hidden')).toBe(false);
      expect(filterBtn.getAttribute('aria-expanded')).toBe('true');

      // Selecting non-default status + occasion increments badge to 2
      weekChip.dispatchEvent(new MockEvent('click'));
      expect(badge.classList.contains('hidden')).toBe(false);
      expect(badge.textContent).toBe('1');

      bdayChip.dispatchEvent(new MockEvent('click'));
      expect(badge.textContent).toBe('2');

      // Reset clears active filter badge
      popup.resetCelebrationFilters();
      expect(badge.classList.contains('hidden')).toBe(true);
      expect(badge.textContent).toBe('0');

      // Escape closes drawer
      env.document.dispatchEvent(new MockEvent('keydown', { key: 'Escape' }));
      expect(drawerPanel.classList.contains('hidden')).toBe(true);
      expect(filterBtn.getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('Inactive control visibility and contextual empty states', () => {
    function mountStatusAndEmptyStateDom() {
      const filtersWrap = env.document.createElement('div');
      filtersWrap.id = 'celebrationsFilters';

      const searchInput = env.document.createElement('input') as any;
      searchInput.id = 'celebrationSearchInput';
      searchInput.type = 'search';
      filtersWrap.appendChild(searchInput);

      const statusGroup = env.document.createElement('div');
      statusGroup.id = 'statusFilterChips';
      const statusChips: Record<string, any> = {};
      [
        { key: 'upcoming', label: 'Upcoming', active: true },
        { key: 'this_week', label: 'This Week', active: false },
        { key: 'sent', label: 'Sent', active: false },
        { key: 'dismissed', label: 'Dismissed', active: false },
      ].forEach((st) => {
        const btn = env.document.createElement('button');
        btn.className = st.active ? 'status-filter-chip active' : 'status-filter-chip';
        btn.dataset.status = st.key;
        btn.setAttribute('aria-pressed', st.active ? 'true' : 'false');
        btn.textContent = st.label;
        statusGroup.appendChild(btn);
        statusChips[st.key] = btn;
      });
      filtersWrap.appendChild(statusGroup);

      const occasionGroup = env.document.createElement('div');
      occasionGroup.id = 'occasionFilterChips';
      occasionGroup.className = 'occasion-filter-chips';
      const occasionChips: Record<string, any> = {};
      ['all', 'birthday', 'anniversary', 'milestone', 'holiday'].forEach((occ) => {
        const btn = env.document.createElement('button');
        btn.className = occ === 'all' ? 'occasion-filter-chip active' : 'occasion-filter-chip';
        btn.dataset.occasion = occ;
        btn.setAttribute('aria-pressed', occ === 'all' ? 'true' : 'false');
        btn.textContent = occ;
        occasionGroup.appendChild(btn);
        occasionChips[occ] = btn;
      });
      filtersWrap.appendChild(occasionGroup);
      env.document.body.appendChild(filtersWrap);

      const budgetBar = env.document.createElement('div');
      budgetBar.id = 'popupBudgetFilterBar';
      budgetBar.className = 'popup-budget-bar hidden';
      env.document.body.appendChild(budgetBar);

      const emptyFilterState = env.document.createElement('div');
      emptyFilterState.id = 'emptyFilterState';
      emptyFilterState.className = 'empty-state empty-filter-state hidden';
      const emptyFilterIcon = env.document.createElement('div');
      emptyFilterIcon.id = 'emptyFilterIcon';
      const emptyFilterTitle = env.document.createElement('h3');
      emptyFilterTitle.id = 'emptyFilterTitle';
      const emptyFilterHint = env.document.createElement('p');
      emptyFilterHint.id = 'emptyFilterHint';
      const clearFiltersBtn = env.document.createElement('button');
      clearFiltersBtn.id = 'clearFiltersBtn';
      clearFiltersBtn.className = 'btn btn-secondary btn-clear-filters';
      clearFiltersBtn.textContent = 'Clear filters';
      emptyFilterState.appendChild(emptyFilterIcon);
      emptyFilterState.appendChild(emptyFilterTitle);
      emptyFilterState.appendChild(emptyFilterHint);
      emptyFilterState.appendChild(clearFiltersBtn);
      env.document.body.appendChild(emptyFilterState);

      return {
        filtersWrap,
        searchInput,
        statusGroup,
        statusChips,
        occasionGroup,
        occasionChips,
        budgetBar,
        emptyFilterState,
        emptyFilterIcon,
        emptyFilterTitle,
        emptyFilterHint,
        clearFiltersBtn,
      };
    }

    it('hides occasion chips and budget bar on empty Dismissed, Sent, This Week, and filter-mismatch views with contextual copy', async () => {
      const dom = mountStatusAndEmptyStateDom();
      const futureDate = storage.formatLocalDateString(
        new Date(Date.now() + 20 * 24 * 60 * 60 * 1000)
      );
      await storage.saveCachedCelebrations([
        {
          id: 'evt-ctx-1',
          calendarId: 'primary',
          title: "Sarah's Birthday",
          rawTitle: "Sarah's Birthday",
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          occasionCategory: 'birthday',
          date: futureDate,
          daysUntil: 20,
        },
      ]);

      await popup.init();

      // Upcoming with 1 item: occasion chips & budget bar visible
      expect(dom.occasionGroup.classList.contains('hidden')).toBe(false);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(true);

      // Select Birthday occasion filter, then switch to Dismissed (0 dismissed items):
      // Dismissed ignores occasion filter, so it must show Dismissed empty state, not filter mismatch
      dom.occasionChips.birthday.dispatchEvent(new MockEvent('click'));
      dom.statusChips.dismissed.dispatchEvent(new MockEvent('click'));

      expect(dom.occasionGroup.classList.contains('hidden')).toBe(true);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(true);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterTitle.textContent).toBe('No dismissed events');
      expect(dom.emptyFilterHint.textContent).toContain('restore them anytime');
      expect(dom.clearFiltersBtn.classList.contains('hidden')).toBe(false);
      expect(dom.clearFiltersBtn.textContent).toBe('View Upcoming');

      // Clicking View Upcoming returns to Upcoming and restores occasion chips + budget bar
      dom.clearFiltersBtn.dispatchEvent(new MockEvent('click'));
      expect(dom.statusChips.upcoming.getAttribute('aria-pressed')).toBe('true');
      expect(dom.occasionGroup.classList.contains('hidden')).toBe(false);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(true);

      // Sent tab with zero sent items and no active filter
      dom.statusChips.sent.dispatchEvent(new MockEvent('click'));
      expect(dom.occasionGroup.classList.contains('hidden')).toBe(false);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(true);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterTitle.textContent).toBe('No sent gifts yet');
      expect(dom.clearFiltersBtn.classList.contains('hidden')).toBe(false);
      expect(dom.clearFiltersBtn.textContent).toBe('View Upcoming');

      // This Week tab with zero items in next 7 days and no active filter
      dom.statusChips.this_week.dispatchEvent(new MockEvent('click'));
      expect(dom.occasionGroup.classList.contains('hidden')).toBe(false);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(true);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterTitle.textContent).toBe('Nothing coming up this week');
      expect(dom.clearFiltersBtn.classList.contains('hidden')).toBe(false);
      expect(dom.clearFiltersBtn.textContent).toBe('View Upcoming');

      // Return to Upcoming, then apply non-matching occasion filter -> filter-mismatch copy + Clear filters
      dom.clearFiltersBtn.dispatchEvent(new MockEvent('click'));
      dom.occasionChips.anniversary.dispatchEvent(new MockEvent('click'));
      expect(dom.occasionGroup.classList.contains('hidden')).toBe(false);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(true);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterTitle.textContent).toBe('No matching celebrations');
      expect(dom.emptyFilterHint.textContent).toBe(
        'Try another name or clear your occasion filter.'
      );
      expect(dom.clearFiltersBtn.classList.contains('hidden')).toBe(false);
      expect(dom.clearFiltersBtn.textContent).toBe('Clear filters');

      // Non-matching search query also hides budget bar and shows Clear filters
      dom.clearFiltersBtn.dispatchEvent(new MockEvent('click'));
      jest.useFakeTimers();
      try {
        dom.searchInput.value = 'NoSuchRecipient';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(120);
      } finally {
        jest.useRealTimers();
      }
      expect(dom.budgetBar.classList.contains('hidden')).toBe(true);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterTitle.textContent).toBe('No matching celebrations');
      expect(dom.clearFiltersBtn.textContent).toBe('Clear filters');

      // Reset filters cleanly so module state does not leak to subsequent tests
      dom.clearFiltersBtn.dispatchEvent(new MockEvent('click'));
    });

    it('hides occasion chips and budget bar on non-empty Dismissed tab while keeping search and Restore working, and hides action button on empty Upcoming tab', async () => {
      const dom = mountStatusAndEmptyStateDom();
      await storage.ignoreEvent({ id: 'evt-ign-1', title: "Jordan's Birthday" });
      await storage.saveCachedCelebrations([]);

      await popup.init();

      // Upcoming has 0 items while Dismissed has 1 item -> Upcoming empty state hides action button
      expect(dom.occasionGroup.classList.contains('hidden')).toBe(false);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(true);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterTitle.textContent).toBe('No upcoming celebrations');
      expect(dom.clearFiltersBtn.classList.contains('hidden')).toBe(true);

      // Switch to Dismissed (1 item): occasion chips & budget bar hidden, Restore button works
      dom.statusChips.dismissed.dispatchEvent(new MockEvent('click'));
      const listEl = env.document.getElementById('celebrationsList')!;
      expect(listEl.children.length).toBe(1);
      expect(dom.occasionGroup.classList.contains('hidden')).toBe(true);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(true);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(true);

      // Search inside Dismissed for non-matching name -> search mismatch copy + Clear filters
      jest.useFakeTimers();
      try {
        dom.searchInput.value = 'Unknown';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(120);
      } finally {
        jest.useRealTimers();
      }
      expect(dom.occasionGroup.classList.contains('hidden')).toBe(true);
      expect(dom.budgetBar.classList.contains('hidden')).toBe(true);
      expect(dom.emptyFilterState.classList.contains('hidden')).toBe(false);
      expect(dom.emptyFilterTitle.textContent).toBe('No matching celebrations');
      expect(dom.emptyFilterHint.textContent).toBe('Try another name or clear your search.');
      expect(dom.clearFiltersBtn.textContent).toBe('Clear filters');

      // Search matching dismissed entry -> card shown with Restore button
      jest.useFakeTimers();
      try {
        dom.searchInput.value = 'Jordan';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(120);
      } finally {
        jest.useRealTimers();
      }
      expect(listEl.children.length).toBe(1);
      const restoreBtn = listEl.querySelector('.btn-restore-event')!;
      expect(restoreBtn).toBeTruthy();
      restoreBtn.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 25));
      expect(listEl.children.length).toBe(0);
    });

    it('references Scan Calendar (Read-Only) in the zero-calendar empty-state hint', async () => {
      const emptyState = env.document.getElementById('emptyState')!;
      const emptyTitle = env.document.createElement('p');
      emptyTitle.id = 'emptyStateTitle';
      const emptyHint = env.document.createElement('p');
      emptyHint.id = 'emptyStateHint';
      emptyState.appendChild(emptyTitle);
      emptyState.appendChild(emptyHint);

      await storage.saveSettings({
        hasConnectedCalendar: true,
        selectedCalendarIds: ['primary'],
        reminders: [7, 3],
        syncWindowDays: 365,
      });
      await storage.saveCachedCelebrations([]);
      const syncSpy = jest
        .spyOn(storage, 'syncAllCelebrations')
        .mockResolvedValue({ ok: false, skipped: true } as any);
      try {
        await popup.init();

        expect(emptyHint.innerHTML).toContain('Scan Calendar (Read-Only)');
        expect(emptyHint.innerHTML).not.toContain('Sync Calendar Celebrations');
      } finally {
        syncSpy.mockRestore();
      }
    });
  });

  describe('Recipient region persistence, cross-surface sync, and strict zero-FloristOne International mode', () => {
    it('uses unified Recipient Region, US & Canada, and International labels in popup.html', () => {
      const fs = require('fs');
      const path = require('path');
      const html = fs.readFileSync(
        path.resolve(__dirname, '../../extension/popup/popup.html'),
        'utf8'
      );
      expect(html).toContain('Recipient Region');
      expect(html).toContain('US &amp; Canada');
      expect(html).toContain('International');
      expect(html).not.toContain('>🇺🇸 US/CA<');
      expect(html).not.toContain('>🌍 Global<');
    });

    it('persists recipientRegion across init(), syncs via chrome.storage.onChanged, and eliminates FloristOne leaks in International mode', async () => {
      const storageChangeListeners: Array<(changes: any, areaName: string) => void> = [];
      (global as any).chrome.storage.onChanged = {
        addListener: jest.fn((fn: any) => storageChangeListeners.push(fn)),
      };
      const prevReadyState = env.document.readyState;
      env.document.readyState = 'loading';
      jest.resetModules();
      const freshPopup = require('../../extension/popup/popup.js');
      env.document.readyState = prevReadyState;
      const syncSpy = jest
        .spyOn(storage, 'syncAllCelebrations')
        .mockResolvedValue({ ok: false, skipped: true } as any);

      const usBtn = env.document.createElement('button');
      usBtn.id = 'regionUSBtn';
      const globalBtn = env.document.createElement('button');
      globalBtn.id = 'regionGlobalBtn';
      env.document.body.appendChild(usBtn);
      env.document.body.appendChild(globalBtn);

      const footerDisclosure = env.document.createElement('p');
      footerDisclosure.className = 'footer-disclosure';
      footerDisclosure.textContent = 'May include affiliate links (FloristOne / gift partners).';
      env.document.body.appendChild(footerDisclosure);

      const browseBtn = env.document.getElementById('browseAllFlowersBtn') as any;
      browseBtn.href = 'https://www.floristone.com/catalog';

      try {
        await storage.saveSettings({
          hasConnectedCalendar: true,
          selectedCalendarIds: ['primary'],
          recipientRegion: 'GLOBAL',
        });

        await freshPopup.init();
        await freshPopup.refreshCelebrations(
          jest.fn().mockResolvedValue([
            {
              id: 'evt-intl-1',
              recipientName: 'Priya',
              occasion: 'birthday',
              celebrationType: 'birthday',
              daysUntil: 2,
              date: new Date(Date.now() + 2 * 86400000).toISOString(),
            },
          ])
        );

        expect(globalBtn.classList.contains('active')).toBe(true);
        expect(usBtn.classList.contains('active')).toBe(false);
        expect(footerDisclosure.classList.contains('hidden')).toBe(true);
        expect(browseBtn.classList.contains('hidden')).toBe(true);
        expect(browseBtn.getAttribute('href')).toBeNull();

        // Verify zero floristone.com links anywhere in the celebrations list
        const listEl = env.document.getElementById('celebrationsList')!;
        const allAnchors = listEl.querySelectorAll('a');
        const floristAnchors = Array.from(allAnchors).filter((a: any) =>
          String(a.href || a.getAttribute('href') || '')
            .toLowerCase()
            .includes('floristone.com')
        );
        expect(floristAnchors).toHaveLength(0);

        // Click US button -> persists 'US' to settings and restores disclosure/browse button
        usBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));
        const savedUs = await storage.getSettings();
        expect(savedUs.recipientRegion).toBe('US');
        expect(usBtn.classList.contains('active')).toBe(true);
        expect(footerDisclosure.classList.contains('hidden')).toBe(false);

        // Simulate cross-surface change from Calendar modal via chrome.storage.onChanged
        expect(storageChangeListeners.length).toBeGreaterThan(0);
        storageChangeListeners.forEach((fn) =>
          fn({ recipientRegion: { oldValue: 'US', newValue: 'GLOBAL' } }, 'sync')
        );
        expect(globalBtn.classList.contains('active')).toBe(true);
        expect(footerDisclosure.classList.contains('hidden')).toBe(true);
      } finally {
        syncSpy.mockRestore();
      }
    });

    it('renders clean international empty state with one-click Switch to US & Canada when no digital gift partners exist', async () => {
      const targetCore = (env.window as any).AutoGifterCore || (global as any).AutoGifterCore;
      const origGetPartners = targetCore?.getPartnersForSurface;
      const origQueryUnified = targetCore?.queryUnifiedCatalog;
      if (targetCore) {
        targetCore.getPartnersForSurface = jest.fn(() => []);
        targetCore.queryUnifiedCatalog = jest.fn(() => []);
      }

      const usBtn = env.document.createElement('button');
      usBtn.id = 'regionUSBtn';
      const globalBtn = env.document.createElement('button');
      globalBtn.id = 'regionGlobalBtn';
      env.document.body.appendChild(usBtn);
      env.document.body.appendChild(globalBtn);

      const syncSpy = jest
        .spyOn(storage, 'syncAllCelebrations')
        .mockResolvedValue({ ok: false, skipped: true } as any);
      try {
        await storage.saveSettings({
          hasConnectedCalendar: true,
          selectedCalendarIds: ['primary'],
          recipientRegion: 'GLOBAL',
        });

        await popup.init();
        await popup.refreshCelebrations(
          jest.fn().mockResolvedValue([
            {
              id: 'evt-intl-empty-1',
              recipientName: 'Mei',
              occasion: 'birthday',
              celebrationType: 'birthday',
              daysUntil: 3,
              date: new Date(Date.now() + 3 * 86400000).toISOString(),
            },
          ])
        );

        const listEl = env.document.getElementById('celebrationsList')!;
        const card = listEl.querySelector('.celebration-card')!;
        expect(card).toBeTruthy();
        const trigger = card.querySelector('.card-accordion-trigger');
        if (trigger) {
          trigger.dispatchEvent(new MockEvent('click'));
        }
        const emptyState = listEl.querySelector('.popup-intl-empty-state');
        expect(emptyState).toBeTruthy();
        expect(emptyState!.textContent).not.toContain('FloristOne');
        expect(listEl.querySelector('.popup-budget-bar')).toBeNull();
        expect(listEl.querySelector('.popup-gift-empty-state')).toBeNull();

        const switchBtn = listEl.querySelector('.popup-intl-switch-btn');
        expect(switchBtn).toBeTruthy();
        expect(switchBtn!.textContent).toContain('Switch to US & Canada');

        switchBtn!.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));

        const savedAfterSwitch = await storage.getSettings();
        expect(savedAfterSwitch.recipientRegion).toBe('US');
        expect(usBtn.classList.contains('active')).toBe(true);
      } finally {
        syncSpy.mockRestore();
        if (targetCore && origGetPartners) {
          targetCore.getPartnersForSurface = origGetPartners;
        }
        if (targetCore && origQueryUnified) {
          targetCore.queryUnifiedCatalog = origQueryUnified;
        }
      }
    });

    it('hides under_30 and under_60 budget chips when no sub-$60 partners are active and shows them when digital partners hydrate', async () => {
      await storage.saveSettings({ recipientRegion: 'US' });
      const mockEvents = [
        {
          id: 'evt-budget-gate-1',
          recipientName: 'Elena',
          occasion: 'birthday',
          celebrationType: 'birthday',
          daysUntil: 4,
          date: new Date(Date.now() + 4 * 86400000).toISOString(),
        },
      ];
      const targetCore = (env.window as any).AutoGifterCore || core;
      targetCore.resetPartnerCredentials();
      await popup.init();
      await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

      const listEl = env.document.getElementById('celebrationsList')!;
      const cardNoPartners = expandCard(listEl.querySelectorAll('.celebration-card')[0]);
      const chipsNoPartners = Array.from(
        cardNoPartners?.querySelectorAll('.popup-budget-chip') || []
      ).map((c: any) => c.dataset.budget);
      expect(chipsNoPartners).toEqual(['all', 'under_90', '90_to_110', '110_plus']);

      targetCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'popup_gate_gc_1',
        AMAZON_ASSOCIATES_TAG: 'popupgate-20',
      });
      try {
        await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents), true);
        const cardWithPartners = expandCard(listEl.querySelectorAll('.celebration-card')[0]);
        const chipsWithPartners = Array.from(
          cardWithPartners?.querySelectorAll('.popup-budget-chip') || []
        ).map((c: any) => c.dataset.budget);
        expect(chipsWithPartners).toEqual([
          'all',
          'under_30',
          'under_60',
          'under_90',
          '90_to_110',
          '110_plus',
        ]);
      } finally {
        targetCore.resetPartnerCredentials();
      }
    });

    it('resets both activeBudgetFilter and activeFloralPrefs when floralClearBtn is clicked in empty state', async () => {
      await storage.saveSettings({ recipientRegion: 'US' });
      const celebration = {
        id: 'evt-popup-clear-budget',
        recipientName: 'Nora',
        occasion: 'birthday',
        celebrationType: 'birthday',
        daysUntil: 5,
        date: new Date(Date.now() + 5 * 86400000).toISOString(),
      };
      await storage.saveRecipientProfile('Nora', {
        tone: 'warm',
        relationship: 'friend',
        floralPreferences: {
          floralCategory: 'bouquet',
          colors: ['pink'],
          stemTypes: ['roses'],
          vaseIncluded: true,
          petSafe: false,
        },
      });
      await popup.init();
      popup.setBudgetFilter('under_30');
      try {
        await popup.refreshCelebrations(jest.fn().mockResolvedValue([celebration]));

        const listEl = env.document.getElementById('celebrationsList')!;
        const card = listEl.querySelector('.celebration-card')!;
        const trigger = card.querySelector('.card-accordion-trigger');
        if (trigger) trigger.dispatchEvent(new MockEvent('click'));

        expect(popup.getActiveBudgetFilter()).toBe('under_30');
        expect(card.querySelectorAll('.bouquet-card')).toHaveLength(0);
        const clearBtn = card.querySelector('.popup-clear-filters-btn') as any;
        expect(clearBtn).toBeTruthy();

        clearBtn.dispatchEvent(new MockEvent('click'));
        expect(popup.getActiveBudgetFilter()).toBe('all');
        expect(card.querySelectorAll('.bouquet-card').length).toBeGreaterThan(0);
        const allChip = Array.from(card.querySelectorAll('.popup-budget-chip')).find(
          (c: any) => c.dataset.budget === 'all'
        ) as any;
        expect(allChip?.getAttribute('aria-pressed')).toBe('true');
      } finally {
        popup.setBudgetFilter('all');
      }
    });

    it('supports inline destination ZIP validation, digital gift card fallback, collapsible floral facets, clear-all reset, and saved profile auto-population', async () => {
      await storage.saveSettings({ recipientRegion: 'US' });
      const celebration = {
        id: 'evt-popup-facets',
        recipientName: 'Clara',
        occasion: 'birthday',
        celebrationType: 'birthday',
        daysUntil: 5,
        date: new Date(Date.now() + 5 * 86400000).toISOString(),
      };
      await storage.saveRecipientProfile('Clara', {
        tone: 'warm',
        relationship: 'friend',
        notes: 'Prefers roses',
        tags: ['Flowers'],
        deliveryZip: '10001',
        floralPreferences: {
          floralCategory: 'bouquet',
          colors: ['pink'],
          stemTypes: ['roses'],
          vaseIncluded: true,
          petSafe: false,
        },
      });

      await popup.init();
      await popup.refreshCelebrations(jest.fn().mockResolvedValue([celebration]));

      const listEl = env.document.getElementById('celebrationsList')!;
      const card = listEl.querySelector('.celebration-card')!;
      expect(card).toBeTruthy();
      const trigger = card.querySelector('.card-accordion-trigger');
      if (trigger) {
        trigger.dispatchEvent(new MockEvent('click'));
      }

      // Saved recipient ZIP auto-populates and forwards zip=10001 into FloristOne order links
      const zipInput = card.querySelector('.popup-zip-input') as any;
      expect(zipInput).toBeTruthy();
      expect(zipInput.value).toBe('10001');
      const orderLinks = Array.from(card.querySelectorAll('.bouquet-card')) as any[];
      expect(orderLinks.length).toBeGreaterThan(0);
      expect(orderLinks[0].href).toContain('zip=10001');

      // Entering an unsupported UK postal code shows warning + digital fallback without blocking manual browsing
      zipInput.value = 'SW1A 1AA';
      zipInput.dispatchEvent(new MockEvent('input'));
      const zipStatus = card.querySelector('.popup-zip-status')!;
      expect(zipStatus.textContent).toContain('US & Canada');
      const fallbackBtn = card.querySelector('.popup-zip-fallback-btn');
      expect(fallbackBtn).toBeTruthy();
      expect(card.querySelectorAll('.bouquet-card').length).toBeGreaterThan(0);

      // Selecting an impossible facet combination shows clear-all reset button
      const facetsToggle = card.querySelector('.popup-floral-facets-toggle') as any;
      expect(facetsToggle).toBeTruthy();
      facetsToggle.dispatchEvent(new MockEvent('click'));
      const balloonPill = Array.from(card.querySelectorAll('.popup-facet-pill')).find(
        (p: any) => p.dataset && p.dataset.facetValue === 'balloon'
      ) as any;
      if (balloonPill) {
        balloonPill.dispatchEvent(new MockEvent('click'));
        const clearBtn = card.querySelector('.popup-clear-filters-btn') as any;
        expect(clearBtn).toBeTruthy();
        clearBtn.dispatchEvent(new MockEvent('click'));
        expect(card.querySelectorAll('.bouquet-card').length).toBeGreaterThan(0);
      }
    });
  });

  describe('Overdue queue, per-celebration snooze, and per-recipient lead-time overrides', () => {
    function mountStatusFilterChips() {
      const chipsWrap = env.document.createElement('div');
      chipsWrap.id = 'statusFilterChips';
      const statuses = [
        { status: 'upcoming', label: 'Upcoming', active: true },
        { status: 'overdue', label: 'Overdue', active: false },
        { status: 'week', label: 'This Week', active: false },
        { status: 'snoozed', label: 'Snoozed', active: false },
        { status: 'sent', label: 'Sent', active: false },
        { status: 'dismissed', label: 'Dismissed', active: false },
      ];
      statuses.forEach((s) => {
        const btn = env.document.createElement('button');
        btn.className = s.active ? 'status-filter-chip active' : 'status-filter-chip';
        btn.dataset.status = s.status;
        btn.setAttribute('data-status', s.status);
        btn.setAttribute('aria-pressed', s.active ? 'true' : 'false');
        btn.textContent = s.label;
        chipsWrap.appendChild(btn);
      });
      const container = env.document.getElementById('celebrationsContainer')!;
      container.insertBefore(chipsWrap, container.firstChild);
      return chipsWrap;
    }

    it('renders pinned Overdue queue at top of Upcoming, formats relative past dates, and filters via Overdue chip', async () => {
      const chipsWrap = mountStatusFilterChips();
      const now = Date.now();
      const mockEvents = [
        {
          id: 'evt-overdue-1',
          calendarId: 'primary',
          recipientName: 'Maya',
          celebrationType: 'birthday',
          date: new Date(now - 2 * 86400000).toISOString(),
          daysUntil: -2,
          isOverdue: true,
          overdueDays: 2,
        },
        {
          id: 'evt-overdue-yesterday',
          calendarId: 'primary',
          recipientName: 'Jordan',
          celebrationType: 'anniversary',
          date: new Date(now - 1 * 86400000).toISOString(),
          daysUntil: -1,
          isOverdue: true,
          overdueDays: 1,
        },
        {
          id: 'evt-upcoming-3',
          calendarId: 'primary',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: new Date(now + 3 * 86400000).toISOString(),
          daysUntil: 3,
        },
      ];

      await popup.init();
      await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

      const listEl = env.document.getElementById('celebrationsList')!;
      // Default Upcoming view excludes past overdue events (daysUntil < 0)
      expect(listEl.querySelector('.overdue-queue-section')).toBeNull();
      const upcomingCards = listEl.querySelectorAll('.celebration-card');
      expect(upcomingCards).toHaveLength(1);
      expect(upcomingCards[0].textContent).toContain('Sarah');
      // Badge includes 2 overdue + 1 upcoming = 3
      expect(env.chrome.action._badgeText).toBe('3');

      // Click Overdue chip -> shows overdue section and only overdue cards
      const overdueChip = chipsWrap.querySelector('[data-status="overdue"]')!;
      overdueChip.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const overdueSection = listEl.querySelector('.overdue-queue-section');
      expect(overdueSection).toBeTruthy();
      expect(overdueSection!.textContent).toContain('Overdue');
      expect(overdueSection!.textContent).toContain('2 days ago');
      expect(overdueSection!.textContent).toContain('1 day ago');
      const overdueCards = listEl.querySelectorAll('.celebration-card');
      expect(overdueCards).toHaveLength(2);
      expect(overdueCards[0].classList.contains('celebration-card--overdue')).toBe(true);

      // Reset filter back to Upcoming so shared module state stays clean for subsequent tests
      const upcomingChip = chipsWrap.querySelector('[data-status="upcoming"]')!;
      upcomingChip.dispatchEvent(new MockEvent('click', { bubbles: true }));
    });

    it('getFilteredCelebrations excludes past events (daysUntil < 0) from default upcoming view while retaining today (daysUntil === 0) and future events', async () => {
      const chipsWrap = mountStatusFilterChips();
      const now = Date.now();
      const mockEvents = [
        {
          id: 'evt-past-2',
          calendarId: 'primary',
          recipientName: 'Daniel',
          celebrationType: 'birthday',
          date: new Date(now - 2 * 86400000).toISOString(),
          daysUntil: -2,
          isOverdue: true,
          overdueDays: 2,
        },
        {
          id: 'evt-past-1',
          calendarId: 'primary',
          recipientName: 'Jordan',
          celebrationType: 'anniversary',
          date: new Date(now - 1 * 86400000).toISOString(),
          daysUntil: -1,
          isOverdue: true,
          overdueDays: 1,
        },
        {
          id: 'evt-today-0',
          calendarId: 'primary',
          recipientName: 'Maya',
          celebrationType: 'birthday',
          date: storage.formatLocalDateString(new Date(now)),
          daysUntil: 0,
          isAllDay: true,
        },
        {
          id: 'evt-future-5',
          calendarId: 'primary',
          recipientName: 'Clara',
          celebrationType: 'anniversary',
          date: new Date(now + 5 * 86400000).toISOString(),
          daysUntil: 5,
        },
      ];

      await popup.init();
      await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

      // Default upcoming filter includes only daysUntil >= 0
      expect(popup.getFilteredCelebrations(mockEvents).map((e: any) => e.id)).toEqual([
        'evt-today-0',
        'evt-future-5',
      ]);

      // Dedicated overdue filter isolates daysUntil < 0 sorted most-recent first
      const overdueChip = chipsWrap.querySelector('[data-status="overdue"]')!;
      overdueChip.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(popup.getFilteredCelebrations(mockEvents).map((e: any) => e.id)).toEqual([
        'evt-past-1',
        'evt-past-2',
      ]);

      // Reset filter back to Upcoming
      const upcomingChip = chipsWrap.querySelector('[data-status="upcoming"]')!;
      upcomingChip.dispatchEvent(new MockEvent('click', { bubbles: true }));
    });

    it('snoozes a celebration via inline popover, decrements badge, and restores via Snoozed filter Unsnooze button', async () => {
      const chipsWrap = mountStatusFilterChips();
      const now = Date.now();
      const mockEvents = [
        {
          id: 'evt-snooze-ui-1',
          calendarId: 'primary',
          recipientName: 'Maya',
          celebrationType: 'birthday',
          date: new Date(now + 1 * 86400000).toISOString(),
          daysUntil: 1,
        },
        {
          id: 'evt-snooze-ui-2',
          calendarId: 'primary',
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: new Date(now + 2 * 86400000).toISOString(),
          daysUntil: 2,
        },
      ];

      await popup.init();
      await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));
      expect(env.chrome.action._badgeText).toBe('2');

      const listEl = env.document.getElementById('celebrationsList')!;
      const allCards = listEl.querySelectorAll('.celebration-card');
      expect(allCards).toHaveLength(2);
      const firstCard = allCards[0];
      const secondCard = allCards[1];
      const snoozeBtn = firstCard.querySelector('.card-snooze-btn')!;
      const secondSnoozeBtn = secondCard.querySelector('.card-snooze-btn')!;
      expect(snoozeBtn).toBeTruthy();
      expect(secondSnoozeBtn).toBeTruthy();

      // Open snooze popover on first card
      snoozeBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const popover = firstCard.querySelector('.card-snooze-popover')!;
      const secondPopover = secondCard.querySelector('.card-snooze-popover')!;
      expect(popover).toBeTruthy();
      expect(popover.getAttribute('role')).toBe('dialog');
      expect(snoozeBtn.getAttribute('aria-haspopup')).toBe('dialog');
      expect(snoozeBtn.getAttribute('aria-expanded')).toBe('true');
      expect(popover.classList.contains('hidden')).toBe(false);

      // Opening sibling card's snooze popover closes first popover and resets its aria-expanded
      secondSnoozeBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(secondPopover.classList.contains('hidden')).toBe(false);
      expect(secondSnoozeBtn.getAttribute('aria-expanded')).toBe('true');
      expect(popover.classList.contains('hidden')).toBe(true);
      expect(snoozeBtn.getAttribute('aria-expanded')).toBe('false');

      // Dismiss second popover via Escape and re-open first card popover to snooze Maya
      secondPopover.dispatchEvent(new MockEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(secondPopover.classList.contains('hidden')).toBe(true);
      expect(secondSnoozeBtn.getAttribute('aria-expanded')).toBe('false');
      expect(env.document.activeElement).toBe(secondSnoozeBtn);

      snoozeBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      expect(popover.classList.contains('hidden')).toBe(false);
      expect(snoozeBtn.getAttribute('aria-expanded')).toBe('true');

      // Click Tonight preset
      const tonightBtn = popover.querySelector('[data-snooze-preset="tonight"]')!;
      tonightBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 25));

      // Card is hidden from Upcoming and badge decremented to 1
      expect(listEl.querySelectorAll('.celebration-card')).toHaveLength(1);
      expect(env.chrome.action._badgeText).toBe('1');

      // Switch to Snoozed filter -> Maya appears with Unsnooze button
      const snoozedChip = chipsWrap.querySelector('[data-status="snoozed"]')!;
      snoozedChip.dispatchEvent(new MockEvent('click', { bubbles: true }));
      const snoozedCards = listEl.querySelectorAll('.celebration-card');
      expect(snoozedCards).toHaveLength(1);
      expect(snoozedCards[0].textContent).toContain('Maya');

      const unsnoozeBtn = snoozedCards[0].querySelector('.btn-unsnooze-card')!;
      expect(unsnoozeBtn).toBeTruthy();
      unsnoozeBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 25));

      // Badge increments back to 2 and Snoozed list is now empty
      expect(env.chrome.action._badgeText).toBe('2');
      expect(listEl.querySelectorAll('.celebration-card')).toHaveLength(0);

      // Reset filter back to Upcoming
      const upcomingChip = chipsWrap.querySelector('[data-status="upcoming"]')!;
      upcomingChip.dispatchEvent(new MockEvent('click', { bubbles: true }));
    });

    it('persists per-recipient custom reminder lead times in autogifter_recipient_profiles', async () => {
      const now = Date.now();
      const mockEvents = [
        {
          id: 'evt-lead-1',
          calendarId: 'primary',
          recipientName: 'Mom',
          celebrationType: 'birthday',
          date: new Date(now + 4 * 86400000).toISOString(),
          daysUntil: 4,
        },
      ];

      await popup.init();
      await popup.refreshCelebrations(jest.fn().mockResolvedValue(mockEvents));

      const listEl = env.document.getElementById('celebrationsList')!;
      const card = expandCard(listEl.querySelector('.celebration-card'));
      const toggle = card.querySelector('.popup-custom-reminders-toggle')!;
      expect(toggle).toBeTruthy();
      expect(toggle.checked).toBe(false);

      // Enable custom lead times for Mom
      toggle.checked = true;
      toggle.dispatchEvent(new MockEvent('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 25));

      // Click 14d pill to add 14 days
      const pill14 = card.querySelector('[data-lead-day="14"]')!;
      expect(pill14).toBeTruthy();
      pill14.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 25));

      const profile = await storage.getRecipientProfile('Mom');
      expect(profile).toBeTruthy();
      expect(profile.reminderDays).toContain(14);
      expect(card.querySelector('.card-custom-reminders-pill')).toBeTruthy();
    });
  });

  describe('Shared reminder copy and header subtitle parity', () => {
    it('uses aligned Calendar Gifting Assistant subtitle and avoids hardcoded 7d & 3d in popup.html', () => {
      const fs = require('fs');
      const path = require('path');
      const html = fs.readFileSync(
        path.resolve(__dirname, '../../extension/popup/popup.html'),
        'utf8'
      );
      expect(html).toContain('Calendar Gifting Assistant');
      expect(html).not.toContain('Google Calendar Assistant');
      expect(html).not.toContain('Repeat yearly with 7d &amp; 3d reminders');
    });

    it('dynamically updates #quickAddRepeatLabel for custom lead days, single day, and muted states', async () => {
      const repeatLabel = env.document.createElement('span');
      repeatLabel.id = 'quickAddRepeatLabel';
      repeatLabel.textContent = 'Repeat yearly with active reminders';
      env.document.body.appendChild(repeatLabel);

      const syncSpy = jest
        .spyOn(storage, 'syncAllCelebrations')
        .mockResolvedValue({ ok: false, skipped: true } as any);
      try {
        await storage.saveSettings({
          reminders: [14, 3],
          remindersMuted: false,
        });
        await popup.init();
        expect(repeatLabel.textContent).toBe('Repeat yearly with 14d & 3d reminders');

        await storage.saveSettings({
          reminders: [14],
          remindersMuted: false,
        });
        await popup.init();
        expect(repeatLabel.textContent).toBe('Repeat yearly with 14d reminder');

        await storage.saveSettings({
          reminders: [],
          remindersMuted: true,
        });
        await popup.init();
        expect(repeatLabel.textContent).toBe('Repeat yearly (reminders off)');
      } finally {
        syncSpy.mockRestore();
      }
    });
  });

  describe('Debounced popup search, lookup caching, and unchanged render skipping', () => {
    beforeEach(() => {
      if (popup && typeof popup.resetCelebrationFilters === 'function') {
        popup.resetCelebrationFilters();
      }
    });

    afterEach(() => {
      if (popup && typeof popup.resetCelebrationFilters === 'function') {
        popup.resetCelebrationFilters();
      }
    });

    function mountSearchAndStatusDom() {
      const countSpan = env.document.createElement('span');
      countSpan.id = 'celebrationCount';
      env.document.body.appendChild(countSpan);

      const filtersWrap = env.document.createElement('div');
      filtersWrap.id = 'celebrationsFilters';

      const searchInput = env.document.createElement('input') as any;
      searchInput.id = 'celebrationSearchInput';
      searchInput.type = 'search';
      filtersWrap.appendChild(searchInput);

      const statusGroup = env.document.createElement('div');
      statusGroup.id = 'statusFilterChips';
      const statusChips: Record<string, any> = {};
      [
        { key: 'upcoming', label: 'Upcoming', active: true },
        { key: 'this_week', label: 'This Week', active: false },
        { key: 'sent', label: 'Sent', active: false },
        { key: 'dismissed', label: 'Dismissed', active: false },
      ].forEach((st) => {
        const btn = env.document.createElement('button');
        btn.className = st.active ? 'status-filter-chip active' : 'status-filter-chip';
        btn.dataset.status = st.key;
        btn.setAttribute('aria-pressed', st.active ? 'true' : 'false');
        btn.textContent = st.label;
        statusGroup.appendChild(btn);
        statusChips[st.key] = btn;
      });
      filtersWrap.appendChild(statusGroup);
      env.document.body.appendChild(filtersWrap);

      const emptyFilterState = env.document.createElement('div');
      emptyFilterState.id = 'emptyFilterState';
      emptyFilterState.className = 'empty-state hidden';
      const emptyFilterTitle = env.document.createElement('h3');
      emptyFilterTitle.id = 'emptyFilterTitle';
      const emptyFilterHint = env.document.createElement('p');
      emptyFilterHint.id = 'emptyFilterHint';
      const clearFiltersBtn = env.document.createElement('button');
      clearFiltersBtn.id = 'clearFiltersBtn';
      clearFiltersBtn.textContent = 'Clear filters';
      emptyFilterState.appendChild(emptyFilterTitle);
      emptyFilterState.appendChild(emptyFilterHint);
      emptyFilterState.appendChild(clearFiltersBtn);
      env.document.body.appendChild(emptyFilterState);

      return {
        countSpan,
        searchInput,
        statusChips,
        emptyFilterState,
        emptyFilterTitle,
        emptyFilterHint,
        clearFiltersBtn,
      };
    }

    it('debounces rapid search typing by 120ms and renders immediately when cleared to empty string', async () => {
      const dom = mountSearchAndStatusDom();
      const futureDate = storage.formatLocalDateString(
        new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
      );
      await storage.saveCachedCelebrations([
        {
          id: 'db-1',
          recipientName: 'Sarah',
          rawTitle: "Sarah's Birthday",
          celebrationType: 'birthday',
          date: futureDate,
          daysUntil: 5,
        },
        {
          id: 'db-2',
          recipientName: 'Samuel',
          rawTitle: "Samuel's Birthday",
          celebrationType: 'birthday',
          date: futureDate,
          daysUntil: 5,
        },
        {
          id: 'db-3',
          recipientName: 'David',
          rawTitle: "David's Graduation",
          celebrationType: 'milestone',
          date: futureDate,
          daysUntil: 5,
        },
      ]);

      await popup.init();
      const listEl = env.document.getElementById('celebrationsList')!;
      expect(listEl.children.length).toBe(3);

      let domRebuildCount = 0;
      const origAppendChild = listEl.appendChild.bind(listEl);
      listEl.appendChild = ((node: any) => {
        domRebuildCount += 1;
        return origAppendChild(node);
      }) as any;

      jest.useFakeTimers();
      try {
        // Rapid keystrokes within 120ms batch into a single render
        dom.searchInput.value = 'S';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(40);
        expect(listEl.children.length).toBe(3);
        expect(domRebuildCount).toBe(0);

        dom.searchInput.value = 'Sa';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(40);
        expect(listEl.children.length).toBe(3);
        expect(domRebuildCount).toBe(0);

        dom.searchInput.value = 'Sar';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(119);
        expect(listEl.children.length).toBe(3);
        expect(domRebuildCount).toBe(0);

        jest.advanceTimersByTime(1);
        expect(listEl.children.length).toBe(1);
        expect(dom.countSpan.textContent).toBe('1');
        expect(domRebuildCount).toBe(1);

        // Pending non-empty timer is cancelled and clearing to '' renders immediately
        dom.searchInput.value = 'David';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(50);
        expect(listEl.children.length).toBe(1);

        dom.searchInput.value = '';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        // Immediate reset without advancing timers
        expect(listEl.children.length).toBe(3);
        expect(dom.countSpan.textContent).toBe('3');

        // Advancing timers past 120ms does not trigger the cancelled 'David' search
        jest.advanceTimersByTime(200);
        expect(listEl.children.length).toBe(3);
      } finally {
        jest.useRealTimers();
      }
    });

    it('skips DOM teardowns when consecutive keystrokes yield the same visible cards while still updating empty-state copy', async () => {
      const dom = mountSearchAndStatusDom();
      const futureDate = storage.formatLocalDateString(
        new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
      );
      await storage.saveCachedCelebrations([
        {
          id: 'sig-1',
          recipientName: 'Sarah',
          rawTitle: "Sarah's Birthday",
          celebrationType: 'birthday',
          date: futureDate,
          daysUntil: 5,
        },
        {
          id: 'sig-2',
          recipientName: 'David',
          rawTitle: "David's Birthday",
          celebrationType: 'birthday',
          date: futureDate,
          daysUntil: 5,
        },
      ]);

      await popup.init();
      const listEl = env.document.getElementById('celebrationsList')!;
      expect(listEl.children.length).toBe(2);

      jest.useFakeTimers();
      try {
        dom.searchInput.value = 'Sar';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(120);
        expect(listEl.children.length).toBe(1);
        const sarahCardNode = listEl.children[0];

        // Narrowing 'Sar' -> 'Sara' -> 'Sarah' keeps the exact same visible card DOM node
        dom.searchInput.value = 'Sara';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(120);
        expect(listEl.children.length).toBe(1);
        expect(listEl.children[0]).toBe(sarahCardNode);

        dom.searchInput.value = 'Sarah';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(120);
        expect(listEl.children.length).toBe(1);
        expect(listEl.children[0]).toBe(sarahCardNode);

        // Reset search and switch to empty Sent view (0 items, no search query)
        dom.searchInput.value = '';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        dom.statusChips.sent.dispatchEvent(new MockEvent('click'));
        expect(dom.emptyFilterState.classList.contains('hidden')).toBe(false);
        expect(dom.emptyFilterTitle.textContent).toBe('No sent gifts yet');

        // Transitioning from no search query to non-matching search query when list.length === 0
        // must still update emptyFilterState copy because hasSearchQuery changes the signature
        dom.searchInput.value = 'NoSuchGift';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(120);
        expect(dom.emptyFilterTitle.textContent).toBe('No matching celebrations');

        // Clearing search restores Sent empty state copy immediately
        dom.searchInput.value = '';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        expect(dom.emptyFilterTitle.textContent).toBe('No sent gifts yet');

        // Clean up filter state
        dom.statusChips.upcoming.dispatchEvent(new MockEvent('click'));
      } finally {
        jest.useRealTimers();
      }
    });

    it('caches sent status and search haystacks in O(C) across keystrokes and invalidates on mark-sent, undo-sent, dismiss, and restore', async () => {
      const dom = mountSearchAndStatusDom();
      const futureDate = storage.formatLocalDateString(
        new Date(Date.now() + 6 * 24 * 60 * 60 * 1000)
      );
      const celebrations = Array.from({ length: 20 }, (_, i) => ({
        id: `cache-evt-${i}`,
        calendarId: 'primary',
        recipientName: i === 0 ? 'Alice' : `Friend ${i}`,
        rawTitle: i === 0 ? "Alice's Birthday" : `Friend ${i}'s Birthday`,
        celebrationType: 'birthday',
        date: futureDate,
        daysUntil: 6,
      }));
      await storage.saveCachedCelebrations(celebrations);
      await storage.logGiftSent({
        eventId: 'cache-evt-19',
        recipientName: 'Friend 19',
        celebrationType: 'birthday',
        eventDate: futureDate,
        giftName: 'Roses',
        brand: 'FloristOne',
      });

      const getGiftSentSpy = jest.spyOn(storage, 'getGiftSentRecord');
      const syncSpy = jest
        .spyOn(storage, 'syncAllCelebrations')
        .mockResolvedValue({ ok: false, skipped: true } as any);
      try {
        await popup.init();
        const listEl = env.document.getElementById('celebrationsList')!;
        expect(dom.countSpan.textContent).toBe('19');

        // After initial hydration, searching across multiple keystrokes makes 0 getGiftSentRecord calls
        getGiftSentSpy.mockClear();
        jest.useFakeTimers();
        try {
          for (const q of ['a', 'al', 'ali', 'alic', 'alice']) {
            dom.searchInput.value = q;
            dom.searchInput.dispatchEvent(new MockEvent('input'));
            jest.advanceTimersByTime(120);
          }
        } finally {
          jest.useRealTimers();
        }
        expect(listEl.children.length).toBe(1);
        expect(getGiftSentSpy).toHaveBeenCalledTimes(0);

        // Clear search and mark Alice as sent -> cache invalidates and Alice moves to Sent
        dom.searchInput.value = '';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        expandCard(listEl.querySelector('.celebration-card'));
        const markBtn = listEl.querySelector('.btn-mark-sent')!;
        markBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));
        expect(dom.countSpan.textContent).toBe('18');

        // Switch to Sent -> Alice appears; Undo Sent -> cache invalidates and Alice returns to Upcoming
        dom.statusChips.sent.dispatchEvent(new MockEvent('click'));
        const aliceUndoBtn = listEl.querySelector('.btn-undo-sent')!;
        expect(aliceUndoBtn).toBeTruthy();
        aliceUndoBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));

        dom.statusChips.upcoming.dispatchEvent(new MockEvent('click'));
        expect(dom.countSpan.textContent).toBe('19');

        // Dismiss first celebration -> cache invalidates and count drops to 18
        const dismissBtn = listEl.children[0].querySelector('.card-dismiss-btn')!;
        dismissBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));
        expect(dom.countSpan.textContent).toBe('18');

        // Restore from Dismissed tab -> cache invalidates and count returns to 19
        dom.statusChips.dismissed.dispatchEvent(new MockEvent('click'));
        const restoreBtn = listEl.querySelector('.btn-restore-event')!;
        restoreBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));
        dom.statusChips.upcoming.dispatchEvent(new MockEvent('click'));
        expect(dom.countSpan.textContent).toBe('19');
      } finally {
        syncSpy.mockRestore();
        getGiftSentSpy.mockRestore();
      }
    });

    it('caches ignoredEventsIndex in isCelebrationDismissed across keystrokes and invalidates on dismiss, restore, and storage changes', async () => {
      jest.resetModules();
      core = require('../../extension/core/CoreEngine.js');
      (global as any).AutoGifterCore = core;
      storage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = storage;
      popup = require('../../extension/popup/popup.js');

      const dom = mountSearchAndStatusDom();
      const futureDate = storage.formatLocalDateString(
        new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
      );
      const celebrations = Array.from({ length: 12 }, (_, i) => ({
        id: `ign-cache-evt-${i}`,
        calendarId: 'primary',
        recipientName: i === 0 ? 'Alice' : i === 1 ? 'Bob' : `Guest ${i}`,
        rawTitle:
          i === 0 ? "Alice's Birthday" : i === 1 ? "Bob's Birthday" : `Guest ${i}'s Birthday`,
        celebrationType: 'birthday',
        date: futureDate,
        daysUntil: 5,
      }));
      await storage.saveCachedCelebrations(celebrations);
      await storage.ignoreEvent({ id: 'ign-cache-evt-11', title: "Guest 11's Birthday" });

      const buildIgnoredSpy = jest.spyOn(storage, 'buildIgnoredEventsIndex');
      const indexedIgnoredSpy = jest.spyOn(storage, 'isEventIgnoredInIndex');
      const linearIgnoredSpy = jest.spyOn(storage, 'isEventIgnored');
      const syncSpy = jest
        .spyOn(storage, 'syncAllCelebrations')
        .mockResolvedValue({ ok: false, skipped: true } as any);
      try {
        await popup.init();
        const listEl = env.document.getElementById('celebrationsList')!;
        expect(dom.countSpan.textContent).toBe('11');
        expect(linearIgnoredSpy).toHaveBeenCalledTimes(0);

        // Searching across multiple keystrokes reuses the cached ignoredEventsIndex
        buildIgnoredSpy.mockClear();
        indexedIgnoredSpy.mockClear();
        linearIgnoredSpy.mockClear();
        jest.useFakeTimers();
        try {
          for (const q of ['a', 'al', 'ali', 'alic', 'alice']) {
            dom.searchInput.value = q;
            dom.searchInput.dispatchEvent(new MockEvent('input'));
            jest.advanceTimersByTime(120);
          }
        } finally {
          jest.useRealTimers();
        }
        expect(listEl.children.length).toBe(1);
        expect(buildIgnoredSpy).toHaveBeenCalledTimes(0);
        expect(indexedIgnoredSpy.mock.calls.length).toBeGreaterThan(0);
        expect(linearIgnoredSpy).toHaveBeenCalledTimes(0);

        // Clear search and dismiss Alice -> cached index invalidates and rebuilds cleanly
        dom.searchInput.value = '';
        dom.searchInput.dispatchEvent(new MockEvent('input'));
        buildIgnoredSpy.mockClear();
        const dismissBtn = listEl.children[0].querySelector('.card-dismiss-btn')!;
        dismissBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));
        expect(dom.countSpan.textContent).toBe('10');
        expect(buildIgnoredSpy.mock.calls.length).toBeGreaterThan(0);
        expect(linearIgnoredSpy).toHaveBeenCalledTimes(0);

        // Restore Alice from Dismissed tab -> cached index invalidates and Alice returns
        dom.statusChips.dismissed.dispatchEvent(new MockEvent('click'));
        const restoreButtons = listEl.querySelectorAll('.btn-restore-event');
        expect(restoreButtons.length).toBeGreaterThanOrEqual(2);
        restoreButtons[restoreButtons.length - 1].dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 25));
        dom.statusChips.upcoming.dispatchEvent(new MockEvent('click'));
        expect(dom.countSpan.textContent).toBe('11');
        expect(linearIgnoredSpy).toHaveBeenCalledTimes(0);

        // External sync storage change adds Bob to ignored events -> cache invalidates and Bob is hidden
        expect(env.chrome.storage.onChanged._listeners.length).toBeGreaterThan(0);
        buildIgnoredSpy.mockClear();
        env.chrome.storage.onChanged._listeners.forEach((listener: any) =>
          listener(
            {
              autogifter_ignored_events: {
                newValue: [
                  {
                    id: 'ign-cache-evt-11',
                    title: "Guest 11's Birthday",
                    normalizedTitle: "guest 11's birthday",
                  },
                  {
                    id: 'ign-cache-evt-1',
                    title: "Bob's Birthday",
                    normalizedTitle: "bob's birthday",
                  },
                ],
              },
            },
            'sync'
          )
        );
        expect(dom.countSpan.textContent).toBe('10');
        expect(buildIgnoredSpy.mock.calls.length).toBeGreaterThan(0);
        expect(linearIgnoredSpy).toHaveBeenCalledTimes(0);
      } finally {
        syncSpy.mockRestore();
        buildIgnoredSpy.mockRestore();
        indexedIgnoredSpy.mockRestore();
        linearIgnoredSpy.mockRestore();
      }
    });

    it('micro-benchmark: 10-character search across C=150 celebrations and H=100 gift-history entries avoids O(C*H) scans and redundant DOM rebuilds', async () => {
      const dom = mountSearchAndStatusDom();
      const futureDate = storage.formatLocalDateString(
        new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)
      );

      // C = 150 celebrations (unique target 'Alexanders' at index 149)
      const celebrations = Array.from({ length: 150 }, (_, i) => ({
        id: `bench-evt-${i}`,
        calendarId: 'primary',
        recipientName: i === 149 ? 'Alexanders' : `Contact ${String(i).padStart(3, '0')}`,
        rawTitle:
          i === 149 ? "Alexanders's Birthday" : `Contact ${String(i).padStart(3, '0')}'s Birthday`,
        celebrationType: 'birthday',
        calendarName: 'Primary',
        date: futureDate,
        daysUntil: 10 + (i % 30),
      }));

      // H = 100 gift-history entries (none matching bench-evt-149)
      const giftHistory = Array.from({ length: 100 }, (_, h) => ({
        id: `hist-${h}`,
        eventId: `past-evt-${h}`,
        calendarId: 'primary',
        recipientName: `Past Recipient ${h}`,
        celebrationType: 'birthday',
        eventDate: '2025-01-01',
        giftName: 'Bouquet',
        brand: 'FloristOne',
        status: 'sent',
      }));

      await storage.saveCachedCelebrations(celebrations);
      await new Promise<void>((resolve) => {
        env.chrome.storage.local.set({ autogifter_gift_history: giftHistory }, () => resolve());
      });

      const getGiftSentSpy = jest.spyOn(storage, 'getGiftSentRecord');
      try {
        await popup.init();
        const listEl = env.document.getElementById('celebrationsList')!;
        expect(dom.countSpan.textContent).toBe('150');
        expect(listEl.children.length).toBe(8); // PAGE_SIZE = 8

        // Measure 10-character search after initial load
        getGiftSentSpy.mockClear();
        let domRebuilds = 0;
        const origAppendChild = listEl.appendChild.bind(listEl);
        listEl.appendChild = ((node: any) => {
          domRebuilds += 1;
          return origAppendChild(node);
        }) as any;

        const query = 'Alexanders'; // 10 characters
        jest.useFakeTimers();
        try {
          // 1) Realistic typing (50ms between chars) -> batched into 1 DOM rebuild & 0 gift-history scans
          for (let i = 1; i <= query.length; i++) {
            dom.searchInput.value = query.slice(0, i);
            dom.searchInput.dispatchEvent(new MockEvent('input'));
            jest.advanceTimersByTime(50);
          }
          jest.advanceTimersByTime(120);

          expect(listEl.children.length).toBe(1);
          expect(dom.countSpan.textContent).toBe('1');
          expect(domRebuilds).toBe(1);
          expect(getGiftSentSpy).toHaveBeenCalledTimes(0);

          // 2) Slow typing across unchanged visible slice ('Alex' -> 'Alexa' -> ... -> 'Alexanders')
          // Even when each keystroke settles past 120ms, unchanged signature causes 0 additional DOM rebuilds
          const settledCard = listEl.children[0];
          domRebuilds = 0;
          for (let i = 4; i <= query.length; i++) {
            dom.searchInput.value = query.slice(0, i);
            dom.searchInput.dispatchEvent(new MockEvent('input'));
            jest.advanceTimersByTime(120);
          }
          expect(listEl.children[0]).toBe(settledCard);
          expect(domRebuilds).toBe(0);
          expect(getGiftSentSpy).toHaveBeenCalledTimes(0);

          // Reset cleanly
          dom.searchInput.value = '';
          dom.searchInput.dispatchEvent(new MockEvent('input'));
        } finally {
          jest.useRealTimers();
        }
      } finally {
        getGiftSentSpy.mockRestore();
      }
    });
  });

  describe('Telemetry error instrumentation and deferred diagnostics blob revocation', () => {
    it('emits PII-redacted captureError entries on switch account, disconnect, refresh calendars, undo, and diagnostics export failures', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const Telemetry = require('../../extension/core/telemetry.js');
      (global as any).AutoGifterTelemetry = Telemetry;
      await Telemetry.clearStoredLogs();

      const realStorage = require('../../extension/storage.js');
      const mockStorage = Object.assign({}, realStorage, {
        getSettings: jest.fn().mockResolvedValue({}),
        getCachedCelebrations: jest.fn().mockReturnValue([]),
        getCachedCelebrationsAsync: jest.fn().mockResolvedValue([]),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        listEnrichmentSnapshots: jest.fn().mockResolvedValue([]),
        loadCelebrations: jest.fn().mockResolvedValue({ celebrations: [] }),
        switchGoogleAccount: jest
          .fn()
          .mockRejectedValue(new Error('Switch failed for bob@example.com')),
        disconnectGoogleAccount: jest
          .fn()
          .mockRejectedValue(new Error('Disconnect failed with ya29.secret_tok')),
        fetchCalendarList: jest
          .fn()
          .mockRejectedValue(new Error("Refresh failed for Sarah's Birthday")),
        undoAllRecentEdits: jest.fn().mockRejectedValue(new Error('Undo failed')),
      });
      (global as any).AutoGifterStorage = mockStorage;

      try {
        await popup.init();
        await popup.handleSwitchAccount();
        await popup.handleDisconnectAccount();
        await popup.handleRefreshCalendars();

        const undoBtn = env.document.getElementById('undoAllRecentEditsBtn');
        if (undoBtn) {
          undoBtn.dispatchEvent(new MockEvent('click'));
          await new Promise((r) => setTimeout(r, 15));
        }

        // Trigger diagnostics export failure
        const origExport = Telemetry.exportDiagnosticsJson;
        Telemetry.exportDiagnosticsJson = jest
          .fn()
          .mockRejectedValueOnce(new Error('Export failure'));
        const exportBtn = env.document.getElementById('exportDiagnosticsBtn')!;
        exportBtn.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 15));
        Telemetry.exportDiagnosticsJson = origExport;

        await Telemetry.flush();
        const logs = await Telemetry.getStoredLogs();
        const popupErrors = logs.filter((e: any) => e.component === 'Popup');
        const actions = popupErrors.map((e: any) => e.meta && e.meta.action);

        expect(actions).toContain('switchAccount');
        expect(actions).toContain('disconnectAccount');
        expect(actions).toContain('refreshCalendars');
        expect(actions).toContain('exportDiagnostics');

        const serialized = JSON.stringify(popupErrors);
        expect(serialized).not.toContain('bob@example.com');
        expect(serialized).not.toContain('ya29.secret_tok');
        expect(serialized).not.toContain("Sarah's Birthday");
      } finally {
        delete (global as any).AutoGifterTelemetry;
        delete (global as any).AutoGifterStorage;
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    it('defers URL.revokeObjectURL(url) asynchronously after a.click() in handleExportDiagnostics()', async () => {
      const mockTelemetry = {
        exportDiagnosticsJson: jest.fn().mockResolvedValue('{"logCount":0,"logs":[]}'),
      };
      (global as any).AutoGifterTelemetry = mockTelemetry;

      const createObjectURLSpy = jest.fn().mockReturnValue('blob:deferred-diag-url');
      const revokeObjectURLSpy = jest.fn();
      const prevCreateObjectURL = (URL as any).createObjectURL;
      const prevRevokeObjectURL = (URL as any).revokeObjectURL;
      (URL as any).createObjectURL = createObjectURLSpy;
      (URL as any).revokeObjectURL = revokeObjectURLSpy;

      let revokedDuringClick = false;
      const origCreateElement = env.document.createElement.bind(env.document);
      jest.spyOn(env.document, 'createElement').mockImplementation((tag: string) => {
        const el: any = origCreateElement(tag);
        if (tag.toLowerCase() === 'a') {
          el.click = jest.fn(() => {
            revokedDuringClick = revokeObjectURLSpy.mock.calls.length > 0;
          });
        }
        return el;
      });

      try {
        await popup.init();
        const exportBtn = env.document.getElementById('exportDiagnosticsBtn')!;
        exportBtn.dispatchEvent(new MockEvent('click'));

        // Immediately after microtasks settle, a.click() has run but revokeObjectURL must NOT have fired synchronously
        await Promise.resolve();
        await Promise.resolve();
        expect(revokedDuringClick).toBe(false);
        expect(revokeObjectURLSpy).not.toHaveBeenCalled();

        // After the short timer elapses, URL.revokeObjectURL is invoked
        await new Promise((r) => setTimeout(r, 20));
        expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:deferred-diag-url');
      } finally {
        delete (global as any).AutoGifterTelemetry;
        (URL as any).createObjectURL = prevCreateObjectURL;
        (URL as any).revokeObjectURL = prevRevokeObjectURL;
        jest.restoreAllMocks();
      }
    });
  });

  describe('Data & Backup Controls in Settings Drawer', () => {
    it('exports JSON and CSV backup files, previews and merges restored backups, and surfaces Chrome sync quota notices', async () => {
      await storage.saveRecipientProfile('Jordan Lee', {
        tone: 'warm',
        relationship: 'friend',
        notes: 'Enjoys tulips',
        tags: ['Tulips'],
      });
      await storage.saveCachedCelebrations([
        {
          id: 'evt-backup-1',
          recipientName: 'Jordan Lee',
          celebrationType: 'birthday',
          date: '2026-09-12',
        },
      ]);

      const createdBlobs: Array<{ parts: any[]; type: string }> = [];
      const prevBlob = (global as any).Blob;
      const prevCreateObjectURL = (URL as any).createObjectURL;
      const prevRevokeObjectURL = (URL as any).revokeObjectURL;
      (global as any).Blob = class MockBlob {
        parts: any[];
        type: string;
        constructor(parts: any[], opts?: { type?: string }) {
          this.parts = parts;
          this.type = (opts && opts.type) || '';
          createdBlobs.push({ parts, type: this.type });
        }
      };
      (URL as any).createObjectURL = jest.fn().mockReturnValue('blob:mock-backup-url');
      (URL as any).revokeObjectURL = jest.fn();

      const downloads: Array<{ href: string; download: string }> = [];
      const origCreateElement = env.document.createElement.bind(env.document);
      jest.spyOn(env.document, 'createElement').mockImplementation((tag: string) => {
        const el: any = origCreateElement(tag);
        if (tag.toLowerCase() === 'a') {
          el.click = jest.fn(() => {
            downloads.push({ href: el.href, download: el.download });
          });
        }
        return el;
      });

      try {
        await popup.init();
        popup.setDrawerOpen(true);

        // Verify sync status badge & summary count
        expect(env.document.getElementById('chromeSyncStatusText')!.textContent).toBe(
          'Chrome Sync On'
        );
        expect(env.document.getElementById('dataBackupSummary')!.textContent).toContain(
          '1 recipient profile synced across Chrome'
        );
        expect(env.document.getElementById('syncQuotaNotice')!.classList.contains('hidden')).toBe(
          true
        );

        // 1. Export JSON
        env.document.getElementById('exportBackupJsonBtn')!.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));
        expect(downloads).toHaveLength(1);
        expect(downloads[0].download).toMatch(/^yearly-backup-\d{4}-\d{2}-\d{2}\.json$/);
        const exportedJson = JSON.parse(createdBlobs[0].parts[0]);
        expect(exportedJson.schemaVersion).toBe(1);
        expect(exportedJson.data.recipientProfiles['jordan lee'].tags).toEqual(['Tulips']);

        // 2. Export CSV
        env.document.getElementById('exportBackupCsvBtn')!.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));
        expect(downloads).toHaveLength(2);
        expect(downloads[1].download).toMatch(/^yearly-celebrations-\d{4}-\d{2}-\d{2}\.csv$/);
        expect(createdBlobs[1].parts[0]).toContain(
          'Recipient Name,Occasion,Date,Relationship,Tone,Tags,Notes,Last Gift Sent'
        );
        expect(createdBlobs[1].parts[0]).toContain('Jordan Lee,birthday,2026-09-12');

        // 2b. Export ICS
        env.document.getElementById('exportBackupIcsBtn')!.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));
        expect(downloads).toHaveLength(3);
        expect(downloads[2].download).toMatch(/^yearly-celebrations-\d{4}-\d{2}-\d{2}\.ics$/);
        expect(createdBlobs[2].type).toBe('text/calendar;charset=utf-8');
        expect(createdBlobs[2].parts[0]).toContain('BEGIN:VCALENDAR\r\n');
        expect(createdBlobs[2].parts[0]).toContain('BEGIN:VEVENT\r\n');
        expect(createdBlobs[2].parts[0]).toContain("SUMMARY:Jordan Lee's Birthday");
        expect(createdBlobs[2].parts[0]).toContain('DTSTART;VALUE=DATE:20260912');
        expect(createdBlobs[2].parts[0]).toContain('DTEND;VALUE=DATE:20260913');
        expect(createdBlobs[2].parts[0]).toContain('RRULE:FREQ=YEARLY');
        expect(env.document.getElementById('dataBackupFeedback')!.textContent).toContain(
          'Celebrations calendar exported to yearly-celebrations-'
        );

        // 3. Invalid backup file shows inline error and keeps preview hidden
        const invalidRes = popup.handleRestoreBackupFileContent('{bad-json', 'broken.json');
        expect(invalidRes.ok).toBe(false);
        expect(
          env.document.getElementById('restoreBackupPreview')!.classList.contains('hidden')
        ).toBe(true);
        expect(env.document.getElementById('dataBackupFeedback')!.textContent).toContain(
          'Invalid JSON'
        );

        // 4. Valid backup file renders count preview and merges on confirm
        const restorePayload = JSON.stringify({
          schemaVersion: 1,
          exportedAt: '2026-08-01T12:00:00.000Z',
          data: {
            celebrations: [
              {
                id: 'evt-restored-2',
                recipientName: 'Nadia Kim',
                celebrationType: 'anniversary',
                date: '2026-11-05',
              },
            ],
            recipientProfiles: {
              'nadia kim': {
                tone: 'fun',
                relationship: 'partner',
                notes: 'Restored note',
                tags: ['Peonies'],
                updatedAt: Date.now() + 1000,
              },
            },
            giftHistory: [],
            ignoredEvents: [],
          },
        });
        const previewRes = popup.handleRestoreBackupFileContent(
          restorePayload,
          'yearly-backup-2026-08-01.json'
        );
        expect(previewRes.ok).toBe(true);
        expect(
          env.document.getElementById('restoreBackupPreview')!.classList.contains('hidden')
        ).toBe(false);
        expect(env.document.getElementById('restoreBackupPreviewCounts')!.textContent).toContain(
          '1 celebrations'
        );
        expect(env.document.getElementById('restoreBackupPreviewCounts')!.textContent).toContain(
          '1 profiles'
        );

        const confirmRes = await popup.handleConfirmRestoreBackup();
        expect(confirmRes.ok).toBe(true);
        expect(
          env.document.getElementById('restoreBackupPreview')!.classList.contains('hidden')
        ).toBe(true);
        expect(env.document.getElementById('dataBackupFeedback')!.textContent).toContain(
          'Backup merged'
        );
        const mergedProfiles = await storage.listRecipientProfiles();
        expect(mergedProfiles['jordan lee']).toBeDefined();
        expect(mergedProfiles['nadia kim'].tags).toEqual(['Peonies']);

        // 5. Quota notice surfaces inline when sync quota is exceeded
        const origSyncSet = env.chrome.storage.sync.set;
        env.chrome.storage.sync.set = jest.fn((_items: any, cb?: () => void) => {
          env.chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
          if (cb) cb();
          env.chrome.runtime.lastError = null;
        });
        try {
          await storage.saveRecipientProfile('Quota Notice Check', { notes: 'Local ok' });
          popup.refreshDataBackupSection();
          expect(env.document.getElementById('chromeSyncStatusText')!.textContent).toBe(
            'Sync Quota Limit'
          );
          expect(env.document.getElementById('syncQuotaNotice')!.classList.contains('hidden')).toBe(
            false
          );
        } finally {
          env.chrome.storage.sync.set = origSyncSet;
        }
      } finally {
        (global as any).Blob = prevBlob;
        (URL as any).createObjectURL = prevCreateObjectURL;
        (URL as any).revokeObjectURL = prevRevokeObjectURL;
        jest.restoreAllMocks();
      }
    });

    it('strips untrusted htmlLink values on backup restore and enforces https://calendar.google.com/ on both read-only Open in Calendar links', async () => {
      const validCalUrl = 'https://calendar.google.com/calendar/event?eid=valid-ro-1';
      const untrustedBackup = {
        schemaVersion: 1,
        exportedAt: '2026-08-01T12:00:00.000Z',
        data: {
          celebrations: [
            {
              id: 'inert-ro-plain',
              title: "Alice's Birthday",
              recipientName: 'Alice',
              date: '2027-01-15',
              daysUntil: 15,
              celebrationType: 'birthday',
              isReadOnly: true,
              htmlLink: 'https://example.invalid/not-google-calendar',
            },
            {
              id: 'inert-ro-companion',
              title: "Bob's Birthday",
              recipientName: 'Bob',
              date: '2027-01-20',
              daysUntil: 20,
              celebrationType: 'birthday',
              isReadOnly: true,
              hasYearlyLinks: true,
              companionEventId: 'comp-inert-1',
              htmlLink: 'https://example.invalid/companion-not-calendar',
            },
            {
              id: 'inert-ro-js',
              title: "Carol's Birthday",
              recipientName: 'Carol',
              date: '2027-01-22',
              daysUntil: 22,
              celebrationType: 'birthday',
              isReadOnly: true,
              htmlLink: 'javascript:alert(1)',
            },
            {
              id: 'inert-ro-spoof',
              title: "Dan's Birthday",
              recipientName: 'Dan',
              date: '2027-01-24',
              daysUntil: 24,
              celebrationType: 'birthday',
              isReadOnly: true,
              hasYearlyLinks: true,
              companionEventId: 'comp-inert-2',
              htmlLink: 'https://calendar.google.com.example.invalid/event',
            },
            {
              id: 'valid-ro-card',
              title: "Eve's Birthday",
              recipientName: 'Eve',
              date: '2027-01-26',
              daysUntil: 26,
              celebrationType: 'birthday',
              isReadOnly: true,
              htmlLink: validCalUrl,
            },
          ],
        },
      };

      await popup.init();
      const previewRes = popup.handleRestoreBackupFileContent(
        JSON.stringify(untrustedBackup),
        'untrusted-backup.json'
      );
      expect(previewRes.ok).toBe(true);

      const confirmRes = await popup.handleConfirmRestoreBackup();
      expect(confirmRes.ok).toBe(true);

      const cached = await storage.getCachedCelebrationsAsync();
      const cachedById = new Map(cached.map((c: any) => [c.id, c]));
      expect((cachedById.get('inert-ro-plain') as any).htmlLink).toBeNull();
      expect((cachedById.get('inert-ro-companion') as any).htmlLink).toBeNull();
      expect((cachedById.get('inert-ro-js') as any).htmlLink).toBeNull();
      expect((cachedById.get('inert-ro-spoof') as any).htmlLink).toBeNull();
      expect((cachedById.get('valid-ro-card') as any).htmlLink).toBe(validCalUrl);

      const container = env.document.createElement('div');
      const openCalLinks: any[] = [];
      for (const item of cached) {
        const card = expandCard(popup.renderCelebrationCard(item, container));
        const anchors = card.querySelectorAll('.btn-open-calendar-link');
        for (const a of anchors) {
          if (String(a.textContent || '').includes('Open in Calendar')) {
            openCalLinks.push({ id: item.id, href: a.href });
          }
        }
      }

      expect(openCalLinks).toHaveLength(5);
      for (const link of openCalLinks) {
        const parsed = new URL(link.href);
        expect(parsed.protocol).toBe('https:');
        expect(parsed.hostname).toBe('calendar.google.com');
        if (link.id === 'valid-ro-card') {
          expect(link.href).toBe(validCalUrl);
        } else {
          expect(link.href).toBe('https://calendar.google.com/');
        }
      }

      // Defense in depth: direct popup render with unsanitized in-memory items also rejects invalid links
      const directContainer = env.document.createElement('div');
      const plainDirectCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'direct-plain-evil',
            recipientName: 'Mallory',
            celebrationType: 'birthday',
            date: '2027-02-01',
            daysUntil: 30,
            isReadOnly: true,
            htmlLink: 'https://calendar.google.com@example.invalid/phish',
          },
          directContainer
        )
      );
      const compDirectCard = expandCard(
        popup.renderCelebrationCard(
          {
            id: 'direct-comp-evil',
            recipientName: 'Trudy',
            celebrationType: 'birthday',
            date: '2027-02-02',
            daysUntil: 31,
            isReadOnly: true,
            hasYearlyLinks: true,
            companionEventId: 'comp-direct-1',
            htmlLink: 'http://calendar.google.com/calendar/event?eid=downgrade',
          },
          directContainer
        )
      );

      const plainAnchor = plainDirectCard
        .querySelectorAll('.btn-open-calendar-link')
        .find((a: any) => String(a.textContent || '').includes('Open in Calendar'));
      const compAnchor = compDirectCard
        .querySelectorAll('.btn-open-calendar-link')
        .find((a: any) => String(a.textContent || '').includes('Open in Calendar'));
      expect(plainAnchor).toBeDefined();
      expect(compAnchor).toBeDefined();
      expect(plainAnchor.href).toBe('https://calendar.google.com/');
      expect(compAnchor.href).toBe('https://calendar.google.com/');
    });
  });

  describe('Popup-to-Tab Handoff & Full-Tab Upload Mode', () => {
    function mountUploadHandoffDom() {
      const noticeBar = env.document.createElement('div');
      noticeBar.id = 'fullTabNoticeBar';
      noticeBar.className = 'full-tab-notice-bar hidden';
      const backBtn = env.document.createElement('button');
      backBtn.id = 'fullTabBackBtn';
      noticeBar.appendChild(backBtn);
      env.document.body.appendChild(noticeBar);

      const restoreTabHint = env.document.createElement('p');
      restoreTabHint.id = 'restoreBackupTabHint';
      restoreTabHint.className = 'upload-tab-hint hidden';
      const dataBackupSection = env.document.getElementById('dataBackupSection');
      if (dataBackupSection) {
        dataBackupSection.appendChild(restoreTabHint);
      }

      const activeSlot = env.document.createElement('div');
      activeSlot.id = 'quickAddActiveSlot';
      activeSlot.className = 'quick-add-active-slot hidden';
      env.document.body.appendChild(activeSlot);

      const creatorCard = env.document.createElement('section');
      creatorCard.id = 'celebrationCreatorCard';
      creatorCard.className = 'creator-card';

      const tabQuick = env.document.createElement('button');
      tabQuick.id = 'creatorTabQuickAdd';
      tabQuick.className = 'creator-tab-btn active';
      tabQuick.dataset.tab = 'quick-add';
      const tabImport = env.document.createElement('button');
      tabImport.id = 'creatorTabImport';
      tabImport.className = 'creator-tab-btn';
      tabImport.dataset.tab = 'import';

      const quickPanel = env.document.createElement('form');
      quickPanel.id = 'quickAddTabPanel';
      quickPanel.className = 'creator-panel';

      const importPanel = env.document.createElement('div');
      importPanel.id = 'importTabPanel';
      importPanel.className = 'creator-panel hidden';

      const importFileInput = env.document.createElement('input');
      importFileInput.id = 'importFileInput';
      importFileInput.type = 'file';
      const importDropZone = env.document.createElement('div');
      importDropZone.id = 'importDropZone';
      const importDropZoneSub = env.document.createElement('span');
      importDropZoneSub.id = 'importDropZoneSub';
      importDropZoneSub.textContent = 'or click to browse from your computer';
      importDropZone.appendChild(importDropZoneSub);
      const importSelectFileBtn = env.document.createElement('button');
      importSelectFileBtn.id = 'importSelectFileBtn';
      const importTabHandoffHint = env.document.createElement('p');
      importTabHandoffHint.id = 'importTabHandoffHint';
      importTabHandoffHint.className = 'upload-tab-hint hidden';

      importPanel.appendChild(importFileInput);
      importPanel.appendChild(importDropZone);
      importPanel.appendChild(importSelectFileBtn);
      importPanel.appendChild(importTabHandoffHint);

      creatorCard.appendChild(tabQuick);
      creatorCard.appendChild(tabImport);
      creatorCard.appendChild(quickPanel);
      creatorCard.appendChild(importPanel);
      env.document.getElementById('emptyState')!.appendChild(creatorCard);

      return {
        noticeBar,
        backBtn,
        restoreTabHint,
        importFileInput,
        importDropZone,
        importDropZoneSub,
        importSelectFileBtn,
        importTabHandoffHint,
        importPanel,
        activeSlot,
      };
    }

    it('detects action-popup mode when chrome.tabs.getCurrent returns undefined and routes upload triggers to a new browser tab', async () => {
      const dom = mountUploadHandoffDom();
      env.chrome.tabs._currentTab = undefined;
      env.window.location.search = '';

      const restoreInput = env.document.getElementById('restoreBackupFileInput') as any;
      const restoreClickSpy = jest.fn();
      restoreInput.click = restoreClickSpy;
      const importClickSpy = jest.fn();
      (dom.importFileInput as any).click = importClickSpy;

      await popup.init();

      expect(popup.isActionPopupContext()).toBe(true);
      expect(popup.isFullTabUploadMode()).toBe(false);
      expect(dom.noticeBar.classList.contains('hidden')).toBe(true);
      expect(dom.restoreTabHint.classList.contains('hidden')).toBe(false);
      expect(dom.importTabHandoffHint.classList.contains('hidden')).toBe(false);
      expect(dom.importDropZoneSub.textContent).toContain('Opens in a new tab');

      // 1. Clicking Restore Backup (.json) opens ?view=restore-backup instead of native picker
      env.document.getElementById('restoreBackupBtn')!.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 15));
      expect(restoreClickSpy).not.toHaveBeenCalled();
      expect(env.openedUrls).toContain(
        'chrome-extension://lhifmijfheppabhbjphipdeafeklnpnn/popup/popup.html?view=restore-backup'
      );

      // 2. Clicking Select File, clicking drop zone, and pressing Enter/Space open ?view=import-csv
      dom.importSelectFileBtn.dispatchEvent(new MockEvent('click'));
      dom.importDropZone.dispatchEvent(new MockEvent('click'));
      dom.importDropZone.dispatchEvent(new MockEvent('keydown', { key: 'Enter' }));
      dom.importDropZone.dispatchEvent(new MockEvent('keydown', { key: ' ' }));
      await new Promise((r) => setTimeout(r, 15));

      expect(importClickSpy).not.toHaveBeenCalled();
      const importTabUrls = env.openedUrls.filter((u) =>
        u.endsWith('/popup/popup.html?view=import-csv')
      );
      expect(importTabUrls).toHaveLength(4);
    });

    it('resolves action-popup, browser-tab, and fallback modes via chrome.tabs.getCurrent without calling chrome.extension.getViews', async () => {
      mountUploadHandoffDom();
      env.window.location.search = '';

      const getViewsSpy = jest.fn(() => [env.window]);
      const prevExtensionApi = (env.chrome as any).extension;
      const origGetCurrent = env.chrome.tabs.getCurrent;
      (env.chrome as any).extension = { getViews: getViewsSpy };

      try {
        // 1. Action popup mode (chrome.tabs.getCurrent returns undefined)
        env.chrome.tabs._currentTab = undefined;
        const actionPopupResult = await popup.detectPopupViewMode();
        expect(actionPopupResult).toEqual({
          isActionPopup: true,
          isFullTab: false,
          view: null,
        });
        expect(popup.isActionPopupContext()).toBe(true);
        expect(getViewsSpy).not.toHaveBeenCalled();

        // 2. Browser tab mode (chrome.tabs.getCurrent returns a tab with numeric id)
        env.chrome.tabs._currentTab = { id: 42 };
        const browserTabResult = await popup.detectPopupViewMode();
        expect(browserTabResult).toEqual({
          isActionPopup: false,
          isFullTab: false,
          view: null,
        });
        expect(popup.isActionPopupContext()).toBe(false);
        expect(getViewsSpy).not.toHaveBeenCalled();

        // 3. Fallback mode when chrome.tabs.getCurrent is unavailable
        (env.chrome.tabs as any).getCurrent = undefined;
        const fallbackResult = await popup.detectPopupViewMode();
        expect(fallbackResult).toEqual({
          isActionPopup: false,
          isFullTab: false,
          view: null,
        });
        expect(popup.isActionPopupContext()).toBe(false);
        expect(getViewsSpy).not.toHaveBeenCalled();
      } finally {
        env.chrome.tabs.getCurrent = origGetCurrent;
        if (prevExtensionApi === undefined) {
          delete (env.chrome as any).extension;
        } else {
          (env.chrome as any).extension = prevExtensionApi;
        }
      }
    });

    it('focuses an existing Yearly upload tab instead of creating duplicate tabs', async () => {
      mountUploadHandoffDom();
      env.chrome.tabs._currentTab = undefined;
      env.chrome.tabs._mockTabs = [
        {
          id: 77,
          windowId: 12,
          url: 'chrome-extension://lhifmijfheppabhbjphipdeafeklnpnn/popup/popup.html?view=import-csv',
        },
      ];
      const updateSpy = jest.spyOn(env.chrome.tabs, 'update');
      const createSpy = jest.spyOn(env.chrome.tabs, 'create');

      await popup.init();
      const result = await popup.openUploadTab('restore-backup');

      expect(result.ok).toBe(true);
      expect(result.reused).toBe(true);
      expect(result.tabId).toBe(77);
      expect(createSpy).not.toHaveBeenCalled();
      expect(updateSpy).toHaveBeenCalledWith(
        77,
        {
          active: true,
          url: 'chrome-extension://lhifmijfheppabhbjphipdeafeklnpnn/popup/popup.html?view=restore-backup',
        },
        expect.any(Function)
      );
      expect(env.chrome.windows._focusedWindowId).toBe(12);
    });

    it('routes ?view=restore-backup into full-tab mode with Settings open and direct file input activation', async () => {
      const dom = mountUploadHandoffDom();
      env.window.location.search = '?view=restore-backup';
      const restoreInput = env.document.getElementById('restoreBackupFileInput') as any;
      const restoreClickSpy = jest.fn();
      restoreInput.click = restoreClickSpy;

      await popup.init();

      expect(popup.isActionPopupContext()).toBe(false);
      expect(popup.isFullTabUploadMode()).toBe(true);
      expect(env.document.body.classList.contains('full-tab-mode')).toBe(true);
      expect(dom.noticeBar.classList.contains('hidden')).toBe(false);
      expect(dom.restoreTabHint.classList.contains('hidden')).toBe(true);
      expect(env.document.getElementById('settingsDrawer')!.classList.contains('hidden')).toBe(
        false
      );

      // Clicking Restore Backup directly triggers hidden file input
      env.document.getElementById('restoreBackupBtn')!.dispatchEvent(new MockEvent('click'));
      expect(restoreClickSpy).toHaveBeenCalledTimes(1);

      // Clicking Back to Celebrations closes the drawer
      dom.backBtn.dispatchEvent(new MockEvent('click'));
      expect(env.document.getElementById('settingsDrawer')!.classList.contains('hidden')).toBe(
        true
      );
    });

    it('routes ?view=import-csv into full-tab mode with Import CSV / ICS active and direct file selection', async () => {
      const dom = mountUploadHandoffDom();
      env.window.location.search = '?view=import-csv';
      const importClickSpy = jest.fn();
      (dom.importFileInput as any).click = importClickSpy;

      await popup.init();

      expect(popup.isFullTabUploadMode()).toBe(true);
      expect(env.document.body.classList.contains('full-tab-mode')).toBe(true);
      expect(dom.noticeBar.classList.contains('hidden')).toBe(false);
      expect(dom.importPanel.classList.contains('hidden')).toBe(false);
      expect(dom.importTabHandoffHint.classList.contains('hidden')).toBe(true);
      expect(dom.importDropZoneSub.textContent).toBe('or click to browse from your computer');

      dom.importSelectFileBtn.dispatchEvent(new MockEvent('click'));
      dom.importDropZone.dispatchEvent(new MockEvent('click'));
      expect(importClickSpy).toHaveBeenCalledTimes(2);
      expect(env.openedUrls).toHaveLength(0);
    });
  });

  describe('recipient wishlist and saved target budget integration', () => {
    it('auto-selects matching catalog budget chip from saved targetBudget and allows per-session override without overwriting saved budget', async () => {
      const targetCore = (env.window as any).AutoGifterCore || core;
      targetCore.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'wishlist_budget_gc_1',
      });
      try {
        await storage.saveRecipientProfile('Maya Lin', {
          tone: 'warm',
          relationship: 'friend',
          targetBudget: 'under_60',
          giftIdeas: [
            {
              id: 'idea-1',
              name: 'Ceramic Pour-Over Set',
              url: 'https://fellowproducts.com/products/stagg-xf',
              estimatedPrice: 48,
              status: 'planned',
              updatedAt: Date.now(),
            },
          ],
        });

        const container = env.document.createElement('div');
        const item = {
          id: 'evt-maya-budget',
          calendarId: 'primary',
          recipientName: 'Maya Lin',
          rawTitle: "Maya Lin's Birthday",
          celebrationType: 'birthday',
          date: '2027-01-15',
          daysUntil: 14,
        };

        await popup.init();
        const card = expandCard(popup.renderCelebrationCard(item, container));
        const budgetChips = card.querySelectorAll('.popup-budget-chip');
        const under60Chip = budgetChips.find((c: any) => c.dataset.budget === 'under_60');
        const under30Chip = budgetChips.find((c: any) => c.dataset.budget === 'under_30');

        expect(under60Chip).toBeDefined();
        expect(under60Chip.classList.contains('active')).toBe(true);

        // Per-session override changes active chip without overwriting saved targetBudget
        expect(under30Chip).toBeDefined();
        under30Chip.dispatchEvent(new MockEvent('click', { bubbles: true }));
        const updatedProfile = await storage.getRecipientProfile('Maya Lin');
        expect(updatedProfile.targetBudget).toBe('under_60');
      } finally {
        targetCore.resetPartnerCredentials();
      }
    });

    it('logs a Gift Tracker record with prefilled name and HTTPS URL when clicking Mark Ordered on a wishlist item', async () => {
      await storage.saveRecipientProfile('Maya Lin', {
        tone: 'warm',
        relationship: 'friend',
        giftIdeas: [
          {
            id: 'idea-order-1',
            name: 'Linen Recipe Journal',
            url: 'https://papier.com/us/linen-recipe-journal',
            estimatedPrice: 34,
            status: 'planned',
            updatedAt: Date.now(),
          },
        ],
      });

      const container = env.document.createElement('div');
      const item = {
        id: 'evt-maya-order',
        calendarId: 'primary',
        recipientName: 'Maya Lin',
        rawTitle: "Maya Lin's Birthday",
        celebrationType: 'birthday',
        date: '2027-01-15',
        daysUntil: 14,
      };

      await popup.init();
      const card = expandCard(popup.renderCelebrationCard(item, container));
      const markOrderedBtn = card
        .querySelectorAll('button')
        .find((b: any) => b.textContent === 'Mark Ordered');
      expect(markOrderedBtn).toBeDefined();
      markOrderedBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));

      // Allow async storage.logGiftSent promise to settle
      await new Promise((r) => setTimeout(r, 20));

      const history = await storage.getCelebrationHistory();
      expect(history).toHaveLength(1);
      expect(history[0].recipientName).toBe('Maya Lin');
      expect(history[0].giftName).toBe('Linen Recipe Journal');
      expect(history[0].reorderUrl).toBe('https://papier.com/us/linen-recipe-journal');

      const profile = await storage.getRecipientProfile('Maya Lin');
      expect(profile.giftIdeas[0].status).toBe('ordered');
    });
  });

  describe('Popup Delivery Details & Checkout Copy Bar', () => {
    it('renders Delivery Details editor and Checkout Copy Bar inside celebration card and copies saved phone and address', async () => {
      const futureDate = new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10);
      await storage.saveCachedCelebrations([
        {
          id: 'evt-popup-copy-sarah',
          calendarId: 'primary',
          title: "Sarah's Birthday",
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          date: futureDate,
          daysUntil: 4,
        },
      ]);
      await storage.saveRecipientProfile('Sarah', {
        tone: 'warm',
        relationship: 'friend',
        deliveryZip: '90210',
        shippingAddress: {
          street: '100 Sunset Blvd',
          city: 'Beverly Hills',
          state: 'CA',
          postalCode: '90210',
        },
        recipientPhone: '310-555-0188',
      });

      const copied: string[] = [];
      (global as any).navigator = {
        ...(global as any).navigator,
        clipboard: {
          writeText: jest.fn(async (txt: string) => {
            copied.push(txt);
          }),
        },
      };

      await popup.init();

      const listEl = env.document.getElementById('celebrationsList')!;
      const card = listEl.querySelector('.celebration-card') as any;
      expect(card).toBeTruthy();
      expandCard(card);

      const deliverySection = card.querySelector('.popup-delivery-section');
      expect(deliverySection).toBeTruthy();

      const copyBar = card.querySelector('.popup-checkout-copy-bar');
      expect(copyBar).toBeTruthy();

      const copyAddressBtn = copyBar.querySelector('[data-copy-field="address"]') as any;
      const copyPhoneBtn = copyBar.querySelector('[data-copy-field="phone"]') as any;
      expect(copyAddressBtn.disabled).toBe(false);
      expect(copyPhoneBtn.disabled).toBe(false);

      copyAddressBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
      expect(copied[0]).toBe('100 Sunset Blvd\nBeverly Hills, CA 90210');

      copyPhoneBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
      expect(copied[1]).toBe('310-555-0188');
    });
  });

  describe('Profile search indexing, #tag queries, cache invalidation, and relationship/tag filters', () => {
    beforeEach(() => {
      popup.resetCelebrationFilters();
    });

    function mountFullFilterDrawerDom() {
      let filtersWrap = env.document.getElementById('celebrationsFilters');
      if (!filtersWrap) {
        filtersWrap = env.document.createElement('div');
        filtersWrap.id = 'celebrationsFilters';
        env.document.body.appendChild(filtersWrap);
      }
      const searchInput = env.document.createElement('input') as any;
      searchInput.id = 'celebrationSearchInput';
      searchInput.type = 'search';
      filtersWrap.appendChild(searchInput);

      const filterBtn = env.document.createElement('button');
      filterBtn.id = 'filterDrawerToggleBtn';
      filterBtn.setAttribute('aria-expanded', 'false');
      const badge = env.document.createElement('span');
      badge.id = 'activeFilterCountBadge';
      badge.className = 'active-filter-badge hidden';
      badge.textContent = '0';
      filterBtn.appendChild(badge);

      const drawerPanel = env.document.createElement('div');
      drawerPanel.id = 'filterDrawerPanel';
      drawerPanel.className = 'filter-drawer-panel hidden';

      const statusGroup = env.document.createElement('div');
      statusGroup.id = 'statusFilterChips';
      ['upcoming', 'this_week', 'sent', 'dismissed'].forEach((st) => {
        const btn = env.document.createElement('button');
        btn.className = st === 'upcoming' ? 'status-filter-chip active' : 'status-filter-chip';
        btn.dataset.status = st;
        btn.setAttribute('aria-pressed', st === 'upcoming' ? 'true' : 'false');
        statusGroup.appendChild(btn);
      });

      const occGroup = env.document.createElement('div');
      occGroup.id = 'occasionFilterChips';
      ['all', 'birthday', 'anniversary', 'milestone'].forEach((occ) => {
        const btn = env.document.createElement('button');
        btn.className = occ === 'all' ? 'occasion-filter-chip active' : 'occasion-filter-chip';
        btn.dataset.occasion = occ;
        btn.setAttribute('aria-pressed', occ === 'all' ? 'true' : 'false');
        occGroup.appendChild(btn);
      });

      const relGroupWrap = env.document.createElement('div');
      relGroupWrap.id = 'relationshipFilterGroup';
      const relGroup = env.document.createElement('div');
      relGroup.id = 'relationshipFilterChips';
      const relChips: Record<string, any> = {};
      ['all', 'friend', 'family', 'partner', 'colleague', 'client'].forEach((rel) => {
        const btn = env.document.createElement('button');
        btn.className =
          rel === 'all' ? 'relationship-filter-chip active' : 'relationship-filter-chip';
        btn.dataset.relationship = rel;
        btn.setAttribute('aria-pressed', rel === 'all' ? 'true' : 'false');
        relGroup.appendChild(btn);
        relChips[rel] = btn;
      });
      relGroupWrap.appendChild(relGroup);

      const tagGroupWrap = env.document.createElement('div');
      tagGroupWrap.id = 'tagFilterGroup';
      tagGroupWrap.className = 'filter-drawer-group hidden';
      const tagGroup = env.document.createElement('div');
      tagGroup.id = 'tagFilterChips';
      tagGroupWrap.appendChild(tagGroup);

      const drawerClearBtn = env.document.createElement('button');
      drawerClearBtn.id = 'drawerClearFiltersBtn';
      drawerClearBtn.className = 'btn-drawer-clear-filters hidden';
      drawerClearBtn.textContent = 'Clear filters';

      drawerPanel.appendChild(statusGroup);
      drawerPanel.appendChild(occGroup);
      drawerPanel.appendChild(relGroupWrap);
      drawerPanel.appendChild(tagGroupWrap);
      drawerPanel.appendChild(drawerClearBtn);
      filtersWrap.appendChild(filterBtn);
      filtersWrap.appendChild(drawerPanel);

      return {
        searchInput,
        filterBtn,
        badge,
        drawerPanel,
        relGroupWrap,
        relChips,
        tagGroupWrap,
        tagGroup,
        drawerClearBtn,
      };
    }

    it('indexes profile relationship, interest tags, #tag tokens, and gift notes in search haystack and matches #tag queries', async () => {
      const dom = mountFullFilterDrawerDom();
      const d1 = storage.formatLocalDateString(new Date(Date.now() + 4 * 86400000));
      const d2 = storage.formatLocalDateString(new Date(Date.now() + 10 * 86400000));
      const d3 = storage.formatLocalDateString(new Date(Date.now() + 15 * 86400000));

      const events = [
        {
          id: 'evt-elena',
          calendarId: 'primary',
          title: "Elena Vance's Birthday",
          recipientName: 'Elena Vance',
          celebrationType: 'birthday',
          date: d1,
          daysUntil: 4,
        },
        {
          id: 'evt-marcus',
          calendarId: 'primary',
          title: "Marcus Chen's Birthday",
          recipientName: 'Marcus Chen',
          celebrationType: 'birthday',
          date: d2,
          daysUntil: 10,
        },
        {
          id: 'evt-priya',
          calendarId: 'primary',
          title: "Priya Patel's Anniversary",
          recipientName: 'Priya Patel',
          celebrationType: 'anniversary',
          date: d3,
          daysUntil: 15,
        },
      ];
      await storage.saveCachedCelebrations(events);
      await storage.saveRecipientProfile('Elena Vance', {
        tone: 'warm',
        relationship: 'family',
        tags: ['orchids', 'travel'],
        notes: 'Loves white phalaenopsis and herbal tea',
      });
      await storage.saveRecipientProfile('Marcus Chen', {
        tone: 'professional',
        relationship: 'client',
        tags: ['coffee'],
        notes: 'Single-origin espresso beans',
      });
      await storage.saveRecipientProfile('Priya Patel', {
        tone: 'playful',
        relationship: 'friend',
        tags: ['peonies'],
        notes: 'Mentioned orchids once in passing',
      });

      await popup.init();

      const elenaHaystack = popup.getCelebrationSearchHaystack(events[0]);
      expect(elenaHaystack).toContain('family');
      expect(elenaHaystack).toContain('orchids');
      expect(elenaHaystack).toContain('#orchids');
      expect(elenaHaystack).toContain('phalaenopsis');

      // #tag search matches saved tags only (Elena has tag 'orchids'; Priya only mentions 'orchids' in notes)
      expect(popup.matchesCelebrationSearchQuery(events[0], '#orchids')).toBe(true);
      expect(popup.matchesCelebrationSearchQuery(events[2], '#orchids')).toBe(false);
      expect(popup.matchesCelebrationSearchQuery(events[2], '#peonies')).toBe(true);

      // Combined text + #tag query
      expect(popup.matchesCelebrationSearchQuery(events[0], 'family #orchids')).toBe(true);
      expect(popup.matchesCelebrationSearchQuery(events[0], 'client #orchids')).toBe(false);

      // Live search input filters by gift note word
      dom.searchInput.value = 'espresso';
      dom.searchInput.dispatchEvent(new MockEvent('input'));
      await new Promise((r) => setTimeout(r, 150));
      expect(popup.getFilteredCelebrations(events).map((e: any) => e.id)).toEqual(['evt-marcus']);

      // Live search input filters by #tag
      dom.searchInput.value = '#peonies';
      dom.searchInput.dispatchEvent(new MockEvent('input'));
      await new Promise((r) => setTimeout(r, 150));
      expect(popup.getFilteredCelebrations(events).map((e: any) => e.id)).toEqual(['evt-priya']);
    });

    it('filters by relationship and multi-select tags, hides Tags when empty, updates badge, and resets via drawer Clear filters', async () => {
      const dom = mountFullFilterDrawerDom();
      const d1 = storage.formatLocalDateString(new Date(Date.now() + 4 * 86400000));
      const d2 = storage.formatLocalDateString(new Date(Date.now() + 10 * 86400000));
      const d3 = storage.formatLocalDateString(new Date(Date.now() + 15 * 86400000));

      const events = [
        {
          id: 'evt-fam-1',
          calendarId: 'primary',
          title: "Elena's Birthday",
          recipientName: 'Elena',
          celebrationType: 'birthday',
          date: d1,
          daysUntil: 4,
        },
        {
          id: 'evt-fam-2',
          calendarId: 'primary',
          title: "Daniel's Anniversary",
          recipientName: 'Daniel',
          celebrationType: 'anniversary',
          date: d2,
          daysUntil: 10,
        },
        {
          id: 'evt-cli-1',
          calendarId: 'primary',
          title: "Marcus's Birthday",
          recipientName: 'Marcus',
          celebrationType: 'birthday',
          date: d3,
          daysUntil: 15,
        },
      ];
      await storage.saveCachedCelebrations(events);

      // Initially no saved profiles/tags -> Tags group is hidden
      await popup.init();
      expect(dom.tagGroupWrap.classList.contains('hidden')).toBe(true);
      expect(dom.drawerClearBtn.classList.contains('hidden')).toBe(true);

      // Save profiles with relationships and tags, then refresh
      await storage.saveRecipientProfile('Elena', {
        relationship: 'family',
        tags: ['orchids', 'travel'],
      });
      await storage.saveRecipientProfile('Daniel', {
        relationship: 'family',
        tags: ['orchids', 'coffee'],
      });
      await storage.saveRecipientProfile('Marcus', {
        relationship: 'client',
        tags: ['coffee'],
      });
      await popup.refreshRecipientProfiles();

      expect(dom.tagGroupWrap.classList.contains('hidden')).toBe(false);
      expect(popup.collectAvailableProfileTags()).toEqual(['coffee', 'orchids', 'travel']);

      // Click Family relationship chip -> 2 matches, badge = 1, Clear filters visible
      dom.relChips.family.dispatchEvent(new MockEvent('click'));
      expect(dom.relChips.family.getAttribute('aria-pressed')).toBe('true');
      expect(dom.relChips.all.getAttribute('aria-pressed')).toBe('false');
      expect(popup.getFilteredCelebrations(events).map((e: any) => e.id)).toEqual([
        'evt-fam-1',
        'evt-fam-2',
      ]);
      expect(dom.badge.textContent).toBe('1');
      expect(dom.badge.classList.contains('hidden')).toBe(false);
      expect(dom.drawerClearBtn.classList.contains('hidden')).toBe(false);

      // Toggle #coffee tag chip -> intersects with Family -> Daniel only, badge = 2
      const coffeeChip = Array.from(dom.tagGroup.querySelectorAll('.tag-filter-chip')).find(
        (el: any) => el.dataset.tag === 'coffee'
      ) as any;
      expect(coffeeChip).toBeTruthy();
      coffeeChip.dispatchEvent(new MockEvent('click'));
      expect(coffeeChip.getAttribute('aria-pressed')).toBe('true');
      expect(popup.getFilteredCelebrations(events).map((e: any) => e.id)).toEqual(['evt-fam-2']);
      expect(dom.badge.textContent).toBe('2');

      // Click drawer Clear filters -> resets relationship, tags, and hides Clear filters + badge
      dom.drawerClearBtn.dispatchEvent(new MockEvent('click'));
      expect(popup.getActiveRelationshipFilter()).toBe('all');
      expect(popup.getActiveTagFilters()).toEqual([]);
      expect(dom.relChips.all.getAttribute('aria-pressed')).toBe('true');
      expect(dom.relChips.family.getAttribute('aria-pressed')).toBe('false');
      expect(dom.badge.classList.contains('hidden')).toBe(true);
      expect(dom.drawerClearBtn.classList.contains('hidden')).toBe(true);
      expect(popup.getFilteredCelebrations(events)).toHaveLength(3);
    });

    it('invalidates search haystack cache immediately when editing a recipient profile tag on a card', async () => {
      const dom = mountFullFilterDrawerDom();
      const futureDate = storage.formatLocalDateString(new Date(Date.now() + 6 * 86400000));
      const events = [
        {
          id: 'evt-live-edit',
          calendarId: 'primary',
          title: "Clara's Birthday",
          recipientName: 'Clara',
          celebrationType: 'birthday',
          date: futureDate,
          daysUntil: 6,
        },
      ];
      await storage.saveCachedCelebrations(events);
      await popup.init();

      // Warm the haystack cache before any tag exists
      expect(popup.getCelebrationSearchHaystack(events[0])).not.toContain('sunflowers');
      expect(popup.matchesCelebrationSearchQuery(events[0], '#sunflowers')).toBe(false);
      expect(dom.tagGroupWrap.classList.contains('hidden')).toBe(true);

      // Expand Clara's card and add tag "sunflowers" via the shared profile UI
      const listEl = env.document.getElementById('celebrationsList')!;
      const card = listEl.querySelector('.celebration-card') as any;
      expect(card).toBeTruthy();
      expandCard(card);

      const tagInput = card.querySelector('.popup-tag-input') as any;
      expect(tagInput).toBeTruthy();
      tagInput.value = 'sunflowers';
      tagInput.dispatchEvent(new MockEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));

      // Cache must be invalidated immediately without reopening the popup
      expect(popup.getCelebrationSearchHaystack(events[0])).toContain('#sunflowers');
      expect(popup.matchesCelebrationSearchQuery(events[0], '#sunflowers')).toBe(true);
      expect(popup.collectAvailableProfileTags()).toContain('sunflowers');
      expect(dom.tagGroupWrap.classList.contains('hidden')).toBe(false);
    });
  });

  describe('Region-aware Sent Gifts History reorder routing and live region toggling', () => {
    function mountSentHistoryDom() {
      const container = env.document.getElementById('celebrationsContainer');
      const section = env.document.createElement('section');
      section.id = 'sentHistorySection';
      section.className = 'sent-history-section hidden';

      const toggle = env.document.createElement('button');
      toggle.id = 'sentHistoryToggle';
      toggle.setAttribute('aria-expanded', 'false');

      const title = env.document.createElement('span');
      title.id = 'sentHistoryTitle';
      title.textContent = 'Sent Gifts History (0)';

      const chevron = env.document.createElement('span');
      chevron.id = 'sentHistoryChevron';
      chevron.textContent = '▾';

      toggle.appendChild(title);
      toggle.appendChild(chevron);

      const list = env.document.createElement('div');
      list.id = 'sentHistoryList';
      list.className = 'sent-history-list hidden';

      section.appendChild(toggle);
      section.appendChild(list);
      container!.appendChild(section);

      return { section, toggle, title, list };
    }

    it('suppresses FloristOne links and labels in International mode, routes digital gift cards to active global partners, and updates live on region toggle', async () => {
      const { toggle, list } = mountSentHistoryDom();
      core.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: 'aff-gc-global',
      });

      try {
        await storage.saveSettings({
          defaultTone: 'warm',
          reminders: [7, 3],
          recipientRegion: 'GLOBAL',
        });
        await new Promise<void>((resolve) => {
          env.chrome.storage.local.set(
            {
              [storage.GIFT_HISTORY_KEY]: [
                {
                  id: 'gift-maya-egift',
                  eventId: 'gift-maya-egift',
                  recipientName: 'Maya Chen',
                  celebrationType: 'birthday',
                  eventDate: '2026-01-12',
                  year: 2026,
                  giftName: 'Starbucks eGift',
                  brand: 'Digital Gift',
                  status: 'delivered',
                  timestamp: '2026-01-12T10:00:00.000Z',
                },
                {
                  id: 'gift-liam-floral',
                  eventId: 'gift-liam-floral',
                  recipientName: 'Liam Carter',
                  celebrationType: 'birthday',
                  eventDate: '2026-12-18',
                  year: 2026,
                  giftName: 'Birthday Bouquet',
                  brand: 'FloristOne',
                  giftCode: 'T152-1A',
                  status: 'ordered',
                  timestamp: '2026-12-18T10:00:00.000Z',
                },
                {
                  id: 'gift-sara-custom',
                  eventId: 'gift-sara-custom',
                  recipientName: 'Sara Kim',
                  celebrationType: 'anniversary',
                  eventDate: '2026-05-04',
                  year: 2026,
                  giftName: 'Custom eGift',
                  brand: 'Digital Gift',
                  reorderUrl: 'https://gifts.example.com/reorder/42',
                  status: 'delivered',
                  timestamp: '2026-05-04T10:00:00.000Z',
                },
              ],
            },
            () => resolve()
          );
        });

        await popup.init();
        toggle.dispatchEvent(new MockEvent('click'));

        // International mode: zero FloristOne links or labels
        const allLinksIntl = list.querySelectorAll('.gift-tracker-send-again-btn') as any[];
        for (const link of allLinksIntl) {
          expect(String(link.href || '')).not.toContain('floristone.com');
        }
        expect(list.textContent).not.toContain('FloristOne');

        // Floral entry omits Send Again and hides FloristOne brand label
        const liamCard = list.querySelector('[data-gift-key="gift-liam-floral"]')!;
        expect(liamCard.querySelector('.gift-tracker-send-again-btn')).toBeNull();
        expect(liamCard.querySelector('.gift-tracker-subtitle')?.textContent).toBe(
          'Birthday Bouquet'
        );

        // Digital gift card entry routes to active global partner HTTPS URL
        const mayaCard = list.querySelector('[data-gift-key="gift-maya-egift"]')!;
        const mayaLink = mayaCard.querySelector('.gift-tracker-send-again-btn') as any;
        expect(mayaLink).toBeTruthy();
        expect(mayaLink.href).toMatch(/^https:\/\//);
        expect(mayaLink.href).toContain('giftcards.com');
        expect(mayaLink.href).not.toContain('floristone.com');

        // Stored non-FloristOne HTTPS reorderUrl is preserved
        const saraCard = list.querySelector('[data-gift-key="gift-sara-custom"]')!;
        const saraLink = saraCard.querySelector('.gift-tracker-send-again-btn') as any;
        expect(saraLink?.href).toBe('https://gifts.example.com/reorder/42');

        // Toggle to US & Canada: Sent Gifts History updates immediately without reloading
        popup.setRegion('US', { persist: false });
        const liamCardUs = list.querySelector('[data-gift-key="gift-liam-floral"]')!;
        const liamLinkUs = liamCardUs.querySelector('.gift-tracker-send-again-btn') as any;
        expect(liamLinkUs).toBeTruthy();
        expect(liamLinkUs.href).toContain('https://www.floristone.com/cart.cfm');
        expect(liamLinkUs.href).toContain('dcode=T152-1A');
        expect(liamLinkUs.href).toContain('affiliateid=2026097209');
        expect(liamLinkUs.href).toContain('ext_popup__birthday__reorder');

        // Toggle back to International: FloristOne link disappears immediately
        popup.setRegion('GLOBAL', { persist: false });
        const liamCardIntlAgain = list.querySelector('[data-gift-key="gift-liam-floral"]')!;
        expect(liamCardIntlAgain.querySelector('.gift-tracker-send-again-btn')).toBeNull();
        expect(list.textContent).not.toContain('FloristOne');
      } finally {
        core.configurePartnerCredentials({
          GIFTCARDS_COM_AFFILIATE_ID: '',
        });
      }
    });

    it('omits Send Again cleanly in International mode for a digital gift card entry when no global partner URL is configured', async () => {
      const { toggle, list } = mountSentHistoryDom();
      core.configurePartnerCredentials({
        GIFTCARDS_COM_AFFILIATE_ID: '',
        AMAZON_ASSOCIATES_TAG: '',
        IMPACT_PARTNER_ID: '',
        CJ_PUBLISHER_ID: '',
        TARGET_IMPACT_PARTNER_ID: '',
        GOODY_PARTNER_ID: '',
      });

      await storage.saveSettings({
        defaultTone: 'warm',
        reminders: [7, 3],
        recipientRegion: 'GLOBAL',
      });
      await new Promise<void>((resolve) => {
        env.chrome.storage.local.set(
          {
            [storage.GIFT_HISTORY_KEY]: [
              {
                id: 'gift-starbucks-unconfigured',
                eventId: 'gift-starbucks-unconfigured',
                recipientName: 'Maya Chen',
                celebrationType: 'birthday',
                eventDate: '2026-01-12',
                year: 2026,
                giftName: 'Starbucks eGift',
                brand: 'Digital Gift',
                status: 'delivered',
                timestamp: '2026-01-12T10:00:00.000Z',
              },
            ],
          },
          () => resolve()
        );
      });

      await popup.init();
      toggle.dispatchEvent(new MockEvent('click'));

      const card = list.querySelector('[data-gift-key="gift-starbucks-unconfigured"]')!;
      expect(card).toBeTruthy();
      expect(card.querySelector('.gift-tracker-send-again-btn')).toBeNull();
      expect(list.textContent).not.toContain('FloristOne');
    });
  });

  describe('Telemetry boundaries and undo error feedback across popup workflows', () => {
    it('captures PII-redacted telemetry for backup export/restore, quick add, bulk import (bounded), unsnooze, gift tracker, profile save, and upload tabs', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const Telemetry = require('../../extension/core/telemetry.js');
      (global as any).AutoGifterTelemetry = Telemetry;
      await Telemetry.clearStoredLogs();

      const realStorage = require('../../extension/storage.js');
      const sampleCelebration = {
        id: 'evt-telemetry-1',
        calendarId: 'primary',
        rawTitle: "Alice's Birthday",
        recipientName: 'Alice Secret',
        celebrationType: 'birthday',
        occasionCategory: 'everyday',
        date: '2026-06-15',
        daysUntil: 5,
        isAllDay: true,
        isReadOnly: false,
      };
      const mockStorage = Object.assign({}, realStorage, {
        getSettings: jest.fn().mockResolvedValue({}),
        getCachedCelebrations: jest.fn().mockReturnValue([sampleCelebration]),
        getCachedCelebrationsAsync: jest.fn().mockResolvedValue([sampleCelebration]),
        saveCachedCelebrations: jest.fn().mockResolvedValue(undefined),
        getCelebrationHistory: jest.fn().mockResolvedValue([
          {
            id: 'gift-tele-1',
            eventId: 'evt-telemetry-1',
            recipientName: 'Alice Secret',
            celebrationType: 'birthday',
            eventDate: '2026-06-15',
            year: 2026,
            giftName: 'Roses',
            status: 'ordered',
            timestamp: '2026-06-01T10:00:00.000Z',
          },
        ]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        getSnoozedEvents: jest.fn().mockResolvedValue({}),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({ remaining: {} }),
        listRecipientProfiles: jest.fn().mockResolvedValue({}),
        listEnrichmentSnapshots: jest.fn().mockResolvedValue([]),
        loadCelebrations: jest.fn().mockResolvedValue({ celebrations: [sampleCelebration] }),
        exportFullBackupJson: jest
          .fn()
          .mockRejectedValue(new Error('JSON export failed for alice@example.com')),
        exportCelebrationsCsv: jest.fn().mockRejectedValue(new Error('CSV export failed')),
        exportCelebrationsIcs: jest.fn().mockRejectedValue(new Error('ICS export failed')),
        parseAndValidateBackupJson: jest
          .fn()
          .mockReturnValueOnce({ ok: false, error: 'Corrupt backup JSON' })
          .mockReturnValueOnce({
            ok: true,
            preview: {
              celebrationsCount: 1,
              profilesCount: 0,
              giftHistoryCount: 0,
              ignoredEventsCount: 0,
            },
          }),
        restoreBackupData: jest
          .fn()
          .mockResolvedValue({ ok: false, error: 'Restore write failed' }),
        createCelebrationEvent: jest
          .fn()
          .mockRejectedValueOnce(new Error('Quick add network drop')),
        createCelebrationEventsBatch: jest.fn().mockResolvedValue({
          ok: false,
          error: 'Batch quota exceeded',
          importedCount: 0,
          failedCount: 3,
          createdCelebrations: [],
          results: [
            { ok: false, error: 'Row 1 failed' },
            { ok: false, error: 'Row 2 failed' },
            { ok: false, error: 'Row 3 failed' },
          ],
        }),
        unsnoozeEvent: jest.fn().mockRejectedValue(new Error('Unsnooze storage error')),
        updateGiftHistoryRecord: jest
          .fn()
          .mockRejectedValue(new Error('Gift tracker write failed')),
        saveRecipientProfile: jest
          .fn()
          .mockRejectedValue(new Error('Profile save failed for alice@example.com')),
      });
      (global as any).AutoGifterStorage = mockStorage;

      // Make upload tab APIs fail
      env.chrome.tabs = {
        query: jest.fn().mockRejectedValue(new Error('tabs.query boom')),
        create: jest.fn().mockRejectedValue(new Error('tabs.create boom')),
        getCurrent: jest.fn().mockRejectedValue(new Error('tabs.getCurrent boom')),
      };

      (global as any).YearlyImportParser = require('../../extension/popup/importParser.js');
      const nameInput = env.document.createElement('input');
      nameInput.id = 'quickAddNameInput';
      const monthSelect = env.document.createElement('select');
      monthSelect.id = 'quickAddMonthSelect';
      const daySelect = env.document.createElement('select');
      daySelect.id = 'quickAddDaySelect';
      const repeatCheckbox = env.document.createElement('input');
      repeatCheckbox.id = 'quickAddRepeatCheckbox';
      repeatCheckbox.type = 'checkbox';
      repeatCheckbox.checked = true;
      const quickFeedback = env.document.createElement('div');
      quickFeedback.id = 'quickAddFeedback';
      env.document.body.appendChild(nameInput);
      env.document.body.appendChild(monthSelect);
      env.document.body.appendChild(daySelect);
      env.document.body.appendChild(repeatCheckbox);
      env.document.body.appendChild(quickFeedback);

      try {
        await popup.init();

        // 1. Backup export JSON, CSV, ICS
        await popup.handleExportBackupJson();
        await popup.handleExportBackupCsv();
        await popup.handleExportBackupIcs();

        // 2. Backup restore validation + confirm failure
        popup.handleRestoreBackupFileContent('not-json', 'bad.json');
        popup.handleRestoreBackupFileContent('{"version":1}', 'good.json');
        await popup.handleConfirmRestoreBackup();

        // 3. Quick add throw
        nameInput.value = 'Alice Secret';
        monthSelect.value = '6';
        daySelect.value = '15';
        const qaRes = await popup.handleQuickAddSubmit();
        expect(qaRes.ok).toBe(false);

        // 4. Bulk import (3 failed rows -> bounded to 1 Popup telemetry summary entry)
        popup.handleImportFileContent(
          'contacts.csv',
          'Name,Date,Occasion\nDana Secret,06/18,Birthday\nBob Secret,07/20,Birthday\nCara Secret,08/10,Anniversary'
        );
        const importRes = await popup.handleImportConfirm();
        expect(importRes.ok).toBe(false);
        expect(importRes.failedCount).toBe(3);

        // 5. Unsnooze failure
        await popup.handleUnsnoozeCelebration(sampleCelebration);

        // 6. Gift tracker update failure via status pill click
        let sentHistorySection = env.document.getElementById('sentHistorySection');
        if (!sentHistorySection) {
          sentHistorySection = env.document.createElement('div');
          sentHistorySection.id = 'sentHistorySection';
          env.document.body.appendChild(sentHistorySection);
        }
        let sentHistoryTitle = env.document.getElementById('sentHistoryTitle');
        if (!sentHistoryTitle) {
          sentHistoryTitle = env.document.createElement('div');
          sentHistoryTitle.id = 'sentHistoryTitle';
          sentHistorySection.appendChild(sentHistoryTitle);
        }
        let sentHistoryList = env.document.getElementById('sentHistoryList');
        if (!sentHistoryList) {
          sentHistoryList = env.document.createElement('div');
          sentHistoryList.id = 'sentHistoryList';
          sentHistorySection.appendChild(sentHistoryList);
        }
        popup.renderSentGiftsHistory([
          {
            id: 'hist-1',
            recipientName: 'Alice Secret',
            eventId: 'evt-tel-1',
            giftName: 'Roses',
            status: 'ordered',
            sentAt: '2026-06-01T12:00:00Z',
          },
        ]);
        const statusPill = sentHistoryList.querySelector('.gift-tracker-status-pill');
        expect(statusPill).toBeTruthy();
        if (statusPill) {
          statusPill.dispatchEvent(new MockEvent('click'));
          await new Promise((r) => setTimeout(r, 15));
        }

        // 7. Recipient profile save failure via relationship select
        const profileContainer = env.document.createElement('div');
        const profileCard = popup.renderCelebrationCard(
          {
            id: 'evt-profile-1',
            recipientName: 'Elena Profile',
            rawTitle: "Elena Profile's Birthday",
            celebrationType: 'birthday',
            daysUntil: 5,
          },
          profileContainer
        );
        expandCard(profileCard);
        const relSelect = profileContainer.querySelector('.popup-relationship-select');
        expect(relSelect).toBeTruthy();
        if (relSelect) {
          relSelect.value = 'family';
          relSelect.dispatchEvent(new MockEvent('change'));
          await new Promise((r) => setTimeout(r, 15));
        }

        // 8. Upload tab helper failures
        await popup.detectPopupViewMode();
        await popup.openUploadTab('import-csv');

        await Telemetry.flush();
        const logs = await Telemetry.getStoredLogs();
        const popupErrors = logs.filter((e: any) => e.component === 'Popup');
        const actions = popupErrors.map((e: any) => e.meta && e.meta.action);

        expect(actions).toContain('exportBackupJson');
        expect(actions).toContain('exportBackupCsv');
        expect(actions).toContain('exportBackupIcs');
        expect(actions).toContain('validateBackupRestore');
        expect(actions).toContain('restoreBackup');
        expect(actions).toContain('quickAddCelebration');
        expect(actions).toContain('bulkImportCelebrations');
        expect(actions).toContain('unsnoozeCelebration');
        expect(actions).toContain('updateGiftTracker');
        expect(actions).toContain('saveRecipientProfile');
        expect(actions).toContain('detectPopupViewMode');
        expect(actions).toContain('openUploadTab');

        // Verify bulk import logged exactly 1 bounded summary entry (not 3 per-row entries)
        const bulkLogs = popupErrors.filter(
          (e: any) => e.meta && e.meta.action === 'bulkImportCelebrations'
        );
        expect(bulkLogs).toHaveLength(1);
        expect(bulkLogs[0].meta).toEqual(
          expect.objectContaining({
            totalRows: 3,
            importedCount: 0,
            failedCount: 3,
          })
        );

        // Verify PII redaction across all recorded entries
        const serialized = JSON.stringify(popupErrors);
        expect(serialized).not.toContain('alice@example.com');
        expect(serialized).not.toContain('Alice Secret');
        expect(serialized).not.toContain('Loves tulips');
      } finally {
        delete (global as any).AutoGifterTelemetry;
        delete (global as any).AutoGifterStorage;
        warnSpy.mockRestore();
        errSpy.mockRestore();
      }
    });

    it('surfaces visible popup error feedback and logs telemetry when delete undo, edit undo, or custom undo throws', async () => {
      const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const Telemetry = require('../../extension/core/telemetry.js');
      (global as any).AutoGifterTelemetry = Telemetry;
      await Telemetry.clearStoredLogs();

      const realStorage = require('../../extension/storage.js');
      const targetCelebration = {
        id: 'evt-undo-err-1',
        calendarId: 'primary',
        rawTitle: "Maya's Birthday",
        recipientName: 'Maya',
        celebrationType: 'birthday',
        occasionCategory: 'everyday',
        date: '2026-06-20',
        daysUntil: 6,
        isAllDay: true,
        isReadOnly: false,
      };

      const mockStorage = Object.assign({}, realStorage, {
        getSettings: jest.fn().mockResolvedValue({}),
        getCachedCelebrations: jest.fn().mockReturnValue([targetCelebration]),
        getCachedCelebrationsAsync: jest.fn().mockResolvedValue([targetCelebration]),
        saveCachedCelebrations: jest.fn().mockResolvedValue(undefined),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        getSnoozedEvents: jest.fn().mockResolvedValue({}),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({ remaining: {} }),
        listRecipientProfiles: jest.fn().mockResolvedValue({}),
        listEnrichmentSnapshots: jest.fn().mockResolvedValue([]),
        loadCelebrations: jest.fn().mockResolvedValue({ celebrations: [targetCelebration] }),
        deleteCelebrationEvent: jest
          .fn()
          .mockResolvedValueOnce({ ok: false, error: 'Delete API 500' })
          .mockResolvedValueOnce({
            ok: true,
            eventId: targetCelebration.id,
            targetEventId: targetCelebration.id,
            calendarId: 'primary',
            isRecurring: false,
            undoSnapshot: { kind: 'delete', eventId: targetCelebration.id },
          }),
        restoreDeletedCelebrationEvent: jest
          .fn()
          .mockResolvedValueOnce({ ok: false, error: 'Calendar write permission expired' }),
        updateCelebrationEvent: jest
          .fn()
          .mockResolvedValueOnce({ ok: false, error: 'Edit API 500' })
          .mockResolvedValueOnce({
            ok: true,
            eventId: targetCelebration.id,
            targetEventId: targetCelebration.id,
            celebration: Object.assign({}, targetCelebration, { recipientName: 'Maya Updated' }),
            undoSnapshot: { kind: 'edit', eventId: targetCelebration.id },
          })
          .mockResolvedValueOnce({
            ok: true,
            eventId: targetCelebration.id,
            targetEventId: targetCelebration.id,
            celebration: Object.assign({}, targetCelebration, { recipientName: 'Maya Throw' }),
            undoSnapshot: { kind: 'edit', eventId: targetCelebration.id },
          }),
        undoCelebrationEdit: jest
          .fn()
          .mockResolvedValueOnce({ ok: false, error: 'Revert PATCH failed' })
          .mockRejectedValueOnce(new Error('Unexpected revert crash')),
      });
      (global as any).AutoGifterStorage = mockStorage;

      const syncFeedback = env.document.createElement('div');
      syncFeedback.id = 'syncFeedback';
      syncFeedback.className = 'sync-feedback hidden';
      env.document.body.appendChild(syncFeedback);

      try {
        await popup.init();

        // 1. Inline edit failure (!updateRes.ok) -> logs editCelebration
        popup.setExpandedCelebrationId(targetCelebration.id);
        popup.renderCelebrationsPage();
        const editBtn1 = env.document.querySelector('[data-action="edit-event"]')!;
        editBtn1.dispatchEvent(new MockEvent('click'));
        const editForm1 = env.document.querySelector('.inline-edit-form')!;
        editForm1.dispatchEvent(new MockEvent('submit'));
        await new Promise((r) => setTimeout(r, 20));

        // 2. Inline edit success -> Undo fails with !revertRes.ok -> visible error banner + undoEditCelebration telemetry
        editForm1.dispatchEvent(new MockEvent('submit'));
        await new Promise((r) => setTimeout(r, 20));
        await popup.handleUndoDismiss();

        expect(syncFeedback.classList.contains('hidden')).toBe(false);
        expect(syncFeedback.classList.contains('error')).toBe(true);
        expect(syncFeedback.textContent).toContain('Undo failed');
        expect(syncFeedback.textContent).toContain('Revert PATCH failed');

        // 3. Inline edit success -> Undo rejects/throws -> visible error banner + undoAction telemetry
        popup.setExpandedCelebrationId(targetCelebration.id);
        popup.renderCelebrationsPage();
        const editBtn2 = env.document.querySelector('[data-action="edit-event"]')!;
        editBtn2.dispatchEvent(new MockEvent('click'));
        const editForm2 = env.document.querySelector('.inline-edit-form')!;
        editForm2.dispatchEvent(new MockEvent('submit'));
        await new Promise((r) => setTimeout(r, 20));
        await popup.handleUndoDismiss();

        expect(syncFeedback.classList.contains('hidden')).toBe(false);
        expect(syncFeedback.classList.contains('error')).toBe(true);
        expect(syncFeedback.textContent).toContain('Unexpected revert crash');

        // 4. Inline delete failure (!delRes.ok) -> logs deleteCelebration
        popup.setExpandedCelebrationId(targetCelebration.id);
        popup.renderCelebrationsPage();
        const delBtn1 = env.document.querySelector('[data-action="delete-event"]')!;
        delBtn1.dispatchEvent(new MockEvent('click'));
        const confirmDel1 = env.document.querySelector('[data-action="confirm-delete"]')!;
        confirmDel1.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));

        // 5. Inline delete success -> Undo fails with !restoreRes.ok -> visible error banner + undoDeleteCelebration telemetry
        confirmDel1.dispatchEvent(new MockEvent('click'));
        await new Promise((r) => setTimeout(r, 20));
        await popup.handleUndoDismiss();

        expect(syncFeedback.classList.contains('hidden')).toBe(false);
        expect(syncFeedback.classList.contains('error')).toBe(true);
        expect(syncFeedback.textContent).toContain('Undo failed');
        expect(syncFeedback.textContent).toContain('Calendar write permission expired');

        await Telemetry.flush();
        const logs = await Telemetry.getStoredLogs();
        const popupActions = logs
          .filter((e: any) => e.component === 'Popup')
          .map((e: any) => e.meta && e.meta.action);

        expect(popupActions).toContain('editCelebration');
        expect(popupActions).toContain('undoEditCelebration');
        expect(popupActions).toContain('undoAction');
        expect(popupActions).toContain('deleteCelebration');
        expect(popupActions).toContain('undoDeleteCelebration');
      } finally {
        delete (global as any).AutoGifterTelemetry;
        delete (global as any).AutoGifterStorage;
        errSpy.mockRestore();
      }
    });
  });

  describe('Sent Gifts History debouncing, chip reuse, pagination, and render-signature deduplication', () => {
    function mountSentHistoryPerfDom() {
      const section = env.document.createElement('div');
      section.id = 'sentHistorySection';
      section.className = 'sent-history-section hidden';

      const toggle = env.document.createElement('button');
      toggle.id = 'sentHistoryToggle';
      toggle.setAttribute('aria-expanded', 'false');

      const title = env.document.createElement('span');
      title.id = 'sentHistoryTitle';
      title.textContent = 'Sent Gifts History (0)';

      const chevron = env.document.createElement('span');
      chevron.id = 'sentHistoryChevron';

      toggle.appendChild(title);
      toggle.appendChild(chevron);

      const list = env.document.createElement('div');
      list.id = 'sentHistoryList';
      list.className = 'sent-history-list';

      section.appendChild(toggle);
      section.appendChild(list);
      env.document.body.appendChild(section);
      return { section, toggle, title, list };
    }

    function createSyntheticGiftHistory(count: number) {
      const statuses = ['ordered', 'shipped', 'delivered', 'thanked'];
      return Array.from({ length: count }, (_, i) => ({
        id: `perf-gift-${i}`,
        eventId: `perf-evt-${i}`,
        recipientName: i === count - 1 ? 'Alexanders' : `Recipient ${String(i).padStart(3, '0')}`,
        giftName: i % 2 === 0 ? 'Spring Bouquet' : 'Birthday Roses',
        brand: 'FloristOne',
        celebrationType: 'birthday',
        eventDate: '2026-03-15',
        status: statuses[i % statuses.length],
        thankYouNote: i === count - 1 ? 'Loved the bright lilies!' : `Thank you note ${i}`,
      }));
    }

    afterEach(() => {
      jest.useRealTimers();
      const searchInput = env.document.querySelector('#sentHistorySearch') as any;
      if (searchInput) {
        searchInput.value = '';
        searchInput.dispatchEvent(new MockEvent('input'));
      }
      const allChip = env.document.querySelector('[data-status-filter="all"]');
      if (allChip) {
        allChip.dispatchEvent(new MockEvent('click'));
      }
    });

    it('debounces 10 rapid keystrokes in #sentHistorySearch into 1 render after 120ms and renders immediately when cleared', async () => {
      const { list } = mountSentHistoryPerfDom();
      const history = createSyntheticGiftHistory(25);
      await new Promise<void>((resolve) => {
        env.chrome.storage.local.set({ autogifter_gift_history: history }, () => resolve());
      });
      await popup.refreshGiftHistory();

      const searchInput = list.querySelector('#sentHistorySearch') as any;
      const cardsEl = list.querySelector('#sentHistoryCards')!;
      expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(10);

      let cardsAppendCalls = 0;
      const origAppend = cardsEl.appendChild.bind(cardsEl);
      cardsEl.appendChild = ((node: any) => {
        cardsAppendCalls += 1;
        return origAppend(node);
      }) as any;

      jest.useFakeTimers();
      try {
        const query = 'Alexanders';
        for (let i = 1; i <= query.length; i += 1) {
          searchInput.value = query.slice(0, i);
          searchInput.dispatchEvent(new MockEvent('input'));
          jest.advanceTimersByTime(10);
        }
        // Still within the 120ms debounce window after the last keystroke
        expect(cardsAppendCalls).toBe(0);
        expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(10);

        jest.advanceTimersByTime(109);
        expect(cardsAppendCalls).toBe(0);

        jest.advanceTimersByTime(1);
        expect(cardsAppendCalls).toBe(1);
        expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(1);
        expect(cardsEl.querySelector('.gift-tracker-recipient')?.textContent).toBe('Alexanders');

        // Start another debounced query, then clear to '' -> immediate render and pending timer cancelled
        searchInput.value = 'Recipient 001';
        searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(50);
        expect(cardsAppendCalls).toBe(1);

        searchInput.value = '';
        searchInput.dispatchEvent(new MockEvent('input'));
        expect(cardsAppendCalls).toBe(2);
        expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(10);

        // Advancing past 120ms must not fire the cancelled query
        jest.advanceTimersByTime(200);
        expect(cardsAppendCalls).toBe(2);
        expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(10);
      } finally {
        jest.useRealTimers();
      }
    });

    it('preserves identical filter chip DOM node references across search queries, filter clicks, and history updates', async () => {
      const { list } = mountSentHistoryPerfDom();
      const history = createSyntheticGiftHistory(12);
      await new Promise<void>((resolve) => {
        env.chrome.storage.local.set({ autogifter_gift_history: history }, () => resolve());
      });
      await popup.refreshGiftHistory();

      const chipsBefore = list.querySelectorAll('.gift-tracker-filter-chip');
      expect(chipsBefore).toHaveLength(5);

      // Click status filter chip
      const shippedChip = chipsBefore.find(
        (c: any) => c.getAttribute('data-status-filter') === 'shipped'
      )!;
      shippedChip.dispatchEvent(new MockEvent('click'));

      const chipsAfterFilter = list.querySelectorAll('.gift-tracker-filter-chip');
      expect(chipsAfterFilter).toHaveLength(5);
      for (let i = 0; i < 5; i += 1) {
        expect(chipsAfterFilter[i] === chipsBefore[i]).toBe(true);
      }
      expect(shippedChip.classList.contains('active')).toBe(true);
      expect(shippedChip.getAttribute('aria-pressed')).toBe('true');

      // Search and clear
      jest.useFakeTimers();
      try {
        const searchInput = list.querySelector('#sentHistorySearch') as any;
        searchInput.value = 'Recipient';
        searchInput.dispatchEvent(new MockEvent('input'));
        jest.advanceTimersByTime(120);

        const chipsAfterSearch = list.querySelectorAll('.gift-tracker-filter-chip');
        for (let i = 0; i < 5; i += 1) {
          expect(chipsAfterSearch[i] === chipsBefore[i]).toBe(true);
        }

        // Direct renderSentGiftsHistory with updated counts preserves chip nodes and updates text in place
        const updatedHistory = history.concat([
          {
            id: 'perf-gift-extra',
            eventId: 'perf-evt-extra',
            recipientName: 'New Recipient',
            giftName: 'Orchid',
            brand: 'FloristOne',
            celebrationType: 'birthday',
            eventDate: '2026-04-01',
            status: 'shipped',
            thankYouNote: '',
          },
        ]);
        popup.renderSentGiftsHistory(updatedHistory);
        const chipsAfterUpdate = list.querySelectorAll('.gift-tracker-filter-chip');
        for (let i = 0; i < 5; i += 1) {
          expect(chipsAfterUpdate[i] === chipsBefore[i]).toBe(true);
        }
        expect(chipsAfterUpdate[0].textContent).toBe('All (13)');
        expect(shippedChip.textContent).toBe('Shipped (4)');
      } finally {
        jest.useRealTimers();
      }
    });

    it('paginates 100 stored gifts into pages of 10 via a single DocumentFragment and appends next pages on Show more', async () => {
      const { list } = mountSentHistoryPerfDom();
      const history = createSyntheticGiftHistory(100);
      await new Promise<void>((resolve) => {
        env.chrome.storage.local.set({ autogifter_gift_history: history }, () => resolve());
      });
      await popup.refreshGiftHistory();

      const cardsEl = list.querySelector('#sentHistoryCards')!;
      const loadMoreContainer = list.querySelector('#sentHistoryLoadMoreContainer')!;
      const loadMoreBtn = list.querySelector('#sentHistoryLoadMoreBtn')!;

      expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(10);
      expect(loadMoreContainer.classList.contains('hidden')).toBe(false);
      expect(loadMoreBtn.textContent).toContain('Show more');
      expect(loadMoreBtn.textContent).toContain('90');

      let appendCalls = 0;
      const origAppend = cardsEl.appendChild.bind(cardsEl);
      cardsEl.appendChild = ((node: any) => {
        appendCalls += 1;
        return origAppend(node);
      }) as any;

      // Click Show more -> 20 cards inserted in 1 DocumentFragment append
      loadMoreBtn.dispatchEvent(new MockEvent('click'));
      expect(appendCalls).toBe(1);
      expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(20);
      expect(loadMoreBtn.textContent).toContain('80');

      // Filter to 'ordered' (25 matching items) -> resets visible limit back to 10
      const orderedChip = list.querySelector('[data-status-filter="ordered"]')!;
      orderedChip.dispatchEvent(new MockEvent('click'));
      expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(10);
      expect(loadMoreBtn.textContent).toContain('15');

      // Click Show more while filtered -> preserves 'ordered' filter and shows 20, then 25 and hides button
      loadMoreBtn.dispatchEvent(new MockEvent('click'));
      expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(20);
      expect(orderedChip.classList.contains('active')).toBe(true);

      loadMoreBtn.dispatchEvent(new MockEvent('click'));
      expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(25);
      expect(loadMoreContainer.classList.contains('hidden')).toBe(true);
    });

    it('skips duplicate card DOM reconstruction when chrome.storage.onChanged fires with identical history after persistGiftTrackerUpdate', async () => {
      const { list } = mountSentHistoryPerfDom();
      const history = createSyntheticGiftHistory(15);
      await new Promise<void>((resolve) => {
        env.chrome.storage.local.set({ autogifter_gift_history: history }, () => resolve());
      });
      await popup.refreshGiftHistory();

      const cardsEl = list.querySelector('#sentHistoryCards')!;
      let cardAppendCount = 0;
      const origAppend = cardsEl.appendChild.bind(cardsEl);
      cardsEl.appendChild = ((node: any) => {
        cardAppendCount += 1;
        return origAppend(node);
      }) as any;

      // Trigger persistGiftTrackerUpdate via status pill click on first card
      const firstCard = cardsEl.querySelector('[data-gift-key="perf-gift-0"]')!;
      const pill = firstCard.querySelector('.gift-tracker-status-pill')!;
      pill.dispatchEvent(new MockEvent('click'));
      await new Promise((r) => setTimeout(r, 30));

      // Storage update + refreshGiftHistory + chrome.storage.onChanged should only rebuild cards once
      expect(cardAppendCount).toBe(1);

      // Firing chrome.storage.onChanged again with identical history data skips card DOM construction
      const storedAfter = await storage.getCelebrationHistory();
      const clonedIdentical = storedAfter.map((item: any) => ({ ...item }));
      env.chrome.storage.onChanged._listeners.forEach((listener: any) => {
        listener(
          {
            autogifter_gift_history: {
              oldValue: storedAfter,
              newValue: clonedIdentical,
            },
          },
          'local'
        );
      });
      expect(cardAppendCount).toBe(1);
    });

    it('micro-benchmark: 100 synthetic gift records and 10-character typing achieves >=80% reduction in DOM node creations and live insertions', async () => {
      const { list } = mountSentHistoryPerfDom();
      const history = Array.from({ length: 100 }, (_, i) => ({
        id: `bench-gift-${i}`,
        eventId: `bench-evt-${i}`,
        recipientName:
          i === 99 ? 'Recipient 099 Special' : `Recipient ${String(i).padStart(3, '0')}`,
        giftName: i % 2 === 0 ? 'Spring Bouquet' : 'Birthday Roses',
        brand: 'FloristOne',
        celebrationType: 'birthday',
        eventDate: '2026-03-15',
        status: ['ordered', 'shipped', 'delivered', 'thanked'][i % 4],
        thankYouNote: `Note ${i}`,
      }));

      await new Promise<void>((resolve) => {
        env.chrome.storage.local.set({ autogifter_gift_history: history }, () => resolve());
      });
      await popup.refreshGiftHistory();

      const searchInput = list.querySelector('#sentHistorySearch') as any;
      const cardsEl = list.querySelector('#sentHistoryCards')!;
      expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(10);

      let createElementCalls = 0;
      let cardsAppendChildCalls = 0;
      const origCreate = env.document.createElement.bind(env.document);
      const createSpy = jest
        .spyOn(env.document, 'createElement')
        .mockImplementation((tag: string) => {
          createElementCalls += 1;
          return origCreate(tag);
        });
      const origAppend = cardsEl.appendChild.bind(cardsEl);
      cardsEl.appendChild = ((node: any) => {
        cardsAppendChildCalls += 1;
        return origAppend(node);
      }) as any;

      jest.useFakeTimers();
      try {
        // Baseline (un-debounced, unpaginated, unbatched): 17,050 createElement calls, 1,000 cardsEl.appendChild calls
        const BASELINE_CREATE_ELEMENT_CALLS = 17050;
        const BASELINE_APPEND_CHILD_CALLS = 1000;

        const query = 'Recipient '; // 10 characters matching all 100 items
        const t0 = performance.now();
        for (let i = 1; i <= query.length; i += 1) {
          searchInput.value = query.slice(0, i);
          searchInput.dispatchEvent(new MockEvent('input'));
          jest.advanceTimersByTime(10);
        }
        jest.advanceTimersByTime(120);
        const wallClockMs = performance.now() - t0;

        const createReduction = 1 - createElementCalls / BASELINE_CREATE_ELEMENT_CALLS;
        const appendReduction = 1 - cardsAppendChildCalls / BASELINE_APPEND_CHILD_CALLS;

        expect(createElementCalls).toBeLessThanOrEqual(250);
        expect(cardsAppendChildCalls).toBe(1);
        expect(createReduction).toBeGreaterThanOrEqual(0.8);
        expect(appendReduction).toBeGreaterThanOrEqual(0.8);
        expect(wallClockMs).toBeLessThan(500);
        expect(cardsEl.querySelectorAll('.sent-history-item')).toHaveLength(10);
      } finally {
        createSpy.mockRestore();
        jest.useRealTimers();
      }
    });
  });
});
