// Settings › Export as FHIR: the open profile as one FHIR R4 file (src/contract/fhir.ts), made on
// this device for a hospital or another health app that reads FHIR. Not encrypted, unlike the backup.
import { FileJson } from 'lucide-react';
import { useState } from 'react';
import { FHIR_MIME, fhirBundle, fhirFileName, type FhirExport } from '../../../contract/fhir';
import { Button } from '../../components/Button';
import { toServiceError } from '../../hooks/toServiceError';
import { useProfile, useServices, useToast } from '../../hooks/useContexts';
import { downloadBlob } from '../../lib/download';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function FhirExportSection() {
  const services = useServices();
  const toast = useToast();
  const { profile, today } = useProfile();
  const [pending, setPending] = useState(false);
  const [last, setLast] = useState<FhirExport | null>(null);

  const save = async () => {
    if (!profile) return;
    setPending(true);
    try {
      const [medicines, health, labs] = await Promise.all([
        services.routine.list(profile.id),
        services.health.list(profile.id),
        services.labs.list(profile.id),
      ]);
      const made = fhirBundle({ profile, medicines, health, labs, now: new Date().toISOString() });
      downloadBlob(new Blob([JSON.stringify(made.bundle, null, 2)], { type: FHIR_MIME }), fhirFileName(profile, today));
      setLast(made);
      toast.show({ message: `FHIR file saved for ${profile.name}.`, tone: 'success' });
    } catch (err) {
      toast.show({ message: `The FHIR file could not be made. ${toServiceError(err).message}`, tone: 'error' });
    } finally {
      setPending(false);
    }
  };

  return (
    <section id="fhir-export" aria-labelledby="fhir-export-title" className="scroll-mt-24">
      <h2 id="fhir-export-title" className="flex items-center gap-2.5 font-sans text-card-sm font-semibold md:text-card">
        <FileJson aria-hidden className="size-[22px] text-teal" />
        Export as FHIR
      </h2>
      <p className="mt-2 text-ink-2">
        One file in FHIR R4, the format many hospital systems and health apps read: the person, their medicines with their status,
        allergies, conditions, the blood group and the lab results that have been checked. It is made on this device; nothing is sent.
      </p>
      <p className="mt-2 font-semibold text-ink">
        The file is not encrypted, unlike the backup. Anyone who has it can read it: give it only to the hospital or app it is for.
      </p>
      <p className="mt-2 text-secondary text-ink-3">
        Names are written as recorded, without medical codes, and the documents themselves are not included.
      </p>
      {profile ? (
        <Button className="mt-4" variant="secondary" icon={<FileJson aria-hidden className="size-5" />} loading={pending} onClick={() => void save()}>
          Save {profile.name}&apos;s FHIR file
        </Button>
      ) : (
        <p className="mt-4 text-ink-2">Open a profile first.</p>
      )}
      {last && (
        <p role="status" className="mt-3 text-ink-2">
          {`In the file: ${plural(last.counts.medicines, 'medicine', 'medicines')}, ${plural(last.counts.allergies, 'allergy entry', 'allergy entries')}, ${plural(last.counts.conditions, 'condition', 'conditions')} and ${plural(last.counts.results, 'lab result', 'lab results')}.`}
          {last.uncheckedResults > 0 && ` ${plural(last.uncheckedResults, 'result is', 'results are')} not in it yet: check ${last.uncheckedResults === 1 ? 'it' : 'them'} against the report first.`}
        </p>
      )}
    </section>
  );
}
