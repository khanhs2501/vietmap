import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'leaflet/dist/leaflet.css';
import './index.css';
import { fixLeafletDefaultIcon } from './utils/leafletIcons';
import App from './App';

fixLeafletDefaultIcon();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const styles = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
      .map((el) => el.href)
      .filter((href) => href.startsWith(`${window.location.origin}/assets/index-`));
    const version = [import.meta.url, ...styles].map((u) => new URL(u).pathname).join(',');
    navigator.serviceWorker
      .register(`/sw.js?v=${encodeURIComponent(version)}`)
      .catch(() => console.warn('Trình duyệt chưa hỗ trợ mở lại khi ngoại tuyến.'));
  });
}
