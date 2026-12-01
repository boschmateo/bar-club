# SPBarOffice — 3D Collectible Badges & Physical Print Guide

This document captures the visual philosophy, declarative rule architecture, and physical 3D-printing specs for **SPBarOffice Badges** (`IDEA-008`) so anyone (or an AI coding agent) can design, add, and 3D-print new badges in minutes without breaking cohesion.

---

## 1. Visual Identity & Aesthetic Principles

SPBarOffice's UI is built around **architectural alabaster paper (`#F6F5F0`)**, crisp **hairline borders (`#DDDAD2`)**, heavy **`Barlow Condensed`** uppercase display typography, **`JetBrains Mono`** tabular figures, and four disciplined athletic accents:

- **AM Signal Cobalt:** `#1D5CE0`
- **PM Track Vermilion:** `#C43E16`
- **Night Relay Violet:** `#5B3FD9`
- **Full Sweep Emerald:** `#147D55`

**Badge aesthetic rule:** Every badge should feel like a **milled alpine-club enamel medal, brushed challenge coin, or matte 3D-printed gym token**—never a cartoon sticker, glossy RPG gem, or cluttered neon graphic.

### Shape & Material Grammar

Shapes carry immediate semantic meaning across both the UI and physical desk trophies:

| Silhouette | Meaning | Signature Materials |
| :--- | :--- | :--- |
| **`coin`** (Circular Reeded Coin) | Cumulative volume & session milestones (`First Set`, `Century Club`, `500 Reps`) | Brushed `bronze`, `silver`, `gold` |
| **`hex`** (Chamfered Hexagon) | Streaks & daily sweep consistency (`Iron Month`, `Sweep ×10`, `Perfect Week`) | Satin metal rim + `enamel_emerald` or `gold` |
| **`squircle`** (Athletic Timing Plate) | BeReal time-block mastery (`IDEA-010`) & earned weekly level-ups (`IDEA-007`) | Brushed steel rim + `enamel_am`, `enamel_pm`, or `enamel_night` |
| **`shield`** (Crested Shield) | Special club honors & manual Admin 3D-printed awards (`Founding Bar`, seasonal MVPs) | Matte `pla_obsidian` + `pla_vermilion` or `gold` accent |

### Locked vs. Unlocked Presentation
- **Unlocked:** Full metallic/enamel material, embossed 3D relief emblem, subtle light-tracked specular sheen, and an **engraved reverse face** in the digital 3D viewer showing member name, unlock date, serial edition (`#01`), and optional Admin dedication.
- **Locked:** Exact silhouette rendered as a **frosted CAD/blueprint wireframe** with a tabular progress bar (`68 / 100 sessions`). Users can still tap locked badges to spin their wireframe preview in 3D.

---

## 2. Physical 3D-Printed Badges (Tiny Size + Minimal Text + Upright Stand)

Special milestone badges (`Iron Month`, `Sweep ×10`, `Century Club`, plus manual `Founding Bar` and any badge flagged `3D Print Edition` by the Admin) are designed to be **physically 3D-printed and handed to coworkers**.

### Physical Dimensions & Minimal-Text Rules
Because physical badges are **miniature desk collectibles**, printability comes first:

- **Dimensions:** **`34 mm` wide × `3.6 mm` total thickness** (~6–8 g PLA+, ~15 min print time).
- **Minimal / Zero Micro-Text on `.STL` Geometry:** At `34 mm`, a standard `0.4 mm` FDM nozzle cannot cleanly resolve tiny 2–3 mm lettering. Therefore:
  - **Front face (physical `.STL`):** Bold outer silhouette + raised border rim + single geometric emblem ONLY. **Zero micro-text.**
  - **Minimum feature thickness:** All emblem strokes/bars are defined with `>= 3.8` units in our `0..100` normalized emblem space (`>= 1.3 mm` physical width at `34 mm` = 3+ perimeter walls on a `0.4 mm` nozzle).
  - **Back face (physical `.STL`):** Completely flat print-bed surface so the badge prints face-up with **zero supports** and crisp top-layer ironing. All detailed metadata (member name, date, serial `#01`, dedication) lives on the digital reverse face in the app's 3D viewer.

### Z-Height Layer Stack (Single-Extruder Two-Tone Friendly!)
Even without a multi-color AMS/MMU, any printer produces crisp two-tone medals with a single filament swap (`M600` / Pause at Height in Bambu Studio or PrusaSlicer):

| Z Range | Layer | Recommended Filament |
| :--- | :--- | :--- |
| `0.0 → 2.4 mm` | Solid Badge Base Body | Matte Charcoal / Obsidian PLA+ (or dark enamel base color) |
| **`Z = 2.4 mm`** | **Filament Color Swap (`M600`)** | Switch to Silk Gold, Track Vermilion, Signal Cobalt, or Emerald PLA |
| `2.4 → 3.1 mm` | Raised Chamfered Rim | Accent Filament |
| `2.4 → 3.6 mm` | Raised Center Emblem Relief | Accent Filament (rises `0.5 mm` proud of the rim for crisp catchlights) |

