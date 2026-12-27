# Calisthenics OS — SA/BA Planner & GtG PWA

Offline-first, Android mobile-first Progressive Web App (PWA) for structured 24-week Straight-Arm / Bent-Arm (SA/BA) calisthenics skill acquisition, daily Grease the Groove (GtG) training, Prilepin isometric dosing, 3:1 wave progression, and decoupled football conditioning.

## Highlights
- **Zero timers / zero audio / zero Wake Lock** — static rest cues (`Pair w/ A2 · 90s alt`, `Rest 3m`), superset `UP NEXT` auto-highlighting, and light touch haptic (`tickHaptic(12)`).
- **4-Tab Architecture:** `Workout` | `GtG` | `Program` | `Evaluate` (with Football lower-body modules, Equipment Profile, Weekly Split, and Interference Engine inside `Program`; Skill Radar, 12-Week Consistency Heatmap, Prilepin Reference, and JSON Backup inside `Evaluate`).
- **112 Verified Exercises / 224 Biomechanical SVG Frames:** `band`, `rings`, `weightBelt`, `foot`, `comPlumb`, micro-annotations, interactive `Dual` / `Animate` pose lerp toggle, 99 lateral equipment swaps, searchable Library sheet, and sticky set-logging modal footer.
- **Native Document Scrolling & Resilience:** `min-h-[100dvh]`, `overflow-x: clip`, `pb-28` main padding, dual `html`/`body` modal scroll lock with focus traps, React `ErrorBoundary` with backup recovery, `beforeinstallprompt` Install pill, and Workbox `navigateFallbackDenylist`.
- **Elite Methodology Engine:** Prilepin sub-failure dosing (`W3 <= 82%` peak safety), explicit 3:1 weekly wave overload, Block C weak-link tension carryover, dynamic intensity scaling (`100%`, `85%`, `C-Safe`), auto-graduation (`graduateSkill`), GtG deload/match tapering, and cross-week safe logging with Undo toasts.

## Tech Stack & Performance
- **React 19 + TypeScript (strict) + Vite 6** (`React.lazy` code-splitting; `index.js` ~175 kB / 49 kB gzip)
- **Tailwind CSS v4** (`@tailwindcss/vite` + `@theme` OLED dark tokens, WCAG AA contrast)
- **vite-plugin-pwa** (`autoUpdate`, standalone dark manifest, Workbox offline caching)
- **Local-first persistence** (`localStorage` key `calisthenics_os_v1` + hardened schema migrations & JSON backup/restore)
- **Vitest** (80/80 tests across 6 suites)

## Scripts
```bash
npm install
npm run dev       # Start dev server
npm test          # Run Vitest unit & integrity suite
npm run build     # Typecheck + production PWA build
npm run preview   # Preview production build
```
