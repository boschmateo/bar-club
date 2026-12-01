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

type ConfettiShape = 'foil' | 'streamer' | 'diamond' | 'dot';

interface ConfettiPiece {
  layer: 'back' | 'front';
  shape: ConfettiShape;
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  frontColor: string;
  backColor: string;
  metallic: boolean;
  depth: number;
  rot: number;
  vRot: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
  flipPhase: number;
  flipSpeed: number;
  curlFreq: number;
  terminalVy: number;
  gravity: number;
  life: number;
  maxLife: number;
}

interface ColorPair {
  front: string;
  back: string;
  metallic?: boolean;
}

// Curated SPBarOffice palette + warm champagne gold foil tuned for alabaster (#f6f5f0)
const CONFETTI_PALETTE: readonly ColorPair[] = [
  { front: '#1D5CE0', back: '#7DA8FA' }, // Signal Cobalt (AM)
  { front: '#2E6DF0', back: '#B7D0FF' }, // Sky Cobalt
  { front: '#D94B1F', back: '#F79D7E' }, // Track Vermilion (PM)
  { front: '#E85D30', back: '#FBC5B2' }, // Warm Coral
  { front: '#5B3FD9', back: '#A695F5' }, // Relay Violet (Night)
  { front: '#147D55', back: '#6ED1A8' }, // Court Emerald (Sweep)
  { front: '#1DA36E', back: '#A7E8CC' }, // Mint Leaf
  { front: '#D9910B', back: '#FBE08A', metallic: true }, // Champagne Gold Foil
  { front: '#E6A817', back: '#FFF2B8', metallic: true }, // Sunlit Gold Foil
  { front: '#C81E4B', back: '#F48FA9' }, // Sprint Crimson
];

