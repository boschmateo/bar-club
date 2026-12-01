import type { BadgeIconKind, BadgeMaterial, BadgeShape } from '../types';

export type Point2D = readonly [number, number];

/**
 * Closed geometric primitives in normalized 0..100 SVG space (origin top-left).
 * Every stroke/bar uses width >= 4.0 (>= 1.35mm at 34mm physical badge size)
 * so the exact same definition renders 2D SVG shelf badges, Three.js PBR 3D
 * reliefs, and watertight 34mm 3D-printable .STL files with zero micro-text.
 */
export type EmblemPrimitive =
  | { kind: 'bar'; x1: number; y1: number; x2: number; y2: number; w: number; color?: string }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r?: number; color?: string }
  | { kind: 'circle'; cx: number; cy: number; r: number; color?: string }
  | { kind: 'ring'; cx: number; cy: number; rOuter: number; rInner: number; color?: string }
  | { kind: 'poly'; points: readonly Point2D[]; color?: string };

export interface MaterialPalette {
  id: BadgeMaterial;
  label: string;
  /** Digital 2D/3D rim metallic gradient stops */
  rimLight: string;
  rimMid: string;
  rimDark: string;
  /** Digital recessed face fill */
  faceTop: string;
  faceBottom: string;
  /** Digital raised emblem color */
  emblem: string;
  /** Digital engraved back face */
  backBg: string;
  backAccent: string;
  /** Three.js PBR metallic & roughness properties */
  rimMetalness: number;
  rimRoughness: number;
  faceMetalness: number;
  faceRoughness: number;
  faceClearcoat: number;
  /** Physical 3D print two-tone PLA+ filament swap colors (Z = 0..2.4mm base / 2.4..3.6mm top) */
  plaBase: string;
  plaTop: string;
}

