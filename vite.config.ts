import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Версия сборки: в CI — коммит, локально — 'dev' (автообновление выключено).
const version = process.env.GITHUB_SHA || 'dev';

/** version.json рядом с сайтом — по нему CI понимает, что новая версия уже раздаётся. */
function versionFile(): Plugin {
  return {
    name: 'version-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) });
    },
  };
}

// base './' — сайт открывается по адресу https://madmed677.github.io/party-game/
export default defineConfig({
  base: './',
  plugins: [react(), versionFile()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: { host: true },
});
