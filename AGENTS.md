# AGENTS.md — Calisthenics OS PWA

## Overview
Calisthenics OS is a local-first, Android-first Progressive Web App (PWA) designed for **minimal-focus, high-efficiency calisthenics skill acquisition**: matte OLED silence where **only active elements glow**, **3 crisp tabs** (`Today | Plan | Skills`), **5-exercise minimal-effective-dose (MED) gym sessions** (`A1/A2 + B1/B2 + C1`), dedicated `Gym | GtG` toggle on `Today`, bottleneck rewiring, explicit micro-step bridges, 24-week roadmap gating, and football conditioning.

## Tech Stack & Config Rules
- **Framework**: React 19 + TypeScript (strict mode, `bundler` moduleResolution, `jsx: react-jsx`, `noEmit: true`) + Vite.
- **Styling**: Tailwind CSS **v4** via `@tailwindcss/vite` plugin, imported in `src/index.css` with `@import "tailwindcss";` and `@theme { ... }`.
  - **DO NOT** create `tailwind.config.js`, `tailwind.config.ts`, or `postcss.config.*`.
- **PWA**: `vite-plugin-pwa` with `registerType: 'autoUpdate'`, standalone portrait manifest (`theme_color: '#080A0D'`, `background_color: '#080A0D'`), icons `pwa-192x192.png`, `pwa-512x512.png`, and `icon.svg`, and Workbox `globPatterns` for offline caching (`clientsClaim: true`, `skipWaiting: true`, `cleanupOutdatedCaches: true`, `includeManifestIcons: false`, `navigateFallbackDenylist` for `/sw.js`).
- **Persistence**: Local-first `localStorage` under key `calisthenics_os_v1` (`STORAGE_KEY` exported from `src/types/training.ts`), versioned with `SCHEMA_VERSION = 1`, with JSON backup/restore inside `Skills`. Legacy `activeTab: 'guide'` migrates safely to `'today'`.
- **Testing**: Vitest (`vitest.config.ts`, `node` environment, `include: ['src/**/*.test.ts']`).
- **Date/Time Safety**: Always use local wall-clock time helpers from `src/utils/dateUtils.ts` (`getLocalDayIndex`, `getLocalDateKey`). Never use `toISOString().slice(...)` for day-of-week detection or local date keys.

## Commands
- `npm run dev` — Start Vite dev server.
- `npm run build` — Run TypeScript check and production build (`tsc --noEmit && vite build`).
- `npm run preview` — Preview production build locally.
- `npx vitest run` (or `npm test`) — Run unit tests once.
- `npm run test:watch` — Run Vitest in watch mode.

## Interaction & Architecture Rules
- **Zero timers / zero audio / zero Wake Lock**: No `TimerDrawer`, no Web Audio synthesizer, no stopwatches, no Screen Wake Lock. Use static text rest cues (`Alt A2 · 90s`, `Rest 3m`, `45–60m apart`) and light haptic feedback `tickHaptic(12)` from `src/utils/haptics.ts`.
- **3-Tab Layout**: `Today` | `Plan` | `Skills` (`TabId = 'today' | 'plan' | 'skills'`).
  - `Today`: Slim matte header (`P# · W#` + `● 100%` button opening `SessionSetupSheet` containing Readiness, Tendon dots, `Gym/Home`, and `100%/85%/C-Safe`), borderless `Mon–Sun` strip, **`Gym | GtG` toggle** (zero GtG rows in Gym mode). Gym mode opens immediately with `A1` above the fold: slim 1-line `Prime`, **5 exercises max** (`A1/A2` skill pair + `B1/B2` transfer pair + `C1` surgical finisher) with **active-exercise spotlight** (only the single active exercise glows & expands; completed rows dim quietly; auto-advances on last set dot), slim 1-line `Physio`, and quiet 1-line check-in (`Easy · Dialed · Broke · Tight`).
  - `Plan`: `Schedule` (flat matte 7-day calendar + Recovery Guard + Football A/B), `Roadmap` (only the **active phase glows**; future phases locked behind Graduation Gates; Week 4 Gate Test Mode + glowing `Start Phase N+1`), `Goals` (Primary/Secondary/Maintenance, **1-tap `Apply HSPU Blueprint`**, Equipment; `Rings` off by default).
  - `Skills`: Unified **Constellation SVG** (only the active skill branch, bridges, and rung glow), matte vertical skill ladder (`Mastered` → `Active` → `Locked`), `"I'm Stuck"` plateau solver, Hold Calibrator, and JSON Backup/Restore.
