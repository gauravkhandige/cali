import { CalendarDays, Crosshair, Dumbbell } from 'lucide-react';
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
}

const NAV_TABS: NavTabItem[] = [
  { id: 'today', label: 'Today', Icon: Dumbbell },
  { id: 'plan', label: 'Plan', Icon: CalendarDays },
  { id: 'skills', label: 'Skills', Icon: Crosshair },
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
      className="fixed bottom-0 left-1/2 z-30 w-full max-w-[430px] -translate-x-1/2 border-t border-white/[0.06] bg-canvas/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md"
    >
      <div className="grid grid-cols-3">
        {NAV_TABS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;

          const ariaLabel =
            id === 'today'
              ? gtgComplete
                ? 'Today tab: all daily practice sets complete'
                : gtgBadgeCount > 0
                  ? `Today tab: ${gtgBadgeCount} daily practice sets remaining`
                  : 'Today tab'
              : id === 'skills' && evalReadyCount > 0
                ? `Skills tab: ${evalReadyCount} skill${evalReadyCount === 1 ? '' : 's'} ready to level up`
                : `${label} tab`;

          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={ariaLabel}
              className={`relative flex min-h-[54px] flex-col items-center justify-center gap-1 px-1 transition active:scale-[0.96] ${
                isActive ? 'text-sa' : 'text-ink-dim hover:text-ink-muted'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute left-8 right-8 top-0 h-[2px] rounded-b-full bg-sa transition-opacity ${
                  isActive ? 'opacity-100' : 'opacity-0'
                }`}
              />
              <span className="relative">
                <Icon className="h-[19px] w-[19px]" strokeWidth={isActive ? 2.2 : 1.75} />
                {id === 'skills' && evalReadyCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-0.5 h-2 w-2 rounded-full bg-done ring-2 ring-canvas"
                  />
                )}
              </span>
              <span
                className={`whitespace-nowrap text-xs leading-none tracking-tight ${
                  isActive ? 'font-bold text-ink' : 'font-medium'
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
