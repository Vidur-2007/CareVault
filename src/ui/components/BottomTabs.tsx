import { NavLink } from 'react-router';
import type { NavItem } from '../app/navItems';
import { cx } from '../lib/cx';

/** Phone tab bar: icon above label, fixed to the bottom, respects the home-indicator inset. */
export function BottomTabs({ items }: { items: NavItem[] }) {
  return (
    <nav aria-label="Main" data-print-hide className="fixed inset-x-0 bottom-0 z-30 print:hidden border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="grid grid-cols-5 gap-0.5 px-1 py-2">
        {items.map(({ to, label, icon: Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  'flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-[12px] text-min font-medium transition-colors',
                  isActive ? 'bg-teal-tint font-semibold text-teal-ink' : 'text-ink-3 hover:text-ink',
                )
              }
            >
              <Icon aria-hidden className="size-[22px]" strokeWidth={1.8} />
              <span className="text-[clamp(11px,3.3vw,13px)] leading-tight">{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
