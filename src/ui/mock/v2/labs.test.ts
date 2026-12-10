// The mock's lab results behave as the core's (src/core/v2/labs.test.ts): same sample results,
// same reading of the shipped reports' lines, same rules for checks and typed results.
import { describe, expect, it } from 'vitest';
import { IDS } from '../../../contract/fixtures/sampleCase';
import { placeholderPdf } from '../placeholderPdf';
import { createMockServicesV2 } from './createMockServicesV2';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });
const pdf = (name: string) => new File([placeholderPdf([name])], name, { type: 'application/pdf' });
const line = (r: { takenOn: string | null; analyte: string; value: number; unit: string; status: string }) =>
  `${r.takenOn ?? 'undated'} ${r.analyte} ${r.value} ${r.unit} ${r.status}`;

describe('mock lab results', () => {
  it('lists the sample results as the core does', async () => {
    const s = make();
    const ramesh = await s.labs.list(IDS.ramesh);
    expect(ramesh).toHaveLength(11);
    expect(ramesh.slice(0, 4).map(line)).toEqual([
      '2026-11-12 HDL cholesterol 46 mg/dL checked',
      '2026-11-12 LDL cholesterol 112 mg/dL checked',
      '2026-11-12 Total cholesterol 186 mg/dL checked',
      '2026-11-12 Triglycerides 140 mg/dL checked',
    ]);
    expect(line(ramesh.at(-1)!)).toBe('undated HbA1c 7.1 % read');
    expect((await s.labs.list(IDS.lakshmi)).map((r) => r.analyteKey).sort()).toEqual(['free_t4', 'tsh', 'tsh']);
  });

  it('reads an uploaded lipid profile, keeps answers on a re-read, and deletes results with the report', async () => {
    const s = make();
    const { record } = await s.documents.add(IDS.ramesh, pdf('lipid-profile-2026-11-12.pdf'), { source: 'upload' });
    await s.documents.update(record.id, { clinicalDate: '2026-11-12' });
    const [hdl, ldl, total] = await s.labs.read(record.id);
    await s.labs.review([{ id: hdl.id, action: 'confirm' }, { id: ldl.id, action: 'correct', value: 113 }, { id: total.id, action: 'remove' }]);
    expect((await s.labs.read(record.id)).map(line)).toEqual([
      '2026-11-12 HDL cholesterol 46 mg/dL checked',
      '2026-11-12 LDL cholesterol 113 mg/dL corrected',
      '2026-11-12 Total cholesterol 186 mg/dL read',
      '2026-11-12 Triglycerides 140 mg/dL read',
    ]);
    await s.documents.remove(record.id);
    expect((await s.labs.list(IDS.ramesh)).some((r) => r.documentId === record.id)).toBe(false);
  });

  it('typed results need a date without a report, and a bad decision changes nothing', async () => {
    const s = make();
    await expect(s.labs.add(IDS.ramesh, null, { analyte: 'HbA1c', value: 7.4, unit: '%' })).rejects.toMatchObject({ code: 'unknown' });
    const typed = await s.labs.add(IDS.ramesh, null, { analyte: 'Hb A1c', value: 7.4, unit: '%', takenOn: '2026-09-01' });
    expect(typed).toMatchObject({ analyte: 'HbA1c', analyteKey: 'hba1c', status: 'checked', source: 'user' });
    const [email] = await s.labs.forDocument(IDS.documents.hba1c);
    await expect(s.labs.review([{ id: email.id, action: 'confirm' }, { id: email.id, action: 'correct' }])).rejects.toMatchObject({ code: 'unknown' });
    expect((await s.labs.forDocument(IDS.documents.hba1c))[0].status).toBe('read');
  });
});
