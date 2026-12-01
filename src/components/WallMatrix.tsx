import { useEffect, useRef, useState } from 'react';
import type { AppState, MemberStats, SessionPeriod } from '../types';
import { SESSION_PERIODS } from '../types';
import type { DayWindowSchedule } from '../lib/dates';
import {
  SLOT_DISPLAY_NAMES,
  formatMonthHeading,
  formatShortDate,
  formatSlotLockReason,
  formatWeekdayShort,
  formatWindowRange,
  getDaysInMonth,
  getRecentWorkdays,
  isSlotEditableNow,
  isWeekendKey,
  parseDateKey,
} from '../lib/dates';
import { triggerHaptic } from '../lib/audio';
import {
  getActiveExercises,
  getDayLog,
  getEffectiveRequiredCount,
  getInitials,
  getSlotStatus,
} from '../lib/stats';
import { CheckIcon, FlameIcon } from './Icons';

interface WallMatrixProps {
  state: AppState;
  rankedStats: MemberStats[];
  todayKey: string;
  daySchedule: DayWindowSchedule;
  currentUserId: string | null;
  onToggleOwnSession: (dateKey: string, period: SessionPeriod) => void;
  onInspectMemberOnBoard: (dateKey: string, memberId: string) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const SLOT_NAMES: Record<SessionPeriod, string> = { am: 'AM', pm: 'PM', night: 'Night' };

export function WallMatrix({
  state,
  rankedStats,
  todayKey,
  daySchedule,
  currentUserId,
  onToggleOwnSession,
  onInspectMemberOnBoard,
  onOpenAuth,
}: WallMatrixProps) {
  const [rangeMode, setRangeMode] = useState<'recent14' | 'month'>('recent14');
  const [showWeekends, setShowWeekends] = useState(state.settings.schedule === 'everyday');
  const scrollRef = useRef<HTMLDivElement>(null);

  const activeExercises = getActiveExercises(state.exercises);
  const requiredPerSession = state.settings.requiredExercisesPerSession;
  const effectiveRequired = getEffectiveRequiredCount(
    activeExercises.length,
    requiredPerSession,
  );
  const isSubsetCatalog = activeExercises.length > effectiveRequired;
  const todayParsed = parseDateKey(todayKey);
  const currentYear = todayParsed.getFullYear();
  const currentMonth = todayParsed.getMonth();

  const dateKeys =
    rangeMode === 'recent14'
      ? getRecentWorkdays(todayKey, 14, showWeekends)
      : getDaysInMonth(currentYear, currentMonth).filter(
          (k) => k <= todayKey && (showWeekends || !isWeekendKey(k)),
        );

  // Scroll horizontally to the latest day (Today) whenever the window changes
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollLeft = el.scrollWidth;
    });
  }, [rangeMode, showWeekends, dateKeys.length]);

  return (
    <section className="panel matrix-panel" aria-label="Office wall tally matrix">
      <div className="panel-head matrix-head">
        <div>
          <h1>Office Wall Matrix</h1>
          <p className="panel-sub">
            {rangeMode === 'recent14'
              ? `Last ${dateKeys.length} ${showWeekends ? 'days' : 'office days'} side by side.`
              : `${formatMonthHeading(currentYear, currentMonth)} to date.`}{' '}
            {currentUserId ? (
              daySchedule.activeSlot ? (
                <>
                  Live now: <strong>{SLOT_DISPLAY_NAMES[daySchedule.activeSlot]}</strong> (
                  {formatWindowRange(daySchedule.slots[daySchedule.activeSlot])}). Click today’s
                  live slice on your highlighted row to toggle.
                </>
              ) : (
                <>
                  No block is live right now —{' '}
                  <strong>{SLOT_DISPLAY_NAMES[daySchedule.nextOpening.slot]}</strong> opens at{' '}
                  {daySchedule.nextOpening.start}
                  {daySchedule.nextOpening.tomorrow ? ' tomorrow' : ''}.
                </>
              )
            ) : (
              <>
                <button type="button" className="link-btn" onClick={() => onOpenAuth('login')}>
                  Sign in
                </button>{' '}
                to toggle today’s live session directly from the grid.
              </>
            )}
          </p>
        </div>

        <div className="matrix-controls">
          <div className="seg-control" role="tablist" aria-label="Matrix time window">
            <button
              type="button"
              role="tab"
              aria-selected={rangeMode === 'recent14'}
              className={`seg-btn ${rangeMode === 'recent14' ? 'is-active' : ''}`}
              onClick={() => setRangeMode('recent14')}
            >
              Last 14 Days
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rangeMode === 'month'}
              className={`seg-btn ${rangeMode === 'month' ? 'is-active' : ''}`}
              onClick={() => setRangeMode('month')}
            >
              Month to Date
            </button>
          </div>

          <label className="inline-check">
            <input
              type="checkbox"
              checked={showWeekends}
              onChange={(e) => setShowWeekends(e.target.checked)}
            />
            <span>Include weekends</span>
          </label>
        </div>
      </div>

      <div className="matrix-scroll" ref={scrollRef}>
        <table className="matrix-table">
          <thead>
            <tr>
              <th className="matrix-col-person">Teammate</th>
              {dateKeys.map((dateKey) => {
                const d = parseDateKey(dateKey);
                const isToday = dateKey === todayKey;
                const wknd = isWeekendKey(dateKey);
                return (
                  <th
                    key={dateKey}
                    className={`matrix-col-day ${isToday ? 'is-today' : ''} ${wknd ? 'is-weekend' : ''}`}
                  >
                    <span className="matrix-day-wk">{formatWeekdayShort(dateKey).slice(0, 2)}</span>
                    <span className="matrix-day-num">{d.getDate()}</span>
                  </th>
                );
              })}
              <th className="matrix-col-stat">Streak</th>
              <th className="matrix-col-stat matrix-col-extra">Best</th>
              <th className="matrix-col-stat matrix-col-extra">Month %</th>
            </tr>
          </thead>

          <tbody>
            {rankedStats.map((item) => {
              const isMe = item.member.id === currentUserId;
              return (
                <tr key={item.member.id} className={isMe ? 'is-active-row' : ''}>
                  <td className="matrix-cell-person">
                    <button
                      type="button"
                      className="matrix-person-btn"
                      onClick={() => onInspectMemberOnBoard(todayKey, item.member.id)}
                    >
                      <span
                        className="avatar-dot avatar-sm"
                        style={{ backgroundColor: item.member.color }}
                        aria-hidden="true"
                      >
                        {getInitials(item.member.name)}
                      </span>
                      <span className="matrix-person-meta">
                        <span className="matrix-person-name">
                          {item.member.name}
                          {isMe && <span className="you-tag">You</span>}
                        </span>
                        <span className="matrix-person-role">{item.member.role}</span>
                      </span>
                    </button>
                  </td>

                  {dateKeys.map((dateKey) => {
                    const log = getDayLog(state.logs, item.member.id, dateKey);
                    const amSt = getSlotStatus(log.am, activeExercises, requiredPerSession);
                    const pmSt = getSlotStatus(log.pm, activeExercises, requiredPerSession);
                    const ntSt = getSlotStatus(log.night, activeExercises, requiredPerSession);
                    const statuses = { am: amSt, pm: pmSt, night: ntSt };
                    const full = amSt.done && pmSt.done && ntSt.done;
                    const wknd = isWeekendKey(dateKey);

                    return (
                      <td
                        key={dateKey}
                        className={`matrix-cell-day ${dateKey === todayKey ? 'is-today' : ''} ${wknd ? 'is-weekend' : ''}`}
                      >
                        <div className={`matrix-tile is-three ${full ? 'is-full' : ''}`}>
                          {SESSION_PERIODS.map((slot) => {
                            const st = statuses[slot];
                            const slotEditable = isSlotEditableNow(dateKey, slot, daySchedule);
                            const canToggle = isMe && slotEditable;
                            const lockReason = !slotEditable
                              ? formatSlotLockReason(dateKey, slot, daySchedule)
                              : '';
                            const summary = st.done
                              ? st.bonusCount > 0
                                ? `Complete (${st.completedCount}/${st.requiredCount}, +${st.bonusCount} bonus)`
                                : `Complete (${st.completedCount}/${st.requiredCount})`
                              : `${st.completedCount}/${st.requiredCount}`;
                            const suffix = canToggle
                              ? st.done
                                ? ` (live until ${daySchedule.slots[slot].end} — click to uncheck)`
                                : isSubsetCatalog
                                  ? ` (live until ${daySchedule.slots[slot].end} — click to complete ${st.requiredCount})`
                                  : ` (live until ${daySchedule.slots[slot].end} — click to toggle)`
                              : isMe
                                ? ` (locked — ${lockReason})`
                                : '';
                            return (
                              <button
                                key={slot}
                                type="button"
                                className={`matrix-half is-${slot} ${st.done ? 'is-done' : st.completedCount > 0 ? 'is-partial' : ''} ${!canToggle ? 'is-readonly' : ''} ${isMe && !slotEditable ? 'is-locked' : ''} ${canToggle ? 'is-live-slice' : ''}`}
                                disabled={!canToggle}
                                onClick={() => {
                                  if (!canToggle) return;
                                  triggerHaptic('tap');
                                  onToggleOwnSession(dateKey, slot);
                                }}
                                title={`${item.member.name} · ${formatShortDate(dateKey)} ${SLOT_NAMES[slot]}: ${summary}${suffix}`}
                                aria-label={`${item.member.name} ${SLOT_NAMES[slot]} session for ${formatShortDate(dateKey)}${isMe && !slotEditable ? ' (locked)' : ''}`}
                              >
                                {st.done ? (
                                  <CheckIcon size={9} />
                                ) : st.completedCount > 0 ? (
                                  st.completedCount
                                ) : (
                                  ''
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                    );
                  })}

                  <td className="matrix-cell-stat">
                    <span className={`streak-inline ${item.currentStreak > 0 ? 'is-hot' : ''}`}>
                      <FlameIcon size={12} />
                      {item.currentStreak}d
                    </span>
                  </td>
                  <td className="matrix-cell-stat matrix-col-extra">{item.bestStreak}d</td>
                  <td className="matrix-cell-stat matrix-col-extra">{item.consistencyPct}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="matrix-footer">
        <div className="calendar-legend">
          <span className="legend-item">
            <span className="legend-swatch is-am" />
            AM
          </span>
          <span className="legend-item">
            <span className="legend-swatch is-pm" />
            PM
          </span>
          <span className="legend-item">
            <span className="legend-swatch is-night" />
            Night
          </span>
          <span className="legend-item">
            <span className="legend-swatch is-full" />
            Emerald border = 3/3 Sweep
          </span>
        </div>
        <span className="matrix-tip">
          {isSubsetCatalog
            ? `Any ${effectiveRequired} of ${activeExercises.length} workouts completes a slot. Only today’s currently active block can be toggled.`
            : 'Only today’s currently active time block can be toggled. Past and upcoming blocks are locked.'}
        </span>
      </div>
    </section>
  );
}
