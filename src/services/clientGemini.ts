import { auth } from '../firebase';

/**
 * Client-side Gemini AI Service:
 * 1) Uses user's personal BYOK key from localStorage (if set)
 * 2) Otherwise routes through the owner-authenticated Cloudflare Worker proxy
 *    (/api/ai/generate, where GEMINI_API_KEY lives encrypted as a Wrangler secret).
 */

const WORKER_AI_URL = 'https://investmant-autodemo-cron.prashantbagriya7877.workers.dev/api/ai/generate';

// Optional BYOK Gemini key from localStorage only (NEVER embed secrets in client bundle!)
export const getApiKey = (): string => {
  if (typeof window !== 'undefined') {
    const custom = localStorage.getItem('custom_gemini_api_key');
    if (custom && custom.trim()) return custom.trim();
  }
  return '';
};
export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'];

function extractGeminiText(data: any): string {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p: any) => p && !p.thought && typeof p.text === 'string')
    .map((p: any) => p.text)
    .join('')
    .trim();
}

export async function testGeminiApiKey(keyToTest?: string): Promise<{ success: boolean; message: string }> {
  const key = (keyToTest || getApiKey()).trim();
  if (!key) {
    return { success: false, message: 'Gemini API key is empty. Please enter your personal key.' };
  }
  let lastMsg = '';
  for (const modelName of GEMINI_FALLBACK_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined,
        body: JSON.stringify({ contents: [{ parts: [{ text: 'Hello' }] }] })
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        lastMsg = errJson?.error?.message || `HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403 || /not valid|expired/i.test(lastMsg)) {
          return { success: false, message: lastMsg };
        }
        continue;
      }

      const data = await res.json();
      const reply = extractGeminiText(data);
      if (reply) {
        return { success: true, message: `Connected successfully to ${modelName}!` };
      }
      lastMsg = 'Empty response received from Gemini.';
    } catch (err: any) {
      lastMsg = err?.message || 'Network error while testing Gemini API.';
    }
  }
  return { success: false, message: lastMsg || 'Could not connect to Gemini.' };
}

async function callWorkerGeminiProxy(payload: any): Promise<string> {
  let tok = '';
  try {
    if (auth.currentUser) tok = await auth.currentUser.getIdToken();
  } catch {}
  if (!tok && typeof window !== 'undefined') {
    try { tok = (sessionStorage.getItem('investmant_autodemo_admin_token') || localStorage.getItem('investmant_autodemo_admin_token') || '').trim(); } catch {}
  }
  if (!tok) {
    throw new Error('AI proxy ke liye owner Google login karein ya Settings ➔ Gemini AI mein apni key add karein.');
  }
  const res = await fetch(WORKER_AI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(22000) : undefined,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok || !data?.text) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return String(data.text);
}

async function callGeminiRest(payload: any): Promise<any> {
  const apiKey = getApiKey();
  if (!apiKey) {
    return await callWorkerGeminiProxy(payload);
  }

  let lastErrMsg = '';
  for (const modelName of GEMINI_FALLBACK_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const data = await res.json();
        const text = extractGeminiText(data);
        if (text) return text;
        lastErrMsg = 'Empty response received from Gemini.';
      } else {
        const errData = await res.json().catch(() => null);
        lastErrMsg = errData?.error?.message || `HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403 || /not valid|api key expired/i.test(lastErrMsg)) {
          throw new Error(`Personal Gemini API key invalid/expired hai (${lastErrMsg}). Settings ➔ Gemini AI mein nayi key save karein.`);
        }
      }
    } catch (e: any) {
      const msg = e?.message || String(e);
      if (/invalid\/expired/i.test(msg)) throw e;
      lastErrMsg = msg;
    }
  }

  try {
    return await callWorkerGeminiProxy(payload);
  } catch (proxyErr: any) {
    const detail = [lastErrMsg, proxyErr?.message].filter(Boolean).join(' · ');
    throw new Error(detail ? `Gemini AI failed — ${detail}` : 'Empty response received from Gemini.');
  }
}

export async function clientChat(message: string, context: string = ''): Promise<{ reply: string }> {
  const prompt = `You are a highly professional, expert AI Financial Assistant for the app InvestMant.
Context of user's current finances (bank balances, recent transactions, assets, net worth):
${context}

User's Query: ${message}

Provide a concise, highly analytical, and tailored response. Use clear markdown formatting (bolding, lists) to make it easy to read.`;

  const text = await callGeminiRest({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2 }
  });

  return { reply: text };
}

