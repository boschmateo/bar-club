import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { BadgeDefinition, UserBadge } from '../types';
import {
  PHYSICAL_BADGE_MM,
  PHYSICAL_BASE_HEIGHT_MM,
  PHYSICAL_EMBLEM_HEIGHT_MM,
  STAND_TILT_DEG,
  buildInteractiveBadgeSceneObject,
  downloadBadgeStl,
  downloadStandStl,
} from '../lib/badge-geometry';
import { formatEdition } from '../lib/badges';
import { BadgeCoin2D } from './BadgeCoin2D';
import { DownloadIcon, RefreshIcon } from './Icons';

export interface BadgeStage3DProps {
  badge: BadgeDefinition;
  award: UserBadge | null;
  ownerName: string | null;
  initialStlPreview?: boolean;
  canExportStl?: boolean;
}

export default function BadgeStage3D({
  badge,
  award,
  ownerName,
  initialStlPreview = false,
  canExportStl = false,
}: BadgeStage3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [stlPreview, setStlPreview] = useState(initialStlPreview);
  const [showStand, setShowStand] = useState(Boolean(initialStlPreview || badge.isPhysical));
  const [autoFloat, setAutoFloat] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const [showingBack, setShowingBack] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [tiltEnabled, setTiltEnabled] = useState(false);

  const stateRef = useRef({
    rotX: 0.2,
    rotY: -0.46,
    targetFlipY: 0,
    currentFlipY: 0,
    velX: 0,
    velY: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    phase: 0,
    autoFloat: true,
    tiltX: 0,
    tiltY: 0,
  });

  useEffect(() => {
    stateRef.current.autoFloat = autoFloat;
  }, [autoFloat]);

  useEffect(() => {
    stateRef.current.targetFlipY = flipped ? Math.PI : 0;
  }, [flipped]);

  // Reset orientation cleanly when inspecting a different badge
  useEffect(() => {
    setFlipped(false);
    setShowStand(Boolean(initialStlPreview || badge.isPhysical));
    stateRef.current.rotX = 0.2;
    stateRef.current.rotY = -0.46;
    stateRef.current.targetFlipY = 0;
    stateRef.current.currentFlipY = 0;
    stateRef.current.velX = 0;
    stateRef.current.velY = 0;
  }, [badge.id, badge.isPhysical, initialStlPreview]);

  // Optional iOS/mobile gyroscope light tilt (strictly user-initiated)
  const handleToggleTilt = useCallback(async () => {
    if (tiltEnabled) {
      setTiltEnabled(false);
      stateRef.current.tiltX = 0;
      stateRef.current.tiltY = 0;
      return;
    }
    try {
      const DeviceOri = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (DeviceOri && typeof DeviceOri.requestPermission === 'function') {
        const perm = await DeviceOri.requestPermission();
        if (perm !== 'granted') return;
      }
      setTiltEnabled(true);
    } catch {
      setTiltEnabled(false);
    }
  }, [tiltEnabled]);

  useEffect(() => {
    if (!tiltEnabled) return;
    const onOrientation = (e: DeviceOrientationEvent) => {
      const gamma = Math.max(-35, Math.min(35, e.gamma ?? 0));
      const beta = Math.max(-35, Math.min(35, (e.beta ?? 45) - 45));
      stateRef.current.tiltY = (gamma / 35) * 0.32;
      stateRef.current.tiltX = (beta / 35) * 0.22;
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, [tiltEnabled]);

  const awardKey = award
    ? `${award.userId}:${award.badgeId}:${award.editionNumber}:${award.dedication}`
    : 'locked';
  const badgeVisualKey = `${badge.id}:${badge.shape}:${badge.material}:${badge.icon}:${badge.isPhysical ? 1 : 0}:${badge.name}`;
  const sceneInputsRef = useRef({ badge, award, ownerName, stlPreview, showStand });
  sceneInputsRef.current = { badge, award, ownerName, stlPreview, showStand };

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    const {
      badge: curBadge,
      award: curAward,
      ownerName: curOwnerName,
      stlPreview: curStlPreview,
      showStand: curShowStand,
    } = sceneInputsRef.current;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      stateRef.current.autoFloat = false;
      setAutoFloat(false);
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    setWebglFailed(false);
    const width = Math.max(240, container.clientWidth || 320);
    const height = Math.max(240, container.clientHeight || 300);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    if (curShowStand) {
      camera.position.set(0, 0.28, 5.55);
      camera.lookAt(0, -0.06, 0);
    } else {
      camera.position.set(0, 0.08, 5.1);
      camera.lookAt(0, 0, 0);
    }

    // Procedural studio PMREM reflections (zero external HDRI fetches)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const keyLight = new THREE.DirectionalLight(0xfff9ee, 1.45);
    keyLight.position.set(3.2, 4.4, 4.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9ec5ff, 0.9);
    rimLight.position.set(-4.0, 2.2, -3.5);
    scene.add(rimLight);

    const fillLight = new THREE.HemisphereLight(0xffffff, 0x262932, 0.62);
    scene.add(fillLight);

    const { group: badgeObj, dispose: disposeBadge } = buildInteractiveBadgeSceneObject(curBadge, {
      award: curAward,
      ownerName: curOwnerName,
      stlPreview: curStlPreview,
      showStand: curShowStand,
    });
    scene.add(badgeObj);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (!container) return;
            const w = Math.max(220, container.clientWidth);
            const h = Math.max(220, container.clientHeight);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
          })
        : null;
    resizeObserver?.observe(container);

    let rafId = 0;
    let lastBackFlag = false;
    let lastFrameTime = performance.now();

    const animate = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      const frameScale = dt * 60;

      const s = stateRef.current;
      if (!s.dragging) {
        s.rotY += s.velY * frameScale;
        s.rotX = Math.max(-0.85, Math.min(0.85, s.rotX + s.velX * frameScale));
        const dampX = Math.pow(0.92, frameScale);
        const dampY = Math.pow(0.94, frameScale);
        s.velX *= dampX;
        s.velY *= dampY;
        if (Math.abs(s.velX) < 0.0004) s.velX = 0;
        if (Math.abs(s.velY) < 0.0004) s.velY = 0;
        s.currentFlipY += (s.targetFlipY - s.currentFlipY) * (1 - Math.pow(0.86, frameScale));
        if (s.autoFloat) s.phase += dt * 1.25;
      }

      const floatX = s.autoFloat && !s.dragging ? Math.sin(s.phase * 0.9) * 0.06 : 0;
      const floatY = s.autoFloat && !s.dragging ? Math.cos(s.phase * 0.65) * 0.16 : 0;
      badgeObj.rotation.x = Math.max(-0.95, Math.min(0.95, s.rotX + floatX + s.tiltX));
      badgeObj.rotation.y = s.rotY + s.currentFlipY + floatY + s.tiltY;
      badgeObj.position.y = s.autoFloat && !curShowStand ? Math.sin(s.phase * 1.1) * 0.035 : 0;

      const normY = ((badgeObj.rotation.y % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const isBack = normY > Math.PI / 2 && normY < (Math.PI * 3) / 2;
      if (isBack !== lastBackFlag) {
        lastBackFlag = isBack;
        setShowingBack(isBack);
      }

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      disposeBadge();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [badgeVisualKey, awardKey, ownerName, stlPreview, showStand]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const s = stateRef.current;
    s.dragging = true;
    s.lastX = e.clientX;
    s.lastY = e.clientY;
    s.velX = 0;
    s.velY = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (!s.dragging) return;
    const dx = e.clientX - s.lastX;
    const dy = e.clientY - s.lastY;
    s.lastX = e.clientX;
    s.lastY = e.clientY;
    s.rotY += dx * 0.012;
    s.rotX = Math.max(-0.85, Math.min(0.85, s.rotX + dy * 0.008));
    s.velY = dx * 0.0065;
    s.velX = dy * 0.004;
  };

  const onPointerEnd = () => {
    stateRef.current.dragging = false;
  };

  const supportsOrientation =
    typeof window !== 'undefined' && 'DeviceOrientationEvent' in window && window.innerWidth <= 1024;

  return (
    <div className="badge-stage-shell">
      <div
        className={`badge-turntable ${stlPreview ? 'is-stl' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        role="region"
        aria-label={`Interactive 3D view of ${badge.name}. Drag to rotate 360 degrees.`}
      >
        <div className="badge-stage-hud">
          <span className="badge-hud-tag">
            {showingBack ? 'BACK · ENGRAVED' : 'FRONT'} ·{' '}
            {stlPreview ? 'PLA PRINT' : award ? '3D PBR' : 'LOCKED'}
            {showStand ? ' · STAND' : ''}
          </span>
          {badge.isPhysical && (
            <span className="badge-hud-tag is-physical">
              3D PRINT {award ? formatEdition(award.editionNumber) : 'EDITION'}
            </span>
          )}
        </div>

        {webglFailed ? (
          <div className="badge-stage-fallback">
            <BadgeCoin2D
              shape={badge.shape}
              material={badge.material}
              icon={badge.icon}
              size={148}
              locked={!award && !stlPreview}
            />
            <span className="badge-fallback-note">2D fallback (WebGL unavailable)</span>
          </div>
        ) : (
          <div ref={hostRef} className="badge-canvas-host" />
        )}

        {(stlPreview || showStand) && (
          <div className="badge-stl-spec-pill">
            {stlPreview
              ? `${PHYSICAL_BADGE_MM}mm × ${PHYSICAL_EMBLEM_HEIGHT_MM}mm · Z-swap ${PHYSICAL_BASE_HEIGHT_MM}mm · ${STAND_TILT_DEG}° desk stand`
              : `${STAND_TILT_DEG}° universal slide-in desk stand · 34mm trophy`}
          </div>
        )}

        <div className="badge-stage-controls">
          <button
            type="button"
            className="badge-ctrl-btn"
            onClick={() => setFlipped((f) => !f)}
          >
            <RefreshIcon size={12} />
            <span>{flipped ? 'Flip Front' : 'Flip Back'}</span>
          </button>

          <button
            type="button"
            className={`badge-ctrl-btn ${showStand ? 'is-active' : ''}`}
            onClick={() => setShowStand((v) => !v)}
          >
            <span>Desk Stand</span>
          </button>

          <button
            type="button"
            className={`badge-ctrl-btn ${stlPreview ? 'is-stl-active' : ''}`}
            onClick={() => {
              setStlPreview((v) => {
                const next = !v;
                if (next) setShowStand(true);
                return next;
              });
            }}
          >
            <span>PLA Print View</span>
          </button>

          <button
            type="button"
            className={`badge-ctrl-btn ${autoFloat ? 'is-active' : ''}`}
            onClick={() => setAutoFloat((v) => !v)}
          >
            <span>Auto-Float</span>
          </button>

          {supportsOrientation && (
            <button
              type="button"
              className={`badge-ctrl-btn ${tiltEnabled ? 'is-active' : ''}`}
              onClick={() => void handleToggleTilt()}
            >
              <span>Tilt</span>
            </button>
          )}
        </div>
      </div>

      {canExportStl && (
        <div className="badge-stl-downloads">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => downloadBadgeStl(badge)}
          >
            <DownloadIcon size={13} />
            <span>Badge .STL ({PHYSICAL_BADGE_MM}mm)</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => downloadStandStl()}
          >
            <DownloadIcon size={13} />
            <span>Universal Stand .STL</span>
          </button>
        </div>
      )}
    </div>
  );
}
