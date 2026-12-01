import * as THREE from 'three';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import type { BadgeDefinition, UserBadge } from '../types';
import type { EmblemPrimitive, Point2D } from './badge-emblems';
import {
  barToPolygon,
  circleToPolygon,
  getEmblemPrimitives,
  getMaterialPalette,
  getShapePolygon,
  roundedRectToPolygon,
} from './badge-emblems';
import { formatBadgeDate, formatEdition } from './badges';

/**
 * Physical 3D print dimensions (millimeters) — documented in docs/badges-design-guide.md:
 * - Miniature 34mm x 3.6mm flat-backed badge (zero micro-text, Z-swap at 2.4mm)
 * - Universal 30mm x 16mm x 8.0mm slide-in cradle pedestal (3.95mm slot, 8 deg viewing tilt)
 */
export const PHYSICAL_BADGE_MM = 34;
export const PHYSICAL_BASE_HEIGHT_MM = 2.4;
export const PHYSICAL_RIM_HEIGHT_MM = 3.1;
export const PHYSICAL_EMBLEM_HEIGHT_MM = 3.6;

export const STAND_WIDTH_MM = 30;
export const STAND_DEPTH_MM = 16;
export const STAND_HEIGHT_MM = 8.0;
export const STAND_TILT_DEG = 8;
export const STAND_SLOT_WIDTH_MM = 3.95;

function toVector2List(points: readonly Point2D[], scaleMm: number): THREE.Vector2[] {
  return points.map(
    ([x, y]) => new THREE.Vector2(((x - 50) / 100) * scaleMm, ((50 - y) / 100) * scaleMm),
  );
}

function makeShapeFromPoints(points: readonly Point2D[], scaleMm: number): THREE.Shape {
  const vecs = toVector2List(points, scaleMm);
  if (THREE.ShapeUtils.isClockWise(vecs)) {
    vecs.reverse();
  }
  return new THREE.Shape(vecs);
}

function makeHoleFromPoints(points: readonly Point2D[], scaleMm: number): THREE.Path {
  const vecs = toVector2List(points, scaleMm);
  if (!THREE.ShapeUtils.isClockWise(vecs)) {
    vecs.reverse();
  }
  return new THREE.Path(vecs);
}

function primitiveToShapes(prim: EmblemPrimitive, scaleMm: number): THREE.Shape[] {
  if (prim.kind === 'bar') {
    return [makeShapeFromPoints(barToPolygon(prim.x1, prim.y1, prim.x2, prim.y2, prim.w, 8), scaleMm)];
  }
  if (prim.kind === 'rect') {
    return [
      makeShapeFromPoints(roundedRectToPolygon(prim.x, prim.y, prim.w, prim.h, prim.r ?? 2, 4), scaleMm),
    ];
  }
  if (prim.kind === 'circle') {
    return [makeShapeFromPoints(circleToPolygon(prim.cx, prim.cy, prim.r, 24), scaleMm)];
  }
  if (prim.kind === 'ring') {
    const outer = makeShapeFromPoints(circleToPolygon(prim.cx, prim.cy, prim.rOuter, 28), scaleMm);
    outer.holes.push(makeHoleFromPoints(circleToPolygon(prim.cx, prim.cy, prim.rInner, 24), scaleMm));
    return [outer];
  }
  return [makeShapeFromPoints(prim.points, scaleMm)];
}

/**
 * Generates a subtle procedural horizontal FDM layer-line bump texture for
 * physical PLA preview mode (zero external texture downloads).
 */
function createPlaLayerBumpTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  for (let y = 0; y < canvas.height; y++) {
    const wave = 128 + Math.round(Math.sin((y / 4) * Math.PI * 2) * 32);
    ctx.fillStyle = `rgb(${wave},${wave},${wave})`;
    ctx.fillRect(0, y, canvas.width, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  return tex;
}

/**
 * Generates a crisp high-DPI engraved reverse-face decal texture for digital
 * 3D inspection (member name, unlock date, edition serial, custom dedication).
 */
function createEngravedBackTexture(
  badge: BadgeDefinition,
  award: UserBadge | null,
  ownerName: string | null,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const palette = getMaterialPalette(badge.material);
  ctx.clearRect(0, 0, size, size);

  // Subtle concentric brushed finish
  const bgGrad = ctx.createRadialGradient(size * 0.42, size * 0.36, 16, size / 2, size / 2, size * 0.54);
  bgGrad.addColorStop(0, '#2a2e36');
  bgGrad.addColorStop(1, palette.backBg);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1.5;
  for (let r = 36; r < 220; r += 16) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = palette.backAccent;
  ctx.font = '800 30px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.fillText('SPBAROFFICE', size / 2, 132);

  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  const topLine = award
    ? `AWARDED TO ${(ownerName ?? 'MEMBER').toUpperCase().slice(0, 18)}`
    : 'UNCLAIMED BLUEPRINT';
  ctx.fillText(topLine, size / 2, 174);

  // Hairline rule
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(146, 206);
  ctx.lineTo(366, 206);
  ctx.stroke();

  ctx.fillStyle = palette.rimLight;
  ctx.font = '800 54px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.fillText(award ? `EDITION ${formatEdition(award.editionNumber)}` : 'LOCKED', size / 2, 260);

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '600 21px "JetBrains Mono", monospace';
  ctx.fillText(
    award ? formatBadgeDate(award.unlockedAt).toUpperCase() : badge.name.toUpperCase().slice(0, 18),
    size / 2,
    312,
  );

  if (award?.dedication) {
    ctx.fillStyle = 'rgba(255,255,255,0.76)';
    ctx.font = 'italic 500 18px "Barlow", sans-serif';
    const words = award.dedication.trim().split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const next = current ? `${current} ${w}` : w;
      if (next.length > 26 && current) {
        lines.push(current);
        current = w;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    lines.slice(0, 2).forEach((line, i) => {
      ctx.fillText(`"${line}"`, size / 2, 354 + i * 24);
    });
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.52)';
    ctx.font = '600 17px "JetBrains Mono", monospace';
    ctx.fillText(badge.isPhysical ? '34MM 3D-PRINT EDITION' : 'DIGITAL COLLECTIBLE', size / 2, 366);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Builds the 100% watertight, zero-support Universal Mini Upright Stand
 * (30mm W x 16mm D x 8.0mm H) by extruding its 2D side cross-section along X.
 * Features an 8-degree reclined 3.95mm cradle slot that seats Coin, Hex,
 * Squircle, and Shield 34mm badges cleanly without covering the center emblem.
 */
export function buildUniversalStandGeometry(): THREE.BufferGeometry {
  const halfD = STAND_DEPTH_MM / 2; // 8.0 mm (-8 = front lip, +8 = rear backrest)
  const frontLipH = 5.5;
  const backH = STAND_HEIGHT_MM; // 8.0 mm
  const slotFloorZ = 2.6;
  const tiltRad = (STAND_TILT_DEG * Math.PI) / 180;
  const tanT = Math.tan(tiltRad);
  const cosT = Math.cos(tiltRad);

  // Parallel 8-degree reclined walls (leaning toward +Y = back as height Z rises)
  const frontLipTopY = -1.95;
  const frontBottomY = frontLipTopY - (frontLipH - slotFloorZ) * tanT;
  const backBottomY = frontBottomY + STAND_SLOT_WIDTH_MM / cosT;
  const backTopY = backBottomY + (backH - slotFloorZ) * tanT;

  // Side cross-section in (u = front-to-back Y, v = height Z) — single watertight polygon
  const profile = new THREE.Shape([
    new THREE.Vector2(-halfD, 0),
    new THREE.Vector2(halfD, 0),
    new THREE.Vector2(halfD, backH - 1.6),
    new THREE.Vector2(halfD - 1.4, backH),
    new THREE.Vector2(backTopY, backH),
    new THREE.Vector2(backBottomY, slotFloorZ),
    new THREE.Vector2(frontBottomY, slotFloorZ),
    new THREE.Vector2(frontLipTopY, frontLipH),
    new THREE.Vector2(-halfD + 1.4, frontLipH),
    new THREE.Vector2(-halfD, frontLipH - 1.4),
  ]);

  const geom = new THREE.ExtrudeGeometry(profile, {
    depth: STAND_WIDTH_MM,
    bevelEnabled: true,
    bevelThickness: 0.35,
    bevelSize: 0.35,
    bevelSegments: 2,
    curveSegments: 8,
  });

  // Map (u=depth, v=height, w=width) -> (X=width, Y=depth, Z=height resting flat on Z=0)
  geom.translate(0, 0, -STAND_WIDTH_MM / 2);
  geom.rotateY(Math.PI / 2);
  geom.rotateX(Math.PI / 2);

  geom.computeBoundingBox();
  if (geom.boundingBox) {
    geom.translate(0, 0, -geom.boundingBox.min.z);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds the exact real-world millimeter Printable Badge Group (laid flat on Z = 0,
 * 34mm diameter x 3.6mm height, zero micro-text, Z-swap at 2.4mm).
 */
export function buildPrintableBadgeGroup(badge: BadgeDefinition): THREE.Group {
  const group = new THREE.Group();
  group.name = `spbaroffice_${badge.id}_34mm`;
  const palette = getMaterialPalette(badge.material);
  const scaleMm = PHYSICAL_BADGE_MM;

  const baseMat = new THREE.MeshStandardMaterial({
    color: palette.plaBase,
    roughness: 0.72,
    metalness: 0.06,
  });
  const topMat = new THREE.MeshStandardMaterial({
    color: palette.plaTop,
    roughness: 0.52,
    metalness: 0.14,
  });

  // Layer 1: Solid flat-backed base (Z = 0 -> 2.4mm, zero bottom overhang)
  const outerPts = getShapePolygon(badge.shape, 1.0);
  const baseShape = makeShapeFromPoints(outerPts, scaleMm);
  const baseGeom = new THREE.ExtrudeGeometry(baseShape, {
    depth: PHYSICAL_BASE_HEIGHT_MM,
    bevelEnabled: false,
    curveSegments: 16,
  });
  const baseMesh = new THREE.Mesh(baseGeom, baseMat);
  baseMesh.name = 'base_z0_to_2p4mm';
  group.add(baseMesh);

  // Layer 2: Raised outer rim (Z = 2.35 -> 3.1mm; 0.05mm overlap fuses cleanly in slicers)
  const rimShape = makeShapeFromPoints(outerPts, scaleMm);
  const innerPts = getShapePolygon(badge.shape, 0.84);
  rimShape.holes.push(makeHoleFromPoints(innerPts, scaleMm));
  const rimGeom = new THREE.ExtrudeGeometry(rimShape, {
    depth: PHYSICAL_RIM_HEIGHT_MM - (PHYSICAL_BASE_HEIGHT_MM - 0.05),
    bevelEnabled: false,
    curveSegments: 16,
  });
  rimGeom.translate(0, 0, PHYSICAL_BASE_HEIGHT_MM - 0.05);
  const rimMesh = new THREE.Mesh(rimGeom, topMat);
  rimMesh.name = 'rim_z2p4_to_3p1mm';
  group.add(rimMesh);

  // Layer 3: Raised center emblem relief (Z = 2.35 -> 3.6mm; bold closed polygons, zero micro-text)
  const prims = getEmblemPrimitives(badge.icon);
  const emblemDepth = PHYSICAL_EMBLEM_HEIGHT_MM - (PHYSICAL_BASE_HEIGHT_MM - 0.05);
  for (const prim of prims) {
    const shapes = primitiveToShapes(prim, scaleMm);
    for (const shape of shapes) {
      const eg = new THREE.ExtrudeGeometry(shape, {
        depth: emblemDepth,
        bevelEnabled: false,
        curveSegments: 12,
      });
      eg.translate(0, 0, PHYSICAL_BASE_HEIGHT_MM - 0.05);
      const em = new THREE.Mesh(eg, topMat);
      group.add(em);
    }
  }

  return group;
}

export interface DisplayBadgeOptions {
  award: UserBadge | null;
  ownerName: string | null;
  stlPreview: boolean;
  showStand?: boolean;
}

/**
 * Helper to attach the Universal 8-deg Mini Upright Stand beneath any 34mm badge
 * assembly, tilting the badge cleanly back 8 deg into the 3.95mm cradle slot.
 */
function attachStandToAssembly(
  badgeAssembly: THREE.Group,
  medalGroup: THREE.Group,
  scaleMm: number,
  stlPreview: boolean,
  bumpTex: THREE.CanvasTexture | null,
  track: <T extends { dispose: () => void }>(item: T) => T,
): void {
  // Tilt medal 8 deg backward into the slot and seat its bottom edge onto the 2.6mm slot floor
  medalGroup.position.set(0, 3.2, 0.25);
  medalGroup.rotation.x = -(STAND_TILT_DEG * Math.PI) / 180;

  const standMat = track(
    new THREE.MeshStandardMaterial({
      color: stlPreview ? '#2c303a' : '#3d4350',
      roughness: stlPreview ? 0.68 : 0.48,
      metalness: stlPreview ? 0.12 : 0.42,
      bumpMap: stlPreview && bumpTex ? bumpTex : undefined,
      bumpScale: 0.035,
    }),
  );

  const standGeom = track(buildUniversalStandGeometry());
  const standMesh = new THREE.Mesh(standGeom, standMat);
  // Print-bed orientation has Z = up; rotateX(-PI/2) puts Z -> +Y (up) and +Y -> -Z (back)
  standMesh.rotation.x = -Math.PI / 2;
  standMesh.position.set(0, -scaleMm * 0.455, 0.1);
  badgeAssembly.add(standMesh);
}

/**
 * Builds the interactive studio PBR Three.js scene object for the 3D Inspection Stage.
 * Returns { group, dispose } so callers can dispose every geometry, material, and
 * procedural texture cleanly on unmount (critical for iPhone Safari WebGL memory).
 */
export function buildInteractiveBadgeSceneObject(
  badge: BadgeDefinition,
  options: DisplayBadgeOptions,
): { group: THREE.Group; dispose: () => void } {
  const { award, ownerName, stlPreview, showStand = false } = options;
  const locked = !award && !stlPreview;
  const palette = getMaterialPalette(badge.material);
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Scale slightly tighter when stand is visible so medal + full plinth stay generously framed
  const worldScale = (showStand ? 1.88 : 2.15) / PHYSICAL_BADGE_MM;
  const scaleMm = PHYSICAL_BADGE_MM;
  const root = new THREE.Group();
  const badgeAssembly = new THREE.Group();
  badgeAssembly.scale.setScalar(worldScale);
  const medalGroup = new THREE.Group();
  badgeAssembly.add(medalGroup);

  const outerPts = getShapePolygon(badge.shape, 1.0);
  const innerPts = getShapePolygon(badge.shape, 0.845);
  const backPts = getShapePolygon(badge.shape, 0.86);

  if (locked) {
    // Sculpted solid matte pewter / satin graphite locked medallion (zero overlapping
    // transparent shells -> zero WebGL sort-flipping or z-fighting stutter in Firefox/Safari)
    const pewterRimMat = track(
      new THREE.MeshStandardMaterial({
        color: '#6b7382',
        metalness: 0.62,
        roughness: 0.42,
      }),
    );
    const pewterWellMat = track(
      new THREE.MeshStandardMaterial({
        color: '#2d323c',
        metalness: 0.25,
        roughness: 0.68,
      }),
    );
    const pewterEmblemMat = track(
      new THREE.MeshStandardMaterial({
        color: '#9aa3b2',
        metalness: 0.55,
        roughness: 0.38,
      }),
    );

    const bodyShape = makeShapeFromPoints(outerPts, scaleMm);
    const bodyGeom = track(
      new THREE.ExtrudeGeometry(bodyShape, {
        depth: 2.5,
        bevelEnabled: true,
        bevelThickness: 0.4,
        bevelSize: 0.38,
        bevelSegments: 3,
      }),
    );
    bodyGeom.translate(0, 0, -1.25);
    medalGroup.add(new THREE.Mesh(bodyGeom, pewterRimMat));

    const rimShape = makeShapeFromPoints(outerPts, scaleMm);
    rimShape.holes.push(makeHoleFromPoints(innerPts, scaleMm));
    const rimGeom = track(
      new THREE.ExtrudeGeometry(rimShape, {
        depth: 0.58,
        bevelEnabled: true,
        bevelThickness: 0.2,
        bevelSize: 0.18,
        bevelSegments: 2,
      }),
    );
    rimGeom.translate(0, 0, 1.38);
    medalGroup.add(new THREE.Mesh(rimGeom, pewterRimMat));

    const wellShape = makeShapeFromPoints(innerPts, scaleMm);
    const wellGeom = track(new THREE.ShapeGeometry(wellShape, 24));
    wellGeom.translate(0, 0, 1.72);
    medalGroup.add(new THREE.Mesh(wellGeom, pewterWellMat));

    const prims = getEmblemPrimitives(badge.icon);
    for (const prim of prims) {
      for (const s of primitiveToShapes(prim, scaleMm)) {
        const g = track(
          new THREE.ExtrudeGeometry(s, {
            depth: 0.65,
            bevelEnabled: true,
            bevelThickness: 0.14,
            bevelSize: 0.12,
            bevelSegments: 2,
          }),
        );
        g.translate(0, 0, 1.76);
        medalGroup.add(new THREE.Mesh(g, pewterEmblemMat));
      }
    }

    const backShape = makeShapeFromPoints(backPts, scaleMm);
    const backGeom = track(new THREE.ShapeGeometry(backShape, 24));
    const posAttr = backGeom.attributes.position;
    const uvs = new Float32Array(posAttr.count * 2);
    for (let i = 0; i < posAttr.count; i++) {
      uvs[i * 2] = 1 - (posAttr.getX(i) / scaleMm + 0.5);
      uvs[i * 2 + 1] = posAttr.getY(i) / scaleMm + 0.5;
    }
    backGeom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const backTex = createEngravedBackTexture(badge, null, ownerName);
    if (backTex) track(backTex);
    const backMat = track(
      new THREE.MeshStandardMaterial({
        color: '#d8dee8',
        map: backTex ?? undefined,
        metalness: 0.3,
        roughness: 0.55,
        side: THREE.BackSide,
      }),
    );
    const backMesh = new THREE.Mesh(backGeom, backMat);
    backMesh.position.z = -1.72;
    medalGroup.add(backMesh);

    if (showStand) {
      attachStandToAssembly(badgeAssembly, medalGroup, scaleMm, false, null, track);
      badgeAssembly.position.y = -0.05;
    }

    root.add(badgeAssembly);
    return {
      group: root,
      dispose: () => {
        for (const d of disposables) d.dispose();
      },
    };
  }

  if (stlPreview) {
    // Dual-tone matte PLA+ print preview (34mm x 3.6mm, Z-swap 2.4mm)
    const bumpTex = createPlaLayerBumpTexture();
    if (bumpTex) track(bumpTex);

    const plaBaseMat = track(
      new THREE.MeshStandardMaterial({
        color: palette.plaBase,
        roughness: 0.76,
        metalness: 0.06,
        bumpMap: bumpTex ?? undefined,
        bumpScale: 0.055,
      }),
    );
    const plaTopMat = track(
      new THREE.MeshStandardMaterial({
        color: palette.plaTop,
        roughness: 0.54,
        metalness: 0.16,
        bumpMap: bumpTex ?? undefined,
        bumpScale: 0.045,
      }),
    );

    const baseShape = makeShapeFromPoints(outerPts, scaleMm);
    const baseGeom = track(
      new THREE.ExtrudeGeometry(baseShape, {
        depth: PHYSICAL_BASE_HEIGHT_MM,
        bevelEnabled: true,
        bevelThickness: 0.14,
        bevelSize: 0.14,
        bevelSegments: 2,
      }),
    );
    baseGeom.translate(0, 0, -PHYSICAL_BASE_HEIGHT_MM / 2);
    medalGroup.add(new THREE.Mesh(baseGeom, plaBaseMat));

    const rimShape = makeShapeFromPoints(outerPts, scaleMm);
    rimShape.holes.push(makeHoleFromPoints(innerPts, scaleMm));
    const rimGeom = track(
      new THREE.ExtrudeGeometry(rimShape, {
        depth: PHYSICAL_RIM_HEIGHT_MM - PHYSICAL_BASE_HEIGHT_MM,
        bevelEnabled: true,
        bevelThickness: 0.12,
        bevelSize: 0.1,
        bevelSegments: 2,
      }),
    );
    rimGeom.translate(0, 0, PHYSICAL_BASE_HEIGHT_MM / 2);
    medalGroup.add(new THREE.Mesh(rimGeom, plaTopMat));

    const prims = getEmblemPrimitives(badge.icon);
    for (const prim of prims) {
      for (const s of primitiveToShapes(prim, scaleMm)) {
        const g = track(
          new THREE.ExtrudeGeometry(s, {
            depth: PHYSICAL_EMBLEM_HEIGHT_MM - PHYSICAL_BASE_HEIGHT_MM,
            bevelEnabled: true,
            bevelThickness: 0.12,
            bevelSize: 0.08,
            bevelSegments: 2,
          }),
        );
        g.translate(0, 0, PHYSICAL_BASE_HEIGHT_MM / 2);
        medalGroup.add(new THREE.Mesh(g, plaTopMat));
      }
    }

    if (showStand) {
      attachStandToAssembly(badgeAssembly, medalGroup, scaleMm, true, bumpTex, track);
      badgeAssembly.position.y = -0.05;
    }

    root.add(badgeAssembly);
    return {
      group: root,
      dispose: () => {
        for (const d of disposables) d.dispose();
      },
    };
  }

  // Digital Studio PBR Medal (chamfered metallic rim + recessed enamel well + raised emblem + engraved back)
  const rimMat = track(
    new THREE.MeshPhysicalMaterial({
      color: palette.rimMid,
      metalness: palette.rimMetalness,
      roughness: palette.rimRoughness,
      clearcoat: 0.25,
      clearcoatRoughness: 0.25,
    }),
  );
  const faceMat = track(
    new THREE.MeshPhysicalMaterial({
      color: palette.faceTop,
      metalness: palette.faceMetalness,
      roughness: palette.faceRoughness,
      clearcoat: palette.faceClearcoat,
      clearcoatRoughness: 0.18,
    }),
  );
  const emblemMat = track(
    new THREE.MeshPhysicalMaterial({
      color: palette.emblem,
      metalness: Math.min(0.85, palette.rimMetalness * 0.78),
      roughness: 0.24,
      clearcoat: 0.35,
    }),
  );

  const coreShape = makeShapeFromPoints(outerPts, scaleMm);
  const coreGeom = track(
    new THREE.ExtrudeGeometry(coreShape, {
      depth: 2.5,
      bevelEnabled: true,
      bevelThickness: 0.45,
      bevelSize: 0.42,
      bevelSegments: 4,
    }),
  );
  coreGeom.translate(0, 0, -1.25);
  medalGroup.add(new THREE.Mesh(coreGeom, rimMat));

  const rimShape = makeShapeFromPoints(outerPts, scaleMm);
  rimShape.holes.push(makeHoleFromPoints(innerPts, scaleMm));
  const rimGeom = track(
    new THREE.ExtrudeGeometry(rimShape, {
      depth: 0.65,
      bevelEnabled: true,
      bevelThickness: 0.25,
      bevelSize: 0.22,
      bevelSegments: 3,
    }),
  );
  rimGeom.translate(0, 0, 1.35);
  medalGroup.add(new THREE.Mesh(rimGeom, rimMat));

  const wellShape = makeShapeFromPoints(innerPts, scaleMm);
  const wellGeom = track(new THREE.ShapeGeometry(wellShape, 24));
  wellGeom.translate(0, 0, 1.72);
  medalGroup.add(new THREE.Mesh(wellGeom, faceMat));

  const prims = getEmblemPrimitives(badge.icon);
  for (const prim of prims) {
    const mat = prim.color
      ? track(
          new THREE.MeshPhysicalMaterial({
            color: prim.color,
            metalness: 0.18,
            roughness: 0.26,
            clearcoat: 0.75,
          }),
        )
      : emblemMat;
    for (const s of primitiveToShapes(prim, scaleMm)) {
      const g = track(
        new THREE.ExtrudeGeometry(s, {
          depth: 0.75,
          bevelEnabled: true,
          bevelThickness: 0.18,
          bevelSize: 0.14,
          bevelSegments: 2,
        }),
      );
      g.translate(0, 0, 1.74);
      medalGroup.add(new THREE.Mesh(g, mat));
    }
  }

  const backShape = makeShapeFromPoints(backPts, scaleMm);
  const backGeom = track(new THREE.ShapeGeometry(backShape, 24));
  const posAttr = backGeom.attributes.position;
  const uvs = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    uvs[i * 2] = 1 - (x / scaleMm + 0.5);
    uvs[i * 2 + 1] = y / scaleMm + 0.5;
  }
  backGeom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

  const backTex = createEngravedBackTexture(badge, award, ownerName);
  if (backTex) track(backTex);
  const backMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: backTex ?? undefined,
      metalness: 0.35,
      roughness: 0.44,
      side: THREE.BackSide,
    }),
  );
  const backMesh = new THREE.Mesh(backGeom, backMat);
  backMesh.position.z = -1.72;
  medalGroup.add(backMesh);

  if (showStand) {
    attachStandToAssembly(badgeAssembly, medalGroup, scaleMm, false, null, track);
    badgeAssembly.position.y = -0.05;
  }

  root.add(badgeAssembly);
  return {
    group: root,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
      else mesh.material.dispose();
    }
  });
}

