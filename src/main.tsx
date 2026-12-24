import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './css/globals.css';
import App from './App.tsx';
import Spinner from './views/spinner/Spinner.tsx';

// Otomatis pulih sekali jika user mengklik halaman tepat setelah deploy baru menghapus chunk JS lama
const PRELOAD_GUARD_KEY = 'kawal_preload_reload_at';
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const lastReload = Number(sessionStorage.getItem(PRELOAD_GUARD_KEY) || 0);
    if (Date.now() - lastReload < 15_000) return;
    sessionStorage.setItem(PRELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // ignore storage restriction
  }
  const url = new URL(window.location.href);
  url.searchParams.set('v', String(Date.now()));
  window.location.replace(url.toString());
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<Spinner />}>
      <App />
    </Suspense>
  </StrictMode>,
);
