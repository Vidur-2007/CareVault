// Sections of Settings (UI spec 4.13): profiles, doctors, cloud reading, Gmail, older share links and
// sample data. Backup is in BackupSection.tsx.
import { CloudUpload, Link2Off, MessageCircleQuestion, Mail, Pencil, Plus, RotateCcw, Stethoscope, Users } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import type { Profile } from '../../../contract/types';
import { Button } from '../../components/Button';
import { ErrorPanel } from '../../components/ErrorPanel';
import { Field } from '../../components/Field';
import { Sheet } from '../../components/Sheet';
import { Skeleton, SkeletonList } from '../../components/Skeleton';
import { toServiceError } from '../../hooks/toServiceError';
import { useCloudNotice, useProfile, useServices, useToast } from '../../hooks/useContexts';
import { useServiceAction } from '../../hooks/useServiceAction';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { cx } from '../../lib/cx';
import { ageFrom, formatLocalDateTime } from '../../lib/format';
import { markGmailConnected, useGmailConnected } from '../../lib/gmailSession';
import { isActive } from '../passport/shareLinks';
import { CreateProfileForm } from '../welcome/CreateProfileForm';

const title = 'flex items-center gap-2 font-sans text-card-sm font-semibold md:text-card';

// ---------- profiles ----------

