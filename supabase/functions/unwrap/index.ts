import { createGameHandler } from './handler.mjs';
import { schoolIdentity } from './auth.mjs';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const boardEmail = Deno.env.get('UNWRAP_FULL_BOARD_EMAIL')?.trim().toLowerCase();
const siteOrigin = 'https://www.tpstime.com';
const serverHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };

async function data(path: string, params: Record<string, string>, body?: object) {
  if (!url || !serviceKey) throw new Error('Unwrap setup incomplete');
  const endpoint = new URL(`/rest/v1/${path}`, url);
  endpoint.search = new URLSearchParams(params).toString();
  const response = await fetch(endpoint, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...serverHeaders, 'Accept-Profile': 'api', 'Content-Profile': 'api',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('Unwrap database unavailable');
  return await response.json();
}

const handle = createGameHandler({
  root: '/unwrap',
  origins: [siteOrigin],
  async authenticate(token: string) {
    if (!url || !serviceKey) throw new Error('Unwrap setup incomplete');
    const response = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if ([400, 401, 403, 404].includes(response.status)) return null;
    if (!response.ok) throw new Error('Auth unavailable');
    const identity = schoolIdentity(await response.json());
    if (!identity) return { denied: true };
    const [users, memberships] = await Promise.all([
      data('app_users', { select: 'email', user_id: `eq.${identity.id}`, is_active: 'eq.true', limit: '1' }),
      data('school_memberships', {
        select: 'schools!inner(name)', 'schools.name': 'eq.Trinity Prep',
        user_id: `eq.${identity.id}`, status: 'eq.active', limit: '1',
      }),
    ]);
    if (users[0]?.email !== identity.email || !memberships.length) return { denied: true };
    return { id: identity.id, firstName: identity.firstName, fullBoard: identity.email === boardEmail };
  },
  rpc: (args: object) => data('rpc/unwrap_game', {}, args),
  async image(key: string) {
    const response = await fetch(`${url}/storage/v1/object/authenticated/unwrap-clues/${encodeURIComponent(key)}`, {
      headers: serverHeaders, signal: AbortSignal.timeout(7000),
    });
    if (!response.ok || !response.body) throw new Error('Clue unavailable');
    return response.body;
  },
});

Deno.serve((request) => {
  const target = new URL(request.url);
  // The hosted router strips /functions/v1; also accept the exact CLI gateway prefix.
  if (target.pathname.startsWith('/functions/v1/unwrap/')) {
    target.pathname = target.pathname.slice('/functions/v1'.length);
    return handle(new Request(target, request));
  }
  return handle(request);
});
