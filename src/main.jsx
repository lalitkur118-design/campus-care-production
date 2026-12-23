import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { initTheme } from '@/lib/theme';

initTheme();
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);

// Installable app (PWA): the worker only caches the app shell and never touches API calls. Registered in production builds only.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* installability is optional */ }); });
}
