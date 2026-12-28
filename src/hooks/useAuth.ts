import { useState, useEffect } from 'react';
import { auth } from '../firebase';
import { onAuthStateChanged, User } from 'firebase/auth';

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [pendingMigrationData, setPendingMigrationData] = useState<any | null>(null);

  useEffect(() => {
    // Guest/offline login removed: strict per-user Google/non-anonymous Firebase Auth only.
    const unsubscribe = onAuthStateChanged(auth, async (usr) => {
      if (usr?.isAnonymous) {
        await auth.signOut().catch(() => {});
        setUser(null);
        setAuthLoading(false);
        return;
      }
      if (usr) {
        localStorage.removeItem('isOfflineMode');
        localStorage.removeItem('guest_user_id');
      }
      setUser(usr);
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, []);

  return { user, setUser, authLoading, setAuthLoading, pendingMigrationData, setPendingMigrationData };
}
