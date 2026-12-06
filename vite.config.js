import { defineConfig } from 'vite';

// base relative : le dossier dist/ fonctionne aussi depuis un sous-chemin (ex. GitHub Pages)
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
});
