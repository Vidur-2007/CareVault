import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import type { AttentionItem, RoutineMedicine } from '../../contract/types';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { isIosTab } from '../lib/device';
import { formatDate, formatWeekdayDate } from '../lib/format';
import { deviceToday } from '../lib/today';
import { markGmailConnected } from '../lib/gmailSession';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import v1MockBackup from '../mock/v2/fixtures/v1-mock-backup.json';
import { attentionAction, backupDue, historyDate, HOME_KINDS, homeItems, medicinesOn } from './home/homeText';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });

function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}

const rows = () => within(screen.getByRole('list', { name: 'PDF attachments' })).getAllByRole('listitem');
const row = (fileName: string) => rows().find((r) => r.textContent?.includes(fileName))!;

afterEach(() => {
  localStorage.removeItem('cv.profileId');
  markGmailConnected(false);
});

// ---------- Gmail import (4.10) ----------

describe('Gmail import', () => {
  it('lists one row per PDF attachment: two attachments of one email are separate rows, imported separately', async () => {
    const s = make();
    const before = (await s.documents.list(IDS.ramesh)).length;
    renderAt('/records/add?from=gmail', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Connect Gmail' }));
    await waitFor(() => expect(rows()).toHaveLength(3));

    const candidates = await s.gmail.findCandidates(IDS.ramesh);
    const sameEmail = candidates.filter((c) => c.subject === 'Your reports are ready');
    expect(sameEmail).toHaveLength(2);
    expect(new Set(sameEmail.map((c) => c.messageId)).size).toBe(1);
    for (const c of sameEmail) {
      const r = row(c.attachmentName);
      expect(within(r).getByRole('checkbox', { name: new RegExp(c.attachmentName) })).toBeChecked();
      expect(r).toHaveTextContent(`Your reports are ready · ${c.from} · received 13 Nov 2026`);
    }

    // Import the two attachments of that email only.
    await userEvent.click(within(row('chest-xray-2026-11-02.pdf')).getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 reports' }));
    // Each joins the add flow at step 2, one after the other.
    expect(await screen.findByRole('heading', { level: 1, name: 'The details' })).toBeInTheDocument();
    const added = (await s.documents.list(IDS.ramesh)).filter((d) => d.source === 'email' && d.id !== IDS.documents.hba1c);
    expect((await s.documents.list(IDS.ramesh)).length).toBe(before + 2);
    expect(added.map((d) => d.title).sort()).toEqual(['Complete blood count', 'Kidney function test']);
  });

  it('"Already imported" is per profile', async () => {
    const s = make();
    const [kidney] = (await s.gmail.connect(), await s.gmail.findCandidates(IDS.ramesh));
    await s.gmail.importAttachment(IDS.ramesh, kidney.messageId, kidney.attachmentId);

    renderAt('/records/add?from=gmail', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Connect Gmail' }));
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(row(kidney.attachmentName)).toHaveTextContent('Already imported');
    expect(within(row(kidney.attachmentName)).getByRole('checkbox')).not.toBeChecked();
    expect(row('cbc-2026-11-13.pdf')).not.toHaveTextContent('Already imported');
    expect(screen.getByRole('button', { name: 'Import 2 reports' })).toBeInTheDocument();

    // For Lakshmi the same attachment has not been imported.
    expect((await s.gmail.findCandidates(IDS.lakshmi)).every((c) => !c.alreadyImported)).toBe(true);
  });
});

// ---------- Home (4.2) ----------

const fake = (kind: string, title: string, documentId: string | null = null): AttentionItem =>
  ({ id: `${kind}:${title}`, kind, title, body: `${title} body`, documentId, medicineIds: [] }) as AttentionItem;

describe('Home', () => {
  const card = () => screen.findByRole('region', { name: "Today's medicines" });

  it("shows, in order: today's medicines, Add a record and From Gmail, Needs attention, and the history folded", async () => {
    const s = make();
    renderAt('/', s);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ramesh Iyer' })).toBeInTheDocument();
    expect(document.title).toBe('Home · CareVault');

    // The passport card: the name and today's medicines only, by time, on the device's date.
    const today = await card();
    expect(today).toHaveAccessibleDescription(formatWeekdayDate(deviceToday()));
    const byTime = await within(today).findByLabelText('Today, by time');
    const afterBreakfast = within(byTime).getByText('After breakfast').closest('div')!;
    expect(afterBreakfast).toHaveTextContent('Amlodipine 10 mg');
    expect(within(afterBreakfast).getByRole('link', { name: /Amlodipine 10 mg/ })).toHaveAttribute('href', `/passport/medicines/${IDS.medicines.amlodipine10}`);
    // The two packs have no confirmed times: a small "Time not set" group.
    const unset = within(today).getByRole('group', { name: 'Time not set' });
    expect(within(unset).getByRole('link', { name: /Dolo 650/ })).toHaveAttribute('href', `/passport/medicines/${IDS.medicines.dolo650}#when`);
    expect(within(unset).getByRole('link', { name: /Crocin Advance 500/ })).toBeInTheDocument();
    // Not confirmed, so not given today.
    expect(today).not.toHaveTextContent('Atorvastatin');
    expect(today).not.toHaveTextContent(/Blood group|Allergies/);
    expect(within(today).getByRole('link', { name: 'Open full passport' })).toHaveAttribute('href', '/passport');

    // One row of two buttons, and no search box.
    expect(screen.getByRole('link', { name: 'Add a record' })).toHaveAttribute('href', '/records/add');
    expect(screen.getByRole('link', { name: 'From Gmail' })).toHaveAttribute('href', '/records/add?from=gmail');
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('list', { name: 'How it works' })).toBeNull();

    // The order down the page.
    const attention = await screen.findByRole('region', { name: 'Needs attention' });
    const history = document.getElementById('history') as HTMLDetailsElement;
    const order = [today, screen.getByRole('link', { name: 'Add a record' }), attention, history];
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // History: folded, the newest records, one badge each and the date as text.
    expect(history.open).toBe(false);
    const newest = [...(await s.documents.list(IDS.ramesh))].sort((a, b) => b.addedAt.localeCompare(a.addedAt)).slice(0, 5);
    const list = await within(history).findByRole('list', { name: 'Recent records' });
    const cards = within(list).getAllByRole('article');
    expect(cards.map((c) => within(c).getByRole('heading').textContent)).toEqual(newest.map((d) => d.title));
    cards.forEach((c, i) => {
      expect(c).toHaveTextContent(newest[i].clinicalDate ? formatDate(newest[i].clinicalDate!) : 'Date not known');
      expect(c).not.toHaveTextContent('Not added yet');
    });
    expect(within(history).getByRole('link', { name: 'All records' })).toHaveAttribute('href', '/records');

    // The sample profiles never ask for a backup.
    expect(screen.queryByText(/only on this device/)).toBeNull();
  });

  it('a new profile: no medicines yet, the two buttons, and three records later a backup line', async () => {
    const s = make();
    const p = await s.profiles.create({ name: 'Meera Nair', relation: 'Myself', birthYear: null, caregiverName: '', caregiverRelation: '', emergencyContact: null });
    localStorage.setItem('cv.profileId', p.id);
    renderAt('/', s);
    expect(await within(await card()).findByText('No medicines listed yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a record' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();

    const doc = { addedAt: '2026-11-20T10:00:00Z' };
    expect(backupDue([doc, doc], null)).toBe(0);
    expect(backupDue([doc, doc, doc], null)).toBe(3);
    expect(backupDue([doc, doc, doc], '2026-11-21T10:00:00Z')).toBe(0);
  });

  it('"Needs attention": one line and one action each, for the four kinds, use not confirmed and prescriptions not settled', async () => {
    const s = make();
    const real = await s.attention.list(IDS.ramesh);
    expect(real.map((a) => a.kind)).toEqual(['possible_duplicate_ingredient']);
    vi.spyOn(s.attention, 'list').mockResolvedValue([
      fake('unverified_fields', 'Check one value in Cardiology prescription', 'doc-1'),
      fake('confirm_medicine', 'Is he still taking Atorvastatin 10 mg?'),
      fake('unassigned_import', 'Chest X-ray may be for someone else', 'doc-2'),
      ...real,
      fake('new_document', 'New report from email'),
    ]);
    const line = { label: 'Aspirin', reason: 'strength unclear', documentId: IDS.documents.raoLatest, documentTitle: 'Cardiology prescription', documentDate: '2026-11-13' };
    const live = s.passport.live.bind(s.passport);
    s.passport.live = async (id) => ({ ...(await live(id)), unresolved: [line] });
    renderAt('/', s);
    const list = await screen.findByRole('list', { name: 'Needs attention' });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(5));
    const lines = within(list).getAllByRole('listitem');
    expect(lines.map((l) => l.firstElementChild!.textContent)).toEqual([
      'Check one value in Cardiology prescription', 'Chest X-ray may be for someone else', real[0].title,
      'Atorvastatin 10 mg: use not confirmed', 'On a prescription, not settled: Aspirin · strength unclear',
    ]);
    for (const l of lines) expect(within(l).queryAllByRole('link').length + within(l).queryAllByRole('button').length).toBe(1);
    expect(within(lines[0]).getByRole('link', { name: 'Check the values' })).toHaveAttribute('href', '/records/doc-1/verify');
    expect(within(lines[1]).getByRole('button', { name: 'Choose whose record this is' })).toBeInTheDocument();
    expect(within(lines[4]).getByRole('link', { name: /^Open the prescription/ })).toHaveAttribute('href', `/records/${line.documentId}`);
    // The long duplicate banner is now one line; its details open from it.
    expect(screen.queryByTestId('duplicate-total')).toBeNull();
    await userEvent.click(within(lines[2]).getByRole('button', { name: 'Review the products' }));
    const dialog = await screen.findByRole('dialog', { name: 'Possible duplicate ingredients' });
    const dup = within(dialog).getByRole('article', { name: 'Paracetamol in two medicines' });
    expect(within(dup).getByTestId('duplicate-total')).toHaveTextContent('3,450 mg a day');
    expect(within(dup).getByText('1,950 mg + 1,500 mg of paracetamol')).toBeInTheDocument();
    expect(screen.queryByText(/New report from email/)).toBeNull();
  });

  it('answers a medicine whose use is not confirmed: Stopped, or Still taking', async () => {
    const s = make();
    renderAt('/', s);
    const list = await screen.findByRole('list', { name: 'Needs attention' });
    await userEvent.click(await within(list).findByRole('button', { name: 'Answer for Atorvastatin 10 mg' }));
    const dialog = await screen.findByRole('dialog', { name: 'Is Atorvastatin 10 mg still taken?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stopped' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await s.routine.get(IDS.medicines.atorvastatin10)).status).toBe('stopped');
    await waitFor(() => expect(screen.queryByText('Atorvastatin 10 mg: use not confirmed')).toBeNull());
  });

  it('"Still taking" puts it on today\'s medicines', async () => {
    const s = make();
    renderAt('/', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Answer for Atorvastatin 10 mg' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Still taking' }));
    await waitFor(async () => expect((await s.routine.get(IDS.medicines.atorvastatin10)).status).toBe('taking'));
    await waitFor(async () => expect(await card()).toHaveTextContent('Atorvastatin 10 mg'));
  });

  it('settles earlier (v1) medicines in one batch from Needs attention', async () => {
    const services = createMockServicesV2({ delayMs: 0, seeded: false, fail: () => null });
    await services.backup.import(new Blob([JSON.stringify(v1MockBackup)], { type: 'application/json' }), 'correct horse');
    const [profile] = await services.profiles.list();
    const pending = (await services.routine.list(profile.id)).filter((m) => m.legacyReviewPending);
    expect(pending.length).toBeGreaterThan(1);
    expect((await services.attention.list(profile.id)).map((a) => a.kind)).toContain('legacy_routine_review');
    localStorage.setItem('cv.profileId', profile.id);
    renderAt('/', services);

    const list = await screen.findByRole('list', { name: 'Needs attention' });
    // Earlier medicines are one line, not one line each.
    for (const m of pending) expect(within(list).queryByText(`${m.productName}: use not confirmed`)).toBeNull();
    await userEvent.click(within(list).getByRole('button', { name: /^Choose the medicines/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Medicines from the earlier version' });
    const keep = pending[0];
    await userEvent.click(within(dialog).getByRole('checkbox', { name: new RegExp(`^${keep.productName}`) }));
    await userEvent.click(within(dialog).getByRole('button', { name: `Save: 1 still taken, ${pending.length - 1} stopped` }));
    expect(await screen.findByText('The earlier medicines are settled')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const after = await services.routine.list(profile.id);
    expect(after.filter((m) => m.legacyReviewPending)).toEqual([]);
    expect(after.find((m) => m.id === keep.id)?.status).toBe('taking');
  });

  it('the duplicate details give no total when how often one is taken is not known', async () => {
    const s = make();
    await s.routine.update(IDS.medicines.dolo650, { dosesPerDay: null, instruction: '' });
    renderAt('/', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Review the products' }));
    const dup = within(await screen.findByRole('dialog')).getByRole('article', { name: 'Paracetamol in two medicines' });
    expect(within(dup).getByText('Possible duplicate ingredient')).toBeInTheDocument();
    expect(within(dup).queryByTestId('duplicate-total')).toBeNull();
    expect(within(dup).getByText('Dolo 650: how often not entered')).toBeInTheDocument();
    expect(within(dup).getByText('Crocin Advance 500: 1,500 mg a day as entered')).toBeInTheDocument();
    expect(within(dup).getByText('These medicines may contain the same active ingredient. Please verify them with a pharmacist or prescriber.')).toBeInTheDocument();
  });

  it('no "Needs attention" when nothing needs an answer (no "everything is done" banner)', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    renderAt('/', make());
    expect(await screen.findByRole('heading', { level: 1, name: 'Lakshmi Iyer' })).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Recent records' });
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
    expect(screen.queryByText(/all done|nothing needs|up to date/i)).toBeNull();
  });

  it('an email import for someone else: Choose whose record this is', async () => {
    const s = make();
    await s.gmail.connect();
    const xray = (await s.gmail.findCandidates(IDS.ramesh)).find((c) => c.attachmentName.startsWith('chest-xray'))!;
    const { record } = await s.gmail.importAttachment(IDS.ramesh, xray.messageId, xray.attachmentId);
    expect((await s.attention.list(IDS.ramesh)).map((a) => a.kind)).toContain('unassigned_import');

    renderAt('/', s);
    const section = await screen.findByRole('region', { name: 'Needs attention' });
    await userEvent.click(within(section).getByRole('button', { name: 'Choose whose record this is' }));
    const dialog = await screen.findByRole('dialog', { name: 'Whose record is this?' });
    await userEvent.click(within(dialog).getByRole('radio', { name: /Lakshmi Iyer/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: "It is Lakshmi's record" }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await s.documents.get(record.id)).profileId).toBe(IDS.lakshmi);
    await waitFor(() => expect(screen.queryByText(/may be for someone else/)).toBeNull());
  });

  it('helpers: the four kinds and their actions, and a day of medicines', () => {
    expect(HOME_KINDS).toEqual(['unverified_fields', 'unassigned_import', 'possible_duplicate_ingredient', 'legacy_routine_review']);
    expect(homeItems([fake('confirm_medicine', 'x'), fake('legacy_routine_review', 'y')]).map((i) => i.kind)).toEqual(['legacy_routine_review']);
    expect(attentionAction(fake('legacy_routine_review', 'y'), { relation: 'Mother' })).toEqual({ label: 'Choose the medicines she still takes', dialog: 'legacy' });
    expect(attentionAction(fake('legacy_routine_review', 'y'), { relation: 'Myself' }).label).toBe('Choose the medicines I still take');
    expect(attentionAction(fake('possible_duplicate_ingredient', 'z'), { relation: 'Myself' })).toEqual({ label: 'Review the products', dialog: 'duplicates' });

    const med = (id: string, schedule: RoutineMedicine['schedule']) => ({ id, productName: id, schedule }) as RoutineMedicine;
    const daily = med('daily', { slots: ['after_breakfast', 'bedtime'], days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], asNeeded: false, confirmed: true });
    const mondays = med('mondays', { slots: ['after_breakfast'], days: ['mon'], asNeeded: false, confirmed: true });
    const sos = med('sos', { slots: [], days: [], asNeeded: true, confirmed: true });
    const guess = med('guess', { slots: ['bedtime'], days: ['mon'], asNeeded: false, confirmed: false });
    const none = med('none', null);
    const monday = medicinesOn([daily, mondays, sos, guess, none], '2026-12-14');
    expect(monday.slots.map((x) => [x.slot, x.medicines.map((m) => m.id)])).toEqual([['after_breakfast', ['daily', 'mondays']], ['bedtime', ['daily']]]);
    expect(monday.asNeeded.map((m) => m.id)).toEqual(['sos']);
    expect(monday.unset.map((m) => m.id)).toEqual(['guess', 'none']);
    expect(medicinesOn([daily, mondays], '2026-12-15').slots.map((x) => x.medicines.map((m) => m.id))).toEqual([['daily'], ['daily']]);
    expect(historyDate({ clinicalDate: null }, formatDate)).toBe('Date not known');
    expect(historyDate({ clinicalDate: '2026-11-13' }, formatDate)).toBe('13 Nov 2026');
  });
});

// ---------- Settings (4.13) ----------

describe('Settings', () => {
  it('older share links come from sharing.listUnowned and can be revoked', async () => {
    const s = make();
    const unowned = await s.sharing.listUnowned();
    expect(unowned).toHaveLength(1);
    expect(unowned[0]).toMatchObject({ profileId: null, snapshotId: null, revoked: false });
    // They are never one profile's links.
    expect((await s.sharing.list(IDS.ramesh)).some((l) => l.id === unowned[0].id)).toBe(false);

    renderAt('/settings', s);
    const section = await screen.findByRole('region', { name: 'Older share links' });
    const list = await within(section).findByRole('list', { name: 'Older share links' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    await userEvent.click(within(list).getByRole('button', { name: /^Turn off the earlier passport link/ }));
    expect(await within(section).findByText('No older links are open.')).toBeInTheDocument();
    expect((await s.sharing.listUnowned())[0].revoked).toBe(true);
  });

  it('edits a profile and its emergency contact, adds a doctor, and switches profile', async () => {
    const s = make();
    renderAt('/settings', s);
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(document.title).toBe('Settings · CareVault');

    await userEvent.click(screen.getByRole('button', { name: 'Edit Ramesh Iyer' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit the profile' });
    const contact = within(sheet).getByLabelText('Emergency contact (optional)');
    expect(contact).toHaveValue('Anjali Iyer, +91 90000 00000');
    await userEvent.clear(contact);
    await userEvent.type(contact, 'Anjali Iyer, +91 90000 22222');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save the changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await s.profiles.list()).find((p) => p.id === IDS.ramesh)?.emergencyContact).toBe('Anjali Iyer, +91 90000 22222');
    expect(await screen.findByText('Emergency contact: Anjali Iyer, +91 90000 22222 · Blood group: B+')).toBeInTheDocument();

    const doctors = screen.getByRole('region', { name: 'Doctors of Ramesh Iyer' });
    expect(within(doctors).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Dr. Kavita Rao, Cardiology', 'Dr. Suresh Menon, Diabetology']);
    await userEvent.click(within(doctors).getByRole('button', { name: 'Add the doctor' }));
    expect(within(doctors).getByLabelText("Doctor's name")).toHaveAccessibleDescription(/Please type the doctor's name/);
    await userEvent.type(within(doctors).getByLabelText("Doctor's name"), 'Dr. Priya Shah');
    await userEvent.type(within(doctors).getByLabelText('Specialty (optional)'), 'Nephrology');
    await userEvent.click(within(doctors).getByRole('button', { name: 'Add the doctor' }));
    await waitFor(() => expect(within(doctors).getAllByRole('listitem')).toHaveLength(3));
    expect((await s.profiles.prescribers(IDS.ramesh)).map((d) => d.name)).toContain('Dr. Priya Shah');

    await userEvent.click(screen.getByRole('button', { name: 'Switch to Lakshmi Iyer' }));
    expect(await screen.findByRole('region', { name: 'Doctors of Lakshmi Iyer' })).toBeInTheDocument();
  });

  it('cloud reading, the assistant with its own switch, Gmail for this session, backup, and sample data', async () => {
    const s = make();
    const connect = vi.spyOn(s.gmail, 'connect');
    const load = vi.spyOn(s.profiles, 'loadSampleProfile');
    const router = renderAt('/settings', s);
    await screen.findByRole('heading', { level: 1, name: 'Settings' });

    const toggle = await screen.findByRole('switch', { name: /Send hard-to-read pages without asking/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect((await s.settings.get()).cloudReadingAllowed).toBe(true);

    // Agreeing to cloud reading does not let Ask send records: that has its own switch.
    const assistant = screen.getByRole('switch', { name: /Let Ask send records to the AI model/ });
    expect(assistant).toHaveAttribute('aria-checked', 'false');
    expect((await s.settings.get()).assistantAllowed).toBe(false);
    await userEvent.click(assistant);
    await waitFor(() => expect(assistant).toHaveAttribute('aria-checked', 'true'));
    expect((await s.settings.get()).assistantAllowed).toBe(true);
    expect(screen.getByRole('region', { name: 'About CareVault' })).toHaveTextContent('the Ask assistant');

    await userEvent.click(screen.getByRole('button', { name: 'Connect Gmail for this session' }));
    expect(connect).toHaveBeenCalledTimes(1);
    const gmail = screen.getByRole('region', { name: 'Gmail' });
    expect(await within(gmail).findByText(/Gmail connected for this session/)).toBeInTheDocument();

    const backup = screen.getByRole('region', { name: 'Backup' });
    expect(within(backup).getByRole('button', { name: 'Save backup file' })).toBeInTheDocument();
    expect(within(backup).getByRole('button', { name: 'Restore backup' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Load the sample profiles' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));

    await userEvent.click(within(gmail).getByRole('link', { name: 'Check for new reports' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/records/add'));
    expect(await screen.findByRole('button', { name: 'Connect Gmail' })).toBeInTheDocument();
  });

  it('shows when the last backup was made, and opens at it from Home', async () => {
    const s = make();
    URL.createObjectURL ??= () => 'blob:x';
    URL.revokeObjectURL ??= () => {};
    renderAt('/settings#backup', s);
    const backup = await screen.findByRole('region', { name: 'Backup' });
    expect(backup).toHaveAttribute('id', 'backup');
    expect(await within(backup).findByText('No backup yet.')).toBeInTheDocument();
    await userEvent.type(within(backup).getByLabelText('Passphrase'), 'a long phrase');
    await userEvent.type(within(backup).getByLabelText('Passphrase again'), 'a long phrase');
    await userEvent.click(within(backup).getByRole('button', { name: 'Save backup file' }));
    expect(await within(backup).findByText(/^Last backup: /)).toBeInTheDocument();
  });

  it('asks the browser to keep the records and shows the answer', async () => {
    renderAt('/settings', make());
    const device = await screen.findByRole('region', { name: 'This device' });
    expect(await within(device).findByText(/may clear the records/)).toBeInTheDocument();
    await userEvent.click(within(device).getByRole('button', { name: 'Ask the browser to keep them' }));
    expect(await within(device).findByText(/keeps the records when space runs low/)).toBeInTheDocument();
  });

  it('deletes one person after asking, then asks whose records to open', async () => {
    const s = make();
    const router = renderAt('/settings', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Ramesh Iyer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Ramesh Iyer?' });
    expect(within(dialog).getByRole('button', { name: 'Keep' })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect((await s.profiles.list()).map((p) => p.name)).toContain('Ramesh Iyer');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Delete Ramesh Iyer' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete Ramesh Iyer' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/profiles'));
    expect((await s.profiles.list()).map((p) => p.name)).toEqual(['Lakshmi Iyer']);
  });

  it('links that cannot be turned off stop the deletion until the user decides', async () => {
    let offline = false;
    const s = createMockServicesV2({ delayMs: 0, fail: () => (offline ? 'sharing' : null) });
    await s.sharing.create((await s.passport.snapshot(IDS.ramesh, 'share')).id, 8);
    offline = true;
    const router = renderAt('/settings', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete everything' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete everything' }));
    const dialog = await screen.findByRole('dialog', { name: 'The share links are still on' });
    expect(await s.profiles.list()).toHaveLength(2);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete and leave the links' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'));
    expect(await s.profiles.list()).toEqual([]);
  });

  it('saves and removes the cloud reading access code', async () => {
    const s = make();
    renderAt('/settings', s);
    const cloud = await screen.findByRole('region', { name: 'Cloud reading' });
    await userEvent.type(await within(cloud).findByLabelText('Access code'), 'a-long-test-code');
    await userEvent.click(within(cloud).getByRole('button', { name: 'Save the code' }));
    await waitFor(async () => expect((await s.settings.get()).cloudCodeSaved).toBe(true));
    await userEvent.click(await within(cloud).findByRole('button', { name: 'Remove the code' }));
    await waitFor(async () => expect((await s.settings.get()).cloudCodeSaved).toBe(false));
  });

  it('helpers: the iPhone advice shows in a browser tab only', () => {
    const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)', maxTouchPoints: 5 };
    expect(isIosTab(iphone)).toBe(true);
    expect(isIosTab({ ...iphone, standalone: true })).toBe(false);
    expect(isIosTab({ userAgent: 'Mozilla/5.0 (Macintosh)', maxTouchPoints: 5 })).toBe(true);
    expect(isIosTab({ userAgent: 'Mozilla/5.0 (Macintosh)', maxTouchPoints: 0 })).toBe(false);
  });
});
