# AGENTS.md — Calisthenics OS PWA

## Overview
Calisthenics OS is a local-first, Android-first Progressive Web App (PWA) built as an **Intuitive Guided Calisthenics Programming OS**: zero-jargon chronological daily runbook, Straight-Arm / Bent-Arm skill programming, integrated Grease the Groove (GtG) priming, Plateau Solver rewiring, explicit micro-step bridges, 24-week roadmap, football conditioning, and an in-app **Guide + HSPU Walkthrough**.

## Tech Stack & Config Rules
- **Framework**: React 19 + TypeScript (strict mode, `bundler` moduleResolution, `jsx: react-jsx`, `noEmit: true`) + Vite.
- **Styling**: Tailwind CSS **v4** via `@tailwindcss/vite` plugin, imported in `src/index.css` with `@import "tailwindcss";` and `@theme { ... }`.
  - **DO NOT** create `tailwind.config.js`, `tailwind.config.ts`, or `postcss.config.*`.
- **PWA**: `vite-plugin-pwa` with `registerType: 'autoUpdate'`, standalone portrait manifest (`theme_color: '#090B0E'`, `background_color: '#090B0E'`), icons `pwa-192x192.png`, `pwa-512x512.png`, and `icon.svg`, and Workbox `globPatterns` for offline caching (`clientsClaim: true`, `skipWaiting: true`, `cleanupOutdatedCaches: true`, `includeManifestIcons: false`, `navigateFallbackDenylist` for `/sw.js`).
- **Persistence**: Local-first `localStorage` under key `calisthenics_os_v1` (`STORAGE_KEY` exported from `src/types/training.ts`), versioned with `SCHEMA_VERSION = 1`, with JSON backup/restore inside `Skill Map`.
- **Testing**: Vitest (`vitest.config.ts`, `node` environment, `include: ['src/**/*.test.ts']`).
- **Date/Time Safety**: Always use local wall-clock time helpers from `src/utils/dateUtils.ts` (`getLocalDayIndex`, `getLocalDateKey`). Never use `toISOString().slice(...)` for day-of-week detection or local date keys.

## Commands
- `npm run dev` — Start Vite dev server.
- `npm run build` — Run TypeScript check and production build (`tsc --noEmit && vite build`).
- `npm run preview` — Preview production build locally.
- `npx vitest run` (or `npm test`) — Run unit tests once.
- `npm run test:watch` — Run Vitest in watch mode.

## Interaction & Architecture Rules
- **Zero timers / zero audio / zero Wake Lock**: No `TimerDrawer`, no Web Audio synthesizer, no stopwatches, no Screen Wake Lock. Use static text rest cues (`Alternate w/ A2 · ~90s`, `Rest ~3 min`, `Spread 45–60 min apart`) and light haptic feedback `tickHaptic(12)` from `src/utils/haptics.ts`.
- **4-Tab Layout**: `Today` | `Week & Plan` | `Skill Map` | `Guide` (`TabId = 'today' | 'plan' | 'skills' | 'guide'`).
  - `Today`: Chronological daily runbook with Quick-Jump strip (`1. Prime · 2. Gym · 3. GtG · 4. Physio`), 1-line Readiness bar, Step 1 Morning Warm-Up, Step 2 Paired Gym (`PAIR A/B/C`), Step 3 Integrated GtG + `+ Edit GtG Skills` modal, Step 4 Evening Physio & Cervical Care, Step 5 Dynamic 1-tap Coach Check-In.
  - `Week & Plan`: `Weekly Schedule` (7-row visual calendar + Recovery Guard + Football A/B), `24-Week Roadmap` (W1 Base → W2 Build → W3 Peak → W4 Deload & Test), `Goals & Setup` (`Gym + Low Parallettes` vs `Home Low Parallettes Only`; `Rings` off by default).
  - `Skill Map`: Vertical Skill Trees (`Mastered` → `Current Focus` → `Next Locked` with Strength/Mobility prerequisite chips), interactive `"I'm Stuck Here"` Plateau Solver (`Apply Fix to My Program`), plain-English Hold & Strength Calibrator, and JSON Backup/Restore.
  - `Guide`: In-app manual with `How to Use` (plain-English playbook) and `HSPU Walkthrough` (complete worked example + 1-tap `Apply This HSPU Blueprint Now`).
