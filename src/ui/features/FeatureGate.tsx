// A feature's page, or a plain note that the feature is turned off.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useFeatureOn } from './flags';
import type { FeatureModule } from './types';

export function FeatureGate({ feature, children }: { feature: FeatureModule; children: ReactNode }) {
  const on = useFeatureOn(feature);
  if (on) return <>{children}</>;
  return (
    <div className="page-gutter py-9">
      <h1 className="section-title">{feature.title} is turned off</h1>
      <p className="mt-3 text-ink-2">
        It can be turned on again in <Link to="/settings#features" className="font-semibold text-teal-ink underline underline-offset-2">Settings › Extra features</Link>.
      </p>
    </div>
  );
}
