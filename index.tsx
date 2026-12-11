import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

import ErrorBoundary from './components/ErrorBoundary';
import { initMonitoring } from './lib/monitoring';

void initMonitoring();

// Com telas baixadas sob demanda, uma publicação nova pode apagar o arquivo que uma aba antiga ainda procura.
// Nesse caso recarrega a página uma vez (a trava evita laço de recarregamentos).
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  if (sessionStorage.getItem('mci-reloaded-for-update')) return;
  sessionStorage.setItem('mci-reloaded-for-update', '1');
  window.location.reload();
});
window.setTimeout(() => sessionStorage.removeItem('mci-reloaded-for-update'), 30_000);

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);