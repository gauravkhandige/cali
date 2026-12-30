# Calisthenics OS — Minimal Focus & MED Programming PWA

Local-first, Android mobile-first Progressive Web App (PWA) for **high-efficiency calisthenics skill acquisition**: matte OLED silence where **only active elements glow**, **3 crisp tabs (`Today | Plan | Skills`)**, **5-exercise minimal-effective-dose (MED) gym sessions (`A1/A2 + B1/B2 + C1`)**, dedicated `Gym | GtG` toggle, bottleneck rewiring, explicit micro-step bridges, 24-week roadmap gating, and football conditioning.

## Highlights
- **Single-Focus Luminance & Strict Affordance Contract:** Matte OLED canvas (`#080A0D`), hairline dividers, zero rainbow borders or box-soup. Only the **active exercise** on `Today`, the **active phase** in `Plan → Roadmap`, and the **active skill path & rung** in `Skills` glow (`#38BDF8` sky; `#22C55E` green strictly for completed/unlocked). Static metadata, labels, and foundation roots stay flat/unboxed (`static-meta`), while every tappable control uses `≥ 44×44px` hit targets, tactile raised surfaces, and keyboard `:focus-visible` sky rings.
- **OG2-Informed Statics, Tendon Budget & Safety Engine:**
  - Tiered Prilepin isometric dosing (`≤8s`, `9–20s`, `≥21s`) plus dedicated `'eccentric'` OG2 cluster negative zone (`2–3 × 2–3`, `Rest 3m+`).
  - `graduateSkill()` scales `maxHoldSec` / `maxReps` upward to prevent phantom carryover and engages a 4-week post-graduation tendon ramp (`W3 ≤ 72% max`).
  - Cross-session **48h SA + GtG tendon budget** detects Planche GtG + Back Lever biceps-tendon clashes and daily 1RM MU elbow overload, trims SA dynamic movements under `tendons_tender`, and ships safe sub-max GtG defaults (`gtg_pl_tuck 4×4s`, `gtg_mu_high_pull 4×2`).
  - **0 Home-mode equipment leaks** (bar/bench/box fallbacks across warm-ups & main workouts across all 5 goals).
- **Coach Priority Advisor (`recommendSkillPriority`):** Benchmark-aware priority suggestion surfaced quietly in `Plan → Goals` and as a whisper link under the **Push / Core / Pull Skill Tree** (`ConstellationSkillMap`), with 1-tap `Apply` (Undo toast) and `Dismiss`.
- **3-Tab Minimal Layout:**
  - `Today`: `50px` matte header (`P# · W#` + `● 100%` opening `SessionSetupSheet`), borderless `Mo–Su` strip, **`Gym | GtG` toggle** (zero GtG clutter in Gym mode). Gym mode opens immediately with `A1` above the fold: slim 1-line `Prime`, **5 surgical exercises max** (`A1/A2` skill pair + `B1/B2` transfer pair + `C1` weak-link finisher) with **auto-advancing active spotlight**, slim 1-line `Physio`, and quiet 1-line check-in (`Easy · Dialed · Broke · Tight`).
  - `Plan`: `Schedule` (flat matte 7-day calendar + Recovery Guard + Football A/B), `Roadmap` (future phases locked behind Graduation Gates; **Week 4 Gate Test Mode** with **inline max-hold / max-reps retest** auto-redosing Phase N+1 + glowing `Start Phase N+1`), `Goals` (Coach Priority suggestion, Primary/Secondary/Maintenance, 1-tap `HSPU + Press Blueprint`, Equipment; `Rings` off by default).
  - `Skills`: Unified **Push / Core / Pull Skill Tree (`ConstellationSkillMap`)** (only active branch glows; unboxed foundation roots), matte vertical skill ladder with explicit `Set Current` buttons, collapsed-by-default `"I'm Stuck"` plateau solver & Hold Calibrator, and JSON Backup/Restore (recomputes `readyToGraduate` & sanitizes `plancheLeanCm` on import).
- **Zero timers / zero audio / zero Wake Lock / zero tracking clutter** — static rest cues + light touch haptic (`tickHaptic(12)`), `≥ 44×44px` set bubbles only.
- **3-Tier Hybrid Visual System (112 Exercises):** **8 verified local animated WebP clips** (`public/media/exercises/*.webp`, Workbox `CacheFirst`), **104 rigid-bone FK animated anatomical SVGs** (`Animate | Start | Peak`, `0.0000px` drift), and offline-aware **Tap-to-Play `Watch Real Form Demo`**.
- **Smart Skip-Day Rebalancing:** `Skip` → `Shift This Week Forward`, `Park on Rest Day`, or `Clean Skip & Recover` (undoable via `Undo`, plus `Repeat W{n}` wave-safety prompt at ≥ 2 skipped workouts).

## Tech Stack
- **React 19 + TypeScript (strict) + Vite 6 + Tailwind CSS v4**
- **vite-plugin-pwa** (`autoUpdate`, standalone OLED dark manifest `#080A0D`, Workbox offline caching + `exercise-media-v1` `CacheFirst` route)
- **Vitest** (8/8 suites, 130/130 tests)

## Scripts
```bash
npm install
npm run dev       # Start dev server
npm test          # Run Vitest unit & integrity suite
npm run build     # Typecheck + production PWA build
npm run preview   # Preview production build
```
