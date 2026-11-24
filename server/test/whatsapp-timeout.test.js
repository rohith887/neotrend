'use strict';
/* WhatsApp / Meta outbound calls give up after a time limit instead of hanging (utils/outboundTimeout.js).
   A local server accepts each request and never answers. Each call must fail fast with a 502 and a fixed
   message, and the stalled server must see exactly one request (no retry). No real provider is contacted.
   Run:  node --test test/whatsapp-timeout.test.js  */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

process.env.WHATSAPP_TIMEOUT_MS = '300';
const config = require('../src/config');

let server; let base; let hits = 0; const held = [];

test.before(async () => {
  server = http.createServer((req, res) => { hits += 1; held.push(res); /* never answers */ });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  Object.assign(config.whatsapp, { accessToken: 'test-token-not-real', phoneNumberId: '123', businessAccountId: '456', graphApiBaseUrl: base });
  Object.assign(config.whatsappTemplate, { url: `${base}/send`, apiKey: 'test-key-not-real' });
});
test.after(async () => {
  for (const res of held) { try { res.destroy(); } catch { /* ignore */ } }
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
});

const expectTimeout = async (fn, message) => {
  const before = hits;
  const started = Date.now();
  await assert.rejects(fn(), (err) => {
    assert.equal(err.statusCode, 502);
    assert.equal(err.message, message);
    return true;
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 3000, `gave up after ${elapsed} ms (limit 300 ms)`);
  assert.equal(hits - before, 1, 'exactly one request reached the provider: no retry');
};

test('Meta template send (whatsapp.service sendTemplate) times out with a fixed 502', async () => {
  const { sendTemplate } = require('../src/services/whatsapp.service');
  await expectTimeout(() => sendTemplate({ to: '9876543210', templateName: 'hello_world' }),
    'WhatsApp did not respond in time. The message may still be delivered, so check the chat before sending again.');
});

test('external template API send (sendTemplateExternal) times out with a fixed 502', async () => {
  const { sendTemplateExternal } = require('../src/services/whatsappTemplate.service');
  await expectTimeout(() => sendTemplateExternal({ to: '919876543210', template: 'welcome', parameters: [] }),
    'WhatsApp did not respond in time. The message may still be delivered, so check the chat before sending again.');
});

test('Meta Graph template metadata (listTemplateMetadata) times out with a fixed 502', async () => {
  const { listTemplateMetadata } = require('../src/services/whatsappTemplateMeta.service');
  await expectTimeout(() => listTemplateMetadata(), 'Meta Graph API did not respond in time. Please try again later.');
});

test('the timeout message never contains the access token or API key', async () => {
  const { sendTemplate } = require('../src/services/whatsapp.service');
  const logged = [];
  const orig = console.warn;
  console.warn = (...a) => { logged.push(a.map(String).join(' ')); };
  try {
    await assert.rejects(sendTemplate({ to: '9876543210', templateName: 'hello_world' }));
  } finally { console.warn = orig; }
  const all = logged.join('\n');
  assert.ok(!all.includes('test-token-not-real') && !all.includes('test-key-not-real'));
});
