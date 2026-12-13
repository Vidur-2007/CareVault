// What CareVault is for and how to use it, shown on Home until the first record or medicine is added.
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import type { Profile } from '../../../contract/types';

export function FirstSteps({ profile }: { profile: Pick<Profile, 'name' | 'relation'> }) {
  const self = profile.relation === 'Myself';
  const first = profile.name.split(' ')[0];
  const steps = [
    { title: 'Add a prescription or report', body: 'Take a photo or choose a PDF. CareVault reads it on this device.' },
    { title: 'Compare what it read with the paper', body: `Then say which medicines ${self ? 'you really take' : `${first} really takes`}. Nothing is added to the list until you say so.` },
    { title: 'Show one page to the doctor', body: 'The passport lists the medicines, allergies and recent changes. Show it, print it, or share a link that expires.' },
  ];
  return (
    <Card as="section" tone="action" aria-labelledby="first-steps-title">
      <h2 id="first-steps-title" className="text-card-sm md:text-card">Start here</h2>
      <ol className="mt-4 flex flex-col gap-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-3">
            <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-teal font-semibold text-white">{i + 1}</span>
            <span className="min-w-0">
              <span className="block font-semibold text-ink">{s.title}</span>
              <span className="block text-ink-2">{s.body}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Button to="/records/add">Add the first record</Button>
        <Button to="/passport" variant="secondary">No paper? Type the medicines in</Button>
      </div>
    </Card>
  );
}
