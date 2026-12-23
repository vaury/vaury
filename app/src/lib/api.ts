import { API } from './config.ts';

const KEY = 'p9.session';
type Session = { token: string; address: string; expires: number };
export const getSession = (): Session | null => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null;
    return s && s.expires > Date.now() ? s : null;
  } catch { return null; }
};
export const setSession = (s: Session | null) => (s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY));

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const s = getSession();
  if (s && opts.auth !== false) headers.authorization = `Session ${s.token}`;
  let r: Response;
  try {
    r = await fetch(API + path, { method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'), headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  } catch {
    throw new Error('Cannot reach the gateway right now. Try again in a minute.');
  }
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (r.status === 401 && s) setSession(null);
  if (!r.ok) throw new Error(data?.error ?? `Request failed (${r.status}).`);
  return data as T;
}
