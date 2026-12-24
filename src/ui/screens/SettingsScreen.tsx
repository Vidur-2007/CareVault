// Settings, UI spec 4.13: profiles (edit, emergency contact, add, switch), the text size, doctors, cloud reading,
// backup (with the version note), the FHIR export, the app lock, the privacy activity, older share links and sample data.
import { useEffect } from 'react';
import { ScrollText } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { FeaturesSection } from '../features/FeaturesSection';
import { AppLockSection } from './settings/AppLockSection';
import { BackupSection } from './settings/BackupSection';
import { DeviceSection } from './settings/DeviceSection';
import { DisplaySection } from './settings/DisplaySection';
import { DoseRemindersSection } from './settings/DoseRemindersSection';
import { FhirExportSection } from './settings/FhirExportSection';
import { OnDeviceModelSection } from './settings/OnDeviceModelSection';
import {
  CloudReadingSection, DoctorsSection, OlderLinksSection, ProfilesSection, SampleSection,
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
    <div className="mx-auto max-w-[980px] px-5 py-6 md:px-10 md:py-9">
      <h1 className="section-title">Settings</h1>

      <div className="mt-6 flex flex-col gap-5 [&>section]:rounded-card [&>section]:border [&>section]:border-line [&>section]:bg-surface [&>section]:p-5 [&>section]:shadow-card md:[&>section]:p-7">
        <ProfilesSection startAdding={location.hash === '#add-profile'} />
        <DisplaySection />
        <DoctorsSection />
        <CloudReadingSection />
        <OnDeviceModelSection />
        <FeaturesSection />
        <BackupSection today={today} />
        <FhirExportSection />
        <AppLockSection />
        <DoseRemindersSection />
        <DeviceSection />
        <OlderLinksSection />
        <SampleSection />

        <section aria-labelledby="activity-title">
          <h2 id="activity-title" className="flex items-center gap-2 font-sans text-card-sm font-semibold md:text-card">
            <ScrollText aria-hidden className="size-6 text-ink-3" />
            Privacy activity
          </h2>
          <p className="mt-2 text-ink-2">A list, kept on this device, of each time something left it: Ask, cloud reading, share links made and opened, and any earlier Gmail imports.</p>
          <div className="mt-3 flex flex-wrap gap-x-6">
            <Link to="/settings/activity" className="inline-flex min-h-11 items-center font-semibold text-teal hover:text-teal-ink">See what left this device</Link>
            <Link to="/privacy" className="inline-flex min-h-11 items-center font-semibold text-teal hover:text-teal-ink">Privacy: what is kept and sent, and how to delete it</Link>
          </div>
        </section>

        <section aria-labelledby="about-title">
          <h2 id="about-title" className="font-sans text-card-sm font-semibold md:text-card">About CareVault</h2>
          <p className="mt-2 text-ink-2">
            Records stay on this device. They leave it only for the cloud reader, the Ask assistant, or an encrypted passport you share.
          </p>
          <p className="mt-2 text-secondary text-ink-3">All sample data is synthetic.</p>
        </section>
      </div>
    </div>
  );
}
