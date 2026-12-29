import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Lightbulb,
  Sparkles,
} from 'lucide-react';
import {
  HOW_TO_USE_SECTIONS,
  HSPU_24WEEK_LADDER,
  HSPU_ADJUSTMENT_EXAMPLES,
  HSPU_PHASE1_WAVE,
  HSPU_WEEK_BLUEPRINT,
} from '../data/guideData';
import { tickHaptic } from '../utils/haptics';

export interface GuideViewProps {
  onApplyHspuBlueprint: () => void;
  onJumpToToday: () => void;
}

type GuideSubTab = 'how' | 'hspu';

const WEEK_TAG_STYLE: Record<
  'sa' | 'ba' | 'football' | 'rest',
  { dot: string; badge: string; label: string }
> = {
  sa: {
    dot: 'bg-sa',
    badge: 'border-sa/40 bg-sa/12 text-sa',
    label: 'Holds',
  },
  ba: {
    dot: 'bg-ba',
    badge: 'border-ba/40 bg-ba/12 text-ba',
    label: 'Strength',
  },
  football: {
    dot: 'bg-football',
    badge: 'border-football/40 bg-football/12 text-football',
    label: 'Football',
  },
  rest: {
    dot: 'bg-ink-dim',
    badge: 'border-border-dim bg-surface-raised text-ink-muted',
    label: 'Rest',
  },
};

