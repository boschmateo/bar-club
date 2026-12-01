import type { AppState, Member } from '../types';
import {
  formatMonthHeading,
  formatShortDate,
  getMonthCalendarGrid,
} from '../lib/dates';
import {
  getDayLog,
  getInitials,
  getSessionProgress,
  isSessionComplete,
} from '../lib/stats';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from './Icons';

interface MonthlyCalendarProps {
  state: AppState;
  year: number;
  monthIndex: number;
  todayKey: string;
  selectedDate: string;
  calendarScope: 'member' | 'office';
  focusedMember: Member | null;
  onChangeMonth: (delta: number) => void;
  onJumpToday: () => void;
  onChangeScope: (scope: 'member' | 'office') => void;
  onSelectDate: (dateKey: string) => void;
  onFocusMember: (memberId: string) => void;
}

const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export function MonthlyCalendar({
  state,
  year,
  monthIndex,
  todayKey,
  selectedDate,
  calendarScope,
  focusedMember,
  onChangeMonth,
  onJumpToday,
  onChangeScope,
  onSelectDate,
  onFocusMember,
}: MonthlyCalendarProps) {
  const cells = getMonthCalendarGrid(year, monthIndex);
  const memberCount = state.members.length;
  const weekdayOnly = state.settings.schedule === 'weekdays';
  const effectiveScope = calendarScope === 'member' && focusedMember ? 'member' : 'office';

  return (
    <section className="panel calendar-panel" aria-label="Office training calendar">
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
              <span className="legend-swatch is-full" />
              Full Day
            </span>
          </div>
        </div>

        <div className="calendar-controls">
          {focusedMember && (
            <div className="seg-control" role="tablist" aria-label="Calendar perspective">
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
            <button type="button" className="btn btn-ghost btn-sm" onClick={onJumpToday}>
              This Month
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
              const amDone = isSessionComplete(log.am);
              const pmDone = isSessionComplete(log.pm);
              const amPartial = getSessionProgress(log.am);
              const pmPartial = getSessionProgress(log.pm);
              const full = amDone && pmDone;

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
                  onClick={() => onSelectDate(cell.dateKey)}
                  aria-label={`${formatShortDate(cell.dateKey)}: AM ${amDone ? 'done' : `${amPartial}/3`}, PM ${pmDone ? 'done' : `${pmPartial}/3`}`}
                >
                  <div className="cal-cell-top">
                    <span className="cal-day-num">{cell.dayNumber}</span>
                    {full && (
                      <span className="cal-full-stamp" title="Full day complete">
                        <CheckIcon size={10} />
                      </span>
                    )}
                  </div>

                  <div className="cal-split-bars">
                    <span
                      className={`cal-half is-am ${amDone ? 'is-done' : amPartial > 0 ? 'is-partial' : ''}`}
                      title={`AM: ${amPartial}/3`}
                    >
                      {amDone ? 'AM' : amPartial > 0 ? `${amPartial}/3` : ''}
                    </span>
                    <span
                      className={`cal-half is-pm ${pmDone ? 'is-done' : pmPartial > 0 ? 'is-partial' : ''}`}
                      title={`PM: ${pmPartial}/3`}
                    >
                      {pmDone ? 'PM' : pmPartial > 0 ? `${pmPartial}/3` : ''}
                    </span>
                  </div>
                </button>
              );
            }

            let amCount = 0;
            let pmCount = 0;
            let fullCount = 0;
            for (const member of state.members) {
              const log = getDayLog(state.logs, member.id, cell.dateKey);
              const a = isSessionComplete(log.am);
              const p = isSessionComplete(log.pm);
              if (a) amCount += 1;
              if (p) pmCount += 1;
              if (a && p) fullCount += 1;
            }
            const totalPossible = Math.max(1, memberCount * 2);
            const ratio = (amCount + pmCount) / totalPossible;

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
                onClick={() => onSelectDate(cell.dateKey)}
                aria-label={`${formatShortDate(cell.dateKey)}: ${amCount}/${memberCount} AM, ${pmCount}/${memberCount} PM`}
              >
                <div className="cal-cell-top">
                  <span className="cal-day-num">{cell.dayNumber}</span>
                  {amCount + pmCount > 0 && (
                    <span className="cal-office-pct">{Math.round(ratio * 100)}%</span>
                  )}
                </div>

                <div className="cal-office-bars">
                  <div className="cal-office-row">
                    <span className="cal-office-lbl is-am">AM</span>
                    <div className="cal-office-track">
                      <div
                        className="cal-office-fill is-am"
                        style={{ width: `${memberCount ? (amCount / memberCount) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="cal-office-num">{amCount}</span>
                  </div>
                  <div className="cal-office-row">
                    <span className="cal-office-lbl is-pm">PM</span>
                    <div className="cal-office-track">
                      <div
                        className="cal-office-fill is-pm"
                        style={{ width: `${memberCount ? (pmCount / memberCount) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="cal-office-num">{pmCount}</span>
                  </div>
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
          <span className="day-inspector-hint">
            Click a teammate to inspect their calendar
          </span>
        </div>
        <div className="day-inspector-roster">
          {state.members.length === 0 ? (
            <span className="day-inspector-hint">No teammates registered yet.</span>
          ) : (
            state.members.map((member) => {
              const log = getDayLog(state.logs, member.id, selectedDate);
              const amDone = isSessionComplete(log.am);
              const pmDone = isSessionComplete(log.pm);
              const amProg = getSessionProgress(log.am);
              const pmProg = getSessionProgress(log.pm);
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
                    <span
                      className={`mini-pill is-am ${amDone ? 'is-done' : amProg > 0 ? 'is-partial' : ''}`}
                    >
                      AM{amDone ? '' : amProg > 0 ? ` ${amProg}/3` : ''}
                    </span>
                    <span
                      className={`mini-pill is-pm ${pmDone ? 'is-done' : pmProg > 0 ? 'is-partial' : ''}`}
                    >
                      PM{pmDone ? '' : pmProg > 0 ? ` ${pmProg}/3` : ''}
                    </span>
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
