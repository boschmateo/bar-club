# SPBarOffice — Ideas & Agent Backlog

Structured backlog of product ideas, bugfixes, explorations, and ops research for **SPBarOffice**. Each item is self-contained so an orchestrator can dispatch it to a dedicated subthread/worker agent.

---

## Orchestrator & Subthread Workflow

### Lifecycle & Statuses
- `todo` — Ready to be picked up by an orchestrator.
- `in-progress` — Subthread is actively working on it.
- `in-review` — PR or report is ready for human review.
- `done` — Merged (for code) or decision captured (for explorations/research).
- `parked` — Deferred or superseded.

### Task Types & Expected Deliverables
| Type | What the subthread should do | Deliverable |
| :--- | :--- | :--- |
| `feature` / `bugfix` | One-shot implementation in an isolated branch/worktree based on `main`, with tests & build passing. | Open PR targeting `main` + concise review summary (and UI notes/screenshots if applicable). Human reviews; a separate agent merges after approval. |
| `exploration` | Investigate options, feasibility, and tradeoffs. **Do not build production features.** | Decision memo / RFC (either returned in thread or committed to `docs/explorations/<slug>.md` via PR) with clear Go/No-Go or phased recommendation. |
| `research` | Perform external lookup/comparison and produce an actionable shortlist. **No code changes unless explicitly follow-up.** | Structured markdown report with options, pricing/tradeoffs, and cutover checklist. |

### Shared Engineering Guardrails (for all `feature` / `bugfix` workers)
- **Stack:** React 19 + TypeScript + Vite (`src/`), zero-dependency Node HTTP + built-in `node:sqlite` (`server/`), Vitest (`npm test`).
- **Database safety:** Production runs live SQLite at `/opt/bar-club/data/bar-club.sqlite` (WAL mode). All migrations in `server/db.ts` **must be idempotent and backwards-compatible** without losing existing users, sessions, targets, or logs.
- **PWA / Mobile parity:** App is heavily used as an iPhone Home Screen PWA — verify mobile layouts alongside desktop.
- **Verification gates before opening a PR:**
  ```bash
  npm test
  npm run typecheck
  npm run build
  ```
- **Branch naming:** `feat/<id>-<slug>` or `fix/<id>-<slug>` (lowercase, e.g., `feat/idea-001-one-day-backfill-limit`).

### Parallelization & Sequencing Guide
- **Batch A — Safe to run in parallel immediately (minimal file overlap):**
  - `IDEA-004` (Teams & departments as pills)
  - `IDEA-005` (Exploration: avatar improvements)
  - `IDEA-009` (Research: cheap domains for `spbaroffice`)
  - `IDEA-010` (Live BeReal-style time blocks — supersedes `IDEA-001`; minor overlap with `IDEA-007` in `SessionConsole` / `AccountSettingsView` if run concurrently)
