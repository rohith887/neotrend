// APP_URL handling, browser-origin (CORS) behaviour and the remote-database guard.
// Each case runs in a child process because config reads process.env once at load time.
// Nothing here connects to a database.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const serverRoot = path.resolve(__dirname, '..');

// Explicitly set (even to '') so dotenv never fills a value in from the developer's real .env.
const run = (env, script) => {
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: serverRoot,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'test', APP_URL: '', CLIENT_URL: '', REFERRAL_BASE_URL: '', MONGODB_URI: '', ...env },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out.trim().split('\n').pop());
};
const cfg = (env) => run(env, "const c=require('./src/config');console.log(JSON.stringify({appUrl:c.appUrl,clientUrl:c.clientUrl,origins:c.corsOrigins,referral:c.referralBaseUrl}))");

test('APP_URL: localhost, live https, with and without a trailing slash', () => {
  assert.equal(cfg({ APP_URL: 'http://localhost:5155' }).appUrl, 'http://localhost:5155');
  assert.equal(cfg({ APP_URL: 'https://lead.grstudyabroad.com' }).appUrl, 'https://lead.grstudyabroad.com');
  assert.equal(cfg({ APP_URL: 'https://lead.grstudyabroad.com/' }).appUrl, 'https://lead.grstudyabroad.com');
  assert.equal(cfg({ APP_URL: 'https://lead.grstudyabroad.com///' }).appUrl, 'https://lead.grstudyabroad.com');
  assert.equal(cfg({ APP_URL: 'https://lead.grstudyabroad.com/' }).referral, 'https://lead.grstudyabroad.com');
});

test('APP_URL missing: CLIENT_URL is the fallback, then the local default', () => {
  assert.equal(cfg({ CLIENT_URL: 'http://164.52.223.98:5155/' }).appUrl, 'http://164.52.223.98:5155');
  assert.equal(cfg({}).appUrl, 'http://localhost:5173');
});

test('APP_URL wins when both are configured, and CLIENT_URL stays an extra origin', () => {
  const c = cfg({ APP_URL: 'https://lead.grstudyabroad.com', CLIENT_URL: 'http://164.52.223.98:5155/' });
  assert.equal(c.appUrl, 'https://lead.grstudyabroad.com');
  assert.deepEqual(c.origins.sort(), ['http://164.52.223.98:5155', 'https://lead.grstudyabroad.com']);
});

test('invalid APP_URL values are ignored, never used as a link base or origin', () => {
  for (const bad of ['foo', 'lead.grstudyabroad.com', 'javascript:alert(1)', 'ftp://example.com', '   ', 'http://']) {
    const c = cfg({ APP_URL: bad, CLIENT_URL: 'http://164.52.223.98:5155/' });
    assert.equal(c.appUrl, 'http://164.52.223.98:5155', `APP_URL=${JSON.stringify(bad)}`);
    assert.deepEqual(c.origins, ['http://164.52.223.98:5155']);
  }
  assert.equal(cfg({ APP_URL: 'foo' }).appUrl, 'http://localhost:5173');
});

test('CORS: only the configured origins are echoed back, nothing is a wildcard', () => {
  const script = `
    const app = require('./src/app');
    const server = app.listen(0, async () => {
      const port = server.address().port;
      const probe = async (origin) => {
        const res = await fetch('http://127.0.0.1:' + port + '/api/auth/me', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } });
        return { allow: res.headers.get('access-control-allow-origin'), creds: res.headers.get('access-control-allow-credentials') };
      };
      const out = {};
      for (const o of ['https://lead.grstudyabroad.com', 'http://localhost:5155', 'http://164.52.223.98:5155', 'https://evil.example', 'http://lead.grstudyabroad.com', 'https://lead.grstudyabroad.com.evil.example', 'null']) out[o] = await probe(o);
      console.log(JSON.stringify(out));
      server.closeAllConnections(); server.close();
    });`;
  const out = run({ APP_URL: 'https://lead.grstudyabroad.com/', CLIENT_URL: 'http://164.52.223.98:5155/' }, script);
  assert.equal(out['https://lead.grstudyabroad.com'].allow, 'https://lead.grstudyabroad.com');
  assert.equal(out['https://lead.grstudyabroad.com'].creds, 'true');
  assert.equal(out['http://164.52.223.98:5155'].allow, 'http://164.52.223.98:5155');
  for (const rejected of ['http://localhost:5155', 'https://evil.example', 'http://lead.grstudyabroad.com', 'https://lead.grstudyabroad.com.evil.example', 'null']) {
    assert.notEqual(out[rejected].allow, '*');
    assert.equal(out[rejected].allow, null, `${rejected} must not be allowed`);
  }
  const local = run({ APP_URL: 'http://localhost:5155' }, script.replace("'https://lead.grstudyabroad.com', 'http://localhost:5155'", "'http://localhost:5155', 'https://lead.grstudyabroad.com'"));
  assert.equal(local['http://localhost:5155'].allow, 'http://localhost:5155');
  assert.equal(local['https://lead.grstudyabroad.com'].allow, null);
});

test('database guard: a live APP_URL never lifts the remote-database protection', () => {
  const script = `
    const mongoose = require('mongoose');
    let options = 'unset';
    mongoose.connect = async (uri, opts) => { options = opts || null; return { connection: { host: 'stub', name: 'stub' } }; };
    console.warn = () => {}; console.log = () => {};
    require('./src/config/database').connectDB().then(() => { process.stdout.write('\\n' + JSON.stringify({ options }) + '\\n'); });`;
  const remote = 'mongodb://db.example.com:27017/live';
  const live = { APP_URL: 'https://lead.grstudyabroad.com', MONGODB_URI: remote };
  assert.deepEqual(run({ ...live, NODE_ENV: 'development' }, script).options, { autoIndex: false, autoCreate: false });
  assert.deepEqual(run({ ...live, NODE_ENV: '' }, script).options, { autoIndex: false, autoCreate: false });
  assert.equal(run({ ...live, NODE_ENV: 'production' }, script).options, null);
  assert.equal(run({ ...live, NODE_ENV: 'development', MONGO_ALLOW_REMOTE_INDEX_BUILD: 'true' }, script).options, null);
  assert.equal(run({ APP_URL: 'http://localhost:5155', MONGODB_URI: 'mongodb://127.0.0.1:27017/tasa_crm', NODE_ENV: 'development' }, script).options, null);
});
