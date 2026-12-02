import type { AppState, Member, SessionPeriod } from '../types';
import { SESSION_PERIODS } from '../types';
import {
  formatMonthHeading,
  formatShortDate,
  getMonthCalendarGrid,
} from '../lib/dates';
import { triggerHaptic } from '../lib/audio';
import {
  getActiveExercises,
  getDayLog,
  getInitials,
  getSlotStatus,
  isSessionComplete,
} from '../lib/stats';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from './Icons';

interface MonthlyCalendarProps {
  state: AppState;
  year: number;
  monthIndex: number;
  todayKey: string;
  selectedDate: string;
  hasActiveWindow: boolean;
  calendarScope: 'member' | 'office';
  focusedMember: Member | null;
  onChangeMonth: (delta: number) => void;
  onJumpToday: () => void;
  onChangeScope: (scope: 'member' | 'office') => void;
  onSelectDate: (dateKey: string) => void;
  onFocusMember: (memberId: string) => void;
}

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const SLOT_SHORT: Record<SessionPeriod, string> = { am: 'AM', pm: 'PM', night: 'NT' };

export function MonthlyCalendar({
  state,
  year,
  monthIndex,
  todayKey,
  selectedDate,
  hasActiveWindow,
  calendarScope,
  focusedMember,
  onChangeMonth,
  onJumpToday,
  onChangeScope,
  onSelectDate,
  onFocusMember,
}: MonthlyCalendarProps) {
  const cells = getMonthCalendarGrid(year, monthIndex);
  const activeExercises = getActiveExercises(state.exercises);
  const requiredPerSession = state.settings.requiredExercisesPerSession;
  const memberCount = state.members.length;
  const weekdayOnly = state.settings.schedule === 'weekdays';
  const effectiveScope = calendarScope === 'member' && focusedMember ? 'member' : 'office';

  return (
    <section
      id="monthly-calendar"
      className="panel calendar-panel"
      aria-label="Office training calendar"
    >
      <div className="panel-head calendar-head">
        <div className="calendar-title-block">
          <h2>{formatMonthHeading(year, monthIndex)}</h2>
          <div className="calendar-legend" aria-label="Calendar color key">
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
              3/3
            </span>
          </div>
        </div>

        <div className="calendar-controls">
          {focusedMember && (
            <div className="seg-control calendar-scope-seg" role="tablist" aria-label="Calendar perspective">
              <button
                type="button"
                role="tab"
                aria-selected={effectiveScope === 'member'}
                className={`seg-btn ${effectiveScope === 'member' ? 'is-active' : ''}`}
                onClick={() => onChangeScope('member')}
              >
                {focusedMember.name}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={effectiveScope === 'office'}
                className={`seg-btn ${effectiveScope === 'office' ? 'is-active' : ''}`}
                onClick={() => onChangeScope('office')}
              >
                Whole Office
              </button>
            </div>
          )}

          <div className="month-nav">
            <button
              type="button"
              className="icon-btn"
              onClick={() => onChangeMonth(-1)}
              aria-label="Previous month"
            >
              <ChevronLeftIcon size={16} />
            </button>
            <button type="button" className="btn btn-ghost btn-sm month-today-btn" onClick={onJumpToday}>
              <span className="label-desktop">This Month</span>
              <span className="label-mobile">Today</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => onChangeMonth(1)}
              aria-label="Next month"
            >
              <ChevronRightIcon size={16} />
            </button>
          </div>
        </div>
      </div>

      <div className="calendar-grid-wrap">
        <div className="calendar-weekdays" role="row">
          {WEEKDAYS.map((day, idx) => (
            <div
              key={day}
              className={`calendar-weekday ${idx >= 5 && weekdayOnly ? 'is-weekend-col' : ''}`}
            >
              {day}
            </div>
          ))}
        </div>

        <div className="calendar-grid" role="grid" aria-label={formatMonthHeading(year, monthIndex)}>
          {cells.map((cell) => {
            const isToday = cell.dateKey === todayKey;
            const isSelected = cell.dateKey === selectedDate;
            const isFuture = cell.dateKey > todayKey;

            if (effectiveScope === 'member' && focusedMember) {
              const log = getDayLog(state.logs, focusedMember.id, cell.dateKey);
              const statuses = {
                am: getSlotStatus(log.am, activeExercises, requiredPerSession),
                pm: getSlotStatus(log.pm, activeExercises, requiredPerSession),
                night: getSlotStatus(log.night, activeExercises, requiredPerSession),
              };
              const full = statuses.am.done && statuses.pm.done && statuses.night.done;

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  className={[
                    'cal-cell',
                    !cell.inCurrentMonth && 'is-outside',
                    cell.isWeekend && weekdayOnly && 'is-weekend',
                    isToday && 'is-today',
                    isSelected && 'is-selected',
                    isFuture && 'is-future',
                    full && 'is-full-day',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => {
                    triggerHaptic('tap');
                    onSelectDate(cell.dateKey);
                  }}
                  aria-label={`${formatShortDate(cell.dateKey)}: AM ${statuses.am.done ? `done (${statuses.am.completedCount}/${statuses.am.requiredCount})` : `${statuses.am.completedCount}/${statuses.am.requiredCount}`}, PM ${statuses.pm.done ? `done (${statuses.pm.completedCount}/${statuses.pm.requiredCount})` : `${statuses.pm.completedCount}/${statuses.pm.requiredCount}`}, Night ${statuses.night.done ? `done (${statuses.night.completedCount}/${statuses.night.requiredCount})` : `${statuses.night.completedCount}/${statuses.night.requiredCount}`}`}
                >
                  <div className="cal-cell-top">
                    <span className="cal-day-num">{cell.dayNumber}</span>
                    {full && (
                      <span className="cal-full-stamp" title="All 3 sessions complete">
                        <CheckIcon size={10} />
                      </span>
                    )}
                  </div>

                  <div className="cal-split-bars is-three">
                    {SESSION_PERIODS.map((slot) => {
                      const st = statuses[slot];
                      return (
                        <span
                          key={slot}
                          className={`cal-half is-${slot} ${st.done ? 'is-done' : st.completedCount > 0 ? 'is-partial' : ''}`}
                          title={`${SLOT_SHORT[slot]}: ${st.completedCount}/${st.requiredCount}${st.bonusCount > 0 ? ` (+${st.bonusCount} bonus)` : ''}`}
                        >
                          <span className="cal-half-text">
                            {st.done
                              ? SLOT_SHORT[slot]
                              : st.completedCount > 0
                                ? st.completedCount
                                : ''}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </button>
              );
            }

            const counts: Record<SessionPeriod, number> = { am: 0, pm: 0, night: 0 };
            let fullCount = 0;
            for (const member of state.members) {
              const log = getDayLog(state.logs, member.id, cell.dateKey);
              const a = isSessionComplete(log.am, activeExercises, requiredPerSession);
              const p = isSessionComplete(log.pm, activeExercises, requiredPerSession);
              const n = isSessionComplete(log.night, activeExercises, requiredPerSession);
              if (a) counts.am += 1;
              if (p) counts.pm += 1;
              if (n) counts.night += 1;
              if (a && p && n) fullCount += 1;
            }
            const totalDone = counts.am + counts.pm + counts.night;
            const totalPossible = Math.max(1, memberCount * 3);
            const ratio = totalDone / totalPossible;

            return (
              <button
                key={cell.dateKey}
                type="button"
                className={[
                  'cal-cell is-office-cell',
                  !cell.inCurrentMonth && 'is-outside',
                  cell.isWeekend && weekdayOnly && 'is-weekend',
                  isToday && 'is-today',
                  isSelected && 'is-selected',
                  isFuture && 'is-future',
                  fullCount === memberCount && memberCount > 0 && 'is-full-day',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => {
                  triggerHaptic('tap');
                  onSelectDate(cell.dateKey);
                }}
                aria-label={`${formatShortDate(cell.dateKey)}: ${counts.am}/${memberCount} AM, ${counts.pm}/${memberCount} PM, ${counts.night}/${memberCount} Night`}
              >
                <div className="cal-cell-top">
                  <span className="cal-day-num">{cell.dayNumber}</span>
                  {totalDone > 0 && (
                    <span className="cal-office-pct">{Math.round(ratio * 100)}%</span>
                  )}
                </div>

                <div className="cal-office-bars">
                  {SESSION_PERIODS.map((slot) => (
                    <div key={slot} className="cal-office-row">
                      <span className={`cal-office-lbl is-${slot}`}>{SLOT_SHORT[slot]}</span>
                      <div className="cal-office-track">
                        <div
                          className={`cal-office-fill is-${slot}`}
                          style={{
                            width: `${memberCount ? (counts[slot] / memberCount) * 100 : 0}%`,
                          }}
                        />
                      </div>
                      <span className="cal-office-num">{counts[slot]}</span>
                    </div>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="day-inspector">
        <div className="day-inspector-head">
          <span className="day-inspector-date">
            {formatShortDate(selectedDate)} · Office Breakdown
          </span>
          <div className="day-inspector-actions">
            <span className="day-inspector-hint">Tap a teammate to inspect</span>
            {selectedDate <= todayKey && (
              <button
                type="button"
                className="link-btn inspector-jump-btn"
                onClick={() => {
                  document
                    .getElementById('session-console')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                {selectedDate === todayKey && hasActiveWindow
                  ? 'Log now ↑'
                  : 'View this day ↑'}
              </button>
            )}
          </div>
        </div>
        <div className="day-inspector-roster">
          {state.members.length === 0 ? (
            <span className="day-inspector-hint">No teammates registered yet.</span>
          ) : (
            state.members.map((member) => {
              const log = getDayLog(state.logs, member.id, selectedDate);
              const isFocused = member.id === focusedMember?.id;

              return (
                <button
                  key={member.id}
                  type="button"
                  className={`inspector-chip ${isFocused ? 'is-focused' : ''}`}
                  onClick={() => onFocusMember(member.id)}
                >
                  <span
                    className="avatar-dot avatar-xs"
                    style={{ backgroundColor: member.color }}
                    aria-hidden="true"
                  >
                    {getInitials(member.name)}
                  </span>
                  <span className="inspector-name">{member.name}</span>
                  <span className="inspector-pills">
                    {SESSION_PERIODS.map((slot) => {
                      const st = getSlotStatus(log[slot], activeExercises, requiredPerSession);
                      return (
                        <span
                          key={slot}
                          className={`mini-pill is-${slot} ${st.done ? 'is-done' : st.completedCount > 0 ? 'is-partial' : ''}`}
                          title={`${SLOT_SHORT[slot]}: ${st.completedCount}/${st.requiredCount}${st.bonusCount > 0 ? ` (+${st.bonusCount} bonus)` : ''}`}
                        >
                          {SLOT_SHORT[slot]}
                        </span>
                      );
                    })}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
