import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sparkles } from 'lucide-react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { FeatureLinks } from './FeatureLinks';
import { FeaturesSection } from './FeaturesSection';
import { featureOn, setFeatureOn } from './flags';
import { FEATURES } from './registry';
import { featureRoutes } from './routes';
import type { FeatureModule } from './types';

const demo: FeatureModule = {
  id: 'demo-test',
  title: 'Demo feature',
  summary: 'Only for this test.',
  defaultOn: true,
  routes: [{ path: '/demo', element: <h1>Demo page</h1> }],
  home: { to: '/demo', label: 'Open the demo', detail: 'A test link', icon: Sparkles },
};

const at = (path: string, extra: { path: string; element: React.ReactNode }[] = []) =>
  render(<RouterProvider router={createMemoryRouter([...featureRoutes([demo]), ...extra], { initialEntries: [path] })} />);

describe('feature modules', () => {
  beforeEach(() => localStorage.clear());

  it('every registered module has a unique id, a title, a summary and at least one route, unless it adds to an existing screen', () => {
    // Modules that change an existing screen instead of adding a page.
    const extendsAScreen = new Set(['ask-followups']);
    const ids = FEATURES.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of FEATURES) {
      expect(f.title && f.summary).toBeTruthy();
      if (extendsAScreen.has(f.id)) expect(f.routes).toEqual([]);
      else expect(f.routes.length).toBeGreaterThan(0);
      expect(/^[a-z0-9-]+$/.test(f.id)).toBe(true);
    }
  });

  it('shows a feature that is on, and a note with the way back when it is turned off', async () => {
    at('/demo');
    expect(screen.getByRole('heading', { name: 'Demo page' })).toBeInTheDocument();
    setFeatureOn('demo-test', false);
    expect(await screen.findByRole('heading', { name: 'Demo feature is turned off' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Settings › Extra features' })).toHaveAttribute('href', '/settings#features');
  });

  it('turns a feature off and on from Settings, and Home links follow', async () => {
    const user = userEvent.setup();
    at('/', [{ path: '/', element: <><FeaturesSection features={[demo]} /><FeatureLinks features={[demo]} /></> }]);
    expect(screen.getByRole('link', { name: /Open the demo/ })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Demo feature' }));
    expect(featureOn(demo)).toBe(false);
    expect(screen.queryByRole('link', { name: /Open the demo/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Demo feature' }));
    expect(screen.getByRole('link', { name: /Open the demo/ })).toBeInTheDocument();
  });
});