function drawConfettiPiece(ctx: CanvasRenderingContext2D, p: ConfettiPiece, alpha: number) {
  const cosFlip = Math.cos(p.flipPhase);
  const absCos = Math.abs(cosFlip);
  const showingFront = cosFlip >= 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);

  const baseColor = showingFront ? p.frontColor : p.backColor;

  if (p.shape === 'streamer') {
    // Graceful undulating paper ribbon streamer
    const wave = Math.sin(p.swayPhase * 1.4) * p.h * 1.35;
    const halfLen = p.w * 0.5;
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = Math.max(2, p.h * (0.45 + 0.55 * absCos));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-halfLen, 0);
    ctx.bezierCurveTo(-halfLen * 0.35, -wave, halfLen * 0.35, wave, halfLen, 0);
    ctx.stroke();

    // Subtle specular glint on metallic streamers
    if (p.metallic && absCos > 0.35 && absCos < 0.72) {
      ctx.globalAlpha = alpha * 0.65;
      ctx.strokeStyle = '#FFFDF5';
      ctx.lineWidth = Math.max(1, p.h * 0.3);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // 3D paper tumble foreshortening
  ctx.scale(1, Math.max(0.18, absCos));
  ctx.fillStyle = baseColor;

  if (p.shape === 'foil') {
    const r = Math.min(2.2, p.h * 0.35);
    const hw = p.w * 0.5;
    const hh = p.h * 0.5;
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(-hw, -hh, p.w, p.h, r);
      ctx.fill();
    } else {
      ctx.fillRect(-hw, -hh, p.w, p.h);
    }

    // Specular foil highlight when catching the light mid-tumble
    if (absCos > 0.25 && absCos < 0.62) {
      ctx.fillStyle = p.metallic ? 'rgba(255, 253, 240, 0.75)' : 'rgba(255, 255, 255, 0.34)';
      ctx.fillRect(-hw + 1, -hh + 0.5, p.w * 0.45, Math.max(1.2, p.h * 0.42));
    }
  } else if (p.shape === 'diamond') {
    const hw = p.w * 0.55;
    const hh = p.h * 0.72;
    ctx.beginPath();
    ctx.moveTo(0, -hh);
    ctx.lineTo(hw, 0);
    ctx.lineTo(0, hh);
    ctx.lineTo(-hw, 0);
    ctx.closePath();
    ctx.fill();

    if (p.metallic && absCos > 0.3 && absCos < 0.7) {
      ctx.fillStyle = 'rgba(255, 255, 245, 0.7)';
      ctx.beginPath();
      ctx.moveTo(0, -hh * 0.65);
      ctx.lineTo(hw * 0.45, 0);
      ctx.lineTo(0, hh * 0.25);
      ctx.lineTo(-hw * 0.45, 0);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Crisp paper dot
    ctx.beginPath();
    ctx.arc(0, 0, p.w * 0.38, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function WeeklyLevelUpCelebration({
  member,
  weekMondayKey,
  items,
  onAccept,
  onStayAtLastNumbers,
  onEditInSettings,
}: WeeklyLevelUpCelebrationProps) {
  const backCanvasRef = useRef<HTMLCanvasElement>(null);
  const frontCanvasRef = useRef<HTMLCanvasElement>(null);
  const spawnAtPointRef = useRef<((x: number, y: number) => void) | null>(null);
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

  // Dual-depth whole-screen confetti choreography (background canopy + foreground foil shimmer)
  useEffect(() => {
    const backCanvas = backCanvasRef.current;
    const frontCanvas = frontCanvasRef.current;
    if (!backCanvas || !frontCanvas) return;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const backCtx = backCanvas.getContext('2d');
    const frontCtx = frontCanvas.getContext('2d');
    if (!backCtx || !frontCtx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const [canvas, ctx] of [
        [backCanvas, backCtx],
        [frontCanvas, frontCtx],
      ] as const) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const particles: ConfettiPiece[] = [];
    const isNarrow = width < 640;

    const pickShape = (): ConfettiShape => {
      const r = Math.random();
      if (r < 0.46) return 'foil';
      if (r < 0.72) return 'streamer';
      if (r < 0.88) return 'diamond';
      return 'dot';
    };

    const makePiece = (
      x: number,
      y: number,
      vx: number,
      vy: number,
      preferFront: boolean,
      maxLifeMs?: number,
    ): ConfettiPiece => {
      const palette = CONFETTI_PALETTE[Math.floor(Math.random() * CONFETTI_PALETTE.length)]!;
      const shape = pickShape();
      const layer: 'back' | 'front' = preferFront && Math.random() < 0.34 ? 'front' : 'back';
      const depth = layer === 'front' ? 1.05 + Math.random() * 0.3 : 0.62 + Math.random() * 0.42;

      const baseW =
        shape === 'streamer'
          ? 20 + Math.random() * 16
          : shape === 'foil'
            ? 9 + Math.random() * 8
            : shape === 'diamond'
              ? 8 + Math.random() * 6
              : 7 + Math.random() * 5;
      const baseH =
        shape === 'streamer'
          ? 3.2 + Math.random() * 2.2
          : shape === 'foil'
            ? 4.8 + Math.random() * 4.2
            : baseW;

      return {
        layer,
        shape,
        x,
        y,
        vx,
        vy,
        w: baseW * depth,
        h: baseH * depth,
        frontColor: palette.front,
        backColor: palette.back,
        metallic: Boolean(palette.metallic) || Math.random() < 0.2,
        depth,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.065,
        swayPhase: Math.random() * Math.PI * 2,
        swaySpeed: 0.024 + Math.random() * 0.028,
        swayAmp: (0.45 + Math.random() * 0.85) * depth,
        flipPhase: Math.random() * Math.PI * 2,
        flipSpeed: 0.045 + Math.random() * 0.06,
        curlFreq: 0.03 + Math.random() * 0.03,
        terminalVy: (1.05 + Math.random() * 1.15) * depth,
        gravity: 0.095 + Math.random() * 0.045,
        life: 0,
        maxLife: maxLifeMs ?? 5600 + Math.random() * 3200,
      };
    };

    // Twin graceful bottom-corner fountains arcing high across the viewport
    const spawnCornerFountains = (countPerSide: number, power = 1) => {
      const baseSpeed = Math.min(20, Math.max(12.5, height * 0.02)) * power;
      for (let i = 0; i < countPerSide; i++) {
        // Left cannon aiming up-right
        const aL = -Math.PI * (0.44 - Math.random() * 0.24);
        const sL = baseSpeed * (0.62 + Math.random() * 0.56);
        particles.push(
          makePiece(
            width * (0.02 + Math.random() * 0.08),
            height * (0.94 + Math.random() * 0.08),
            Math.cos(aL) * sL,
            Math.sin(aL) * sL,
            true,
          ),
        );

        // Right cannon aiming up-left
        const aR = -Math.PI * (0.56 + Math.random() * 0.24);
        const sR = baseSpeed * (0.62 + Math.random() * 0.56);
        particles.push(
          makePiece(
            width * (0.9 + Math.random() * 0.08),
            height * (0.94 + Math.random() * 0.08),
            Math.cos(aR) * sR,
            Math.sin(aR) * sR,
            true,
          ),
        );
      }
    };

    // Lush overhead canopy shower drifting softly across the full screen width
    const spawnOverheadShower = (count: number) => {
      for (let i = 0; i < count; i++) {
        const x = Math.random() * width;
        const y = -12 - Math.random() * (height * 0.42);
        const vx = (Math.random() - 0.5) * 1.25;
        const vy = 0.6 + Math.random() * 1.6;
        // Keep foreground pieces slightly favoring margins so typography stays effortless to read
        const inMargin = x < width * 0.22 || x > width * 0.78;
        particles.push(makePiece(x, y, vx, vy, inMargin || Math.random() < 0.25));
      }
    };

    // Gentle radial pop (used for odometer sync + playful background click/tap)
    const spawnRadialPop = (cx: number, cy: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI + Math.random() * Math.PI * 2;
        const speed = 3.5 + Math.random() * 7.5;
        particles.push(
          makePiece(
            cx + (Math.random() - 0.5) * 16,
            cy + (Math.random() - 0.5) * 16,
            Math.cos(angle) * speed,
            Math.sin(angle) * speed - 2.4,
            true,
            4600 + Math.random() * 2200,
          ),
        );
      }
    };

    const startTime = performance.now();
    let prevTime = startTime;
    let rafId = 0;
    let running = false;

    const tick = (now: number) => {
      const dtMs = Math.min(34, Math.max(8, now - prevTime));
      const dt = dtMs / 16.667;
      prevTime = now;
      const elapsed = now - startTime;

      backCtx.clearRect(0, 0, width, height);
      frontCtx.clearRect(0, 0, width, height);

      let aliveCount = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        p.life += dtMs;
        if (p.life >= p.maxLife || p.y > height + 54) continue;
        aliveCount += 1;

        p.swayPhase += p.swaySpeed * dt;
        p.flipPhase += p.flipSpeed * dt;
        p.rot += p.vRot * dt;

        // Realistic paper aerodynamics: energetic launch decays softly into a feather-light flutter
        p.vx *= Math.pow(0.976, dt);
        if (p.vy < p.terminalVy) {
          p.vy = Math.min(p.terminalVy, p.vy * Math.pow(0.978, dt) + p.gravity * dt);
        } else {
          p.vy = p.vy * Math.pow(0.97, dt) + p.terminalVy * (1 - Math.pow(0.97, dt));
        }

        const flutterX = Math.sin(p.swayPhase) * p.swayAmp;
        p.x += (p.vx + flutterX) * dt;
        p.y += p.vy * dt;

        const progress = p.life / p.maxLife;
        const fadeIn = Math.min(1, p.life / 280);
        const fadeOut = progress < 0.74 ? 1 : Math.max(0, 1 - (progress - 0.74) / 0.26);
        const layerOpacity = p.layer === 'front' ? 0.92 : 0.72;
        const alpha = fadeIn * fadeOut * layerOpacity;

        drawConfettiPiece(p.layer === 'front' ? frontCtx : backCtx, p, alpha);
      }

      // Compact dead particles periodically if user triggers extra bursts
      if (particles.length > 520) {
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i]!;
          if (p.life >= p.maxLife || p.y > height + 54) {
            particles.splice(i, 1);
          }
        }
      }

      if (aliveCount > 0 || elapsed < 2200) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        running = false;
        backCtx.clearRect(0, 0, width, height);
        frontCtx.clearRect(0, 0, width, height);
      }
    };

    const ensureRunning = () => {
      if (running) return;
      running = true;
      prevTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    spawnAtPointRef.current = (x: number, y: number) => {
      spawnRadialPop(x, y, isNarrow ? 26 : 42);
      ensureRunning();
    };

    // Wave 1 (0ms): lush twin corner fountains + opening canopy shower
    spawnCornerFountains(isNarrow ? 34 : 56, 1.0);
    spawnOverheadShower(isNarrow ? 42 : 72);
    ensureRunning();

    // Wave 2 (780ms): synchronized encore lift right as the odometer drums begin rolling!
    const wave2Timer = window.setTimeout(() => {
      spawnCornerFountains(isNarrow ? 24 : 40, 0.92);
      spawnOverheadShower(isNarrow ? 34 : 58);
      ensureRunning();
    }, 780);

    // Wave 3 (1850ms): final golden-hour slow drift canopy as the last row stamps in
    const wave3Timer = window.setTimeout(() => {
      spawnOverheadShower(isNarrow ? 28 : 48);
      ensureRunning();
    }, 1850);

    return () => {
      spawnAtPointRef.current = null;
      window.clearTimeout(wave2Timer);
      window.clearTimeout(wave3Timer);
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
      onClick={(e) => {
        // Clicking/tapping open alabaster space launches an extra confetti burst
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a')) return;
        triggerHaptic('tap');
        spawnAtPointRef.current?.(e.clientX, e.clientY);
      }}
    >
      <div className="levelup-top-rule" aria-hidden="true">
        <span className="levelup-top-seg is-am" />
        <span className="levelup-top-seg is-pm" />
        <span className="levelup-top-seg is-night" />
      </div>

      <canvas ref={backCanvasRef} className="levelup-canvas is-back" aria-hidden="true" />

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

      <canvas ref={frontCanvasRef} className="levelup-canvas is-front" aria-hidden="true" />
    </div>
  );
}