- **Zero Jargon Rules (`src/utils/plainEnglish.ts`)**: Translate shorthand cleanly in UI copy (`SA-A/B` → `Straight-Arm Skills`, `BA-A/B` → `Bent-Arm Strength`, `Tempo 4-1-X` → `4s down · 1s pause · fast up`, `RPE 8.5` → `Hard (1–2 reps left)`, `RPE ≤ 6` → `Fresh (never struggle)`, `Prilepin 65%` → `Crisp hold (~65% max)`, `Interference Engine` → `Recovery Guard`).
- **Zero Tracking Clutter**:
  - NO 12-week heatmap, NO skill radar, NO climb chart, NO workout history logs UI, NO streak counters, NO PR history feed, and NO numeric rep/weight logging footer in `ExerciseModal`.
  - Keep ONLY lightweight `≥ 44×44px` set-completion bubbles on `Today` (preserved across in-modal rung swaps!).
- **Bottleneck Engine (`src/engine/bottleneckEngine.ts`)**: Rewires Block B, Block C, and rest-period mobility across all 5 flagship skills (`hspu`, `press_hs`, `front_lever`, `planche`, `muscle_up`).
- **Active Programming Schema (`ExercisePrescription` & `WorkoutDayPlan`)**:
  - Every `WorkoutDayPlan` must define a crisp `sessionIntent`.
  - Every prescribed exercise must define non-empty `name`, `setsReps`, `tempoOrHold`, `intensity`, `restCue`, `keyCue`, `progressionTrigger`, `role`, `stopRule`, and `unlockRule` (+ concrete `microStepLabel` / `microSteps` bridges; no `restSec` timer fields).
- **3:1 Weekly Wave Progression**: Every 4-week phase runs `W1` Base → `W2` Build → `W3` Peak → `W4` Deload & Test (~40% set cut & Gate test).
- **Equipment Default**: `'rings'` is excluded from default `equipmentAvailable` (unlocked explicitly in `Week & Plan → Goals & Setup`). Header includes a quick `Gym / Home` toggle (`equipmentProfileMode`).

## OLED Dark UI, Scrolling & Mobile-First Rules
- **Palette** (defined via `@theme` in `src/index.css`):
  - Background / canvas: `#090B0E` (`--color-canvas`)
  - Card / surface: `#13171E` (`--color-surface`)
  - Raised surface: `#191F28` (`--color-surface-raised`)
  - Border: `#1E2530` (`--color-border-dim`)
  - Straight-Arm accent: `#38BDF8` cyan (`--color-sa`)
  - Bent-Arm accent: `#F97316` orange (`--color-ba`)
  - Football accent: `#10B981` emerald (`--color-football`)
  - GtG / Physio accent: `#A855F7` purple (`--color-gtg`)
  - Deload accent: `#EAB308` amber (`--color-deload`)
  - Done / Complete accent: `#22C55E` green (`--color-done`)
- **Native Document Scrolling & Ergonomics**:
  - **DO NOT** put `h-screen`, `h-[100dvh]`, `max-h-screen`, `overflow-hidden`, or `overflow-x-hidden` on `html`, `body`, `#root`, or the App shell.
  - Use `min-h-[100dvh]`, `max-w-[430px]`, `overflow-x: clip` (on `html, body` only, never on `#root`), and `pb-28` main padding so content scrolls natively past the fixed bottom nav.
  - Header bar `≤ 52px`, all interactive controls `≥ 44×44px` hit targets, HTML text floor `≥ 12px` (`text-xs`).
  - Lock scroll only while a modal is open via reference-counted `useBodyScrollLock` (`document.documentElement.style.overflow = 'hidden'` and `document.body.style.overflow = 'hidden'` with cleanup on close/unmount), and size modal sheets with `max-h-[85dvh] overflow-y-auto overscroll-contain`.
- **Viewport**: 360px–430px Android-first layout using `viewport-fit=cover`, safe-area inset classes (`pt-safe`, `pb-safe`), and tap-highlight removal.
- **Clarity**: Zero medical banners or disclaimer clutter on main workout cards. Keep cervical-safety guidance concise inside exercise details/swaps (`neckSafetyCue`, `cervicalSafeSwapId`).
- **Offline Fonts**: Use system font stacks only (no remote Google Fonts requests).

