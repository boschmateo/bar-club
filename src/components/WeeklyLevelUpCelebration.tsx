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
  TrendUpIcon,
} from './Icons';

interface WeeklyLevelUpCelebrationProps {
  member: Member;
  weekMondayKey: string;
  items: WeeklyLevelUpItem[];
  onAccept: () => void;
  onStayAtLastNumbers: () => Promise<void>;
  onEditInSettings: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rot: number;
  vRot: number;
  tilt: number;
  vTilt: number;
  shape: 'ribbon' | 'spark' | 'bar';
  life: number;
  maxLife: number;
}

interface PulseRing {
  radius: number;
  maxRadius: number;
  color: string;
  delayMs: number;
  durationMs: number;
}

const CELEBRATION_COLORS = [
  '#1D5CE0', // Signal Cobalt (AM)
  '#D94B1F', // Track Vermilion (PM)
  '#6E52F0', // Relay Violet (Night)
  '#19A974', // Court Emerald (Sweep)
  '#F59E0B', // Chalk Amber
  '#F6F5F0', // Architectural Alabaster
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
  const acceptBtnRef = useRef<HTMLButtonElement>(null);
  const [rolled, setRolled] = useState(false);
  const [closing, setClosing] = useState(false);
  const [steppingBack, setSteppingBack] = useState(false);

  // Trigger haptic and stage the split-flap odometer roll right after card entrance
  useEffect(() => {
    triggerHaptic('sweep');
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      setRolled(true);
      acceptBtnRef.current?.focus();
      return;
    }

    const rollTimer = window.setTimeout(() => {
      setRolled(true);
    }, 340);

    const focusTimer = window.setTimeout(() => {
      acceptBtnRef.current?.focus();
    }, 450);

    return () => {
      window.clearTimeout(rollTimer);
      window.clearTimeout(focusTimer);
    };
  }, []);

  // Lock background page scroll and listen for Escape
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

  // Whole-screen kinetic canvas: track shockwave rings + dual corner athletic ribbon cannons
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

    const particles: Particle[] = [];
    const diag = Math.hypot(width, height);
    const isNarrow = width < 640;

    const spawnBurst = (
      originX: number,
      originY: number,
      angleMin: number,
      angleMax: number,
      speedMin: number,
      speedMax: number,
      count: number,
    ) => {
      for (let i = 0; i < count; i++) {
        const angle = angleMin + Math.random() * (angleMax - angleMin);
        const speed = speedMin + Math.random() * (speedMax - speedMin);
        const roll = Math.random();
        const shape: Particle['shape'] =
          roll < 0.56 ? 'ribbon' : roll < 0.84 ? 'bar' : 'spark';
        particles.push({
          x: originX + (Math.random() - 0.5) * 20,
          y: originY + (Math.random() - 0.5) * 20,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          w: shape === 'ribbon' ? 8 + Math.random() * 7 : shape === 'bar' ? 14 + Math.random() * 10 : 5 + Math.random() * 4,
          h: shape === 'ribbon' ? 4 + Math.random() * 4 : shape === 'bar' ? 2.5 : 5 + Math.random() * 4,
          color: CELEBRATION_COLORS[Math.floor(Math.random() * CELEBRATION_COLORS.length)]!,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.22,
          tilt: Math.random() * Math.PI * 2,
          vTilt: 0.08 + Math.random() * 0.14,
          shape,
          life: 0,
          maxLife: 1900 + Math.random() * 1600,
        });
      }
    };

    const sideCount = isNarrow ? 34 : 58;
    const centerCount = isNarrow ? 26 : 44;

    // Launch wave 1: twin bottom-corner track cannons
    spawnBurst(width * 0.06, height * 0.96, -Math.PI * 0.44, -Math.PI * 0.16, 11, 21, sideCount);
    spawnBurst(width * 0.94, height * 0.96, -Math.PI * 0.84, -Math.PI * 0.56, 11, 21, sideCount);
    // Radial center burst timed with card arrival
    spawnBurst(width * 0.5, height * 0.46, -Math.PI, Math.PI, 4.5, 13, centerCount);

    // Launch wave 2: crisp follow-up right as odometer numbers snap into place
    const wave2Timer = window.setTimeout(() => {
      spawnBurst(width * 0.18, height * 0.98, -Math.PI * 0.48, -Math.PI * 0.24, 10, 18, Math.round(sideCount * 0.55));
      spawnBurst(width * 0.82, height * 0.98, -Math.PI * 0.76, -Math.PI * 0.52, 10, 18, Math.round(sideCount * 0.55));
    }, 380);

    const rings: PulseRing[] = [
      { radius: 24, maxRadius: diag * 0.62, color: 'rgba(25, 169, 116, 0.42)', delayMs: 0, durationMs: 1150 },
      { radius: 24, maxRadius: diag * 0.7, color: 'rgba(29, 92, 224, 0.34)', delayMs: 140, durationMs: 1300 },
      { radius: 24, maxRadius: diag * 0.52, color: 'rgba(246, 245, 240, 0.24)', delayMs: 360, durationMs: 1050 },
    ];

    const startTime = performance.now();
    let prevTime = startTime;
    let rafId = 0;

    const frame = (now: number) => {
      const dtMs = Math.min(34, Math.max(8, now - prevTime));
      const dt = dtMs / 16.667;
      prevTime = now;
      const elapsed = now - startTime;

      ctx.clearRect(0, 0, width, height);

      // 1. Expanding timing-track shockwave rings
      let anyRingActive = false;
      for (const ring of rings) {
        const local = elapsed - ring.delayMs;
        if (local < 0 || local > ring.durationMs) continue;
        anyRingActive = true;
        const t = local / ring.durationMs;
        const eased = 1 - Math.pow(1 - t, 3);
        const r = ring.radius + (ring.maxRadius - ring.radius) * eased;
        const alpha = (1 - t) * (1 - t);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = Math.max(1, 3.2 * (1 - t));
        ctx.beginPath();
        ctx.arc(width * 0.5, height * 0.48, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Kinetic athletic ribbons & precision sparks
      let aliveCount = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        p.life += dtMs;
        if (p.life >= p.maxLife) continue;
        aliveCount += 1;

        p.vx *= Math.pow(0.982, dt);
        p.vy = p.vy * Math.pow(0.985, dt) + 0.34 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vRot * dt;
        p.tilt += p.vTilt * dt;

        const progress = p.life / p.maxLife;
        const alpha = progress < 0.72 ? 1 : Math.max(0, 1 - (progress - 0.72) / 0.28);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;

        if (p.shape === 'ribbon') {
          const scaleY = Math.cos(p.tilt);
          ctx.scale(1, Math.max(0.22, Math.abs(scaleY)));
          ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
        } else if (p.shape === 'bar') {
          ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -p.h * 0.6);
          ctx.lineTo(p.w * 0.6, 0);
          ctx.lineTo(0, p.h * 0.6);
          ctx.lineTo(-p.w * 0.6, 0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      if (aliveCount > 0 || anyRingActive || elapsed < 500) {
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
    }, 180);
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
      ? items.map((item) => formatExerciseAmount(item.previousTarget, item.exercise.unit)).join(' · ')
      : `${items.length} workouts`;

  return (
    <div
      className={`levelup-overlay ${closing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="levelup-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget && !steppingBack) {
          handleClose(onAccept);
        }
      }}
    >
      <canvas ref={canvasRef} className="levelup-canvas" aria-hidden="true" />

      <div className={`levelup-card ${rolled ? 'is-rolled' : ''}`}>
        <div className="levelup-timing-bar" aria-hidden="true">
          <span className="levelup-timing-seg is-am" />
          <span className="levelup-timing-seg is-pm" />
          <span className="levelup-timing-seg is-night" />
        </div>

        <button
          type="button"
          className="levelup-close-btn"
          aria-label="Close level-up summary"
          disabled={steppingBack}
          onClick={() => handleClose(onAccept)}
        >
          ×
        </button>

        <div className="levelup-head">
          <span className="levelup-emblem" aria-hidden="true">
            <TrendUpIcon size={24} />
          </span>
          <h2 id="levelup-heading" className="levelup-title">
            New Week. Level Up.
          </h2>
          <p className="levelup-sub">
            You hit your weekly goal, <strong>{member.name}</strong> — your targets stepped up for
            the week of <strong>{formatShortDate(weekMondayKey)}</strong>.
          </p>
        </div>

        <ul className="levelup-list" aria-label="Updated weekly targets">
          {items.map((item, idx) => {
            const prevText = formatExerciseAmount(item.previousTarget, item.exercise.unit);
            const nextText = formatExerciseAmount(item.newTarget, item.exercise.unit);
            const deltaText =
              item.exercise.unit === 'seconds' ? `+${item.delta}s` : `+${item.delta}`;

            return (
              <li
                key={item.exercise.id}
                className="levelup-row"
                style={{ '--row-delay': `${110 + idx * 75}ms` } as React.CSSProperties}
              >
                <div className="levelup-ex">
                  <span className="levelup-ex-icon" aria-hidden="true">
                    <ExerciseGlyph kind={item.exercise.icon} size={17} />
                  </span>
                  <span className="levelup-ex-name">{item.exercise.name}</span>
                </div>

                <div className="levelup-numbers">
                  <span className="levelup-prev" aria-label={`Previously ${prevText}`}>
                    {prevText}
                  </span>
                  <span className="levelup-arrow" aria-hidden="true">
                    <ArrowRightIcon size={13} />
                  </span>
                  <span
                    className="levelup-drum"
                    aria-label={`Now ${nextText}`}
                  >
                    <span
                      className="levelup-drum-track"
                      style={{ '--roll-delay': `${idx * 85}ms` } as React.CSSProperties}
                    >
                      <span className="levelup-drum-val is-old" aria-hidden="true">
                        {prevText}
                      </span>
                      <span className="levelup-drum-val is-new">{nextText}</span>
                    </span>
                  </span>
                  <span
                    className="levelup-delta"
                    style={{ '--delta-delay': `${240 + idx * 85}ms` } as React.CSSProperties}
                  >
                    {deltaText}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="levelup-actions">
          <button
            ref={acceptBtnRef}
            type="button"
            className="levelup-primary-btn"
            disabled={steppingBack}
            onClick={() => handleClose(onAccept)}
          >
            <CheckIcon size={16} />
            <span>Lock In New Targets</span>
          </button>

          <div className="levelup-secondary-row">
            <button
              type="button"
              className="levelup-link-btn is-stepback"
              disabled={steppingBack}
              onClick={() => void handleStayBack()}
            >
              <PauseIcon size={12} />
              <span>
                {steppingBack
                  ? 'Reverting…'
                  : `Stay at last numbers (${prevNumbersPreview})`}
              </span>
            </button>

            <span className="levelup-sep" aria-hidden="true">
              ·
            </span>

            <button
              type="button"
              className="levelup-link-btn"
              disabled={steppingBack}
              onClick={() => handleClose(onEditInSettings)}
            >
              <SlidersIcon size={12} />
              <span>Edit in Settings</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
