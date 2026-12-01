import { useEffect, useRef, useState } from 'react';
import type { SessionPeriod } from '../types';
import { playTimerCue } from '../lib/audio';
import {
  CheckIcon,
  PauseIcon,
  PlayIcon,
  ResetIcon,
  StopwatchIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons';

interface HangTimerProps {
  targetSeconds: number;
  defaultPeriod: SessionPeriod;
  amHangDone: boolean;
  pmHangDone: boolean;
  onLogHang: (period: SessionPeriod) => void;
}

export function HangTimer({
  targetSeconds,
  defaultPeriod,
  amHangDone,
  pmHangDone,
  onLogHang,
}: HangTimerProps) {
  const totalMs = Math.max(5, targetSeconds) * 1000;
  const [remainingMs, setRemainingMs] = useState(totalMs);
  const [running, setRunning] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [autoLog, setAutoLog] = useState(true);
  const [targetPeriod, setTargetPeriod] = useState<SessionPeriod>(defaultPeriod);

  const endTimeRef = useRef<number | null>(null);
  const lastCueSecondRef = useRef<number | null>(null);
  const halfwayFiredRef = useRef(false);

  // Sync target period when user switches AM/PM state while timer is idle.
  useEffect(() => {
    if (!running && !completed) {
      setTargetPeriod(defaultPeriod);
    }
  }, [defaultPeriod, running, completed]);

  // Reset if the club's hang target seconds changed while idle.
  useEffect(() => {
    if (!running) {
      setRemainingMs(Math.max(5, targetSeconds) * 1000);
      setCompleted(false);
    }
  }, [targetSeconds, running]);

  useEffect(() => {
    if (!running) return;
    endTimeRef.current = performance.now() + remainingMs;
    let rafId = 0;

    const tick = (now: number) => {
      if (endTimeRef.current === null) return;
      const left = Math.max(0, endTimeRef.current - now);
      setRemainingMs(left);

      const ceilSec = Math.ceil(left / 1000);
      const halfwaySec = Math.floor(targetSeconds / 2);

      if (soundEnabled) {
        if (!halfwayFiredRef.current && left <= halfwaySec * 1000 && left > 4000 && targetSeconds >= 20) {
          halfwayFiredRef.current = true;
          playTimerCue('halfway');
        }
        if (ceilSec <= 3 && ceilSec >= 1 && lastCueSecondRef.current !== ceilSec) {
          lastCueSecondRef.current = ceilSec;
          playTimerCue('tick');
        }
      }

      if (left <= 0) {
        setRunning(false);
        setCompleted(true);
        if (soundEnabled) {
          playTimerCue('complete');
        }
        if (autoLog) {
          onLogHang(targetPeriod);
        }
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // Intentionally run RAF loop on running transitions only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const handleToggle = () => {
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
    if (soundEnabled) {
      playTimerCue('start');
    }
    setRunning(true);
  };

  const handleReset = () => {
    setRunning(false);
    setCompleted(false);
    setRemainingMs(totalMs);
    halfwayFiredRef.current = false;
    lastCueSecondRef.current = null;
  };

  const progress = Math.min(1, Math.max(0, 1 - remainingMs / totalMs));
  const secondsDisplay = (remainingMs / 1000).toFixed(1).padStart(4, '0');
  const currentPeriodDone = targetPeriod === 'am' ? amHangDone : pmHangDone;

  return (
    <div
      className={`hang-timer ${running ? 'is-running' : ''} ${completed ? 'is-complete' : ''}`}
      aria-label="Dead hang countdown timer"
    >
      <div className="hang-timer-top">
        <div className="hang-timer-title">
          <StopwatchIcon size={16} />
          <span>{targetSeconds}s Dead Hang Stopwatch</span>
          <div className="hang-period-toggle" role="group" aria-label="Target session for hang timer">
            <button
              type="button"
              className={`mini-seg ${targetPeriod === 'am' ? 'is-active is-am' : ''}`}
              onClick={() => setTargetPeriod('am')}
              disabled={running}
            >
              AM
            </button>
            <button
              type="button"
              className={`mini-seg ${targetPeriod === 'pm' ? 'is-active is-pm' : ''}`}
              onClick={() => setTargetPeriod('pm')}
              disabled={running}
            >
              PM
            </button>
          </div>
        </div>

        <div className="hang-timer-prefs">
          <label className="hang-autolog">
            <input
              type="checkbox"
              checked={autoLog}
              onChange={(e) => setAutoLog(e.target.checked)}
            />
            <span>Auto-check {targetPeriod.toUpperCase()} hang</span>
          </label>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'Mute timer audio cues' : 'Unmute timer audio cues'}
            title={soundEnabled ? 'Audio cues on (30s, 3-2-1, bell)' : 'Audio muted'}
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
            <div
              className="hang-track-fill"
              style={{ transform: `scaleX(${progress})` }}
            />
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
            className={`btn ${running ? 'btn-secondary' : 'btn-primary'}`}
            onClick={handleToggle}
          >
            {running ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
            <span>{running ? 'Pause' : completed ? 'Go Again' : remainingMs < totalMs ? 'Resume' : 'Start Hang'}</span>
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleReset}
            disabled={!running && remainingMs === totalMs && !completed}
            aria-label="Reset hang timer"
          >
            <ResetIcon size={14} />
          </button>
        </div>
      </div>

      {completed && (
        <div className="hang-complete-bar" role="status">
          <span className="hang-complete-msg">
            <CheckIcon size={14} />
            {autoLog || currentPeriodDone
              ? `${targetSeconds}s hang locked in for ${targetPeriod.toUpperCase()}.`
              : `${targetSeconds}s complete.`}
          </span>
          {!currentPeriodDone && (
            <button
              type="button"
              className="btn btn-emerald-sm"
              onClick={() => onLogHang(targetPeriod)}
            >
              Mark {targetPeriod.toUpperCase()} Hang Done
            </button>
          )}
        </div>
      )}
    </div>
  );
}
