// The tour bar: while a tour is running, a small bar over every screen of the app says which step
// this is and what to notice, with Back, Next and End. It renders nothing when no tour is running,
// when the tour is turned off, and on the tour's own page (which has the same controls). On phones
// it sits above the tab bar, and a spacer of its height keeps the end of the page reachable.
import { ArrowLeft, ArrowRight, Check, ListOrdered, X } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { useFeatureOn } from '../flags';
import { TOUR_FLAG } from './meta';
import { TOUR_STEPS } from './steps';
import { endTour, setTourStep, useTourStep } from './tourState';

/**
 * Moves the tour to a step and opens that step's screen, unless Next leads to a step that carries
 * on where the user already is.
 */
function useMoveTour() {
  const navigate = useNavigate();
  const location = useLocation();
  return (index: number, forward: boolean) => {
    setTourStep(index);
    const step = TOUR_STEPS[index];
    if (step.continues && forward) return;
    // Already on that screen (two Ask steps): stay, so what is on it is kept.
    const path = step.go.to.split(/[?#]/)[0];
    if (path === location.pathname) return;
    navigate(step.go.to, { state: step.go.state });
  };
}

export function TourBar() {
  const on = useFeatureOn(TOUR_FLAG);
  const index = useTourStep();
  const location = useLocation();
  const move = useMoveTour();
  if (!on || index === null || location.pathname === '/tour') return null;
  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;

  return (
    <>
      <div aria-hidden data-print-hide className="h-28 print:hidden md:h-20" />
      <aside
        aria-label="Guided tour"
        data-print-hide
        className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 px-3 print:hidden md:bottom-4"
      >
        <div className="mx-auto flex max-w-[760px] flex-col gap-2 rounded-card border border-teal/30 bg-surface px-4 py-3 shadow-card md:flex-row md:items-center md:gap-4">
          <p aria-live="polite" className="min-w-0 flex-1 text-secondary text-ink-2">
            <strong className="font-semibold text-teal-ink">Step {index + 1} of {TOUR_STEPS.length}</strong>
            {' · '}
            {step.notice}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" icon={<ArrowLeft aria-hidden className="size-4" />} disabled={index === 0} onClick={() => move(index - 1, false)}>
              Back
            </Button>
            {last ? (
              <Button size="sm" icon={<Check aria-hidden className="size-4" />} onClick={endTour}>Finish</Button>
            ) : (
              <Button size="sm" icon={<ArrowRight aria-hidden className="size-4" />} onClick={() => move(index + 1, true)}>Next</Button>
            )}
            <Link
              to="/tour"
              aria-label="All steps of the tour"
              className="inline-flex size-11 items-center justify-center rounded-button text-teal hover:bg-surface-muted hover:text-teal-ink"
            >
              <ListOrdered aria-hidden className="size-5" />
            </Link>
            <button
              type="button"
              aria-label="End the tour"
              onClick={endTour}
              className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-button px-2 text-secondary font-semibold text-ink-3 hover:text-ink"
            >
              <X aria-hidden className="size-4" />
              End
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
