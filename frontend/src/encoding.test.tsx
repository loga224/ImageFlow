import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ErrorState, ListView, Skeleton } from './ui';
import { ApiError } from './api';

afterEach(cleanup);

// every source file as raw text (Vite feature; works in Vitest and type-checks with vite/client)
const SOURCES = import.meta.glob(['./**/*.{ts,tsx,css}', '!./encoding.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

// Regression: ui.tsx was once double-encoded (UTF-8 read as Windows-1252), showing "Â·" and "â€¦" in the UI.
describe('text encoding', () => {
  it('renders typographic characters correctly', () => {
    render(<ListView rows={[{ n: 'A' }]} cols={[{ h: 'N', cell: (r: { n: string }) => r.n }]} card={(r) => r.n} empty={null} total={3} page={0} pages={1} onPage={() => {}} />);
    expect(screen.getAllByText('3 results · page 1 of 1').length).toBeGreaterThan(0);
    cleanup();
    render(<Skeleton />);
    expect(screen.getByText('Loading…')).toBeTruthy();
    cleanup();
    render(<ErrorState error={new ApiError(500, 'x', 'boom')} />);
    expect(screen.getByText('Couldn’t load this')).toBeTruthy();
  });

  it('no source file contains double-encoded (mojibake) text', () => {
    const bad = /Ã[\u0080-¿]|Â[\u0080-¿·§°]|â€|â‰|â†/;
    expect(Object.keys(SOURCES).length).toBeGreaterThan(10);   // the scan is not vacuous
    expect(Object.entries(SOURCES).filter(([, text]) => bad.test(text)).map(([f]) => f)).toEqual([]);
  });
});