export const BADGE_MATERIAL_PALETTES: Record<BadgeMaterial, MaterialPalette> = {
  gold: {
    id: 'gold',
    label: 'Brushed Gold',
    rimLight: '#FCE7A2',
    rimMid: '#D8A434',
    rimDark: '#7C530E',
    faceTop: '#1A9265',
    faceBottom: '#0F5C3E',
    emblem: '#FFF6D8',
    backBg: '#1C2420',
    backAccent: '#E3B954',
    rimMetalness: 0.88,
    rimRoughness: 0.24,
    faceMetalness: 0.12,
    faceRoughness: 0.34,
    faceClearcoat: 0.65,
    plaBase: '#1F2622',
    plaTop: '#DDA838',
  },
  silver: {
    id: 'silver',
    label: 'Satin Silver',
    rimLight: '#F2F5FA',
    rimMid: '#A6B4C8',
    rimDark: '#556275',
    faceTop: '#2E3746',
    faceBottom: '#1B212C',
    emblem: '#F4F7FC',
    backBg: '#1D222B',
    backAccent: '#C9D4E3',
    rimMetalness: 0.9,
    rimRoughness: 0.22,
    faceMetalness: 0.35,
    faceRoughness: 0.36,
    faceClearcoat: 0.3,
    plaBase: '#22262E',
    plaTop: '#C5CEDB',
  },
  bronze: {
    id: 'bronze',
    label: 'Warm Bronze',
    rimLight: '#F2C59B',
    rimMid: '#B97442',
    rimDark: '#613416',
    faceTop: '#8F5227',
    faceBottom: '#4F2910',
    emblem: '#FFECD9',
    backBg: '#261A12',
    backAccent: '#DCA06C',
    rimMetalness: 0.84,
    rimRoughness: 0.3,
    faceMetalness: 0.45,
    faceRoughness: 0.42,
    faceClearcoat: 0.2,
    plaBase: '#2A1F18',
    plaTop: '#C57E4B',
  },
  enamel_am: {
    id: 'enamel_am',
    label: 'AM Signal Cobalt',
    rimLight: '#EDF3FC',
    rimMid: '#9EB0C9',
    rimDark: '#516075',
    faceTop: '#2567EE',
    faceBottom: '#1440A0',
    emblem: '#F2F7FF',
    backBg: '#162033',
    backAccent: '#86B0FF',
    rimMetalness: 0.88,
    rimRoughness: 0.24,
    faceMetalness: 0.08,
    faceRoughness: 0.22,
    faceClearcoat: 0.85,
    plaBase: '#1C222D',
    plaTop: '#2668EE',
  },
  enamel_pm: {
    id: 'enamel_pm',
    label: 'PM Track Vermilion',
    rimLight: '#F7E7DF',
    rimMid: '#C9A89B',
    rimDark: '#6E554B',
    faceTop: '#DC4C20',
    faceBottom: '#9A2B0C',
    emblem: '#FFF4EE',
    backBg: '#291914',
    backAccent: '#F38B6A',
    rimMetalness: 0.82,
    rimRoughness: 0.28,
    faceMetalness: 0.08,
    faceRoughness: 0.24,
    faceClearcoat: 0.8,
    plaBase: '#231E1D',
    plaTop: '#D4481E',
  },
  enamel_night: {
    id: 'enamel_night',
    label: 'Night Relay Violet',
    rimLight: '#F0EEFC',
    rimMid: '#A8A3C7',
    rimDark: '#555075',
    faceTop: '#6C4EE6',
    faceBottom: '#4128AA',
    emblem: '#F4F1FF',
    backBg: '#1D1830',
    backAccent: '#B5A3FA',
    rimMetalness: 0.86,
    rimRoughness: 0.24,
    faceMetalness: 0.08,
    faceRoughness: 0.24,
    faceClearcoat: 0.8,
    plaBase: '#1E1B2B',
    plaTop: '#6A4CE4',
  },
  enamel_emerald: {
    id: 'enamel_emerald',
    label: 'Court Emerald',
    rimLight: '#C5F2DE',
    rimMid: '#239468',
    rimDark: '#0B4931',
    faceTop: '#1F2A26',
    faceBottom: '#101815',
    emblem: '#E7F8F0',
    backBg: '#121D19',
    backAccent: '#58D19E',
    rimMetalness: 0.65,
    rimRoughness: 0.28,
    faceMetalness: 0.1,
    faceRoughness: 0.34,
    faceClearcoat: 0.6,
    plaBase: '#1A221F',
    plaTop: '#1BA370',
  },
  pla_obsidian: {
    id: 'pla_obsidian',
    label: 'Matte Obsidian PLA',
    rimLight: '#FF8D68',
    rimMid: '#C84218',
    rimDark: '#6A1E09',
    faceTop: '#2B2F37',
    faceBottom: '#17191E',
    emblem: '#FFD2BF',
    backBg: '#191B20',
    backAccent: '#EB6D47',
    rimMetalness: 0.16,
    rimRoughness: 0.62,
    faceMetalness: 0.05,
    faceRoughness: 0.78,
    faceClearcoat: 0.05,
    plaBase: '#1E2127',
    plaTop: '#D4481E',
  },
  pla_vermilion: {
    id: 'pla_vermilion',
    label: 'Vermilion & Gold PLA',
    rimLight: '#FCE59E',
    rimMid: '#D8A232',
    rimDark: '#7D5410',
    faceTop: '#C94218',
    faceBottom: '#8C290B',
    emblem: '#FFF5DA',
    backBg: '#271712',
    backAccent: '#E7BC58',
    rimMetalness: 0.2,
    rimRoughness: 0.56,
    faceMetalness: 0.06,
    faceRoughness: 0.74,
    faceClearcoat: 0.08,
    plaBase: '#8F2D10',
    plaTop: '#E1B143',
  },
};

export const BADGE_SHAPE_OPTIONS: ReadonlyArray<{ id: BadgeShape; label: string }> = [
  { id: 'coin', label: 'Coin' },
  { id: 'hex', label: 'Hexagon' },
  { id: 'squircle', label: 'Squircle' },
  { id: 'shield', label: 'Shield' },
];

export const BADGE_MATERIAL_OPTIONS: ReadonlyArray<{ id: BadgeMaterial; label: string; swatch: string }> = [
  { id: 'gold', label: 'Brushed Gold', swatch: '#D8A434' },
  { id: 'silver', label: 'Satin Silver', swatch: '#A6B4C8' },
  { id: 'bronze', label: 'Warm Bronze', swatch: '#B97442' },
  { id: 'enamel_am', label: 'AM Cobalt', swatch: '#1D5CE0' },
  { id: 'enamel_pm', label: 'PM Vermilion', swatch: '#C43E16' },
  { id: 'enamel_night', label: 'Night Violet', swatch: '#5B3FD9' },
  { id: 'enamel_emerald', label: 'Court Emerald', swatch: '#147D55' },
  { id: 'pla_obsidian', label: 'Obsidian PLA', swatch: '#2B2F37' },
  { id: 'pla_vermilion', label: 'Vermilion PLA', swatch: '#C94218' },
];

