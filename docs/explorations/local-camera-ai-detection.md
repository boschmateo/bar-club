# IDEA-006: Local On-Device Camera AI Rep & Workout Detection — Feasibility Report

- **Date:** 2026-12-01
- **Backlog Item:** [`IDEA-006`](../../ideas.md#idea-006-local-on-device-camera-ai-rep-detection)
- **Scope:** Exploration only (no production code changes)
- **Grounded Against:** [`src/components/HangTimer.tsx`](../../src/components/HangTimer.tsx), [`src/components/SessionConsole.tsx`](../../src/components/SessionConsole.tsx), [`src/lib/audio.ts`](../../src/lib/audio.ts), [`src/types.ts`](../../src/types.ts), [`public/manifest.webmanifest`](../../public/manifest.webmanifest), [`public/sw.js`](../../public/sw.js), [`server/app.ts`](../../server/app.ts), [`deploy/bar-club.service`](../../deploy/bar-club.service), and [`deploy/Caddyfile.example`](../../deploy/Caddyfile.example).

---

## Executive Summary & Verdict

### Verdict: **CONDITIONAL GO** (Start with a time-boxed iPhone PoC for Dead Hang + Pull-ups)

Running real-time workout detection **100% locally in the browser at $0 server cost** is **technically feasible** on iPhone Safari (including Home Screen standalone PWAs) and laptops using **MediaPipe Pose Landmarker Lite (`@mediapipe/tasks-vision`) + lightweight deterministic state-machine heuristics**.

However, it is a **Conditional Go** rather than an unconditional green light for three practical reasons:

1. **Product friction vs. a 0.5-second tap:** SPBarOffice is a lightweight office habit tracker (~`336 KB` JS + `73 KB` CSS). Manual logging takes one tap. Camera Mode only wins daily adoption where it **removes** physical friction — specifically **hands-free Dead Hang auto-timing** (no more tapping Start and sprinting to grab the bar) and **hands-free Pull-up rep counting** from the same propped phone position.
2. **Real-world bar geometry & office environment:** Steep upward phone tilt near a doorway/wall bar, rear-facing pull-ups (occluding face landmarks), backlighting, and coworkers walking past are the real failure modes — not raw model speed.
3. **iOS Home Screen PWA camera quirk:** WebKit still does **not** persist `getUserMedia` camera permission across cold launches of a Home Screen web app (active WebKit Bugs `#280394` / `#327237`, reproduced through iOS 26.6.2). Users will tap *"Allow"* once per cold app launch when entering Camera Mode.

**Bottom line:** Worth building a **2–3 day isolated PoC** targeting **Dead Hang auto-timer + Pull-ups** and validating it on a real iPhone at the actual office pull-up bar before investing in broader exercise coverage or production polish. **Local VLMs (SmolVLM / Moondream) are a hard No-Go** for real-time mobile rep counting.

---

## 1. On-Device Model & Runtime Comparison ($0 Server Cost)

All options below run fully client-side with zero frames leaving the device.

### A. MediaPipe Pose Landmarker (`@mediapipe/tasks-vision`) — **Recommended**

- **Status & License:** Actively maintained by Google AI Edge (`@mediapipe/tasks-vision` `v1.2.3` as of late 2026). Both the Web SDK and the versioned `.task` pose models are **Apache-2.0** (confirmed for self-hosting/redistribution in `google-ai-edge/mediapipe#6306`).
  - *Privacy note:* Google disclosed plans in mid-2026 to add aggregated API-usage telemetry (never video/input data) in newer Web SDK builds; self-hosting or pinning/CSP-blocking outbound telemetry keeps network activity strictly zero.
- **Model Variants & Payload:**
  - Runtime (lazy-loaded): ~`155 KB` JS wrapper + `vision_wasm_internal.wasm` (`~8.5–11.8 MB` uncompressed; roughly half over Caddy `zstd`/`gzip`).
  - **`pose_landmarker_lite.task`:** **5.5 MiB** (`5.78 MB`), 87.0% PDJ accuracy — best speed/battery tradeoff for live iPhone tracking.
  - **`pose_landmarker_full.task`:** **9.0 MiB** (`9.40 MB`), 91.8% PDJ accuracy — meaningful occlusion/accuracy jump, ~1.5–2× slower than Lite; viable on newer iPhones (iPhone 14+) and laptops, worth A/B testing in the PoC.
  - **`pose_landmarker_heavy.task`:** **29.2 MiB** (`30.66 MB`), 94.2% PDJ accuracy — desktop-only; too slow and heavy for iPhone Safari.
- **Keypoints & Biomechanics Edge:** Outputs **33 2D landmarks + 3D metric `worldLandmarks` (in meters)** with per-point `visibility` and `presence` scores. Crucially, unlike 17-point COCO models, MediaPipe includes **`mouth_left` / `mouth_right`** (ideal for chin-over-bar proximity) and **hand/index/pinky landmarks** (more stable grip tracking than wrists alone).
- **iOS Safari Performance & Quirks:**
  - Uses `delegate: "GPU"` (WebGL) with automatic fallback to `"CPU"` (WASM SIMD).
  - Expect **~15–30 FPS** on modern iPhones with Lite + GPU (dropping toward **~10–15 FPS** if thermally warmed or on CPU fallback — still plenty for rep counting when throttled to 12–15 FPS).
  - *Known iOS WebKit workaround (`mediapipe#4499`):* Explicitly pass a hidden `<canvas>` element in `PoseLandmarker.createFromOptions({ ..., canvas })` to avoid `emscripten_webgl_create_context` failures on iOS WebKit, and keep a `"CPU"` delegate fallback.

### B. MoveNet (Lightning / Thunder) via TensorFlow.js or ONNX Runtime Web — **Runner-Up, Aging Ecosystem**

- **Status & License:** **Apache-2.0**, 17 COCO 2D keypoints (no 3D, no mouth or hand points).
  - **Major maintenance red flag:** `@tensorflow-models/pose-detection` (`v2.1.3`) has **not been updated since October 2023**.
- **Size & Runtime Weight:**
  - Model weights: **~4.8 MB** (SinglePose Lightning FP16), **~12.6 MB** (SinglePose Thunder FP16).
  - TF.js runtime (`@tensorflow/tfjs-core` + `tfjs-converter` + `tfjs-backend-webgl` + `pose-detection`): **~3.3 MB** raw (~`250–550 KB` gzipped depending on tree-shaking), or `~25 MB` WASM if run via ONNX Runtime Web (defeating the lightweight advantage).
- **iOS Safari Stability:**
  - Very fast on WebGL (**~25–50 FPS** Lightning on iPhone WebGL; ~15–25 FPS Thunder).
  - *Gotchas:* Default TF Hub / Kaggle model URLs have suffered recurring CORS/fetch outages (`tensorflow/tfjs#8234`), requiring self-hosting; TF.js WebGL requires disciplined `tf.tidy()` / tensor disposal to avoid GPU memory leaks on iOS Safari; single-pose models don't give multi-person filtering without switching to MultiPose Lightning (lower accuracy).
- **Verdict:** No compelling reason to choose an unmaintained 2023 wrapper with 17 2D keypoints over actively maintained MediaPipe (33 2D+3D landmarks).

### C. YOLO11n-pose / YOLOv8n-pose via ONNX Runtime Web / WebGPU — **Poor Fit for SPBarOffice**

- **License Dealbreaker:** Ultralytics YOLO11 / YOLOv8 models and SDKs are **AGPL-3.0** (commercial/proprietary use requires an Ultralytics Enterprise license). Unnecessary legal baggage when MediaPipe is Apache-2.0.
- **Size & Complexity:**
  - Model weights: **~11.8 MB** (`yolo11n-pose` FP32 640×640, ~6 MB FP16) / **~13 MB** (`yolov8n-pose`).
  - Runtime: `onnxruntime-web` WASM bundle is **~25 MB** on first load (~37 MB total before caching).
  - Requires custom canvas letterboxing + tensor conversion + **Non-Max Suppression (NMS)** post-processing in JS/WASM (or adding `@ultralytics/inference` Rust/WASM).
- **iOS Safari WebGPU Reality (2026):**
  - Apple shipped **WebGPU in Safari 26 / iOS 26 (Sep 2025)**, which helps future web ML — **however**, ONNX Runtime Web's WebGPU execution provider still has uneven iOS Safari maturity, iOS 26 WebKit has had WebGPU GPU-process memory leaks (e.g., WebKit Bug `#303203`), and users on iOS 18 or older fall back to **single-threaded WASM CPU** (SPBarOffice does not set `COOP`/`COEP` headers for `SharedArrayBuffer` threads).
  - On single-threaded WASM CPU on iPhone, default `640×640` drops to **single-digit FPS (2–6 FPS)**; re-exporting at `192×192` reaches ~25 FPS but severely degrades distant wrist/elbow precision.
- **Only real strength:** Single-stage multi-person detection in one pass (nice for crowded gyms, overkill for a single user at an office bar where MediaPipe `numPoses: 2` suffices).

### D. Small Local VLMs (SmolVLM / SmolVLM2-256M, Moondream2 via Transformers.js / WebLLM) — **Hard No-Go**

Explicit evaluation for real-time rep counting on iPhone Safari:

1. **Model download size is 50×–300× too large:**
   - `SmolVLM2-256M` (Q4 quantized): **~269 MB** (`~1.0 GB` FP32).
   - `Moondream2` (1.86B): **~707 MiB** (`q4f16`) to **~1.8 GB**.
   - Downloading 270 MB–1.8 GB inside a ~`409 KB` office PWA over mobile/office Wi-Fi is a non-starter.
2. **Hits iPhone Safari's hard GPU memory kill limit:**
   - `SmolVLM-256M` needs **~0.8–1.0 GB** of GPU/VRAM during inference.
   - iOS enforces a hard **~300 MB jetsam limit** on `com.apple.WebKit.GPU` (documented in WebKit PR `#13293` and iPhone WebGPU crash logs). Loading a VLM on iPhone Safari reliably triggers a GPU-process jetsam kill / white-screen tab crash.
3. **10×–50× too slow for live rep counting:**
   - Even on an Apple Silicon MacBook running Chrome + WebGPU, `SmolVLM2-256M` Q4 takes **~1–3.5 seconds per still image (~0.3–1 FPS)** and fails frame-order temporal checks.
   - Rep counting requires **10–15+ FPS** continuous motion tracking to catch peaks, bottoms, and hysteresis cleanly.
4. **Non-deterministic & hallucinatory:** Asking a 256M VLM *"is the chin over the bar? count reps"* produces noisy, hallucinated text without stable cross-frame geometry. By contrast, **pose keypoints + a 50-line deterministic finite state machine (FSM)** is sub-10 MB, deterministic, inspectable, and runs at 15–30 FPS.

---

### Side-by-Side Comparison Matrix

| Criterion | MediaPipe Pose Lite (Recommended) | MediaPipe Pose Full | MediaPipe Pose Heavy | MoveNet Lightning (TF.js) | YOLO11n-pose (ORT Web) | Local VLM (SmolVLM2-256M / Moondream2) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Model Download** | **5.5 MiB** (FP16 `.task`) | 9.0 MiB (FP16 `.task`) | 29.2 MiB (FP16 `.task`) | ~4.8 MB (FP16) | ~11.8 MB (FP32) / ~6 MB (FP16) | **269 MB – 1.8 GB** |
| **Runtime Payload** | ~155 KB JS + ~8.5–11.8 MB WASM | Same | Same | ~3.3 MB raw JS (~250–550 KB gz) | ~25 MB WASM (`ort-web`) | ~25 MB WASM + Transformers.js |
| **Keypoints / 3D** | **33 pts (2D + 3D meters, mouth + hands)** | Same | Same | 17 COCO pts (2D only) | 17 COCO pts + bbox (2D only) | Free-form text (no keypoints) |
| **iOS Safari FPS** | **~15–30 FPS** (GPU) / ~10–15 (CPU) | ~10–20 FPS (GPU) / ~5–10 (CPU) | ~2–8 FPS (too slow) | ~25–50 FPS (WebGL) | ~2–6 FPS (640px CPU); ~20–25 FPS (192px) | **<0.3–1 FPS** (or **jetsam crash** >300 MB GPU) |
| **Rep-Counting Accuracy** | **High** (87% PDJ; great for hang/pull-up) | **Very High** (91.8% PDJ) | Highest (94.2% PDJ) | Medium-High (63 mAP; 2D only) | High at 640px; degrades at 192px | Very Poor (hallucinations, no temporal precision) |
| **Integration Complexity** | **Low** (1 npm pkg, built-in tracker) | **Low** (1-line model URL swap) | Low | Medium (4 pkgs, self-host weights, `tf.tidy`) | High (custom letterbox + NMS + export) | Very High (WebGPU-only, worker, OOM handling) |
| **License & Maintenance** | **Apache-2.0** · Active (`v1.2.3`, late 2026) | **Apache-2.0** · Active | **Apache-2.0** · Active | Apache-2.0 · **Stale** (last update Oct 2023) | **AGPL-3.0** (commercial fee) · Active | Apache-2.0 · Active (wrong tool for task) |

---

## 2. Exercise-Specific Detection Feasibility & Real-World Office Reliability

### Grounding in SPBarOffice's Data Model

In [`src/types.ts`](../../src/types.ts) and [`src/components/SessionConsole.tsx`](../../src/components/SessionConsole.tsx), SPBarOffice logs **boolean completion against a target** (`onToggleExercise(period, exerciseId)` and `onLogTimedExercise(period, exerciseId)`), rather than arbitrary rep logs. That makes Camera Mode UX much cleaner: once the user hits their daily target (`target` reps or `targetSeconds`), Camera Mode fires the existing Web Audio completion chime ([`src/lib/audio.ts`](../../src/lib/audio.ts)) and offers auto-check (mirroring `HangTimer`'s existing `autoLog` toggle).

### 1. Dead Hang (`HangTimer.tsx` integration) — **Feasibility: HIGH (Best First Target)**

- **Why it's uniquely valuable:** Today in [`HangTimer.tsx`](../../src/components/HangTimer.tsx), solo users have to tap **Start**, rush to jump onto the bar (losing 2–4 seconds), and can't easily pause if they drop early. Auto-start/auto-stop solves a real ergonomic pain point.
- **Detection heuristic (works even if legs/feet are out of frame):**
  - *Grip / Hanging state:* Both wrists clearly above ears/shoulders (`wristY < shoulderY - 0.35 * torsoHeight`), elbow extension roughly straight (`elbowAngle > 140°` — tolerates both passive dead hang and active-shoulder hang), and shoulder midpoint vertical velocity low (`|vy| < threshold`).
  - *Start debounce:* Require hanging state continuously for **`0.6s`** (prevents false starts while reaching up to adjust grip or walking past). Optionally credit that `0.6s` back once locked so elapsed time feels instant.
  - *Stop / drop debounce:* Pause/stop when wrists drop below shoulder level OR shoulders drop abruptly for **`0.4s`** (absorbs 1–2 frame pose glitches without falsely ending a 60-second hang).
- **Integration with [`HangTimer.tsx`](../../src/components/HangTimer.tsx):** `HangTimer` already has `targetPeriod`, `timedExercises`, `autoLog`, `playTimerCue('start' | 'halfway' | 'tick' | 'complete')`, `triggerHaptic`, and `navigator.wakeLock`. Camera Mode can drive start/pause callbacks into `HangTimer` (or share its countdown hook), keeping manual Start/Pause as an instant fallback.

### 2. Pull-ups — **Feasibility: MEDIUM-HIGH (High Delight, Needs Careful Framing/Heuristics)**

- **Detection heuristic (dual-signal FSM + hysteresis):**
  - *Self-calibrating virtual bar:* Because the user's wrists stay anchored on the bar throughout the set, the averaged wrist `y` coordinate (`barY = (leftWrist.y + rightWrist.y) / 2`) acts as an automatic bar reference — **zero bar-detection ML needed**.
  - *Bottom state (`DOWN`):* Arms near full extension (`elbowAngle > 140°–145°`) and shoulders near lowest baseline (`shoulderY - barY >= 0.75 * calibratedHangSpan`).
  - *Top state (`UP` -> increment rep on transition from `DOWN` -> `UP`, or on controlled return):* Combine:
    1. **Elbow flexion:** `elbowAngle < 75°–85°` (using MediaPipe 3D `worldLandmarks` reduces 2D perspective distortion), AND
    2. **Vertical rise:** Either mouth/nose (`mouthMidY <= barY + margin`) **or** shoulder rise (`shoulderY` climbs by `>= 55%–65%` of calibrated hang span).
  - *Debounce & filtering:* Apply a **One-Euro Filter** (low-latency velocity-adaptive smoother) to keypoints, require minimum rep duration (`>= 0.65s`), and require visibility `> 0.5` on at least one arm side (gracefully handling a doorframe partially occluding one elbow).
- **Office doorway/wall bar failure modes & mitigations:**
  - *Back-facing pull-ups:* Many wall-mounted bars face a wall, so the camera sees the user's **back** (`nose`/`mouth` occluded). Relying on **shoulder rise relative to locked wrists + elbow angle** (instead of requiring `nose`/`mouth`) makes both front and rear views work.
  - *Steep upward camera tilt:* Propping a phone on a low stool/desk/floor creates upward parallax where the nose appears above the wrists early. Using a shoulder-travel + 3D elbow-angle rule prevents premature/phantom counts.
  - *Top-of-frame clipping:* If the phone is too close (`< 1.5 m`), the user's head/wrists clip out of the top of the frame at the top of a pull-up. Fix with a quick framing overlay (*"Keep hands on bar inside top guide"*) and testing distance at the real office bar (`~2.0–2.5 m` works well in portrait).
  - *Kipping / leg swing:* Ignore lower-body landmarks completely for pull-up counting so leg tucking (common on low doorway bars) never breaks tracking.

### 3. Push-ups — **Feasibility: MEDIUM (Higher Ergonomic Friction)**

- **Side / 45° profile angle:** Reliable using shoulder–elbow–wrist angle (`> 150°` top -> `< 90°` bottom) + hip–shoulder–ankle alignment check (prevents counting crouching down to touch the phone).
- **Front-facing angle:** Much less reliable — 2D elbow angles collapse due to foreshortening, forcing reliance on vertical shoulder travel normalized by shoulder width (sensitive to floor tilt and camera height).
- **Office UX friction:** Unlike Dead Hang + Pull-ups (which share one standing/bar phone prop), Push-ups require moving the phone to floor level at a 45° angle (and ideally landscape orientation, whereas [`public/manifest.webmanifest`](../../public/manifest.webmanifest) targets `portrait-primary`). For a 15–20 rep office push-up set, most teammates will just tap the checkbox instead of staging their phone on the office carpet. **Defer push-ups to Phase 2.**

### 4. Extensibility to Custom Admin-Defined Workouts (`IDEA-003`)

In [`IDEA-003`](../../ideas.md#idea-003-admin-workout-catalog-logos-weekly-increases--min-3-to-complete), admins will be able to add arbitrary exercises with custom names, units (`reps`/`seconds`), and logos (`ExerciseIconKind`).

- **Can generic user-configured pose rules cover everything? No.** Exposing angle/landmark thresholds to admins would be brittle and confusing, and many exercises (burpees, jump rope, running/stairs, kettlebell swings, mobility/stretches) either move too fast for 15 FPS, suffer heavy self-occlusion, or leave the camera frame.
- **Recommended architecture:** Ship a **curated set of built-in detector presets** mapped optionally onto exercises (e.g., `cameraDetector?: 'dead_hang' | 'pullup' | 'pushup' | 'squat' | 'dip' | 'plank' | null`, auto-defaulted from exercise icon/type):
  - *Easy/reliable presets (if expanded later):* `dead_hang`, `pullup`, `pushup`, `squat`, `dip`, `plank`.
  - *Unsupported exercises:* Simply omit the Camera Mode icon; manual check-in stays the primary path.

---

## 3. iOS Safari / Home Screen PWA & Office Environment Constraints

### A. Camera (`getUserMedia`), Wake Lock & Orientation in iOS Standalone PWA

- **HTTPS / Secure Context:** `getUserMedia` requires HTTPS. Production already runs behind Caddy auto-HTTPS ([`deploy/Caddyfile.example`](../../deploy/Caddyfile.example)). For local iPhone testing over LAN during development, Vite will need HTTPS (e.g., `@vitejs/plugin-basic-ssl` or a Caddy/Tailscale HTTPS dev proxy) because iOS Safari blocks `getUserMedia` on `http://192.168.x.x`.
- **iOS Home Screen PWA Permission Re-Prompting (Critical UX Reality):**
  - Per active WebKit Bugs `#280394` and `#327237` (still reproduced on iOS 26.6.2 in Oct 2026), standalone Home Screen web apps **do not persist camera permission across cold launches** (unlike Safari tabs' per-site *Allow* setting).
  - *Mitigation:* Keep **one `MediaStream` alive** for the whole Camera Mode session (so switching from Dead Hang -> Pull-ups never re-prompts), avoid URL/hash changes while the stream is active (SPBarOffice already uses History API routing in [`src/lib/routing.ts`](../../src/lib/routing.ts), avoiding hash-change bug `#215884`), and request `audio: false` so users are only prompted for camera.
- **Mandatory iOS `<video>` attributes:** Must render `<video playsInline muted autoPlay />`; without `playsInline` + `muted`, iOS hijacks the feed into native fullscreen playback and canvas/MediaPipe reads empty frames.
- **Screen Wake Lock:** Fixed for iOS Home Screen web apps in **iOS 18.4+** (so fully supported on iOS 18.4+ and iOS 26+). [`HangTimer.tsx`](../../src/components/HangTimer.tsx) already requests `navigator.wakeLock.request('screen')`. In Camera Mode, also add a `visibilitychange` listener to re-acquire the lock if the user briefly switches apps and returns.
- **Orientation:** [`public/manifest.webmanifest`](../../public/manifest.webmanifest) sets `"orientation": "portrait-primary"` (iOS largely ignores manifest orientation lock and follows system rotation lock anyway). Portrait is ideal for Dead Hang & Pull-ups; read `video.videoWidth` / `video.videoHeight` dynamically so desktop webcams (landscape) and iPhones (portrait) both render overlays accurately without stretching.

### B. Lazy-Loading, Hosting, Caching & SPBarOffice VPS Constraints

- **Zero Impact on Initial Load:** SPBarOffice's current bundle is tiny (~`336 KB` JS + `73 KB` CSS). Camera Mode and `@mediapipe/tasks-vision` **must** live behind a dynamic `import()` chunk so non-camera users download **0 KB extra** and see zero startup regression.
- **Cache API / Service Worker on iOS Safari:**
  - [`public/sw.js`](../../public/sw.js) currently handles **Web Push only** (no `fetch` interception).
  - Rather than risking regressions in `sw.js` navigation/auth handling, Camera Mode can cache the `.task` model and WASM files directly via the Cache API (`caches.open('spbaroffice-pose-v1')`) on first Camera Mode tap — or add a narrowly scoped cache-first rule in `sw.js` exclusively for `/ml/*`.
  - *iOS quota update:* The old 50 MB Safari cap was removed in iOS 17+. Home Screen PWAs get up to **60% of disk** origin quota and are **exempt from WebKit's 7-day ITP storage eviction**. A `~15 MB` cached bundle is well within budget (still catch `QuotaExceededError` and fall back to network fetch).
- **Important SPBarOffice Server Catch (`256M` `MemoryMax`):**
  - If we self-host the `.task` (~5.5 MiB) and `.wasm` (~11.8 MB) assets (recommended for production reliability and zero external dependency):
    1. `MIME_TYPES` in [`server/app.ts`](../../server/app.ts) currently lacks `'.wasm': 'application/wasm'` (needed for streaming WASM compilation) and `'.task': 'application/octet-stream'`.
    2. `serveStatic()` in [`server/app.ts`](../../server/app.ts) reads static files into memory with `fs.readFile(candidate)` and only marks `/assets/*` as `immutable`. On a `256M` systemd service ([`deploy/bar-club.service`](../../deploy/bar-club.service)), buffering `11 MB` files in Node RAM across concurrent requests risks OOM spikes.
    3. **Clean fix:** Either stream `/ml/*` files with `fs.createReadStream` + `Cache-Control: public, max-age=31536000, immutable`, or let Caddy serve `/ml/*` directly off disk (`handle /ml/* { root * /opt/bar-club/dist; file_server }`) so Node uses **0 MB** RAM for model downloads. (During PoC, loading pinned versions from CDN avoids server changes altogether.)

### C. Battery & Thermal Impact

- Real iPhone benchmarks show MediaPipe Lite runs ~20–30 FPS cold and throttles toward ~9–12 FPS after 5–10 minutes of continuous inference.
- **Natural fit for SPBarOffice:** Office bar sets last **30–120 seconds** (one hang + one pull-up set), ending well before significant iPhone thermal throttling.
- **Must-have guards:**
  - Throttle inference to **12–15 FPS** (`>= 66–80 ms` interval between `detectForVideo` calls) instead of running every 60 Hz `requestAnimationFrame` — cuts GPU/battery heat by ~60–75% with no loss in rep accuracy.
  - Request low camera resolution (`{ width: { ideal: 480 }, height: { ideal: 640 }, frameRate: { ideal: 24, max: 30 } }`) — MediaPipe internally downscales to `256×256` anyway.
  - Auto-release camera tracks after 90s idle, on set completion (+ short cooldown), and immediately on `visibilitychange` when backgrounded.

### D. Multi-Person Office Interference & Workplace Privacy UX

- **Coworkers walking past the bar:**
  - With default `numPoses: 1`, a coworker walking closer to the phone can steal tracking mid-set.
  - *Mitigation ("Athlete Lock"):* Run `numPoses: 2` and lock onto the primary athlete inside the center framing guide (preferring the pose whose wrists are highest / closest to the calibrated bounding box and shoulder-width scale). If tracking momentarily loses the athlete for `< 500 ms` (someone walks directly across the lens), **freeze/hold FSM state** instead of resetting the hang timer or firing a phantom rep.
- **Office Privacy UX (essential for team adoption):**
  - Coworkers feel awkward seeing an active camera pointed into a shared workspace.
  - Display a clear, persistent pill: **`On-device AI · Video never leaves your phone`** (zero uploads, zero video recording/storage).
  - Add an optional **"Skeleton-Only / Dimmed Privacy View"** toggle: once framed, dim or blur the live office background to near-black and render only the crisp stick-figure skeleton + live rep/hang HUD. Onlookers walking behind the phone see a stylized skeleton, not a live office surveillance screen.
  - Never auto-open the camera; immediately stop all `MediaStreamTrack`s on exit so the iOS green camera dot turns off right away.

---

## 4. Recommended MVP Proof-of-Concept Plan

If green-lit to prototype, keep scope ruthlessly small and validate hardware reality first.

### Recommended Stack

- **Model & Runtime:** `@mediapipe/tasks-vision` (pinned version, strictly lazy-loaded via dynamic `import()`), starting with **`pose_landmarker_lite.task`** (5.5 MiB) with a dev toggle to compare `pose_landmarker_full.task` (9.0 MiB).
- **Execution:** `runningMode: 'VIDEO'`, `delegate: 'GPU'` with explicit hidden `<canvas>` + automatic `'CPU'` fallback, throttled to **12–15 FPS** at `480×640` camera input.
- **Detection Engine (Pure TypeScript, unit-testable with Vitest):**
  - One-Euro keypoint smoothing filter.
  - Pure FSM functions (`DeadHangDetector`, `PullUpDetector`) taking timestamped normalized + world landmarks -> emitting state (`idle` / `framing` / `active` / `rep` / `complete`) so deterministic Vitest replay tests can live in `src/lib/`.
- **App Integration:** Optional `"Camera"` button inside [`HangTimer.tsx`](../../src/components/HangTimer.tsx) / [`SessionConsole.tsx`](../../src/components/SessionConsole.tsx) opening a full-screen overlay sheet that reuses `playTimerCue` ([`src/lib/audio.ts`](../../src/lib/audio.ts)), `navigator.wakeLock`, and existing `onLogTimedExercise` / `onToggleExercise` callbacks.

### Smallest High-Delight V1 Scope (**Size M · ~2–3 days** for isolated PoC + testing)

1. **Dead Hang Auto-Timer** (auto-starts when gripping/hanging for `0.6s`, auto-pauses when dropping for `0.4s`, audio cues at halfway + 3-2-1 + bell, auto-checks today's active AM/PM/Night slot upon reaching `targetSeconds`).
2. **Pull-up Rep Counter** (shares the exact same propped camera session — counts reps up to `target`, plays completion chime, prompts/auto-checks Pull-ups).
3. **Manual Override & Safety Net:** Big `+1` / `-1` adjustment buttons and `"Mark Done Anyway"` button on the summary bar so an occasional missed rep never frustrates the user.
4. **Explicitly out of V1:** Push-ups, squats/planks, custom `IDEA-003` rule builder, form-scoring/coaching feedback, video recording.

### Top 3 Risky Assumptions to Validate on a Real iPhone at the Office Bar First

Run a 15-minute live test at the actual SPBarOffice pull-up bar with a prototype before shipping to the whole office:

| # | Risky Assumption | How to Test at the Office Bar | Go / No-Go Pass Criterion |
| :--- | :--- | :--- | :--- |
| **1** | **Doorway/wall bar framing & camera angle (front + back view)** | Prop an iPhone on the nearest realistic desk/shelf/floor spot (`1.5–2.5 m` away) in portrait mode; test 3 different teammates (different heights) doing Dead Hang + Pull-ups both facing toward and facing away from the phone. | Hands-on-bar + shoulders stay in frame across full range; **>=90% rep accuracy** (at most ±1 error per 10 reps) and Dead Hang start/stop within **±1.0s** of actual grip/release. |
| **2** | **iOS Home Screen PWA runtime stability & permission friction** | Install prototype to iPhone Home Screen, cold-launch 3×, run a 2-minute continuous session (60s hang + 15 pull-ups) on cellular/office Wi-Fi. | GPU delegate initializes cleanly with zero WebGL black-screen/crash; sustains **>=12 FPS** with mild warmth; teammates find the single cold-launch *"Allow Camera"* tap acceptable. |
| **3** | **Office lighting & passing coworkers** | Test during normal office lighting (fluorescent overhead / backlit window) while another person deliberately walks behind and briefly across the frame during a hang and a pull-up set. | Zero false timer resets during a `<0.5s` pass-through; background walkers do not hijack pose tracking or add phantom reps. |

### Suggested Next Step

Add a follow-up `feature` spike to [`ideas.md`](../../ideas.md) (e.g., *Camera Mode PoC — Dead Hang Auto-Timer & Pull-up Counter* behind an opt-in `"Beta: Camera Mode"` button) and validate the 3 gates above on a real iPhone at the office bar before investing in Phase 2 (push-ups, `IDEA-003` preset mapping, and Caddy self-hosted model serving).