export function ProfilesSection({ startAdding = false }: { startAdding?: boolean }) {
  const { profile, profiles, setProfileId, today } = useProfile();
  const toast = useToast();
  const [sheet, setSheet] = useState<{ mode: 'add' } | { mode: 'edit'; profile: Profile } | null>(startAdding ? { mode: 'add' } : null);

  return (
    <section aria-labelledby="profiles-title">
      <h2 id="profiles-title" className={title}><Users aria-hidden className="size-5 text-teal" />Profiles</h2>
      <ul className="mt-4 flex flex-col gap-2">
        {profiles.map((p) => {
          const current = p.id === profile?.id;
          const age = ageFrom(p.birthYear, today);
          const self = p.relation === 'Myself';
          return (
            <li key={p.id} className={cx('flex flex-col items-start gap-3 rounded-panel border p-4 sm:flex-row sm:items-center', current ? 'border-teal/30 bg-surface-muted' : 'border-line')}>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">{p.name}</p>
                <p className="text-secondary text-ink-3">
                  {[self ? 'Own records' : p.relation, age !== null ? `${age} years` : null, !self && p.caregiverName ? `cared for by ${p.caregiverName}` : null].filter(Boolean).join(' · ')}
                </p>
                <p className="text-secondary text-ink-3">Emergency contact: {p.emergencyContact ?? 'not added'} · Blood group: {p.bloodGroup || 'not recorded'}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={<Pencil aria-hidden className="size-4" />} aria-label={`Edit ${p.name}`} onClick={() => setSheet({ mode: 'edit', profile: p })}>
                  Edit
                </Button>
                {current ? (
                  <span className="inline-flex min-h-11 items-center px-2 text-secondary font-semibold text-ink-3">Open now</span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Switch to ${p.name}`}
                    onClick={() => {
                      setProfileId(p.id);
                      toast.show({ message: `Switched to ${p.name}`, tone: 'success' });
                    }}
                  >
                    Switch
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Button variant="secondary" className="mt-4" icon={<Plus aria-hidden className="size-5" />} onClick={() => setSheet({ mode: 'add' })}>
        Add a profile
      </Button>

      <Sheet open={sheet !== null} onClose={() => setSheet(null)} title={sheet?.mode === 'edit' ? 'Edit the profile' : 'Add a profile'}>
        {sheet && (
          <CreateProfileForm
            key={sheet.mode === 'edit' ? sheet.profile.id : 'add'}
            editing={sheet.mode === 'edit' ? sheet.profile : undefined}
            onCancel={() => setSheet(null)}
            onCreated={(saved) => {
              const adding = sheet.mode === 'add';
              setSheet(null);
              if (adding) {
                setProfileId(saved.id);
                toast.show({ message: `Profile for ${saved.name} created and opened`, tone: 'success' });
              } else toast.show({ message: 'Profile saved', tone: 'success' });
            }}
          />
        )}
      </Sheet>
    </section>
  );
}

// ---------- doctors ----------

export function DoctorsSection() {
  const { profile, prescribers } = useProfile();
  const p = profile!;
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = useServiceAction((s, input: { name: string; specialty: string }) => s.profiles.addPrescriber(p.id, input), {
    success: (d) => `${d.name} is in the list`,
    errorPrefix: 'The doctor could not be added',
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) {
      setError("Please type the doctor's name.");
      document.getElementById('doctor-name')?.focus();
      return;
    }
    setError(null);
    if (await add.run({ name: clean, specialty: specialty.trim() })) {
      setName('');
      setSpecialty('');
    }
  };

  return (
    <section aria-labelledby="doctors-title">
      <h2 id="doctors-title" className={title}>
        <Stethoscope aria-hidden className="size-6 text-ink-3" />
        Doctors of {p.name}
      </h2>
      {prescribers.length === 0 ? (
        <p className="mt-3 text-ink-2">No doctors yet.</p>
      ) : (
        <ul aria-label={`Doctors of ${p.name}`} className="mt-3 flex flex-col gap-1">
          {prescribers.map((d) => (
            <li key={d.id} className="rounded-panel bg-surface-muted px-4 py-2 text-ink">
              <span className="font-semibold">{d.name}</span>
              {d.specialty && <span className="text-ink-2">, {d.specialty}</span>}
            </li>
          ))}
        </ul>
      )}
      <form noValidate onSubmit={submit} aria-label="Add a doctor" className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <Field id="doctor-name" label="Doctor's name" hint="For example: Dr. Kavita Rao" value={name} onChange={(e) => setName(e.target.value)} error={error} autoComplete="off" />
        <Field id="doctor-specialty" label="Specialty (optional)" hint="For example: Cardiology" value={specialty} onChange={(e) => setSpecialty(e.target.value)} autoComplete="off" />
        <Button type="submit" variant="secondary" loading={add.pending} icon={<Plus aria-hidden className="size-5" />}>Add the doctor</Button>
      </form>
    </section>
  );
}

// ---------- cloud reading and the assistant: each has its own agreement ----------

function Switch({ on, label, pending, onFlip }: { on: boolean; label: string; pending: boolean; onFlip: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onFlip}
      disabled={pending}
      className="mt-4 flex min-h-12 items-center gap-3 rounded-button pr-2 text-left disabled:opacity-60"
    >
      <span aria-hidden className={cx('relative h-8 w-14 shrink-0 rounded-full transition-colors', on ? 'bg-teal' : 'bg-line-strong')}>
        <span className={cx('absolute top-1 size-6 rounded-full bg-white shadow-card transition-[left]', on ? 'left-7' : 'left-1')} />
      </span>
      <span className="font-semibold text-ink">{label}</span>
      <span className="text-secondary text-ink-3">{on ? 'On' : 'Off'}</span>
    </button>
  );
}

function SettingSwitch({ name, label, read, write }: {
  name: string;
  label: string;
  read: (s: { cloudReadingAllowed: boolean; assistantAllowed: boolean }) => boolean;
  write: (services: ReturnType<typeof useServices>, value: boolean) => Promise<void>;
}) {
  const settings = useServiceQuery((s) => s.settings.get(), []);
  const set = useServiceAction((s, value: boolean) => write(s, value), { success: () => 'Saved' });
  const value = settings.data ? read(settings.data) : false;
  if (settings.loading) return <div role="status" aria-label={`Loading the ${name} setting`}><Skeleton className="mt-4 h-12 w-64 rounded-full" /></div>;
  if (settings.error) return <ErrorPanel className="mt-4" title="This setting could not be loaded" message={settings.error.message} onRetry={settings.reload} />;
  return <Switch on={value} label={label} pending={set.pending} onFlip={() => void set.run(!value)} />;
}

export function CloudReadingSection() {
  const settings = useServiceQuery((s) => s.settings.get(), []);
  const codeSaved = settings.data?.cloudCodeSaved ?? false;
  const [code, setCode] = useState('');
  const setAccessCode = useServiceAction((s, value: string | null) => s.settings.setCloudCode(value).then(() => value), {
    success: (value) => (value ? 'Access code saved on this device' : 'Access code removed'),
  });
  return (
    <section aria-labelledby="cloud-title">
      <h2 id="cloud-title" className={title}>
        <CloudUpload aria-hidden className="size-6 text-ink-3" />
        Cloud reading
      </h2>
      <p className="mt-2 text-ink-2">A page too hard to read here can go to the cloud reader. Off: you are asked each time.</p>
      <SettingSwitch name="cloud reading" label="Send hard-to-read pages without asking" read={(s) => s.cloudReadingAllowed} write={(s, v) => s.settings.setCloudReadingAllowed(v)} />

      <h3 id="assistant-title" className="mt-8 flex items-center gap-2 text-[18px]">
        <MessageCircleQuestion aria-hidden className="size-5 text-ink-3" />
        Ask assistant
      </h3>
      <p className="mt-2 text-ink-2">Sends the records that match a question to an AI model. It quotes them; it never advises.</p>
      <SettingSwitch name="assistant" label="Let Ask send records to the AI model" read={(s) => s.assistantAllowed} write={(s, v) => s.settings.setAssistantAllowed(v)} />

      {settings.data && (
        <form
          noValidate
          className="mt-8 flex max-w-md flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) void setAccessCode.run(code.trim()).then(() => setCode(''));
          }}
        >
          <Field
            id="cloud-code"
            label="Access code"
            type="password"
            autoComplete="off"
            hint={codeSaved ? 'A code is saved. Type a new one to replace it.' : 'From whoever runs this copy of CareVault. Needed for both.'}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" disabled={!code.trim()} loading={setAccessCode.pending}>Save the code</Button>
            {codeSaved && <Button type="button" variant="secondary" onClick={() => void setAccessCode.run(null)}>Remove the code</Button>}
          </div>
        </form>
      )}
    </section>
  );
}

// ---------- Gmail ----------

export function GmailSection() {
  const services = useServices();
  const cloud = useCloudNotice();
  const connected = useGmailConnected();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // gmail.connect runs straight from the tap, so the browser allows Google's window.
  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      await cloud.run('Connecting to Gmail', () => services.gmail.connect());
      markGmailConnected();
    } catch (err) {
      setError(toServiceError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="gmail-settings-title">
      <h2 id="gmail-settings-title" className={title}>
        <Mail aria-hidden className="size-6 text-ink-3" />
        Gmail
      </h2>
      <p className="mt-3 text-ink-2">
        Finds report PDFs in your inbox when you ask, for this session only.
      </p>
      {error && <ErrorPanel className="mt-4" title="Gmail could not be connected" message={error} />}
      {connected ? (
        <p className="mt-4 flex flex-wrap items-center gap-2 text-ink">
          <span className="font-semibold">Gmail connected for this session ·</span>
          <Link to="/records/add?from=gmail" className="font-semibold text-teal underline underline-offset-2">Check for new reports</Link>
        </p>
      ) : (
        <Button className="mt-4" variant="secondary" onClick={() => void connect()} loading={busy}>Connect Gmail for this session</Button>
      )}
    </section>
  );
}

// ---------- older share links ----------

export function OlderLinksSection() {
  const links = useServiceQuery((s) => s.sharing.listUnowned(), []);
  const revoke = useServiceAction((s, id: string) => s.sharing.revoke(id), { success: 'The link is turned off', errorPrefix: 'The link could not be turned off' });
  const active = (links.data ?? []).filter((l) => isActive(l));
  return (
    <section aria-labelledby="older-links-title">
      <h2 id="older-links-title" className={title}>
        <Link2Off aria-hidden className="size-6 text-ink-3" />
        Older share links
      </h2>
      <p className="mt-3 text-ink-2">
        From the earlier version. Anyone with one can read it until it expires.
      </p>
      {links.loading ? (
        <SkeletonList count={1} lines={1} label="Loading older links" />
      ) : links.error ? (
        <ErrorPanel className="mt-4" title="The older links could not be loaded" message={links.error.message} onRetry={links.reload} />
      ) : active.length === 0 ? (
        <p className="mt-4 text-ink-3">No older links are open.</p>
      ) : (
        <ul aria-label="Older share links" className="mt-4 flex flex-col gap-2">
          {active.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-panel bg-surface-muted px-4 py-3">
              <span className="text-ink">Earlier passport link · expires {formatLocalDateTime(l.expiresAt)}</span>
              <Button
                size="sm"
                variant="secondary"
                className="!border-red-line !text-red-ink hover:!bg-red-tint"
                aria-label={`Turn off the earlier passport link that expires ${formatLocalDateTime(l.expiresAt)}`}
                loading={revoke.pending}
                onClick={() => void revoke.run(l.id)}
              >
                Turn off
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- sample data ----------

export function SampleSection() {
  const { setProfileId } = useProfile();
  const toast = useToast();
  const load = useServiceAction((s) => s.profiles.loadSampleProfile(), { errorPrefix: 'The sample profiles could not be loaded' });
  return (
    <section aria-labelledby="sample-title">
      <h2 id="sample-title" className={title}>Sample data</h2>
      <p className="mt-2 text-ink-2">
        Two invented parents to try CareVault with. Your own profiles are not changed.
      </p>
      <Button
        variant="secondary"
        className="mt-4"
        icon={<RotateCcw aria-hidden className="size-5" />}
        loading={load.pending}
        onClick={async () => {
          const sample = await load.run();
          if (sample) {
            setProfileId(sample.id);
            toast.show({ message: 'The sample profiles are loaded.', tone: 'success' });
          }
        }}
      >
        Load the sample profiles
      </Button>
    </section>
  );
}
