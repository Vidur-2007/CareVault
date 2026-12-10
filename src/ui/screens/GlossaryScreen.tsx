// Glossary (/records/glossary): the abbreviations and terms found on prescriptions and lab reports,
// in plain words. A fixed list, searchable; it says what a term means, never what a value means.
import { ArrowLeft, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { searchGlossary, type GlossaryEntry } from './insights/glossary';

const GROUPS: GlossaryEntry['group'][] = ['Prescriptions', 'Lab tests', 'Units', 'Reports'];

export function GlossaryScreen() {
  useDocumentTitle('Glossary');
  const [query, setQuery] = useState('');
  const found = searchGlossary(query);
  return (
    <div className="page-gutter py-6 md:py-12">
      <Link to="/records" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Records
      </Link>
      <h1 className="mt-2 text-page-sm md:text-page">Glossary</h1>
      <p className="mt-3 max-w-2xl text-ink-2">Abbreviations and terms seen on prescriptions and lab reports, in plain words. What a result means for the patient is for the doctor to say.</p>
      <label className="mt-6 flex max-w-xl flex-col gap-2 font-semibold text-ink">
        Find a term
        <span className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="For example: TDS or LDL" autoComplete="off"
            className="min-h-12 w-full rounded-button border border-line-strong bg-surface pl-12 pr-4 font-normal text-ink" />
        </span>
      </label>
      <div className="mt-8 flex max-w-3xl flex-col gap-8" aria-live="polite">
        {found.length === 0 && <p className="text-ink-2">No term matches “{query.trim()}”.</p>}
        {GROUPS.map((g) => {
          const entries = found.filter((e) => e.group === g);
          if (!entries.length) return null;
          return (
            <section key={g} aria-labelledby={`glossary-${g}`}>
              <h2 id={`glossary-${g}`} className="text-card-sm md:text-card">{g}</h2>
              <GlossaryList entries={entries} />
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function GlossaryList({ entries }: { entries: GlossaryEntry[] }) {
  return (
    <dl className="mt-3 flex flex-col divide-y divide-line rounded-panel border border-line bg-surface">
      {entries.map((e) => (
        <div key={e.term} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <dt className="font-semibold text-ink">
            {e.term}
            {e.aliases.length > 0 && <span className="block text-secondary font-normal text-ink-3">also {e.aliases.slice(0, 3).join(', ')}</span>}
          </dt>
          <dd className="text-ink-2">{e.meaning}</dd>
        </div>
      ))}
    </dl>
  );
}