## Biomechanical SVG Diagram Rules (Rigid-Bone FK Animated Engine)
Every verified exercise diagram (`ExerciseDiagramSpec`) renders in a consistent coordinate space:
- `viewBox="0 0 160 120"` with `groundY = 102`.
- Joint coordinates (`PoseJoints`): required `{ head, neck, shoulder, elbow, wrist, hip, knee, ankle }`, optional `{ backShoulder, backElbow, backWrist, backHip, backKnee, backAnkle }`.
- Realistic human segment lengths:
  - Torso (`shoulder` -> `hip`): **28–32px**
  - Upper arm (`shoulder` -> `elbow`): **16–18px**
  - Forearm (`elbow` -> `wrist`): **15–17px**
  - Thigh (`hip` -> `knee`): **19–22px**
  - Shin (`knee` -> `ankle`): **18–21px**
  - Head radius: **5.5px**
- **Rigid-Bone Forward Kinematics (`ExerciseDiagram.tsx`)**: Animate smoothly (`requestAnimationFrame` ease-in-out ping-pong, paused off-screen and under `prefers-reduced-motion: reduce`) by interpolating joint angles along the shortest arc (`[-PI, PI]`) from the anchored primary contact point (wrists on `groundY`/parallettes/`barY`, or feet on `groundY`) so every bone length stays constant within `<= 1px`.
- **Anatomical Capsule Styling**: Layered tapered limb/torso capsules with front/back shading for 3/4 depth, subtle accent glow (Cyan SA, Orange BA, Emerald Football, Purple GtG/Physio), dashed directional motion arrows, `Animate | Start | Peak` controls (default `Animate`, or `Start` for reduced motion), and default-off `Guides` toggle.
- **Physical contact**: Anchored hands/feet must physically stay locked to their support surface (`groundY`, parallettes bar, pull-up bar `barY`, box top, bench top, etc.).
- **Referential integrity**: 100% of `exerciseId`, `cervicalSafeSwapId`, and `restMobilityExerciseId` references must resolve to a real `ExerciseDef` entry (112 canonical IDs).

## Verified Local Exercise Media, SVG Fallback & Tap-to-Play Rules
- **Local-only animated WebP/GIF assets**: Store verified, license-safe animated demonstrations strictly under `public/media/exercises/<exercise-id>.(gif|webp)` (`<= 450 KB` each, preserving the original 7 verified clips untouched). **NO** external hotlinked URLs, **NO** `<a>` hyperlinks to remote GIFs, **NO** CSS `invert()` on WebPs, and **NO** Base64-inlining into JS/TS bundles.
- **Schema (`ExerciseDef.media`)**: Optional `{ url: string; type: 'gif' | 'webp'; source: string; verified: boolean }` where `url` is a relative local path (`media/exercises/<file>`). Never remove or weaken existing `diagram` (`ExerciseDiagramSpec`) poses.
- **100% Accuracy Gate**: Attach `media` ONLY for exact, verified demonstrations of that exact movement (incl. exact matches from `RomashkaHEHE/workout-motion-gifs` CC0 1.0). Leave `media: undefined` for specialized or mismatched drills so they use the FK animated SVG.
- **Workbox Caching (`vite.config.ts`)**: Exclude `media/exercises/**` from upfront precache (`globIgnores`, `navigateFallbackDenylist`) and cache `/\/media\/exercises\//` via `CacheFirst` runtime caching (`exercise-media-v1`).
- **Rendering (`src/components/ExerciseVisual.tsx`)**: Auto-play inline via `<img src={`${import.meta.env.BASE_URL}${media.url}`} />` inside an `aspect-[4/3] object-contain rounded-xl` container with `Clip | Diagram` toggle only when `media.verified` is true. Show `<ExerciseDiagram />` while loading and silently fall back permanently to `<ExerciseDiagram />` on error, `naturalWidth === 0`, or uncached offline load.
- **Tier 3 Tap-to-Play Real Form Demo (`ExerciseModal.tsx`)**: Explicit tap-only `Watch Real Form Demo` action (no background iframes, no autoplay, offline-aware `"Requires internet"` hint when `navigator.onLine === false`).
