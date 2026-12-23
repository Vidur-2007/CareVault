import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('FHIR export', () => {
  it("Settings saves the open profile's FHIR R4 file, made on the device, and says what is in it", async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL ??= () => 'blob:x';
    URL.revokeObjectURL ??= () => {};
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blobs.push(b as Blob);
      return 'blob:fhir';
    });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const router = createMemoryRouter(routes, { initialEntries: ['/settings#fhir-export'] });
    render(<App services={createMockServicesV2({ delayMs: 0, fail: () => null })} router={router} />);
    const section = await screen.findByRole('region', { name: 'Export as FHIR' });
    expect(within(section).getByText(/not encrypted, unlike the backup/)).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: "Save Ramesh Iyer's FHIR file" }));

    await waitFor(() => expect(names).toEqual(['carevault-ramesh-iyer-2026-11-14.fhir.json']));
    expect(blobs[0].type).toBe('application/fhir+json');
    const bundle = JSON.parse(await blobs[0].text());
    expect(bundle).toMatchObject({ resourceType: 'Bundle', type: 'collection' });
    const types = new Set(bundle.entry.map((e: { resource: { resourceType: string } }) => e.resource.resourceType));
    expect([...types].sort()).toEqual(['AllergyIntolerance', 'Condition', 'MedicationStatement', 'Observation', 'Patient']);
    expect(within(section).getByRole('status')).toHaveTextContent(/In the file: \d+ medicines, 1 allergy entry, 2 conditions and \d+ lab results\. 1 result is not in it yet/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
