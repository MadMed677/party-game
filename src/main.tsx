import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './fonts';
import './styles.css';
import './themes.css';

// Тема оформления: ?theme=neon в адресе (запоминается в браузере).
const THEMES = ['neon', 'brutal', 'postcard', 'aurora', 'mono'];
const fromUrl = new URLSearchParams(location.search).get('theme');
if (fromUrl !== null) localStorage.setItem('theme', fromUrl);
const theme = fromUrl ?? localStorage.getItem('theme') ?? '';
if (THEMES.includes(theme)) document.documentElement.dataset.theme = theme;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
