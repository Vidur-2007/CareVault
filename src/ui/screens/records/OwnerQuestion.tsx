// Whose record is it? Asked wherever a record is opened whose printed name does not settle it
// (adding it, its page, Check the values, Home). Until it is answered the record stays out of
// search, visits, the passport and shares. Other people on the device are only named after the
// user asks to move the record.
import { useState } from 'react';
import type { DocumentRecord } from '../../../contract/types';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Field } from '../../components/Field';
import { toServiceError } from '../../hooks/toServiceError';
import { useProfile, useServices, useToast } from '../../hooks/useContexts';
import { ownerTitle } from '../../lib/records';

export interface OwnerQuestionProps {
  record: Pick<DocumentRecord, 'id' | 'title' | 'patientNameRead' | 'patientMatch'>;
  /** "Yes": the record is this profile's. */
  onConfirmed: () => void;
  /** The record left this profile: moved to another one, or removed. */
  onGone: (message: string) => void;
  error?: string;
  id?: string;
}

export function OwnerQuestion({ record, onConfirmed, onGone, error, id = 'owner-question' }: OwnerQuestionProps) {
  const services = useServices();
  const toast = useToast();
  const { profile, profiles } = useProfile();
  const others = profiles.filter((p) => p.id !== profile!.id);
  const different = record.patientMatch === 'mismatch';
  const [choosing, setChoosing] = useState(false);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState<'yes' | 'move' | 'remove' | null>(null);

  const act = async (what: 'yes' | 'move' | 'remove', run: () => Promise<void>) => {
    setBusy(what);
    try {
      await run();
    } catch (err) {
      toast.show({ message: toServiceError(err).message, tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card tone="action" as="section" aria-labelledby={id}>
      <h3 id={id} tabIndex={-1} className="font-sans text-card-sm font-semibold outline-none">{ownerTitle(record, profile!.name)}</h3>
      <p className="mt-2 text-ink-2">
        {different
          ? 'The name is different. If it is someone else’s, their medicines and results would be mixed with these. Nothing on it is used until you answer.'
          : 'A surname or an initial could be a relative’s. Nothing on it is used until you answer.'}
      </p>
      {error && <p className="mt-2 font-semibold text-red-ink">{error}</p>}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Button variant="secondary" loading={busy === 'yes'} disabled={busy !== null} onClick={() => void act('yes', async () => {
          await services.documents.assignProfile(record.id, profile!.id);
          onConfirmed();
        })}>
          {different ? `Yes, it is ${profile!.name.split(' ')[0]}’s even so` : `Yes, it is ${profile!.name.split(' ')[0]}’s`}
        </Button>
        {others.length > 0 && !choosing && (
          <Button variant="secondary" disabled={busy !== null} onClick={() => setChoosing(true)}>It is someone else’s here</Button>
        )}
        <Button variant="secondary" loading={busy === 'remove'} disabled={busy !== null} className="!border-red-line !text-red-ink" onClick={() => void act('remove', async () => {
          await services.documents.remove(record.id);
          onGone(`Removed ${record.title}`);
        })}>
          Not ours: remove it
        </Button>
      </div>
      {choosing && (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field
            as="select"
            label="Whose record is it?"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            options={[{ value: '', label: 'Choose a person' }, ...others.map((p) => ({ value: p.id, label: `${p.name} (${p.relation})` }))]}
            className="flex-1"
          />
          <Button disabled={!target || busy !== null} loading={busy === 'move'} onClick={() => void act('move', async () => {
            await services.documents.assignProfile(record.id, target);
            onGone(`Moved to ${others.find((p) => p.id === target)!.name}'s records. Add it to the list of records from there.`);
          })}>
            Move it
          </Button>
        </div>
      )}
    </Card>
  );
}
