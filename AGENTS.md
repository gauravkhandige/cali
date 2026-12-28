# AGENTS.md — Calisthenics OS PWA

## Overview
Calisthenics OS is a local-first, Android-first Progressive Web App (PWA) built as an **Active Calisthenics Programming Engine**: Straight-Arm / Bent-Arm (SA/BA) calisthenics programming, Grease the Groove (GtG) quick-tap priming, bottleneck-driven exercise selection, explicit skill/rung micro-steps, phase roadmaps, and football conditioning integration.

## Tech Stack & Config Rules
- **Framework**: React 19 + TypeScript (strict mode, `bundler` moduleResolution, `jsx: react-jsx`, `noEmit: true`) + Vite.
- **Styling**: Tailwind CSS **v4** via `@tailwindcss/vite` plugin, imported in `src/index.css` with `@import "tailwindcss";` and `@theme { ... }`.
  - **DO NOT** create `tailwind.config.js`, `tailwind.config.ts`, or `postcss.config.*`.
- **PWA**: `vite-plugin-pwa` with `registerType: 'autoUpdate'`, standalone portrait manifest (`theme_color: '#090B0E'`, `background_color: '#090B0E'`), icons `pwa-192x192.png`, `pwa-512x512.png`, and `icon.svg`, and Workbox `globPatterns` for offline caching.
- **Persistence**: Local-first `localStorage` under key `calisthenics_os_v1` (`STORAGE_KEY` exported from `src/types/training.ts`), versioned with `SCHEMA_VERSION = 1`, with JSON backup/restore inside `Diagnose`.
- **Testing**: Vitest (`vitest.config.ts`, `node` environment, `include: ['src/**/*.test.ts']`).
- **Date/Time Safety**: Always use local wall-clock time helpers from `src/utils/dateUtils.ts` (`getLocalDayIndex`, `getLocalDateKey`). Never use `toISOString().slice(...)` for day-of-week detection or local date keys.

## Commands
- `npm run dev` — Start Vite dev server.
- `npm run build` — Run TypeScript check and production build (`tsc --noEmit && vite build`).
- `npm run preview` — Preview production build locally.
- `npx vitest run` (or `npm test`) — Run unit tests once.
- `npm run test:watch` — Run Vitest in watch mode.

## Interaction & Architecture Rules
- **Zero timers / zero audio / zero Wake Lock**: No `TimerDrawer`, no Web Audio synthesizer, no stopwatches, no Screen Wake Lock. Use static text rest cues (`Pair w/ A2 · 90s alt`, `Rest 3m`, `Space sets ≥ 45–60 min apart`) and light haptic feedback `tickHaptic(12)` from `src/utils/haptics.ts`.
- **4-Tab Layout**: `Today` | `GtG` | `Blueprint` | `Diagnose` (`TabId = 'today' | 'gtg' | 'blueprint' | 'diagnose'`).
  - `Today`: Active daily session prescription with lightweight `44×44px` set-completion bubbles, explicit `role`/`stopRule`/`unlockRule`, and coach check-in.
  - `GtG`: Sub-maximal neural skill priming with quick-tap daily bubbles.
  - `Blueprint`: Curated tracks, Weekly Split, Football lower-body modules, Equipment toggles, 6-phase 3:1 roadmap, and active rung / micro-step map.
  - `Diagnose`: Bottleneck selector, current rung/micro-step calibration, benchmark gates, Prilepin reference, and JSON backup.
- **Zero Tracking Clutter**:
  - NO 12-week heatmap, NO skill radar, NO climb chart, NO workout history logs UI, NO streak counters, NO PR history feed, and NO numeric rep/weight logging footer in `ExerciseModal`.
  - Keep ONLY lightweight `44×44px` set-completion bubbles on `Today` and current rung / micro-step / bottleneck calibration in `Blueprint` / `Diagnose`.
- **Bottleneck Engine (`src/engine/bottleneckEngine.ts`)**: Rewires Block B, Block C, and rest-period mobility across all 5 flagship skills (`hspu`, `press_hs`, `front_lever`, `planche`, `muscle_up`) based on the athlete's selected `BottleneckId`.
- **Active Programming Schema (`ExercisePrescription` & `WorkoutDayPlan`)**:
  - Every `WorkoutDayPlan` must define a crisp `sessionIntent`.
  - Every prescribed exercise must define non-empty `name`, `setsReps`, `tempoOrHold`, `intensity`, `restCue`, `keyCue`, `progressionTrigger`, `role`, `stopRule`, and `unlockRule` (+ concrete `microStepLabel` / `microSteps` bridges; no `restSec` timer fields).
