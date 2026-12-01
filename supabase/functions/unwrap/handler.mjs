export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const methods = { current: 'GET', clue: 'GET', start: 'POST', privacy: 'POST', guess: 'POST' };
const statuses = { closed: 409, start: 409, stale: 409, rate: 429 };
export const normalizeGuess = (guess) => guess.toLowerCase().replace(/\s/gu, '');

async function readJSON(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(2048);
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.byteLength > bytes.length) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, size);
    size += value.byteLength;
  }
  try { return JSON.parse(new TextDecoder().decode(bytes.subarray(0, size))); }
  catch { return null; }
}

export function createGameHandler({ root, origins, authenticate, rpc, image }) {
  return async (request) => {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const headers = {
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin, Authorization',
    };
    const json = (data, status = 200, extra = {}) =>
      Response.json(data, { status, headers: { ...headers, ...extra } });
    if (origin && !origins.includes(origin)) return json({ error: 'forbidden' }, 403);
    if (origin) headers['Access-Control-Allow-Origin'] = origin;
    const action = url.pathname.startsWith(root + '/') ? url.pathname.slice(root.length + 1) : '';
    if (!Object.hasOwn(methods, action) || url.search) return json({ error: 'notFound' }, 404);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        ...headers, 'Access-Control-Allow-Methods': methods[action],
        'Access-Control-Allow-Headers': 'authorization, content-type',
        'Access-Control-Max-Age': '600',
      } });
    }
    if (request.method !== methods[action]) return json({ error: 'method' }, 405, { Allow: methods[action] });
    const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    if (!token) return json({ error: 'session' }, 401);

    try {
      const identity = await authenticate(token);
      if (!identity || identity.denied) return identity
        ? json({ error: 'school' }, 403) : json({ error: 'session' }, 401);
      const args = {
        p_user: identity.id, p_first_name: identity.firstName, p_full_board: identity.fullBoard,
        p_action: action, p_round: null, p_hidden: null, p_count: null, p_request: null, p_guess: null,
      };
      if (request.method === 'POST') {
        const data = await readJSON(request);
        if (!data || typeof data.round !== 'string' || !uuidPattern.test(data.round)) {
          return json({ error: 'invalid' }, 400);
        }
        args.p_round = data.round;
        if (action === 'privacy') {
          if (typeof data.hidden !== 'boolean') return json({ error: 'invalid' }, 400);
          args.p_hidden = data.hidden;
        }
        if (action === 'guess') {
          if (!Number.isInteger(data.count) || data.count < 0 || data.count > 2147483646 ||
              typeof data.requestId !== 'string' || !uuidPattern.test(data.requestId) ||
              typeof data.guess !== 'string' || data.guess.length > 80 || !normalizeGuess(data.guess)) {
            return json({ error: 'invalid' }, 400);
          }
          args.p_count = data.count;
          args.p_request = data.requestId;
          args.p_guess = normalizeGuess(data.guess);
        }
      }
      const state = await rpc(args);
      if (state.error) return json({ error: state.error }, statuses[state.error] ?? 500,
        state.error === 'rate' ? { 'Retry-After': '2' } : {});
      if (action !== 'clue') return json(state);
      if (typeof state.key !== 'string' || !/^[a-f0-9-]+\.png$/.test(state.key)) throw new Error('Invalid clue key');
      const bytes = await image(state.key);
      return new Response(bytes, { headers: { ...headers, 'Content-Type': 'image/png' } });
    } catch {
      return json({ error: 'unavailable' }, 503);
    }
  };
}
