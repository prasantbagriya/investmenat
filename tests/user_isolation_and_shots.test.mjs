import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('demo screenshots match Telegram MWS Charts dark theme renderer', () => {
  const workerSrc = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.match(workerSrc, /import \{ buildMwsChartSvg \} from '\.\/chartSvg\.js';/);
  assert.match(workerSrc, /const svg = buildMwsChartSvg\(phase, trade, bars, \{ istTime: ist \}\);/);

  const shotSrc = fs.readFileSync('public/mws-charts/js/autodemo/chartShot.js', 'utf8');
  assert.match(shotSrc, /#0f0f0f/);
  assert.match(shotSrc, /#089981/);
  assert.match(shotSrc, /#f23645/);
  assert.doesNotMatch(shotSrc, /#0c1322/);
  assert.doesNotMatch(shotSrc, /#111b2e/);
});

test('guest login is removed and strict non-anonymous per-user isolation is enforced', () => {
  const loginSrc = fs.readFileSync('src/components/auth/LoginScreen.tsx', 'utf8');
  assert.doesNotMatch(loginSrc, /Explore as Guest/);
  assert.doesNotMatch(loginSrc, /handleGuestSignIn/);

  const fbSrc = fs.readFileSync('src/firebase.ts', 'utf8');
  assert.doesNotMatch(fbSrc, /signInGuestAnonymously/);
  assert.doesNotMatch(fbSrc, /signInAnonymously/);

  const useAuthSrc = fs.readFileSync('src/hooks/useAuth.ts', 'utf8');
  assert.match(useAuthSrc, /if \(usr\?\.isAnonymous\)/);
  assert.doesNotMatch(useAuthSrc, /const isOffline = localStorage\.getItem\('isOfflineMode'\)/);

  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.match(appSrc, /enforceActiveBrowserUser\(usr\.uid\)/);
  assert.match(appSrc, /clearActiveBrowserUser\(\)/);
  assert.doesNotMatch(appSrc, /const handleGuestSignIn/);

  const isoSrc = fs.readFileSync('src/utils/userIsolation.ts', 'utf8');
  assert.match(isoSrc, /'upstox_'/);
  assert.match(isoSrc, /'groww_'/);
  assert.match(isoSrc, /'aiDemo_'/);
  assert.match(isoSrc, /'tvNative'/);
  assert.match(isoSrc, /'tv_'/);
  assert.match(isoSrc, /'mws\.'/);
  assert.match(isoSrc, /'smart'/);
  assert.match(isoSrc, /'tax_'/);
  assert.match(isoSrc, /'trustvalot-'/);
  assert.match(isoSrc, /'custom_gemini_api_key'/);
  assert.match(isoSrc, /'custom_google_access_token'/);
  assert.match(isoSrc, /'googleSheetsAutoPush'/);
  assert.match(isoSrc, /'last_instrument_key'/);
  assert.match(isoSrc, /'broker_vault_'/);

  const rulesSrc = fs.readFileSync('firestore.rules', 'utf8');
  assert.match(rulesSrc, /sign_in_provider != 'anonymous'/);

  const workerSrc = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.match(workerSrc, /sign_in_provider === 'anonymous'/);
  assert.match(workerSrc, /CREATE TABLE IF NOT EXISTS user_broker_tokens/);
});
