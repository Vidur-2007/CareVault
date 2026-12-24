// Restores a backup file with its passphrase: in Settings, after confirming that it replaces everything
// on this device, and on Welcome, where a new or erased device has nothing to replace.
import { Upload } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '../../components/Button';
import { BACKUP_TOO_LARGE, MAX_BACKUP_BYTES } from '../../../contract/review';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Field } from '../../components/Field';
import { FileDrop } from '../../components/FileDrop';
import { restoreExtras } from '../../features/backupExtras';
import { forgetFeatureData } from '../../features/forget';
import { toServiceError } from '../../hooks/toServiceError';
import { useServices, useToast } from '../../hooks/useContexts';
import { forgetLocalData } from './forgetLocal';

export function RestoreForm({ onRestored, emptyDevice = false }: { onRestored: () => void; emptyDevice?: boolean }) {
  const Title = emptyDevice ? 'h1' : 'h3';
  const services = useServices();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [importPass, setImportPass] = useState('');
  const [importErrors, setImportErrors] = useState<{ file?: string; pass?: string }>({});
  const [confirming, setConfirming] = useState(false);
  const [importing, setImporting] = useState(false);

  // Who is on this device now, with their records' ids, read before the restore replaces them.
  const peopleNow = async () => {
    const profiles = await services.profiles.list().catch(() => []);
    return Promise.all(profiles.map(async (p) => ({ id: p.id, documentIds: await services.documents.list(p.id).then((ds) => ds.map((d) => d.id), () => []) })));
  };

  const doImport = async () => {
    if (!file) return;
    setImporting(true);
    try {
      const before = await peopleNow();
      const { extras } = await services.backup.import(file, importPass);
      // What this browser kept outside the records about anyone the backup does not hold (home
      // readings, handover notes, held review choices) goes too, as when they are deleted.
      const after = await services.profiles.list().then((ps) => new Set(ps.map((p) => p.id)), () => null);
      for (const gone of after ? before.filter((p) => !after.has(p.id)) : []) {
        forgetFeatureData(gone.id);
        forgetLocalData(gone.id, gone.documentIds);
      }
      // The readings and handover notes saved in the backup take the place of this browser's.
      const kept = restoreExtras(extras);
      setConfirming(false);
      setFile(null);
      setImportPass('');
      toast.show(kept
        ? { message: 'The backup was restored on this device.', tone: 'success' }
        : { message: 'The records were restored, but this browser would not keep the home readings and handover notes from the backup.', tone: 'error', durationMs: 8000 });
      onRestored();
    } catch (err) {
      const e = toServiceError(err);
      setConfirming(false);
      if (e.code === 'bad_passphrase') {
        setImportErrors({ pass: 'The passphrase does not match this backup.' });
        document.getElementById('restore-pass')?.focus();
      } else if (e.code === 'unsupported_file') {
        setImportErrors({ file: e.message === BACKUP_TOO_LARGE ? BACKUP_TOO_LARGE : 'This is not a CareVault backup file.' });
      } else {
        toast.show({ message: `The backup could not be restored. ${e.message}`, tone: 'error' });
      }
    } finally {
      setImporting(false);
    }
  };

  const askImport = (e: FormEvent) => {
    e.preventDefault();
    const errors: typeof importErrors = {};
    if (!file) errors.file = 'Please choose a backup file.';
    if (!importPass) errors.pass = 'Please enter the passphrase used for this backup.';
    setImportErrors(errors);
    if (errors.pass) document.getElementById('restore-pass')?.focus();
    if (errors.file || errors.pass) return;
    if (emptyDevice) void doImport();
    else setConfirming(true);
  };

  return (
    <>
      <form noValidate onSubmit={askImport} aria-labelledby="import-title" className="flex flex-col gap-4">
        <Title id="import-title" tabIndex={emptyDevice ? -1 : undefined} className={emptyDevice ? 'text-page-sm md:text-page' : 'text-[length:calc(18px*var(--text-scale))]'}>
          Restore a backup
        </Title>
        <div>
          <FileDrop
            accept=".cvbackup,application/json,application/octet-stream"
            title="Choose a backup file"
            hint={emptyDevice ? 'Its name ends in .cvbackup.' : 'Restoring replaces everything on this device.'}
            selectedName={file?.name ?? null}
            onFiles={(files) => {
              const chosen = files[0] ?? null;
              // Refused by its size alone, before it is read: no backup can be this large.
              const tooLarge = !!chosen && chosen.size > MAX_BACKUP_BYTES;
              setFile(tooLarge ? null : chosen);
              setImportErrors((e) => ({ ...e, file: tooLarge ? BACKUP_TOO_LARGE : undefined }));
            }}
          />
          {importErrors.file && (
            <p role="alert" className="mt-2 text-secondary font-medium text-red-ink">
              {importErrors.file}
            </p>
          )}
        </div>
        <Field
          id="restore-pass"
          label="Passphrase of the backup"
          type="password"
          autoComplete="current-password"
          value={importPass}
          onChange={(e) => setImportPass(e.target.value)}
          error={importErrors.pass}
        />
        <Button type="submit" variant="secondary" loading={importing && emptyDevice} icon={<Upload aria-hidden className="size-5" />} className="self-start">
          Restore backup
        </Button>
      </form>

      <ConfirmDialog
        open={confirming}
        title="Replace all data on this device?"
        message="Restoring replaces every profile, medicine and record on this device with the contents of the backup. This cannot be undone."
        confirmLabel="Replace and restore"
        tone="danger"
        pending={importing}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void doImport()}
      />
    </>
  );
}
