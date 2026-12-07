import { defineConfig } from 'vite';
export default defineConfig({ root: '/home/user/postcards', base: './', build: { outDir: '/tmp/proto/dist', emptyOutDir: true, assetsInlineLimit: 100000000, rollupOptions: { input: '/home/user/postcards/deck.html' } } });
