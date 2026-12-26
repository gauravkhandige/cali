import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clock,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  playCountdownBeep,
  playHoldTick,
  playRestCompleteChime,
  playSetCompleteFeedback,
  unlockAudio,
  vibrate,
} from '../utils/audioHaptics';

export interface TimerSummary {
  restRemaining: number | null;
  sessionRunning: boolean;
  sessionRemaining: number;
  holdRunning?: boolean;
  holdPhase?: 'idle' | 'prep' | 'holding' | 'paused';
  holdElapsed?: number;
}

export interface ActiveRestSignal {
  seconds: number;
  nonce: number;
  label?: string;
}

export interface ActiveHoldSignal {
  targetSec: number;
  nonce: number;
  label?: string;
}

export interface TimerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  sessionCapMinutes?: number;
  activeRestSignal?: ActiveRestSignal | null;
  activeHoldSignal?: ActiveHoldSignal | null;
  audioMuted: boolean;
  onToggleMute: () => void;
  onTimerSummaryChange?: (summary: TimerSummary) => void;
}

export interface ActiveTimerPillProps {
  restRemaining: number | null;
  sessionRunning: boolean;
  sessionRemaining: number;
  onOpen: () => void;
}

type HoldPhase = 'idle' | 'prep' | 'holding' | 'paused';

const REST_PRESETS: Array<{ label: string; seconds: number }> = [
  { label: '30s', seconds: 30 },
  { label: '60s', seconds: 60 },
  { label: '90s', seconds: 90 },
  { label: '2m', seconds: 120 },
  { label: '3m', seconds: 180 },
];

