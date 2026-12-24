import '../../test/configureTesting';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, matchRoutes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { needsDoctor, urgentTopic } from '../../../contract/askSafety';
import { SAMPLE_PROFILE_IDS } from '../../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../../contract/services';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { setFeatureOn } from '../flags';
import { DOCTOR_QUESTION, RECORD_QUESTION, TOUR_STEPS } from './steps';
import { setTourStep, tourStep } from './tourState';

const make = (seeded = true) => createMockServicesV2({ delayMs: 0, seeded, fail: () => null });

function renderAt(path: string, services: CareVaultServices = make()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}

const bar = () => screen.queryByRole('complementary', { name: 'Guided tour' });
const tourPage = () => screen.findByRole('heading', { level: 1, name: 'CareVault in three minutes' });

beforeEach(() => {
  localStorage.removeItem('carevault.features.v1');
  sessionStorage.removeItem('carevault.tour.v1');
});
afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

describe('the tour steps', () => {
  it('has eight steps, each with a title, what to notice, a short text and a real screen', () => {
    expect(TOUR_STEPS).toHaveLength(8);
    for (const step of TOUR_STEPS) {
      expect(step.title && step.notice && step.body).toBeTruthy();
      const path = step.go.to.split(/[?#]/)[0];
      const matched = matchRoutes(routes, path)?.at(-1)?.route.path;
      expect(matched, step.go.to).toBeDefined();
      expect(matched, step.go.to).not.toBe('*');
    }
  });

  it('asks a record question, and a question that Ask hands to the doctor without answering', () => {
    expect(needsDoctor(RECORD_QUESTION)).toBe(false);
    expect(urgentTopic(RECORD_QUESTION, null)).toBeNull();
    expect(needsDoctor(DOCTOR_QUESTION)).toBe(true);
    expect(urgentTopic(DOCTOR_QUESTION, null)).toBeNull();
  });

  it('never gives a dose or tells anyone to stop or change a medicine', () => {
    for (const step of TOUR_STEPS) {
      const text = `${step.notice} ${step.body}`.replace(DOCTOR_QUESTION, '');
      expect(text).not.toMatch(/\byou should\b|\bstop taking\b|\bsafe to\b/i);
    }
  });
});

describe('the tour page', () => {
  it('is linked from Home under More', async () => {
    renderAt('/');
    const link = await screen.findByRole('link', { name: /Take the 3-minute tour/ });
    expect(link).toHaveAttribute('href', '/tour');
  });

  it('lists every step, each with a way to its screen', async () => {
    renderAt('/tour');
    await tourPage();
    const list = within(screen.getByRole('region', { name: 'All steps' })).getAllByRole('listitem');
    expect(list).toHaveLength(TOUR_STEPS.length);
    TOUR_STEPS.forEach((step, i) => {
      expect(within(list[i]).getByRole('heading', { level: 3, name: `${i + 1}. ${step.title}` })).toBeInTheDocument();
      expect(within(list[i]).getByText(step.body)).toBeInTheDocument();
      expect(within(list[i]).getByRole('button', { name: `Go there: ${step.go.label}` })).toBeInTheDocument();
    });
    expect(within(list[1]).getByRole('link', { name: 'Download the sample prescription' })).toHaveAttribute('href', '/sample-docs/rx-rao-2026-11-13.pdf');
  });

  it('starts, moves with Next and Back, and ends', async () => {
    const user = userEvent.setup();
    renderAt('/tour');
    await tourPage();
    const now = () => screen.getByRole('region', { name: TOUR_STEPS[tourStep() ?? 0].title });
    expect(tourStep()).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Start the tour' }));
    expect(tourStep()).toBe(0);
    expect(within(now()).getByText('Step 1 of 8')).toBeInTheDocument();
    expect(within(now()).getByRole('button', { name: 'Back' })).toBeDisabled();

    await user.click(within(now()).getByRole('button', { name: 'Next' }));
    await user.click(within(now()).getByRole('button', { name: 'Next' }));
    expect(within(now()).getByText('Step 3 of 8')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: TOUR_STEPS[2].title })).toBeInTheDocument();
    await user.click(within(now()).getByRole('button', { name: 'Back' }));
    expect(tourStep()).toBe(1);
    expect(screen.getAllByRole('listitem').find((li) => li.getAttribute('aria-current') === 'step')).toHaveTextContent(TOUR_STEPS[1].title);

    await user.click(within(now()).getByRole('button', { name: 'End the tour' }));
    expect(tourStep()).toBeNull();
    expect(sessionStorage.getItem('carevault.tour.v1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start the tour' })).toBeInTheDocument();
  });

  it('finishes on the last step', async () => {
    const user = userEvent.setup();
    setTourStep(TOUR_STEPS.length - 1);
    renderAt('/tour');
    await tourPage();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Finish the tour' }));
    expect(tourStep()).toBeNull();
  });
});

