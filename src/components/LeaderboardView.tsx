import { useMemo, useState } from 'react';
import type { AppState, LeaderboardPeriod } from '../types';
import { addDays, formatDuration, formatShortDate, isWeekendKey } from '../lib/dates';
import {
  computeMemberStats,
  computeTeamTotals,
  getDayLog,
  getInitials,
  isSessionComplete,
  sortLeaderboard,
} from '../lib/stats';
import { FlameIcon, SunAmIcon, SunsetPmIcon, TrophyIcon } from './Icons';

interface LeaderboardViewProps {
  state: AppState;
  todayKey: string;
  activeMemberId: string;
  onSelectMember: (memberId: string) => void;
}

type SortKey = 'streak' | 'sessions' | 'consistency' | 'pullUps' | 'best';

export function LeaderboardView({
  state,
  todayKey,
  activeMemberId,
  onSelectMember,
}: LeaderboardViewProps) {
  const [period, setPeriod] = useState<LeaderboardPeriod>('month');
  const [sortBy, setSortBy] = useState<SortKey>('streak');
  const [heatmapTarget, setHeatmapTarget] = useState<string>('office');

  const stats = useMemo(() => {
    const raw = state.members.map((m) =>
      computeMemberStats(m, state.logs, todayKey, state.settings, period),
    );
    const baseSorted = sortLeaderboard(raw);
    if (sortBy === 'streak') return baseSorted;
    return [...baseSorted].sort((a, b) => {
      if (sortBy === 'sessions') return b.totalSessions - a.totalSessions;
      if (sortBy === 'consistency') return b.consistencyPct - a.consistencyPct;
      if (sortBy === 'pullUps') return b.pullUps - a.pullUps;
      if (sortBy === 'best') return b.bestStreak - a.bestStreak;
      return 0;
    });
  }, [state, todayKey, period, sortBy]);

  const teamTotals = useMemo(
    () => computeTeamTotals(state, todayKey, period),
    [state, todayKey, period],
  );

  const streakLeader = [...stats].sort((a, b) => b.currentStreak - a.currentStreak)[0];
  const morningLeader = [...stats].sort((a, b) => b.amSessions - a.amSessions)[0];
  const afternoonLeader = [...stats].sort((a, b) => b.pmSessions - a.pmSessions)[0];
  const consistencyLeader = [...stats].sort((a, b) => b.consistencyPct - a.consistencyPct)[0];

  // Next clean team milestone for Pull-ups (multiples of 500)
  const pullUpGoal = Math.max(500, Math.ceil((teamTotals.pullUps + 1) / 500) * 500);
  const pullUpGoalPct = Math.min(100, Math.round((teamTotals.pullUps / pullUpGoal) * 100));

  // Build 13-week (91-day) heatmap grid ending on today
  const heatmapDays = useMemo(() => {
    const days: string[] = [];
    for (let i = 90; i >= 0; i--) {
      days.push(addDays(todayKey, -i));
    }
    return days;
  }, [todayKey]);

  const periodLabel =
    period === 'week' ? 'This Week' : period === 'month' ? 'This Month' : 'All Time';

  return (
    <div className="leaderboard-layout">
      {/* Top Strip: Office Milestones & Collective Goal */}
      <section className="panel milestones-panel" aria-label="Office highlights">
        <div className="panel-head">
          <div>
            <h1>Office Standings &amp; Records</h1>
            <p className="panel-sub">
              Friendly rivalry plus shared team volume ({periodLabel}).
            </p>
          </div>

          <div className="seg-control" role="tablist" aria-label="Leaderboard time period">
            {(['week', 'month', 'all'] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="tab"
                aria-selected={period === p}
                className={`seg-btn ${period === p ? 'is-active' : ''}`}
                onClick={() => setPeriod(p)}
              >
                {p === 'week' ? 'This Week' : p === 'month' ? 'This Month' : 'All Time'}
              </button>
            ))}
          </div>
        </div>

        <div className="highlights-bar">
          <div className="highlight-cell">
            <span className="highlight-icon is-emerald">
              <FlameIcon size={15} />
            </span>
            <div className="highlight-copy">
              <span className="highlight-label">Longest Active Streak</span>
              <span className="highlight-value">
                {streakLeader && streakLeader.currentStreak > 0
                  ? `${streakLeader.member.name} · ${streakLeader.currentStreak} days`
                  : 'Up for grabs'}
              </span>
            </div>
          </div>

          <div className="highlight-cell">
            <span className="highlight-icon is-am">
              <SunAmIcon size={15} />
            </span>
            <div className="highlight-copy">
              <span className="highlight-label">Morning Machine</span>
              <span className="highlight-value">
                {morningLeader && morningLeader.amSessions > 0
                  ? `${morningLeader.member.name} · ${morningLeader.amSessions} AM`
                  : 'No AM sets yet'}
              </span>
            </div>
          </div>

          <div className="highlight-cell">
            <span className="highlight-icon is-pm">
              <SunsetPmIcon size={15} />
            </span>
            <div className="highlight-copy">
              <span className="highlight-label">Afternoon Closer</span>
              <span className="highlight-value">
                {afternoonLeader && afternoonLeader.pmSessions > 0
                  ? `${afternoonLeader.member.name} · ${afternoonLeader.pmSessions} PM`
                  : 'No PM sets yet'}
              </span>
            </div>
          </div>

          <div className="highlight-cell">
            <span className="highlight-icon is-ink">
              <TrophyIcon size={15} />
            </span>
            <div className="highlight-copy">
              <span className="highlight-label">Most Consistent</span>
              <span className="highlight-value">
                {consistencyLeader && consistencyLeader.consistencyPct > 0
                  ? `${consistencyLeader.member.name} · ${consistencyLeader.consistencyPct}%`
                  : '—'}
              </span>
            </div>
          </div>
        </div>

        <div className="office-goal-bar">
          <div className="office-goal-top">
            <span className="office-goal-title">
              Shared Office Target ({periodLabel}):{' '}
              <strong>
                {teamTotals.pullUps.toLocaleString()} / {pullUpGoal.toLocaleString()} pull-ups
              </strong>
            </span>
            <span className="office-goal-stats">
              {formatDuration(teamTotals.hangSeconds)} hanging · {teamTotals.pushUps.toLocaleString()} push-ups · {teamTotals.totalSessions} total sets
            </span>
          </div>
          <div className="office-goal-track">
            <div
              className="office-goal-fill"
              style={{ transform: `scaleX(${pullUpGoalPct / 100})` }}
            />
          </div>
        </div>
      </section>

      {/* Main Sortable Standings Table */}
      <section className="panel standings-table-panel" aria-label="Full leaderboard table">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Teammate</th>
                <th>
                  <button
                    type="button"
                    className={`sort-th ${sortBy === 'streak' ? 'is-sorted' : ''}`}
                    onClick={() => setSortBy('streak')}
                  >
                    Streak
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className={`sort-th ${sortBy === 'best' ? 'is-sorted' : ''}`}
                    onClick={() => setSortBy('best')}
                  >
                    Best
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className={`sort-th ${sortBy === 'sessions' ? 'is-sorted' : ''}`}
                    onClick={() => setSortBy('sessions')}
                  >
                    Sets (AM / PM)
                  </button>
                </th>
                <th>Full Days</th>
                <th>
                  <button
                    type="button"
                    className={`sort-th ${sortBy === 'pullUps' ? 'is-sorted' : ''}`}
                    onClick={() => setSortBy('pullUps')}
                  >
                    Pull-ups
                  </button>
                </th>
                <th>Hang Time</th>
                <th>Push-ups</th>
                <th>
                  <button
                    type="button"
                    className={`sort-th ${sortBy === 'consistency' ? 'is-sorted' : ''}`}
                    onClick={() => setSortBy('consistency')}
                  >
                    Consistency
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {stats.map((row, idx) => {
                const isMe = row.member.id === activeMemberId;
                return (
                  <tr key={row.member.id} className={isMe ? 'is-active-row' : ''}>
                    <td className="num-col rank-col">{idx + 1}</td>
                    <td>
                      <button
                        type="button"
                        className="table-person-btn"
                        onClick={() => onSelectMember(row.member.id)}
                      >
                        <span
                          className="avatar-dot avatar-sm"
                          style={{ backgroundColor: row.member.color }}
                          aria-hidden="true"
                        >
                          {getInitials(row.member.name)}
                        </span>
                        <span>
                          <strong>{row.member.name}</strong>
                          {isMe && <span className="you-tag">You</span>}
                          <span className="table-role">{row.member.role}</span>
                        </span>
                      </button>
                    </td>
                    <td className="num-col">
                      <span className={`streak-inline ${row.currentStreak > 0 ? 'is-hot' : ''}`}>
                        <FlameIcon size={12} />
                        {row.currentStreak}d
                      </span>
                    </td>
                    <td className="num-col">{row.bestStreak}d</td>
                    <td className="num-col">
                      <strong>{row.totalSessions}</strong>{' '}
                      <span className="muted-split">
                        ({row.amSessions}/{row.pmSessions})
                      </span>
                    </td>
                    <td className="num-col">{row.fullDays}</td>
                    <td className="num-col">{row.pullUps.toLocaleString()}</td>
                    <td className="num-col">{formatDuration(row.hangSeconds)}</td>
                    <td className="num-col">{row.pushUps.toLocaleString()}</td>
                    <td className="num-col">
                      <div className="consistency-cell">
                        <div className="consistency-bar">
                          <div
                            className="consistency-fill"
                            style={{ width: `${row.consistencyPct}%` }}
                          />
                        </div>
                        <span>{row.consistencyPct}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 90-Day Season Heatmap */}
      <section className="panel heatmap-panel" aria-label="90-day activity heatmap">
        <div className="panel-head">
          <div>
            <h2>90-Day Consistency Map</h2>
            <p className="panel-sub">
              Every square is one day over the past 13 weeks.
            </p>
          </div>
          <div className="heatmap-select-wrap">
            <label className="sr-only" htmlFor="heatmap-person">
              Heatmap view
            </label>
            <select
              id="heatmap-person"
              className="select-input"
              value={heatmapTarget}
              onChange={(e) => setHeatmapTarget(e.target.value)}
            >
              <option value="office">Whole Office Combined</option>
              {state.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="heatmap-grid" role="img" aria-label="90-day activity map">
          {heatmapDays.map((dateKey) => {
            const wknd = isWeekendKey(dateKey);
            let level = 0;
            let title = formatShortDate(dateKey);

            if (heatmapTarget === 'office') {
              let done = 0;
              const max = Math.max(1, state.members.length * 2);
              for (const m of state.members) {
                const d = getDayLog(state.logs, m.id, dateKey);
                if (isSessionComplete(d.am)) done += 1;
                if (isSessionComplete(d.pm)) done += 1;
              }
              const pct = done / max;
              level = done === 0 ? 0 : pct >= 0.8 ? 4 : pct >= 0.5 ? 3 : pct >= 0.25 ? 2 : 1;
              title = `${formatShortDate(dateKey)}: ${done}/${max} office sessions`;
            } else {
              const d = getDayLog(state.logs, heatmapTarget, dateKey);
              const am = isSessionComplete(d.am);
              const pm = isSessionComplete(d.pm);
              level = am && pm ? 4 : am ? 2 : pm ? 3 : 0;
              title = `${formatShortDate(dateKey)}: ${am && pm ? 'Full Day (AM+PM)' : am ? 'AM only' : pm ? 'PM only' : 'Rest / No log'}`;
            }

            return (
              <span
                key={dateKey}
                className={`heat-cell lvl-${level} ${wknd ? 'is-weekend' : ''} ${dateKey === todayKey ? 'is-today' : ''}`}
                title={title}
              />
            );
          })}
        </div>

        <div className="heatmap-legend">
          <span>Less</span>
          <span className="heat-cell lvl-0" />
          <span className="heat-cell lvl-1" />
          <span className="heat-cell lvl-2" />
          <span className="heat-cell lvl-3" />
          <span className="heat-cell lvl-4" />
          <span>Full Day</span>
        </div>
      </section>
    </div>
  );
}
