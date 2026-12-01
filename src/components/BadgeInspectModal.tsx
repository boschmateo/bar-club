import { Suspense, lazy, memo, useEffect, useState } from 'react';
import type {
  BadgeDefinition,
  ClubSettings,
  DayLog,
  ExerciseDefinition,
  Member,
  PhysicalBadgeStatus,
  UserBadge,
} from '../types';
import {
  BADGE_CATEGORY_LABELS,
  PHYSICAL_STATUS_LABELS,
  describeBadgeRule,
  evaluateClientBadgeProgress,
  formatBadgeDate,
  formatEdition,
} from '../lib/badges';
import { BadgeCoin2D } from './BadgeCoin2D';

const LazyBadgeStage3D = lazy(() => import('./BadgeStage3D'));

interface BadgeInspectModalProps {
  badge: BadgeDefinition;
  award: UserBadge | null;
  owner: Member | null;
  currentUser: Member | null;
  ownerLogs: Record<string, DayLog> | undefined;
  exercises: readonly ExerciseDefinition[];
  settings: ClubSettings;
  todayKey: string;
  unlockedByCount: number;
  totalMembers: number;
  initialStlPreview?: boolean;
  onClose: () => void;
  onPinBadge?: (badgeId: string | null) => Promise<void>;
  onUpdatePhysicalStatus?: (
    userId: string,
    badgeId: string,
    status: PhysicalBadgeStatus,
  ) => Promise<void>;
}

const PHYSICAL_STEP_ORDER: readonly PhysicalBadgeStatus[] = ['queued', 'printed', 'handed_over'];

export const BadgeInspectModal = memo(function BadgeInspectModal({
  badge,
  award,
  owner,
  currentUser,
  ownerLogs,
  exercises,
  settings,
  todayKey,
  unlockedByCount,
  totalMembers,
  initialStlPreview = false,
  onClose,
  onPinBadge,
  onUpdatePhysicalStatus,
}: BadgeInspectModalProps) {
  const [pinBusy, setPinBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const progress = evaluateClientBadgeProgress(
    badge,
    owner,
    ownerLogs,
    exercises,
    settings,
    todayKey,
    award,
  );
  const isOwnAward = Boolean(currentUser && owner && currentUser.id === owner.id && award);
  const isPinned = Boolean(isOwnAward && currentUser?.pinnedBadgeId === badge.id);

  const handleTogglePin = async () => {
    if (!onPinBadge || !isOwnAward) return;
    setPinBusy(true);
    try {
      await onPinBadge(isPinned ? null : badge.id);
    } finally {
      setPinBusy(false);
    }
  };

  const handleStepPhysical = async (next: PhysicalBadgeStatus) => {
    if (!onUpdatePhysicalStatus || !owner || !award) return;
    setStatusBusy(true);
    try {
      await onUpdatePhysicalStatus(owner.id, badge.id, next);
    } finally {
      setStatusBusy(false);
    }
  };

  return (
    <div
      className="badge-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="badge-inspect-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="badge-modal-card">
        <div className="badge-modal-head">
          <div className="badge-modal-head-meta">
            <span className="rule-badge">{BADGE_CATEGORY_LABELS[badge.category]}</span>
            <span className="rule-badge">{badge.shape.toUpperCase()}</span>
            {badge.isPhysical && <span className="badge-physical-pill">3D Print Edition</span>}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={onClose}
            aria-label="Close badge inspector"
          >
            Close
          </button>
        </div>

        <div className="badge-modal-grid">
          <div className="badge-modal-stage-col">
            <Suspense
              fallback={
                <div className="badge-stage-loading">
                  <BadgeCoin2D
                    shape={badge.shape}
                    material={badge.material}
                    icon={badge.icon}
                    size={132}
                    locked={!award}
                  />
                  <span>Loading 3D studio…</span>
                </div>
              }
            >
              <LazyBadgeStage3D
                badge={badge}
                award={award}
                ownerName={owner?.name ?? null}
                initialStlPreview={initialStlPreview}
                canExportStl={Boolean(currentUser?.isAdmin || badge.isPhysical)}
              />
            </Suspense>
          </div>

          <div className="badge-modal-info-col">
            <div>
              <h2 id="badge-inspect-title" className="badge-modal-title">
                {badge.name}
              </h2>
              <p className="badge-modal-desc">{badge.description}</p>
            </div>

            <div className="badge-rule-card">
              <div className="badge-rule-head">
                <span>Unlock Rule</span>
                <span>{badge.source === 'custom' ? 'CUSTOM' : 'CORE'}</span>
              </div>
              <div className="badge-rule-text">{describeBadgeRule(badge.rule, exercises)}</div>
            </div>

            <div className="badge-meta-grid">
              <div className="badge-meta-cell">
                <span className="badge-meta-k">Edition</span>
                <span className="badge-meta-v">
                  {award ? formatEdition(award.editionNumber) : `Next #${String(unlockedByCount + 1).padStart(2, '0')}`}
                </span>
              </div>
              <div className="badge-meta-cell">
                <span className="badge-meta-k">Club Rarity</span>
                <span className="badge-meta-v">
                  {unlockedByCount} of {Math.max(1, totalMembers)}
                </span>
              </div>
              <div className="badge-meta-cell">
                <span className="badge-meta-k">{award ? 'Unlocked' : 'Status'}</span>
                <span className="badge-meta-v">
                  {award ? formatBadgeDate(award.unlockedAt) : 'Locked'}
                </span>
              </div>
              <div className="badge-meta-cell">
                <span className="badge-meta-k">Physical Coin</span>
                <span className="badge-meta-v">
                  {badge.isPhysical
                    ? award
                      ? PHYSICAL_STATUS_LABELS[award.physicalStatus]
                      : '34mm PLA + Stand'
                    : 'Digital Only'}
                </span>
              </div>
            </div>

            <div className="badge-progress-block">
              <div className="badge-rule-head">
                <span>{award ? 'Milestone Complete' : 'Live Progress'}</span>
                <span>{progress.label}</span>
              </div>
              <div className="badge-progress-track">
                <div
                  className={`badge-progress-fill ${award ? 'is-done' : ''}`}
                  style={{ width: `${progress.pct}%` }}
                />
              </div>
            </div>

            {award?.dedication && (
              <p className="badge-dedication-quote">&ldquo;{award.dedication}&rdquo;</p>
            )}

            {currentUser?.isAdmin && award && badge.isPhysical && onUpdatePhysicalStatus && (
              <div className="badge-admin-physical-bar">
                <span className="badge-meta-k">Admin 3D Print Status</span>
                <div className="badge-physical-steps">
                  {PHYSICAL_STEP_ORDER.map((step, i) => (
                    <button
                      key={step}
                      type="button"
                      disabled={statusBusy}
                      className={`badge-step-btn ${award.physicalStatus === step ? 'is-active' : ''} ${step === 'handed_over' && award.physicalStatus === 'handed_over' ? 'is-done' : ''}`}
                      onClick={() => void handleStepPhysical(step)}
                    >
                      {i + 1}. {step === 'handed_over' ? 'Handed Over' : step === 'printed' ? 'Printed' : 'Queued'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="badge-modal-actions">
              <span className="badge-drag-hint">Drag to spin 360° · Flip for engraved back</span>
              {isOwnAward && onPinBadge && (
                <button
                  type="button"
                  className={`btn btn-sm ${isPinned ? 'btn-primary' : 'btn-ghost'}`}
                  disabled={pinBusy}
                  onClick={() => void handleTogglePin()}
                >
                  {isPinned ? 'Pinned to Name ✓' : 'Pin to Name'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
