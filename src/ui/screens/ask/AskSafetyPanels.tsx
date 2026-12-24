// What Ask shows before any search or AI reply (Audit Part XVII, iteration 1):
//  - EmergencyPanel: a possible emergency comes first, with the numbers to call. Nothing is sent
//    anywhere, and it works offline. "Not happening now" lets the family carry on.
//  - DoctorHandoff: a request for the doctor's judgement is never answered. One deliberate tap saves
//    it as a question for the next visit.
// Both are shown again, instead of the answer, when the model's own safety check (triage,
// contract/askCloud.ts) flags a question the device's checks let through (`byModel`).
import { CircleCheck, MessageCircleQuestion, Phone, Siren } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { EMERGENCY_CALL_TEXT, EMERGENCY_NUMBERS, URGENT_TEXT, type UrgentTopic } from '../../../contract/askSafety';
import type { Prescriber, Profile, Visit } from '../../../contract/types';
import { Button } from '../../components/Button';
import { buttonClasses } from '../../components/buttonStyles';
import { ErrorPanel } from '../../components/ErrorPanel';
import { useServiceAction } from '../../hooks/useServiceAction';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { formatDate } from '../../lib/format';
import { MODEL_FOR_DOCTOR, MODEL_URGENT, telHref } from './askText';

export function EmergencyPanel({ topic, profile, onNotNow, byModel = false }: {
  topic: UrgentTopic;
  profile: Profile;
  onNotNow: () => void;
  /** The model's safety check flagged it: said so, and "not happening now" never shows the model's words. */
  byModel?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The panel takes the focus, so a screen reader reads it before anything else.
  useEffect(() => heading.current?.focus(), [topic]);
  const contact = profile.emergencyContact?.trim() || null;
  const contactHref = telHref(contact);
  const first = profile.name.split(' ')[0];
  return (
    <section role="alert" aria-labelledby="emergency-title" className="rounded-card border-2 border-red-line bg-red-tint p-5 md:p-6">
      <h2 id="emergency-title" ref={heading} tabIndex={-1} className="flex items-center gap-2 text-[length:calc(22px*var(--text-scale))] font-semibold text-red-ink outline-none">
        <Siren aria-hidden className="size-6 shrink-0" />
        If this is happening now, get help now
      </h2>
      {/* The numbers come first, so the first call fits on the smallest phone with Larger text. */}
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {EMERGENCY_NUMBERS.map((n, i) => (
          <a key={n.number} href={`tel:${n.number}`} className={buttonClasses({ variant: i === 0 ? 'danger' : 'secondary' })}>
            <Phone aria-hidden className="size-5" />
            {n.call}
          </a>
        ))}
        {contactHref && (
          <a href={contactHref} className={buttonClasses({ variant: 'secondary' })}>
            <Phone aria-hidden className="size-5" />
            Call the emergency contact
          </a>
        )}
      </div>
      {contact && !contactHref && <p className="mt-3 text-ink-2">Emergency contact: {contact}</p>}
      {byModel && <p className="mt-4 font-semibold text-red-ink">{MODEL_URGENT}</p>}
      <p className={`${byModel ? 'mt-2' : 'mt-4'} text-[length:calc(18px*var(--text-scale))] text-ink`}>{URGENT_TEXT[topic]} {EMERGENCY_CALL_TEXT}</p>
      <p className="mt-4 text-ink-2">
        CareVault cannot help in an emergency. For the doctors or the ambulance crew:{' '}
        <Link to="/passport/emergency" className="font-semibold text-teal underline underline-offset-4">{first}&rsquo;s emergency card</Link>
        {' '}(only if this is about {first}).
      </p>
      <Button className="mt-4" variant="quiet" onClick={onNotNow}>{byModel ? 'It is not happening now' : 'It is not happening now. Show the answer'}</Button>
    </section>
  );
}

export function DoctorHandoff({ profileId, question, prescribers, byModel = false }: { profileId: string; question: string; prescribers: Prescriber[]; byModel?: boolean }) {
  const visit = useServiceQuery((s) => s.visits.next(profileId), [profileId]);
  return (
    <section aria-labelledby="handoff-title" className="rounded-card border border-line bg-surface p-5 shadow-card md:p-6">
      <h2 id="handoff-title" className="flex items-center gap-2 text-[length:calc(19px*var(--text-scale))] font-semibold">
        <MessageCircleQuestion aria-hidden className="size-5 text-teal" />
        This is a question for the doctor
      </h2>
      {byModel && <p className="mt-2 font-semibold text-ink">{MODEL_FOR_DOCTOR}</p>}
      <p className="mt-2 text-ink-2">
        CareVault does not advise on doses, stopping or changing medicines, or what a result means for someone. The doctor can answer it.
      </p>
      {visit.loading ? null : visit.error ? (
        <ErrorPanel title="The next visit could not be loaded" message={visit.error.message} onRetry={visit.reload} />
      ) : visit.data ? (
        <SaveQuestion visit={visit.data} question={question} prescribers={prescribers} />
      ) : (
        <p className="mt-4">
          No visit is planned yet.{' '}
          <Link to="/passport#questions" className="font-semibold text-teal underline underline-offset-4">Plan the next visit</Link>
          , then save the question there.
        </p>
      )}
    </section>
  );
}

function SaveQuestion({ visit, question, prescribers }: { visit: Visit; question: string; prescribers: Prescriber[] }) {
  const [text, setText] = useState(question);
  const [saved, setSaved] = useState(false);
  const doctor = prescribers.find((p) => p.id === visit.prescriberId)?.name ?? 'the doctor';
  const when = formatDate(visit.at.slice(0, 10));
  const save = useServiceAction((s, value: string) => s.visits.addQuestion(visit.id, value), { errorPrefix: 'The question could not be saved' });
  if (saved) {
    return (
      <p className="mt-4 flex items-center gap-2 font-semibold text-teal-ink" role="status">
        <CircleCheck aria-hidden className="size-5" />
        Saved for the visit with {doctor} on {when}.{' '}
        <Link to="/passport#questions" className="text-teal underline underline-offset-4">See the questions</Link>
      </p>
    );
  }
  return (
    <form
      className="mt-4 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) void save.run(text.trim()).then((v) => v && setSaved(true));
      }}
    >
      <label className="flex flex-col gap-2">
        <span className="font-semibold text-ink">The question</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={500}
          className="w-full rounded-button border border-line-strong bg-surface px-4 py-3 text-ink focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/30"
        />
      </label>
      <Button type="submit" className="self-start" loading={save.pending} disabled={!text.trim()}>
        Save it for the visit with {doctor} on {when}
      </Button>
    </form>
  );
}