- **Zero-Jargon Rules (`src/utils/plainEnglish.ts`)**: Keep `Today` tags ultra-short and punchy (`4×3 · 5s down · 1cm lean`, `Stop: elbows bend`). Full setup, biomechanical cues, media, and rung swap live inside `ExerciseModal`.
- **Zero Tracking Clutter**: NO 12-week heatmap, NO skill radar, NO climb chart, NO history logs UI, NO streak counters, NO numeric rep/weight logging footer in `ExerciseModal`. Keep ONLY lightweight `≥ 44×44px` set bubbles on `Today`.
- **5-Exercise MED Programming & Bottleneck Engine (`src/engine/bottleneckEngine.ts`)**: Core SA/BA gym days emit strictly 5 surgical movements (`A1/A2`, `B1/B2`, `C1` — no generic `C2` filler sets). Bottleneck rewiring targets `B1/B2`, `C1`, and rest-period mobility across all 5 flagship skills (`hspu`, `press_hs`, `front_lever`, `planche`, `muscle_up`).
- **Closed-Leg / Anti-Straddle Routing (`closedLegMode: true` default)**: Persisted on `AthleteProfile` with a collapsible toggle in `Plan → Goals`. When `true`, skips all straddle variations across Front Lever (`adv_tuck → one_leg → half_lay → band_full → full → full_pull`), Back Lever (`adv_tuck → one_leg → half_lay/band_full → full → hefesto_neg`), Planche (`adv_tuck → one_leg → band_full + zanetti → full → full_pushup`), and Press-to-HS (`mob_pike_compression → tiptoe_float → tuck_press → box_pike_press → floor_pike_press`). Setting `false` restores standard straddle ladders.
- **Iliesse/Onizuka Statics Intelligence & Tendon Gate**: Keep W1 single holds/reps and W4 deload (~40% cut); in **W2–W3**, straight-arm static skills with `maxHoldSec < 6` or plateauing/`bridge` Soft Score auto-upgrade in-place (still 5 exercises) into a Mechanical Dropset or Dynamic-to-Static Combo (`comboBreakdown` inside `ExerciseModal`, concise `3 × Combo · …` on `Today`). Hybrid grip defaults (neutral parallettes for Planche, pronated/slight false grip for FL) and early Block C straight-arm armor (`pl_zanetti_raise` / `sa_pulldown_straight_arm`, band fallback in Home mode). High-torque supinated / Hefesto prep unlocks only when `back_lever >= Rung 4` and `tendons_tender` is inactive.
- **5-Tier OG2 Skill Tree & Smart GtG Rotation**: `ConstellationSkillMap` organizes Push / Core / Pull by OG2 difficulty tiers (T1 Foundation → T2 Entry → T3 First Unlocks → T4 High-Torque → T5 Elite Apex) with Tier 3 `hspu` + `press_hs` prioritized as the keystone path. Daily GtG rotates by day slot (SA days pause Tuck Planche under the 48h tendon guard with 1-tap `Include Anyway`; BA/Rest days enable HS + Tuck Planche; Match/W4 taper with override).
- **In-Modal 1-Cue Form Fixer & `?` PlaybookSheet**: Collapsed `Fix Form Break ▾` strictly inside `ExerciseModal` persists a single active cue per skill (`activeFormCue`; `wrists_tendons` never penalizes Strength Soft Score); `Setup`/`Execution`/`Form Cues` are collapsible accordions. `HeaderBar` hosts a `44×44px` `?` button opening lazy-loaded `PlaybookSheet.tsx` (`How It Works` | `HSPU + Pike Press Example`, keeping bottom nav strictly 3 tabs).
- **Dual Hard/Soft Strength Engine & Cross-Rung Rail (`src/engine/coachIntelligence.ts`)**: Pure engine tracking per-skill deterministic `hardScore` (0–100 from rung, micro-step, hold/rep max vs. Prilepin target, band level, and benchmarks) alongside bounded behavioral `softScore` (0–100, last 6 signals, confidence `low | medium | high`; `'tissue_tight'` flags joint protection without penalizing strength). `deriveCoachPlan` blends both scores into `'bridge' | 'build' | 'ready_to_advance'` modes and enables Cluster Hold dosing (`4 × (3s + 3s + 3s) · 15s shake`) on early steps of hard straight-arm rungs (`rung >= 2`) with `< 8s` max holds. `stepSkillRail` provides a continuous cross-rung micro-step rail (stepping past step 0 crosses down to the easier rung's top step; stepping past the final step graduates up cleanly). Micro-step `−`/`+` controls stay strictly inside `ExerciseModal.tsx`; `TodayView` displays only a concise live `Step X/Y · ...` readout and compact 1-line Coach notice when bridging/ready.
- **Session Coherence & Zero-Duplicate Invariant (`src/engine/programCompiler.ts`)**: `ensureSessionCoherence` enforces strictly zero duplicate `exerciseId`s across `A1–C1/C2` and avoids redundant push-push / pull-pull variations inside superset pairs (preserving higher-priority / explicitly overridden slots while deterministically resolving collisions). Every override, swap, or seam-crossing recomputes all prescription fields (`isIsometric`, `setsReps`, `tempoOrHold`, `intensity`, `restCue`, `keyCue`, `role`, `stopRule`, `unlockRule`, `skillId`, `rung`, `microStepLabel`) via `parseMicroStepDosing`.
- **Active Programming Schema (`ExercisePrescription` & `WorkoutDayPlan`)**: Every `WorkoutDayPlan` defines `sessionIntent`; every prescribed exercise defines non-empty `name`, `setsReps`, `tempoOrHold`, `intensity`, `restCue`, `keyCue`, `progressionTrigger`, `role`, `stopRule`, and `unlockRule` (+ concrete `microStepLabel` / `microSteps` bridges; optional `comboBreakdown`, `gripCue`; no `restSec`).
- **3:1 Weekly Wave Progression**: Every 4-week phase runs `W1` Base → `W2` Build → `W3` Peak → `W4` Deload & Test (~40% set cut & Gate test).
- **Equipment Default**: `'rings'` is excluded from default `equipmentAvailable` (unlocked explicitly in `Plan → Goals` or `SessionSetupSheet`).

## Matte OLED UI, Single-Focus Glow & Scrolling Rules
- **Single-Focus Luminance Rule**: Everything inactive uses flat matte OLED surfaces (`#080A0D` canvas, `#0F1217` matte surface, hairline `rgba(255,255,255,0.06)` dividers) with **zero ambient gradients or glow**. Reserve `#38BDF8` luminous focus (`active-focus-glow`) **strictly** for:
  1. The single active exercise on `Today`
  2. The active phase in `Plan → Roadmap`
  3. The active skill path & rung in `Skills`
  (Use `#22C55E` green strictly for completed/unlocked states.)
- **Native Document Scrolling & Ergonomics**:
  - **DO NOT** put `h-screen`, `h-[100dvh]`, `max-h-screen`, `overflow-hidden`, or `overflow-x-hidden` on `html`, `body`, `#root`, or the App shell.
  - Use `min-h-[100dvh]`, `max-w-[430px]`, `overflow-x: clip` (on `html, body` only, never on `#root`), and `pb-28` main padding.
  - Header bar `≤ 52px`, all interactive controls `≥ 44×44px` hit targets, HTML text floor `≥ 12px` (`text-xs`).
  - Lock scroll only while a modal is open via reference-counted `useBodyScrollLock`, with sheets sized `max-h-[85dvh] overflow-y-auto overscroll-contain`.
- **Viewport**: 360px–430px Android-first (`viewport-fit=cover`, `pt-safe`, `pb-safe`), system font stacks only.

## Biomechanical SVG Diagram Rules (Rigid-Bone FK Animated Engine)
- `viewBox="0 0 160 120"`, `groundY = 102`, realistic segment lengths (torso 28–32, upper arm 16–18, forearm 15–17, thigh 19–22, shin 18–21, head radius 5.5).
- Rigid-Bone Forward Kinematics (`ExerciseDiagram.tsx`) with `requestAnimationFrame` ease-in-out ping-pong (paused off-screen & reduced motion), `Animate | Start | Peak` controls, default-off `Guides` toggle, anchored contacts locked to support surfaces, and 100% referential integrity across 117 canonical IDs.

## Verified Local Exercise Media, SVG Fallback & Tap-to-Play Rules
- Store verified animated WebP/GIF clips strictly under `public/media/exercises/<exercise-id>.(gif|webp)` (`<= 450 KB` each, preserving all 8 verified clips untouched). **NO** external hotlinked URLs, **NO** `<a>` hyperlinks to remote GIFs, **NO** CSS `invert()` on WebPs, and **NO** Base64-inlining into JS/TS bundles.
- Workbox excludes `media/exercises/**` from upfront precache and caches `/\/media\/exercises\//` via `CacheFirst` (`exercise-media-v1`).
- `ExerciseVisual.tsx` auto-plays inline with `Clip | Diagram` toggle only when `media.verified` is true and silently falls back to `<ExerciseDiagram />` on error/offline.
- Explicit tap-only `Watch Real Form Demo` inside `ExerciseModal.tsx` (offline-aware, zero autoplay/iframes).