- **3:1 Weekly Wave Progression**: Every 4-week phase runs `W1` Accumulation Base → `W2` Volume/Density Step → `W3` Overreach/Intensity Peak → `W4` Neural Deload (~40% set cut & Gate test).
- **Equipment Default**: `'rings'` is excluded from default `equipmentAvailable` (unlocked explicitly in `Blueprint`).

## OLED Dark UI, Scrolling & Mobile-First Rules
- **Palette** (defined via `@theme` in `src/index.css`):
  - Background / canvas: `#090B0E` (`--color-canvas`)
  - Card / surface: `#13171E` (`--color-surface`)
  - Raised surface: `#191F28` (`--color-surface-raised`)
  - Border: `#1E2530` (`--color-border-dim`)
  - Straight-Arm (SA) accent: `#38BDF8` cyan (`--color-sa`)
  - Bent-Arm (BA) accent: `#F97316` orange (`--color-ba`)
  - Football accent: `#10B981` emerald (`--color-football`)
  - GtG / Physio accent: `#A855F7` purple (`--color-gtg`)
  - Deload accent: `#EAB308` amber (`--color-deload`)
  - Done / Complete accent: `#22C55E` green (`--color-done`)
- **Native Document Scrolling & Ergonomics**:
  - **DO NOT** put `h-screen`, `h-[100dvh]`, `max-h-screen`, `overflow-hidden`, or `overflow-x-hidden` on `html`, `body`, `#root`, or the App shell.
  - Use `min-h-[100dvh]`, `max-w-[430px]`, `overflow-x: clip` (on `html, body` only, never on `#root`), and `pb-28` main padding so content scrolls natively past the fixed bottom nav.
  - Header bar `≤ 52px`, all interactive controls `≥ 44×44px` hit targets, HTML text floor `≥ 12px` (`text-xs`).
  - Lock scroll only while a modal is open via reference-counted `useBodyScrollLock` (`document.body.style.overflow = 'hidden'` with cleanup on close/unmount), and size modal sheets with `max-h-[85dvh] overflow-y-auto overscroll-contain`.
- **Viewport**: 360px–430px Android-first layout using `viewport-fit=cover`, safe-area inset classes (`pt-safe`, `pb-safe`), and tap-highlight removal.
- **Clarity**: Zero medical banners or disclaimer clutter on main workout cards. Keep cervical-safety guidance concise inside exercise details/swaps (`neckSafetyCue`, `cervicalSafeSwapId`).
- **Offline Fonts**: Use system font stacks only (no remote Google Fonts requests).

## Biomechanical SVG Diagram Rules
Every verified 2-frame exercise diagram (`ExerciseDiagramSpec`) renders in a consistent coordinate space:
- `viewBox="0 0 160 120"` with `groundY = 102`.
- Joint coordinates (`PoseJoints`): required `{ head, neck, shoulder, elbow, wrist, hip, knee, ankle }`, optional `{ backShoulder, backElbow, backWrist, backHip, backKnee, backAnkle }`.
- Realistic human segment lengths:
  - Torso (`shoulder` -> `hip`): **28–32px**
  - Upper arm (`shoulder` -> `elbow`): **16–18px**
  - Forearm (`elbow` -> `wrist`): **15–17px**
  - Thigh (`hip` -> `knee`): **19–22px**
  - Shin (`knee` -> `ankle`): **18–21px**
  - Head radius: **5.5px**
- **Physical contact**: Wrists must physically touch the support surface (floor `y=102`, parallettes bar, pull-up bar `barY`, box top, bench top, etc.).
- **Limb styling**: Primary cyan (`#38BDF8`) or orange (`#F97316`) strokes at `strokeWidth="3.5"` and `strokeLinecap="round"`.
- **Motion cues**: Dashed green/amber motion arrows (`MotionArrow`) connecting frame states.
- **Referential integrity**: 100% of `exerciseId`, `cervicalSafeSwapId`, and `restMobilityExerciseId` references must resolve to a real `ExerciseDef` entry (112 canonical IDs).