export function GuideView({
  onApplyHspuBlueprint,
  onJumpToToday,
}: GuideViewProps) {
  const [subTab, setSubTab] = useState<GuideSubTab>('how');
  const [openSectionId, setOpenSectionId] = useState<string>(
    HOW_TO_USE_SECTIONS[0]?.id ?? 'daily-order'
  );

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <section className="rounded-xl border border-gtg/35 bg-surface p-3.5">
        <div className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-gtg">
          <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
          <span>In-App Playbook</span>
        </div>
        <h1 className="mt-1 text-[17px] font-bold tracking-tight text-ink">
          Guide &amp; HSPU Walkthrough
        </h1>
        <p className="mt-0.5 text-xs leading-snug text-ink-muted">
          Plain-English rules for your daily order, weekly recovery, and a full 24-week HSPU example.
        </p>
      </section>

      {/* Sub-Tabs */}
      <div
        role="tablist"
        aria-label="Guide sections"
        className="grid grid-cols-2 gap-1.5 rounded-xl border border-border-dim bg-surface p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'how'}
          onClick={() => {
            tickHaptic(12);
            setSubTab('how');
          }}
          className={`flex min-h-[44px] items-center justify-center rounded-lg px-2 text-xs font-bold transition active:scale-[0.97] ${
            subTab === 'how'
              ? 'border border-gtg/50 bg-gtg/15 text-gtg'
              : 'border border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          How to Use
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'hspu'}
          onClick={() => {
            tickHaptic(12);
            setSubTab('hspu');
          }}
          className={`flex min-h-[44px] items-center justify-center rounded-lg px-2 text-xs font-bold transition active:scale-[0.97] ${
            subTab === 'hspu'
              ? 'border border-sa/50 bg-sa/15 text-sa'
              : 'border border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          HSPU Walkthrough
        </button>
      </div>

      {/* ─── TAB A: HOW TO USE ─── */}
      {subTab === 'how' && (
        <div className="space-y-2.5">
          {HOW_TO_USE_SECTIONS.map((section) => {
            const expanded = openSectionId === section.id;
            return (
              <section
                key={section.id}
                className="overflow-hidden rounded-xl border border-border-dim bg-surface"
              >
                <button
                  type="button"
                  onClick={() => {
                    tickHaptic(12);
                    setOpenSectionId((prev) => (prev === section.id ? '' : section.id));
                  }}
                  aria-expanded={expanded}
                  className="flex min-h-[54px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition active:bg-surface-raised"
                >
                  <span className="min-w-0 flex-1 text-sm font-bold leading-snug text-ink">
                    {section.title}
                  </span>
                  {expanded ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-ink-muted" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
                  )}
                </button>

                {expanded && (
                  <div className="space-y-3 border-t border-border-dim bg-canvas/55 p-3.5">
                    <p className="text-xs leading-relaxed text-ink-muted">
                      {section.summary}
                    </p>
                    <ul className="space-y-2">
                      {section.bullets.map((bullet, idx) => (
                        <li
                          key={`${section.id}-${idx}`}
                          className="flex items-start gap-2 text-xs leading-relaxed text-ink"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gtg"
                          />
                          <span>{bullet}</span>
                        </li>
                      ))}
                    </ul>
                    {section.callout && (
                      <div className="flex items-start gap-2 rounded-xl border border-sa/35 bg-sa/10 p-3 text-xs leading-snug text-ink">
                        <Lightbulb
                          className="mt-0.5 h-4 w-4 shrink-0 text-sa"
                          strokeWidth={2.2}
                        />
                        <span>{section.callout}</span>
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                setSubTab('hspu');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex min-h-[46px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-sa/45 bg-sa/12 px-3 text-xs font-bold text-sa transition hover:bg-sa/18 active:scale-[0.97]"
            >
              <span>HSPU Example</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2.3} />
            </button>
            <button
              type="button"
              onClick={() => {
                tickHaptic(12);
                onJumpToToday();
              }}
              className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface px-3 text-xs font-bold text-ink transition hover:border-gtg/45 active:scale-[0.97]"
            >
              <span>Go to Today</span>
            </button>
          </div>
        </div>
      )}

      {/* ─── TAB B: HSPU WALKTHROUGH ─── */}
      {subTab === 'hspu' && (
        <div className="space-y-3.5">
          {/* Step 1: Goal & Bottleneck Setup */}
          <section className="space-y-2.5 rounded-xl border border-sa/40 bg-surface p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-sa">
              <Compass className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span>Step 1 · Goal Setup</span>
            </div>
            <h2 className="text-sm font-bold text-ink">
              Starting from Elevated Pike Push-Ups + 5s Handstand
            </h2>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-border-dim bg-canvas/75 p-2.5">
                <div className="font-mono text-xs font-semibold text-sa">Primary Goal</div>
                <div className="mt-0.5 font-bold text-ink">Handstand Push-Up</div>
              </div>
              <div className="rounded-lg border border-border-dim bg-canvas/75 p-2.5">
                <div className="font-mono text-xs font-semibold text-ba">Secondary Goal</div>
                <div className="mt-0.5 font-bold text-ink">Press-to-Handstand</div>
              </div>
              <div className="rounded-lg border border-border-dim bg-canvas/75 p-2.5">
                <div className="font-mono text-xs font-semibold text-gtg">Daily Practice (GtG)</div>
                <div className="mt-0.5 font-bold text-ink">HS · Tuck PL · MU</div>
              </div>
              <div className="rounded-lg border border-border-dim bg-canvas/75 p-2.5">
                <div className="font-mono text-xs font-semibold text-football">Maintenance</div>
                <div className="mt-0.5 font-bold text-ink">Front &amp; Back Lever</div>
              </div>
            </div>
          </section>

          {/* Step 2: Real Week Mon–Sun */}
          <section className="space-y-2.5 rounded-xl border border-border-dim bg-surface p-3.5">
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
              Step 2 · A Real Week (Mon–Sun)
            </div>
            <div className="space-y-2">
              {HSPU_WEEK_BLUEPRINT.map((row) => {
                const style = WEEK_TAG_STYLE[row.tag];
                return (
                  <div
                    key={row.day}
                    className="rounded-xl border border-border-dim bg-canvas/75 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-bold text-ink">
                        <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                        <span>{row.day}</span>
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-xs font-semibold leading-none ${style.badge}`}
                      >
                        {style.label}
                      </span>
                    </div>
                    <div className="mt-1.5 space-y-1 text-ink-muted">
                      <div>
                        <span className="font-semibold text-ink">AM: </span>
                        {row.morning}
                      </div>
                      <div>
                        <span className="font-semibold text-gtg">GtG: </span>
                        {row.gtg}
                      </div>
                      <div>
                        <span className="font-semibold text-ink">PM: </span>
                        {row.evening}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Step 3: Phase 1 4-Week Wave */}
          <section className="space-y-2.5 rounded-xl border border-border-dim bg-surface p-3.5">
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
              Step 3 · Inside Phase 1 (4-Week Wave)
            </div>
            <div className="space-y-2">
              {HSPU_PHASE1_WAVE.map((wave) => {
                const isDeload = wave.stage.includes('Deload');
                return (
                  <div
                    key={wave.week}
                    className={`rounded-xl border px-3 py-2.5 text-xs ${
                      isDeload
                        ? 'border-deload/45 bg-deload/10'
                        : 'border-border-dim bg-canvas/75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-bold ${isDeload ? 'text-deload' : 'text-ink'}`}
                      >
                        {wave.week} · {wave.stage}
                      </span>
                      <span className="font-mono text-xs text-ink-muted">
                        {wave.effort}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-xs font-semibold text-ink">
                      {wave.prescription}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Step 4: Full 24-Week Ladder */}
          <section className="space-y-2.5 rounded-xl border border-border-dim bg-surface p-3.5">
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
              Step 4 · Full 24-Week HSPU Ladder
            </div>
            <ol className="relative space-y-2.5">
              {HSPU_24WEEK_LADDER.map((step, idx) => {
                const isLast = idx === HSPU_24WEEK_LADDER.length - 1;
                return (
                  <li key={step.phase} className="relative pl-8">
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-[-12px] left-[11px] top-7 w-[2px] bg-sa/40"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border font-mono text-xs font-bold ${
                        isLast
                          ? 'border-done bg-done/20 text-done'
                          : 'border-sa/60 bg-sa/15 text-sa'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="rounded-xl border border-border-dim bg-canvas/75 p-2.5 text-xs">
                      <div className="font-mono text-xs font-semibold text-sa">
                        {step.phase}
                      </div>
                      <div className="mt-0.5 font-bold leading-snug text-ink">
                        {step.exercise}
                      </div>
                      <div className="mt-1 leading-snug text-ink-muted">
                        {step.bridge}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          {/* Step 5: Real-World Adjustments */}
          <section className="space-y-2.5 rounded-xl border border-border-dim bg-surface p-3.5">
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
              Step 5 · Dynamic Adjustments
            </div>
            <div className="space-y-2">
              {HSPU_ADJUSTMENT_EXAMPLES.map((ex) => (
                <div
                  key={ex.title}
                  className="space-y-1.5 rounded-xl border border-border-dim bg-canvas/75 p-3 text-xs leading-snug"
                >
                  <div className="font-bold text-ink">{ex.title}</div>
                  <div className="text-sa">
                    <span className="font-semibold">Action: </span>
                    {ex.action}
                  </div>
                  <div className="text-ink-muted">
                    <span className="font-semibold text-ink">What changes: </span>
                    {ex.result}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 1-Tap Apply Blueprint Button */}
          <button
            type="button"
            onClick={() => {
              tickHaptic(12);
              onApplyHspuBlueprint();
            }}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-sa px-4 text-sm font-bold text-canvas transition hover:opacity-95 active:scale-[0.98]"
          >
            <Sparkles className="h-4 w-4 shrink-0" strokeWidth={2.4} />
            <span>Apply This HSPU Blueprint Now</span>
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2.3} />
          </button>
        </div>
      )}
    </div>
  );
}

export default GuideView;
