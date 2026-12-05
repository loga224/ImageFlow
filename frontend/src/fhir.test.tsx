import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CopyButton, FhirSheet, fhirGet } from './fhir';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('FHIR helpers', () => {
  it('pretty-prints FHIR JSON and keeps OperationOutcome errors readable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"resourceType":"OperationOutcome","issue":[{"severity":"error","code":"not-found","diagnostics":"Resource Patient/x is not known"}]}', { status: 404 }));
    const r = await fhirGet('Patient/x');
    expect(r.status).toBe(404);
    expect(r.json.resourceType).toBe('OperationOutcome');
    expect(r.text).toContain('\n  "resourceType"');
    expect((globalThis.fetch as any).mock.calls[0][0]).toBe('/fhir/Patient/x');
  });

  it('copies JSON to the clipboard and confirms', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: write } });
    render(<CopyButton text='{"a":1}' />);
    fireEvent.click(screen.getByText('Copy JSON'));
    await waitFor(() => expect(screen.getByText('Copied')).toBeTruthy());
    expect(write).toHaveBeenCalledWith('{"a":1}');
  });

  it('FhirSheet shows the resource and the HTTP error for denied resources', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"resourceType":"OperationOutcome","issue":[{"severity":"error","code":"not-found","diagnostics":"Resource ImagingStudy/s1 is not known"}]}', { status: 404 }));
    render(<FhirSheet path="ImagingStudy/s1" onClose={() => {}} />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('HTTP 404'));
    expect(screen.getByLabelText('FHIR ImagingStudy JSON').textContent).toContain('OperationOutcome');
  });
});
