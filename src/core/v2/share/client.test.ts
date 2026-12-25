// The v2 share client against a faked server: every status it can meet.
import { describe, expect, it } from 'vitest';
import type { Passport as PassportV1 } from '../../../contract/v1Data';
import type { PassportSnapshot, ServiceError } from '../../../contract/types';
import { encryptJson } from '../../share/crypto';
import { failedOnServer, tooMany, unreachable } from '../http';
import { downloadSnapshot, MESSAGES, revokeLink, uploadSnapshot, wrapV1Passport } from './client';

// The API server always answers with JSON.
const reply = (status: number, body: unknown = {}) => (async () => Response.json(body, { status })) as unknown as typeof fetch;
const fail = (promise: Promise<unknown>) => promise.then(() => null, (e: ServiceError) => [e.code, e.message]);
const snapshot = { id: 's', profileId: 'p', createdAt: '2026-11-14T10:00:00Z', reason: 'share', revision: 1, passport: {} } as unknown as PassportSnapshot;

describe('upload', () => {
  it('maps each failure to a caregiver message', async () => {
    expect(await fail(uploadSnapshot(snapshot, 'x', reply(503)))).toEqual(['not_configured', MESSAGES.notConfigured]);
    expect(await fail(uploadSnapshot(snapshot, 'x', reply(413)))).toEqual(['unknown', MESSAGES.tooLarge]);
    expect(await fail(uploadSnapshot(snapshot, 'x', reply(500)))).toEqual(['network', failedOnServer('sharing').message]);
    expect(await fail(uploadSnapshot(snapshot, 'x', reply(201, { id: '' })))).toEqual(['unknown', MESSAGES.unreadable]);
  });

  it('keeps the requested expiry when the server does not say', async () => {
    expect(await uploadSnapshot(snapshot, '2026-11-15T00:00:00Z', reply(201, { id: 'i', revokeToken: 't' }))).toMatchObject({ id: 'i', expiresAt: '2026-11-15T00:00:00Z' });
  });
});

describe('download', () => {
  it('maps each failure to a caregiver message', async () => {
    expect(await fail(downloadSnapshot('i', 'k', reply(410, {})))).toEqual(['expired', MESSAGES.expired]);
    expect(await fail(downloadSnapshot('i', 'k', async () => new Response('not json', { status: 410 })))).toEqual(['expired', MESSAGES.expired]);
    expect(await fail(downloadSnapshot('i', 'k', reply(503)))).toEqual(['not_configured', MESSAGES.notConfigured]);
    expect(await fail(downloadSnapshot('i', 'k', reply(500)))).toEqual(['network', failedOnServer('sharing').message]);
    expect(await fail(downloadSnapshot('i', 'k', reply(200, { ciphertext: '' })))).toEqual(['unknown', MESSAGES.unreadable]);
  });

  it('opens a v2 payload', async () => {
    const real: PassportSnapshot = wrapV1Passport({
      patientName: 'A', patientAge: null, preparedBy: 'A', preparedOn: '2026-01-01', visitAt: null, prescriberName: null, prescriberSpecialty: null,
      currentMedicines: [], changesSince: null, changes: [], flags: [], documents: [], questions: [],
    }, 'x');
    const { key, ...sealed } = await encryptJson({ v: 2, snapshot: { ...real, profileId: 'p', reason: 'print', revision: 3 } });
    expect(await downloadSnapshot('i', key, reply(200, sealed))).toMatchObject({ profileId: 'p', reason: 'print', revision: 3 });
  });

  it('opens a visit share with results printed as a limit, and an older one whose results have no qualifier', async () => {
    const real = { ...wrapV1Passport({
      patientName: 'A', patientAge: null, preparedBy: 'A', preparedOn: '2026-01-01', visitAt: null, prescriberName: null, prescriberSpecialty: null,
      currentMedicines: [], changesSince: null, changes: [], flags: [], documents: [], questions: [],
    }, 'x'), profileId: 'p', reason: 'share' as const, revision: 1 };
    const result = { analyte: 'T3', analyteKey: 't3', value: 8, unit: 'ng/mL', referenceText: '0.60 - 1.81', referenceLow: 0.6, referenceHigh: 1.81, takenOn: '2026-11-12', corrected: false };
    const report = (results: object[]) => ({ documentId: 'd', title: 'Thyroid', kind: 'lab_report', clinicalDate: '2026-11-12', by: null, results, uncheckedResults: 0, medicines: [] });
    const open = async (results: object[]) => {
      const { key, ...sealed } = await encryptJson({ v: 3, snapshot: real, reports: [report(results)] });
      return (await downloadSnapshot('i', key, reply(200, sealed))).reports![0].results[0];
    };
    expect((await open([{ ...result, qualifier: '>' }])).qualifier).toBe('>');
    expect((await open([result])).qualifier).toBeUndefined();
    await expect(open([{ ...result, qualifier: '=' }])).rejects.toBeTruthy();
  });
});

