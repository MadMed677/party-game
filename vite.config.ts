import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' — сайт открывается по адресу https://madmed677.github.io/party-game/
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: true },
});
