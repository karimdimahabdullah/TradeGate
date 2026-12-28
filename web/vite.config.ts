import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.png', 'favicon.svg', 'favicon-dark.svg', 'maskable-512.png'],
      manifest: {
        name: 'TradeGate',
        short_name: 'TradeGate',
        start_url: '/overlay',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          { src: '/icon.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' },
          { src: '/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2}'], // fonts too, so the offline app keeps its typography
        navigateFallback: '/index.html',
        importScripts: ['/push-sw.js'], // alerts: push + notification click (public/push-sw.js)
        // API calls always hit the network (sync handles offline); /cdn-cgi/ is Cloudflare Access's login
        // callback, which must reach the edge or sign-in ends on the app's "Page not found".
        navigateFallbackDenylist: [/^\/api\//, /^\/cdn-cgi\//, /\.(mq5|ex5)$/],
        runtimeCaching: [{
          // Journal screenshots never change (new picture = new id), so cache-first keeps them viewable offline.
          urlPattern: ({ url }) => url.pathname.startsWith('/api/images/'),
          handler: 'CacheFirst',
          options: { cacheName: 'screenshots', expiration: { maxEntries: 3000 }, cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts', 'functions/**/*.test.ts'] },
});