export async function clientAnalyzeChart(question: string, chartContext: string): Promise<{ reply: string }> {
  const prompt = `You are InvestMant's decisive institutional trading analyst. Behind the scenes you know SMC/ICT, IFVG, BPR, Breakers, IDM, Supply/Demand, Candlesticks, Chart Patterns, Bollinger Squeeze, MACD Histogram, RSI, ATR Stops, Kelly/1% Risk, Crypto OI/Funding, and Forex Factory News.

CRITICAL ANTI-CONFUSION RULE:
The trader wants ZERO indicator soup and NO confusing wall of text. Note the score scale carefully: 0 = Max Bearish, 50 = Neutral, 100 = Max Bullish (so 29/100 means STRONG BEARISH, NOT "weak"!). Align with RULE SOLID VERDICT unless a critical trap (like imminent High-Impact news or sitting directly on strong opposing HTF OB without trigger) clearly justifies downgrading to WAIT — and if you downgrade, explicitly explain why in 1 line so the trader is never confused. Output ONLY these 4 ultra-short sections (max ~140 words total):

### Decision
One bold line: **BUY**, **SELL**, or **WAIT (No Trade)** + 1-line confidence reason.

### Kyu ho sakta hai? (Top 3 Solid Reasons)
- Exactly 3 short, strong bullets explaining the real cause behind the move (never list 15 indicators).

### Risk / Trap
- 1–2 short bullets: what could invalidate this or trap retail traders (e.g. unswept IDM, BB Squeeze before breakout, news event, weak trigger).

### Exact Action
- If BUY/SELL: Entry, Stop (strictly outside zone), TP1, R:R (with breakeven WR%), 1 line.
- If WAIT: Exact price/candle trigger needed before entering, 1 line.

Formatting rules:
- Use clean headings (### ) and short bullets (-). Never output horizontal rules (---), raw tables, or LaTeX ($...$).
- Respond in simple Hinglish if asked in Hinglish, else crisp plain English.
- End with one short line: Educational analysis only, not financial advice.

Live Market Intelligence:
${chartContext}

User Question: ${question}`;

  const text = await callGeminiRest({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2 }
  });
  return { reply: text };
}

if (typeof window !== 'undefined') {
  window.addEventListener('message', async (ev: MessageEvent) => {
    if (ev.origin !== window.location.origin || !ev.source) return;
    const d = ev.data;
    if (!d || !d.requestId) return;
    const target = ev.source as Window;
    if (d.type === 'INVESTMANT_AI_CHART_ASK') {
      try {
        const res = await clientAnalyzeChart(String(d.question || 'Analyze this chart').slice(0, 4000), String(d.context || '').slice(0, 16000));
        target.postMessage({ type: 'INVESTMANT_AI_CHART_REPLY', requestId: d.requestId, reply: res.reply }, ev.origin);
      } catch (err: any) {
        target.postMessage({ type: 'INVESTMANT_AI_CHART_REPLY', requestId: d.requestId, error: err?.message || 'AI analysis failed' }, ev.origin);
      }
    } else if (d.type === 'INVESTMANT_FF_CALENDAR_REQ') {
      try {
        const { fetchForexFactoryCalendar } = await import('./forexFactoryService');
        const events = await fetchForexFactoryCalendar();
        target.postMessage({ type: 'INVESTMANT_FF_CALENDAR_RES', requestId: d.requestId, events }, ev.origin);
      } catch {
        target.postMessage({ type: 'INVESTMANT_FF_CALENDAR_RES', requestId: d.requestId, events: [] }, ev.origin);
      }
    }
  });
}

