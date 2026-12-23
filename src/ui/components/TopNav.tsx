import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import type { NavItem } from '../app/navItems';
import { cx } from '../lib/cx';
import { Logo } from './Logo';

/** Keep the active section visible across the full depth of its routes. */
export function TopNav({ items, right }: { items: NavItem[]; right?: ReactNode }) {
  return (
    <div className="border-b border-line bg-surface">
      <div className="page-gutter flex h-[76px] items-center justify-between gap-3">
        <Link to="/" className="inline-flex min-h-11 shrink-0 items-center rounded-button">
          <Logo />
        </Link>
        <nav aria-label="Main" className="h-full">
          <ul className="flex h-full gap-1 xl:gap-3">
            {items.map(({ to, label, icon: Icon, end }) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    cx(
                      'flex h-full items-center gap-2 border-b-[3px] px-2 pt-[3px] text-[length:calc(15px*var(--text-scale))] font-medium transition-colors lg:px-3',
                      isActive ? 'border-teal font-semibold text-teal' : 'border-transparent text-ink-2 hover:border-line hover:text-teal',
                    )
                  }
                >
                  <Icon aria-hidden className="hidden size-[18px] wide:block" />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {right}
      </div>
    </div>
  );
}
