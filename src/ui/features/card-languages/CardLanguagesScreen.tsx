// Emergency card in other languages (/passport/emergency/languages): the emergency card with its
// labels and fixed sentences in Hindi, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi or
// Gujarati, each over the English label, for a neighbour, a driver, a paramedic or a hospital desk
// that reads that language. Names, medicines and other details stay exactly as recorded. Built on
// this device from the live passport, so it opens without a connection; nothing is downloaded.
import { ArrowLeft, Printer, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { EmergencyNumbers } from '../../components/EmergencyNumbers';
import { ErrorPanel } from '../../components/ErrorPanel';
import { Logo } from '../../components/Logo';
import { SkeletonList } from '../../components/Skeleton';
import { useProfile } from '../../hooks/useContexts';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { ageFrom, formatDate } from '../../lib/format';
import type { CardRow, CardValue } from './cardData';
import { cardRows } from './cardData';
import { fontFor, readLanguage, writeLanguage } from './language';
import type { CardStringKey, LanguageCode } from './strings';
import { ENGLISH, LANGUAGES, STRINGS } from './strings';

export const PAGE_TITLE = 'Emergency card in other languages';
export const LABELS_ONLY_NOTE = 'Translation of labels only; medical details are as recorded.';

const big = 'text-[length:calc(20px*var(--text-scale))] leading-snug print:text-[11pt]';
const english = 'block text-secondary text-ink-3 print:text-[8pt]';

/** A fixed text in the chosen language, with the English under it. */
function Both({ k, code, strong }: { k: CardStringKey; code: LanguageCode; strong?: boolean }) {
  return (
    <>
      <span lang={code} style={{ fontFamily: fontFor(code) }} className={`block ${strong ? `${big} font-semibold text-ink` : 'font-semibold text-ink-2 print:text-[9pt]'}`}>
        {STRINGS[code][k]}
      </span>
      <span lang="en" className={english}>{ENGLISH[k]}</span>
    </>
  );
}

function Value({ value, code }: { value: CardValue; code: LanguageCode }) {
  if (value.kind === 'fixed') return <Both k={value.key} code={code} strong />;
  if (value.items.length === 1) return <span className={`block font-semibold text-ink ${big}`}>{value.items[0]}</span>;
  return (
    <ul className={`grid gap-1 font-semibold text-ink ${big}`}>
      {value.items.map((item, i) => <li key={`${i}-${item}`}>{item}</li>)}
    </ul>
  );
}

function Row({ row, code }: { row: CardRow; code: LanguageCode }) {
  return (
    <div data-row={row.label} className={`break-inside-avoid border-t border-line py-3 first:border-t-0 print:py-[1.5mm] ${row.alert ? 'rounded-panel border-t-0 bg-red-tint px-3' : ''}`}>
      <dt><Both k={row.label} code={code} /></dt>
      <dd className="mt-1">
        <Value value={row.value} code={code} />
      </dd>
    </div>
  );
}

export function CardLanguagesScreen() {
  useDocumentTitle(PAGE_TITLE);
  const { profile, prescribers, today } = useProfile();
  const p = profile!;
  const pid = p.id;
  const live = useServiceQuery((s) => s.passport.live(pid), [pid]);
  const [code, setCode] = useState<LanguageCode>(readLanguage);
  const choose = (next: LanguageCode) => {
    setCode(next);
    writeLanguage(next);
  };

  const passport = live.data;
  const ready = !live.loading && !live.error && !!passport;
  const chosen = LANGUAGES.find((l) => l.code === code)!;
  const rows = passport ? cardRows(p, passport, prescribers, ageFrom(p.birthYear, today)) : [];

  return (
    <div className="page-gutter py-6 md:py-12 print:p-0">
      <div data-print-hide className="flex flex-col gap-4 print:hidden">
        <Link to="/passport/emergency" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
          <ArrowLeft aria-hidden className="size-5" />
          Emergency card
        </Link>
        <div className="max-w-2xl">
          <h1 className="text-page-sm md:text-page">{PAGE_TITLE}</h1>
          <p className="mt-2 text-ink-2">
            For a neighbour, a driver, an ambulance or a hospital desk that reads another language: the card’s labels in that language, each over the English.
          </p>
          <p className="mt-3 rounded-panel border border-line bg-surface-muted px-4 py-3 font-semibold text-ink">{LABELS_ONLY_NOTE}</p>
          <p className="mt-3 flex items-start gap-2 text-secondary text-ink-3">
            <WifiOff aria-hidden className="mt-0.5 size-5 shrink-0" />
            Made on this device, so it also opens without a connection. The translations were written for this app; ask someone who reads the language to check them before relying on them.
          </p>
        </div>

        <fieldset className="max-w-2xl">
          <legend className="font-sans text-card-sm font-semibold text-ink">Language of the labels</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {LANGUAGES.map((l) => (
              <label key={l.code} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-panel border px-3 py-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-teal ${l.code === code ? 'border-teal bg-teal-tint' : 'border-line bg-surface hover:border-teal'}`}>
                <input type="radio" name="card-language" value={l.code} checked={l.code === code} onChange={() => choose(l.code)} className="size-5 shrink-0 accent-teal" />
                <span className="min-w-0">
                  <span lang={l.code} style={{ fontFamily: fontFor(l.code) }} className="block text-[length:calc(18px*var(--text-scale))] font-semibold text-ink">{STRINGS[l.code].languageName}</span>
                  <span className="block text-secondary text-ink-3">{l.english}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {ready && (
          <div>
            <Button icon={<Printer aria-hidden className="size-5" />} onClick={() => window.print()}>Print the card</Button>
          </div>
        )}
      </div>

      {live.loading ? <div className="mt-4"><SkeletonList count={2} label="Preparing the card" /></div>
        : !passport || live.error ? <ErrorPanel className="mt-6" title="The card could not be prepared" message={live.error?.message} onRetry={live.reload} />
        : (
      <article
        aria-label={`Emergency card for ${p.name} in ${chosen.english} and English`}
        translate="no"
        className="mx-auto mt-6 max-w-[560px] break-inside-avoid rounded-card border-2 border-red-line bg-surface p-5 shadow-card print:mt-0 print:max-w-[132mm] print:rounded-[4mm] print:p-[5mm] print:text-[9pt] print:shadow-none"
      >
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0 text-red-ink">
            <span lang={code} style={{ fontFamily: fontFor(code) }} className={`block font-semibold ${big}`}>{STRINGS[code].cardTitle}</span>
            <span lang="en" className="block text-secondary font-semibold uppercase tracking-wide print:text-[8pt]">{ENGLISH.cardTitle}</span>
          </div>
          <Logo small withName={false} />
        </header>

        <dl className="mt-3 grid print:mt-1">
          {rows.map((row) => <Row key={row.label} row={row} code={code} />)}
          <div data-row="emergencyNumbers" className="break-inside-avoid border-t border-line py-3 print:py-[1.5mm]">
            <dt><Both k="emergencyNumbers" code={code} /></dt>
            <dd className="mt-1">
              <Both k="callForHelp" code={code} strong />
              <EmergencyNumbers className="mt-2" />
            </dd>
          </div>
        </dl>

        <footer className="mt-3 border-t border-line pt-3 print:pt-[1.5mm]">
          <Both k="madeByFamily" code={code} />
          <p className="mt-2 text-secondary text-ink-3 print:text-[7.5pt]">{LABELS_ONLY_NOTE} Prepared {formatDate(today)}. Not a clinical record.</p>
        </footer>
      </article>
        )}
    </div>
  );
}
