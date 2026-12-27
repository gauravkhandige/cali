import { useEffect } from 'react';

let lockCount = 0;
let originalHtmlOverflow = '';
let originalBodyOverflow = '';

function hasDom(): boolean {
  return (
    typeof document !== 'undefined' &&
    Boolean(document.documentElement) &&
    Boolean(document.body)
  );
}

function acquireBodyScrollLock(): void {
  if (!hasDom()) return;
  if (lockCount === 0) {
    originalHtmlOverflow = document.documentElement.style.overflow;
    originalBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;
}

function releaseBodyScrollLock(): void {
  if (lockCount <= 0) {
    lockCount = 0;
    return;
  }
  lockCount -= 1;
  if (lockCount === 0) {
    if (hasDom()) {
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.body.style.overflow = originalBodyOverflow;
    }
    originalHtmlOverflow = '';
    originalBodyOverflow = '';
  }
}

/**
 * Reference-counted scroll lock for overlapping modals/sheets.
 * Captures original html/body overflow only on 0 -> 1 and restores on 1 -> 0.
 */
export function useBodyScrollLock(isLocked: boolean): void {
  useEffect(() => {
    if (!isLocked) return;
    acquireBodyScrollLock();
    return () => {
      releaseBodyScrollLock();
    };
  }, [isLocked]);
}

/**
 * Clears all active modal scroll locks and restores original overflow values.
 * Intended for ErrorBoundary recovery and test cleanup.
 */
export function resetBodyScrollLock(): void {
  if (lockCount > 0 && hasDom()) {
    document.documentElement.style.overflow = originalHtmlOverflow;
    document.body.style.overflow = originalBodyOverflow;
  }
  lockCount = 0;
  originalHtmlOverflow = '';
  originalBodyOverflow = '';
}

/**
 * Pure test helper exposing the current active scroll lock reference count.
 */
export function getScrollLockCount(): number {
  return lockCount;
}
