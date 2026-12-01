import { useMemo, useState } from 'react';
import type {
  AppState,
  BadgeDefinition,
  LeaderboardPeriod,
  Member,
  UserBadge,
} from '../types';
import { addDays, formatShortDate, isWeekendKey } from '../lib/dates';
import {
  formatEdition,
  getMemberPinnedBadge,
  getMemberUnlockedBadgeMap,
} from '../lib/badges';
import {
  computeMemberStats,
  computeTeamTotals,
  formatExerciseAmount,
  formatExerciseTotal,
  getActiveExercises,
  getCompletedSessionsForDay,
  getDayLog,
  getInitials,
  getUserExerciseTarget,
  sortLeaderboard,
} from '../lib/stats';
import { BadgeCoin2D } from './BadgeCoin2D';
import { TrophyCasePanel } from './TrophyCasePanel';
import { ExerciseGlyph, FlameIcon, MoonNightIcon, SunAmIcon, SunsetPmIcon } from './Icons';

interface LeaderboardViewProps {
  state: AppState;
  todayKey: string;
  activeMemberId: string;
  initialTab?: 'standings' | 'trophies';
  initialTrophyMemberId?: string;
  onSelectMember: (memberId: string) => void;
  onInspectBadge: (badge: BadgeDefinition, owner: Member, award: UserBadge | null) => void;
}

type SortKey = 'streak' | 'sessions' | 'consistency' | 'best';