*Recommended slicer defaults:* `0.20 mm` layer height (`0.16 mm` for smoother bevels), `3` walls, `15%` gyroid infill, ironing enabled on top surfaces, **no supports**, **no brim**.

### Upright Display Mechanism: Universal Slide-In Cradle Pedestal

Rather than printing badges standing vertically (weak layer adhesion, rough top surfaces, supports required) or adding fragile snap-fit clips, SPBarOffice uses a **two-part print-flat system**:

1. **Badge `.STL` (`34 × 34 × 3.6 mm`):** Prints flat on its back with zero supports and clean two-tone Z-swap.
2. **Universal Mini Stand `.STL` (`30 × 16 × 8.0 mm`):** A compact architectural plinth that also prints **100% flat on its base with zero supports** (~4 g PLA, ~8 min; print a tray of 10 in matte black at once!).
   - **Cradle slot:** `3.9 mm` wide × `5.2 mm` deep (`0.3 mm` clearance for a `3.6 mm` badge = effortless slide-in fit with snug stability).
   - **Viewing tilt:** Tilted **`8°` backward** so the tiny 34 mm medal angles slightly upward toward your eyes on a desk or shelf.
   - **Universal geometry:** The `24 mm` slot span cradles **Coins, Hexagons, Squircles, AND Shields** securely without per-shape stands.

Both `.STL` files can be downloaded in one click from the app's **3D Inspection Stage** (toggle `3D Print (.STL)`) or from **Account & Club → Badge Studio**.

---

## 3. How to Add New Badges

### Path A — No-Code (Admin Badge Studio in the UI)
Club Admins can open **Account & Club → Badge Studio**:
1. Create a **Manual Award** (e.g., *"Q1 Bar MVP"*) or an **Automatic Rule Badge** using any rule primitive (streaks, total sets, slot mastery, full sweeps, any `IDEA-003` custom workout volume, `IDEA-010` BeReal clutch, `IDEA-007` weekly level-ups, or a date-range office challenge).
2. Pick **Shape**, **Material**, **Emblem**, and toggle **`3D Print Edition`** if you plan to print it.
3. Optionally check **Backfill eligible members** so anyone who already qualifies unlocks it immediately.

### Path B — Adding a Built-In Core Badge in Code (~10 Lines)
1. Add a declarative entry to `BUILTIN_BADGES` in `server/badges.ts`:
   ```ts
   {
     id: 'dead_hang_hour',
     name: 'Iron Grip',
     description: 'Accumulate 60 minutes of logged Dead Hang holds.',
     category: 'volume',
     tier: 'gold',
     shape: 'coin',
     material: 'gold',
     icon: 'hang',
     rule: { type: 'exercise_volume', exerciseId: 'dead_hang', min: 3600 },
     isPhysical: false,
     sortOrder: 95,
   }
   ```
2. On next server boot, `BarClubDb.migrate()` idempotently inserts any missing built-in badges into `badge_definitions` without overwriting Admin customizations.
3. If adding a brand-new emblem icon, register its closed geometric primitives (`bar`, `rect`, `circle`, `polygon`) in `src/lib/badge-emblems.ts` (keeping all stroke widths `>= 3.8` in `0..100` coordinates for clean 34 mm 3D printing). That single emblem entry automatically renders in 2D Trophy Shelf cards, the Three.js PBR 3D stage, and exported `.STL` meshes.

### Supported Rule Primitives (`BadgeRule`)
- `{ type: 'manual' }` — Granted explicitly by the Club Admin
- `{ type: 'total_sessions', min, slot? }` — Total completed sessions (optionally filtered to `am`, `pm`, or `night`)
- `{ type: 'streak_days', min }` — Best streak length under club `schedule` + `streakRule`
- `{ type: 'full_sweeps', min }` — Full 3/3 (`AM + PM + Night`) days completed
- `{ type: 'perfect_weeks', min }` — Mon–Fri weeks with all 15/15 sessions completed
- `{ type: 'weekend_sessions', min }` — Completed sessions logged on Saturday/Sunday
- `{ type: 'bonus_sets', min }` — Sessions exceeding `requiredExercisesPerSession` (`IDEA-003`)
- `{ type: 'exercise_volume', min, exerciseId?, unit? }` — Cumulative reps or seconds for a specific workout or unit (`IDEA-003`)
- `{ type: 'bereal_clutch', min, withinMinutesOfClose }` — Sessions finished within the final `N` minutes before a live BeReal block closes (`IDEA-010`)
- `{ type: 'weekly_levelups', min }` — Earned Monday progression level (`currentLevel >= min`) on any exercise (`IDEA-007`)
- `{ type: 'date_range_sessions', startDate, endDate, min }` — Seasonal or monthly sprint challenge
- `{ type: 'comeback', minBreakDays, returnStreakDays }` — Return after a gap of `>= minBreakDays` and hit a `returnStreakDays` streak
