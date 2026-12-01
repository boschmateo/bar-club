import { useMemo, useState } from 'react';
import type { AppState, BadgeDefinition, Member, UserBadge } from '../types';
import {
  PHYSICAL_STATUS_LABELS,
  evaluateClientBadgeProgress,
  formatBadgeDate,
  formatEdition,
  getMemberUnlockedBadgeMap,
} from '../lib/badges';
import { getInitials } from '../lib/stats';
import { BadgeCoin2D } from './BadgeCoin2D';

type TrophyFilter = 'all' | 'unlocked' | 'physical' | 'locked';

interface TrophyCasePanelProps {
  state: AppState;
  todayKey: string;
  selectedMemberId: string;
  onChangeMemberId: (memberId: string) => void;
  onInspectBadge: (badge: BadgeDefinition, owner: Member, award: UserBadge | null) => void;
}

export function TrophyCasePanel({
  state,
  todayKey,
  selectedMemberId,
  onChangeMemberId,
  onInspectBadge,
}: TrophyCasePanelProps) {
  const [filter, setFilter] = useState<TrophyFilter>('all');

  const owner =
    state.members.find((m) => m.id === selectedMemberId) ??
    state.currentUser ??
    state.members[0] ??
    null;

  const unlockedMap = useMemo(
    () => (owner ? getMemberUnlockedBadgeMap(state.userBadges, owner.id) : new Map<string, UserBadge>()),
    [state.userBadges, owner],
  );

  // Show active badges plus any archived badge that this member already unlocked (permanent collection)
  const visibleCatalog = useMemo(() => {
    const all = state.badges ?? [];
    return all.filter((b) => b.active || unlockedMap.has(b.id));
  }, [state.badges, unlockedMap]);

  const counts = useMemo(() => {
    let unlocked = 0;
    let physical = 0;
    let printedHanded = 0;
    let locked = 0;
    for (const b of visibleCatalog) {
      const award = unlockedMap.get(b.id);
      if (award) {
        unlocked += 1;
        if (b.isPhysical && award.physicalStatus === 'handed_over') printedHanded += 1;
      } else {
        locked += 1;
      }
      if (b.isPhysical) physical += 1;
    }
    return { total: visibleCatalog.length, unlocked, physical, printedHanded, locked };
  }, [visibleCatalog, unlockedMap]);

  const filteredBadges = useMemo(() => {
    const list = visibleCatalog.filter((b) => {
      const isUnlocked = unlockedMap.has(b.id);
      if (filter === 'unlocked') return isUnlocked;
      if (filter === 'physical') return b.isPhysical;
      if (filter === 'locked') return !isUnlocked;
      return true;
    });
    // Sort unlocked first (pinned first, then physical, then sortOrder), followed by closest-to-unlock
    return [...list].sort((a, b) => {
      const aUnlocked = unlockedMap.has(a.id) ? 1 : 0;
      const bUnlocked = unlockedMap.has(b.id) ? 1 : 0;
      if (bUnlocked !== aUnlocked) return bUnlocked - aUnlocked;
      const aPinned = owner?.pinnedBadgeId === a.id ? 1 : 0;
      const bPinned = owner?.pinnedBadgeId === b.id ? 1 : 0;
      if (bPinned !== aPinned) return bPinned - aPinned;
      return a.sortOrder - b.sortOrder;
    });
  }, [visibleCatalog, unlockedMap, filter, owner?.pinnedBadgeId]);

  if (!owner) {
    return (
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Trophy Case</h2>
            <p className="panel-sub">Join the board to start unlocking 3D badges.</p>
          </div>
        </div>
      </section>
    );
  }

  const ownerLogs = state.logs[owner.id];

  return (
    <section className="panel trophy-case-panel" aria-label="Collectible 3D Trophy Case">
      <div className="panel-head trophy-panel-head">
        <div className="trophy-owner-block">
          <span
            className="avatar-dot avatar-sm"
            style={{ backgroundColor: owner.color }}
            aria-hidden="true"
          >
            {getInitials(owner.name)}
          </span>
          <div>
            <h2>
              {owner.name}&rsquo;s Trophy Case
              {state.currentUser?.id === owner.id && <span className="you-tag">You</span>}
            </h2>
            <p className="panel-sub">
              {counts.unlocked} / {counts.total} unlocked · {counts.printedHanded} 3D-printed handed
              over · Tap any badge to spin in 3D.
            </p>
          </div>
        </div>

        <div className="trophy-member-select">
          <label className="sr-only" htmlFor="trophy-member-picker">
            Inspect member trophy case
          </label>
          <select
            id="trophy-member-picker"
            className="select-input"
            value={owner.id}
            onChange={(e) => onChangeMemberId(e.target.value)}
          >
            {state.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({(state.userBadges ?? []).filter((ub) => ub.userId === m.id).length})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="trophy-filter-bar" role="tablist" aria-label="Filter badges">
        {(
          [
            ['all', `All (${counts.total})`],
            ['unlocked', `Unlocked (${counts.unlocked})`],
            ['physical', `3D Print (${counts.physical})`],
            ['locked', `Locked (${counts.locked})`],
          ] as Array<[TrophyFilter, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={`mobile-sort-pill ${filter === key ? 'is-active' : ''}`}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {filteredBadges.length === 0 ? (
        <div className="trophy-empty">
          No badges match this filter yet. Complete sessions on the board to unlock medals.
        </div>
      ) : (
        <div className="trophy-grid">
          {filteredBadges.map((badge) => {
            const award = unlockedMap.get(badge.id) ?? null;
            const isPinned = owner.pinnedBadgeId === badge.id && Boolean(award);
            const progress = evaluateClientBadgeProgress(
              badge,
              owner,
              ownerLogs,
              state.exercises,
              state.settings,
              todayKey,
              award,
            );

            return (
              <button
                key={badge.id}
                type="button"
                className={`trophy-tile ${award ? 'is-unlocked' : 'is-locked'} ${badge.isPhysical ? 'is-physical' : ''}`}
                onClick={() => onInspectBadge(badge, owner, award)}
              >
                {isPinned && <span className="trophy-pin-flag">PIN</span>}
                {badge.isPhysical && <span className="trophy-3d-flag">3D</span>}

                <div className="trophy-art-wrap">
                  <BadgeCoin2D
                    shape={badge.shape}
                    material={badge.material}
                    icon={badge.icon}
                    size={68}
                    locked={!award}
                  />
                </div>

                <span className="trophy-tile-name">{badge.name}</span>

                {award ? (
                  <span className="trophy-tile-sub">
                    {formatEdition(award.editionNumber)} ·{' '}
                    {badge.isPhysical && award.physicalStatus !== 'none'
                      ? PHYSICAL_STATUS_LABELS[award.physicalStatus]
                      : formatBadgeDate(award.unlockedAt)}
                  </span>
                ) : (
                  <>
                    <span className="trophy-tile-sub">{progress.label}</span>
                    {badge.rule.type !== 'manual' && (
                      <div className="trophy-tile-bar" aria-hidden="true">
                        <span style={{ width: `${progress.pct}%` }} />
                      </div>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