export async function clientParseSms(
  smsText: string,
  pendingPayments: any[] = [],
  recurringBills: any[] = [],
  bankAccounts: any[] = []
): Promise<any> {
  const pendingList = pendingPayments.map((p: any) => `[ID: ${p.id}] ${p.person} owes/owed ₹${p.amount} on ${p.dueDate}`).join('\n');
  const billsList = recurringBills.map((b: any) => `[ID: ${b.id}] ${b.title} of ₹${b.amount} due on ${b.nextDueDate}`).join('\n');
  const bankAccsList = bankAccounts.map((b: any) => `[ID: ${b.id}] ${b.bankName} (${b.accountName} - ${b.accountNumber || ''})`).join('\n');

  const prompt = `You are an expert Automation Architect and Financial Data Parser. Your task is to extract transaction data from a raw bank SMS/Email and map it to a predefined JSON schema for my Personal Finance Manager.

Input SMS: ${smsText}

Available Pending Payments:
${pendingList || 'None'}

Available Recurring Bills:
${billsList || 'None'}

Available Bank Accounts:
${bankAccsList || 'None'}

Rules:
Extract: Amount, Transaction Type (Credit/Debit), Date, Payee/Merchant, and Transaction Reference Number.
Detail Extraction: Explicitly capture the Name of the sender/receiver and the UPI ID if present.
Categorize: Based on the description, automatically assign a category (e.g., 'Business', 'Trading', 'Shopping', 'Institutional', 'Utilities', 'Dining Out', 'Groceries', 'Entertainment', 'Housing', 'Transportation').
Format: Output the result as a strict JSON object without markdown formatting or code blocks.
Alignment: Ensure the data maps directly to my database schema: { "transaction_id": "", "amount": 0.00, "type": "CR/DR", "category": "", "merchant": "", "description": "", "matched_pending_id": "", "matched_recurring_id": "", "matched_bank_account_id": "" }. The "description" should combine the Merchant Name, UPI ID, and Reference Number in a clean readable format.
Cleanse: Remove any extra text, disclaimers, or noise from the input.
Matching Pending/Bills: If the SMS perfectly matches the amount and context of an available Pending Payment, set its ID in "matched_pending_id". If it matches a Recurring Bill, set its ID in "matched_recurring_id". Otherwise leave them blank strings.
Matching Bank Account: Identify which Bank Account this SMS belongs to by checking the bank name (e.g. HDFC, SBI) or the account number suffix (e.g. a/c XX1234). If it matches, set its ID in "matched_bank_account_id". Otherwise leave blank.
If the input is for Trading (e.g., deposits to a Brokerage/Prop Firm), tag it as 'Investment/Trading' category specifically. Output ONLY raw JSON.`;

  const text = await callGeminiRest({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1 }
  });

  const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  return JSON.parse(clean);
}

export async function clientParseReceipt(base64Image: string): Promise<{ result: string }> {
  const prompt = `You are an expert OCR and financial data extractor. You are provided with an image of a receipt or bill.
Extract the transaction details and output EXACTLY a JSON object with this structure:
{
  "amount": number (total amount of the bill),
  "date": "YYYY-MM-DD" (extract date if visible, else leave blank),
  "category": "Food" | "Transport" | "Shopping" | "Utilities" | "Other" (guess based on the receipt),
  "note": "Vendor name or short description"
}
Output ONLY the raw JSON object, without any markdown blocks or formatting.`;

  const text = await callGeminiRest({
    contents: [{
      parts: [
        { inline_data: { mime_type: 'image/jpeg', data: base64Image } },
        { text: prompt }
      ]
    }],
    generationConfig: { temperature: 0.1 }
  });

  const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').replace(/```/g, '').trim();
  return { result: clean };
}

export async function clientParseSubscriptions(emailSnippets: string): Promise<{ result: string }> {
  const prompt = `You are an AI that extracts recurring subscriptions from email snippets.
Here are recent emails that match 'subscription' or 'invoice':
${emailSnippets}

Extract any active recurring subscriptions. Output EXACTLY a JSON array of objects:
[{
  "name": "Netflix, Spotify, AWS, etc.",
  "amount": number (monthly cost in INR or local currency),
  "category": "Entertainment, Software, Utility, etc.",
  "dueDate": "YYYY-MM-DD" (guess next billing date if mentioned, else leave blank)
}]
Output ONLY the raw JSON array, without any markdown blocks or formatting.`;

  const text = await callGeminiRest({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1 }
  });

  const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').replace(/```/g, '').trim();
  return { result: clean };
}

export async function clientParseCsv(csvText: string, bankAccounts: any[] = []): Promise<{ transactions: any[] }> {
  const bankContext = bankAccounts && bankAccounts.length > 0 
    ? `Available bank accounts:\n${bankAccounts.map((b: any) => `- ID: ${b.id}, Name: ${b.bankName}, Number: ${b.accountNumber}`).join('\n')}\nAssign matched ID to "matched_bank_account_id".`
    : '';

  const prompt = `You are a strict financial transaction parser. You are given the raw text contents of a bank statement CSV.
Your job is to extract all the transactions and return them as a JSON array.
${bankContext}

Output a JSON array where each element has this exact structure:
[{
  "date": "YYYY-MM-DD",
  "amount": number (positive),
  "type": "income" or "expense",
  "category": "Food" | "Transport" | "Shopping" | "Utilities" | "Trading" | "Salary" | "Investment" | "Entertainment" | "Healthcare" | "Transfer" | "Other",
  "note": "A short, clean description of the transaction",
  "matched_bank_account_id": "string ID or null"
}]
Output ONLY the raw JSON array, without markdown.
Raw CSV Text:
${csvText.slice(0, 10000)}
`;

  const text = await callGeminiRest({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1 }
  });

  const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').replace(/```/g, '').trim();
  return { transactions: JSON.parse(clean) };
}
