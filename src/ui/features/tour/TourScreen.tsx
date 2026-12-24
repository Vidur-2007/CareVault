// The guided tour (/tour): eight steps through the first release story and the strongest features,
// on the sample family. The current step has Back, Next and "Go there", which opens the real
// screen; while the tour runs, the tour bar follows on every screen. Every step is also listed, so
// the page reads as an index of the tour.
import { ArrowLeft, ArrowRight, Check, Download, ExternalLink, Play, X } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cx } from '../../lib/cx';
import { useServerFeatures } from '../../lib/serverFeatures';
import { SampleOffer } from './SampleOffer';
import { stepBody, TOUR_STEPS, type TourStep } from './steps';
import { endTour, setTourStep, useTourStep } from './tourState';

function StepLinks({ step, index }: { step: TourStep; index: number }) {
  const navigate = useNavigate();
  const go = (to: string, state?: unknown) => {
    setTourStep(index);
    navigate(to, { state });
  };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <Button variant="secondary" size="sm" icon={<ExternalLink aria-hidden className="size-4" />} onClick={() => go(step.go.to, step.go.state)}
        aria-label={`Go there: ${step.go.label}`}>
        Go there
      </Button>
      {step.more && (
        <Button variant="quiet" onClick={() => go(step.more!.to)}>{step.more.label}</Button>
      )}
      {step.file && (
        <a href={step.file.href} download={step.file.name} className="inline-flex min-h-11 items-center gap-1.5 text-secondary font-semibold text-teal underline decoration-teal/40 underline-offset-4 hover:text-teal-ink">
          <Download aria-hidden className="size-4" />
          Download the sample prescription
        </a>
      )}
    </div>
  );
}

export function TourScreen() {
  useDocumentTitle('Guided tour');
  const running = useTourStep();
  const index = running ?? 0;
  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;
  const total = TOUR_STEPS.length;
  // One-time links are mentioned only when this site's server says it can make them.
  const server = useServerFeatures();
  const openOnce = server.kind === 'up' && server.features.shareOpenOnce;

  return (
    <div className="page-gutter py-6 md:py-12">
      <p className="text-secondary font-semibold text-teal">Guided tour</p>
      <h1 className="mt-2 text-page-sm md:text-page">CareVault in three minutes</h1>
      <p className="mt-3 max-w-2xl text-ink-2">
        {total} short steps through the screens that matter most, with the invented sample family. Each step opens the real screen; a small bar at the bottom keeps your place.
      </p>

      <SampleOffer />

      <section aria-labelledby="tour-now-title" className="mt-6 max-w-3xl rounded-card border border-line bg-surface p-5 shadow-card md:p-6">
        <p className="text-secondary font-semibold text-teal-ink">Step {index + 1} of {total}</p>
        <h2 id="tour-now-title" className="mt-1 font-sans text-card-sm font-semibold md:text-card">{step.title}</h2>
        <p className="mt-2 text-ink-2">{stepBody(step, openOnce)}</p>
        {running === null ? (
          <div className="mt-4">
            <Button cta icon={<Play aria-hidden className="size-5" />} onClick={() => setTourStep(0)}>Start the tour</Button>
          </div>
        ) : (
          <>
            <StepLinks step={step} index={index} />
            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              <Button variant="secondary" icon={<ArrowLeft aria-hidden className="size-5" />} disabled={index === 0} onClick={() => setTourStep(index - 1)}>Back</Button>
              {last ? (
                <Button icon={<Check aria-hidden className="size-5" />} onClick={endTour}>Finish the tour</Button>
              ) : (
                <Button icon={<ArrowRight aria-hidden className="size-5" />} onClick={() => setTourStep(index + 1)}>Next</Button>
              )}
              <Button variant="quiet" icon={<X aria-hidden className="size-4" />} className="ml-auto" onClick={endTour}>End the tour</Button>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="tour-all-title" className="mt-8 max-w-3xl">
        <h2 id="tour-all-title" className="font-sans text-card-sm font-semibold md:text-card">All steps</h2>
        <ol className="mt-3 flex flex-col gap-3">
          {TOUR_STEPS.map((s, i) => (
            <li
              key={s.title}
              aria-current={running === i ? 'step' : undefined}
              className={cx('rounded-panel border p-4', running === i ? 'border-teal/40 bg-surface-muted' : 'border-line bg-surface')}
            >
              <h3 className="font-semibold text-ink">
                <span className="text-teal-ink">{i + 1}.</span> {s.title}
              </h3>
              <p className="mt-1 text-ink-2">{stepBody(s, openOnce)}</p>
              <StepLinks step={s} index={i} />
            </li>
          ))}
        </ol>
      </section>

      <p className="mt-8 max-w-2xl text-secondary text-ink-3">
        Every person, doctor and document in the sample is invented. CareVault lists what you enter and confirm; it is not medical advice.
      </p>
    </div>
  );
}
