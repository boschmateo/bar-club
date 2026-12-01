import { useEffect, useRef, useState } from 'react';
import type { DayLog, ExerciseDefinition, Member, SessionPeriod } from '../types';
import { SESSION_PERIODS } from '../types';
import { playTimerCue, triggerHaptic } from '../lib/audio';
import { getUserExerciseTarget } from '../lib/stats';
import {
  CheckIcon,
  ExerciseGlyph,
  PauseIcon,
  PlayIcon,
  ResetIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons';

interface HangTimerProps {
  timedExercises: ExerciseDefinition[];
  currentUser: Member | null;
  selectedDate: string;
  dayLog: DayLog;
  defaultPeriod: SessionPeriod;
  syncedPeriod?: SessionPeriod;
  canEdit: boolean;
  startSignal?: number;
  onChangeTargetPeriod?: (period: SessionPeriod) => void;
  onLogTimedExercise: (period: SessionPeriod, exerciseId: string) => void;
}

const SLOT_LABELS: Record<SessionPeriod, string> = {
  am: 'AM',
  pm: 'PM',
  night: 'Night',
};

export function HangTimer({
  timedExercises,
  currentUser,
  selectedDate,
  dayLog,
  defaultPeriod,
  syncedPeriod,
  canEdit,
  startSignal,
  onChangeTargetPeriod,
  onLogTimedExercise,
}: HangTimerProps) {
  const [selectedExId, setSelectedExId] = useState<string>(timedExercises[0]?.id ?? '');
  const activeExercise =
    timedExercises.find((e) => e.id === selectedExId) ?? timedExercises[0] ?? null;

  const targetSeconds = activeExercise
    ? getUserExerciseTarget(currentUser, activeExercise, selectedDate).target
    : 60;

  const totalMs = Math.max(5, targetSeconds) * 1000;
  const [remainingMs, setRemainingMs] = useState(totalMs);
  const [running, setRunning] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [autoLog, setAutoLog] = useState(true);
  const [targetPeriod, setTargetPeriod] = useState<SessionPeriod>(syncedPeriod ?? defaultPeriod);

  const containerRef = useRef<HTMLDivElement>(null);
  const lastStartSignalRef = useRef(startSignal ?? 0);
  const endTimeRef = useRef<number | null>(null);
  const lastCueSecondRef = useRef<number | null>(null);
  const halfwayFiredRef = useRef(false);
  const latestRef = useRef({
    autoLog,
    canEdit,
    soundEnabled,
    targetPeriod,
    activeExerciseId: activeExercise?.id ?? '',
    onLogTimedExercise,
  });
  latestRef.current = {
    autoLog,
    canEdit,
    soundEnabled,
    targetPeriod,
    activeExerciseId: activeExercise?.id ?? '',
    onLogTimedExercise,
  };

  useEffect(() => {
    if (!startSignal || startSignal === lastStartSignalRef.current) return;
    lastStartSignalRef.current = startSignal;
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (!running) {
      if (completed || remainingMs <= 0) {
        setRemainingMs(totalMs);
        setCompleted(false);
        halfwayFiredRef.current = false;
        lastCueSecondRef.current = null;
      }
      if (soundEnabled) playTimerCue('start');
      triggerHaptic('tap');
      setRunning(true);
    }
  }, [startSignal, running, completed, remainingMs, totalMs, soundEnabled]);

  useEffect(() => {
    if (!running && !completed) {
      setTargetPeriod(syncedPeriod ?? defaultPeriod);
    }
  }, [syncedPeriod, defaultPeriod, running, completed]);

  useEffect(() => {
    if (!running) {
      setRemainingMs(Math.max(5, targetSeconds) * 1000);
      setCompleted(false);
    }
  }, [targetSeconds, activeExercise?.id, running]);

  // Keep mobile screen awake during an active dead hang countdown
  useEffect(() => {
    if (!running) return;
    let wakeLock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock?.request) {
      void nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          if (cancelled) {
            void sentinel.release();
          } else {
            wakeLock = sentinel;
          }
        })
        .catch(() => {
          // Ignore wake lock rejection (battery saver or unsupported browser).
        });
    }
    return () => {
      cancelled = true;
      if (wakeLock) void wakeLock.release().catch(() => {});
    };
  }, [running]);

  useEffect(() => {
    if (!running || !activeExercise) return;
    endTimeRef.current = performance.now() + remainingMs;
    let rafId = 0;

    const tick = (now: number) => {
      if (endTimeRef.current === null) return;
      const left = Math.max(0, endTimeRef.current - now);
      setRemainingMs(left);

      const ceilSec = Math.ceil(left / 1000);
      const halfwaySec = Math.floor(targetSeconds / 2);

      if (!halfwayFiredRef.current && left <= halfwaySec * 1000 && left > 4000 && targetSeconds >= 20) {
        halfwayFiredRef.current = true;
        if (soundEnabled) playTimerCue('halfway');
        triggerHaptic('tap');
      }
      if (ceilSec <= 3 && ceilSec >= 1 && lastCueSecondRef.current !== ceilSec) {
        lastCueSecondRef.current = ceilSec;
        if (soundEnabled) playTimerCue('tick');
        triggerHaptic('tap');
      }

      if (left <= 0) {
        setRunning(false);
        setCompleted(true);
        const latest = latestRef.current;
        if (latest.soundEnabled) playTimerCue('complete');
        triggerHaptic('success');
        if (latest.autoLog && latest.canEdit && latest.activeExerciseId) {
          latest.onLogTimedExercise(latest.targetPeriod, latest.activeExerciseId);
        }
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  if (!activeExercise) return null;

  const handleToggle = () => {
    triggerHaptic('tap');
    if (running) {
      setRunning(false);
      return;
    }
    if (completed || remainingMs <= 0) {
      setRemainingMs(totalMs);
      setCompleted(false);
      halfwayFiredRef.current = false;
      lastCueSecondRef.current = null;
    }
    if (soundEnabled) playTimerCue('start');
    setRunning(true);
  };

  const handleReset = () => {
    triggerHaptic('tap');
    setRunning(false);
    setCompleted(false);
    setRemainingMs(totalMs);
    halfwayFiredRef.current = false;
    lastCueSecondRef.current = null;
  };

  const handleSelectPeriod = (slot: SessionPeriod) => {
    setTargetPeriod(slot);
    onChangeTargetPeriod?.(slot);
  };

  const progress = Math.min(1, Math.max(0, 1 - remainingMs / totalMs));
  const secondsDisplay = (remainingMs / 1000).toFixed(1).padStart(4, '0');
  const currentPeriodDone = Boolean(dayLog[targetPeriod].exercises[activeExercise.id]?.completed);
  const isFinalCountdown = running && remainingMs <= 3000 && remainingMs > 0;
  const isHalfway = running && progress >= 0.5 && !isFinalCountdown;

  return (
    <div
      ref={containerRef}
      className={[
        'hang-timer',
        running && 'is-running',
        isHalfway && 'is-halfway',
        isFinalCountdown && 'is-final',
        completed && 'is-complete',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={`${activeExercise.name} countdown timer`}
    >
      <div className="hang-timer-top">
        <div className="hang-timer-title">
          <ExerciseGlyph kind={activeExercise.icon} size={16} />
          {timedExercises.length > 1 ? (
            <select
              className="timer-ex-select"
              value={activeExercise.id}
              onChange={(e) => setSelectedExId(e.target.value)}
              disabled={running}
              aria-label="Timed exercise"
            >
              {timedExercises.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {getUserExerciseTarget(currentUser, ex, selectedDate).target}s {ex.name}
                </option>
              ))}
            </select>
          ) : (
            <span>
              {targetSeconds}s {activeExercise.name} Stopwatch
            </span>
          )}

          <div className="hang-period-toggle" role="group" aria-label="Target session for stopwatch">
            {SESSION_PERIODS.map((slot) => (
              <button
                key={slot}
                type="button"
                className={`mini-seg ${targetPeriod === slot ? `is-active is-${slot}` : ''}`}
                onClick={() => handleSelectPeriod(slot)}
                disabled={running}
              >
                {SLOT_LABELS[slot]}
              </button>
            ))}
          </div>
        </div>

        <div className="hang-timer-prefs">
          {canEdit ? (
            <label className="hang-autolog">
              <input
                type="checkbox"
                checked={autoLog}
                onChange={(e) => setAutoLog(e.target.checked)}
              />
              <span>Auto-check {SLOT_LABELS[targetPeriod]}</span>
            </label>
          ) : currentUser ? (
            <span className="hang-readonly-note">Read-only date · auto-check off</span>
          ) : null}
          <button
            type="button"
            className="icon-btn hang-sound-btn"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'Mute timer audio cues' : 'Unmute timer audio cues'}
            title={soundEnabled ? 'Audio cues on (halfway, 3-2-1, bell)' : 'Audio muted'}
          >
            {soundEnabled ? <VolumeOnIcon size={15} /> : <VolumeOffIcon size={15} />}
          </button>
        </div>
      </div>

      <div className="hang-timer-body">
        <div className="hang-readout" aria-live="off">
          <span className="hang-digits">{secondsDisplay}</span>
          <span className="hang-unit">SEC</span>
        </div>

        <div className="hang-track-wrap">
          <div
            className="hang-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={targetSeconds}
            aria-valuenow={Math.round(progress * targetSeconds)}
          >
            <div className="hang-track-fill" style={{ transform: `scaleX(${progress})` }} />
          </div>
          <div className="hang-track-labels">
            <span>0s</span>
            <span>{Math.floor(targetSeconds / 2)}s</span>
            <span>{targetSeconds}s</span>
          </div>
        </div>

        <div className="hang-controls">
          <button
            type="button"
            className={`btn hang-primary-btn ${running ? 'btn-secondary' : 'btn-primary'}`}
            onClick={handleToggle}
          >
            {running ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
            <span>
              {running
                ? 'Pause'
                : completed
                  ? 'Go Again'
                  : remainingMs < totalMs
                    ? 'Resume'
                    : 'Start'}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-ghost hang-reset-btn"
            onClick={handleReset}
            disabled={!running && remainingMs === totalMs && !completed}
            aria-label="Reset stopwatch"
          >
            <ResetIcon size={15} />
          </button>
        </div>
      </div>

      {completed && (
        <div className="hang-complete-bar" role="status">
          <span className="hang-complete-msg">
            <CheckIcon size={14} />
            {(autoLog && canEdit) || currentPeriodDone
              ? `${targetSeconds}s ${activeExercise.name} logged for ${SLOT_LABELS[targetPeriod]}.`
              : `${targetSeconds}s complete.`}
          </span>
          {canEdit && !currentPeriodDone && (
            <button
              type="button"
              className="btn btn-emerald-sm"
              onClick={() => onLogTimedExercise(targetPeriod, activeExercise.id)}
            >
              Mark {SLOT_LABELS[targetPeriod]} Done
            </button>
          )}
        </div>
      )}
    </div>
  );
}
