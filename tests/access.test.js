const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { issue } = require('../lib/access');
const { createApp } = require('../server');
const origin = 'https://pacevane.example';

test('adding a login preserves existing records and rejects duplicates', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'access-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir,'users');
  const owner = issue('owner');
  fs.writeFileSync(file,owner.record);
  const add = () => require('node:child_process').spawnSync(process.execPath,
    [require.resolve('../lib/access'),'guest'], { env:{ ...process.env, PACEVANE_USERS:file } });
  assert.equal(add().status,0);
  const created = fs.readFileSync(file,'utf8');
  assert.ok(created.startsWith(owner.record+'\nguest:'));
  const duplicate = add();
  assert.equal(duplicate.status,1);
  assert.equal(duplicate.stdout.length,0);
  assert.equal(fs.readFileSync(file,'utf8'),created);
  fs.writeFileSync(file,'broken');
  assert.equal(add().status,1);
  assert.equal(fs.readFileSync(file,'utf8'),'broken');
});

test('production requires an HTTPS origin and a valid, unique login list', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'access-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const env = { NODE_ENV: 'production' };
  assert.throws(() => createApp({ env }), /PACEVANE_USERS/);
  env.PACEVANE_USERS = path.join(dir, 'users');
  env.PACEVANE_ORIGIN = 'http://pacevane.example';
  assert.throws(() => createApp({ env }), /HTTPS/);
  env.PACEVANE_ORIGIN = origin;
  const user = issue('tester');
  for (const invalid of ['', 'tester:password', user.record + '\n' + user.record]) {
    fs.writeFileSync(env.PACEVANE_USERS, invalid);
    assert.throws(() => createApp({ env }), /Invalid or duplicate/);
  }
});

test('private access covers pages, assets, results and API before parsing or doing work', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'access-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const owner = issue('owner'), guest = issue('guest');
  const env = { NODE_ENV: 'production', PACEVANE_ORIGIN: origin, PACEVANE_USERS: path.join(dir,'users') };
  fs.writeFileSync(env.PACEVANE_USERS, owner.record + '\n' + guest.record + '\n');
  let runs = 0;
  const app = createApp({ env, run: async () => ({ count: ++runs }) });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const secure = { 'x-forwarded-proto': 'https' };
  const http = await fetch(base + '/?id=example', { redirect:'manual' });
  assert.equal(http.status,308);
  assert.equal(http.headers.get('location'),origin + '/?id=example');
  assert.equal(http.headers.get('www-authenticate'),null);
  const auth = (name,key) => 'Basic ' + Buffer.from(name + ':' + key).toString('base64');
  for (const route of ['/', '/assets/pacevane.svg', '/api/history', '/compare.html',
    '/reports/example.html', '/api/export/id/mp4', '/api/compare']) {
    const response = await fetch(base + route, { headers:secure });
    assert.equal(response.status, 401, route);
    assert.match(response.headers.get('www-authenticate'), /Pacevane/);
  }
  for (const route of ['/api/run-test', '/api/bulk-test', '/api/traceroute']) {
    const response = await fetch(base + route, {
      method: 'POST', headers: { ...secure, 'Content-Type':'application/json' }, body:'{'
    });
    assert.equal(response.status,401);
  }
  const post = async (authorization, from = origin, type = 'application/json') =>
    (await fetch(base + '/api/run-test', { method:'POST', body:JSON.stringify({url:origin}),
      headers: { ...secure, authorization, origin:from, 'Content-Type':type } })).status;
  const login = auth('owner',owner.key);
  assert.equal(await post(auth('owner',guest.key)),401);
  assert.equal(await post(login,'https://other.example'),403);
  assert.equal(await post(login,origin,'text/plain'),403);
  assert.equal(runs,0);
  assert.equal(await post(login),200);
  assert.equal(await post(auth('guest',guest.key)),200);
  assert.equal(runs,2);
  const res = await fetch(base,{headers:{...secure,authorization:login}});
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'), /no-store/);
});
