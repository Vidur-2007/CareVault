// Welcome, UI spec 4.1. Shown when there is no profile. "Add a profile" (?new=profile) shows only the form.
// Rendered without the navigation.
import { motion } from 'motion/react';
import { ArrowRight, Camera, ClipboardCheck, FileHeart, Plus, RotateCcw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Profile } from '../../contract/types';
import { useMotionPresets } from '../app/motion';
import { Button } from '../components/Button';
import { Logo } from '../components/Logo';
import { useProfile, useToast } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { restoreAsked } from '../lib/appLock';
import { RestoreForm } from './settings/RestoreForm';
import { CreateProfileForm } from './welcome/CreateProfileForm';

const STEPS = [
  { icon: Camera, text: 'Photograph a prescription or report' },
  { icon: ClipboardCheck, text: 'Check what was read' },
  { icon: FileHeart, text: 'Show the doctor one page' },
];

export function WelcomeScreen() {
  const navigate = useNavigate();
  const presets = useMotionPresets();
  const toast = useToast();
  const { profiles, setProfileId, sessionOpen } = useProfile();
  const [params] = useSearchParams();
  const [creating, setCreating] = useState(params.get('new') === 'profile');
  // Sent here from the lock screen after erasing, to restore a backup.
  const [restoring, setRestoring] = useState(restoreAsked);
  const [restored, setRestored] = useState(false);
  // Once the people in the backup are loaded, one of them is chosen.
  useEffect(() => {
    if (restored && profiles.length > 0) void navigate('/profiles');
  }, [restored, profiles.length, navigate]);
  const loadSample = useServiceAction((s) => s.profiles.loadSampleProfile(), {
    errorPrefix: 'The sample profiles could not be loaded',
  });
  useDocumentTitle(creating && profiles.length > 0 ? 'Add a profile' : 'Welcome');

  // Home opens once the profile list has the new person: going there before it does finds no
  // profile and is sent back here.
  const [entering, setEntering] = useState<string | null>(null);
  useEffect(() => {
    if (entering && profiles.some((p) => p.id === entering)) void navigate('/');
  }, [entering, profiles, navigate]);

  const enter = (profile: Profile) => {
    setProfileId(profile.id);
    setEntering(profile.id);
  };

  const adding = params.get('new') === 'profile' && profiles.length > 0;
  const back = sessionOpen ? '/' : '/profiles';
  const formOpen = creating || restoring;
  const welcome = useRef<HTMLHeadingElement>(null);
  const previousForm = useRef(formOpen);
  useEffect(() => {
    if (restoring) document.getElementById('import-title')?.focus();
    if (previousForm.current && !formOpen) welcome.current?.focus();
    previousForm.current = formOpen;
  }, [formOpen, restoring]);

  return (
    <main className="min-h-dvh bg-paper">
      <div className="mx-auto grid max-w-[1720px] gap-5 px-5 py-5 md:gap-0 wide:grid-cols-[54%_46%] wide:p-6">
        <div className="contents wide:flex wide:min-h-[calc(100dvh-3rem)] wide:flex-col wide:px-[3vw] wide:py-[clamp(0rem,calc(10vh-4.5rem),1rem)] xl:px-[5vw]">
          <header className="mx-auto flex w-full max-w-[520px] items-center justify-between gap-3">
            <Logo />
            {profiles.length > 0 && (
              <Button to={back} variant="quiet">{sessionOpen ? 'Back to Home' : 'All profiles'}</Button>
            )}
          </header>

          <div className="order-2 mx-auto my-auto w-full max-w-[520px] md:py-[clamp(1rem,calc(10vh-3.5rem),1.5rem)]">
            {formOpen ? (
              <motion.div {...presets.page}>
                {restoring ? (
                  <>
                    <RestoreForm emptyDevice onRestored={() => setRestored(true)} />
                    <Button variant="quiet" className="mt-3" onClick={() => setRestoring(false)}>Cancel</Button>
                  </>
                ) : (
                  <>
                    <h1 className="mb-6 text-page-sm md:text-page">{adding ? 'Add a profile' : 'Create a profile'}</h1>
                    <CreateProfileForm
                      hideTitle
                      onCancel={() => adding ? navigate(back) : setCreating(false)}
                      onCreated={(profile) => {
                        if (adding) toast.show({ message: `Profile for ${profile.name} created`, tone: 'success' });
                        enter(profile);
                      }}
                    />
                  </>
                )}
              </motion.div>
            ) : (
              <>
                <h1 ref={welcome} tabIndex={-1} className="font-display text-[clamp(1.8rem,9vw,3.15rem)] leading-[1.02] font-normal tracking-[-0.05em] wide:text-[clamp(3.5rem,min(5.5vw,9vh),5.5rem)]">
                  Welcome to{' '}
                  <em className="text-teal wide:block">CareVault</em>
                </h1>
                <p className="mt-4 max-w-[460px] text-pretty leading-relaxed text-ink-2 wide:text-[length:calc(18px*var(--text-scale))] wide:leading-[1.5]">
                  Keep your loved one’s medicines and records together, ready to show the doctor on one page.
                </p>
                <ol aria-label="How it works" className="my-6 space-y-3 wide:my-[clamp(1rem,calc(10vh-3.5rem),2rem)]">
                  {STEPS.map(({ icon: Icon, text }) => (
                    <li key={text} className="flex items-center gap-3 text-[length:calc(15px*var(--text-scale))] font-medium text-ink wide:gap-4 wide:text-body">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-teal-tint text-teal wide:size-10">
                        <Icon aria-hidden className="size-5" strokeWidth={1.8} />
                      </span>
                      {text}
                    </li>
                  ))}
                </ol>
                <div className="flex flex-wrap gap-3 max-sm:flex-col wide:max-lg:[&>button]:px-3">
                  <Button
                    cta
                    loading={loadSample.pending}
                    className="group"
                    onClick={async () => {
                      const profile = await loadSample.run();
                      if (profile) {
                        toast.show({ message: 'Sample profiles loaded. All of their data is invented.', tone: 'success' });
                        enter(profile);
                      }
                    }}
                  >
                    <span className="flex items-center gap-3">
                      Try the sample profiles
                      <ArrowRight aria-hidden className="size-[18px] transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Button>
                  <Button variant="secondary" cta icon={<Plus aria-hidden className="size-[18px]" />} onClick={() => setCreating(true)} disabled={loadSample.pending}>
                    Create a profile
                  </Button>
                </div>
                <p className="mt-2.5 text-secondary text-ink-3 max-sm:text-center">Both sample profiles use fictional records.</p>
                {profiles.length === 0 && (
                  <button
                    type="button"
                    className="mt-1 flex min-h-11 items-center gap-2 text-secondary text-ink-2 max-sm:mx-auto"
                    onClick={() => setRestoring(true)}
                  >
                    <RotateCcw aria-hidden className="size-4" />
                    Have a backup? <span className="font-semibold text-teal underline decoration-teal/40 underline-offset-4 hover:decoration-teal">Restore it here</span>
                  </button>
                )}
              </>
            )}
          </div>

          <footer className="order-3 mx-auto w-full max-w-[520px] border-t border-line pt-4 text-secondary leading-relaxed text-ink-3">
            <p className="flex items-start gap-2.5">
              <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-teal" />
              <span>Kept on this device. Records leave it only when you use cloud reading, the Ask assistant or a share link. <Link to="/privacy" className="inline-flex min-h-11 items-center font-semibold text-teal underline decoration-teal/40 underline-offset-4 hover:decoration-teal">Privacy</Link></span>
            </p>
            <p className="mt-2 pl-[30px] text-min">CareVault lists what you enter and confirm. It is not medical advice.</p>
          </footer>
        </div>
        <div
          aria-hidden
          className={`order-1 mx-auto h-[clamp(150px,43vw,260px)] w-full max-w-[520px] rounded-card bg-teal-tint bg-cover bg-[center_47%] md:mt-5 wide:sticky wide:top-6 wide:mt-0 wide:h-[calc(100dvh-3rem)] wide:max-w-none wide:rounded-[24px] ${formOpen ? 'max-wide:hidden' : ''}`}
          style={{ backgroundImage: 'url(/lakeside.webp)' }}
        />
      </div>
    </main>
  );
}
