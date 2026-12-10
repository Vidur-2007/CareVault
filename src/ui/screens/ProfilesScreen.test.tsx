import '../test/configureTesting';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

function renderAt(path: string, opts: { seeded?: boolean } = {}) {
  const services = createMockServicesV2({ delayMs: 0, fail: () => null, ...opts });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return { services, router };
}

const chooser = () => screen.findByRole('heading', { level: 1, name: 'Who are you looking after today?' });

beforeEach(() => {
  // A new visit: no profile chosen in this tab yet.
  sessionStorage.removeItem('cv.session');
});

afterEach(() => {
  localStorage.removeItem('cv.profileId');
  sessionStorage.removeItem('cv.session');
});

describe('Choose a profile (the main page)', () => {
  it('opens on the chooser, lists every profile, and opens the one tapped', async () => {
    const { router } = renderAt('/');
    expect(await chooser()).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/profiles');
    expect(document.title).toBe('Choose a profile · CareVault');
    expect(screen.queryAllByRole('navigation', { name: 'Main' })).toHaveLength(0);

    const list = screen.getByRole('list', { name: 'Profiles on this device' });
    const ramesh = within(list).getByRole('button', { name: /^Open Ramesh Iyer, Father, \d+$/ });
    const lakshmi = within(list).getByRole('button', { name: /^Open Lakshmi Iyer, Mother, \d+$/ });
    expect(ramesh).toHaveTextContent('Looked after by Anjali Iyer (daughter)');
    expect(await within(ramesh).findByText(/\d+ medicines? taken · \d+ records?/)).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: /Add a profile/ })).toHaveAttribute('href', '/welcome?new=profile');
    expect(screen.getByText(/no accounts or passwords/)).toBeInTheDocument();

    await userEvent.click(lakshmi);
    expect(await screen.findByRole('heading', { level: 1, name: 'Lakshmi Iyer' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(localStorage.getItem('cv.profileId')).toBe(IDS.lakshmi);
    expect(sessionStorage.getItem('cv.session')).toBe('open');
  });

  it('marks the last opened profile, and returns to the page that was asked for', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    const { router } = renderAt('/passport/results');
    expect(await chooser()).toBeInTheDocument();
    const lakshmi = screen.getByRole('button', { name: /^Open Lakshmi Iyer/ });
    expect(lakshmi).toHaveTextContent('Last opened');
    expect(screen.getByRole('button', { name: /^Open Ramesh Iyer/ })).not.toHaveTextContent('Last opened');

    await userEvent.click(lakshmi);
    expect(await screen.findByRole('heading', { level: 1, name: 'Test results' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/passport/results');
  });

  it('does not reopen another profile’s record: choosing someone else shows the section instead', async () => {
    localStorage.setItem('cv.profileId', IDS.ramesh);
    const { router } = renderAt(`/records/${IDS.documents.lipidProfile}`);
    await userEvent.click(await screen.findByRole('button', { name: /^Open Lakshmi Iyer/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Records' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/records');
  });

  it('stays in the profile on a reload of the same tab, and the profile menu leads back to the chooser', async () => {
    sessionStorage.setItem('cv.session', 'open');
    const { router } = renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Ramesh Iyer' })).toBeInTheDocument();
    const menus = screen.getAllByRole('button', { name: /Profile menu/ });
    await userEvent.click(menus[0]);
    await userEvent.click(screen.getByRole('link', { name: 'All profiles' }));
    expect(await chooser()).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/profiles');
    expect(screen.getByRole('button', { name: /^Open Ramesh Iyer/ })).toHaveTextContent('Open now');
  });

  it('sends a device with no profiles to Welcome', async () => {
    const { router } = renderAt('/profiles', { seeded: false });
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome to CareVault' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/welcome');
  });
});
