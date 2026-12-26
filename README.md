# Calisthenics OS — SA/BA Planner & GtG PWA

Offline-first, Android mobile-first Progressive Web App (PWA) for structured 24-week Straight-Arm / Bent-Arm (SA/BA) calisthenics skill acquisition, daily Grease the Groove (GtG) training, Prilepin isometric dosing, 3:1 wave progression, and decoupled football conditioning.

## Key Features
- **Zero timers / zero audio / zero Wake Lock** — static rest cues (`Pair w/ A2 · 90s alt`, `Rest 3m`) + light touch haptic (`tickHaptic(12)`).
- **4-Tab Architecture:** `Workout` | `GtG` | `Program` | `Evaluate` (with Football lower-body modules & Weekly Split inside `Program`, JSON Backup inside `Evaluate`).
- **Native Document Scrolling** — `min-h-[100dvh]`, `overflow-x: clip`, `pb-28` main padding, modal-only body scroll lock.
- **Elite Methodology Schema (`ExercisePrescription`)** — 100 verified exercises / 200 2-frame SVG diagrams, explicit 3:1 weekly wave overload (`W1` Accumulation → `W2` Volume → `W3` Peak → `W4` Deload), Block C weak-link tension carryover, dynamic intensity scaling (`100%`, `85%`, `C-Safe`).

## Tech Stack
- **React 19 + TypeScript (strict) + Vite 6**
- **Tailwind CSS v4** (`@tailwindcss/vite` + `@theme` OLED dark tokens)
- **vite-plugin-pwa** (`autoUpdate`, standalone dark manifest, Workbox offline caching)
- **Local-first persistence** (`localStorage` key `calisthenics_os_v1` + JSON backup/restore)
- **Vitest** (date mapping, Prilepin math, 24-week wave compiler, zero-timer audit, 100% referential & SVG integrity)

## Scripts
```bash
npm install
npm run dev       # Start dev server
npm test          # Run Vitest unit & integrity suite
npm run build     # Typecheck + production PWA build
npm run preview   # Preview production build
```