export function LeaderboardView({
  state,
  todayKey,
  activeMemberId,
  initialTab = 'standings',
  initialTrophyMemberId,
  onSelectMember,
  onInspectBadge,
}: LeaderboardViewProps) {
  const [subTab, setSubTab] = useState<'standings' | 'trophies'>(initialTab);
  const [trophyMemberId, setTrophyMemberId] = useState<string>(
    () => initialTrophyMemberId || activeMemberId || state.members[0]?.id || '',
  );
  const [period, setPeriod] = useState<LeaderboardPeriod>('month');
  const [sortBy, setSortBy] = useState<SortKey>('streak');
  const [heatmapTarget, setHeatmapTarget] = useState<string>('office');
  const [selectedHeatDate, setSelectedHeatDate] = useState<string | null>(null);

  const activeExercises = useMemo(() => getActiveExercises(state.exercises), [state.exercises]);
  const requiredPerSession = state.settings.requiredExercisesPerSession;

  const stats = useMemo(() => {
    const raw = state.members.map((m) =>
      computeMemberStats(m, state.exercises, state.logs, todayKey, state.settings, period),
    );
    const baseSorted = sortLeaderboard(raw);
    if (sortBy === 'streak') return baseSorted;
    return [...baseSorted].sort((a, b) => {
      if (sortBy === 'sessions') return b.totalSessions - a.totalSessions;
      if (sortBy === 'consistency') return b.consistencyPct - a.consistencyPct;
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
  const nightLeader = [...stats].sort((a, b) => b.nightSessions - a.nightSessions)[0];

  const sessionGoal = Math.max(50, Math.ceil((teamTotals.totalSessions + 1) / 50) * 50);
  const sessionGoalPct = Math.min(100, Math.round((teamTotals.totalSessions / sessionGoal) * 100));

  const heatmapDays = useMemo(() => {
    const days: string[] = [];
    for (let i = 90; i >= 0; i--) {
      days.push(addDays(todayKey, -i));
    }
    return days;
  }, [todayKey]);

  const periodLabel =
    period === 'week' ? 'This Week' : period === 'month' ? 'This Month' : 'All Time';

  const totalUnlockedCount = (state.userBadges ?? []).length;

  const openMemberTrophies = (memberId: string) => {
    setTrophyMemberId(memberId);
    setSubTab('trophies');
  };

  return (
    <div className="leaderboard-layout">
      <div className="leaderboard-subnav">
        <div className="seg-control" role="tablist" aria-label="Standings or Trophy Case">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'standings'}
            className={`seg-btn ${subTab === 'standings' ? 'is-active' : ''}`}
            onClick={() => setSubTab('standings')}
          >
            Standings &amp; Map
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'trophies'}
            className={`seg-btn ${subTab === 'trophies' ? 'is-active' : ''}`}
            onClick={() => setSubTab('trophies')}
          >
            3D Trophy Case ({totalUnlockedCount})
          </button>
        </div>
      </div>

      {subTab === 'trophies' ? (
        <TrophyCasePanel
          state={state}
          todayKey={todayKey}
          selectedMemberId={trophyMemberId || activeMemberId || state.members[0]?.id || ''}
          onChangeMemberId={setTrophyMemberId}
          onInspectBadge={onInspectBadge}
        />
      ) : (
        <>
          <section className="panel milestones-panel" aria-label="Office highlights">
        <div className="panel-head">
          <div>
            <h1>Office Standings &amp; Records</h1>
            <p className="panel-sub">
              Everyone is ranked on streaks &amp; consistency against their own progressive targets ({periodLabel}).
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
            <span className="highlight-icon is-night">
              <MoonNightIcon size={15} />
            </span>
            <div className="highlight-copy">
              <span className="highlight-label">Night Finisher</span>
              <span className="highlight-value">
                {nightLeader && nightLeader.nightSessions > 0
                  ? `${nightLeader.member.name} · ${nightLeader.nightSessions} Night`
                  : 'No Night sets yet'}
              </span>
            </div>
          </div>
        </div>

        <div className="office-goal-bar">
          <div className="office-goal-top">
            <span className="office-goal-title">
              Shared Office Target ({periodLabel}):{' '}
              <strong>
                {teamTotals.totalSessions.toLocaleString()} / {sessionGoal.toLocaleString()} completed sets
              </strong>
            </span>
            <span className="office-goal-stats">
              {activeExercises.map((ex) => (
                <span key={ex.id} className="office-goal-ex-chip">
                  <ExerciseGlyph kind={ex.icon} size={12} className="exercise-icon" />
                  <span>
                    {formatExerciseTotal(teamTotals.exerciseTotals[ex.id] ?? 0, ex.unit)}{' '}
                    {ex.name.toLowerCase()}
                  </span>
                </span>
              ))}
            </span>
          </div>
          <div className="office-goal-track">
            <div
              className="office-goal-fill"
              style={{ transform: `scaleX(${sessionGoalPct / 100})` }}
            />
          </div>
        </div>
      </section>

      <section className="panel standings-table-panel" aria-label="Full leaderboard table">
        <div className="mobile-standings-wrap">
          <div className="mobile-sort-bar" role="group" aria-label="Sort standings by">
            <span className="mobile-sort-label">Sort:</span>
            {(
              [
                ['streak', 'Streak'],
                ['best', 'Best'],
                ['sessions', 'Sets'],
                ['consistency', 'Rate'],
              ] as Array<[SortKey, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`mobile-sort-pill ${sortBy === key ? 'is-active' : ''}`}
                onClick={() => setSortBy(key)}
                aria-pressed={sortBy === key}
              >
                {label}
              </button>
            ))}
          </div>

          <ol className="mobile-standings-list">
            {stats.map((row, idx) => {
              const isMe = row.member.id === activeMemberId;
              const pinned = getMemberPinnedBadge(row.member, state.badges, state.userBadges);
              const badgeCount = getMemberUnlockedBadgeMap(state.userBadges, row.member.id).size;
              return (
                <li key={row.member.id}>
                  <button
                    type="button"
                    className={`mobile-standing-card ${isMe ? 'is-active-row' : ''}`}
                    onClick={() => onSelectMember(row.member.id)}
                  >
                    <div className="mobile-standing-top">
                      <span
                        className={`rank-num ${idx === 0 && row.currentStreak > 0 ? 'is-leader' : ''}`}
                      >
                        {idx + 1}
                      </span>
                      <span
                        className="avatar-dot avatar-sm"
                        style={{ backgroundColor: row.member.color }}
                        aria-hidden="true"
                      >
                        {getInitials(row.member.name)}
                      </span>
                      <div className="mobile-standing-identity">
                        <span className="mobile-standing-name">
                          <strong>{row.member.name}</strong>
                          {isMe && <span className="you-tag">You</span>}
                          {pinned && (
                            <span className="pinned-badge-chip">
                              <BadgeCoin2D
                                shape={pinned.badge.shape}
                                material={pinned.badge.material}
                                icon={pinned.badge.icon}
                                size={14}
                              />
                              <span>{pinned.badge.name}</span>
                            </span>
                          )}
                        </span>
                        <span className="table-role">
                          {row.member.role}
                          {badgeCount > 0 ? ` · ${badgeCount} ${badgeCount === 1 ? 'badge' : 'badges'}` : ''}
                        </span>
                      </div>
                      <div className="mobile-standing-streak">
                        <span className={`streak-readout ${row.currentStreak > 0 ? 'is-hot' : ''}`}>
                          <FlameIcon size={13} />
                          <span className="streak-val">{row.currentStreak}</span>
                          <span className="streak-unit">d</span>
                        </span>
                        <span className="mobile-standing-best">Best {row.bestStreak}d</span>
                      </div>
                    </div>

                    <div className="mobile-standing-metrics">
                      <span className="mobile-metric-chip">
                        <strong>{row.totalSessions}</strong> sets{' '}
                        <span className="muted-split">
                          ({row.amSessions}/{row.pmSessions}/{row.nightSessions})
                        </span>
                      </span>
                      <span className="mobile-metric-chip">
                        <strong>{row.fullDays}</strong> 3/3 days
                      </span>
                      {[...activeExercises]
                        .sort((a, b) => {
                          const aHas = (row.exerciseTotals[a.id] ?? 0) > 0 ? 1 : 0;
                          const bHas = (row.exerciseTotals[b.id] ?? 0) > 0 ? 1 : 0;
                          return bHas - aHas;
                        })
                        .slice(0, 3)
                        .map((ex) => (
                          <span key={ex.id} className="mobile-metric-chip is-exercise">
                            <ExerciseGlyph kind={ex.icon} size={12} className="exercise-icon" />
                            <strong>
                              {formatExerciseTotal(row.exerciseTotals[ex.id] ?? 0, ex.unit)}
                            </strong>{' '}
                            {ex.name}
                          </span>
                        ))}
                    </div>

                    <div className="mobile-standing-consistency">
                      <div className="consistency-bar">
                        <div
                          className="consistency-fill"
                          style={{ width: `${row.consistencyPct}%` }}
                        />
                      </div>
                      <span className="mobile-consistency-val">{row.consistencyPct}% rate</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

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
                    Sets (AM/PM/NT)
                  </button>
                </th>
                <th>3/3 Days</th>
                {activeExercises.map((ex) => (
                  <th key={ex.id}>
                    <span className="th-exercise">
                      <ExerciseGlyph kind={ex.icon} size={13} className="exercise-icon" />
                      <span>{ex.name}</span>
                    </span>
                  </th>
                ))}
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
                const currentTargetLine = activeExercises
                  .slice(0, 4)
                  .map((ex) => {
                    const { target } = getUserExerciseTarget(row.member, ex, todayKey);
                    return formatExerciseAmount(target, ex.unit);
                  })
                  .join(' / ');
                const extraTargetsCount = Math.max(0, activeExercises.length - 4);
                const progressing = activeExercises.filter((ex) => ex.weeklyIncrement > 0);
                const memberAllHolding =
                  progressing.length > 0 &&
                  progressing.every(
                    (ex) => getUserExerciseTarget(row.member, ex, todayKey).isHolding,
                  );

                const pinned = getMemberPinnedBadge(row.member, state.badges, state.userBadges);
                const badgeCount = getMemberUnlockedBadgeMap(state.userBadges, row.member.id).size;

                return (
                  <tr key={row.member.id} className={isMe ? 'is-active-row' : ''}>
                    <td className="num-col rank-col">{idx + 1}</td>
                    <td>
                      <div className="table-person-wrap">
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
                            <span className="table-person-name-line">
                              <strong>{row.member.name}</strong>
                              {isMe && <span className="you-tag">You</span>}
                              {pinned && (
                                <span
                                  className="pinned-badge-chip"
                                  title={`${pinned.badge.name} ${formatEdition(pinned.award.editionNumber)}`}
                                >
                                  <BadgeCoin2D
                                    shape={pinned.badge.shape}
                                    material={pinned.badge.material}
                                    icon={pinned.badge.icon}
                                    size={14}
                                  />
                                  <span>{pinned.badge.name}</span>
                                </span>
                              )}
                            </span>
                            <span className="table-role">
                              {row.member.role} · This wk: {currentTargetLine}
                              {extraTargetsCount > 0 ? ` +${extraTargetsCount}` : ''}
                              {memberAllHolding ? ' · Holding' : ''}
                            </span>
                          </span>
                        </button>
                        {badgeCount > 0 && (
                          <button
                            type="button"
                            className="badge-count-link"
                            title={`Open ${row.member.name}'s 3D Trophy Case`}
                            onClick={() => openMemberTrophies(row.member.id)}
                          >
                            {badgeCount} {badgeCount === 1 ? 'badge' : 'badges'}
                          </button>
                        )}
                      </div>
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
                        ({row.amSessions}/{row.pmSessions}/{row.nightSessions})
                      </span>
                    </td>
                    <td className="num-col">{row.fullDays}</td>
                    {activeExercises.map((ex) => (
                      <td key={ex.id} className="num-col">
                        {formatExerciseTotal(row.exerciseTotals[ex.id] ?? 0, ex.unit)}
                      </td>
                    ))}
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

      <section className="panel heatmap-panel" aria-label="90-day activity heatmap">
        <div className="panel-head">
          <div>
            <h2>90-Day Consistency Map</h2>
            <p className="panel-sub">Tap any square to inspect a day over the past 13 weeks.</p>
          </div>
          <div className="heatmap-select-wrap">
            <label className="sr-only" htmlFor="heatmap-person">
              Heatmap view
            </label>
            <select
              id="heatmap-person"
              className="select-input"
              value={heatmapTarget}
              onChange={(e) => {
                setHeatmapTarget(e.target.value);
                setSelectedHeatDate(null);
              }}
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

        <div className="heatmap-grid" role="group" aria-label="90-day activity map">
          {heatmapDays.map((dateKey) => {
            const wknd = isWeekendKey(dateKey);
            let level = 0;
            let title = formatShortDate(dateKey);

            if (heatmapTarget === 'office') {
              let done = 0;
              const max = Math.max(1, state.members.length * 3);
              for (const m of state.members) {
                done += getCompletedSessionsForDay(
                  getDayLog(state.logs, m.id, dateKey),
                  activeExercises,
                  requiredPerSession,
                );
              }
              const pct = done / max;
              level = done === 0 ? 0 : pct >= 0.85 ? 4 : pct >= 0.55 ? 3 : pct >= 0.25 ? 2 : 1;
              title = `${formatShortDate(dateKey)}: ${done}/${max} office sessions`;
            } else {
              const count = getCompletedSessionsForDay(
                getDayLog(state.logs, heatmapTarget, dateKey),
                activeExercises,
                requiredPerSession,
              );
              level = count === 3 ? 4 : count === 2 ? 3 : count === 1 ? 2 : 0;
              title = `${formatShortDate(dateKey)}: ${count}/3 sessions`;
            }

            const isSelected = selectedHeatDate === dateKey;

            return (
              <button
                key={dateKey}
                type="button"
                className={`heat-cell lvl-${level} ${wknd ? 'is-weekend' : ''} ${dateKey === todayKey ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}`}
                title={title}
                aria-label={title}
                aria-pressed={isSelected}
                onClick={() => setSelectedHeatDate(isSelected ? null : dateKey)}
              />
            );
          })}
        </div>

        <div className="heatmap-footer">
          <span className="heatmap-detail" aria-live="polite">
            {(() => {
              const inspectKey = selectedHeatDate ?? todayKey;
              if (heatmapTarget === 'office') {
                let done = 0;
                const max = Math.max(1, state.members.length * 3);
                for (const m of state.members) {
                  done += getCompletedSessionsForDay(
                    getDayLog(state.logs, m.id, inspectKey),
                    activeExercises,
                    requiredPerSession,
                  );
                }
                return `${formatShortDate(inspectKey)} · ${done}/${max} office sets`;
              }
              const count = getCompletedSessionsForDay(
                getDayLog(state.logs, heatmapTarget, inspectKey),
                activeExercises,
                requiredPerSession,
              );
              return `${formatShortDate(inspectKey)} · ${count}/3 sets`;
            })()}
          </span>

          <div className="heatmap-legend">
            <span>Rest</span>
            <span className="heat-cell lvl-0" />
            <span className="heat-cell lvl-2" />
            <span className="heat-cell lvl-3" />
            <span className="heat-cell lvl-4" />
            <span>3/3 Sweep</span>
          </div>
        </div>
      </section>
        </>
      )}
    </div>
  );
}
