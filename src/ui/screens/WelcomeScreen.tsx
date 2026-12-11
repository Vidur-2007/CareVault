// Welcome, UI spec 4.1. Shown when there is no profile, and for "Add a profile" (?new=profile).
// Rendered without the navigation.
import { AnimatePresence, motion } from 'motion/react';
import { Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { Profile } from '../../contract/types';
import { useMotionPresets } from '../app/motion';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Logo } from '../components/Logo';
import { useProfile, useToast } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { RestoreForm } from './settings/RestoreForm';
import { CreateProfileForm } from './welcome/CreateProfileForm';

const STEPS = [
  { title: 'Photograph', body: 'Take a photo of a prescription or report, or choose a PDF.' },
  { title: 'Check', body: 'Compare what was read with the paper, and say which medicines are really taken.' },
  { title: 'Show the doctor', body: 'Open the passport on the phone, print it, or share a link that expires.' },
];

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
          Keep the prescriptions, reports and medicines of someone you look after in one place, and walk into every doctor
          visit with one clear page: what is taken, what changed and what to ask.
        </p>
        <ol aria-label="How it works" className="mt-6 grid gap-3 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-panel border border-line bg-surface p-4">
              <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-teal font-semibold text-white">{i + 1}</span>
              <span className="mt-3 block font-semibold text-ink">{s.title}</span>
              <span className="mt-1 block text-secondary text-ink-2">{s.body}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4 flex items-start gap-3 rounded-panel bg-teal-tint px-4 py-3 text-teal-ink">
          <Smartphone aria-hidden className="mt-0.5 size-5 shrink-0" />
          <span>Everything you add stays on this device. Nothing is sent anywhere unless you choose to. That also means a lost phone loses it: save a backup now and then in Settings.</span>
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
        <p className="mt-3 text-secondary text-ink-3">
          The sample profiles are a made-up father and mother with a few medicines and reports, so you can look around first. They can be deleted in Settings.
        </p>
        {/* A new phone, or one that was erased: the backup comes before any profile. */}
        {profiles.length === 0 && !creating && (
          restoring ? (
            <Card className="mt-8">
              <RestoreForm emptyDevice onRestored={() => setRestored(true)} />
              <Button variant="quiet" className="mt-3" onClick={() => setRestoring(false)}>Cancel</Button>
            </Card>
          ) : (
            <Button variant="quiet" className="mt-3 self-start" onClick={() => setRestoring(true)}>Have a backup? Restore it here</Button>
          )
        )}

        <AnimatePresence>
          {creating && (
            <motion.div key="form" {...presets.collapse} className="overflow-hidden">
              <Card className="mt-8">
                <CreateProfileForm
                  onCancel={() => setCreating(false)}
                  onCreated={(profile) => {
                    toast.show({ message: `Profile for ${profile.name} created`, tone: 'success' });
                    enter(profile);
                  }}
                />
              </Card>
            </motion.div>
          )}
        </AnimatePresence>

        <p className="mt-auto pt-12 text-secondary text-ink-3">CareVault lists what you enter and confirm. It does not give medical advice, and it does not replace a doctor or a pharmacist.</p>
      </main>
    </div>
  );
}
