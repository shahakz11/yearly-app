import { setupMockEnvironment, MockEvent } from './helpers/domMock';

describe('Chrome Desktop Alerts, Quiet Hours & Daily/Weekly Digest', () => {
  let env: ReturnType<typeof setupMockEnvironment>;

  beforeEach(() => {
    jest.resetModules();
    env = setupMockEnvironment();
  });

  afterEach(() => {
    delete (global as any).AutoGifterStorage;
    delete (global as any).AutoGifterCore;
    jest.restoreAllMocks();
  });

  describe('Storage settings persistence & normalization (extension/storage.js)', () => {
    it('returns safe defaults and normalizes desktop alert, digest, and quiet hours settings', async () => {
      const storage = require('../../extension/storage.js');
      const defaults = await storage.getSettings();
      expect(defaults.desktopNotificationsEnabled).toBe(false);
      expect(defaults.digestCadence).toBe('off');
      expect(defaults.digestHour).toBe(9);
      expect(defaults.quietHoursEnabled).toBe(false);
      expect(defaults.quietHoursStart).toBe(22);
      expect(defaults.quietHoursEnd).toBe(8);

      await storage.saveSettings({
        desktopNotificationsEnabled: true,
        digestCadence: 'WEEKLY',
        digestHour: 7,
        quietHoursEnabled: true,
        quietHoursStart: 21,
        quietHoursEnd: 7,
      });

      const saved = await storage.getSettings();
      expect(saved.desktopNotificationsEnabled).toBe(true);
      expect(saved.digestCadence).toBe('weekly');
      expect(saved.digestHour).toBe(7);
      expect(saved.quietHoursEnabled).toBe(true);
      expect(saved.quietHoursStart).toBe(21);
      expect(saved.quietHoursEnd).toBe(7);

      // Invalid values fall back to safe defaults
      await storage.saveSettings({
        digestCadence: 'hourly',
        digestHour: 99,
        quietHoursStart: -5,
        quietHoursEnd: 'bad',
      });
      const sanitized = await storage.getSettings();
      expect(sanitized.digestCadence).toBe('off');
      expect(sanitized.digestHour).toBe(9);
      expect(sanitized.quietHoursStart).toBe(22);
      expect(sanitized.quietHoursEnd).toBe(8);
    });
  });

  describe('Background quiet hours, digest grouping, snooze wake, dedup & actions', () => {
    let bg: any;
    let mockStorage: any;

    function loadBackground(storageOverride?: any) {
      jest.resetModules();
      delete (global as any).AutoGifterStorage;
      (global as any).AutoGifterStorage = storageOverride || mockStorage;
      return require('../../extension/background.js');
    }

    beforeEach(() => {
      env.chrome.permissions._grantedPermissions.add('notifications');
      mockStorage = {
        getSettings: jest.fn().mockResolvedValue({
          remindersMuted: false,
          showBadge: true,
          desktopNotificationsEnabled: true,
          digestCadence: 'daily',
          digestHour: 9,
          quietHoursEnabled: true,
          quietHoursStart: 22,
          quietHoursEnd: 8,
        }),
        getCelebrationHistory: jest.fn().mockResolvedValue([]),
        getIgnoredEvents: jest.fn().mockResolvedValue([]),
        getSnoozedEvents: jest.fn().mockResolvedValue({}),
        clearExpiredSnoozes: jest.fn().mockResolvedValue({
          clearedKeys: [],
          clearedRecords: [],
          remaining: {},
        }),
        snoozeEvent: jest
          .fn()
          .mockResolvedValue({ eventKey: 'ev-1', wakeAt: Date.now() + 86400000 }),
        getCachedCelebrationsAsync: jest.fn().mockResolvedValue([]),
      };
      bg = loadBackground();
    });

    it('detects overnight and same-day quiet hours accurately', () => {
      const overnight = { quietHoursEnabled: true, quietHoursStart: 22, quietHoursEnd: 8 };
      expect(bg.isWithinQuietHours(overnight, new Date(2027, 4, 10, 23, 15))).toBe(true);
      expect(bg.isWithinQuietHours(overnight, new Date(2027, 4, 11, 6, 30))).toBe(true);
      expect(bg.isWithinQuietHours(overnight, new Date(2027, 4, 11, 8, 0))).toBe(false);
      expect(bg.isWithinQuietHours(overnight, new Date(2027, 4, 11, 14, 0))).toBe(false);

      const sameDay = { quietHoursEnabled: true, quietHoursStart: 13, quietHoursEnd: 15 };
      expect(bg.isWithinQuietHours(sameDay, new Date(2027, 4, 10, 14, 0))).toBe(true);
      expect(bg.isWithinQuietHours(sameDay, new Date(2027, 4, 10, 15, 0))).toBe(false);

      expect(
        bg.isWithinQuietHours(
          { quietHoursEnabled: false, quietHoursStart: 22, quietHoursEnd: 8 },
          new Date(2027, 4, 10, 23, 0)
        )
      ).toBe(false);
      expect(
        bg.isWithinQuietHours(
          { quietHoursEnabled: true, quietHoursStart: 8, quietHoursEnd: 8 },
          new Date(2027, 4, 10, 8, 0)
        )
      ).toBe(false);
    });

    it('fires a desktop notification with Open Yearly and Snooze 1 day buttons when a snooze wakes up (without leaking notes)', async () => {
      const daytimeMs = new Date(2027, 4, 10, 11, 0, 0).getTime();
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        {
          id: 'ev-sarah',
          calendarId: 'primary',
          title: "Sarah's Birthday",
          recipientName: 'Sarah',
          celebrationType: 'birthday',
          daysUntil: 2,
          description: 'PRIVATE SECRET NOTE: surprise ring size 6',
        },
      ];
      mockStorage.clearExpiredSnoozes.mockResolvedValueOnce({
        clearedKeys: ['primary::ev-sarah'],
        clearedRecords: [
          {
            eventKey: 'primary::ev-sarah',
            eventId: 'ev-sarah',
            recipientName: 'Sarah',
            date: '2027-05-12',
            alarmName: 'yearly_snooze_wake_ev_sarah',
          },
        ],
        remaining: {},
      });

      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_sarah', mockStorage, daytimeMs);

      expect(env.chrome.notifications._created).toHaveLength(1);
      const created = env.chrome.notifications._created[0];
      expect(created.options.title).toContain("Sarah's Birthday");
      expect(created.options.message).toContain('in 2 days');
      expect(created.options.message).not.toContain('PRIVATE SECRET NOTE');
      expect(created.options.buttons).toEqual([
        { title: 'Open Yearly' },
        { title: 'Snooze 1 day' },
      ]);
    });

    it('deduplicates notifications by event ID and local date across repeated triggers and worker restarts', async () => {
      const daytimeMs = new Date(2027, 4, 10, 11, 0, 0).getTime();
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'ev-dup', title: "Alex's Birthday", recipientName: 'Alex', daysUntil: 1 },
      ];
      mockStorage.clearExpiredSnoozes.mockResolvedValue({
        clearedKeys: ['ev-dup'],
        clearedRecords: [{ eventKey: 'ev-dup', eventId: 'ev-dup', recipientName: 'Alex' }],
        remaining: {},
      });

      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_dup', mockStorage, daytimeMs);
      expect(env.chrome.notifications._created).toHaveLength(1);

      // Simulate service worker restart by reloading background module
      bg = loadBackground();
      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_dup', mockStorage, daytimeMs + 60000);
      expect(env.chrome.notifications._created).toHaveLength(1);
    });

    it('defers alerts during quiet hours to quietHoursEnd and flushes once without duplicates', async () => {
      const quietNightMs = new Date(2027, 4, 10, 23, 30, 0).getTime();
      const morningEndMs = new Date(2027, 4, 11, 8, 0, 0).getTime();
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'ev-night', title: "Maya's Anniversary", recipientName: 'Maya', daysUntil: 3 },
      ];
      mockStorage.clearExpiredSnoozes.mockResolvedValueOnce({
        clearedKeys: ['ev-night'],
        clearedRecords: [{ eventKey: 'ev-night', eventId: 'ev-night', recipientName: 'Maya' }],
        remaining: {},
      });

      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_night', mockStorage, quietNightMs);

      // Should not fire during quiet hours
      expect(env.chrome.notifications._created).toHaveLength(0);
      expect(env.chrome.alarms._alarms[bg.QUIET_HOURS_WAKE_ALARM_NAME]).toBeDefined();
      expect(env.chrome.alarms._alarms[bg.QUIET_HOURS_WAKE_ALARM_NAME].when).toBe(morningEndMs);
      expect(env.chrome.storage._localMap[bg.DEFERRED_ALERTS_KEY]).toHaveLength(1);

      // Flush when quiet hours end
      const flushRes = await bg.flushDeferredAlerts(mockStorage, morningEndMs);
      expect(flushRes).toEqual({ ok: true, flushed: 1 });
      expect(env.chrome.notifications._created).toHaveLength(1);
      expect(env.chrome.notifications._created[0].options.title).toContain("Maya's Anniversary");

      // Second flush should not duplicate
      const secondFlush = await bg.flushDeferredAlerts(mockStorage, morningEndMs + 5000);
      expect(secondFlush).toEqual({ ok: true, flushed: 0 });
      expect(env.chrome.notifications._created).toHaveLength(1);
    });

    it('groups multiple upcoming celebrations into one digest notification and skips dismissed, sent, snoozed, and far events', async () => {
      const morningMs = new Date(2027, 4, 10, 9, 0, 0).getTime();
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        {
          id: 'e1',
          title: "Sarah's Birthday",
          recipientName: 'Sarah',
          daysUntil: 0,
          description: 'Secret note',
        },
        { id: 'e2', title: "Alex's Anniversary", recipientName: 'Alex', daysUntil: 2 },
        { id: 'e3', title: "Sam's Birthday", recipientName: 'Sam', daysUntil: 5 },
        { id: 'e4', title: "Pat's Birthday", recipientName: 'Pat', daysUntil: 7 },
        { id: 'e-far', title: 'Far Event', recipientName: 'Far', daysUntil: 12 },
        { id: 'e-sent', title: 'Sent Event', recipientName: 'Sent', daysUntil: 1, giftSent: true },
        {
          id: 'e-dismissed',
          title: 'Dismissed Event',
          recipientName: 'Dis',
          daysUntil: 1,
          dismissed: true,
        },
        { id: 'e-snoozed', title: 'Snoozed Event', recipientName: 'Snz', daysUntil: 1 },
      ];
      mockStorage.getSnoozedEvents.mockResolvedValueOnce({
        'e-snoozed': { eventKey: 'e-snoozed', wakeAt: morningMs + 3600000 },
      });

      const res = await bg.handleDigestAlarm(mockStorage, morningMs);
      expect(res.ok).toBe(true);
      expect(env.chrome.notifications._created).toHaveLength(1);
      const notif = env.chrome.notifications._created[0].options;
      expect(notif.title).toBe('Yearly Daily Digest: 4 upcoming celebrations');
      expect(notif.message).toContain("Sarah's Birthday (today)");
      expect(notif.message).toContain("Alex's Anniversary (in 2 days)");
      expect(notif.message).toContain("Sam's Birthday (in 5 days)");
      expect(notif.message).toContain('(+1 more)');
      expect(notif.message).not.toContain('Secret note');
      expect(notif.message).not.toContain('Sent Event');
      expect(notif.message).not.toContain('Dismissed Event');
      expect(notif.message).not.toContain('Snoozed Event');
    });

    it('skips digest notification when zero upcoming celebrations exist or when remindersMuted is true', async () => {
      const morningMs = new Date(2027, 4, 10, 9, 0, 0).getTime();
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'e-far', title: 'Later Birthday', daysUntil: 30 },
      ];
      const emptyRes = await bg.handleDigestAlarm(mockStorage, morningMs);
      expect(emptyRes).toEqual({ ok: true, skipped: true, reason: 'no_upcoming_celebrations' });
      expect(env.chrome.notifications._created).toHaveLength(0);

      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'e-today', title: 'Today Birthday', daysUntil: 0 },
      ];
      mockStorage.getSettings.mockResolvedValueOnce({
        remindersMuted: true,
        desktopNotificationsEnabled: true,
        digestCadence: 'daily',
        digestHour: 9,
      });
      const mutedRes = await bg.handleDigestAlarm(mockStorage, morningMs);
      expect(mutedRes).toEqual({ ok: false, skipped: true, reason: 'digest_disabled' });
      expect(env.chrome.notifications._created).toHaveLength(0);
    });

    it('schedules daily and weekly digest alarms and clears when cadence is off', async () => {
      const refMs = new Date(2027, 4, 10, 8, 0, 0).getTime(); // Monday 8:00 AM
      const dailyRes = await bg.syncDigestAlarm(
        mockStorage,
        {
          remindersMuted: false,
          desktopNotificationsEnabled: true,
          digestCadence: 'daily',
          digestHour: 9,
        },
        refMs
      );
      expect(dailyRes.scheduled).toBe(true);
      expect(dailyRes.periodInMinutes).toBe(1440);
      expect(env.chrome.alarms._alarms[bg.DIGEST_ALARM_NAME].periodInMinutes).toBe(1440);

      const weeklyRes = await bg.syncDigestAlarm(
        mockStorage,
        {
          remindersMuted: false,
          desktopNotificationsEnabled: true,
          digestCadence: 'weekly',
          digestHour: 9,
        },
        refMs
      );
      expect(weeklyRes.scheduled).toBe(true);
      expect(weeklyRes.periodInMinutes).toBe(10080);
      expect(env.chrome.alarms._alarms[bg.DIGEST_ALARM_NAME].periodInMinutes).toBe(10080);

      const offRes = await bg.syncDigestAlarm(
        mockStorage,
        {
          remindersMuted: false,
          desktopNotificationsEnabled: true,
          digestCadence: 'off',
          digestHour: 9,
        },
        refMs
      );
      expect(offRes.scheduled).toBe(false);
      expect(env.chrome.alarms._alarms[bg.DIGEST_ALARM_NAME]).toBeUndefined();
    });

    it('handles notification click and Snooze 1 day button action', async () => {
      const daytimeMs = new Date(2027, 4, 10, 11, 0, 0).getTime();
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        {
          id: 'ev-btn',
          calendarId: 'primary',
          title: "Jordan's Birthday",
          recipientName: 'Jordan',
          daysUntil: 1,
        },
      ];
      mockStorage.clearExpiredSnoozes.mockResolvedValueOnce({
        clearedKeys: ['primary::ev-btn'],
        clearedRecords: [
          { eventKey: 'primary::ev-btn', eventId: 'ev-btn', recipientName: 'Jordan' },
        ],
        remaining: {},
      });

      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_ev_btn', mockStorage, daytimeMs);
      const notifId = env.chrome.notifications._created[0].id;

      // Button 1: Snooze 1 day
      const snoozeAction = await bg.handleNotificationButtonClicked(notifId, 1, mockStorage);
      expect(snoozeAction).toEqual({ ok: true, action: 'snoozed_1_day' });
      expect(mockStorage.snoozeEvent).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'ev-btn', recipientName: 'Jordan' }),
        'tomorrow'
      );
      expect(env.chrome.notifications._cleared).toContain(notifId);

      // Click notification -> opens Google Calendar fallback when action.openPopup is unavailable
      env.chrome.tabs._mockTabs = [];
      const clickRes = await bg.handleNotificationClicked('yearly_alert_digest_1');
      expect(clickRes).toEqual({ ok: true, target: 'calendar' });
      expect(env.openedUrls).toContain('https://calendar.google.com/');
    });

    it('covers runtime message handlers, alarm listeners, notification listeners, and edge branches in background.js', async () => {
      // 1. SEND_TEST_DESKTOP_ALERT message (granted vs denied)
      const testGrantedResp = await new Promise((resolve) => {
        env.chrome.runtime.onMessage._trigger({ action: 'SEND_TEST_DESKTOP_ALERT' }, {}, resolve);
      });
      expect(testGrantedResp).toMatchObject({ ok: true });
      expect(env.chrome.notifications._created.length).toBeGreaterThanOrEqual(1);

      env.chrome.permissions._grantedPermissions.clear();
      const testDeniedResp = await new Promise((resolve) => {
        env.chrome.runtime.onMessage._trigger({ action: 'SEND_TEST_DESKTOP_ALERT' }, {}, resolve);
      });
      expect(testDeniedResp).toEqual({
        ok: false,
        error: 'Notifications permission is not granted.',
      });
      env.chrome.permissions._grantedPermissions.add('notifications');

      // 2. SYNC_DIGEST_ALARM message
      const syncAlarmResp = await new Promise((resolve) => {
        env.chrome.runtime.onMessage._trigger(
          {
            action: 'SYNC_DIGEST_ALARM',
            settings: {
              remindersMuted: false,
              desktopNotificationsEnabled: true,
              digestCadence: 'daily',
              digestHour: 9,
            },
          },
          {},
          resolve
        );
      });
      expect(syncAlarmResp).toMatchObject({ ok: true, scheduled: true, periodInMinutes: 1440 });

      // 3. openPopup branch on notification click
      env.chrome.action.openPopup = jest.fn().mockResolvedValue(undefined);
      env.chrome.notifications.onClicked._trigger('yearly_alert_popup_1');
      await new Promise((r) => setTimeout(r, 10));
      expect(env.chrome.action.openPopup).toHaveBeenCalled();

      // 4. onButtonClicked button 0 (Open Yearly)
      env.chrome.notifications.onButtonClicked._trigger('yearly_alert_popup_2', 0);
      await new Promise((r) => setTimeout(r, 10));
      expect(env.chrome.action.openPopup).toHaveBeenCalledTimes(2);

      // 5. onAlarm routing for DIGEST_ALARM_NAME and QUIET_HOURS_WAKE_ALARM_NAME
      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'ev-alarm', recipientName: 'Taylor', celebrationType: 'birthday', daysUntil: 1 },
      ];
      env.chrome.alarms.onAlarm._trigger({ name: bg.DIGEST_ALARM_NAME });
      env.chrome.alarms.onAlarm._trigger({ name: bg.QUIET_HOURS_WAKE_ALARM_NAME });
      await new Promise((r) => setTimeout(r, 15));

      // 6. flushDeferredAlerts edge cases: empty queue, still within quiet hours, alerts disabled
      env.chrome.storage._localMap[bg.DEFERRED_ALERTS_KEY] = [];
      expect(
        await bg.flushDeferredAlerts(mockStorage, new Date(2027, 4, 10, 12, 0).getTime())
      ).toEqual({
        ok: true,
        flushed: 0,
      });

      env.chrome.storage._localMap[bg.DEFERRED_ALERTS_KEY] = [
        {
          type: 'snooze_wake',
          dedupKey: 'k1',
          notificationOptions: { type: 'basic', title: 'T', message: 'M' },
        },
      ];
      const stillQuiet = await bg.flushDeferredAlerts(
        mockStorage,
        new Date(2027, 4, 10, 23, 0).getTime()
      );
      expect(stillQuiet).toMatchObject({ ok: true, flushed: 0, deferred: true });

      mockStorage.getSettings.mockResolvedValueOnce({
        remindersMuted: true,
        desktopNotificationsEnabled: true,
      });
      const disabledFlush = await bg.flushDeferredAlerts(
        mockStorage,
        new Date(2027, 4, 11, 10, 0).getTime()
      );
      expect(disabledFlush).toMatchObject({ ok: true, flushed: 0, skipped: true });

      // 7. handleSnoozeWakeAlarm edge cases: empty clearedRecords, muted settings, dismissed event, clearedKeys fallback
      const daytimeMs = new Date(2027, 4, 12, 11, 0, 0).getTime();
      const beforeCount = env.chrome.notifications._created.length;
      mockStorage.clearExpiredSnoozes.mockResolvedValueOnce({
        clearedKeys: [],
        clearedRecords: [],
        remaining: {},
      });
      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_empty', mockStorage, daytimeMs);
      expect(env.chrome.notifications._created.length).toBe(beforeCount);

      mockStorage.clearExpiredSnoozes.mockResolvedValueOnce({
        clearedKeys: ['ev-muted'],
        remaining: {},
      });
      const defaultGetSettings = mockStorage.getSettings.getMockImplementation();
      mockStorage.getSettings.mockResolvedValue({
        remindersMuted: true,
        desktopNotificationsEnabled: true,
      });
      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_muted', mockStorage, daytimeMs);
      expect(env.chrome.notifications._created.length).toBe(beforeCount);
      mockStorage.getSettings.mockImplementation(defaultGetSettings);

      env.chrome.storage._localMap.autogifter_cached_celebrations = [
        { id: 'ev-dismissed', title: 'Dismissed', daysUntil: 1, dismissed: true },
      ];
      mockStorage.clearExpiredSnoozes.mockResolvedValueOnce({
        clearedKeys: ['ev-dismissed'],
        remaining: {},
      });
      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_dismissed', mockStorage, daytimeMs);
      expect(env.chrome.notifications._created.length).toBe(beforeCount);

      // Unmatched event falls back to recipientName-only title and generic snooze message
      mockStorage.clearExpiredSnoozes.mockResolvedValueOnce({
        clearedKeys: ['ev-unmatched'],
        clearedRecords: [{ eventKey: 'ev-unmatched', eventId: 'ev-unmatched' }],
        remaining: {},
      });
      await bg.handleSnoozeWakeAlarm('yearly_snooze_wake_unmatched', mockStorage, daytimeMs);
      expect(env.chrome.notifications._created.length).toBe(beforeCount + 1);
      expect(env.chrome.notifications._created[beforeCount].options.message).toBe(
        'Your snoozed celebration reminder is ready.'
      );

      // 8. Additional branch coverage for weekly past-Monday, invalid hour fallback, disabled & permission_denied dispatch, and negative days label
      expect(bg.isWithinQuietHours(null, new Date(2027, 4, 10, 23, 0))).toBe(false);
      expect(
        bg.isWithinQuietHours(
          { quietHoursEnabled: true, quietHoursStart: 22, quietHoursEnd: 22 },
          new Date(2027, 4, 10, 22, 0)
        )
      ).toBe(false);

      // Queueing same dedupKey twice during quiet hours does not duplicate queue entry
      env.chrome.storage._localMap[bg.DEFERRED_ALERTS_KEY] = [];
      const quietMs = new Date(2027, 4, 10, 23, 0).getTime();
      const quietSettings = {
        desktopNotificationsEnabled: true,
        remindersMuted: false,
        quietHoursEnabled: true,
        quietHoursStart: 22,
        quietHoursEnd: 8,
      };
      await bg.dispatchDesktopNotification(
        {
          type: 'snooze_wake',
          dedupKey: 'dup-q',
          notificationOptions: { type: 'basic', title: 'A', message: 'B' },
        },
        { storage: mockStorage, settings: quietSettings, now: quietMs }
      );
      await bg.dispatchDesktopNotification(
        {
          type: 'snooze_wake',
          dedupKey: 'dup-q',
          notificationOptions: { type: 'basic', title: 'A', message: 'B' },
        },
        { storage: mockStorage, settings: quietSettings, now: quietMs + 1000 }
      );
      expect(env.chrome.storage._localMap[bg.DEFERRED_ALERTS_KEY]).toHaveLength(1);
      env.chrome.storage._localMap[bg.DEFERRED_ALERTS_KEY] = [];

      // Expired dedup entry is pruned when marking a new notification sent
      env.chrome.storage._localMap[bg.NOTIFICATION_DEDUP_KEY] = {
        'old-expired-key': daytimeMs - 10 * 24 * 60 * 60 * 1000,
      };
      await bg.dispatchDesktopNotification(
        {
          type: 'digest',
          dedupKey: 'fresh-key',
          notificationOptions: { type: 'basic', title: 'A', message: 'B' },
        },
        {
          storage: mockStorage,
          settings: { desktopNotificationsEnabled: true, remindersMuted: false },
          now: daytimeMs,
        }
      );
      expect(
        env.chrome.storage._localMap[bg.NOTIFICATION_DEDUP_KEY]['old-expired-key']
      ).toBeUndefined();
      expect(env.chrome.storage._localMap[bg.NOTIFICATION_DEDUP_KEY]['fresh-key']).toBe(daytimeMs);

      const pastMondayWeekly = bg.computeNextDigestTimestamp(
        'weekly',
        'invalid',
        new Date(2027, 4, 10, 12, 0) // Monday 12:00 PM > default 9:00 AM
      );
      expect(new Date(pastMondayWeekly).getDate()).toBe(17);

      expect(
        await bg.dispatchDesktopNotification(
          { type: 'digest', notificationOptions: { type: 'basic', title: 'T', message: 'M' } },
          {
            storage: mockStorage,
            settings: { desktopNotificationsEnabled: false, remindersMuted: false },
            now: daytimeMs,
          }
        )
      ).toEqual({ ok: false, skipped: true, reason: 'desktop_alerts_disabled' });

      env.chrome.permissions._grantedPermissions.clear();
      expect(
        await bg.dispatchDesktopNotification(
          { type: 'digest', notificationOptions: { type: 'basic', title: 'T', message: 'M' } },
          {
            storage: mockStorage,
            settings: { desktopNotificationsEnabled: true, remindersMuted: false },
            now: daytimeMs,
          }
        )
      ).toEqual({ ok: false, skipped: true, reason: 'permission_denied' });
      env.chrome.permissions._grantedPermissions.add('notifications');

      expect(bg.buildSnoozeWakeNotification({ title: 'Past', daysUntil: -1 }).message).toContain(
        'yesterday'
      );
      expect(bg.buildSnoozeWakeNotification({ title: 'Past2', daysUntil: -3 }).message).toContain(
        '3 days ago'
      );
      expect(bg.buildSnoozeWakeNotification(null).title).toBe('Reminder: Upcoming celebration');

      // Notification create lastError path
      const origNotifCreate = env.chrome.notifications.create;
      env.chrome.notifications.create = (
        _id: string,
        _opts: unknown,
        cb?: (id: string) => void
      ) => {
        env.chrome.runtime.lastError = { message: 'Notification blocked by OS' };
        if (cb) cb('');
        env.chrome.runtime.lastError = null;
      };
      const errDispatch = await bg.dispatchDesktopNotification(
        {
          type: 'digest',
          dedupKey: 'err-key',
          notificationOptions: { type: 'basic', title: 'T', message: 'M' },
        },
        {
          storage: mockStorage,
          settings: { desktopNotificationsEnabled: true, remindersMuted: false },
          now: daytimeMs,
        }
      );
      env.chrome.notifications.create = origNotifCreate;
      expect(errDispatch).toEqual({ ok: false, error: 'Notification blocked by OS' });

      // 7. computeNextDigestTimestamp for past hour today & invalid cadence
      const pastDaily = bg.computeNextDigestTimestamp('daily', 8, new Date(2027, 4, 10, 10, 0));
      expect(new Date(pastDaily).getDate()).toBe(11);
      const pastWeekly = bg.computeNextDigestTimestamp('weekly', 8, new Date(2027, 4, 10, 10, 0));
      expect(new Date(pastWeekly).getDate()).toBe(17);
      expect(bg.computeNextDigestTimestamp('off', 9, new Date(2027, 4, 10, 10, 0))).toBeNull();

      // 8. buildSnoozeWakeNotification & buildDigestNotification formatting edge cases
      const fallbackWake = bg.buildSnoozeWakeNotification({
        recipientName: 'Jordan',
        celebrationType: 'anniversary',
      });
      expect(fallbackWake.title).toContain("Jordan's Anniversary");
      expect(fallbackWake.message).toContain('ready');
      const pastDayWake = bg.buildSnoozeWakeNotification({ recipientName: 'Chris', daysUntil: -1 });
      expect(pastDayWake.message).toContain('yesterday');
      const olderDayWake = bg.buildSnoozeWakeNotification({ daysUntil: -3 });
      expect(olderDayWake.message).toContain('3 days ago');
      const weeklyDigest = bg.buildDigestNotification(
        [{ id: 'w1', recipientName: 'Pat', daysUntil: 1 }],
        'weekly'
      );
      expect(weeklyDigest.title).toBe('Yearly Weekly Digest: 1 upcoming celebration');
      expect(bg.buildDigestNotification([], 'daily')).toBeNull();

      // 9. dispatchDesktopNotification when disabled or permission denied
      const disabledDispatch = await bg.dispatchDesktopNotification(
        { type: 'snooze_wake', notificationOptions: { type: 'basic', title: 'T', message: 'M' } },
        {
          storage: mockStorage,
          settings: { desktopNotificationsEnabled: false, remindersMuted: false },
        }
      );
      expect(disabledDispatch).toEqual({
        ok: false,
        skipped: true,
        reason: 'desktop_alerts_disabled',
      });

      env.chrome.permissions._grantedPermissions.clear();
      const deniedDispatch = await bg.dispatchDesktopNotification(
        { type: 'snooze_wake', notificationOptions: { type: 'basic', title: 'T', message: 'M' } },
        {
          storage: mockStorage,
          settings: { desktopNotificationsEnabled: true, remindersMuted: false },
        }
      );
      expect(deniedDispatch).toEqual({ ok: false, skipped: true, reason: 'permission_denied' });
    });
  });

  describe('Popup Desktop Alerts permission-denied fallback, test alert, and settings persistence', () => {
    let popup: any;
    let storage: any;

    function buildMinimalPopupDom() {
      env.document.body.innerHTML = '';
      const ids = [
        ['input', 'enableRemindersToggle', 'checkbox'],
        ['input', 'remind14d', 'checkbox'],
        ['input', 'remind7d', 'checkbox'],
        ['input', 'remind3d', 'checkbox'],
        ['input', 'remind1d', 'checkbox'],
        ['input', 'remind0d', 'checkbox'],
        ['select', 'alertHourSelect', ''],
        ['input', 'showBadgeToggle', 'checkbox'],
        ['input', 'autoEnrichToggle', 'checkbox'],
        ['input', 'desktopNotificationsToggle', 'checkbox'],
        ['div', 'desktopNotificationsNotice', ''],
        ['button', 'sendTestAlertBtn', 'button'],
        ['span', 'testAlertFeedback', ''],
        ['div', 'desktopAlertsSubControls', ''],
        ['div', 'digestCadenceGroup', ''],
        ['select', 'digestHourSelect', ''],
        ['input', 'quietHoursToggle', 'checkbox'],
        ['div', 'quietHoursPickers', ''],
        ['select', 'quietHoursStartSelect', ''],
        ['select', 'quietHoursEndSelect', ''],
        ['p', 'quietHoursHint', ''],
        ['div', 'celebrationsList', ''],
        ['div', 'reminderControlsGroup', ''],
        ['div', 'reminderLimitWarning', ''],
      ];
      for (const [tag, id, type] of ids) {
        const el = env.document.createElement(tag);
        el.id = id;
        if (type) el.type = type;
        if (
          id === 'enableRemindersToggle' ||
          id === 'remind7d' ||
          id === 'remind3d' ||
          id === 'showBadgeToggle'
        ) {
          el.checked = true;
        }
        if (
          id === 'desktopNotificationsNotice' ||
          id === 'testAlertFeedback' ||
          id === 'reminderLimitWarning'
        ) {
          el.className = 'hidden';
        }
        if (id === 'sendTestAlertBtn') {
          el.disabled = true;
        }
        if (id === 'alertHourSelect') el.value = '11';
        if (id === 'digestHourSelect') el.value = '9';
        if (id === 'quietHoursStartSelect') el.value = '22';
        if (id === 'quietHoursEndSelect') el.value = '8';
        env.document.body.appendChild(el);
      }

      const digestGroup = env.document.getElementById('digestCadenceGroup')!;
      for (const cad of ['off', 'daily', 'weekly']) {
        const btn = env.document.createElement('button');
        btn.className = cad === 'off' ? 'reminder-channel-btn active' : 'reminder-channel-btn';
        btn.dataset.cadence = cad;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', cad === 'off' ? 'true' : 'false');
        digestGroup.appendChild(btn);
      }
    }

    beforeEach(async () => {
      env.chrome.identity._mockToken = null;
      buildMinimalPopupDom();
      (global as any).AutoGifterCore = require('../../shared/CoreEngine.js');
      storage = require('../../extension/storage.js');
      (global as any).AutoGifterStorage = storage;
      popup = require('../../extension/popup/popup.js');
      await popup.init();
    });

    it('keeps toggle off, keeps Send test alert disabled, and shows inline notice when notifications permission is denied', async () => {
      env.chrome.permissions._requestResult = false;
      const toggle = env.document.getElementById('desktopNotificationsToggle')!;
      const notice = env.document.getElementById('desktopNotificationsNotice')!;
      const testBtn = env.document.getElementById('sendTestAlertBtn')!;

      toggle.checked = true;
      const res = await popup.handleDesktopNotificationsToggleChange();

      expect(res).toEqual({ ok: false, permissionDenied: true });
      expect(toggle.checked).toBe(false);
      expect(testBtn.disabled).toBe(true);
      expect(notice.classList.contains('hidden')).toBe(false);
      expect(notice.textContent.toLowerCase()).toContain('denied');

      const saved = await storage.getSettings();
      expect(saved.desktopNotificationsEnabled).toBe(false);
    });

    it('enables Desktop Alerts on permission grant, activates Send test alert, and sends a real test notification', async () => {
      env.chrome.permissions._requestResult = true;
      env.chrome.runtime._sendMessageHandler = (msg: any, cb: any) => {
        if (msg && msg.action === 'SEND_TEST_DESKTOP_ALERT') {
          env.chrome.notifications.create('yearly_test_mock', {
            type: 'basic',
            title: 'Yearly Desktop Alerts Active',
            message: 'Test',
          });
          cb({ ok: true, notificationId: 'yearly_test_mock' });
          return;
        }
        cb({ ok: true });
      };

      const toggle = env.document.getElementById('desktopNotificationsToggle')!;
      const testBtn = env.document.getElementById('sendTestAlertBtn')!;
      const feedback = env.document.getElementById('testAlertFeedback')!;

      toggle.checked = true;
      const toggleRes = await popup.handleDesktopNotificationsToggleChange();
      expect(toggleRes).toEqual({ ok: true, enabled: true });
      expect(toggle.checked).toBe(true);
      expect(testBtn.disabled).toBe(false);

      const testRes = await popup.handleSendTestAlertClick();
      expect(testRes).toEqual({ ok: true });
      expect(env.chrome.notifications._created).toHaveLength(1);
      expect(feedback.classList.contains('hidden')).toBe(false);
      expect(feedback.textContent).toBe('Test alert sent!');
    });

    it('persists digest cadence, digest hour, and quiet hours settings via savePopupSettings', async () => {
      env.chrome.permissions._grantedPermissions.add('notifications');
      const toggle = env.document.getElementById('desktopNotificationsToggle')!;
      const dailyBtn = env.document.querySelector('[data-cadence="daily"]')!;
      const digestHour = env.document.getElementById('digestHourSelect')!;
      const quietToggle = env.document.getElementById('quietHoursToggle')!;
      const quietStart = env.document.getElementById('quietHoursStartSelect')!;
      const quietEnd = env.document.getElementById('quietHoursEndSelect')!;

      toggle.checked = true;
      await popup.handleDesktopNotificationsToggleChange();
      expect(dailyBtn.disabled).toBe(false);
      dailyBtn.dispatchEvent(new MockEvent('click', { bubbles: true }));
      digestHour.value = '8';
      quietToggle.checked = true;
      quietStart.value = '21';
      quietEnd.value = '7';

      await popup.savePopupSettings();

      const saved = await storage.getSettings();
      expect(saved.desktopNotificationsEnabled).toBe(true);
      expect(saved.digestCadence).toBe('daily');
      expect(saved.digestHour).toBe(8);
      expect(saved.quietHoursEnabled).toBe(true);
      expect(saved.quietHoursStart).toBe(21);
      expect(saved.quietHoursEnd).toBe(7);
    });
  });
});
