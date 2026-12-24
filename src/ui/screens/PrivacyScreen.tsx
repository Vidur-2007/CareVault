// Privacy (/privacy): what stays on this device, what goes to Render, Modal, Hugging Face and
// Gemini, when, for how long, and how to delete it. Every statement is taken from the code and
// names its file (privacy/privacyFacts.ts); what the code cannot show is listed as not confirmed.
// Outside the app lock and the navigation: a person opening a shared passport can read it too.
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { NOT_CONFIRMED, PRIVACY_SECTIONS } from './privacy/privacyFacts';

export function PrivacyScreen() {
  useDocumentTitle('Privacy');
  const navigate = useNavigate();
  // Back where the reader came from (Welcome, Settings, a shared passport); Home when opened directly.
  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));

  return (
    <main id="main" className="mx-auto max-w-[820px] px-5 py-6 md:px-10 md:py-9">
      <button type="button" onClick={() => void back()} className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Back
      </button>
      <h1 className="mt-2 section-title">Privacy</h1>
      <p className="mt-2 max-w-2xl text-ink-2">
        What CareVault keeps on this device, what it sends and to whom, when, for how long, and how to delete it. Each statement names the part of CareVault&rsquo;s code it is taken from.
      </p>

      <nav aria-label="On this page" className="mt-4">
        <ul className="flex flex-wrap gap-x-4">
          {PRIVACY_SECTIONS.map((s) => (
            <li key={s.id}><a href={`#${s.id}`} className="inline-flex min-h-11 items-center font-semibold text-teal hover:text-teal-ink">{s.title}</a></li>
          ))}
          <li><a href="#not-confirmed" className="inline-flex min-h-11 items-center font-semibold text-teal hover:text-teal-ink">Not confirmed</a></li>
        </ul>
      </nav>

      <div className="mt-6 flex flex-col gap-8">
        {PRIVACY_SECTIONS.map((s) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`}>
            <h2 id={`${s.id}-title`} className="font-sans text-card-sm font-semibold md:text-card">{s.title}</h2>
            <ul className="mt-3 flex flex-col gap-3">
              {s.facts.map((f) => (
                <li key={f.text} className="rounded-panel border border-line bg-surface p-4">
                  <p className="text-ink">{f.text}</p>
                  <p className="mt-1 break-words text-secondary text-ink-3">From the code: {f.from.join(', ')}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section id="not-confirmed" aria-labelledby="not-confirmed-title">
          <h2 id="not-confirmed-title" className="font-sans text-card-sm font-semibold md:text-card">Not confirmed by the code</h2>
          <p className="mt-2 text-ink-2">These depend on the services themselves, so CareVault cannot promise them.</p>
          <ul className="mt-3 list-disc pl-6 text-ink">
            {NOT_CONFIRMED.map((t) => <li key={t} className="mt-2">{t}</li>)}
          </ul>
        </section>
      </div>
    </main>
  );
}
