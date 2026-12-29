import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseServiceAccount, buildFcmDataPayload, sendFcmPush } from '../cloudflare-autodemo/fcmPush.js';

test('parseServiceAccount fails closed on missing or invalid JSON', () => {
  assert.equal(parseServiceAccount({}), null);
  assert.equal(parseServiceAccount({ FIREBASE_SERVICE_ACCOUNT_JSON: 'not-json' }), null);
  assert.equal(parseServiceAccount({ FIREBASE_SERVICE_ACCOUNT_JSON: '{"project_id":"x"}' }), null);
  const ok = parseServiceAccount({
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: 'investstment',
      client_email: 'a@b.iam.gserviceaccount.com',
      private_key: 'fake-key',
    }),
  });
  assert.equal(ok.project_id, 'investstment');
});

test('sendFcmPush fails closed without service account or OWNER_UID', async () => {
  const r1 = await sendFcmPush({}, { title: 'Test', body: 'Hello' });
  assert.equal(r1.skipped, true);
  assert.equal(r1.reason, 'fcm_not_configured');

  const r2 = await sendFcmPush({
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: 'investstment',
      client_email: 'a@b.iam.gserviceaccount.com',
      private_key: 'fake-key',
    }),
  }, { title: 'Test', body: 'Hello' });
  assert.equal(r2.skipped, true);
  assert.equal(r2.reason, 'owner_uid_missing');
});

test('sendFcmPush sends data-only high-priority payload and handles unregistered tokens', async () => {
  const env = {
    OWNER_UID: 'owner-123',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: 'investstment',
      client_email: 'a@b.iam.gserviceaccount.com',
      private_key: 'fake-key',
    }),
  };
  const payloads = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    payloads.push({ url, body });
    if (body.message.token === 'tok-bad') {
      return new Response(JSON.stringify({ error: { details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 });
    }
    return new Response(JSON.stringify({ name: 'projects/investstment/messages/1' }), { status: 200 });
  };
  const res = await sendFcmPush(env, {
    title: 'InvestMant · TRADE OPEN',
    body: 'LONG EURUSD',
    category: 'trade',
    eventType: 'trade_open',
    symbol: 'MT5:EURUSD',
    url: '/#/charts',
    _accessTokenOverride: 'tok-oauth',
    _skipDelete: true,
    _tokensOverride: [
      { docName: 'd1', token: 'tok-good' },
      { docName: 'd2', token: 'tok-bad' },
    ],
  }, fakeFetch);
  assert.equal(res.sent, 1);
  assert.equal(res.failed, 1);
  // Data-only payload prevents Chrome double-popup bug
  assert.equal(payloads[0].body.message.notification, undefined);
  assert.equal(payloads[0].body.message.data.title, 'InvestMant · TRADE OPEN');
  assert.equal(payloads[0].body.message.data.url, '/#/charts');
  assert.equal(payloads[0].body.message.webpush.headers.Urgency, 'high');
  assert.equal(payloads[0].body.message.android.priority, 'high');

  const built = buildFcmDataPayload({ title: 'X', url: 'https://evil.test' });
  assert.equal(built.url, '/#/charts');
});

test('service worker and foreground hook read data.title/data.body and route trades to /#/charts', () => {
  const sw = fs.readFileSync('public/firebase-messaging-sw.js', 'utf8');
  assert.match(sw, /data\.title \|\|\s*payload\.notification\?\.title/);
  assert.match(sw, /data\.body \|\|\s*payload\.notification\?\.body/);
  assert.match(sw, /open_charts/);
  assert.match(sw, /\/#\/charts/);

  const hook = fs.readFileSync('src/hooks/usePushNotifications.ts', 'utf8');
  assert.match(hook, /data\.title \|\| payload\.notification\?\.title/);
  assert.match(hook, /data\.body \|\| payload\.notification\?\.body/);

  const w = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.match(w, /sendFcmPush\(env,/);
});
