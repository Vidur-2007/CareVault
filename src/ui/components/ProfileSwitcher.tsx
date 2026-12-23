import { Check, ChevronDown, Plus, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Profile } from '../../contract/types';
import { cx } from '../lib/cx';
import { initials } from '../lib/format';
import { profileSubtitle as subtitle } from '../lib/profileText';

export interface ProfileSwitcherProps {
  profiles: Profile[];
  current: Profile | null;
  onSelect: (id: string) => void;
  /** Phone: avatar and relation only. */
  compact?: boolean;
}

/** The profile menu (UI spec section 3): whose records are open, switch profile, add a profile. */
export function ProfileSwitcher({ profiles, current, onSelect, compact = false }: ProfileSwitcherProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!current) return null;

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Profile: ${current.name}, ${subtitle(current)}. Profile menu`}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 items-center gap-2 rounded-button p-1 text-left transition-colors hover:bg-surface-muted md:gap-2.5"
      >
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-teal-tint text-[length:calc(13px*var(--text-scale))] font-bold text-teal-ink">
          {initials(current.name)}
        </span>
        {compact ? (
          <span aria-hidden className="max-w-[16vw] truncate text-secondary font-semibold text-ink md:max-w-20">
            {current.relation}
          </span>
        ) : (
          <span aria-hidden className="flex max-w-[128px] flex-col xl:max-w-44">
            <span className="truncate text-secondary font-semibold text-ink">{current.name}</span>
            <span className="truncate text-min text-ink-3">{subtitle(current)}</span>
          </span>
        )}
        <ChevronDown aria-hidden className={cx('size-4 text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div id={menuId} className="absolute right-0 top-full z-40 mt-2 max-h-[65dvh] w-72 max-w-[calc(100vw-2.5rem)] overflow-auto rounded-panel border border-line bg-surface p-2 shadow-overlay">
          <p className="px-3 pb-1 pt-2 text-secondary font-semibold text-ink-3">Switch profile</p>
          <ul>
            {profiles.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-current={p.id === current.id ? 'true' : undefined}
                  onClick={() => {
                    onSelect(p.id);
                    setOpen(false);
                    button.current?.focus();
                  }}
                  className="flex min-h-12 w-full items-center gap-3 rounded-button px-3 text-left hover:bg-surface-muted"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-ink">{p.name}</span>
                    <span className="block text-secondary text-ink-3">{subtitle(p)}</span>
                  </span>
                  {p.id === current.id && <Check aria-label="Current profile" className="size-5 text-ink" />}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-1 border-t border-line pt-1">
            <Link
              to="/profiles"
              onClick={() => setOpen(false)}
              className="flex min-h-12 items-center gap-2 rounded-button px-3 font-semibold text-ink-2 hover:bg-surface-muted"
            >
              <Users aria-hidden className="size-5" />
              All profiles
            </Link>
            <Link
              to="/welcome?new=profile"
              onClick={() => setOpen(false)}
              className="flex min-h-12 items-center gap-2 rounded-button px-3 font-semibold text-teal hover:bg-surface-muted"
            >
              <Plus aria-hidden className="size-5" />
              Add a profile
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
