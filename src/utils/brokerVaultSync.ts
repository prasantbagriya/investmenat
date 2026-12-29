import { auth } from '../firebase';

const AUTODEMO_WORKER_URL = 'https://investmant-autodemo-cron.prashantbagriya7877.workers.dev';
const VAULT_BROKERS = ['upstox', 'groww', 'angel', 'dhan', 'zerodha', 'kotak', 'fyers', 'binance', 'binance_web3'] as const;

export type VaultBrokerId = (typeof VAULT_BROKERS)[number];
export type BrokerVaultMeta = Partial<Record<VaultBrokerId, number | null>>;

async function getOwnerAuthHeaders(): Promise<Record<string, string> | null> {
  try {
    const user = auth.currentUser;
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) return { Authorization: `Bearer ${idToken}` };
    }
  } catch {
    // fall through to optional admin session token
  }
  try {
    const adminTok = (sessionStorage.getItem('investmant_autodemo_admin_token') || '').trim();
    if (adminTok) return { 'X-Admin-Token': adminTok };
  } catch {}
  return null;
}

/**
 * Syncs all 6 broker tokens from the owner-only encrypted Cloudflare D1 vault
 * into same-origin localStorage so Charts (iframe) and Broker Manager always match.
 * Stores only non-secret timestamps in `localStorage.broker_vault_meta`.
 */
export async function syncAllBrokerVaultsToLocal(): Promise<{ ok: boolean; meta: BrokerVaultMeta; restored: string[] }> {
  const headers = await getOwnerAuthHeaders();
  if (!headers) return { ok: false, meta: {}, restored: [] };

  const meta: BrokerVaultMeta = {};
  const restored: string[] = [];

  await Promise.all(
    VAULT_BROKERS.map(async (broker) => {
      try {
        const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/vault/${broker}`, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (!json?.ok || !json?.hasToken || !json?.data) {
          meta[broker] = null;
          return;
        }
        meta[broker] = Number(json.updatedAt) || Date.now();
        const d = json.data;
        if (broker === 'upstox') {
          if (d.token && !localStorage.getItem('upstox_access_token')) {
            localStorage.setItem('upstox_access_token', String(d.token).trim());
            restored.push('upstox');
          }
          if (d.apiKey && !localStorage.getItem('upstox_api_key')) {
            localStorage.setItem('upstox_api_key', String(d.apiKey).trim());
          }
          if (d.apiSecret) {
            try { sessionStorage.setItem('upstox_api_secret', String(d.apiSecret).trim()); } catch {}
            localStorage.removeItem('upstox_api_secret');
          }
        } else if (broker === 'groww') {
          if (d.accessToken && !localStorage.getItem('groww_access_token')) {
            localStorage.setItem('groww_access_token', String(d.accessToken).trim());
            restored.push('groww');
          }
          if (d.apiKey && !localStorage.getItem('groww_api_key')) localStorage.setItem('groww_api_key', String(d.apiKey).trim());
          if (d.apiSecret) {
            try { sessionStorage.setItem('groww_api_secret', String(d.apiSecret).trim()); } catch {}
            localStorage.removeItem('groww_api_secret');
          }
        } else if (broker === 'angel') {
          if (d.jwtToken && !localStorage.getItem('angel_access_token')) {
            localStorage.setItem('angel_access_token', String(d.jwtToken).trim());
            restored.push('angel');
          }
          if (d.apiKey && !localStorage.getItem('angel_api_key')) localStorage.setItem('angel_api_key', String(d.apiKey).trim());
          if (d.clientCode && !localStorage.getItem('angel_client_code')) localStorage.setItem('angel_client_code', String(d.clientCode).trim());
        } else if (broker === 'dhan') {
          if (d.accessToken && !localStorage.getItem('dhan_access_token')) {
            localStorage.setItem('dhan_access_token', String(d.accessToken).trim());
            restored.push('dhan');
          }
          if (d.clientId && !localStorage.getItem('dhan_client_id')) localStorage.setItem('dhan_client_id', String(d.clientId).trim());
        } else if (broker === 'zerodha') {
          if (d.accessToken && !localStorage.getItem('kite_access_token')) {
            localStorage.setItem('kite_access_token', String(d.accessToken).trim());
            restored.push('zerodha');
          }
          if (d.apiKey && !localStorage.getItem('kite_api_key')) localStorage.setItem('kite_api_key', String(d.apiKey).trim());
          if (d.apiSecret) {
            try { sessionStorage.setItem('kite_api_secret', String(d.apiSecret).trim()); } catch {}
            localStorage.removeItem('kite_api_secret');
          }
        } else if (broker === 'binance') {
          if (d.apiKey && !localStorage.getItem('binance_api_key')) {
            localStorage.setItem('binance_api_key', String(d.apiKey).trim());
            restored.push('binance');
          }
          if (d.apiSecret && !localStorage.getItem('binance_api_secret')) localStorage.setItem('binance_api_secret', String(d.apiSecret).trim());
        } else if (broker === 'binance_web3') {
          if (d.apiKey && !localStorage.getItem('binance_web3_api_key')) {
            localStorage.setItem('binance_web3_api_key', String(d.apiKey).trim());
            restored.push('binance_web3');
          }
          if (d.apiSecret && !localStorage.getItem('binance_web3_api_secret')) localStorage.setItem('binance_web3_api_secret', String(d.apiSecret).trim());
          if (d.walletAddress && !localStorage.getItem('binance_web3_wallet_address')) localStorage.setItem('binance_web3_wallet_address', String(d.walletAddress).trim());
          if (d.chainId && !localStorage.getItem('binance_web3_chain_id')) localStorage.setItem('binance_web3_chain_id', String(d.chainId).trim());
        } else if (broker === 'kotak') {
          if (d.consumerKey && !localStorage.getItem('kotak_consumer_key')) localStorage.setItem('kotak_consumer_key', String(d.consumerKey).trim());
          if (d.ucc && !localStorage.getItem('kotak_ucc')) localStorage.setItem('kotak_ucc', String(d.ucc).trim());
          if (d.baseUrl && !localStorage.getItem('kotak_base_url')) localStorage.setItem('kotak_base_url', String(d.baseUrl).trim());
          if (d.tradingSid && !localStorage.getItem('kotak_trading_sid')) localStorage.setItem('kotak_trading_sid', String(d.tradingSid).trim());
          if (d.tradingToken && !localStorage.getItem('kotak_trading_token')) {
            localStorage.setItem('kotak_trading_token', String(d.tradingToken).trim());
            restored.push('kotak');
          }
        } else if (broker === 'fyers') {
          if (d.appId && !localStorage.getItem('fyers_app_id')) localStorage.setItem('fyers_app_id', String(d.appId).trim());
          if (d.secretId) {
            try { sessionStorage.setItem('fyers_secret_id', String(d.secretId).trim()); } catch {}
            localStorage.removeItem('fyers_secret_id');
          }
          if (d.refreshToken && !localStorage.getItem('fyers_refresh_token')) localStorage.setItem('fyers_refresh_token', String(d.refreshToken).trim());
          if (d.accessToken && !localStorage.getItem('fyers_access_token')) {
            localStorage.setItem('fyers_access_token', String(d.accessToken).trim());
            restored.push('fyers');
          }
        }
      } catch {
        // Ignore transient per-broker sync errors
      }
    }),
  );

  try {
    localStorage.setItem('broker_vault_meta', JSON.stringify(meta));
  } catch {}

  return { ok: true, meta, restored };
}
