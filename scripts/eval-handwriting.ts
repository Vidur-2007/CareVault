// How well the handwriting reader reads a folder of labelled prescription photos.
//
//   READ_MODEL_URL=https://<workspace>--carevault-read-serve.modal.run/v1 READ_MODEL_KEY=… \
//     npx tsx scripts/eval-handwriting.ts path/to/folder
//
// The folder holds the photos (.jpg, .jpeg, .png or .webp, at most 6 MB each) and labels.json,
// written by a person from the paper before any model sees it (format: scripts/eval-handwriting.
// example.json):
//   [{ "file": "rx-01.jpg", "lines": [{ "name": "Amlodipine", "strength": "5 mg" }, …] }, …]
//
// Each photo is sent as it is to the reader set in READ_MODEL_* (the same reader, prompt and schema
// as /api/extract). Use only invented prescriptions, or photos with the patient's details already
// covered: the photos leave this computer. It prints, per photo and in total, medicine-name
// accuracy, strength accuracy, and how many wrong values were not marked unsure, and writes
// .carevault-local/eval-handwriting.json. It prints counts only, never the text read. With no
// folder, no labels or no photos it says so and reports nothing: there are no numbers to show.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { MAX_IMAGE_BYTES } from '../server/extract.ts';
import { labelsSchema, percent, scorePhoto, totals, type Labels, type PhotoScore } from '../server/handwritingScore.ts';
import { checkHandwritingReply, modalReaderFromEnv, ReaderError } from '../server/readHandwriting.ts';

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

const folder = process.argv[2];
if (!folder) stop('Usage: npx tsx scripts/eval-handwriting.ts <folder with photos and labels.json>\nNo folder was given, so nothing was read and there are no results.');
if (!existsSync(folder)) stop(`There is no folder at ${folder}, so nothing was read and there are no results.`);
const labelsPath = join(folder, 'labels.json');
if (!existsSync(labelsPath)) stop(`${labelsPath} is missing, so nothing was read and there are no results. See scripts/eval-handwriting.example.json.`);

let labels: Labels;
try {
  labels = labelsSchema.parse(JSON.parse(readFileSync(labelsPath, 'utf8')));
} catch {
  stop(`${labelsPath} is not in the expected form (see scripts/eval-handwriting.example.json). Nothing was read.`);
}
const photos = labels.filter((l) => existsSync(join(folder, l.file)));
const missing = labels.length - photos.length;
if (photos.length === 0) stop('None of the photos in labels.json is in the folder, so nothing was read and there are no results.');

const reader = modalReaderFromEnv(process.env);
if (!reader) stop('Set READ_MODEL_URL (https, ending in /v1) and READ_MODEL_KEY to the handwriting reader. Nothing was read.');

console.log(`Reading ${photos.length} photo${photos.length === 1 ? '' : 's'} with ${process.env.READ_MODEL_NAME?.trim() || 'carevault-read'}${missing ? ` (${missing} in labels.json not found, skipped)` : ''}.`);
console.log('A reader that has been asleep can take two or three minutes for the first photo.');

const scores: PhotoScore[] = [];
const failures: { file: string; reason: string }[] = [];
for (const label of photos) {
  const mime = MIME[extname(label.file).toLowerCase()];
  const bytes = readFileSync(join(folder, label.file));
  if (!mime) {
    failures.push({ file: label.file, reason: 'not a .jpg, .png or .webp photo' });
    continue;
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    failures.push({ file: label.file, reason: 'larger than 6 MB' });
    continue;
  }
  try {
    const answer = await reader.extractor(bytes.toString('base64'), mime) as { documentDate: unknown; prescriberName: unknown; lines: unknown };
    const reply = checkHandwritingReply({ documentDate: answer.documentDate, prescriberName: answer.prescriberName, lines: answer.lines });
    const s = scorePhoto(label.file, label.lines, reply);
    scores.push(s);
    console.log(`  ${label.file}: names ${s.namesRight}/${s.lines}, strengths ${s.strengthsRight}/${s.strengths}, wrong and not marked unsure ${s.silentErrors}, blank ${s.blanks}${s.extraLines ? `, ${s.extraLines} extra line(s)` : ''}`);
  } catch (err) {
    const reason = err instanceof ReaderError ? `the reader is ${err.problem}` : 'the reader could not be reached';
    failures.push({ file: label.file, reason });
    console.log(`  ${label.file}: not read (${reason})`);
  }
}

const t = totals(scores, failures.length);
const values = t.lines + t.strengths;
console.log('');
if (scores.length === 0) {
  console.log('No photo was read, so there are no results.');
} else {
  console.log(`Photos read: ${t.photos} (${t.failed} not read). Labelled lines: ${t.lines}.`);
  console.log(`Medicine name right:  ${percent(t.namesRight, t.lines)}`);
  console.log(`Strength right:       ${percent(t.strengthsRight, t.strengths)}`);
  console.log(`Wrong, not marked unsure: ${t.silentErrors} of ${values} values. Left blank: ${t.blanks}. Extra lines read: ${t.extraLines}.`);
  if (t.photos < 30) console.log(`Only ${t.photos} photo${t.photos === 1 ? '' : 's'}: too few for a firm number.`);
}
mkdirSync('.carevault-local', { recursive: true });
writeFileSync('.carevault-local/eval-handwriting.json', `${JSON.stringify({ at: new Date().toISOString(), model: process.env.READ_MODEL_NAME?.trim() || 'carevault-read', totals: t, photos: scores, failures }, null, 2)}\n`);
console.log('Written: .carevault-local/eval-handwriting.json');
