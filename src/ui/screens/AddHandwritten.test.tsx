// A handwritten prescription, on the mock: the photo is cropped and covered on the device and only
// the image shown is sent; unreadable values are blanks; close matches are offered, never applied;
// a reader that is down falls back to the device and to typing beside the photo; and the shared
// safety check runs on the lines before they are saved.
import '../test/configureTesting';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { ServiceError } from '../../contract/types';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { preparePhoto } from '../lib/photoPrep';

// jsdom has no canvas: the image is "prepared" by a stand-in that records what it was asked to do.
const PREPARED = new Blob([new Uint8Array([9, 9, 9])], { type: 'image/jpeg' });
vi.mock('../lib/photoPrep', async (original) => ({
  ...(await original<typeof import('../lib/photoPrep')>()),
  canPreparePhoto: () => true,
  preparePhoto: vi.fn(async () => PREPARED),
}));

const photo = (name: string) => new File([new Uint8Array([1, 2, 3])], name, { type: 'image/jpeg' });
const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });

function renderAdd(services: CareVaultServices = createMockServicesV2({ delayMs: 0, fail: () => null })) {
  const router = createMemoryRouter(routes, { initialEntries: ['/records/add'] });
  render(<App services={services} router={router} />);
  return { services, router };
}

async function choose(file: File) {
  await userEvent.upload(await screen.findByLabelText('Choose a photo or PDF'), file);
}

/** From the photo to the image sent: one box added, the image shown, agreed and sent. */
async function prepareAndSend() {
  expect(await screen.findByRole('heading', { name: 'This photo is hard to read on the device. Send a covered copy to the cloud reader?' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send this page' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send this image' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Add a box' }));
  await userEvent.click(screen.getByRole('button', { name: 'Show the image that will be sent' }));
  expect(await screen.findByRole('img', { name: 'The exact image that will be sent' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Send this image' })).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox', { name: /I agree to send this image/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Send this image' }));
}

afterEach(() => {
  localStorage.removeItem('cv.profileId');
  vi.mocked(preparePhoto).mockClear();
});

describe('a handwritten prescription', () => {
  it('sends only the prepared image, after it was shown and agreed to; a change takes the agreement back', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const read = vi.spyOn(services.reading, 'read');
    const warm = vi.spyOn(services.reading, 'warm');
    renderAdd(services);
    await choose(photo('handwritten-rx.jpg'));
    expect(await screen.findByRole('heading', { name: /Send a covered copy/ })).toBeInTheDocument();
    expect(warm).toHaveBeenCalled();
    expect(read.mock.calls.map((c) => c[1])).toEqual([{ allowCloud: false }]);

    // Shown, agreed, then changed: the image is gone and so is the agreement.
    await userEvent.click(screen.getByRole('button', { name: 'Show the image that will be sent' }));
    await userEvent.click(await screen.findByRole('checkbox', { name: /I agree to send this image/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Add a box' }));
    expect(screen.queryByRole('img', { name: 'The exact image that will be sent' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send this image' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove box 1' }));

    await prepareAndSend();
    expect(await h1('The details')).toBeInTheDocument();
    expect(read.mock.calls.map((c) => c[1])).toEqual([{ allowCloud: false }, { allowCloud: true, cloudImage: PREPARED }]);
    const [sentFrom, crop, covers] = vi.mocked(preparePhoto).mock.calls.at(-1)!;
    expect(sentFrom).toBeInstanceOf(Blob);
    expect(crop).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(covers).toHaveLength(1);
  });

  it('shows what could not be read as a blank, offers close matches without applying them', async () => {
    renderAdd();
    await choose(photo('handwritten-rx.jpg'));
    await prepareAndSend();
    expect(await h1('The details')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Doctor'), IDS.prescribers.rao);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await h1('Check the values')).toBeInTheDocument();

    // Pantoprazole "4O mg": the strength could not be read, so it is a blank, not a guess.
    const panto = screen.getByRole('article', { name: /^Pantoprazole/ });
    expect(within(panto).getAllByText('Could not read').length).toBeGreaterThan(0);
    expect(within(panto).getByText(/Check the decimal point/)).toBeInTheDocument();
    expect(within(panto).getByText(/Check mg against mcg/)).toBeInTheDocument();

    // Amlodipin: a close match is offered; choosing it only fills the box.
    const amlo = screen.getByRole('article', { name: /^Amlodipin/ });
    const name = within(amlo).getByRole('group', { name: 'Name' });
    expect(within(name).getByText(/not in this device’s medicine list/)).toBeInTheDocument();
    expect(within(name).getByText(/Handwritten medicine names can look alike/)).toBeInTheDocument();
    await userEvent.click(within(name).getByRole('button', { name: 'Put Amlodipine 5 mg in the box to check' }));
    expect(within(name).getByRole('textbox')).toHaveValue('Amlodipine 5 mg');
    expect(within(name).getByText('Amlodipin 5 mg')).toBeInTheDocument(); // not applied yet
    await userEvent.click(within(name).getByRole('button', { name: 'Use this' }));
    expect(within(screen.getByRole('article', { name: /^Amlodipine 5 mg/ })).getAllByText('Amlodipine 5 mg').length).toBeGreaterThan(0);
  });

  it('when the reader is down, says so and offers what the device read and typing beside the photo', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const real = services.reading.read.bind(services.reading);
    const read = vi.spyOn(services.reading, 'read').mockImplementation(async (id, opts) => {
      if (opts.allowCloud) throw new ServiceError('network', 'The handwriting reader has used up its free allowance for now.', undefined, 'budget');
      return real(id, opts);
    });
    renderAdd(services);
    await choose(photo('handwritten-rx.jpg'));
    await prepareAndSend();
    expect(await h1('The cloud reader could not read it')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The handwriting reader has used up its free allowance for now.');
    expect(screen.getByRole('button', { name: 'Send the same image again' })).toBeInTheDocument();

    // What the device read: nothing of the handwriting, so it is the details with nothing filled in.
    await userEvent.click(screen.getByRole('button', { name: 'Use what this device read' }));
    expect(await h1('The details')).toBeInTheDocument();
    expect(read.mock.calls.at(-1)![1]).toEqual({ allowCloud: false, deviceOnly: true });
  });

  it('typing beside the photo: the medicines typed go through the safety check before they are saved', async () => {
    renderAdd();
    await choose(photo('handwritten-rx.jpg'));
    expect(await screen.findByRole('heading', { name: /Send a covered copy/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Type the values beside the photo' }));
    expect(await h1('The details')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Type of record'), 'prescription');
    await userEvent.selectOptions(screen.getByLabelText('Doctor'), IDS.prescribers.rao);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await h1('Type the medicines')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue with 0 medicines' })).toBeDisabled();
    expect(screen.queryByLabelText(/Why it was prescribed/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Medicine name/), 'Septran DS');
    await userEvent.click(screen.getByRole('button', { name: 'Add this medicine' }));
    expect(screen.getByRole('list', { name: 'Medicines typed' })).toHaveTextContent('Septran DS');
    await userEvent.click(screen.getByRole('button', { name: 'Continue with 1 medicine' }));

    expect(await h1('Save the prescription')).toBeInTheDocument();
    const findings = await screen.findByRole('list', { name: 'Safety check on these medicines' });
    expect(within(findings).getAllByRole('listitem')[0]).toHaveTextContent(/Sulfa/i);
  });
});
