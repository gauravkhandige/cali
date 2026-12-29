# Calisthenics OS — Guided Programming Engine PWA

Local-first, Android mobile-first Progressive Web App (PWA) for plain-English Straight-Arm / Bent-Arm calisthenics programming, daily Grease the Groove (GtG) practice, bottleneck rewiring, micro-step bridges, football integration, and an in-app Guide & HSPU Walkthrough.

## Highlights
- **Zero timers / zero audio / zero Wake Lock** — static rest cues (`Alternate with A2 · ~90s rest`, `Rest 3 min`, `Space sets ≥ 45–60 min apart`) + light touch haptic (`tickHaptic(12)`).
- **Zero tracking clutter** — lightweight `44×44px` set bubbles on `Today` and current step / limiter calibration inside `Week & Plan` / `Skill Map`.
- **4-Tab Architecture:** `Today` (5-step daily runbook: Prime → Gym → GtG → Physio → Check-In + Quick-Jump pills & Readiness bar) | `Week & Plan` (`Weekly Schedule | 24-Week Roadmap | Goals & Setup`) | `Skill Map` (Skill Trees, `"I'm Stuck Here"` Plateau Solver, Hold Calibrator, JSON Backup) | `Guide` (`How to Use | HSPU Walkthrough` with 1-tap apply).
- **Zero-Jargon & Gym/Home Toggle:** Plain-English formatters (`src/utils/plainEnglish.ts`) and compact `Gym` / `Home` header toggle switching between full gym setup and low parallettes only (`Rings` off by default).
- **3-Tier Hybrid Visual System (112 Exercises):** **8 verified local animated WebP clips** (`public/media/exercises/*.webp`: 7 preserved CC BY-SA 4.0 loops + 1 CC0 `workout-motion-gifs` clip, `Clip | Diagram` toggle, silent SVG fallback, Workbox `CacheFirst`), **104 exercises** rendered via rigid-bone forward-kinematics animated anatomical capsule SVGs (`Animate | Start | Peak`, reduced-motion & off-screen pause, `0.0000px` drift), and an offline-aware **Tap-to-Play `Watch Real Form Demo`** action inside the modal.
- **Native Document Scrolling & Offline PWA:** `min-h-[100dvh]`, `overflow-x: clip`, `pb-28`, reference-counted `useBodyScrollLock`, `ErrorBoundary`, `localStorage` (`calisthenics_os_v1`) + JSON backup/restore.

## Tech Stack
- **React 19 + TypeScript (strict) + Vite 6 + Tailwind CSS v4**
- **vite-plugin-pwa** (`autoUpdate`, standalone OLED dark manifest, Workbox offline caching + `exercise-media-v1` `CacheFirst` route)
- **Vitest** (7/7 suites, 106/106 tests)

## Scripts
```bash
npm install
npm run dev       # Start dev server
npm test          # Run Vitest unit & integrity suite
npm run build     # Typecheck + production PWA build
npm run preview   # Preview production build
```
