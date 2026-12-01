import { useMemo, useState } from 'react';
import type {
  AppState,
  BadgeCategory,
  BadgeDefinition,
  BadgeIconKind,
  BadgeMaterial,
  BadgeRule,
  BadgeShape,
  Member,
  PhysicalBadgeStatus,
  SessionPeriod,
  UserBadge,
} from '../types';
import {
  BADGE_ICON_OPTIONS,
  BADGE_MATERIAL_OPTIONS,
  BADGE_SHAPE_OPTIONS,
} from '../lib/badge-emblems';
import {
  BADGE_CATEGORY_LABELS,
  describeBadgeRule,
  formatBadgeDate,
  formatEdition,
} from '../lib/badges';
import { getActiveExercises } from '../lib/stats';
import { BadgeCoin2D } from './BadgeCoin2D';
import { DownloadIcon, PlusIcon } from './Icons';

interface AdminBadgeStudioProps {
  state: AppState;
  todayKey: string;
  onCreateBadge: (payload: {
    name: string;
    description: string;
    category?: BadgeCategory;
    shape?: BadgeShape;
    material?: BadgeMaterial;
    icon?: BadgeIconKind;
    rule: BadgeRule;
    isPhysical?: boolean;
    backfillExisting?: boolean;
  }) => Promise<number>;
  onUpdateBadge: (
    badgeId: string,
    patch: { isPhysical?: boolean; active?: boolean },
  ) => Promise<void>;
  onGrantBadge: (
    badgeId: string,
    payload: { userId: string; dedication?: string; physicalStatus?: PhysicalBadgeStatus },
  ) => Promise<void>;
  onUpdatePhysicalStatus: (
    userId: string,
    badgeId: string,
    status: PhysicalBadgeStatus,
  ) => Promise<void>;
  onInspectBadge: (
    badge: BadgeDefinition,
    owner: Member,
    award: UserBadge | null,
    stlPreview?: boolean,
  ) => void;
}

type BuilderRuleType =
  | 'manual'
  | 'streak_days'
  | 'total_sessions'
  | 'slot_sessions'
  | 'full_sweeps'
  | 'exercise_volume'
  | 'bereal_clutch'
  | 'bonus_sets'
  | 'weekly_levelups'
  | 'date_range_sessions';

const PHYSICAL_STEPS: readonly PhysicalBadgeStatus[] = ['queued', 'printed', 'handed_over'];

