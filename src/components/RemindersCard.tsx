import { useCallback, useEffect, useState } from 'react';
import type {
  PushSubscriptionSummary,
  ReminderPreferences,
  SessionPeriod,
  SessionWindows,
} from '../types';
import {
  ApiError,
  fetchPushStatus,
  sendTestPush,
  subscribePush,
  unsubscribePush,
  updateReminderPreferences,
} from '../lib/api';
import {
  DEFAULT_CLUB_TIMEZONE,
  SLOT_DISPLAY_NAMES,
  formatWindowRange,
  getReminderTimeRelation,
  resolveSessionWindows,
} from '../lib/dates';
import {
  detectPushEnvironment,
  getActiveBrowserSubscription,
  registerAndSubscribePush,
  unsubscribeBrowserPush,
} from '../lib/push';
import { BellIcon, CheckIcon, ClockIcon, ShareIosIcon } from './Icons';

interface RemindersCardProps {
  sessionWindows?: SessionWindows;
  clubTimezone?: string;
}

const REMINDER_SLOTS: ReadonlyArray<{
  slot: SessionPeriod;
  badge: string;
  enabledKey: 'amEnabled' | 'pmEnabled' | 'nightEnabled';
  timeKey: 'amTime' | 'pmTime' | 'nightTime';
}> = [
  { slot: 'am', badge: 'Morning · AM', enabledKey: 'amEnabled', timeKey: 'amTime' },
  { slot: 'pm', badge: 'Afternoon · PM', enabledKey: 'pmEnabled', timeKey: 'pmTime' },
  { slot: 'night', badge: 'Night', enabledKey: 'nightEnabled', timeKey: 'nightTime' },
];