export function exportBadgeStlBytes(badge: BadgeDefinition): Uint8Array {
  const group = buildPrintableBadgeGroup(badge);
  group.updateMatrixWorld(true);
  const exporter = new STLExporter();
  const dataView = exporter.parse(group, { binary: true });
  disposeObjectTree(group);
  return new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
}

export function exportStandStlBytes(): Uint8Array {
  const geom = buildUniversalStandGeometry();
  const mat = new THREE.MeshBasicMaterial();
  const mesh = new THREE.Mesh(geom, mat);
  mesh.updateMatrixWorld(true);
  const exporter = new STLExporter();
  const dataView = exporter.parse(mesh, { binary: true });
  geom.dispose();
  mat.dispose();
  return new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
}

function triggerBinaryDownload(bytes: Uint8Array, filename: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'model/stl' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBadgeStl(badge: BadgeDefinition): void {
  const slug = badge.id.replace(/[^a-z0-9_-]/gi, '_');
  const bytes = exportBadgeStlBytes(badge);
  triggerBinaryDownload(bytes, `spbaroffice-${slug}-34mm.stl`);
}

export function downloadStandStl(): void {
  const bytes = exportStandStlBytes();
  triggerBinaryDownload(bytes, 'spbaroffice-universal-stand-34mm.stl');
}
