// Step 4 of "Add a record" (UI spec 4.4): kind, title, date, doctor (or "Add this doctor") and
// facility, and the patient-mismatch question, which must be answered before going on.
import { Languages, UserPlus } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { DocumentRecord, ExtractionCandidate } from '../../../../contract/types';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { Field } from '../../../components/Field';
import { toServiceError } from '../../../hooks/toServiceError';
import { useProfile, useServices, useToast } from '../../../hooks/useContexts';
import { formatDate } from '../../../lib/format';
import { ENGLISH_READER } from '../../../lib/readerText';
import { useServiceQuery } from '../../../hooks/useServiceQuery';
import { KIND_LABEL, KIND_ORDER, pagesText } from '../../../lib/labels';
import { isOwnerQuestion } from '../../../../contract/review';
import { matchPrescriber } from '../checkText';
import { OwnerQuestion } from '../OwnerQuestion';
import { detailsPatch, validateDetails } from '../recordsText';
import type { DetailsErrors, DetailsValues } from '../recordsText';

export type DetailsNotice = 'locked' | 'manual' | null;

export interface DetailsStepProps {
  record: DocumentRecord;
  candidate: ExtractionCandidate | null;
  notice: DetailsNotice;
  /** Opened again from the record's page: details already saved win over what was read. */
  resumed?: boolean;
  onSaved: (record: DocumentRecord) => void;
  /** The record left this profile: moved to another one, or removed as "Not ours". */
  onGone: (message: string) => void;
}

const ORDER: (keyof DetailsValues)[] = ['kind', 'title', 'clinicalDate', 'prescriberId', 'facility'];
const fieldId = (key: keyof DetailsValues) => `add-${key}`;

