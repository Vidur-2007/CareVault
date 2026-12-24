// How CareVault works (/agents): the agent map, a demo that runs Ask's device-side checks on a
// question without sending anything, and the measured numbers from the last eval run.
import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { AgentMap } from './AgentMap';
import type { AgentId } from './agents';
import { Measured } from './Measured';
import { TryIt } from './TryIt';
import { runDemo, serverInput, type DemoStatus, type Setup } from './demo';
import { ServerNow } from './ServerNow';
import { useServerFeatures } from '../../lib/serverFeatures';

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24">
      <h2 id={`${id}-title`} className="font-sans text-[length:calc(24px*var(--text-scale))] font-semibold text-ink">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function AgentsScreen() {
  useDocumentTitle('How CareVault works');
  const [asked, setAsked] = useState<string | null>(null);
  const server = useServerFeatures();
  const features = server.kind === 'up' ? server.features : null;
  const live = useMemo(() => (features ? serverInput(features) : null), [features]);
  const [picked, setPicked] = useState<Setup | null>(null);
  // Until a setup is picked, the demo follows this server's real answer, once it has one.
  const setup: Setup = picked ?? (live ? 'this-server' : 'ai-on');
  const choose = (s: Setup) => setPicked(s);
  const run = useMemo(() => (asked ? runDemo(asked, setup, live) : null), [asked, setup, live]);
  const status = useMemo(() => (run ? Object.fromEntries(run.steps.map((s) => [s.agent, s.status])) as Partial<Record<AgentId, DemoStatus>> : undefined), [run]);

  return (
    <div className="page-gutter py-6 md:py-9">
      <div className="mx-auto flex max-w-5xl flex-col gap-8">
        <header className="flex flex-col gap-3">
          <Link to="/" className="inline-flex min-h-11 items-center gap-2 self-start font-semibold text-teal hover:text-teal-ink">
            <ArrowLeft aria-hidden className="size-5" />
            Home
          </Link>
          <h1 className="section-title">How CareVault works</h1>
          <p className="max-w-3xl text-ink-2">
            CareVault is a set of small helpers, each with one job and its own checks. Most are plain code that runs on this device.
            AI models are used only to answer questions, and every answer they give is checked on this device before you see it.
          </p>
          <nav aria-label="On this page">
            <ul className="flex flex-wrap gap-x-5 gap-y-1">
              <li><a href="#server" className="inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">This server now</a></li>
              <li><a href="#map" className="inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">The map</a></li>
              <li><a href="#try" className="inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">Try it</a></li>
              <li><a href="#measured" className="inline-flex min-h-11 items-center font-semibold text-teal underline underline-offset-4">Measured</a></li>
            </ul>
          </nav>
        </header>

        <Section id="server" title="This server now">
          <div className="rounded-card-sm border border-line bg-surface px-4 py-5 shadow-card md:rounded-card md:px-6">
            <ServerNow state={server} />
          </div>
        </Section>

        <Section id="map" title="The map">
          <AgentMap status={status} />
        </Section>

        <Section id="try" title="Try it">
          <div className="rounded-card-sm border border-line bg-surface px-4 py-5 shadow-card md:rounded-card md:px-6">
            <TryIt run={run} setup={setup} onSetup={choose} hasLive={live !== null} onRun={(q) => setAsked(q.trim())} />
          </div>
          {run && <p className="mt-3 text-secondary text-ink-3">The steps of “Asking a question” on the map above now show how far this question went.</p>}
        </Section>

        <Section id="measured" title="Measured">
          <div className="rounded-card-sm border border-line bg-surface px-4 py-5 shadow-card md:rounded-card md:px-6">
            <Measured />
          </div>
        </Section>
      </div>
    </div>
  );
}
