import { useState } from 'react';
import type { AppState, MemberStats, SessionPeriod } from '../types';
import {
  formatMonthHeading,
  formatShortDate,
  formatWeekdayShort,
  getDaysInMonth,
  getRecentWorkdays,
  isWeekendKey,
  parseDateKey,
} from '../lib/dates';
import { getDayLog, getInitials, getSessionProgress, isSessionComplete } from '../lib/stats';
import { CheckIcon, FlameIcon } from './Icons';

interface WallMatrixProps {
  state: AppState;
  rankedStats: MemberStats[];
  todayKey: string;
  currentUserId: string | null;
  onToggleOwnSession: (dateKey: string, period: SessionPeriod) => void;
  onInspectMemberOnBoard: (dateKey: string, memberId: string) => void;
}

export function WallMatrix({
  state,
  rankedStats,
  todayKey,
  currentUserId,
  onToggleOwnSession,
  onInspectMemberOnBoard,
}: WallMatrixProps) {
  const [rangeMode, setRangeMode] = useState<'recent14' | 'month'>('recent14');
  const [showWeekends, setShowWeekends] = useState(state.settings.schedule === 'everyday');

  const todayParsed = parseDateKey(todayKey);
  const currentYear = todayParsed.getFullYear();
  const currentMonth = todayParsed.getMonth();

  const dateKeys =
    rangeMode === 'recent14'
      ? getRecentWorkdays(todayKey, 14, showWeekends)
      : getDaysInMonth(currentYear, currentMonth).filter(
          (k) => k <= todayKey && (showWeekends || !isWeekendKey(k)),
        );

  return (
    <section className="panel matrix-panel" aria-label="Office wall tally matrix">
      <div className="panel-head matrix-head">
        <div>
          <h1>Office Wall Matrix</h1>
          <p className="panel-sub">
            {rangeMode === 'recent14'
              ? `Last ${dateKeys.length} ${showWeekends ? 'days' : 'office days'} side by side.`
              : `${formatMonthHeading(currentYear, currentMonth)} to date.`}{' '}
            {currentUserId
              ? 'Click any AM or PM half on your highlighted row to toggle.'
              : 'Sign in to toggle your own sessions directly from the grid.'}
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

      <div className="matrix-scroll">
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
              <th className="matrix-col-stat">Best</th>
              <th className="matrix-col-stat">Month %</th>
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
                    const amDone = isSessionComplete(log.am);
                    const pmDone = isSessionComplete(log.pm);
                    const amProg = getSessionProgress(log.am);
                    const pmProg = getSessionProgress(log.pm);
                    const full = amDone && pmDone;
                    const wknd = isWeekendKey(dateKey);

                    return (
                      <td
                        key={dateKey}
                        className={`matrix-cell-day ${dateKey === todayKey ? 'is-today' : ''} ${wknd ? 'is-weekend' : ''}`}
                      >
                        <div className={`matrix-tile ${full ? 'is-full' : ''}`}>
                          <button
                            type="button"
                            className={`matrix-half is-am ${amDone ? 'is-done' : amProg > 0 ? 'is-partial' : ''} ${!isMe ? 'is-readonly' : ''}`}
                            disabled={!isMe}
                            onClick={() => isMe && onToggleOwnSession(dateKey, 'am')}
                            title={`${item.member.name} · ${formatShortDate(dateKey)} AM: ${amDone ? 'Complete' : `${amProg}/3`}${isMe ? ' (click to toggle)' : ''}`}
                            aria-label={`${item.member.name} morning session for ${formatShortDate(dateKey)}`}
                          >
                            {amDone ? <CheckIcon size={10} /> : amProg > 0 ? amProg : ''}
                          </button>
                          <button
                            type="button"
                            className={`matrix-half is-pm ${pmDone ? 'is-done' : pmProg > 0 ? 'is-partial' : ''} ${!isMe ? 'is-readonly' : ''}`}
                            disabled={!isMe}
                            onClick={() => isMe && onToggleOwnSession(dateKey, 'pm')}
                            title={`${item.member.name} · ${formatShortDate(dateKey)} PM: ${pmDone ? 'Complete' : `${pmProg}/3`}${isMe ? ' (click to toggle)' : ''}`}
                            aria-label={`${item.member.name} afternoon session for ${formatShortDate(dateKey)}`}
                          >
                            {pmDone ? <CheckIcon size={10} /> : pmProg > 0 ? pmProg : ''}
                          </button>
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
                  <td className="matrix-cell-stat">{item.bestStreak}d</td>
                  <td className="matrix-cell-stat">{item.consistencyPct}%</td>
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
            Left = Morning (AM)
          </span>
          <span className="legend-item">
            <span className="legend-swatch is-pm" />
            Right = Afternoon (PM)
          </span>
          <span className="legend-item">
            <span className="legend-swatch is-full" />
            Emerald border = Full Day (2/2)
          </span>
        </div>
        <span className="matrix-tip">Each athlete can only toggle their own sessions.</span>
      </div>
    </section>
  );
}
