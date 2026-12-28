# Calisthenics OS — Active Programming Engine PWA

Local-first, Android mobile-first Progressive Web App (PWA) for prescriptive Straight-Arm / Bent-Arm (SA/BA) calisthenics skill programming, bottleneck-driven exercise selection, explicit micro-step bridges, daily Grease the Groove (GtG) priming, and football conditioning integration.

## Highlights
- **Zero timers / zero audio / zero Wake Lock** — static rest cues (`Pair w/ A2 · 90s alt`, `Rest 3m`, `Space sets ≥ 45–60 min apart`) + light touch haptic (`tickHaptic(12)`).
- **Zero tracking clutter** — lightweight `44×44px` set-completion bubbles on `Today` and current rung / micro-step / bottleneck calibration inside `Blueprint` / `Diagnose`.
- **4-Tab Architecture:** `Today` | `GtG` | `Blueprint` (`Skill GPS | Split & Football | Goals & Equipment`) | `Diagnose` (Skill Tree, Bottleneck Calibration, Prilepin Reference, JSON Backup).
- **Bottleneck Diagnostic Engine (`src/engine/bottleneckEngine.ts`):** 13 limiters across all 5 flagship skills (`hspu`, `press_hs`, `front_lever`, `planche`, `muscle_up`) actively rewiring Block B, Block C, rest-period mobility, and GtG hints.
- **112 Verified Exercises / 224 Biomechanical SVG Frames:** `Dual | Start | Peak` toggle, default-off `Guides`, `defaultRole`/`stopRule`/`unlockRule`/`microSteps`, `Rings` off by default, and equipment-filtered lateral swaps.
- **Native Document Scrolling & Offline PWA:** `min-h-[100dvh]`, `overflow-x: clip`, `pb-28`, reference-counted `useBodyScrollLock`, `ErrorBoundary`, `localStorage` (`calisthenics_os_v1`) + JSON backup/restore.

## Tech Stack
- **React 19 + TypeScript (strict) + Vite 6 + Tailwind CSS v4**
- **vite-plugin-pwa** (`autoUpdate`, standalone OLED dark manifest, Workbox offline caching)
- **Vitest** (7/7 suites, 98/98 tests)

## Scripts
```bash
npm install
npm run dev       # Start dev server
npm test          # Run Vitest unit & integrity suite
npm run build     # Typecheck + production PWA build
npm run preview   # Preview production build
```
