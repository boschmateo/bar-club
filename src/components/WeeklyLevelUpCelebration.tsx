import { useEffect, useRef, useState } from 'react';
import type { Member, WeeklyLevelUpItem } from '../types';
import { formatShortDate } from '../lib/dates';
import { triggerHaptic } from '../lib/audio';
import { formatExerciseAmount } from '../lib/stats';
import {
  ArrowRightIcon,
  CheckIcon,
  ExerciseGlyph,
  PauseIcon,
  SlidersIcon,
} from './Icons';

interface WeeklyLevelUpCelebrationProps {
  member: Member;
  weekMondayKey: string;
  items: WeeklyLevelUpItem[];
  onAccept: () => void;
  onStayAtLastNumbers: () => Promise<void>;
  onEditInSettings: () => void;
}

interface RibbonParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rot: number;
  vRot: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
  flipPhase: number;
  flipSpeed: number;
  life: number;
  maxLife: number;
}

// Committed SPBarOffice athletic palette tuned for warm alabaster (#f6f5f0)
const RIBBON_PALETTE = [
  '#1D5CE0', // Signal Cobalt (AM)
  '#C43E16', // Track Vermilion (PM)
  '#5B3FD9', // Relay Violet (Night)
  '#147D55', // Court Emerald (Sweep)
  '#B45309', // Chalk Ochre
];