export const BADGE_ICON_OPTIONS: ReadonlyArray<{ kind: BadgeIconKind; label: string }> = [
  { kind: 'pullup', label: 'Pull-up Bar' },
  { kind: 'star_bar', label: 'Founding Crest' },
  { kind: 'flame', label: 'Streak Flame' },
  { kind: 'triad', label: '3/3 Triad Sweep' },
  { kind: 'bolt', label: 'BeReal Clutch' },
  { kind: 'century', label: 'Century Crown' },
  { kind: 'level_up', label: 'Level Up' },
  { kind: 'crown', label: 'Legend Crown' },
  { kind: 'trophy', label: 'Trophy' },
  { kind: 'spark', label: 'First Spark' },
  { kind: 'calendar_check', label: 'Perfect Week' },
  { kind: 'comeback', label: 'Comeback' },
  { kind: 'weekend', label: 'Weekend Bar' },
  { kind: 'hang', label: 'Dead Hang' },
  { kind: 'pushup', label: 'Push-up' },
  { kind: 'dip', label: 'Dips' },
  { kind: 'squat', label: 'Squat' },
  { kind: 'plank', label: 'Plank' },
  { kind: 'lunge', label: 'Lunge' },
  { kind: 'burpee', label: 'Burpee' },
  { kind: 'core', label: 'Core' },
  { kind: 'row', label: 'Row' },
  { kind: 'muscleup', label: 'Muscle-up' },
  { kind: 'jumprope', label: 'Jump Rope' },
  { kind: 'cardio', label: 'Cardio' },
  { kind: 'kettlebell', label: 'Kettlebell' },
  { kind: 'stretch', label: 'Mobility' },
  { kind: 'generic', label: 'Barbell' },
];

/**
 * Generates clean, smooth polygon points in 0..100 SVG space for each silhouette
 * at a given radial scale (1.0 = outer edge, 0.85 = inner rim boundary).
 */
export function getShapePolygon(shape: BadgeShape, scale = 1): Point2D[] {
  const cx = 50;
  const cy = 50;
  const s = (x: number, y: number): Point2D => [cx + (x - cx) * scale, cy + (y - cy) * scale];

  if (shape === 'coin') {
    const pts: Point2D[] = [];
    const segs = 48;
    const r = 46 * scale;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2 - Math.PI / 2;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return pts;
  }

  if (shape === 'hex') {
    const raw: Point2D[] = [
      [50, 3],
      [91, 26.5],
      [91, 73.5],
      [50, 97],
      [9, 73.5],
      [9, 26.5],
    ];
    return raw.map(([x, y]) => s(x, y));
  }

  if (shape === 'squircle') {
    // Superellipse |x|^n + |y|^n = 1 with n = 3.6
    const pts: Point2D[] = [];
    const segs = 48;
    const r = 45 * scale;
    const exp = 2 / 3.6;
    for (let i = 0; i < segs; i++) {
      const t = (i / segs) * Math.PI * 2 - Math.PI / 2;
      const cosT = Math.cos(t);
      const sinT = Math.sin(t);
      const x = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp) * r;
      const y = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp) * r;
      pts.push([cx + x, cy + y]);
    }
    return pts;
  }

  // shield
  const shieldRaw: Point2D[] = [
    [50, 4],
    [89, 15.5],
    [87.5, 44],
    [84.5, 60],
    [77, 74],
    [65, 86],
    [50, 96],
    [35, 86],
    [23, 74],
    [15.5, 60],
    [12.5, 44],
    [11, 15.5],
  ];
  return shieldRaw.map(([x, y]) => s(x, y));
}

export function polygonToSvgPath(points: readonly Point2D[]): string {
  if (points.length === 0) return '';
  return (
    points
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
      .join(' ') + ' Z'
  );
}

/**
 * Converts a thick rounded-end segment (bar) into a closed stadium polygon
 * so both SVG and Three.js ExtrudeGeometry produce identical watertight solids.
 */
