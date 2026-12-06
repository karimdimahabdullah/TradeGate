import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.png'],
      manifest: {
        name: 'TradeGate',
        short_name: 'TradeGate',
        start_url: '/overlay',
        display: 'standalone',
        background_color: '#020617',
        theme_color: '#020617',
        icons: [{ src: '/icon.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2}'], // fonts too, so the offline app keeps its typography
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//], // API calls always hit the network (sync handles offline)
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts', 'functions/**/*.test.ts'] },
});