export function DetailsStep({ record, candidate: found, notice, resumed = false, onSaved, onGone }: DetailsStepProps) {
  const cloudOff = useServiceQuery((s) => s.settings.get(), []).data?.cloudReadingAvailable === false;
  const services = useServices();
  const toast = useToast();
  const { profile, prescribers, today } = useProfile();
  const detailed = resumed && (record.clinicalDate !== null || record.prescriberId !== null || record.facility !== null);
  const candidate = found && detailed ? { ...found, kind: record.kind, title: record.title, clinicalDate: record.clinicalDate ?? found.clinicalDate, facility: record.facility ?? found.facility, tags: record.tags, testNames: record.testNames } : found;
  const readDoctor = candidate?.prescriberName ?? null;
  const matched = matchPrescriber(readDoctor, prescribers);

  const [values, setValues] = useState<DetailsValues>(() => ({
    kind: candidate?.kind ?? record.kind,
    title: candidate?.title ?? record.title,
    clinicalDate: candidate?.clinicalDate ?? record.clinicalDate ?? '',
    prescriberId: (detailed ? record.prescriberId : null) ?? matched?.id ?? record.prescriberId ?? '',
    facility: candidate?.facility ?? record.facility ?? '',
    tags: (candidate?.tags ?? record.tags).join(', '),
    testNames: (candidate?.testNames ?? record.testNames).join(', '),
  }));
  const [errors, setErrors] = useState<DetailsErrors & { patient?: string }>({});
  const [saving, setSaving] = useState(false);
  const [doctorForm, setDoctorForm] = useState<{ name: string; specialty: string } | null>(null);
  const [doctorError, setDoctorError] = useState<string | null>(null);
  const [addingDoctor, setAddingDoctor] = useState(false);

  // The medicines on discharge are saved like a prescription's, which needs the doctor.
  const dischargeMedicines = values.kind === 'discharge_summary' && (found?.lines.length ?? 0) > 0;
  const askOwner = isOwnerQuestion(candidate?.patientMatch ?? record.patientMatch);
  const nameRead = candidate?.patientNameRead ?? record.patientNameRead;
  // Answered before (the details were left and opened again): not asked twice.
  const [ownerSettled, setOwnerSettled] = useState(!record.ownerPending);

  const set = (key: keyof DetailsValues) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const pages = candidate ? pagesText({ pageCount: candidate.pageCount, pagesRead: candidate.pagesRead }) : null;
  const partial = candidate !== null && candidate.pageCount !== null && candidate.pagesRead !== null && candidate.pagesRead < candidate.pageCount;

  const addDoctor = async (): Promise<string | null> => {
    if (!doctorForm) return null;
    if (!doctorForm.name.trim()) {
      setDoctorError("Please enter the doctor's name.");
      return null;
    }
    setAddingDoctor(true);
    try {
      const added = await services.profiles.addPrescriber(profile!.id, { name: doctorForm.name.trim(), specialty: doctorForm.specialty.trim() });
      setValues((v) => ({ ...v, prescriberId: added.id }));
      setDoctorForm(null);
      setDoctorError(null);
      toast.show({ message: `${added.name} added to ${profile!.name.split(' ')[0]}'s doctors`, tone: 'success' });
      return added.id;
    } catch (err) {
      setDoctorError(toServiceError(err).message);
      return null;
    } finally {
      setAddingDoctor(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // A doctor typed but not saved yet is saved by Continue too: the name is already there.
    const prescriberId = values.prescriberId || (doctorForm?.name.trim() ? ((await addDoctor()) ?? '') : '');
    const entered = { ...values, prescriberId };
    const found: DetailsErrors & { patient?: string } = validateDetails(entered, today);
    if (values.kind === 'prescription' && !prescriberId) found.prescriberId = 'Please choose the doctor who wrote this prescription, or add them.';
    if (dischargeMedicines && !prescriberId) found.prescriberId = 'Medicines were read from this discharge summary. Please choose the doctor named on it, or add them, so the medicines can be saved.';
    if (askOwner && !ownerSettled) found.patient = `Please say whose record this is first.`;
    setErrors(found);
    const first = ORDER.find((k) => found[k]);
    if (first) {
      document.getElementById(fieldId(first))?.focus();
      return;
    }
    if (found.patient) {
      document.getElementById('add-patient')?.focus();
      return;
    }
    setSaving(true);
    try {
      const patch = detailsPatch(record, entered);
      const saved = Object.keys(patch).length ? await services.documents.update(record.id, patch) : record;
      onSaved(saved);
    } catch (err) {
      toast.show({ message: `The details could not be saved. ${toServiceError(err).message}`, tone: 'error' });
      setSaving(false);
    }
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6" aria-label="The details">
      <div>
        <p className="text-ink-2">
          {candidate ? 'These were read from the document. Change anything that is not right.' : 'Type the details from the document.'}
        </p>
      </div>

      {found?.engine === 'on_device' && (
        <div role="note" aria-labelledby="english-reader-title" className="flex gap-3 rounded-panel bg-amber-tint px-4 py-3">
          <Languages aria-hidden className="mt-0.5 size-5 shrink-0 text-amber-ink" />
          <div>
            <p id="english-reader-title" className="font-semibold text-amber-ink">{ENGLISH_READER.title}</p>
            <p className="text-ink">
              {ENGLISH_READER.detail}
              {cloudOff && ` ${ENGLISH_READER.noCloud}`}
            </p>
          </div>
        </div>
      )}
      {notice === 'locked' && (
        <Card tone="muted" role="status">
          <p className="font-semibold text-ink">This PDF is password-protected. It is saved; fill in the details by hand.</p>
        </Card>
      )}
      {pages && (
        <p className={partial ? 'rounded-panel bg-amber-tint px-4 py-3 font-semibold text-amber-ink' : 'text-secondary text-ink-3'}>
          {pages}
          {partial && '. The other pages were not read; check the original for anything on them.'}
        </p>
      )}

      {askOwner && (ownerSettled ? (
        <p role="status" className="rounded-panel bg-grey-tint px-4 py-3 font-semibold text-ink">Noted: it is {profile!.name}&rsquo;s record.</p>
      ) : (
        <OwnerQuestion
          id="add-patient"
          record={{ id: record.id, title: record.title, patientNameRead: nameRead, patientMatch: candidate?.patientMatch ?? record.patientMatch }}
          error={errors.patient}
          onConfirmed={() => {
            setOwnerSettled(true);
            setErrors((x) => ({ ...x, patient: undefined }));
          }}
          onGone={onGone}
        />
      ))}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={fieldId('kind')} as="select" label="Type of record" value={values.kind} onChange={set('kind')} options={KIND_ORDER.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        <Field id={fieldId('title')} label="Title" value={values.title} onChange={set('title')} error={errors.title} autoComplete="off" />
        <Field
          id={fieldId('clinicalDate')}
          type="date"
          label="Date on the document"
          hint={candidate?.clinicalDate ? `Read from the document: ${formatDate(candidate.clinicalDate)}.` : 'No date was found. Leave it empty if the document shows none: it is kept as "Date not known".'}
          max={today}
          value={values.clinicalDate}
          onChange={set('clinicalDate')}
          error={errors.clinicalDate}
        />
        <Field id={fieldId('facility')} label="Hospital or lab (optional)" hint="The lab, clinic or hospital, as printed." value={values.facility} onChange={set('facility')} error={errors.facility} autoComplete="off" />
        <div className="flex flex-col gap-3 sm:col-span-2">
          <Field
            id={fieldId('prescriberId')}
            as="select"
            label={values.kind === 'prescription' || dischargeMedicines ? 'Doctor' : 'Doctor (optional)'}
            value={values.prescriberId}
            onChange={set('prescriberId')}
            error={errors.prescriberId}
            options={[{ value: '', label: 'No doctor' }, ...prescribers.map((p) => ({ value: p.id, label: p.specialty ? `${p.name}, ${p.specialty}` : p.name }))]}
          />
          {readDoctor && !matched && !doctorForm && (
            <p className="text-ink-2">
              &ldquo;{readDoctor}&rdquo; was read from the document but is not one of {profile!.name.split(' ')[0]}&rsquo;s doctors.
            </p>
          )}
          {!doctorForm ? (
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              icon={<UserPlus aria-hidden className="size-4" />}
              onClick={() => setDoctorForm({ name: readDoctor && !matched ? readDoctor : '', specialty: '' })}
            >
              {readDoctor && !matched ? 'Add this doctor' : 'Add a doctor'}
            </Button>
          ) : (
            <Card tone="muted" as="section" aria-label="Add a doctor">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Doctor's name" value={doctorForm.name} onChange={(ev) => setDoctorForm({ ...doctorForm, name: ev.target.value })} error={doctorError} autoComplete="off" autoFocus />
                <Field label="Specialty (optional)" hint="For example: Cardiology" value={doctorForm.specialty} onChange={(ev) => setDoctorForm({ ...doctorForm, specialty: ev.target.value })} autoComplete="off" />
              </div>
              <div className="mt-4 flex gap-2">
                <Button size="sm" onClick={() => void addDoctor()} loading={addingDoctor}>Save the doctor</Button>
                <Button size="sm" variant="secondary" onClick={() => { setDoctorForm(null); setDoctorError(null); }}>Cancel</Button>
              </div>
            </Card>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" loading={saving}>Continue</Button>
      </div>
    </form>
  );
}
