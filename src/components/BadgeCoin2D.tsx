import { useId } from 'react';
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
  className?: string;
}

export function BadgeCoin2D({
  shape,
  material,
  icon,
  size = 64,
  locked = false,
  className,
}: BadgeCoin2DProps) {
  const uid = useId().replace(/:/g, '');
  const palette = getMaterialPalette(material);
  const outerPath = polygonToSvgPath(getShapePolygon(shape, 1.0));
  const innerPath = polygonToSvgPath(getShapePolygon(shape, 0.845));
  const detailPath = polygonToSvgPath(getShapePolygon(shape, 0.76));
  const prims = getEmblemPrimitives(icon);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`rim_${uid}`} x1="12%" y1="8%" x2="88%" y2="92%">
          <stop offset="0%" stopColor={palette.rimLight} />
          <stop offset="50%" stopColor={palette.rimMid} />
          <stop offset="100%" stopColor={palette.rimDark} />
        </linearGradient>
        <radialGradient id={`face_${uid}`} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor={palette.faceTop} />
          <stop offset="100%" stopColor={palette.faceBottom} />
        </radialGradient>
        <linearGradient id={`sheen_${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="38%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.16" />
        </linearGradient>
        <clipPath id={`clip_${uid}`}>
          <path d={outerPath} />
        </clipPath>
      </defs>

      <g clipPath={`url(#clip_${uid})`}>
        {locked ? (
          <>
            <path
              d={outerPath}
              fill="rgba(101, 106, 117, 0.1)"
              stroke="#8b92a1"
              strokeWidth="2.4"
              strokeDasharray="4.5 2.5"
            />
            <path
              d={innerPath}
              fill="none"
              stroke="rgba(101, 106, 117, 0.4)"
              strokeWidth="1.3"
            />
          </>
        ) : (
          <>
            <path d={outerPath} fill={`url(#rim_${uid})`} />
            <path
              d={innerPath}
              fill={`url(#face_${uid})`}
              stroke="rgba(255,255,255,0.3)"
              strokeWidth="1.15"
            />
            <path
              d={detailPath}
              fill="none"
              stroke="rgba(255,255,255,0.2)"
              strokeWidth="0.9"
              strokeDasharray={shape === 'coin' ? '2 2' : undefined}
            />
          </>
        )}

        <g opacity={locked ? 0.42 : 1}>
          {prims.map((prim, idx) => {
            const fill = locked ? '#656a75' : (prim.color ?? palette.emblem);
            if (prim.kind === 'bar') {
              return (
                <path
                  key={idx}
                  d={polygonToSvgPath(barToPolygon(prim.x1, prim.y1, prim.x2, prim.y2, prim.w, 6))}
                  fill={fill}
                />
              );
            }
            if (prim.kind === 'rect') {
              return (
                <path
                  key={idx}
                  d={polygonToSvgPath(
                    roundedRectToPolygon(prim.x, prim.y, prim.w, prim.h, prim.r ?? 2, 4),
                  )}
                  fill={fill}
                />
              );
            }
            if (prim.kind === 'circle') {
              return <circle key={idx} cx={prim.cx} cy={prim.cy} r={prim.r} fill={fill} />;
            }
            if (prim.kind === 'ring') {
              const outerD = polygonToSvgPath(circleToPolygon(prim.cx, prim.cy, prim.rOuter, 24));
              const innerD = polygonToSvgPath(
                [...circleToPolygon(prim.cx, prim.cy, prim.rInner, 24)].reverse(),
              );
              return <path key={idx} d={`${outerD} ${innerD}`} fill={fill} fillRule="evenodd" />;
            }
            return <path key={idx} d={polygonToSvgPath(prim.points)} fill={fill} />;
          })}
        </g>

        {!locked && <path d={outerPath} fill={`url(#sheen_${uid})`} />}
      </g>
    </svg>
  );
}
