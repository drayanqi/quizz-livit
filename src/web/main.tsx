import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

// Client-side « TOUT »: an uncaught error or rejection beacons to the server
// log (best-effort) so an evening bug leaves a trace the admin can pull.
const beacon = (kind: string, detail: unknown): void => {
  const message =
    detail instanceof Error
      ? `${detail.message} :: ${(detail.stack ?? '').split('\n')[1] ?? ''}`
      : String(detail);
  void fetch('/api/client-logs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lines: [`${kind} ${message}`] }),
  }).catch(() => {});
};
window.addEventListener('error', (event) => beacon('window.error', event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => beacon('unhandled rejection', event.reason));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
