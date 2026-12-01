import { renewWebsiteSession, SUPABASE_URL, websiteSession } from '../../utils/websiteSession';

export type RequestGame = (action: string, signal: AbortSignal, data?: object) => Promise<Response>;

export class GameError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function gameClient(base: string, access: string | null, renew = false): RequestGame {
  return async (action, signal, data) => {
    const previous = renew ? websiteSession() : null;
    if (renew && previous?.email !== access) throw new GameError('session');
    const token = previous ? previous.access : access;
    if (!token) throw new GameError('session');
    const send = (bearer: string) => fetch(`${base}/${action}`, {
      method: data ? 'POST' : 'GET', cache: 'no-store', credentials: 'omit',
      headers: { Authorization: `Bearer ${bearer}`, ...(data ? { 'Content-Type': 'application/json' } : {}) },
      body: data ? JSON.stringify(data) : undefined, signal,
    });
    let response = await send(token);
    if (response.status === 401 && previous && await renewWebsiteSession(previous, signal)) {
      const fresh = websiteSession().access;
      if (fresh) response = await send(fresh);
    }
    if (signal.aborted || (previous && (websiteSession().email !== previous.email || !websiteSession().access))) {
      throw new GameError('session');
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new GameError(response.status === 401 ? 'session' : response.status === 403 ? 'school' :
        typeof body?.error === 'string' ? body.error : 'unavailable');
    }
    return response;
  };
}

export const schoolGame = (email: string | null) => gameClient(`${SUPABASE_URL}/functions/v1/unwrap`, email, true);
