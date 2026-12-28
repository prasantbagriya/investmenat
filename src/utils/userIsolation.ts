const ACTIVE_UID_KEY = 'investmant_active_uid';

// Any un-scoped localStorage key that holds per-user data, tokens, watchlists, or caches.
const USER_SCOPED_PREFIXES = [
  'upstox_',
  'groww_',
  'angel_',
  'dhan_',
  'kite_',
  'zerodha_',
  'kotak_',
  'fyers_',
  'binance_',
  'broker_vault_',
  'google_',
  'aiDemo_',
  'demo_',
  'mws_',
  'mws.',
  'tvNative',
  'tvChart',
  'tv_',
  'smart',
  'tax_',
  'trustvalot-',
  'crypto_',
  'quicko_',
  'oauth_',
  'tx_',
  'pay_',
  'goals_',
  'limits_',
  'holdings_',
  'realized_trades_',
  'sips_',
  'fds_',
  'watchlist_',
  'settings_',
  'bankAccounts_',
  'physicalAssets_',
  'recurringBills_',
  'ccBills_',
  'ccEmis_',
  'propFirm',
];

const USER_SCOPED_EXACT = new Set([
  'gemini_api_key',
  'custom_gemini_api_key',
  'custom_google_client_id',
  'custom_google_access_token',
  'googleSheetsAutoPush',
  'isOfflineMode',
  'guest_user_id',
  'lastActiveTab',
  'lastInstrumentKey',
  'lastInputKey',
  'last_instrument_key',
  'last_input_key',
  'investmant_google_access_token',
  'investmant_google_token_expiry',
  'investmant_autodemo_admin_token',
]);

function shouldClearKey(key: string): boolean {
  if (USER_SCOPED_EXACT.has(key)) return true;
  return USER_SCOPED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function clearUserBrowserState() {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && shouldClearKey(k)) toRemove.push(k);
    }
    for (const k of toRemove) window.localStorage.removeItem(k);
  } catch {
    // ignore storage errors in restricted webviews
  }
  try {
    window.sessionStorage.removeItem('investmant_unlocked');
    window.sessionStorage.removeItem('investmant_autodemo_admin_token');
    const sessRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && shouldClearKey(k)) sessRemove.push(k);
    }
    for (const k of sessRemove) window.sessionStorage.removeItem(k);
  } catch {
    // ignore
  }
}

/**
 * Ensures a newly signed-in Google user NEVER sees cached localStorage / sessionStorage
 * data left behind by a previous Google user on the same device/browser.
 */
export function enforceActiveBrowserUser(uid: string): { switched: boolean; previousUid: string | null } {
  if (typeof window === 'undefined' || !uid) return { switched: false, previousUid: null };
  try {
    const prevUid = window.localStorage.getItem(ACTIVE_UID_KEY);
    if (prevUid && prevUid !== uid) {
      clearUserBrowserState();
      window.localStorage.setItem(ACTIVE_UID_KEY, uid);
      return { switched: true, previousUid: prevUid };
    }
    if (!prevUid) {
      // First login under strict isolation: wipe any legacy un-scoped data left from guest/prior builds
      clearUserBrowserState();
      window.localStorage.setItem(ACTIVE_UID_KEY, uid);
      return { switched: true, previousUid: null };
    }
    return { switched: false, previousUid: prevUid };
  } catch {
    return { switched: false, previousUid: null };
  }
}

export function clearActiveBrowserUser() {
  clearUserBrowserState();
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACTIVE_UID_KEY);
  } catch {
    // ignore
  }
}
