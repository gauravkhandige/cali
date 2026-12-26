# AGENTS.md — Calisthenics OS PWA

## Overview
Calisthenics OS is a local-first, Android-first Progressive Web App (PWA) for Straight-Arm / Bent-Arm (SA/BA) calisthenics programming, Grease the Groove (GtG) logging, skill evaluations, phase roadmaps, and football conditioning integration.

## Tech Stack & Config Rules
- **Framework**: React 19 + TypeScript (strict mode, `bundler` moduleResolution, `jsx: react-jsx`, `noEmit: true`) + Vite.
- **Styling**: Tailwind CSS **v4** via `@tailwindcss/vite` plugin, imported in `src/index.css` with `@import "tailwindcss";` and `@theme { ... }`.
  - **DO NOT** create `tailwind.config.js`, `tailwind.config.ts`, or `postcss.config.*`.
- **PWA**: `vite-plugin-pwa` with `registerType: 'autoUpdate'`, standalone portrait manifest (`theme_color: '#090B0E'`, `background_color: '#090B0E'`), icons `pwa-192x192.png`, `pwa-512x512.png`, and `icon.svg`, and Workbox `globPatterns` for offline caching.
- **Persistence**: Local-first `localStorage` under key `calisthenics_os_v1` (`STORAGE_KEY` exported from `src/types/training.ts`), versioned with `SCHEMA_VERSION = 1`.
- **Testing**: Vitest (`vitest.config.ts`, `node` environment, `include: ['src/**/*.test.ts']`).
- **Date/Time Safety**: Always use local wall-clock time helpers from `src/utils/dateUtils.ts` (`getLocalDayIndex`, `getLocalDateKey`). Never use `toISOString().slice(...)` for day-of-week detection or local date keys.

## Commands
- `npm run dev` — Start Vite dev server.
- `npm run build` — Run TypeScript check and production build (`tsc --noEmit && vite build`).
- `npm run preview` — Preview production build locally.
- `npx vitest run` (or `npm test`) — Run unit tests once.
- `npm run test:watch` — Run Vitest in watch mode.

## OLED Dark UI & Mobile-First Rules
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
- **Viewport**: 360px–430px Android-first layout using `min-h-[100dvh]`, `viewport-fit=cover`, safe-area inset classes (`pt-safe`, `pb-safe`), tap-highlight removal, and zero horizontal overflow (`overflow-x: hidden`).
- **Clarity**: Zero medical banners or disclaimer clutter on main workout cards. Keep cervical-safety guidance concise inside exercise details/swaps (`neckSafetyCue`, `cervicalSafeSwapId`).
- **Offline Fonts**: Use system font stacks only (no remote Google Fonts requests).

## Biomechanical SVG Diagram Rules
Every exercise diagram (`ExerciseDiagramSpec`) renders in a consistent coordinate space:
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
- **Referential integrity**: 100% of `exerciseId`, `cervicalSafeSwapId`, and `restMobilityExerciseId` references must resolve to a real `ExerciseDef` entry.
