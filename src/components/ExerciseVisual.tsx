import { useEffect, useState, type SyntheticEvent } from 'react';
import type { ExerciseDef, ExerciseMedia } from '../types/training';
import { tickHaptic } from '../utils/haptics';
import { ExerciseDiagram, type DiagramAccent } from './ExerciseDiagram';

export type MediaLoadStatus = 'loading' | 'loaded' | 'error';
export type VisualViewMode = 'media' | 'diagram';

export interface ExerciseVisualProps {
  exercise: ExerciseDef;
  accent?: DiagramAccent;
}

/**
 * Pure helper validating whether an exercise carries a usable local media path.
 * Never permits external hotlinked URLs or unverified entries.
 */
export function hasVerifiedLocalMedia(media?: ExerciseMedia): media is ExerciseMedia {
  if (!media || !media.verified) return false;
  const trimmed = media.url.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed) || /^data:/i.test(trimmed)) return false;
  return /^\/?media\/exercises\/[a-z0-9_-]+\.(gif|webp)$/i.test(trimmed);
}

/**
 * Pure state-resolution helper so fallback behavior is directly testable in Node.
 */
export function resolveVisualDisplay(
  media: ExerciseMedia | undefined,
  status: MediaLoadStatus,
  viewMode: VisualViewMode
): {
  showToggle: boolean;
  showMediaImg: boolean;
  showDiagramFallback: boolean;
} {
  const usable = hasVerifiedLocalMedia(media) && status !== 'error';
  if (!usable) {
    return {
      showToggle: false,
      showMediaImg: false,
      showDiagramFallback: true,
    };
  }
  const wantsMedia = viewMode === 'media';
  return {
    showToggle: true,
    showMediaImg: wantsMedia,
    showDiagramFallback: !wantsMedia || status !== 'loaded',
  };
}

export function buildLocalMediaSrc(url: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedPath = url.replace(/^\/+/, '');
  return `${normalizedBase}${normalizedPath}`;
}

export function ExerciseVisual({ exercise, accent }: ExerciseVisualProps) {
  const hasMedia = hasVerifiedLocalMedia(exercise.media);
  const [status, setStatus] = useState<MediaLoadStatus>(hasMedia ? 'loading' : 'error');
  const [viewMode, setViewMode] = useState<VisualViewMode>(hasMedia ? 'media' : 'diagram');

  useEffect(() => {
    const nextHasMedia = hasVerifiedLocalMedia(exercise.media);
    setStatus(nextHasMedia ? 'loading' : 'error');
    setViewMode(nextHasMedia ? 'media' : 'diagram');
  }, [exercise.id, exercise.media?.url, exercise.media?.verified]);

  const { showToggle, showMediaImg, showDiagramFallback } = resolveVisualDisplay(
    exercise.media,
    status,
    viewMode
  );

  const handleLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setStatus('loaded');
    } else {
      setStatus('error');
      setViewMode('diagram');
    }
  };

  const handleError = () => {
    setStatus('error');
    setViewMode('diagram');
  };

  if (!showToggle) {
    return <ExerciseDiagram spec={exercise.diagram} accent={accent} interactive />;
  }

  const mediaSrc = exercise.media ? buildLocalMediaSrc(exercise.media.url) : '';

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-dim">
          {viewMode === 'media' ? 'Loop Clip' : 'FK Diagram'}
        </span>
        <div
          role="tablist"
          aria-label="Exercise visual mode"
          className="inline-flex rounded-xl border border-border-dim bg-canvas p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'media'}
            onClick={() => {
              tickHaptic(12);
              setViewMode('media');
            }}
            className={`min-h-[44px] rounded-lg px-3 text-xs font-bold transition active:scale-[0.96] ${
              viewMode === 'media'
                ? 'bg-sa text-canvas'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Clip
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'diagram'}
            onClick={() => {
              tickHaptic(12);
              setViewMode('diagram');
            }}
            className={`min-h-[44px] rounded-lg px-3 text-xs font-bold transition active:scale-[0.96] ${
              viewMode === 'diagram'
                ? 'bg-sa text-canvas'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Diagram
          </button>
        </div>
      </div>

      {showMediaImg ? (
        <div className="relative overflow-hidden rounded-xl border border-border-dim bg-[#0D1117]">
          {showDiagramFallback && (
            <ExerciseDiagram spec={exercise.diagram} accent={accent} interactive={false} />
          )}
          <img
            src={mediaSrc}
            alt={`${exercise.name} movement demonstration`}
            decoding="async"
            onLoad={handleLoad}
            onError={handleError}
            className={`${
              status === 'loaded'
                ? 'block aspect-[4/3] w-full rounded-xl bg-[#0D1117] object-contain'
                : 'pointer-events-none absolute inset-0 h-full w-full opacity-0'
            }`}
          />
          {status === 'loaded' && exercise.media?.source && (
            <div className="border-t border-border-dim/70 bg-canvas/90 px-2.5 py-1 text-center text-xs text-ink-dim">
              {exercise.media.source}
            </div>
          )}
        </div>
      ) : (
        <ExerciseDiagram spec={exercise.diagram} accent={accent} interactive />
      )}
    </div>
  );
}

export default ExerciseVisual;
