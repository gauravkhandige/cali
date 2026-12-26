import { Activity, Dumbbell, Milestone, Target, Zap } from 'lucide-react';
import type { ComponentType } from 'react';
import type { TabId } from '../types/training';

export interface BottomNavProps {
  activeTab: TabId;
  onChange: (tab: TabId) => void;
  gtgBadgeCount?: number;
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
    id: 'today',
    label: 'Today',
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
    id: 'evaluate',
    label: 'Evaluate',
    Icon: Target,
    activeTextClass: 'text-ba',
    activeBarClass: 'bg-ba',
    activeBgClass: 'bg-ba/8',
  },
  {
    id: 'roadmap',
    label: 'Roadmap',
    Icon: Milestone,
    activeTextClass: 'text-deload',
    activeBarClass: 'bg-deload',
    activeBgClass: 'bg-deload/8',
  },
  {
    id: 'football',
    label: 'Football',
    Icon: Activity,
    activeTextClass: 'text-football',
    activeBarClass: 'bg-football',
    activeBgClass: 'bg-football/8',
  },
];

export function BottomNav({
  activeTab,
  onChange,
  gtgBadgeCount = 0,
  evalReadyCount = 0,
}: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="pb-safe fixed bottom-0 left-1/2 z-30 w-full max-w-[460px] -translate-x-1/2 border-t border-border-dim bg-canvas/95 backdrop-blur-md"
    >
      <div className="grid grid-cols-5">
        {NAV_TABS.map(({ id, label, Icon, activeTextClass, activeBarClass, activeBgClass }) => {
          const isActive = activeTab === id;
          const badge =
            id === 'gtg' ? gtgBadgeCount : id === 'evaluate' ? evalReadyCount : 0;

          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 transition active:scale-[0.96] ${
                isActive ? `${activeTextClass} ${activeBgClass}` : 'text-ink-dim hover:text-ink-muted'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute left-3 right-3 top-0 h-[2px] rounded-b-full transition-opacity ${activeBarClass} ${
                  isActive ? 'opacity-100' : 'opacity-0'
                }`}
              />
              <span className="relative">
                <Icon className="h-[19px] w-[19px]" strokeWidth={isActive ? 2.3 : 1.85} />
                {badge > 0 && (
                  <span
                    className={`absolute -right-2 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[9px] font-bold leading-none text-canvas tabular-nums ${
                      id === 'gtg' ? 'bg-gtg' : 'bg-done'
                    }`}
                  >
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-none tracking-tight ${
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
