import type { SVGProps } from 'react';
import type { ExerciseIconKind } from '../types';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.85,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
});

export function BarLogoIcon({ size = 22, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 6h18" strokeWidth="2.4" />
      <path d="M7 6v4" />
      <path d="M17 6v4" />
      <path d="M12 10.5v7.5" />
      <path d="M8.5 14L12 10.5 15.5 14" />
    </svg>
  );
}

export function PullUpIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 5h18" strokeWidth="2.1" />
      <path d="M8 5v4" />
      <path d="M16 5v4" />
      <path d="M12 19v-7" />
      <path d="M9 15l3-3 3 3" />
    </svg>
  );
}

export function StopwatchIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 9.5v4l2.5 1.5" />
      <path d="M9.5 3h5" />
      <path d="M12 3v3" />
      <path d="M17.5 6.5l1.5 1.5" />
    </svg>
  );
}

export function PushUpIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 19h18" />
      <path d="M6 15.5l6-5.5 6 5.5" />
      <path d="M12 10V5.5" />
      <path d="M9.5 8L12 5.5 14.5 8" />
    </svg>
  );
}

export function RepBadgeIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4 12h16" />
      <path d="M7 8v8" />
      <path d="M17 8v8" />
      <path d="M4.5 9.5v5" />
      <path d="M19.5 9.5v5" />
    </svg>
  );
}

export function DipIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 10h5v9" />
      <path d="M21 10h-5v9" />
      <path d="M12 17V5.5" />
      <path d="M9.5 8L12 5.5 14.5 8" />
    </svg>
  );
}

export function SquatIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="5.5" r="1.9" />
      <path d="M11.5 7.5L8.5 13.5h6.5l-1.5 6" />
      <path d="M10.5 10h6.5" />
      <path d="M4.5 19.5h15" />
    </svg>
  );
}

export function PlankIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="19" cy="10.5" r="1.7" />
      <path d="M4.5 16.5L16 11.5v5h3.5" />
      <path d="M3 19.5h18" />
    </svg>
  );
}

export function LungeIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="5" r="1.8" />
      <path d="M12 7v5.5h4.5V19" />
      <path d="M12 12.5L9 17.5H5.5" />
      <path d="M3.5 19.5h17" />
    </svg>
  );
}

export function BurpeeIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="6.5" r="1.7" />
      <path d="M8 4l4 4.5L16 4" />
      <path d="M12 8.5v5" />
      <path d="M9 17l3-3.5 3 3.5" />
      <path d="M3.5 20h17" />
    </svg>
  );
}

export function CoreIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="6.5" cy="9.5" r="1.7" />
      <path d="M8 11.5l3.5 5 3.5-5 3.5 5" />
      <path d="M9.5 12.5l4-1" />
      <path d="M3 19.5h18" />
    </svg>
  );
}

export function RowIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 6.5h18" strokeWidth="2.1" />
      <circle cx="6" cy="11.5" r="1.6" />
      <path d="M8 13.5l11.5 4.5" />
      <path d="M9.5 13.5L10 6.5" />
      <path d="M13 15l.5-8.5" />
      <path d="M16 19.5h5" />
    </svg>
  );
}

export function MuscleUpIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 13.5h18" strokeWidth="2.1" />
      <path d="M7.5 13.5v2.5" />
      <path d="M16.5 13.5v2.5" />
      <path d="M12 19.5V5" />
      <path d="M8.5 8.5L12 5l3.5 3.5" />
      <path d="M9.5 11.5L12 9l2.5 2.5" />
    </svg>
  );
}

export function JumpRopeIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M6.5 13.5C6.5 4.5 17.5 4.5 17.5 13.5" />
      <path d="M4 16.5l2.5-3" strokeWidth="2.2" />
      <path d="M20 16.5l-2.5-3" strokeWidth="2.2" />
      <path d="M8 18.5c2.5 1.5 5.5 1.5 8 0" />
    </svg>
  );
}

export function CardioIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 12h4l2.5-7 4 14 2.5-7h5" />
    </svg>
  );
}

export function KettlebellIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10" />
      <path d="M7 10.5h10l1.5 6.5a3 3 0 0 1-3 3.5h-7a3 3 0 0 1-3-3.5L7 10.5z" />
      <circle cx="12" cy="15.5" r="1.4" />
    </svg>
  );
}

export function StretchIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="6" r="1.8" />
      <path d="M12 8v6.5" />
      <path d="M5.5 8.5C7.5 11 9.5 11.5 12 11.5s4.5-.5 6.5-3" />
      <path d="M7.5 19.5L12 14.5l4.5 5" />
    </svg>
  );
}

export interface ExerciseIconOption {
  kind: ExerciseIconKind;
  label: string;
  shortLabel: string;
  keywords: readonly string[];
}

