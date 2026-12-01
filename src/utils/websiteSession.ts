export const SUPABASE_URL = 'https://bbeswtssigkglspkleyc.supabase.co';
// Public by design; only used to renew and revoke a signed-in session.
export const PUBLISHABLE_KEY = 'sb_publishable_gsu7MkBFYTqUGYzXvgdkow_yUT6P9Dy';

export const websiteSession = () => ({
  access: localStorage.getItem('accessToken'),
  refresh: localStorage.getItem('refreshToken'),
  email: localStorage.getItem('userEmail'),
});

let renewal: { token: string; promise: Promise<boolean> } | null = null;

export async function renewWebsiteSession(previous: ReturnType<typeof websiteSession>, signal: AbortSignal) {
  const assertCurrent = (original: boolean) => {
    const current = websiteSession();
    if (signal.aborted || current.email !== previous.email || (original && current.refresh !== previous.refresh)) {
      throw new DOMException('Obsolete session request', 'AbortError');
    }
    return current;
  };
  const current = assertCurrent(false);
  if (current.access && current.access !== previous.access && current.refresh !== previous.refresh) {
    // Another request may have refreshed the same verified account while this one received its 401.
    if (!current.email) throw new DOMException('Obsolete session request', 'AbortError');
    return true;
  }
  assertCurrent(true);
  const token = previous.refresh;
  if (!token) return false;
  if (renewal?.token !== token) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    const promise = (async () => {
      const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: token }),
        signal: controller.signal,
      });
      const session = response.ok ? await response.json() : null;
      const latest = websiteSession();
      if (latest.email !== previous.email || latest.refresh !== token) {
        throw new DOMException('Obsolete session request', 'AbortError');
      }
      if (typeof session?.access_token !== 'string' || typeof session?.refresh_token !== 'string') return false;
      localStorage.setItem('accessToken', session.access_token);
      localStorage.setItem('refreshToken', session.refresh_token);
      return true;
    })().finally(() => {
      window.clearTimeout(timeout);
      if (renewal?.token === token) renewal = null;
    });
    renewal = { token, promise };
  }
  const renewed = await renewal.promise;
  assertCurrent(!renewed);
  return renewed;
}