- **Batch B — Coordinate / sequence due to shared workout & progression model:**
  - `IDEA-003` (done in PR #2) unblocks **`IDEA-007`** (earned weekly progression + hold/repeat last numbers) and **`IDEA-008`** (unlockable badges). Land `IDEA-007` before `IDEA-008` if you want progression-based badges aligned cleanly.

---

## Backlog Index

| ID | Title | Type | Status | Size | Depends On | PR / Output |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| [IDEA-001](#idea-001-restrict-workout-editing-to-1-day-back) | Restrict workout editing to 1 day back | `feature` | `done` | S | — | [PR #1](https://github.com/boschmateo/bar-club/pull/1) _(superseded by `IDEA-010`)_ |
| [IDEA-002](#idea-002-persist-login-sessions-across-deploys) | Persist login sessions across deploys | `bugfix` | `done` | S–M | — | [PR #1](https://github.com/boschmateo/bar-club/pull/1) |
| [IDEA-003](#idea-003-admin-workout-catalog-logos-weekly-increases--min-3-to-complete) | Admin workout catalog, logos, weekly increases & min-3 to complete | `feature` | `done` | L | — | [PR #2](https://github.com/boschmateo/bar-club/pull/2) |
| [IDEA-004](#idea-004-team--department-pills-pick-existing-or-create-new) | Team & department pills (pick existing or create new) | `feature` | `todo` | M | — | _TBD_ |
| [IDEA-005](#idea-005-how-can-we-improve-avatars) | How can we improve avatars? | `exploration` | `todo` | S | — | _TBD_ |
| [IDEA-006](#idea-006-local-on-device-camera-ai-rep-detection) | Local on-device camera AI rep detection | `exploration` | `done` | M | — | [Feasibility Report](docs/explorations/local-camera-ai-detection.md) ([PR #3](https://github.com/boschmateo/bar-club/pull/3)) |
| [IDEA-007](#idea-007-earned-weekly-progression--option-to-hold-previous-numbers) | Earned weekly progression & option to hold previous numbers | `feature` | `done` | L | `IDEA-003` (done) | [PR #5](https://github.com/boschmateo/bar-club/pull/5) |
| [IDEA-008](#idea-008-unlockable--collectible-badges) | Unlockable & collectible badges | `feature` | `in-review` | L | `IDEA-003` (done), `IDEA-007` (done) | [Design Guide](docs/badges-design-guide.md) |
| [IDEA-009](#idea-009-search-for-cheap-domains-for-spbaroffice) | Search for cheap domains for `spbaroffice` | `research` | `todo` | XS | — | _TBD_ |
| [IDEA-010](#idea-010-live-bereal-style-daily-time-blocks-lock-past--upcoming-slots) | Live BeReal-style daily time blocks (lock past & upcoming slots) | `feature` | `done` | M–L | — | [PR #4](https://github.com/boschmateo/bar-club/pull/4) |

---

## Backlog Items

### IDEA-001: Restrict workout editing to 1 day back
- **Type:** `feature`
- **Status:** `done`
- **Size:** S
- **Suggested Branch:** `feat/idea-001-one-day-backfill-limit`
- **Depends On:** None
- **PR / Output:** [PR #1](https://github.com/boschmateo/bar-club/pull/1)

#### Original Request
> [17:52, 1/12/2026] Ru ✌🏼: You can only change up to one day back

#### Context (Current Codebase)
- `server/app.ts` (`PUT /api/logs/:dateKey`) currently rejects future dates (`dateKey > getLocalTodayKey(maxDate)` with `+1` day timezone tolerance), but allows editing **any** past date with no lower bound.
- `src/App.tsx` (`persistOwnDayLog`), `src/components/SessionConsole.tsx` (`canEdit = Boolean(currentUser) && !isFuture`), and `src/components/WallMatrix.tsx` (`disabled={!isMe}`) all permit toggling sessions arbitrarily far in the past.

#### Requirements
1. **Backend enforcement (`server/app.ts`):**
   - Enforce a lower date bound on `PUT /api/logs/:dateKey` so users can only modify **today** and **yesterday** (1 day back).
   - Account cleanly for client vs. server timezone differences (e.g., use user's saved timezone from `reminder_preferences` / club timezone or allow a small safe tolerance window consistent with the existing `+1` future tolerance, while strictly blocking 2+ days old in the user's local calendar). Return HTTP `400` (or `403`) with a clear error message such as `"You can only edit logs for today and yesterday."`.
2. **Frontend UX (`SessionConsole`, `WallMatrix`, `MonthlyCalendar`, `HangTimer`, `App.tsx`):**
   - Keep older dates **browsable and inspectable** (read-only), not hidden.
   - In `SessionConsole.tsx`: when `selectedDate < addDays(todayKey, -1)`, set `canEdit = false`, replace the `"Backfill"` tag with a clear `"Locked"` / `"Read-only"` indicator (e.g., `"Locked (>1 day ago)"`), disable individual exercise toggles, `"All AM/PM/Night"` buttons, and stopwatch auto-log.
   - In `WallMatrix.tsx`: disable clicking/toggling tiles for dates older than yesterday on the user's own row, with an explanatory `title`/tooltip.
   - In `MonthlyCalendar.tsx`: hide or update the `"Log this day ↑"` button in the day inspector for locked past dates (e.g., `"View this day ↑"` or omit logging CTA).
   - Guard `persistOwnDayLog` in `src/App.tsx` against dates older than yesterday.

#### Likely Files to Touch
- `server/app.ts`
- `src/App.tsx`
- `src/components/SessionConsole.tsx`
- `src/components/WallMatrix.tsx`
- `src/components/MonthlyCalendar.tsx`
- `src/components/HangTimer.tsx`
- `src/styles/app.css`
- `server/server.test.ts` (plus unit tests for date-window helpers)

#### Acceptance Criteria
- [x] `PUT /api/logs/:dateKey` succeeds for today and yesterday, and rejects 2+ days ago with a 4xx status and clear error message.
- [x] Older dates remain viewable in `SessionConsole` and `MonthlyCalendar`, with editing controls clearly locked/disabled.
- [x] `WallMatrix` prevents toggling any cell older than yesterday even on the signed-in user's row.
- [x] Server and frontend unit tests cover today, yesterday, 2 days ago, and tomorrow.
- [x] `npm test`, `npm run typecheck`, and `npm run build` pass.

---

### IDEA-002: Persist login sessions across deploys
- **Type:** `bugfix`
- **Status:** `done`
- **Size:** S–M
- **Suggested Branch:** `fix/idea-002-persist-login-across-deploys`
- **Depends On:** None
- **PR / Output:** [PR #1](https://github.com/boschmateo/bar-club/pull/1)

#### Original Request
> [17:54, 1/12/2026] Ru ✌🏼: Persist login across deploys

#### Context (Current Codebase)
- Sessions are already stored in SQLite (`sessions` table in `server/db.ts`) with 30-day TTL and hashed cookies (`bar_club_session` in `server/auth.ts`).
- Production deploys run `./deploy/hetzner-deploy.sh`, which runs `git reset --hard origin/main`, `npm ci && npm run build`, copies `deploy/bar-club.service`, and calls `systemctl restart bar-club` behind Caddy (`COOKIE_SECURE=true`, `BAR_CLUB_DB_PATH=/opt/bar-club/data/bar-club.sqlite`).
- Despite SQLite storage, users report getting logged out across deploys/restarts. Known risk areas to audit & harden:
  1. **Sliding cookie expiry never re-sent:** `db.getSessionUser()` extends `sessions.expires_at` in SQLite when `< 20 days` remain, but `server/app.ts` never re-issues `Set-Cookie` to extend the browser/iOS PWA cookie `Max-Age`/`Expires`.
  2. **Graceful SQLite WAL checkpoint on shutdown/restart:** `server/index.ts` calls `db.close()`, and `bar-club.service` restarts immediately — ensure `PRAGMA wal_checkpoint(TRUNCATE)` / clean shutdown and sufficient `TimeoutStopSec` so no uncheckpointed session rows are lost on restart.
  3. **Cookie/proxy/environment drift:** Verify `COOKIE_SECURE` handling (`isSecureRequest`), `SameSite=Lax`, explicit `Expires` alongside `Max-Age`, and whether `fetchBoard()` or service worker (`public/sw.js`) or transient `502` responses during restart cause auth state to drop or redirect to `/login` / `/join`.
  4. **Local/Docker/VPS DB path hygiene:** Ensure `BAR_CLUB_DB_PATH` is resilient across builds/deploys and nothing in `migrate()`, `hetzner-deploy.sh`, or startup clears or invalidates valid sessions.
  5. **iOS Home Screen PWA quirk:** Safari/iOS standalone PWAs can evict cookies or behave inconsistently across reloads/updates; investigate whether cookie renewal on every authenticated response (or periodic cookie refresh) + proper cache headers on `/api/board` resolves it.

#### Requirements
1. Audit the entire auth/session lifecycle across `server/auth.ts`, `server/db.ts`, `server/app.ts`, `server/index.ts`, `deploy/hetzner-deploy.sh`, `deploy/bar-club.service`, `public/sw.js`, and `src/App.tsx` to pinpoint every reason a session can drop across deploys or restarts.
2. Ensure sessions survive full server restarts, rebuilds, and `hetzner-deploy.sh` deployments reliably:
   - Re-issue the refreshed `Set-Cookie` header (with both `Max-Age` and `Expires`) whenever sliding session refresh triggers.
   - Ensure graceful shutdown flushes/checkpoints SQLite WAL cleanly (`PRAGMA wal_checkpoint(TRUNCATE)`) before exit.
   - Ensure transient network/`502`/`503` errors during a deploy restart do **not** clear `currentUser` or bounce a logged-in user to `/login` (preserve UI state / retry cleanly).
   - Ensure `deploy/hetzner-deploy.sh` and `deploy/bar-club.service` never wipe or interfere with `data/bar-club.sqlite*`.
3. Add an automated integration test in `server/server.test.ts` that creates a file-backed SQLite DB, logs a user in, closes the server + DB completely, boots a brand-new `BarClubDb` + `createAppServer` instance against the same file, and asserts the existing session cookie stays authenticated and refreshes properly.

#### Likely Files to Touch
- `server/auth.ts`
- `server/db.ts`
- `server/app.ts`
- `server/index.ts`
- `src/App.tsx`
- `deploy/hetzner-deploy.sh`
- `deploy/bar-club.service`
- `server/server.test.ts`

#### Acceptance Criteria
- [x] Root cause(s) of logout-on-deploy are documented in the PR description.
- [x] Logging in, restarting the Node process / redeploying via `hetzner-deploy.sh`, and reloading the app keeps the user signed in with zero re-login required.
- [x] Sliding session renewal updates both SQLite `expires_at` and the browser cookie via `Set-Cookie`.
- [x] Transient `502`/`503` responses during a deploy restart do not kick a signed-in user to the login screen.
- [x] Automated test verifies session persistence across full DB/server close & restart.
- [x] `npm test`, `npm run typecheck`, and `npm run build` pass.

---

### IDEA-003: Admin workout catalog, logos, weekly increases & min-3 to complete
- **Type:** `feature`
- **Status:** `done`
- **Size:** L
- **Suggested Branch:** `feat/idea-003-admin-workouts-logos-min-three`
- **Depends On:** None (recommended to merge **before** `IDEA-007` and `IDEA-008`)
- **PR / Output:** [PR #2](https://github.com/boschmateo/bar-club/pull/2)

#### Original Request
> [17:57, 1/12/2026] Ru ✌🏼: The admin can define workouts from the ui. From the subset of workouts each time the user needs to do at least three to be marked as done. Each one has its own logo. Weekly increases also need to be configured

#### Context (Current Codebase)
- `server/db.ts` already has an `exercises` table (`id`, `name`, `unit`, `default_baseline`, `weekly_increment`, `icon`, `sort_order`, `active`) and endpoints `POST /api/exercises` and `PATCH /api/exercises/:id`.
- However, key pieces are missing or hardcoded:
  1. **No edit UI for existing workouts:** `AccountSettingsView.tsx` only allows creating a new exercise and toggling Archive/Restore. Admins cannot edit name, default baseline, weekly increment, unit, or icon/logo of existing exercises.
  2. **Only 4 hardcoded icons (`pullup`, `hang`, `pushup`, `generic`):** No icon/logo selector when creating/editing workouts, and `PATCH /api/exercises/:id` does not accept `icon`.
  3. **Completion rule requires ALL active exercises:** `getSlotStatus()` in `src/lib/stats.ts` sets `done: completedCount === totalCount` (100% of active exercises), and `server/push.ts` checks `activeExercises.every(...)`. If an admin adds 5–8 workouts to the catalog, users are forced to do all of them instead of picking at least 3.

#### Requirements
1. **Subset completion threshold (default: at least 3 workouts per session):**
   - Add a club setting `requiredExercisesPerSession` (default `3`, stored in `club_settings`, editable by Admin in Club Rules; effective threshold per session is `Math.min(requiredExercisesPerSession, activeExercises.length)` so clubs with <3 exercises still work).
   - Update `getSlotStatus()` in `src/lib/stats.ts` so `done = completedCount >= requiredCount`, and expose `{ done, completedCount, requiredCount, totalCount }`.
   - Update `server/push.ts` smart-nudge check so a slot counts as already completed once `completedCount >= requiredCount`.
   - Update all progress UI (`SessionConsole`, `MonthlyCalendar`, `WallMatrix`, `SideRail`, `LeaderboardView`, `Header`, `AuthPanel`) to display `completedCount / requiredCount` cleanly (e.g., `2/3`, `3/3` done, and bonus indicator like `4/3` if a member goes above and beyond!).
   - Define clean behavior for the `"All AM/PM/Night"` master toggle when `activeExercises.length > requiredCount`: e.g., when clicking `"Done"` / quick-complete on a slot, either check the user's top/first `requiredCount` exercises (or uncheck all checked exercises when already done), rather than misleadingly claiming all 8 catalog workouts were done — make the button label accurate (e.g., `"Complete 3"` / `"AM Done"`).
2. **Workout logos / icon library & admin management UI:**
   - Expand `ExerciseIconKind` and `src/components/Icons.tsx` with a rich, cohesive set of crisp custom SVG workout logos (at least 12–16 movements, e.g., Pull-up, Dead Hang, Push-up, Dip, Squat, Plank, Lunge, Burpee, Sit-up/Core, Row, Muscle-up, Jump Rope, Run/Cardio, Kettlebell, Stretch/Mobility, Generic Bar) — and optionally allow custom SVG/image icon upload or emoji fallback if clean, while keeping the icon picker fast and visual.
   - Allow admin in `AccountSettingsView.tsx` to **create**, **edit inline** (name, unit `reps`/`seconds`, default starting baseline, weekly increase, logo/icon, sort order), and **archive/restore** any workout.
   - Support updating `icon` (and `sortOrder` if reordering is included) in `PATCH /api/exercises/:id` and `POST /api/exercises`.
   - Render each workout's logo consistently wherever exercises appear (`SessionConsole`, `AuthPanel`, `AccountSettingsView`, `LeaderboardView`, `HangTimer`).
3. **Onboarding & baselines with larger catalogs:**
   - Ensure `AuthPanel.tsx` Step 2 and `AccountSettingsView.tsx` personal baselines stay clean and scrollable/compact when an admin defines 6–10+ workouts.

#### Likely Files to Touch
- `server/db.ts` (migration for `club_settings.required_exercises_per_session`, expanded `icon` validation, `updateExercise` supporting `icon` & `sortOrder`)
- `server/app.ts`
- `server/push.ts`
- `src/types.ts`
- `src/lib/stats.ts`
- `src/lib/api.ts`
- `src/components/Icons.tsx`
- `src/components/AccountSettingsView.tsx`
- `src/components/SessionConsole.tsx`
- `src/components/MonthlyCalendar.tsx`
- `src/components/WallMatrix.tsx`
- `src/components/SideRail.tsx`
- `src/components/LeaderboardView.tsx`
- `src/components/AuthPanel.tsx`
- `src/components/Header.tsx`
- `src/styles/app.css`
- `server/server.test.ts`, `server/push.test.ts`, `src/lib/stats.test.ts`

#### Acceptance Criteria
- [x] Admin can create and edit workouts from the UI: name, unit (reps/seconds), default baseline, weekly increment, and logo/icon.
- [x] Every workout displays its chosen logo consistently in the UI.
- [x] When >3 workouts are active, completing any 3 (or configured `requiredExercisesPerSession`) marks the AM/PM/Night slot as done, updates streaks/calendar/matrix/leaderboard accordingly, and suppresses push nudges for that slot.
- [x] Existing 3 default workouts migrate seamlessly with zero data loss.
- [x] `npm test`, `npm run typecheck`, and `npm run build` pass.

---

### IDEA-004: Team & department pills (pick existing or create new)
- **Type:** `feature`
- **Status:** `todo`
- **Size:** M
- **Suggested Branch:** `feat/idea-004-team-department-pills`
- **Depends On:** None
- **PR / Output:** _TBD_

#### Original Request
> [17:57, 1/12/2026] Ru ✌🏼: Teams need to be pills you can create your own or choose an existing one. Support to have team and department

#### Context (Current Codebase)
- `users` currently has a single free-text column `role TEXT NOT NULL DEFAULT 'Office'`, shown as `"Team / Desk"` in `AuthPanel.tsx` and `AccountSettingsView.tsx`, and rendered as muted plain text in `SideRail`, `WallMatrix`, `LeaderboardView`, and `AccountSettingsView`.
- Because it's free text, coworkers type inconsistent variants (`"Data Eng"`, `"data eng"`, `"Data"`) and cannot distinguish between **Team** (e.g., squad/pod) and **Department** (e.g., Engineering, Product, Design, Ops).

#### Requirements
1. **Schema & non-destructive migration (`server/db.ts`):**
   - Add `team` and `department` support for users (either normalized `teams` + `departments` tables referenced by users, or `team` / `department` columns on `users` plus derived/stored catalogs so existing pills are always queryable and deduplicated case-insensitively).
   - Migrate existing `users.role` values seamlessly into `team` (keeping `role` populated or gracefully mirrored for backwards compatibility in exports/payloads).
   - Return `availableTeams: string[]` and `availableDepartments: string[]` (sorted by popularity/alphabetically) in `GET /api/board` (or dedicated endpoint) so both signup and settings can render existing pills immediately.
   - Accept `team` and `department` in `POST /api/auth/register` and `PATCH /api/auth/profile` (trimming whitespace, enforcing sane max length ~28 chars, reusing canonical casing if an existing team/department matches case-insensitively).
2. **Reusable Pill Picker UI (Signup + Profile Settings):**
   - Build a clean, mobile-friendly pill selector component (e.g., `src/components/TagPillPicker.tsx`) used for both **Team** and **Department** in `AuthPanel.tsx` (Step 1) and `AccountSettingsView.tsx`.
   - Users can tap any existing pill to select it (or tap again / `"None"` to clear optional department/team), OR click **`+ New team` / `+ New department`** (or type & press Enter) to create a new pill inline.
3. **Display across the app:**
   - Render Team and Department as compact, visually distinct pills (matching the design tokens in `src/styles/tokens.css` & `app.css`) in `AccountSettingsView` roster, `LeaderboardView`, `WallMatrix`, `SideRail`, and `AuthPanel` badge preview.
   - Keep rows compact on mobile screens (no wrapping overflow).
   - Optional nice-to-have if clean: allow filtering `LeaderboardView` or `WallMatrix` by Department or Team pill.

#### Likely Files to Touch
- `server/db.ts`
- `server/app.ts`
- `src/types.ts`
- `src/lib/api.ts`
- `src/components/TagPillPicker.tsx` (new)
- `src/components/AuthPanel.tsx`
- `src/components/AccountSettingsView.tsx`
- `src/components/SideRail.tsx`
- `src/components/WallMatrix.tsx`
- `src/components/LeaderboardView.tsx`
- `src/styles/app.css`
- `server/server.test.ts`

#### Acceptance Criteria
- [ ] Users can select an existing Team pill or create a new one, and select an existing Department pill or create a new one, during both registration and profile editing.
- [ ] Case-insensitive duplicates (e.g. `"engineering"` vs `"Engineering"`) reuse the existing pill cleanly.
- [ ] Existing users' `role` data migrates smoothly without data loss.
- [ ] Team and Department pills render cleanly on desktop and mobile across Board, Matrix, Leaderboard, and Account views.
- [ ] `npm test`, `npm run typecheck`, and `npm run build` pass.

---

### IDEA-005: How can we improve avatars?
- **Type:** `exploration`
- **Status:** `todo`
- **Size:** S
- **Suggested Output:** `docs/explorations/avatars.md` (PR) or thread report — **exploration only, no production feature code**
- **Depends On:** None
- **PR / Output:** _TBD_

#### Original Request
> [17:59, 1/12/2026] Ru ✌🏼: How can we improve avatars?

#### Context (Current Codebase)
- Currently every member avatar is a solid colored circle (`.avatar-dot`) using 1 of 8 hex colors from `MEMBER_PALETTE` with 1–2 uppercase initials (`getInitials()` in `src/lib/stats.ts`).
- Rendered across `Header`, `SideRail`, `MonthlyCalendar` (day inspector), `WallMatrix`, `LeaderboardView`, `AccountSettingsView`, and `AuthPanel`.
- Production runs on a single Hetzner VPS (`256M` systemd `MemoryMax`, local SQLite + daily SQLite backup script `/opt/bar-club/backups/`, zero external cloud storage/S3).

#### Exploration Questions to Answer
1. **Option landscape** — Compare at least 4 concrete directions tailored to SPBarOffice's office-athletic aesthetic and lightweight stack:
   - **A. Photo upload (camera / gallery):** Client-side square crop + resize to tiny WebP/JPEG (e.g., 128×128 / 256×256, <20 KB) stored as BLOB in SQLite (automatically included in daily SQLite backups!) vs. disk under `/opt/bar-club/data/avatars/`.
   - **B. Expressive built-in presets:** Curated emoji / athletic mascot / DiceBear-style deterministic SVG portraits + richer color/gradient palettes (zero upload friction, fun for coworkers who don't want their photo up).
   - **C. Status & progression rings (synergy with streaks & `IDEA-008` badges):** Active streak flame ring, 3/3 today halo, pinned badge corner overlay.
   - **D. Hybrid (Recommended candidate):** Upgraded presets/initials + optional photo upload + subtle streak/status ring.
2. **Operational & UX tradeoffs:**
   - Storage size, SQLite WAL/backup impact, HTTP caching (`ETag` / immutable avatar URL vs. bloating `/api/board` JSON payload!).
   - iPhone PWA camera/photo-picker UX (`<input type="file" accept="image/*">`), EXIF orientation, privacy/fallback behavior.
3. **Deliverable:**
   - Comparison table (UX delight, adoption friction, engineering effort, infra/memory footprint).
   - Clear **recommended V1 + V2 spec** ready to copy into `ideas.md` as a one-shot `feature` item.

#### Acceptance Criteria
- [ ] Evaluates concrete options grounded in SPBarOffice's bare-Node/SQLite/PWA constraints.
- [ ] Addresses payload size (keeping `/api/board` fast) and backup/deploy persistence.
- [ ] Ends with a clear, actionable recommendation ready for human sign-off.
- [ ] Does **not** modify production app code.

---

### IDEA-006: Local on-device camera AI rep detection
- **Type:** `exploration`
- **Status:** `done`
- **Size:** M
- **Suggested Output:** `docs/explorations/local-camera-ai-detection.md` (PR) or thread report — **exploration only, no production code**
- **Depends On:** None
- **PR / Output:** [docs/explorations/local-camera-ai-detection.md](docs/explorations/local-camera-ai-detection.md) · [PR #3](https://github.com/boschmateo/bar-club/pull/3) (Verdict: **Conditional Go** — Dead Hang + Pull-up PoC with MediaPipe Pose Landmarker Lite)

#### Original Request
> [18:06, 1/12/2026] Ru ✌🏼: Exploration only: Local ai detection with the camera. Cheap model that runs locally? Server side might become to expensive

#### Context
- Users want to explore automatic workout detection / rep counting / hang timing using the device camera (phone propped near the office pull-up bar or laptop webcam) running **100% locally in the browser** so server compute/API costs stay $0 and raw video never leaves the device.
- Target runtime: Mobile browsers (**iOS Safari / iPhone Home Screen PWA** + Android Chrome) and desktop browsers, served from SPBarOffice's Vite/React frontend.

#### Exploration Questions to Answer
1. **Model & runtime comparison (client-side only, $0 inference cost):**
   - **MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`)** — Lite vs. Full vs. Heavy (model size, WASM/WebGL speed on iPhone Safari, 33 keypoints, license).
   - **MoveNet (Lightning / Thunder)** via TensorFlow.js or ONNX Runtime Web (17 keypoints, latency, bundle size).
   - **YOLO11n-pose / YOLOv8n-pose** via ONNX Runtime Web / WebGPU (accuracy vs. iOS WebGPU availability & memory).
   - **Small local VLMs (e.g., SmolVLM / Moondream / Transformers.js WebGPU)** — explicitly assess whether local VLMs are practical or way too heavy/slow for real-time rep counting on mobile Safari compared to pose-keypoint + state-machine heuristics.
2. **Exercise-specific detection feasibility:**
   - **Pull-ups:** Tracking wrist/shoulder/nose-or-chin vertical position + elbow flexion hysteresis; handling occluded bars, partial framing, kipping/false positives.
   - **Dead hang:** Detecting wrists above head + low movement variance to auto-start/stop the `HangTimer` stopwatch!
   - **Push-ups:** Side vs. front camera angles, shoulder/elbow/wrist angle thresholds.
   - **Extensibility:** Can generic pose-rule templates cover custom admin-defined workouts (`IDEA-003`), or should AI camera mode only support a curated subset of built-in movements?
3. **Browser, iOS PWA & Office Real-World Constraints:**
   - `navigator.mediaDevices.getUserMedia` in iOS standalone PWA mode, battery/thermal impact, model caching in Service Worker / Cache API, bundle size impact (lazy-loading only when Camera Mode is opened).
   - Office privacy UX (zero frames uploaded, clear "On-device only" indicator, handling coworkers walking behind the user).
4. **Deliverable:**
   - Technical feasibility matrix + clear **Go / No-Go** verdict.
   - Concrete **MVP Proof-of-Concept scope** (e.g., starting with Dead Hang auto-timer + Pull-up rep counter using MediaPipe Pose Landmarker Lite) with estimated effort and risks.

#### Acceptance Criteria
- [x] Compares at least 3 client-side inference options with real bundle sizes, iOS Safari compatibility, FPS/latency expectations, and licenses.
- [x] Evaluates pull-ups, dead hang, push-ups, and custom-workout extensibility.
- [x] Includes privacy, iOS PWA camera constraints, and office-environment failure modes.
- [x] Provides a clear Go/No-Go and recommended PoC architecture without modifying production code.

---

### IDEA-007: Earned weekly progression & option to hold previous numbers
- **Type:** `feature`
- **Status:** `done`
- **Size:** L
- **Suggested Branch:** `feat/idea-007-earned-progression-and-hold`
- **Depends On:** `IDEA-003` (recommended — both touch target/completion logic in `server/db.ts`, `src/lib/stats.ts`, `SessionConsole.tsx`, `AccountSettingsView.tsx`, and `server/push.ts`)
- **PR / Output:** [PR #5](https://github.com/boschmateo/bar-club/pull/5)

#### Original Request
> [18:09, 1/12/2026] Ru ✌🏼: Im concerned about progress. Maybe if a person doesn’t do X succesfull that week it doesnt move up. Also it can select staying with the numbers done in the last time if he isn’t progressing properly and can’t keep up with the progression.

#### Context (Current Codebase)
- Currently `computeTargetForDate()` (`server/db.ts`) and `getUserExerciseTarget()` (`src/lib/stats.ts`) compute targets purely from elapsed calendar weeks since `startedAt`:
  ```ts
  baseline + getWeeksElapsed(startedAt, dateKey) * exercise.weeklyIncrement
  ```
- This means targets climb blindly every Monday even if a user missed the entire week, was ill/on PTO, or barely completed 1–2 sessions — leading to discouraging, unreachable numbers.
- Users also have no way to hold/repeat their last completed numbers without manually editing their Week-1 baseline.

#### Requirements
1. **Earned (performance-gated) weekly progression:**
   - Add an admin-configurable club rule in `club_settings` for **Weekly Level-Up Requirement** — e.g., `weeklyProgressionMinDays` (default e.g. `3` qualifying days or `weeklyProgressionMinSessions`, e.g., `6`–`9` completed sessions per week; clearly labeled in Admin Club Rules with sensible presets/input).
   - At each Monday boundary (or when evaluating a week's target):
     - A user only advances by `+weeklyIncrement` if they met the prior week's threshold (and did **not** opt to hold/freeze).
     - If they missed the threshold, their target **stays at the previous week's level** (no runaway climb while sick/away/struggling).
2. **User-controlled "Stay at Last Numbers" (Hold / Repeat Pace):**
   - Let any user toggle **"Hold current numbers"** (or **"Stay at last week's numbers"**) — either globally for their account or per exercise (prefer per-exercise with an easy one-tap global hold or per-exercise toggle, plus a quick action in `SessionConsole` / `AccountSettingsView` when a new week bumps their targets, e.g., `"Too tough this week? Stay at last week's numbers"`).
   - When a user chooses to stay with their last completed numbers (or pauses progression), their active target immediately uses the previous level / last logged target and stops auto-advancing until they resume progression.
3. **Single source of truth for server & client target computation:**
   - Ensure `server/db.ts`, `server/push.ts`, and `src/lib/stats.ts` compute **identical** targets for every `(user, exercise, dateKey)`.
   - Strongly prefer storing explicit progression state in SQLite (e.g., `user_exercise_targets` storing `current_level` / `hold_progression` / `last_evaluated_week` or `user_weekly_targets` table) or passing deterministic evaluation results cleanly via `/api/board` so historical weeks stay stable and editing a rule doesn't unexpectedly rewrite past months.
   - Preserve existing historical `exercise_logs.target_value` snapshots untouched.
4. **Clear UI communication:**
   - Show current week's progression status in `SessionConsole.tsx` (e.g., `"3/4 days toward Monday level-up"`, `"Holding at last week's pace"`, or `"Leveled up this week!"`).
   - Update onboarding copy in `AuthPanel.tsx` so the 4-week preview accurately describes earned Monday progression (e.g., *"Steps up on Mondays once you hit your weekly goal — or hold anytime"*).
   - Add hold/resume controls in `AccountSettingsView.tsx` (and quick hold/step-back option in `SessionConsole.tsx`).

#### Likely Files to Touch
- `server/db.ts`
- `server/app.ts`
- `server/push.ts`
- `src/types.ts`
- `src/lib/stats.ts`
- `src/lib/api.ts`
- `src/lib/onboarding.ts`
- `src/components/SessionConsole.tsx`
- `src/components/AccountSettingsView.tsx`
- `src/components/AuthPanel.tsx`
- `src/components/LeaderboardView.tsx`
- `src/styles/app.css`
- `server/server.test.ts`, `src/lib/stats.test.ts`

#### Acceptance Criteria
- [x] Admin can configure the weekly success threshold (`X` successful days/sessions per week) required to advance on Monday.
- [x] A user who hits the threshold advances by `+weeklyIncrement` the following Monday; a user who falls short stays at the same target.
- [x] A user can choose to stay at their previous/last completed numbers (hold progression) and resume progression anytime.
- [x] Server (`PUT /api/logs`, `PushService`) and client (`SessionConsole`, `HangTimer`, `AccountSettingsView`) always agree on the exact target number.
- [x] Existing users' historical logs and current baselines migrate safely without losing data or jumping unexpectedly.
- [x] Thorough unit & API tests cover qualifying weeks, missed weeks, hold/resume, and Monday rollovers.
- [x] `npm test`, `npm run typecheck`, and `npm run build` pass.

---

### IDEA-008: Unlockable & collectible badges
- **Type:** `feature`
- **Status:** `in-review`
- **Size:** L
- **Suggested Branch:** `feat/idea-008-collectible-badges`
- **Depends On:** `IDEA-003` (done), `IDEA-007` (done)
- **PR / Output:** [docs/badges-design-guide.md](docs/badges-design-guide.md)

#### Original Request
> [18:09, 1/12/2026] Ru ✌🏼: Badges that people unlock and that can collect them.

#### Context (Current Codebase)
- `LeaderboardView.tsx` currently shows only 4 transient leader highlight cards (Longest Active Streak, Morning Machine, Afternoon Closer, Night Finisher) and a 90-day heatmap.
- There is no persistent achievement system, badge catalog, unlock history, or trophy collection view.

#### Requirements
1. **Curated Badge Catalog (distinct categories & tiers):**
   - Define a clean, declarative badge registry (shared or mirrored across server/client) with custom SVG emblems, titles, descriptions, tiers (`bronze` / `silver` / `gold` / `special`), and progress calculation:
     - **First Steps:** First Set Logged, First 3/3 Daily Sweep, First Full Workweek (5/5).
     - **Streaks:** 3-Day Spark, 5-Day Workweek, 10-Day Rhythm, 20-Day Iron Month, 50-Day Legend.
     - **Slot Mastery:** Early Bird (10 / 50 AM sets), Afternoon Closer (10 / 50 PM sets), Night Owl (10 / 50 Night sets), Weekend Warrior (5 weekend sessions).
     - **Volume & Milestones:** 10 / 50 / 100 / 250 Total Completed Sessions; exercise volume milestones (e.g., 100 / 500 / 1,000 total reps, 10 min / 1 hr total timed holds — dynamic/unit-based so they work with admin-defined workouts too!).
     - **Consistency / Grit:** Perfect Week (15/15 sets Mon–Fri), Comeback (return after a broken streak and log 3 days in a row).
2. **Persistence & Backfill (`server/db.ts`):**
   - Add `user_badges (user_id, badge_id, unlocked_at, PRIMARY KEY (user_id, badge_id))` table in SQLite.
   - Evaluate and persist newly unlocked badges whenever a user logs/updates a day (`PUT /api/logs/:dateKey`), returning `newlyUnlockedBadges` in the response so the UI can celebrate immediately!
   - Once unlocked, badges stay permanently collected even if streaks later reset.
   - On migration/startup, evaluate historical logs once to backfill earned badges for existing members.
   - Include each member's unlocked badges (and optional `pinnedBadgeId` or top 3 showcase badges) in `GET /api/board`.
3. **Collection & Showcase UI:**
   - **Trophy Case / Badge Shelf:** Accessible from `AccountSettingsView` (or a dedicated modal/drawer when tapping any teammate's profile/badges) displaying:
     - Unlocked badges in full color with unlock date.
     - Locked badges visually muted/silhouetted with live progress bars (e.g., `6 / 10 AM sets`).
     - Option to **pin a favorite badge** next to your name/avatar.
   - **Celebration Toast:** Show a crisp unlock toast (with haptic cue) when logging a session unlocks one or more new badges.
   - **Social visibility:** Display badge count and/or pinned badge chip cleanly on `LeaderboardView` and `SideRail` without cluttering mobile cards.

#### Likely Files to Touch
- `server/badges.ts` (new — badge definitions, progress & unlock evaluator)
- `server/db.ts` (migration for `user_badges`, optional `pinned_badge_id`, backfill)
- `server/app.ts`
- `src/types.ts`
- `src/components/BadgeArt.tsx` / `src/components/BadgeShelf.tsx` (new)
- `src/App.tsx` (unlock celebration toast)
- `src/components/AccountSettingsView.tsx`
- `src/components/LeaderboardView.tsx`
- `src/components/SideRail.tsx`
- `src/styles/app.css`
- `server/server.test.ts` (badge unlock, persistence, and backfill tests)

#### Acceptance Criteria
- [x] Logging sessions evaluates and permanently unlocks earned badges in SQLite, returning newly unlocked badges for immediate toast feedback.
- [x] Existing members' historical logs are automatically backfilled with earned badges on migration.
- [x] Users can view their full badge collection (unlocked + locked with live progress) and inspect teammates' collected badges.
- [x] Badge artwork is custom, crisp, and fits SPBarOffice's visual system on desktop and mobile.
- [x] `npm test`, `npm run typecheck`, and `npm run build` pass.

---

### IDEA-009: Search for cheap domains for `spbaroffice`
- **Type:** `research`
- **Status:** `todo`
- **Size:** XS
- **Suggested Output:** Thread report or `docs/research/domains-spbaroffice.md` — **research only, no production code changes**
- **Depends On:** None
- **PR / Output:** _TBD_

#### Original Request
> [18:10, 1/12/2026] Ru ✌🏼: Search for cheap domains for spbaroffice. Ideally with the same name.

#### Context (Current Codebase)
- Currently hosted at `https://spbaroffice.2-29-16-182.sslip.io` on Hetzner (`2.29.16.182`) with automatic HTTPS via Caddy (`deploy/Caddyfile.example`) and Web Push VAPID subject in `server/push.ts` (`DEFAULT_VAPID_SUBJECT`).

#### Research Scope
1. **Check live availability & real pricing** (both **Year 1** and **Annual Renewal**, plus 3-year total cost to flag renewal traps) for exact-match `spbaroffice` across TLDs:
   - Priority TLDs: `.com`, `.app`, `.club`, `.fit`, `.org`, `.net`, `.io`, `.dev`, `.co`, `.es`, `.eu`, `.xyz`, `.site`, `.online`, `.bar` (if relevant/affordable).
   - If `spbaroffice.com` is unavailable or expensive, include 3–5 close short alternatives (e.g. `spbar.club`, `spbar.office`, `spbar.fit`, `getspbaroffice.com`, `spbaroffice.club`).
2. **Compare reputable low-cost registrars:**
   - **Cloudflare Registrar** (at-cost wholesale pricing, free WHOIS privacy, zero renewal markup)
   - **Porkbun** (low prices, free privacy, great DNS)
   - **Spaceship / Namecheap** (watch year-2 renewals)
   - **Hetzner** (convenient since VPS is already on Hetzner)
3. **Include a concise Cutover Checklist** for when the user buys the chosen domain:
   - Point DNS `A` record (`@` and optional `www`) to `2.29.16.182`.
   - Swap hostname in `/etc/caddy/Caddyfile` (and `deploy/Caddyfile.example`), keeping a permanent `301` redirect from `spbaroffice.2-29-16-182.sslip.io` -> new domain.
   - Update `DEFAULT_VAPID_SUBJECT` / `VAPID_SUBJECT` in `server/push.ts`.
   - Note user-facing impact of origin change: cookies won't transfer across domains (1-time re-login), iPhone Home Screen PWA should be re-added on the new domain, and Web Push subscriptions will need re-enabling on the new origin.

#### Acceptance Criteria
- [ ] Verified live availability and Year-1 + Renewal + 3-Year pricing table across top registrars for `spbaroffice.*`.
- [ ] Highlights the top 2–3 best value picks (cheapest overall vs. cleanest TLD like `.com`/`.club`/`.app`).
- [ ] Includes the exact Hetzner + Caddy + Web Push cutover steps.
- [ ] No production code changes made.

---

### IDEA-010: Live BeReal-style daily time blocks (lock past & upcoming slots)
- **Type:** `feature`
- **Status:** `done`
- **Size:** M–L
- **Suggested Branch:** `feat/idea-010-live-time-blocks`
- **Depends On:** None (supersedes `IDEA-001`'s 1-day backfill window)
- **PR / Output:** [PR #4](https://github.com/boschmateo/bar-club/pull/4)

#### Original Request
> [19:20, 1/12/2026] Ru: New idea. I want to instead of being able to change up to yesterday's data this works kind of a bereal. We set three blocks in the day and you must complete each before the time finishes. You can only set the exercises in your current time. Once it passes that's it.

#### Context (Current Codebase)
- Currently (`IDEA-001` in PR #1), `server/app.ts` (`PUT /api/logs/:dateKey`) and `src/lib/dates.ts` (`MAX_BACKFILL_DAYS = 1`, `isEditableDate`) allow editing **today and yesterday**, and within an editable day users can freely check/uncheck **any** of the three slots (`am`, `pm`, `night`) regardless of current time.
- `db.replaceUserDayLog()` in `server/db.ts` currently deletes and re-inserts all 3 slots (`am`, `pm`, `night`) for `dateKey` in one write.
- `club_settings` does not yet define start/end time windows for the 3 daily blocks (`am`, `pm`, `night`), nor a club-wide timezone for evaluating deadlines.

#### Requirements
1. **Configurable 3 daily time blocks (`server/db.ts`, `server/app.ts`, `AccountSettingsView.tsx`):**
   - Add time-block configuration to `club_settings` via idempotent, non-destructive SQLite migration:
     - `am_start`, `am_end` (sensible default e.g. `06:00` – `13:00`)
     - `pm_start`, `pm_end` (sensible default e.g. `13:00` – `19:00`)
     - `night_start`, `night_end` (sensible default e.g. `19:00` – `24:00` / `23:59`)
     - Optional `club_timezone` (default `Europe/Madrid`) or clearly defined timezone rule so deadlines are consistent and tamper-resistant.
   - Expose these `sessionWindows` in `GET /api/board` (`settings.sessionWindows` + `serverNow` ISO timestamp or offset if helpful to prevent client clock drift) and allow the **Club Admin** to edit all 3 block ranges in `AccountSettingsView` -> Club Rules.
   - Validate in backend & UI that each block has `start < end`, blocks are strictly ordered without overlap (`amStart < amEnd <= pmStart < pmEnd <= nightStart < nightEnd`), and optional gaps between blocks are supported (e.g. `08:00–12:00`, `13:00–18:00`, `19:00–23:30`).
2. **Strict slot-level backend enforcement (`server/app.ts`, `server/db.ts`):**
   - Replace the 1-day backfill window: **only `todayKey` is editable** (yesterday and all earlier dates are permanently read-only; future dates remain rejected).
   - Within `todayKey`, **only the currently active time block** (`am`, `pm`, or `night` whose `[start, end)` window contains the current time) may be modified:
     - If no block is currently open (e.g. before AM opens or in a gap between blocks), reject edits with HTTP `400`/`403` and a clear message (e.g., `"Morning AM opens at 06:00."` or `"No workout window is currently open."`).
     - If a request attempts to modify a **closed past block** or a **not-yet-open upcoming block**, reject with a clear error message (e.g., `"Morning AM closed at 13:00 and can no longer be changed."` / `"Night opens at 19:00."`).
   - **Preserve closed slots safely:** Either add a slot-scoped method/endpoint (`replaceUserSlotLog(user, dateKey, slot, checks)` / `PUT /api/logs/:dateKey/:slot`) OR validate per-slot diffs in `PUT /api/logs/:dateKey` so modifying the currently open block **never** overwrites or clears already-saved exercises from earlier closed blocks today!
   - **Anti-spoofing timezone check:** Evaluate block open/closed status using the club's configured timezone (or the user's persisted `reminder_preferences.timezone`, falling back to `Europe/Madrid`) rather than blindly trusting an arbitrary per-request `X-Timezone` header.
3. **Live "BeReal" countdown & lock UX (`SessionConsole`, `HangTimer`, `WallMatrix`, `MonthlyCalendar`, `App.tsx`):**
   - **Shared time-window helper (`src/lib/dates.ts`):** Compute per-slot state (`'closed' | 'open' | 'upcoming'`) and remaining milliseconds until the active block closes (or until the next block opens).
   - **`SessionConsole.tsx`:**
     - Add a lightweight ticking clock so the countdown updates live and automatically locks/opens blocks at exact window boundaries without requiring a page refresh.
     - Visually spotlight the **currently active block** with a live countdown pill (e.g. `Live · 2h 14m left`, shifting to urgent accent styling in the final 30 minutes like `14m 22s left`).
     - Clearly mark **past blocks today** as locked (`Locked ✓` if done, `Missed` / `Closed at 13:00` if incomplete) with lock icon and disabled controls.
     - Clearly mark **upcoming blocks today** as `Opens at 19:00` (with countdown if next) with disabled controls.
     - When inspecting any past date (`selectedDate < todayKey`), show read-only history with no backfill CTA.
     - On mobile, auto-focus the currently active block tab (or next upcoming block if between windows).
   - **`HangTimer.tsx`:** Lock the stopwatch's target period to the **currently active block** (removing/disabling switching to closed or upcoming periods); disable auto-log when no block is active or when viewing another day.
   - **`WallMatrix.tsx`:** On the signed-in user's row, **only today's currently open block slice** is clickable; all past dates, closed blocks, and upcoming blocks are disabled with explanatory tooltips (`"Morning AM closed at 13:00"`, `"Night opens at 19:00"`).
   - **`MonthlyCalendar.tsx`:** Update the day inspector CTA so `"Log now ↑"` only appears when inspecting today while a block is open (otherwise read-only view).
4. **Web Push Reminders alignment (`server/push.ts`, `RemindersCard.tsx`):**
   - Mention block closing time in reminder notifications when relevant (e.g., `"Morning AM closes at 13:00 — hit the bar: …"`).
   - In `RemindersCard.tsx`, display each block's configured time window alongside the user's reminder time (and show a gentle warning if a user sets a reminder time outside that block's open window).

#### Edge Cases & Notes
- Handle `24:00` / end-of-day cleanly (e.g. `23:59` inclusive or `24:00` = `1440` minutes since midnight) so Night doesn't weirdly lock at `23:59:00` instead of midnight.
- If a user is mid-session when the clock crosses the deadline (e.g. checking an exercise 10 seconds after `13:00`), backend rejects cleanly and frontend refreshes/locks the card with a clear toast (`"Morning AM window just closed."`) rather than showing stale optimistic state.
- Make sure `src/App.tsx` also updates `todayKey` if the app stays open past midnight (or re-evaluates on focus/timer tick) so yesterday locks immediately at `00:00`.

#### Likely Files to Touch
- `server/db.ts` (migration for `club_settings` time blocks + `replaceUserSlotLog` / slot-safe persistence)
- `server/app.ts` (strict today + active-slot validation, admin settings update for blocks)
- `server/push.ts` (closing-time reminder copy)
- `src/types.ts`
- `src/lib/dates.ts` (slot window evaluation & countdown helpers)
- `src/lib/api.ts`
- `src/App.tsx`
- `src/components/SessionConsole.tsx`
- `src/components/HangTimer.tsx`
- `src/components/WallMatrix.tsx`
- `src/components/MonthlyCalendar.tsx`
- `src/components/AccountSettingsView.tsx`
- `src/components/RemindersCard.tsx`
- `src/styles/app.css`
- `server/server.test.ts`, `server/push.test.ts`, `src/lib/dates.test.ts` (new or existing tests)

#### Acceptance Criteria
- [x] Admin can configure the start and end times of the 3 daily blocks (AM, PM, Night) in Club Rules with validation against overlaps/invalid ranges.
- [x] Backend rejects logging/editing any past date (including yesterday), any future date, any already-closed block today, and any upcoming block today — while never wiping previously saved closed blocks when updating the active block.
- [x] `SessionConsole` shows a live ticking countdown on the currently active block, automatically transitions at block boundaries, and locks closed/upcoming blocks cleanly.
- [x] `WallMatrix` and `HangTimer` only allow logging to today's currently active block.
- [x] Existing logs, streaks, and `club_settings` migrate cleanly with zero data loss.
- [x] Unit & API tests cover inside-window edits, closed-block rejection, upcoming-block rejection, yesterday rejection, between-block gaps, and midnight (`24:00`) boundaries.
- [x] `npm test`, `npm run typecheck`, and `npm run build` pass.
