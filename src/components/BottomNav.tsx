import { CalendarRange, Dumbbell, Target, Zap } from 'lucide-react';
import type { ComponentType } from 'react';
import type { TabId } from '../types/training';

export interface BottomNavProps {
  activeTab: TabId;
  onChange: (tab: TabId) => void;
  gtgBadgeCount?: number;
  gtgComplete?: boolean;
  evalReadyCount?: number;
}

interface NavTabItem {
  id: TabId;
  label: string;
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  activeTextClass: string;
  activeBarClass: string;
  activeBgClass: string;
}

const NAV_TABS: NavTabItem[] = [
  {
    id: 'workout',
    label: 'Workout',
    Icon: Dumbbell,
    activeTextClass: 'text-sa',
    activeBarClass: 'bg-sa',
    activeBgClass: 'bg-sa/8',
  },
  {
    id: 'gtg',
    label: 'GtG',
    Icon: Zap,
    activeTextClass: 'text-gtg',
    activeBarClass: 'bg-gtg',
    activeBgClass: 'bg-gtg/8',
  },
  {
    id: 'program',
    label: 'Program',
    Icon: CalendarRange,
    activeTextClass: 'text-football',
    activeBarClass: 'bg-football',
    activeBgClass: 'bg-football/8',
  },
  {
    id: 'evaluate',
    label: 'Evaluate',
    Icon: Target,
    activeTextClass: 'text-ba',
    activeBarClass: 'bg-ba',
    activeBgClass: 'bg-ba/8',
  },
];

export function BottomNav({
  activeTab,
  onChange,
  gtgBadgeCount = 0,
  gtgComplete = false,
  evalReadyCount = 0,
}: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-border-dim bg-canvas/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md"
    >
      <div className="grid grid-cols-4">
        {NAV_TABS.map(({ id, label, Icon, activeTextClass, activeBarClass, activeBgClass }) => {
          const isActive = activeTab === id;

          const ariaLabel =
            id === 'gtg'
              ? gtgComplete
                ? 'GtG tab: all daily micro-sets complete'
                : gtgBadgeCount > 0
                  ? `GtG tab: ${gtgBadgeCount} micro-sets remaining today`
                  : 'GtG tab'
              : id === 'evaluate' && evalReadyCount > 0
                ? `Evaluate tab: ${evalReadyCount} skill${evalReadyCount === 1 ? '' : 's'} ready to graduate`
                : `${label} tab`;

          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={ariaLabel}
              className={`relative flex min-h-[54px] flex-col items-center justify-center gap-1 px-1 transition active:scale-[0.96] ${
                isActive ? `${activeTextClass} ${activeBgClass}` : 'text-ink-dim hover:text-ink-muted'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute left-4 right-4 top-0 h-[2px] rounded-b-full transition-opacity ${activeBarClass} ${
                  isActive ? 'opacity-100' : 'opacity-0'
                }`}
              />
              <span className="relative">
                <Icon className="h-[20px] w-[20px]" strokeWidth={isActive ? 2.3 : 1.85} />

                {id === 'gtg' && gtgBadgeCount > 0 && !gtgComplete && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-gtg ring-2 ring-canvas"
                  />
                )}

                {id === 'gtg' && gtgComplete && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-0.5 flex h-3 w-3 items-center justify-center rounded-full bg-done text-[7px] font-black leading-none text-canvas ring-2 ring-canvas"
                  >
                    ✓
                  </span>
                )}

                {id === 'evaluate' && evalReadyCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-2 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-done px-1 font-mono text-[8.5px] font-bold leading-none text-canvas tabular-nums ring-2 ring-canvas"
                  >
                    {evalReadyCount > 9 ? '9+' : evalReadyCount}
                  </span>
                )}
              </span>
              <span
                className={`text-[11px] leading-none tracking-tight ${
                  isActive ? 'font-bold' : 'font-medium'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export default BottomNav;
