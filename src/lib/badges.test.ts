import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { BadgeDefinition, ClubSettings, DayLog, ExerciseDefinition, Member } from '../types';
import {
  describeBadgeRule,
  evaluateClientBadgeProgress,
  formatEdition,
} from './badges';
import {
  PHYSICAL_BADGE_MM,
  PHYSICAL_EMBLEM_HEIGHT_MM,
  STAND_DEPTH_MM,
  STAND_HEIGHT_MM,
  STAND_WIDTH_MM,
  buildPrintableBadgeGroup,
  buildUniversalStandGeometry,
  exportBadgeStlBytes,
  exportStandStlBytes,
} from './badge-geometry';

const EXERCISES: ExerciseDefinition[] = [
  { id: 'pull_ups', name: 'Pull-ups', unit: 'reps', defaultBaseline: 5, weeklyIncrement: 1, icon: 'pullup', sortOrder: 0, active: true },
  { id: 'dead_hang', name: 'Dead Hang', unit: 'seconds', defaultBaseline: 60, weeklyIncrement: 5, icon: 'hang', sortOrder: 1, active: true },
  { id: 'push_ups', name: 'Push-ups', unit: 'reps', defaultBaseline: 10, weeklyIncrement: 1, icon: 'pushup', sortOrder: 2, active: true },
  { id: 'dips', name: 'Dips', unit: 'reps', defaultBaseline: 8, weeklyIncrement: 1, icon: 'dip', sortOrder: 3, active: true },
];

const SETTINGS: ClubSettings = {
  schedule: 'weekdays',
  streakRule: 'full',
  requiredExercisesPerSession: 3,
  weeklyProgressionMinDays: 3,
  clubTimezone: 'Europe/Madrid',
  sessionWindows: {
    am: { start: '06:00', end: '13:00' },
    pm: { start: '13:00', end: '19:00' },
    night: { start: '19:00', end: '24:00' },
  },
};

const MEMBER: Member = {
  id: 'u1',
  username: 'ru',
  name: 'Ru',
  role: 'Data Eng',
  color: '#1D5CE0',
  isAdmin: true,
  joinedAt: '2026-11-02',
  targets: {
    pull_ups: { baseline: 5, startedAt: '2026-11-02', currentLevel: 2, earnedIncrement: 2 },
    dead_hang: { baseline: 60, startedAt: '2026-11-02', currentLevel: 2, earnedIncrement: 10 },
    push_ups: { baseline: 10, startedAt: '2026-11-02', currentLevel: 2, earnedIncrement: 2 },
  },
};

function makeSlot(completedIds: string[], completedAt: string, targets: Record<string, number> = {}) {
  const exercises: Record<string, { completed: boolean; target: number; completedAt: string }> = {};
  for (const id of completedIds) {
    exercises[id] = { completed: true, target: targets[id] ?? 10, completedAt };
  }
  return { exercises, completedAt };
}

