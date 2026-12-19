import { Camera, ChevronRight } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { findPacks, type PackMatch } from '../../../services/medicineSearch';
import { Field } from '../../components/Field';
import { cx } from '../../lib/cx';
import { extraIngredients } from './passportText';

interface MedicineNameFieldProps {
  value: string;
  error?: string;
  canScan: boolean;
  onChange: (name: string) => void;
  onPick: (match: PackMatch) => void;
}

export function MedicineNameField({ value, error, canScan, onChange, onPick }: MedicineNameFieldProps) {
  const listId = useId();
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = useMemo(() => findPacks(value), [value]);
  const open = searching && matches.length > 0;
  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [listId, active]);
  const close = () => {
    setSearching(false);
    setActive(-1);
  };
  const pick = (match: PackMatch) => {
    close();
    onPick(match);
  };

  return (
    <div className="relative">
      <Field
        id="med-name"
        label="Medicine name"
        placeholder="Type part of the pack name"
        autoComplete="off"
        spellCheck={false}
        value={value}
        error={error}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setActive(-1);
          setSearching(true);
        }}
        onClick={() => setSearching(true)}
        onBlur={close}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            close();
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const length = matches.length;
            if (!length) return;
            event.preventDefault();
            setSearching(true);
            const next = event.key === 'ArrowDown' ? (active + 1) % length : active <= 0 ? length - 1 : active - 1;
            setActive(next);
          } else if (event.key === 'Enter' && matches[active]) {
            event.preventDefault();
            pick(matches[active]);
          }
        }}
      />
      {canScan && (
        <Link to="/records/add" className="absolute -top-3 right-0 inline-flex min-h-11 items-center gap-1.5 text-secondary font-semibold text-teal hover:underline">
          <Camera aria-hidden className="size-4" />Use a photo
        </Link>
      )}
      {open && (
        <div className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-panel border border-line bg-surface shadow-overlay">
          <p className="bg-surface-muted px-3 py-2 text-min text-ink-2">Match the name and strength on the pack.</p>
          <ul id={listId} role="listbox" aria-label="Matching medicines" className="max-h-[min(17rem,36dvh)] divide-y divide-line overflow-y-auto overscroll-contain">
            {matches.map((match, i) => (
              <li
                key={match.productName}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={active === i}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(match)}
                className={cx('flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5', active === i ? 'bg-teal-tint' : 'hover:bg-surface-muted')}
              >
                <div>
                  <p className="font-semibold text-ink">{match.productName}</p>
                  <p className="text-secondary text-ink-3">{[extraIngredients(match), match.form[0].toUpperCase() + match.form.slice(1)].filter(Boolean).join(' · ')}</p>
                </div>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
              </li>
            ))}
          </ul>
        </div>
      )}
      {canScan && value.trim().length >= 3 && !matches.length && (
        <p role="status" className="mt-2 text-secondary text-ink-3">No match in the offline list. You can save the name as written on the pack.</p>
      )}
    </div>
  );
}
