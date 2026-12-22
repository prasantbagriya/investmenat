// Persistent AI Analysis Memory & Delta Engine
// Remembers the last Deep Scan AND last Gemini AI response per symbol|timeframe,
// and computes exact rule-by-rule differences ("kya change hua vs last analysis?").

const STORE_KEY = 'investmant_last_analysis_v1';
const MAX_ENTRIES = 120;

function readAll() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORE_KEY) : null;
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function writeAll(map) {
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => (map[a]?.ts || 0) - (map[b]?.ts || 0));
      for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) delete map[k];
    }
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORE_KEY, JSON.stringify(map));
  } catch {}
}

export function getLastAnalysis(symbol, tf) {
  if (!symbol) return null;
  const map = readAll();
  return map[`${symbol}|${tf || '1D'}`] || null;
}

export function saveAnalysisSnapshot(record) {
  if (!record?.symbol) return null;
  const tf = record.tf || '1D';
  const k = `${record.symbol}|${tf}`;
  const map = readAll();
  const prev = map[k] || null;
  const next = {
    ...record,
    tf,
    ts: Date.now(),
    savedAt: new Date().toISOString(),
    // Preserve last Gemini AI reply if this scan is quant-only
    aiReply: record.aiReply !== undefined ? record.aiReply : (prev?.aiReply || ''),
    aiReplyAt: record.aiReply !== undefined ? new Date().toISOString() : (prev?.aiReplyAt || ''),
  };
  map[k] = next;
  writeAll(map);
  return { prev, next };
}

export function saveLastAiReply(symbol, tf, reply, question = '') {
  if (!symbol || !reply) return;
  const k = `${symbol}|${tf || '1D'}`;
  const map = readAll();
  const cur = map[k] || { symbol, tf: tf || '1D', ts: Date.now() };
  cur.aiReply = String(reply).replace(/\s+/g, ' ').trim().slice(0, 700);
  cur.aiQuestion = String(question || '').slice(0, 160);
  cur.aiReplyAt = new Date().toISOString();
  cur.ts = Date.now();
  map[k] = cur;
  writeAll(map);
}

/**
 * Compare current deep scan against the previously saved snapshot.
 * Tells the trader cleanly: FIRST / UPGRADED (beats previous!) / STILL_VALID / STABLE / DEGRADED / INVALIDATED.
 */
export function compareWithPrevious(prev, curr) {
  if (!prev || !curr) {
    return {
      hasPrev: false,
      status: 'FIRST',
      badge: 'FIRST SCAN (Baseline Saved)',
      beatPrevious: false,
      scoreDelta: 0,
      checklistDelta: 0,
      priceMovePct: 0,
      newlyPassed: [],
      newlyBroken: [],
      prevAction: null,
      prevScore: null,
      prevAiReply: '',
      summary: 'Baseline saved — next scan will compare every rule, plan & AI reply against this one.',
    };
  }

  const scoreDelta = (curr.score ?? 50) - (prev.score ?? 50);
  const checklistDelta = (curr.checklistPassed ?? 0) - (prev.checklistPassed ?? 0);
  const priceMovePct = prev.price > 0 && curr.price > 0 ? ((curr.price - prev.price) / prev.price) * 100 : 0;

  const prevMap = prev.checklistMap || {};
  const currMap = curr.checklistMap || {};
  const newlyPassed = [];
  const newlyBroken = [];
  for (const [label, ok] of Object.entries(currMap)) {
    if (ok && prevMap[label] === false) newlyPassed.push(label);
    if (!ok && prevMap[label] === true) newlyBroken.push(label);
  }

  const pAct = prev.action || 'WAIT';
  const cAct = curr.action || 'WAIT';
  const prevPlanRr = prev.plan?.rr || 0;
  const currPlanRr = curr.plan?.rr || 0;

  let status = 'STABLE';
  let badge = 'SAME AS LAST';
  let beatPrevious = false;
  let summary = '';

  const convPrev = Math.abs((prev.score ?? 50) - 50) + (prev.checklistPassed ?? 0) * 4;
  const convCurr = Math.abs((curr.score ?? 50) - 50) + (curr.checklistPassed ?? 0) * 4;

  if ((pAct === 'BUY' || pAct === 'SELL') && cAct !== pAct) {
    status = 'INVALIDATED';
    badge = cAct === 'WAIT' ? `${pAct} → WAIT (INVALIDATED)` : `FLIP: ${pAct} → ${cAct}`;
    summary = `Previous ${pAct} (${prev.score}/100) no longer holds — now ${cAct} (${curr.score}/100).`;
  } else if (pAct === 'WAIT' && (cAct === 'BUY' || cAct === 'SELL')) {
    status = 'UPGRADED';
    badge = `NEW ${cAct} (Beats Last WAIT!)`;
    beatPrevious = true;
    summary = `Setup upgraded from WAIT (${prev.score}) to ${cAct} (${curr.score}) · SMC ${prev.checklistPassed ?? 0}→${curr.checklistPassed ?? 0}/9.`;
  } else if ((cAct === 'BUY' || cAct === 'SELL') && cAct === pAct) {
    if (convCurr > convPrev + 3 || currPlanRr > prevPlanRr + 0.25) {
      status = 'UPGRADED';
      badge = `${cAct} STRONGER (Beats Last!)`;
      beatPrevious = true;
      summary = `${cAct} thesis got stronger (${prev.score}→${curr.score}, SMC ${prev.checklistPassed ?? 0}→${curr.checklistPassed ?? 0}/9).`;
    } else if (convCurr < convPrev - 6) {
      status = 'DEGRADED';
      badge = `${cAct} WEAKENING`;
      summary = `${cAct} still active but weaker than last scan (${prev.score}→${curr.score}). Tighten risk.`;
    } else {
      status = 'STILL_VALID';
      badge = `${cAct} STILL VALID`;
      beatPrevious = true;
      summary = `Previous ${cAct} thesis is still holding (score ${prev.score}→${curr.score}, Δprice ${priceMovePct >= 0 ? '+' : ''}${priceMovePct.toFixed(2)}%).`;
    }
  } else if (convCurr >= convPrev + 6 || checklistDelta >= 2) {
    status = 'IMPROVING';
    badge = 'WAIT (Improving ↑)';
    summary = `Still WAIT, but setup quality improved (+${checklistDelta} SMC step(s), score ${prev.score}→${curr.score}).`;
  } else {
    status = 'STABLE';
    badge = `${cAct} (No Major Change)`;
    summary = `Score ${prev.score}→${curr.score} (${scoreDelta >= 0 ? '+' : ''}${scoreDelta}) · SMC ${prev.checklistPassed ?? 0}→${curr.checklistPassed ?? 0}/9 · Δprice ${priceMovePct >= 0 ? '+' : ''}${priceMovePct.toFixed(2)}%.`;
  }

  return {
    hasPrev: true,
    status,
    badge,
    beatPrevious,
    scoreDelta,
    checklistDelta,
    priceMovePct,
    newlyPassed,
    newlyBroken,
    prevAction: pAct,
    prevScore: prev.score ?? 50,
    prevChecklist: `${prev.checklistPassed ?? 0}/${prev.checklistTotal ?? 9}`,
    prevTradeType: prev.tradeType || '',
    prevPlan: prev.plan || null,
    prevSavedAt: prev.savedAt || '',
    prevAiReply: prev.aiReply || '',
    prevAiReplyAt: prev.aiReplyAt || '',
    summary,
  };
}
