import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './fonts';
import './styles.css';
import './themes.css';
import './poker.css';
import './quiz.css';
import './tele.css';

// Тема оформления: ?theme=neon в адресе (запоминается в браузере).
const THEMES = ['neon', 'brutal', 'postcard', 'aurora', 'mono'];
const fromUrl = new URLSearchParams(location.search).get('theme');
if (fromUrl !== null) localStorage.setItem('theme', fromUrl);
// Основная тема — необрутализм; ?theme=classic вернёт самое первое оформление.
const theme = fromUrl ?? localStorage.getItem('theme') ?? 'brutal';
if (THEMES.includes(theme)) document.documentElement.dataset.theme = theme;
else if (theme !== 'classic') document.documentElement.dataset.theme = 'brutal';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