describe('the tour bar', () => {
  it('is not shown when no tour is running, nor on the tour page itself', async () => {
    renderAt('/');
    await screen.findByRole('heading', { level: 1, name: 'Ramesh Iyer' });
    expect(bar()).toBeNull();
    cleanup();

    setTourStep(2);
    renderAt('/tour');
    await tourPage();
    expect(bar()).toBeNull();
  });

  it('follows the tour across screens, with Next, Back and End', async () => {
    const user = userEvent.setup();
    const router = renderAt('/tour');
    await tourPage();
    await user.click(screen.getByRole('button', { name: 'Start the tour' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getAllByRole('button', { name: 'Go there: Add a record' })[0]);
    await waitFor(() => expect(router.state.location.pathname).toBe('/records/add'));

    const tour = await screen.findByRole('complementary', { name: 'Guided tour' });
    expect(tour).toHaveTextContent(`Step 2 of 8 · ${TOUR_STEPS[1].notice}`);

    // The review carries on in the add flow: Next keeps the screen.
    await user.click(within(tour).getByRole('button', { name: 'Next' }));
    expect(tour).toHaveTextContent('Step 3 of 8');
    expect(router.state.location.pathname).toBe('/records/add');

    // The next step opens its own screen.
    await user.click(within(tour).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/passport/emergency'));
    expect(bar()).toHaveTextContent('Step 4 of 8');
    expect(sessionStorage.getItem('carevault.tour.v1')).toBe(JSON.stringify({ step: 3 }));

    await user.click(within(bar()!).getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/records'));
    expect(bar()).toHaveTextContent('Step 3 of 8');

    await user.click(within(bar()!).getByRole('button', { name: 'End the tour' }));
    expect(bar()).toBeNull();
    expect(tourStep()).toBeNull();
  });

  it('keeps its place when the app opens again in the same tab', async () => {
    setTourStep(4);
    renderAt('/');
    const tour = await screen.findByRole('complementary', { name: 'Guided tour' });
    expect(tour).toHaveTextContent(`Step 5 of 8 · ${TOUR_STEPS[4].notice}`);
    expect(within(tour).getByRole('link', { name: 'All steps of the tour' })).toHaveAttribute('href', '/tour');
  });

  it('opens Ask with the question in the box, not sent', async () => {
    const user = userEvent.setup();
    setTourStep(3);
    const services = make();
    const ask = vi.spyOn(services.records, 'ask');
    const router = renderAt('/passport/emergency', services);
    const tour = await screen.findByRole('complementary', { name: 'Guided tour' });
    await user.click(within(tour).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/ask'));
    expect(await screen.findByDisplayValue(RECORD_QUESTION)).toBeInTheDocument();
    expect(ask).not.toHaveBeenCalled();
  });

  it('is not shown when the tour is turned off, and the page says so', async () => {
    setFeatureOn('tour', false);
    setTourStep(1);
    renderAt('/');
    await screen.findByRole('heading', { level: 1, name: 'Ramesh Iyer' });
    expect(bar()).toBeNull();
    expect(screen.queryByRole('link', { name: /Take the 3-minute tour/ })).toBeNull();
    cleanup();

    renderAt('/tour');
    expect(await screen.findByRole('heading', { level: 1, name: 'Guided tour is turned off' })).toBeInTheDocument();
  });
});

describe('the sample family', () => {
  it('offers to load the sample profiles when another profile is open, and keeps that profile', async () => {
    const user = userEvent.setup();
    const services = make(false);
    const own = await services.profiles.create({ name: 'Meera Nair', relation: 'Myself', birthYear: null, caregiverName: '', caregiverRelation: '', emergencyContact: null });
    localStorage.setItem('cv.profileId', own.id);
    renderAt('/tour', services);
    await tourPage();
    const offer = screen.getByRole('region', { name: 'The tour uses the sample family' });
    expect(offer).toHaveTextContent('your own profiles and records are not changed');
    await user.click(within(offer).getByRole('button', { name: 'Load the sample profiles' }));

    await waitFor(() => expect(localStorage.getItem('cv.profileId')).toBe(SAMPLE_PROFILE_IDS[0]));
    await tourPage();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'The tour uses the sample family' })).toBeNull());
    const ids = (await services.profiles.list()).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([own.id, ...SAMPLE_PROFILE_IDS]));
  });

  it('opens the sample profile when it is already on the device', async () => {
    const user = userEvent.setup();
    const services = make();
    const own = await services.profiles.create({ name: 'Meera Nair', relation: 'Myself', birthYear: null, caregiverName: '', caregiverRelation: '', emergencyContact: null });
    localStorage.setItem('cv.profileId', own.id);
    renderAt('/tour', services);
    await tourPage();
    await user.click(screen.getByRole('button', { name: 'Open Ramesh’s sample profile' }));
    await waitFor(() => expect(localStorage.getItem('cv.profileId')).toBe(SAMPLE_PROFILE_IDS[0]));
  });

  it('is not offered when the sample profile is open', async () => {
    renderAt('/tour');
    await tourPage();
    expect(screen.queryByRole('region', { name: 'The tour uses the sample family' })).toBeNull();
  });
});

