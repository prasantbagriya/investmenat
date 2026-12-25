// Owner-Private Firebase Firestore Cloud Sync Bridge for AI Demo ($100) Paper Trader.
// Uses the existing firestore.rules path: users/{uid}/cloudSync/{docId} (allow read, write: if isOwner(uid)).
// Stores annotated trade OPEN/TP1/CLOSE JPEG screenshots + compact trade ledger + shots index doc.

import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';

const MAX_SHOT_BYTES = 450_000;
const INDEX_DOC = 'aiDemo_shots_index';
const LEDGER_DOC = 'aiDemo_ledger';

function requireUid(): string | null {
  return auth.currentUser?.uid || null;
}

async function handleSaveShot(shot: any) {
  const uid = requireUid();
  if (!uid) {
    return { ok: false, reason: 'Sign in required to sync screenshots to Firebase server (saved locally).' };
  }
  if (!shot?.shotId || !shot?.dataUrl) {
    return { ok: false, reason: 'Invalid screenshot payload.' };
  }
  if (String(shot.dataUrl).length > MAX_SHOT_BYTES) {
    return { ok: false, reason: 'Screenshot too large for Firestore doc.' };
  }

  const safeId = String(shot.shotId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const docId = `aiDemo_shot_${safeId}`;
  const path = `users/${uid}/cloudSync/${docId}`;
  const syncedAt = new Date().toISOString();

  await setDoc(doc(db, 'users', uid, 'cloudSync', docId), {
    shotId: shot.shotId,
    tradeId: shot.tradeId || '',
    symbol: shot.symbol || '',
    display: shot.display || '',
    tf: shot.tf || '',
    side: shot.side || '',
    phase: shot.phase || 'OPEN',
    capturedAt: shot.capturedAt || syncedAt,
    capturedIst: shot.capturedIst || '',
    entry: shot.entry ?? null,
    exitPrice: shot.exitPrice ?? null,
    sl: shot.sl ?? null,
    tp1: shot.tp1 ?? null,
    pnlUsd: shot.pnlUsd ?? null,
    costUsd: shot.costUsd ?? 0,
    winProbPct: shot.winProbPct ?? null,
    score: shot.score ?? null,
    dataUrl: shot.dataUrl,
    syncedAt,
    updatedAt: serverTimestamp(),
  });

  // Update lightweight index doc so any device can list all screenshots in 1 read
  const idxRef = doc(db, 'users', uid, 'cloudSync', INDEX_DOC);
  const idxSnap = await getDoc(idxRef).catch(() => null);
  const prevItems = Array.isArray(idxSnap?.data()?.items) ? idxSnap!.data()!.items : [];
  const meta = {
    shotId: shot.shotId,
    docId,
    tradeId: shot.tradeId || '',
    symbol: shot.symbol || '',
    display: shot.display || '',
    tf: shot.tf || '',
    side: shot.side || '',
    phase: shot.phase || 'OPEN',
    capturedAt: shot.capturedAt || syncedAt,
    capturedIst: shot.capturedIst || '',
    pnlUsd: shot.pnlUsd ?? null,
    costUsd: shot.costUsd ?? 0,
    winProbPct: shot.winProbPct ?? null,
    score: shot.score ?? null,
    cloudPath: path,
    syncedAt,
  };
  const nextItems = [meta, ...prevItems.filter((x: any) => x.shotId !== shot.shotId)].slice(0, 80);
  await setDoc(idxRef, { items: nextItems, updatedAt: serverTimestamp() }, { merge: true });

  return { ok: true, path, syncedAt, docId };
}

async function handleSaveLedger(account: any, trades: any[]) {
  const uid = requireUid();
  if (!uid) return { ok: false, reason: 'Sign in required for server ledger sync.' };
  const syncedAt = new Date().toISOString();
  await setDoc(doc(db, 'users', uid, 'cloudSync', LEDGER_DOC), {
    account: {
      startingBalance: account?.startingBalance ?? 100,
      cashUsd: account?.cashUsd ?? 100,
      lockedMarginUsd: account?.lockedMarginUsd ?? 0,
      realizedPnlUsd: account?.realizedPnlUsd ?? 0,
      grossRealizedPnlUsd: account?.grossRealizedPnlUsd ?? 0,
      totalFeesUsd: account?.totalFeesUsd ?? 0,
      totalSpreadUsd: account?.totalSpreadUsd ?? 0,
      totalSlippageUsd: account?.totalSlippageUsd ?? 0,
      maxDrawdownPct: account?.maxDrawdownPct ?? 0,
      lastScanAt: account?.lastScanAt ?? '',
    },
    trades: Array.isArray(trades) ? trades.slice(0, 60) : [],
    syncedAt,
    updatedAt: serverTimestamp(),
  }, { merge: true });
  return { ok: true, path: `users/${uid}/cloudSync/${LEDGER_DOC}`, syncedAt };
}

async function handleListShots() {
  const uid = requireUid();
  if (!uid) return { ok: false, items: [], reason: 'Not signed in.' };
  const idxSnap = await getDoc(doc(db, 'users', uid, 'cloudSync', INDEX_DOC));
  const items = Array.isArray(idxSnap.data()?.items) ? idxSnap.data()!.items : [];
  return { ok: true, items };
}

async function handleGetShot(shotId: string) {
  const uid = requireUid();
  if (!uid) return { ok: false, reason: 'Not signed in.' };
  const safeId = String(shotId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const snap = await getDoc(doc(db, 'users', uid, 'cloudSync', `aiDemo_shot_${safeId}`));
  if (!snap.exists()) return { ok: false, reason: 'Screenshot not found on server.' };
  return { ok: true, shot: snap.data() };
}

let _mounted = false;
export function initDemoCloudSyncBridge() {
  if (_mounted || typeof window === 'undefined') return;
  _mounted = true;
  window.addEventListener('message', async (ev: MessageEvent) => {
    if (ev.origin !== window.location.origin || !ev.source) return;
    const d = ev.data;
    if (!d || !d.requestId || !String(d.type || '').startsWith('INVESTMANT_DEMO_')) return;
    const src = ev.source as Window;
    try {
      if (d.type === 'INVESTMANT_DEMO_SAVE_SHOT') {
        const res = await handleSaveShot(d.shot);
        src.postMessage({ type: 'INVESTMANT_DEMO_SAVE_SHOT_RES', requestId: d.requestId, ...res }, ev.origin);
      } else if (d.type === 'INVESTMANT_DEMO_SAVE_LEDGER') {
        const res = await handleSaveLedger(d.account, d.trades);
        src.postMessage({ type: 'INVESTMANT_DEMO_SAVE_LEDGER_RES', requestId: d.requestId, ...res }, ev.origin);
      } else if (d.type === 'INVESTMANT_DEMO_LIST_SHOTS') {
        const res = await handleListShots();
        src.postMessage({ type: 'INVESTMANT_DEMO_LIST_SHOTS_RES', requestId: d.requestId, ...res }, ev.origin);
      } else if (d.type === 'INVESTMANT_DEMO_GET_SHOT') {
        const res = await handleGetShot(String(d.shotId || ''));
        src.postMessage({ type: 'INVESTMANT_DEMO_GET_SHOT_RES', requestId: d.requestId, ...res }, ev.origin);
      } else if (d.type === 'INVESTMANT_DEMO_GET_ID_TOKEN') {
        const user = auth.currentUser;
        if (user && !user.isAnonymous) {
          const idToken = await user.getIdToken();
          src.postMessage({
            type: 'INVESTMANT_DEMO_GET_ID_TOKEN_RES',
            requestId: d.requestId,
            ok: true,
            idToken,
            email: user.email || '',
          }, ev.origin);
        } else {
          src.postMessage({
            type: 'INVESTMANT_DEMO_GET_ID_TOKEN_RES',
            requestId: d.requestId,
            ok: false,
            reason: 'Sign in with Google to auto-unlock 24x7 Demo',
          }, ev.origin);
        }
      }
    } catch (err: any) {
      src.postMessage({
        type: `${d.type}_RES`,
        requestId: d.requestId,
        ok: false,
        reason: err?.message || 'Cloud sync failed',
      }, ev.origin);
    }
  });
}

initDemoCloudSyncBridge();
