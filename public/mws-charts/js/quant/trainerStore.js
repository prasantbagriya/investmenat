// InvestMant Personal Trading Agent Dataset Recorder (IndexedDB, offline-first).
// Automatically saves OHLCV bar history, Solid Verdict feature snapshots, Gemini AI Q&A pairs,
// and auto-labels past BUY/SELL verdicts as WIN / LOSS when future candles hit TP1 or SL.

const DB_NAME = 'investmant_training_db';
const DB_VER = 2;

let _dbPromise = null;

function openDb() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('bars')) {
        const s = db.createObjectStore('bars', { keyPath: 'id' });
        s.createIndex('symTf', 'symTf', { unique: false });
      }
      if (!db.objectStoreNames.contains('verdicts')) {
        const s = db.createObjectStore('verdicts', { keyPath: 'id' });
        s.createIndex('symTf', 'symTf', { unique: false });
        s.createIndex('outcome', 'outcome', { unique: false });
      }
      if (!db.objectStoreNames.contains('ai_qa')) {
        db.createObjectStore('ai_qa', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('history_meta')) {
        db.createObjectStore('history_meta', { keyPath: 'symTf' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function countStore(db, name) {
  return new Promise((resolve) => {
    try {
      const req = db.transaction(name, 'readonly').objectStore(name).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

function getAllStore(db, name) {
  return new Promise((resolve) => {
    try {
      const req = db.transaction(name, 'readonly').objectStore(name).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function getByIndex(db, name, indexName, value) {
  return new Promise((resolve) => {
    try {
      const req = db.transaction(name, 'readonly').objectStore(name).index(indexName).getAll(value);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/**
 * Load all immutably cached OHLCV candles for a symbol + timeframe, sorted ascending by timestamp.
 */
export async function loadCachedBars(symbol, tf) {
  if (!symbol || !tf) return { rows: [], meta: null };
  try {
    const db = await openDb();
    const symTf = `${symbol}|${tf}`;
    const [items, meta] = await Promise.all([
      getByIndex(db, 'bars', 'symTf', symTf),
      new Promise((resolve) => {
        try {
          const req = db.transaction('history_meta', 'readonly').objectStore('history_meta').get(symTf);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch { resolve(null); }
      }),
    ]);
    if (!items.length) return { rows: [], meta };
    items.sort((a, b) => a.t - b.t);
    const rows = [];
    for (const x of items) {
      if (!Number.isFinite(x.t)) continue;
      const r = [x.t, x.o, x.h, x.l, x.c, x.v || 0];
      if (rows.length && rows[rows.length - 1][0] === x.t) rows[rows.length - 1] = r;
      else rows.push(r);
    }
    return { rows, meta };
  } catch {
    return { rows: [], meta: null };
  }
}

export async function getHistoryMeta(symbol, tf) {
  if (!symbol || !tf) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      try {
        const req = db.transaction('history_meta', 'readonly').objectStore('history_meta').get(`${symbol}|${tf}`);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  } catch {
    return null;
  }
}

export async function clearCachedBars(symbol, tf) {
  if (!symbol || !tf) return;
  try {
    const db = await openDb();
    const symTf = `${symbol}|${tf}`;
    const existing = await getByIndex(db, 'bars', 'symTf', symTf);
    if (existing.length) {
      const CHUNK = 1500;
      for (let i = 0; i < existing.length; i += CHUNK) {
        const tx = db.transaction('bars', 'readwrite');
        const st = tx.objectStore('bars');
        for (let j = i; j < Math.min(existing.length, i + CHUNK); j++) {
          st.delete(existing[j].id);
        }
        await txDone(tx);
      }
    }
    const tx2 = db.transaction('history_meta', 'readwrite');
    tx2.objectStore('history_meta').delete(symTf);
    await txDone(tx2);
  } catch { /* ignore */ }
}

export async function markHistoryExhausted(symbol, tf, exhaustBack = true) {
  if (!symbol || !tf) return;
  try {
    const db = await openDb();
    const symTf = `${symbol}|${tf}`;
    const tx = db.transaction('history_meta', 'readwrite');
    const st = tx.objectStore('history_meta');
    const cur = await new Promise((res) => {
      const r = st.get(symTf);
      r.onsuccess = () => res(r.result || { symTf, symbol, tf });
      r.onerror = () => res({ symTf, symbol, tf });
    });
    st.put({ ...cur, symTf, symbol, tf, exhaustBack, lastSync: Date.now() });
    await txDone(tx);
  } catch { /* ignore */ }
}

function normalizeBarList(bars) {
  if (!bars) return [];
  if (Array.isArray(bars)) return bars;
  if (!bars.time?.length) return [];
  const out = new Array(bars.time.length);
  for (let i = 0; i < bars.time.length; i++) {
    out[i] = [bars.time[i], bars.open[i], bars.high[i], bars.low[i], bars.close[i], bars.volume?.[i] || 0];
  }
  return out;
}

/**
 * Save OHLCV candles immutably into IndexedDB (deduplicated by symbol|tf|time).
 * Pass maxSave <= 0 (default) to persist the ENTIRE history; pass >0 to cap to latest N.
 */
export async function saveBars(symbol, tf, bars, maxSave = 0, opts = {}) {
  const rowsAll = normalizeBarList(bars);
  if (!symbol || !tf || !rowsAll.length) return 0;
  const db = await openDb();
  const n = rowsAll.length;
  const start = maxSave > 0 ? Math.max(0, n - maxSave) : 0;
  const symTf = `${symbol}|${tf}`;

  let minT = Infinity;
  let maxT = -Infinity;
  const CHUNK = 1500;
  for (let idx = start; idx < n; idx += CHUNK) {
    const end = Math.min(n, idx + CHUNK);
    const tx = db.transaction('bars', 'readwrite');
    const store = tx.objectStore('bars');
    for (let i = idx; i < end; i++) {
      const r = rowsAll[i];
      const t = r[0];
      if (!Number.isFinite(t)) continue;
      if (t < minT) minT = t;
      if (t > maxT) maxT = t;
      store.put({
        id: `${symTf}|${t}`,
        symTf,
        symbol,
        tf,
        t,
        o: r[1],
        h: r[2],
        l: r[3],
        c: r[4],
        v: r[5] || 0,
      });
    }
    await txDone(tx);
  }

  try {
    const count = await new Promise((resolve) => {
      try {
        const req = db.transaction('bars', 'readonly').objectStore('bars').index('symTf').count(symTf);
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      } catch { resolve(0); }
    });
    const tx = db.transaction('history_meta', 'readwrite');
    const st = tx.objectStore('history_meta');
    const prev = await new Promise((res) => {
      const r = st.get(symTf);
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => res(null);
    });
    st.put({
      symTf,
      symbol,
      tf,
      oldestT: Number.isFinite(prev?.oldestT) ? Math.min(prev.oldestT, minT) : (Number.isFinite(minT) ? minT : null),
      newestT: Number.isFinite(prev?.newestT) ? Math.max(prev.newestT, maxT) : (Number.isFinite(maxT) ? maxT : null),
      count,
      src: opts.src || prev?.src || '',
      aggVer: opts.aggVer ?? prev?.aggVer ?? 0,
      exhaustBack: opts.exhaustBack != null ? !!opts.exhaustBack : !!prev?.exhaustBack,
      lastSync: Date.now(),
    });
    await txDone(tx);
  } catch { /* ignore meta update errors */ }

  return n - start;
}

/**
 * Save Solid Verdict scan snapshot with rich ML feature vector (deduped by symbol|tf|barTime|action).
 */
export async function saveVerdict(snap, lastBarTime) {
  if (!snap?.verdict || !snap?.ins) return;
  const db = await openDb();
  const symbol = snap.ins.key || snap.ins.symbol || snap.ins.display;
  const tf = snap.tf || '1D';
  const symTf = `${symbol}|${tf}`;
  const barT = lastBarTime || Math.floor(Date.now() / 1000);
  const v = snap.verdict;
  const id = `${symTf}|${barT}|${v.action}`;

  const rec = {
    id,
    symTf,
    symbol,
    display: snap.ins.display || snap.ins.symbol || symbol,
    tf,
    barTime: barT,
    savedAt: new Date().toISOString(),
    action: v.action,
    score: v.score,
    price: snap.price,
    checklistPassed: snap.checklist?.passed ?? 0,
    reasons: v.reasons || [],
    blockers: v.blockers || [],
    trap: v.trap || null,
    plan: v.plan ? { ...v.plan } : null,
    features: {
      trendBias: snap.tr?.bias || null,
      emaAlign: snap.tr?.alignment || null,
      adx: snap.tr?.adx ?? null,
      bbSqueeze: !!snap.indSig?.bb?.squeeze,
      bbBwPct: snap.indSig?.bb?.bwPercentile ?? null,
      bbPctB: snap.indSig?.bb?.pctB ?? null,
      macdHist: snap.indSig?.macd?.hist ?? null,
      macdMom: snap.indSig?.macd?.histMomentum || null,
      macdCross: snap.indSig?.macd?.cross || 'none',
      atr: snap.indSig?.atrPlan?.atr ?? null,
      rangeZone: snap.rng?.zone || null,
      rangePct: snap.rng?.pct ?? null,
      obCount: snap.ob?.active?.length || 0,
      fvgCount: snap.fvg?.active?.length || 0,
      ifvgCount: snap.ifvgData?.ifvgs?.length || 0,
      bprCount: snap.ifvgData?.bprs?.length || 0,
      breakerCount: snap.brkData?.blocks?.length || 0,
      idmCount: snap.idms?.length || 0,
      sweepCount: snap.liq?.sweeps?.length || 0,
      smtBias: snap.smt?.bias || 'none',
      candle: snap.candle?.signal || 'None',
      killzone: snap.kz?.name || null,
      newsRisk: snap.conf?.newsRisk || 'LOW',
    },
    outcome: v.plan ? 'OPEN' : 'WAIT_LOG',
    outcomeTime: null,
    outcomePrice: null,
  };

  const tx = db.transaction('verdicts', 'readwrite');
  const store = tx.objectStore('verdicts');
  // Preserve already-labeled WIN/LOSS if re-scanning the same bar
  await new Promise((resolve) => {
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      if (getReq.result && (getReq.result.outcome === 'WIN' || getReq.result.outcome === 'LOSS')) {
        return resolve();
      }
      store.put(rec);
      resolve();
    };
    getReq.onerror = () => { store.put(rec); resolve(); };
  });
  await txDone(tx);
}

/**
 * Evaluate past OPEN BUY/SELL verdicts using subsequent bars -> auto-label WIN / LOSS.
 */
export async function evaluateOutcomes(symbol, tf, bars) {
  if (!symbol || !tf || !bars?.time?.length) return 0;
  const db = await openDb();
  const symTf = `${symbol}|${tf}`;
  const list = await getByIndex(db, 'verdicts', 'symTf', symTf);
  const openOnes = list.filter((x) => x.outcome === 'OPEN' && x.plan && Number.isFinite(x.barTime));
  if (!openOnes.length) return 0;

  let labeled = 0;
  const tx = db.transaction('verdicts', 'readwrite');
  const store = tx.objectStore('verdicts');

  for (const v of openOnes) {
    const { side, sl, tp1 } = v.plan;
    for (let i = 0; i < bars.time.length; i++) {
      if (bars.time[i] <= v.barTime) continue;
      const hi = bars.high[i], lo = bars.low[i];
      if (side === 'LONG') {
        if (lo <= sl) { v.outcome = 'LOSS'; v.outcomeTime = bars.time[i]; v.outcomePrice = sl; labeled++; store.put(v); break; }
        if (hi >= tp1) { v.outcome = 'WIN'; v.outcomeTime = bars.time[i]; v.outcomePrice = tp1; labeled++; store.put(v); break; }
      } else {
        if (hi >= sl) { v.outcome = 'LOSS'; v.outcomeTime = bars.time[i]; v.outcomePrice = sl; labeled++; store.put(v); break; }
        if (lo <= tp1) { v.outcome = 'WIN'; v.outcomeTime = bars.time[i]; v.outcomePrice = tp1; labeled++; store.put(v); break; }
      }
    }
  }
  await txDone(tx);
  return labeled;
}

/**
 * Save Gemini AI analysis Q&A record for future supervised fine-tuning (SFT).
 */
export async function saveAiQa({ symbol, tf, question, verdictAction, score, context, reply }) {
  if (!reply) return;
  const db = await openDb();
  const tx = db.transaction('ai_qa', 'readwrite');
  tx.objectStore('ai_qa').put({
    id: `qa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    savedAt: new Date().toISOString(),
    symbol: symbol || '',
    tf: tf || '',
    verdictAction: verdictAction || '',
    score: score ?? null,
    question: String(question || ''),
    context: String(context || '').slice(0, 4000),
    reply: String(reply || ''),
  });
  await txDone(tx);
}

export async function getTrainingStats() {
  try {
    const db = await openDb();
    const [bars, verdicts, aiQa] = await Promise.all([
      countStore(db, 'bars'),
      getAllStore(db, 'verdicts'),
      countStore(db, 'ai_qa'),
    ]);
    const wins = verdicts.filter((v) => v.outcome === 'WIN').length;
    const losses = verdicts.filter((v) => v.outcome === 'LOSS').length;
    return { bars, verdicts: verdicts.length, aiQa, wins, losses, labeled: wins + losses };
  } catch {
    return { bars: 0, verdicts: 0, aiQa: 0, wins: 0, losses: 0, labeled: 0 };
  }
}

/**
 * Export personal training dataset as a downloadable JSONL file (SFT + outcome-labeled feature rows).
 */
export async function exportTrainingJsonl() {
  const db = await openDb();
  const [bars, verdicts, qas] = await Promise.all([
    getAllStore(db, 'bars'),
    getAllStore(db, 'verdicts'),
    getAllStore(db, 'ai_qa'),
  ]);

  const lines = [];
  for (const v of verdicts) {
    lines.push(JSON.stringify({ recordType: 'verdict_labeled', ...v }));
  }
  for (const q of qas) {
    lines.push(JSON.stringify({
      recordType: 'ai_sft',
      savedAt: q.savedAt,
      symbol: q.symbol,
      tf: q.tf,
      verdictAction: q.verdictAction,
      score: q.score,
      messages: [
        { role: 'system', content: 'You are InvestMant institutional trading analyst. Give concise BUY/SELL/WAIT verdict with Top 3 reasons, trap warning, and exact action.' },
        { role: 'user', content: `${q.question}\n\n${q.context}` },
        { role: 'assistant', content: q.reply },
      ],
    }));
  }
  // Include compact OHLCV sample groups per symbol|tf
  const bySym = new Map();
  for (const b of bars) {
    if (!bySym.has(b.symTf)) bySym.set(b.symTf, []);
    bySym.get(b.symTf).push([b.t, b.o, b.h, b.l, b.c, b.v]);
  }
  for (const [symTf, rows] of bySym.entries()) {
    rows.sort((a, b) => a[0] - b[0]);
    lines.push(JSON.stringify({ recordType: 'ohlcv_history', symTf, count: rows.length, rows }));
  }

  const blob = new Blob([lines.join('\n') + '\n'], { type: 'application/x-ndjson' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `investmant_agent_dataset_${new Date().toISOString().slice(0, 10)}.jsonl`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return { lines: lines.length, bars: bars.length, verdicts: verdicts.length, qas: qas.length };
}
