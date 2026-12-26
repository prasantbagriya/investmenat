import type { Holding } from '../types';

export interface NetWorthInput {
  holdings?: Holding[];
  livePrices?: Record<string, any>;
  fds?: Array<{ principal?: number }>;
  sips?: Array<{ startDate?: string; sipDate?: number; amount?: number }>;
  bankAccounts?: Array<{
    accountType?: string;
    currentBalance?: number;
    currency?: string;
    cryptoBalances?: Record<string, number>;
  }>;
  physicalAssets?: Array<{ currentValue?: number }>;
  brokerFunds?: { totalAvailable?: number } | null;
  pendingPayments?: Array<{ type?: string; completed?: boolean; amount?: number }>;
  ccBills?: Array<{ isPaid?: boolean; amount?: number }>;
  ccEmis?: Array<{ totalMonths?: number; paidMonths?: number; emiAmount?: number }>;
  ledgerCash?: number;
  manualSavings?: number;
  manualGold?: number;
  manualProperty?: number;
  manualCarLoan?: number;
  manualHomeLoan?: number;
  usdInr?: number;
}

export interface NetWorthResult {
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  holdingsValue: number;
  physicalAssetsValue: number;
  cashAndBanks: number;
}

/**
 * Single canonical Net Worth calculator shared across Dashboard and Analytics.
 * Avoids double-counting manual localStorage gold/property when Firestore physicalAssets exist,
 * uses livePrices for holdings when available, and applies one consistent USD/INR fallback (88).
 */
export function computeNetWorth(input: NetWorthInput): NetWorthResult {
  const usdInr = Number(input.usdInr) > 0 ? Number(input.usdInr) : 88;
  const livePrices = input.livePrices || {};

  const holdingsValue = (input.holdings || []).reduce((sum, h) => {
    const key =
      h.type === 'stock'
        ? `stock_${h.symbol}`
        : h.type === 'crypto'
          ? `crypto_${h.name || h.symbol}`
          : `mf_${h.schemeCode}`;
    const px = Number(livePrices[key]?.currentPrice) || Number(h.buyPrice) || 0;
    return sum + px * (Number(h.quantity) || 0);
  }, 0);

  const fdsValue = (input.fds || []).reduce((sum, f) => sum + (Number(f.principal) || 0), 0);

  const bankValue = (input.bankAccounts || []).reduce((sum, acc) => {
    if (acc.accountType === 'Crypto Wallet' && acc.cryptoBalances) {
      let cVal = 0;
      for (const [coin, amt] of Object.entries(acc.cryptoBalances)) {
        const n = Number(amt) || 0;
        if (coin === 'USDT' || coin === 'USD') cVal += n * usdInr;
        else if (livePrices[`crypto_${coin}`]?.currentPrice) cVal += n * Number(livePrices[`crypto_${coin}`].currentPrice);
      }
      return sum + cVal;
    }
    const bal = Number(acc.currentBalance) || 0;
    return sum + (acc.currency === 'USD' || acc.currency === 'USDT' ? bal * usdInr : bal);
  }, 0);

  const physicalAssetsValue = (input.physicalAssets || []).reduce(
    (sum, a) => sum + (Number(a.currentValue) || 0),
    0,
  );
  // Only include legacy manual Gold/Property when no Firestore physicalAssets are tracked (prevents double-counting!)
  const manualFallbackAssets =
    (Number(input.manualSavings) || 0) +
    (physicalAssetsValue > 0 ? 0 : (Number(input.manualGold) || 0) + (Number(input.manualProperty) || 0));

  const brokerCash = Number(input.brokerFunds?.totalAvailable) || 0;
  const ledgerCash = Number(input.ledgerCash) || 0;
  const receivables = (input.pendingPayments || [])
    .filter((p) => p.type === 'owed' && !p.completed)
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const totalAssets =
    holdingsValue +
    fdsValue +
    bankValue +
    physicalAssetsValue +
    manualFallbackAssets +
    brokerCash +
    Math.max(0, ledgerCash) +
    receivables;

  const payables = (input.pendingPayments || [])
    .filter((p) => p.type === 'owe' && !p.completed)
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const ccDebt = (input.ccBills || [])
    .filter((b) => !b.isPaid)
    .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  const emiDebt = (input.ccEmis || []).reduce(
    (sum, e) => sum + Math.max(0, (Number(e.totalMonths) || 0) - (Number(e.paidMonths) || 0)) * (Number(e.emiAmount) || 0),
    0,
  );
  const loans = (Number(input.manualCarLoan) || 0) + (Number(input.manualHomeLoan) || 0);
  const negLedger = ledgerCash < 0 ? Math.abs(ledgerCash) : 0;

  const totalLiabilities = payables + ccDebt + emiDebt + loans + negLedger;
  return {
    totalAssets,
    totalLiabilities,
    netWorth: totalAssets - totalLiabilities,
    holdingsValue,
    physicalAssetsValue,
    cashAndBanks: bankValue + brokerCash + Math.max(0, ledgerCash),
  };
}
