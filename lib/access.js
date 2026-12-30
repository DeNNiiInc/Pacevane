const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');

const username = /^[a-zA-Z0-9_-]{1,48}$/;
const digest = value => createHash('sha256').update(value).digest();

// Only accept generated, high-entropy keys. Never store a human password here.
function issue(name) {
  if (!username.test(name)) throw new Error('Invalid account name');
  const key = randomBytes(32).toString('base64url');
  return { key, record: name + ':' + digest(key).toString('hex') };
}

function parseAccounts(contents) {
  const accounts = new Map();
  for (const line of contents.trim().split(/\r?\n/)) {
    const [name, hash, extra] = line.split(':');
    if (!username.test(name) || !/^[a-f0-9]{64}$/.test(hash) || extra !== undefined || accounts.has(name))
      throw new Error('Invalid or duplicate account in PACEVANE_USERS');
    accounts.set(name, Buffer.from(hash, 'hex'));
  }
  return accounts;
}

function privateAccess({ NODE_ENV, PACEVANE_USERS, PACEVANE_ORIGIN } = process.env) {
  if (!PACEVANE_USERS && !PACEVANE_ORIGIN && NODE_ENV !== 'production') return null;
  if (!PACEVANE_USERS || !PACEVANE_ORIGIN || !PACEVANE_ORIGIN.startsWith('https://') ||
      new URL(PACEVANE_ORIGIN).origin !== PACEVANE_ORIGIN)
    throw new Error('Set PACEVANE_USERS and an HTTPS PACEVANE_ORIGIN without a trailing slash');
  const accounts = parseAccounts(fs.readFileSync(PACEVANE_USERS, 'utf8'));
  return (req, res, next) => {
    res.set({
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Resource-Policy': 'same-origin'
    });
    // OpenLiteSpeed overwrites this header on the loopback proxy connection.
    // Never challenge for credentials over a plaintext connection.
    if (req.get('x-forwarded-proto') !== 'https') {
      return res.redirect(308, PACEVANE_ORIGIN + req.originalUrl);
    }
    res.set('Strict-Transport-Security', 'max-age=31536000');
    const basic = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(req.get('authorization') || '');
    const [name, key, extra] = basic ? Buffer.from(basic[1], 'base64').toString().split(':') : [];
    const expected = accounts.get(name);
    if (!expected || extra !== undefined || !/^[a-zA-Z0-9_-]{43}$/.test(key) ||
        !timingSafeEqual(expected, digest(key))) {
      return res.set('WWW-Authenticate', 'Basic realm="Pacevane"').sendStatus(401);
    }
    if (req.method === 'POST' && (!req.is('application/json') ||
        (req.get('origin') && req.get('origin') !== PACEVANE_ORIGIN))) return res.sendStatus(403);
    next();
  };
}

if (require.main === module) {
  const name = process.argv[2] || '';
  const { key, record } = issue(name);
  const file = process.env.PACEVANE_USERS;
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (current && parseAccounts(current).has(name))
    throw new Error('Account already exists');
  const addition = (current && !current.endsWith('\n') ? '\n' : '') + record + '\n';
  parseAccounts(current + addition);
  fs.appendFileSync(file, addition, { mode: 0o600 });
  process.stdout.write(key + '\n');
}
module.exports = { issue, privateAccess };