export function AdminBadgeStudio({
  state,
  todayKey,
  onCreateBadge,
  onUpdateBadge,
  onGrantBadge,
  onUpdatePhysicalStatus,
  onInspectBadge,
}: AdminBadgeStudioProps) {
  const badges = state.badges ?? [];
  const userBadges = state.userBadges ?? [];
  const activeExercises = getActiveExercises(state.exercises);

  const badgeById = useMemo(() => new Map(badges.map((b) => [b.id, b])), [badges]);
  const memberById = useMemo(() => new Map(state.members.map((m) => [m.id, m])), [state.members]);

  // Physical 3D print queue (earned awards where badge is physical or status != none)
  const physicalQueue = useMemo(() => {
    const orderRank: Record<PhysicalBadgeStatus, number> = {
      queued: 0,
      printed: 1,
      handed_over: 2,
      none: 3,
    };
    return userBadges
      .filter((ub) => {
        const def = badgeById.get(ub.badgeId);
        return Boolean(def?.isPhysical || ub.physicalStatus !== 'none');
      })
      .sort(
        (a, b) =>
          (orderRank[a.physicalStatus] ?? 3) - (orderRank[b.physicalStatus] ?? 3) ||
          b.unlockedAt.localeCompare(a.unlockedAt),
      );
  }, [userBadges, badgeById]);

  const grantableBadges = useMemo(
    () =>
      badges
        .filter((b) => b.active)
        .sort((a, b) => {
          const aManual = a.rule.type === 'manual' ? 0 : 1;
          const bManual = b.rule.type === 'manual' ? 0 : 1;
          return aManual - bManual || a.sortOrder - b.sortOrder;
        }),
    [badges],
  );

  // Grant form state
  const [grantBadgeId, setGrantBadgeId] = useState<string>(
    () => grantableBadges[0]?.id ?? 'founding_bar',
  );
  const [grantUserId, setGrantUserId] = useState<string>(() => state.members[0]?.id ?? '');
  const [grantDedication, setGrantDedication] = useState('');
  const [grantPhysicalStatus, setGrantPhysicalStatus] = useState<PhysicalBadgeStatus>('queued');
  const [grantBusy, setGrantBusy] = useState(false);

  // Create badge builder state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [shape, setShape] = useState<BadgeShape>('shield');
  const [material, setMaterial] = useState<BadgeMaterial>('pla_obsidian');
  const [icon, setIcon] = useState<BadgeIconKind>('star_bar');
  const [ruleType, setRuleType] = useState<BuilderRuleType>('manual');
  const [threshold, setThreshold] = useState('10');
  const [slot, setSlot] = useState<SessionPeriod>('am');
  const [exerciseId, setExerciseId] = useState<string>(() => activeExercises[0]?.id ?? 'pull_ups');
  const [withinMin, setWithinMin] = useState('15');
  const [startDate, setStartDate] = useState(todayKey);
  const [endDate, setEndDate] = useState(todayKey);
  const [isPhysical, setIsPhysical] = useState(true);
  const [backfillExisting, setBackfillExisting] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showCatalogManager, setShowCatalogManager] = useState(false);
  const [downloadingStand, setDownloadingStand] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleDownloadStand = async () => {
    setDownloadingStand(true);
    try {
      const mod = await import('../lib/badge-geometry');
      mod.downloadStandStl();
      setMsg({ kind: 'ok', text: 'Downloaded universal 34mm upright stand (.STL).' });
    } catch {
      setMsg({ kind: 'err', text: 'Could not generate stand STL.' });
    } finally {
      setDownloadingStand(false);
    }
  };

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantBadgeId || !grantUserId) return;
    setGrantBusy(true);
    setMsg(null);
    try {
      const badgeDef = badgeById.get(grantBadgeId);
      const target = memberById.get(grantUserId);
      await onGrantBadge(grantBadgeId, {
        userId: grantUserId,
        dedication: grantDedication.trim(),
        physicalStatus: badgeDef?.isPhysical ? grantPhysicalStatus : 'none',
      });
      setGrantDedication('');
      setMsg({
        kind: 'ok',
        text: `Awarded "${badgeDef?.name ?? grantBadgeId}" to ${target?.name ?? 'member'}.`,
      });
    } catch (err) {
      setMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not award badge.',
      });
    } finally {
      setGrantBusy(false);
    }
  };

  const buildRuleFromForm = (): BadgeRule => {
    const min = Math.max(1, Math.round(Number(threshold) || 1));
    switch (ruleType) {
      case 'manual':
        return { type: 'manual' };
      case 'streak_days':
        return { type: 'streak_days', min };
      case 'total_sessions':
        return { type: 'total_sessions', min };
      case 'slot_sessions':
        return { type: 'total_sessions', min, slot };
      case 'full_sweeps':
        return { type: 'full_sweeps', min };
      case 'exercise_volume':
        return { type: 'exercise_volume', min, exerciseId };
      case 'bereal_clutch':
        return {
          type: 'bereal_clutch',
          min,
          withinMinutesOfClose: Math.max(1, Math.round(Number(withinMin) || 15)),
        };
      case 'bonus_sets':
        return { type: 'bonus_sets', min };
      case 'weekly_levelups':
        return { type: 'weekly_levelups', min };
      case 'date_range_sessions':
        return { type: 'date_range_sessions', startDate, endDate, min };
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setMsg(null);
    try {
      const rule = buildRuleFromForm();
      const category: BadgeCategory =
        ruleType === 'manual'
          ? 'special'
          : ruleType === 'streak_days'
            ? 'streaks'
            : ruleType === 'slot_sessions' || ruleType === 'bereal_clutch'
              ? 'slots'
              : ruleType === 'weekly_levelups'
                ? 'progression'
                : ruleType === 'full_sweeps'
                  ? 'grit'
                  : 'volume';
      const newlyAwarded = await onCreateBadge({
        name: name.trim(),
        description: description.trim() || describeBadgeRule(rule, state.exercises),
        category,
        shape,
        material,
        icon,
        rule,
        isPhysical,
        backfillExisting,
      });
      setName('');
      setDescription('');
      setMsg({
        kind: 'ok',
        text:
          newlyAwarded > 0
            ? `Created badge & retroactively awarded to ${newlyAwarded} member${newlyAwarded === 1 ? '' : 's'}.`
            : 'Created new badge in the club catalog.',
      });
    } catch (err) {
      setMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not create badge.',
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <section className="panel badge-studio-panel">
      <div className="panel-head">
        <div>
          <h2>Badge Studio &amp; 3D Print Queue</h2>
          <p className="panel-sub">
            Award special 3D-printed badges, track desk handovers, download 34mm .STL files, and
            add new automatic rules.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          disabled={downloadingStand}
          onClick={() => void handleDownloadStand()}
          title="Download universal 30x16x8mm 8-deg upright stand STL (zero supports)"
        >
          <DownloadIcon size={13} />
          <span>{downloadingStand ? 'Exporting…' : 'Stand .STL'}</span>
        </button>
      </div>

      <div className="studio-body">
        {/* 1. Physical 3D-Print & Handover Queue */}
        <div className="studio-subblock">
        <div className="studio-subhead">
          <h3>3D Print &amp; Handover Queue</h3>
          <span className="rule-badge">
            {physicalQueue.filter((q) => q.physicalStatus !== 'handed_over').length} pending
          </span>
        </div>

        {physicalQueue.length === 0 ? (
          <p className="field-help">
            No physical 3D-printed awards earned yet. Unlock Iron Month, Sweep ×10, or Century Club—or
            grant Founding Bar below.
          </p>
        ) : (
          <ul className="print-queue-list">
            {physicalQueue.map((item) => {
              const badge = badgeById.get(item.badgeId);
              const member = memberById.get(item.userId);
              if (!badge || !member) return null;
              return (
                <li key={`${item.userId}:${item.badgeId}`} className="print-queue-item">
                  <div className="print-queue-top">
                    <button
                      type="button"
                      className="print-queue-identity"
                      onClick={() => onInspectBadge(badge, member, item, true)}
                      title="Open 3D Print Preview & download .STL"
                    >
                      <BadgeCoin2D
                        shape={badge.shape}
                        material={badge.material}
                        icon={badge.icon}
                        size={34}
                      />
                      <div>
                        <div className="roster-name">
                          {badge.name} <span className="mono-edition">{formatEdition(item.editionNumber)}</span>
                        </div>
                        <div className="roster-meta">
                          {member.name} · {formatBadgeDate(item.unlockedAt)}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => onInspectBadge(badge, member, item, true)}
                    >
                      3D / .STL
                    </button>
                  </div>

                  <div className="badge-physical-steps">
                    {PHYSICAL_STEPS.map((st, idx) => (
                      <button
                        key={st}
                        type="button"
                        className={`badge-step-btn ${item.physicalStatus === st ? 'is-active' : ''} ${st === 'handed_over' && item.physicalStatus === 'handed_over' ? 'is-done' : ''}`}
                        onClick={() => void onUpdatePhysicalStatus(item.userId, item.badgeId, st)}
                      >
                        {idx + 1}. {st === 'handed_over' ? 'Handed Over' : st === 'printed' ? 'Printed' : 'Queued'}
                      </button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 2. Manual Grant Special / Physical Award */}
      <form className="add-member-form studio-subblock" onSubmit={handleGrant}>
        <h3>Grant Special / 3D-Printed Award</h3>
        <div className="form-row">
          <label className="field">
            <span>Badge</span>
            <select
              className="select-input"
              value={grantBadgeId}
              onChange={(e) => setGrantBadgeId(e.target.value)}
            >
              {grantableBadges.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} {b.isPhysical ? '(3D Print)' : ''} {b.rule.type === 'manual' ? '· Manual' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Teammate</span>
            <select
              className="select-input"
              value={grantUserId}
              onChange={(e) => setGrantUserId(e.target.value)}
            >
              {state.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (@{m.username})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="form-row">
          <label className="field">
            <span>Engraved Back Dedication (optional)</span>
            <input
              type="text"
              className="text-input"
              placeholder="e.g. First 10 on the office pull-up bar"
              maxLength={90}
              value={grantDedication}
              onChange={(e) => setGrantDedication(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Physical Handover Status</span>
            <select
              className="select-input"
              value={grantPhysicalStatus}
              onChange={(e) => setGrantPhysicalStatus(e.target.value as PhysicalBadgeStatus)}
            >
              <option value="queued">Queued to Print</option>
              <option value="printed">Printed · Ready</option>
              <option value="handed_over">Already Handed Over</option>
            </select>
          </label>
        </div>

        <div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={grantBusy}>
            <span>{grantBusy ? 'Awarding…' : 'Award Badge'}</span>
          </button>
        </div>
      </form>

      {/* 3. Create Custom Badge or Challenge */}
      <form className="add-member-form studio-subblock" onSubmit={handleCreate}>
        <div className="workout-create-head">
          <h3>Create New Badge / Rule</h3>
          <div className="studio-live-preview">
            <BadgeCoin2D shape={shape} material={material} icon={icon} size={42} />
            <span>{name.trim() || 'Preview'}</span>
          </div>
        </div>

        <div className="form-row">
          <label className="field">
            <span>Badge Name</span>
            <input
              type="text"
              className="text-input"
              placeholder="e.g. December Sprint, Pull-up Club"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={36}
              required
            />
          </label>
          <label className="field">
            <span>Rule Type</span>
            <select
              className="select-input"
              value={ruleType}
              onChange={(e) => setRuleType(e.target.value as BuilderRuleType)}
            >
              <option value="manual">Manual Admin Award (Special)</option>
              <option value="streak_days">Unbroken Streak (Days)</option>
              <option value="total_sessions">Total Completed Sessions</option>
              <option value="slot_sessions">Time-Block Mastery (AM / PM / Night)</option>
              <option value="full_sweeps">Full 3/3 Daily Sweeps</option>
              <option value="exercise_volume">Workout Volume (Reps / Secs)</option>
              <option value="bereal_clutch">BeReal Buzzer Beaters</option>
              <option value="bonus_sets">Bonus Sets (Above Minimum)</option>
              <option value="weekly_levelups">Earned Progression Level-Ups</option>
              <option value="date_range_sessions">Date-Range Office Challenge</option>
            </select>
          </label>
        </div>

        {ruleType !== 'manual' && (
          <div className="form-row">
            <label className="field">
              <span>Target Threshold</span>
              <input
                type="number"
                className="text-input num-input"
                min={1}
                max={100000}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                required
              />
            </label>

            {ruleType === 'slot_sessions' && (
              <label className="field">
                <span>Time Block</span>
                <select
                  className="select-input"
                  value={slot}
                  onChange={(e) => setSlot(e.target.value as SessionPeriod)}
                >
                  <option value="am">Morning AM</option>
                  <option value="pm">Afternoon PM</option>
                  <option value="night">Night</option>
                </select>
              </label>
            )}

            {ruleType === 'exercise_volume' && (
              <label className="field">
                <span>Workout</span>
                <select
                  className="select-input"
                  value={exerciseId}
                  onChange={(e) => setExerciseId(e.target.value)}
                >
                  {activeExercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.unit})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {ruleType === 'bereal_clutch' && (
              <label className="field">
                <span>Final Minutes Before Lock</span>
                <input
                  type="number"
                  className="text-input num-input"
                  min={1}
                  max={120}
                  value={withinMin}
                  onChange={(e) => setWithinMin(e.target.value)}
                />
              </label>
            )}
          </div>
        )}

        {ruleType === 'date_range_sessions' && (
          <div className="form-row">
            <label className="field">
              <span>Challenge Start</span>
              <input
                type="date"
                className="text-input"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Challenge End</span>
              <input
                type="date"
                className="text-input"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </label>
          </div>
        )}

        <label className="field">
          <span>Short Description</span>
          <input
            type="text"
            className="text-input"
            placeholder="Optional — auto-filled from rule if left blank"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={160}
          />
        </label>

        <div className="form-row">
          <label className="field">
            <span>Silhouette Shape</span>
            <select
              className="select-input"
              value={shape}
              onChange={(e) => setShape(e.target.value as BadgeShape)}
            >
              {BADGE_SHAPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Material / Filament</span>
            <select
              className="select-input"
              value={material}
              onChange={(e) => setMaterial(e.target.value as BadgeMaterial)}
            >
              {BADGE_MATERIAL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="field">
          <span>Emblem (34mm 3D-Print Safe Geometry)</span>
          <select
            className="select-input"
            value={icon}
            onChange={(e) => setIcon(e.target.value as BadgeIconKind)}
          >
            {BADGE_ICON_OPTIONS.map((opt) => (
              <option key={opt.kind} value={opt.kind}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <div className="studio-check-row">
          <label className="studio-checkbox">
            <input
              type="checkbox"
              checked={isPhysical}
              onChange={(e) => setIsPhysical(e.target.checked)}
            />
            <span>3D Print Edition (enables print queue &amp; 34mm .STL export)</span>
          </label>
          {ruleType !== 'manual' && (
            <label className="studio-checkbox">
              <input
                type="checkbox"
                checked={backfillExisting}
                onChange={(e) => setBackfillExisting(e.target.checked)}
              />
              <span>Backfill eligible members immediately</span>
            </label>
          )}
        </div>

        <div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={creating}>
            <PlusIcon size={14} />
            <span>{creating ? 'Creating…' : 'Add Badge to Catalog'}</span>
          </button>
        </div>
      </form>

      {/* 4. Catalog Manager (toggle physical flag or archive) */}
      <div className="studio-subblock">
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={() => setShowCatalogManager((v) => !v)}
        >
          {showCatalogManager
            ? `Hide Catalog Rules (${badges.length})`
            : `Manage Badge Catalog & 3D-Print Flags (${badges.length})`}
        </button>

        {showCatalogManager && (
          <ul className="roster-list" style={{ marginTop: 10 }}>
            {badges.map((b) => (
              <li key={b.id} className={`roster-item ${b.active ? '' : 'is-archived'}`}>
                <div className="workout-row-identity">
                  <BadgeCoin2D shape={b.shape} material={b.material} icon={b.icon} size={32} />
                  <div className="workout-row-copy">
                    <div className="roster-name">
                      {b.name}
                      {b.isPhysical && <span className="badge-physical-pill">3D Print</span>}
                      {!b.active && <span className="you-tag">Archived</span>}
                    </div>
                    <div className="roster-meta">
                      {BADGE_CATEGORY_LABELS[b.category]} · {describeBadgeRule(b.rule, state.exercises)}
                    </div>
                  </div>
                </div>
                <div className="workout-row-actions">
                  <button
                    type="button"
                    className={`btn btn-xs ${b.isPhysical ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => void onUpdateBadge(b.id, { isPhysical: !b.isPhysical })}
                  >
                    {b.isPhysical ? '3D On' : 'Mark 3D'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => void onUpdateBadge(b.id, { active: !b.active })}
                  >
                    {b.active ? 'Archive' : 'Restore'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {msg && (
        <p className={`feedback-msg is-${msg.kind}`} style={{ marginTop: 12 }} role="status">
          {msg.text}
        </p>
      )}
      </div>
    </section>
  );
}
