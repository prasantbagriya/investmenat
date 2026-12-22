// InvestMant Personal Trading Agent Dataset Recorder (IndexedDB, offline-first).
// Automatically saves OHLCV bar history, Solid Verdict feature snapshots, Gemini AI Q&A pairs,
// and auto-labels past BUY/SELL verdicts as WIN / LOSS when future candles hit TP1 or SL.

const DB_NAME = 'investmant_training_db';
const DB_VER = 1;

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
 * Save loaded OHLCV candles (latest up to maxSave bars per scan, deduplicated by symbol|tf|time).
 */
export async function saveBars(symbol, tf, bars, maxSave = 300) {
  if (!symbol || !tf || !bars?.time?.length) return 0;
  const db = await openDb();
  const n = bars.time.length;
  const start = Math.max(0, n - maxSave);
  const symTf = `${symbol}|${tf}`;
  const tx = db.transaction('bars', 'readwrite');
  const store = tx.objectStore('bars');
  for (let i = start; i < n; i++) {
    const t = bars.time[i];
    if (!Number.isFinite(t)) continue;
    store.put({
      id: `${symTf}|${t}`,
      symTf,
      symbol,
      tf,
      t,
      o: bars.open[i],
      h: bars.high[i],
      l: bars.low[i],
      c: bars.close[i],
      v: bars.volume?.[i] || 0,
    });
  }
  await txDone(tx);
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
