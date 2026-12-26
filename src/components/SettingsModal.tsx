import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  HardDrive,
  RotateCcw,
  Smartphone,
  Timer,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { IntensityMode } from '../types/training';
import { formatShortDate, getLocalDateKey } from '../utils/dateUtils';

export interface ImportResult {
  ok: boolean;
  message?: string;
}

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  intensityMode: IntensityMode;
  onChangeIntensityMode: (mode: IntensityMode) => void;
  audioMuted: boolean;
  onToggleAudioMuted: () => void;
  autoStartRestTimer: boolean;
  onToggleAutoStartRestTimer: () => void;
  wakeLockEnabled: boolean;
  wakeLockSupported?: boolean;
  wakeLockActive?: boolean;
  onToggleWakeLock: () => void;
  onExportJson: () => string | void;
  onImportJson: (rawJson: string) => ImportResult | boolean | void;
  onResetDefaults: () => void;
  lastExportedAt?: string;
}

const INTENSITY_OPTIONS: Array<{
  mode: IntensityMode;
  title: string;
  description: string;
  activeClass: string;
  dotClass: string;
}> = [
  {
    mode: 'full',
    title: '100% Full Send',
    description: 'Standard prescribed volume, progression rungs, and intensity.',
    activeClass: 'border-sa/60 bg-sa/12 text-ink',
    dotClass: 'bg-sa',
  },
  {
    mode: 'moderate',
    title: '85% Moderate',
    description: 'Lighter working effort for high-match weeks or low energy days.',
    activeClass: 'border-deload/60 bg-deload/12 text-ink',
    dotClass: 'bg-deload',
  },
  {
    mode: 'cervical_safe',
    title: 'Cervical-Safe Mode',
    description: 'Favors neutral-neck variations and reduced axial overhead load.',
    activeClass: 'border-gtg/60 bg-gtg/12 text-ink',
    dotClass: 'bg-gtg',
  },
];