export function WeeklyLevelUpCelebration({
  member,
  weekMondayKey,
  items,
  onAccept,
  onStayAtLastNumbers,
  onEditInSettings,
}: WeeklyLevelUpCelebrationProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const primaryBtnRef = useRef<HTMLButtonElement>(null);
  const [rolled, setRolled] = useState(false);
  const [closing, setClosing] = useState(false);
  const [steppingBack, setSteppingBack] = useState(false);

  // Give the user a calm beat to read their previous numbers, then roll slowly upward
  useEffect(() => {
    triggerHaptic('sweep');
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      setRolled(true);
      primaryBtnRef.current?.focus();
      return;
    }

    const rollTimer = window.setTimeout(() => {
      setRolled(true);
    }, 780);

    const focusTimer = window.setTimeout(() => {
      primaryBtnRef.current?.focus();
    }, 600);

    return () => {
      window.clearTimeout(rollTimer);
      window.clearTimeout(focusTimer);
    };
  }, []);

  // Lock page scroll while full-screen sheet is open and bind Escape key
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !steppingBack) {
        e.preventDefault();
        handleClose(onAccept);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steppingBack]);

  // Whole-screen slow-drifting architectural paper ribbons on alabaster
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const particles: RibbonParticle[] = [];
    const isNarrow = width < 640;

    const spawnRibbonWave = (count: number, startYRatio: number, gentleUpward: boolean) => {
      for (let i = 0; i < count; i++) {
        // Spread across the entire viewport width, slightly favoring margins so typography stays effortless to read
        const x = Math.random() * width;
        const y = gentleUpward
          ? height * startYRatio + (Math.random() - 0.3) * 60
          : -16 - Math.random() * (height * 0.28);
        const speedUp = gentleUpward ? -(4.5 + Math.random() * 5.2) : 0.6 + Math.random() * 1.4;
        const vx = gentleUpward
          ? ((x < width * 0.5 ? 1 : -1) * (0.4 + Math.random() * 1.8) + (Math.random() - 0.5) * 1.5)
          : (Math.random() - 0.5) * 0.8;

        particles.push({
          x,
          y,
          vx,
          vy: speedUp,
          w: 7 + Math.random() * 9,
          h: 3 + Math.random() * 3.2,
          color: RIBBON_PALETTE[Math.floor(Math.random() * RIBBON_PALETTE.length)]!,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.055,
          swayPhase: Math.random() * Math.PI * 2,
          swaySpeed: 0.025 + Math.random() * 0.025,
          swayAmp: 0.35 + Math.random() * 0.65,
          flipPhase: Math.random() * Math.PI * 2,
          flipSpeed: 0.04 + Math.random() * 0.045,
          life: 0,
          maxLife: 4400 + Math.random() * 2400,
        });
      }
    };

    // Wave 1: serene overhead drift across the entire screen
    spawnRibbonWave(isNarrow ? 34 : 56, 0, false);

    // Wave 2: subtle upward lift right as the odometer drums start rolling
    const wave2Timer = window.setTimeout(() => {
      spawnRibbonWave(isNarrow ? 22 : 36, 0.98, true);
    }, 760);

    const startTime = performance.now();
    let prevTime = startTime;
    let rafId = 0;

    const frame = (now: number) => {
      const dtMs = Math.min(34, Math.max(8, now - prevTime));
      const dt = dtMs / 16.667;
      prevTime = now;
      const elapsed = now - startTime;

      ctx.clearRect(0, 0, width, height);

      let aliveCount = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        p.life += dtMs;
        if (p.life >= p.maxLife || p.y > height + 40) continue;
        aliveCount += 1;

        p.swayPhase += p.swaySpeed * dt;
        p.flipPhase += p.flipSpeed * dt;
        p.rot += p.vRot * dt;

        // Gentle paper aerodynamics: quick drag into a calm floating fall
        p.vx *= Math.pow(0.988, dt);
        p.vy = Math.min(1.65, p.vy * Math.pow(0.982, dt) + 0.075 * dt);
        p.x += (p.vx + Math.sin(p.swayPhase) * p.swayAmp) * dt;
        p.y += p.vy * dt;

        const progress = p.life / p.maxLife;
        const fadeIn = Math.min(1, p.life / 360);
        const fadeOut = progress < 0.72 ? 1 : Math.max(0, 1 - (progress - 0.72) / 0.28);
        const alpha = fadeIn * fadeOut * 0.78;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.max(0.24, Math.abs(Math.cos(p.flipPhase))));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
        ctx.restore();
      }

      if (aliveCount > 0 || elapsed < 900) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.clearTimeout(wave2Timer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const handleClose = (afterClose: () => void) => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      afterClose();
    }, 240);
  };

  const handleStayBack = async () => {
    if (steppingBack || closing) return;
    setSteppingBack(true);
    try {
      await onStayAtLastNumbers();
    } finally {
      setSteppingBack(false);
    }
  };

  const prevNumbersPreview =
    items.length <= 4
      ? items
          .map((item) => formatExerciseAmount(item.previousTarget, item.exercise.unit))
          .join(' · ')
      : `${items.length} workouts`;

  return (
    <div
      className={`levelup-sheet ${rolled ? 'is-rolled' : ''} ${closing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="levelup-heading"
    >
      <div className="levelup-top-rule" aria-hidden="true">
        <span className="levelup-top-seg is-am" />
        <span className="levelup-top-seg is-pm" />
        <span className="levelup-top-seg is-night" />
      </div>

      <canvas ref={canvasRef} className="levelup-canvas" aria-hidden="true" />

      <div className="levelup-stage">
        <header className="levelup-chrome">
          <span className="levelup-week-stamp">
            Week of {formatShortDate(weekMondayKey)}
          </span>
          <button
            type="button"
            className="levelup-close-btn"
            aria-label="Close weekly level-up summary"
            disabled={steppingBack}
            onClick={() => handleClose(onAccept)}
          >
            <span>Close</span>
            <span className="levelup-close-key" aria-hidden="true">
              ×
            </span>
          </button>
        </header>

        <div className="levelup-intro">
          <h1 id="levelup-heading" className="levelup-title">
            Level up, {member.name}.
          </h1>
          <p className="levelup-sub">
            You hit last week’s target days, so your numbers stepped up for the new week.
          </p>
        </div>

        <ul className="levelup-ledger" aria-label="Updated weekly targets">
          {items.map((item, idx) => {
            const prevText = formatExerciseAmount(item.previousTarget, item.exercise.unit);
            const nextText = formatExerciseAmount(item.newTarget, item.exercise.unit);
            const deltaText =
              item.exercise.unit === 'seconds' ? `+${item.delta}s` : `+${item.delta}`;

            return (
              <li
                key={item.exercise.id}
                className="levelup-row"
                style={
                  {
                    '--row-delay': `${240 + idx * 140}ms`,
                    '--roll-delay': `${idx * 240}ms`,
                    '--delta-delay': `${680 + idx * 240}ms`,
                  } as React.CSSProperties
                }
              >
                <div className="levelup-ex">
                  <ExerciseGlyph
                    kind={item.exercise.icon}
                    size={19}
                    className="levelup-ex-glyph"
                  />
                  <span className="levelup-ex-name">{item.exercise.name}</span>
                </div>

                <div className="levelup-readout">
                  <span className="levelup-prev" aria-label={`Previously ${prevText}`}>
                    {prevText}
                  </span>
                  <span className="levelup-arrow" aria-hidden="true">
                    <ArrowRightIcon size={14} />
                  </span>
                  <span className="levelup-drum" aria-label={`Now ${nextText}`}>
                    <span className="levelup-drum-track">
                      <span className="levelup-drum-val is-old" aria-hidden="true">
                        {prevText}
                      </span>
                      <span className="levelup-drum-val is-new">{nextText}</span>
                    </span>
                  </span>
                  <span className="levelup-delta">{deltaText}</span>
                </div>
              </li>
            );
          })}
        </ul>

        <footer className="levelup-footer">
          <div className="levelup-alt-actions">
            <button
              type="button"
              className="levelup-text-btn"
              disabled={steppingBack}
              onClick={() => void handleStayBack()}
            >
              <PauseIcon size={13} />
              <span>
                {steppingBack
                  ? 'Reverting…'
                  : `Stay at ${prevNumbersPreview}`}
              </span>
            </button>

            <button
              type="button"
              className="levelup-text-btn is-muted"
              disabled={steppingBack}
              onClick={() => handleClose(onEditInSettings)}
            >
              <SlidersIcon size={13} />
              <span>Edit in Settings</span>
            </button>
          </div>

          <button
            ref={primaryBtnRef}
            type="button"
            className="levelup-primary-btn"
            disabled={steppingBack}
            onClick={() => handleClose(onAccept)}
          >
            <CheckIcon size={15} />
            <span>Start the week</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
