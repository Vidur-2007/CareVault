// What each part of CareVault is doing right now, in plain words, and what CareVault does instead
// when a part is off or not answering. Pure: the screen gathers the facts and shows the rows.
import type { PillTone } from '../../components/pills';
import type { LocalModelState } from '../../lib/localModel';
import type { OfflineStatus } from '../../lib/offline';
import { formatMs, SLOW_MS, type ServerCheck } from './health';

export interface Part {
  id: string;
  name: string;
  state: string;
  tone: PillTone;
  /** What this means for the family. */
  meaning: string;
  /** What CareVault does instead, when the part is off or failing. */
  instead?: string;
}

const WORKING: PillTone = 'teal'; // shown in grey with dark words: teal is kept for actions
const OFF: PillTone = 'outline';
const WAIT: PillTone = 'amber';
const FAILING: PillTone = 'red';

export const INSTEAD = {
  records: 'Record questions are answered on this device: by the model on this device when it is on, or from the records’ own text by the search on this device.',
  backup: 'If the private model is slow or fails, the answer comes from this device instead: the model on this device when it is on, or the records’ own text.',
  general: 'General questions use the library bundled with the app, on this device.',
  share: 'Sharing needs the server; the printed passport still works, and so does showing the passport on this phone.',
  server: 'Everything on this device keeps working: the records, the emergency card, printing, and reading photos and PDFs. Only share links and AI answers wait for the server.',
  cloud: 'Photos and PDFs are read on this device.',
  emergency: 'Print the emergency card, or keep it open on the phone. A printed card needs nothing to work.',
  localModel: 'Record questions go to the private model on the server when the family allows it, or are answered from the records’ own text by the search on this device.',
} as const;

// ---------- on this device ----------

export function recordsPart(profiles: number): Part {
  return {
    id: 'records', name: 'Records', state: 'Working', tone: WORKING,
    meaning: `${profiles === 1 ? '1 profile is' : `${profiles} profiles are`} kept in this browser on this device. The records open without the server and without a connection.`,
  };
}

export function readingPart(): Part {
  return {
    id: 'reading', name: 'Reading on the device', state: 'Working', tone: WORKING,
    meaning: 'Photos and PDFs are read in this browser; the file is not sent anywhere to be read. The reading files come from CareVault’s own site the first time.',
  };
}

export function emergencyPart(status: OfflineStatus, controlled: boolean): Part {
  const base = { id: 'emergency', name: 'Emergency card without a connection' };
  if (controlled) return { ...base, state: 'Ready offline', tone: WORKING, meaning: 'CareVault is saved on this device: the emergency card and the records open even with no connection.' };
  if (status === 'ready') return { ...base, state: 'Ready after reopening', tone: WORKING, meaning: 'The files are saved on this device. From the next time CareVault opens, it works without a connection.' };
  if (status === 'installing') return { ...base, state: 'Getting ready', tone: WAIT, meaning: 'CareVault is saving its files on this device so it opens without a connection.', instead: INSTEAD.emergency };
  if (status === 'failed') return { ...base, state: 'Not ready yet', tone: WAIT, meaning: 'Some files could not be saved on this device yet. CareVault tries again by itself.', instead: INSTEAD.emergency };
  return { ...base, state: 'Not in this browser', tone: OFF, meaning: 'This browser or window (a private window, for example) does not keep CareVault for use without a connection.', instead: INSTEAD.emergency };
}

export function localModelPart(state: LocalModelState, enabled: boolean, downloaded: boolean, name: (model: string) => string): Part {
  const base = { id: 'local-model', name: 'Model on this device' };
  switch (state.kind) {
    case 'unsupported':
      return { ...base, state: 'Not in this browser', tone: OFF, meaning: state.reason, instead: INSTEAD.localModel };
    case 'ready':
      return { ...base, state: 'Ready', tone: WORKING, meaning: `${name(state.model)} answers record questions in this browser. The question and the records stay on this device.` };
    case 'downloading':
      return { ...base, state: `Downloading ${Math.round(state.progress * 100)}%`, tone: WAIT, meaning: 'The model is being downloaded once and kept in this browser.', instead: INSTEAD.localModel };
    case 'error':
      return { ...base, state: 'Could not load', tone: FAILING, meaning: state.message, instead: INSTEAD.localModel };
    case 'off':
      if (enabled && downloaded) return { ...base, state: 'Turned on', tone: WORKING, meaning: 'It is kept in this browser and loads when a record question is asked.' };
      if (enabled) return { ...base, state: 'Not downloaded', tone: WAIT, meaning: 'It is turned on but not downloaded yet (about 1 GB, once). Open Settings › Answer on this device to download it.', instead: INSTEAD.localModel };
      return {
        ...base, state: 'Off', tone: OFF,
        meaning: downloaded ? 'It is downloaded but turned off, in Settings › Answer on this device.' : 'Not downloaded. It can be turned on in Settings › Answer on this device.',
        instead: INSTEAD.localModel,
      };
  }
}

// ---------- the server ----------

const NEEDS_SERVER = 'Needs the server';

/** The server row and the parts that depend on it, from the latest check (null while checking). */
export function serverParts(check: ServerCheck | null): Part[] {
  return [serverPart(check), sharePart(check), assistantPart(check), backupPart(check), generalPart(check), cloudPart(check)];
}