export const EXERCISE_ICON_OPTIONS: readonly ExerciseIconOption[] = [
  { kind: 'pullup', label: 'Pull-up Bar', shortLabel: 'Pull-up', keywords: ['pull', 'chin'] },
  { kind: 'hang', label: 'Dead Hang / Timer', shortLabel: 'Hang', keywords: ['hang', 'hold', 'wall sit', 'timer'] },
  { kind: 'pushup', label: 'Push-up', shortLabel: 'Push-up', keywords: ['push'] },
  { kind: 'dip', label: 'Dips', shortLabel: 'Dip', keywords: ['dip', 'tricep'] },
  { kind: 'squat', label: 'Squat', shortLabel: 'Squat', keywords: ['squat', 'pistol', 'goblet'] },
  { kind: 'plank', label: 'Plank', shortLabel: 'Plank', keywords: ['plank', 'bridge'] },
  { kind: 'lunge', label: 'Lunge', shortLabel: 'Lunge', keywords: ['lunge', 'split', 'step'] },
  { kind: 'burpee', label: 'Burpee / Jump', shortLabel: 'Burpee', keywords: ['burpee', 'box jump', 'plyo', 'tuck'] },
  { kind: 'core', label: 'Core / Sit-up', shortLabel: 'Core', keywords: ['sit', 'crunch', 'core', 'ab', 'hollow', 'l-sit', 'leg raise', 'toes'] },
  { kind: 'row', label: 'Inverted Row', shortLabel: 'Row', keywords: ['row', 'australian'] },
  { kind: 'muscleup', label: 'Muscle-up', shortLabel: 'Muscle', keywords: ['muscle'] },
  { kind: 'jumprope', label: 'Jump Rope', shortLabel: 'Rope', keywords: ['rope', 'skip', 'double under', 'jump'] },
  { kind: 'cardio', label: 'Cardio / Run', shortLabel: 'Cardio', keywords: ['run', 'sprint', 'cardio', 'stair', 'bike', 'hiit'] },
  { kind: 'kettlebell', label: 'Kettlebell', shortLabel: 'KB', keywords: ['kettle', 'swing', 'kb'] },
  { kind: 'stretch', label: 'Stretch / Mobility', shortLabel: 'Stretch', keywords: ['stretch', 'mobility', 'yoga', 'shoulder', 'hip'] },
  { kind: 'generic', label: 'Barbell / General', shortLabel: 'Bar', keywords: [] },
];

export function getExerciseIconLabel(kind: ExerciseIconKind): string {
  return EXERCISE_ICON_OPTIONS.find((opt) => opt.kind === kind)?.label ?? 'Barbell / General';
}

export function suggestIconForExerciseName(
  name: string,
  unit: 'reps' | 'seconds',
): ExerciseIconKind {
  const lower = name.trim().toLowerCase();
  if (lower) {
    for (const opt of EXERCISE_ICON_OPTIONS) {
      if (opt.keywords.some((kw) => lower.includes(kw))) {
        return opt.kind;
      }
    }
  }
  return unit === 'seconds' ? 'hang' : 'generic';
}

export function ExerciseGlyph({
  kind,
  size = 15,
  className,
}: {
  kind: ExerciseIconKind;
  size?: number;
  className?: string;
}) {
  switch (kind) {
    case 'pullup':
      return <PullUpIcon size={size} className={className} />;
    case 'hang':
      return <StopwatchIcon size={size} className={className} />;
    case 'pushup':
      return <PushUpIcon size={size} className={className} />;
    case 'dip':
      return <DipIcon size={size} className={className} />;
    case 'squat':
      return <SquatIcon size={size} className={className} />;
    case 'plank':
      return <PlankIcon size={size} className={className} />;
    case 'lunge':
      return <LungeIcon size={size} className={className} />;
    case 'burpee':
      return <BurpeeIcon size={size} className={className} />;
    case 'core':
      return <CoreIcon size={size} className={className} />;
    case 'row':
      return <RowIcon size={size} className={className} />;
    case 'muscleup':
      return <MuscleUpIcon size={size} className={className} />;
    case 'jumprope':
      return <JumpRopeIcon size={size} className={className} />;
    case 'cardio':
      return <CardioIcon size={size} className={className} />;
    case 'kettlebell':
      return <KettlebellIcon size={size} className={className} />;
    case 'stretch':
      return <StretchIcon size={size} className={className} />;
    default:
      return <RepBadgeIcon size={size} className={className} />;
  }
}

export function SunAmIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 17h18" />
      <path d="M7 17a5 5 0 0 1 10 0" />
      <path d="M12 5v3" />
      <path d="M5.6 10.6l2.1 2.1" />
      <path d="M18.4 10.6l-2.1 2.1" />
    </svg>
  );
}

