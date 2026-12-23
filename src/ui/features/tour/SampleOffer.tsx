// The tour runs on the invented sample family. When another profile is open, this offers to open
// Ramesh's sample profile, loading the sample profiles first if they are not on this device, with
// the same service as Settings › Sample data. Loading only adds the two sample profiles: the
// family's own profiles and records are never changed or deleted.
import { Users } from 'lucide-react';
import { SAMPLE_PROFILE_IDS } from '../../../contract/fixtures/sampleCase';
import { Button } from '../../components/Button';
import { useProfile, useToast } from '../../hooks/useContexts';
import { useServiceAction } from '../../hooks/useServiceAction';
import { isSampleProfile } from '../../lib/today';

const RAMESH = SAMPLE_PROFILE_IDS[0];

export function SampleOffer() {
  const { profile, profiles, setProfileId } = useProfile();
  const toast = useToast();
  const load = useServiceAction((s) => s.profiles.loadSampleProfile(), { errorPrefix: 'The sample profiles could not be loaded' });
  if (!profile || isSampleProfile(profile.id)) return null;
  const loaded = profiles.some((p) => p.id === RAMESH);

  return (
    <section aria-labelledby="tour-sample-title" className="mt-6 rounded-card border border-teal/30 bg-teal-tint/50 p-5">
      <h2 id="tour-sample-title" className="flex items-center gap-2 font-sans text-card-sm font-semibold">
        <Users aria-hidden className="size-5 text-teal" />
        The tour uses the sample family
      </h2>
      <p className="mt-2 text-ink-2">
        {profile.name}’s profile is open. The steps follow Ramesh Iyer, an invented patient.{' '}
        {loaded
          ? 'His sample profile is already on this device.'
          : 'Loading the sample profiles adds two invented people; your own profiles and records are not changed.'}
      </p>
      <Button
        className="mt-4"
        loading={load.pending}
        onClick={async () => {
          if (loaded) {
            setProfileId(RAMESH);
            return;
          }
          const sample = await load.run();
          if (sample) {
            setProfileId(sample.id);
            toast.show({ message: 'The sample profiles are loaded. All of their data is invented.', tone: 'success' });
          }
        }}
      >
        {loaded ? 'Open Ramesh’s sample profile' : 'Load the sample profiles'}
      </Button>
    </section>
  );
}
