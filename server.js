const express = require('express');
const path = require('node:path');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const runner = require('./lib/runner');
const { privateAccess } = require('./lib/access');
const { renderVideo } = require('./lib/comparison/video');

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const validId = id => typeof id === 'string' && uuid.test(id);
const identity = req => validId(req.get('x-user-uuid')) ? req.get('x-user-uuid') : null;
const route = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const read = async (id, suffix = '') => JSON.parse(await fs.readFile(
  path.join(runner.reportDir, id + suffix + '.json'), 'utf8'));

function target(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function csv(row) {
  const { url, timestamp, isMobile, scores, metrics } = row;
  const fields = [url, timestamp, isMobile ? 'Mobile' : 'Desktop', scores.performance, scores.accessibility,
    scores.bestPractices, scores.seo, metrics.lcp, metrics.cls, metrics.tbt];
  return 'URL,Timestamp,Device,Performance,Accessibility,Best Practices,SEO,LCP,CLS,TBT\r\n' +
    fields.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(',') + '\r\n';
}

// Keep the compact waterfall data separate from the HAR interchange format.
function har(row, network) {
  const timed = network.entries.filter(e => Number.isFinite(e.timing.startTime) && Number.isFinite(e.timing.total));
  const entries = timed.map(e => ({
    startedDateTime: new Date(Date.parse(row.timestamp) + (e.timing.startTime || 0)).toISOString(),
    time: e.timing.total,
    request: { method: e.method || 'UNKNOWN', url: e.url, httpVersion: e.protocol || '', cookies: [], headers: [],
      queryString: [], headersSize: -1, bodySize: -1 },
    response: { status: e.status || 0, statusText: '', httpVersion: e.protocol || '', cookies: [],
      headers: [], content: { size: e.size.resourceSize, mimeType: e.mimeType || '' },
      redirectURL: '', headersSize: -1, bodySize: -1, _transferSize: e.size.transferSize },
    cache: {}, timings: { send: 0, wait: e.timing.total, receive: 0 },
    comment: 'Only total duration is available. HAR wait represents the full interval.'
  }));
  return { log: { version: '1.2', creator: { name: 'Pacevane', version: '1.0' }, entries,
    comment: (network.entries.length - timed.length) + ' requests without reliable timings omitted. Retest older reports. UNKNOWN means no unambiguous request method.' } };
}

function createApp({ run = runner.runTest, trace, env = process.env } = {}) {
  const app = express();
  app.disable('x-powered-by');
  const access = privateAccess(env);
  if (access) app.use(access);
  app.use(express.json());
  app.use(['/api','/reports'], (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  app.use('/assets/leaflet', express.static(path.join(__dirname, 'node_modules/leaflet/dist')));
  app.use('/assets', express.static(path.join(__dirname, 'assets')));
  app.get('/', (req,res) => res.sendFile(path.join(__dirname, 'index.html')));
  app.get(/^\/(?:index|vitals|images|compare|waterfall|traceroute)\.html$|^\/(?:common|views|main)\.js$|^\/styles\.css$/,
    (req,res) => res.sendFile(path.join(__dirname, req.path)));
  app.get('/reports/:file', (req,res) => {
    const { file } = req.params;
    if (!validId(file.split('.')[0]) || !/^[^.]+\.(?:html|(?:har\.|optimizations\.)?json)$/.test(file))
      return res.sendStatus(404);
    res.sendFile(file, { root: runner.reportDir, cacheControl: false });
  });

  app.get('/api/git-info', (req,res) => {
    execFile('git', ['log','-1','--format=%h|%cr'], { cwd: __dirname }, (error, stdout) => {
      const [commitId, commitAge] = stdout.trim().split('|');
      res.json({ commitId: commitId || 'unknown', commitAge, error: !!error });
    });
  });

  app.post(['/api/run-test', '/api/bulk-test'], route(async (req,res) => {
    const bulk = req.path.endsWith('bulk-test');
    const { url, urls, isMobile = false, captureFilmstrip = false, runCount = 1 } = req.body;
    const list = bulk ? urls : [url];
    if (!Array.isArray(list) || !list.length || !Number.isInteger(runCount) || runCount < 1 ||
        list.length * runCount > 5 || (!bulk && runCount !== 1) || !list.every(target) ||
        typeof isMobile !== 'boolean' || typeof captureFilmstrip !== 'boolean')
      return res.status(400).json({ error: 'Provide a valid HTTP or HTTPS URL and up to five tests.' });
    const results = [];
    for (const item of list) {
      for (let i = 0; i < runCount; i++) {
        if (res.destroyed) return;
        results.push(await run(target(item), { isMobile, captureFilmstrip, userUuid: identity(req), userIp: req.ip }));
      }
    }
    res.json(bulk ? { count: results.length, results } : results[0]);
  }));
  app.get('/api/history', route(async (req,res) => res.json(await runner.getHistory(identity(req)))));

  app.get('/api/export/:id/:format', route(async (req,res) => {
    const { id, format } = req.params;
    if (!validId(id) || !['csv','har','json','mp4'].includes(format)) return res.sendStatus(404);
    const row = await read(id);
    if (format === 'mp4') return video(res, [row]);
    let content = row;
    if (format === 'csv') content = csv(row);
    if (format === 'har') {
      const network = await read(id, '.har');
      content = har(row, network);
      if (network.entries.length && !content.log.entries.length)
        return res.status(422).json({error:'No reliable request timings. Retest this page to export HAR.'});
    }
    res.attachment('test-' + id + '.' + format).type(format === 'csv' ? 'text/csv' : 'application/json').send(content);
  }));

  let encoding = false;
  async function video(res, rows) {
    if (rows.some(row => !row.filmstrip?.length)) return res.status(404).json({error:'No filmstrip available.'});
    if (encoding) return res.status(429).json({ error: 'Another video is being prepared. Try again shortly.' });
    encoding = true;
    try {
      const buffer = await renderVideo(rows.map(row => row.filmstrip));
      res.type('video/mp4').send(buffer);
    } catch {
      res.status(503).json({ error: 'Video unavailable. Check that FFmpeg with H.264 is installed.' });
    } finally { encoding = false; }
  }
  app.get('/api/compare', route(async (req,res) => {
    const { test1, test2 } = req.query;
    if (!validId(test1) || !validId(test2) || test1 === test2) return res.sendStatus(400);
    return video(res, await Promise.all([read(test1), read(test2)]));
  }));
  app.post('/api/traceroute', route(async (req,res) => {
    const { host } = req.body;
    if (typeof host !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,252}$/i.test(host))
      return res.status(400).json({ error: 'Enter a hostname without a path.' });
    try {
      const { raw, hops, local } = await (trace || require('./lib/diagnostics/traceroute').traceAndLocate)(host);
      res.json({ output: raw, hops, local });
    } catch { res.status(503).json({ error: 'Trace unavailable. Check the hostname and server traceroute installation.' }); }
  }));
  app.use((req,res) => res.status(404).json({ error: 'Page or result not found.' }));
  app.use((err,req,res,next) => {
    if (res.headersSent) return next(err);
    const status = err.code === 'ENOENT' ? 404 : err.status || 500;
    if (status >= 500) console.error('Request failed', err.code || err.name);
    res.status(status).json({ error: ({
      400: 'Invalid request.', 404: 'Report not found.', 429: 'Test queue full. Try again shortly.'
    })[status] || 'Could not complete the request. Check the URL and server configuration.' });
  });
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  require('./lib/db').initSchema().catch(() => console.warn('Using local history.')).finally(() => {
    createApp().listen(port, host, () => console.log('Pacevane listening on http://' + host + ':' + port));
  });
}
module.exports = { createApp, target, csv, har };
