// The tour's page, loaded on its own chunk.
import { lazy, Suspense } from 'react';
import { ScreenFallback } from '../../components/ScreenFallback';

const TourScreen = lazy(async () => ({ default: (await import('./TourScreen')).TourScreen }));

export function TourPage() {
  return (
    <Suspense fallback={<ScreenFallback />}>
      <TourScreen />
    </Suspense>
  );
}
