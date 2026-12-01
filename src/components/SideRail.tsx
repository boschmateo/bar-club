import type { AppState, MemberStats, SessionPeriod, TeamTotals } from '../types';
import { SESSION_PERIODS } from '../types';
import { formatShortDate } from '../lib/dates';
import { getMemberPinnedBadge } from '../lib/badges';
import {
  formatExerciseTotal,
  getActiveExercises,
  getDayLog,
  getInitials,
  getSlotStatus,
  isSessionComplete,
} from '../lib/stats';
import { BadgeCoin2D } from './BadgeCoin2D';
import { CheckIcon, ExerciseGlyph, FlameIcon } from './Icons';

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

const SLOT_SHORT: Record<SessionPeriod, string> = { am: 'AM', pm: 'PM', night: 'NT' };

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
  const activeExercises = getActiveExercises(state.exercises);
  const requiredPerSession = state.settings.requiredExercisesPerSession;
  const isToday = selectedDate === todayKey;

  const counts: Record<SessionPeriod, number> = { am: 0, pm: 0, night: 0 };
  for (const m of state.members) {
    const day = getDayLog(state.logs, m.id, selectedDate);
    for (const slot of SESSION_PERIODS) {
      if (isSessionComplete(day[slot], activeExercises, requiredPerSession)) counts[slot] += 1;
    }
  }

  const ruleSubtitle =
    state.settings.streakRule === 'full'
      ? 'Requires all 3 (AM + PM + Night)'
      : state.settings.streakRule === 'two'
        ? 'Requires at least 2 of 3 sessions'
        : 'Requires at least 1 session';

  return (
    <aside className="side-rail" aria-label="Office roll call and streak standings">
      <section className="panel rollcall-panel">
        <div className="panel-head">
          <div>
            <h2>{isToday ? 'Today’s Roll Call' : formatShortDate(selectedDate)}</h2>
            <p className="panel-sub">
              {counts.am}/{state.members.length} AM · {counts.pm}/{state.members.length} PM ·{' '}
              {counts.night}/{state.members.length} Night
            </p>
          </div>
          <span className="rule-badge">
            {state.settings.schedule === 'weekdays' ? 'Mon–Fri' : 'Daily'}
          </span>
        </div>

        <ul className="rollcall-list">
          {rankedStats.map((item) => {
            const day = getDayLog(state.logs, item.member.id, selectedDate);
            const isActive = item.member.id === activeMemberId;
            const pinned = getMemberPinnedBadge(item.member, state.badges, state.userBadges);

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
                      {pinned && (
                        <span
                          className="rail-pinned-crest"
                          title={`Pinned badge: ${pinned.badge.name}`}
                        >
                          <BadgeCoin2D
                            shape={pinned.badge.shape}
                            material={pinned.badge.material}
                            icon={pinned.badge.icon}
                            size={16}
                          />
                        </span>
                      )}
                    </span>
                    <span className="rollcall-role">{item.member.role}</span>
                  </span>

                  <span className="rollcall-badges">
                    {SESSION_PERIODS.map((slot) => {
                      const st = getSlotStatus(day[slot], activeExercises, requiredPerSession);
                      return (
                        <span
                          key={slot}
                          className={`slot-pill is-${slot} ${st.done ? 'is-done' : st.completedCount > 0 ? 'is-partial' : ''}`}
                          title={`${SLOT_SHORT[slot]}: ${st.completedCount}/${st.requiredCount}${st.bonusCount > 0 ? ` (+${st.bonusCount} bonus)` : ''}`}
                        >
                          {st.done ? <CheckIcon size={10} /> : null}
                          <span>
                            {st.done
                              ? st.bonusCount > 0
                                ? `${SLOT_SHORT[slot]}+${st.bonusCount}`
                                : SLOT_SHORT[slot]
                              : st.completedCount > 0
                                ? `${st.completedCount}/${st.requiredCount}`
                                : SLOT_SHORT[slot]}
                          </span>
                        </span>
                      );
                    })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="panel standings-panel">
        <div className="panel-head">
          <div>
            <h2>Streak Standings</h2>
            <p className="panel-sub">{ruleSubtitle}</p>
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
                  <span
                    className={`rank-num ${idx === 0 && item.currentStreak > 0 ? 'is-leader' : ''}`}
                  >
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
                          className="recent-day is-three"
                          title={`${formatShortDate(day.dateKey)} — AM ${day.slots.am.done ? `done (${day.slots.am.completedCount}/${day.slots.am.requiredCount})` : `${day.slots.am.completedCount}/${day.slots.am.requiredCount}`}, PM ${day.slots.pm.done ? `done (${day.slots.pm.completedCount}/${day.slots.pm.requiredCount})` : `${day.slots.pm.completedCount}/${day.slots.pm.requiredCount}`}, Night ${day.slots.night.done ? `done (${day.slots.night.completedCount}/${day.slots.night.requiredCount})` : `${day.slots.night.completedCount}/${day.slots.night.requiredCount}`}`}
                        >
                          {SESSION_PERIODS.map((slot) => {
                            const st = day.slots[slot];
                            return (
                              <span
                                key={slot}
                                className={`recent-half is-${slot} ${st.done ? 'is-done' : st.completedCount > 0 ? 'is-partial' : ''}`}
                              />
                            );
                          })}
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
            {activeExercises.slice(0, 6).map((ex) => (
              <div key={ex.id} className="ledger-cell">
                <span className="ledger-val">
                  {formatExerciseTotal(teamTotals.exerciseTotals[ex.id] ?? 0, ex.unit)}
                </span>
                <span className="ledger-lbl">
                  <ExerciseGlyph kind={ex.icon} size={12} className="exercise-icon" />
                  <span>{ex.name}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </aside>
  );
}