export function barToPolygon(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  capSegments = 8,
): Point2D[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const r = width / 2;
  if (len < 0.001) {
    const pts: Point2D[] = [];
    for (let i = 0; i < capSegments * 2; i++) {
      const a = (i / (capSegments * 2)) * Math.PI * 2;
      pts.push([x1 + Math.cos(a) * r, y1 + Math.sin(a) * r]);
    }
    return pts;
  }
  const baseAngle = Math.atan2(dy, dx);
  const pts: Point2D[] = [];
  for (let i = 0; i <= capSegments; i++) {
    const a = baseAngle - Math.PI / 2 + (i / capSegments) * Math.PI;
    pts.push([x2 + Math.cos(a) * r, y2 + Math.sin(a) * r]);
  }
  for (let i = 0; i <= capSegments; i++) {
    const a = baseAngle + Math.PI / 2 + (i / capSegments) * Math.PI;
    pts.push([x1 + Math.cos(a) * r, y1 + Math.sin(a) * r]);
  }
  return pts;
}

export function roundedRectToPolygon(
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 2,
  cornerSegs = 4,
): Point2D[] {
  const r = Math.min(radius, w / 2, h / 2);
  const pts: Point2D[] = [];
  const corners: Array<[number, number, number, number]> = [
    [x + w - r, y + r, -Math.PI / 2, 0],
    [x + w - r, y + h - r, 0, Math.PI / 2],
    [x + r, y + h - r, Math.PI / 2, Math.PI],
    [x + r, y + r, Math.PI, Math.PI * 1.5],
  ];
  for (const [cx, cy, a0, a1] of corners) {
    for (let i = 0; i <= cornerSegs; i++) {
      const a = a0 + (i / cornerSegs) * (a1 - a0);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return pts;
}

export function circleToPolygon(cx: number, cy: number, r: number, segs = 24): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

function starPolygon(cx: number, cy: number, rOut: number, rIn: number, spikes = 5): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? rOut : rIn;
    const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/**
 * Bold, minimal-text closed emblem primitives for all 28 badge icons.
 * Designed specifically for crisp legibility at both 44px mobile UI tiles
 * and 34mm FDM 3D-printed physical desk badges (zero fragile micro-text).
 */
export const BADGE_EMBLEMS: Record<BadgeIconKind, readonly EmblemPrimitive[]> = {
  pullup: [
    { kind: 'bar', x1: 27, y1: 34, x2: 73, y2: 34, w: 6.2 },
    { kind: 'bar', x1: 36, y1: 34, x2: 36, y2: 45, w: 4.5 },
    { kind: 'bar', x1: 64, y1: 34, x2: 64, y2: 45, w: 4.5 },
    { kind: 'bar', x1: 50, y1: 71, x2: 50, y2: 45, w: 5.0 },
    { kind: 'bar', x1: 40, y1: 54, x2: 50, y2: 44, w: 5.0 },
    { kind: 'bar', x1: 60, y1: 54, x2: 50, y2: 44, w: 5.0 },
  ],
  star_bar: [
    { kind: 'bar', x1: 28, y1: 32, x2: 72, y2: 32, w: 6.0 },
    { kind: 'bar', x1: 36, y1: 32, x2: 36, y2: 43, w: 4.4 },
    { kind: 'bar', x1: 64, y1: 32, x2: 64, y2: 43, w: 4.4 },
    { kind: 'poly', points: starPolygon(50, 58, 17, 7.6, 5) },
  ],
  flame: [
    {
      kind: 'poly',
      points: [
        [51, 24],
        [63, 39],
        [68, 52],
        [66, 65],
        [58, 74],
        [50, 76],
        [41, 74],
        [33, 65],
        [32, 53],
        [38, 41],
        [44, 48],
        [46, 36],
      ],
    },
    { kind: 'circle', cx: 50, cy: 61, r: 6.5 },
  ],
  triad: [
    { kind: 'rect', x: 28, y: 36, w: 11.5, h: 30, r: 3, color: '#2668EE' },
    { kind: 'rect', x: 44.25, y: 28, w: 11.5, h: 38, r: 3, color: '#D4481E' },
    { kind: 'rect', x: 60.5, y: 36, w: 11.5, h: 30, r: 3, color: '#6A4CE4' },
    { kind: 'bar', x1: 27, y1: 72, x2: 73, y2: 72, w: 4.6 },
  ],
  bolt: [
    {
      kind: 'poly',
      points: [
        [54, 24],
        [34, 53],
        [49, 53],
        [44, 76],
        [66, 46],
        [51, 46],
      ],
    },
  ],
  century: [
    {
      kind: 'poly',
      points: [
        [28, 63],
        [28, 38],
        [39, 49],
        [50, 31],
        [61, 49],
        [72, 38],
        [72, 63],
      ],
    },
    { kind: 'bar', x1: 29, y1: 71, x2: 71, y2: 71, w: 5.5 },
  ],
  level_up: [
    { kind: 'bar', x1: 31, y1: 68, x2: 42, y2: 68, w: 5.2 },
    { kind: 'bar', x1: 42, y1: 68, x2: 42, y2: 55, w: 5.2 },
    { kind: 'bar', x1: 42, y1: 55, x2: 55, y2: 55, w: 5.2 },
    { kind: 'bar', x1: 55, y1: 55, x2: 55, y2: 42, w: 5.2 },
    { kind: 'bar', x1: 55, y1: 42, x2: 68, y2: 42, w: 5.2 },
    { kind: 'bar', x1: 58, y1: 32, x2: 68, y2: 32, w: 4.6 },
    { kind: 'bar', x1: 68, y1: 32, x2: 68, y2: 42, w: 4.6 },
    { kind: 'bar', x1: 32, y1: 51, x2: 66, y2: 33, w: 4.4 },
  ],
  crown: [
    {
      kind: 'poly',
      points: [
        [27, 66],
        [25, 38],
        [38, 50],
        [50, 32],
        [62, 50],
        [75, 38],
        [73, 66],
      ],
    },
    { kind: 'circle', cx: 50, cy: 27, r: 3.5 },
    { kind: 'circle', cx: 25, cy: 33, r: 3.0 },
    { kind: 'circle', cx: 75, cy: 33, r: 3.0 },
  ],
  trophy: [
    {
      kind: 'poly',
      points: [
        [34, 29],
        [66, 29],
        [63, 49],
        [55, 56],
        [45, 56],
        [37, 49],
      ],
    },
    { kind: 'bar', x1: 27, y1: 35, x2: 35, y2: 45, w: 4.5 },
    { kind: 'bar', x1: 73, y1: 35, x2: 65, y2: 45, w: 4.5 },
    { kind: 'bar', x1: 50, y1: 55, x2: 50, y2: 70, w: 5.5 },
    { kind: 'bar', x1: 36, y1: 71, x2: 64, y2: 71, w: 5.6 },
  ],
  spark: [
    { kind: 'poly', points: starPolygon(50, 50, 23, 8.5, 4) },
    { kind: 'circle', cx: 50, cy: 50, r: 5.5 },
  ],
  calendar_check: [
    { kind: 'rect', x: 29, y: 31, w: 42, h: 9, r: 2.5 },
    { kind: 'bar', x1: 39, y1: 25, x2: 39, y2: 33, w: 4.6 },
    { kind: 'bar', x1: 61, y1: 25, x2: 61, y2: 33, w: 4.6 },
    { kind: 'bar', x1: 36, y1: 56, x2: 46, y2: 66, w: 5.6 },
    { kind: 'bar', x1: 46, y1: 66, x2: 66, y2: 46, w: 5.6 },
  ],
  comeback: [
    { kind: 'ring', cx: 50, cy: 52, rOuter: 20, rInner: 13.5 },
    {
      kind: 'poly',
      points: [
        [50, 25],
        [66, 36],
        [50, 44],
      ],
    },
  ],
  weekend: [
    { kind: 'circle', cx: 50, cy: 50, r: 12 },
    { kind: 'bar', x1: 50, y1: 25, x2: 50, y2: 33, w: 4.8 },
    { kind: 'bar', x1: 50, y1: 67, x2: 50, y2: 75, w: 4.8 },
    { kind: 'bar', x1: 25, y1: 50, x2: 33, y2: 50, w: 4.8 },
    { kind: 'bar', x1: 67, y1: 50, x2: 75, y2: 50, w: 4.8 },
    { kind: 'bar', x1: 33, y1: 33, x2: 38, y2: 38, w: 4.6 },
    { kind: 'bar', x1: 62, y1: 62, x2: 67, y2: 67, w: 4.6 },
    { kind: 'bar', x1: 67, y1: 33, x2: 62, y2: 38, w: 4.6 },
    { kind: 'bar', x1: 38, y1: 62, x2: 33, y2: 67, w: 4.6 },
  ],
  hang: [
    { kind: 'ring', cx: 50, cy: 55, rOuter: 19, rInner: 13.5 },
    { kind: 'bar', x1: 43, y1: 28, x2: 57, y2: 28, w: 5.0 },
    { kind: 'bar', x1: 50, y1: 28, x2: 50, y2: 36, w: 4.8 },
    { kind: 'bar', x1: 50, y1: 44, x2: 50, y2: 55, w: 4.5 },
    { kind: 'bar', x1: 50, y1: 55, x2: 59, y2: 59, w: 4.5 },
  ],
  pushup: [
    { kind: 'bar', x1: 26, y1: 71, x2: 74, y2: 71, w: 5.2 },
    { kind: 'bar', x1: 31, y1: 60, x2: 50, y2: 45, w: 5.2 },
    { kind: 'bar', x1: 69, y1: 60, x2: 50, y2: 45, w: 5.2 },
    { kind: 'bar', x1: 50, y1: 45, x2: 50, y2: 29, w: 4.8 },
    { kind: 'bar', x1: 42, y1: 37, x2: 50, y2: 29, w: 4.6 },
    { kind: 'bar', x1: 58, y1: 37, x2: 50, y2: 29, w: 4.6 },
  ],
  dip: [
    { kind: 'bar', x1: 26, y1: 46, x2: 38, y2: 46, w: 5.0 },
    { kind: 'bar', x1: 38, y1: 46, x2: 38, y2: 71, w: 5.0 },
    { kind: 'bar', x1: 74, y1: 46, x2: 62, y2: 46, w: 5.0 },
    { kind: 'bar', x1: 62, y1: 46, x2: 62, y2: 71, w: 5.0 },
    { kind: 'bar', x1: 50, y1: 66, x2: 50, y2: 30, w: 5.2 },
    { kind: 'bar', x1: 42, y1: 39, x2: 50, y2: 30, w: 4.8 },
    { kind: 'bar', x1: 58, y1: 39, x2: 50, y2: 30, w: 4.8 },
  ],
  squat: [
    { kind: 'circle', cx: 50, cy: 30, r: 5.5 },
    { kind: 'bar', x1: 48, y1: 37, x2: 40, y2: 53, w: 5.2 },
    { kind: 'bar', x1: 40, y1: 53, x2: 60, y2: 53, w: 5.2 },
    { kind: 'bar', x1: 60, y1: 53, x2: 55, y2: 69, w: 5.2 },
    { kind: 'bar', x1: 28, y1: 72, x2: 72, y2: 72, w: 4.8 },
  ],
  plank: [
    { kind: 'circle', cx: 68, cy: 44, r: 5.2 },
    { kind: 'bar', x1: 29, y1: 60, x2: 58, y2: 48, w: 5.5 },
    { kind: 'bar', x1: 58, y1: 48, x2: 58, y2: 62, w: 5.0 },
    { kind: 'bar', x1: 26, y1: 71, x2: 74, y2: 71, w: 4.8 },
  ],
  lunge: [
    { kind: 'circle', cx: 50, cy: 29, r: 5.2 },
    { kind: 'bar', x1: 50, y1: 36, x2: 50, y2: 52, w: 5.2 },
    { kind: 'bar', x1: 50, y1: 52, x2: 64, y2: 52, w: 5.0 },
    { kind: 'bar', x1: 64, y1: 52, x2: 64, y2: 69, w: 5.0 },
    { kind: 'bar', x1: 50, y1: 52, x2: 36, y2: 66, w: 5.0 },
    { kind: 'bar', x1: 27, y1: 72, x2: 73, y2: 72, w: 4.8 },
  ],
  burpee: [
    { kind: 'circle', cx: 50, cy: 34, r: 5.2 },
    { kind: 'bar', x1: 36, y1: 27, x2: 50, y2: 41, w: 4.8 },
    { kind: 'bar', x1: 64, y1: 27, x2: 50, y2: 41, w: 4.8 },
    { kind: 'bar', x1: 50, y1: 41, x2: 50, y2: 57, w: 5.2 },
    { kind: 'bar', x1: 39, y1: 68, x2: 50, y2: 57, w: 5.0 },
    { kind: 'bar', x1: 61, y1: 68, x2: 50, y2: 57, w: 5.0 },
  ],
  core: [
    { kind: 'circle', cx: 33, cy: 42, r: 5.0 },
    { kind: 'bar', x1: 37, y1: 48, x2: 48, y2: 62, w: 5.0 },
    { kind: 'bar', x1: 48, y1: 62, x2: 59, y2: 48, w: 5.0 },
    { kind: 'bar', x1: 59, y1: 48, x2: 69, y2: 62, w: 5.0 },
    { kind: 'bar', x1: 27, y1: 71, x2: 73, y2: 71, w: 4.8 },
  ],
  row: [
    { kind: 'bar', x1: 27, y1: 34, x2: 73, y2: 34, w: 5.6 },
    { kind: 'circle', cx: 33, cy: 49, r: 4.8 },
    { kind: 'bar', x1: 38, y1: 54, x2: 68, y2: 67, w: 5.2 },
    { kind: 'bar', x1: 44, y1: 56, x2: 46, y2: 34, w: 4.6 },
    { kind: 'bar', x1: 55, y1: 61, x2: 56, y2: 34, w: 4.6 },
  ],
  muscleup: [
    { kind: 'bar', x1: 27, y1: 54, x2: 73, y2: 54, w: 5.8 },
    { kind: 'bar', x1: 50, y1: 72, x2: 50, y2: 28, w: 5.2 },
    { kind: 'bar', x1: 39, y1: 38, x2: 50, y2: 28, w: 4.8 },
    { kind: 'bar', x1: 61, y1: 38, x2: 50, y2: 28, w: 4.8 },
    { kind: 'bar', x1: 41, y1: 47, x2: 50, y2: 39, w: 4.4 },
    { kind: 'bar', x1: 59, y1: 47, x2: 50, y2: 39, w: 4.4 },
  ],
  jumprope: [
    { kind: 'ring', cx: 50, cy: 48, rOuter: 18, rInner: 13 },
    { kind: 'bar', x1: 28, y1: 68, x2: 36, y2: 58, w: 5.4 },
    { kind: 'bar', x1: 72, y1: 68, x2: 64, y2: 58, w: 5.4 },
  ],
  cardio: [
    { kind: 'bar', x1: 24, y1: 52, x2: 35, y2: 52, w: 5.0 },
    { kind: 'bar', x1: 35, y1: 52, x2: 43, y2: 32, w: 5.0 },
    { kind: 'bar', x1: 43, y1: 32, x2: 56, y2: 68, w: 5.0 },
    { kind: 'bar', x1: 56, y1: 68, x2: 64, y2: 52, w: 5.0 },
    { kind: 'bar', x1: 64, y1: 52, x2: 76, y2: 52, w: 5.0 },
  ],
  kettlebell: [
    { kind: 'ring', cx: 50, cy: 38, rOuter: 12, rInner: 7 },
    { kind: 'circle', cx: 50, cy: 58, r: 15.5 },
  ],
  stretch: [
    { kind: 'circle', cx: 50, cy: 30, r: 5.2 },
    { kind: 'bar', x1: 50, y1: 36, x2: 50, y2: 56, w: 5.2 },
    { kind: 'bar', x1: 31, y1: 43, x2: 69, y2: 43, w: 4.8 },
    { kind: 'bar', x1: 50, y1: 56, x2: 36, y2: 71, w: 5.0 },
    { kind: 'bar', x1: 50, y1: 56, x2: 64, y2: 71, w: 5.0 },
  ],
  generic: [
    { kind: 'bar', x1: 26, y1: 50, x2: 74, y2: 50, w: 5.8 },
    { kind: 'rect', x: 32, y: 36, w: 7, h: 28, r: 2.5 },
    { kind: 'rect', x: 61, y: 36, w: 7, h: 28, r: 2.5 },
    { kind: 'rect', x: 25, y: 41, w: 6, h: 18, r: 2 },
    { kind: 'rect', x: 69, y: 41, w: 6, h: 18, r: 2 },
  ],
};

export function getEmblemPrimitives(icon: BadgeIconKind): readonly EmblemPrimitive[] {
  return BADGE_EMBLEMS[icon] ?? BADGE_EMBLEMS.trophy;
}

export function getMaterialPalette(material: BadgeMaterial): MaterialPalette {
  return BADGE_MATERIAL_PALETTES[material] ?? BADGE_MATERIAL_PALETTES.gold;
}