export function RemindersCard({
  sessionWindows,
  clubTimezone = DEFAULT_CLUB_TIMEZONE,
}: RemindersCardProps) {
  const windows = resolveSessionWindows(sessionWindows);
  const [env, setEnv] = useState(() => detectPushEnvironment());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<ReminderPreferences | null>(null);
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionSummary[]>([]);
  const [thisDeviceEndpoint, setThisDeviceEndpoint] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const refresh = useCallback(async () => {
    setEnv(detectPushEnvironment());
    try {
      const [status, browserSub] = await Promise.all([
        fetchPushStatus(),
        getActiveBrowserSubscription(),
      ]);
      setVapidPublicKey(status.vapidPublicKey);
      setPrefs(status.preferences);
      setSubscriptions(status.subscriptions);
      const localEp = browserSub?.endpoint ?? null;
      const isRegisteredOnServer =
        localEp !== null && status.subscriptions.some((s) => s.endpoint === localEp);
      setThisDeviceEndpoint(isRegisteredOnServer ? localEp : null);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Could not load reminder settings.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleEnableOnDevice = async () => {
    if (!vapidPublicKey) {
      setFeedback({ kind: 'err', text: 'Push notifications are not enabled on this server.' });
      return;
    }
    setFeedback(null);
    setBusy(true);
    try {
      const sub = await registerAndSubscribePush(vapidPublicKey);
      const res = await subscribePush({
        endpoint: sub.endpoint,
        keys: sub.keys,
        deviceLabel: env.deviceLabel,
        timezone: env.timezone,
      });
      setPrefs(res.preferences);
      setSubscriptions(res.subscriptions);
      setThisDeviceEndpoint(sub.endpoint);
      setEnv(detectPushEnvironment());
      setFeedback({
        kind: 'ok',
        text: `Reminders enabled on ${env.deviceLabel}. Tap "Send Test" to verify it hits your screen.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not enable push notifications.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisableOnDevice = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const removedEndpoint = (await unsubscribeBrowserPush()) ?? thisDeviceEndpoint;
      if (removedEndpoint) {
        const res = await unsubscribePush(removedEndpoint);
        setSubscriptions(res.subscriptions);
      }
      setThisDeviceEndpoint(null);
      setFeedback({ kind: 'ok', text: 'Reminders disabled on this device.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not disable reminders.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await sendTestPush();
      setFeedback({
        kind: 'ok',
        text: `Test notification sent to ${res.sent} ${res.sent === 1 ? 'device' : 'devices'}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Test push failed.',
      });
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefs) return;
    setFeedback(null);
    setBusy(true);
    try {
      const res = await updateReminderPreferences(prefs);
      setPrefs(res.preferences);
      setFeedback({ kind: 'ok', text: 'Reminder schedule saved.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to save schedule.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" id="push-reminders" aria-label="Push notification reminders">
      <div className="panel-head">
        <div>
          <h2 className="panel-title-with-icon">
            <BellIcon size={16} />
            <span>Phone &amp; Desktop Reminders</span>
          </h2>
          <p className="panel-sub">
            Smart lock-screen nudges—automatically skipped if you already finished that set.
          </p>
        </div>
        <span className={`rule-badge ${thisDeviceEndpoint ? 'is-active-badge' : ''}`}>
          {thisDeviceEndpoint
            ? `Active (${subscriptions.length})`
            : subscriptions.length > 0
              ? `${subscriptions.length} other ${subscriptions.length === 1 ? 'device' : 'devices'}`
              : 'Off'}
        </span>
      </div>

      <div className="settings-form">
        {loading ? (
          <p className="field-help">Checking notification status…</p>
        ) : env.needsIosInstall ? (
          <div className="ios-push-note">
            <div className="ios-push-title">
              <ShareIosIcon size={15} />
              <span>Install on iPhone Home Screen first</span>
            </div>
            <p className="field-help">
              Apple requires web apps to be pinned to your Home Screen before iOS allows push
              notifications. Tap <strong>Share → Add to Home Screen</strong> in Safari, open{' '}
              <strong>SPBarOffice</strong> from your Home Screen icon, then come back here and tap{' '}
              <strong>Enable Reminders</strong>.
            </p>
          </div>
        ) : !env.hasPushApi ? (
          <p className="field-help">
            This browser does not support Web Push notifications. Open SPBarOffice in iPhone
            Home Screen (iOS 16.4+), Chrome, Safari, Edge, or Firefox to enable them.
          </p>
        ) : (
          <div className="push-device-bar">
            {thisDeviceEndpoint ? (
              <>
                <span className="push-connected-pill">
                  <CheckIcon size={13} />
                  <span>Enabled on {env.deviceLabel}</span>
                </span>
                <div className="push-device-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busy}
                    onClick={() => void handleTest()}
                  >
                    Send Test Notification
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => void handleDisableOnDevice()}
                  >
                    Disable Here
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="push-off-copy">
                  <strong>{env.deviceLabel}</strong>
                  <span className="field-help">
                    {env.permission === 'denied'
                      ? 'Notifications are blocked in your browser/iOS settings for this site.'
                      : 'Receive native lock-screen reminders even when SPBarOffice is closed.'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy || env.permission === 'denied'}
                  onClick={() => void handleEnableOnDevice()}
                >
                  <BellIcon size={14} />
                  <span>Enable Reminders</span>
                </button>
              </>
            )}
          </div>
        )}

        {prefs && (
          <form className="reminder-schedule-form" onSubmit={handleSavePrefs}>
            <div className="reminder-slot-grid">
              {REMINDER_SLOTS.map(({ slot, badge, enabledKey, timeKey }) => {
                const enabled = prefs[enabledKey];
                const time = prefs[timeKey];
                const win = windows[slot];
                const relation = enabled ? getReminderTimeRelation(time, win) : 'inside';
                const isOutside = relation === 'before' || relation === 'after';

                return (
                  <div
                    key={slot}
                    className={`reminder-slot-card ${isOutside ? 'has-warning' : ''}`}
                  >
                    <div className="reminder-slot-row">
                      <div className="reminder-slot-left">
                        <label className="inline-check">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) =>
                              setPrefs({ ...prefs, [enabledKey]: e.target.checked })
                            }
                          />
                          <span className={`period-badge is-${slot}`}>{badge}</span>
                        </label>
                        <span
                          className="reminder-window-tag"
                          title={`Club open window (${clubTimezone})`}
                        >
                          <ClockIcon size={11} />
                          <span>{formatWindowRange(win)}</span>
                        </span>
                      </div>
                      <input
                        type="time"
                        className="text-input time-input"
                        value={time}
                        disabled={!enabled}
                        onChange={(e) => setPrefs({ ...prefs, [timeKey]: e.target.value })}
                      />
                    </div>
                    {isOutside && (
                      <p className="reminder-window-warning" role="status">
                        {relation === 'before'
                          ? `Heads up: ${time} is before ${SLOT_DISPLAY_NAMES[slot]} opens (${formatWindowRange(win)}).`
                          : `Heads up: ${time} is after ${SLOT_DISPLAY_NAMES[slot]} closes at ${win.end} — you won’t be able to log then.`}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="reminder-footer-row">
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={prefs.weekdaysOnly}
                  onChange={(e) => setPrefs({ ...prefs, weekdaysOnly: e.target.checked })}
                />
                <span>Weekdays only (Mon–Fri)</span>
              </label>

              <span className="tz-badge">
                Timezone: <strong>{prefs.timezone}</strong>
                {prefs.timezone !== env.timezone && (
                  <button
                    type="button"
                    className="link-btn"
                    style={{ marginLeft: 6 }}
                    onClick={() => setPrefs({ ...prefs, timezone: env.timezone })}
                  >
                    Use {env.timezone}
                  </button>
                )}
              </span>
            </div>
            {prefs.timezone !== clubTimezone && (
              <p className="field-help">
                Note: club time-block deadlines are enforced in <strong>{clubTimezone}</strong>.
              </p>
            )}

            {feedback && (
              <p className={`feedback-msg is-${feedback.kind} inline-feedback`} role="status">
                {feedback.text}
              </p>
            )}

            <div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                Save Reminder Schedule
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
