import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Badge, ListView, ReasonBadge, Sheet, StudyBadge } from './ui';
import { api, ApiError, age, dicomName } from './api';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('status language', () => {
  it('a study is only "Available" when matched and verified complete', () => {
    render(<StudyBadge s={{ identityState: 'MATCHED', completenessState: 'VERIFIED_COMPLETE' }} />);
    expect(screen.getByText('Available')).toBeTruthy();
  });
  it('identity problems take precedence over completeness', () => {
    render(<StudyBadge s={{ identityState: 'UNMATCHED', completenessState: 'VERIFIED_COMPLETE' }} />);
    expect(screen.getByText('Unmatched')).toBeTruthy();
    expect(screen.queryByText('Available')).toBeNull();
  });
  it('maps reason codes to plain language', () => {
    render(<ReasonBadge reason="MISSING_ISSUER" />);
    expect(screen.getByText('Missing issuer')).toBeTruthy();
  });
  it('unknown statuses are shown verbatim, not hidden', () => {
    render(<Badge status="SOMETHING_NEW" />);
    expect(screen.getByText('SOMETHING_NEW')).toBeTruthy();
  });
});

describe('ListView', () => {
  const cols = [{ h: 'Name', cell: (r: { n: string }) => r.n }];
  it('renders the empty state when there are no rows', () => {
    render(<ListView rows={[]} cols={cols} card={(r) => r.n} empty={<p>nothing here</p>} />);
    expect(screen.getByText('nothing here')).toBeTruthy();
  });
  it('renders both table rows and mobile cards from the same data, and row click fires', () => {
    const onRow = vi.fn();
    render(<ListView rows={[{ n: 'A' }]} cols={cols} card={(r) => <span>card {r.n}</span>} onRow={onRow} empty={null} />);
    expect(screen.getByText('card A')).toBeTruthy();
    fireEvent.click(screen.getByText('A'));
    expect(onRow).toHaveBeenCalledWith({ n: 'A' });
  });
});

describe('overlay focus management', () => {
  it('keeps focus inside an open sheet when the parent re-renders (inline onClose)', async () => {
    function Parent() {
      const [n, setN] = useState(0);
      return <>
        <button id="opener">open</button>
        <span data-testid="n">{n}</span>
        <Sheet open title="T" onClose={() => setN(-1)} footer={<button className="btn btn-primary" onClick={() => setN((x) => x + 1)}>Tick</button>}>
          <input aria-label="field" /><button aria-label="later">later control</button>
        </Sheet>
      </>;
    }
    render(<Parent />);
    await waitFor(() => expect((document.activeElement as HTMLElement)?.getAttribute('aria-label')).toBe('field'));
    (screen.getByLabelText('later') as HTMLButtonElement).focus();   // user tabbed further inside the sheet
    fireEvent.click(screen.getByText('Tick'));                      // parent re-renders -> new inline onClose
    (screen.getByLabelText('later') as HTMLButtonElement).focus();
    await new Promise((r) => setTimeout(r, 80));
    expect((document.activeElement as HTMLElement)?.getAttribute('aria-label')).toBe('later');   // focus was not stolen
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('n').textContent).toBe('-1');   // the latest onClose is used
  });
});

describe('api client', () => {
  it('sends the CSRF header on writes and maps ProblemDetail errors', async () => {
    document.cookie = 'XSRF-TOKEN=tok123';
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ code: 'duplicate-identifier', detail: 'Identifier exists', errors: [] }), { status: 409 }));
    await expect(api('/api/v1/patients', { method: 'POST', body: {} })).rejects.toMatchObject({ status: 409, code: 'duplicate-identifier', message: 'Identifier exists' });
    const init = f.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('tok123');
  });
  it('reports a network failure clearly', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('failed'));
    const e = await api('/x').catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(0);
  });
  it('formats DICOM names and ages', () => {
    expect(dicomName('DOE^JANE')).toBe('DOE, JANE');
    expect(age('2000-01-01')).toMatch(/^\d+ y$/);
  });
});
