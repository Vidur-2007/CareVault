// Settings, UI spec 4.13: profiles (edit, emergency contact, add, switch), doctors, cloud reading,
// Gmail for this session, backup (with the version note), older share links and sample data.
import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { BackupSection } from './settings/BackupSection';
import { DeviceSection } from './settings/DeviceSection';
import {
  CloudReadingSection, DoctorsSection, GmailSection, OlderLinksSection, ProfilesSection, SampleSection,
} from './settings/SettingsSections';

export function SettingsScreen() {
  useDocumentTitle('Settings');
  const { today } = useProfile();
  const location = useLocation();

  // "/settings#backup" (from Home) opens at that section and stays there while the sections above it
  // load and grow, until the user scrolls or a few seconds have passed.
  const anchor = location.hash.slice(1);
  useEffect(() => {
    if (!anchor) return;
    const go = () => document.getElementById(anchor)?.scrollIntoView?.({ block: 'start' });
    go();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(go);
    watch.observe(document.body);
    const stop = () => watch.disconnect();
    const timer = setTimeout(stop, 3000);
    const moves = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
    for (const m of moves) window.addEventListener(m, stop, { once: true, passive: true });
    return () => {
      clearTimeout(timer);
      stop();
      for (const m of moves) window.removeEventListener(m, stop);
    };
  }, [anchor]);

  return (
    <div className="page-gutter py-6 md:py-12">
      <h1 className="text-page-sm md:text-page">Settings</h1>

      <div className="mt-6 flex max-w-4xl flex-col divide-y divide-line md:mt-8 [&>section]:py-8 [&>section:first-child]:pt-0">
        <ProfilesSection startAdding={location.hash === '#add-profile'} />
        <DoctorsSection />
        <CloudReadingSection />
        <GmailSection />
        <BackupSection today={today} />
        <DeviceSection />
        <OlderLinksSection />
        <SampleSection />

        <section aria-labelledby="about-title">
          <h2 id="about-title" className="font-sans text-card-sm font-semibold md:text-card">About CareVault</h2>
          <p className="mt-2 text-ink-2">
            Records stay on this device. They leave it only for the cloud reader, the Ask assistant, Gmail import, or an encrypted passport you share.
          </p>
          <p className="mt-2 text-secondary text-ink-3">All sample data is synthetic.</p>
        </section>
      </div>
    </div>
  );
}