describe('revoke', () => {
  it('a link the server no longer has is already revoked; other failures are reported', async () => {
    await expect(revokeLink('i', 't', reply(404))).resolves.toBeUndefined();
    await expect(revokeLink('i', 't', reply(200))).resolves.toBeUndefined();
    expect(await fail(revokeLink('i', 't', reply(503)))).toEqual(['not_configured', MESSAGES.notConfigured]);
    expect(await fail(revokeLink('i', 't', reply(403)))).toEqual(['network', failedOnServer('sharing').message]);
  });

  it('the share store refusing is said as such: the server answered, so it is not the connection', async () => {
    const refused = (async () => new Response(JSON.stringify({ error: 'x', reason: 'store_refused' }), { status: 500, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    expect(await fail(revokeLink('i', 't', refused))).toEqual(['network', MESSAGES.storeRefused]);
    expect(MESSAGES.storeRefused).not.toMatch(/internet|connection/i);
  });
});

describe('what went wrong', () => {
  const down = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
  const proxy502 = (async () => new Response('', { status: 502 })) as unknown as typeof fetch;

  it('the API server not running: the request fails, or the proxy answers without JSON', async () => {
    expect(await fail(uploadSnapshot(snapshot, 'x', down))).toEqual(['network', unreachable().message]);
    expect(await fail(downloadSnapshot('i', 'k', proxy502))).toEqual(['network', unreachable().message]);
    expect(await fail(revokeLink('i', 't', proxy502))).toEqual(['network', unreachable().message]);
  });

  it('in development the message says how to start it; otherwise it asks to check the connection', () => {
    expect(unreachable(true).message).toMatch(/API server is not running.*npm run dev:server/);
    expect(unreachable(false).message).toMatch(/could not reach its server/);
    expect(unreachable(false).message).not.toMatch(/npm/);
  });

  it('too many requests, and a failure on the server, each say so', async () => {
    expect(await fail(uploadSnapshot(snapshot, 'x', reply(429)))).toEqual(['network', tooMany('sharing').message]);
    expect(await fail(downloadSnapshot('i', 'k', reply(502)))).toEqual(['network', failedOnServer('sharing').message]);
    expect(tooMany('sharing').message).not.toEqual(failedOnServer('sharing').message);
  });
});

describe('a v1 passport as a snapshot', () => {
  it('with no visit, no doctor, no date of changes and an undated document', () => {
    const v1: PassportV1 = {
      patientName: 'A', patientAge: null, preparedBy: 'A', preparedOn: '2026-01-01', visitAt: '2026-02-01T10:00:00Z', prescriberName: null, prescriberSpecialty: null,
      currentMedicines: [], changesSince: null, changes: [{ kind: 'changed', text: 'X' }], flags: [], documents: [{ title: 'Old scan', documentDate: '' }], questions: [],
    };
    const wrapped = wrapV1Passport(v1, 'link');
    expect(wrapped.passport.visit).toEqual({ at: '2026-02-01T10:00:00Z', prescriberName: '', specialty: '' });
    expect(wrapped.passport.recentChanges).toEqual([{ kind: 'changed', text: 'X', on: '2026-01-01' }]);
    expect(wrapped.passport.documents[0].clinicalDate).toBeNull();
    expect(wrapWithoutVisit().passport.visit).toBeNull();
  });
});

function wrapWithoutVisit() {
  return wrapV1Passport({
    patientName: 'A', patientAge: null, preparedBy: 'A', preparedOn: '2026-01-01', visitAt: null, prescriberName: null, prescriberSpecialty: null,
    currentMedicines: [], changesSince: null, changes: [], flags: [], documents: [], questions: [],
  }, 'x');
}
