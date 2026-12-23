import { doc, getDoc, setDoc, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db } from '../firebase';

let syncTimeout: any = null;
let isSyncingToCloud = false;
let pendingResync = false;

const originalSetItem = localStorage.setItem.bind(localStorage);
const originalRemoveItem = localStorage.removeItem.bind(localStorage);
const originalClear = localStorage.clear.bind(localStorage);

let currentUserId: string | null = null;
let isInterceptorActive = false;

const getSyncKey = (uid: string) => `cloud_sync_updated_at_${uid}`;
const isSensitiveSyncKey = (key: string) =>
  key.startsWith('cloud_sync_updated_at') ||
  key === 'investmant_unlocked' ||
  /custom_google|oauth|access_token|api_secret|api_key|privatekey|totp|metaapi|smartapi|angel_pin/i.test(key);

export async function restoreFromCloud(userId: string): Promise<boolean> {
  try {
    currentUserId = userId;
    const syncKey = getSyncKey(userId);
    const docRef = doc(db, 'users', userId, 'cloudSync', 'localStorage');
    const docSnap = await getDoc(docRef);

    if (docSnap.exists()) {
      const data = docSnap.data();
      const cloudUpdatedAt = data.updatedAt ? (data.updatedAt as Timestamp).toMillis() : 0;
      const localUpdatedAt = parseInt(localStorage.getItem(syncKey) || '0', 10) || 0;

      if (cloudUpdatedAt > localUpdatedAt) {
        console.log('[CloudSync] Cloud is newer. Restoring data to local storage...');
        const payload = data.payload || {};
        for (const [key, value] of Object.entries(payload)) {
          if (typeof value === 'string' && !isSensitiveSyncKey(key) && (key.includes(userId) || key.includes('tax_') || key.includes('theme'))) {
            originalSetItem(key, value);
          }
        }
        originalSetItem(syncKey, cloudUpdatedAt.toString());
        return true;
      } else {
        console.log('[CloudSync] Local data is up to date.');
      }
    } else {
      console.log('[CloudSync] No cloud backup found. Starting fresh.');
    }
  } catch (error) {
    console.error('[CloudSync] Error restoring from cloud:', error);
  }
  return false;
}

function triggerDebouncedSync() {
  if (!currentUserId || currentUserId.startsWith('guest_offline_')) return;
  if (syncTimeout) clearTimeout(syncTimeout);

  syncTimeout = setTimeout(async () => {
    const uid = currentUserId;
    if (!uid || uid.startsWith('guest_offline_')) return;
    if (isSyncingToCloud) {
      pendingResync = true;
      return;
    }
    isSyncingToCloud = true;
    const syncKey = getSyncKey(uid);

    try {
      const payload: Record<string, string> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || isSensitiveSyncKey(key)) continue;
        const isUserKey = key.includes(uid);
        const isCommonKey = key.includes('tax_') || key.includes('theme');
        if (isUserKey || isCommonKey) {
          payload[key] = localStorage.getItem(key) || '';
        }
      }

      if (Object.keys(payload).length === 0) return;

      const docRef = doc(db, 'users', uid, 'cloudSync', 'localStorage');
      await setDoc(docRef, {
        payload,
        updatedAt: serverTimestamp()
      }, { merge: true });

      originalSetItem(syncKey, Date.now().toString());
      console.log(`[CloudSync] ✅ Successfully backed up ${Object.keys(payload).length} keys to cloud.`);
    } catch (error) {
      console.error('[CloudSync] ❌ Failed to sync to cloud:', error);
    } finally {
      isSyncingToCloud = false;
      if (pendingResync && currentUserId === uid) {
        pendingResync = false;
        triggerDebouncedSync();
      }
    }
  }, 2000);
}

export function initCloudSyncInterceptor(userId: string) {
  // Don't intercept for offline/guest users — they have no Firebase account
  if (!userId || userId.startsWith('guest_offline_')) return;
  
  currentUserId = userId;
  
  if (isInterceptorActive) return;
  isInterceptorActive = true;

  console.log('[CloudSync] Interceptor activated for user:', userId);

  localStorage.setItem = function(key: string, value: string) {
    originalSetItem(key, value);
    if (!isSensitiveSyncKey(key)) {
      triggerDebouncedSync();
    }
  };

  localStorage.removeItem = function(key: string) {
    originalRemoveItem(key);
    if (!isSensitiveSyncKey(key)) {
      triggerDebouncedSync();
    }
  };

  localStorage.clear = function() {
    originalClear();
    triggerDebouncedSync();
  };
}

/**
 * Call this on logout to reset the sync interceptor state.
 */
export function resetCloudSyncInterceptor() {
  if (syncTimeout) {
    clearTimeout(syncTimeout);
    syncTimeout = null;
  }
  pendingResync = false;
  currentUserId = null;
  isInterceptorActive = false;
  localStorage.setItem = originalSetItem;
  localStorage.removeItem = originalRemoveItem;
  localStorage.clear = originalClear;
  console.log('[CloudSync] Interceptor reset on logout.');
}
