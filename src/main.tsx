import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initClientErrorLogger } from './services/clientErrorLogger';
import GlobalErrorBoundary from './components/GlobalErrorBoundary';
import { attemptOneTimeChunkReload, clearChunkReloadGuard } from './lib/lazyWithRetry';

// Recover transparently if a cached HTML shell references a stale chunk hash after deploy
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    attemptOneTimeChunkReload('vite:preloadError');
  });
  window.setTimeout(clearChunkReloadGuard, 5000);
}

// Initialize real-time automated client runtime error monitoring for Firestore
initClientErrorLogger();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GlobalErrorBoundary>
      <App />
    </GlobalErrorBoundary>
  </StrictMode>,
);
