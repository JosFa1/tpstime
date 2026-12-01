const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

// CRA loads this in its development server only; it is never imported by the app.
module.exports = (app) => {
  if (process.env.NODE_ENV !== 'development' || process.env.REACT_APP_PREVIEW_DEMO !== 'true') return;
  const root = '/api/unwrap-demo';
  let handler;
  app.use(async (req, res, next) => {
    if (!req.path.startsWith(root + '/') && req.path !== root) return next();
    const host = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/u.test(req.headers.host || '');
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (!host || !local) return res.sendStatus(403);

    try {
      handler ??= import(pathToFileURL(join(__dirname, '../scripts/unwrap/demo.mjs')).href)
        .then((module) => module.createDemoHandler(root));
      const handle = await handler;
      const hasBody = req.method === 'POST';
      const request = new Request(new URL(req.originalUrl, `http://${req.headers.host}`), {
        method: req.method, headers: req.headers, body: hasBody ? req : undefined,
        ...(hasBody ? { duplex: 'half' } : {}),
      });
      const response = await handle(request);
      // Override CRA's permissive development CORS header for this API.
      res.removeHeader('Access-Control-Allow-Origin');
      for (const [key, value] of response.headers) res.setHeader(key, value);
      return res.status(response.status).end(Buffer.from(await response.arrayBuffer()));
    } catch {
      handler = undefined;
      return res.status(503).set('Cache-Control', 'private, no-store').json({ error: 'unavailable' });
    }
  });
};