function formatMmSs(totalSec: number): string {
  const clamped = Math.max(0, Math.ceil(totalSec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ActiveTimerPill({
  restRemaining,
  sessionRunning,
  sessionRemaining,
  onOpen,
}: ActiveTimerPillProps) {
  const showRest = restRemaining !== null && restRemaining > 0;
  if (!showRest && !sessionRunning) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`mx-auto flex min-h-[36px] items-center gap-2 rounded-full border px-3 py-1 font-mono text-[11px] font-bold tabular-nums shadow-lg transition active:scale-[0.97] ${
        showRest
          ? 'border-done/50 bg-canvas/95 text-done'
          : 'border-sa/45 bg-canvas/95 text-sa'
      }`}
    >
      <Timer className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
      {showRest ? (
        <span>REST {formatMmSs(restRemaining)}</span>
      ) : (
        <span>CAP {formatMmSs(sessionRemaining)}</span>
      )}
    </button>
  );
}

export function TimerDrawer({
  isOpen,
  onClose,
  sessionCapMinutes = 60,
  activeRestSignal = null,
  activeHoldSignal = null,
  audioMuted,
  onToggleMute,
  onTimerSummaryChange,
}: TimerDrawerProps) {
  const sessionCapSec = Math.max(60, Math.round(sessionCapMinutes * 60));

  // 1) Session cap timer state (wall-clock anchored for drift-free Android backgrounding)
  const [sessionRunning, setSessionRunning] = useState(false);
  const [sessionElapsedSec, setSessionElapsedSec] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);
  const sessionStartMsRef = useRef<number | null>(null);
  const sessionAccumMsRef = useRef<number>(0);
  const sessionDoneNotifiedRef = useRef<boolean>(false);

  // 2) Rest countdown timer state
  const [restRunning, setRestRunning] = useState(false);
  const [restTotalSec, setRestTotalSec] = useState(90);
  const [restRemainingSec, setRestRemainingSec] = useState(0);
  const [restLabel, setRestLabel] = useState<string>('');
  const [restDone, setRestDone] = useState(false);
  const restEndMsRef = useRef<number | null>(null);
  const lastRestNonceRef = useRef<number | null>(null);

  // 3) Hands-free hold stopwatch state
  const [holdPhase, setHoldPhase] = useState<HoldPhase>('idle');
  const [holdTargetSec, setHoldTargetSec] = useState(20);
  const [holdLabel, setHoldLabel] = useState<string>('Isometric Hold');
  const [prepCountdown, setPrepCountdown] = useState(3);
  const [holdElapsedMs, setHoldElapsedMs] = useState(0);
  const [holdTargetReached, setHoldTargetReached] = useState(false);
  const prepStartMsRef = useRef<number | null>(null);
  const lastPrepBeepRef = useRef<number>(0);
  const holdStartMsRef = useRef<number | null>(null);
  const holdAccumMsRef = useRef<number>(0);
  const lastTickSecRef = useRef<number>(0);
  const holdTargetHitRef = useRef<boolean>(false);
  const lastHoldNonceRef = useRef<number | null>(null);

  const lastSummaryRef = useRef<string>('');

  const startRestCountdown = useCallback((seconds: number, label = '') => {
    const safeSec = Math.max(5, Math.round(seconds));
    setRestTotalSec(safeSec);
    setRestRemainingSec(safeSec);
    setRestLabel(label);
    setRestDone(false);
    restEndMsRef.current = Date.now() + safeSec * 1000;
    setRestRunning(true);
  }, []);

  // React to incoming rest signals from exercise set logging
  useEffect(() => {
    if (!activeRestSignal || activeRestSignal.nonce === lastRestNonceRef.current) {
      return;
    }
    lastRestNonceRef.current = activeRestSignal.nonce;
    startRestCountdown(activeRestSignal.seconds, activeRestSignal.label ?? '');
  }, [activeRestSignal, startRestCountdown]);

  // React to incoming hold stopwatch signals from isometric exercise cards/modals
  useEffect(() => {
    if (!activeHoldSignal || activeHoldSignal.nonce === lastHoldNonceRef.current) {
      return;
    }
    lastHoldNonceRef.current = activeHoldSignal.nonce;
    const safeTarget = Math.max(5, Math.min(300, Math.round(activeHoldSignal.targetSec)));
    setHoldTargetSec(safeTarget);
    setHoldLabel(activeHoldSignal.label ?? 'Isometric Hold');
    setHoldPhase('idle');
    setHoldElapsedMs(0);
    setHoldTargetReached(false);
    setPrepCountdown(3);
    prepStartMsRef.current = null;
    holdStartMsRef.current = null;
    holdAccumMsRef.current = 0;
    lastPrepBeepRef.current = 0;
    lastTickSecRef.current = 0;
    holdTargetHitRef.current = false;
  }, [activeHoldSignal]);

  // Main unified clock loop (active only while at least one timer is running)
  const anyActive =
    sessionRunning || restRunning || holdPhase === 'prep' || holdPhase === 'holding';

  useEffect(() => {
    if (!anyActive) {
      return;
    }

    const tick = () => {
      const now = Date.now();

      // Session cap
      if (sessionRunning && sessionStartMsRef.current !== null) {
        const totalMs = sessionAccumMsRef.current + (now - sessionStartMsRef.current);
        const clampedSec = Math.min(sessionCapSec, totalMs / 1000);
        setSessionElapsedSec(clampedSec);

        if (clampedSec >= sessionCapSec && !sessionDoneNotifiedRef.current) {
          sessionDoneNotifiedRef.current = true;
          sessionAccumMsRef.current = sessionCapSec * 1000;
          sessionStartMsRef.current = null;
          setSessionRunning(false);
          setSessionDone(true);
          playRestCompleteChime();
          vibrate([120, 60, 120]);
        }
      }

      // Rest countdown
      if (restRunning && restEndMsRef.current !== null) {
        const remMs = restEndMsRef.current - now;
        if (remMs <= 0) {
          restEndMsRef.current = null;
          setRestRunning(false);
          setRestRemainingSec(0);
          setRestDone(true);
          playRestCompleteChime();
          vibrate([80, 40, 80]);
        } else {
          setRestRemainingSec(remMs / 1000);
        }
      }

      // Hold stopwatch prep (3-2-1-GO)
      if (holdPhase === 'prep' && prepStartMsRef.current !== null) {
        const prepElapsedMs = now - prepStartMsRef.current;
        const prepRemSec = 3 - Math.floor(prepElapsedMs / 1000);
        if (prepRemSec <= 0) {
          prepStartMsRef.current = null;
          holdStartMsRef.current = now;
          holdAccumMsRef.current = 0;
          lastTickSecRef.current = 0;
          holdTargetHitRef.current = false;
          setPrepCountdown(0);
          setHoldElapsedMs(0);
          setHoldTargetReached(false);
          setHoldPhase('holding');
          playCountdownBeep(true);
          vibrate(40);
        } else if (prepRemSec !== lastPrepBeepRef.current) {
          lastPrepBeepRef.current = prepRemSec;
          setPrepCountdown(prepRemSec);
          playCountdownBeep(false);
        }
      }

      // Active isometric hold
      if (holdPhase === 'holding' && holdStartMsRef.current !== null) {
        const elapsedMs = holdAccumMsRef.current + (now - holdStartMsRef.current);
        setHoldElapsedMs(elapsedMs);
        const wholeSec = Math.floor(elapsedMs / 1000);

        if (wholeSec > 0 && wholeSec % 5 === 0 && wholeSec !== lastTickSecRef.current) {
          lastTickSecRef.current = wholeSec;
          playHoldTick(wholeSec);
        }

        if (
          holdTargetSec > 0 &&
          wholeSec >= holdTargetSec &&
          !holdTargetHitRef.current
        ) {
          holdTargetHitRef.current = true;
          setHoldTargetReached(true);
          playSetCompleteFeedback();
        }
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 100);
    return () => window.clearInterval(intervalId);
  }, [anyActive, sessionRunning, sessionCapSec, restRunning, holdPhase, holdTargetSec]);

  const sessionRemainingSec = Math.max(0, sessionCapSec - sessionElapsedSec);
  const summaryRestRemaining = restRunning ? Math.ceil(restRemainingSec) : null;
  const holdWholeElapsed = Math.floor(holdElapsedMs / 1000);

  // Notify HeaderBar / parent only when summary fields meaningfully change
  useEffect(() => {
    if (!onTimerSummaryChange) {
      return;
    }

    const roundedSessionRem = Math.ceil(sessionRemainingSec);
    const holdRunning = holdPhase === 'prep' || holdPhase === 'holding';
    const key = `${summaryRestRemaining}|${sessionRunning ? 1 : 0}|${roundedSessionRem}|${holdPhase}|${holdWholeElapsed}`;
    if (key === lastSummaryRef.current) {
      return;
    }
    lastSummaryRef.current = key;

    onTimerSummaryChange({
      restRemaining: summaryRestRemaining,
      sessionRunning,
      sessionRemaining: roundedSessionRem,
      holdRunning,
      holdPhase,
      holdElapsed: holdWholeElapsed,
    });
  }, [
    onTimerSummaryChange,
    summaryRestRemaining,
    sessionRunning,
    sessionRemainingSec,
    holdPhase,
    holdWholeElapsed,
  ]);

  // Body scroll lock & Escape close only while drawer is visible
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  // Session controls
  const toggleSession = () => {
    unlockAudio();
    if (sessionRunning) {
      if (sessionStartMsRef.current !== null) {
        sessionAccumMsRef.current += Date.now() - sessionStartMsRef.current;
        sessionStartMsRef.current = null;
      }
      setSessionRunning(false);
    } else {
      if (sessionDone) {
        sessionAccumMsRef.current = 0;
        sessionDoneNotifiedRef.current = false;
        setSessionElapsedSec(0);
        setSessionDone(false);
      }
      sessionStartMsRef.current = Date.now();
      setSessionRunning(true);
    }
  };

  const resetSession = () => {
    sessionStartMsRef.current = null;
    sessionAccumMsRef.current = 0;
    sessionDoneNotifiedRef.current = false;
    setSessionRunning(false);
    setSessionElapsedSec(0);
    setSessionDone(false);
  };

  // Rest controls
  const handleSelectRestPreset = (seconds: number) => {
    unlockAudio();
    startRestCountdown(seconds, '');
  };

  const adjustRestSeconds = (deltaSec: number) => {
    if (!restRunning || restEndMsRef.current === null) {
      return;
    }
    const nextEnd = Math.max(Date.now() + 1000, restEndMsRef.current + deltaSec * 1000);
    restEndMsRef.current = nextEnd;
    const remSec = Math.ceil((nextEnd - Date.now()) / 1000);
    setRestRemainingSec(remSec);
    if (remSec > restTotalSec) {
      setRestTotalSec(remSec);
    }
  };

  const clearRest = () => {
    restEndMsRef.current = null;
    setRestRunning(false);
    setRestRemainingSec(0);
    setRestDone(false);
    setRestLabel('');
  };

  // Hold stopwatch controls
  const handleHoldPrimaryAction = () => {
    unlockAudio();
    if (holdPhase === 'idle') {
      prepStartMsRef.current = Date.now();
      lastPrepBeepRef.current = 3;
      setPrepCountdown(3);
      setHoldElapsedMs(0);
      setHoldTargetReached(false);
      holdAccumMsRef.current = 0;
      lastTickSecRef.current = 0;
      holdTargetHitRef.current = false;
      setHoldPhase('prep');
      playCountdownBeep(false);
    } else if (holdPhase === 'prep') {
      prepStartMsRef.current = null;
      lastPrepBeepRef.current = 0;
      setHoldPhase('idle');
      setPrepCountdown(3);
    } else if (holdPhase === 'holding') {
      if (holdStartMsRef.current !== null) {
        holdAccumMsRef.current += Date.now() - holdStartMsRef.current;
        holdStartMsRef.current = null;
      }
      setHoldElapsedMs(holdAccumMsRef.current);
      setHoldPhase('paused');
    } else if (holdPhase === 'paused') {
      holdStartMsRef.current = Date.now();
      setHoldPhase('holding');
    }
  };

  const resetHold = () => {
    prepStartMsRef.current = null;
    holdStartMsRef.current = null;
    holdAccumMsRef.current = 0;
    lastPrepBeepRef.current = 0;
    lastTickSecRef.current = 0;
    holdTargetHitRef.current = false;
    setHoldPhase('idle');
    setPrepCountdown(3);
    setHoldElapsedMs(0);
    setHoldTargetReached(false);
  };

  const sessionProgressPct = Math.min(100, (sessionElapsedSec / sessionCapSec) * 100);
  const sessionWarning = !sessionDone && sessionRemainingSec <= 600 && sessionElapsedSec > 0;
  const restProgressPct =
    restRunning && restTotalSec > 0
      ? Math.max(0, Math.min(100, (restRemainingSec / restTotalSec) * 100))
      : 0;
  const holdProgressPct =
    holdTargetSec > 0
      ? Math.min(100, (holdElapsedMs / 1000 / holdTargetSec) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Gym timers and stopwatch"
    >
      <div
        className="pt-safe max-h-[92dvh] w-full max-w-[460px] overflow-y-auto rounded-b-2xl border-x border-b border-border-dim bg-surface shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border-dim bg-surface/95 px-4 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <Clock className="h-4.5 w-4.5 text-sa" strokeWidth={2.2} />
            <h2 className="text-[15px] font-bold tracking-tight text-ink">Gym Timers</h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={audioMuted ? 'Unmute timer audio' : 'Mute timer audio'}
              aria-pressed={audioMuted}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition active:scale-[0.96] ${
                audioMuted
                  ? 'border-border-dim bg-canvas text-ink-dim'
                  : 'border-sa/40 bg-sa/10 text-sa'
              }`}
            >
              {audioMuted ? (
                <VolumeX className="h-4 w-4" strokeWidth={2} />
              ) : (
                <Volume2 className="h-4 w-4" strokeWidth={2} />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close timer drawer"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="space-y-3 p-4 pb-5">
          {/* 1) Session Cap Timer */}
          <section className="rounded-xl border border-border-dim bg-canvas/80 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-sa" strokeWidth={2.2} />
                <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  {sessionCapMinutes}-Min Session Cap
                </h3>
              </div>
              {sessionDone ? (
                <span className="rounded border border-ba/50 bg-ba/15 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-ba">
                  Cap Reached
                </span>
              ) : sessionWarning ? (
                <span className="rounded border border-deload/50 bg-deload/15 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-deload">
                  &lt; 10m Left
                </span>
              ) : null}
            </div>

            <div className="mb-2 flex items-baseline justify-between gap-2">
              <div
                className={`font-mono text-[28px] font-bold leading-none tabular-nums ${
                  sessionDone
                    ? 'text-ba'
                    : sessionWarning
                      ? 'text-deload'
                      : 'text-ink'
                }`}
              >
                {formatMmSs(sessionRemainingSec)}
              </div>
              <div className="font-mono text-[11px] text-ink-dim tabular-nums">
                Elapsed {formatMmSs(sessionElapsedSec)}
              </div>
            </div>

            <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
              <div
                className={`h-full rounded-full transition-[width] duration-150 ${
                  sessionDone
                    ? 'bg-ba'
                    : sessionWarning
                      ? 'bg-deload'
                      : 'bg-sa'
                }`}
                style={{ width: `${sessionProgressPct}%` }}
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleSession}
                className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold transition active:scale-[0.98] ${
                  sessionRunning
                    ? 'border border-deload/50 bg-deload/15 text-deload'
                    : 'bg-sa text-canvas'
                }`}
              >
                {sessionRunning ? (
                  <>
                    <Pause className="h-4 w-4" strokeWidth={2.2} />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" strokeWidth={2.2} />
                    <span>{sessionElapsedSec > 0 && !sessionDone ? 'Resume' : 'Start Cap'}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={resetSession}
                aria-label="Reset session cap timer"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          </section>

          {/* 2) Rest Countdown Timer */}
          <section className="rounded-xl border border-border-dim bg-canvas/80 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Timer className="h-3.5 w-3.5 shrink-0 text-done" strokeWidth={2.2} />
                <h3 className="truncate font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  Rest Countdown{restLabel ? ` · ${restLabel}` : ''}
                </h3>
              </div>
              {restDone && (
                <span className="shrink-0 rounded border border-done/50 bg-done/15 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-done">
                  Go
                </span>
              )}
            </div>

            <div className="mb-2 flex items-center justify-between gap-2">
              <div
                className={`font-mono text-[32px] font-bold leading-none tabular-nums ${
                  restRunning
                    ? 'text-done'
                    : restDone
                      ? 'text-done'
                      : 'text-ink-dim'
                }`}
              >
                {restRunning ? formatMmSs(restRemainingSec) : restDone ? '00:00' : '--:--'}
              </div>

              {restRunning && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => adjustRestSeconds(-15)}
                    aria-label="Subtract 15 seconds"
                    className="flex min-h-[44px] items-center justify-center rounded-lg border border-border-dim bg-surface-raised px-2 font-mono text-[11px] font-bold text-ink-muted active:scale-[0.96]"
                  >
                    -15s
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustRestSeconds(15)}
                    aria-label="Add 15 seconds"
                    className="flex min-h-[44px] items-center justify-center rounded-lg border border-border-dim bg-surface-raised px-2 font-mono text-[11px] font-bold text-ink-muted active:scale-[0.96]"
                  >
                    +15s
                  </button>
                  <button
                    type="button"
                    onClick={clearRest}
                    aria-label="Clear rest timer"
                    className="flex min-h-[44px] min-w-[40px] items-center justify-center rounded-lg border border-border-dim bg-surface-raised text-ink-muted active:scale-[0.96]"
                  >
                    <X className="h-4 w-4" strokeWidth={2} />
                  </button>
                </div>
              )}
            </div>

            {restRunning && (
              <div className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
                <div
                  className="h-full rounded-full bg-done transition-[width] duration-100"
                  style={{ width: `${restProgressPct}%` }}
                />
              </div>
            )}

            <div className="grid grid-cols-5 gap-1.5">
              {REST_PRESETS.map((preset) => {
                const isActive = restRunning && restTotalSec === preset.seconds;
                return (
                  <button
                    key={preset.seconds}
                    type="button"
                    onClick={() => handleSelectRestPreset(preset.seconds)}
                    className={`flex min-h-[44px] items-center justify-center rounded-xl border font-mono text-[12px] font-bold tabular-nums transition active:scale-[0.96] ${
                      isActive
                        ? 'border-done/60 bg-done/15 text-done'
                        : 'border-border-dim bg-surface text-ink hover:border-done/40'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3) Hands-Free Hold Stopwatch */}
          <section className="rounded-xl border border-border-dim bg-canvas/80 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 shrink-0 text-gtg" strokeWidth={2.2} />
                <h3 className="truncate font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  {holdLabel}
                </h3>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setHoldTargetSec((prev) => Math.max(5, prev - 5))}
                  disabled={holdPhase === 'holding' || holdPhase === 'prep'}
                  aria-label="Decrease target hold by 5 seconds"
                  className="flex min-h-[36px] min-w-[34px] items-center justify-center rounded-lg border border-border-dim bg-surface text-ink-muted active:scale-[0.96] disabled:opacity-40"
                >
                  <Minus className="h-3.5 w-3.5" strokeWidth={2.2} />
                </button>
                <span className="min-w-[44px] text-center font-mono text-[11px] font-bold text-ink tabular-nums">
                  {holdTargetSec}s
                </span>
                <button
                  type="button"
                  onClick={() => setHoldTargetSec((prev) => Math.min(300, prev + 5))}
                  disabled={holdPhase === 'holding' || holdPhase === 'prep'}
                  aria-label="Increase target hold by 5 seconds"
                  className="flex min-h-[36px] min-w-[34px] items-center justify-center rounded-lg border border-border-dim bg-surface text-ink-muted active:scale-[0.96] disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
                </button>
              </div>
            </div>

            <div className="mb-2 flex items-baseline justify-between gap-2">
              {holdPhase === 'prep' ? (
                <div className="font-mono text-[42px] font-bold leading-none text-deload tabular-nums">
                  GET SET · {prepCountdown}
                </div>
              ) : (
                <div
                  className={`font-mono text-[42px] font-bold leading-none tabular-nums ${
                    holdTargetReached
                      ? 'text-done'
                      : holdPhase === 'holding'
                        ? 'text-gtg'
                        : 'text-ink'
                  }`}
                >
                  {(holdElapsedMs / 1000).toFixed(1)}
                  <span className="ml-0.5 text-[20px] font-semibold text-ink-dim">s</span>
                </div>
              )}

              <div className="text-right font-mono text-[11px] text-ink-dim tabular-nums">
                {holdPhase === 'prep' ? (
                  '3-2-1-GO'
                ) : holdTargetReached ? (
                  <span className="font-bold text-done">Target hit!</span>
                ) : (
                  `Goal ${holdTargetSec}s`
                )}
              </div>
            </div>

            <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-raised">
              <div
                className={`h-full rounded-full transition-[width] duration-100 ${
                  holdTargetReached ? 'bg-done' : 'bg-gtg'
                }`}
                style={{ width: `${holdProgressPct}%` }}
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleHoldPrimaryAction}
                className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold transition active:scale-[0.98] ${
                  holdPhase === 'holding'
                    ? 'border border-deload/50 bg-deload/15 text-deload'
                    : holdPhase === 'prep'
                      ? 'border border-border-dim bg-surface-raised text-ink'
                      : 'bg-gtg text-canvas'
                }`}
              >
                {holdPhase === 'idle' && (
                  <>
                    <Play className="h-4 w-4" strokeWidth={2.2} />
                    <span>Start 3-2-1-GO</span>
                  </>
                )}
                {holdPhase === 'prep' && (
                  <>
                    <X className="h-4 w-4" strokeWidth={2.2} />
                    <span>Cancel Prep</span>
                  </>
                )}
                {holdPhase === 'holding' && (
                  <>
                    <Pause className="h-4 w-4" strokeWidth={2.2} />
                    <span>Pause Hold</span>
                  </>
                )}
                {holdPhase === 'paused' && (
                  <>
                    <Play className="h-4 w-4" strokeWidth={2.2} />
                    <span>Resume Hold</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={resetHold}
                aria-label="Reset hold stopwatch"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          </section>

          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-[13px] font-semibold text-ink transition active:scale-[0.98]"
          >
            Hide Drawer (Timers keep running)
          </button>
        </div>
      </div>
    </div>
  );
}

export default TimerDrawer;