function makeBadge(rule: BadgeDefinition['rule'], overrides: Partial<BadgeDefinition> = {}): BadgeDefinition {
  return {
    id: 'test_badge',
    source: 'builtin',
    name: 'Test Badge',
    description: 'Test',
    category: 'streaks',
    tier: 'gold',
    shape: 'hex',
    material: 'gold',
    icon: 'pullup',
    rule,
    isPhysical: true,
    sortOrder: 1,
    active: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('badge progress & rule helpers', () => {
  it('evaluates sessions, sweeps, bonus sets, BeReal clutch, volume, and IDEA-007 weekly level-ups', () => {
    const logs: Record<string, DayLog> = {
      // Monday 2026-11-30: full 3/3 sweep; AM logged at 12:50 Europe/Madrid (UTC+1 = 11:50Z -> 10m before 13:00 lock = BeReal clutch!); 4 exercises in AM = bonus set!
      '2026-11-30': {
        am: makeSlot(['pull_ups', 'dead_hang', 'push_ups', 'dips'], '2026-11-30T11:50:00.000Z', {
          pull_ups: 10,
          dead_hang: 60,
          push_ups: 20,
          dips: 10,
        }),
        pm: makeSlot(['pull_ups', 'dead_hang', 'push_ups'], '2026-11-30T15:00:00.000Z', {
          pull_ups: 10,
          dead_hang: 60,
          push_ups: 20,
        }),
        night: makeSlot(['pull_ups', 'dead_hang', 'push_ups'], '2026-11-30T20:00:00.000Z', {
          pull_ups: 10,
          dead_hang: 60,
          push_ups: 20,
        }),
      },
    };

    const sessions = evaluateClientBadgeProgress(
      makeBadge({ type: 'total_sessions', min: 10 }),
      MEMBER,
      logs,
      EXERCISES,
      SETTINGS,
      '2026-12-01',
    );
    expect(sessions.current).toBe(3);
    expect(sessions.pct).toBe(30);

    const sweeps = evaluateClientBadgeProgress(
      makeBadge({ type: 'full_sweeps', min: 10 }),
      MEMBER,
      logs,
      EXERCISES,
      SETTINGS,
      '2026-12-01',
    );
    expect(sweeps.current).toBe(1);

    const bonus = evaluateClientBadgeProgress(
      makeBadge({ type: 'bonus_sets', min: 5 }),
      MEMBER,
      logs,
      EXERCISES,
      SETTINGS,
      '2026-12-01',
    );
    expect(bonus.current).toBe(1);

    const clutch = evaluateClientBadgeProgress(
      makeBadge({ type: 'bereal_clutch', min: 5, withinMinutesOfClose: 15 }),
      MEMBER,
      logs,
      EXERCISES,
      SETTINGS,
      '2026-12-01',
    );
    expect(clutch.current).toBe(1);

    const reps = evaluateClientBadgeProgress(
      makeBadge({ type: 'exercise_volume', unit: 'reps', min: 200 }),
      MEMBER,
      logs,
      EXERCISES,
      SETTINGS,
      '2026-12-01',
    );
    // pull_ups (30) + push_ups (60) + dips (10) = 100 reps
    expect(reps.current).toBe(100);
    expect(reps.pct).toBe(50);

    const levelups = evaluateClientBadgeProgress(
      makeBadge({ type: 'weekly_levelups', min: 4 }),
      MEMBER,
      logs,
      EXERCISES,
      SETTINGS,
      '2026-12-01',
    );
    expect(levelups.current).toBe(2);
    expect(levelups.pct).toBe(50);

    expect(formatEdition(1)).toBe('#01');
    expect(describeBadgeRule({ type: 'exercise_volume', exerciseId: 'pull_ups', min: 500 }, EXERCISES)).toContain('Pull-ups');
  });
});

describe('34mm physical .STL badge & universal upright stand geometry', () => {
  it('generates valid binary STL meshes laid flat on Z=0 for all 4 silhouettes', () => {
    const shapes: Array<BadgeDefinition['shape']> = ['coin', 'hex', 'squircle', 'shield'];
    for (const shape of shapes) {
      const badge = makeBadge({ type: 'manual' }, { id: `stl_${shape}`, shape, icon: 'star_bar' });
      const group = buildPrintableBadgeGroup(badge);
      const box = new THREE.Box3().setFromObject(group);
      const size = new THREE.Vector3();
      box.getSize(size);

      // Flat on print bed (zMin == 0), miniature ~34mm x 3.6mm height
      expect(box.min.z).toBeCloseTo(0, 3);
      expect(size.z).toBeCloseTo(PHYSICAL_EMBLEM_HEIGHT_MM, 2);
      expect(size.x).toBeGreaterThan(PHYSICAL_BADGE_MM * 0.72);
      expect(size.x).toBeLessThanOrEqual(PHYSICAL_BADGE_MM + 0.2);

      const bytes = exportBadgeStlBytes(badge);
      expect(bytes.byteLength).toBeGreaterThan(84);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const triCount = view.getUint32(80, true);
      expect(triCount).toBeGreaterThan(40);
      expect(bytes.byteLength).toBe(84 + triCount * 50);
    }
  });

  it('generates a watertight print-flat universal upright stand STL with expected dimensions', () => {
    const geom = buildUniversalStandGeometry();
    geom.computeBoundingBox();
    const box = geom.boundingBox!;
    const size = new THREE.Vector3();
    box.getSize(size);

    expect(box.min.z).toBeCloseTo(0, 3);
    expect(size.x).toBeGreaterThanOrEqual(STAND_WIDTH_MM - 0.1);
    expect(size.y).toBeGreaterThanOrEqual(STAND_DEPTH_MM - 0.1);
    expect(size.z).toBeGreaterThanOrEqual(STAND_HEIGHT_MM - 0.1);
    geom.dispose();

    const bytes = exportStandStlBytes();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const triCount = view.getUint32(80, true);
    expect(triCount).toBeGreaterThan(20);
    expect(bytes.byteLength).toBe(84 + triCount * 50);
  });
});
