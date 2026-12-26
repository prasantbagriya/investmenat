import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Building2, Key, Link as LinkIcon, CheckCircle2, AlertCircle, 
  RefreshCw, TrendingUp, BarChart3, ShieldCheck, Eye, EyeOff, Copy
} from 'lucide-react';
import InfoTooltip from './InfoTooltip';
import { proxyFetch } from '../utils/proxyFetch';
import { Link } from 'react-router-dom';
import { upstoxApi } from '../services/upstoxApi';
import { getBinanceAccountBalances } from '../services/binanceApi';
import { binanceWeb3Api, WEB3_CHAIN_OPTIONS } from '../services/binanceWeb3Api';
import { growwApi } from '../services/growwApi';
import { auth } from '../firebase';
import toast from 'react-hot-toast';

const AUTODEMO_WORKER_URL = 'https://investmant-autodemo-cron.prashantbagriya7877.workers.dev';
const MARKET_PROXY_URL = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';

interface BrokerManagerProps {
  user: any;
}

export default function BrokerManager({ user }: BrokerManagerProps) {
  const readSessionSecret = (k: string) => {
    try {
      const s = sessionStorage.getItem(k);
      if (s) return s;
      const legacy = localStorage.getItem(k);
      if (legacy) {
        sessionStorage.setItem(k, legacy);
        localStorage.removeItem(k);
        return legacy;
      }
    } catch {}
    return '';
  };
  const writeSessionSecret = (k: string, val: string) => {
    try {
      if (val) sessionStorage.setItem(k, val);
      else sessionStorage.removeItem(k);
      localStorage.removeItem(k);
    } catch {}
  };

  // Upstox State
  const [upstoxApiKey, setUpstoxApiKey] = useState(localStorage.getItem('upstox_api_key') || '');
  const [upstoxApiSecret, setUpstoxApiSecret] = useState(() => readSessionSecret('upstox_api_secret'));
  const [showUpstoxKey, setShowUpstoxKey] = useState(false);
  const [showUpstoxSecret, setShowUpstoxSecret] = useState(false);
  const [upstoxToken, setUpstoxToken] = useState(localStorage.getItem('upstox_access_token') || '');
  const [upstoxProfile, setUpstoxProfile] = useState<any>(null);
  const [upstoxFunds, setUpstoxFunds] = useState<any>(null);
  const [upstoxHoldings, setUpstoxHoldings] = useState<any[]>([]);
  const [upstoxMfHoldings, setUpstoxMfHoldings] = useState<any[]>([]);
  const [upstoxOrders, setUpstoxOrders] = useState<any[]>([]);
  const [upstoxPositions, setUpstoxPositions] = useState<any[]>([]);
  const [upstoxLoading, setUpstoxLoading] = useState(false);
  const [upstoxAnalyticsLive, setUpstoxAnalyticsLive] = useState(false);
  const [upstoxVaultSavedAt, setUpstoxVaultSavedAt] = useState<number | null>(null);
  const [upstoxVaultBusy, setUpstoxVaultBusy] = useState(false);
  
  // Dhan State
  const [dhanClientId, setDhanClientId] = useState(localStorage.getItem('dhan_client_id') || '');
  const [dhanAccessToken, setDhanAccessToken] = useState(localStorage.getItem('dhan_access_token') || '');
  const [dhanFunds, setDhanFunds] = useState<any>(null);
  const [dhanHoldings, setDhanHoldings] = useState<any[]>([]);
  const [dhanLoading, setDhanLoading] = useState(false);

  // Angel One State
  const [angelApiKey, setAngelApiKey] = useState(localStorage.getItem('angel_api_key') || '');
  const [angelClientCode, setAngelClientCode] = useState(localStorage.getItem('angel_client_code') || '');
  const [angelPin, setAngelPin] = useState('');
  const [angelTotp, setAngelTotp] = useState('');
  const [angelToken, setAngelToken] = useState(localStorage.getItem('angel_access_token') || '');
  const [angelFunds, setAngelFunds] = useState<any>(null);
  const [angelHoldings, setAngelHoldings] = useState<any[]>([]);
  const [angelLoading, setAngelLoading] = useState(false);
  const [angelProxyLive, setAngelProxyLive] = useState<boolean | null>(null);
  const [angelSessionOk, setAngelSessionOk] = useState<boolean | null>(null);
  const [angelVaultSavedAt, setAngelVaultSavedAt] = useState<number | null>(null);
  const [angelVaultBusy, setAngelVaultBusy] = useState(false);

  // Zerodha Kite State
  const [kiteApiKey, setKiteApiKey] = useState(localStorage.getItem('kite_api_key') || '');
  const [kiteApiSecret, setKiteApiSecret] = useState(() => readSessionSecret('kite_api_secret'));
  const [kiteRequestToken, setKiteRequestToken] = useState('');
  const [kiteToken, setKiteToken] = useState(localStorage.getItem('kite_access_token') || '');
  const [kiteFunds, setKiteFunds] = useState<any>(null);
  const [kiteHoldings, setKiteHoldings] = useState<any[]>([]);
  const [kiteLoading, setKiteLoading] = useState(false);

  // SmartAPI App Registry States (defaults are intentionally blank — no fake placeholders)
  const [smartAppName, setSmartAppName] = useState(localStorage.getItem('smartAppName') || '');
  const [smartRedirectUrl, setSmartRedirectUrl] = useState(localStorage.getItem('smartRedirectUrl') || (typeof window !== 'undefined' ? `${window.location.origin}/` : ''));
  const [smartPostbackUrl, setSmartPostbackUrl] = useState(localStorage.getItem('smartPostbackUrl') || '-');
  const [smartPrimaryIp, setSmartPrimaryIp] = useState(localStorage.getItem('smartPrimaryIp') || '');
  const [smartSecondaryIp, setSmartSecondaryIp] = useState(localStorage.getItem('smartSecondaryIp') || '-');
  const [feedLogs, setFeedLogs] = useState<string[]>([]);
  const [isSavingApi, setIsSavingApi] = useState(false);
  const [isFormExpanded, setIsFormExpanded] = useState(false);

  const [binanceMode, setBinanceMode] = useState<'web3' | 'spot'>('web3');
  const [binanceApiKey, setBinanceApiKey] = useState(localStorage.getItem('binance_api_key') || '');
  const [binanceApiSecret, setBinanceApiSecret] = useState(localStorage.getItem('binance_api_secret') || '');
  const [showBinanceKey, setShowBinanceKey] = useState(false);
  const [showBinanceSecret, setShowBinanceSecret] = useState(false);
  const [binanceLoading, setBinanceLoading] = useState(false);
  const [binanceFunds, setBinanceFunds] = useState<any[]>([]);
  const [binanceError, setBinanceError] = useState('');

  // Binance Web3 Developer API State (https://web3.binance.com/en/dev-docs/introduction)
  const [web3ApiKey, setWeb3ApiKey] = useState(localStorage.getItem('binance_web3_api_key') || '');
  const [web3ApiSecret, setWeb3ApiSecret] = useState(localStorage.getItem('binance_web3_api_secret') || '');
  const [web3WalletAddress, setWeb3WalletAddress] = useState(localStorage.getItem('binance_web3_wallet_address') || '');
  const [web3ChainId, setWeb3ChainId] = useState(localStorage.getItem('binance_web3_chain_id') || '56');
  const [showWeb3Key, setShowWeb3Key] = useState(false);
  const [showWeb3Secret, setShowWeb3Secret] = useState(false);
  const [web3Loading, setWeb3Loading] = useState(false);
  const [web3ProxyLive, setWeb3ProxyLive] = useState<boolean | null>(null);
  const [web3ChainsCount, setWeb3ChainsCount] = useState<number | null>(null);
  const [web3Balances, setWeb3Balances] = useState<any[]>([]);
  const [web3Error, setWeb3Error] = useState('');

  // Groww Trade API State
  const [growwApiKey, setGrowwApiKey] = useState(localStorage.getItem('groww_api_key') || '');
  const [growwApiSecret, setGrowwApiSecret] = useState(() => readSessionSecret('groww_api_secret'));
  const [growwTotp, setGrowwTotp] = useState('');
  const [growwToken, setGrowwToken] = useState(localStorage.getItem('groww_access_token') || '');
  const [growwProfile, setGrowwProfile] = useState<any>(null);
  const [growwMargins, setGrowwMargins] = useState<any>(null);
  const [growwHoldings, setGrowwHoldings] = useState<any[]>([]);
  const [growwPositions, setGrowwPositions] = useState<any[]>([]);
  const [growwOrders, setGrowwOrders] = useState<any[]>([]);
  const [growwLoading, setGrowwLoading] = useState(false);
  const [growwProxyLive, setGrowwProxyLive] = useState<boolean | null>(null);
  const [dhanProxyLive, setDhanProxyLive] = useState<boolean | null>(null);
  const [kiteProxyLive, setKiteProxyLive] = useState<boolean | null>(null);
  const [growwSessionOk, setGrowwSessionOk] = useState<boolean | null>(null);
  const [growwError, setGrowwError] = useState('');

  // Shared server vault timestamps across all 6 brokers
  const [vaultMeta, setVaultMeta] = useState<Record<string, number | null>>({});
  const [vaultBusyBroker, setVaultBusyBroker] = useState<string>('');

  const [activeTab, setActiveTab] = useState<'upstox' | 'groww' | 'dhan' | 'angel' | 'zerodha' | 'binance'>(() => {
    try {
      const hashQs = window.location.hash.includes('?') ? window.location.hash.slice(window.location.hash.indexOf('?') + 1) : '';
      const tab = (new URLSearchParams(window.location.search).get('tab') || new URLSearchParams(hashQs).get('tab') || '').toLowerCase();
      if (tab === 'upstox' || tab === 'groww' || tab === 'dhan' || tab === 'angel' || tab === 'zerodha' || tab === 'binance') {
        return tab;
      }
    } catch {}
    return 'upstox';
  });

  // URL for OAuth Redirect
  const redirectUri = window.location.origin + '/brokers';

  const authProcessed = useRef(false);

  useEffect(() => {
    // Support HashRouter callback where main.tsx moves ?code=&state= into window.location.hash
    const hashQs = window.location.hash.includes('?')
      ? window.location.hash.slice(window.location.hash.indexOf('?') + 1)
      : '';
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(hashQs);
    const code = searchParams.get('code') || hashParams.get('code');
    const state = searchParams.get('state') || hashParams.get('state');
    const kiteTokenParam = searchParams.get('request_token') || hashParams.get('request_token');

    if (code && upstoxApiKey && upstoxApiSecret && activeTab === 'upstox' && !authProcessed.current) {
      authProcessed.current = true;
      const expectedState = sessionStorage.getItem('upstox_oauth_state') || '';
      sessionStorage.removeItem('upstox_oauth_state');
      if (!expectedState || state !== expectedState) {
        toast.error('Upstox login state mismatch (CSRF check). Dubara login karein.');
        window.history.replaceState({}, document.title, '/#/brokers');
        return;
      }
      handleUpstoxAuthCallback(code);
    }
    if (kiteTokenParam && kiteApiKey && kiteApiSecret) {
      handleKiteAuthCallback(kiteTokenParam);
    }
  }, []);

  useEffect(() => {
    if (upstoxToken) {
      fetchUpstoxData();
    }
  }, [upstoxToken]);

  const getOwnerVaultHeaders = async (): Promise<Record<string, string> | null> => {
    try {
      const curUser = auth.currentUser;
      if (curUser) {
        const idToken = await curUser.getIdToken();
        if (idToken) return { Authorization: `Bearer ${idToken}` };
      }
    } catch {
      // Fall through to optional session admin token
    }
    try {
      const adminTok = (sessionStorage.getItem('investmant_autodemo_admin_token') || '').trim();
      if (adminTok) return { 'X-Admin-Token': adminTok };
    } catch {}
    return null;
  };

  const syncUpstoxTokenToServer = async (tok: string): Promise<boolean> => {
    const headers = await getOwnerVaultHeaders();
    if (!headers) return false;
    setUpstoxVaultBusy(true);
    try {
      const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/upstox-token`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tok }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.saved) {
        setUpstoxVaultSavedAt(Number(data.updatedAt) || Date.now());
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      setUpstoxVaultBusy(false);
    }
  };

  const clearUpstoxTokenEverywhere = async () => {
    setUpstoxVaultBusy(true);
    let serverCleared = false;
    try {
      const headers = await getOwnerVaultHeaders();
      if (headers) {
        const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/upstox-token`, {
          method: 'DELETE',
          headers,
        });
        serverCleared = res.ok;
      }
    } catch {
      // Always clear local browser state even if network fails
    } finally {
      localStorage.removeItem('upstox_access_token');
      setUpstoxToken('');
      setUpstoxProfile(null);
      setUpstoxFunds(null);
      setUpstoxHoldings([]);
      setUpstoxMfHoldings([]);
      setUpstoxOrders([]);
      setUpstoxPositions([]);
      if (serverCleared) setUpstoxVaultSavedAt(null);
      setUpstoxVaultBusy(false);
      toast.success(
        serverCleared
          ? 'Upstox token browser aur server vault dono se hata diya gaya.'
          : 'Upstox token is browser se hata diya gaya (server vault clear karne ke liye owner login check karein).'
      );
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetch(`${MARKET_PROXY_URL}/api/upstox/status`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setUpstoxAnalyticsLive(Boolean(d?.analyticsConfigured));
      })
      .catch(() => {
        if (!cancelled) setUpstoxAnalyticsLive(false);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const headers = await getOwnerVaultHeaders();
      if (!headers || cancelled) return;
      try {
        const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/upstox-token`, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => null);
        if (!data?.ok || !data?.hasToken || cancelled) return;
        setUpstoxVaultSavedAt(Number(data.updatedAt) || null);
        const existingLocal = (localStorage.getItem('upstox_access_token') || '').trim();
        if (!existingLocal && typeof data.token === 'string' && data.token.trim().length >= 20) {
          const restored = data.token.trim();
          localStorage.setItem('upstox_access_token', restored);
          setUpstoxToken(restored);
        }
      } catch {
        // Ignore transient vault fetch failures
      }
    })();
    return () => { cancelled = true; };
  }, [user?.uid, user?.email]);

  const fetchUpstoxData = async () => {
    setUpstoxLoading(true);
    try {
      const results = await Promise.allSettled([
        upstoxApi.getProfile(upstoxToken),
        upstoxApi.getFunds(upstoxToken),
        upstoxApi.getHoldings(upstoxToken),
        upstoxApi.getOrders(upstoxToken),
        upstoxApi.getShortTermPositions(upstoxToken),
        upstoxApi.getMutualFunds(upstoxToken)
      ]);

      const [profileRes, fundsRes, holdingsRes, ordersRes, positionsRes, mfRes] = results;

      if (profileRes.status === 'fulfilled') setUpstoxProfile(profileRes.value.data);
      if (fundsRes.status === 'fulfilled') {
        const fData = fundsRes.value;
        // Funds API returns data nested inside equity/commodity keys
        setUpstoxFunds(fData.data?.equity || fData.data);
      }
      if (holdingsRes.status === 'fulfilled') setUpstoxHoldings(holdingsRes.value.data || []);
      if (ordersRes.status === 'fulfilled') setUpstoxOrders(ordersRes.value.data || []);
      if (positionsRes.status === 'fulfilled') setUpstoxPositions(positionsRes.value.data || []);
      if (mfRes.status === 'fulfilled') setUpstoxMfHoldings(mfRes.value.data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setUpstoxLoading(false);
    }
  };

  const handleUpstoxAuthCallback = async (code: string) => {
    try {
      const res = await proxyFetch('/api/upstox/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          client_id: upstoxApiKey.trim(),
          client_secret: upstoxApiSecret.trim(),
          redirect_uri: redirectUri
        })
      });
      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || 'Failed to exchange Upstox token');
      }
      const data = await res.json();
      
      if (data.access_token) {
        const tok = String(data.access_token).trim();
        localStorage.setItem('upstox_access_token', tok);
        setUpstoxToken(tok);
        const synced = await syncUpstoxTokenToServer(tok);
        // Avoid stripping the HashRouter hash
        window.history.replaceState({}, document.title, '/#/brokers');
        toast.success(
          synced
            ? 'Upstox connected & encrypted server vault mein save ho gaya!'
            : 'Upstox connected locally (server vault sync ke liye owner Google login karein).'
        );
      }
    } catch (err: any) {
      console.error(err);
      toast.error('Error connecting to Upstox: ' + err.message);
    }
  };

  const initiateUpstoxLogin = () => {
    if (!upstoxApiKey || !upstoxApiSecret) {
      toast.error("Please enter API Key and Secret first.");
      return;
    }
    localStorage.setItem('upstox_api_key', upstoxApiKey.trim());
    writeSessionSecret('upstox_api_secret', upstoxApiSecret.trim());
    const state = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { sessionStorage.setItem('upstox_oauth_state', state); } catch {}
    const upstoxAuthUrl = `https://api.upstox.com/v2/login/authorization/dialog?response_type=code&client_id=${encodeURIComponent(upstoxApiKey.trim())}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`;
    window.location.href = upstoxAuthUrl;
  };

  const handleSaveDirectUpstoxToken = async () => {
    const trimmed = upstoxToken.trim();
    if (!trimmed) {
      toast.error('Please enter the Access Token generated from the Upstox portal.');
      return;
    }
    if (trimmed.length < 20 || /\s/.test(trimmed)) {
      toast.error('Valid Upstox Access Token paste karein (spaces ke bina).');
      return;
    }
    localStorage.setItem('upstox_access_token', trimmed);
    setUpstoxToken(trimmed);
    const synced = await syncUpstoxTokenToServer(trimmed);
    toast.success(
      synced
        ? 'Token encrypted server vault mein save ho gaya (PC + phone sync). Data fetch ho raha hai...'
        : 'Token is browser mein save hua (server vault sync ke liye owner Google login karein).'
    );
  };

  const handleCancelUpstoxOrder = async (orderId: string) => {
    if (!confirm('Are you sure you want to cancel this order?')) return;
    try {
      await upstoxApi.cancelOrder(upstoxToken, orderId);
      toast.success('Order cancelled successfully');
      fetchUpstoxData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleExitAllUpstox = async () => {
    if (!confirm('KILL SWITCH: Are you sure you want to exit all open positions and cancel all pending orders?')) return;
    try {
      await upstoxApi.exitAllPositions(upstoxToken);
      toast.success('Kill switch activated! All positions exited.');
      fetchUpstoxData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const saveBrokerVault = async (broker: string, payload: Record<string, string>): Promise<boolean> => {
    const headers = await getOwnerVaultHeaders();
    if (!headers) return false;
    setVaultBusyBroker(broker);
    try {
      const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/vault/${broker}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.saved) {
        setVaultMeta((prev) => ({ ...prev, [broker]: Number(data.updatedAt) || Date.now() }));
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      setVaultBusyBroker('');
    }
  };

  const clearBrokerVault = async (broker: string, localKeys: string[], resetLocal: () => void, label: string) => {
    setVaultBusyBroker(broker);
    let serverCleared = false;
    try {
      const headers = await getOwnerVaultHeaders();
      if (headers) {
        const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/vault/${broker}`, {
          method: 'DELETE',
          headers,
        });
        serverCleared = res.ok;
      }
    } catch {
      // Clear local even if network fails
    } finally {
      for (const k of localKeys) {
        try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch {}
      }
      resetLocal();
      if (serverCleared) setVaultMeta((prev) => ({ ...prev, [broker]: null }));
      setVaultBusyBroker('');
      toast.success(
        serverCleared
          ? `${label} credentials browser aur encrypted server vault dono se hata diye gaye.`
          : `${label} is browser se clear hua (server vault clear karne ke liye owner login check karein).`
      );
    }
  };

  // Restore Dhan, Zerodha, Binance, and Groww credentials from encrypted server vault
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const headers = await getOwnerVaultHeaders();
      if (!headers || cancelled) return;
      const list = ['dhan', 'zerodha', 'binance', 'binance_web3', 'groww'] as const;
      await Promise.all(list.map(async (b) => {
        try {
          const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/vault/${b}`, { method: 'GET', headers, cache: 'no-store' });
          if (!res.ok || cancelled) return;
          const json = await res.json().catch(() => null);
          if (!json?.ok || !json?.hasToken || !json?.data || cancelled) return;
          setVaultMeta((prev) => ({ ...prev, [b]: Number(json.updatedAt) || null }));
          const d = json.data;
          if (b === 'dhan') {
            if (!localStorage.getItem('dhan_access_token') && d.accessToken) {
              localStorage.setItem('dhan_access_token', d.accessToken);
              setDhanAccessToken(d.accessToken);
            }
            if (!localStorage.getItem('dhan_client_id') && d.clientId) {
              localStorage.setItem('dhan_client_id', d.clientId);
              setDhanClientId(d.clientId);
            }
          } else if (b === 'zerodha') {
            if (!localStorage.getItem('kite_api_key') && d.apiKey) {
              localStorage.setItem('kite_api_key', d.apiKey);
              setKiteApiKey(d.apiKey);
            }
            if (!readSessionSecret('kite_api_secret') && d.apiSecret) {
              writeSessionSecret('kite_api_secret', d.apiSecret);
              setKiteApiSecret(d.apiSecret);
            }
            if (!localStorage.getItem('kite_access_token') && d.accessToken) {
              localStorage.setItem('kite_access_token', d.accessToken);
              setKiteToken(d.accessToken);
            }
          } else if (b === 'binance') {
            if (!localStorage.getItem('binance_api_key') && d.apiKey) {
              localStorage.setItem('binance_api_key', d.apiKey);
              setBinanceApiKey(d.apiKey);
            }
            if (!localStorage.getItem('binance_api_secret') && d.apiSecret) {
              localStorage.setItem('binance_api_secret', d.apiSecret);
              setBinanceApiSecret(d.apiSecret);
            }
          } else if (b === 'binance_web3') {
            if (!localStorage.getItem('binance_web3_api_key') && d.apiKey) {
              localStorage.setItem('binance_web3_api_key', d.apiKey);
              setWeb3ApiKey(d.apiKey);
            }
            if (!localStorage.getItem('binance_web3_api_secret') && d.apiSecret) {
              localStorage.setItem('binance_web3_api_secret', d.apiSecret);
              setWeb3ApiSecret(d.apiSecret);
            }
            if (!localStorage.getItem('binance_web3_wallet_address') && d.walletAddress) {
              localStorage.setItem('binance_web3_wallet_address', d.walletAddress);
              setWeb3WalletAddress(d.walletAddress);
            }
            if (!localStorage.getItem('binance_web3_chain_id') && d.chainId) {
              localStorage.setItem('binance_web3_chain_id', d.chainId);
              setWeb3ChainId(d.chainId);
            }
          } else if (b === 'groww') {
            if (!localStorage.getItem('groww_api_key') && d.apiKey) {
              localStorage.setItem('groww_api_key', d.apiKey);
              setGrowwApiKey(d.apiKey);
            }
            if (!readSessionSecret('groww_api_secret') && d.apiSecret) {
              writeSessionSecret('groww_api_secret', d.apiSecret);
              setGrowwApiSecret(d.apiSecret);
            }
            if (!localStorage.getItem('groww_access_token') && d.accessToken) {
              localStorage.setItem('groww_access_token', d.accessToken);
              setGrowwToken(d.accessToken);
            }
          }
        } catch {
          // ignore transient vault restore error
        }
      }));
    })();
    return () => { cancelled = true; };
  }, [user?.uid, user?.email]);

  // Check Binance Web3 cloud proxy capability
  useEffect(() => {
    let cancelled = false;
    fetch(`${MARKET_PROXY_URL}/api/binance-web3/status`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setWeb3ProxyLive(Boolean(d?.proxyLive)); })
      .catch(() => { if (!cancelled) setWeb3ProxyLive(false); });
    return () => { cancelled = true; };
  }, []);

  const handleSaveBinanceWeb3 = async () => {
    const key = web3ApiKey.trim();
    const secret = web3ApiSecret.trim();
    const addr = web3WalletAddress.trim();
    const chain = web3ChainId.trim() || '56';
    if (!key || !secret) {
      toast.error('Binance Web3 API Key aur Secret Key dono enter karein.');
      return;
    }
    setWeb3Loading(true);
    setWeb3Error('');
    try {
      // Verify exact official signature (/build prefix + ISO-8601 + Base64 HMAC-SHA256) FIRST
      const chainsRes = await binanceWeb3Api.getWalletSupportedChains(key, secret);
      const chainsArr = Array.isArray(chainsRes?.data) ? chainsRes.data : [];
      setWeb3ChainsCount(chainsArr.length);

      let balRows: any[] = [];
      if (addr) {
        const balRes = await binanceWeb3Api.getAllTokenBalancesByAddress(key, secret, addr, chain, true, 1, 100);
        const list = balRes?.data?.tokenAssets || balRes?.data?.list || balRes?.data || [];
        balRows = Array.isArray(list) ? list : [];
      }
      setWeb3Balances(balRows);

      localStorage.setItem('binance_web3_api_key', key);
      localStorage.setItem('binance_web3_api_secret', secret);
      if (addr) localStorage.setItem('binance_web3_wallet_address', addr);
      else localStorage.removeItem('binance_web3_wallet_address');
      localStorage.setItem('binance_web3_chain_id', chain);

      const synced = await saveBrokerVault('binance_web3', {
        apiKey: key,
        apiSecret: secret,
        walletAddress: addr,
        chainId: chain,
      });
      toast.success(
        synced
          ? `Binance Web3 connected (${chainsArr.length} chains${addr ? `, ${balRows.length} tokens` : ''}) & server vault mein save ho gaya!`
          : `Binance Web3 connected (${chainsArr.length} chains) locally saved.`
      );
    } catch (err: any) {
      const msg = err?.message || 'Binance Web3 verification failed';
      setWeb3ChainsCount(null);
      setWeb3Balances([]);
      setWeb3Error(msg);
      toast.error(msg);
    } finally {
      setWeb3Loading(false);
    }
  };

  // Check Groww, Dhan & Kite cloud proxy capabilities
  useEffect(() => {
    let cancelled = false;
    fetch(`${MARKET_PROXY_URL}/api/groww/status`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setGrowwProxyLive(Boolean(d?.proxyLive)); })
      .catch(() => { if (!cancelled) setGrowwProxyLive(false); });
    fetch(`${MARKET_PROXY_URL}/api/dhan/status`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setDhanProxyLive(Boolean(d?.proxyLive)); })
      .catch(() => { if (!cancelled) setDhanProxyLive(false); });
    fetch(`${MARKET_PROXY_URL}/api/kite/status`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setKiteProxyLive(Boolean(d?.proxyLive)); })
      .catch(() => { if (!cancelled) setKiteProxyLive(false); });
    return () => { cancelled = true; };
  }, []);

  // -- DHAN DATA FETCHING --
  useEffect(() => {
    if (dhanAccessToken && dhanClientId) {
      fetchDhanData();
    }
  }, [dhanAccessToken, dhanClientId]);

  const fetchDhanData = async () => {
    setDhanLoading(true);
    try {
      const [fundsRes, holdingsRes] = await Promise.all([
        proxyFetch('/api/dhan/funds', { headers: { 'access-token': dhanAccessToken, 'client-id': dhanClientId } }),
        proxyFetch('/api/dhan/holdings', { headers: { 'access-token': dhanAccessToken, 'client-id': dhanClientId } })
      ]);
      const fCt = fundsRes.headers.get('content-type') || '';
      const hCt = holdingsRes.headers.get('content-type') || '';
      if (fundsRes.ok && fCt.includes('application/json')) {
        const fj = await fundsRes.json();
        setDhanFunds(fj?.data ?? fj ?? null);
      }
      if (holdingsRes.ok && hCt.includes('application/json')) {
        const hj = await holdingsRes.json();
        setDhanHoldings(Array.isArray(hj?.data) ? hj.data : (Array.isArray(hj) ? hj : []));
      }
    } catch (err) {
      console.error(err);
    } finally {
      setDhanLoading(false);
    }
  };

  const saveDhanConfig = async () => {
    const cid = dhanClientId.trim();
    const tok = dhanAccessToken.trim();
    if (!cid || !tok) {
      toast.error('Dhan Client ID aur Access Token dono enter karein.');
      return;
    }
    localStorage.setItem('dhan_client_id', cid);
    localStorage.setItem('dhan_access_token', tok);
    setDhanClientId(cid);
    setDhanAccessToken(tok);
    const synced = await saveBrokerVault('dhan', { clientId: cid, accessToken: tok });
    toast.success(
      synced
        ? 'Dhan credentials encrypted server vault mein save ho gaye (PC + phone sync)!'
        : 'Dhan credentials locally saved (server vault sync ke liye owner Google login karein).'
    );
  };

  // -- GROWW TRADE API HANDLERS --
  useEffect(() => {
    if (growwToken.trim().length >= 20) {
      fetchGrowwData(growwToken.trim());
    }
  }, [growwToken]);

  const fetchGrowwData = async (tok = growwToken) => {
    const clean = tok.trim();
    if (!clean) return;
    setGrowwLoading(true);
    setGrowwError('');
    try {
      const results = await Promise.allSettled([
        growwApi.getUserDetail(clean),
        growwApi.getMargins(clean),
        growwApi.getHoldings(clean),
        growwApi.getPositions(clean),
        growwApi.getOrders(clean),
      ]);
      const [uRes, mRes, hRes, pRes, oRes] = results;
      let anyOk = false;
      if (uRes.status === 'fulfilled') { setGrowwProfile(uRes.value?.payload || uRes.value); anyOk = true; }
      if (mRes.status === 'fulfilled') { setGrowwMargins(mRes.value?.payload || mRes.value); anyOk = true; }
      if (hRes.status === 'fulfilled') {
        const hp = hRes.value?.payload?.holdings || hRes.value?.payload || [];
        setGrowwHoldings(Array.isArray(hp) ? hp : []);
        anyOk = true;
      }
      if (pRes.status === 'fulfilled') {
        const pp = pRes.value?.payload?.positions || pRes.value?.payload || [];
        setGrowwPositions(Array.isArray(pp) ? pp : []);
        anyOk = true;
      }
      if (oRes.status === 'fulfilled') {
        const op = oRes.value?.payload?.orders || oRes.value?.payload || [];
        setGrowwOrders(Array.isArray(op) ? op : []);
        anyOk = true;
      }
      setGrowwSessionOk(anyOk);
      if (!anyOk) {
        const firstErr = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
        setGrowwError(firstErr?.reason?.message || 'Groww session expired ya invalid token (6:00 AM IST daily expiry).');
      }
    } catch (err: any) {
      setGrowwSessionOk(false);
      setGrowwError(err?.message || 'Groww fetch failed');
    } finally {
      setGrowwLoading(false);
    }
  };

  const handleSaveGrowwToken = async () => {
    const tok = growwToken.trim();
    if (!tok || tok.length < 20) {
      toast.error('Valid Groww Access Token paste karein.');
      return;
    }
    localStorage.setItem('groww_access_token', tok);
    if (growwApiKey.trim()) localStorage.setItem('groww_api_key', growwApiKey.trim());
    if (growwApiSecret.trim()) writeSessionSecret('groww_api_secret', growwApiSecret.trim());
    setGrowwToken(tok);
    const synced = await saveBrokerVault('groww', {
      accessToken: tok,
      apiKey: growwApiKey.trim(),
      apiSecret: growwApiSecret.trim(),
    });
    toast.success(
      synced
        ? 'Groww Access Token encrypted server vault mein save ho gaya (PC + phone sync)!'
        : 'Groww token browser mein save hua (server vault sync ke liye owner Google login karein).'
    );
    fetchGrowwData(tok);
  };

  const handleGrowwGenerateToken = async (mode: 'approval' | 'totp') => {
    const key = growwApiKey.trim();
    if (!key) { toast.error('Groww API Key enter karein.'); return; }
    if (mode === 'approval' && !growwApiSecret.trim()) { toast.error('API Secret enter karein.'); return; }
    if (mode === 'totp' && !/^\d{6}$/.test(growwTotp.trim())) { toast.error('6-digit TOTP enter karein.'); return; }
    setGrowwLoading(true);
    setGrowwError('');
    try {
      const resp = mode === 'approval'
        ? await growwApi.exchangeApprovalToken(key, growwApiSecret.trim())
        : await growwApi.exchangeTotpToken(key, growwTotp.trim());
      const newTok = String(resp?.token || resp?.payload?.token || resp?.access_token || '').trim();
      if (!newTok) throw new Error(resp?.error?.message || 'Groww token response missing token field');
      setGrowwToken(newTok);
      setGrowwTotp('');
      localStorage.setItem('groww_access_token', newTok);
      localStorage.setItem('groww_api_key', key);
      if (growwApiSecret.trim()) writeSessionSecret('groww_api_secret', growwApiSecret.trim());
      const synced = await saveBrokerVault('groww', {
        accessToken: newTok,
        apiKey: key,
        apiSecret: growwApiSecret.trim(),
      });
      toast.success(
        synced
          ? 'Groww token generate & encrypted server vault mein save ho gaya!'
          : 'Groww token generated locally!'
      );
      await fetchGrowwData(newTok);
    } catch (err: any) {
      setGrowwSessionOk(false);
      setGrowwError(err?.message || 'Groww token exchange failed');
      toast.error(err?.message || 'Groww token exchange failed');
    } finally {
      setGrowwLoading(false);
    }
  };

  const handleCancelGrowwOrder = async (orderId: string, segment: 'CASH' | 'FNO' | 'COMMODITY' = 'CASH') => {
    if (!confirm('Are you sure you want to cancel this Groww order?')) return;
    try {
      await growwApi.cancelOrder(growwToken, orderId, segment);
      toast.success('Groww order cancelled');
      fetchGrowwData();
    } catch (err: any) {
      toast.error(err?.message || 'Cancel failed');
    }
  };

  // -- ANGEL ONE DATA FETCHING & ENCRYPTED VAULT --
  useEffect(() => {
    // Scrub any legacy plaintext MPIN previously stored in browser localStorage
    try { localStorage.removeItem('angel_pin'); } catch {}
    let cancelled = false;
    fetch(`${MARKET_PROXY_URL}/api/angel/status`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setAngelProxyLive(Boolean(d?.proxyLive));
      })
      .catch(() => {
        if (!cancelled) setAngelProxyLive(false);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const headers = await getOwnerVaultHeaders();
      if (!headers || cancelled) return;
      try {
        const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/angel-token`, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => null);
        if (!data?.ok || !data?.hasToken || cancelled) return;
        setAngelVaultSavedAt(Number(data.updatedAt) || null);
        const existingLocal = (localStorage.getItem('angel_access_token') || '').trim();
        if (!existingLocal && typeof data.jwtToken === 'string' && data.jwtToken.trim().length >= 20) {
          const jt = data.jwtToken.trim();
          const ak = String(data.apiKey || '').trim();
          const cc = String(data.clientCode || '').trim();
          localStorage.setItem('angel_access_token', jt);
          setAngelToken(jt);
          if (ak) { localStorage.setItem('angel_api_key', ak); setAngelApiKey(ak); }
          if (cc) { localStorage.setItem('angel_client_code', cc); setAngelClientCode(cc); }
        }
      } catch {
        // Ignore transient vault fetch failures
      }
    })();
    return () => { cancelled = true; };
  }, [user?.uid, user?.email]);

  const syncAngelSessionToServer = async (jwtToken: string, apiKey: string, clientCode: string): Promise<boolean> => {
    const headers = await getOwnerVaultHeaders();
    if (!headers) return false;
    setAngelVaultBusy(true);
    try {
      const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/angel-token`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jwtToken, apiKey, clientCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.saved) {
        setAngelVaultSavedAt(Number(data.updatedAt) || Date.now());
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      setAngelVaultBusy(false);
    }
  };

  const clearAngelSessionEverywhere = async () => {
    setAngelVaultBusy(true);
    let serverCleared = false;
    try {
      const headers = await getOwnerVaultHeaders();
      if (headers) {
        const res = await fetch(`${AUTODEMO_WORKER_URL}/api/broker/angel-token`, {
          method: 'DELETE',
          headers,
        });
        serverCleared = res.ok;
      }
    } catch {
      // Always clear local browser state even if network fails
    } finally {
      try {
        localStorage.removeItem('angel_access_token');
        localStorage.removeItem('angel_pin');
      } catch {}
      setAngelToken('');
      setAngelPin('');
      setAngelTotp('');
      setAngelFunds(null);
      setAngelHoldings([]);
      setAngelSessionOk(null);
      if (serverCleared) setAngelVaultSavedAt(null);
      setFeedLogs([`[${new Date().toLocaleTimeString()}] Disconnected. Browser${serverCleared ? ' aur server vault' : ''} se session hata diya gaya.`]);
      setAngelVaultBusy(false);
      toast.success(
        serverCleared
          ? 'Angel One session browser aur server vault dono se hata diya gaya.'
          : 'Angel One session is browser se hata diya gaya (server vault clear karne ke liye owner login check karein).'
      );
    }
  };

  useEffect(() => {
    if (angelToken && angelApiKey) {
      fetchAngelData();
    }
  }, [angelToken, angelApiKey]);

  const fetchAngelData = async () => {
    if (!angelToken || !angelApiKey) {
      setAngelSessionOk(false);
      setFeedLogs([`[${new Date().toLocaleTimeString()}] Not logged in. API Key, Client Code, MPIN aur fresh TOTP se login karein.`]);
      return;
    }
    setAngelLoading(true);
    const ts = () => new Date().toLocaleTimeString();
    try {
      const [fundsRes, holdingsRes] = await Promise.all([
        proxyFetch('/api/angel/funds', { headers: { 'Authorization': `Bearer ${angelToken}`, 'X-PrivateKey': angelApiKey } }),
        proxyFetch('/api/angel/holdings', { headers: { 'Authorization': `Bearer ${angelToken}`, 'X-PrivateKey': angelApiKey } })
      ]);
      const fundsJson = await fundsRes.json().catch(() => ({}));
      const holdingsJson = await holdingsRes.json().catch(() => ({}));
      const fundsOk = fundsRes.ok && fundsJson?.status !== false;
      const holdingsOk = holdingsRes.ok && holdingsJson?.status !== false;
      if (fundsOk) setAngelFunds(fundsJson.data || null);
      if (holdingsOk) setAngelHoldings(Array.isArray(holdingsJson.data) ? holdingsJson.data : []);
      const ok = fundsOk || holdingsOk;
      setAngelSessionOk(ok);
      if (ok) {
        setFeedLogs([
          `[${ts()}] Cloud REST check OK`,
          `[${ts()}] Funds HTTP ${fundsRes.status}${fundsOk ? ' (ok)' : `: ${fundsJson?.message || 'error'}`}`,
          `[${ts()}] Holdings HTTP ${holdingsRes.status}${holdingsOk ? ` (${Array.isArray(holdingsJson.data) ? holdingsJson.data.length : 0} items)` : `: ${holdingsJson?.message || 'error'}`}`,
        ]);
      } else {
        setAngelFunds(null);
        setAngelHoldings([]);
        const errMsg = fundsJson?.message || holdingsJson?.message || `HTTP ${fundsRes.status}`;
        setFeedLogs([
          `[${ts()}] Session invalid/expired: ${errMsg}`,
          `[${ts()}] Fresh 6-digit TOTP ke saath dubara Login karein.`,
        ]);
      }
    } catch (err: any) {
      setAngelSessionOk(false);
      setFeedLogs([`[${ts()}] Request failed: ${err?.message || 'Network error'}`]);
    } finally {
      setAngelLoading(false);
    }
  };

  // -- BINANCE DATA FETCHING (only on mount/vault restore — never while typing) --
  const binanceInitFetched = useRef(false);
  useEffect(() => {
    const savedKey = (localStorage.getItem('binance_api_key') || '').trim();
    const savedSecret = (localStorage.getItem('binance_api_secret') || '').trim();
    if (!binanceInitFetched.current && savedKey && savedSecret) {
      binanceInitFetched.current = true;
      fetchBinanceData(savedKey, savedSecret, false);
    }
  }, [vaultMeta.binance]);

  const fetchBinanceData = async (key = binanceApiKey, secret = binanceApiSecret, showToast = true) => {
    if (!key.trim() || !secret.trim()) return;
    setBinanceLoading(true);
    setBinanceError('');
    try {
      const balances = await getBinanceAccountBalances(key.trim(), secret.trim());
      setBinanceFunds(balances);
      setBinanceError('');
    } catch (err: any) {
      console.error(err);
      const msg = err?.message || 'Error fetching Binance data';
      setBinanceError(msg);
      if (showToast) toast.error(msg);
    } finally {
      setBinanceLoading(false);
    }
  };

  const handleSaveBinanceKeys = async () => {
    const key = binanceApiKey.trim();
    const secret = binanceApiSecret.trim();
    if (!key || !secret) {
      toast.error('Please enter both Binance API Key and Secret');
      return;
    }
    setBinanceLoading(true);
    setBinanceError('');
    try {
      // Verify with Binance FIRST — never save invalid keys or show a false green toast
      const balances = await getBinanceAccountBalances(key, secret);
      setBinanceFunds(balances);
      localStorage.setItem('binance_api_key', key);
      localStorage.setItem('binance_api_secret', secret);
      setBinanceApiKey(key);
      setBinanceApiSecret(secret);
      const synced = await saveBrokerVault('binance', { apiKey: key, apiSecret: secret });
      toast.success(
        synced
          ? `Binance connected (${balances.length} assets) & encrypted server vault mein save ho gaya!`
          : `Binance connected (${balances.length} assets) locally saved.`
      );
    } catch (err: any) {
      const msg = err?.message || 'Binance verification failed';
      setBinanceFunds([]);
      setBinanceError(msg);
      toast.error(msg);
    } finally {
      setBinanceLoading(false);
    }
  };

  // -- ZERODHA DATA FETCHING --
  useEffect(() => {
    if (kiteToken && kiteApiKey) {
      fetchKiteData();
    }
  }, [kiteToken, kiteApiKey]);

  const fetchKiteData = async () => {
    setKiteLoading(true);
    try {
      const [fundsRes, holdingsRes] = await Promise.all([
        proxyFetch('/api/kite/funds', { headers: { 'Authorization': `token ${kiteApiKey}:${kiteToken}` } }),
        proxyFetch('/api/kite/holdings', { headers: { 'Authorization': `token ${kiteApiKey}:${kiteToken}` } })
      ]);
      if (fundsRes.ok) {
        const data = await fundsRes.json();
        setKiteFunds(data.data?.equity || data.data);
      }
      if (holdingsRes.ok) {
        const data = await holdingsRes.json();
        setKiteHoldings(data.data || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setKiteLoading(false);
    }
  };

  const handleKiteAuthCallback = async (request_token: string) => {
    try {
      const res = await proxyFetch('/api/kite/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request_token,
          api_key: kiteApiKey,
          api_secret: kiteApiSecret
        })
      });
      if (!res.ok) throw new Error('Failed to exchange Kite token');
      const data = await res.json();
      
      if (data.data?.access_token) {
        const tok = String(data.data.access_token).trim();
        localStorage.setItem('kite_access_token', tok);
        setKiteToken(tok);
        const synced = await saveBrokerVault('zerodha', {
          apiKey: kiteApiKey.trim(),
          apiSecret: kiteApiSecret.trim(),
          accessToken: tok,
        });
        // Avoid stripping the HashRouter hash
        window.history.replaceState({}, document.title, '/#/brokers');
        toast.success(
          synced
            ? 'Zerodha connected & encrypted server vault mein save ho gaya!'
            : 'Zerodha connected locally!'
        );
      }
    } catch (err: any) {
      console.error(err);
      toast.error('Error connecting to Zerodha: ' + err.message);
    }
  };

  const initiateKiteLogin = () => {
    if (!kiteApiKey || !kiteApiSecret) {
      toast.error("Please enter Kite API Key and Secret first.");
      return;
    }
    localStorage.setItem('kite_api_key', kiteApiKey);
    writeSessionSecret('kite_api_secret', kiteApiSecret);
    
    // Using default version 3 login. Note: Kite tokens expire daily.
    const kiteAuthUrl = `https://kite.zerodha.com/connect/login?v=3&api_key=${kiteApiKey}`;
    window.location.href = kiteAuthUrl;
  };

  // Smart API Handlers
  const handleSaveSmartApi = async () => {
    setIsSavingApi(true);
    try {
      localStorage.setItem('smartAppName', smartAppName);
      localStorage.setItem('smartRedirectUrl', smartRedirectUrl);
      localStorage.setItem('smartPostbackUrl', smartPostbackUrl);
      localStorage.setItem('smartPrimaryIp', smartPrimaryIp);
      localStorage.setItem('smartSecondaryIp', smartSecondaryIp);
      toast.success('🔒 Angel One SmartAPI configuration successfully saved!');
    } catch (err) {
      console.error(err);
      toast.error('Error saving configuration.');
    } finally {
      setIsSavingApi(false);
    }
  };

  const handleAngelLogin = async () => {
    const cleanKey = angelApiKey.trim();
    const cleanCode = angelClientCode.trim();
    const cleanTotp = angelTotp.trim();
    if (!cleanKey || !cleanCode || !angelPin || !cleanTotp) {
      toast.error("Please fill all Angel One fields including TOTP.");
      return;
    }
    setAngelLoading(true);
    try {
      const res = await proxyFetch('/api/angel/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientcode: cleanCode,
          password: angelPin,
          totp: cleanTotp,
          api_key: cleanKey
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.status === false || !data?.data?.jwtToken) {
        throw new Error(data?.message || data?.error || `Angel One login failed (HTTP ${res.status})`);
      }

      const jwt = String(data.data.jwtToken).trim();
      setAngelToken(jwt);
      setAngelApiKey(cleanKey);
      setAngelClientCode(cleanCode);
      setAngelPin('');
      setAngelTotp('');
      localStorage.setItem('angel_access_token', jwt);
      localStorage.setItem('angel_api_key', cleanKey);
      localStorage.setItem('angel_client_code', cleanCode);
      localStorage.removeItem('angel_pin'); // Never persist MPIN in plaintext localStorage

      const synced = await syncAngelSessionToServer(jwt, cleanKey, cleanCode);
      setFeedLogs([
        `[${new Date().toLocaleTimeString()}] Login successful via cloud REST proxy.`,
        `[${new Date().toLocaleTimeString()}] ${synced ? 'Session encrypted server vault (AES-256-GCM) mein save ho gaya.' : 'Session is browser mein saved (server vault sync ke liye Google login karein).'}`,
      ]);
      toast.success(
        synced
          ? 'Angel One connected & encrypted server vault mein save ho gaya (MPIN save nahi hota).'
          : 'Angel One connected locally (server vault sync ke liye owner Google login karein).'
      );
    } catch (err: any) {
      setAngelSessionOk(false);
      setFeedLogs([`[${new Date().toLocaleTimeString()}] Login failed: ${err?.message || 'Unknown error'}`]);
      toast.error(err.message || 'Angel One login failed');
    } finally {
      setAngelLoading(false);
    }
  };

  const brokerItems: Array<{
    id: 'upstox' | 'groww' | 'zerodha' | 'dhan' | 'angel' | 'binance';
    code: string;
    label: string;
    sub: string;
    connected: boolean;
    vaulted: boolean;
  }> = [
    { id: 'upstox', code: 'U', label: 'Upstox', sub: 'OAuth · 1-Yr Data', connected: Boolean(upstoxToken || upstoxAnalyticsLive), vaulted: Boolean(upstoxVaultSavedAt) },
    { id: 'groww', code: 'G', label: 'Groww', sub: 'Trade API v1.0', connected: Boolean(growwSessionOk === true || growwToken), vaulted: Boolean(vaultMeta.groww) },
    { id: 'zerodha', code: 'Z', label: 'Zerodha Kite', sub: 'Kite Connect', connected: Boolean(kiteToken), vaulted: Boolean(vaultMeta.zerodha) },
    { id: 'dhan', code: 'D', label: 'Dhan HQ', sub: 'Direct JWT', connected: Boolean(dhanAccessToken), vaulted: Boolean(vaultMeta.dhan) },
    { id: 'angel', code: 'A', label: 'Angel One', sub: 'SmartAPI REST', connected: Boolean(angelSessionOk === true || angelToken), vaulted: Boolean(angelVaultSavedAt) },
    { id: 'binance', code: 'B', label: 'Binance', sub: 'Web3 · Spot CEX', connected: Boolean(web3ApiKey || binanceApiKey), vaulted: Boolean(vaultMeta.binance || vaultMeta.binance_web3) },
  ];
  const connectedBrokersCount = brokerItems.filter((b) => b.connected).length;
  const vaultedBrokersCount = brokerItems.filter((b) => b.vaulted).length;
  const liveProxiesCount = [upstoxAnalyticsLive, growwProxyLive, dhanProxyLive, kiteProxyLive, angelProxyLive, web3ProxyLive].filter(Boolean).length;

  return (
    <div className="space-y-4">
      
      {/* Dashboard-Matched Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 bg-slate-100 text-slate-900 rounded-lg border border-slate-200/70 shrink-0">
            <Building2 size={18} />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-slate-900 tracking-tight leading-tight">Broker API Center</h1>
            <p className="text-xs text-slate-600 truncate">Indian equities, F&amp;O, Forex &amp; Crypto API connections.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/terminal"
            className="text-xs font-medium px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg transition-colors whitespace-nowrap"
          >
            Open Chart
          </Link>
        </div>
      </div>

      {/* Dashboard-Style KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-slate-900 text-white rounded-xl p-4 border border-slate-800 flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-400">Connected Brokers</span>
          <div className="text-2xl font-semibold tracking-tight font-mono tabular-nums mt-1">{connectedBrokersCount} / 6</div>
          <span className="text-[11px] text-slate-400 mt-2 truncate">
            {brokerItems.filter((b) => b.connected).map((b) => b.label).join(', ') || 'No active links'}
          </span>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-600">Cloud Proxies Live</span>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">{liveProxiesCount} / 6</div>
          <span className="text-[11px] text-slate-500 mt-2">Upstox · Groww · Dhan · Kite · Angel · Binance</span>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-600">Server Vault Sync</span>
          <div className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">{vaultedBrokersCount} / 6</div>
          <span className="text-[11px] text-slate-500 mt-2">AES-256-GCM · PC + Phone</span>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-600">Daily Reset (IST)</span>
          <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-2">03:30 / 06:00</div>
          <span className="text-[11px] text-slate-500 mt-2">Upstox 3:30 AM · Groww 6:00 AM</span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        {/* Monochrome Slate Sidebar Nav (horizontal pills on mobile, vertical rail on desktop) */}
        <div className="md:col-span-3 bg-white rounded-xl p-1.5 sm:p-2 border border-slate-200 flex flex-row md:flex-col gap-1 overflow-x-auto scrollbar-hide">
          {brokerItems.map((b) => {
            const isActive = activeTab === b.id;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setActiveTab(b.id)}
                className={`shrink-0 flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer whitespace-nowrap md:w-full ${
                  isActive
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-800 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`w-6 h-6 rounded-md flex items-center justify-center font-semibold text-xs shrink-0 ${
                    isActive ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-900 border border-slate-200'
                  }`}>
                    {b.code}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium leading-tight">{b.label}</div>
                    <div className={`hidden md:block text-[11px] leading-tight mt-0.5 ${isActive ? 'text-slate-300' : 'text-slate-500'}`}>
                      {b.sub}
                    </div>
                  </div>
                </div>
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    b.connected ? 'bg-emerald-500' : isActive ? 'bg-slate-500' : 'bg-slate-300'
                  }`}
                  title={b.connected ? 'Connected / Active' : 'Not connected'}
                />
              </button>
            );
          })}
        </div>

        {/* Content Area */}
        <div className="md:col-span-9 bg-white rounded-xl p-4 sm:p-5 border border-slate-200 min-h-[420px]">
          
          {/* UPSTOX */}
          {activeTab === 'upstox' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    Upstox Developer API
                  </h3>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Market data 1-Yr Analytics server proxy se live rehta hai. Personal Upstox token save karne par wo encrypted server vault mein sync hota hai (PC + phone). Note: Algo Trading OAuth token Upstox rule ke hisaab se roz 3:30 AM IST par expire hota hai.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {upstoxAnalyticsLive && (
                    <span className="bg-slate-100 text-slate-800 text-xs font-medium px-2.5 py-1 rounded-lg flex items-center gap-1 border border-slate-200 whitespace-nowrap">
                      <ShieldCheck size={12} className="text-emerald-600" /> 1-Yr Server Data Live
                    </span>
                  )}
                  {upstoxToken ? (
                    <span className="bg-emerald-50 text-emerald-700 text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-emerald-200 whitespace-nowrap">
                      <CheckCircle2 size={12} /> Connected
                    </span>
                  ) : !upstoxAnalyticsLive ? (
                    <span className="bg-amber-50 text-amber-700 text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-amber-200 whitespace-nowrap">
                      <AlertCircle size={12} /> Disconnected
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-900 block mb-1">API Key (Client ID)</label>
                  <div className="relative flex items-center">
                    <input
                      type={showUpstoxKey ? 'text' : 'password'}
                      value={upstoxApiKey}
                      onChange={(e) => setUpstoxApiKey(e.target.value)}
                      placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                      className="w-full pl-3 pr-10 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUpstoxKey((v) => !v)}
                      className="absolute right-2 p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                      title={showUpstoxKey ? 'Hide API Key' : 'Show API Key'}
                    >
                      {showUpstoxKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  {upstoxApiKey.trim().length > 0 && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(upstoxApiKey.trim()) && (
                    <p className="mt-1 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                      Ye 36-char Upstox API Key UUID nahi lag raha — check karein kahin API Secret, Client Code, Access Token ya extra space to paste nahi hua.
                    </p>
                  )}
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-900 block mb-1">API Secret</label>
                  <div className="relative flex items-center">
                    <input
                      type={showUpstoxSecret ? 'text' : 'password'}
                      value={upstoxApiSecret}
                      onChange={(e) => setUpstoxApiSecret(e.target.value)}
                      placeholder="Enter Upstox API Secret"
                      className="w-full pl-3 pr-10 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setShowUpstoxSecret((v) => !v)}
                      className="absolute right-2 p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                      title={showUpstoxSecret ? 'Hide API Secret' : 'Show API Secret'}
                    >
                      {showUpstoxSecret ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-900 block mb-1">Redirect URI (Configure exact in Upstox Portal)</label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 min-w-0 truncate px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono tabular-nums select-all">
                      {redirectUri}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(redirectUri).then(() => toast.success('Redirect URI copied!')).catch(() => toast.error('Copy failed'));
                      }}
                      className="shrink-0 inline-flex items-center gap-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 hover:bg-slate-50 cursor-pointer"
                    >
                      <Copy size={13} /> Copy
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-3 border-b border-slate-200 pb-4">
                  <button
                    onClick={initiateUpstoxLogin}
                    className="flex-1 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white font-medium text-sm py-3 rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {upstoxToken ? <RefreshCw size={18} /> : <LinkIcon size={18} />}
                    {upstoxToken ? 'Reconnect via OAuth' : 'Login via OAuth'}
                  </button>
                </div>

                <div className="pt-2">
                  <h4 className="text-sm font-bold text-slate-950 mb-1">OR: Use Generated Access Token</h4>
                  <p className="text-xs text-slate-700 mb-3">
                    Upstox Developer portal se generate kiya hua Access Token yahan paste karein. Save karne par ye encrypted Cloudflare server vault mein save hota hai taaki dubara paste na karna pade (3:30 AM IST expiry tak).
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2 w-full">
                    <input
                      type="password"
                      value={upstoxToken}
                      onChange={(e) => setUpstoxToken(e.target.value)}
                      placeholder="eyJ0eXAiOiJKV1Qi..."
                      className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums w-full"
                    />
                    <button
                      onClick={handleSaveDirectUpstoxToken}
                      disabled={upstoxVaultBusy}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:opacity-60 text-white font-medium text-sm rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 size={16} /> {upstoxVaultBusy ? 'Saving...' : 'Save Token'}
                    </button>
                    {(upstoxToken || upstoxVaultSavedAt) && (
                      <button
                        type="button"
                        onClick={clearUpstoxTokenEverywhere}
                        disabled={upstoxVaultBusy}
                        className="px-4 py-2 bg-white hover:bg-rose-50 disabled:opacity-60 text-rose-700 border border-rose-200 font-medium text-sm rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}
                  </div>
                  {upstoxVaultSavedAt && (
                    <p className="mt-2 text-[11px] text-emerald-700 flex items-center gap-1 tabular-nums">
                      <ShieldCheck size={12} /> Server vault mein saved (AES-256-GCM): {new Date(upstoxVaultSavedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                    </p>
                  )}
                </div>
              </div>

              {upstoxToken && (
                <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3 mt-4">
                  <h4 className="text-sm font-bold text-slate-950 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-emerald-500" /> API Status & Funds
                  </h4>
                  
                  {upstoxLoading ? (
                    <div className="text-xs text-slate-900 font-medium animate-pulse">Fetching Account Data...</div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="bg-white p-3 rounded-xl border border-slate-200">
                        <label className="text-xs font-bold text-slate-900 capitalize block mb-1">User Name</label>
                        <div className="text-sm font-semibold text-slate-900">{upstoxProfile?.user_name || 'N/A'}</div>
                        <div className="text-xs text-slate-900">{upstoxProfile?.email || ''}</div>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-slate-200">
                        <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Available Margin</label>
                        <div className="text-lg font-semibold text-slate-900">₹{upstoxFunds?.available_margin ? Number(upstoxFunds.available_margin).toLocaleString() : '0.00'}</div>
                        <div className="text-xs text-slate-900 font-medium">Used: ₹{upstoxFunds?.used_margin ? Number(upstoxFunds.used_margin).toLocaleString() : '0.00'}</div>
                      </div>
                    </div>
                  )}

                  {!upstoxLoading && (upstoxOrders.length > 0 || upstoxPositions.length > 0) && (
                    <div className="mt-4">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-2">
                        <label className="text-xs font-bold text-slate-900 capitalize ">Active Orders & Positions</label>
                        <button 
                          onClick={handleExitAllUpstox}
                          className="w-full sm:w-auto bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs font-medium capitalize px-3 py-2 sm:py-1 rounded-xl transition-colors border border-rose-200"
                        >
                          KILL SWITCH (Exit All)
                        </button>
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="bg-white p-3 rounded-xl border border-slate-200">
                          <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Today's Orders</label>
                          <div className="text-lg font-semibold text-slate-950">{upstoxOrders.length} Orders</div>
                          {upstoxOrders.length > 0 && (
                            <div className="mt-2 space-y-1 max-h-32 overflow-y-auto">
                              {upstoxOrders.map((o, i) => (
                                <div key={i} className="flex justify-between items-center text-xs p-1.5 bg-slate-50 rounded-lg">
                                  <div>
                                    <span className={`font-bold ${o.transaction_type === 'BUY' ? 'text-slate-900' : 'text-rose-600'}`}>{o.transaction_type}</span> {o.tradingsymbol}
                                    <span className="block text-slate-900">{o.status}</span>
                                  </div>
                                  {(o.status === 'open' || o.status === 'pending') && (
                                    <button 
                                      onClick={() => handleCancelUpstoxOrder(o.order_id)}
                                      className="text-slate-900 hover:text-rose-600 p-1.5 bg-slate-100 hover:bg-rose-50 rounded-xl font-medium cursor-pointer"
                                    >Cancel</button>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="bg-white p-3 rounded-xl border border-slate-200">
                          <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Active Positions</label>
                          <div className="text-lg font-semibold text-slate-950">{upstoxPositions.length} Positions</div>
                        </div>
                      </div>
                    </div>
                  )}

                  {upstoxHoldings.length > 0 && !upstoxLoading && (
                    <div className="mt-4 border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                      <div className="bg-slate-100 p-2 text-xs font-bold text-slate-900 border-b border-slate-200">
                        Long Term Holdings ({upstoxHoldings.length})
                      </div>
                      <div className="max-h-48 overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 sticky top-0 z-10">
                            <tr>
                              <th className="p-2 font-bold text-slate-900">Symbol</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Qty</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Avg Price</th>
                              <th className="p-2 font-bold text-slate-900 text-right">LTP</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {upstoxHoldings.map((h, i) => {
                              const pnl = (h.last_price - h.average_price) * h.quantity;
                              return (
                                <tr key={i} className="hover:bg-slate-50">
                                  <td className="p-2 font-bold text-slate-950">{h.tradingsymbol || h.symbol}</td>
                                  <td className="p-2 text-right text-slate-900 font-medium">{h.quantity}</td>
                                  <td className="p-2 text-right text-slate-900 font-medium">₹{h.average_price.toFixed(2)}</td>
                                  <td className="p-2 text-right">
                                    <div className="font-bold text-slate-950">₹{h.last_price.toFixed(2)}</div>
                                    <div className={`text-xs font-semibold ${pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                      {pnl >= 0 ? '+' : ''}{pnl.toFixed(2)}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* GROWW TRADE API */}
          {activeTab === 'groww' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    Groww Trade API (v1.0)
                  </h3>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Official Groww endpoints linked: Token Exchange (Approval SHA-256 & TOTP), User Detail, Holdings, Positions, Margins, Orders, Smart Orders (GTT/OCO), Live LTP/Quote/OHLC, Historical Candles, Expiries, Contracts & Option Chain Greeks. Sab credentials encrypted server vault mein save hote hain (daily expiry: 6:00 AM IST).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {growwProxyLive && (
                    <span className="bg-slate-100 text-slate-800 text-xs font-medium px-2.5 py-1 rounded-lg flex items-center gap-1 border border-slate-200 whitespace-nowrap">
                      <ShieldCheck size={12} className="text-emerald-600" /> Cloud REST Proxy Live
                    </span>
                  )}
                  {growwSessionOk === true ? (
                    <span className="bg-emerald-50 text-emerald-700 text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-emerald-200 whitespace-nowrap">
                      <CheckCircle2 size={12} /> Connected
                    </span>
                  ) : (
                    <span className="bg-amber-50 text-amber-700 text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-amber-200 whitespace-nowrap">
                      <AlertCircle size={12} /> {growwSessionOk === false ? 'Expired / Error' : 'Not Connected'}
                    </span>
                  )}
                </div>
              </div>

              <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-900 block mb-1">Groww API Key</label>
                    <input
                      type="password"
                      value={growwApiKey}
                      onChange={(e) => setGrowwApiKey(e.target.value)}
                      placeholder="Paste Groww API Key"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-900 block mb-1">API Secret (Approval Flow)</label>
                    <input
                      type="password"
                      value={growwApiSecret}
                      onChange={(e) => setGrowwApiSecret(e.target.value)}
                      placeholder="SHA-256 checksum auto-computed"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleGrowwGenerateToken('approval')}
                    disabled={growwLoading || vaultBusyBroker === 'groww'}
                    className="px-3 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-medium text-xs rounded-xl transition-colors cursor-pointer"
                  >
                    Generate via Key + Secret
                  </button>
                  <input
                    type="text"
                    maxLength={6}
                    value={growwTotp}
                    onChange={(e) => setGrowwTotp(e.target.value.replace(/\D/g, ''))}
                    placeholder="6-digit TOTP"
                    className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => handleGrowwGenerateToken('totp')}
                    disabled={growwLoading || vaultBusyBroker === 'groww'}
                    className="px-3 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-medium text-xs rounded-xl transition-colors cursor-pointer"
                  >
                    Generate via TOTP
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <label className="text-xs font-bold text-slate-900 block mb-1">OR: Paste Daily Access Token</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={growwToken}
                      onChange={(e) => setGrowwToken(e.target.value)}
                      placeholder="Bearer access token (expires 6:00 AM IST)"
                      className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={handleSaveGrowwToken}
                      disabled={growwLoading || vaultBusyBroker === 'groww'}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-medium text-sm rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Save Token
                    </button>
                    {(growwToken || growwApiKey || vaultMeta.groww) && (
                      <button
                        type="button"
                        onClick={() => clearBrokerVault(
                          'groww',
                          ['groww_access_token', 'groww_api_key', 'groww_api_secret'],
                          () => {
                            setGrowwToken(''); setGrowwApiKey(''); setGrowwApiSecret(''); setGrowwTotp('');
                            setGrowwProfile(null); setGrowwMargins(null); setGrowwHoldings([]);
                            setGrowwPositions([]); setGrowwOrders([]); setGrowwSessionOk(null); setGrowwError('');
                          },
                          'Groww'
                        )}
                        disabled={vaultBusyBroker === 'groww'}
                        className="px-4 py-2 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-medium text-sm rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}
                  </div>
                  {vaultMeta.groww && (
                    <p className="mt-2 text-[11px] text-emerald-700 flex items-center gap-1 tabular-nums">
                      <ShieldCheck size={12} /> Server vault mein saved (AES-256-GCM): {new Date(vaultMeta.groww).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                    </p>
                  )}
                  {growwError && (
                    <p className="mt-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                      {growwError}
                    </p>
                  )}
                </div>
              </div>

              {(growwProfile || growwMargins || growwHoldings.length > 0 || growwOrders.length > 0 || growwPositions.length > 0) && (
                <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-white p-3 rounded-xl border border-slate-200">
                      <label className="text-xs font-bold text-slate-700 block mb-1">UCC / Segments</label>
                      <div className="text-sm font-semibold text-slate-950 font-mono tabular-nums">{growwProfile?.ucc || 'N/A'}</div>
                      <div className="text-xs text-slate-600">{Array.isArray(growwProfile?.active_segments) ? growwProfile.active_segments.join(', ') : '-'}</div>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-slate-200">
                      <label className="text-xs font-bold text-slate-700 block mb-1">Available Cash</label>
                      <div className="text-lg font-semibold text-teal-700 tabular-nums">
                        ₹{Number(growwMargins?.clear_cash ?? growwMargins?.net_margin_used ?? 0).toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="bg-white p-3 rounded-xl border border-slate-200">
                      <label className="text-xs font-bold text-slate-700 block mb-1">Summary</label>
                      <div className="text-xs text-slate-900 tabular-nums">Holdings: {growwHoldings.length} · Positions: {growwPositions.length} · Orders: {growwOrders.length}</div>
                    </div>
                  </div>
                  {growwOrders.length > 0 && (
                    <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-1 max-h-40 overflow-y-auto">
                      {growwOrders.map((o: any, i: number) => (
                        <div key={i} className="flex justify-between items-center text-xs p-1.5 bg-slate-50 rounded-lg">
                          <div>
                            <span className="font-bold">{o.transaction_type}</span> {o.trading_symbol} · Qty {o.quantity} · <span className="text-slate-600">{o.order_status || o.status}</span>
                          </div>
                          {/^(OPEN|PENDING|NEW)$/i.test(String(o.order_status || o.status || '')) && o.groww_order_id && (
                            <button
                              type="button"
                              onClick={() => handleCancelGrowwOrder(o.groww_order_id, o.segment || 'CASH')}
                              className="px-2 py-1 text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg font-medium cursor-pointer"
                            >Cancel</button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* DHAN */}
          {activeTab === 'dhan' && (
            <div className="space-y-4">
              <div className="flex justify-between items-start pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    Dhan HQ API
                  </h3>
                  <p className="text-xs text-slate-600">Requires direct API Access Token generation from Dhan HQ.</p>
                </div>
              </div>

              <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Client ID</label>
                  <input
                    type="text"
                    value={dhanClientId}
                    onChange={(e) => setDhanClientId(e.target.value)}
                    placeholder="e.g. 1000000001"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Access Token (JWT)</label>
                  <textarea
                    value={dhanAccessToken}
                    onChange={(e) => setDhanAccessToken(e.target.value)}
                    rows={4}
                    placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:border-slate-400 font-mono tabular-nums resize-none"
                  />
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={saveDhanConfig}
                    disabled={vaultBusyBroker === 'dhan'}
                    className="flex-1 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:opacity-60 text-white font-medium text-sm py-3 rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck size={18} /> Save & Connect Dhan
                  </button>
                  {(dhanAccessToken || dhanClientId || vaultMeta.dhan) && (
                    <button
                      type="button"
                      onClick={() => clearBrokerVault(
                        'dhan',
                        ['dhan_client_id', 'dhan_access_token'],
                        () => { setDhanClientId(''); setDhanAccessToken(''); setDhanFunds(null); setDhanHoldings([]); },
                        'Dhan'
                      )}
                      disabled={vaultBusyBroker === 'dhan'}
                      className="px-4 py-3 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-medium text-sm rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
                {vaultMeta.dhan && (
                  <p className="text-[11px] text-emerald-700 flex items-center gap-1 tabular-nums">
                    <ShieldCheck size={12} /> Server vault mein saved (AES-256-GCM): {new Date(vaultMeta.dhan).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                  </p>
                )}
              </div>

              {(dhanFunds || dhanHoldings.length > 0) && (
                <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3 mt-4">
                  <h4 className="text-sm font-bold text-slate-950 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-emerald-500" /> Dhan API Status
                  </h4>
                  
                  {dhanLoading ? (
                    <div className="text-xs text-slate-900 font-medium animate-pulse">Fetching Account Data...</div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="bg-white p-3 rounded-xl border border-slate-200">
                        <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Available Margin</label>
                        <div className="text-lg font-semibold text-emerald-700">₹{dhanFunds?.availabelBalance ? Number(dhanFunds.availabelBalance).toLocaleString() : '0.00'}</div>
                        <div className="text-xs text-slate-900 font-medium">Used: ₹{dhanFunds?.utilizedAmount ? Number(dhanFunds.utilizedAmount).toLocaleString() : '0.00'}</div>
                      </div>
                    </div>
                  )}

                  {dhanHoldings.length > 0 && !dhanLoading && (
                    <div className="mt-4 border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                      <div className="bg-slate-100 p-2 text-xs font-bold text-slate-900 border-b border-slate-200">
                        Holdings ({dhanHoldings.length})
                      </div>
                      <div className="max-h-48 overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 sticky top-0 z-10">
                            <tr>
                              <th className="p-2 font-bold text-slate-900">Symbol</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Qty</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Avg Price</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {dhanHoldings.map((h, i) => (
                              <tr key={i} className="hover:bg-slate-50">
                                <td className="p-2 font-bold text-slate-950">{h.tradingSymbol}</td>
                                <td className="p-2 text-right text-slate-900 font-medium">{h.totalQty}</td>
                                <td className="p-2 text-right text-slate-900 font-medium">₹{Number(h.avgCostPrice).toFixed(2)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ANGEL ONE */}
          {activeTab === 'angel' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    Angel SmartAPI
                  </h3>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Cloud REST proxy se login, funds aur holdings sync hote hain. Login ke baad session JWT encrypted server vault mein save hota hai (PC + phone sync). MPIN kabhi save nahi hota. Note: JWT daily expire hota hai (fresh TOTP required) aur order APIs ke liye SmartAPI portal par real Static IP whitelist chahiye.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {angelProxyLive && (
                    <span className="bg-slate-100 text-slate-800 text-xs font-medium px-2.5 py-1 rounded-lg flex items-center gap-1 border border-slate-200 whitespace-nowrap">
                      <ShieldCheck size={12} className="text-emerald-600" /> Cloud REST Proxy Live
                    </span>
                  )}
                  {angelSessionOk === true ? (
                    <span className="bg-emerald-50 text-emerald-700 text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-emerald-200 whitespace-nowrap">
                      <CheckCircle2 size={12} /> Session Active
                    </span>
                  ) : angelSessionOk === false ? (
                    <span className="bg-rose-50 text-rose-700 text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-rose-200 whitespace-nowrap">
                      <AlertCircle size={12} /> Session Expired
                    </span>
                  ) : (
                    <span className="bg-amber-50 text-amber-700 text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1 border border-amber-200 whitespace-nowrap">
                      <AlertCircle size={12} /> Not Logged In
                    </span>
                  )}
                </div>
              </div>

              <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">SmartAPI Key</label>
                  <input
                    type="password"
                    value={angelApiKey}
                    onChange={(e) => setAngelApiKey(e.target.value)}
                    placeholder="Enter SmartAPI Key"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Client Code</label>
                  <input
                    type="text"
                    value={angelClientCode}
                    onChange={(e) => setAngelClientCode(e.target.value)}
                    placeholder="e.g. S123456"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums capitalize"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">MPIN / Password</label>
                  <input
                    type="password"
                    value={angelPin}
                    onChange={(e) => setAngelPin(e.target.value)}
                    placeholder="Enter 4-digit PIN"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">TOTP Code (Google Authenticator)</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={angelTotp}
                    onChange={(e) => setAngelTotp(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit TOTP"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums "
                  />
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={handleAngelLogin}
                    disabled={angelLoading || angelVaultBusy}
                    className="flex-1 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white font-medium text-sm py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {angelLoading ? <RefreshCw size={18} className="animate-spin" /> : <ShieldCheck size={18} />} 
                    {angelToken ? 'Reconnect Angel One' : 'Login to Angel One'}
                  </button>
                  {(angelToken || angelVaultSavedAt) && (
                    <button
                      type="button"
                      onClick={clearAngelSessionEverywhere}
                      disabled={angelVaultBusy}
                      className="px-4 py-3 bg-white hover:bg-rose-50 disabled:opacity-60 text-rose-700 border border-rose-200 font-medium text-sm rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
                {angelVaultSavedAt && (
                  <p className="text-[11px] text-emerald-700 flex items-center gap-1 tabular-nums">
                    <ShieldCheck size={12} /> Server vault mein saved (AES-256-GCM, no MPIN): {new Date(angelVaultSavedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                  </p>
                )}
              </div>

              {angelToken && (
                <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3 mt-4">
                  <h4 className="text-sm font-bold text-slate-950 border-b border-slate-200 pb-2 flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-emerald-500" /> Angel One Status
                  </h4>
                  
                  {angelLoading ? (
                    <div className="text-xs text-slate-900 font-medium animate-pulse">Fetching Account Data...</div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="bg-white p-3 rounded-xl border border-slate-200">
                        <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Available Margin</label>
                        <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums">₹{angelFunds?.availablecash ? Number(angelFunds.availablecash).toLocaleString() : '0.00'}</div>
                        <div className="text-xs text-slate-900 font-medium">Net: ₹{angelFunds?.net || '0.00'}</div>
                      </div>
                    </div>
                  )}

                  {angelHoldings.length > 0 && !angelLoading && (
                    <div className="mt-4 border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                      <div className="bg-slate-100 p-2 text-xs font-bold text-slate-900 border-b border-slate-200">
                        Holdings ({angelHoldings.length})
                      </div>
                      <div className="max-h-48 overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 sticky top-0 z-10">
                            <tr>
                              <th className="p-2 font-bold text-slate-900">Symbol</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Qty</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Avg Price</th>
                              <th className="p-2 font-bold text-slate-900 text-right">LTP</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {angelHoldings.map((h, i) => {
                              const pnl = h.profitandloss;
                              return (
                                <tr key={i} className="hover:bg-slate-50">
                                  <td className="p-2 font-bold text-slate-950">{h.tradingsymbol}</td>
                                  <td className="p-2 text-right text-slate-900 font-medium">{h.quantity}</td>
                                  <td className="p-2 text-right text-slate-900 font-medium">₹{Number(h.averageprice).toFixed(2)}</td>
                                  <td className="p-2 text-right">
                                    <div className="font-bold text-slate-950">₹{Number(h.ltp).toFixed(2)}</div>
                                    <div className={`text-xs font-semibold ${pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                      {pnl >= 0 ? '+' : ''}{Number(pnl).toFixed(2)}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Honest Angel One SmartAPI Status & Optional App Registry */}
              <div className="bg-white rounded-lg border border-slate-200 p-3 shadow-sm space-y-3 mt-4">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center border-b border-slate-100 pb-2 gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${angelSessionOk === true ? 'bg-emerald-500' : angelSessionOk === false ? 'bg-rose-500' : 'bg-slate-400'}`} />
                      <h3 className="font-semibold text-sm text-slate-950 font-display">SmartAPI Status & App Notes (Angel One)</h3>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">Browser WebSocket tick stream connected nahi hai. Charts ke liye Upstox 1-Yr Analytics proxy live hai; Angel One REST APIs (funds/holdings/orders) yahan se verify hoti hain.</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsFormExpanded(!isFormExpanded)}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-xl transition-colors cursor-pointer"
                    >
                      {isFormExpanded ? 'Close Notes' : 'App Registry Notes'}
                    </button>
                    <button
                      type="button"
                      onClick={fetchAngelData}
                      disabled={angelLoading}
                      className="px-3 py-1.5 text-xs font-medium rounded-xl transition-colors cursor-pointer bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white"
                    >
                      {angelLoading ? 'Checking...' : 'Check Account Status'}
                    </button>
                  </div>
                </div>

                <AnimatePresence>
                  {isFormExpanded && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="bg-slate-50 p-2 rounded-xl space-y-1 text-xs mb-2 mt-2">
                        <p className="font-bold text-slate-900">Update App Registry</p>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-1">
                          <div>
                            <label className="block text-xs capitalize font-bold text-slate-900 mb-1">App Name</label>
                            <input
                              type="text"
                              value={smartAppName}
                              onChange={(e) => setSmartAppName(e.target.value)}
                              className="w-full p-1 bg-white border border-slate-200 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs capitalize font-bold text-slate-900 mb-1">Redirect URL</label>
                            <input
                              type="text"
                              value={smartRedirectUrl}
                              onChange={(e) => setSmartRedirectUrl(e.target.value)}
                              className="w-full p-1 bg-white border border-slate-200 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs capitalize font-bold text-slate-900 mb-1">Authorization IP</label>
                            <input
                              type="text"
                              value={smartPrimaryIp}
                              onChange={(e) => setSmartPrimaryIp(e.target.value)}
                              className="w-full p-1 bg-white border border-slate-200 rounded-lg text-xs"
                            />
                          </div>
                          <div className="flex items-end">
                            <button
                              onClick={handleSaveSmartApi}
                              disabled={isSavingApi}
                              className="w-full py-1 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:opacity-50 text-white font-medium rounded-xl cursor-pointer"
                            >
                              {isSavingApi ? 'Saving Connection...' : 'Save Config & Apply'}
                            </button>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
                  <div className="lg:col-span-2 border border-slate-200 rounded-xl overflow-hidden bg-white text-xs shadow-xs">
                    <div className="bg-slate-50 border-b border-slate-200 p-2 flex flex-col justify-between gap-1.5">
                      <div className="flex justify-between items-start">
                        <h4 className="text-sm font-semibold text-slate-950 tracking-tight flex items-center">
                          My Smart API & Apps
                          <InfoTooltip text="Algo trading orders placed from these apps will be executed (max 5 apps)." />
                        </h4>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs bg-slate-200/80 text-slate-900 font-bold px-1.5 py-0.5 rounded-xl capitalize">API Type: Trading</span>
                        </div>
                      </div>
                      <p className="text-xs font-semibold text-rose-600 bg-rose-50/50 p-1.5 rounded-xl border border-rose-100 mt-1">
                        ⚠️ Primary IP and Secondary IP can be updated once in a week only.
                      </p>
                    </div>
                    
                    <div className="p-1 border-b border-slate-100 bg-slate-50/20 flex flex-wrap gap-2 items-center justify-between text-xs">
                      <div className="flex items-center gap-1">
                        <span className="text-slate-900 font-bold capitalize text-xs">API Key:</span>
                        <span className="font-mono tabular-nums bg-slate-100 px-1 py-1 rounded-xl select-all font-semibold text-slate-705">
                          {angelApiKey || 'Not configured'}
                        </span>
                        <button 
                          onClick={() => {
                            if (!angelApiKey) { toast.error('Configure an Angel One API key first.'); return; }
                            navigator.clipboard.writeText(angelApiKey);
                            toast.success('🔑 Key copied to clipboard!');
                          }}
                          className="text-slate-900 hover:underline hover:text-slate-900 font-medium text-xs cursor-pointer"
                        >
                          Copy Key
                        </button>
                      </div>
                      
                      <button
                        onClick={() => setIsFormExpanded(true)}
                        className="bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs px-2 py-1 rounded-xl shrink-0 transition-colors cursor-pointer"
                      >
                        + ADD APP
                      </button>
                    </div>

                    <div className="overflow-x-auto no-scrollbar">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50/60 border-b border-slate-300 text-slate-900 text-xs capitalize font-bold ">
                            <th className="p-1">App Name</th>
                            <th className="p-1">Redirect URL</th>
                            <th className="p-1">Postback URL</th>
                            <th className="p-1">Primary Static IP</th>
                            <th className="p-1">Secondary Static IP</th>
                            <th className="p-1 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 ">
                          <tr className="hover:bg-slate-50/30 text-slate-900">
                            <td className="p-1 font-bold text-slate-950">{smartAppName || 'Not set'}</td>
                            <td className="p-1 max-w-[120px] truncate" title={smartRedirectUrl || ''}>
                              {smartRedirectUrl ? (
                                <a href={smartRedirectUrl} target="_blank" rel="noreferrer" className="text-blue-500 hover:underline font-mono tabular-nums truncate block">
                                  {smartRedirectUrl}
                                </a>
                              ) : (
                                <span className="text-slate-500">Not set</span>
                              )}
                            </td>
                            <td className="p-1 font-mono tabular-nums text-slate-900">{smartPostbackUrl || '-'}</td>
                            <td className="p-1 font-mono tabular-nums text-slate-900">{smartPrimaryIp || 'Not set'}</td>
                            <td className="p-1 font-mono tabular-nums text-slate-900">{smartSecondaryIp || '-'}</td>
                            <td className="p-1 text-right font-bold">
                              <div className="flex justify-end gap-1 text-indigo-650">
                                <button 
                                  onClick={() => setIsFormExpanded(true)}
                                  className="hover:underline text-xs font-medium cursor-pointer"
                                >
                                  EDIT
                                </button>
                                <button 
                                  onClick={() => {
                                    setSmartAppName('');
                                    setSmartRedirectUrl('');
                                    setSmartPrimaryIp('');
                                    toast.success('Row cleared. Fill form & save to reset App registry.');
                                  }}
                                  className="text-slate-900 hover:text-red-500 text-xs font-medium cursor-pointer"
                                >
                                  DELETE
                                </button>
                              </div>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="bg-slate-950 text-zinc-300 font-mono tabular-nums rounded-xl p-2.5 text-xs flex flex-col justify-between max-h-[160px] overflow-hidden min-h-[140px]">
                    <div className="flex justify-between items-center border-b border-zinc-800 pb-1.5 text-zinc-400">
                      <span className="flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${angelSessionOk === true ? 'bg-emerald-500' : angelSessionOk === false ? 'bg-rose-500' : 'bg-zinc-600'}`} />
                        REST API STATUS LOG
                      </span>
                      <span className="text-xs font-mono tabular-nums">
                        {angelSessionOk === true ? 'SESSION OK' : angelSessionOk === false ? 'EXPIRED / ERROR' : 'NOT LOGGED IN'}
                      </span>
                    </div>
                    
                    <div className="flex-1 overflow-y-auto space-y-1 py-1.5 scrollbar-thin">
                      {feedLogs.length === 0 ? (
                        <p className="text-zinc-500 italic text-center pt-3">No REST check yet. Login karein ya "Check Account Status" dabayein.</p>
                      ) : (
                        feedLogs.map((log, idx) => (
                          <p key={idx} className="break-words select-all leading-tight">{log}</p>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>

            </div>
          )}
          {/* ZERODHA */}
          {activeTab === 'zerodha' && (
            <div className="space-y-4">
              <div className="flex justify-between items-start pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    Zerodha Kite Connect
                  </h3>
                  <p className="text-xs text-slate-600">Connect using Kite API Key and Secret.</p>
                </div>
                {kiteToken ? (
                  <span className="bg-emerald-50 text-emerald-700 text-xs font-semibold capitalize px-2 py-1 rounded-xl flex items-center gap-1 border border-emerald-200">
                    <CheckCircle2 size={12} /> Connected
                  </span>
                ) : (
                  <span className="bg-amber-50 text-amber-700 text-xs font-semibold capitalize px-2 py-1 rounded-xl flex items-center gap-1 border border-amber-200">
                    <AlertCircle size={12} /> Disconnected
                  </span>
                )}
              </div>

              <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Kite API Key</label>
                  <input
                    type="password"
                    value={kiteApiKey}
                    onChange={(e) => setKiteApiKey(e.target.value)}
                    placeholder="Enter Kite API Key"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Kite API Secret</label>
                  <input
                    type="password"
                    value={kiteApiSecret}
                    onChange={(e) => setKiteApiSecret(e.target.value)}
                    placeholder="Enter Kite API Secret"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-slate-400 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-900 capitalize block mb-1">Redirect URI (Configure in Kite Developer)</label>
                  <code className="block w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono tabular-nums select-all">
                    {redirectUri}
                  </code>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  <button
                    onClick={initiateKiteLogin}
                    className="flex-1 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white font-medium text-sm py-3 px-4 rounded-xl transition-colors shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {kiteToken ? <RefreshCw size={18} /> : <LinkIcon size={18} />}
                    {kiteToken ? 'Reconnect Zerodha Account' : 'Connect to Kite API'}
                  </button>
                  {(kiteToken || kiteApiKey || vaultMeta.zerodha) && (
                    <button
                      type="button"
                      onClick={() => clearBrokerVault(
                        'zerodha',
                        ['kite_api_key', 'kite_api_secret', 'kite_access_token'],
                        () => { setKiteApiKey(''); setKiteApiSecret(''); setKiteToken(''); setKiteFunds(null); setKiteHoldings([]); },
                        'Zerodha Kite'
                      )}
                      disabled={vaultBusyBroker === 'zerodha'}
                      className="px-4 py-3 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-medium text-sm rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
                {vaultMeta.zerodha && (
                  <p className="text-[11px] text-emerald-700 flex items-center gap-1 tabular-nums">
                    <ShieldCheck size={12} /> Server vault mein saved (AES-256-GCM): {new Date(vaultMeta.zerodha).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                  </p>
                )}
              </div>

              {kiteToken && (
                <div className="space-y-4 pt-2">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Funds Card */}
                    <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-sm relative overflow-hidden">
                      <div className="flex justify-between items-start mb-2">
                        <h4 className="font-bold text-slate-950 flex items-center gap-1.5 text-sm">
                          <Building2 size={16} className="text-rose-500" />
                          Zerodha Funds
                        </h4>
                        {kiteLoading && <RefreshCw size={14} className="animate-spin text-slate-900" />}
                      </div>
                      
                      {kiteFunds ? (
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-900 font-bold">Available Margin</span>
                            <span className="font-semibold text-slate-950">₹{kiteFunds.available?.margin?.toLocaleString('en-IN') || 0}</span>
                          </div>
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-900 font-bold">Used Margin</span>
                            <span className="font-bold text-slate-950">₹{kiteFunds.utilised?.debits?.toLocaleString('en-IN') || 0}</span>
                          </div>
                          <div className="flex justify-between text-xs pt-1 border-t border-slate-100 mt-1">
                            <span className="text-slate-900 font-bold">Net Balance</span>
                            <span className="font-semibold text-rose-600">₹{kiteFunds.net?.toLocaleString('en-IN') || 0}</span>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-900">Loading funds data...</p>
                      )}
                    </div>
                  </div>

                  {/* Holdings List */}
                  {kiteHoldings.length > 0 && (
                    <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-sm">
                      <div className="bg-slate-50 border-b border-slate-200 p-3 flex justify-between items-center">
                        <h4 className="font-bold text-slate-950 flex items-center gap-1.5 text-sm">
                          <BarChart3 size={16} className="text-rose-500" />
                          Live Holdings Sync
                        </h4>
                        <span className="bg-rose-100 text-rose-800 text-xs font-bold px-2 py-0.5 rounded-full">
                          {kiteHoldings.length} Assets
                        </span>
                      </div>
                      <div className="max-h-48 overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 sticky top-0 z-10">
                            <tr>
                              <th className="p-2 font-bold text-slate-900">Symbol</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Qty</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Avg Price</th>
                              <th className="p-2 font-bold text-slate-900 text-right">LTP</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {kiteHoldings.map((h, i) => {
                              const pnl = h.pnl;
                              return (
                                <tr key={i} className="hover:bg-slate-50">
                                  <td className="p-2 font-bold text-slate-950">{h.tradingsymbol}</td>
                                  <td className="p-2 text-right text-slate-900 font-medium">{h.quantity}</td>
                                  <td className="p-2 text-right text-slate-900 font-medium">₹{Number(h.average_price).toFixed(2)}</td>
                                  <td className="p-2 text-right">
                                    <div className="font-bold text-slate-950">₹{Number(h.last_price).toFixed(2)}</div>
                                    <div className={`text-xs font-semibold ${pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                      {pnl >= 0 ? '+' : ''}{Number(pnl).toFixed(2)}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          
          {/* BINANCE */}
          {activeTab === 'binance' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    {binanceMode === 'web3' ? 'Binance Web3 API (On-Chain)' : 'Binance Spot API (CEX)'}
                  </h3>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {binanceMode === 'web3'
                      ? 'Official web3.binance.com/build API (X-OC-APIKEY, ISO-8601 X-OC-TIMESTAMP, Base64 HMAC-SHA256 X-OC-SIGN with /build prefix). Wallet, Market, Swap, Tx aur DeFi routes linked.'
                      : 'Official api.binance.com Spot API (64-char System-generated HMAC key via X-MBX-APIKEY). Web3 Portal keys Spot par kaam nahi karti — Web3 mode select karein.'}
                  </p>
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBinanceMode('web3')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer transition-colors ${binanceMode === 'web3' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:text-slate-950'}`}
                  >
                    Web3 API
                  </button>
                  <button
                    type="button"
                    onClick={() => setBinanceMode('spot')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer transition-colors ${binanceMode === 'spot' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:text-slate-950'}`}
                  >
                    Spot CEX
                  </button>
                </div>
              </div>

              {binanceMode === 'web3' ? (
                <>
                  <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3">
                    {web3ProxyLive && (
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-1">
                        <ShieldCheck size={13} className="text-emerald-600" />
                        Cloud Proxy Live · web3.binance.com/build
                        {web3ChainsCount !== null && <span className="text-emerald-700">· {web3ChainsCount} chains verified</span>}
                      </div>
                    )}
                    <div>
                      <label className="text-xs font-bold text-slate-900 block mb-1">Web3 API Key (X-OC-APIKEY)</label>
                      <div className="relative flex items-center">
                        <input
                          type={showWeb3Key ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={web3ApiKey}
                          onChange={(e) => setWeb3ApiKey(e.target.value)}
                          placeholder="Binance Web3 Developer Portal API Key"
                          className="w-full pl-3 pr-10 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-yellow-400 font-mono tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setShowWeb3Key((v) => !v)}
                          className="absolute right-2 p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                          title={showWeb3Key ? 'Hide API Key' : 'Show API Key'}
                        >
                          {showWeb3Key ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-900 block mb-1">Web3 Secret Key (HMAC-SHA256 Base64)</label>
                      <div className="relative flex items-center">
                        <input
                          type={showWeb3Secret ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={web3ApiSecret}
                          onChange={(e) => setWeb3ApiSecret(e.target.value)}
                          placeholder="Binance Web3 Developer Portal Secret Key"
                          className="w-full pl-3 pr-10 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-yellow-400 font-mono tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setShowWeb3Secret((v) => !v)}
                          className="absolute right-2 p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                          title={showWeb3Secret ? 'Hide Secret Key' : 'Show Secret Key'}
                        >
                          {showWeb3Secret ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <label className="text-xs font-bold text-slate-900 block mb-1">Wallet Address (Optional — Token Balances)</label>
                        <input
                          type="text"
                          autoComplete="off"
                          value={web3WalletAddress}
                          onChange={(e) => setWeb3WalletAddress(e.target.value)}
                          placeholder="0x... or Solana wallet address"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-yellow-400 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-900 block mb-1">Chain</label>
                        <select
                          value={web3ChainId}
                          onChange={(e) => setWeb3ChainId(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-yellow-400"
                        >
                          {WEB3_CHAIN_OPTIONS.map((c) => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="pt-2 flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        onClick={handleSaveBinanceWeb3}
                        disabled={web3Loading || vaultBusyBroker === 'binance_web3'}
                        className="flex-1 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:opacity-60 text-white font-medium text-sm py-3 rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ShieldCheck size={18} /> {web3Loading ? 'Verifying...' : 'Verify & Save Web3 API'}
                      </button>
                      {(web3ApiKey || web3ApiSecret || vaultMeta.binance_web3) && (
                        <button
                          type="button"
                          onClick={() => clearBrokerVault(
                            'binance_web3',
                            ['binance_web3_api_key', 'binance_web3_api_secret', 'binance_web3_wallet_address', 'binance_web3_chain_id'],
                            () => { setWeb3ApiKey(''); setWeb3ApiSecret(''); setWeb3WalletAddress(''); setWeb3ChainsCount(null); setWeb3Balances([]); setWeb3Error(''); },
                            'Binance Web3'
                          )}
                          disabled={vaultBusyBroker === 'binance_web3'}
                          className="px-4 py-3 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-medium text-sm rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Disconnect
                        </button>
                      )}
                    </div>
                    {vaultMeta.binance_web3 && (
                      <p className="text-[11px] text-emerald-700 flex items-center gap-1 tabular-nums">
                        <ShieldCheck size={12} /> Server vault mein saved (AES-256-GCM): {new Date(vaultMeta.binance_web3).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                      </p>
                    )}
                    {web3Error && (
                      <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                        {web3Error}
                      </p>
                    )}
                  </div>

                  {web3Balances.length > 0 && (
                    <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-2 mt-2">
                      <h4 className="text-sm font-bold text-slate-950 border-b border-slate-200 pb-2 flex items-center gap-2">
                        <CheckCircle2 size={16} className="text-emerald-500" /> Web3 Token Balances ({web3Balances.length})
                      </h4>
                      <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 sticky top-0">
                            <tr>
                              <th className="p-2 font-bold text-slate-900">Token</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Balance</th>
                              <th className="p-2 font-bold text-slate-900 text-right">Price (USD)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {web3Balances.map((t: any, i: number) => (
                              <tr key={i} className="hover:bg-slate-50">
                                <td className="p-2 font-bold text-slate-950">{t.symbol || t.name || t.tokenContractAddress?.slice(0, 8)}</td>
                                <td className="p-2 text-right font-mono tabular-nums">{t.balance ?? t.amount ?? '0'}</td>
                                <td className="p-2 text-right font-mono tabular-nums">${Number(t.tokenPrice || t.price || 0).toFixed(4)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3">
                    <div>
                      <label className="text-xs font-bold text-slate-900 block mb-1">API Key</label>
                      <div className="relative flex items-center">
                        <input
                          type={showBinanceKey ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={binanceApiKey}
                          onChange={(e) => setBinanceApiKey(e.target.value)}
                          placeholder="64-character Binance Spot API Key"
                          className="w-full pl-3 pr-10 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-yellow-400 font-mono tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setShowBinanceKey((v) => !v)}
                          className="absolute right-2 p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                          title={showBinanceKey ? 'Hide API Key' : 'Show API Key'}
                        >
                          {showBinanceKey ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                      {binanceApiKey.trim().length > 0 && !/^[A-Za-z0-9]{64}$/.test(binanceApiKey.trim()) && (
                        <p className="mt-1 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 tabular-nums">
                          Binance Spot API Key 64 alphanumeric chars ki hoti hai (abhi: {binanceApiKey.trim().length} chars). Agar aapki key Web3 Developer Portal ki hai to upar "Web3 API" tab select karein.
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-900 block mb-1">API Secret</label>
                      <div className="relative flex items-center">
                        <input
                          type={showBinanceSecret ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={binanceApiSecret}
                          onChange={(e) => setBinanceApiSecret(e.target.value)}
                          placeholder="64-character Binance Spot API Secret"
                          className="w-full pl-3 pr-10 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:border-yellow-400 font-mono tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setShowBinanceSecret((v) => !v)}
                          className="absolute right-2 p-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                          title={showBinanceSecret ? 'Hide API Secret' : 'Show API Secret'}
                        >
                          {showBinanceSecret ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 flex flex-col sm:flex-row gap-2">
                      <button
                        onClick={handleSaveBinanceKeys}
                        disabled={binanceLoading || vaultBusyBroker === 'binance'}
                        className="flex-1 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:opacity-60 text-white font-medium text-sm py-3 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ShieldCheck size={18} /> Save & Connect Binance Spot
                      </button>
                      {(binanceApiKey || binanceApiSecret || vaultMeta.binance) && (
                        <button
                          type="button"
                          onClick={() => clearBrokerVault(
                            'binance',
                            ['binance_api_key', 'binance_api_secret'],
                            () => { setBinanceApiKey(''); setBinanceApiSecret(''); setBinanceFunds([]); setBinanceError(''); },
                            'Binance'
                          )}
                          disabled={vaultBusyBroker === 'binance'}
                          className="px-4 py-3 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-medium text-sm rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Disconnect
                        </button>
                      )}
                    </div>
                    {vaultMeta.binance && (
                      <p className="text-[11px] text-emerald-700 flex items-center gap-1 tabular-nums">
                        <ShieldCheck size={12} /> Server vault mein saved (AES-256-GCM): {new Date(vaultMeta.binance).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                      </p>
                    )}
                    {binanceError && (
                      <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                        {binanceError}
                      </p>
                    )}
                  </div>

                  {(binanceFunds.length > 0) && (
                    <div className="bg-slate-50 rounded-lg p-4 border border-slate-200 space-y-3 mt-4">
                      <h4 className="text-sm font-bold text-slate-950 border-b border-slate-200 pb-2 flex items-center gap-2">
                        <CheckCircle2 size={16} className="text-emerald-500" /> Binance Spot Balances
                      </h4>
                      {binanceLoading ? (
                        <div className="text-xs text-slate-900 font-medium animate-pulse">Fetching Account Data...</div>
                      ) : (
                        <div className="mt-2 border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                          <div className="max-h-48 overflow-y-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-50 sticky top-0 z-10">
                                <tr>
                                  <th className="p-2 font-bold text-slate-900">Asset</th>
                                  <th className="p-2 font-bold text-slate-900 text-right">Free</th>
                                  <th className="p-2 font-bold text-slate-900 text-right">Locked</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {binanceFunds.map((h, i) => (
                                  <tr key={i} className="hover:bg-slate-50">
                                    <td className="p-2 font-bold text-slate-950">{h.asset}</td>
                                    <td className="p-2 text-right text-slate-900 font-medium">{parseFloat(h.free).toFixed(4)}</td>
                                    <td className="p-2 text-right text-slate-900 font-medium">{parseFloat(h.locked).toFixed(4)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
