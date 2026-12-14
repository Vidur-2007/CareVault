// Welcome, UI spec 4.1. Shown when there is no profile. "Add a profile" (?new=profile) shows only the form.
// Rendered without the navigation.
import { AnimatePresence, motion } from 'motion/react';
import { Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { Profile } from '../../contract/types';
import { useMotionPresets } from '../app/motion';
import { Button } from '../components/Button';
import { Logo } from '../components/Logo';
import { useProfile, useToast } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { RestoreForm } from './settings/RestoreForm';
import { CreateProfileForm } from './welcome/CreateProfileForm';

const STEPS = ['Photograph a prescription or report', 'Check what was read', 'Show the doctor one page'];

export function WelcomeScreen() {
  const navigate = useNavigate();
  const presets = useMotionPresets();
  const toast = useToast();
  const { profiles, setProfileId, sessionOpen } = useProfile();
  const [params] = useSearchParams();
  const [creating, setCreating] = useState(params.get('new') === 'profile');
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState(false);
  // Once the people in the backup are loaded, one of them is chosen.
  useEffect(() => {
    if (restored && profiles.length > 0) void navigate('/profiles');
  }, [restored, profiles.length, navigate]);
  const loadSample = useServiceAction((s) => s.profiles.loadSampleProfile(), {
    errorPrefix: 'The sample profiles could not be loaded',
  });
  useDocumentTitle(creating && profiles.length > 0 ? 'Add a profile' : 'Welcome');

  const enter = (profile: Profile) => {
    setProfileId(profile.id);
    navigate('/');
  };

  // "Add a profile" from the profile menu: only the form.
  if (params.get('new') === 'profile' && profiles.length > 0) {
    return (
      <div className="min-h-dvh bg-ground">
        <main className="mx-auto flex min-h-dvh w-full max-w-[680px] flex-col px-5 py-10 md:py-16">
          <div className="flex items-center justify-between gap-4">
            <Logo />
            <Button to={sessionOpen ? '/' : '/profiles'} variant="quiet">{sessionOpen ? 'Back to Home' : 'All profiles'}</Button>
          </div>
          <h1 className="mt-10 text-page-sm md:text-page">Add a profile</h1>
          <div className="mt-6">
            <CreateProfileForm
              hideTitle
              onCancel={() => navigate(sessionOpen ? '/' : '/profiles')}
              onCreated={(profile) => {
                toast.show({ message: `Profile for ${profile.name} created`, tone: 'success' });
                enter(profile);
              }}
            />
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-ground">
      <main className="mx-auto flex min-h-dvh w-full max-w-[680px] flex-col px-5 py-10 md:py-20">
        <div className="flex items-center justify-between gap-4">
          <Logo />
          {profiles.length > 0 && (
            <Button to={sessionOpen ? '/' : '/profiles'} variant="quiet">
              {sessionOpen ? 'Back to Home' : 'All profiles'}
            </Button>
          )}
        </div>

        <h1 className="mt-10 text-page-sm md:mt-14 md:text-page">Welcome to CareVault</h1>
        <p className="mt-4 text-[18px] leading-[1.5] text-ink-2 md:text-[20px]">
          The medicines and records of someone you look after, on one page for the doctor.
        </p>
        <ol aria-label="How it works" className="mt-6 flex flex-col gap-1 border-l-2 border-line pl-4 text-ink sm:flex-row sm:gap-0 sm:border-l-0 sm:pl-0">
          {STEPS.map((s) => (
            <li key={s} className="sm:after:mx-3 sm:after:text-ink-3 sm:after:content-['›'] sm:last:after:content-none">{s}</li>
          ))}
        </ol>
        <p className="mt-6 flex items-start gap-3 text-ink-2">
          <Smartphone aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
          <span>Kept on this device. Records leave it only when you use cloud reading, the Ask assistant or a share link.</span>
        </p>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Button
            cta
            loading={loadSample.pending}
            disabled={creating}
            onClick={async () => {
              const profile = await loadSample.run();
              if (profile) {
                toast.show({ message: 'Sample profiles loaded. All of their data is invented.', tone: 'success' });
                enter(profile);
              }
            }}
          >
            Try the sample profiles
          </Button>
          {!creating && (
            <Button variant="secondary" cta className="!shadow-none" onClick={() => setCreating(true)} disabled={loadSample.pending}>
              Create a profile
            </Button>
          )}
        </div>
        <p className="mt-3 text-secondary text-ink-3">Two invented parents to look around with.</p>
        {/* A new phone, or one that was erased: the backup comes before any profile. */}
        {profiles.length === 0 && !creating && (
          restoring ? (
            <div className="mt-8 border-t border-line pt-6">
              <RestoreForm emptyDevice onRestored={() => setRestored(true)} />
              <Button variant="quiet" className="mt-3" onClick={() => setRestoring(false)}>Cancel</Button>
            </div>
          ) : (
            <Button variant="quiet" className="mt-3 self-start" onClick={() => setRestoring(true)}>Have a backup? Restore it here</Button>
          )
        )}

        <AnimatePresence>
          {creating && (
            <motion.div key="form" {...presets.collapse} className="overflow-hidden">
              <div className="mt-8 border-t border-line pt-6">
                <CreateProfileForm
                  onCancel={() => setCreating(false)}
                  onCreated={(profile) => {
                    toast.show({ message: `Profile for ${profile.name} created`, tone: 'success' });
                    enter(profile);
                  }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <p className="mt-auto pt-12 text-secondary text-ink-3">CareVault lists what you enter and confirm. It is not medical advice.</p>
      </main>
    </div>
  );
}
