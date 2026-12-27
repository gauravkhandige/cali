import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    const dispatchSwUpdate = () => {
      window.dispatchEvent(new CustomEvent('calios:sw-update'));
    };
    registerSW({
      immediate: true,
      onNeedRefresh: dispatchSwUpdate,
      onNeedReload: dispatchSwUpdate,
    });
  } catch {
    // Ignore registration errors in unsupported or restricted environments.
  }
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
