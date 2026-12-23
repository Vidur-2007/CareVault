import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

const D = IDS.documents;
const M = IDS.medicines;
const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });

function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });

beforeEach(() => {
  localStorage.removeItem(`cv.conflictsSeen.${IDS.ramesh}`);
});
afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

describe('Compare prescriptions', () => {
  it('compares a prescription with the same doctor’s previous one by default, and with any other', async () => {
    const s = make();
    const router = renderAt(`/records/${D.raoLatest}/compare`, s);
    expect(await h1('Compare prescriptions')).toBeInTheDocument();
    expect(document.title).toBe('Compare prescriptions · CareVault');
    const section = await screen.findByRole('region', { name: 'Dr. Kavita Rao, 5 Aug 2026 → Dr. Kavita Rao, 28 Oct 2026' });
    expect(within(section).getAllByRole('row').slice(1).map((r) => within(r).getByText(/^(Changed|Added|No longer listed|Same)$/).textContent))
      .toEqual(['Changed', 'Added', 'No longer listed', 'Same', 'Same'].slice(0, within(section).getAllByRole('row').length - 1));
    expect(section).toHaveTextContent(/Amlodipine 5 mg.*Amlodipine 10 mg.*Changed.*Strength: 5 mg → 10 mg/);
    expect(section).toHaveTextContent(/Rosuvastatin 10 mg.*Added/);
    // Another prescription can be chosen; the choice is kept in the address.
    await userEvent.selectOptions(screen.getByLabelText('Compare with'), D.menon);
    await waitFor(() => expect(router.state.location.search).toBe(`?with=${D.menon}`));
    expect(await screen.findByRole('region', { name: 'Dr. Suresh Menon, 14 Jul 2026 → Dr. Kavita Rao, 28 Oct 2026' })).toHaveTextContent(/Metformin 500 mg.*No longer listed/);
  });

  it('is linked from the prescription’s page', async () => {
    renderAt(`/records/${D.raoLatest}`, make());
    expect(await screen.findByRole('link', { name: 'Compare with the previous prescription' })).toHaveAttribute('href', `/records/${D.raoLatest}/compare`);
  });
});

