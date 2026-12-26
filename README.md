# Calisthenics OS — SA/BA Planner & GtG PWA

Offline-first, Android mobile-first Progressive Web App (PWA) for structured 24-week Straight-Arm / Bent-Arm (SA/BA) calisthenics skill acquisition, daily Grease the Groove (GtG) training, Prilepin isometric dosing, phase graduation gates, and decoupled football conditioning.

## Tech Stack
- **React 19 + TypeScript (strict) + Vite 6**
- **Tailwind CSS v4** (`@tailwindcss/vite` + `@theme` OLED dark tokens)
- **vite-plugin-pwa** (`autoUpdate`, standalone dark manifest, Workbox offline caching)
- **Local-first persistence** (`localStorage` key `calisthenics_os_v1` + JSON backup/restore)
- **Vitest** (date mapping, Prilepin math, 24-week program compiler, 100% referential & SVG geometry integrity)

## Scripts
```bash
npm install
npm run dev       # Start dev server
npm test          # Run Vitest unit & integrity suite
npm run build     # Typecheck + production PWA build
npm run preview   # Preview production build
```
