import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App.tsx';
import './index.css';

// Support clean URLs like /terminal or /market with HashRouter
if (typeof window !== 'undefined' && !window.location.hash && window.location.pathname && window.location.pathname !== '/') {
  window.history.replaceState(null, '', `/#${window.location.pathname}${window.location.search}`);
}

// Force cleanup Service Workers inside Android/Capacitor WebView 
// to prevent aggressive caching from blocking APK updates.
if (typeof window !== 'undefined') {
  const isCapacitor = !!(window as any).Capacitor;
  if (isCapacitor) {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.unregister();
          console.log('Unregistered SW to prevent APK cache issues');
        }
      }).catch(console.error);
    }
    if ('caches' in window) {
      caches.keys().then((names) => {
        for (const name of names) {
          caches.delete(name);
        }
      }).catch(console.error);
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