describe('Medical journey', () => {
  it('lists everything by month, newest first, with undated records apart, and filters by kind', async () => {
    renderAt('/passport/journey', make());
    expect(await h1('Medical journey')).toBeInTheDocument();
    const november = await screen.findByRole('region', { name: 'November 2026' });
    expect(within(november).getByRole('link', { name: /Visit with Dr\. Kavita Rao/ })).toHaveAttribute('href', '/passport/visit-brief');
    expect(within(november).getByRole('link', { name: /Lipid profile/ })).toHaveAttribute('href', `/records/${D.lipidProfile}`);
    const april = screen.getByRole('region', { name: 'April 2026' });
    expect(april).toHaveTextContent('Results from a paper report');
    const undated = screen.getByRole('region', { name: 'Date not known' });
    expect(undated).toHaveTextContent(/HbA1c report.*no date on the document; added 12 Nov 2026 from email/);

    await userEvent.click(screen.getByRole('button', { name: 'Records' }));
    expect(screen.getByRole('button', { name: 'Records' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('link', { name: /Lipid profile/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Date not known' })).toBeNull();
    expect(screen.getByRole('region', { name: 'April 2026' })).toHaveTextContent('Results from a paper report');
  });
});

describe('Possible conflicts', () => {
  it('shows every safety finding Home shows, finds no disagreeing records in the sample, and says what it does not check', async () => {
    renderAt('/passport/conflicts', make());
    expect(await screen.findByRole('heading', { name: 'No records that disagree' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No possible conflicts found' })).toBeNull();
    expect(screen.getByText(/two different results for the same test on the same day/)).toBeInTheDocument();
    // The paracetamol duplicate Home shows in red, with its daily total.
    const findings = screen.getByRole('list', { name: 'Safety findings' });
    const duplicate = within(findings).getByRole('article', { name: /^Paracetamol in .*Dolo 650/ });
    expect(duplicate).toHaveTextContent('3,450 mg a day');
    // The two statins: a medicine caution with its source and the advice to ask the pharmacist.
    const statins = within(findings).getByRole('article', { name: 'Atorvastatin 10 mg and Rosuvastatin 10 mg: two statins' });
    expect(statins).toHaveTextContent('Same kind of medicine');
    expect(statins).toHaveTextContent('(WHO ATC C10AA)');
    expect(statins).toHaveTextContent('Ask your pharmacist');
    expect(within(statins).getByRole('link', { name: 'WHO ATC classification' })).toHaveAttribute('href', 'https://atcddd.fhi.no/atc_ddd_index/');
    expect(within(statins).getByRole('link', { name: 'Open Rosuvastatin 10 mg' })).toHaveAttribute('href', `/passport/medicines/${M.rosuvastatin10}`);
    expect(screen.getByText(/Most interactions are not checked\./)).toBeInTheDocument();
    const notChecked = screen.getByRole('region', { name: 'Not checked here' });
    expect(notChecked).toHaveTextContent('interactions other than the short list');
    expect(notChecked).toHaveTextContent('whether a dose or a daily total is too high');
  });

  it('lists a high-risk pair with the FDA label as its source', async () => {
    const s = make();
    const taking = { status: 'taking' as const, source: 'caregiver_reported' as const, documentId: null };
    await s.routine.add(IDS.ramesh, { productName: 'Warf 5', ingredients: [{ name: 'warfarin', strength: 5, unit: 'mg' }], form: 'tablet', dosesPerDay: 1, instruction: '1 tablet, night' }, taking);
    await s.routine.add(IDS.ramesh, { productName: 'Brufen 400', ingredients: [{ name: 'ibuprofen', strength: 400, unit: 'mg' }], form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, twice a day' }, taking);
    renderAt('/passport/conflicts', s);
    const card = await screen.findByRole('article', { name: 'Warf 5 with Brufen 400' });
    expect(card).toHaveTextContent('Medicines taken together');
    expect(card).toHaveTextContent('raise the risk of bleeding');
    expect(within(card).getByRole('link', { name: 'US FDA label for warfarin (section 7.3)' }).getAttribute('href')).toMatch(/^https:\/\/dailymed\.nlm\.nih\.gov\//);
    // Ramesh is 71: ibuprofen also gets the caution for older adults.
    expect(await screen.findByRole('article', { name: 'Brufen 400: a caution for people over 65' })).toHaveTextContent('2023 AGS Beers Criteria, Table 2');
  });

  it('lists a medicine that falls under a recorded allergy', async () => {
    const s = make();
    await s.routine.add(IDS.ramesh, { productName: 'Septran DS', ingredients: [{ name: 'sulfamethoxazole', strength: 800, unit: 'mg' }, { name: 'trimethoprim', strength: 160, unit: 'mg' }], form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, twice a day' },
      { status: 'taking', source: 'caregiver_reported', documentId: null });
    renderAt('/passport/conflicts', s);
    const card = await screen.findByRole('article', { name: 'Septran DS and a recorded allergy' });
    expect(card).toHaveTextContent('Septran DS contains sulfamethoxazole, one of the sulfa medicines.');
    expect(card).toHaveTextContent('Sulfa drugs');
  });

  it('shows both sources of a conflict, and "Looked at" is remembered and can be undone', async () => {
    const s = make();
    await s.labs.add(IDS.ramesh, null, { analyte: 'LDL cholesterol', value: 121, unit: 'mg/dL', takenOn: '2026-11-12' });
    renderAt('/passport/conflicts', s);
    const card = await screen.findByRole('article', { name: 'Two different LDL cholesterol results on 12 Nov 2026' });
    expect(card).toHaveTextContent('112 mg/dL and 121 mg/dL are both recorded.');
    expect(within(within(card).getByRole('list', { name: 'Sources' })).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual([`/records/${D.lipidProfile}#results`, '/passport/results']);
    await userEvent.click(within(card).getByRole('button', { name: 'Looked at: Two different LDL cholesterol results on 12 Nov 2026' }));
    expect(screen.getByText('Every possible conflict has been looked at.')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(`cv.conflictsSeen.${IDS.ramesh}`)!)).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Show again: Two different LDL cholesterol results on 12 Nov 2026' }));
    expect(screen.getByRole('article', { name: 'Two different LDL cholesterol results on 12 Nov 2026' })).toBeInTheDocument();
  });
});

describe('Second-opinion package', () => {
  it('gathers the essentials, medicines, results and prescriptions, with the reports chosen and their originals', async () => {
    const s = make();
    const file = vi.spyOn(s.documents, 'file');
    const created = vi.fn(() => 'blob:x');
    const revoked = vi.fn();
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoked });
    renderAt('/passport/second-opinion', s);
    expect(await screen.findByRole('region', { name: 'Essentials' })).toHaveTextContent('AllergiesSulfa drugs: rash');
    const pack = screen.getByRole('article', { name: 'Second-opinion package' });
    expect(within(pack).getByRole('region', { name: 'Medicines now' })).toHaveTextContent('Telmisartan 40 mg: 1 tablet, morning · Dr. Kavita Rao');
    expect(within(pack).getByRole('region', { name: 'Test results' })).toHaveTextContent('HbA1c: 7.9 (14 Oct 2025), 7.6 (10 Feb 2026), 7.3 (5 Jun 2026) %');
    expect(within(pack).getByRole('region', { name: 'Prescriptions' })).toHaveTextContent(/28 Oct 2026 · Dr\. Kavita Rao/);
    const reports = within(pack).getByRole('region', { name: 'Reports included' });
    expect(reports).toHaveTextContent('Lipid profile, Lab report, 12 Nov 2026, Lakeside Diagnostics');

    await userEvent.click(screen.getByRole('checkbox', { name: 'Lipid profile, 12 Nov 2026' }));
    expect(reports).not.toHaveTextContent('Lipid profile');
    await userEvent.type(screen.getByLabelText('Your question for the doctor (optional)'), 'Is the dose of Telmisartan right for him?');
    expect(within(pack).getByRole('region', { name: 'Question for the doctor' })).toHaveTextContent('Is the dose of Telmisartan right for him?');

    await userEvent.click(screen.getByRole('button', { name: 'Download the original of ECG report' }));
    await waitFor(() => expect(file).toHaveBeenCalledWith(D.ecg));
    await waitFor(() => expect(created).toHaveBeenCalled());
  });
});

describe('Glossary and own-baseline', () => {
  it('the glossary is searchable, and a record lists the terms found on it', async () => {
    const router = renderAt('/records/glossary', make());
    expect(await h1('Glossary')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Find a term' }), 'three times');
    expect(screen.getByRole('term')).toHaveTextContent('TDS');
    expect(screen.getByRole('definition')).toHaveTextContent('Three times a day.');
    await router.navigate(`/records/${D.lipidProfile}`);
    await h1('Lipid profile');
    expect(await screen.findByText('Terms on this record (1)')).toBeInTheDocument();
  });

  it('a result is compared with the patient’s own earlier results', async () => {
    renderAt('/passport/results', make());
    const hba1c = await screen.findByRole('article', { name: 'HbA1c' });
    expect(hba1c).toHaveTextContent('Compared with 2 earlier results (average 7.75 %, from 7.6 to 7.9): 0.45 % lower, 2.1 times their usual spread.');
    expect(screen.getByRole('article', { name: 'LDL cholesterol' })).toHaveTextContent('Too few earlier results to compare with (2 are needed).');
  });
});
