// Same-origin API client: session cookie + CSRF header (X-XSRF-TOKEN echoed from the XSRF-TOKEN cookie).

export type Role = 'ADMIN' | 'TECHNICIAN' | 'RADIOLOGIST' | 'REFERRING_DOCTOR';
export interface Me { id: string; username: string; displayName: string; role: Role }
export interface Page<T> { items: T[]; page: number; size: number; totalItems: number; totalPages: number }

export class ApiError extends Error {
  status: number; code: string; fieldErrors: { field: string; message: string }[];
  constructor(status: number, code: string, message: string, fieldErrors: { field: string; message: string }[] = []) {
    super(message); this.status = status; this.code = code; this.fieldErrors = fieldErrors;
  }
}

function csrfToken(): string {
  const m = document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='));
  return m ? decodeURIComponent(m.split('=')[1]) : '';
}

let onUnauthenticated: (() => void) | null = null;
export function setUnauthenticatedHandler(fn: () => void) { onUnauthenticated = fn; }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  if (method !== 'GET' && !csrfToken()) await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  let res: Response;
  try {
    res = await fetch(path, {
      method, credentials: 'same-origin', signal: opts.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(method !== 'GET' ? { 'X-XSRF-TOKEN': csrfToken() } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'Cannot reach ImageFlow. Check that the application is running.');
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return null; } })() : null;
  if (!res.ok) {
    if (res.status === 401 && onUnauthenticated && !path.endsWith('/auth/login')) onUnauthenticated();
    throw new ApiError(res.status, data?.code ?? 'error', data?.detail ?? `Request failed (${res.status})`, data?.errors ?? []);
  }
  return data as T;
}

export const fmtDate = (s?: string | null) => (s ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(s)) : '—');
export const fmtDateTime = (s?: string | null) =>
  s ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(s)) : '—';
export function rel(s?: string | null): string {
  if (!s) return '—';
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
export function age(dob?: string | null): string {
  if (!dob) return '';
  const d = new Date(dob), n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--;
  return `${a} y`;
}
export const personName = (fam?: string | null, giv?: string | null) => (fam ? `${fam.toUpperCase()}, ${giv ?? ''}` : '—');
export const dicomName = (pn?: string | null) => (pn ? pn.replace('^', ', ') : '—');
export const ROLE_LABEL: Record<Role, string> = { ADMIN: 'Administrator', TECHNICIAN: 'Radiology technician', RADIOLOGIST: 'Radiologist', REFERRING_DOCTOR: 'Referring doctor' };