function serverPart(check: ServerCheck | null): Part {
  const base = { id: 'server', name: 'CareVault server' };
  if (!check) return { ...base, state: 'Checking…', tone: OFF, meaning: 'Asking the server what is working.' };
  switch (check.kind) {
    case 'up':
      return {
        ...base, state: 'Working', tone: WORKING,
        meaning: check.ms >= SLOW_MS
          ? `It answered in ${formatMs(check.ms)}. It was asleep: free hosting puts the server to sleep when nobody uses it, and the first answer after that is slow.`
          : `It answered in ${formatMs(check.ms)}.`,
      };
    case 'waking':
      return {
        ...base, state: 'Waking up', tone: WAIT,
        meaning: 'Free hosting puts the server to sleep when nobody uses it. It usually wakes within a minute or two: check again soon.',
        instead: INSTEAD.server,
      };
    case 'offline':
      return { ...base, state: 'No connection', tone: WAIT, meaning: 'This device is offline, so the server cannot be asked.', instead: INSTEAD.server };
    case 'unreachable':
      return { ...base, state: 'Not reachable', tone: FAILING, meaning: 'The server did not answer.', instead: INSTEAD.server };
  }
}

/** The part for a feature of the server, or a plain "waiting" one when the server has not answered. */
function needing(check: ServerCheck | null, id: string, name: string, instead: string, up: (f: Extract<ServerCheck, { kind: 'up' }>['features']) => Part): Part {
  if (!check) return { id, name, state: 'Checking…', tone: OFF, meaning: 'Waiting for the server’s answer.' };
  if (check.kind !== 'up') return { id, name, state: NEEDS_SERVER, tone: WAIT, meaning: 'The server has not answered, so this is not available right now.', instead };
  return up(check.features);
}

function sharePart(check: ServerCheck | null): Part {
  const id = 'share';
  const name = 'Share links';
  return needing(check, id, name, INSTEAD.share, (f) => f.shareStore && !f.shareRevoke
    ? {
      id, name, state: 'Failing', tone: FAILING,
      meaning: 'Links can be made and opened, but the server’s database cannot delete links. A link turned off is emptied and stops opening at once; it is removed only once the database allows it. Whoever runs the server needs to apply the grants in server/schema.sql.',
    }
    : f.shareStore
    ? {
      id, name, state: 'Working', tone: WORKING,
      meaning: `A link for a doctor can be made; it opens the passport for a set time.${f.shareOpenOnce ? ' Links that open only once can be made too.' : ''}`,
    }
    : { id, name, state: 'Not available', tone: FAILING, meaning: 'The server cannot keep share links right now.', instead: INSTEAD.share });
}

function assistantPart(check: ServerCheck | null): Part {
  const id = 'assistant';
  const name = 'Ask about the records: private model';
  return needing(check, id, name, INSTEAD.records, (f) => {
    if (!f.assistant) return { id, name, state: 'Off', tone: OFF, meaning: 'This server has no private model set up.', instead: INSTEAD.records };
    const which = f.assistantModel === 'qwen' ? 'Qwen, an open model run privately on Modal,' : f.assistantModel === 'gemini' ? 'Gemini' : 'The server’s model';
    if (f.aiSignInNeeded) {
      return { id, name, state: 'Needs the access code', tone: WAIT, meaning: `${which} answers once this browser gives the site’s AI access code, in Settings.`, instead: INSTEAD.records };
    }
    return {
      id, name, state: 'On', tone: WORKING,
      meaning: `${which} answers record questions, only when the family allows it in Settings. You see exactly what is sent before it goes.`,
    };
  });
}

function backupPart(check: ServerCheck | null): Part {
  const id = 'backup';
  const name = 'Ask about the records: backup model';
  return needing(check, id, name, INSTEAD.backup, (f) => {
    if (!f.assistant) return { id, name, state: 'Not in use', tone: OFF, meaning: 'There is no private model, so no backup either.', instead: INSTEAD.records };
    if (f.assistantBackup) return { id, name, state: 'Ready', tone: WORKING, meaning: 'If the primary model times out or fails, the backup answers.' };
    return { id, name, state: 'Not set up', tone: OFF, meaning: 'There is one copy of the private model, with no backup.', instead: INSTEAD.backup };
  });
}

function generalPart(check: ServerCheck | null): Part {
  const id = 'general';
  const name = 'Ask, general questions: Gemini';
  return needing(check, id, name, INSTEAD.general, (f) => f.general
    ? { id, name, state: 'On', tone: WORKING, meaning: 'General health questions are answered by Gemini. Only the question is sent: no records, no names.' }
    : { id, name, state: 'Off', tone: OFF, meaning: 'Gemini is not set up on this server.', instead: INSTEAD.general });
}

function cloudPart(check: ServerCheck | null): Part {
  const id = 'cloud';
  const name = 'Cloud reading';
  return needing(check, id, name, INSTEAD.cloud, (f) => f.cloudReading
    ? {
      id, name, state: 'Off by default', tone: OFF,
      meaning: 'The server can read a photo with a cloud model, but only if the family turns it on in Settings. Otherwise photos are read on this device.',
    }
    : { id, name, state: 'Off', tone: OFF, meaning: 'This server does not offer cloud reading.', instead: INSTEAD.cloud });
}