function triggerJsonDownload(content: string): void {
  const filename = `calisthenics-os-backup-${getLocalDateKey()}.json`;
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SettingsModal({
  isOpen,
  onClose,
  intensityMode,
  onChangeIntensityMode,
  audioMuted,
  onToggleAudioMuted,
  autoStartRestTimer,
  onToggleAutoStartRestTimer,
  wakeLockEnabled,
  wakeLockSupported = true,
  wakeLockActive,
  onToggleWakeLock,
  onExportJson,
  onImportJson,
  onResetDefaults,
  lastExportedAt,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmingReset(false);
      setFeedback(null);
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

  const isLockOn = wakeLockActive ?? wakeLockEnabled;

  const handleExport = () => {
    try {
      const result = onExportJson();
      if (typeof result === 'string') {
        triggerJsonDownload(result);
      }
      setFeedback({
        kind: 'ok',
        text: `Downloaded calisthenics-os-backup-${getLocalDateKey()}.json`,
      });
    } catch {
      setFeedback({ kind: 'err', text: 'Could not export backup file.' });
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    try {
      const rawText = await file.text();
      JSON.parse(rawText);
      const outcome = onImportJson(rawText);

      if (outcome === false) {
        setFeedback({ kind: 'err', text: 'Backup file format was rejected.' });
      } else if (outcome && typeof outcome === 'object' && !outcome.ok) {
        setFeedback({
          kind: 'err',
          text: outcome.message ?? 'Invalid backup data.',
        });
      } else {
        const msg =
          outcome && typeof outcome === 'object' && outcome.message
            ? outcome.message
            : 'Backup restored successfully.';
        setFeedback({ kind: 'ok', text: msg });
      }
    } catch {
      setFeedback({
        kind: 'err',
        text: 'Invalid JSON file. Please pick a valid Calisthenics OS backup.',
      });
    }
  };

  const handleResetClick = () => {
    if (!confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    onResetDefaults();
    setConfirmingReset(false);
    setFeedback({ kind: 'ok', text: 'Reset to default programming.' });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings and backup"
    >
      <div
        className="pb-safe max-h-[90dvh] w-full max-w-[460px] overflow-y-auto rounded-t-2xl border border-border-dim bg-surface shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 border-b border-border-dim bg-surface/95 px-4 pb-3 pt-2.5 backdrop-blur-md">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-dim" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold tracking-tight text-ink">
              Settings & Backup
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-border-dim bg-surface-raised text-ink-muted transition hover:text-ink active:scale-[0.96]"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="space-y-4 p-4">
          {/* Intensity / Cervical Load */}
          <section>
            <h3 className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
              Intensity & Cervical Load
            </h3>
            <div className="space-y-1.5">
              {INTENSITY_OPTIONS.map((opt) => {
                const selected = intensityMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => onChangeIntensityMode(opt.mode)}
                    aria-pressed={selected}
                    className={`flex min-h-[54px] w-full items-start gap-3 rounded-xl border p-3 text-left transition active:scale-[0.98] ${
                      selected
                        ? opt.activeClass
                        : 'border-border-dim bg-canvas/70 text-ink-muted hover:text-ink'
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                        selected ? opt.dotClass : 'bg-border-dim'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-bold leading-snug">{opt.title}</div>
                      <div className="mt-0.5 text-[11.5px] leading-snug text-ink-muted">
                        {opt.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Session Controls */}
          <section className="divide-y divide-border-dim overflow-hidden rounded-xl border border-border-dim bg-canvas/70">
            <button
              type="button"
              onClick={onToggleAudioMuted}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-3.5 text-left transition active:bg-surface-raised"
            >
              <span className="flex items-center gap-2.5">
                {audioMuted ? (
                  <VolumeX className="h-4 w-4 text-ink-dim" strokeWidth={2} />
                ) : (
                  <Volume2 className="h-4 w-4 text-sa" strokeWidth={2} />
                )}
                <span>
                  <span className="block text-[13px] font-semibold text-ink">Audio Cues</span>
                  <span className="block text-[11px] text-ink-dim">
                    3-2-1-GO beeps, 5s hold ticks & rest chime
                  </span>
                </span>
              </span>
              <TogglePill on={!audioMuted} />
            </button>

            <button
              type="button"
              onClick={onToggleAutoStartRestTimer}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-3.5 text-left transition active:bg-surface-raised"
            >
              <span className="flex items-center gap-2.5">
                <Timer
                  className={`h-4 w-4 ${autoStartRestTimer ? 'text-done' : 'text-ink-dim'}`}
                  strokeWidth={2}
                />
                <span>
                  <span className="block text-[13px] font-semibold text-ink">
                    Auto-Start Rest Timer
                  </span>
                  <span className="block text-[11px] text-ink-dim">
                    Start countdown when checking off a set
                  </span>
                </span>
              </span>
              <TogglePill on={autoStartRestTimer} accent="done" />
            </button>

            <button
              type="button"
              onClick={onToggleWakeLock}
              disabled={!wakeLockSupported}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-3.5 text-left transition active:bg-surface-raised disabled:opacity-50"
            >
              <span className="flex items-center gap-2.5">
                <Smartphone
                  className={`h-4 w-4 ${isLockOn ? 'text-sa' : 'text-ink-dim'}`}
                  strokeWidth={2}
                />
                <span>
                  <span className="block text-[13px] font-semibold text-ink">
                    Screen Wake Lock
                  </span>
                  <span className="block text-[11px] text-ink-dim">
                    {!wakeLockSupported
                      ? 'Unsupported in this browser'
                      : isLockOn
                        ? 'Active · Display stays awake'
                        : 'Off · OS screen timeout applies'}
                  </span>
                </span>
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                  !wakeLockSupported
                    ? 'border-border-dim bg-surface text-ink-dim'
                    : isLockOn
                      ? 'border-sa/50 bg-sa/15 text-sa'
                      : 'border-border-dim bg-surface text-ink-dim'
                }`}
              >
                {!wakeLockSupported ? 'N/A' : isLockOn ? 'Active' : 'Off'}
              </span>
            </button>
          </section>

          {/* Local Backup & Reset */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-dim">
                Backup & Restore
              </h3>
              {lastExportedAt && (
                <span className="font-mono text-[10px] text-ink-dim">
                  Last export:{' '}
                  {(() => {
                    const parsed = new Date(lastExportedAt);
                    return Number.isNaN(parsed.getTime())
                      ? lastExportedAt
                      : formatShortDate(parsed);
                  })()}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExport}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-[12px] font-semibold text-ink transition hover:border-sa/50 active:scale-[0.98]"
              >
                <Download className="h-4 w-4 text-sa" strokeWidth={2} />
                <span>Export JSON</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-surface-raised px-3 text-[12px] font-semibold text-ink transition hover:border-sa/50 active:scale-[0.98]"
              >
                <Upload className="h-4 w-4 text-ink-muted" strokeWidth={2} />
                <span>Import JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            {feedback && (
              <div
                role="status"
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-medium ${
                  feedback.kind === 'ok'
                    ? 'border-done/40 bg-done/10 text-done'
                    : 'border-ba/45 bg-ba/10 text-ba'
                }`}
              >
                {feedback.kind === 'ok' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2} />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
                )}
                <span className="min-w-0 break-words">{feedback.text}</span>
              </div>
            )}

            {/* 2-step reset */}
            <div className="flex items-center gap-2 pt-1">
              {confirmingReset ? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(false)}
                    className="flex min-h-[44px] items-center justify-center rounded-xl border border-border-dim bg-surface-raised px-4 text-[12px] font-semibold text-ink-muted active:scale-[0.98]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleResetClick}
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-ba px-4 text-[12px] font-bold text-canvas active:scale-[0.98]"
                  >
                    <RotateCcw className="h-4 w-4" strokeWidth={2.2} />
                    <span>Tap again to wipe & reset</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleResetClick}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-border-dim bg-canvas/70 px-4 text-[12px] font-semibold text-ink-muted transition hover:border-ba/50 hover:text-ba active:scale-[0.98]"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Reset to Defaults</span>
                </button>
              )}
            </div>
          </section>

          {/* Local-only offline badge */}
          <div className="flex items-center justify-center gap-2 rounded-xl border border-border-dim bg-canvas/50 px-3 py-2 text-[11px] text-ink-dim">
            <HardDrive className="h-3.5 w-3.5 shrink-0 text-done" strokeWidth={2} />
            <span>Offline PWA · All data stored locally on this device</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function TogglePill({
  on,
  accent = 'sa',
}: {
  on: boolean;
  accent?: 'sa' | 'done';
}) {
  const onClass = accent === 'done' ? 'bg-done' : 'bg-sa';
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-colors ${
        on ? onClass : 'bg-surface-raised'
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 rounded-full bg-canvas shadow transition-transform ${
          on ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </span>
  );
}

export default SettingsModal;
