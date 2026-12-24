// Public shared passport, /share/:id (UI spec 4.11). No app shell, no navigation, no analytics or
// external requests. The key is read from location.hash and never sent to the server. States:
// loading, missing key, expired, revoked, not found, already used, and any other error with Try
// again. A link that opens only once waits for View passport: loading the page does not use it up,
// so a chat app that fetches the link for a preview card leaves it for the person it was sent to.
import { Clock, Eye, FileQuestion, Link2Off, Lock, Printer, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import type { ServiceError, SharedPassport } from '../../contract/types';
import { Button } from '../components/Button';
import { Logo } from '../components/Logo';
import { PassportView } from '../components/PassportView';
import { SkeletonList } from '../components/Skeleton';
import { useServices } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { toServiceError } from '../hooks/toServiceError';
import { formatLocalDateTime } from '../lib/format';
import { LINK_USED_MESSAGE } from '../../contract/visitShare';

/** Shown on an open-once link before anything is opened. */
export const OPEN_ONCE_NOTICE = 'This link can be opened once. Press View passport when you are ready.';
import { SharedReports, SharedTrends, SharedVisitBrief } from './share/VisitShareSections';

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-ground print:bg-white">
      <div className="mx-auto w-full max-w-[940px] px-4 py-6 md:px-5 md:py-10 print:p-0">
        {children}
        <footer className="mt-8 border-t border-line pt-3 text-secondary text-ink-3 print:hidden">
          <Link to="/privacy" className="inline-flex min-h-11 items-center font-semibold text-teal hover:text-teal-ink">Privacy: what CareVault keeps and sends</Link>
        </footer>
      </div>
    </div>
  );
}

function StateMessage({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Frame>
      <header><Logo /></header>
      <main className="mt-10 rounded-card border border-line bg-surface p-7 shadow-card md:p-10">
        <div className="flex size-14 items-center justify-center rounded-full bg-grey-tint text-ink-2 [&_svg]:size-7">{icon}</div>
        <h1 className="mt-5 text-page-sm md:text-[length:calc(36px*var(--text-scale))]">{title}</h1>
        <div className="mt-3 max-w-xl text-ink-2">{children}</div>
      </main>
    </Frame>
  );
}

/** Why a link does not open, in words for the person holding it. */
function ErrorState({ error, onRetry }: { error: ServiceError; onRetry: () => void }) {
  switch (error.code) {
    case 'expired':
      if (error.message === LINK_USED_MESSAGE) {
        return (
          <StateMessage icon={<Link2Off />} title="This link has already been opened">
            It could be opened only once, and it has been. Ask the person who shared it for a new link.
          </StateMessage>
        );
      }
      return (
        <StateMessage icon={<Clock />} title="This passport link has expired">
          Shared passports can be opened for a limited time only. Ask for a new link.
        </StateMessage>
      );
    case 'revoked':
      return (
        <StateMessage icon={<Link2Off />} title="This link was turned off">
          The person who shared it revoked this link, so the passport can no longer be opened with it.
        </StateMessage>
      );
    case 'not_found':
      return (
        <StateMessage icon={<FileQuestion />} title="This passport could not be found">
          The link may have expired, or be mistyped or incomplete. Expired passports are deleted from the server. Check the link, or
          ask for a new one.
        </StateMessage>
      );
    default:
      return (
        <StateMessage icon={<TriangleAlert />} title="The passport could not be opened">
          <p>{error.message}</p>
          <Button variant="secondary" className="mt-5" onClick={onRetry}>Try again</Button>
        </StateMessage>
      );
  }
}

export function ShareScreen() {
  useDocumentTitle('Shared passport');
  const services = useServices();
  const { id = '' } = useParams();
  const { hash } = useLocation();
  const key = hash.startsWith('#') ? hash.slice(1) : hash;
  // Only a look: an open-once link answers that it is one, and stays unused.
  const [viewed, setViewed] = useState<SharedPassport | null>(null);
  const preview = useServiceQuery((s) => s.sharing.preview(id, key), [id, key], { enabled: key !== '' && viewed === null });
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<ServiceError | null>(null);

  const view = async () => {
    setOpening(true);
    setOpenError(null);
    try {
      setViewed(await services.sharing.open(id, key));
    } catch (err) {
      setOpenError(toServiceError(err));
    } finally {
      setOpening(false);
    }
  };

  if (!key) {
    return (
      <StateMessage icon={<Lock />} title="This link is incomplete">
        The part of the link after the # sign is missing. It holds the key that unlocks the passport. Ask for the full link again, or scan
        the QR code.
      </StateMessage>
    );
  }

  // Once opened, the passport stays on the page: asking again would find an open-once link used.
  if (viewed) return <SharedView shared={viewed} />;

  if (preview.loading) {
    return (
      <Frame>
        <header><Logo /></header>
        <main>
          <h1 className="mt-8 text-page-sm">Shared passport</h1>
          <div className="mt-4" role="status" aria-label="Opening the passport">
            <p className="mb-4 text-ink-2">Opening and decrypting the passport…</p>
            <SkeletonList count={3} />
          </div>
        </main>
      </Frame>
    );
  }

  if (preview.error) return <ErrorState error={preview.error} onRetry={preview.reload} />;
  if (openError) return <ErrorState error={openError} onRetry={() => void view()} />;
  if (!preview.data) return null;

  if (preview.data.kind === 'open_once') {
    const { expiresAt } = preview.data;
    return (
      <StateMessage icon={<Eye />} title="A passport was shared with you">
        <p className="font-semibold text-ink">{OPEN_ONCE_NOTICE}</p>
        <p className="mt-2">
          After that, the link no longer opens, so keep this page open while you read it, or print it.
          {expiresAt ? ` The link works until ${formatLocalDateTime(expiresAt)}.` : ''}
        </p>
        <Button className="mt-5" icon={<Eye aria-hidden className="size-5" />} loading={opening} onClick={() => void view()}>
          View passport
        </Button>
      </StateMessage>
    );
  }

  return <SharedView shared={preview.data.shared} />;
}

function SharedView({ shared: s }: { shared: SharedPassport }) {
  return (
    <Frame>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="flex items-center gap-2 text-secondary text-ink-3">
          <Lock aria-hidden className="size-4" />
          {s.reports !== null ? 'Shared for a visit' : 'Shared passport'} · read-only{s.revision ? ` · passport ${s.revision}` : ''}
        </p>
        <Button variant="secondary" size="sm" icon={<Printer aria-hidden className="size-4" />} onClick={() => window.print()}>Print</Button>
      </header>
      <main>
        {/* A visit share: the passport, then the visit brief, the reports and the trends, in that order. */}
        <PassportView passport={s.passport} revision={s.revision} briefFollows={s.reports !== null} />
        {s.reports !== null && (
          <>
            <SharedVisitBrief passport={s.passport} reports={s.reports} />
            <SharedReports reports={s.reports} />
            <SharedTrends reports={s.reports} />
          </>
        )}
      </main>
    </Frame>
  );
}