export function SunsetPmIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 17h18" />
      <path d="M7 17a5 5 0 0 1 10 0" />
      <path d="M12 6v5" />
      <path d="M9.5 8.5L12 11l2.5-2.5" />
    </svg>
  );
}

export function MoonNightIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" />
    </svg>
  );
}

export function CheckIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} strokeWidth={2.4} {...props}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function FlameIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 3c.5 3.2-2.5 4.8-2.5 8 0 1.4 1.1 2.5 2.5 2.5s2.5-1.1 2.5-2.5c0-.8-.2-1.5-.6-2.2 2.2 1.2 3.6 3.5 3.6 6.2a5.5 5.5 0 1 1-11 0c0-3.4 2.1-6.5 5.5-12z" />
    </svg>
  );
}

export function CalendarIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="3" y="4.5" width="18" height="16.5" rx="2" />
      <path d="M3 9.5h18" />
      <path d="M8 3v3" />
      <path d="M16 3v3" />
    </svg>
  );
}

export function MatrixIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 9.5h18" />
      <path d="M3 14.5h18" />
      <path d="M9 4v16" />
      <path d="M15 4v16" />
    </svg>
  );
}

export function TrophyIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4v2a3 3 0 0 0 3 3" />
      <path d="M17 6h3v2a3 3 0 0 1-3 3" />
      <path d="M12 14v5" />
      <path d="M8 19h8" />
    </svg>
  );
}

export function UsersIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="9" cy="8.5" r="3" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <circle cx="16.5" cy="9.5" r="2.2" />
      <path d="M16.5 14a4.2 4.2 0 0 1 4 4.5" />
    </svg>
  );
}

export function ChevronLeftIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M14.5 6L8.5 12l6 6" />
    </svg>
  );
}

export function ChevronRightIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M9.5 6l6 6-6 6" />
    </svg>
  );
}

export function PlayIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <polygon points="7,5 19,12 7,19" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PauseIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ResetIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4 12a8 8 0 1 1 2.3 5.6" />
      <path d="M4 7v5h5" />
    </svg>
  );
}

export function VolumeOnIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M16 9a4.5 4.5 0 0 1 0 6" />
      <path d="M18.5 6.5a8 8 0 0 1 0 11" />
    </svg>
  );
}

export function VolumeOffIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M16 9l5 6" />
      <path d="M21 9l-5 6" />
    </svg>
  );
}

export function PlusIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

export function TrashIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4 7h16" />
      <path d="M9 7V4.5h6V7" />
      <path d="M6.5 7l1 12.5h9l1-12.5" />
    </svg>
  );
}

export function DownloadIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 4v11" />
      <path d="M8 11l4 4 4-4" />
      <path d="M4 19h16" />
    </svg>
  );
}

export function RefreshIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M20 11a8 8 0 1 0 1.4 4.5" />
      <path d="M20 4v7h-7" />
    </svg>
  );
}

export function TrendUpIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4 17l5.5-5.5 3.5 3.5L20 8" />
      <path d="M14.5 8H20v5.5" />
    </svg>
  );
}

export function SmartphoneIcon({ size = 16, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 17.5h2" />
    </svg>
  );
}

export function ShareIosIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M12 4v10" />
      <path d="M8.5 7.5L12 4l3.5 3.5" />
      <path d="M6 12.5v6a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-6" />
    </svg>
  );
}

export function ArrowRightIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  );
}

export function ArrowLeftIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </svg>
  );
}

export function MinusIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M5 12h14" />
    </svg>
  );
}

export function BellIcon({ size = 15, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M18 16v-5a6 6 0 1 0-12 0v5l-2 2h16l-2-2z" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}

export function PencilIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M15.5 4.5l4 4L8 20H4v-4L15.5 4.5z" />
      <path d="M13 7l4 4" />
    </svg>
  );
}

export function ChevronUpIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M6 14.5l6-6 6 6" />
    </svg>
  );
}

export function ChevronDownIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M6 9.5l6 6 6-6" />
    </svg>
  );
}

export function EyeIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
      <circle cx="12" cy="12" r="2.7" />
    </svg>
  );
}

export function EyeOffIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M3 3l18 18" />
      <path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a16.8 16.8 0 0 1-3.3 3.9" />
      <path d="M6.4 8.2C4 10 2.5 12 2.5 12s3.5 6 9.5 6a9.8 9.8 0 0 0 3.7-.7" />
    </svg>
  );
}

export function SlidersIcon({ size = 14, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <path d="M4 7h16" />
      <path d="M4 17h16" />
      <circle cx="9" cy="7" r="2.2" fill="var(--bg-surface, #ffffff)" />
      <circle cx="15" cy="17" r="2.2" fill="var(--bg-surface, #ffffff)" />
    </svg>
  );
}

export function LockIcon({ size = 13, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function ClockIcon({ size = 13, ...props }: IconProps) {
  return (
    <svg {...base(size)} {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </svg>
  );
}
