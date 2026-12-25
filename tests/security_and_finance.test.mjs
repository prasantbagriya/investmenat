import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sanitizeCsvCell } from '../src/utils/csvExport.ts';

test('sanitizeCsvCell neutralizes CWE-1236 formula injection and escapes quotes', () => {
  assert.equal(sanitizeCsvCell('=CMD|\' /C calc\'!A0'), `"'=CMD|' /C calc'!A0"`);
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `"'+SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell('-100'), `"'-100"`);
  assert.equal(sanitizeCsvCell('@HYPERLINK("http://evil")'), `"'@HYPERLINK(""http://evil"")"`);
  assert.equal(sanitizeCsvCell('normal "note"'), `"normal ""note"""`);
  assert.equal(sanitizeCsvCell('123.45'), `"123.45"`);
});

test('source tree contains no hardcoded service-account private keys, Gemini keys, or Angel fallback key', () => {
  const filesToCheck = [
    'server.ts',
    'functions/src/index.ts',
    'src/services/clientGemini.ts',
    'src/hooks/useUserSettings.ts',
    'src/App.tsx',
    'src/components/BrokerManager.tsx',
    'src/components/CryptoWalletView.tsx',
    'deploy.js',
    'server.cjs',
  ];
  for (const f of filesToCheck) {
    const text = fs.readFileSync(f, 'utf8');
    assert.equal(/DEFAULT_SA_(PK|EMAIL)\s*=/.test(text), false, `Found DEFAULT_SA_* in ${f}`);
    assert.equal(/DEFAULT_GEMINI_KEY\s*=/.test(text), false, `Found DEFAULT_GEMINI_KEY in ${f}`);
    assert.equal(/fy2JiRJ2/.test(text), false, `Found Angel fallback key in ${f}`);
    assert.equal(/TrustValotStaticServerKey2026/.test(text), false, `Found static server key in ${f}`);
    assert.equal(/investmant-totp-secure-key-2026/.test(text), false, `Found static TOTP key in ${f}`);
    assert.equal(/AIzaSy[0-9A-Za-z_-]{30,}/.test(text), false, `Found raw Google API key in ${f}`);
    assert.equal(/gemini-3\.8-flash/.test(text), false, `Found invalid Gemini model in ${f}`);
    assert.equal(/-----BEGIN RSA PRIVATE KEY-----/.test(text), false, `Found RSA key header in ${f}`);
  }
});

test('firestore.rules removes wildcard collection write and shared_user_session', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf8');
  const codeOnly = rules.replace(/\/\/.*$/gm, '');
  assert.equal(codeOnly.includes('shared_user_session'), false);
  assert.equal(/match\s+\/\{collection\}\/\{id\}/.test(codeOnly), false);
  assert.equal(/allow\s+read,\s*write:\s*if\s+true/.test(codeOnly), false);
});

test('AndroidManifest disables backup and cleartext traffic', () => {
  const xml = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
  assert.ok(xml.includes('android:allowBackup="false"'));
  assert.ok(xml.includes('android:usesCleartextTraffic="false"'));
  assert.equal(xml.includes('USE_FINGERPRINT'), false);
});

test('cloudflare-autodemo/worker.js enforces timing-safe auth and SVG sandbox CSP', () => {
  const w = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.ok(w.includes('crypto.subtle.timingSafeEqual'));
  assert.ok(w.includes("Content-Security-Policy': \"default-src 'none'; sandbox\""));
  assert.ok(w.includes("'X-Content-Type-Options': 'nosniff'"));
  assert.equal(/'Access-Control-Allow-Origin': '\*'/.test(w), false);
});

test('mt5_multi_bridge/autoExec.mjs blocks Yahoo/futures fallback bars for live execution', () => {
  const src = fs.readFileSync('mt5_multi_bridge/autoExec.mjs', 'utf8');
  assert.ok(src.includes('isBrokerBars'));
  assert.ok(src.includes('sig.sourceAccountId !== rec.accountId'));
  assert.equal(src.includes('Math.max(0.01, rawLots)'), false);
});
