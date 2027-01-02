import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { tickHaptic } from '../utils/haptics';

export interface PlaybookSheetProps {
  open: boolean;
  onClose: () => void;
  onApplyBlueprint: () => void;
}

type PlaybookTab = 'how' | 'example';

interface AccordionItem {
  id: string;
  title: string;
  subtitle?: string;
  lines: string[];
}

const HOW_IT_WORKS_SECTIONS: AccordionItem[] = [
  {
    id: 'daily_order',
    title: '1. Daily Order',
    subtitle: 'Prime → 5-Exercise Gym → Smart GtG → PM Physio',
    lines: [
      'Start with the 5-min Activation Prime (1 light set each of shrugs, rows, rotator cuff, and wrist prep — never fatigues stabilizers before skills).',
      'Run the 5-exercise MED gym session (A1/A2 skill pair, B1/B2 transfer pair, C1 armor finisher) in under 55 minutes using static rest cues (Alt 90s / Rest 3m).',
      'Spread crisp Grease the Groove (GtG) sets across the day (45–60 min apart, stop fresh).',
      'Finish full 3×30s neck extensions, rows, lateral raises, stretches, and heat/cold in PM Physio so C5–C7 stabilizers are never pre-fatigued.',
    ],
  },
  {
    id: 'wave_combos',
    title: '2. 3:1 Wave & W2–3 Dropset Combos',
    subtitle: 'Pure holds W1 · Combos W2–W3 · Deload W4',
    lines: [
      'Week 1 (Base): clean single holds or strict reps so joint geometry locks in first.',
      'Weeks 2–3 (Build & Peak): if a straight-arm static skill has max hold < 6s or plateaus in Bridge mode, the slot auto-upgrades in place into an Iliesse/Onizuka mechanical dropset or dynamic-to-static combo (full 3–4m rest).',
      'Week 4 (Deload & Test): sets drop ~40% so tendons absorb gains ahead of Gate Tests.',
    ],
  },
  {
    id: 'smart_gtg',
    title: '3. Smart GtG Rotation & 48h Tendon Guard',
    subtitle: 'Auto-rotates by Straight-Arm vs. Bent-Arm / Rest',
    lines: [
      'Straight-Arm days (SA-A / SA-B): Freestanding Handstand Kick-Ups & Explosive High Pulls run first; Tuck Planche GtG pauses quietly under the 48h tendon guard (tap Include Anyway if fresh).',
      'Bent-Arm & Rest days: Freestanding HS + Low-Parallette Tuck Planche (40–50% crisp holds, stop fresh) run cleanly.',
      'Football Match days & W4 Deload: GtG auto-tapers with a 1-tap Full override.',
    ],
  },
  {
    id: 'micro_fixer',
    title: '4. Micro-Steps & In-Modal Form Fixer',
    subtitle: 'Zero logging spreadsheets needed',
    lines: [
      'Tap any exercise card to open its diagram/clip, then adjust − / + micro-steps inside To level up (seam-crossing seamlessly shifts to the prior/next rung without duplicating A1/A2).',
      'Open Fix Form Break inside the exercise modal to pin 1 active fault cue (Elbows bent, Shoulders sank, Hips piked/sagged, or Wrists / tendons felt it).',
      'Wrist/tendon flags protect tissue via the 24-Hour Tendon Rule and never penalize your Strength Soft Score.',
    ],
  },
];

