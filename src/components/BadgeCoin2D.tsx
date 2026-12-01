import { memo, useId } from 'react';
import type { BadgeIconKind, BadgeMaterial, BadgeShape } from '../types';
import {
  barToPolygon,
  circleToPolygon,
  getEmblemPrimitives,
  getMaterialPalette,
  getShapePolygon,
  polygonToSvgPath,
  roundedRectToPolygon,
} from '../lib/badge-emblems';

interface BadgeCoin2DProps {
  shape: BadgeShape;
  material: BadgeMaterial;
  icon: BadgeIconKind;
  size?: number;
  locked?: boolean;
  /** Render on a dark showcase surface (adjusts locked pewter contrast) */
  onDark?: boolean;
  className?: string;
}

const SHAPE_PATH_CACHE = new Map<string, string>();

function getCachedShapePath(shape: BadgeShape, scale: number): string {
  const key = `${shape}:${scale}`;
  let cached = SHAPE_PATH_CACHE.get(key);
  if (!cached) {
    cached = polygonToSvgPath(getShapePolygon(shape, scale));
    SHAPE_PATH_CACHE.set(key, cached);
  }
  return cached;
}

export const BadgeCoin2D = memo(function BadgeCoin2D({
  shape,
  material,
  icon,
  size = 64,
  locked = false,
  onDark = false,
  className,
}: BadgeCoin2DProps) {
  const uid = useId().replace(/:/g, '');
  const palette = getMaterialPalette(material);
  const outerPath = getCachedShapePath(shape, 1.0);
  const bevelPath = getCachedShapePath(shape, 0.94);
  const innerPath = getCachedShapePath(shape, 0.835);
  const detailPath = getCachedShapePath(shape, 0.765);
  const prims = getEmblemPrimitives(icon);

  const lockedRimTop = onDark ? '#4a505d' : '#dedbd1';
  const lockedRimMid = onDark ? '#323742' : '#c9c5b9';
  const lockedRimBot = onDark ? '#20242c' : '#afa99b';
  const lockedFaceTop = onDark ? '#2b303a' : '#e6e3da';
  const lockedFaceBot = onDark ? '#1e222a' : '#d5d1c5';
  const lockedEmblem = onDark ? '#6f7787' : '#8f939e';
  const lockedHighlight = onDark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.72)';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`rim_${uid}`} x1="14%" y1="6%" x2="86%" y2="94%">
          <stop offset="0%" stopColor={locked ? lockedRimTop : palette.rimLight} />
          <stop offset="46%" stopColor={locked ? lockedRimMid : palette.rimMid} />
          <stop offset="100%" stopColor={locked ? lockedRimBot : palette.rimDark} />
        </linearGradient>

        <radialGradient id={`face_${uid}`} cx="34%" cy="26%" r="76%">
          <stop offset="0%" stopColor={locked ? lockedFaceTop : palette.faceTop} />
          <stop offset="100%" stopColor={locked ? lockedFaceBot : palette.faceBottom} />
        </radialGradient>

        <linearGradient id={`sheen_${uid}`} x1="8%" y1="4%" x2="88%" y2="96%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={locked ? '0.16' : '0.36'} />
          <stop offset="28%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="68%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity={locked ? '0.12' : '0.24'} />
        </linearGradient>

        <linearGradient id={`bevel_${uid}`} x1="18%" y1="10%" x2="82%" y2="90%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={locked ? '0.45' : '0.72'} />
          <stop offset="45%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.32" />
        </linearGradient>

        <clipPath id={`clip_${uid}`}>
          <path d={outerPath} />
        </clipPath>
      </defs>

      <g clipPath={`url(#clip_${uid})`}>
        {/* Outer metallic / carved stone body */}
        <path d={outerPath} fill={`url(#rim_${uid})`} />

        {/* Sculpted outer chamfer catchlight */}
        <path
          d={bevelPath}
          fill="none"
          stroke={`url(#bevel_${uid})`}
          strokeWidth="1.8"
        />

        {/* Recessed inner enamel / matte stone well */}
        <path
          d={innerPath}
          fill={`url(#face_${uid})`}
          stroke={locked ? 'rgba(24,25,27,0.14)' : 'rgba(0,0,0,0.34)'}
          strokeWidth="1.6"
        />

        {/* Subtle inner specular ridge */}
        <path
          d={detailPath}
          fill="none"
          stroke={locked ? lockedHighlight : 'rgba(255,255,255,0.22)'}
          strokeWidth="0.95"
          strokeDasharray={!locked && shape === 'coin' ? '2 2.2' : undefined}
        />

        {/* Embossed relief shadow layer (creates tactile die-struck depth without heavy SVG filters) */}
        <g transform="translate(0, 1.5)" opacity={locked ? 0.22 : 0.36}>
          {prims.map((prim, idx) => (
            <EmblemShapeNode key={`sh_${idx}`} prim={prim} fill="#000000" />
          ))}
        </g>

        {/* Top micro-highlight for carved stone / struck metal rim */}
        <g transform="translate(0, -0.7)" opacity={locked ? 0.45 : 0.3}>
          {prims.map((prim, idx) => (
            <EmblemShapeNode key={`hl_${idx}`} prim={prim} fill="#ffffff" />
          ))}
        </g>

        {/* Raised center emblem */}
        <g>
          {prims.map((prim, idx) => (
            <EmblemShapeNode
              key={`fg_${idx}`}
              prim={prim}
              fill={locked ? lockedEmblem : (prim.color ?? palette.emblem)}
            />
          ))}
        </g>

        {/* Directional studio light sweep */}
        <path d={outerPath} fill={`url(#sheen_${uid})`} />
      </g>
    </svg>
  );
});

function EmblemShapeNode({
  prim,
  fill,
}: {
  prim: ReturnType<typeof getEmblemPrimitives>[number];
  fill: string;
}) {
  if (prim.kind === 'bar') {
    return (
      <path
        d={polygonToSvgPath(barToPolygon(prim.x1, prim.y1, prim.x2, prim.y2, prim.w, 6))}
        fill={fill}
      />
    );
  }
  if (prim.kind === 'rect') {
    return (
      <path
        d={polygonToSvgPath(roundedRectToPolygon(prim.x, prim.y, prim.w, prim.h, prim.r ?? 2, 4))}
        fill={fill}
      />
    );
  }
  if (prim.kind === 'circle') {
    return <circle cx={prim.cx} cy={prim.cy} r={prim.r} fill={fill} />;
  }
  if (prim.kind === 'ring') {
    const outerD = polygonToSvgPath(circleToPolygon(prim.cx, prim.cy, prim.rOuter, 24));
    const innerD = polygonToSvgPath([...circleToPolygon(prim.cx, prim.cy, prim.rInner, 24)].reverse());
    return <path d={`${outerD} ${innerD}`} fill={fill} fillRule="evenodd" />;
  }
  return <path d={polygonToSvgPath(prim.points)} fill={fill} />;
}
