/**
 * Vite config para build de produção / Capacitor APK.
 * Uso: pnpm run build:apk
 * Não depende das env vars PORT / BASE_PATH do Replit.
 */
import path from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  css: {
    postcss: {
      plugins: [
        (await import('autoprefixer')).default(),
        (await import('tailwindcss')).default(),
      ],
    },
  },
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist/public'),
    emptyOutDir: true,
  },
});
