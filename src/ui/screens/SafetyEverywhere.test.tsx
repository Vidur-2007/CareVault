import '../test/configureTesting';
import { render, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import type { PassportSnapshot, ShareLink } from '../../contract/types';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { sharedContents } from './passport/shareLinks';

// Ramesh has the allergy "Sulfa drugs: rash". With Sulfamethoxazole 800 mg on his list, the fixed
// rules find three things: the allergy conflict, paracetamol in Dolo 650 and Crocin Advance 500, and
// two statins (Atorvastatin and Rosuvastatin). Every output must show all of them, the allergy
// conflict first; the emergency card shows the allergy conflict in full and counts the rest.
const ALLERGY = 'Sulfamethoxazole 800 mg and a recorded allergy';
const PARACETAMOL = /Paracetamol in (Dolo 650 and Crocin Advance 500|Crocin Advance 500 and Dolo 650)/;
const STATINS = /two statins|two cholesterol/i;

async function withSulfa(): Promise<CareVaultServices> {
  const s = createMockServicesV2({ delayMs: 0, fail: () => null });
  await s.routine.add(IDS.ramesh, {
    productName: 'Sulfamethoxazole 800 mg', ingredients: [{ name: 'sulfamethoxazole', strength: 800, unit: 'mg' }],
    form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, twice a day',
  }, { status: 'taking', source: 'caregiver_reported', documentId: null });
  return s;
}

function renderAt(path: string, services: CareVaultServices) {
  render(<App services={services} router={createMemoryRouter(routes, { initialEntries: [path] })} />);
}
const sharePath = (link: ShareLink) => { const u = new URL(link.url); return `${u.pathname}${u.hash}`; };

/** The page's text once the allergy conflict has appeared (it fails here when the page drops it). */
async function pageText(): Promise<string> {
  await waitFor(() => expect(document.body.textContent).toContain(ALLERGY), { timeout: 8000 });
  return document.body.textContent ?? '';
}

/** All three findings are shown, and the allergy conflict before the other two. */
function expectAllThree(text: string) {
  expect(text).toContain(ALLERGY);
  expect(text).toMatch(PARACETAMOL);
  expect(text).toMatch(STATINS);
  const allergyAt = text.indexOf(ALLERGY);
  expect(allergyAt).toBeLessThan(text.search(PARACETAMOL));
  expect(allergyAt).toBeLessThan(text.search(STATINS));
}

let s: CareVaultServices;
let snapshot: PassportSnapshot;
let print: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  print = vi.spyOn(window, 'print').mockImplementation(() => {});
  s = await withSulfa();
  snapshot = await s.passport.snapshot(IDS.ramesh, 'share');
});
afterEach(() => {
  print.mockRestore();
  localStorage.removeItem('cv.profileId');
});

describe('the same safety findings in every output', () => {
  it.each([
    ['Home', '/'],
    ['Passport', '/passport'],
    ['Possible conflicts', '/passport/conflicts'],
    ['the visit brief', '/passport/visit-brief'],
    ['the second-opinion package', '/passport/second-opinion'],
    ['the handover note', '/passport/handoff'],
  ])('%s shows all three findings, the allergy conflict first', async (_name, path) => {
    renderAt(path, s);
    expectAllThree(await pageText());
  });

  it('the print view and the saved snapshot show all three, from the frozen passport', async () => {
    renderAt(`/passport/print/${snapshot.id}`, s);
    expectAllThree(await pageText());
  });

  it('a saved snapshot shows all three', async () => {
    renderAt(`/passport/snapshots/${snapshot.id}`, s);
    expectAllThree(await pageText());
  });

  it('the shared page shows all three', async () => {
    const link = await s.sharing.create(snapshot.id, 2);
    renderAt(sharePath(link), s);
    expectAllThree(await pageText());
  });

  it('the share payload freezes all three, the allergy conflict first, and the share preview lists them', () => {
    const findings = snapshot.passport.findings ?? [];
    expect(findings[0]).toMatchObject({ kind: 'allergy', title: ALLERGY });
    expect(findings.map((f) => f.title).join(' | ')).toMatch(PARACETAMOL);
    expect(findings.map((f) => f.title).join(' | ')).toMatch(STATINS);
    const preview = sharedContents(snapshot.passport).map((c) => `${c.label}: ${c.value}`).join('\n');
    expectAllThree(preview);
  });

  it('the emergency card shows the allergy conflict in full and counts the other findings', async () => {
    renderAt('/passport/emergency', s);
    const text = await pageText();
    expect(text).toContain('Sulfamethoxazole 800 mg contains sulfamethoxazole, one of the sulfa medicines. Recorded allergy: Sulfa drugs: rash.');
    expect(text).toMatch(/2 other safety findings/);
  });

  it('the emergency card in other languages shows the allergy conflict in full and counts the other findings', async () => {
    renderAt('/passport/emergency/languages', s);
    const text = await pageText();
    expect(text).toContain('Sulfamethoxazole 800 mg contains sulfamethoxazole, one of the sulfa medicines. Recorded allergy: Sulfa drugs: rash.');
    const conflict = document.querySelector('[data-row="allergyConflict"]');
    expect(conflict).toHaveTextContent('Medicines and a recorded allergy');
    expect(document.querySelector('[data-row="otherFindings"] dd')).toHaveTextContent(/^2$/);
    // Right under the allergies, before the contact and the medicines.
    const rows = [...document.querySelectorAll('[data-row]')].map((r) => r.getAttribute('data-row'));
    expect(rows.indexOf('allergyConflict')).toBe(rows.indexOf('allergies') + 1);
  });

  it('the visit brief shows the allergies near the top', async () => {
    renderAt('/passport/visit-brief', s);
    const text = await pageText();
    expect(text).toContain('Sulfa drugs: rash');
    expect(text.indexOf('Sulfa drugs: rash')).toBeLessThan(text.indexOf('Medicines'));
  });
});
