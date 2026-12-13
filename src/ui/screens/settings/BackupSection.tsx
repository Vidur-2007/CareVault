// Encrypted backup (UI spec 4.13, as in v1): export with a passphrase, and restore (RestoreForm.tsx).
import { Download } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Field } from '../../components/Field';
import { toServiceError } from '../../hooks/toServiceError';
import { useServices, useToast } from '../../hooks/useContexts';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { formatLocalDateTime } from '../../lib/format';
import { RestoreForm } from './RestoreForm';

const MIN = 8;

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BackupSection({ today }: { today: string }) {
  const services = useServices();
  const toast = useToast();
  const navigate = useNavigate();
  const settings = useServiceQuery((s) => s.settings.get(), []);

  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [exportErrors, setExportErrors] = useState<{ pass?: string; again?: string }>({});
  const [exporting, setExporting] = useState(false);

  const doExport = async (e: FormEvent) => {
    e.preventDefault();
    const errors: typeof exportErrors = {};
    if (pass.length < MIN) errors.pass = `Please use at least ${MIN} characters. A short sentence is easy to remember.`;
    else if (pass !== again) errors.again = 'The two passphrases do not match.';
    setExportErrors(errors);
    if (errors.pass || errors.again) {
      document.getElementById(errors.pass ? 'backup-pass' : 'backup-again')?.focus();
      return;
    }
    setExporting(true);
    try {
      const blob = await services.backup.export(pass);
      downloadBlob(blob, `carevault-backup-${today}.cvbackup`);
      toast.show({ message: 'Backup saved. Keep the passphrase somewhere safe: without it the backup cannot be opened.', tone: 'success', durationMs: 8000 });
      setPass('');
      setAgain('');
    } catch (err) {
      toast.show({ message: `The backup could not be made. ${toServiceError(err).message}`, tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card as="section" id="backup" aria-labelledby="backup-title" className="scroll-mt-24">
      <h2 id="backup-title" className="font-sans text-card-sm font-semibold md:text-card">
        Backup
      </h2>
      <p className="mt-3 text-ink-2">
        Everything lives only on this device. A backup is one encrypted file you can keep elsewhere, for example on a computer. It can only be
        opened with its passphrase.
      </p>
      <p className="mt-2 text-ink-2">Backups made with earlier versions can still be restored.</p>
      {settings.data && (
        <p className="mt-2 font-semibold text-ink">
          {settings.data.lastBackupAt ? `Last backup made on this device: ${formatLocalDateTime(settings.data.lastBackupAt)}` : 'No backup has been made on this device yet.'}
        </p>
      )}

      <div className="mt-6 grid gap-8 wide:grid-cols-2">
        <form noValidate onSubmit={doExport} aria-labelledby="export-title" className="flex flex-col gap-4">
          <h3 id="export-title" className="text-[18px]">
            Save a backup
          </h3>
          <Field
            id="backup-pass"
            label="Passphrase"
            type="password"
            autoComplete="new-password"
            hint={`At least ${MIN} characters.`}
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            error={exportErrors.pass}
          />
          <Field
            id="backup-again"
            label="Passphrase again"
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            error={exportErrors.again}
          />
          <Button type="submit" icon={<Download aria-hidden className="size-5" />} loading={exporting} className="self-start">
            Save backup file
          </Button>
        </form>

        <RestoreForm onRestored={() => void navigate('/profiles')} />
      </div>
    </Card>
  );
}