const EXAMPLE_SECTIONS: AccordionItem[] = [
  {
    id: 'baseline',
    title: 'Starting Baseline',
    subtitle: 'Elevated Pike PU + 5s HS → Free HSPU + Pike Press',
    lines: [
      'Strength: +15 kg pull-ups (6), +15 kg dips (6–7), +20 kg decline push-ups, 1 strict bar MU.',
      'Closed-Leg Path (ON by default): skips straddle/pancake press variations to build pure pike compression, tuck press, and box-elevated pike press.',
      'Goals: Primary HSPU · Secondary Press-to-HS · Maintenance FL/BL · Smart GtG HS/Planche/High Pull.',
    ],
  },
  {
    id: 'week_layout',
    title: 'Real Mon–Sun Week',
    subtitle: '72h elbow recovery + Wed/weekend football fresh',
    lines: [
      'Mon · Straight-Arm A: Pike Press / Tiptoe Float + FL/BL maint + SA armor. GtG pauses Tuck Planche (HS + High Pulls active).',
      'Tue · Bent-Arm A: Parallette Box Pike PU + FL Row + Partial HSPU + Dip carryover. GtG enables HS + Tuck Planche (40–50%).',
      'Wed · Football Match (~90m): GtG auto-tapers to 1–2 light crisp feeler sets.',
      'Thu · Straight-Arm B: Press volume + HS balance + BL maint. GtG pauses Tuck Planche.',
      'Fri · Bent-Arm B: HSPU negative/partial + weighted pull + PPPU/armor. GtG enables HS + Tuck Planche.',
      'Sat · Football Match · Sun · Full Rest & Mobility (active pike compression, HS/Planche/MU GtG).',
    ],
  },
  {
    id: 'phase1_wave',
    title: 'Phase 1 Wave (W1 → W4)',
    subtitle: 'Includes W2–3 dynamic-to-static combo example',
    lines: [
      'W1 Base: Pure single holds/reps (Box Pike 4×3 @ 3-1-X; Wall Press Tuck Neg 3×2 @ 4-0-X).',
      'W2 Build: +volume & density; if Press/Planche max hold < 6s, slot upgrades to 3 × Combo · 2+5s (Slow 5s Wall Pike Negative × 2 → 5s Tiptoe Float, Rest 3–4m).',
      'W3 Peak: Peak tempo/combo (3 × Combo · 3s→4s→6s on Planche/FL or lighter pad/band on HSPU).',
      'W4 Deload & Test: ~40% fewer sets, crisp speed, unlock Phase 2 Gate Test.',
    ],
  },
  {
    id: 'closed_ladder',
    title: 'Closed-Leg Progression Ladder',
    subtitle: 'Tier 3 keystone unlocks feeding Tier 4–5 statics',
    lines: [
      'HSPU: Elevated Pike → Dead-Stop Box Pike → 5s CTW Negatives → 3/2/1-Pad Wall HSPU → Full Wall → Free Neg → Freestanding HSPU.',
      'Pike Press (Closed-Leg): Active Seated Pike Compression → Wall Tiptoe Float → Wall/Floor Tuck Press → Box-Elevated Pike Press → Floor Pike Press.',
    ],
  },
  {
    id: 'dynamic_adjust',
    title: 'Two Real Dynamic Adjustments',
    subtitle: 'Form break & C5–C7 tight desk day',
    lines: [
      'Form break (elbows bend on press): Tap exercise → Fix Form Break → Elbows bent. Modal pins 1 cue ("Lock elbows to 0° straight"), softens Soft Score, and steers Bridge focus in Block B/C.',
      'Neck feels tight after desk work: Tap header ● 100% → C-Safe for 1 session (swaps inverted axial load to elevated pike/compression), then back to 100% next workout.',
    ],
  },
];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.offsetParent !== null);
}

export function PlaybookSheet({
  open,
  onClose,
  onApplyBlueprint,
}: PlaybookSheetProps) {
  const [tab, setTab] = useState<PlaybookTab>('how');
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && sheetRef.current) {
        const focusable = getFocusableElements(sheetRef.current);
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      prevFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const sections = tab === 'how' ? HOW_IT_WORKS_SECTIONS : EXAMPLE_SECTIONS;

  const toggleSection = (id: string) => {
    tickHaptic(12);
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Training Playbook"
    >
      <div
        ref={sheetRef}
        className="matte-panel flex max-h-[85dvh] w-full max-w-[430px] flex-col rounded-t-3xl border-b-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sheet header */}
        <div className="shrink-0 rounded-t-3xl border-b border-white/[0.06] px-4 pb-3 pt-3">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="static-meta min-w-0">
              <h2 className="text-[16px] font-bold tracking-tight text-ink">
                Playbook
              </h2>
              <p className="text-xs text-ink-dim">
                Zero-fluff guide · tap any section to expand
              </p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close playbook"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.10] bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Playbook sections"
            className="mt-3 grid grid-cols-2 rounded-xl bg-canvas p-1 ring-1 ring-white/[0.06]"
          >
            {(
              [
                { id: 'how', label: 'How It Works' },
                { id: 'example', label: 'HSPU + Pike Press Example' },
              ] as const
            ).map((pill) => {
              const active = tab === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    tickHaptic(12);
                    setTab(pill.id);
                  }}
                  className={`min-h-[44px] rounded-lg px-2 text-xs font-bold leading-tight transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60 ${
                    active
                      ? 'bg-surface-raised text-ink ring-1 ring-white/10'
                      : 'text-ink-dim hover:text-ink-muted'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2">
          <div className="divide-y divide-white/[0.06]">
            {sections.map((section) => {
              const isExpanded = Boolean(openIds[section.id]);
              return (
                <div key={section.id} className="py-1">
                  <button
                    type="button"
                    onClick={() => toggleSection(section.id)}
                    aria-expanded={isExpanded}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl px-1 text-left transition active:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-ink">
                        {section.title}
                      </span>
                      {section.subtitle && (
                        <span className="block truncate text-xs text-ink-dim">
                          {section.subtitle}
                        </span>
                      )}
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-ink-dim" aria-hidden="true" />
                    )}
                  </button>

                  {isExpanded && (
                    <ul className="static-meta space-y-2 px-1 pb-3 pt-1">
                      {section.lines.map((line, idx) => (
                        <li
                          key={`${section.id}-${idx}`}
                          className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted"
                        >
                          <span
                            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sa/70"
                            aria-hidden="true"
                          />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>

          {tab === 'example' && (
            <div className="border-t border-white/[0.06] pt-3">
              <button
                type="button"
                onClick={() => {
                  tickHaptic(12);
                  onApplyBlueprint();
                  onClose();
                }}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-sa/45 bg-sa/12 px-4 text-xs font-bold text-sa transition hover:bg-sa/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sa/60"
              >
                <Sparkles className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                <span>Apply HSPU + Pike Press Blueprint</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default PlaybookSheet;
