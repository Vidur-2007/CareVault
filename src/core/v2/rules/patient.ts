// The patient name printed on a document, and whether it is this profile's patient.
// Pure and deterministic. Only a full name matches on its own; anything less is asked (overview 9.1).
export { compareNames, matchPatient } from '../../../contract/review';

const LABEL = /^\s*(?:(?:patient(?:'s)?\s*name|patient|pt\.?|name)\s*[:\-–]|pt\.)\s*(.+)$/i;
// Labels that often follow the name on the same line, as in a two-column header.
const STOP = /\s+(?:age|sex|gender|dob|d\.o\.b|uhid|mrn|id|ref|date|reg|collected|received|reported|report|registered|referred|sample|lab)\b.*$/i;
// The next 'Label :' pair on the line ends the name: 'Mr. Dummy Collected : 08/Jul/2026'.
const NEXT_LABEL = /\s+[A-Za-z][\w./]*\s*:.*$/;

/** The patient name read from the text, or null. */
export function readPatientName(text: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(LABEL);
    if (!m) continue;
    const name = m[1].replace(NEXT_LABEL, '').replace(STOP, '').replace(/[,;|]+.*$/, '').trim().replace(/\s+/g, ' ');
    if (/[A-Za-z]{2}/.test(name)) return name.slice(0, 60);
  }
  return null;
}
