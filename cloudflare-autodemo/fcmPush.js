// Zero-dependency Firebase Cloud Messaging (HTTP v1) sender for Cloudflare Workers.
// Sends high-priority background push notifications (Web / PWA / Chrome Android)
// to the owner's registered Firestore `fcmTokens` even when the app is closed.
// Uses data-only payloads so firebase-messaging-sw.js displays exactly one clean notification.

let _tokenCache = { accessToken: '', expMs: 0, clientEmail: '' };

function base64UrlEncodeBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeStr(str) {
  return base64UrlEncodeBytes(new TextEncoder().encode(str));
}

function pemToArrayBuffer(pem) {
  const b64 = String(pem || '')
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export function parseServiceAccount(env) {
  const raw = String(env?.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw);
    if (!sa?.project_id || !sa?.client_email || !sa?.private_key) return null;
    return sa;
  } catch {
    return null;
  }
}

export function buildFcmDataPayload({ title, body, category = 'trade', eventType = 'trade', symbol = '', url = '/#/charts', notificationId = '' }) {
  const safeUrl = typeof url === 'string' && url.startsWith('/') ? url : '/#/charts';
  return {
    title: String(title || 'InvestMant Alert').slice(0, 120),
    body: String(body || '').slice(0, 420),
    category: String(category || 'trade'),
    type: String(category || 'trade'),
    eventType: String(eventType || 'trade'),
    symbol: String(symbol || ''),
    url: safeUrl,
    notificationId: String(notificationId || `push_${Date.now()}`),
    sound: 'true',
    vibrate: 'true',
  };
}

async function getGoogleAccessToken(sa) {
  const nowMs = Date.now();
  if (_tokenCache.accessToken && _tokenCache.clientEmail === sa.client_email && nowMs < _tokenCache.expMs - 60_000) {
    return _tokenCache.accessToken;
  }
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;
  const header = base64UrlEncodeStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncodeStr(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    iat,
    exp,
  }));
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput)
  );
  const assertion = `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(sigBuf))}`;

  const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`oauth_http_${res.status}`);
  const data = await res.json();
  if (!data?.access_token) throw new Error('oauth_no_access_token');
  _tokenCache = {
    accessToken: data.access_token,
    expMs: nowMs + Number(data.expires_in || 3600) * 1000,
    clientEmail: sa.client_email,
  };
  return data.access_token;
}

async function fetchOwnerFcmTokens(projectId, accessToken, ownerUid) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'fcmTokens' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'userId' },
            op: 'EQUAL',
            value: { stringValue: ownerUid },
          },
        },
        limit: 50,
      },
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`firestore_query_http_${res.status}`);
  const rows = await res.json();
  const seen = new Set();
  const tokens = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const doc = r?.document;
    if (!doc?.name) continue;
    const tok = doc.fields?.token?.stringValue || doc.name.split('/').pop() || '';
    if (!tok || seen.has(tok)) continue;
    seen.add(tok);
    tokens.push({ docName: doc.name, token: tok });
  }
  return tokens;
}

async function deleteDeadFcmToken(docName, accessToken) {
  try {
    await fetch(`https://firestore.googleapis.com/v1/${docName}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // non-fatal cleanup
  }
}

export async function sendFcmPush(env, opts = {}, fetchImpl = null) {
  const doFetch = fetchImpl || globalThis.fetch;
  const sa = parseServiceAccount(env);
  const ownerUid = String(env?.OWNER_UID || '').trim();
  if (!sa) return { ok: false, skipped: true, reason: 'fcm_not_configured' };
  if (!ownerUid) return { ok: false, skipped: true, reason: 'owner_uid_missing' };

  const data = buildFcmDataPayload(opts);
  try {
    const accessToken = opts._accessTokenOverride || await getGoogleAccessToken(sa);
    const tokens = opts._tokensOverride || await fetchOwnerFcmTokens(sa.project_id, accessToken, ownerUid);
    if (!tokens.length) return { ok: true, sent: 0, failed: 0, pruned: 0, reason: 'no_tokens' };

    const sendUrl = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
    let sent = 0;
    let failed = 0;
    let pruned = 0;
    await Promise.allSettled(
      tokens.map(async ({ docName, token }) => {
        const res = await doFetch(sendUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token,
              // Data-only payload avoids Chrome/Android double notifications with onBackgroundMessage
              data,
              webpush: {
                headers: { Urgency: 'high' },
                fcm_options: { link: data.url },
              },
              android: {
                priority: 'high',
                ttl: '3600s',
              },
            },
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          sent++;
          return;
        }
        failed++;
        const errJson = await res.json().catch(() => null);
        const fcmErrCode = errJson?.error?.details?.[0]?.errorCode || errJson?.error?.status || '';
        if (res.status === 404 || fcmErrCode === 'UNREGISTERED' || fcmErrCode === 'NOT_FOUND') {
          if (docName && !opts._skipDelete) {
            await deleteDeadFcmToken(docName, accessToken);
            pruned++;
          }
        }
      })
    );
    console.log(JSON.stringify({ event: 'fcm_push', eventType: data.eventType, sent, failed, pruned }));
    return { ok: sent > 0 || failed === 0, sent, failed, pruned };
  } catch (e) {
    console.error(JSON.stringify({ event: 'fcm_push_err', msg: e?.message || String(e) }));
    return { ok: false, sent: 0, failed: 0, pruned: 0, error: e?.message || 'fcm_error' };
  }
}
