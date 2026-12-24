// Encrypted backup (UI spec 4.13, as in v1): export with a passphrase, and restore (RestoreForm.tsx).
import { Download } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { toServiceError } from '../../hooks/toServiceError';
import { useServices, useToast } from '../../hooks/useContexts';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { downloadBlob } from '../../lib/download';
import { formatLocalDateTime } from '../../lib/format';
import { BACKUP_PASSPHRASE_MIN as MIN, BACKUP_PASSPHRASE_TOO_SHORT } from '../../../contract/types';
import { collectExtras } from '../../features/backupExtras';
import { RestoreForm } from './RestoreForm';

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
    if (pass.length < MIN) errors.pass = BACKUP_PASSPHRASE_TOO_SHORT;
    else if (pass !== again) errors.again = 'The two passphrases do not match.';
    setExportErrors(errors);
    if (errors.pass || errors.again) {
      document.getElementById(errors.pass ? 'backup-pass' : 'backup-again')?.focus();
      return;
    }
    setExporting(true);
    try {
      // The home readings and handover notes kept in this browser go in the same encrypted file.
      const blob = await services.backup.export(pass, collectExtras());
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
    <section id="backup" aria-labelledby="backup-title" className="scroll-mt-24">
      <h2 id="backup-title" className="font-sans text-card-sm font-semibold md:text-card">
        Backup
      </h2>
      <p className="mt-2 text-ink-2">One encrypted file to keep elsewhere, opened only with its passphrase. It holds every person&rsquo;s records and photos, and the home readings and handover notes kept in this browser.</p>
      {settings.data && (
        <p className="mt-2 font-semibold text-ink">
          {settings.data.lastBackupAt ? `Last backup: ${formatLocalDateTime(settings.data.lastBackupAt)}` : 'No backup yet.'}
        </p>
      )}

      <div className="mt-6 grid gap-8 wide:grid-cols-2">
        <form noValidate onSubmit={doExport} aria-labelledby="export-title" className="flex flex-col gap-4">
          <h3 id="export-title" className="text-[length:calc(18px*var(--text-scale))]">
            Save a backup
          </h3>
          <Field
            id="backup-pass"
            label="Passphrase"
            type="password"
            autoComplete="new-password"
            hint={`At least ${MIN} characters. A backup made earlier with a shorter one still opens.`}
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
    </section>
  );
}