describe('one-time links in the tour', () => {
  afterEach(() => vi.restoreAllMocks());
  const shareStep = () => TOUR_STEPS.find((s) => s.whenOpenOnce)!;
  const shareItem = () =>
    within(screen.getByRole('region', { name: 'All steps' })).getAllByRole('listitem')[TOUR_STEPS.indexOf(shareStep())];

  it('are mentioned when this server says links can open once only', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true, shareStore: true, shareOpenOnce: true }));
    renderAt('/tour');
    await tourPage();
    expect(await within(shareItem()).findByText(/opens once only/)).toBeInTheDocument();
    expect(fetch.mock.calls.map((c) => String(c[0]))).toEqual(['/api/health']);
  });

  it('are not mentioned when the server cannot make them', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true, shareStore: true, shareOpenOnce: false }));
    renderAt('/tour');
    await tourPage();
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(within(shareItem()).getByText(shareStep().body)).toBeInTheDocument();
    expect(within(shareItem()).queryByText(/once only/)).toBeNull();
  });

  it('are not mentioned when the server does not answer', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    renderAt('/tour');
    await tourPage();
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(within(shareItem()).queryByText(/once only/)).toBeNull();
  });
});

describe('the sample banner', () => {
  it('says the sample’s dates come from the day it was loaded, with no calendar of its own', async () => {
    renderAt('/');
    const banner = (await screen.findByText(/is fictional/)).closest('p')!;
    expect(banner).toHaveTextContent('Its dates were set from the day the sample was loaded; the dates printed on its papers stay as printed.');
    expect(banner).not.toHaveTextContent(/Records use/);
  });
});
