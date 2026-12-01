import type { AppState, MemberStats, TeamTotals } from '../types';
import { formatDuration, formatShortDate } from '../lib/dates';
import { getDayLog, getInitials, getSessionProgress, isSessionComplete } from '../lib/stats';
import { CheckIcon, FlameIcon } from './Icons';

interface SideRailProps {
  state: AppState;
  rankedStats: MemberStats[];
  teamTotals: TeamTotals;
  selectedDate: string;
  todayKey: string;
  activeMemberId: string;
  onSelectMember: (memberId: string) => void;
  onOpenLeaderboard: () => void;
}

export function SideRail({
  state,
  rankedStats,
  teamTotals,
  selectedDate,
  todayKey,
  activeMemberId,
  onSelectMember,
  onOpenLeaderboard,
}: SideRailProps) {
  const isToday = selectedDate === todayKey;

  let selectedAmDone = 0;
  let selectedPmDone = 0;
  for (const m of state.members) {
    const day = getDayLog(state.logs, m.id, selectedDate);
    if (isSessionComplete(day.am)) selectedAmDone += 1;
    if (isSessionComplete(day.pm)) selectedPmDone += 1;
  }

  return (
    <aside className="side-rail" aria-label="Office roll call and streak standings">
      {/* Live Roll Call */}
      <section className="panel rollcall-panel">
        <div className="panel-head">
          <div>
            <h2>{isToday ? 'Today’s Roll Call' : formatShortDate(selectedDate)}</h2>
            <p className="panel-sub">
              {selectedAmDone}/{state.members.length} AM · {selectedPmDone}/{state.members.length} PM checked in
            </p>
          </div>
          <span className="rule-badge">
            {state.settings.schedule === 'weekdays' ? 'Mon–Fri' : 'Daily'}
          </span>
        </div>

        <ul className="rollcall-list">
          {rankedStats.map((item) => {
            const day = getDayLog(state.logs, item.member.id, selectedDate);
            const amDone = isSessionComplete(day.am);
            const pmDone = isSessionComplete(day.pm);
            const amProg = getSessionProgress(day.am);
            const pmProg = getSessionProgress(day.pm);
            const isActive = item.member.id === activeMemberId;

            return (
              <li key={item.member.id}>
                <button
                  type="button"
                  className={`rollcall-row ${isActive ? 'is-active' : ''}`}
                  onClick={() => onSelectMember(item.member.id)}
                >
                  <span
                    className="avatar-dot avatar-sm"
                    style={{ backgroundColor: item.member.color }}
                    aria-hidden="true"
                  >
                    {getInitials(item.member.name)}
                  </span>
                  <span className="rollcall-person">
                    <span className="rollcall-name">
                      {item.member.name}
                      {isActive && <span className="you-tag">You</span>}
                    </span>
                    <span className="rollcall-role">{item.member.role}</span>
                  </span>

                  <span className="rollcall-badges">
                    <span
                      className={`slot-pill is-am ${amDone ? 'is-done' : amProg > 0 ? 'is-partial' : ''}`}
                      title={`AM: ${amProg}/3`}
                    >
                      {amDone ? <CheckIcon size={11} /> : null}
                      <span>{amDone ? 'AM' : amProg > 0 ? `${amProg}/3` : 'AM'}</span>
                    </span>
                    <span
                      className={`slot-pill is-pm ${pmDone ? 'is-done' : pmProg > 0 ? 'is-partial' : ''}`}
                      title={`PM: ${pmProg}/3`}
                    >
                      {pmDone ? <CheckIcon size={11} /> : null}
                      <span>{pmDone ? 'PM' : pmProg > 0 ? `${pmProg}/3` : 'PM'}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Streak Standings Ledger */}
      <section className="panel standings-panel">
        <div className="panel-head">
          <div>
            <h2>Streak Standings</h2>
            <p className="panel-sub">
              {state.settings.streakRule === 'full'
                ? 'Requires AM + PM per workday'
                : 'Requires AM or PM per workday'}
            </p>
          </div>
          <button type="button" className="link-btn" onClick={onOpenLeaderboard}>
            Full board
          </button>
        </div>

        <ol className="standings-list">
          {rankedStats.map((item, idx) => {
            const isActive = item.member.id === activeMemberId;
            return (
              <li key={item.member.id}>
                <button
                  type="button"
                  className={`standing-row ${isActive ? 'is-active' : ''}`}
                  onClick={() => onSelectMember(item.member.id)}
                >
                  <span className={`rank-num ${idx === 0 && item.currentStreak > 0 ? 'is-leader' : ''}`}>
                    {idx + 1}
                  </span>

                  <span className="standing-info">
                    <span className="standing-top">
                      <span className="standing-name">{item.member.name}</span>
                      <span className="standing-pct">{item.consistencyPct}% this mo</span>
                    </span>

                    <span className="recent-strip" aria-label="Last 5 workdays">
                      {item.recentFive.map((day) => (
                        <span
                          key={day.dateKey}
                          className="recent-day"
                          title={`${formatShortDate(day.dateKey)} — AM ${day.amDone ? 'done' : `${day.amPartial}/3`}, PM ${day.pmDone ? 'done' : `${day.pmPartial}/3`}`}
                        >
                          <span
                            className={`recent-half is-am ${day.amDone ? 'is-done' : day.amPartial > 0 ? 'is-partial' : ''}`}
                          />
                          <span
                            className={`recent-half is-pm ${day.pmDone ? 'is-done' : day.pmPartial > 0 ? 'is-partial' : ''}`}
                          />
                        </span>
                      ))}
                    </span>
                  </span>

                  <span className={`streak-readout ${item.currentStreak > 0 ? 'is-hot' : ''}`}>
                    <FlameIcon size={13} />
                    <span className="streak-val">{item.currentStreak}</span>
                    <span className="streak-unit">d</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="team-ledger-footer">
          <div className="ledger-title">Office All-Time Tally</div>
          <div className="ledger-grid">
            <div className="ledger-cell">
              <span className="ledger-val">{teamTotals.pullUps.toLocaleString()}</span>
              <span className="ledger-lbl">Pull-ups</span>
            </div>
            <div className="ledger-cell">
              <span className="ledger-val">{formatDuration(teamTotals.hangSeconds)}</span>
              <span className="ledger-lbl">Hang time</span>
            </div>
            <div className="ledger-cell">
              <span className="ledger-val">{teamTotals.pushUps.toLocaleString()}</span>
              <span className="ledger-lbl">Push-ups</span>
            </div>
          </div>
        </div>
      </section>
    </aside>
  );
}
