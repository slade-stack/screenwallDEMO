import { defineConfig } from 'vite';

// content/ is served at the site root and copied into dist/ untouched.
// That's the hand-off folder: videos, posters, audio and projects.json live there,
// and nothing in src/ needs to change when the content does.
export default defineConfig({
  base: './',                 // relative asset URLs so the build works from any folder or sub-path
  publicDir: 'content',
  server: { port: 5173, open: false },
  build: { outDir: 'dist', emptyOutDir: true },
});
