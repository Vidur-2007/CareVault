import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Profile } from '../../../contract/types';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { useServiceAction } from '../../hooks/useServiceAction';
import { BLOOD_GROUPS, EMPTY_PROFILE_FORM, PROFILE_FIELD_ORDER, validateProfile, valuesFromProfile } from './validateProfile';
import type { NewProfile, ProfileFormErrors, ProfileFormValues } from './validateProfile';

type TextField = Exclude<keyof ProfileFormValues, 'selfManaged' | 'bloodGroup'>;
const fieldId = (key: TextField) => `profile-${key}`;

export interface CreateProfileFormProps {
  /** Called with the profile created, or saved when editing. */
  onCreated: (profile: Profile) => void;
  onCancel?: () => void;
  /** Edit this profile instead of creating one (Settings, UI spec 4.13). */
  editing?: Profile;
  /** The page heading already says it ("Add a profile"): the form's own heading is for screen readers only. */
  hideTitle?: boolean;
}

/** Create-profile form (UI spec 4.1), also used to edit a profile. Errors appear on submit, then update as the user types. */
export function CreateProfileForm({ onCreated, onCancel, editing, hideTitle }: CreateProfileFormProps) {
  const [values, setValues] = useState<ProfileFormValues>(() => (editing ? valuesFromProfile(editing) : EMPTY_PROFILE_FORM));
  const [errors, setErrors] = useState<ProfileFormErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const create = useServiceAction((s, input: NewProfile) => (editing ? s.profiles.update(editing.id, input) : s.profiles.create(input)), {
    errorPrefix: editing ? 'The profile could not be saved' : 'The profile could not be created',
  });
  const currentYear = new Date().getFullYear();
  const self = values.selfManaged;

  useEffect(() => {
    document.getElementById(fieldId('name'))?.focus();
  }, []);

  const update = (next: ProfileFormValues) => {
    setValues(next);
    if (submitted) setErrors(validateProfile(next, currentYear).errors);
  };
  const set = (key: TextField) => (e: { target: { value: string } }) => update({ ...values, [key]: e.target.value });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    const result = validateProfile(values, currentYear);
    setErrors(result.errors);
    if (!result.profile) {
      const first = PROFILE_FIELD_ORDER.find((k) => result.errors[k]);
      if (first) document.getElementById(fieldId(first))?.focus();
      return;
    }
    const profile = await create.run(result.profile);
    if (profile) onCreated(profile);
  };

  return (
    <form noValidate onSubmit={onSubmit} aria-labelledby="create-profile-title" className="flex flex-col gap-5">
      <h2 id="create-profile-title" className={hideTitle ? 'sr-only' : 'text-card-sm md:text-card'}>
        {editing ? `Edit ${editing.name}` : 'Create a profile'}
      </h2>
      <fieldset>
        <legend className="mb-2 font-semibold text-ink">Whose medicines and records are these?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {[{ value: false, label: 'Someone I look after' }, { value: true, label: 'Mine' }].map((o) => (
            <label key={o.label} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-button border border-line-strong px-4 font-semibold text-ink has-[:checked]:border-teal has-[:checked]:bg-teal-tint">
              <input type="radio" name="profile-for" checked={self === o.value} onChange={() => update({ ...values, selfManaged: o.value })} className="size-5 accent-teal" />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-5">
        <legend className="mb-1 font-semibold text-ink-3">{self ? 'You' : 'The person you look after'}</legend>
        <Field
          id={fieldId('name')}
          label={self ? 'Your name' : 'Their name'}
          autoComplete={self ? 'name' : 'off'}
          value={values.name}
          onChange={set('name')}
          error={errors.name}
        />
        {!self && (
          <Field
            id={fieldId('relation')}
            label="They are my…"
            hint="For example: father"
            autoComplete="off"
            value={values.relation}
            onChange={set('relation')}
            error={errors.relation}
          />
        )}
        <Field
          id={fieldId('birthYear')}
          label="Birth year (optional)"
          hint="Used to show the age on the passport."
          inputMode="numeric"
          maxLength={4}
          autoComplete="off"
          value={values.birthYear}
          onChange={set('birthYear')}
          error={errors.birthYear}
        />
        <Field
          id={fieldId('emergencyContact')}
          label="Emergency contact (optional)"
          hint="A name and phone number, for example: Anjali Iyer, +91 90000 00000. Shown on the passport."
          autoComplete="off"
          value={values.emergencyContact}
          onChange={set('emergencyContact')}
          error={errors.emergencyContact}
        />
        <Field
          as="select"
          id="profile-bloodGroup"
          label="Blood group (optional)"
          hint="Shown on the emergency card."
          value={values.bloodGroup}
          onChange={(e) => update({ ...values, bloodGroup: e.target.value })}
          options={[{ value: '', label: 'Not known' }, ...BLOOD_GROUPS.map((g) => ({ value: g, label: g }))]}
        />
      </fieldset>
      {!self && (
        <fieldset className="flex flex-col gap-5">
          <legend className="mb-1 font-semibold text-ink-3">You</legend>
          <Field
            id={fieldId('caregiverName')}
            label="Your name"
            hint="The passport says who prepared it."
            autoComplete="name"
            value={values.caregiverName}
            onChange={set('caregiverName')}
            error={errors.caregiverName}
          />
          <Field
            id={fieldId('caregiverRelation')}
            label="What you are to them (optional)"
            hint="For example: daughter. Shown after your name."
            autoComplete="off"
            value={values.caregiverRelation}
            onChange={set('caregiverRelation')}
            error={errors.caregiverRelation}
          />
        </fieldset>
      )}
      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
        {onCancel && (
          <Button variant="secondary" onClick={onCancel} disabled={create.pending}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={create.pending}>
          {editing ? 'Save the changes' : 'Create profile'}
        </Button>
      </div>
    </form>
  );
}
