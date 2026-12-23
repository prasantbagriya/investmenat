import type { Transaction, Holding, Sip, Fd } from '../types';

/** Neutralize spreadsheet formula injection (CWE-1236) and quote CSV fields safely. */
export function sanitizeCsvCell(raw: unknown): string {
  let str = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function getIstDateStamp(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function downloadCsvBlob(csvContent: string, filename: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Utility to convert transactions lists into a valid downloadable CSV string
 */
export function exportTransactionsToCSV(transactions: Transaction[]) {
  if (transactions.length === 0) {
    alert("No transactions log available to export!");
    return;
  }

  const headers = ['ID', 'Type', 'Category', 'Amount', 'Date', 'Notes'];
  const rows = transactions.map(t => [
    sanitizeCsvCell(t.id),
    sanitizeCsvCell((t.type || '').toUpperCase()),
    sanitizeCsvCell(t.category || ''),
    sanitizeCsvCell(typeof t.amount === 'number' && Number.isFinite(t.amount) ? t.amount.toFixed(2) : Number(t.amount || 0).toFixed(2)),
    sanitizeCsvCell(t.date || ''),
    sanitizeCsvCell(t.notes || '')
  ]);

  const csvContent = [
    headers.join(','),
    ...rows.map(r => r.join(','))
  ].join('\n');

  downloadCsvBlob(csvContent, `financial_transactions_export_${getIstDateStamp()}.csv`);
}

export function exportFullLedgerToCSV(
  transactions: Transaction[],
  holdings: Holding[],
  sips: Sip[],
  fds: Fd[]
) {
  let csvContent = "INVESTMANT FULL LEDGER EXPORT\n\n";

  csvContent += "=== TRANSACTIONS ===\n";
  csvContent += "ID,Type,Category,Amount,Date,Notes\n";
  transactions.forEach(t => {
    csvContent += [
      sanitizeCsvCell(t.id || ''),
      sanitizeCsvCell(t.type || ''),
      sanitizeCsvCell(t.category || ''),
      sanitizeCsvCell(Number.isFinite(Number(t.amount)) ? Number(t.amount).toFixed(2) : '0.00'),
      sanitizeCsvCell(t.date || ''),
      sanitizeCsvCell(t.notes || '')
    ].join(',') + '\n';
  });

  csvContent += "\n=== CURRENT STOCK, MF & CRYPTO HOLDINGS ===\n";
  csvContent += "Symbol/Code/Asset,Type,Quantity,Buy Price,Buy Date\n";
  holdings.forEach(h => {
    csvContent += [
      sanitizeCsvCell(h.symbol || h.schemeCode || h.name || ''),
      sanitizeCsvCell(h.type || ''),
      sanitizeCsvCell(h.quantity ?? 0),
      sanitizeCsvCell(h.buyPrice ?? 0),
      sanitizeCsvCell(h.buyDate || '')
    ].join(',') + '\n';
  });

  csvContent += "\n=== ACTIVE SIPs ===\n";
  csvContent += "Name,Amount,SIP Recurring Day\n";
  sips.forEach(s => {
    csvContent += [
      sanitizeCsvCell(s.name || ''),
      sanitizeCsvCell(s.amount ?? 0),
      sanitizeCsvCell(s.sipDate ?? '')
    ].join(',') + '\n';
  });

  csvContent += "\n=== ACTIVE FIXED DEPOSITS ===\n";
  csvContent += "Bank,Principal,Interest Rate,Maturity Date\n";
  fds.forEach(f => {
    csvContent += [
      sanitizeCsvCell(f.bankName || ''),
      sanitizeCsvCell(f.principal ?? 0),
      sanitizeCsvCell(`${f.interestRate ?? 0}%`),
      sanitizeCsvCell(f.maturityDate || '')
    ].join(',') + '\n';
  });

  downloadCsvBlob(csvContent, `investmant_full_ledger_${getIstDateStamp()}.csv`);
}
