import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

const htt = '/src/htt/tauri.ts';
// Ergebnis liegt fertig gebaut im Repo (src/module/dachplaner); HTT Büro selbst braucht keinen Bauschritt
export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: { alias: [{ find: /^@tauri-apps\/(plugin-(fs|dialog|opener|http)|api\/path)$/, replacement: htt }] },
  build: { target: 'es2021', chunkSizeWarningLimit: 4000, outDir: '../../src/module/dachplaner', emptyOutDir: true },
});
