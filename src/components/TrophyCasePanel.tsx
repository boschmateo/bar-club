import { memo, useMemo, useState } from 'react';
import type { AppState, BadgeDefinition, Member, UserBadge } from '../types';
import {
  PHYSICAL_STATUS_LABELS,
  evaluateClientBadgeProgress,
  formatBadgeDate,
  formatEdition,
  getMemberUnlockedBadgeMap,
} from '../lib/badges';
import type { BadgeProgress } from '../lib/badges';
import { getInitials } from '../lib/stats';
import { BadgeCoin2D } from './BadgeCoin2D';

type TrophyFilter = 'all' | 'earned' | 'physical' | 'in_progress';

interface TrophyCasePanelProps {
  state: AppState;
  todayKey: string;
  selectedMemberId: string;
  onChangeMemberId: (memberId: string) => void;
  onInspectBadge: (badge: BadgeDefinition, owner: Member, award: UserBadge | null) => void;
}

interface EnrichedTrophy {
  badge: BadgeDefinition;
  award: UserBadge | null;
  progress: BadgeProgress;
  isPinned: boolean;
}

export const TrophyCasePanel = memo(function TrophyCasePanel({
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

  const ownerLogs = owner ? state.logs[owner.id] : undefined;

  const unlockedMap = useMemo(
    () => (owner ? getMemberUnlockedBadgeMap(state.userBadges, owner.id) : new Map<string, UserBadge>()),
    [state.userBadges, owner],
  );

  // Memoize every trophy's progress once per data/date change (never recomputed on unrelated UI ticks)
  const items = useMemo<EnrichedTrophy[]>(() => {
    if (!owner) return [];
    const all = (state.badges ?? []).filter((b) => b.active || unlockedMap.has(b.id));
    return all.map((badge) => {
      const award = unlockedMap.get(badge.id) ?? null;
      const progress = evaluateClientBadgeProgress(
        badge,
        owner,
        ownerLogs,
        state.exercises,
        state.settings,
        todayKey,
        award,
      );
      return {
        badge,
        award,
        progress,
        isPinned: Boolean(award && owner.pinnedBadgeId === badge.id),
      };
    });
  }, [state.badges, state.exercises, state.settings, owner, ownerLogs, todayKey, unlockedMap]);

  const sections = useMemo(() => {
    const earned = items
      .filter((i) => i.award !== null)
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return (b.award?.unlockedAt ?? '').localeCompare(a.award?.unlockedAt ?? '');
      });

    const physical = items
      .filter((i) => i.badge.isPhysical)
      .sort((a, b) => {
        const aEarned = a.award ? 0 : 1;
        const bEarned = b.award ? 0 : 1;
        if (aEarned !== bEarned) return aEarned - bEarned;
        return a.badge.sortOrder - b.badge.sortOrder;
      });

    const inProgress = items
      .filter((i) => !i.award && i.progress.pct > 0)
      .sort((a, b) => b.progress.pct - a.progress.pct || a.badge.sortOrder - b.badge.sortOrder);

    const inProgressNonPhysical = inProgress.filter((i) => !i.badge.isPhysical);

    const remaining = items
      .filter((i) => !i.award && !i.badge.isPhysical && i.progress.pct === 0)
      .sort((a, b) => a.badge.sortOrder - b.badge.sortOrder);

    const printedCount = earned.filter(
      (i) => i.badge.isPhysical && i.award?.physicalStatus === 'handed_over',
    ).length;

    return { earned, physical, inProgress, inProgressNonPhysical, remaining, printedCount };
  }, [items]);

  if (!owner) {
    return (
      <section className="panel trophies-empty-shell">
        <div className="panel-head">
          <div>
            <h1>Trophies</h1>
            <p className="panel-sub">Join the board to start collecting trophies.</p>
          </div>
        </div>
      </section>
    );
  }

  const isViewingSelf = state.currentUser?.id === owner.id;
  const heading = isViewingSelf ? 'Trophies' : `${owner.name}\u2019s Trophies`;

  const renderTrophyButton = (
    item: EnrichedTrophy,
    options: { size?: number; onDark?: boolean; prominent?: boolean } = {},
  ) => {
    const { badge, award, progress, isPinned } = item;
    const { size = 76, onDark = false, prominent = false } = options;

    return (
      <button
        key={badge.id}
        type="button"
        className={`trophy-medallion ${award ? 'is-earned' : 'is-locked'} ${prominent ? 'is-prominent' : ''} ${onDark ? 'is-on-dark' : ''}`}
        onClick={() => onInspectBadge(badge, owner, award)}
      >
        <div className="trophy-medallion-stage">
          <BadgeCoin2D
            shape={badge.shape}
            material={badge.material}
            icon={badge.icon}
            size={size}
            locked={!award}
            onDark={onDark}
          />
          {isPinned && <span className="trophy-pin-pip" title="Pinned next to your name">Pinned</span>}
        </div>

        <span className="trophy-medallion-name">{badge.name}</span>

        {award ? (
          <span className="trophy-medallion-meta">
            {formatEdition(award.editionNumber)} ·{' '}
            {badge.isPhysical && award.physicalStatus !== 'none'
              ? PHYSICAL_STATUS_LABELS[award.physicalStatus]
              : formatBadgeDate(award.unlockedAt)}
          </span>
        ) : (
          <div className="trophy-medallion-progress">
            <span className="trophy-medallion-meta">{progress.label}</span>
            {badge.rule.type !== 'manual' && (
              <div className="trophy-hairline-track" aria-hidden="true">
                <span style={{ width: `${progress.pct}%` }} />
              </div>
            )}
          </div>
        )}
      </button>
    );
  };

  return (
    <div className="trophies-surface" aria-label="Trophies">
      {/* Top header & minimal filter strip */}
      <header className="trophies-header">
        <div className="trophies-header-left">
          <div className="trophies-title-row">
            <span
              className="avatar-dot avatar-sm"
              style={{ backgroundColor: owner.color }}
              aria-hidden="true"
            >
              {getInitials(owner.name)}
            </span>
            <div>
              <h1>{heading}</h1>
              <p className="panel-sub">
                <strong>{sections.earned.length}</strong> of {items.length} earned
                {sections.printedCount > 0 ? ` · ${sections.printedCount} printed` : ''} · Tap any
                trophy to inspect in 3D
              </p>
            </div>
          </div>
        </div>

        <div className="trophies-header-right">
          {state.members.length > 1 && (
            <div className="trophy-member-select">
              <label className="sr-only" htmlFor="trophy-member-picker">
                Inspect teammate trophies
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
          )}

          <div className="trophies-filter-pills" role="tablist" aria-label="Filter trophies">
            {(
              [
                ['all', 'All'],
                ['earned', `Earned (${sections.earned.length})`],
                ['physical', `3D Print (${sections.physical.length})`],
                ['in_progress', `In Progress (${sections.inProgress.length})`],
              ] as Array<[TrophyFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`trophies-filter-btn ${filter === key ? 'is-active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {filter === 'all' ? (
        <>
          {/* 1. Earned Trophies Display Shelf */}
          <section className="panel trophies-earned-band" aria-label="Earned trophies">
            <div className="trophies-band-head">
              <h2>Earned</h2>
              <span className="trophies-band-count">
                {sections.earned.length} / {items.length}
              </span>
            </div>

            {sections.earned.length === 0 ? (
              <p className="trophies-quiet-empty">
                No trophies earned yet — log your first session on the board to unlock{' '}
                <strong>First Set</strong>.
              </p>
            ) : (
              <div className="trophies-shelf-row">
                {sections.earned.map((item) =>
                  renderTrophyButton(item, { size: 88, prominent: true }),
                )}
              </div>
            )}
          </section>

          {/* 2. Physical 3D-Printed Desk Editions Showcase */}
          {sections.physical.length > 0 && (
            <section className="trophies-physical-plinth" aria-label="3D-printed desk editions">
              <div className="trophies-band-head">
                <div>
                  <h2>3D-Printed Desk Editions</h2>
                  <p className="trophies-plinth-sub">
                    34 mm physical desk trophies with upright stand — earned at rare milestones or
                    awarded by the Club Admin.
                  </p>
                </div>
                <span className="trophies-plinth-tag">34MM PLA</span>
              </div>

              <div className="trophies-plinth-grid">
                {sections.physical.map((item) =>
                  renderTrophyButton(item, { size: 80, onDark: true }),
                )}
              </div>
            </section>
          )}

          {/* 3. In Progress (closest to unlock, excluding physical editions already featured above) */}
          {sections.inProgressNonPhysical.length > 0 && (
            <section className="panel trophies-collection-band" aria-label="In progress trophies">
              <div className="trophies-band-head">
                <h2>In Progress</h2>
                <span className="trophies-band-count">
                  {sections.inProgressNonPhysical.length} active
                </span>
              </div>
              <div className="trophies-open-grid">
                {sections.inProgressNonPhysical.map((item) =>
                  renderTrophyButton(item, { size: 70 }),
                )}
              </div>
            </section>
          )}

          {/* 4. Remaining Locked Collection */}
          {sections.remaining.length > 0 && (
            <section className="panel trophies-collection-band" aria-label="More trophies to unlock">
              <div className="trophies-band-head">
                <h2>Up Next</h2>
                <span className="trophies-band-count">{sections.remaining.length} locked</span>
              </div>
              <div className="trophies-open-grid">
                {sections.remaining.map((item) => renderTrophyButton(item, { size: 68 }))}
              </div>
            </section>
          )}
        </>
      ) : (
        <section
          className={filter === 'physical' ? 'trophies-physical-plinth' : 'panel trophies-collection-band'}
        >
          {(() => {
            const list =
              filter === 'earned'
                ? sections.earned
                : filter === 'physical'
                  ? sections.physical
                  : sections.inProgress;
            if (list.length === 0) {
              return (
                <p className="trophies-quiet-empty">
                  {filter === 'earned'
                    ? 'No trophies earned yet — complete a session on the board to unlock your first.'
                    : 'No trophies match this filter right now.'}
                </p>
              );
            }
            return (
              <div className={filter === 'physical' ? 'trophies-plinth-grid' : 'trophies-open-grid'}>
                {list.map((item) =>
                  renderTrophyButton(item, {
                    size: filter === 'earned' ? 84 : 74,
                    onDark: filter === 'physical',
                    prominent: filter === 'earned',
                  }),
                )}
              </div>
            );
          })()}
        </section>
      )}
    </div>
  );
});
